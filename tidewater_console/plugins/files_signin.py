"""Each person's own AWS sign-in for the Files page (contract section 4, "Files").

    GET  /api/v1/plugins/s3/aws-sign-in        where it stands: {"state": "out" | "code" | "role" | "in" | "ended" | "refused"}
    POST /api/v1/plugins/s3/aws-sign-in        a new code to allow on AWS's page: {"state": "code", "code", "link"}. {"change": true}:
                                               Change role; {"another": true}: Use another role, so the kept one is not used by itself
    POST /api/v1/plugins/s3/aws-sign-in/role   {"role", "keep"}: one of the roles AWS named, when it named more than one
    POST /api/v1/plugins/s3/aws-sign-in/keep   Keep this role, and Cancel while changing it: the sign-in there was goes on
    POST /api/v1/plugins/s3/aws-sign-in/end    Sign out of AWS, and Cancel on the page with the code

IAM Identity Center's device code (aws_signin.DeviceSignIn), for the account the S3 tool is connected to and a role that
AWS says this person has there. The short-lived access is kept in this object only, under the console sign-in it was made
in: never on disk, in a log, an error, an answer or the browser. It is dropped at Sign out of AWS, when the console
sign-in ends for any reason (session.Sessions.on_gone) and when AWS's time for it is over. What AWS gave to ask for it
(the Identity Center token) is dropped as soon as the access is here, so nothing is renewed: the person signs in again. While they
pick a role it waits, PICK_SECONDS at most.

A code can be sent to somebody else, and whoever presses Allow gives their own access to the one who asked. So for a person who
signed in to the console with AWS, AWS is asked whose access it is (STS) before it is kept, and before the names of several roles are
shown, and another person's is dropped. For
the owner's password and other sign-ins there is no AWS name to compare with.

"Use this role next time too" keeps the role's name alone, for that person and that AWS account (KeptRoles). A sign-in that changes the
role stands beside the one in use (self.changing) and takes its place only when its access is here.

It goes to the tool with the id "s3" and to no other, on a bucket's files page and the five files calls only, over
loopback or https (header_for; plugins/client.py holds the same rule for the header). Tidewater's own role is never used
in its place.
"""

from __future__ import annotations

import hashlib
import json
import logging
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from .. import base64url
from ..aws_org import Aws
from ..aws_signin import ACCOUNT, ROLE, SignInError
from ..firstrun import state as kept_file
from .client import AWS_SIGN_IN_HEADER, FILES_TOOLS
from .registry import Plugin, private_way

log = logging.getLogger("tidewater_console.plugins")
ROLES_FILE = "files-roles.json"
PICK_SECONDS = 600              # how long AWS's token may wait for the person to pick a role; it reaches all their accounts
MAX_KEPT = 400                  # people times accounts; past this the one kept longest ago is forgotten

# The words of these states; the page with the code and the first page are the mockup's (web/src/components/blocks/files-sign-in.tsx).
ENDED = "Your AWS sign-in has ended."
EXPIRED = "The code ran out before it was allowed in AWS."
DENIED = "AWS did not allow the sign-in."
NO_ACCESS = "Your AWS sign-in has no access to the AWS account these buckets are in. Ask whoever manages AWS for you."
NO_ACCOUNT = "The console could not find out which AWS account these buckets are in. Try again in a minute."
NOT_A_ROLE = "Pick one of the roles AWS gives you."
NOT_NOW = "Sign in to AWS again."
NOT_PICKED = "No role was picked in time. Sign in to AWS again."
SOMEBODY_ELSE = "This was allowed in AWS by somebody else, so it was not used. Sign in to AWS with your own sign-in."
NOT_KNOWN_WHOSE = "AWS didn't say whose sign-in this is. Tidewater didn't use it. Try again in a minute."
MARKS = ("no_address", "role", "change_role")     # under a files page's sign_in, from the console only
LEAST = "ReadOnlyAccess"          # AWS's own name for the role that can only look
NOT_PRIVATE = ("{name} runs on another machine and its address does not start with https://, so the console does not send it "
               "your AWS sign-in.")


def files_page(key: str) -> bool:
    """Whether this page address is a bucket's files page: the only page the sign-in goes with."""
    parts = [s for s in key.split("/") if s]
    return len(parts) == 3 and parts[0] == "buckets" and parts[2] == "files"


class KeptRoles:
    """The role each person asked to use next time: {"roles": {person and account, as a fingerprint: the role's name}}, nothing else.
    folder None: nothing is kept. A file that cannot be read or written stops no sign-in: the person is asked again."""

    def __init__(self, folder: Path | None) -> None:
        self.path = folder / ROLES_FILE if folder is not None else None
        self.lock = threading.Lock()

    @staticmethod
    def _key(person: str, account: str) -> str:
        return hashlib.sha256(json.dumps([person, account]).encode()).hexdigest()[:40]

    def _read(self) -> dict[str, str]:
        if self.path is None:
            return {}
        try:
            roles = (kept_file.read(self.path) or {}).get("roles")
        except kept_file.StateError as e:
            log.warning("the roles kept for the Files page cannot be read: %s", e)
            return {}
        return {k: v for k, v in roles.items() if isinstance(v, str) and ROLE.fullmatch(v)} if isinstance(roles, dict) else {}

    def get(self, person: str, account: str) -> str:
        """The role this person asked to use next time in this AWS account, "" for none."""
        return self._read().get(self._key(person, account), "") if person and ACCOUNT.fullmatch(account) else ""

    def any(self) -> bool:
        """Whether anything is kept at all: without it there is no need to ask the tool for its account."""
        return bool(self._read())

    def put(self, person: str, account: str, role: str) -> None:
        """role "": forget it."""
        if self.path is None or not person:
            return
        with self.lock:
            roles = self._read()
            before = roles.pop(self._key(person, account), "")
            if not role and not before:
                return
            if role:
                roles[self._key(person, account)] = role    # last: the first is the one kept longest ago
            self._write(dict(list(roles.items())[-MAX_KEPT:]))

    def clear(self) -> None:
        """Another identity provider: its people are other people."""
        with self.lock:
            if self._read():
                self._write({})

    def _write(self, roles: dict[str, str]) -> None:
        assert self.path is not None
        try:
            kept_file.folder(self.path.parent)
            kept_file.write_bytes(self.path, json.dumps({"v": 1, "roles": roles}, separators=(",", ":")).encode())
        except OSError as e:
            log.warning("the role for the Files page could not be kept (%s)", type(e).__name__)


@dataclass(repr=False)
class _Own:
    """One console sign-in's AWS sign-in. Never printed."""

    until: float                    # when the console sign-in ends
    account: str = ""
    username: str = ""              # their name in AWS, when they signed in to the console with it
    signin: Any = None              # the device code, then AWS's token, until the access is here
    code: dict[str, str] = field(default_factory=dict)
    roles: list[str] = field(default_factory=list)
    header: str = ""                # the access, as the tool reads it
    ends: float = 0.0
    pick_by: float = 0.0            # while a role is to be picked: when AWS's token is dropped
    state: str = "code"
    words: str = ""
    why: str = ""                   # "someone-else" or "not-known": the refusals with a page of their own
    person: str = ""                # the console person, for the role to keep
    role: str = ""                  # the role in use, once the access is here
    in_use: str = ""                # Change role: the role of the sign-in there is
    several: bool = False           # AWS named more than one role
    another: bool = False           # the kept role is not used by itself: the person asked to pick
    gone: str = ""                  # the role used last time, when AWS names it no more
    lock: threading.Lock = field(default_factory=threading.Lock)
    timer: threading.Timer | None = None

    def __repr__(self) -> str:
        return "_Own(hidden)"

    def wipe(self, state: str = "gone", words: str = "") -> None:
        """Forgets every secret of this sign-in and stops its timer. state and words: what the page then says about it."""
        if self.signin is not None:
            self.signin.drop()
        if self.timer is not None:
            self.timer.cancel()
        self.signin, self.timer, self.header, self.code, self.roles = None, None, "", {}, []
        self.state, self.words, self.gone, self.role = state, words, "", ""
        self.why = {SOMEBODY_ELSE: "someone-else", NOT_KNOWN_WHOSE: "not-known"}.get(words, "")


class FilesSignIns:
    """make_signin: a new device sign-in; None in sample mode, where nothing is offered. ready: whether the console knows the team's AWS
    sign-in address now (team_aws.py). kept: the roles to use next time."""

    def __init__(self, make_signin: Callable[[], Any] | None, account_of: Callable[[Plugin], str],
                 clock: Callable[[], float] = time.time, ready: Callable[[], bool] = lambda: True, kept: KeptRoles | None = None) -> None:
        self.make_signin, self.account_of, self.clock, self.ready = make_signin, account_of, clock, ready
        self.kept = kept or KeptRoles(None)
        self.own: dict[bytes, _Own] = {}
        self.changing: dict[bytes, _Own] = {}   # Change role: the new sign-in, until it takes the place of the one in own
        self.lock = threading.Lock()

    def for_tool(self, p: Plugin) -> bool:
        """Whether this tool's files pages work with a sign-in of the person's own, with an address or not yet."""
        return self.make_signin is not None and p.id in FILES_TOOLS and bool((p.registration or {}).get("token_file"))

    def offered(self, p: Plugin) -> bool:
        """Whether the person can sign in for this tool now: it works with such a sign-in, and the address to sign in at is known."""
        return self.for_tool(p) and self.ready()

    # ------------------------------------------------------------------ what the page asks

    def look(self, key: bytes, person: str = "", p: Plugin | None = None) -> dict[str, Any]:
        """Where it stands. Asks AWS whether the code was allowed, at most as often as AWS said. person and p: with nobody signed in, the
        role kept for them is named ("like last time")."""
        x = self._now(key)
        if x is not None:
            with x.lock:
                self._late(x)
                if x.state == "code" and x.signin is not None:
                    self._poll(key, x)
                now = self._shown(x)
                if self._is_change(key, x):
                    now["changing"] = True
        else:
            now = {"state": "out"}
        if now["state"] not in ("code", "role") and p is not None and not now.get("changing"):
            role = self.kept.get(person, self.account_of(p)) if self.kept.any() else ""
            now.update({"role": role} if role else {})
        return now

    def in_use(self, key: bytes) -> dict[str, Any]:
        """For the line above the files: the role in use, and whether there is another to change to."""
        x = self._get(key)
        return {"role": x.role, "change_role": x.several} if x is not None and x.header and x.role else {}

    def start(self, key: bytes, until: float, p: Plugin, username: str = "", person: str = "", change: bool = False,
              another: bool = False) -> dict[str, Any]:
        """A new code. The sign-in there was before is dropped first, except to change the role: it then goes on until the new one is
        here. username: who AWS said this person is when they signed in to the console, "" when it did not: only that person's
        access is then taken. person: who they are here."""
        assert self.make_signin is not None
        before = self._get(key)
        another = another or change
        change = change and before is not None and bool(before.header)
        if change:
            self.keep(key)
        else:
            self.end(key)
        if not private_way((p.registration or {}).get("base_url", "")):
            raise SignInError(NOT_PRIVATE.format(name=p.name))
        account = self.account_of(p)
        if not account:
            raise SignInError(NO_ACCOUNT)
        signin = self.make_signin()
        if signin is None:      # the address was taken away since
            raise SignInError(NOT_NOW)
        x = _Own(until=until, account=account, username=username, signin=signin, person=person, another=another,
                 in_use=before.role if change and before is not None else "")
        got = x.signin.start()
        x.code = {"code": str(got["user_code"]), "link": got["link"]}
        place = self.changing if change else self.own
        with self.lock:
            twice = place.get(key)
            place[key] = x
        if twice is not None:       # pressed twice at once: the last one counts
            twice.wipe()
        self._time(key, x, until)
        return {**self._shown(x), **({"changing": True} if change else {})}

    def pick(self, key: bytes, role: Any, keep: bool | None = None) -> dict[str, Any]:
        """keep: use this role next time too; False forgets the kept one, None leaves it."""
        x = self._now(key)
        if x is None:
            raise SignInError(NOT_NOW)
        with x.lock:
            if self._late(x):
                raise SignInError(NOT_PICKED)
            if x.state != "role" or x.signin is None:
                raise SignInError(NOT_NOW)
            if not isinstance(role, str) or role not in x.roles:
                raise SignInError(NOT_A_ROLE)
            self._take(key, x, role)
            if x.state == "in" and keep is not None:
                self.kept.put(x.person, x.account, role if keep else "")
            return {**self._shown(x), **({"changing": True} if self._is_change(key, x) else {})}

    def keep(self, key: bytes) -> dict[str, Any]:
        """The role is not changed after all: only the sign-in that would have changed it is dropped."""
        with self.lock:
            x = self.changing.pop(key, None)
        if x is not None:
            x.wipe()
        return self.look(key)

    def end(self, key: bytes) -> None:
        """Signs out of AWS here: the sign-in in use and a change of role under way are both dropped."""
        with self.lock:
            both = [self.own.pop(key, None), self.changing.pop(key, None)]
        for x in both:
            if x is not None:
                x.wipe()

    def ended(self, key: bytes, header: str) -> None:
        """The tool says AWS takes this access no more. header: the one that was sent, so a newer sign-in stays."""
        x = self._get(key)
        if x is not None and header and x.header == header:
            x.wipe("ended", ENDED)

    def keep_only(self, alive: set[bytes]) -> None:
        """Console sign-ins ended: what was kept under them goes (session.Sessions.on_gone)."""
        with self.lock:
            gone = [kept.pop(k) for kept in (self.own, self.changing) for k in list(kept) if k not in alive]
        for x in gone:
            x.wipe()

    # ------------------------------------------------------------------ what goes to the tool

    def header_for(self, key: bytes | None, p: Plugin) -> str:
        """The value of X-Tidewater-Aws-Sign-In for this tool, "" for none."""
        if key is None or not self.offered(p) or not private_way((p.registration or {}).get("base_url", "")):
            return ""
        x = self._get(key)
        return x.header if x is not None else ""

    # ------------------------------------------------------------------ inside

    def _get(self, key: bytes) -> _Own | None:
        with self.lock:
            x = self.own.get(key)
        if x is not None and x.header and self.clock() >= x.ends:
            x.wipe("ended", ENDED)
        return x

    def _now(self, key: bytes) -> _Own | None:
        """The one the page is about: the change of role under way, else the sign-in there is."""
        with self.lock:
            x = self.changing.get(key)
        return x if x is not None else self._get(key)

    def _is_change(self, key: bytes, x: _Own) -> bool:
        with self.lock:
            return self.changing.get(key) is x

    def _here(self, key: bytes, x: _Own) -> bool:
        """Still the one kept: not signed out while AWS was asked."""
        with self.lock:
            return self.own.get(key) is x or self.changing.get(key) is x

    def _settle(self, key: bytes, x: _Own) -> bool:
        """Its access is here: a change of role takes the place of the sign-in there was. False when it was dropped meanwhile."""
        with self.lock:
            if self.changing.get(key) is not x:
                return self.own.get(key) is x
            del self.changing[key]
            before = self.own.get(key)
            self.own[key] = x
        if before is not None:
            before.wipe()
        return True

    def _late(self, x: _Own) -> bool:
        """No role was picked in time: AWS's token goes. Called with x.lock held."""
        if x.state != "role" or self.clock() < x.pick_by:
            return False
        x.wipe("refused", NOT_PICKED)
        return True

    def _time(self, key: bytes, x: _Own, at: float) -> None:
        """Out of memory at that time, also when nobody asks again."""
        def over() -> None:
            if self.clock() >= x.until:
                if self._here(key, x):
                    self.end(key)
            elif x.header:
                if self.clock() >= x.ends:      # not the access that came just as the time to pick was over
                    x.wipe("ended", ENDED)
            else:
                with x.lock:
                    self._late(x)
        if x.timer is not None:
            x.timer.cancel()
        x.timer = threading.Timer(max(0.0, at - self.clock()) + 1, over)
        x.timer.daemon = True
        x.timer.start()

    @staticmethod
    def _shown(x: _Own) -> dict[str, Any]:
        """Never the access, AWS's token or the account."""
        return {"state": x.state if x.state != "gone" else "out", **(x.code if x.state == "code" else {}),
                **({"roles": list(x.roles)} if x.state == "role" else {}), **({"message": x.words} if x.words else {}),
                **({"why": x.why} if x.why else {}),
                **({k: v for k, v in (("gone", x.gone), ("in_use", x.in_use)) if v} if x.state == "role" else {})}

    def _poll(self, key: bytes, x: _Own) -> None:
        signin = x.signin
        try:
            now = signin.poll()
            if now == "pending":
                return
            if now != "done":
                x.wipe("refused", DENIED if now == "denied" else EXPIRED)
                return
            roles = signin.roles_in(x.account)
            last = x.in_use or self.kept.get(x.person, x.account)
            gone = last if roles and last not in roles else ""
            role = last if last in roles and not x.another else roles[0] if len(roles) == 1 and not gone else ""
            # Whose they are comes before any of their names is kept or shown: another person's roles are not this one's to read.
            why = _whose_roles(x, roles) if roles and not role and x.username else ""
            if not self._here(key, x):  # signed out while AWS was asked
                signin.drop()
                x.wipe()
            elif why:
                x.wipe("refused", why)
            elif not roles:
                x.wipe("refused", NO_ACCESS)
            elif role:
                x.several = len(roles) > 1
                self._take(key, x, role)
            else:
                x.roles, x.several, x.gone, x.state = roles, len(roles) > 1, gone, "role"
                x.pick_by = min(x.until, self.clock() + PICK_SECONDS)
                self._time(key, x, x.pick_by)
                if gone and self.kept.get(x.person, x.account) == gone:
                    self.kept.put(x.person, x.account, "")
        except SignInError as e:
            if signin.signed_in or "ended" in e.plain:
                x.wipe("refused", said(e))
            # else AWS did not answer whether the code was allowed: asked again at the next look

    def _take(self, key: bytes, x: _Own, role: str) -> None:
        signin = x.signin
        if signin is None:
            return
        try:
            got = signin.credentials(x.account, role)
        except SignInError as e:
            x.wipe("refused", said(e))
            return
        if x.username and (why := _not_theirs(x.username, got, signin)):
            x.wipe("refused", why)
            return
        ends = min(x.until, _at(got.get("expires_at")) or x.until)
        if ends <= self.clock():
            x.wipe("ended", ENDED)
            return
        doc = {k: got[k] for k in ("access_key_id", "secret_access_key", "session_token")}
        if got.get("expires_at"):
            doc["expires"] = got["expires_at"]
        signin.drop()
        x.signin, x.code, x.roles, x.ends, x.state, x.role, x.gone = None, {}, [], ends, "in", role, ""
        x.header = "v1." + base64url.encode(json.dumps(doc, separators=(",", ":")).encode())
        if self._settle(key, x):
            self._time(key, x, ends)
        else:   # signed out while AWS was asked
            x.wipe()


def _whose_roles(x: _Own, roles: list[str]) -> str:
    """Why these roles are not this person's, "" when they are. Short-lived access for one of them, the one that can do least when it is
    there, is asked for only to ask AWS whose it is, and is not kept. No answer is no."""
    try:
        got = x.signin.credentials(x.account, LEAST if LEAST in roles else roles[0])
    except SignInError:
        return NOT_KNOWN_WHOSE
    return _not_theirs(x.username, got, x.signin)


def _not_theirs(username: str, got: dict[str, str], signin: Any) -> str:
    """Why this access is not this person's, "" when it is. No answer is no."""
    try:
        name = Aws(got, signin.region, signin.http, signin.clock).user_name()
    except SignInError:
        name = ""
    if not name:
        return NOT_KNOWN_WHOSE
    return "" if name.casefold() == username.casefold() else SOMEBODY_ELSE


def said(e: SignInError) -> str:
    """A sign-in's own words, as a sentence."""
    return e.plain[:1].upper() + e.plain[1:].rstrip(".") + "."


def _at(stamp: Any) -> float:
    try:
        return datetime.fromisoformat(stamp.replace("Z", "+00:00")).timestamp()
    except (AttributeError, ValueError):
        return 0.0


def header(value: str) -> dict[str, str]:
    """The request header that carries the sign-in to the tool; none for an empty value."""
    return {AWS_SIGN_IN_HEADER: value} if value else {}
