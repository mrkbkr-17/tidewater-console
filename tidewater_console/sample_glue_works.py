"""Sample mode's AWS Glue, second part: Crawlers and jobs, the card of each, a run that failed, Costs of runs, and the settings page.

Made up, like the rest of the sample's Glue (sample_glue.py), and with the same kind of answers as the real tool. Run, stop, pause and the two
settings are kept in memory until the restart; each is a plan first, then a yes. Nothing here can reach a cloud account.
"""

from __future__ import annotations

import datetime as dt
import re
import threading
from typing import Any

from .amounts import many, usd
from .paging import cut, page_number

REGION = "us-east-1"
ROWS = 10
WRONG_LIMIT = 120.0     # the limit Costs shows when something is wrong, so that the month is over it
WHAT = "A crawler looks at files and lists them as tables. A job changes data."
COSTS = "What crawlers and jobs cost, from how long they ran. An estimate at list prices, not a bill. Files in S3 are not in it."
TONES = {"Failed": "broken", "Running": "idle", "Stopped": "idle"}
SHOW = (("", "All"), ("failed", "Failed"), ("running", "Running"), ("crawler", "Crawlers"), ("job", "Jobs"))
DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")
HAND = "Only when started"
AMOUNT = re.compile(r"\$?(\d{1,3}(?:,\d{3})+|\d{1,9})(\.\d{1,2})?")
# name: when it runs (a day of the week or None, the hour), runs this month, minutes of one run, how many of the newest failed
TIMES: dict[str, tuple[int | None, int, int, int, int]] = {
    "loans-report": (None, 6, 24, 2, 3), "map-tiles": (6, 4, 3, 1, 1), "seed-list-import": (0, 7, 3, 1, 14), "weather-daily": (None, 5, 24, 10, 0),
    "weather-stations": (None, 5, 24, 4, 0), "clean-loans": (None, 3, 24, 6, 0), "library-loans": (None, 2, 24, 2, 0), "garden-photos": (None, 1, 24, 2, 0)}
OFTEN = {"sensor-merge": (95, 11), "sensor-files": (95, 3)}     # every 6 hours: runs this month, minutes
WHY = {
    "loans-report": ("Its role is not allowed to read or write something it needs.",
                     "Look below at what Glue names: here a file in loans-archive/. Give the job's role access to that folder, then run it again.",
                     "AccessDenied: not authorized to perform s3:GetObject on example-data/loans-archive/2026/part-0001.parquet", "Failed 3 times in a row."),
    "map-tiles": ("A file or folder it reads is not there.",
                  "Check the folder Glue names below: here tiles/2026-q3/. Check that the step before it wrote its files.",
                  "The specified path does not exist: s3://example-data/tiles/2026-q3/", "The run before it worked."),
    "seed-list-import": ("Glue did not say why.", "Open the log in AWS and read the last lines. If the log says nothing either, run it once more.",
                         "Glue gave no message for this run.", "All 3 runs this month failed.")}


def utc() -> dt.datetime:
    """The time now, in UTC."""
    return dt.datetime.now(dt.timezone.utc)


def said(at: dt.datetime) -> str:
    """A time as the pages write it."""
    return f"{at:%Y-%m-%d %H:%M} UTC"


class Work:
    """One crawler or job, and what was done to it here."""

    def __init__(self, n: int, kind: str, name: str, fills: str, last: str, cost: float) -> None:
        self.kind, self.name, self.fills, self.last, self.cost = kind, name, fills, last, cost
        self.day: int | None = None
        self.hour, self.failed, self.apart = 0, 0, 24
        self.paused, self.pressed = False, None if last != "Running" else utc() - dt.timedelta(minutes=11)
        if name in OFTEN:
            self.runs, self.minutes = OFTEN[name]
            self.when, self.apart = "Every 6 hours", 6
        elif name == "year-summary":
            self.runs, self.minutes, self.when = 0, 12, HAND
        else:
            self.day, self.hour, self.runs, self.minutes, self.failed = TIMES.get(name, (5, n % 6 + 1, 3, 4 if kind == "Job" else 2, 0))
            self.when = f"Every {'day' if self.day is None else DAYS[self.day]} at {self.hour:02d}:00 UTC"
            self.apart = 24 if self.day is None else 168
        self.each = round(cost / self.runs, 2) if self.runs else 0.88

    @property
    def path(self) -> str:
        """The address of its card."""
        return f"/v1/pages/work/{self.kind.lower()}/{REGION}/{self.name}"

    @property
    def key(self) -> str:
        """The key of its row in the lists."""
        return f"{self.kind.lower()}-{REGION}-{self.name}"

    def at(self) -> dt.datetime:
        """When its last run began."""
        now = utc()
        if self.pressed:
            return self.pressed
        if self.name == "year-summary":
            return (now - dt.timedelta(days=113)).replace(hour=8, minute=0)
        if self.apart == 6:
            return now.replace(hour=now.hour // 6 * 6, minute=0)
        at = now.replace(hour=self.hour, minute=0)
        if self.day is not None:
            at -= dt.timedelta(days=(at.weekday() - self.day) % 7)
        return at if at <= now else at - dt.timedelta(hours=self.apart)

    def said(self) -> str:
        """When its last run began, in words."""
        return ("Started " if self.last == "Running" else "") + said(self.at())


class Works:
    """All crawlers and jobs, and the two settings. The lock is held for every change, also by the chains."""

    def __init__(self, works: list[tuple[str, str, str, str, float]]) -> None:
        self.lock = threading.Lock()
        self.all = {w[1]: Work(n, *w) for n, w in enumerate(works)}
        self.limit, self.stops = 200.0, False

    def now(self) -> list[tuple[str, str, str, str, float]]:
        """As sample_glue.py's own list, with what was done here."""
        return [(w.kind, w.name, w.fills, w.last, w.cost) for w in self.all.values()]

    def card(self, name: str, why: bool = False) -> str:
        """The address of its card, or of why it failed when that is asked for and it did."""
        w = self.all[name]
        return w.path + ("/why" if why and w.last == "Failed" else "")

    # ------------------------------------------------------------ lists

    @staticmethod
    def cut(rows: list[Work], query: dict[str, str], fits: Any) -> tuple[list[Work], dict[str, Any]]:
        """The rows of one page, and what says which page it is."""
        q = " ".join(query.get("q", "").split())[:200]
        found = [w for w in rows if fits(w) and all(x in f"{w.name} {w.fills if w.kind == 'Crawler' else ''}" for x in q.casefold().split())]
        at, opened = page_number(query.get("page")), query.get("open")
        if opened and any(w.key == opened for w in rows):
            q, found = "", rows
            at = next(n for n, w in enumerate(rows) if w.key == opened) // ROWS + 1
        part = cut(found, at, ROWS)
        return part.rows, {"q": q, "matched": len(found), "total": len(rows), "pager": {**part.pager(),
            "previous_label": "Previous", "next_label": "Next", "ask": "page"}}

    def work(self, query: dict[str, str], shows: str, head: dict[str, Any]) -> dict[str, Any]:
        """The tab Crawlers and jobs: failed and running ones first, searched, narrowed and cut into pages here."""
        page: dict[str, Any] = {"contract": "v1", "kind": "list", "title": "Crawlers and jobs", "line": WHAT, "rows": [], "head": head, "board": []}
        if shows == "empty":
            return {**page, "empty": "No crawlers or jobs yet. The ones made in AWS show here by themselves."}
        if shows == "wrong":
            page["board"].append({"panels": [{
                "kind": "note", "title": "It is not clear whether weather-daily started", "tone": "attention",
                "line": "AWS did not answer in time. Tidewater looked, and no new run is there. It did not try again by itself, so that nothing runs twice.",
                "button": {"label": "Look again", "open": "/v1/pages/work?fresh=1", "in_place": True}}]})
        order = {"Failed": 0, "Running": 1}
        rows = sorted(self.all.values(), key=lambda w: (order.get(w.last, 2), -w.at().timestamp()))
        tests = {"": lambda w: True, "failed": lambda w: w.last == "Failed", "running": lambda w: w.last == "Running",
                 "crawler": lambda w: w.kind == "Crawler", "job": lambda w: w.kind == "Job"}
        show = query.get("show") or query.get("f.last", "").lower()     # Overview's cards say it the second way
        show = show if show in tests else ""
        part, long = self.cut(rows, query, tests[show])
        if query.get("open") and not long["q"] and long["matched"] == len(rows):
            show = ""
        return {**page, "rows": [self.row(w) for w in part], "empty": "Nothing fits this search. Try fewer words, or All.",
                "noun": {"one": "crawler or job", "many": "crawlers and jobs"}, "search": {"placeholder": "Search crawlers and jobs"},
                "columns": [{"key": "title", "label": "Name"}, {"key": "when", "label": "When it runs"}, {"key": "status", "label": "Last run"}],
                "long": {"source": "/v1/pages/work", **long, "pick": {
                    "key": "show", "label": "Show", "as": "chips", "value": show,
                    "choices": [{"value": k, "label": label, "count": sum(map(tests[k], rows))} for k, label in SHOW]}}}

    def row(self, w: Work) -> dict[str, Any]:
        """One crawler or job as a row, with Stop on it while it runs."""
        stop = {"action": {"key": "stop", "label": "Stop", "plan": self.asks(w, "stop"), "undo": "Run it again. It starts from the beginning."}}
        return {"key": w.key, "title": w.name, "line": w.kind + (f" · fills {w.fills}" if w.kind == "Crawler" else ""), "status": w.last, "tone": TONES.get(w.last, "ok"),
                "status_line": w.said(), "cells": {"when": "Paused" if w.paused else w.when}, "open": self.card(w.name, why=True),
                "open_label": "See why" if w.last == "Failed" else "Open", **(stop if w.last == "Running" else {})}

    def costs(self, query: dict[str, str], shows: str, head: dict[str, Any], days: Any) -> dict[str, Any]:
        """The tab Costs. days: draws the month's cost by day, the same chart as on Overview (sample_glue.py)."""
        page: dict[str, Any] = {"contract": "v1", "kind": "list", "title": "Costs of runs", "line": COSTS, "rows": [], "head": head, "board": []}
        rows = [] if shows == "empty" else sorted(self.all.values(), key=lambda w: -w.cost)
        limit = min(self.limit, WRONG_LIMIT) if shows == "wrong" else self.limit
        spent, runs, today = sum(w.cost for w in rows), sum(w.runs for w in rows), utc().date()
        month = (today.replace(day=28) + dt.timedelta(days=4)).replace(day=1) - dt.timedelta(days=1)
        rate, over = spent / today.day * month.day, spent > limit
        bad = [(min(w.failed, w.runs), w.each) for w in rows]
        amber = {"tone": "attention"}
        if over:
            page["head"] = {"check": {"text": "Over your limit", **amber}, **head}
            told = "Tidewater stops only runs tagged SpendGuard = stop." if self.stops else "Nothing was stopped: Tidewater only tells you."
            page["board"].append({"panels": [{
                "kind": "note", "title": f"You are {usd(spent - limit)} over your limit", **amber,
                "line": f"{told} {rows[0].name} costs the most. An admin can change the limit in Settings, AWS Glue.",
                "button": {"label": f"See {rows[0].name}", "open": rows[0].path, "primary": True}}]})
        page["board"].append({"panels": [
            {"kind": "stat", "label": "So far this month", "value": usd(spent), "line": f"of your {usd(limit)} limit",
             "meter": {"value": spent, "of": limit, **(amber if over else {})}, **(amber if over else {})},
            {"kind": "stat", "label": "At this rate", "value": usd(rate), "line": f"by {month.day} {month:%B}", **(amber if rate > limit else {})},
            {"kind": "stat", "label": "Runs this month", "value": runs, "line": f"about {usd(spent / runs)} each" if runs else "Nothing has run."},
            {"kind": "stat", "label": "Runs that failed", "value": usd(sum(n * each for n, each in bad)),
             "line": f"paid for {many(sum(n for n, _ in bad), 'run')}" if rows else "Nothing."}]})
        if not rows:
            return {**page, "empty": "No runs this month. AWS charges for Glue only while something runs. Your databases and tables cost nothing here."}
        page["board"].append({"panels": [days(spent)]})
        part, long = self.cut(rows, query, lambda w: True)
        return {**page, "empty": "Nothing fits this search. Try fewer words.", "noun": {"one": "row"}, "search": {"placeholder": "Search"},
                "columns": [{"key": "title", "label": "Name"}, {"key": "status", "label": "This month", "end": True}],
                "rows": [{"key": w.key, "title": w.name, "line": f"{w.kind}, {many(w.runs, 'run')}", "status": usd(w.cost), "tone": "ok",
                          "meter": {"value": w.cost, "of": rows[0].cost}, "open": w.path} for w in part],
                "long": {"source": "/v1/pages/costs", "title": "By crawler and job, this month", **long}}

    # ------------------------------------------------------------ cards

    def one(self, parts: list[str]) -> dict[str, Any] | None:
        """work/KIND/REGION/NAME, and the same with /why."""
        w = self.all.get(parts[3]) if len(parts) in (4, 5) else None
        if w is None or parts[1:3] != [w.kind.lower(), REGION] or parts[4:] not in ([], ["why"]):
            return None
        return self.why(w) if parts[4:] and w.last == "Failed" else self.detail(w)

    def detail(self, w: Work) -> dict[str, Any]:
        """The card of one crawler or job, with what can be done now."""
        facts = [{"label": "Last run", "value": w.said() + ("" if w.last == "Running" else f", {many(w.minutes, 'minute')}")},
                 {"label": "When it runs", "value": "Paused" if w.paused else w.when, **({"details": f"When resumed: {w.when[0].lower()}{w.when[1:]}"} if w.paused else {})},
                 {"label": "One run costs about", "value": usd(w.each)}, {"label": "This month", "value": f"{usd(w.cost)}, {many(w.runs, 'run')}"}]
        if w.kind == "Crawler":
            facts.append({"label": "Fills", "value": w.fills})
        if w.name == "garden-photos":
            facts.insert(0, {"label": "It finds nothing new", "value": "Found nothing new in 30 crawls in 30 days. Pause its schedule to save about $4.50 a month."})
        actions = []
        if w.when != HAND:
            actions.append({"key": "resume", "label": "Resume its schedule", "plan": self.asks(w, "schedule"), "undo": "Pause it on the same card."} if w.paused else
                           {"key": "pause", "label": "Pause its schedule", "plan": self.asks(w, "unschedule"), "undo": "Resume it on the same card."})
        if w.last == "Running":
            actions.append({"key": "stop", "label": "Stop it", "plan": self.asks(w, "stop"), "undo": "Run it again. It starts from the beginning.", "primary": True})
        else:
            actions.append(self.start(w, "Run it now"))
        links = [{"key": "why", "label": "See why it failed", "open": w.path + "/why"}] if w.last == "Failed" else []
        return {"contract": "v1", "kind": "detail", "title": w.name, "status": w.last, "tone": TONES.get(w.last, "ok"), "facts": facts, "links": links,
                "line": "A job: a script that changes data." if w.kind == "Job" else f"A crawler: it looks at files and lists them in {w.fills}.",
                "board": [{"panels": [self.history(w)]}], "actions": actions}

    def start(self, w: Work, label: str) -> dict[str, Any]:
        """The button that starts it, with the given words."""
        return {"key": "start", "label": label, "plan": self.asks(w, "start"), "undo": "You can stop it while it runs. What it has written by then stays.", "primary": True}

    @staticmethod
    def history(w: Work) -> dict[str, Any]:
        """Its last runs as bars, by how long each took."""
        runs = 1 if w.when == HAND else 14
        columns = []
        for n in reversed(range(runs)):
            at, took = w.at() - dt.timedelta(hours=w.apart * n), round(w.minutes * (1 if n == 0 else 0.8 + n * 13 % 40 / 100), 1)
            bar = {"parts": [{"label": "Failed", "value": took, "tone": "broken"}]} if n < w.failed and w.last == "Failed" else {"value": took}
            columns.append({"label": f"{at:%b} {at.day}", **bar, "display": many(max(1, round(took)), "minute")})
        return {"kind": "bars", "title": "Last run" if runs == 1 else f"Last {runs} runs", "views": [{"columns": columns, "line": "How long each took. Red ones failed."}]}

    def why(self, w: Work) -> dict[str, Any]:
        """The page that says why the last run failed and what to do."""
        wrong, do, own, before = WHY.get(w.name, WHY["seed-list-import"])
        runs = "It is paused." if w.paused else f"It runs {w.when[0].lower()}{w.when[1:]}."
        return {"contract": "v1", "kind": "detail", "title": w.name, "status": "Failed", "tone": "broken",
                "line": f"{w.kind} · {w.said()} · ran {many(w.minutes, 'minute')} · cost about {usd(w.each)}",
                "facts": [{"label": "What went wrong", "value": wrong}, {"label": "What to do", "value": do}, {"label": "Before this", "value": f"{before} {runs}"},
                          {"label": "Glue's own words", "value": own}],
                "links": [{"key": "log", "label": "Open the log in AWS", "url": f"https://console.aws.amazon.com/cloudwatch/home?region={REGION}#logsV2:log-groups",
                           "new_window": True, "details": "Opens AWS's own page; needs your own AWS sign-in"},
                          {"key": "more", "label": f"More about {w.name}", "open": w.path}],
                "actions": [self.start(w, "Run it again")]}

    # ------------------------------------------------------------ plans

    @staticmethod
    def asks(w: Work, what: str) -> dict[str, Any]:
        """The body the console sends to ask for a plan."""
        return {"type": "glue", "action": f"{w.kind.lower()}-{what}", "name": w.name, "region": REGION}

    def plan(self, body: dict[str, Any], shows: str = "normal") -> tuple[int, dict[str, Any]]:
        """What starting, stopping, pausing or a setting would do; an answer other than 200 says why not."""
        action, fields = body.get("action"), body.get("fields")
        fields = fields if isinstance(fields, dict) else {}
        if action in ("set-limit", "set-switch"):
            if shows != "normal":
                return 409, {"message": "Glue's settings cannot be changed now."}
            return self.plan_limit(fields.get("limit")) if action == "set-limit" else self.plan_switch(fields)
        name = body.get("name")
        w = self.all.get(name) if isinstance(name, str) else None
        kind, _, what = action.partition("-") if isinstance(action, str) else ("", "", "")
        if w is None or kind != w.kind.lower() or what not in ("start", "stop", "schedule", "unschedule") or (w.when == HAND and "schedule" in what):
            return 422, {"message": "Glue does not know this change."}
        if (w.last == "Running") == (what == "start") if what in ("start", "stop") else w.paused == (what == "unschedule"):
            return 200, {"status": "nothing to do"}
        title, label, summary, notes = {
            "start": (f"Run {w.name}?", "Run it", [f"{w.kind} {w.name} starts now, once.", f"It costs about {usd(w.each)}, if it takes as long as usual."],
                      ["Its usual schedule stays as it is."]),
            "stop": (f"Stop {w.name}?", "Stop it", ["The run that is going now stops.", "You pay for the time it ran."],
                     ["What it has already written stays."] + ([] if w.paused or w.when == HAND else ["It starts again at its next scheduled time."])),
            "unschedule": (f"Pause {w.name}?", "Pause it", ["It no longer starts by itself."], ["A run that is going now goes on.", "You can still run it by hand."]),
            "schedule": (f"Resume {w.name}?", "Resume it", [f"It starts by itself again: {w.when[0].lower()}{w.when[1:]}."], ["You can still run it by hand."])}[what]
        return 200, self.planned(title, label, summary, notes, {"action": action, "name": w.name})

    @staticmethod
    def planned(title: str, label: str, summary: list[str], notes: list[str], plan: dict[str, Any]) -> dict[str, Any]:
        """A plan in the shape the console draws."""
        return {"status": "planned", "title": title, "confirm_label": label, "summary": summary, "notes": [*notes, "Made up: nothing in AWS changes."],
                "confirm_name": None, "plan": plan}

    def plan_limit(self, typed: Any) -> tuple[int, dict[str, Any]]:
        """The plan for a new monthly limit, from what somebody typed."""
        text = str(typed).strip() if isinstance(typed, (str, int, float)) and not isinstance(typed, bool) else ""
        limit = float(re.sub(r"[$,]", "", text)) if AMOUNT.fullmatch(text) else 0.0
        if not 0 < limit <= 1_000_000:
            return 422, {"message": "The limit cannot be saved like this.", "problems": {"limit": "Type an amount in dollars above 0, like 250 or 99.50."}}
        if limit == self.limit:
            return 200, {"status": "nothing to do"}
        return 200, self.planned("Change the monthly limit?", "Save", [f"Tidewater tells you when the runs of a month cost more than {usd(limit)}. Until now: {usd(self.limit)}."],
                                 ["It stops nothing." if not self.stops else "Runs tagged SpendGuard = stop are stopped over it."], {"action": "set-limit", "limit": limit})

    def plan_switch(self, fields: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """The plan for whether Tidewater may stop runs by itself."""
        on = fields.get("on")
        if fields.get("key") != "stop_runs" or not isinstance(on, bool):
            return 422, {"message": "Glue does not know this setting."}
        if on == self.stops:
            return 200, {"status": "nothing to do"}
        plan = {"action": "set-switch", "on": on}
        if not on:
            return 200, self.planned("Only tell me?", "Only tell me", ["Tidewater stops no run any more. It only tells you."], ["To undo: switch it back here at any time."], plan)
        return 200, self.planned("Let Tidewater stop runs?", "Let it stop runs", [
            "Runs that go on for more than 3 hours are stopped.", f"Over the monthly limit of {usd(self.limit)}, runs that are going are stopped too.",
            "Only crawlers and jobs with the tag SpendGuard = stop."], ["Everything without that tag is left alone.", "To undo: switch it back here at any time."], plan)

    def apply(self, plan: Any) -> tuple[int, dict[str, Any]]:
        """Carries out a plan; run, stop and pause are planned once more first."""
        action = plan.get("action") if isinstance(plan, dict) else None
        with self.lock:
            if action == "set-limit" and type(plan.get("limit")) is float and 0 < plan["limit"] <= 1_000_000:
                self.limit = plan["limit"]
                return 200, {"status": "done", "message": f"Saved: the monthly limit for runs is {usd(self.limit)}."}
            if action == "set-switch" and isinstance(plan.get("on"), bool):
                self.stops = plan["on"]
                return 200, {"status": "done", "message": "Saved: Tidewater may stop runs tagged SpendGuard = stop." if self.stops else "Saved: Tidewater only tells you."}
            status, doc = self.plan(plan) if isinstance(plan, dict) and action not in ("set-limit", "set-switch") else (422, {})
            if status != 200:
                return 422, {"message": "Not a plan this tool made."}
            if doc["status"] != "planned":
                return 200, {"status": "done", "message": "It is already as asked."}
            w, what = self.all[plan["name"]], action.partition("-")[2]
            if what in ("start", "stop"):
                w.last, w.pressed = ("Running" if what == "start" else "Stopped"), utc()
            else:
                w.paused = what == "unschedule"
            word = {"start": "runs now", "stop": "has stopped", "schedule": "runs on its schedule again", "unschedule": "is paused"}[what]
            return 200, {"status": "done", "message": f"{w.name} {word}."}

    # ------------------------------------------------------------ settings

    def settings(self, shows: str) -> dict[str, Any]:
        """The settings page: the connection, which is only shown, and the two settings that can be changed."""
        page: dict[str, Any] = {"title": "AWS Glue settings", "line": "What Tidewater may do with Glue, and in which AWS account.", "wrong": None, "empty": None, "settings": []}
        if shows == "empty":
            return {**page, "state": "off", "pill": {"text": "Not connected", "tone": "idle"}, "empty": {
                "title": "AWS Glue is not turned on yet", "line": "Turning it on from this page is not there yet: name your regions in Glue's settings file."}}
        wrong = shows == "wrong"
        held = {"not_now": "Not while the sign-in is for another account."} if wrong else {}

        def row(card: str, key: str, label: str, display: str, **more: Any) -> dict[str, Any]:
            return {"card": card, "key": key, "label": label, "display": display, **more}
        fixed = {"why": "Shown only. It is changed in Glue's settings file."}
        return {**page, "state": "on", "pill": {"text": "Wrong account", "tone": "broken"} if wrong else {"text": "Connected", "tone": "ok"},
                "wrong": {"title": "Glue reads and changes nothing now", "button": "Check again", "line":
                          "The sign-in on this computer is for another AWS account than the one Glue is set up for. Sign in to the right one. "
                          "Your crawlers and jobs are not touched."} if wrong else None,
                "not_yet": "Not on this page yet: changing what Tidewater may do with Glue, turning it off for now, and disconnecting it.",
                "settings": [
                    row("AWS connection", "account", "Account", "Ends in 6666, and only this one", **fixed),
                    row("AWS connection", "regions", "Region", REGION, **fixed),
                    row("AWS connection", "role", "Role", "tidewater-glue-tool", **fixed),
                    row("Costs", "limit", "Monthly limit for runs", usd(self.limit),
                        button={"label": "Change", "plan": {"type": "glue", "action": "set-limit", "fields": {}}, **held},
                        ask={"title": "Monthly limit for runs", "button": "Save", "field": {"key": "limit", "label": "Limit in US dollars", "value": f"{self.limit:.2f}"},
                             "line": "Tidewater tells you when the runs of a month cost more than this. It stops nothing" + (", except runs tagged for it." if self.stops else ".")}),
                    row("Costs", "stop_runs", "Over the limit, or when a run goes on too long", "Stop it, only runs tagged for it" if self.stops else "Only tell me",
                        value=self.stops, line="Too long is more than 3 hours.",
                        button={"label": "Only tell me" if self.stops else "Let it stop runs",
                                "plan": {"type": "glue", "action": "set-switch", "fields": {"key": "stop_runs", "on": not self.stops}}, **held}),
                    row("Changes made outside Tidewater", "outside", "Check every night", "After 03:00 UTC", **fixed,
                        line="It compares what Tidewater made with what is in Glue now, and tells you. It puts nothing back by itself.")]}
