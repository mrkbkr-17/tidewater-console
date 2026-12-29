"""The busy and empty hours of a usual week, and every hour behind them (docs/console-plugins.md section 5, "Busy and empty hours").

    GET /api/v1/plugins/<id>/week          the tool's GET /v1/week, as it answers it
    GET /api/v1/plugins/<id>/week/hours    hour by hour, searched and paged by the tool

For whoever may open the tool's Queries tab, as with "Why is it slow" (slow_screen.py). Nothing is changed from here: a pick opens a form of the
tool or its settings. A tool from before this answers 404, and so does the console.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import APIRouter, Request

from .slow_screen import asking

PATH, HOURS = "/v1/week", "/v1/week/hours"
ASKS = ("warehouse", "example")


def add(router: APIRouter, caller: Any, asker: Callable[[str, Request, str], Any], fail: Callable[..., Any],
        wait: Callable[[], float]) -> None:
    """Puts the two routes on the console's router; the functions are the ones slow_screen.asking takes."""
    ask = asking(caller, asker, fail, wait)

    @router.get("/api/v1/plugins/{pid}/week")
    def week(pid: str, request: Request) -> Any:
        return ask(pid, request, PATH, ASKS, "cells")

    @router.get("/api/v1/plugins/{pid}/week/hours")
    def hours(pid: str, request: Request) -> Any:
        return ask(pid, request, HOURS, ("search", "show", "page", *ASKS), "rows")
