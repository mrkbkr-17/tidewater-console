"""The sample tool's lamp changes followed (contract section 4, "A list under a row" and "A list by day"): from the card of one change, everything
that happened to its lamp, and everything its person did. The rows are those of sample_records.py; 90 days take a few seconds to read, so
that Stop can be tried. Made up; nothing here reaches a cloud."""

from __future__ import annotations

import csv
import datetime as dt
import io
import time
from collections import Counter
from typing import Any, Callable
from urllib.parse import urlencode

from .amounts import many
from .paging import cut, page_number

WHICH = {"lamp": "lamp", "person": "who"}
DAYS = ("7", "30", "90")
SHOW = {"all": "All", "look": "Needs a look", "no": "Refused"}
STATUS = {"look": "Needs a look", "no": "Refused"}
SIZE, READS_FOR = 10, 6.0
HEAD = ("Time (UTC)", "Who", "What", "Lamp", "Status")
PURPOSE = "For finding a cause, not for watching people."
Record = dict[str, Any]


def titles(which: str) -> str:
    """The title of a followed page, by lamp or by person."""
    return "Everything this person did" if which == "person" else "Everything that happened to this lamp"


def find(source: str, r: Record) -> list[dict[str, Any]]:
    """The part "Find the cause" on the card of a change."""
    return [{"panels": [{"kind": "cards", "title": "Find the cause", "items": [
        {"title": titles("lamp"), "figures": [], "line": f"{r['lamp']}, by day", "button": {"label": "Open", "open": f"{source}/{r['key']}/lamp"}},
        {"title": titles("person"), "figures": [], "line": f"{r['who']}, by day. {PURPOSE}",
         "button": {"label": "Open", "open": f"{source}/{r['key']}/person"}}]}]}]


def _day(day: dt.date, today: dt.date) -> str:
    return {0: "Today, ", 1: "Yesterday, "}.get((today - day).days, "") + f"{day:%A} {day.day} {day:%B}"


def _card(title: str, line: str, label: str = "", to: str = "") -> dict[str, Any]:
    return {"kind": "cards", "items": [{"title": title, "figures": [], "line": line,
                                        **({"button": {"label": label, "open": to, "in_place": True}} if label else {})}]}


class Follow:
    """The pages and files that follow one lamp or one person. It keeps only when each read of 90 days began."""

    def __init__(self, records: list[Record], last: dt.datetime, clock: Callable[[], float] = time.monotonic) -> None:
        self.records, self.last, self.clock = records, last, clock
        self.reads: dict[tuple[str, str], float | None] = {}   # when the 90 days began to be read; None once stopped

    def _found(self, r: Record, which: str, asked: dict[str, str]) -> tuple[list[Record], list[Record]]:
        since = self.last - dt.timedelta(days=int(asked.get("days", "7")))
        every = [x for x in self.records if x[WHICH[which]] == r[WHICH[which]] and x["at"] > since]
        if asked.get("example") == "empty":
            every = [r]
        words, show = asked.get("search", "").lower().split(), asked.get("show", "all")
        return every, [x for x in every if show in ("all", "") or x["status"] == STATUS.get(show)
                       if all(w in f"{x['who']} {x['did']} {x['lamp']}".lower() for w in words)]

    def _reading(self, at: tuple[str, str], query: dict[str, str]) -> str:
        """Where the read of 90 days stands: reading, stopped, or "" when it is done."""
        if query.get("again") == "1" or at not in self.reads:
            self.reads[at] = self.clock()
        began = self.reads[at]
        if began is not None and self.clock() - began < READS_FOR and query.get("stop") == "1":
            began = self.reads[at] = None
        return "stopped" if began is None else "reading" if self.clock() - began < READS_FOR else ""

    def page(self, source: str, r: Record, which: str, row: Callable[[Record], dict[str, Any]], query: dict[str, str]) -> dict[str, Any]:
        """One page of the list by day, with the change somebody came from marked and a way to show it in the list."""
        base = f"{source}/{r['key']}/{which}"
        asked = {k: query[k][:200] for k in ("example", "days", "show", "search") if query.get(k)}
        days = asked["days"] = asked.get("days") if asked.get("days") in DAYS else "7"  # type: ignore[assignment]
        show = asked.get("show") if asked.get("show") in SHOW else "all"

        def to(**more: Any) -> str:
            return f"{base}?{urlencode({**asked, **more})}"

        name, wrong = r[WHICH[which]], asked.get("example") == "wrong"
        waits = self._reading((r["key"], which), query) if days == "90" else ""
        every, found = self._found(r, which, asked)
        came = f"{r['at']:%d %B, %H:%M} UTC · {r['status']}"
        place = next((n for n, x in enumerate(every) if x["key"] == r["key"]), None)
        clean = {k: v for k, v in asked.items() if k in ("example", "days")}
        back = {} if waits else {"label": "Show it in the list", "to": f"{base}?{urlencode({**clean, 'page': place // SIZE + 1})}"} if place is not None else {}
        if not waits and place is None:
            came += f". It is further back than {days} days: pick more days."
        board = [{"kind": "note", "title": PURPOSE, "line": "The page is for whoever manages the lamps."}] if which == "person" else []
        board.append({**_card(f"{r['who']} {r['did']} {r['lamp']}", came, **back), "title": "You came from this change"})
        chips = [{"key": "days", "label": "How far back", "picked": days, "as": "chips", "choices": [{"value": d, "label": f"{d} days"} for d in DAYS]}]
        doc: dict[str, Any] = {
            "contract": "v1", "kind": "list", "title": titles(which), "example": True, "search": False, "noun": {"one": "change", "many": "changes"},
            "line": f"{name}. " + ("Somebody else may have pressed the switch, so ask before you decide. " if which == "person" else "") + "Times are UTC.",
            "head": {"fresh": {"text": f"As of {self.last:%H:%M} UTC"}}, "rows": [],
            "links": [{"key": "see-empty", "label": "See it with nothing else", "open": f"{base}?example=empty"},
                      {"key": "see-wrong", "label": "See it with something wrong", "open": f"{base}?example=wrong"},
                      {"key": "changes", "label": "Back to Lamp changes", "open": source}]}
        paged: dict[str, Any] = {"source": base, "filters": chips}
        if waits:
            doc["empty"] = "Still reading." if waits == "reading" else "Not read."
            board.append(_card("Reading 90 days…", "This takes a few seconds in the sample.", "Stop", to(stop=1)) if waits == "reading"
                         else _card("This read was stopped.", "The 90 days were not read to the end, so none of them are shown.", "Read again", to(again=1)))
            if waits == "reading":
                doc["head"]["refresh"] = {"source": to(), "reading": True}
            return {**doc, "paged": paged, "board": [{"panels": [b]} for b in board]}
        if wrong:
            board.append(_card("1 of 2 floors did not answer.", "What happened on the top floor may be missing here. It does not mean that nothing happened there. "
                               "No file while a floor is missing: it would look complete.", "Try again", to(again=1)))
        count, look = Counter(x["at"].date() for x in every), {x["at"].date() for x in every if x["status"] == STATUS["look"]}
        today = self.last.date()
        if which == "lamp" and every:
            dates = [today - dt.timedelta(days=n) for n in range(int(days), -1, -1)]
            board.append({"kind": "bars", "title": "Changes a day", "views": [{
                "columns": [{"label": f"{d:%a} {d.day}", "parts": [{"label": "Changes", "value": count[d], **({"tone": "attention"} if d in look else {})}]} for d in dates],
                "axis": [f"{dates[0].day} {dates[0]:%B}", "Today"], "legend": [{"label": "A day with something that needs a look", "tone": "attention"}]}]})
        if len(every) == 1 and place is not None:
            board.append(_card(f"Nothing else in the last {days} days", "The change you came from is the only one."))
        chips.append({"key": "show", "label": "Show", "picked": show, "as": "chips", "choices": [
            {"value": k, "label": f"{label} {sum(k == 'all' or x['status'] == STATUS[k] for x in every):,}"} for k, label in SHOW.items()]})
        part = cut(found, page_number(query.get("page")), SIZE)
        first, page, pages = part.start, part.page, part.pages
        per, flags = Counter(x["at"].date() for x in found), Counter(x["at"].date() for x in found if x["status"] == STATUS["look"])
        for x in part.rows:
            day, n = x["at"].date(), flags[x["at"].date()]
            cont = ", continued" if first and found[first - 1]["at"].date() == day else ""
            made = {**row(x), "day": {"key": day.isoformat(), "label": _day(day, today), "line": many(per[day], "change") + cont, "clock": f"{x['at']:%H:%M}",
                                      **({"flag": {"label": f"{n} need{'s' if n == 1 else ''} a look", "tone": "attention"}} if n else {})}}
            doc["rows"].append({**made, "from": True, "line": f"{made['line']} · the change you came from"} if x["key"] == r["key"] else made)
        doc["empty"] = "Nothing matches. Try a shorter word, or take the search or the filter away." if every else (
            f"Nothing in the last {days} days. The change you came from is further back.")
        paged.update({"search": {"key": "search", "value": asked.get("search", ""), "placeholder": "Search a lamp or what was done" if which == "person" else "Search a person or what was done"},
                      "page": page, "pages": pages, "size": SIZE, "total": len(found), "from": part.first, "to": part.last,
                      "previous": to(page=page - 1) if page > 1 else None, "next": to(page=page + 1) if page < pages else None})
        if every and not wrong:
            note = {"note": {"title": "This file is about one person.", "line": "Use it to find a cause, not to watch people. Delete it when you are done."}}
            doc["file"] = {"source": f"/v1/pages/csv/follow/{r['key']}/{which}", "name": f"lamps-one-{which}-{days}-days", "filters": {"days": "days", "show": "show"},
                           "ask": {"title": "Download the list", "holds": ", ".join(HEAD), "button": "Download", **(note if which == "person" else {}),
                                   "where": "To the device you look from, as a CSV file. The sample sends it nowhere else."}}
        return {**doc, "paged": paged, "board": [{"panels": [b]} for b in board]}

    def file(self, r: Record, which: str, asked: list[tuple[str, str]]) -> tuple[int, dict[str, Any]]:
        """The same rows as a CSV file. A question the list does not know is refused, never passed over."""
        if any(k not in ("days", "show", "search", "after") for k, _ in asked):
            return 422, {"message": "That is no filter of this list."}
        asks = {"days": "7", **dict(asked)}
        if asks["days"] not in DAYS:
            return 422, {"message": "That is no filter of this list."}
        found = self._found(r, which, asks)[1]   # never as many as one part holds
        out = io.StringIO()
        to = csv.writer(out, lineterminator="\n")
        to.writerow(HEAD)
        to.writerows((f"{x['at']:%Y-%m-%d %H:%M}", x["who"], x["did"], x["lamp"], x["status"]) for x in found)
        return 200, {"contract": "v1", "kind": "csv", "list": "follow", "text": chr(0xFEFF) + out.getvalue(), "rows": len(found), "after": None,
                     "total": len(found), "read_at": f"{self.last:%Y-%m-%dT%H:%M:%SZ}", "unread": ""}
