"""Authenticator app codes: TOTP (RFC 6238) with HMAC-SHA1, 6 digits, 30 seconds, as every authenticator app reads
an otpauth link. Standard library only, except the QR code (segno, drawn here). One step either side is accepted (a phone's clock a little off), and a code
is used once: the step it matched is remembered by the caller and anything at or before it is refused."""

from __future__ import annotations

import base64
import hmac
import secrets
import struct
import urllib.parse

import segno

DIGITS, STEP, WINDOW = 6, 30, 1


def new_secret() -> str:
    """A new key, 160 bits, in the letters an authenticator app takes."""
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def code(secret: str, step: int) -> str:
    """The six digits for one time step (RFC 6238)."""
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    mac = hmac.new(key, struct.pack(">Q", step), "sha1").digest()
    at = mac[-1] & 0x0F
    number = struct.unpack(">I", mac[at:at + 4])[0] & 0x7FFFFFFF
    return str(number % 10 ** DIGITS).zfill(DIGITS)


def match(secret: str, typed: str, now: float, after_step: int = -1) -> int | None:
    """The time step the typed digits match (newer than after_step), or None."""
    digits = "".join(ch for ch in str(typed) if not ch.isspace())
    if len(digits) != DIGITS or not digits.isascii() or not digits.isdigit():
        return None
    here = int(now // STEP)
    found = None
    for step in range(here - WINDOW, here + WINDOW + 1):
        if hmac.compare_digest(code(secret, step), digits) and step > after_step:
            found = step
    return found


def grouped(secret: str) -> str:
    """The key as people type it: groups of four."""
    return " ".join(secret[i:i + 4] for i in range(0, len(secret), 4))


def link(secret: str, account: str, issuer: str) -> str:
    """The otpauth address an app reads from the QR code."""
    label = urllib.parse.quote(f"{issuer}:{account}", safe="")
    query = urllib.parse.urlencode({"secret": secret, "issuer": issuer, "algorithm": "SHA1", "digits": DIGITS,
                                    "period": STEP})
    return f"otpauth://totp/{label}?{query}"


def qr_svg(address: str) -> str:
    """The link as a QR code to scan: an SVG drawn here, black on white in every theme (apps read that best)."""
    svg = segno.make(address, error="m", micro=False).svg_inline(scale=4, border=4, dark="#000", light="#fff", omitsize=True)
    return svg.replace("<svg ", '<svg role="img" aria-label="QR code for your authenticator app" ', 1)


def qr_data_uri(address: str) -> str:
    """The same picture for the web app's <img>."""
    return str(segno.make(address, error="m", micro=False).svg_data_uri(scale=4, border=4, dark="#000", light="#fff"))
