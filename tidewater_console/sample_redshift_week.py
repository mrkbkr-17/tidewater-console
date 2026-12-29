"""Sample mode's Redshift, one more of its screens: the busy and empty hours of a usual week, and every hour of the last 92 days. Made-up data.

A part of the one made-up Redshift (sample_warehouses.py), with the real tool's answers: its GET /v1/week and /v1/week/hours, the question behind "Pick
pause times" (GET /v1/forms/redshift_pause, the plan stop) and the settings section Auto-pause. The hours are the same at every start and end on 31 March
2030, in UTC. What someone picks is kept in memory only. Other states by the address: ?example=serverless, empty or wrong.
"""

from __future__ import annotations

import random
from collections import Counter
from datetime import datetime, timedelta
from functools import cache
from statistics import median
from typing import Any, Callable, NamedTuple
from urllib.parse import quote

from fastapi import APIRouter, Request

from . import sample
from .amounts import usd
from .paging import cut, page_number

PATH, HOURS, FORM = "/v1/week", "/v1/week/hours", "/v1/forms/redshift_pause"
TITLE = "Busy and empty hours in a usual week"
DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
LONG = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
END, KEPT, PAGE_SIZE = datetime(2030, 4, 1), 92, 10
RATE, MONTH = 2.17, 365 / 12 / 7        # two nodes, an hour; weeks in a month
CURVE = {7: 40, 8: 180, 9: 420, 10: 390, 11: 260, 12: 140, 13: 230, 14: 250, 15: 210, 16: 160, 17: 120, 18: 30}
SHARE = (1.15, 1, 1.05, 0.95, 0.9)
PILLS = {"wait": "Queries waited", "busy": "Busy", "little": "A little", "idle": "Unused", "paused": "Paused", "unread": "Not known"}
PILLS_SERVERLESS = {"busy": "A lot of work", "little": "A little work", "idle": "No work"}
EMPTY_WEEK = "Tidewater has just begun to keep the hours of reporting."
BLIND = "So an hour may look empty when it is not, and no pause times are suggested. {} The warehouse itself works."
COUNTED = ("An hour counts as empty when no one used it in any of these weeks. It counts as waiting when queries waited 5 seconds or more, on average, in at least half of "
           "them. A query counts in the hour it started, so a long one can make the next hour look empty. Before every pause Tidewater looks again whether somebody uses it.")
COUNTED_SERVERLESS = ("From AWS’s free hourly numbers: how much it worked, and what that cost. Tidewater does not ask a Serverless warehouse who used it or who waited, "
                      "because every question costs money.")
# The settings section Auto-pause, with the real tool's keys and words.
GUARD = {"key": "guard", "label": "Auto-pause", "line": "When the warehouse pauses by itself.", "fields": [
    {"key": "guard_mode", "label": "When a rule fires", "kind": "choice", "default": "report", "choices": [{"value": "pause", "label": "pause"}, {"value": "report", "label": "report"}]},
    {"key": "idle_minutes", "label": "Idle minutes (zero disables the rule)", "kind": "number", "default": 60, "min": 0, "max": 1440, "help": "Use zero or 15 to 1440 minutes."},
    {"key": "never_pause_hours", "label": "Never-pause hours (UTC)", "kind": "list", "default": [],
     "help": "One UTC range per line, like 01-04 (22-02 crosses midnight). Empty: it may pause at any hour."}]}


class Hour(NamedTuple):
    """One hour of the last 92 days: how it was, and what it cost."""

    at: datetime
    state: str
    queries: int
    loads: int
    wait: int
    cost: float


class Cell(NamedTuple):
    """One hour of a usual week, worked out from the same hour of the last four weeks (rows). load: a load usually runs in it."""

    day: int
    hour: int
    rows: list[Hour]
    state: str
    load: bool


@cache
def hours(serverless: bool) -> list[Hour]:
    """Oldest first."""
    rnd, out = random.Random(4177), []
    for i in range(KEPT * 24):
        at = END - timedelta(hours=KEPT * 24 - i)
        d, h, a, b = at.weekday(), at.hour, rnd.random(), rnd.random()
        if serverless:
            cost = 1.5 + b * 0.9 if d in (1, 3) and h in (10, 11, 14) else 0.15 if h >= 22 or h < 6 else 0.2 + a * 0.5 if d < 5 and 8 <= h <= 17 else 0.0
            out.append(Hour(at, "busy" if cost >= 1 else "little" if cost else "idle", 0, 0, 0, cost))
            continue
        ago = (END - at).days
        if ago in (70, 71):
            out.append(Hour(at, "paused", 0, 0, 0, 0.0))
            continue
        if ago == 46 and 13 <= h <= 21:
            out.append(Hour(at, "unread", 0, 0, 0, RATE))
            continue
        asked = round(CURVE[h] * SHARE[d] * (0.92 + a * 0.16)) if d < 5 and h in CURVE else 14 if d == 5 and h == 10 and ago // 7 == 1 else 0
        loads, wait = 6 if h == 2 and 1 <= d <= 5 else 2 if h == 9 and d < 5 else 0, round(14 + b * 24) if d < 5 and h in (9, 10) else 0
        out.append(Hour(at, "wait" if wait else "busy" if asked >= 100 or loads else "little" if asked else "idle", asked + loads, loads, wait, RATE))
    return out


@cache
def cells(serverless: bool) -> list[Cell]:
    """The 168 hours of a usual week, from Monday 00:00."""
    rows: list[list[Hour]] = [[] for _ in range(168)]
    for r in hours(serverless)[-28 * 24:]:
        rows[r.at.weekday() * 24 + r.at.hour].append(r)
    out = []
    for i, four in enumerate(rows):
        n = Counter(r.state for r in four)
        out.append(Cell(i // 24, i % 24, four, "wait" if n["wait"] >= 2 else "busy" if n["wait"] + n["busy"] >= 2 else "little" if n["idle"] < 4 else "idle", sum(r.loads > 0 for r in four) >= 2))
    return out


def saved(never: range | tuple[int, ...]) -> str:
    """Dollars a month, had it paused after an hour without work, but not in these hours. The week is walked twice; the second time counts."""
    on, idle, off = True, 0, 0
    for turn in range(2):
        for c in cells(False):
            if c.state != "idle":
                on, idle = True, 0
            elif on and idle >= 1 and c.hour not in never:
                on = False
            elif on:
                idle += 1
            off += turn and not on
    return f"${off * RATE * MONTH:,.0f}"


def clock(h: int) -> str:
    """A full hour as the pages write it; 24 is 00:00 again."""
    return f"{h % 24:02d}:00"


def date(t: datetime) -> str:
    """A day as the pages write it."""
    return f"{DAYS[t.weekday()]} {t.day} {t:%B}"


def minutes(r: Hour) -> int:
    """How many minutes a Serverless warehouse worked in an hour, from its cost (3 dollars for a whole one)."""
    return round(r.cost / 3 * 60)


def usual(c: Cell, serverless: bool) -> str:
    """What usually happens in an hour of the week, in words."""
    if serverless:
        return "no work, costs nothing" if c.state == "idle" else f"about {round(median(map(minutes, c.rows)))} minutes of work, {usd(median(r.cost for r in c.rows))}"
    used = sum(r.state != "idle" for r in c.rows)
    if used < 2:
        return "used in 1 of 4 weeks" if used else "unused"
    waited = f", each waited about {round(median(r.wait for r in c.rows))} seconds" if c.state == "wait" else ""
    return f"about {round(median(r.queries for r in c.rows))} queries{waited}{', and a load ran' if c.load else ''}"


def cell(c: Cell, serverless: bool) -> dict[str, Any]:
    """An hour of the week as the picture needs it, with the card of its four weeks."""
    span, said = f"{LONG[c.day]}, {clock(c.hour)} to {clock(c.hour + 1)}", usual(c, serverless)
    rows = [[date(r.at), f"{minutes(r)} min" if r.cost else "none", usd(r.cost)] if serverless else [date(r.at), f"{r.queries:,}", f"{r.wait} s", str(r.loads)] for r in reversed(c.rows)]
    return {"day": c.day, "hour": c.hour, "state": c.state, "load": c.load, "mark": ("!" if c.state == "wait" else "") + ("L" if c.load else ""), "title": span, "said": f"{span}: {said}.",
            "line": f"A usual week: {said}.", "heads": ["Day", "Work", "Cost"] if serverless else ["Day", "Queries", "Waited", "Loads"], "rows": rows,
            "foot": f"It ran all the same, for ${RATE} each time." if c.state == "idle" and not serverless else "",
            "button": {"label": "See this hour in the list", "opens": f"{HOURS}?search={quote(f'{LONG[c.day]} {clock(c.hour)}')}"}}


def loads_card(avoid: list[str], better: str, *more: dict[str, Any]) -> dict[str, Any]:
    """The card that says when to run a heavy load; more: buttons before Close."""
    return {"title": "When to run a heavy load", "parts": [{"title": "Avoid", "lines": avoid}, {"title": "Better", "lines": [better]},
            {"title": "How to move it", "lines": ["Change the hour where the load is set up. Tidewater does not move it for you."]}], "buttons": [*more, {"label": "Close"}]}


def how(r: Hour, serverless: bool) -> str:
    """How one hour went, in words."""
    if serverless:
        return f"{minutes(r)} minutes of work" if r.cost else "It cost nothing."
    if r.state in ("paused", "unread", "idle"):
        return {"paused": "It cost nothing to run.", "unread": "It ran, but its queries were not read.", "idle": "It ran all the same."}[r.state]
    return f"{r.queries:,} queries" + (f", {r.loads} loads among them" if r.loads else "") + (f", waited {r.wait} s on average" if r.wait else "")


def row(r: Hour, serverless: bool) -> dict[str, Any]:
    """One hour as a row of the list, with its card."""
    day, time = date(r.at), f"{clock(r.at.hour)} to {clock(r.at.hour + 1)} UTC"
    pill = {"label": (PILLS_SERVERLESS if serverless else PILLS)[r.state], "tone": "attention" if r.state == "wait" else "idle"}
    facts = [("Work", f"{minutes(r)} min")] if serverless else [("Queries", "not known" if r.state == "unread" else "0")] if r.state in ("unread", "paused") else \
        [("Queries", f"{r.queries:,}"), ("Loads among them", str(r.loads)), ("Waited, on average", f"{r.wait} s")]
    return {"id": f"{r.at:%Y-%m-%dT%H}", "day": day, "time": time, "pill": pill, "line": how(r, serverless), "cost": usd(r.cost), "button": {"label": "Details", "card": {
        "title": day, "line": time, "pill": pill, "facts": [{"label": a, "value": b} for a, b in (*facts, ("Cost of the hour", usd(r.cost)))],
        "foot": "Tidewater does not ask a Serverless warehouse which queries these were: every question costs money." if serverless else
                "Which queries they were is known for today only, on the Queries tab.", "buttons": [{"label": "Close"}]}}}


class Week:
    """The stand-in's state: the settings of Auto-pause, and whether somebody picked them (else nothing pauses, as in the real tool)."""

    def __init__(self) -> None:
        self.guard: dict[str, Any] = {f["key"]: f["default"] for f in GUARD["fields"]}     # type: ignore[attr-defined]
        self.rule = False

    def pauses(self) -> bool:
        """Whether it pauses by itself now."""
        return bool(self.rule and self.guard["guard_mode"] == "pause" and self.guard["idle_minutes"])

    def save(self, body: dict[str, Any]) -> None:
        """Keeps the settings of Auto-pause that were sent; a key it does not know is passed over."""
        self.guard.update({k: v for k, v in body["values"].items() if k in self.guard})
        self.rule = self.rule or body.get("rule") is True

    @staticmethod
    def base(title: str, serverless: bool, note: dict[str, Any] | None = None) -> dict[str, Any]:
        """What both pages have in common, for the warehouse with nodes or the Serverless one."""
        name, line = ("try-out", "Serverless · 8 RPU") if serverless else ("reporting", "2 nodes · ra3.xlplus")
        return {"title": title, "warehouse": {"value": f"{'serverless' if serverless else 'provisioned'}.us-east-1.{name}", "name": name, "line": f"{line} · us-east-1"}, "note": note, "example": True}

    @staticmethod
    def blind(again: str) -> dict[str, Any]:
        """The note that everyone's queries cannot be seen; again: where Check again leads."""
        return {"tone": "broken", "title": "Tidewater can’t see everyone’s queries", "line": BLIND.format("A database administrator runs one line inside reporting, once."),
                "buttons": [{"label": "Show me the line", "opens": "/v1/setup/queries", "primary": True}, {"label": "Check again", "opens": again}]}

    def pause_card(self) -> dict[str, Any]:
        """The card Pick pause times, with what each choice would save."""
        values = {"guard_mode": "pause", "idle_minutes": 60, "never_pause_hours": ["19-03"]}
        return {"title": "Pick pause times", "line": "Step 1 of 2: nothing changes yet", "choices": [
            {"value": "keep", "label": "After 1 hour without work, but never from 19:00 to 03:00", "suggested": True, "disabled": False,
             "line": f"The load at 02:00 still finds it running. Saves about {saved((19, 20, 21, 22, 23, 0, 1, 2))} a month.",
             "settings": {"section": "guard", "values": values, "rule": True}},
            {"value": "any", "label": "After 1 hour without work, at any hour", "suggested": False, "disabled": False, "form": f"{FORM}?pick=self&minutes=60",
             "line": f"Saves about {saved(())} a month. First move the load at 02:00: it would be paused then, and the load would fail."}],
            "parts": [{"title": "Good to know", "lines": ["Somebody presses Start in the morning. It is ready in about five minutes.", "It never pauses while somebody uses it. Your data stays.",
                                                          "The savings are an estimate from the last four weeks."]}],
            "buttons": [{"label": "Cancel"}, {"label": "Continue", "primary": True}]}

    def helps(self, serverless: bool) -> list[dict[str, Any]]:
        """What helps, in rows. Pausing is offered only while it does not pause by itself."""
        def one(key: str, title: str, line: str, button: dict[str, Any], suggested: bool) -> dict[str, Any]:
            return {"key": key, "title": title, "line": line, "price": "", "suggested": suggested, "button": {**button, "primary": suggested}}
        if serverless:
            return [one("night", "Find what wakes it at night", "About 3 minutes of work every hour, also at weekends. It is often a small job or a dashboard that refreshes by itself.",
                        {"label": "See those hours", "opens": f"{HOURS}?show=night"}, True),
                    one("move", "Run heavy loads away from the busy hours", "Better from 18:00 to 22:00. A load costs the same at any hour, but fewer people notice it.", {"label": "See the hours", "card": loads_card(
                        ["Tuesday and Thursday, 10:00 to 12:00 and 14:00 to 15:00: the most work."], "Any day, 18:00 to 22:00: hardly any work.")}, False)]
        out = [one("move", "Move the 09:00 load to 19:00", "It runs when most people ask, and their queries wait. At 19:00 no one waits for it.", {"label": "See the hours", "card": loads_card(
            ["Workdays, 09:00 to 11:00: queries wait.", "Workdays, 08:00 to 18:00: many people ask."],
            "Workdays at 19:00: the last people are gone. It pauses an hour after the load, if you pick pause times.", {"label": "See the loads at busy hours", "opens": f"{HOURS}?show=lw"})}, True)]
        if not self.pauses():
            out.append(one("pause", "Pause it in the empty hours", "It pauses by itself after an hour without work.", {"label": "Pick pause times", "card": self.pause_card()}, False))
        return out

    def week(self, example: str) -> dict[str, Any]:
        """The picture of a usual week in one of its states."""
        serverless = example == "serverless"
        doc: dict[str, Any] = {"kind": "week", "state": "week", **self.base(TITLE, serverless), "headline": "", "line": "", "days": list(DAYS), "hours": [], "cells": [], "legend": [], "hint": "",
                               "range": "", "link": {"label": f"See every hour of the last {KEPT} days", "opens": HOURS}, "helps": None, "about": None, "empty": None}
        if example == "wrong":
            return {**doc, "state": "blind", "note": self.blind(PATH), "link": None,
                    "line": "Not known until Tidewater can see everyone’s queries. An hour that looks empty but is not would be worse than no picture."}
        if example == "empty":
            return {**doc, "state": "empty", "empty": {"title": "No week to show yet", "line": f"{EMPTY_WEEK} Its first week shows here after seven days."}}
        idle = sum(c.state == "idle" for c in cells(False))
        said = ("Most work is on Tuesday and Thursday.", "An hour without work costs nothing. But something small wakes it every night, from 22:00 to 06:00.") if serverless else \
            ("Busy on workdays, empty at night and at weekends.", f"Queries wait on workdays from 09:00 to 11:00. No one uses it in {idle} of the 168 hours of a week.")
        legend = [("idle", "", "No work, costs nothing"), ("little", "", "A little"), ("busy", "", "A lot: $1 or more in the hour")] if serverless else \
            [("idle", "", "Unused"), ("little", "", "A little"), ("busy", "", "Busy: 100 queries or more, or a load"), ("wait", "!", "Queries waited"), ("", "L", "A load ran")]
        return {**doc, "headline": said[0], "line": said[1], "hours": [clock(h) for h in range(24)], "cells": [cell(c, serverless) for c in cells(serverless)],
                "legend": [{"state": s, "mark": m, "label": label} for s, m, label in legend], "hint": "Point at an hour, or press it, to see its weeks.",
                "range": "From the last four weeks, 4 to 31 March. Times are UTC.", "helps": {"title": "What helps", "rows": self.helps(serverless)},
                "about": {"title": "How this is counted", "line": COUNTED_SERVERLESS if serverless else COUNTED}}

    def listed(self, query: dict[str, str]) -> dict[str, Any]:
        """Every hour that was kept, newest first, searched, narrowed and cut into pages here."""
        example = query.get("example", "")
        serverless = example == "serverless"
        doc: dict[str, Any] = {"kind": "week-hours", "state": "list", **self.base("Hour by hour", serverless), "heading": f"The last {KEPT} days, newest first", "rows": [], "filters": [],
                               "columns": ["When", "How it was", "Cost of the hour"], "search": "", "show": "all", "total": 0, "matched": 0, "pager": None, "empty": None,
                               "placeholder": "Search by day, date or hour, like Monday 09:00", "buttons": [{"label": "Back to Queries", "opens": "/v1/pages/queries"}]}
        if example == "wrong":
            return {**doc, "state": "blind", "note": self.blind(HOURS)}
        if example == "empty":
            return {**doc, "state": "empty", "empty": {"title": "No hours yet", "line": f"{EMPTY_WEEK} The first ones show here within an hour or two."}}
        every = hours(serverless)
        kinds: dict[str, tuple[str, Callable[[Hour], bool]]] = {"all": ("All", lambda r: True), "busy": ("A lot of work", lambda r: r.state == "busy"), "idle": ("No work", lambda r: r.state == "idle"),
                 "night": ("Small work at night", lambda r: r.state == "little" and (r.at.hour >= 22 or r.at.hour < 6))} if serverless else \
            {"all": ("All", lambda r: True), "wait": ("Queries waited", lambda r: r.state == "wait"), "lw": ("A load ran while others waited", lambda r: r.state == "wait" and r.loads > 0),
             "idle": ("Unused", lambda r: r.state == "idle"), "paused": ("Paused", lambda r: r.state == "paused"), "unread": ("Not known", lambda r: r.state == "unread")}
        show, search = query.get("show", "") if query.get("show") in kinds else "all", query.get("search", "").strip()[:100]
        words = search.lower().split()
        hits = [r for r in reversed(every) if kinds[show][1](r) and all(w in f"{LONG[r.at.weekday()]} {date(r.at)} {r.at:%Y-%m-%d %H:%M}".lower() for w in words)]
        part = cut(hits, page_number(query.get("page")), PAGE_SIZE)
        line = f"Showing {part.first:,} to {part.last:,} of {len(hits):,} hours, {usd(sum(r.cost for r in hits), cents=False)} in all" if hits else "Nothing matches this search."
        return {**doc, "rows": [row(r, serverless) for r in part.rows], "filters": [{"key": k, "label": label, "count": sum(map(has, every))} for k, (label, has) in kinds.items()], "search": search,
                "show": show, "total": len(every), "matched": len(hits),
                "empty": None if hits else {"title": "Nothing matches this search.", "line": "", "button": {"label": "Clear the search", "opens": HOURS}},
                "pager": {**part.pager(), "previous_label": "Previous", "next_label": "Next", "line": line}}

    # ------------------------------------------------------------ the question behind "at any hour", its plan and its yes
    def form(self, query: dict[str, str]) -> dict[str, Any]:
        """The question after "at any hour": how long it waits without work."""
        times = {"30": "30 minutes", "60": "1 hour", "120": "2 hours"}
        return {"kind": "form", "title": "Pause reporting", "intro": "reporting is running. No one has used it for 12 minutes.", "line": "Step 1 of 2: nothing changes when you press Continue.", "fields": [
            {"key": "pick", "label": "What to do", "kind": "choice", "required": True, "default": "self", "drawn": "cards",
             "choices": [{"value": "self", "label": "Pause it by itself from now on", "line": "After this long without work.", "suggested": True, "with": "minutes"}]},
            {"key": "minutes", "label": "After this long without work", "kind": "choice", "required": True, "default": query["minutes"] if query.get("minutes") in times else "60",
             "choices": [{"value": k, "label": v} for k, v in times.items()], "help": "This computer does the pausing, so it must be on."}],
            "submit": {"label": "Continue", "plan": {"type": "redshift", "action": "stop"}}, "example": True}

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What pausing by itself would do."""
        fields = body.get("fields")
        asked = str(fields.get("minutes")) if isinstance(fields, dict) and fields.get("pick") == "self" else ""
        if asked not in ("30", "60", "120"):
            return 422, {"message": NOT_YET, "problems": {"minutes": "Pick a time."}}
        long = "1 hour" if asked == "60" else "2 hours" if asked == "120" else "30 minutes"
        return 200, {"action": "stop", "status": "planned", "title": "Pause reporting by itself?", "summary": [f"It pauses after {long} without work."],
                     "will": [f"It pauses after {long} without work, at any hour."], "wont": ["Your data stays as it is.", "It never pauses while somebody uses it."],
                     "undo": "Set idle minutes to zero under Settings, Auto-pause.", "notes": ["Example only. Nothing is changed."], "confirm_name": None, "confirm_label": "Pause it by itself",
                     "apply": "/v1/apply", "plan": {"action": "stop", "minutes": asked}}

    def apply(self, sealed: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Turns pausing by itself on, at any hour."""
        status, now = self.plan({"fields": {"pick": "self", "minutes": sealed.get("minutes")}})
        if status == 200:
            self.save({"values": {"guard_mode": "pause", "idle_minutes": int(now["plan"]["minutes"]), "never_pause_hours": []}, "rule": True})
            return 200, {"status": "done", "message": "reporting pauses by itself from now on.", "next": "Example only. Nothing is changed in AWS.", "example": True}
        return status, now


NOT_YET = "Not yet. Look at the marked field."


def add(r: APIRouter, state: Week, refusal: sample.Refusal) -> None:
    """Its addresses, on the made-up Redshift's own router. refusal: why this person gets nothing; None for an admin."""
    @r.get(PATH)
    def week(request: Request) -> Any:
        return refusal(request) or state.week(request.query_params.get("example", ""))

    @r.get(HOURS)
    def listed(request: Request) -> Any:
        return refusal(request) or state.listed(dict(request.query_params))

    @r.get(FORM)
    def form(request: Request) -> Any:
        return refusal(request) or state.form(dict(request.query_params))
