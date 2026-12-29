"""The sample tool's tab Clean up: lamps that use power for nothing, and the rule that keeps the list short (contract section 4, "Several
pages in one tab"). It shows a second row of tabs, a list the tool searches and pages, a red line for what cannot be undone, a question
with cards, and what is under way. Made up from numbers alone, the same at every start, kept in memory; nothing here reaches a cloud."""

from __future__ import annotations

import threading
from typing import Any
from urllib.parse import urlencode

from .amounts import many, usd
from .paging import cut, page_number

ACTIONS = ("clean-lamp",)
LIST, RULE = "clean-up", "clean-up/rule"     # under the tab's own address: the console then hides both from who may not see the tab
PAGE, RULE_PAGE, FORM = f"/v1/pages/{LIST}", f"/v1/pages/{RULE}", "/v1/forms/clean-up"
TAB = {"key": LIST, "label": "Clean up", "page": {"kind": "list", "source": PAGE}}
ROWS, HOURS, LONGER, UNUSED_DAYS = 10, 7, 12, 90
NIGHT, UNUSED, EMPTY = "night", "unused", "empty"
KINDS = {NIGHT: ("On all night", "attention"), UNUSED: ("Unused", "idle"), EMPTY: ("No bulb in it", "idle")}
ROOMS = "attic barn cellar garage garden hall kitchen landing library pantry porch study tower workshop".split()
HOUSES, PEOPLE = ("Town house", "Lake house", "Boat house"), ("Ana Reyes", "Ben Okoro", "Chloe Martin", "Tom Lind")
SHOWS = {"empty": "See it with nothing to clean up", "wrong": "See it with something wrong", "normal": "See it as usual"}
SEARCH = "Search by lamp, person or house"
CHANGED = "This has changed since the page was opened. Open Clean up again."


def _lamp(n: int) -> dict[str, Any]:
    hours = None if n % 31 == 4 else 30 if n % 23 == 6 else 12 if n % 29 == 8 else HOURS
    return {"name": f"{ROOMS[n * 5 % len(ROOMS)]}-{n + 1:04d}", "who": f"{PEOPLE[(n * 3 + n // 7) % len(PEOPLE)]} · {HOUSES[n * 7 % len(HOUSES)]}", "hours": hours,
            "cost": round(0.4 + (n * 37 % 211) ** 2 / 2600, 2), "days": UNUSED_DAYS + 1 + n * 13 % 400, "unused": n % 9 == 2, "empty": n % 41 == 5}


class CleanUp:
    """The made-up lamps, what is being done about them, and which of the three states the page shows (shows)."""

    def __init__(self, count: int = 1200) -> None:
        self.lock = threading.Lock()
        self.shows = "normal"
        self.lamps = {lamp["name"]: lamp for lamp in map(_lamp, range(count))}
        self.marks: dict[tuple[str, str], dict[str, Any]] = {}      # (lamp, kind) -> {state: going|kept, was?}

    # ------------------------------------------------------------ what is on the list

    def things(self) -> list[dict[str, Any]]:
        """Every lamp that costs money for nothing, the highest monthly price first."""
        out = []
        for lamp in self.lamps.values():
            kind = EMPTY if lamp["empty"] else UNUSED if lamp["unused"] else NIGHT
            mark = self.marks.get((lamp["name"], kind), {})
            if kind == NIGHT and lamp["hours"] == HOURS and not mark:
                continue
            cost = 0.0 if kind == EMPTY else lamp["cost"]
            out.append({**lamp, "kind": kind, "cost": cost, "save": round(cost / 2, 2) if kind == UNUSED else cost, "state": mark.get("state", "")})
        return sorted(out, key=lambda r: (-r["cost"], r["name"]))

    @staticmethod
    def says(r: dict[str, Any]) -> dict[str, str]:
        """What would happen to a lamp on the list, and in red what cannot be undone."""
        if r["state"] == "going":
            return {"text": "The hub is changing it. It started today and is done by tomorrow."}
        if r["state"] == "kept":
            return {"text": "Kept on purpose. It is not counted here."}
        if r["kind"] == NIGHT:
            return {"text": f"The hub switches it off after {HOURS} hours. Now it stays on {'forever' if r['hours'] is None else str(r['hours']) + ' hours'}."}
        if r["kind"] == UNUSED:
            return {"text": f"No one switched it for {r['days']} days. It is dimmed to half. Nothing is taken away.", "warn": "A dimmed lamp is slower to come on."}
        return {"text": "The holder is taken away. It costs nothing, it is only in the way.", "warn": "Cannot be undone, and anyone can take the name."}

    def row(self, r: dict[str, Any]) -> dict[str, Any]:
        """One line of the list, with the button that fits its state."""
        label, tone = KINDS[r["kind"]]
        ask = {"action": "clean-lamp", "lamp": r["name"], "clean": r["kind"]}
        action = ({"key": "stop", "label": "Stop", "plan": {**ask, "fields": {"pick": "stop"}}} if r["state"] == "going" else
                  {"key": "show", "label": "Show again", "plan": {**ask, "fields": {"pick": "show"}}} if r["state"] == "kept" else
                  {"key": "plan", "label": "Plan it", "form": f"{FORM}?{urlencode({'lamp': r['name'], 'kind': r['kind']})}", "ask_first": True})
        return {"key": f"{r['kind']}:{r['name']}", "title": r["name"], "line": r["who"], "status": label, "tone": "idle" if r["state"] else tone, "action": action,
                "cells": {"cost": {"text": usd(r["cost"]), "sort": r["cost"]}, "what": self.says(r),
                          **({"save": {"text": usd(r["save"]), "sort": r["save"]}} if r["save"] and not r["state"] else {})}}

    # ------------------------------------------------------------ both pages

    def page(self, key: str, query: dict[str, str]) -> dict[str, Any] | None:
        """One of the tab's two pages, or None. The query may also switch to another state of the page (SHOWS)."""
        if key not in (LIST, RULE):
            return None
        with self.lock:
            if query.get("shows") in SHOWS:
                self.shows = query["shows"]
            elif query.get("again") == "1":
                self.shows = "normal"
            return self.list_page(query) if key == LIST else self.rule_page(query)

    def _doc(self, here: str, title: str, line: str) -> dict[str, Any]:
        other = ("rule", "Rule to keep it clean", RULE_PAGE) if here == PAGE else (LIST, "What can be cleaned up", PAGE)
        return {"contract": "v1", "kind": "list", "title": title, "line": line, "example": True, "rows": [], "search": {"placeholder": SEARCH},
                "noun": {"one": "lamp", "many": "lamps"},
                "views": {"label": "Clean up", "items": [{"key": LIST, "label": "What can be cleaned up", "open": PAGE},
                                                         {"key": "rule", "label": "Rule to keep it clean", "open": RULE_PAGE}]},
                # The first link is for a console that does not know "views".
                "links": [{"key": other[0], "label": other[1], "open": other[2], "in_place": True},
                          *({"key": f"see-{k}", "label": label, "open": f"{here}?shows={k}", "in_place": True} for k, label in SHOWS.items() if k != self.shows)]}

    @staticmethod
    def _long(source: str, title: str, query: dict[str, str], lists: dict[str, tuple[str, list[dict[str, Any]]]], first: str) -> tuple[list[dict[str, Any]], dict[str, Any]]:
        show = query.get("show", "") if query.get("show") in lists else first
        q = " ".join(query.get("q", "").split())[:200]
        words = q.casefold().split()
        found = [r for r in lists[show][1] if all(w in f"{r['name']} {r['who']}".casefold() for w in words)]
        part = cut(found, page_number(query.get("page")), ROWS)
        return part.rows, {"source": source, "title": title, "q": q, "matched": len(found), "total": len(lists[show][1]),
                      "pager": {**part.pager(), "ask": "page"},
                      "pick": {"key": "show", "label": "Show", "as": "chips", "value": show, "choices": [{"value": k, "label": label, "count": len(rows)} for k, (label, rows) in lists.items()]}}

    def list_page(self, query: dict[str, str]) -> dict[str, Any]:
        """What can be cleaned up: the totals, and the list, searched and paged here."""
        doc = self._doc(PAGE, "Clean up", "Lamps you pay for and probably do not need. Nothing goes until you see a plan. What cannot be undone asks for the lamp's name.")
        if self.shows == "empty":
            return {**doc, "kind": "summary", "head": {"check": {"text": "Nothing to clean up", "tone": "ok"}}, "board": [{"panels": [{
                "kind": "note", "key": "none", "card": True, "title": "Nothing to clean up", "button": {"label": "See the rule that keeps it clean", "open": RULE_PAGE, "in_place": True},
                "line": f"No lamp is on all night, none is without a bulb, and none was left alone for {UNUSED_DAYS} days. The hub looks again tonight."}]}]}
        rows = self.things()
        there, going, kept = ([r for r in rows if r["state"] == s] for s in ("", "going", "kept"))
        lists = {"all": ("All", there), **{k: (label, [r for r in there if r["kind"] == k]) for k, (label, _) in KINDS.items()},
                 **({"going": ("Under way", going)} if going else {}), **({"kept": ("Kept on purpose", kept)} if kept else {})}
        part, long = self._long(PAGE, "By monthly price, the highest first", query, lists, "all")
        board: list[dict[str, Any]] = [{"panels": [
            {"kind": "tile", "key": "now", "label": "It costs now", "value": usd(sum(r["cost"] for r in there)), "unit": "a month", "line": f"{many(len(there), 'thing')} in {many(len(self.lamps), 'lamp')}."},
            {"kind": "tile", "key": "save", "label": "Could save up to", "value": usd(sum(r["save"] for r in there)), "unit": "a month", "line": "A made-up estimate, not a bill."},
            {"kind": "tile", "key": "going", "label": "Under way", "value": len(going), "line": "The hub does it by itself, once a day." if going else "Nothing is being changed now."}]}]
        if self.shows == "wrong":
            doc["head"] = {"check": {"text": "The numbers are old", "tone": "broken"}}
            board.insert(0, {"panels": [{"kind": "note", "key": "old", "tone": "broken", "title": "These prices are 4 days old", "button": {
                "label": "Try again", "open": f"{PAGE}?again=1", "in_place": True, "primary": True},
                "line": "The hub has not sent its daily report. A plan still reads the lamp itself first, so it never goes by an old number."}]})
        return {**doc, "board": board, "long": long, "rows": [self.row(r) for r in part], "empty": "Nothing matches this search.",
                "columns": [{"key": "title", "label": "Lamp"}, {"key": "status", "label": "Kind"}, {"key": "cost", "label": "Costs a month", "end": True},
                            {"key": "save", "label": "Saves up to", "end": True}, {"key": "what", "label": "What would happen"}]}

    def rule_page(self, query: dict[str, str]) -> dict[str, Any]:
        """The rule that switches lamps off by itself, and the lamps that do not follow it."""
        doc = self._doc(RULE_PAGE, "Rule to keep it clean", "Each lamp should have a rule in the hub that switches it off by itself. Then the list stays short.")
        board: list[dict[str, Any]] = [{"panels": [
            {"kind": "tile", "key": "hours", "label": "Lamps go off after", "value": HOURS, "unit": "hours", "line": "The rule for every lamp."},
            {"kind": "tile", "key": "unused", "label": "“Unused” means", "value": UNUSED_DAYS, "unit": "days", "line": "Without anyone switching it."}]}]
        if self.shows == "empty":
            return {**doc, "board": board, "empty": "No lamps yet. Make one with New lamp on the tab Lamps. It gets this rule from the start."}
        every = sorted((r for r in self.lamps.values() if not r["empty"]), key=lambda r: r["name"])
        off = [r for r in every if r["hours"] != HOURS]
        lists = {"off": ("Not the same", off), "none": ("No rule", [r for r in off if r["hours"] is None]), "own": ("Other hours", [r for r in off if r["hours"]]),
                 "same": ("The same", [r for r in every if r["hours"] == HOURS])}
        part, long = self._long(RULE_PAGE, "Lamps", query, lists, "off")
        check = {"text": f"{many(len(off), 'lamp')} without this rule", "tone": "attention"} if off else {"text": "Every lamp has it", "tone": "ok"}
        if self.shows == "wrong":
            check = {"text": "The check did not finish", "tone": "broken"}
            board.insert(0, {"panels": [{"kind": "note", "key": "unread", "tone": "broken", "title": "The rules were not all read last night",
                                         "line": f"The hub stopped answering part of the way. {len(every) - 388:,} lamps were checked, 388 show what was known before. Nothing was changed.",
                                         "button": {"label": "Check again", "open": f"{RULE_PAGE}?again=1", "in_place": True, "primary": True}}]})
        return {**doc, "head": {"check": check}, "board": board, "long": long, "rows": [self.rule_row(r) for r in part],
                "empty": "Nothing matches this search." if long["q"] else "Every lamp has this rule.",
                "columns": [{"key": "title", "label": "Lamp"}, {"key": "status", "label": "Its rule now"}, {"key": "what", "label": "What that means"}]}

    @staticmethod
    def rule_row(r: dict[str, Any]) -> dict[str, Any]:
        """One lamp and its rule now, with a button when it is another one."""
        h = r["hours"]
        same, now = h == HOURS, "No rule" if h is None else "The same rule" if h == HOURS else f"Off after {h} hours"
        means = "Nothing to do." if same else "It stays on, and costs money, until somebody switches it off." if h is None else f"It stays on {h - HOURS} hours longer than your other lamps."
        return {"key": r["name"], "title": r["name"], "line": r["who"], "status": now, "tone": "ok" if same else "attention" if h is None else "idle", "cells": {"what": means},
                **({} if same else {"action": {"key": "rule", "label": "Plan it", "plan": {"action": "clean-lamp", "lamp": r["name"], "clean": "rule", "fields": {"pick": "default"}}}})}

    # ------------------------------------------------------------ step 1, the plan and the yes

    def choices(self, r: dict[str, Any]) -> list[dict[str, Any]]:
        """The answers for a row, the suggested one first."""
        keep = {"value": "keep", "label": "Keep it on purpose", "line": "It stays as it is and leaves this list."}
        if r["kind"] == NIGHT:
            more = {"value": "longer", "label": f"Off after {LONGER} hours", "line": "More light in winter. It saves less."}
            found = [{"value": "default", "label": f"Off after {HOURS} hours", "line": "The same as your rule for every lamp."}, *([] if r["hours"] == LONGER else [more])]
        elif r["kind"] == UNUSED:
            found = [{"value": "dim", "label": "Dim it to half", "line": f"Saves up to {usd(r['save'])} a month. Nothing is taken away."},
                     {"value": "remove", "label": "Take the lamp away", "line": f"Saves up to {usd(r['cost'])} a month. It cannot be brought back."}, keep]
        else:
            found = [{"value": "remove", "label": "Take the holder away", "line": "It has no bulb. Its name becomes free for anyone."}, keep]
        return [{**found[0], "suggested": True}, *found[1:]]

    def one(self, lamp: Any, kind: Any) -> dict[str, Any] | None:
        """The lamp on the list with this name and kind, or None when it is not there (any more)."""
        return next((r for r in self.things() if r["name"] == lamp and r["kind"] == kind), None)

    def form(self, query: dict[str, str]) -> dict[str, Any] | None:
        """The question with cards for one lamp, or None when it is not on the list or is being changed already."""
        with self.lock:
            r = self.one(query.get("lamp"), query.get("kind"))
        if r is None or r["state"]:
            return None
        found = self.choices(r)
        costs = f"costs {usd(r['cost'])} a month" if r["cost"] else "costs nothing"
        return {"contract": "v1", "kind": "form", "title": f"Clean up {r['name']}", "line": f"{KINDS[r['kind']][0]}: {costs}. Nothing changes yet. Next you see the plan.",
                "fields": [{"key": "pick", "label": "What should happen", "kind": "choice", "drawn": "cards", "required": True, "default": found[0]["value"], "choices": found}],
                "submit": {"label": "See the plan", "plan": {"action": "clean-lamp", "lamp": r["name"], "clean": r["kind"]}}}

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """(status, answer) to what was picked: the plan in words. Changes nothing."""
        name, kind, fields = body.get("lamp"), body.get("clean"), body.get("fields")
        pick = fields.get("pick") if isinstance(fields, dict) else None
        with self.lock:
            made = self._words(name, kind, pick)
        if made is None:
            return 422, {"status": "refused", "message": CHANGED}
        title, will, wont, undo, label, typed = made
        summary = ["What will happen", *(f"- {x}" for x in will), "", "What will not change", *(f"- {x}" for x in wont), *(["", "To undo", f"- {undo}"] if undo else [])]
        back = {"back": {"label": "Back", "form": f"{FORM}?{urlencode({'lamp': name, 'kind': kind})}", "fields": {"pick": pick}}} if kind != "rule" and pick not in ("stop", "show") else {}
        return 200, {"status": "planned", "plan": {"action": "clean-lamp", "lamp": name, "clean": kind, "pick": pick}, "title": title, "summary": summary,
                     "confirm_label": label, "confirm_name": name if typed else None, **back}

    def _words(self, name: Any, kind: Any, pick: Any) -> tuple[str, list[str], list[str], str, str, bool] | None:
        """(title, what will happen, what will not change, how to undo, the button, whether the name is typed); None: not possible (any more)."""
        others = "Your other lamps."
        if kind == "rule":
            lamp = self.lamps.get(name) if isinstance(name, str) else None
            if pick != "default" or lamp is None or lamp["hours"] == HOURS:
                return None
            return f"Give {name} the rule for every lamp?", [f"The hub switches it off after {HOURS} hours."], [others], "Press Stop under Under way.", "Save the rule", False
        r = self.one(name, kind)
        if r is None:
            return None
        if pick == "stop":
            return (f"Stop it for {name}?", ["The lamp is as it was before."], [others], "Plan it again.", "Stop", False) if r["state"] == "going" else None
        if pick == "show":
            return (f"Show {name} again?", ["It is back on the list."], ["The lamp stays as it is."], "Keep it on purpose again.", "Show again", False) if r["state"] == "kept" else None
        if r["state"] or pick not in [c["value"] for c in self.choices(r)]:
            return None
        saves = [f"It could save up to {usd(r['save'])} a month."] if r["save"] else []
        if pick == "keep":
            return f"Keep {name} on purpose?", ["It leaves this list."], ["It stays as it is, and costs the same."], "Press Show again under Kept on purpose.", "Keep it", False
        if pick == "remove":
            return f"Take {name} away?", ["The lamp is gone from every list.", "This cannot be undone, and its name becomes free for anyone."], [others], "", "Take it away", True
        if pick == "dim":
            return f"Dim {name} to half?", ["The hub dims it tonight.", *saves], ["Nothing is taken away."], "Press Stop under Under way.", "Dim it", False
        return f"Switch {name} off by itself?", [f"The hub switches it off after {HOURS if pick == 'default' else LONGER} hours.", *saves], [others], "Press Stop under Under way.", "Save the rule", False

    def apply(self, p: dict[str, Any], confirm: Any) -> tuple[int, dict[str, Any]]:
        """Makes the change in memory, when it is still possible; what cannot be undone needs the lamp's name typed."""
        name, kind, pick = p.get("lamp"), p.get("clean"), p.get("pick")
        with self.lock:
            made = self._words(name, kind, pick)
            if made is None or not isinstance(name, str):
                return 409, {"message": CHANGED}
            if made[5] and confirm != name:
                return 422, {"message": "Type the lamp's name to confirm.", "problems": {"confirm": "type the name"}}
            if self.shows == "wrong":
                return 409, {"message": "The hub refused the change. Nothing was changed."}
            lamp, kind = self.lamps[name], NIGHT if kind == "rule" else str(kind)
            if pick == "remove":
                del self.lamps[name]
                return 200, {"status": "done", "message": f"{name} is gone."}
            if pick == "keep":
                self.marks[name, kind] = {"state": "kept"}
                return 200, {"status": "done", "message": f"{name} is kept. It is under Kept on purpose."}
            if pick in ("stop", "show"):
                mark = self.marks.pop((name, kind))
                if "was" in mark:
                    lamp["hours"] = mark["was"]
                return 200, {"status": "done", "message": f"{name} is on the list again." if pick == "show" else f"{name} is as it was before."}
            self.marks[name, kind] = {"state": "going", **({"was": lamp["hours"]} if kind == NIGHT else {})}
            if kind == NIGHT:
                lamp["hours"] = LONGER if pick == "longer" else HOURS
            return 200, {"status": "done", "message": "The hub does it tonight. Until then you can still stop it, under Under way."}
