"""Sample mode's AWS Glue: made-up databases, tables, crawlers and jobs.

A stand-in under the real tool's id and with the same kind of answers, mounted at /sample-tool-glue and registered by file like Costs
(sample_costs.py). It shows what a tool can send for long lists: the search, the pull-down and the pages are answered here, over a few
thousand tables. Crawlers and jobs, Costs and the settings are in sample_glue_works.py; Chains, All runs and what was changed outside Tidewater in sample_glue_chains.py. Overview's last card changes what the sample shows: as usual, with nothing in it, or with something wrong. Only app.py's
sample mode calls any of this, and nothing in it can reach a cloud account.
"""

from __future__ import annotations

import datetime as dt
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode

from fastapi import APIRouter, FastAPI, Request

from . import sample
from .amounts import many, usd
from .paging import cut, page_number
from .sample_glue_chains import WORK_VIEWS, Chains, views
from .sample_glue_works import REGION, ROWS, Works
from .settings import TEAM_ROLE

GLUE_ID = "glue"
AT = "/sample-tool-glue"
WHAT = "What Glue knows about your files: names, columns and where they are. Not what is in them."
FORMATS = ("Parquet", "Iceberg", "CSV")
COLUMNS = (("id", "number"), ("name", "text"), ("place", "text"), ("value", "number"), ("noted_at", "date and time"), ("day", "date"), ("kind", "text"),
           ("source", "text"), ("unit", "text"), ("amount", "number"), ("checked", "yes or no"), ("note", "text"))
DATABASES: dict[str, tuple[str, list[str]]] = {
    "library": ("Loans, books and members", "loans loans_clean books members_count branches reservations fines_by_month year_summary".split()),
    "weather": ("Stations and daily values", "stations readings daily_values storms rain_by_month".split()),
    "sensors": ("What the sensors send", "raw_events merged_events devices battery gaps hourly alerts places".split()),
    "gardens": ("Plants, seeds and photos", "plants seeds photos beds watering visitors".split()),
    "maps": ("Places and routes", "tiles roads paths stops bridges rivers parks borders heights".split()),
    "archive": ("One table for each day since 2021", [f"loans_{dt.date(2021, 1, 1) + dt.timedelta(n):%Y_%m_%d}" for n in range(2100)]),
}
CLOSED = "maps"     # the database AWS does not let the sample read when something is wrong
# kind, name, the database it fills, how the last run went, what it cost this month
WORKS: list[tuple[str, str, str, str, float]] = [
    ("Job", "loans-report", "library", "Failed", 5.28), ("Crawler", "map-tiles", "maps", "Failed", 0.45), ("Job", "seed-list-import", "gardens", "Failed", 0.45),
    ("Job", "sensor-merge", "sensors", "Running", 56.05), ("Crawler", "sensor-files", "sensors", "Fine", 14.25), ("Job", "weather-daily", "weather", "Fine", 17.52),
    ("Crawler", "weather-stations", "weather", "Fine", 3.6), ("Job", "clean-loans", "library", "Fine", 10.56), ("Crawler", "library-loans", "library", "Fine", 3.6),
    ("Crawler", "garden-photos", "gardens", "Fine", 3.6), ("Job", "year-summary", "library", "Fine", 0.0),
    *[(kind, f"{word}-{end}", ("maps", "gardens", "sensors", "library")[n % 4], "Fine", cost)
      for n, word in enumerate("parks trees buses museums rivers trains markets schools bridges birds harbour trails".split())
      for kind, end, cost in (("Crawler", "files", 0.45), ("Job", "tidy", 0.87))]]
WHY = {"loans-report": "Its role is not allowed to read or write something it needs.", "map-tiles": "A file or folder it reads is not there.",
       "seed-list-import": "Glue gave no reason."}
UNUSED = {"garden-photos": "Crawler. Found nothing new in 30 crawls in 30 days. About $4.50 a month.",
          "year-summary": "Job. No run in 90 days. Costs nothing while it does not run."}
SHOWS = (("normal", "As usual", "Databases, tables, and a few things that need a look."), ("empty", "Nothing there yet", "An account with nothing in Glue."),
         ("wrong", "Something is wrong", "Glue does not answer, and one database cannot be read. Try again puts it right."))


class Glue:
    """The stand-in's state: which of its three looks it shows, and what was done to its crawlers and jobs."""

    def __init__(self) -> None:
        self.shows = "normal"
        self.works = Works(WORKS)
        self.chains = Chains(self.works)
        self.tables = [(db, name) for db, (_, names) in DATABASES.items() for name in names]

    def manifest(self, base_url: str) -> dict[str, Any]:
        """What the tool says of itself when the console asks. "was" names the older tabs, so that kept links still lead somewhere."""
        def tab(key: str, label: str, kind: str, *was: str) -> dict[str, Any]:
            return {"key": f"glue-{key}", "label": label, "who": ["everyone"], "page": {"kind": kind, "source": f"/v1/pages/{key}"},
                    **({"was": [f"glue-{w}" for w in was]} if was else {})}
        return {"contract": "v1", "id": GLUE_ID, "name": "AWS Glue (sample)", "version": "1.0.0", "section": {"label": "Glue", "group": "AWS"}, "base_url": base_url, "settings_page": True,
                "tabs": [tab("overview", "Overview", "summary"), tab("data", "Databases and tables", "list", "databases", "tables"),
                         tab("work", "Crawlers and jobs", "list", "crawlers", "jobs"), tab("costs", "Costs", "list", "spend")]}

    # ------------------------------------------------------------ parts of both tabs

    def head(self) -> dict[str, Any]:
        """How old the numbers are, for the top of each page."""
        wrong = self.shows == "wrong"
        at = dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=20 if wrong else 0)
        return {"fresh": {"text": f"As of {at:%Y-%m-%d %H:%M} UTC", **({"tone": "attention"} if wrong else {})}}

    def cannot(self, page: str) -> list[dict[str, Any]]:
        """The note that Glue does not answer, only while the sample shows something wrong."""
        if self.shows != "wrong":
            return []
        return [{"panels": [{"kind": "note", "title": "Tidewater cannot read Glue right now", "tone": "broken",
                             "line": "AWS did not answer. What is below is from 20 minutes ago. Your crawlers and jobs keep running in AWS.",
                             "button": {"label": "Try again", "open": f"/v1/pages/{page}?fresh=1", "in_place": True, "primary": True}}]}]

    # ------------------------------------------------------------ Overview

    def overview(self) -> dict[str, Any]:
        """The first tab: the cards, what needs somebody, where the money goes, and the choice of what the sample shows."""
        empty, wrong = self.shows == "empty", self.shows == "wrong"
        works = [] if empty else self.works.now()
        failed, going = [w for w in works if w[3] == "Failed"], [w for w in works if w[3] == "Running"]
        spent = sum(w[4] for w in works)
        needs = [{"label": f"{n} failed", "line": WHY[n], "tone": "broken", "button": {"label": "See why", "open": self.works.card(n, why=True), "primary": True}}
                 for _, n, *_ in failed]
        needs += [] if empty else [
            {"label": "1 thing changed outside Tidewater", "line": "weather.stations.", "tone": "attention",
             "button": {"label": "Look", "open": f"/v1/pages/data/{REGION}/weather/stations"}},
            {"label": "garden-photos finds nothing new", "line": "30 crawls in 30 days, no new files. About $4.50 a month.", "tone": "attention",
             "button": {"label": "Look", "open": self.works.card("garden-photos")}}]
        unused = [{"label": n, "line": line, "tone": "attention", "button": {"label": "Look", "open": self.works.card(n)}} for n, line in UNUSED.items()]
        cards = [
            {"kind": "stat", "label": "Runs this month", "value": usd(spent), "line": f"of your {usd(self.works.limit)} limit", "meter": {"value": spent, "of": self.works.limit},
             "go": {"tab": "glue-costs"}},
            {"kind": "stat", "label": "Failed last time", "value": len(failed), "line": "Nothing has run." if empty else f"of {len(works)} crawlers and jobs",
             **({"tone": "broken"} if failed else {}), "go": {"tab": "glue-work", "ask": {"f.last": "Failed"}}},
            {"kind": "stat", "label": "Running now", "value": None if wrong else len(going),
             "line": "Not known until Glue answers." if wrong else ", ".join(w[1] for w in going) or "Nothing.", "go": {"tab": "glue-work", "ask": {"f.last": "Running"}}},
            {"kind": "tile", "label": "Not in use", "value": 0 if empty else len(unused), "line": "Nothing." if empty else "About $4.50 a month.",
             **({} if empty else {"tone": "attention"}),
             "pop": {"title": "Not in use", "line": "Nothing to show."} if empty else {
                 "title": "Not in use", "value": "$4.50", "line": "a month, about", "rows": [{"panels": [{"kind": "figures", "title": "Not in use", "rows": unused}]}]}}]
        board = [*self.cannot("overview"), {"panels": cards}]
        if empty:
            board.append({"panels": [{"kind": "note", "card": True, "title": "Nothing in Glue yet", "line":
                                      "When this account gets its first database or crawler, it shows here by itself. If you expected some, they may be in "
                                      "another region. Picking another region here is not there yet."}]})
        else:
            board += [{"panels": [{"kind": "figures", "title": "Needs you", "rows": needs}]}, {"panels": self.money(spent)}]
        board.append({"panels": [{"kind": "figures", "title": "Only in this sample: what it shows", "rows": [
            {"key": k, "label": label, "line": line, **({"figure": "On now"} if k == self.shows else {
                "button": {"label": "Show this", "open": f"/v1/pages/overview?shows={k}", "in_place": True}})} for k, label, line in SHOWS]}]})
        check = {"text": "Cannot read Glue", "tone": "broken"} if wrong else {"text": "Nothing here yet"} if empty else \
            {"text": f"{many(len(needs), 'thing')} need a look", "tone": "broken"}
        line = f"Glue is connected. This account has no databases, crawlers or jobs in {REGION}." if empty else \
            f"{many(len(DATABASES), 'database')}, {many(len(self.tables), 'table')} and {len(works)} crawlers and jobs in {REGION}."
        return {"contract": "v1", "kind": "summary", "title": "AWS Glue", "line": line, "head": {"check": check, **self.head()}, "board": board}

    def money(self, spent: float) -> list[dict[str, Any]]:
        """Overview's two charts: the five dearest crawlers and jobs, and the cost of each day."""
        title = "Where the money goes, this month"
        top = sorted(WORKS, key=lambda w: -w[4])[:5]
        return [{"kind": "ranked", "title": title, "go": {"tab": "glue-costs", "label": "See all costs"}, "switch": [{"key": "cost", "label": "Cost", "title": title, "rows": [
                    {"label": w[1], "value": w[4], "display": usd(w[4]), "open": self.works.card(w[1])} for w in top]}]},
                self.by_day(spent, "Cost by day, this month")]

    @staticmethod
    def by_day(spent: float, title: str = "Cost by day") -> dict[str, Any]:
        """The month's cost spread over its days so far, as bars."""
        today = dt.datetime.now(dt.timezone.utc).date()
        parts = [0.82 + (n * 7) % 10 * 0.04 for n in range(today.day)]
        days = [{"label": f"{today.replace(day=n):%b} {n}", "value": round(spent * p / sum(parts), 2), "display": usd(spent * p / sum(parts))} for n, p in enumerate(parts, 1)]
        return {"kind": "bars", "title": title, "views": [{"columns": days, "axis": list(dict.fromkeys((days[0]["label"], days[-1]["label"])))}]}

    # ------------------------------------------------------------ Databases and tables

    def data(self, query: dict[str, str]) -> dict[str, Any]:
        """The tab Databases and tables. Search, database and page are worked out here, as there are over two thousand tables."""
        page: dict[str, Any] = {"contract": "v1", "kind": "list", "title": "Databases and tables", "line": WHAT, "rows": [], "head": self.head(),
                                "board": [*self.cannot("data"), *self.chains.outside(self.shows)]}
        if self.shows == "empty":
            return {**page, "empty": "No databases yet. A database is a list of tables. A crawler can fill one from the files you have in S3."}
        wrong = self.shows == "wrong"
        there = [t for t in self.tables if not (wrong and t[0] == CLOSED)]
        picked, q, opened = query.get("database", "").removeprefix(f"{REGION}/"), " ".join(query.get("q", "").split())[:200], query.get("open")
        if picked not in DATABASES or (wrong and picked == CLOSED):
            picked = ""
        at = page_number(query.get("page"))
        if opened:
            picked, q = "", ""
            at = next((n for n, t in enumerate(there) if self.key(t) == opened), 0) // ROWS + 1
        words = q.casefold().split()
        found = [t for t in there if (not picked or t[0] == picked) and all(w in f"{t[0]}.{t[1]}" for w in words)]
        part = cut(found, at, ROWS)
        if wrong:
            page["head"] = {"check": {"text": "Not complete", "tone": "attention"}, **page["head"]}
            page["board"].append({"panels": [{
                "kind": "note", "title": f"The tables of “{CLOSED}” could not be read", "tone": "attention", "details": "Technical name: AccessDeniedException",
                "line": f"AWS said no for this one database. The other {len(DATABASES) - 1} are complete. Its owner can let Tidewater's role see it.",
                "button": {"label": "Try again", "open": "/v1/pages/data?fresh=1", "in_place": True}}]})
        rows = []
        for db in sorted(DATABASES, key=lambda d: not (wrong and d == CLOSED)):
            about, names = DATABASES[db]
            if wrong and db == CLOSED:
                rows.append({"key": f"{REGION}/{db}", "label": db, "line": f"{about} · tables not known", "tone": "attention"})
                continue
            to = "" if db == picked else "?" + urlencode({"database": f"{REGION}/{db}"})
            rows.append({"key": f"{REGION}/{db}", "label": db, "line": f"{about} · {many(len(names), 'table')}",
                         "button": {"label": "Show all" if db == picked else "Show tables", "open": f"/v1/pages/data{to}", "in_place": True}})
        page["board"].append({"panels": [{"kind": "figures", "title": "Databases", "rows": rows}]})
        choices = [{"value": f"{REGION}/{d}", "label": d} for d in DATABASES if not (wrong and d == CLOSED)]
        return {**page, "rows": [self.row(t) for t in part.rows], "empty": "Nothing fits this search. Try fewer words, or all databases.", "noun": {"one": "table"},
                "search": {"placeholder": "Search tables"},
                "columns": [{"key": "title", "label": "Table"}, {"key": "status", "label": "Kind of files"}, {"key": "changed", "label": "Last changed"}],
                "long": {"source": "/v1/pages/data", "title": f"Tables in {picked}" if picked else "Tables", "q": q, "matched": len(found), "total": len(self.tables),
                         "pager": {**part.pager(), "previous_label": "Previous", "next_label": "Next", "ask": "page"},
                         "pick": {"key": "database", "label": "Database", "all": "All databases", "value": f"{REGION}/{picked}" if picked else "", "choices": choices, "more": 0}}}

    @staticmethod
    def key(t: tuple[str, str]) -> str:
        """The key of a table's row, which a link uses to open the page the row is on."""
        return f"{REGION}-{t[0]}.{t[1]}"

    @staticmethod
    def facts(t: tuple[str, str]) -> tuple[str, int, str]:
        """Its kind of files, how many columns it has and when it last changed."""
        n = DATABASES[t[0]][1].index(t[1])
        at = dt.datetime.now(dt.timezone.utc).replace(hour=5, minute=40) - dt.timedelta(days=1 + (0, 0, 5, 12)[n % 4])
        return FORMATS[n % 3], 4 + n * 3 % 9, f"{at:%Y-%m-%d %H:%M} UTC"

    def row(self, t: tuple[str, str]) -> dict[str, Any]:
        """One table as a row of the list."""
        files, columns, changed = self.facts(t)
        odd = t == ("weather", "stations")
        return {"key": self.key(t), "title": t[1], "status": files, "tone": "attention" if odd else "ok", "line": f"{t[0]} · {many(columns, 'column')}",
                "cells": {"changed": changed}, "open": f"/v1/pages/data/{REGION}/{quote(t[0])}/{quote(t[1])}",
                **({"flag": {"label": "Changed elsewhere", "tone": "attention"}} if odd else {})}

    def table(self, db: str, name: str) -> dict[str, Any] | None:
        """The card of one table with its columns, or None when there is no such table."""
        t = (db, name)
        if t not in self.tables:
            return None
        (files, columns, changed), odd = self.facts(t), t == ("weather", "stations")
        by = next((w[1] for w in WORKS if w[0] == "Crawler" and w[2] == db), None)
        facts = [{"label": "Database", "value": db}, {"label": "Kind of files", "value": files}, {"label": "Last changed", "value": changed},
                 {"label": "Filled by", "value": by or "No crawler that Glue knows of"}, {"label": "Where", "value": f"s3://example-data/{db}/{name}/"}]
        if odd:
            facts.append({"label": "What changed", "value": "A column was added, not with Tidewater. Nothing is broken.", "group": "Changed outside Tidewater"})
        facts += [{"label": c, "value": kind, "group": f"Columns, {columns}"} for c, kind in COLUMNS[:columns]]
        return {"contract": "v1", "kind": "detail", "title": name, "facts": facts, "details": "How many rows it has is not shown: Glue only guesses that.",
                **({"status": "Changed elsewhere", "tone": "attention"} if odd else {}),
                **({"links": [{"key": "filled-by", "label": f"Open {by}", "open": self.works.card(by)}]} if by else {})}

    # ------------------------------------------------------------ every page

    def page(self, key: str, query: dict[str, str]) -> dict[str, Any] | None:
        """One page, or None: there is no such page."""
        parts = key.split("/")
        if query.get("fresh") == "1" and self.shows == "wrong":
            self.shows = "normal"
        if parts == ["overview"]:
            if query.get("shows") in [k for k, *_ in SHOWS]:
                self.shows = query["shows"]
            return self.overview()
        if parts[0] in ("chains", "drift") or parts[:2] == ["work", "runs"]:
            return self.chains.page(parts, query, self.shows, self.head())
        if parts[0] == "data":
            return self.data(query) if len(parts) == 1 else self.table(*parts[2:]) if len(parts) == 4 and parts[1] == REGION else None
        if parts == ["work"]:
            return {**self.works.work(query, self.shows, self.head()), "views": views(WORK_VIEWS, "list")}
        if parts == ["costs"]:
            return self.works.costs(query, self.shows, self.head(), self.by_day)
        return self.works.one(parts) if parts[0] == "work" else None

    # ------------------------------------------------------------ plans

    @staticmethod
    def of_chains(body: Any) -> bool:
        """Whether a change belongs to the chains or to what was changed outside Tidewater (sample_glue_chains.py)."""
        return isinstance(body, dict) and str(body.get("action")).startswith(("chain-", "drift-"))

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What a change would do, from the part of the sample it belongs to."""
        return self.chains.plan(body) if self.of_chains(body) else self.works.plan(body, self.shows)

    def apply(self, plan: Any) -> tuple[int, dict[str, Any]]:
        """Carries out a plan in the part of the sample it belongs to."""
        return self.chains.apply(plan) if self.of_chains(plan) else self.works.apply(plan)


def router(state: Glue, token: str, base_url: str, team_role: str = TEAM_ROLE) -> APIRouter:
    """The addresses the console asks. Everything but the manifest and the health check needs an admin signed by the console."""
    r = sample.open_router(lambda: state.manifest(base_url))
    refusal = sample.Door(token, GLUE_ID, team_role, "Only an admin can do this.").admin

    @r.get("/v1/needs")
    def needs(request: Request) -> Any:
        return refusal(request) or {"items": []}

    @r.get("/v1/pages/{key:path}")
    def page(key: str, request: Request) -> Any:
        return refusal(request) or sample.found(state.page(key, dict(request.query_params)))

    @r.get("/v1/settings/page")
    def settings(request: Request) -> Any:
        no = refusal(request)
        if no:
            return no
        if request.query_params.get("again") == "1" and state.shows == "wrong":
            state.shows = "normal"
        return state.works.settings(state.shows)

    @r.post("/v1/plan")
    async def plan(request: Request) -> Any:
        return await sample.change(request, refusal, state.plan)

    @r.post("/v1/apply")
    async def apply(request: Request) -> Any:
        return await sample.change(request, refusal, lambda body: state.apply(body.get("plan")))

    return r


def install(app: FastAPI, folder: Path, port: int, team_role: str = TEAM_ROLE) -> Glue | None:
    """Mounted and registered like Lamps. None: a glue.json that is not the sample's own is in this folder; it is left as it is."""
    return sample.mount_unless_taken(app, folder, port, GLUE_ID, AT, Glue, lambda state, token, base: router(state, token, base, team_role))
