"""The API the app of End user services uses: /api/end-user/v1/, as end_user_api_v1.json describes it.

Every call proves two things. That it is the app: a note signed with the key in its key file, as the console's own calls to the tools are.
And who the person is: a pass, which the console made from their sign-in when it passed their request on (Passes). The app cannot name a
person: nothing it sends but the pass says who it is about.

There is one set of rules, not two. A call that is proved goes on to the address the console's own pages use, as that person's request, so
their role, the groups and the files' own checks are asked there as ever. What an admin switched off is refused here, for everybody.
"""

from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from typing import Any, Callable, NamedTuple

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import errors, own_page, signed_note
from .end_user_services import FILES_TOOL_AT, switched_off
from .plugins.client import PluginError
from .same_site import FROM_APP
from .session import COOKIE

BASE = "/api/end-user/v1"
APP_HEADER, PASS_HEADER = "X-Tidewater-App", "X-Tidewater-Pass"
APP_WORD, APP_ID, CONSOLE_ID = "v1-app", "tidewater-end-user-services", "tidewater-console"
PASS_SECONDS = 120
# Passes kept for one sign-in. The console makes one for each request to the app, and nobody clicks this often in two minutes; a fast
# script stops here instead of filling the memory. Counted per sign-in, so it can't push out anybody else's.
MOST_PASSES = 1000

LIST = "/api/v1/end-user-services"
SIGN_OUT = "/signin/sign-out"
# Each call, and the console's own address that answers it.
CALLS: dict[tuple[str, str], str] = {
    ("GET", "/sign-in-page"): BASE + "/sign-in-page", ("GET", "/me"): BASE + "/me", ("GET", "/page"): BASE + "/page",
    ("POST", "/sign-out"): SIGN_OUT, ("GET", "/can-use"): LIST, ("GET", "/kept"): own_page.API,
    **{("POST", f"/kept/{what}"): f"{own_page.API}/{what}" for what in ("pin", "folder", "clear")},
    ("GET", "/buckets/{bucket}/files"): FILES_TOOL_AT + "pages/buckets/{bucket}/files",
    **{("POST", f"/files/{what}"): f"{FILES_TOOL_AT}files/{what}" for what in ("download", "upload/start", "upload/finish", "upload/stop")},
    ("PUT", "/files/upload/part"): FILES_TOOL_AT + "files/upload/part",
    **{(method, f"/aws-sign-in{what}"): f"{FILES_TOOL_AT}aws-sign-in{what}"
       for method, what in (("GET", ""), ("POST", ""), ("POST", "/role"), ("POST", "/keep"), ("POST", "/end"))}}
BUCKET_FILES = re.compile(r"/buckets/([^/]+)/files")
NO_PERSON = frozenset({"/sign-in-page"})
WHILE_OFF = frozenset({"/sign-in-page", "/sign-out"})
NO_AWS_NAME = frozenset({"/me", "/sign-out"})  # also for the console's admin account, whom AWS does not know

NOT_THE_APP = "This address is for the app of End user services only."
REASONS: dict[str, tuple[int, str]] = {
    "app-key": (401, NOT_THE_APP), "sign-in": (401, errors.words(401)), "turned-off": (403, own_page.OFF),
    "aws-name": (403, own_page.NOT_KNOWN), "switched-off": (403, own_page.SWITCHED_OFF), "no-call": (404, "The console has no such address.")}


def _signed_by(secret: str, note: str, now: float) -> bool:
    """Whether this note was made with the key by the app, for this console, and is not over."""
    said = signed_note.check(secret.encode(), APP_WORD, note, to=CONSOLE_ID, now=now, ahead=60)  # a clock on another computer may be a little ahead
    return said is not None and said.get("sub") == APP_ID


class _Pass(NamedTuple):
    sign_in: str
    until: float


class Passes:
    """The short passes the app shows for a person. Kept in memory for two minutes, by fingerprint. A pass is worth no more than the sign-in
    it was made from, which is looked at again on every call: when that ends, so does the pass."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self.lock = threading.Lock()
        self.kept: dict[bytes, _Pass] = {}

    def make(self, sign_in: str) -> str:
        """sign_in: the value of the person's session cookie, which the caller has checked."""
        value, now = secrets.token_urlsafe(32), self.clock()
        with self.lock:
            self.kept = {k: v for k, v in self.kept.items() if v.until > now}
            theirs = [k for k, v in self.kept.items() if v.sign_in == sign_in]   # the oldest first, as they were put in
            for oldest in theirs[:max(0, len(theirs) - MOST_PASSES + 1)]:
                del self.kept[oldest]
            self.kept[hashlib.sha256(value.encode()).digest()] = _Pass(sign_in, now + PASS_SECONDS)
        return value

    def sign_in(self, value: str) -> str | None:
        """The session cookie this pass was made from, None when the pass is unknown or over. The caller still checks that sign-in."""
        with self.lock:
            found = self.kept.get(hashlib.sha256(value.encode("utf-8", "replace")).digest())
        return found.sign_in if found is not None and found.until > self.clock() else None


def refusal(reason: str) -> JSONResponse:
    """The answer for one of REASONS: its words for a person, its short name for the app."""
    status, words = REASONS[reason]
    # Refused before a body was read: the connection ends with the answer.
    return JSONResponse({"error": words, "reason": reason}, status_code=status, headers={"Connection": "close"})


def console_address(method: str, path: str) -> tuple[str, str] | None:
    """(the call as the contract names it, the console's own address for it), or None when there is no such call. path: without BASE."""
    bucket = BUCKET_FILES.fullmatch(path)
    call = "/buckets/{bucket}/files" if bucket else path
    to = CALLS.get((method, call)) if "{" not in path else None
    return None if to is None else (call, to.replace("{bucket}", bucket[1]) if bucket else to)


class EndUserApi:
    """ASGI middleware around the body limit and every route. secret: the app's key, or None while there is no app; asked on every call, so
    a new key counts at once. on, who, aws_who: as app.py has them. shown: what an admin chose (own_page.Shown)."""

    def __init__(self, app: ASGIApp, *, secret: Callable[[], str | None], passes: Passes, on: Callable[[], bool], who: own_page.Who,
                 aws_who: own_page.AwsWho, shown: own_page.Shown, clock: Callable[[], float] = time.time) -> None:
        self.app, self.secret, self.passes, self.on, self.who, self.aws_who, self.shown, self.clock = app, secret, passes, on, who, aws_who, shown, clock

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not (scope["path"] == BASE or scope["path"].startswith(BASE + "/")):
            await self.app(scope, receive, send)
            return
        found = await run_in_threadpool(self._proved, scope)
        if isinstance(found, str):
            await refusal(found)(scope, receive, send)
            return

        async def without_cookies(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                del headers["set-cookie"]  # the browser's cookies are between it and the console
            await send(message)
        await self.app(found, receive, without_cookies)

    def _proved(self, scope: Scope) -> Scope | str:
        """The request as the console's own address takes it, or why it is refused (REASONS)."""
        headers = Request(scope).headers
        if not self._is_app(headers.get(APP_HEADER, "")):
            return "app-key"
        found = console_address(scope["method"], scope["path"][len(BASE):])
        if found is None:
            return "no-call"
        call, to = found
        if call not in WHILE_OFF and not self.on():
            return "turned-off"
        sign_in = None if call in NO_PERSON else self.passes.sign_in(headers.get(PASS_HEADER, ""))
        # The app's own word on who it is, or on which page this came from, goes no further.
        kept = [(k, v) for k, v in scope["headers"] if k not in (b"cookie", b"origin", b"authorization", APP_HEADER.lower().encode(), PASS_HEADER.lower().encode())]
        if sign_in is not None:
            kept.append((b"cookie", f"{COOKIE}={sign_in}".encode()))
        inner: Scope = {**scope, "path": to, "raw_path": to.encode("utf-8"), "headers": kept, FROM_APP: True}
        if call in NO_PERSON:
            return inner
        request = Request(inner)
        if self.who(request) is None and not (call == "/sign-out" and sign_in is not None):  # signing out works also for who lost their groups
            return "sign-in"
        if call not in NO_AWS_NAME and self.aws_who(request)[1] is None:
            return "aws-name"
        return "switched-off" if switched_off(self.shown, scope["method"], to) else inner

    def _is_app(self, note: str) -> bool:
        try:
            secret = self.secret()
        except PluginError:  # its key file cannot be used
            return False
        return secret is not None and _signed_by(secret, note, self.clock())


def build_router(on: Callable[[], bool], who: own_page.Who, aws_who: own_page.AwsWho, shown: own_page.Shown, start: str,
                 is_admin: Callable[[dict[str, Any]], bool], ask: Callable[[dict[str, Any]], list[str]]) -> APIRouter:
    """The three calls no page of the console has. EndUserApi stands before them, so whoever gets here is the app. start: the address that
    starts a sign-in with AWS. ask: who gives this person access, when no help was named."""
    router = APIRouter()

    @router.get(BASE + "/sign-in-page")
    def sign_in_page() -> Any:
        return {"on": on(), "help": shown.help, "start": start, "console": "/signin/start"}

    @router.get(BASE + "/me")
    def me(request: Request) -> Any:
        person = who(request)
        if person is None:
            return refusal("sign-in")
        state, aws = aws_who(request)
        return {"name": person["name"], "username": (aws.username or None) if aws else None, "state": state, "console": is_admin(person)}

    @router.get(BASE + "/page")
    def page(request: Request) -> Any:
        person = who(request)
        if person is None:
            return refusal("sign-in")
        return {"help": shown.help, "message": shown.message, "ask": ask(person),
                "plugins": [{"id": p.id, "name": p.name, "line": p.line, "switches": {s.key: shown.allows(p.id, s.key) for s in p.switches}}
                            for p in shown.plugins.values() if shown.on(p.id)]}

    return router
