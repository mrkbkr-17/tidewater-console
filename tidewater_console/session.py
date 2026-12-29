"""Sign-in sessions as a signed cookie: no database.

Cookie: tw_console = v1.<payload>.<signature>, payload base64url JSON {sub, name, roles, exp, iat, nonce}, signature
base64url HMAC-SHA256 over "v1.<payload>" with the session key. In a live console the roles in it are empty and never
read: what is kept, in this process and not in the cookie, is the directory groups the identity provider named at sign-in,
and the roles are worked out from them on every request (app.py, people.py). Only a sample's made-up people carry theirs
in the cookie. A sign-in lasts TIDEWATER_CONSOLE_SESSION_MINUTES or less when the identity provider says so.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from typing import Any, Callable, Iterable, NamedTuple

from . import signed_note

COOKIE = "tw_console"
WORD = "v1"  # in front of the cookie (signed_note.py)
# Set by Sign out, cleared by the next sign-in: not secret (the browser reads it), it only tells another open tab that
# the person signed out, so the tab shows "signed out" instead of signing them straight back in.
SIGNED_OUT = "tw_signed_out"
MAX_COOKIE = 4096  # a session cookie is a few hundred characters; a browser keeps at most 4 KB per cookie
# Sign-ins remembered at once. Each is kept until it runs out (an hour by default), so a console left running was only as
# small as its sign-ins were few: something that opens the sample console again and again (a monitor, a script, a test
# run) made one each time. Past this many the oldest is forgotten, as if it had signed out.
MAX_ACTIVE = 2_000


def make(key: bytes, person_id: str, name: str, roles: list[str], seconds: int, now: float | None = None) -> str:
    """A signed cookie for this person, good for so many seconds. Sessions keeps which ones still count."""
    now = time.time() if now is None else now
    payload = {"nonce": secrets.token_urlsafe(16), "sub": person_id, "name": name,
               "roles": sorted(set(roles)), "exp": int(now) + seconds, "iat": int(now)}
    return signed_note.sign(key, WORD, payload)


def read(key: bytes, value: str | None, now: float | None = None) -> dict[str, Any] | None:
    """The person in a cookie, or None when it is missing, altered or out of date."""
    # to=None: a note that says whom it is for is one to a tool, which has the same word: never a sign-in.
    doc = signed_note.check(key, WORD, value, to=None, now=time.time() if now is None else now, longest=MAX_COOKIE)
    if doc is None:
        return None
    if not isinstance(doc.get("sub"), str) or not isinstance(doc.get("roles"), list):
        return None
    return {"id": doc["sub"], "name": str(doc.get("name") or doc["sub"]), "roles": [str(r) for r in doc["roles"]],
            "exp": doc["exp"], "iat": doc["iat"] if isinstance(doc.get("iat"), int) else 0}


class AwsIdentity(NamedTuple):
    """Who the person is in IAM Identity Center, as AWS said at sign-in. For End user services; the S3 tool gets
    the username's part before any @ too, for the names it suggests (docs/console-plugins.md)."""
    username: str  # "" when AWS did not send one
    groups: tuple[str, ...]
    groups_complete: bool


class _Entry(NamedTuple):
    owner: bytes
    issued: int
    expires: int
    deadline: float
    groups: tuple[str, ...] = ()
    aws: AwsIdentity | None = None  # kept here for the length of the sign-in, never in the cookie or on disk
    outside: bool = False  # made through the identity provider, not with the owner's password


class Sessions:
    """One console process. Keep only fingerprints and deadlines, never the bearer cookies."""

    def __init__(self, key: bytes, clock: Callable[[], float]):
        self.key = key
        self.clock = clock
        self.lock = threading.Lock()
        self.active: dict[bytes, _Entry] = {}
        self.next_cleanup = float("-inf")
        self.leaving: dict[str, bytes] = {}  # a browser on its way to the identity provider: the sign-in it had, ended by the new one
        self.providers = 0  # how many times the identity provider was changed
        # Told which sign-ins are left, by fingerprint, whenever some may have ended: what is kept beside one goes with it
        # (plugins/files_signin.py). Called with the lock held, so it must not come back here.
        self.on_gone: Callable[[set[bytes]], None] | None = None
        self.signed_in: Callable[[str, str], None] | None = None  # told the ID and name at each sign-in (people.py)

    def issue(self, person_id: str, name: str, roles: list[str], seconds: int, groups: Iterable[str] = (),
              aws: AwsIdentity | None = None, through: int | None = None) -> str:
        """groups: the directory groups the identity provider named, given back by check() as the person's "groups".
        through: for a sign-in through the identity provider, `providers` as it was before its answer was checked. When the
        provider was changed since, the cookie is good for nothing: the sign-in is not kept."""
        value = self._issue(person_id, name, roles, seconds, tuple(groups), aws, through)
        if self.signed_in is not None and (through is None or through == self.providers):
            self.signed_in(person_id, name)
        return value

    def _issue(self, person_id: str, name: str, roles: list[str], seconds: int, groups: tuple[str, ...],
               aws: AwsIdentity | None = None, through: int | None = None) -> str:
        with self.lock:
            now = int(self.clock())
            elapsed = time.monotonic()
            value = make(self.key, person_id, name, roles, seconds, now)
            owner = self.owner_of(person_id)
            if elapsed >= self.next_cleanup:
                self.active = {k: v for k, v in self.active.items() if v.expires > now and v.deadline > elapsed}
                self.next_cleanup = elapsed + 60
            if through is not None and through != self.providers:
                return value
            self.active[hashlib.sha256(value.encode()).digest()] = _Entry(owner, now, now + seconds, elapsed + seconds, groups, aws,
                                                                          through is not None)
            while len(self.active) > MAX_ACTIVE:  # a dict keeps its order: the first is the oldest sign-in
                del self.active[next(iter(self.active))]
            self._left()
            return value

    def _left(self) -> None:
        if self.on_gone is not None:
            self.on_gone(set(self.active))

    def leaves(self, browser: str, value: str | None) -> None:
        """This browser goes to the identity provider with this sign-in (None: with none that has to end). It stays good until came()."""
        held = self.held_as(value)
        with self.lock:
            self.leaving = {k: v for k, v in self.leaving.items() if v in self.active and k != browser}
            if held is not None:
                self.leaving[browser] = held[0]

    def came(self, browser: str) -> None:
        """This browser is signed in through the identity provider now: the sign-in it left with ends."""
        with self.lock:
            held = self.leaving.pop(browser, None)
            if held is not None and self.active.pop(held, None) is not None:
                self._left()

    def held_as(self, value: str | None) -> tuple[bytes, float] | None:
        """(the fingerprint of this sign-in, when it ends), or None when it is not one that stands."""
        if self.check(value) is None:
            return None
        key = hashlib.sha256((value or "").encode()).digest()
        with self.lock:
            entry = self.active.get(key)
            return (key, float(entry.expires)) if entry else None

    def open_groups(self) -> dict[bytes, tuple[str, ...]]:
        """The directory groups of everyone signed in now, as their newest sign-in named them, by owner_of(their ID)."""
        with self.lock:
            now, elapsed = self.clock(), time.monotonic()
            return {v.owner: v.groups for v in self.active.values() if v.expires > now and v.deadline > elapsed}

    def owner_of(self, person_id: str) -> bytes:
        """A person's fingerprint: what is kept beside a sign-in instead of their ID."""
        return hmac.digest(self.key, person_id.encode(), "sha256")

    def end(self, person_id: str) -> None:
        """Every sign-in of this person ends now."""
        owner = self.owner_of(person_id)
        with self.lock:
            self.active = {k: v for k, v in self.active.items() if v.owner != owner}
            self._left()

    def end_where(self, ended: Callable[[tuple[str, ...]], bool]) -> None:
        """Every sign-in through the identity provider whose groups are `ended` ends now."""
        with self.lock:
            self.active = {k: v for k, v in self.active.items() if not (v.outside and ended(v.groups))}
            self._left()

    def end_outside(self) -> None:
        """Another identity provider: every sign-in through the old one ends now, one whose answer is being checked too."""
        with self.lock:
            self.providers += 1
            self.active = {k: v for k, v in self.active.items() if not v.outside}
            self._left()

    def end_others(self, person_id: str) -> None:
        """Every sign-in but this person's ends now."""
        owner = self.owner_of(person_id)
        with self.lock:
            self.active = {k: v for k, v in self.active.items() if v.owner == owner}
            self._left()

    def aws_identity(self, value: str | None) -> AwsIdentity | None:
        """Who AWS said this sign-in is; None when it has ended, or was not through IAM Identity Center."""
        if self.check(value) is None:
            return None
        with self.lock:
            entry = self.active.get(hashlib.sha256((value or "").encode()).digest())
            return entry.aws if entry else None

    def check(self, value: str | None, *, sign_out: bool = False) -> dict[str, Any] | None:
        """The person of this cookie with their groups, or None when it has ended or was never given out here.
        sign_out: also ends every sign-in of that person."""
        if not value or len(value) > MAX_COOKIE or not value.isascii():
            return None
        fingerprint = hashlib.sha256(value.encode()).digest()
        with self.lock:
            entry = self.active.get(fingerprint)
            if entry is None:
                return None
            owner, issued, expires, deadline, groups = entry[:5]
            now = self.clock()
            if now >= expires or time.monotonic() >= deadline:
                del self.active[fingerprint]
                self._left()
                return None
            # A clock correction must not prevent revocation of a recognized cookie.
            if not sign_out and now < issued - 120:
                return None
            person = read(self.key, value, now)
            if person:
                person["groups"] = groups
            if sign_out and person:
                self.active = {k: v for k, v in self.active.items() if v.owner != owner}
                self._left()
            return person
