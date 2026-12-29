"""What the real Tell me (tell_me.py) and the sample's (sample_tell_me.py) have in common: the address, the choices and their checks, how a message
is written in the list, one page of a list, and the words for who may not ask. Nothing here sends or keeps anything."""

from __future__ import annotations

from datetime import date
from typing import Any, Callable

from fastapi import Request

from . import paging

AT = "/api/v1/settings/tell-me"
TEAM_ONLY = "Only the console team sets up Tell me."   # to somebody signed in who may not (guard.py asks)
PER = 8     # rows on a page of a list
PLACES = ("email", "slack", "teams")
ZONES = ("UTC", "London", "Berlin", "New York")
_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
Row = dict[str, Any]
Test = Callable[[Row], bool]


class Refused(Exception):
    """The words for the person."""


def fresh() -> dict[str, Any]:
    """The choices nobody has changed yet, with no kind of message picked."""
    return {"place": "email", "kinds": [], "things": False, "people": False, "money": False, "often": "hour", "at": 8,
            "quiet": True, "quiet_from": 22, "quiet_until": 7, "through": False, "zone": "UTC"}


def _hour(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 23


# Every choice but the kinds: which kinds there are is known only to each Tell me itself.
CHECKS: dict[str, Callable[[Any], bool]] = {
    "place": lambda v: v in PLACES, "often": lambda v: v in ("hour", "each", "day"), "zone": lambda v: v in ZONES,
    "at": _hour, "quiet_from": _hour, "quiet_until": _hour,
    **{k: (lambda v: isinstance(v, bool)) for k in ("things", "people", "money", "quiet", "through")}}


def when(day: date, clock: str) -> str:
    """When a message went out, as the list says it: "Thu 24 Dec, 20:10"."""
    return f"{_DAYS[day.weekday()]} {day.day} {_MONTHS[day.month - 1]}, {clock}"


def page_of(rows: list[Row], tests: dict[str, Test], words: Callable[[Row], str], q: str, show: str, page: int) -> dict[str, Any]:
    """One page of the rows that fit the search and the filter, and how many there are for each filter."""
    show = show if show in tests else "all"
    asked = " ".join(q.lower().split())
    part = paging.cut([r for r in rows if tests[show](r) and asked in words(r).lower()], page, PER)
    return {"rows": part.rows, "total": part.total, "from": part.first, "to": part.last, "page": part.page, "show": show,
            "counts": {k: sum(1 for r in rows if t(r)) for k, t in tests.items()}}


def kinds_page(rows: list[Row], q: str, show: str, page: int) -> dict[str, Any]:
    """One page of the kinds of message, each with whether it is on."""
    return page_of(rows, {"all": lambda k: True, "on": lambda k: k["on"], "off": lambda k: not k["on"]}, lambda k: f"{k['tool']} {k['title']}", q, show, page)


def messages_page(rows: list[Row], arrived: Test, q: str, show: str, page: int) -> dict[str, Any]:
    """One page of the messages. arrived: whether one is known to have arrived, as only the real Tell me has messages it is not sure of."""
    def said(m: Row) -> str:
        return "A test" if m["test"] else " · ".join(f"{p['tool']}: {p['n']} {p['words']}" for p in m["parts"])
    return page_of(rows, {"all": lambda m: True, "ok": lambda m: arrived(m) and not m["test"], "bad": lambda m: m["failed"], "test": lambda m: m["test"]},
                   lambda m: f"{m['when']} {said(m)}", q, show, page)


def listed(request: Request) -> tuple[str, str, int]:
    """The search, the filter and the page an address asks for."""
    p = request.query_params
    return p.get("q", "")[:200], p.get("show", "all"), paging.page_number(p.get("page"))
