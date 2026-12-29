"""Letting a tool manage some or all of the things that are in AWS already: the pages under its settings (docs/console-plugins.md section 5,
"Managing some or all of what is there").

    GET  /api/v1/plugins/<id>/manage-many                      the numbers for the two cards ({"state": "none"}: nothing to show)
    POST /api/v1/plugins/<id>/manage-many/check                "Look again": the tool looks in AWS now, and answers the cards
    GET  /api/v1/plugins/<id>/manage-many/list                 one page of the list; the tool searches and pages it
    GET  /api/v1/plugins/<id>/manage-many/notes                one page of those with something to know: not managed, or not named by the rule
    POST /api/v1/plugins/<id>/manage-many/form                 the form for what was chosen
    POST /api/v1/plugins/<id>/manage-many/plan                 Check: make the plan
    GET  /api/v1/plugins/<id>/manage-many/plan/<plan>          how far Check is, then the plan, a page at a time
    GET  /api/v1/plugins/<id>/manage-many/plan/<plan>/left-out everything that is left out, a page at a time
    POST /api/v1/plugins/<id>/manage-many/plan/<plan>/leave-out
    POST /api/v1/plugins/<id>/manage-many/run                  start; GET: how far it is, then the result
    POST /api/v1/plugins/<id>/manage-many/run/again            only the ones that failed
    PUT  /api/v1/plugins/<id>/manage-many/later                what happens with those made later

For an admin of the tool only, asked here and by the tool again. Only these calls go through, with only the parts named here. What was chosen
goes on as names or as a search, just as the page sent it: the tool finds the things and checks every one. Nothing is retried.
"""

from __future__ import annotations

import re
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from ..errors import error
from ..limits import json_object
from . import tool_answer

ROOT = "/v1/manage-many"
PLAN = re.compile(r"[A-Za-z0-9_-]{1,80}")
ASKS = ("filter", "q", "page")
LONGEST = 200
LOOK = "Look at this page again before you redo it."

Holds = Callable[[dict[str, Any]], bool]


def has_state(doc: dict[str, Any]) -> bool:
    """The cards: how the tool stands with what is there."""
    return isinstance(doc.get("state"), str)


def has_rows(doc: dict[str, Any]) -> bool:
    """A page of a list."""
    return isinstance(doc.get("rows"), list)


def has_form(doc: dict[str, Any]) -> bool:
    """The form for what was chosen, or the one thing chosen, which has a form of its own."""
    return isinstance(doc.get("form"), dict) or isinstance(doc.get("one"), dict)


def has_plan(doc: dict[str, Any]) -> bool:
    """A plan that is being made or is ready: its id, and how far it is."""
    return isinstance(doc.get("plan"), str) and isinstance(doc.get("state"), str)


def has_run(doc: dict[str, Any]) -> bool:
    """A run that is under way or over: its id, and how far it is."""
    return isinstance(doc.get("run"), str) and isinstance(doc.get("state"), str)


def has_mode(doc: dict[str, Any]) -> bool:
    """What happens with the things made later."""
    return isinstance(doc.get("mode"), str)


def add(router: APIRouter, caller: Any, admin_for: Callable[[str, Request], Any], fail: Callable[..., Any],
        declined: Callable[[Any, Any], Any], wait: Callable[[], float]) -> None:
    """Puts these routes on the console's router. The functions come from api.py: who may ask (admin_for), the answer to a failure or a refusal
    (fail, declined), and how long a call may take (wait)."""

    def ask(pid: str, request: Request, path: str, holds: Holds) -> Any:
        return tool_answer.ask(caller, admin_for(pid, request), "GET", ROOT + path, lambda doc: isinstance(doc, dict) and holds(doc), failed=fail,
                               unread=lambda p: error(502, f"{p.name} sent a page the console cannot read."),
                               timeout=wait(), query=tool_answer.query(request, ASKS, LONGEST))

    async def send(pid: str, request: Request, path: str, parts: tuple[str, ...], holds: Holds, *, method: str = "POST", changes: bool = False) -> Any:
        """changes: something is written once the tool has this, so when its answer is lost the person is told to look first."""
        sent = await json_object(request)
        body = sent if isinstance(sent, JSONResponse) else {k: sent[k] for k in parts if k in sent}

        def now() -> Any:
            return tool_answer.ask(caller, admin_for(pid, request), method, ROOT + path, lambda doc: isinstance(doc, dict) and holds(doc),
                                   failed=lambda p, e: fail(p, e, LOOK) if changes else fail(p, e), declined=declined,
                                   unread=lambda p: error(502, f"{p.name} sent an answer the console cannot read.{' ' + LOOK if changes else ''}"),
                                   timeout=wait(), body=body)

        return await run_in_threadpool(now)

    def plan_path(plan: str, rest: str = "") -> str | None:
        return f"/plan/{plan}{rest}" if PLAN.fullmatch(plan) else None

    def no_plan() -> JSONResponse:
        return error(404, "This check isn't there any more. Please make a new one.")

    @router.get("/api/v1/plugins/{pid}/manage-many")
    def cards(pid: str, request: Request) -> Any:
        # A tool without these pages, or one that can't do this now (off, or it may only look): its settings are as they were.
        none = {"state": "none"}
        return tool_answer.ask(caller, admin_for(pid, request), "GET", ROOT, lambda doc: isinstance(doc, dict) and has_state(doc),
                               failed=lambda p, e: none, unread=lambda p: none, timeout=wait())

    @router.post("/api/v1/plugins/{pid}/manage-many/check")
    async def look(pid: str, request: Request) -> Any:
        return await send(pid, request, "/check", (), has_state)

    @router.get("/api/v1/plugins/{pid}/manage-many/list")
    def listed(pid: str, request: Request) -> Any:
        return ask(pid, request, "/list", has_rows)

    @router.get("/api/v1/plugins/{pid}/manage-many/notes")
    def notes(pid: str, request: Request) -> Any:
        return ask(pid, request, "/notes", has_rows)

    @router.post("/api/v1/plugins/{pid}/manage-many/form")
    async def form(pid: str, request: Request) -> Any:
        return await send(pid, request, "/form", ("pick",), has_form)

    @router.post("/api/v1/plugins/{pid}/manage-many/plan")
    async def make(pid: str, request: Request) -> Any:
        return await send(pid, request, "/plan", ("pick", "fields"), has_plan)

    @router.get("/api/v1/plugins/{pid}/manage-many/plan/{plan}")
    def planned(pid: str, plan: str, request: Request) -> Any:
        path = plan_path(plan)
        return ask(pid, request, path, has_plan) if path else no_plan()

    @router.get("/api/v1/plugins/{pid}/manage-many/plan/{plan}/left-out")
    def left_out(pid: str, plan: str, request: Request) -> Any:
        path = plan_path(plan, "/left-out")
        return ask(pid, request, path, has_rows) if path else no_plan()

    @router.post("/api/v1/plugins/{pid}/manage-many/plan/{plan}/leave-out")
    async def leave_out(pid: str, plan: str, request: Request) -> Any:
        path = plan_path(plan, "/leave-out")
        return await send(pid, request, path, ("bucket",), has_plan) if path else no_plan()

    @router.get("/api/v1/plugins/{pid}/manage-many/run")
    def going(pid: str, request: Request) -> Any:
        return ask(pid, request, "/run", has_run)

    @router.post("/api/v1/plugins/{pid}/manage-many/run")
    async def start(pid: str, request: Request) -> Any:
        return await send(pid, request, "/run", ("plan", "count"), has_run, changes=True)

    @router.post("/api/v1/plugins/{pid}/manage-many/run/again")
    async def again(pid: str, request: Request) -> Any:
        return await send(pid, request, "/run/again", ("run",), has_run, changes=True)

    @router.put("/api/v1/plugins/{pid}/manage-many/later")
    async def later(pid: str, request: Request) -> Any:
        return await send(pid, request, "/later", ("mode", "fields"), has_mode, method="PUT", changes=True)
