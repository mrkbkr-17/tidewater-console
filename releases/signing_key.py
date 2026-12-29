"""The key that signs the apt repository: made once, locked with a passphrase, and opened for one build (docs/apt-repository.md).

    python3 releases/signing_key.py make NEW_FOLDER     makes the key; prints only its fingerprint, which is public
    python3 releases/signing_key.py check KEY_FILE      opens a copy of it, to see that the copy works; prints its fingerprint

Run by the owner, in a terminal of their own. `make` asks for a new passphrase twice and leaves two files in the folder, readable by the
owner alone: the secret half, locked with that passphrase, and the certificate that tells everybody the key is no longer good.

The passphrase is typed with nothing shown. It goes to gpg through a pipe, so it is never an argument, an environment variable, a file or
a line of a log. Only the key agent of a keyring made for the run keeps it, in memory, and that agent ends with the run.
apt_repo.py uses the functions here. Needs gpg and nothing else. Exit 0 = done, 1 = refused, with the reason, 130 = stopped.
"""

from __future__ import annotations

import argparse
import getpass
import os
import signal
import subprocess
import sys
import tempfile
import warnings
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

NAME = "Tidewater"   # what the key says it is; no email address, as none is agreed
SECRET_FILE = "tidewater-signing-key.asc"
REVOKE_FILE = "tidewater-signing-key-revocation.txt"
# Without a pinentry the agent can't open a window or ask by itself: ask() is the only place that asks. It keeps an opened key for
# longer than any build; it is stopped when the build ends.
AGENT = "pinentry-program /bin/false\ndefault-cache-ttl 86400\nmax-cache-ttl 86400\n"
WITH_PASSPHRASE = ("gpg", "--batch", "--quiet", "--pinentry-mode", "loopback", "--passphrase-fd", "0")   # read from standard input


class Refused(Exception):
    """Why it stopped, in plain words."""


def run(args: list[str | Path], env: dict[str, str] | None = None, typed: bytes = b"") -> bytes:
    """Run a program, give it typed on standard input and return what it printed; a missing or failing one is Refused."""
    try:
        done = subprocess.run([str(a) for a in args], env={**os.environ, **(env or {})}, capture_output=True, input=typed, check=False)
    except FileNotFoundError:
        raise Refused(f"{args[0]} is not installed here") from None
    if done.returncode:
        raise Refused(f"{Path(args[0]).name} failed: {(done.stderr or done.stdout).decode(errors='replace').strip()[-800:]}")
    return done.stdout


def stop_cleanly() -> None:
    """A closed terminal window or a kill ends the program as Ctrl-C does, so the agent that holds an opened key is stopped then too."""
    def stop(*_: Any) -> None:
        raise KeyboardInterrupt
    for name in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(name, stop)


def ask(prompt: str) -> bytes:
    """What the person types in the terminal, never shown; Refused when there is no terminal."""
    with warnings.catch_warnings():
        # Without a terminal getpass warns, then reads what is typed in plain sight. The warning stops it before it reads.
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            typed = getpass.getpass(prompt)
        except (getpass.GetPassWarning, EOFError):
            raise Refused("the key's passphrase can only be typed in a terminal, and there is none here") from None
    if not typed:
        raise Refused("no passphrase was typed")
    return typed.encode() + b"\n"


# ------------------------------------------------------------------ a keyring of its own


@contextmanager
def keyring(home: Path) -> Iterator[dict[str, str]]:
    """An empty keyring in the new folder home, as the environment for gpg. Its agent, and any passphrase in it, is gone at the end."""
    home.mkdir(mode=0o700)
    (home / "gpg-agent.conf").write_text(AGENT)
    env = {"GNUPGHOME": str(home)}
    try:
        yield env
    finally:
        subprocess.run(["gpgconf", "--kill", "gpg-agent"], env={**os.environ, **env}, capture_output=True, check=False)


def load_key(key: Path, env: dict[str, str]) -> str:
    """Puts the signing key into the keyring, locked if it is locked; its fingerprint."""
    try:
        mode = key.stat().st_mode
    except OSError:
        raise Refused("the key file cannot be read") from None
    if mode & 0o077:
        raise Refused("the key file can be read by others: chmod 600 it")
    run(["gpg", "--batch", "--quiet", "--import", key], env)
    return one_key(env)


def secret_keys(env: dict[str, str]) -> list[list[str]]:
    """gpg's list of the secret keys in the keyring: the fields of each line. The tenth of a line fpr or grp is its value."""
    lines = run(["gpg", "--batch", "--with-colons", "--with-keygrip", "--list-secret-keys"], env).decode().splitlines()
    return [line.split(":") for line in lines]


def one_key(env: dict[str, str]) -> str:
    """The fingerprint of the one secret key in the keyring."""
    found = secret_keys(env)
    if sum(f[0] == "sec" for f in found) != 1:
        raise Refused("the key file must hold exactly one secret key")
    return next(f[9] for f in found if f[0] == "fpr")


def is_locked(env: dict[str, str]) -> bool:
    """Whether every secret half in the keyring has a passphrase."""
    asked = "".join(f"KEYINFO {f[9]}\n" for f in secret_keys(env) if f[0] == "grp")
    said = [line.split() for line in run(["gpg-connect-agent"], env, asked.encode()).decode().splitlines()]
    states = [words[7] for words in said if words[:2] == ["S", "KEYINFO"]]   # P: with a passphrase, C: without
    return bool(states) and set(states) == {"P"}


def open_key(env: dict[str, str], finger: str, passphrase: bytes) -> None:
    """Opens a locked key for the rest of the run by signing something once: from then on the keyring's agent knows the passphrase."""
    try:
        run([*WITH_PASSPHRASE, "--local-user", finger, "--output", "-", "--detach-sign", Path(env["GNUPGHOME"]) / "gpg-agent.conf"],
            {**env, "LC_ALL": "C"}, passphrase)
    except Refused as e:
        raise Refused("the passphrase is wrong") if "Bad passphrase" in str(e) else e from None


# ------------------------------------------------------------------ what the owner runs


def make(folder: Path) -> str:
    """A new Ed25519 key that can only sign, and its two files in folder; its fingerprint. Nothing is written before the locked file was
    opened again with the passphrase."""
    if folder.exists() and (not folder.is_dir() or any(folder.iterdir())):
        raise Refused(f"{folder} is not an empty folder")
    passphrase = ask("New passphrase for the signing key: ")
    if ask("The same passphrase again: ") != passphrase:
        raise Refused("the two passphrases are not the same")
    with tempfile.TemporaryDirectory(prefix="tw-key-") as tmp:
        with keyring(Path(tmp) / "new") as env:
            run([*WITH_PASSPHRASE, "--quick-generate-key", NAME, "ed25519", "sign", "never"], env, passphrase)
            finger = one_key(env)
            secret = run([*WITH_PASSPHRASE, "--armor", "--export-secret-keys", finger], env, passphrase)
            revoke = (Path(env["GNUPGHOME"]) / "openpgp-revocs.d" / f"{finger}.rev").read_bytes()   # gpg makes it with the key
        with keyring(Path(tmp) / "again") as env:
            run(["gpg", "--batch", "--quiet", "--import"], env, secret)
            if one_key(env) != finger or not is_locked(env):
                raise Refused("gpg did not lock the new key, so it was not kept")
            open_key(env, finger, passphrase)
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    folder.chmod(0o700)
    for name, data in ((SECRET_FILE, secret), (REVOKE_FILE, revoke)):
        with open(os.open(folder / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
    return finger


def check(key: Path) -> str:
    """Opens the key in a file, as a build does; its fingerprint. The file may be readable by others: a USB stick often keeps no modes."""
    with tempfile.TemporaryDirectory(prefix="tw-key-") as tmp, keyring(Path(tmp) / "gpg") as env:
        run(["gpg", "--batch", "--quiet", "--import"], env, key.read_bytes())
        finger = one_key(env)
        if not is_locked(env):
            raise Refused("this key has no passphrase")
        open_key(env, finger, ask("Passphrase of the signing key: "))
    return finger


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="signing_key.py", description="Make the key that signs the apt repository, or check a copy of it.")
    sub = p.add_subparsers(dest="command", required=True)
    sub.add_parser("make", help="make the key").add_argument("path", type=Path, help="a new or empty folder")
    sub.add_parser("check", help="see that a copy opens").add_argument("path", type=Path, help="the file with the secret half")
    args = p.parse_args(argv)
    stop_cleanly()
    try:
        print(make(args.path) if args.command == "make" else check(args.path))
        return 0
    except (Refused, OSError) as e:
        print(f"Refused: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nStopped.", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())
