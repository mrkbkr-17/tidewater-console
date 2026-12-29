"""Why is it slow today, and the queries behind it (docs/console-plugins.md section 5, "Why is it slow").

    GET /api/v1/plugins/<id>/slow                 the tool's GET /v1/slow, as it answers it
    GET /api/v1/plugins/<id>/slow/queries         its long list, searched and paged by the tool
    GET /api/v1/plugins/<id>/slow/queries/<one>   one of them

For whoever may open the tool's Queries tab; what each person sees of it is the tool's to say, as it gets their role with every call. Nothing is
changed from here: its buttons go through plan and apply. A tool from before this answers 404, and so does the console.
"""

from __future__ import annotations

import re
from typing import Any, Callable

from fastapi import APIRouter, Request

from ..errors import error
from . import tool_answer
from .registry import v1_address

PATH, LIST = "/v1/slow", "/v1/slow/queries"
TAB = "queries"     # the page of the tab it belongs to
ASKS = ("fresh", "warehouse", "example")
LIST_ASKS = ("search", "show", "page", *ASKS)
ONE = re.compile(r"[A-Za-z0-9_-]{1,64}")
LONGEST = 300


def leads(v: Any) -> bool:
    """Whether an address a tool gave leads to this page: `/v1/slow` itself, with or without a query, as a board's button (isSlow in
    web/src/lib/why-slow.ts). Not its list or one query, and never another site."""
    return v1_address(v, "/v1/") and v.split("?", 1)[0] == PATH


def shown_to(tabs: list[dict[str, Any]], may_see: Callable[[dict[str, Any]], bool]) -> bool:
    """Whether the page is there for somebody: only with the Queries tab it belongs to, as for a board's button."""
    return any(t["source"].split("?", 1)[0] == f"/v1/pages/{TAB}" and may_see(t) for t in tabs)


def asking(caller: Any, asker: Callable[[str, Request, str], Any], fail: Callable[..., Any], wait: Callable[[], float]) -> Callable[..., Any]:
    """How one of these pages is asked for. asker: the person and the tool, when this person may open the page named; else the refusal."""
    def ask(pid: str, request: Request, path: str, asks: tuple[str, ...], part: str = "") -> Any:
        def holds(doc: Any) -> bool:
            return isinstance(doc, dict) and isinstance(doc.get("state"), str) and (not part or isinstance(doc.get(part), list))
        return tool_answer.ask(caller, asker(pid, request, TAB), "GET", path, holds, failed=fail, timeout=wait(),
                               unread=lambda p: error(502, f"{p.name} sent a page the console cannot read."),
                               query=tool_answer.query(request, asks, LONGEST, empty=True))
    return ask


def add(router: APIRouter, caller: Any, asker: Callable[[str, Request, str], Any], fail: Callable[..., Any],
        wait: Callable[[], float]) -> None:
    """Puts the three routes on the console's router; the functions are the ones asking() takes."""
    ask = asking(caller, asker, fail, wait)

    @router.get("/api/v1/plugins/{pid}/slow")
    def slow(pid: str, request: Request) -> Any:
        return ask(pid, request, PATH, ASKS, "checks")

    @router.get("/api/v1/plugins/{pid}/slow/queries")
    def queries(pid: str, request: Request) -> Any:
        return ask(pid, request, LIST, LIST_ASKS, "rows")

    @router.get("/api/v1/plugins/{pid}/slow/queries/{one}")
    def query(pid: str, one: str, request: Request) -> Any:
        # Who is asking comes before what is asked for.
        got = asker(pid, request, TAB)
        if not isinstance(got, tuple):
            return got
        return ask(pid, request, f"{LIST}/{one}", ASKS, "facts") if ONE.fullmatch(one) else error(404, "No such page.")
