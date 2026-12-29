"""Slow salted hashes for the owner's password and the setup code: scrypt from Python's standard library.

N=2**17, r=8, p=1 (128 MiB, about a third of a second; OWASP's minimum for scrypt). The parameters are stored with
each hash, so a later change of them still checks older hashes. One check at a time (a lock): eight at once would ask for
a gigabyte. Compared in constant time.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
from typing import Any

N, R, P = 2 ** 17, 8, 1
LENGTH = 32
_one_at_a_time = threading.Lock()


def _scrypt(secret: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    with _one_at_a_time:
        return hashlib.scrypt(secret.encode("utf-8"), salt=salt, n=n, r=r, p=p, maxmem=256 * 1024 * 1024,
                              dklen=LENGTH)


def make(secret: str) -> dict[str, Any]:
    """The record to keep for a password or a code, with a new salt."""
    salt = secrets.token_bytes(16)
    return {"kdf": "scrypt", "n": N, "r": R, "p": P, "salt": salt.hex(), "hash": _scrypt(secret, salt, N, R, P).hex()}


def check(secret: str, stored: Any) -> bool:
    """Whether secret matches a stored hash. A damaged or unknown record never matches (and still costs one hash, so
    the time taken says nothing)."""
    try:
        assert isinstance(stored, dict) and stored.get("kdf") == "scrypt"
        n, r, p = (int(stored[k]) for k in ("n", "r", "p"))
        assert 2 ** 10 <= n <= 2 ** 20 and n & (n - 1) == 0 and 1 <= r <= 32 and 1 <= p <= 4
        salt, want = bytes.fromhex(stored["salt"]), bytes.fromhex(stored["hash"])
    except (AssertionError, KeyError, TypeError, ValueError):
        _scrypt(secret, b"\0" * 16, N, R, P)
        return False
    return hmac.compare_digest(_scrypt(secret, salt, n, r, p), want)
