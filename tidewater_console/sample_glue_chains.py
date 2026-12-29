"""Sample mode's AWS Glue, third part: Chains with their steps, All runs, and what was changed outside Tidewater.

Made up, over the same crawlers and jobs as sample_glue_works.py, and with the same kind of answers as the real tool. Each page
stands in the place of a tab, with no tab of its own: the first two are views, the last opens from a line on Databases and tables. Starting again, switching and keeping are kept in memory until the restart; each
is a plan first, then a yes. Nothing here can reach a cloud account.
"""

from __future__ import annotations

import csv
import datetime as dt
import io
from typing import Any
from urllib.parse import urlencode

from .amounts import many, usd
from .paging import cut, page_number
from .sample_glue_works import HAND, REGION, ROWS, TONES, WHY, Work, Works, said, utc

WORK_VIEWS = (("list", "List", "/v1/pages/work"), ("chains", "Chains", "/v1/pages/chains"), ("runs", "All runs", "/v1/pages/work/runs"))
OUTSIDE, OUTSIDE_AT = "Changed outside Tidewater", "/v1/pages/drift"
# name, its steps in order, whether it is on
CHAINS: list[tuple[str, tuple[str, ...], bool]] = [
    ("library-nightly", ("library-loans", "clean-loans", "loans-report", "year-summary"), True), ("map-tiles-weekly", ("map-tiles", "trains-tidy"), True),
    ("seed-import", ("trees-files", "seed-list-import"), True), ("sensor-merge-6h", ("sensor-files", "sensor-merge"), True),
    ("weather-morning", ("weather-stations", "weather-daily"), True),
    *[(f"{w}-weekly", (f"{w}-files", f"{w}-tidy"), w != "birds") for w in "parks buses museums rivers markets schools bridges birds harbour trails".split()]]
GONE = ("weather-morning", 2)       # the step that is not there any more when something is wrong
RUN_WORDS = {"failed": "Failed", "running": "Running", "ok": "Fine"}
FILE_HEADS = ("Name", "Kind", "Chain", "Region", "Started (UTC)", "Minutes", "Result", "Why it failed", "Cost in dollars, about", "Read on (UTC)")
RESULT = {"Failed": "failed", "Running": "running", "Stopped": "stopped"}
# key, kind, what is different
DRIFT = (("weather.stations", "Table", "Location: was s3://example-data/weather/stations-1/, now s3://example-data/weather/stations/."),
         ("clean-loans", "Job", "Time limit (minutes): was 60, now 480."), ("garden-photos", "Schedule or chain step", "Schedule: was 01:00 UTC, now 01:30 UTC."))
SOMEBODY, LOOKS = "Somebody changed these in AWS, not with Tidewater. ", "Tidewater looks every night and changes nothing by itself."
UNFINISHED = "The check of last night did not finish"
# What to do, where a chain stopped; any other is told what its run says.
DO = {"loans-report": "Give the job's role access to loans-archive/, then start again from this step.", "map-tiles": "Look whether tiles/2026-q3/ is there, then start the chain again."}
UNDO = "Stop the step that is running. What it has written by then stays."


def views(of: tuple[tuple[str, str, str], ...], on: str) -> list[dict[str, Any]]:
    """The switch between views of one page, with the one that is open marked."""
    return [{"key": k, "label": label, "open": at, **({"on": True} if k == on else {})} for k, label, at in of]


def words(query: dict[str, str], key: str) -> str:
    """Search words from an address, with single spaces and at most 200 characters."""
    return " ".join(query.get(key, "").split())[:200]


class Chains:
    """The chains and what drifted. Whether a crawler or job runs or failed is kept in works, which both share."""

    def __init__(self, works: Works) -> None:
        self.works = works
        self.steps = {name: steps for name, steps, _ in CHAINS}
        self.off = {name for name, _, on in CHAINS if not on}
        self.settled: dict[str, str] = {}       # what drifted: "kept" or "back"

    # ------------------------------------------------------------ chains

    def look(self, name: str, wrong: bool) -> tuple[str, str, str, int]:
        """Its state, its tone, the words under it, and the step it is about (0: none)."""
        steps = [self.works.all[s] for s in self.steps[name]]
        if wrong and name == GONE[0]:
            return "Step missing", "broken", f"{steps[GONE[1] - 1].name} is not there any more", GONE[1]
        if name in self.off:
            return "Off", "idle", "Nothing starts by itself", 0
        for n, w in enumerate(steps, 1):
            if w.last in RESULT:
                return "Running" if w.last == "Running" else "Stopped", TONES[w.last], f"At step {n} of {len(steps)}, {w.name}", n
        return "Fine", "ok", said(steps[0].at()), 0

    def states(self, name: str, wrong: bool) -> list[str]:
        """The state of each step for the row of dots: fine, failed, running, stopped, missing, or "" for not run."""
        at = self.look(name, wrong)
        steps = [self.works.all[s] for s in self.steps[name]]
        if at[0] == "Off":
            return [""] * len(steps)
        return ["fine" if not at[3] or n < at[3] else "" if n > at[3] else "missing" if at[0] == "Step missing" else RESULT[w.last] for n, w in enumerate(steps, 1)]

    def starts(self, name: str) -> str:
        """When the chain starts: when its first step does."""
        return self.works.all[self.steps[name][0]].when

    def chains(self, query: dict[str, str], shows: str, head: dict[str, Any]) -> dict[str, Any]:
        """The view Chains: the list, stopped ones first, searched and cut into pages here."""
        page: dict[str, Any] = {"contract": "v1", "kind": "list", "title": "Chains", "line": "What starts what. A step runs only when the one before it worked.",
                                "rows": [], "head": head, "board": [], "views": views(WORK_VIEWS, "chains")}
        if shows == "empty":
            return {**page, "empty": "No chains yet. A chain runs a crawler or job, and then the next one when it worked. Chains made in AWS itself are not shown here."}
        wrong = shows == "wrong"
        if wrong:
            page["board"].append({"panels": [{
                "kind": "note", "title": "It is not clear whether library-nightly started", "tone": "attention",
                "line": "AWS did not answer in time. Tidewater looked, and no new run is there yet. It did not try again by itself, so that nothing runs twice.",
                "button": {"label": "Look again", "open": "/v1/pages/chains?fresh=1", "in_place": True}}]})
        looks = {name: self.look(name, wrong) for name in self.steps}
        group = {"Stopped": "stopped", "Step missing": "stopped", "Running": "running", "Off": "off"}
        order = ["stopped", "running", "", "off"]
        names = sorted(self.steps, key=lambda n: order.index(group.get(looks[n][0], "")))
        show, q = query.get("show", ""), words(query, "q")
        show = show if show in group.values() else ""
        fits = [n for n in names if all(w in f"{n} {' '.join(self.steps[n])}" for w in q.casefold().split())]
        found = [n for n in fits if not show or group.get(looks[n][0]) == show]
        part = cut(found, page_number(query.get("page")), ROWS)
        stopped = sum(group.get(v[0]) == "stopped" for v in looks.values())
        rows = []
        for n in part.rows:
            state, tone, line, _ = looks[n]
            rows.append({"key": f"{REGION}-{n}", "title": n, "line": self.starts(n), "status": state, "tone": tone, "status_line": line, "open": f"/v1/pages/chains/{REGION}/{n}",
                         "open_label": "See where" if group.get(state) == "stopped" else "Open",
                         "cells": {"steps": {"text": f"{many(len(self.steps[n]), 'step')}, from {self.steps[n][0]}", "parts": self.states(n, wrong)}}})
        choices = [("", "All"), ("stopped", "Stopped"), ("running", "Running"), ("off", "Off")]
        return {**page, "rows": rows, "head": {"check": {"text": f"{stopped} stopped", "tone": "broken"} if stopped else {"text": "All fine", "tone": "ok"}, **head},
                "empty": "Nothing fits this search. Try fewer words, or All.", "noun": {"one": "chain"}, "search": {"placeholder": "Search chains, crawlers and jobs"},
                "columns": [{"key": "title", "label": "Chain"}, {"key": "steps", "label": "Steps"}, {"key": "status", "label": "Last time"}],
                "long": {"source": "/v1/pages/chains", "q": q, "matched": len(found), "total": len(names), "pager": {**part.pager(), "ask": "page"},
                    "pick": {"key": "show", "label": "Show", "as": "chips", "value": show, "choices": [
                        {"value": k, "label": label, "count": sum(not k or group.get(looks[n][0]) == k for n in fits)} for k, label in choices]}}}

    def chain(self, name: str, shows: str) -> dict[str, Any] | None:
        """The card of one chain: its steps, what is wrong, its last 14 times and what can be done. None: there is no such chain."""
        if name not in self.steps:
            return None
        wrong = shows == "wrong"
        state, tone, _, at = self.look(name, wrong)
        steps, states = [self.works.all[s] for s in self.steps[name]], self.states(name, wrong)
        rows, board = [], []
        for n, (w, was) in enumerate(zip(steps, states), 1):
            ran = {"fine": f"{said(w.at())}, {many(w.minutes, 'minute')}", "failed": f"{said(w.at())}, failed after {many(w.minutes, 'minute')}", "stopped": f"{said(w.at())}, stopped",
                   "running": f"Running since {said(w.at())}", "missing": "Not there any more"}.get(was, "Off" if state == "Off" else "Waits" if state == "Running" else "Cannot start" if wrong and name == GONE[0] else "Did not start")
            rows.append({"n": n, "label": w.name, "line": f"{w.kind} · {ran}", "state": was or "not-run", "tone": {"fine": "ok", "failed": "broken", "missing": "broken"}.get(was, "idle"),
                         **({"button": {"label": "This run", "open": self.run_at(w, 0)}} if was == "failed" else {})})
        board.append({"panels": [{"kind": "figures", "title": "Steps", "look": "steps", "rows": rows}]})
        if "missing" in states:
            board.append({"panels": [{"kind": "note", "tone": "broken", "at_step": at, "title": "This job was deleted.",
                                      "line": "The steps after it cannot start. Switch the chain off, remove it and make it again without this step."}]})
        elif "failed" in states:
            why = WHY.get(steps[at - 1].name, WHY["seed-list-import"])
            board.append({"panels": [{"kind": "note", "tone": "broken", "at_step": at, "title": why[0], "line": DO.get(steps[at - 1].name, why[1])}]})
        failed = steps[at - 1].failed if "failed" in states else 0
        times, first = [], steps[0]
        for n in reversed(range(14)):
            day = first.at() - dt.timedelta(hours=first.apart * n)
            bar = {"parts": [{"label": "Stopped", "value": at, "tone": "broken"}], "display": f"stopped at step {at}"} if n < failed else {"value": len(steps), "display": "all steps"}
            times.append({"label": f"{day:%b} {day.day}", **bar})
        board.append({"panels": [{"kind": "bars", "title": "Last 14 times", "views": [{"columns": times, "line": "How far it came. Red ones stopped."}]}]})
        line = {"Off": "It is off. Nothing starts by itself.", "Running": f"It is at step {at} of {len(steps)}.", "Step missing": "It cannot finish: a step is missing.",
                "Stopped": f"It stopped at step {at} of {len(steps)}" + (f", the last {failed} times." if failed > 1 else ".")}.get(state, "All steps worked the last time.")

        def ask(key: str, label: str, action: str, primary: bool = False, undo: str = UNDO, **fields: Any) -> dict[str, Any]:
            return {"key": key, "label": label, "undo": undo, "plan": {"type": "glue", "action": action, "name": name, "region": REGION, **({"fields": fields} if fields else {})},
                    **({"primary": True} if primary else {})}
        switch = "Switch it on again on the same card."
        actions = [ask("on", "Switch on", "chain-on", True, "Switch it off again on the same card.")] if state == "Off" else [ask("off", "Switch off", "chain-off", state == "Step missing", switch)]
        if state == "Stopped" and at > 1:
            actions += [ask("beginning", "Start from the beginning", "chain-again", step=1), ask("again", f"Start again from {steps[at - 1].name}", "chain-again", True, step=at)]
        elif state in ("Stopped", "Fine"):
            actions.append(ask("beginning", "Start from the beginning", "chain-again", True, step=1))
        return {"contract": "v1", "kind": "detail", "title": name, "status": state, "tone": tone, "line": line, "board": board,
                "facts": [{"label": "Starts", "value": f"Off (was: {self.starts(name)})" if state == "Off" else self.starts(name)},
                          {"label": "One time through costs about", "value": usd(sum(w.each for w in steps))}],
                "actions": actions}

    # ------------------------------------------------------------ all runs

    @staticmethod
    def run_at(w: Work, n: int) -> str:
        """The address of one run; n counts back from the last one, which is 0."""
        return f"/v1/pages/work/runs/{w.kind.lower()}/{REGION}/{w.name}/{n}"

    def of(self, w: Work) -> str | None:
        """The chain a crawler or job is a step of, if any."""
        return next((name for name, steps in self.steps.items() if w.name in steps), None)

    def result(self, w: Work, n: int) -> str:
        """How the run n before the last one went: only the newest ones of something that failed did fail."""
        return (w.last if w.last in RESULT else "Fine") if n == 0 else "Failed" if w.last == "Failed" and n < w.failed else "Fine"

    def every(self, days: int) -> list[tuple[dt.datetime, Work, int, str]]:
        """Each run since then, the newest first: when, of what, which one before the last, and how it went."""
        now = utc()
        since = now.replace(hour=0, minute=0) if days == 1 else now - dt.timedelta(days=days)
        out = []
        for w in self.works.all.values():
            if w.when == HAND and w.last not in RESULT:
                continue
            for n in range(1 if w.when == HAND else 30 * 24 // w.apart):
                at = w.at() - dt.timedelta(hours=w.apart * n)
                if at >= since:
                    out.append((at, w, n, self.result(w, n)))
        return sorted(out, key=lambda r: (r[0], r[1].name), reverse=True)

    def runs(self, query: dict[str, str], shows: str, head: dict[str, Any]) -> dict[str, Any]:
        """The view All runs: what failed most, and every run since the chosen day, searched and cut into pages here."""
        page: dict[str, Any] = {"contract": "v1", "kind": "list", "title": "All runs", "line": "Every run of your crawlers and jobs in the last 30 days, the newest first.",
                                "rows": [], "head": head, "board": [], "views": views(WORK_VIEWS, "runs"), "search": False, "noun": {"one": "run"}}
        if shows == "empty":
            return {**page, "empty": "No runs in the last 30 days. When a crawler or job runs, it shows here by itself."}
        if shows == "wrong":
            page["board"].append({"panels": [{"kind": "note", "title": "Tidewater cannot read Glue right now", "tone": "broken",
                                              "line": "AWS did not answer. The runs below are from 20 minutes ago. Your crawlers and jobs keep running in AWS.",
                                              "button": {"label": "Try again", "open": "/v1/pages/work/runs?fresh=1", "in_place": True, "primary": True}}]})
        q, kind, show = words(query, "search"), query.get("kind", ""), query.get("show", "all")
        days = {"1": 1, "7": 7}.get(query.get("days", ""), 30)
        there = self.every(days)
        count: dict[str, list[int]] = {}
        for _, w, _, went in there:
            c = count.setdefault(w.name, [0, 0])
            c[0] += went == "Failed"
            c[1] += 1
        most = sorted((n for n, c in count.items() if c[0]), key=lambda n: (-count[n][0], -count[n][0] / count[n][1]))[:5]
        page["board"].append({"panels": [{"kind": "figures", "title": f"Failed most, {'today' if days == 1 else f'last {days} days'}", "empty": "Nothing failed.",
                                          "line": "How many of its runs failed.", "rows": [
            {"label": n, "line": WHY.get(n, WHY["seed-list-import"])[0], "figure": f"{count[n][0]} of {count[n][1]}", "meter": {"value": count[n][0], "of": count[n][1], "tone": "broken"},
             "button": {"label": "Show them", "in_place": True, "open": "/v1/pages/work/runs?" + urlencode({"search": n, "show": "failed", **({} if days == 30 else {"days": days})})}}
            for n in most]}]})
        fits = [r for r in there if (not kind or r[1].kind.lower() == kind) and all(x in f"{r[1].name} {self.of(r[1]) or ''}" for x in q.casefold().split())]
        tests = {"all": None, "failed": "Failed", "running": "Running", "ok": "Fine"}
        show = show if show in tests else "all"
        found = [r for r in fits if show == "all" or r[3] == tests[show]]
        part = cut(found, page_number(query.get("page")), ROWS)
        kept = {k: v for k, v in (("search", q), ("kind", kind), ("days", "" if days == 30 else str(days)), ("show", "" if show == "all" else show)) if v}

        def to(n: int) -> str:
            asked = urlencode({**kept, **({"page": n} if n > 1 else {})})
            return "/v1/pages/work/runs" + (f"?{asked}" if asked else "")
        labels = {"all": "All", "failed": "Failed", "running": "Running", "ok": "Fine"}
        return {**page, "empty": "Nothing matches this search.",
                "columns": [{"key": "title", "label": "Name"}, {"key": "started", "label": "Started"}, {"key": "took", "label": "How long"}, {"key": "status", "label": "Result"}],
                "rows": [{"key": f"{w.key}-{n}", "title": w.name, "line": w.kind + (f" · chain {self.of(w)}" if self.of(w) else ""), "status": went, "tone": TONES.get(went, "ok"),
                          "cells": {"started": said(when), "took": self.took(when, w, went)}, "open": self.run_at(w, n), "open_label": "See why" if went == "Failed" else "Open"}
                         for when, w, n, went in part.rows],
                "paged": {"source": "/v1/pages/work/runs", "search": {"key": "search", "value": q, "placeholder": "Search by name or chain"}, "total": len(found),
                          "from": part.first, "to": part.last, "previous": to(part.page - 1) if part.page > 1 else None,
                          "next": to(part.page + 1) if part.page < part.pages else None, "filters": [
                    {"key": "kind", "label": "Crawlers or jobs", "all": "Crawlers and jobs", "picked": kind, "choices": [{"value": "crawler", "label": "Crawlers"}, {"value": "job", "label": "Jobs"}]},
                    {"key": "days", "label": "How far back", "picked": str(days), "choices": [
                        {"value": "1", "label": "Today"}, {"value": "7", "label": "Last 7 days"}, {"value": "30", "label": "Last 30 days"}]},
                    {"key": "show", "label": "Result", "picked": show, "as": "chips", "choices": [
                        {"value": k, "label": f"{label} {sum(k == 'all' or r[3] == tests[k] for r in fits):,}"} for k, label in labels.items()]}]}}

    def file(self, query: dict[str, str], shows: str) -> dict[str, Any]:
        """The same runs as a CSV file, in one part, with the headings of the real tool's."""
        kind, show, days = query.get("kind", ""), query.get("show", "all"), {"1": 1, "7": 7}.get(query.get("days", ""), 30)
        found = [] if shows == "empty" else [r for r in self.every(days) if (not kind or r[1].kind.lower() == kind) and (show == "all" or r[3] == RUN_WORDS.get(show))
                                             and all(x in f"{r[1].name} {self.of(r[1]) or ''}" for x in words(query, "search").casefold().split())]
        out = io.StringIO()
        sheet = csv.writer(out)
        sheet.writerow(FILE_HEADS)
        for at, w, _, went in found:
            sheet.writerow([w.name, w.kind, self.of(w) or "", REGION, f"{at:%Y-%m-%d %H:%M}", w.minutes, went, WHY.get(w.name, WHY["seed-list-import"])[0] if went == "Failed" else "",
                            w.each, f"{utc():%Y-%m-%d %H:%M}"])
        return {"contract": "v1", "kind": "csv", "text": out.getvalue(), "rows": len(found), "total": len(found), "read_at": utc().isoformat(), "after": None,
                **({"unread": "Tidewater cannot read Glue right now; these runs are from 20 minutes ago."} if shows == "wrong" else {})}

    @staticmethod
    def took(at: dt.datetime, w: Work, went: str) -> str:
        """How long a run took, or has gone on so far."""
        return f"{many(max(0, int((utc() - at).total_seconds() // 60)), 'minute')} so far" if went == "Running" else many(w.minutes, "minute")

    def run(self, parts: list[str], shows: str) -> dict[str, Any] | None:
        """work/runs/KIND/REGION/NAME/N"""
        w = self.works.all.get(parts[4]) if len(parts) == 6 else None
        if w is None or parts[2:4] != [w.kind.lower(), REGION] or not parts[5].isdecimal() or len(parts[5]) > 3:
            return None
        n = int(parts[5])
        at, went, chain = w.at() - dt.timedelta(hours=w.apart * n), self.result(w, n), self.of(w)
        why = WHY.get(w.name, WHY["seed-list-import"]) if went == "Failed" else None
        facts = [{"label": "What went wrong", "value": why[0]}, {"label": "What to do", "value": why[1]}] if why else []
        facts += [{"label": "Started", "value": said(at)}, {"label": "Running for" if went == "Running" else "Took", "value": self.took(at, w, went)}, {"label": "Cost about", "value": usd(w.each)}]
        if chain:
            facts.append({"label": f"Step {self.steps[chain].index(w.name) + 1} of the chain", "value": chain})
        if why:
            facts.append({"label": "Glue's own words", "value": why[2]})
        start = shows != "wrong" and w.last != "Running"
        if chain and start:
            facts.append({"label": "Run only this", "value": "This does not set off the steps after it. To go on with the chain, open the chain."})
        links = [{"key": "chain", "label": "Open the chain", "open": f"/v1/pages/chains/{REGION}/{chain}"}] if chain else []
        if why:
            links.append({"key": "log", "label": "Open the log in AWS", "url": f"https://console.aws.amazon.com/cloudwatch/home?region={REGION}#logsV2:log-groups",
                          "new_window": True, "details": "Opens AWS's own page; needs your own AWS sign-in"})
        return {"contract": "v1", "kind": "detail", "title": w.name, "status": went, "tone": TONES.get(went, "ok"), "line": w.kind + (f" · chain {chain}" if chain else ""), "facts": facts,
                "links": [*links, {"key": "runs", "label": "Show all its runs", "open": f"/v1/pages/work/runs?search={w.name}"}],
                **({"actions": [self.works.start(w, "Run only this" if chain else "Run it again")]} if start else
                   {"details": "Nothing can be started until Glue answers." if shows == "wrong" else "It is running now, so it cannot be started again yet."})}

    # ------------------------------------------------------------ changed outside Tidewater

    @staticmethod
    def checked(shows: str) -> str:
        """When the last check that finished was made: the one of last night, or, with something wrong, the one before."""
        at = utc().replace(hour=3, minute=10)
        return said(at - dt.timedelta(days=(at > utc()) + (shows == "wrong")))

    def outside(self, shows: str) -> list[dict[str, Any]]:
        """The line over the tables; when nothing was changed, one small sentence under them."""
        def note(title: str, line: str, button: str, **more: Any) -> dict[str, Any]:
            return {"kind": "note", "title": title, "line": line, "tone": "attention", "button": {"label": button, "open": OUTSIDE_AT, "in_place": True}, **more}
        at = self.checked(shows)
        if shows == "wrong":
            return [{"panels": [note(UNFINISHED, f"So Tidewater cannot say whether something was changed outside it since {at}.", "See what is known")]}]
        each = [] if shows == "empty" else [f"1 {kind.lower()}" for name, kind, _ in DRIFT if name not in self.settled]
        if not each:
            new = "new " if shows != "empty" and "kept" in self.settled.values() else ""
            return [{"under": True, "panels": [note(f"Nothing {new}was changed outside Tidewater.", f"Checked {at}.", "See the check", small=True, tone="idle")]}]
        kinds = " and ".join([", ".join(each[:-1]), each[-1]] if len(each) > 1 else each)
        return [{"panels": [note(f"{many(len(each), 'thing')} {'was' if len(each) == 1 else 'were'} changed outside Tidewater", f"{kinds}. Checked {at}.",
                                 "See what changed", news=True)]}]

    def drift(self, query: dict[str, str], shows: str) -> dict[str, Any]:
        """The page of what somebody changed in AWS, not with Tidewater, with what is decided about each."""
        there = [] if shows == "empty" else [d for d in DRIFT if self.settled.get(d[0]) != "back"]
        at = self.checked(shows)
        page: dict[str, Any] = {"contract": "v1", "kind": "list", "title": OUTSIDE, "line": (SOMEBODY if there else "") + LOOKS, "rows": [],
                                "links": [{"key": "back", "label": "Back to Databases and tables", "open": "/v1/pages/data", "in_place": True}],
                                "head": {"check": {"text": "Columns not checked", "tone": "idle"}, "fresh": {"text": f"Checked {at}"}}, "board": []}
        if shows == "wrong":
            page["head"]["check"] = {"text": "Last check did not finish", "tone": "attention"}
            page["board"].append({"panels": [{"kind": "note", "title": UNFINISHED, "tone": "attention", "details": "Technical name: Throttling",
                                              "line": f"What is below is from {at}. It looks again tonight."}]})
        page["board"].append({"under": True, "panels": [{"kind": "note", "title": "Columns against files", "tone": "idle", "card": True,
                                                         "line": "Off. Tidewater opens no files, so it cannot tell whether a table's columns still match.",
                                                         "button": {"label": "See what it needs", "open": "/v1/pages/drift/files"}}]})
        if not there:
            return {**page, "empty": "Nothing. All is as Tidewater made it."}
        q, show = words(query, "q"), query.get("show", "")
        fits = [d for d in there if all(w in " ".join(d).casefold() for w in q.casefold().split())]
        tests = {"": lambda d: True, "changed": lambda d: d[0] not in self.settled, "kept": lambda d: d[0] in self.settled}
        show = show if show in tests else ""
        found = [d for d in fits if tests[show](d)]
        return {**page, "empty": "Nothing fits this search. Try fewer words, or All.", "noun": {"one": "change"}, "search": {"placeholder": "Search what changed"},
                "columns": [{"key": "title", "label": "Name"}, {"key": "what", "label": "What changed"}, {"key": "status", "label": "State"}],
                "rows": [{"key": f"drift-{k}", "title": k, "line": kind, "cells": {"what": what}, "open": f"/v1/pages/drift/{REGION}/{k}", "open_label": "Open", **self.state(k)} for k, kind, what in found],
                "long": {"source": OUTSIDE_AT, "title": OUTSIDE, "q": q, "matched": len(found), "total": len(there),
                         "pager": {"page": 1, "pages": 1, "from": 1 if found else 0, "to": len(found), "ask": "page"},
                         "pick": {"key": "show", "label": "Show", "as": "chips", "value": show, "choices": [
                             {"value": k, "label": label, "count": sum(map(tests[k], fits))} for k, label in (("", "All"), ("changed", "To decide"), ("kept", "Kept as they are"))]}}}

    def state(self, key: str) -> dict[str, str]:
        """The words and the tone for something that drifted: kept as it is, or still to decide."""
        return {"status": "Kept as it is", "tone": "idle"} if key in self.settled else {"status": "Changed elsewhere", "tone": "attention"}

    def drifted(self, key: str) -> dict[str, Any] | None:
        """The card of one thing that drifted, or the one that says what comparing columns with files would need."""
        if key == "files":
            add, does, first = ({"group": g} for g in ("What it would add", "What Tidewater would do with it", "What to know first"))
            return {"contract": "v1", "kind": "detail", "title": "To compare columns with files", "status": "Off", "tone": "idle",
                    "line": "This is off. Tidewater opens no files, and nothing here turns it on.", "facts": [
                        {"label": "See", "value": "Which files are in the folders you name", **add}, {"label": "Open", "value": "Files in those folders, to read", **add},
                        {"label": "Once a night", "value": "It opens the newest file of each table", **does}, {"label": "It reads", "value": "The column names and types, not the values", **does},
                        {"label": "Whole files", "value": "AWS cannot limit this to column names: the permission itself allows reading whole files in those folders", **first}]}
        d = next((d for d in DRIFT if d[0] == key and self.settled.get(key) != "back"), None)
        if d is None:
            return None
        plan = {"type": "glue", "name": key, "region": REGION}
        actions = [{"key": "back", "label": "Put it back", "primary": True, "plan": {**plan, "action": "drift-back"}, "undo": "Change it again by hand."}]
        if key not in self.settled:
            actions.append({"key": "keep", "label": "Keep it as it is", "plan": {**plan, "action": "drift-keep"}})
        return {"contract": "v1", "kind": "detail", "title": key, **self.state(key), "line": "Somebody changed this in AWS, not with Tidewater.",
                "facts": [{"label": "What it is", "value": d[1]}, {"label": "What changed", "value": d[2]}, {"label": "Region", "value": REGION}],
                "actions": actions}

    # ------------------------------------------------------------ plans

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What putting back, keeping, switching or starting again would do; an answer other than 200 says why not."""
        action, name, fields = body.get("action"), body.get("name"), body.get("fields")
        unknown = 422, {"message": "Glue does not know this change."}
        if not isinstance(name, str):
            return unknown
        plan: dict[str, Any] = {"action": action, "name": name}
        if action in ("drift-back", "drift-keep"):
            if name not in [d[0] for d in DRIFT]:
                return unknown
            if self.settled.get(name) in ("back", "kept" if action == "drift-keep" else "back"):
                return 200, {"status": "nothing to do"}
            if action == "drift-keep":
                return 200, self.planned("Keep it as it is?", "Keep it as it is", [f"The check takes {name} as it is now. You hear of it again when something else changes."],
                                         ["Nothing in AWS."], "Put it back, on the same card.", [], plan)
            return 200, self.planned(f"Put {name} back", "Put it back", ["It gets the settings Tidewater last gave it."], ["Everything else about it."], "Change it again by hand.",
                                     [f"glue:Update {name}"], plan)
        if name not in self.steps:
            return unknown
        if action in ("chain-on", "chain-off"):
            on = action == "chain-on"
            if (name in self.off) != on:
                return 200, {"status": "nothing to do"}
            when = self.starts(name)
            return 200, self.planned(f"Switch {'on' if on else 'off'} {name}", f"Switch it {'on' if on else 'off'}",
                                     [f"It starts by itself again: {when[0].lower()}{when[1:]}." if on else "It no longer starts, and no step starts the next one."],
                                     ["Nothing runs right now." if on else "A step that is running now finishes.", "Its crawlers and jobs stay as they are."],
                                     f"Switch it {'off' if on else 'on'} again on the same card.", [f"glue:{'Start' if on else 'Stop'}Trigger, {many(len(self.steps[name]), 'trigger')}"], plan)
        step = fields.get("step") if isinstance(fields, dict) else body.get("step")
        steps = self.steps[name]
        if action != "chain-again" or type(step) is not int or not 1 <= step <= len(steps):
            return unknown
        if name in self.off or any(self.works.all[s].last == "Running" for s in steps):
            return 409, {"message": "This chain is off, or one of its steps is running now."}
        rest, first = steps[step:], steps[step - 1]
        after = [f"When it works, {rest[0]} runs." if len(rest) == 1 else f"When it works, the {len(rest)} steps after it run, one by one."] if rest else []
        before = [f"{'Step 1 is' if step == 2 else f'Steps 1 to {step - 1} are'} not run or paid again."] if step > 1 else []
        return 200, self.planned(f"Start again from {first}" if step > 1 else f"Start {name} from the beginning", "Start it",
                                 [f"{first} starts now.", *after, f"It costs about {usd(sum(self.works.all[s].each for s in steps[step - 1:]))}, if it takes as long as usual."],
                                 [*before, "Its usual time stays.", "Your files are not cleaned up first."], UNDO,
                                 [f"glue:{do}Trigger tidewater-{name}-again" for do in ("Create", "Start", "Delete")], {**plan, "step": step})

    @staticmethod
    def planned(title: str, label: str, will: list[str], wont: list[str], undo: str, technical: list[str], plan: dict[str, Any]) -> dict[str, Any]:
        """A plan in the shape the console draws: what will happen, what will not, and how to undo it."""
        return {"status": "planned", "title": title, "confirm_label": label, "will": will, "wont": wont, "undo": undo, "technical": technical, "summary": will,
                "notes": ["Made up: nothing in AWS changes."], "confirm_name": None, "plan": plan}

    def apply(self, plan: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Carries out a plan after planning it once more, so that a change in between is noticed."""
        with self.works.lock:
            status, doc = self.plan(plan)
            if status == 422:
                return 422, {"message": "Not a plan this tool made."}
            if status != 200:
                return status, doc
            if doc["status"] != "planned":
                return 200, {"status": "done", "message": "It is already as asked."}
            action, name = plan["action"], plan["name"]
            if action.startswith("drift-"):
                self.settled[name] = "kept" if action == "drift-keep" else "back"
                return 200, {"status": "done", "message": f"{name} is taken as it is now." if action == "drift-keep" else f"{name} is as it was."}
            if action != "chain-again":
                (self.off.discard if action == "chain-on" else self.off.add)(name)
                return 200, {"status": "done", "message": f"{name} is {action[6:]}."}
            for later in self.steps[name][plan["step"]:]:
                if self.works.all[later].last in RESULT:
                    self.works.all[later].last = "Fine"
            w = self.works.all[self.steps[name][plan["step"] - 1]]
            w.last, w.pressed = "Running", utc()
            return 200, {"status": "done", "message": f"{w.name} runs now. The steps after it follow when it works."}

    # ------------------------------------------------------------ every page

    def page(self, parts: list[str], query: dict[str, str], shows: str, head: dict[str, Any]) -> dict[str, Any] | None:
        """One of these pages, or None: it is not one of them, or there is no such thing."""
        if parts[0] == "chains":
            return self.chains(query, shows, head) if len(parts) == 1 else self.chain(parts[2], shows) if len(parts) == 3 and parts[1] == REGION else None
        if parts[:2] == ["work", "runs"]:
            return self.runs(query, shows, head) if len(parts) == 2 else self.file(query, shows) if parts[2:] == ["csv"] else self.run(parts, shows)
        if parts[0] == "drift":
            return self.drift(query, shows) if len(parts) == 1 else self.drifted(parts[-1]) if parts[1:-1] in ([], [REGION]) else None
        return None
