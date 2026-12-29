"""A tool's own setup screens, drawn by the console: its settings as cards, and the last question of its setup (which one to look after).

    GET  /api/v1/plugins/<id>/setup/screen          the tool's settings as cards ({"screen": null}: it sends none, as an older tool does)
    GET  /api/v1/plugins/<id>/setup/warehouse       one page of the list to pick from; the tool searches and pages it
    POST /api/v1/plugins/<id>/setup/warehouse       the one picked, or null to finish without one
    POST /api/v1/plugins/<id>/setup/only-account    the switch "Only this account"

For an admin of the tool only, asked here and by the tool again. Only these calls go through, each to one address of the tool written down
here: a tool names its calls in its answers, and the browser never chooses an address. Nothing here is retried.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from ..errors import error
from ..limits import json_object
from . import tool_answer
from .client import Caller
from .registry import Plugin

SCREEN, WAREHOUSE, ONLY = "/v1/settings/page", "/v1/setup/warehouse", "/v1/setup/only-account"
ASKS = ("region", "search", "state", "page", "fresh")     # what a list may be asked with
STATES = ("list", "empty", "wrong", "reading")
WORD_MAX = 300
OLDER = "does not have this screen yet. A newer version of the tool may have it: look under Settings > Updates."
LOOK = "Look at this screen again before you redo it."

Admin = Callable[[str, Request], "tuple[dict[str, Any], Plugin] | JSONResponse"]


def pick_body(body: dict[str, Any]) -> dict[str, Any] | None:
    """The region and the one picked (null: none), and nothing else; None when it is not that."""
    region, picked = body.get("region"), body.get("warehouse")
    if set(body) != {"region", "warehouse"} or not isinstance(region, str) or not 0 < len(region) <= WORD_MAX:
        return None
    return body if picked is None or isinstance(picked, str) and 0 < len(picked) <= WORD_MAX else None


def only_body(body: dict[str, Any]) -> dict[str, Any] | None:
    """The switch, on or off, and nothing else; None when it is not that."""
    return body if set(body) == {"on"} and isinstance(body["on"], bool) else None


def has_cards(doc: Any) -> bool:
    """A screen of the tool's settings."""
    found = doc.get("screen") if isinstance(doc, dict) else None
    return isinstance(found, dict) and isinstance(found.get("cards"), list)


def add(router: APIRouter, caller: Caller, admin: Admin, fail: Callable[..., JSONResponse]) -> None:
    """Puts these routes on the console's router. admin: the person and the tool for an admin of it, else the refusal; fail: the answer to a failed call."""
    from .api import FAULT_NEXT, declined, work_timeout

    def older(p: Plugin) -> JSONResponse:
        return error(404, f"{p.name} {OLDER}")

    @router.get("/api/v1/plugins/{pid}/setup/screen")
    def screen(pid: str, request: Request) -> Any:
        # A tool without this screen, or one that does not answer: its settings page is as before, and says what is wrong itself.
        none = {"screen": None}
        doc = tool_answer.ask(caller, admin(pid, request), "GET", SCREEN, has_cards, failed=lambda p, e: none, unread=lambda p: none, timeout=work_timeout(),
                              query={"check": "1"} if request.query_params.get("check") == "1" else None)
        return doc if isinstance(doc, JSONResponse) else {"screen": doc["screen"]}   # nothing else the tool sent beside it

    @router.get("/api/v1/plugins/{pid}/setup/warehouse")
    def listed(pid: str, request: Request) -> Any:
        return tool_answer.ask(caller, admin(pid, request), "GET", WAREHOUSE, lambda doc: isinstance(doc, dict) and doc.get("state") in STATES,
                               failed=lambda p, e: older(p) if e.status == 404 else fail(p, e),
                               unread=lambda p: error(502, f"{p.name} sent an answer the console cannot read.", next_step=FAULT_NEXT),
                               timeout=work_timeout(), query=tool_answer.query(request, ASKS, WORD_MAX))

    def change(pid: str, request: Request, body: Any, path: str, checked: Callable[[dict[str, Any]], dict[str, Any] | None]) -> Any:
        sent = body if isinstance(body, JSONResponse) else checked(body) or error(422, "This request cannot be read, so nothing was changed.")
        return tool_answer.ask(caller, admin(pid, request), "POST", path, lambda doc: isinstance(doc, dict) and doc.get("status") == "done",
                               failed=lambda p, e: older(p) if e.status == 404 else fail(p, e, LOOK), declined=declined,
                               unread=lambda p: error(502, f"{p.name} sent an answer the console cannot read. {LOOK}"), timeout=work_timeout(), body=sent)

    @router.post("/api/v1/plugins/{pid}/setup/warehouse")
    async def picked(pid: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(change, pid, request, body, WAREHOUSE, pick_body)

    @router.post("/api/v1/plugins/{pid}/setup/only-account")
    async def only(pid: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(change, pid, request, body, ONLY, only_body)
