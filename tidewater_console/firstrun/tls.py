"""HTTPS on the local network: a certificate this machine makes for itself, and the addresses it can be reached at.

Made at install (`tidewater-console prepare`) or at the console's first start, whichever comes first, in the state
folder: tls/console.crt (no secret, as every browser is sent it; `sudo tidewater-console address` prints
its fingerprint) and tls/console.key (owner-only). One self-signed certificate, not a certificate authority: it
can sign nothing else, so trusting it in a browser trusts this console only. ECDSA P-256, for the machine's name, its
name .local, localhost and its addresses, 397 days (what browsers accept). Made again by the console's start when it has
30 days left, or by `sudo tidewater-console certificate --new` (after a new address); the fingerprint then changes.
A browser warns about it until someone trusts it; the install prints its SHA-256 fingerprint to check against.
Made with the cryptography package, already one the console needs (SAML signatures).
"""

from __future__ import annotations

import contextlib
import ipaddress
import os
import socket
import stat
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Callable

from cryptography import x509
from cryptography.exceptions import UnsupportedAlgorithm
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

from . import state

DAYS, RENEW_DAYS = 397, 30
MADE_BY = "Tidewater console on this machine"  # the organization in a certificate of the console's own making
# Bridges for containers and virtual machines on this machine: no one on the network reaches the console there.
VIRTUAL = ("docker", "br-", "veth", "virbr", "cni", "flannel", "lxc", "lxd", "podman", "vnet", "vmnet")


def files(folder: Path) -> tuple[Path, Path]:
    """(certificate, key) in this state folder."""
    return folder / "tls" / "console.crt", folder / "tls" / "console.key"


def hostname() -> str:
    """This machine's short name, "localhost" when it has none a certificate can hold."""
    name = socket.gethostname().split(".")[0]
    return name if name and all(ch.isalnum() or ch == "-" for ch in name) else "localhost"


def _ip_command() -> str:
    try:
        return subprocess.run(["ip", "-o", "addr", "show", "scope", "global"], capture_output=True, text=True,
                              timeout=5, stdin=subprocess.DEVNULL, check=False).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def _route_address() -> str:
    """The address this machine would use towards the network (no packet is sent: a UDP socket only picks one)."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("192.0.2.1", 9))
            return str(s.getsockname()[0])
    except OSError:
        return ""


def lan_addresses(ip_output: Callable[[], str] = _ip_command, route: Callable[[], str] = _route_address) -> list[str]:
    """This machine's IPv4 addresses on its networks, the one towards the network first; no loopback, no link-local,
    none on a bridge for containers."""
    found: list[str] = []
    listed = [line.split() for line in ip_output().splitlines()]
    for one in [route(), *(parts[3].split("/")[0] for parts in listed
                           if len(parts) > 3 and "/" in parts[3] and not parts[1].startswith(VIRTUAL))]:
        try:
            ip = ipaddress.ip_address(one)
        except ValueError:
            continue
        if ip.version == 4 and not (ip.is_loopback or ip.is_link_local or ip.is_unspecified) and one not in found:
            found.append(one)
    return found


def fingerprint(cert_pem: bytes) -> str:
    """The certificate's SHA-256 as browsers show it: pairs with colons."""
    cert = x509.load_pem_x509_certificate(cert_pem)
    return ":".join(f"{b:02X}" for b in cert.fingerprint(hashes.SHA256()))


def make(folder: Path, name: str, addresses: list[str], now: datetime | None = None) -> str:
    """A new key and certificate, replacing any; returns the fingerprint."""
    now = now or datetime.now(timezone.utc)
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name),
                         x509.NameAttribute(NameOID.ORGANIZATION_NAME, MADE_BY)])
    alt: list[x509.GeneralName] = [x509.DNSName(n) for n in dict.fromkeys([name, f"{name}.local", "localhost"])]
    alt += [x509.IPAddress(ipaddress.ip_address(a)) for a in dict.fromkeys([*addresses, "127.0.0.1", "::1"])]
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - timedelta(minutes=5)).not_valid_after(now + timedelta(days=DAYS))
            .add_extension(x509.SubjectAlternativeName(alt), critical=False)
            .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
            .add_extension(x509.KeyUsage(digital_signature=True, content_commitment=False, key_encipherment=False,
                                         data_encipherment=False, key_agreement=False, key_cert_sign=False,
                                         crl_sign=False, encipher_only=False, decipher_only=False), critical=True)
            .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
            .sign(key, hashes.SHA256()))
    crt_path, key_path = files(folder)
    crt_path.parent.mkdir(mode=0o700, exist_ok=True)
    _open_folder(crt_path.parent)
    pem = cert.public_bytes(serialization.Encoding.PEM)
    state.write_bytes(key_path, key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                                  serialization.NoEncryption()))
    state.write_bytes(crt_path, pem, mode=state.SHARED)
    return fingerprint(pem)


def _open_folder(tls_folder: Path) -> None:
    """Others may open a file in it they know the name of, never list it."""
    if stat.S_IMODE(tls_folder.stat().st_mode) != 0o711:
        tls_folder.chmod(0o711)


def _open_certificate(crt_path: Path, pem: bytes) -> None:
    """Let others read a certificate kept from before. One somebody put there is left as it is when it is a link, holds
    its key too, or belongs to another user; not being able to is no reason to make a new one over it."""
    if b"PRIVATE KEY" in pem:
        return
    with contextlib.suppress(OSError):
        _open_folder(crt_path.parent)
        fd = os.open(crt_path, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK)
        try:
            os.fchmod(fd, 0o644)
        finally:
            os.close(fd)


def _wrong_key(cert: x509.Certificate, key_path: Path) -> bool:
    """Whether a certificate the console made itself has another key beside it: the computer stopped between the writing of the two, and
    the console would never start with them. Never said of a certificate somebody put there, nor of a key that cannot be read."""
    if cert.subject != cert.issuer or not cert.subject.get_attributes_for_oid(NameOID.ORGANIZATION_NAME) \
            or cert.subject.get_attributes_for_oid(NameOID.ORGANIZATION_NAME)[0].value != MADE_BY:
        return False
    try:
        key = serialization.load_pem_private_key(key_path.read_bytes(), None)
    except (OSError, ValueError, TypeError, UnsupportedAlgorithm):
        return False
    return key.public_key() != cert.public_key()


def shown(folder: Path) -> str:
    """The fingerprint of the certificate in use, for whoever asks: reads only, makes nothing. "" when there is none or it
    cannot be read."""
    try:
        fd = os.open(files(folder)[0], os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC | os.O_NONBLOCK)
        try:
            return fingerprint(os.read(fd, state.MAX_BYTES))
        finally:
            os.close(fd)
    except (OSError, ValueError):
        return ""


def ensure(folder: Path, now: datetime | None = None, name: Callable[[], str] = hostname,
           addresses: Callable[[], list[str]] = lan_addresses) -> str:
    """The certificate's fingerprint, made first when there is none, it cannot be read, its key is another one's, or it ends within 30 days."""
    now = now or datetime.now(timezone.utc)
    crt_path, key_path = files(folder)
    try:
        pem = crt_path.read_bytes()
        cert = x509.load_pem_x509_certificate(pem)
        if key_path.is_file() and cert.not_valid_after_utc - now > timedelta(days=RENEW_DAYS) and not _wrong_key(cert, key_path):
            _open_certificate(crt_path, pem)   # one made before 0.3.0 was owner-only
            return fingerprint(pem)
    except (OSError, ValueError):
        pass
    return make(folder, name(), addresses(), now)
