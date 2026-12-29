"""One question to a tool for a screen the console draws: who asks, the call, and whether the answer can be drawn. slow_screen.py,
week_screen.py, step_screen.py, manage_many.py and setup_screens.py ask this way; each says only what is its own.

The routes in api.py that do something of their own between these steps (a page, a plan, a chat) call the tool themselves.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import Request
from fastapi.responses import JSONResponse

from .client import Caller, PluginError
from .registry import Plugin

Got = "tuple[dict[str, Any], Plugin] | JSONResponse"   # the person who asks and the tool, or why not
Failed = Callable[[Plugin, PluginError], Any]          # the answer when the tool refused or failed


def query(request: Request, asks: tuple[str, ...], longest: int, empty: bool = False) -> dict[str, str] | None:
    """What of the address's query goes on to the tool: only these names, each cut to its longest. empty: also one with nothing in it, for a
    tool that tells "asked for nothing" from "did not ask"."""
    given = {k: request.query_params[k][:longest] for k in asks if k in request.query_params}
    return {k: v for k, v in given.items() if v or empty} or None


def ask(caller: Caller, got: Got, method: str, path: str, holds: Callable[[Any], bool], *, failed: Failed, unread: Callable[[Plugin], Any],
        timeout: float, body: Any = None, query: dict[str, str] | None = None,
        declined: Callable[[Plugin, Any], JSONResponse | None] | None = None) -> Any:
    """The tool's answer as it is when holds says it can be drawn, else unread's. got and body may each be a refusal, which is then the answer:
    who is asking comes before what was sent. declined: for a change, the refusal in a 200 answer. Nothing is asked twice."""
    if isinstance(got, JSONResponse):
        return got
    person, p = got
    if isinstance(body, JSONResponse):
        return body
    try:
        doc = caller.call(p.registration, method, path, person, body, query=query, timeout=timeout)
    except PluginError as e:
        return failed(p, e)
    no = declined(p, doc) if declined is not None else None
    if no is not None:
        return no
    return doc if holds(doc) else unread(p)
