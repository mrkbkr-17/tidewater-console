"""What each room of the made-up house uses (contract section 4, "A page without a tab"): a list the tool searches and pages, one room with
its month day by day and the line of its early warning, and two bulbs side by side. Opened from Energy; it is no tab. `?example=empty` and
`?example=wrong` show the other two states. Nothing here can be changed, and nothing reaches a cloud."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from .amounts import usd
from .paging import cut, page_number

ROOMS, ROOM, BULB = "rooms", "room/", "bulb/"
LINK = {"key": "rooms", "label": "What each room uses", "open": f"/v1/pages/{ROOMS}"}
PAGE_ROWS, DAYS, DONE = 25, 31, 17
FIRST = ("kitchen", "hall", "study", "attic", "cellar", "porch")
WARN_AT = (12.0, 7.0, 12.0)
# name, and what it costs beside the first one
BULBS = (("Night 2 W", 0.22), ("Small 4 W", 0.45), ("Warm 6 W", 0.67), ("Soft 7 W", 0.78))
NOW = "Bright 9 W"


def _rooms() -> list[dict[str, Any]]:
    out = []
    for i, name in enumerate([*FIRST, *(f"guest room {n}" for n in range(1, 55))]):
        spent = round(9.4 / (1 + i * 0.35), 2)
        warn = WARN_AT[i] if i < len(WARN_AT) else None if i % 4 == 3 else 8.0
        out.append({"name": name, "spent": spent, "likely": round(spent * DAYS / DONE, 2), "warn": warn})
    return out


def _state(r: dict[str, Any]) -> tuple[str, str]:
    if r["warn"] is None:
        return "No early warning set", "idle"
    if r["spent"] > r["warn"]:
        return "Passed", "broken"
    return ("Early warning", "attention") if r["likely"] > r["warn"] else ("Within it", "ok")


SHOW = {"all": ("All", lambda r: True), "warn": ("Need a look", lambda r: _state(r)[1] in ("attention", "broken")),
        "none": ("No early warning", lambda r: r["warn"] is None)}


def _note(title: str, line: str, **more: Any) -> dict[str, Any]:
    return {"panels": [{"kind": "note", "title": title, "line": line, **more}]}


def _tile(key: str, label: str, value: Any, line: str = "", **more: Any) -> dict[str, Any]:
    return {"kind": "tile", "key": key, "label": label, "value": value, **({"line": line} if line else {}), **more}


def page(key: str, query: dict[str, str]) -> dict[str, Any] | None:
    """The list of rooms, one room, or two bulbs side by side for a room. None: there is no such page."""
    how = query.get("example", "")
    if key == ROOMS:
        return _list(query, how)
    kind, _, name = key.partition("/")
    room = next((r for r in _rooms() if r["name"] == name), None)
    if room is None:
        return None
    return _room(room, how) if kind + "/" == ROOM else _bulb(room, query, how)


def _list(query: dict[str, str], how: str) -> dict[str, Any]:
    head = {"contract": "v1", "kind": "list", "title": "What each room uses", "line": "December 1 to 17, full days only.", "example": True,
            "noun": {"one": "room"}, "actions": [], "head": {"refresh": {"label": "Check again", "source": f"/v1/pages/{ROOMS}?fresh=1"}}}
    if how == "empty":
        return {**head, "rows": [], "none": {"title": "No room has a meter yet", "line": "Give a room a meter, and what it uses shows here."}}
    rooms, q = _rooms(), query.get("q", "")
    show = query.get("show", "all") if query.get("show") in SHOW else "all"
    found = [r for r in rooms if SHOW[show][1](r) and q.strip().lower() in r["name"]]
    part = cut(found, page_number(query.get("page")), PAGE_ROWS)
    board = [_note("The meters cannot be read now", "The numbers below are from 09:05.", tone="broken")] if how == "wrong" else []
    board.append({"panels": [
        _tile("spent", "Spent", usd(sum(r["spent"] for r in rooms)), f"{len(rooms)} rooms"),
        _tile("likely", "Likely this month", usd(sum(r["likely"] for r in rooms)), "if they go on like this"),
        _tile("need", "Early warnings", sum(SHOW["warn"][1](r) for r in rooms), "passed or likely to pass", tone="attention")]})
    rows = []
    for r in part.rows:
        word, tone = _state(r)
        rows.append({"key": r["name"], "title": r["name"], "open": f"/v1/pages/{ROOM}{quote(r['name'])}", "open_label": "Open", "tone": tone,
                     "status": f"{usd(r['spent'])} of {usd(r['warn'])}" if r["warn"] else usd(r["spent"]), "status_line": word,
                     "cells": {"likely": usd(r["likely"])}, **({"meter": {"value": r["spent"], "of": r["warn"], "tone": tone}} if r["warn"] else {})})
    return {**head, "empty": "No room fits this search.", "search": {"placeholder": "Search rooms"}, "rows": rows, "board": board,
            "columns": [{"key": "title", "label": "Room"}, {"key": "likely", "label": "Likely this month", "end": True},
                        {"key": "status", "label": "Spent, of its early warning"}],
            "long": {"source": f"/v1/pages/{ROOMS}", "q": q, "matched": len(found), "total": len(rooms),
                     "pager": {**part.pager(), "ask": "page", "total": len(found)},
                     "pick": {"key": "show", "value": show, "as": "chips",
                              "choices": [{"value": k, "label": label, "count": sum(fits(r) for r in rooms)} for k, (label, fits) in SHOW.items()]}}}


def _room(r: dict[str, Any], how: str) -> dict[str, Any]:
    here, (word, tone) = quote(r["name"]), _state(r)
    head = {"contract": "v1", "kind": "detail", "title": r["name"], "example": True,
            "head": {"refresh": {"label": "Check again", "source": f"/v1/pages/{ROOM}{here}?fresh=1"}}}
    if how == "empty":
        return {**head, "status": "Not used yet", "tone": "idle", "line": "No lamp was on in this room this month.",
                "board": [_note("Nothing spent yet", "Cost shows here the day after a lamp is first on.", card=True)]}
    wrong = how == "wrong"
    least = "at least " if wrong else ""
    view: dict[str, Any] = {"axis": ["Dec 1", "Dec 17", "Dec 31"], "columns": [
        {"label": f"Dec {d}", "value": round(r["spent"] / DONE * d, 2), "display": usd(r["spent"] / DONE * d), **({"likely": True} if d > DONE else {})}
        for d in range(1, DAYS + 1)]}
    if r["warn"]:
        view["mark"] = {"value": r["warn"], "label": f"Early warning {usd(r['warn'])}"}
    return {**head, "status": word, "tone": tone, "line": "December 1 to 17, full days only.", "facts": [{"label": "Bulb", "value": NOW}],
            "board": [*([_note("The price of power is not known for one lamp", "So every number here is the least it can be.", tone="broken")] if wrong else []),
                      {"panels": [_tile("spent", "Spent this month", least + usd(r["spent"])), _tile("likely", "Likely this month", least + usd(r["likely"])),
                                  _tile("warn", "Early warning", usd(r["warn"]) if r["warn"] else "None")]},
                      {"panels": [{"kind": "bars", "key": "month", "title": "How the month adds up", "views": [view]}]},
                      {"panels": [{"kind": "figures", "key": "bulbs", "title": "By bulb", "rows": [
                          {"label": NOW, "figure": usd(r["spent"]), "button": {"label": "See cheaper bulbs", "open": f"/v1/pages/{BULB}{here}"}}]}]}]}


def _bulb(r: dict[str, Any], query: dict[str, str], how: str) -> dict[str, Any]:
    here = quote(r["name"])
    head = {"contract": "v1", "kind": "detail", "title": "A cheaper bulb", "line": f"For {r['name']}. The same hours as this month.", "example": True,
            "links": [{"key": "back", "label": f"Back to {r['name']}", "open": f"/v1/pages/{ROOM}{here}"}]}
    if how == "empty":
        return {**head, "board": [_note("No cheaper bulb found", "None of the others costs less for these hours.", card=True)]}
    name, part = next((b for b in BULBS if b[0] == query.get("with")), BULBS[0])
    q = query.get("q", "")
    rows = [{"label": n, "figure": usd(r["likely"] * share), **({"note": "Shown"} if n == name else {
        "button": {"label": "Compare", "in_place": True, "open": f"/v1/pages/{BULB}{here}?with={quote(n)}"}})}
        for n, share in BULBS if q.strip().lower() in n.lower()]
    return {**head, "facts": [{"label": "It uses this now", "value": NOW}, {"label": "Instead", "value": name}],
            "board": [*([_note("These prices may be out of date", "The price list is 97 days old.", tone="broken")] if how == "wrong" else []),
                      {"panels": [{"kind": "compare", "key": "side", "title": "Side by side",
                                   "columns": [{"title": NOW, "line": "It uses this now"}, {"title": name, "line": "Instead"}],
                                   "rows": [{"label": "Likely this month", "values": [usd(r["likely"]), usd(r["likely"] * part)]},
                                            {"label": "Difference in a month like this", "values": ["", f"{usd(r['likely'] * (1 - part))} less"]}],
                                   "line": "Another bulb may be less bright."}]},
                      {"panels": [{"kind": "figures", "key": "others", "title": "Others that cost less", "rows": rows, "empty": "Nothing matches this search.",
                                   "search": {"key": "q", "value": q, "placeholder": "Search bulbs"}, "line": "The lowest cost comes first. That is not advice."}]}]}
