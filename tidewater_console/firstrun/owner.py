"""The owner: the one local sign-in, made in the first run, kept for good beside an identity provider.

owner.json (state folder, owner-only): the name, the password as a slow salted hash (kdf.py), the authenticator app's
key when it is on, and `valid_after`: sign-ins from before it no longer count (a new password ends them).
signin-lock.json: wrong tries, counted three ways:

- Each address on its own: after a wrong try the next from there waits a little longer (1, 2, 4, 8 seconds); the fifth
  locks that address for 15 minutes, and each later lock is twice as long as the one before (at most a day). Someone
  who guesses locks only themselves out. An IPv6 network (/64) counts as one address.
- All addresses together: after 10 wrong tries every further one, from any address, makes the next wait (2, 4, ... at
  most 60 seconds) until an hour passes without a wrong try, so many addresses do not mean many guesses. An address the
  owner signed in from before is not slowed by the others' tries, only by its own.
- The authenticator app's digits: one count for every address, with the same waits and locks. Whoever types digits knows
  the password already, and six digits must not get more tries from more addresses.

A right sign-in clears its own address's count and the digits' count; `sudo tidewater-console setup-code` clears all.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import time
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

from . import kdf, state, totp

FILE, LOCK_FILE = "owner.json", "signin-lock.json"
MIN_PASSWORD, MAX_PASSWORD, MAX_NAME = 14, 1024, 60
TRIES = 5
FIRST_LOCK, LONGEST_LOCK = 15 * 60, 24 * 60 * 60
FREE_FOR_ALL, LONGEST_GAP, CALM = 10, 60, 60 * 60  # all addresses together: wrong tries before the slow-down, its longest wait
MAX_ADDRESSES, MAX_KNOWN, KNOWN_FOR = 300, 50, 90 * 24 * 60 * 60
UNKNOWN = "unknown"
OWNER_ID = "owner"


class OwnerRefused(Exception):
    """What is wrong with a name or password, in words the page shows, and the field it is about ("" for none)."""

    def __init__(self, words: str, field: str = "") -> None:
        super().__init__(words)
        self.field = field


@dataclass(frozen=True)
class Attempt:
    """How a try to sign in ended."""

    result: str          # ok | totp | wrong | wait | locked | ended (the digits: the password was replaced since)
    seconds: int = 0     # wait, locked: how long
    password: str = field(default="", repr=False)  # ok, totp: which password it was (Owner.which_password)


def tidy_name(name: str) -> str:
    """The name as it is kept and compared: single spaces, and one form for letters with accents."""
    return " ".join(unicodedata.normalize("NFC", str(name)).split())


def address_key(address: str) -> str:
    """The address a try is counted under: an IPv4 address, an IPv6 network (/64: one machine has all of it), or
    "unknown" for anything else."""
    try:
        ip = ipaddress.ip_address(str(address).split("%")[0])
    except ValueError:
        return UNKNOWN
    if ip.version == 6 and ip.ipv4_mapped is None:
        return str(ipaddress.ip_network((ip, 64), strict=False))
    return str(getattr(ip, "ipv4_mapped", None) or ip)


def _key(name: str) -> bytes:
    return tidy_name(name).casefold().encode("utf-8")


def check_new(name: str, password: str, again: str | None) -> tuple[str, str]:
    """The name and password as they are kept, or OwnerRefused saying what to change. Length only: a few unrelated
    words work well; no list is checked online."""
    name = tidy_name(name)
    if not name:
        raise OwnerRefused("Type a name to sign in with.", "name")
    if len(name) > MAX_NAME or any(unicodedata.category(ch).startswith("C") for ch in name):
        raise OwnerRefused(f"Use at most {MAX_NAME} letters for the name, with no special signs.", "name")
    password = unicodedata.normalize("NFC", str(password))
    if len(password) < MIN_PASSWORD:
        raise OwnerRefused(f"That’s too short. Use at least {MIN_PASSWORD} characters.", "password")
    if len(password) > MAX_PASSWORD:
        raise OwnerRefused(f"That’s too long. Use at most {MAX_PASSWORD} characters.", "password")
    if password.casefold() == name.casefold():
        raise OwnerRefused("Use a password that is not the name you sign in with.", "password")
    if again is not None and unicodedata.normalize("NFC", str(again)) != password:
        raise OwnerRefused("The two passwords are not the same.", "password_again")
    return name, password


class Owner:
    """The owner's record and the counts of wrong tries, both read from the state folder at every use, so a command run with sudo counts at
    once."""

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        self.path, self.lock_path = folder / FILE, folder / LOCK_FILE
        self.clock = clock

    # ------------------------------------------------------------ the record

    def doc(self) -> dict[str, Any] | None:
        """The record, None when there is no owner. StateError when the file cannot be read, so a damaged one never counts as "no owner yet"."""
        doc = state.read(self.path)
        return doc if doc and doc.get("v") == 1 else None

    def exists(self) -> bool:
        """Whether the owner was made; StateError as in doc."""
        return self.doc() is not None

    def name(self) -> str:
        """The name to sign in with, "" without an owner."""
        return str((self.doc() or {}).get("name", ""))

    def valid_after(self) -> int:
        """A sign-in made before this second no longer counts."""
        return int((self.doc() or {}).get("valid_after", 0))

    def which_password(self) -> str:
        """A fingerprint of the password there is now. A sign-in begun with another one is over: checking takes a moment and the digits
        come later, and a recovery code may have set a new password meanwhile."""
        return self._which(self.doc() or {})

    @staticmethod
    def _which(doc: dict[str, Any]) -> str:
        return hashlib.sha256(json.dumps(doc.get("password"), sort_keys=True).encode()).hexdigest()

    def create(self, name: str, password: str, again: str | None, address: str = "") -> str:
        """Make the owner. Refused when one is already there (two at once: one wins). Returns the name kept."""
        name, password = check_new(name, password, again)
        doc = {"v": 1, "name": name, "password": kdf.make(password), "made": int(self.clock()),
               "valid_after": int(self.clock()), "totp": None}
        if not state.write(self.path, doc, exclusive=True):
            raise OwnerRefused("The admin account already exists. Sign in instead.")
        self._start_over(address)
        return name

    def replace(self, name: str, password: str, again: str | None, address: str = "") -> str:
        """Recovery (a code from `sudo tidewater-console setup-code` after setup): a new name and password, the
        authenticator app off, every earlier sign-in ended."""
        name, password = check_new(name, password, again)
        with state.held(self.path):
            now = int(self.clock())
            state.write(self.path, {"v": 1, "name": name, "password": kdf.make(password), "made": now,
                                    "valid_after": now, "totp": None})
        self._start_over(address)
        return name

    # ------------------------------------------------------------ wrong tries

    def _lock_doc(self) -> dict[str, Any]:
        doc = state.read(self.lock_path)
        if doc is None or doc.get("v") != 2:
            doc = {"v": 2, "addresses": {}, "digits": {}, "all": {}, "known": {}}
        return doc

    def _write_lock(self, d: dict[str, Any]) -> None:
        """Counts long over are dropped, and at most MAX_ADDRESSES are kept: the file stays small however many try."""
        now = self.clock()
        kept = {k: c for k, c in d["addresses"].items() if max(c["until"], c["at"]) + LONGEST_LOCK > now}
        newest = sorted(kept, key=lambda k: max(kept[k]["until"], kept[k]["at"]), reverse=True)[:MAX_ADDRESSES]
        d["addresses"] = {k: kept[k] for k in newest}
        known = sorted((k for k, seen in d["known"].items() if seen + KNOWN_FOR > now), key=d["known"].get, reverse=True)
        d["known"] = {k: d["known"][k] for k in known[:MAX_KNOWN]}
        state.write(self.lock_path, d)

    @staticmethod
    def _stop(count: dict[str, Any], now: float) -> Attempt | None:
        for result, key in (("locked", "until"), ("wait", "next")):
            if now < count.get(key, 0):
                return Attempt(result, int(count[key] - now) + 1)
        return None

    def gate(self, address: str = "") -> Attempt | None:
        """Whether a try may be made from this address now: None, or wait / locked and for how long."""
        d, now, k = self._lock_doc(), self.clock(), address_key(address)
        return self._stop(d["digits"], now) or self._stop(d["addresses"].get(k, {}), now) or \
            (None if k in d["known"] else self._stop(d["all"], now))

    def _wrong(self, address: str, digits: bool = False) -> Attempt:
        d, now = self._lock_doc(), self.clock()
        c = d["digits"] if digits else d["addresses"].setdefault(address_key(address), {})
        for key in ("wrong", "locks", "until", "next"):
            c.setdefault(key, 0)
        c["wrong"] += 1
        c["at"] = now
        everyone = d["all"]
        everyone["wrong"] = (everyone.get("wrong", 0) if now - everyone.get("at", 0) < CALM else 0) + 1
        everyone["at"] = now
        over = everyone["wrong"] - FREE_FOR_ALL
        everyone["next"] = now + min(2 ** min(over, 10), LONGEST_GAP) if over > 0 else 0
        if c["wrong"] >= TRIES:
            c["locks"] += 1
            seconds = min(FIRST_LOCK * 2 ** (min(c["locks"], 20) - 1), LONGEST_LOCK)
            c.update(wrong=0, until=now + seconds, next=0)
            out = Attempt("locked", seconds)
        else:
            c["next"] = now + 2 ** (c["wrong"] - 1)
            out = Attempt("wrong")
        self._write_lock(d)
        return out

    def _right(self, address: str) -> None:
        """The owner signed in from here: this address's count and the digits' count start over, and it is known."""
        d, k = self._lock_doc(), address_key(address)
        d["addresses"].pop(k, None)
        d["digits"] = {}
        if k != UNKNOWN:
            d["known"][k] = self.clock()
        self._write_lock(d)

    def _start_over(self, address: str) -> None:
        with state.held(self.lock_path):
            state.remove(self.lock_path)
            self._right(address)

    def tries_left(self, address: str = "") -> int:
        """Wrong tries this address still has before it is locked."""
        return TRIES - int(self._lock_doc()["addresses"].get(address_key(address), {}).get("wrong", 0))

    def clear_lock(self) -> None:
        """Every count starts over (`sudo tidewater-console setup-code`)."""
        with state.held(self.lock_path):
            state.remove(self.lock_path)

    # ------------------------------------------------------------ sign-in

    def sign_in(self, name: str, password: str, address: str = "") -> Attempt:
        """ok, totp (the password was right and the authenticator app is on: ask for its digits), wrong, wait or
        locked. A wrong name and a wrong password look the same and take the same time."""
        with state.held(self.lock_path):
            stop = self.gate(address)
            if stop:
                return stop
            doc = self.doc() or {}
            same_name = hmac.compare_digest(_key(name), _key(str(doc.get("name", "\0"))))
            right = kdf.check(unicodedata.normalize("NFC", str(password))[:MAX_PASSWORD], doc.get("password"))
            if not (doc and same_name and right):
                return self._wrong(address)
            if self.totp_on(doc):
                return Attempt("totp", password=self._which(doc))
            self._right(address)
            return Attempt("ok", password=self._which(doc))

    def sign_in_digits(self, digits: str, address: str = "", password: str | None = None) -> Attempt:
        """The second step, when the authenticator app is on. password: which one the first step was taken with (Attempt.password)."""
        with state.held(self.lock_path), state.held(self.path):
            stop = self.gate(address)
            if stop:
                return stop
            doc = self.doc() or {}
            if password is not None and password != self._which(doc):
                return Attempt("ended")
            t = doc.get("totp") or {}
            step = totp.match(str(t.get("secret", "")), digits, self.clock(), int(t.get("last_step", -1))) \
                if self.totp_on(doc) else None
            if step is None:
                return self._wrong(address, digits=True)
            t["last_step"] = step
            state.write(self.path, doc)
            self._right(address)
            return Attempt("ok", password=self._which(doc))

    # ------------------------------------------------------------ the authenticator app

    @staticmethod
    def totp_on(doc: dict[str, Any] | None) -> bool:
        """Whether signing in asks for the app's digits too."""
        t = (doc or {}).get("totp")
        return isinstance(t, dict) and bool(t.get("on")) and bool(t.get("secret"))

    def totp_start(self) -> str:
        """The key to show (the same one until it is confirmed, so a page opened again shows the same picture)."""
        with state.held(self.path):
            doc = self.doc()
            if doc is None:
                raise OwnerRefused("Create the admin account first.")
            if self.totp_on(doc):
                raise OwnerRefused("The authenticator app is already on.")
            if not doc.get("totp_pending"):
                doc["totp_pending"] = totp.new_secret()
                state.write(self.path, doc)
            return str(doc["totp_pending"])

    def totp_confirm(self, digits: str) -> bool:
        """Turns the app on once its digits fit the key that was shown; False when they don't, or no key was shown."""
        with state.held(self.path):
            doc = self.doc()
            secret = str((doc or {}).get("totp_pending") or "")
            step = totp.match(secret, digits, self.clock()) if secret else None
            if doc is None or step is None:
                return False
            doc["totp"] = {"on": True, "secret": secret, "last_step": step}
            doc.pop("totp_pending", None)
            state.write(self.path, doc)
            return True
