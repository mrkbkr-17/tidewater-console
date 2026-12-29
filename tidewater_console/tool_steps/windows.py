"""Which Tidewater window goes on when AWS sends the person back.

A page that waits for AWS says so every few seconds. When AWS's link opens another window, that one is sent to a small page of the web
app (/app/setup/back), and the window the person started from takes the setup over: it is told here, whatever address it is open at.
Kept in memory only: after a restart, and with no window waiting, AWS's link leads where it always did.

    POST /api/v1/setup/windows              a waiting page: {at, id, every, used, last}, or one that went on: {landing, id}
    GET  /api/v1/setup/windows/{landing}    the page AWS came back to asks how it went; answers without a sign-in, and then says no more
                                            than whether another window took over, and {unfinished: true} when AWS's link could not be
                                            used for a tool's connection. Signed in: also {tool: {id, name}}, when it was a tool's
    POST /api/v1/setup/windows/{landing}    that page goes on itself: {id, instead}; instead true: also when another window has taken over

Nothing here asks AWS or a tool, or changes where a setup stands.
"""

from __future__ import annotations

import re
import secrets
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response

from ..errors import error
from ..limits import json_object

BACK_PAGE = "/app/setup/back"
BUDGET, SIGN_IN, NEW_ACCOUNT = "budget", "sign-in", "new-account"   # beside these, a place is a tool's id
LIVE_SECONDS = 75.0        # a browser lets a page out of sight ask once a minute
SOON_SECONDS = 6.0         # a window that asks again within this is worth waiting for
LANDING_SECONDS = 600.0
FIRST_SAY = 15.0           # the window used last has this long to take over, then any other that waits may
MOST = 200
WORD = re.compile(r"[A-Za-z0-9_-]{1,80}")
UNFINISHED = re.compile(r"#(?:paste|other-account)[a-z-]*$")   # where a link that did not finish a connection leads; as in web/src/lib/one-window.ts


@dataclass
class Window:
    """A page that waits for AWS."""

    at: str
    who: dict[str, Any]
    browser: str           # the value of a sign-in under way in that browser (signin/web.py), "" without one
    seen: float
    used: float            # when the person was last in it
    every: float


@dataclass
class Landing:
    """One return from AWS, and which window goes on with it."""

    at: str
    to: str
    when: float
    chosen: str            # the waiting window used last
    waiting: frozenset[str]
    taker: str = ""
    by_page: bool = False  # the page AWS came back to went on itself, or a window whose person asked for it


class Windows:
    """The waiting pages and the returns from AWS, in memory."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self.lock = threading.Lock()
        self.windows: dict[str, Window] = {}
        self.landings: dict[str, Landing] = {}

    def _tidy(self) -> float:
        now = self.clock()
        self.windows = {k: w for k, w in self.windows.items() if now - w.seen <= LIVE_SECONDS}
        self.landings = {k: x for k, x in self.landings.items() if now - x.when <= LANDING_SECONDS}
        return now

    def _waiting(self, at: str, who: str | None, browser: str | None) -> list[str]:
        """The windows that wait there, the one the person used last first."""
        found = [k for k, w in self.windows.items() if w.at == at and (who is None or w.who["id"] == who) and (browser is None or (browser and w.browser == browser))]
        return sorted(found, key=lambda k: self.windows[k].used, reverse=True)

    def waiter(self, at: str) -> dict[str, Any] | None:
        """Who waits there: the person of the window used last."""
        with self.lock:
            self._tidy()
            found = self._waiting(at, None, None)
            return self.windows[found[0]].who if found else None

    def landed(self, at: str, to: str, who: str | None = None, browser: str | None = None) -> str:
        """AWS brought the person back. Where the browser goes: `to` when no window waits, else the small page. who, browser: only that
        person's windows, only that browser's."""
        with self.lock:
            now = self._tidy()
            found = self._waiting(at, who, browser)
            if not found:
                return to
            if len(self.landings) >= MOST:
                self.landings.pop(min(self.landings, key=lambda k: self.landings[k].when))
            name = secrets.token_urlsafe(24)
            self.landings[name] = Landing(at, to, now, found[0], frozenset(found))
            return f"{BACK_PAGE}?landing={name}"

    def waits(self, at: str, name: str, who: dict[str, Any], browser: str = "", used: bool = False, every: float = 2.0, last: bool = False) -> dict[str, Any]:
        """A waiting page asks. {"goes_on": landing, "to"}: it takes over. {"over": landing}: another window did. {}: nothing yet."""
        with self.lock:
            now = self._tidy()
            old = self.windows.get(name)
            if old is None and len(self.windows) >= MOST:
                return {}
            for key, x in sorted(self.landings.items(), key=lambda i: i[1].when, reverse=True):
                if x.at != at or name not in x.waiting:
                    continue
                if not x.taker and (name == x.chosen or now - x.when > FIRST_SAY):
                    x.taker = name
                if x.taker:
                    self.windows.pop(name, None)
                    return {"goes_on": key, "to": x.to} if x.taker == name else {"over": key}
                break
            if last:
                self.windows.pop(name, None)
            else:
                self.windows[name] = Window(at, who, browser, now, now if used or old is None else old.used, every)
            return {}

    def went_on(self, landing: str, name: str) -> dict[str, Any]:
        """The window that took over asks whether it still is the one."""
        with self.lock:
            self._tidy()
            x = self.landings.get(landing)
            return {"over": landing} if x is not None and x.taker != name else {}

    def look(self, landing: str) -> dict[str, Any] | None:
        """For the page AWS came back to: whether another window took over, and whether one is expected to soon. None: it is over."""
        with self.lock:
            now = self._tidy()
            x = self.landings.get(landing)
            if x is None:
                return None
            w = self.windows.get(x.chosen)
            return {"taken": bool(x.taker) and not x.by_page, "soon": w is not None and w.seen + w.every - now <= SOON_SECONDS,
                    **({"unfinished": True} if UNFINISHED.search(x.to) else {})}

    def place(self, landing: str) -> str:
        """What AWS brought the person back for: a tool's id, "budget", "sign-in" or "new-account"; "" when it is over."""
        with self.lock:
            x = self.landings.get(landing)
            return x.at if x else ""

    def here(self, landing: str, name: str, instead: bool) -> dict[str, Any] | None:
        """The page AWS came back to goes on itself. {"taken": true}: another window was first, and the person did not ask for it."""
        with self.lock:
            self._tidy()
            x = self.landings.get(landing)
            if x is None:
                return None
            if x.taker and not x.by_page and not instead:
                return {"taken": True}
            x.taker, x.by_page = name, True
            return {"to": x.to}


def on_to(windows: Windows, at: str, answer: Response, who: dict[str, Any] | None) -> Response:
    """AWS's link was looked at and `answer` leads on: to the small page instead, when a window of this person waits. who None: nobody is
    signed in here, and the window that waits is whose setup it is."""
    to = answer.headers.get("location", "")
    if not at or not to.startswith("/app/"):
        return answer
    return RedirectResponse(windows.landed(at, to, who["id"] if who else None), status_code=303)


def add_routes(router: APIRouter, windows: Windows, person_or_error: Callable[[Request], Any], browser_of: Callable[[Request], str],
               tool_name: Callable[[str], str] = lambda tool: "") -> None:
    """The routes. browser_of: the mark of a sign-in under way in that browser; tool_name: a tool's name as the menu has it."""
    @router.post("/api/v1/setup/windows")
    async def waits(request: Request) -> Any:
        person = person_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        body = await json_object(request)
        if isinstance(body, JSONResponse):
            return body
        name, at, landing, every = body.get("id"), body.get("at"), body.get("landing"), body.get("every")
        if not isinstance(name, str) or not WORD.fullmatch(name):
            return error(422, "id must be this window's own", {"id": "letters and digits"})
        if isinstance(landing, str):
            return windows.went_on(landing, name)
        if not isinstance(at, str) or not WORD.fullmatch(at):
            return error(422, "at must say what the window waits for", {"at": "a tool, budget, sign-in or new-account"})
        pace = float(every) if isinstance(every, (int, float)) and not isinstance(every, bool) and 0 < every <= 60 else 60.0
        return windows.waits(at, name, person, browser_of(request), body.get("used") is True, pace, body.get("last") is True)

    @router.get("/api/v1/setup/windows/{landing}")
    def look(landing: str, request: Request) -> Any:
        found = windows.look(landing)
        if found is None:
            return error(404, "This is over.")
        if isinstance(person_or_error(request), JSONResponse):
            return {**found, "signed_in": False}
        at = windows.place(landing)
        name = tool_name(at) if at not in ("", BUDGET, SIGN_IN, NEW_ACCOUNT) else ""
        return {**found, "signed_in": True, **({"tool": {"id": at, "name": name}} if name else {})}

    @router.post("/api/v1/setup/windows/{landing}")
    async def here(landing: str, request: Request) -> Any:
        person = person_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        body = await json_object(request)
        if isinstance(body, JSONResponse):
            return body
        name = body.get("id")
        if not isinstance(name, str) or not WORD.fullmatch(name):
            return error(422, "id must be this window's own", {"id": "letters and digits"})
        found = windows.here(landing, name, body.get("instead") is True)
        return error(404, "This is over.") if found is None else found
