"""The sample tool's tab Lamp changes: a list the tool searches, filters and cuts into pages itself (contract section 4, "A list in
pages"), with thousands of made-up rows, one row opened, and the settings that come as rows (section 5, "Settings as rows").
Made up from numbers alone, the same at every start; nothing here reaches a cloud."""

from __future__ import annotations

import datetime as dt
import threading
from typing import Any
from urllib.parse import urlencode

from .paging import cut, page_number
from .sample_follow import WHICH, Follow, find

ACTIONS = ("set-lamp-rule",)
SOURCE = "/v1/pages/records"
SIZE, COUNT = 10, 3000
PEOPLE = ("Ana Reyes", "Ben Okoro", "Chloe Martin", "Tom Lind", "The night timer")
ROOMS = ("attic", "cellar", "garage", "hall", "kitchen", "landing", "study", "workshop")
DID = (("on", "switched on the lamp"), ("off", "switched off the lamp"), ("dim", "dimmed the lamp"), ("bulb", "changed the bulb of the lamp"))
KINDS = {"on": "Switched on", "off": "Switched off", "dim": "Dimmed", "bulb": "New bulb"}
SHOW = {"all": "All", "look": "Need a look", "no": "Refused"}
LAST = dt.datetime(2026, 12, 24, 14, 0, tzinfo=dt.timezone.utc)
RULES = {"late": ("A lamp was switched on at night", "Somebody may be up who should not be."),
         "cellar": ("The cellar lamp was changed", "No one lives in the cellar."),
         "bulb": ("A bulb was changed", "The box of spare bulbs may be empty soon."),
         "refused": ("A lamp refused a change", "Its switch may be broken.")}


def _record(n: int) -> dict[str, Any]:
    kind, did = DID[(n * 7 + n // 5) % len(DID)]
    status, tone = ("Refused", "idle") if n % 29 == 11 else ("Needs a look", "attention") if n % 97 == 3 else ("Done", "ok")
    return {"key": f"change-{n}", "who": PEOPLE[(n * 3 + n // 11) % len(PEOPLE)], "kind": kind, "did": did, "status": status, "tone": tone,
            "lamp": f"{ROOMS[(n * 5 + n // 7) % len(ROOMS)]}-{n % 40 + 1:02d}", "at": LAST - dt.timedelta(minutes=17 * n)}


RECORDS = [_record(n) for n in range(COUNT)]
BY_KEY = {r["key"]: r for r in RECORDS}


def _title(r: dict[str, Any]) -> list[dict[str, Any]]:
    return [{"text": r["who"], "strong": True}, {"text": f" {r['did']} "}, {"text": r["lamp"], "strong": True}]


def _words(parts: list[dict[str, Any]]) -> str:
    return "".join(p["text"] for p in parts)


def _row(r: dict[str, Any]) -> dict[str, Any]:
    parts = _title(r)
    return {"key": r["key"], "title": _words(parts), "parts": parts, "status": r["status"], "tone": r["tone"], "line": KINDS[r["kind"]],
            "side": f"{r['at']:%d %b, %H:%M}", "open": f"{SOURCE}/{r['key']}"}


class LampRecords:
    """The tab Lamp changes, what follows from one change, and the rules that say what needs a look."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.rules = {k: k != "bulb" for k in RULES}
        self.follow = Follow(RECORDS, LAST)

    def page(self, key: str, query: dict[str, str]) -> dict[str, Any] | None:
        """The list, the card of one change, or a followed lamp or person. None: there is no such page."""
        if key == "records":
            return self.list_page(query)
        name, _, which = key.removeprefix("records/").partition("/")
        r = BY_KEY.get(name)
        if r is None or which and which not in WHICH:
            return None
        if which:
            return self.follow.page(SOURCE, r, which, _row, query)
        parts = [*_title(r), {"text": "."}]
        near = {"person": r["who"], "kind": r["kind"]}
        return {"contract": "v1", "kind": "detail", "title": "One change", "status": r["status"], "tone": r["tone"], "example": True,
                "line": _words(parts), "parts": parts, "board": find(SOURCE, r),
                "facts": [{"label": "When", "value": f"{r['at']:%d %B, %H:%M} UTC"}, {"label": "Who", "value": r["who"]},
                          {"label": "Lamp", "value": r["lamp"]}, {"label": "Result", "value": r["status"]}],
                "links": [{"key": "near", "label": f"The same by {r['who']}", "open": f"{SOURCE}?{urlencode(near)}"}]}

    def file(self, key: str, asked: list[tuple[str, str]]) -> tuple[int, dict[str, Any]]:
        """The file of a followed lamp or person: key is <change>/<which>."""
        name, _, which = key.partition("/")
        if name not in BY_KEY or which not in WHICH:
            return 404, {"message": "no such list"}
        return self.follow.file(BY_KEY[name], which, asked)

    def list_page(self, query: dict[str, str]) -> dict[str, Any]:
        """One page of the changes that fit the search and the filters, with the addresses of the pages beside it."""
        example = query.get("example", "")
        asked = {k: query[k] for k in ("example", "search", "person", "kind", "show") if query.get(k)}
        show = asked.get("show", "all")
        words = asked.get("search", "").lower().split()
        found = [] if example == "empty" else [
            r for r in RECORDS
            if asked.get("person", r["who"]) == r["who"] and asked.get("kind", r["kind"]) == r["kind"]
            and (show == "all" or r["status"] == {"look": "Needs a look", "no": "Refused"}.get(show))
            and all(w in f"{r['who']} {r['did']} {r['lamp']}".lower() for w in words)]
        part = cut(found, page_number(query.get("page")), SIZE)
        page, pages = part.page, part.pages

        def turned(to: int) -> str | None:
            return f"{SOURCE}?{urlencode({**asked, 'page': to})}" if 1 <= to <= pages else None

        doc: dict[str, Any] = {
            "contract": "v1", "kind": "list", "title": "Lamp changes", "example": True, "search": False, "noun": {"one": "change", "many": "changes"},
            "line": "Who switched what in the made-up house, newest first. Times are UTC.", "rows": [_row(r) for r in part.rows],
            "empty": "No lamp was changed. A change shows here as soon as it is made." if example == "empty"
                     else "No changes match. Take a word or a filter away.",
            "paged": {"source": SOURCE, "search": {"key": "search", "value": asked.get("search", ""), "placeholder": "Search a person or a lamp"},
                      "filters": [{"key": "person", "label": "Person", "all": "Everybody", "picked": asked.get("person", ""),
                                   "choices": [{"value": p, "label": p} for p in PEOPLE]},
                                  {"key": "kind", "label": "What was done", "all": "Everything", "picked": asked.get("kind", ""),
                                   "choices": [{"value": k, "label": v} for k, v in KINDS.items()]},
                                  {"key": "show", "label": "Show", "picked": show, "as": "chips",
                                   "choices": [{"value": k, "label": v} for k, v in SHOW.items()]}],
                      "page": page, "pages": pages, "size": SIZE, "total": len(found), "from": part.first, "to": part.last,
                      "previous": turned(page - 1), "next": turned(page + 1)},
            "links": [{"key": "see-empty", "label": "See it with no changes", "open": f"{SOURCE}?example=empty"},
                      {"key": "see-wrong", "label": "See it with something wrong", "open": f"{SOURCE}?example=wrong"}]}
        if example == "wrong":
            doc["board"] = [{"panels": [{"kind": "note", "key": "missing", "tone": "attention", "title": "1 of 2 floors did not answer",
                                         "line": "What happened on the top floor may be missing here. It is asked again by itself in a minute."}]}]
        return doc

    def settings(self, part: str) -> dict[str, Any] | None:
        """The settings that come as rows: the page, or the rules behind its first row. None: there is no such part."""
        with self.lock:
            rules, on = dict(self.rules), sum(self.rules.values())
        if part == "page":
            return {"title": "Lamp changes", "pill": {"text": "Connected", "tone": "ok"}, "wrong": None, "empty": None,
                    "parts": [{"key": "checking", "title": "Checking", "line": "Kept in the sample's memory."}],
                    "settings": [{"key": "rules", "part": "checking", "label": "What needs a look", "value": on, "line": f"{on} of {len(rules)} rules are on.",
                                  "open": "/v1/settings/rules"},
                                 {"key": "every", "part": "checking", "label": "Look at the lamps", "value": 15, "line": "Every 15 minutes.",
                                  "why": "It is changed on the hub itself."}],
                    "not_yet": "Not here yet: a rule of your own."}
        if part != "rules":
            return None
        return {"title": "What needs a look", "line": f"{len(rules)} rules. Switch one off if it only makes noise for you.", "note": "Kept in the sample's memory.",
                "on": on, "total": len(rules), "rows": [
                    {"key": k, "label": label, "value": rules[k], "line": "Worth a look", "about": about,
                     "button": {"label": f"Switch {'off' if rules[k] else 'on'}", "plan": {"action": "set-lamp-rule", "fields": {"rule": k, "on": not rules[k]}}}}
                    for k, (label, about) in RULES.items()]}

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What switching a rule on or off would do."""
        fields = body.get("fields")
        rule, on = (fields.get("rule"), fields.get("on")) if isinstance(fields, dict) else (None, None)
        if not isinstance(rule, str) or rule not in RULES or not isinstance(on, bool):
            return 422, {"message": "Name a rule, and on or off."}
        if self.rules[rule] == on:
            return 200, {"status": "nothing to do"}
        word = "on" if on else "off"
        return 200, {"status": "planned", "plan": {"action": "set-lamp-rule", "rule": rule, "on": on}, "title": f"Switch this rule {word}?",
                     "summary": [f"“{RULES[rule][0]}” {'then shows' if on else 'no longer shows'} as a change that needs a look."],
                     "notes": ["No lamp is switched.", f"To undo: switch it {'off' if on else 'on'} again."],
                     "confirm_label": f"Switch {word}", "confirm_name": None}

    def apply(self, p: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Switches the rule."""
        rule, on = p.get("rule"), p.get("on")
        if not isinstance(rule, str) or rule not in RULES or not isinstance(on, bool):
            return 422, {"message": "Not a plan this tool made."}
        with self.lock:
            self.rules[rule] = on
        return 200, {"status": "done", "message": f"“{RULES[rule][0]}” is {'on' if on else 'off'}."}
