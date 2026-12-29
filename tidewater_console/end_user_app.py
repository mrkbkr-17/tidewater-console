"""The app of End user services: whether it is installed, and passing /end-user-services on to it.

The app is a package of its own, runs as its own user and listens on this computer only. The console keeps the address, the certificate and
the sign-in, so people open one address and AWS knows one application. The app's package says where it listens in end-user-app.json, beside
the folder of the tools' files and in the same form (plugins/registry.py). Without that file, or with an app too old for this console, the
console has no such pages: its own say that the app isn't installed.

What goes to the app and what comes back is an allowed list, written down in end_user_api_v1.json: no cookie either way.
"""

from __future__ import annotations

import logging
import time
from pathlib import Path
from typing import Any, Callable

import anyio
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response

from . import errors, session
from .end_user_api import APP_ID, PASS_HEADER, Passes
from .limits import loads
from .own_page import OFF, Who
from .plugins.client import PluginError, address_on, exchange, read_token
from .plugins.registry import check_registration, read_registration
from .signin.web import END_USER_PAGE, OWN_DOOR

log = logging.getLogger("tidewater_console")

FILE, REGISTERED_AS = "end-user-app.json", "end-user-services"
SPEAKS = 1  # the version of the API this console has (end_user_api_v1.json)
MISSING, OLD, SILENT, READY = "missing", "old", "silent", "ready"
ASK_EVERY = 10.0  # seconds what the app said of itself counts
ASK_WAIT = 2.0
MAX_ANSWER = 16 * 1024 * 1024  # bytes: the app's own scripts are the largest thing it sends
AT_ONCE = 40  # requests waiting for the app. Threads of their own: the app asks the console meanwhile, which needs the usual ones
METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"]
TO_APP = ("accept", "accept-language", "content-type", "if-none-match", "user-agent", "x-tidewater-once", "x-tidewater-sha256")
FROM_APP = ("cache-control", "content-disposition", "content-language", "content-type", "etag", "last-modified", "location", "retry-after", "vary")

NOT_YET = {MISSING: "Install the End user services app first. Then you can turn this on.",
           OLD: "Update the End user services app first. Then you can turn this on."}
STOPPED = "End user services isn’t answering"
STOPPED_LINE = "Try again in a minute. If it stays like this, tell the person who runs Tidewater."


class EndUserApp:
    """file: the app's registration, None where no tools' folder is set."""

    def __init__(self, file: Path | None, clock: Callable[[], float] = time.monotonic) -> None:
        self.file, self.clock = file, clock
        self.said: tuple[str, float, str] | None = None  # (where it was asked, until when that counts, its state)
        self.problem = ""

    def registration(self) -> dict[str, Any] | None:
        """Read at every use, so an app that was just installed or taken away counts at once."""
        if self.file is None or not self.file.is_file():
            return None
        doc, why = read_registration(self.file)
        reg, problems = (None, [why]) if why else check_registration(doc, REGISTERED_AS)
        if reg is not None and not reg["token_file"]:  # a tool on this computer may go without a key, the app never
            reg, problems = None, ["token_file is needed"]
        problem = "; ".join(problems)
        if problem and problem != self.problem:
            log.warning("the app of End user services can't be used: %s", problem)
        self.problem = problem
        return reg

    def secret(self) -> str | None:
        """The app's key. Raises PluginError when its file cannot be used."""
        reg = self.registration()
        return None if reg is None else read_token(reg["token_file"])

    def state(self) -> str:
        """MISSING, OLD, SILENT or READY; the app itself is asked at most every ASK_EVERY seconds."""
        reg = self.registration()
        if reg is None:
            return MISSING
        now = self.clock()
        if self.said is None or self.said[0] != reg["base_url"] or self.said[1] <= now:
            self.said = (reg["base_url"], now + ASK_EVERY, self._ask(reg))
        return self.said[2]

    @staticmethod
    def _ask(reg: dict[str, Any]) -> str:
        try:
            status, _, raw = exchange("GET", reg["base_url"] + "/app.json", {"Accept": "application/json"}, None, ASK_WAIT, reg.get("account"))
            doc = loads(raw) if status == 200 else None
        except (PluginError, ValueError):
            return SILENT
        if not isinstance(doc, dict) or doc.get("id") != APP_ID:
            return SILENT
        return READY if isinstance(doc.get("api"), list) and SPEAKS in doc["api"] else OLD

    def draws(self) -> bool:
        """Whether the app has the pages. One that is stopped still has them: people then read that it isn't answering, and the
        console's older pages don't come and go with it."""
        return self.state() in (READY, SILENT)

    def not_yet(self) -> str:
        """Why End user services can't be turned on with the app as it is, "" when it can."""
        return NOT_YET.get(self.state(), "")


def _own_address(location: str) -> bool:
    return location.startswith("/") and not location.startswith("//") and "\\" not in location and location.isprintable()


def build_router(app: EndUserApp, passes: Passes, on: Callable[[], bool], who: Who, sessions: session.Sessions, wait: Callable[[], float],
                 without_app: Callable[[Request], Response], sign_out: Callable[[Response], None]) -> APIRouter:
    """wait: seconds the app may take. without_app: the console's own sign-in page. sign_out: takes the console's cookies off the browser."""
    router = APIRouter()
    threads = anyio.CapacityLimiter(AT_ONCE)

    def stopped(request: Request, e: PluginError) -> Response:
        log.warning("the app of End user services: %s", e.plain)
        if errors.wants_page(request):
            return errors.plain_page(STOPPED, f'<p>{STOPPED_LINE}</p><p><a href="{OWN_DOOR}">Try again</a></p>', 502)
        return JSONResponse({"error": f"{STOPPED}. {STOPPED_LINE}"}, status_code=502)

    def passed_on(request: Request, body: bytes) -> Response:
        path = (request.scope.get("raw_path") or request.scope["path"].encode()).split(b"?")[0].decode("latin-1")
        if not path.startswith("/"):  # written as %2F it still finds this route, and no browser sends it so
            return JSONResponse({"error": errors.words(400)}, status_code=400)
        reg = app.registration()
        if not on() or reg is None or not app.draws():
            if request.scope["path"] == OWN_DOOR and request.method == "GET":
                return without_app(request)
            if request.method == "GET":  # that page says when it is off
                return RedirectResponse(END_USER_PAGE, 303)
            return JSONResponse({"error": OFF} if not on() else {"error": errors.words(404)}, status_code=404 if on() else 403)
        headers = {k: request.headers[k] for k in TO_APP if k in request.headers}
        sign_in = request.cookies.get(session.COOKIE)
        if sign_in and who(request) is not None:
            headers[PASS_HEADER] = passes.make(sign_in)
        address = address_on(reg["base_url"], path, (request.scope.get("query_string") or b"").decode("latin-1"))
        try:
            status, got, raw = exchange(request.method, address, headers, body or None, wait(), reg.get("account"), most=MAX_ANSWER)
        except PluginError as e:
            return stopped(request, e)
        if len(raw) > MAX_ANSWER or not 200 <= status < 600:
            return stopped(request, PluginError(502, "it sent an answer the console cannot use"))
        kept = {k.lower(): v for k, v in got if k.lower() in FROM_APP}
        if not _own_address(kept.get("location", "/")):
            del kept["location"]
        answer = Response(raw, status, kept)
        if PASS_HEADER in headers and sessions.check(sign_in) is None:  # the app signed them out, and it can't take the cookies away
            sign_out(answer)
        return answer

    async def door(request: Request) -> Response:
        body = await request.body()
        return await anyio.to_thread.run_sync(passed_on, request, body, limiter=threads)

    router.add_api_route(OWN_DOOR, door, methods=METHODS)
    router.add_api_route(OWN_DOOR + "/{rest:path}", door, methods=METHODS)
    return router
