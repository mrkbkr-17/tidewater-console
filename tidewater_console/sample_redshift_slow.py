"""Sample mode's Redshift, one more of its screens: Why is it slow today, and the queries that took longest. Made-up data.

A part of the one made-up Redshift (sample_warehouses.py), with the real tool's answers: its GET /v1/slow, /v1/slow/queries and /v1/slow/queries/ID,
and the plans slow-help and maintain. The day is that of the warehouse "reporting", the one whose queries Tidewater sees. What someone turns on is
kept in memory only, and has a row with Undo on every day for as long as it is on. The other days by the address: ?example=heavy, tidy, calm, empty,
wrong, paused or unread (AWS does not answer); without one, queries wait in line.
"""

from __future__ import annotations

import random
import threading
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import APIRouter, Request

from . import sample
from .ledger import LEDGER_NAME
from .paging import cut, page_number

NAME, SIZE = "reporting", "2 nodes · ra3.xlplus · us-east-1"
VALUE = "provisioned.us-east-1." + NAME
PATH, LIST = "/v1/slow", "/v1/slow/queries"
IN_AWS = f"https://us-east-1.console.aws.amazon.com/redshiftv2/home?region=us-east-1#/cluster-details?cluster={NAME}"
PAGE_SIZE = 8
NOW = 14 * 60 + 5       # five past two, in minutes
KINDS = {"wait": "Waited in line", "read": "Read too much", "tidy": "Table needs tidying", "memory": "Ran out of memory", "rows": "Sent back many rows"}
COUNT = {"wait": 1316, "heavy": 1147, "tidy": 1702, "calm": 214}
# How often each reason is there, in the order of KINDS.
MIX = {"wait": (68, 14, 0, 9, 9), "heavy": (26, 34, 0, 24, 16), "tidy": (6, 16, 56, 12, 10), "calm": (6, 40, 0, 26, 28)}
PEOPLE = ["dashboards", "nightly-load", *(f"planner-{i:02d}" for i in range(1, 5)), *(f"analyst-{i:02d}" for i in range(1, 25))]
UNTIDY = ("shop.stock_moves", "shop.sales_lines", "web.page_views")
TABLES = ("shop.orders", "shop.returns", "shop.prices", "web.visits", "web.searches", "plan.targets")
HEAVY = {"id": "48299120", "who": "planner-03", "at": 804, "run": 2460.0, "wait": 0.0, "kind": "read", "table": "web.page_views", "n": 1, "live": True}
TIPS = {"wait": "The query itself is fine. Less waiting helps: see “What helps”.", "read": "Ask for fewer days. A filter on the day column lets Redshift skip the rest.",
        "tidy": "Tidy the table. The query itself is fine.", "memory": "Pick only the columns you need, and filter before joining.",
        "rows": "Add up inside the warehouse, or ask for fewer rows."}
LEGEND = {"wait": "Waiting in line", "run": "Running"}
# The day by hour, from 06 to 14: running, waiting.
HOURS = {"wait": ((7, 8, 8, 9, 8, 8, 8, 8, 8), (0, 1, 1, 1, 1, 2, 1, 34, 40)), "heavy": ((7, 8, 8, 9, 8, 8, 8, 24, 27), (0, 1, 1, 1, 1, 1, 1, 3, 4)),
         "tidy": ((22, 23, 24, 24, 25, 25, 25, 25, 25), (0, 1, 1, 1, 1, 1, 1, 1, 1)), "calm": ((7, 8, 8, 9, 8, 8, 8, 8, 8), (0, 1, 1, 1, 1, 1, 1, 1, 1))}
SAYS = {"wait": ("Slow since 13:10", "Queries are waiting in line.", "A typical query now takes 48 seconds, and 40 of those are waiting. Usually it takes 9 seconds. "
                 f"More people ask at once than {NAME} can serve."),
        "heavy": ("Slow since 13:24", "One heavy query slows down the others.", "It has run for 41 minutes. A typical query now takes 31 seconds. Usually it takes 9 seconds."),
        "tidy": ("Slower each day", "Three tables need tidying.", "New rows came in out of order, so queries read more than they need. A typical query now takes 26 seconds. "
                 "Two weeks ago it took 9 seconds."),
        "calm": ("As usual", "It is not slow now.", "A typical query takes 9 seconds, as on other days. If one query felt slow, look for it in the list below.")}
# The same in one line, on Overview.
LINES = {"wait": "Slow since 13:10 UTC. A typical query takes 48 seconds now, usually 9.", "heavy": "Slow since 13:24 UTC. A typical query takes 31 seconds now, usually 9.",
         "tidy": "Slower each day. A typical query takes 26 seconds now, usually 9."}
NOTHING_CHANGES = "Nothing changes until you have seen the plan and said yes to it."
BIGGER = "Changing the size from here is not there yet, so that button opens AWS."
EXAMPLE = "Example only. Nothing is changed."
# What helps: title, line, price, and its plan: title, button, will, wont, undo, what it says once done.
HELPS: dict[str, dict[str, Any]] = {
    "extra": {"title": "Let extra capacity help at busy times", "line": "When queries wait, AWS lends a second warehouse for as long as the line lasts.",
              "price": "Free for about 1 hour a day, then $2.17 an hour, by the second. Today’s line, about 55 minutes, would be free.", "button": "Turn on extra capacity",
              "will": ["Queries that would wait run on extra capacity from AWS.", "It ends by itself when the line is gone."],
              "wont": ["Your data, tables and people’s access stay as they are.", "Queries that run now go on."],
              "undo": "Press “Undo” here. It stops helping, and lines come back.", "done": f"Extra capacity is on. The line should be gone in a few minutes. {LEDGER_NAME} shows what it adds."},
    "first": {"title": "Let the dashboards go first", "line": "They are short and many people look at them. Long questions wait a little more.", "price": "Free",
              "button": "Let dashboards go first", "will": ["Queries of dashboards get the next free place."],
              "wont": ["No query is stopped.", "The line is as long as before: only the order changes."], "undo": "Press “Undo” here. Everyone is equal again.",
              "done": "Dashboards go first. It counts for queries that start from now on."},
    "stop": {"title": "Stop the heavy query", "line": "It gives its memory back at once. The person can run it again later.", "price": "Free", "button": "Stop this query",
             "will": ["The query of planner-03 stops, and that person sees that it was stopped.", "If it was changing data, that change is taken back."],
             "wont": ["No other query is stopped.", "No one loses access."], "undo": "There is no undo. The person can run the query again.",
             "done": "The query is stopped. The others should be quick again in a minute."},
    "limit": {"title": "Stop such queries by themselves from now on", "line": "A query that runs longer than 30 minutes is stopped. Loads are left alone.", "price": "Free",
              "button": "Set the limit", "will": ["Queries that run longer than 30 minutes are stopped.", "The person sees why."],
              "wont": ["Loads may run as long as they need.", "Shorter queries notice nothing."], "undo": "Press “Undo” here. No query is stopped by this limit.",
              "done": "The limit is set. It counts for every query except loads."},
    "tidy": {"title": "Tidy the 3 tables", "line": "It puts their rows back in order. People can go on working, but it may be a little slower meanwhile.",
             "price": "Nothing extra: the warehouse runs already. About 18 minutes.", "button": "Tidy 3 tables",
             "will": [f"{UNTIDY[0]}, {UNTIDY[1]} and {UNTIDY[2]} are put in order, one after another."], "wont": ["No row is added, changed or removed.", "The warehouse keeps running."],
             "undo": "Nothing to undo: the data is the same.", "done": "Tidying has started. It takes about 18 minutes."}}
# The row while it is on and the day has another reason, or none: title, line, price; and its title when AWS cannot be read.
STILL_ON = {
    "extra": ("Extra capacity is on", HELPS["extra"]["line"], "Free for about 1 hour a day, then $2.17 an hour, by the second.", "Extra capacity was on"),
    "first": ("Dashboards go first", "Their queries get the next free place. Long questions wait a little more.", "Free", "Dashboards went first"),
    "limit": ("The limit on long queries is on", HELPS["limit"]["line"], "Free", "The limit on long queries was on")}
ORDER = {"wait": ("extra", "first", "bigger"), "heavy": ("stop", "tell", "limit"), "tidy": ("tidy", "bigger"), "calm": ()}
TIDY_PLAN = {"type": "redshift", "action": "maintain", "fields": {"what": "vacuum"}}


def pill(label: str, tone: str) -> dict[str, str]:
    """A short coloured label."""
    return {"label": label, "tone": tone}


def lasted(seconds: float) -> str:
    """Seconds as people say them."""
    n = round(seconds)
    return f"{n} s" if n < 60 else f"{n // 60} min" + (f" {n % 60} s" if n % 60 else "")


def why(q: dict[str, Any]) -> str:
    """Why a query took long, in one sentence."""
    if q["live"]:
        return f"It is still running. It reads {q['table']}."
    return {"wait": f"It waited {lasted(q['wait'])} in line, then ran for {lasted(q['run'])}.", "read": f"It read all of {q['table']} to use about {q['n']}% of it.",
            "tidy": f"The rows of {q['table']} are out of order, so it read more than it needed.", "memory": f"It did not fit in memory and wrote {q['n']} GB to disk.",
            "rows": f"It sent {q['n']} million rows back to the person."}[q["kind"]]


def when(q: dict[str, Any]) -> str:
    """When a query started. "at" is minutes since midnight."""
    return f"Today at {int(q['at']) // 60:02d}:{int(q['at']) % 60:02d} UTC"


def row(q: dict[str, Any]) -> dict[str, Any]:
    """A query as a row of the lists."""
    return {"id": q["id"], "who": q["who"], "when": when(q), "why": why(q), "kind": q["kind"], "took": lasted(q["run"] + q["wait"]), "live": q["live"],
            "pill": pill("Still running", "attention") if q["live"] else None, "wait_seconds": round(q["wait"], 1), "run_seconds": round(q["run"], 1),
            "said": f"Waited {lasted(q['wait'])}, ran {lasted(q['run'])}", "button": {"label": "Details", "opens": f"{LIST}/{q['id']}"}}


def check(key: str, title: str, status: str, value: str, unit: str, line: str) -> dict[str, Any]:
    """One of the three questions of the page, with its answer: yes, no or not known."""
    said = {"yes": pill("Yes", "attention"), "no": pill("No", "ok"), "unknown": pill("Not known", "idle")}[status]
    return {"key": key, "title": title, "status": status, "pill": said, "value": value, "unit": unit, "line": line}


def make_day(which: str) -> list[dict[str, Any]]:
    """A day's long queries, longest first; the same at every start."""
    luck, out = random.Random(which), []
    for i in range(COUNT[which]):
        kind = luck.choices(list(KINDS), MIX[which])[0]
        run = luck.uniform(4, 11) if kind == "wait" else 11 + luck.random() ** 6 * 520
        wait = 12 + luck.random() ** 9 * 620 if kind == "wait" else luck.random() * 3
        first = 790 if kind == "wait" and which == "wait" else 360
        out.append({"id": str(48210000 + i * 37), "who": PEOPLE[int(luck.random() * luck.random() * len(PEOPLE))], "at": luck.uniform(first, NOW - 1 - (run + wait) / 60),
                    "run": run, "wait": wait, "kind": kind, "table": luck.choice(UNTIDY if kind == "tidy" else TABLES), "n": luck.randint(2, 9), "live": False})
    return sorted([*out, *([dict(HEAVY)] if which == "heavy" else [])], key=lambda q: (-(q["run"] + q["wait"]), q["id"]))


class Slow:
    """The made-up days, and what somebody turned on, stopped or tidied here."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.on: dict[str, str] = {}    # what was turned on, stopped or tidied here, and the day
        self.days: dict[str, list[dict[str, Any]]] = {}

    def day(self, example: str) -> list[dict[str, Any]]:
        """The long queries of a day, without the heavy one once it was stopped."""
        which = example if example in COUNT else "wait"
        with self.lock:
            rows = self.days.setdefault(which, make_day(which))
            return [q for q in rows if not (q["live"] and "stop" in self.on)]

    @staticmethod
    def base(title: str) -> dict[str, Any]:
        """What the pages of this screen have in common."""
        return {"title": title, "pill": None, "warehouse": {"value": VALUE, "name": NAME, "line": SIZE}, "note": None, "example": True}

    @staticmethod
    def held(example: str) -> tuple[str, dict[str, Any] | None]:
        """Why the queries are not read: a state and its card."""
        if example == "paused":
            return "paused", {"tone": "idle", "title": f"{NAME} is paused.", "line": "So nothing is slow, and no one can ask it anything. Tidewater does not start it to look.", "buttons": []}
        if example == "wrong":
            fix = f"A database administrator runs one line inside {NAME}, once."
            return "blind", {"tone": "broken", "title": "Tidewater can’t see everyone’s queries", "line": f"So it can’t tell why it is slow. {fix} The warehouse itself works.", "buttons": [
                {"label": "Show me the line", "opens": "/v1/setup/queries", "primary": True}, {"label": "Check again", "opens": f"{PATH}?fresh=1"}]}
        if example == "unread":
            return "unread", {"tone": "attention", "title": "This is not known now.", "line": "The queries were not read. Press “Check again” in a minute.",
                              "buttons": [{"label": "Check again", "opens": f"{PATH}?fresh=1"}]}
        return "", None

    def still_on(self, read: bool, shown: set[str]) -> list[dict[str, Any]]:
        """A row with Undo for what is on and has no row yet. read: AWS answers; if not, Undo cannot be pressed and the line says why."""
        rows = []
        for key, (title, line, price, was) in STILL_ON.items():
            if key not in self.on or key in shown:
                continue
            state, said, title = "on", pill("On", "ok"), f"{title} since {self.on[key]}"
            button: dict[str, Any] | None = {"label": "Undo", "plan": {"type": "redshift", "action": "slow-help", "fields": {"help": key, "undo": True}}}
            if not read:
                state, said, button = "unread", pill("Not known", "idle"), {"label": "Undo", "disabled": True}
                title, line = f"{was} when AWS was last read", "You can’t undo it now. Reading the warehouse took too long. Try again in a minute."
            rows.append({"key": key, "title": title, "line": line, "price": price, "suggested": False, "state": state, "pill": said, "button": button})
        return rows

    def helps(self, cause: str) -> list[dict[str, Any]]:
        """What helps against this cause, the suggested one first, with Undo on what is on."""
        rows = []
        for i, key in enumerate(ORDER[cause]):
            on = key in self.on
            if key == "bigger":
                words: dict[str, Any] = {"title": "Make the warehouse bigger", "line": "From 2 nodes to 4. Worth it only if it is slow on most days.",
                                         "price": "$2.17 an hour more, about $1,584 a month if it always runs"}
                button: dict[str, Any] | None = {"label": "Open it in AWS", "url": IN_AWS}
            elif key == "tell":
                text = (f"Hello, your query in the warehouse {NAME} has run for 41 minutes and slows down the others. It reads web.page_views. "
                        "Could you stop it, or ask for fewer days?")
                words = {"title": "Tell the person who runs it", "line": "Tidewater writes a short message for you to copy. It sends nothing.", "price": "Free"}
                button = {"label": "Write the message", "card": {
                    "title": "A message for planner-03", "intro": "You can change it before you copy it", "text": text, "edit": True,
                    "note": "Tidewater sends nothing. Paste it where you talk to each other.",
                    "buttons": [{"label": "Cancel"}, {"label": "Copy", "copy": text, "primary": True}], "copied": {"title": "Copied.", "line": "Nothing was sent."}}}
            else:
                words = HELPS[key]
                ask = TIDY_PLAN if key == "tidy" else {"type": "redshift", "action": "slow-help", "fields": {"help": key, **({"query": HEAVY["id"]} if key == "stop" else {})}}
                button = {"label": "See the plan", "plan": ask}
                if on:
                    button = None if key == "tidy" else {"label": "Undo", "plan": {**ask, "fields": {"help": key, "undo": True}}}
            state, said = ("on", pill("Done", "ok")) if on else ("", None)
            if button and not i and not on:
                button["primary"] = True
            rows.append({"key": key, **{k: words[k] for k in ("title", "line", "price")}, "suggested": not i, "state": state, "pill": said, "button": button})
        return rows

    def line(self, example: str) -> list[dict[str, Any]]:
        """Overview's row while something is slow, with the way to the page; nothing otherwise."""
        cause = example or "wait"
        if cause not in LINES or (cause == "heavy" and "stop" in self.on):
            return []
        return [{"panels": [{"kind": "note", "key": "slow", "tone": "attention", "title": SAYS[cause][1].rstrip("."), "line": LINES[cause],
                             "button": {"label": "Why is it slow today?", "open": PATH, "primary": True}}]}]

    def page(self, example: str) -> dict[str, Any]:
        """The day, and Undo for what is on whatever the day says."""
        doc = self.today(example)
        helps = doc["helps"] or {"title": "What helps", "rows": [], "line": NOTHING_CHANGES}
        more = self.still_on(example != "unread", {h["key"] for h in helps["rows"]})
        return {**doc, "helps": {**helps, "rows": [*helps["rows"], *more]}} if more else doc

    def today(self, example: str) -> dict[str, Any]:
        """The answer to why it is slow: the cause, the three checks, what helps, the longest queries and the hours."""
        tables = ("of 212 tables", "All are in good order.")
        doc: dict[str, Any] = {"kind": "slow", "state": "answer", **self.base("Why is it slow today?"), "answer": None, "checks": [], "helps": None, "missing": [], "longest": None,
                               "hours": None, "buttons": [{"label": "Look again", "opens": f"{PATH}?fresh=1"}]}

        def three(waiting: tuple[str, str, str, str], heavy: tuple[str, str, str, str], tidy: tuple[str, str, str, str]) -> list[dict[str, Any]]:
            return [check("waiting", "Is it waiting?", *waiting), check("heavy", "Is it one heavy query?", *heavy), check("tables", "Do tables need tidying?", *tidy)]
        state, card = self.held(example)
        if state:
            blind = ("unknown", "–", "", "Needs everyone’s queries.")
            return {**doc, "state": state, "note": card, **({"pill": pill("Can’t tell", "broken"), "checks": three(blind, blind, ("no", "None", *tables))} if state == "blind" else {})}
        if example == "empty":
            return {**doc, "state": "empty", "pill": pill("No queries yet", "idle"), "answer": {"cause": "", "tone": "idle", "title": "No one has used it today.",
                    "line": "So there is nothing to be slow. Come back when somebody has asked it something."},
                    "checks": three(("no", "None", "", "No one waits in line."), ("no", "None", "", "Nothing is running."), ("no", "None", *tables))}
        cause = example if example in COUNT else "wait"
        rows, stopped = self.day(example), cause == "heavy" and "stop" in self.on
        said, title, line = SAYS[cause]
        doc.update(pill=pill(said, "ok" if cause == "calm" else "attention"), answer={"cause": cause, "tone": "ok" if cause == "calm" else "attention", "title": title, "line": line})
        nobody, fine = ("no", "None", "", "No one waits in line."), ("no", "None", *tables)
        if stopped:
            doc.update(pill=pill("Getting better", "ok"), answer={"cause": "stopped", "tone": "ok", "title": "The heavy query is stopped.",
                                                                  "line": "The others should be quick again in a minute. Press “Look again” to see."})
        whose = "By planner-03, since 13:24. It reads web.page_views."
        doc["checks"] = {
            "wait": three(("yes", "11", "wait now", "5 run. The others wait for a free place."), ("no", "None", "", "The longest one running has run for 38 seconds."), fine),
            "heavy": three(("no", "1", "waits now", "A short wait, because of the heavy query."),
                           ("no", "None", "", "The heavy one was stopped.") if stopped else ("yes", "41 min", "and still running", whose), fine),
            "tidy": three(nobody, ("no", "None", "", "The longest one running has run for 52 seconds."),
                          ("yes", "3", tables[0], f"{UNTIDY[0]} is the worst: 64% of its rows are out of order.")),
            "calm": three(nobody, ("no", "None", "", "The longest one running has run for 12 seconds."), fine)}[cause]
        helps = self.helps(cause)
        if stopped:
            helps = [h for h in helps if h["key"] == "limit"]
        doc.update(helps={"title": "What helps", "rows": helps, "line": NOTHING_CHANGES} if helps else None, missing=[BIGGER] if "bigger" in ORDER[cause] else [])
        doc["longest"] = {"title": "Took longest today", "rows": [row(q) for q in rows[:3]], "closed": "", "total": len(rows), "line": f"{len(rows):,} queries took longer than 10 seconds today.",
                          "button": {"label": "See all", "opens": LIST}}
        run, wait = HOURS[cause]
        doc["hours"] = {"title": "A typical query, hour by hour", "legend": LEGEND, "line": "Seconds, today, UTC. Looked at 14:05.",
                        "rows": [{"hour": f"{6 + i:02d}", "run": a, "wait": b} for i, (a, b) in enumerate(zip(run, wait, strict=True))]}
        return doc

    def listed(self, query: dict[str, str]) -> dict[str, Any]:
        """The queries that took longest, searched, narrowed and cut into pages here."""
        example = query.get("example", "")
        doc: dict[str, Any] = {"kind": "slow-queries", "state": "list", **self.base("Queries that took longest"), "summary": "", "heading": "Today, longest first", "rows": [], "filters": [],
                               "search": "", "show": "all", "total": 0, "matched": 0, "empty": None, "pager": None, "placeholder": "Search by person, table or number",
                               "legend": LEGEND, "buttons": [{"label": "Why is it slow", "opens": PATH, "primary": True}]}
        state, card = self.held(example)
        if state:
            return {**doc, "state": state, "note": card}
        if example == "empty":
            return {**doc, "state": "empty", "empty": {"title": "Nothing took long today", "line": "No query took longer than 10 seconds. When one does, it shows here with the reason."}}
        every = self.day(example)
        counts = {"all": len(every), "live": sum(q["live"] for q in every), **{k: sum(q["kind"] == k for q in every) for k in KINDS}}
        labels = {"all": "All", "live": "Still running", **KINDS}
        show = query.get("show", "all") if counts.get(query.get("show", "all")) else "all"
        search = query.get("search", "").strip()[:100]
        hits = [q for q in every if (show == "all" or (q["live"] if show == "live" else q["kind"] == show))
                and all(w in f"{q['who']} {q['table']} {q['id']}" for w in search.lower().split())]
        part, top = cut(hits, page_number(query.get("page")), PAGE_SIZE), max(KINDS, key=lambda k: counts[k])
        line = f"Showing {part.first:,} to {part.last:,} of {len(hits):,}" if hits else "Nothing matches this search."
        return {**doc, "summary": f"{len(every):,} queries took longer than 10 seconds today. Most common reason: {KINDS[top].lower()}, {counts[top]:,}.", "rows": [row(q) for q in part.rows],
                "filters": [{"key": k, "label": label, "count": counts[k]} for k, label in labels.items() if counts[k]], "search": search, "show": show, "total": len(every),
                "matched": len(hits), "empty": None if hits else {"title": "Nothing matches this search.", "line": "Try fewer letters, or All."},
                "pager": {**part.pager(), "previous_label": "Previous", "next_label": "Next", "line": line}}

    def one(self, qid: str, example: str) -> tuple[int, dict[str, Any]]:
        """The card of one query."""
        doc: dict[str, Any] = {"kind": "slow-query", "state": "closed", "title": "Query", "note": None, "facts": [], "why": None, "tip": None, "text": None,
                               "buttons": [{"label": "Close"}], "example": True}
        q = next((x for x in self.day(example) if x["id"] == qid), None)
        if q is None:
            return 404, {"message": "That query is not in today’s list any more."}
        days = "" if q["kind"] == "read" else "where day >= '2030-01-01'\n"
        more = [{"label": "Stop this query", "plan": {"type": "redshift", "action": "slow-help", "fields": {"help": "stop", "query": qid}}}] if q["live"] else \
            [{"label": "Tidy the tables", "plan": TIDY_PLAN}] if q["kind"] == "tidy" and "tidy" not in self.on else []
        return 200, {**doc, "state": "query", "id": qid, "title": f"Query {qid}", "facts": [
            {"label": "Who", "value": q["who"]}, {"label": "Started", "value": when(q)}, {"label": "Waited in line", "value": lasted(q["wait"])},
            {"label": "Has run for" if q["live"] else "Ran for", "value": lasted(q["run"])}],
            "why": {"title": "Why it took long", "line": why(q)}, "tip": {"title": "What helps", "line": TIPS[q["kind"]]},
            "text": {"title": "The query itself", "text": f"select day, item, sum(amount)\nfrom {q['table']}\n{days}group by day, item\norder by day", "line": ""},
            "buttons": [*more, {"label": "Close"}]}

    # ------------------------------------------------------------ the plans behind its buttons
    @staticmethod
    def asked(body: dict[str, Any]) -> str:
        """Which help a plan is asked for, or ""."""
        fields = body.get("fields")
        if body.get("action") == "maintain":
            return "tidy"
        key = fields.get("help") if isinstance(fields, dict) and body.get("action") == "slow-help" else ""
        return key if isinstance(key, str) and key in HELPS and key != "tidy" else ""

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What turning a help on, or undoing it, would do."""
        key = self.asked(body)
        undo = key not in ("", "stop", "tidy") and body["fields"].get("undo") is True
        if not key:
            return 422, {"message": "Amazon Redshift does not know this change."}
        h, sealed = HELPS[key], {"action": body["action"], "help": key, "undo": undo}
        if (key in self.on) != undo:
            return 200, {"action": body["action"], "status": "nothing to do", "summary": ["It is like this already."], "notes": [], "plan": sealed}
        title = f"Undo: {h['title'][0].lower()}{h['title'][1:]}" if undo else f"{h['title']}?"
        return 200, {"action": body["action"], "status": "planned", "plan": sealed, "title": title, "summary": h["will"],
                     "will": ["It goes back to how it was before your yes. Queries that run now go on."] if undo else h["will"],
                     "wont": ["Your data stays as it is."] if undo else h["wont"], "undo": "Turn it on here again, on a day when it helps." if undo else h["undo"],
                     "details": "Example only: the change would be shown here.", "notes": [EXAMPLE], "confirm_name": None,
                     "confirm_label": "Undo it" if undo else h["button"], "apply": "/v1/apply"}

    def apply(self, sealed: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Carries out a plan, only while planning it again gives the very same one."""
        key, undo = sealed.get("help"), sealed.get("undo") is True
        fields = {"help": key, **({"undo": True} if undo else {})}
        status, now = self.plan({"action": sealed.get("action"), "fields": fields})
        if status != 200:
            return status, now
        if now["plan"] != sealed or now["status"] != "planned":
            return 409, {"message": "This was changed after it was opened. Nothing was changed; look at it again."}
        with self.lock:
            if undo:
                self.on.pop(str(key), None)
            else:
                now_utc = datetime.now(timezone.utc)
                self.on[str(key)] = f"{now_utc.day} {now_utc:%B}"
        return 200, {"status": "done", "message": "It is undone. It counts for queries that start from now on." if undo else HELPS[str(key)]["done"],
                     "next": "Example only. Nothing is changed in AWS.", "example": True}


def add(r: APIRouter, state: Slow, refusal: sample.Refusal) -> None:
    """Its addresses, on the made-up Redshift's own router. refusal: why this person gets nothing; None for an admin."""
    def answer(request: Request, make: Callable[[str], tuple[int, dict[str, Any]]]) -> Any:
        return refusal(request) or sample.answered(make(request.query_params.get("example", "")))

    @r.get(PATH)
    def page(request: Request) -> Any:
        return answer(request, lambda example: (200, state.page(example)))

    @r.get(LIST)
    def listed(request: Request) -> Any:
        return answer(request, lambda _: (200, state.listed(dict(request.query_params))))

    @r.get(LIST + "/{qid}")
    def one(qid: str, request: Request) -> Any:
        return answer(request, lambda example: state.one(qid, example))
