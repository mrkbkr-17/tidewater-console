"""The setup code: proof that whoever sets the console up can run sudo on this machine.

Made at install (`tidewater-console prepare` marks that one is wanted, `setup-code --show-if-pending` makes and shows
it) or by `sudo tidewater-console setup-code`. Kept only as a slow salted hash (kdf.py) in the state folder, shown in
plain text once, on the terminal, inside the link to open (/start#<code>: a browser sends nothing after the # anywhere) and once more under it, to type. Eight letters and digits (40 bits), shown as K7QM-4TXD.

- It works for 60 minutes from when it was made.
- 5 wrong tries in all lock it until a new one is made (any address: the count is the code's, not a browser's).
- A right code gives the browser a setup pass (a random token; its SHA-256 is stored) for 60 minutes, so a page closed
  half-way goes on where it was without the code again. Typing the right code again is not a wrong try.
- When the owner is made (or, with a recovery code, given a new password) the code is spent: the file is removed, in one
  step with the change itself (finish), so a pass works once.
- Reading and writing the file is one step for every process (state.held): `sudo tidewater-console setup-code` during a
  try in the browser never loses the new code or brings the old one back.
- A code made after setup is a recovery code (lost password or phone): it lets whoever enters it set a new password.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, TypeVar

from . import kdf, state

ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"  # 32 signs, no 0/O or 1/I
LENGTH = 8
TRIES = 5
LIFETIME = 60 * 60
PASS_LIFETIME = 60 * 60
FILE = "setup-code.json"
T = TypeVar("T")


class PassEnded(Exception):
    """The browser's setup pass is missing, over, spent, or from a code that was replaced."""


@dataclass(frozen=True)
class CodeStatus:
    """Whether a code can be typed now, and what is left of it."""

    state: str            # none | waiting | expired | locked
    kind: str = ""        # setup | recovery
    tries_left: int = 0
    minutes_left: int = 0


def shown(plain: str) -> str:
    """The code as it is printed: K7QM-4TXD."""
    return f"{plain[:4]}-{plain[4:]}"


def tidy(typed: str) -> str:
    """What was typed as it is compared: capitals, without spaces and dashes."""
    return "".join(ch for ch in str(typed).upper() if ch not in " -\t")[:64]


class SetupCode:
    """The one code there can be, and the pass it gives a browser."""

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        self.path = folder / FILE
        self.clock = clock

    def make(self, kind: str) -> str:
        """A new code; the old one and every setup pass stop working. Returns it in plain text, to show once."""
        plain = "".join(secrets.choice(ALPHABET) for _ in range(LENGTH))
        with state.held(self.path):
            state.write(self.path, {"v": 1, "kind": kind, "code": kdf.make(plain), "made": int(self.clock()), "wrong": 0,
                                    "pass": None})
        return shown(plain)

    def _doc(self) -> dict | None:
        doc = state.read(self.path)
        return doc if doc and doc.get("v") == 1 else None

    def status(self) -> CodeStatus:
        """Where the code stands; it changes nothing."""
        doc = self._doc()
        if doc is None:
            return CodeStatus("none")
        kind = str(doc.get("kind", "setup"))
        left = TRIES - int(doc.get("wrong", 0))
        if left <= 0:
            return CodeStatus("locked", kind)
        remaining = int(doc.get("made", 0)) + LIFETIME - self.clock()
        if remaining <= 0:
            return CodeStatus("expired", kind)
        return CodeStatus("waiting", kind, left, max(1, int(remaining // 60)))

    def enter(self, typed: str, by_link: bool = False) -> tuple[str | None, CodeStatus]:
        """A setup pass (plain, for the browser's cookie) when the code is right, else None and what is left. by_link: it
        came with the link the install shows, and was not typed (only the page's words differ)."""
        with state.held(self.path):
            st = self.status()
            if st.state != "waiting":
                return None, st
            doc = self._doc()
            assert doc is not None
            right = kdf.check(tidy(typed), doc.get("code"))
            if not right:
                doc["wrong"] = int(doc.get("wrong", 0)) + 1
                state.write(self.path, doc)
                return None, self.status()
            token = secrets.token_urlsafe(32)
            doc["pass"] = {"sha256": hashlib.sha256(token.encode()).hexdigest(), "at": int(self.clock()),
                           "by_link": by_link}
            state.write(self.path, doc)
            return token, st

    def pass_ok(self, token: str | None) -> str | None:
        """The code's kind (setup or recovery) when token is a live setup pass, else None."""
        if not token or len(token) > 200:
            return None
        doc = self._doc()
        given = (doc or {}).get("pass")
        if not isinstance(given, dict) or int(given.get("at", 0)) + PASS_LIFETIME <= self.clock():
            return None
        if not hmac.compare_digest(str(given.get("sha256", "")), hashlib.sha256(token.encode()).hexdigest()):
            return None
        return str(doc.get("kind", "setup"))  # type: ignore[union-attr]

    def by_link(self, token: str | None) -> bool:
        """Whether this live setup pass came from the install's link."""
        return self.pass_ok(token) is not None and ((self._doc() or {}).get("pass") or {}).get("by_link") is True

    def finish(self, token: str | None, change: Callable[[str], T]) -> T:
        """Make the change a live setup pass allows (change gets the code's kind) and spend the code, in one step. A
        change that is refused (raises) leaves the code as it was."""
        with state.held(self.path):
            kind = self.pass_ok(token)
            if kind is None:
                raise PassEnded
            result = change(kind)
            state.remove(self.path)
            return result
