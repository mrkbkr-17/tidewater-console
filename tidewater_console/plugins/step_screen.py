"""A tool's screen of steps a person does outside the console, with a line to copy and a check at the end (docs/console-plugins.md section 5).

    GET  /api/v1/plugins/<id>/setup/queries     the tool's GET /v1/setup/queries, as it answers it
    POST /api/v1/plugins/<id>/setup/queries     Check now: the same screen, as it is after the tool looked

For the tool's admins only, and the tool checks that itself too. The check changes nothing. A tool from before this answers 404, and so does the console.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from ..errors import error
from ..limits import json_object
from . import tool_answer

PATH = "/v1/setup/queries"
ASKS = ("warehouse", "example")
LONGEST = 300


def readable(doc: Any) -> bool:
    """Whether the tool's answer can be drawn: a state, and a list of steps."""
    return isinstance(doc, dict) and isinstance(doc.get("state"), str) and isinstance(doc.get("steps"), list)


def picked(sent: dict[str, Any] | JSONResponse) -> dict[str, Any] | JSONResponse:
    """The one to check, and nothing else of what the browser sent; or the refusal."""
    if isinstance(sent, JSONResponse):
        return sent
    which = sent.get("warehouse")
    if not isinstance(which, str) or not which or len(which) > LONGEST:
        return error(422, "Say which one to check.")
    return {"warehouse": which}


def add(router: APIRouter, caller: Any, admin_for: Callable[[str, Request], Any], fail: Callable[..., Any], wait: Callable[[], float]) -> None:
    """Puts the two routes on the console's router. admin_for: the person and the tool for an admin of it, else the refusal; wait: how long a
    call may take."""
    def ask(pid: str, request: Request, method: str, body: Any = None) -> Any:
        return tool_answer.ask(caller, admin_for(pid, request), method, PATH, readable, failed=fail, timeout=wait(), body=body,
                               unread=lambda p: error(502, f"{p.name} sent a screen the console cannot read."),
                               query=tool_answer.query(request, ASKS, LONGEST, empty=True))

    @router.get("/api/v1/plugins/{pid}/setup/queries")
    def screen(pid: str, request: Request) -> Any:
        return ask(pid, request, "GET")

    @router.post("/api/v1/plugins/{pid}/setup/queries")
    async def check(pid: str, request: Request) -> Any:
        return await run_in_threadpool(ask, pid, request, "POST", picked(await json_object(request)))
