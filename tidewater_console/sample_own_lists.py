"""Download as CSV on more lists, in the sample tool: a list on a card of its own under Energy (what is paid for and used by nothing), as usual,
empty and with a room that could not be read; and a list in pages whose button says which days its file holds. Made-up data.
"""

from __future__ import annotations

import datetime as dt
from typing import Any
from urllib.parse import urlencode

from .paging import cut, page_number

SPARE, TOUCHED = "spare", "touched"
OWN_LISTS = [{"source": f"/v1/pages/{SPARE}"}]     # what Energy says, so that the console draws the list under it
WRONG = "The attic could not be read, so its spare parts are not in the list or the file."
ROOMS = ("Hall", "Kitchen", "Study", "Porch", "Attic")
KINDS = (("Bulb", "A bulb that no lamp uses", 0.05), ("Shade", "A shade in a paid box", 0.12), ("Old lamp", "Off, but its standby still costs", 0.31))
SPARES = 37
SIZE = 10
LAST = dt.datetime(2026, 12, 24, 19, 40)
DAYS = (("24", "Last 24 hours", 77), ("168", "Last 7 days", 611))
SHOW = (("all", "All"), ("look", "Need a look"))
BY = ("Sam Rivera", "Priya Shah", "the evening timer")
HEADS = {SPARE: ("Kind", "Thing", "Room", "What it is", "A month (USD)"), TOUCHED: ("When", "Lamp", "What", "By", "Needs a look")}

Line = tuple[str, tuple[Any, ...]]


def spares(state: str = "") -> list[Line]:
    """(key, the cells of the file). state: "" as usual, "empty" or "wrong"."""
    out = []
    for n in range(0 if state == "empty" else SPARES):
        kind, what, cost = KINDS[n % 3]
        out.append((f"{n:02}", (kind, f"{kind.lower().replace(' ', '-')}-{n + 1}", ROOMS[n % 5], what, f"{cost * (1 + n % 4):.2f}")))
    return [x for x in out if state != "wrong" or x[1][2] != "Attic"]


def touched(day: str) -> list[Line]:
    """Each time a lamp was moved or cleaned, newest first, in the last so many hours."""
    count, week = DAYS[0][2], DAYS[1][2]
    step, rest = 24 * 60 / (count + 1), 6 * 24 * 60 / (week - count + 1)
    ago = [step * (n + 1) if n < count else 24 * 60 + rest * (n - count + 1) for n in range(count if day == DAYS[0][0] else week)]
    return [(f"{n:04}", (f"{LAST - dt.timedelta(minutes=m):%Y-%m-%d %H:%M}", ROOMS[n % 5], "Moved" if n % 2 else "Cleaned", BY[n % 3],
                         "yes" if n % 25 == 3 else "")) for n, m in enumerate(ago)]


def lines(which: str, asked: list[tuple[str, str]]) -> tuple[tuple[str, ...], list[Line], dict[str, int], list[tuple[str, str]], str] | None:
    """For sample_files.answer: (headings, rows, filter -> cell, what is still asked, what is missing); None for no such list."""
    name, _, state = which.partition("/")
    if name == SPARE and state in ("", "empty", "wrong"):
        return HEADS[SPARE], spares(state), {"kind": 0}, asked, WRONG if state == "wrong" else ""
    if which != TOUCHED:
        return None
    day = next((v for k, v in asked if k == "day"), DAYS[0][0])
    look = ("show", "look") in asked
    rows = [x for x in touched(day) if x[1][4] or not look]
    return HEADS[TOUCHED], rows, {}, [(k, v) for k, v in asked if (k, v) not in (("day", day), ("show", "look"), ("show", "all"))], ""


def page(key: str, query: dict[str, str]) -> dict[str, Any] | None:
    """One of the two pages: the hidden costs in one of their states, or who touched a lamp. None: neither."""
    name, _, state = key.partition("/")
    if name == SPARE and state in ("", "empty", "wrong"):
        return _spare(state)
    return _touched(query) if key == TOUCHED else None


def _spare(state: str) -> dict[str, Any]:
    links = [{"key": "empty", "label": "When it is empty", "open": f"/v1/pages/{SPARE}/empty"},
             {"key": "wrong", "label": "When a part could not be read", "open": f"/v1/pages/{SPARE}/wrong"},
             {"key": "touched", "label": "Who touched a lamp", "open": f"/v1/pages/{TOUCHED}", "details": "a list whose file goes by days"}]
    return {"contract": "v1", "kind": "list", "title": "Hidden costs", "example": True, "line": "Paid for, used by nothing.",
            "empty": "Nothing is paid for and unused. A bulb or a shade that no lamp uses shows here.",
            "noun": {"one": "hidden cost", "many": "hidden costs"}, "search": {"placeholder": "Search hidden costs"},
            "filters": [{"key": "kind", "label": "Kind", "values": [k for k, _, _ in KINDS], "as": "chips"}],
            "columns": [{"key": "title", "label": "Thing"}, {"key": "status", "label": "Kind"}, {"key": "what", "label": "What it is"},
                        {"key": "room", "label": "Room"}, {"key": "month", "label": "A month", "end": True, "mono": True}],
            "file": {"source": f"/v1/pages/csv/{SPARE}{f'/{state}' if state else ''}", "name": "lamp-hidden-costs", "filters": {"kind": "kind"}},
            **({} if state else {"links": links}),
            **({"board": [{"panels": [{"kind": "note", "tone": "attention", "title": "A part could not be read", "line": WRONG}]}]} if state == "wrong" else {}),
            "rows": [{"key": k, "title": thing, "status": kind, "tone": "idle", "facets": {"kind": kind},
                      "cells": {"what": what, "room": room, "month": {"text": f"${cost}", "sort": float(cost)}}}
                     for k, (kind, thing, room, what, cost) in spares(state)]}


def _touched(query: dict[str, str]) -> dict[str, Any]:
    day = query["day"] if query.get("day") in {d for d, _, _ in DAYS} else DAYS[0][0]
    show = "look" if query.get("show") == "look" else "all"
    words = " ".join(query.get("search", "").split())[:200]
    fit = [x for x in touched(day) if all(w in " ".join(x[1]).casefold() for w in words.casefold().split())]
    look = [x for x in fit if x[1][4]]
    found = look if show == "look" else fit
    part = cut(found, page_number(query.get("page")), SIZE)
    source = f"/v1/pages/{TOUCHED}"

    def at(n: int) -> str:
        return f"{source}?{urlencode({'day': day, 'show': show, **({'search': words} if words else {}), 'page': n})}"
    return {"contract": "v1", "kind": "list", "title": "Who touched a lamp", "example": True, "line": "Newest first.", "empty": "Nothing matches. Take a word or a filter away.",
            "noun": {"one": "change", "many": "changes"}, "search": False,
            "rows": [{"key": k, "title": f"{what} the {lamp.lower()} lamp", "status": "Needs a look" if odd else "Fine", "tone": "attention" if odd else "ok", "line": by, "side": when}
                     for k, (when, lamp, what, by, odd) in part.rows],
            "paged": {"source": source, "search": {"key": "search", "value": words, "placeholder": "Search a person or a lamp"},
                      "filters": [{"key": "day", "label": "Day", "picked": day, "choices": [{"value": v, "label": label} for v, label, _ in DAYS]},
                                  {"key": "show", "label": "Show", "picked": show, "as": "chips",
                                   "choices": [{"value": v, "label": f"{label} {len(look if v == 'look' else fit)}"} for v, label in SHOW]}],
                      "total": len(found), "from": part.first, "to": part.last,
                      "previous": at(part.page - 1) if part.page > 1 else None, "next": at(part.page + 1) if part.page < part.pages else None},
            "file": {"source": f"/v1/pages/csv/{TOUCHED}", "name": "lamp-changes", "filters": {"day": "day", "show": "show"},
                     "captions": {"day": {"24": "All {rows} of the last 24 hours", "168": "All {rows} of the last 7 days"}}}}
