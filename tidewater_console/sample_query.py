"""The Query tab of the sample tool (contract section 4, "Query"): made-up tables about lamps, a price worked out from made-up sizes,
and answers made up on the spot. Nothing is read anywhere and no SQL is run: the text is only looked at for the tables it names.

The saved queries show each state: ready, reads every day, too large, not allowed, one that runs until it is stopped, one that
fails, and a wide answer. `?example=none` is the page with no tables, `?example=look` the page of a tool that may only look.
"""

from __future__ import annotations

import hashlib
import re
import secrets
import threading
import time
from typing import Any

from .amounts import usd
from .paging import cut, page_number

KEY = "query"
SOURCE = f"/v1/pages/{KEY}"
TAB = {"key": KEY, "label": "Query", "words": ["sql", "question"], "page": {"kind": "query", "source": SOURCE}}
SAVE = "save-query"
MAX_LENGTH = 20_000
LIMIT_GB = 100.0
WIDE_GB = 20.0        # from here on the page says that it reads every day
PRICE = 5.0           # made up: dollars for each TB
SECONDS = 2.0         # a made-up query takes this long, the slow one ten minutes
SLOW = 600.0
ROWS_PAGE = 50
ROWS_MOST = 1_000
KEPT = 40             # runs kept in memory
ROOMS = ("Hall", "Kitchen", "Study", "Porch", "Attic")

# name: (GB, kind of files, the column its files are sorted by, GB of one day, columns)
TABLES: dict[str, tuple[float, str, str, float, tuple[tuple[str, str], ...]]] = {
    "house.lamps": (0.004, "CSV", "", 0, (("lamp", "text"), ("room", "text"), ("watts", "number"))),
    "house.switches": (42.0, "Parquet", "day", 0.12, (("lamp", "text"), ("day", "date"), ("switched", "text"), ("by_whom", "text"))),
    "power.readings": (2150.0, "Parquet", "day", 3.0, (("lamp", "text"), ("day", "date"), ("watts", "number"), ("volts", "number"))),
    "power.prices": (0.012, "CSV", "", 0, (("day", "date"), ("cents", "number"))),
}
FIRST = "select room, count(*) as switches\nfrom house.switches\nwhere day = '2026-12-25'\ngroup by room\norder by switches desc"
SAVED = (
    ("rooms", "Switches by room, one day", FIRST),
    ("every-day", "Switches by room, every day", "select room, count(*) as switches\nfrom house.switches\ngroup by room"),
    ("too-large", "Every reading there is (too large)", "select lamp, avg(watts)\nfrom power.readings\ngroup by lamp"),
    ("not-allowed", "Delete the old switches (not allowed)", "delete from house.switches\nwhere day = '2019-01-01'"),
    ("long", "All lamps, many pages", "select *\nfrom house.lamps"),
    ("wide", "A wide answer", "select * -- wide\nfrom house.lamps"),
    ("slow", "One that runs until you stop it", "select * -- slow\nfrom house.lamps"),
    ("fails", "One that fails", "select * -- fails\nfrom house.lamps"),
)


def size(gb: float) -> str:
    """A size in the largest unit that fits."""
    if gb >= 1024:
        return f"{gb / 1024:.1f} TB"
    if gb >= 1:
        return f"{gb:.1f} GB" if gb < 10 else f"{gb:.0f} GB"
    return f"{max(1, round(gb * 1024))} MB"


def price(gb: float) -> str:
    """What reading so much costs. At least 10 MB is counted."""
    cost = max(gb, 10 / 1024) / 1024 * PRICE
    return "under 1 cent" if cost < 0.01 else f"{cost * 100:.0f} cent{'' if round(cost * 100) == 1 else 's'}" if cost < 1 else usd(cost)


def mark(text: str) -> str:
    """What the price was worked out for: run is refused for any other text."""
    return hashlib.sha256(f"{LIMIT_GB} {text}".encode()).hexdigest()


def look(text: str) -> dict[str, Any]:
    """The answer to a check. A made-up look at the words, good enough for a made-up house; no pattern for a real tool."""
    def refused(title: str, line: str) -> dict[str, Any]:
        return {"state": "refused", "title": title, "line": line, "run": {"label": "Run", "on": False}, "mark": ""}
    plain = re.sub(r"--.*", "", text).strip().lower()
    if not plain:
        return refused("Write a question first.", "Pick a saved query below, or a table on the left.")
    if len(text) > MAX_LENGTH:
        return refused("This question is too long.", f"Keep it under {MAX_LENGTH:,} characters.")
    if not re.match(r"(select|with|show|describe|explain)\b", plain) or re.search(r";\s*\S", plain):
        return refused("Tidewater only reads here.", "Start with SELECT, one question at a time. Nothing that makes, changes or deletes a table is sent to AWS.")
    names = re.findall(r"\b(?:from|join)\s+([a-z0-9_.]+)", plain)
    for n in names:
        if n not in TABLES:
            return refused(f"There is no table called {n[:80]}.", "Write the database first, for example house.lamps.")
    go = {"run": {"label": "Run", "on": True}, "mark": mark(text)}
    if not names:
        return {"state": "ok", "title": "Costs at most", "value": "Nothing", "line": "It reads no files.", **go}
    gb, wide = 0.0, None
    where = plain.partition("where")[2]
    for n in names:
        whole, _, by, one, _ = TABLES[n]
        cut = by and re.search(rf"\b{by}\s*=", where)
        gb += one if cut else whole
        wide = wide or (n if by and not cut else None)
    over = gb > LIMIT_GB
    doc = {"state": "over" if over else "wide" if wide and gb > WIDE_GB else "ok", "title": "Too large to run" if over else "Costs at most",
           "value": price(gb), "line": f"It can read up to {size(gb)}. Your limit is {size(LIMIT_GB)}.", **go}
    if over:
        doc.update(run={"label": "Run", "on": False}, mark="")
    if wide and doc["state"] != "ok":
        _, _, by, one, _ = TABLES[wide]
        doc["more"] = {"line": f"It reads every {by}. Asking for one {by} costs at most {price(one)}.", "label": f"Ask for one {by}", "text": narrow(text, by)}
    return doc


def narrow(text: str, by: str) -> str:
    """The question with one day put into it, for the button that offers a cheaper one."""
    add = f"{by} = '2026-12-25'"
    if re.search(r"\bwhere\b", text, re.I):
        return re.sub(r"\bwhere\b", f"where {add} and", text, count=1, flags=re.I)
    if re.search(r"\b(group by|order by|limit)\b", text, re.I):
        return re.sub(r"\b(group by|order by|limit)\b", rf"where {add}\n\1", text, count=1, flags=re.I)
    return f"{text.strip()}\nwhere {add}"


def answer(text: str) -> tuple[list[str], list[list[Any]]]:
    """Made-up columns and rows for a question; its text only decides which kind of answer comes."""
    if "-- wide" in text:
        return [f"reading_{n:02}" for n in range(1, 25)], [[f"{r * 7 + n}.{n % 10}" for n in range(24)] for r in range(1, 13)]
    if "count(*)" in text:
        return ["room", "switches"], [[room, f"{4821 - 733 * n:,}"] for n, room in enumerate(ROOMS)]
    # The last column shows what a file does with a name that a spreadsheet would run, and with nothing at all.
    return ["lamp", "room", "watts", "note"], [[f"lamp-{n:04}", ROOMS[n % 5], str(4 + n % 9), "=1+1" if n == 1 else None if n % 4 else "Warm white"]
                                               for n in range(1, 241)]


class Queries:
    """The saved queries and the runs of the page, in memory."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.runs: dict[str, dict[str, Any]] = {}
        self.saved = [list(s) for s in SAVED]

    def page(self, key: str, query: dict[str, str]) -> dict[str, Any] | None:
        """The page Query in one of its states, or the card of a table. None: another page's key."""
        if key.startswith(f"{KEY}/tables/"):
            return self.table(key.removeprefix(f"{KEY}/tables/"))
        if key != KEY:
            return None
        doc: dict[str, Any] = {"contract": "v1", "kind": "query", "title": "Query", "example": True,
                               "line": "Ask in SQL. Tidewater only reads: it cannot change a file or a table."}
        example = query.get("example")
        others = (("", "The usual page"), ("none", "With no tables"), ("look", "When it may only look"))
        doc["links"] = [{"key": k or "usual", "label": label, "open": SOURCE + (f"?example={k}" if k else ""), "in_place": True}
                        for k, label in others if k != (example or "")]
        if example == "none":
            return {**doc, "empty": {"title": "There are no tables to ask about",
                                     "line": "A table tells Athena what is in your files. AWS Glue can look at a folder and make one for you.",
                                     "button": {"label": "Open AWS Glue", "tool": "glue"}}}
        db = query.get("database", "")
        if example == "look":
            doc["can"] = False
            doc["note"] = {"tone": "attention", "title": "Tidewater may only look here", "line": "Running a query needs the level “Look and query”."}
        return {**doc, "text": FIRST, "max_length": MAX_LENGTH, "label": "Your question",
                "tables": {"title": "Tables",
                           "filter": {"key": "database", "label": "Database", "all": "All databases", "value": db,
                                      "choices": [{"value": d, "label": d} for d in dict.fromkeys(n.split(".")[0] for n in TABLES)]},
                           "rows": [{"key": n, "title": n, "line": f"{size(t[0])}, {t[1]}", "open": f"{SOURCE}/tables/{n}"}
                                    for n, t in TABLES.items() if not db or n.startswith(f"{db}.")]},
                "saved": {"title": "Saved queries", "rows": [{"key": k, "title": title, "line": self.at_most(text), "button": {"label": "Use", "text": text}}
                                                             for k, title, text in self.saved]}}

    @staticmethod
    def at_most(text: str) -> str:
        """The most a saved query can cost, in words; nothing for one that cannot run."""
        found = look(text)
        return f"At most {found['value']}" if "value" in found else ""

    def table(self, name: str) -> dict[str, Any] | None:
        """The card of one table, with a first question about it. None: there is no such table."""
        if name not in TABLES:
            return None
        gb, kind, by, one, columns = TABLES[name]
        text = f"select {', '.join(c for c, _ in columns[:3])}\nfrom {name}" + (f"\nwhere {by} = '2026-12-25'" if by else "") + "\nlimit 10"
        return {"contract": "v1", "kind": "detail", "title": name, "status": "", "tone": "idle", "history": [],
                "facts": [{"label": "Size of its files", "value": size(gb)}, {"label": "Reading all of it costs at most", "value": price(gb)},
                          *([{"label": f"Reading one {by} costs at most", "value": price(one)}] if by else []),
                          {"label": "Kind of files", "value": kind},
                          *({"label": c, "value": t + (" · files are sorted by it" if c == by else ""), "group": f"Columns, {len(columns)}"} for c, t in columns)],
                "actions": [{"key": "ask", "label": "Ask about this table", "tab": KEY, "text": text, "primary": True}]}

    # The four calls. who: the person's id; a run is shown to nobody else.
    def run(self, who: str, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Starts a query whose price was seen (its mark). The same press sent twice (once) starts one run only."""
        text, once = body.get("text"), body.get("once")
        if not isinstance(text, str) or not isinstance(once, str):
            return 422, {"message": "Send the question, its mark and the name of this press."}
        found = look(text)
        if not found["run"]["on"]:
            return 422, {"message": found["title"]}
        if body.get("mark") != found["mark"]:
            return 409, {"message": "The price is not the one you saw. Look at it again, then press Run."}
        with self.lock:
            for k, r in self.runs.items():
                if (r["who"], r["once"]) == (who, once):
                    return 200, {"id": k}
            run = secrets.token_hex(12)
            self.runs[run] = {"who": who, "once": once, "text": text, "at": time.monotonic(), "stopped": False, "most": found["value"]}
            while len(self.runs) > KEPT:
                del self.runs[next(iter(self.runs))]
        return 200, {"id": run}

    def ran(self, who: str, run: str, page: str = "1", stop: bool = False) -> tuple[int, dict[str, Any]]:
        """How a run stands, or one page of its answer. stop: end it first, if it still goes."""
        with self.lock:
            r = self.runs.get(run)
            if r is None or r["who"] != who:
                return 404, {"message": "This answer is not here any more. Run the query again."}
            over = time.monotonic() - r["at"] >= (SLOW if "-- slow" in r["text"] else SECONDS)
            if stop and not over:
                r["stopped"] = True
        if r["stopped"]:
            return 200, {"state": "stopped", "title": "Stopped.", "line": "You pay only for what it had read."}
        if not over:
            return 200, {"state": "running", "title": "Reading your files", "line": "You pay for what it has read by then."}
        if "-- fails" in r["text"]:
            return 200, {"state": "failed", "title": "A folder it reads is not there.", "line": "Failed queries are free."}
        columns, rows = answer(r["text"])
        rows = rows[:ROWS_MOST]
        part = cut(rows, page_number(page), ROWS_PAGE)
        return 200, {"state": "done", "title": "The answer (example rows)", "columns": columns, "rows": part.rows,
                     "line": f"{len(rows)} rows. It read 10 MB and cost under 1 cent. The most it could have cost was {r['most']}.",
                     "foot": "AWS keeps the answer for 24 hours, then deletes it.",
                     "pager": {"page": part.page, "pages": part.pages, "from": part.first, "to": part.last, "total": part.total},
                     "buttons": [{"key": "csv", "label": "Download as CSV", "csv": True}, {"key": "save", "label": "Save this query", "form": f"/v1/forms/{SAVE}-{run}"}]}

    def form(self, key: str) -> dict[str, Any] | None:
        """The form that saves the query of a run, or None."""
        run = key.removeprefix(f"{SAVE}-")
        if not key.startswith(f"{SAVE}-") or run not in self.runs:
            return None
        return {"contract": "v1", "kind": "form", "title": "Save this query", "submit": {"label": "Save", "plan": {"action": SAVE, "run": run}},
                "fields": [{"key": "name", "label": "Name", "kind": "text", "required": True, "default": "My query",
                            "help": "Everyone who can open Lamps in Tidewater sees it."}]}

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """The plan to save a query under a name."""
        fields = body.get("fields")
        name = fields.get("name") if isinstance(fields, dict) else None
        if not isinstance(name, str) or not name.strip() or len(name) > 80:
            return 422, {"message": "Check the name.", "problems": {"name": "1 to 80 characters"}}
        if body.get("run") not in self.runs:
            return 404, {"message": "This answer is not here any more. Run the query again."}
        return 200, {"status": "planned", "plan": {"action": SAVE, "run": body["run"], "name": name.strip()}, "summary": f"Save this query as {name.strip()}", "confirm_name": None}

    def apply(self, p: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Saves the query, for everybody who uses this sample."""
        with self.lock:
            r = self.runs.get(str(p.get("run")))
            if r is None or not isinstance(p.get("name"), str):
                return 404, {"message": "This answer is not here any more. Run the query again."}
            self.saved.append([f"own-{secrets.token_hex(4)}", p["name"][:80], r["text"]])
        return 200, {"status": "done", "result": {"read_back": "as planned"}}
