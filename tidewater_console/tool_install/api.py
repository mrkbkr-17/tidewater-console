"""The page's side of installing the chosen tools: what is really here, the routes, and the log lines.

    GET  /api/v1/setup/tool-install          {"here":true,"running":false,"tools":[{"id":"s3","name":"Amazon S3",
                                              "package":"tidewater-s3","line":"...","state":"...","reason":null,"detail":""}]}
    POST /api/v1/setup/tool-install          {"tools":["s3"]}: 202 and the same answer ("Try again" is the same)
    POST /api/v1/setup/tool-install/remove   {"tool":"s3"}: 202 and the same answer
    POST /api/v1/setup/tool-install/dismiss  {"tool":"s3"}: Home no longer says that this tool is ready to add (new_tools.py)

here is false when the helper is missing, switched off, silent or answers nonsense; the log says which. A tool
whose last removal failed is still "installed" and has "not_removed":{"reason":"...","detail":"..."} beside it. A refusal is
{"error":"...","why":"..."}: 409 busy (one is running) or not_confirmed, 429 too_often, 503 off, 502 refused or bad_request.
Only an admin, over the console's own sign-in; a change from another site is refused before it gets here (same_site.py).

Every answer is made anew from the helper's file, from dpkg and from the tools plugged in here, so a console that restarts
in the middle, or a page opened again, gets the true state. Kept in memory: that the helper answered, for ten seconds, and why a
removal failed, as the helper's file says "installed" again after its next look.
"""

from __future__ import annotations

import logging
import threading
import time
from typing import Any, Callable, Iterable

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from .. import apt, catalog, errors, guard
from ..errors import error
from ..firstrun.state import StateError
from ..guard import Who
from ..limits import Unreadable, read_json
from ..tool_steps.owner import ONLY_ADMIN
from ..tool_steps.progress import NOT_SAVED
from . import link, state
from .confirmed import not_confirmed
from .link import NoHelper

log = logging.getLogger("tidewater_console")
HEARD = 10.0        # seconds an answer of the helper counts, so a page that asks every second does not ask it every second
SLOW = 1.0          # a silence is remembered as long; a helper that is simply not there is looked for each time
SHOWN = 1.0         # after a yes: how long to wait for the helper's file to show it, so the page's first answer is true
LOOK = 2.0          # seconds between two looks at the file while an installation runs, for the log's last line
BEGIN = 30.0        # after a yes: how long the file may take to show that it began
LONGEST = 3 * 3600.0
UNDER_WAY = ("waiting", "installing", "removing")
HAND = "Tidewater can’t install tools on this computer by itself."
STOPPED = "This computer stopped the installation."
BUSY = errors.WORDS[429]
HELPED = tuple(e["id"] for e in catalog.load() if e["apt"])   # the names the helper has (packaging/installer/helper.py, TOOLS)
REFUSALS = {"busy": (409, BUSY), "too_often": (429, BUSY), "off": (503, HAND), "refused": (502, STOPPED), "bad_request": (502, STOPPED)}


def offered(entries: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    """The tools that can be installed: released, with a package, and with a level that is switched on (catalog.is_offered). A published list from before entries named their package
    gets it from the built-in one (catalog.for_apt does the same)."""
    known = {e["id"]: e for e in catalog.load()}
    mine = lambda e: known.get(e["id"], {"apt": "", "page": None})  # noqa: E731
    return [{"id": e["id"], "ids": e["ids"], "name": catalog.called(e["id"], e["name"].removeprefix("Tidewater for ")), "package": package,
             "line": (e["page"] or mine(e)["page"] or {}).get("line", "")}
            for e in entries if e["id"] in HELPED and catalog.is_offered(e["id"]) and e["state"] == "available" and (package := e["apt"] or mine(e)["apt"])]


class ToolInstall:
    """Asks the install helper, reads how far it is, and says in the log how each installation ended."""

    def __init__(self, socket_path: str, state_file: str, entries: Callable[[], Iterable[dict[str, Any]]],
                 plugged: Callable[[], set[str]], dpkg: bool = True, look: float = LOOK) -> None:
        """An empty path: no helper is ever asked (a sample, or switched off in the settings). dpkg: ask it what is installed."""
        self.socket_path, self.state_file, self.entries, self.plugged = socket_path, state_file, entries, plugged
        self.dpkg, self.look = dpkg, look
        self.lock = threading.Lock()
        self.heard: tuple[float, str] = (float("-inf"), "")   # when the helper was last asked, and what was wrong ("" nothing)
        self.said: str | None = None      # the last line in the log about the helper, so it is written once
        self.watching = 0
        self.leaving: set[str] = set()                # being removed, and somebody here waits for the end
        self.not_removed: dict[str, state.Tool] = {}  # the last removal failed; gone with the next request, or with the tool

    # ------------------------------------------------------------ the helper

    def _alive(self) -> None:
        """NoHelper unless the helper answers. busy and too_often are answers of one that is there."""
        with self.lock:
            if self.leaving:   # a question now would make the helper look again and forget why a removal failed
                return
            at, wrong = self.heard
            if time.monotonic() - at < HEARD:
                if wrong:
                    raise NoHelper(wrong)
                return
            began = time.monotonic()
            try:
                why = link.ask(self.socket_path, "check", [])
                if why not in ("", "busy", "too_often"):
                    raise NoHelper("it is switched off" if why == "off" else "it refuses this console")
            except NoHelper as e:
                if time.monotonic() - began >= SLOW:
                    self.heard = (time.monotonic(), str(e))
                raise
            self.heard = (time.monotonic(), "")

    def _read(self) -> state.State:
        return state.read(self.state_file, [t["id"] for t in offered(self.entries())])

    def now(self) -> state.State | None:
        """The helper's file, or None (and a line in the log) when there is no helper to install with."""
        try:
            if not self.socket_path or not self.state_file:
                raise NoHelper("it is switched off in the settings")
            self._alive()
            found = self._read()
            if not found.on:
                raise NoHelper("it is switched off")
            self._note("")
            return found
        except NoHelper as e:
            self._note(str(e))
            return None

    def _note(self, wrong: str) -> None:
        with self.lock:
            if wrong == self.said or (not wrong and self.said is None):
                self.said = wrong
                return
            self.said = wrong
        if wrong:
            log.warning("tool install: no install helper to use: %s", wrong)
        else:
            log.info("tool install: the install helper answers again")

    # ------------------------------------------------------------ what the page is told

    def really(self, tools: list[dict[str, Any]]) -> set[str]:
        """The tools that are installed: their package is, or they are plugged in here (installed from a copy of the source)."""
        have = apt.installed_versions(t["package"] for t in tools) if self.dpkg else {}
        plugged = self.plugged()
        return {t["id"] for t in tools if t["package"] in have or plugged & set(t["ids"])}

    def view(self) -> dict[str, Any]:
        """What the page is told of every tool that can be installed. What is really installed wins over the helper's file."""
        found = self.now()
        tools = offered(self.entries())
        here = self.really(tools)
        out = []
        for t in tools:
            told = found.tools.get(t["id"]) if found else None
            shown = state.Tool("installed" if t["id"] in here else "available")
            if found and told:
                if told.state in UNDER_WAY:
                    if found.running:
                        shown = told
                    elif t["id"] not in here and told.state != "removing":   # it was cut off: nothing runs any more
                        shown = state.Tool("failed", "stopped")
                elif told.state == "failed" and t["id"] not in here:
                    shown = told
            if t["id"] not in here:
                self.not_removed.pop(t["id"], None)
            still = self.not_removed.get(t["id"]) if shown.state == "installed" else None
            out.append({"id": t["id"], "name": t["name"], "package": t["package"], "line": t["line"],
                        "state": shown.state, "reason": shown.reason, "detail": shown.detail}
                       | ({"not_removed": {"reason": still.reason, "detail": still.detail}} if still else {}))
        if found and found.running:
            self.resume(found)
        return {"here": found is not None, "running": bool(found and found.running), "tools": out}

    # ------------------------------------------------------------ asking for something

    def change(self, action: str, ids: list[str], person: str) -> str:
        """Ask the helper: "" for yes, else why not (link.WHY)."""
        found = self.now()
        if found is None:
            return "off"
        if found.running:
            return "busy"
        here = self.really(offered(self.entries()))
        ids = [i for i in ids if (i in here) == (action == "remove")]   # what is so already is not asked for
        if not ids:
            return ""
        what = f"{action} {', '.join(ids)}"
        leaving = set(ids) if action == "remove" else set()
        with self.lock:
            self.leaving |= leaving
        try:
            why = link.ask(self.socket_path, action, ids)
        except NoHelper as e:
            self._note(str(e))
            why = "off"
        if why:
            with self.lock:
                self.leaving -= leaving
            log.warning("tool install: %s asked for %s: the helper said no (%s)", person, what, why)
            return why
        log.info("tool install: %s asked for %s: the helper began", person, what)
        for i in ids:
            self.not_removed.pop(i, None)
        self._watch(ids, found.changed, leaving)
        until = time.monotonic() + SHOWN
        while time.monotonic() < until and not self._moved(found.changed):
            time.sleep(0.05)
        return ""

    def _moved(self, before: str) -> bool:
        try:
            found = self._read()
        except NoHelper:
            return False
        return found.running or found.changed != before

    # ------------------------------------------------------------ how it ended, for the log

    def resume(self, found: state.State | None = None) -> None:
        """An installation that runs while nobody here waits for its end (the console restarted): wait for it."""
        with self.lock:
            if self.watching:
                return
        if found is None:
            try:
                found = self._read() if self.state_file else None
            except NoHelper:
                return
        if found and found.running:
            self._watch([i for i, t in found.tools.items() if t.state in UNDER_WAY], None,
                        {i for i, t in found.tools.items() if t.state == "removing"})

    def _watch(self, ids: list[str], before: str | None, leaving: set[str]) -> None:
        with self.lock:
            self.watching += 1
            self.leaving |= leaving
        threading.Thread(target=self._until_done, args=(ids, before, leaving), name="tool-install", daemon=True).start()

    def _until_done(self, ids: list[str], before: str | None, leaving: set[str]) -> None:
        """before: the file's time when it was asked for; None: it was running already. leaving: those being removed."""
        began, seen, end = time.monotonic(), before is None, None
        try:
            while time.monotonic() - began < LONGEST:
                time.sleep(self.look)
                try:
                    found = self._read()
                except NoHelper:
                    continue
                seen = seen or found.running or found.changed != before
                if not found.running and (seen or time.monotonic() - began > BEGIN):
                    end = found if seen else None
                    break
            for i in ids:
                t = end.tools.get(i) if end else None
                if t is None:
                    log.warning("tool install: %s: how it ended is not known", i)
                elif t.state == "failed":
                    log.warning("tool install: %s: failed (%s)", i, t.reason)
                    if i in leaving:
                        self.not_removed[i] = t
                else:
                    log.info("tool install: %s: %s", i, t.state)
        finally:
            with self.lock:
                self.watching -= 1
                self.leaving -= leaving


def build_router(tools: ToolInstall, who: Who,
                 is_admin: Callable[[dict[str, Any]], bool], first_setup: Callable[[], bool],
                 choices: Callable[[], Any], dismiss: Callable[[str], None]) -> APIRouter:
    """choices: the place where the setup's choices are kept (confirmed.py), None while there is none. dismiss: new_tools.py's."""
    router = APIRouter(prefix="/api/v1/setup/tool-install")

    def admin(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.allowed(request, who, is_admin, ONLY_ADMIN)

    async def asked(request: Request, field: str) -> Any:
        """The one field a request has; nothing beside it is taken."""
        try:
            doc = await read_json(request)
        except Unreadable as e:
            return error(e.status, e.words)
        return doc[field] if isinstance(doc, dict) and set(doc) == {field} else error(422, errors.words(422))

    def carry_out(action: str, ids: Any, person: dict[str, Any]) -> JSONResponse:
        known = {t["id"] for t in offered(tools.entries())}
        if not isinstance(ids, list) or not ids or not all(isinstance(i, str) and i in known for i in ids) or len(set(ids)) != len(ids):
            return error(422, errors.words(422))
        try:
            link.request(action, ids)
        except ValueError:   # more names than the helper takes at once
            return error(422, errors.words(422))
        if action == "install" and first_setup() and not_confirmed(choices(), ids):
            log.warning("tool install: %s asked for install %s: not in a confirmed choice", person["id"], ", ".join(ids))
            return error(409, errors.OTHER, why="not_confirmed")
        why = tools.change(action, ids, person["id"])
        return error(*REFUSALS[why], why=why) if why else JSONResponse(tools.view(), status_code=202)

    @router.get("")
    def show(request: Request) -> Any:
        person = admin(request)
        return person if isinstance(person, JSONResponse) else tools.view()

    @router.post("")
    async def install(request: Request) -> Any:
        person = await run_in_threadpool(admin, request)
        if isinstance(person, JSONResponse):
            return person
        ids = await asked(request, "tools")
        return ids if isinstance(ids, JSONResponse) else await run_in_threadpool(carry_out, "install", ids, person)

    @router.post("/remove")
    async def remove(request: Request) -> Any:
        person = await run_in_threadpool(admin, request)
        if isinstance(person, JSONResponse):
            return person
        tool = await asked(request, "tool")
        return tool if isinstance(tool, JSONResponse) else await run_in_threadpool(carry_out, "remove", [tool], person)

    def forget(tool: Any) -> JSONResponse:
        if not isinstance(tool, str) or tool not in {t["id"] for t in offered(tools.entries())}:
            return error(422, errors.words(422))
        try:
            dismiss(tool)
        except (OSError, StateError) as e:
            log.warning("new tools: %s could not be dismissed (%s)", tool, e.__class__.__name__)
            return error(500, NOT_SAVED)
        return JSONResponse({"dismissed": tool})

    @router.post("/dismiss")
    async def dismissed(request: Request) -> Any:
        person = await run_in_threadpool(admin, request)
        if isinstance(person, JSONResponse):
            return person
        tool = await asked(request, "tool")
        return tool if isinstance(tool, JSONResponse) else await run_in_threadpool(forget, tool)

    return router
