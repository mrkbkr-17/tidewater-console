"""Download as CSV in the sample tool: its lamps, its fans, and a list long enough to come in parts. Made-up data.

The fans' file fails the first time it is asked for after a start, so that "Try again" can be seen.
"""

from __future__ import annotations

import csv
import datetime as dt
import io
import unicodedata
from typing import Any

from . import sample_own_lists
from .sample_own_lists import BY, ROOMS

SWITCHES = 6210
PART_ROWS = 5000
READ_AT = "2026-12-24T19:40:00Z"
UTF8 = chr(0xFEFF)   # tells a spreadsheet that the file is UTF-8
LAMPS_FILE = {"source": "/v1/pages/csv/lamps", "name": "lamps", "filters": {"status": "status", "bulb_kind": "bulb"}}
FANS_FILE = {"source": "/v1/pages/csv/fans", "name": "fans"}
SWITCHES_LINK = {"key": "switches", "label": "Every switch", "open": "/v1/pages/switches", "details": "a long list, to try Download as CSV"}


def switches() -> list[tuple[str, str, str, str, str]]:
    """(key, lamp, On or Off, by whom, when), newest first."""
    last = dt.datetime(2026, 12, 24, 19, 40)
    return [(f"{n:05}", ROOMS[n % 5], "Off" if n % 2 else "On", BY[n % 3], f"{last - dt.timedelta(minutes=37 * n):%Y-%m-%d %H:%M}") for n in range(SWITCHES)]


def switches_page() -> dict[str, Any]:
    """The page "Every switch": all rows at once, so that the console searches them and its file comes in parts."""
    return {"contract": "v1", "kind": "list", "title": "Every switch", "example": True, "line": "Each time a lamp was switched on or off.", "empty": "No switches yet.",
            "search": {"placeholder": "Search by lamp or person"}, "noun": {"one": "switch", "many": "switches"},
            "filters": [{"key": "status", "label": "Status", "values": ["On", "Off"], "as": "chips"}, {"key": "room", "label": "Room"}],
            "file": {"source": "/v1/pages/csv/switches", "name": "lamp-switches", "filters": {"status": "status", "room": "room"}},
            "rows": [{"key": k, "title": room, "status": state, "tone": "ok" if state == "On" else "idle", "line": by, "side": when, "facets": {"room": room}}
                     for k, room, state, by, when in switches()]}


def _fold(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c)).casefold()


def _cell(v: Any) -> str:
    """Never a formula to a spreadsheet: a lamp can be given any name."""
    text = " ".join(str(v).split())
    return f"'{text}" if text.lstrip("' ")[:1] in tuple("=+-@") else text


def answer(state: Any, which: str, asked: list[tuple[str, str]]) -> tuple[int, dict[str, Any]]:
    """GET /v1/pages/csv/<which>: (HTTP status, answer). A filter the list does not have is refused, never passed over."""
    unread = ""
    if which == "lamps":
        head = ("Lamp", "Status", "Bulb", "Kind")
        lines = [(k, (v["room"], "On" if v["on"] else "Off", v["bulb"], v.get("kind", "Warm white"))) for k, v in sorted(state.lamps.items())]
        takes = {"status": 1, "bulb": 3}
    elif which == "fans":
        if not getattr(state, "fans_file_asked", False):
            state.fans_file_asked = True
            return 503, {"message": "The fans could not be read just now."}
        head = ("Fan", "Room", "Size", "Owner")
        lines = [(k, (f["name"], f["room"], f["size"], f["owner"] or "")) for k, f in sorted(state.fans.items())]
        takes = {}
    elif which == "switches":
        head = ("Lamp", "Switched", "By", "When")
        lines = [(k, tuple(rest)) for k, *rest in switches()]
        takes = {"status": 1, "room": 0}
    elif more := sample_own_lists.lines(which, asked):
        head, lines, takes, asked, unread = more
    else:
        return 404, {"message": "no such list"}
    want: dict[str, set[str]] = {}
    for name, value in asked:
        if name not in ("search", "after", *takes):
            return 422, {"message": f"{name[:40]} is no filter of this list."}
        want.setdefault(name, set()).add(value)
    words = _fold(" ".join(want.pop("search", ()))).split()
    after = max(want.pop("after", {""}))
    found = [(k, c) for k, c in lines if all(c[takes[n]].casefold() in {v.casefold() for v in vals} for n, vals in want.items())
             and all(w in _fold("\n".join(map(str, c))) for w in words)]
    rest = [x for x in found if x[0] > after]
    out = io.StringIO()
    to = csv.writer(out, lineterminator="\n")
    to.writerow(head)
    to.writerows([_cell(v) for v in c] for _, c in rest[:PART_ROWS])
    return 200, {"contract": "v1", "kind": "csv", "list": which, "text": UTF8 + out.getvalue(), "rows": len(rest[:PART_ROWS]),
                 "after": rest[PART_ROWS - 1][0] if len(rest) > PART_ROWS else None, "total": len(found), "read_at": READ_AT, "unread": unread}
