"""The sample's made-up tool with a settings page it sends itself (contract section 5, "A settings page the tool sends"): switches,
a list the tool searches and pages, and a store that is off. ?example=empty and ?example=wrong show the other two states.
Everything is kept in memory and gone with the console."""

from __future__ import annotations

import threading
from typing import Any
from urllib.parse import quote

from .paging import cut, page_number

ROWS = 25
STORE = "example-readings-kept"
SWITCHES = {
    "real_use": ("Ask the meter for the real use once a day", "On. $0.01 each time. Without it, the use is worked out from the bulbs.",
                 "Off. The use is worked out from the bulbs. Asking the meter costs $0.01 each time."),
    "try_scene": ("Try a scene", "On the page of a lamp. On. Each try shows what it does first.", "On the page of a lamp. Off until you switch it on."),
}
ROOMS = ("Attic", "Boot room", "Cellar", "Den", "Entry", "Garage", "Hall", "Larder", "Nursery", "Porch", "Study", "Workshop")
WRONG = "Lamps reads and changes nothing now"


class SettingsPage:
    """actions: what plan() and apply() here answer for; every other change is the lamps' own."""

    actions = ("page-line", "page-switch", "page-name", "page-forget", "page-store")

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.line = 20
        self.on = {"real_use": True, "try_scene": False}
        self.store = False
        self.names = {f"{room.lower().replace(' ', '-')}-{n}": room for n in range(1, 6) for room in ROOMS}

    # ---------------------------------------------------------------- the page

    def page(self, query: dict[str, str]) -> dict[str, Any]:
        """The whole settings page in one of its three states."""
        state = {"empty": "off", "wrong": "wrong"}.get(query.get("example", ""), "on")
        doc: dict[str, Any] = {
            "kind": "settings", "state": state, "title": "Lamps settings", "line": "Which house it reads, and what may cost money.",
            "pill": {"on": {"text": "Connected", "tone": "ok"}, "off": {"text": "Not connected", "tone": "idle"},
                     "wrong": {"text": "Wrong house", "tone": "broken"}}[state],
            "titles": {"connection": "House connection", "settings": "Money", "apps": "Named lamps", "stored": "Stored readings"},
            "empty": None, "wrong": None, "connection": [], "settings": [], "apps": None, "stored": None,
            "not_yet": "Changing which house it reads from here is not there yet."}
        if state == "off":
            return {**doc, "empty": {"title": "Lamps is not turned on yet", "line": "Turn it on to see your lamps here."}}
        stop = {"not_now": WRONG} if state == "wrong" else {}
        if stop:
            doc["wrong"] = {"title": WRONG, "line": "The key on this computer is for another house. Your lamps stay as they are.",
                            "button": {"label": "Check again", "source": "/v1/settings/page?fresh=1"}}
        doc["connection"] = [{"label": "House", "value": "ending 6666"}, {"label": "Floors it reads", "value": "ground, first"}]
        doc["settings"] = [
            {"key": "line", "label": f"Your monthly line: ${self.line}.00", "line": "Lamps warns above it. It stops nothing.",
             "fixed": False, "why": stop.get("not_now", ""), "button": {"label": "Change", "form": "/v1/forms/page-line", **stop}},
            *({"key": k, "label": label, "value": self.on[k], "line": yes if self.on[k] else no, "fixed": False,
               "why": stop.get("not_now", ""),
               "button": {"label": "Switch off" if self.on[k] else "Switch on",
                          "plan": {"action": "page-switch", "fields": {"key": k, "on": not self.on[k]}}, **stop}}
              for k, (label, yes, no) in SWITCHES.items())]
        doc["apps"] = self.list(query, stop)
        doc["stored"] = {"rows": [], "empty": {"title": "It could not be read, so it may be on", "line": WRONG + "."}} if stop else {
            "rows": [{"key": "store", "title": "On" if self.store else "Off", "on": self.store, "tone": "ok" if self.store else "idle",
                      "line": f"Every reading is kept in {STORE}." if self.store else "Leave it off unless you need it.",
                      "button": {"label": "Switch off" if self.store else "Switch on",
                                 "plan": {"action": "page-store", "fields": {"on": not self.store}}}}], "empty": None}
        return doc

    def list(self, query: dict[str, str], stop: dict[str, str]) -> dict[str, Any]:
        """The named lamps, searched and cut into pages here. stop: why nothing can be changed now, or empty."""
        out: dict[str, Any] = {"line": "Give a lamp a name, and its use shows apart.", "q": "", "page": 1, "pages": 1, "page_size": ROWS,
                               "rows": [], "matched": 0, "total": 0, "note": None, "empty": None,
                               "button": {"label": "Name a lamp", "form": "/v1/forms/page-name", **stop}}
        if stop:
            return {**out, "empty": {"title": "The named lamps could not be read", "line": WRONG + "."}}
        q = query.get("q", "")
        fit = [(k, room) for k, room in sorted(self.names.items()) if all(w in f"{k} {room}".lower() for w in q.lower().split())]
        part = cut(fit, page_number(query.get("page")), ROWS)
        empty = None if fit else {"title": "No lamp fits this search", "line": "Clear the search to see every lamp."} if self.names else {
            "title": "No lamp has a name yet", "line": "Name one, and its use shows apart."}
        return {**out, "q": q, "page": part.page, "pages": part.pages, "matched": len(fit), "total": len(self.names), "empty": empty,
                "rows": [{"key": k, "title": k, "line": room, "open": f"/v1/pages/named/{quote(k)}"} for k, room in part.rows]}

    def card(self, name: str) -> dict[str, Any] | None:
        """The card of one named lamp, or None."""
        room = self.names.get(name)
        return room and {"contract": "v1", "kind": "detail", "title": name, "status": "Close to its limit", "tone": "attention",
                         "facts": [{"label": "Room", "value": room},
                                   {"label": "Hours in the busiest day", "value": "19 of 24", "meter": {"value": 19, "of": 24, "tone": "attention"}}],
                         "actions": [{"key": "forget", "label": "Delete", "confirm_name": name, "warn": True,
                                      "plan": {"action": "page-forget", "fields": {"name": name}}}]}

    # ---------------------------------------------------------------- the changes: a plan first, each time

    def form(self, key: str) -> dict[str, Any] | None:
        """One of the two forms, or None."""
        return {"page-line": {"contract": "v1", "kind": "form", "title": "Your monthly line",
                              "fields": [{"key": "dollars", "label": "Warn me above, in dollars a month", "kind": "number", "required": True,
                                          "default": self.line, "min": 1, "help": "It only warns. It switches nothing off."}],
                              "submit": {"label": "Continue", "plan": {"action": "page-line"}}},
                "page-name": {"contract": "v1", "kind": "form", "title": "Name a lamp",
                              "fields": [{"key": "name", "label": "Name", "kind": "text", "required": True, "placeholder": "attic-6"},
                                         {"key": "room", "label": "Room", "kind": "choice", "required": True,
                                          "choices": [{"value": r, "label": r} for r in ROOMS]}],
                              "submit": {"label": "Continue", "plan": {"action": "page-name"}}}}.get(key)

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What a change would do, or what is wrong with it by field. The answers are cleaned in place, so the plan holds them clean."""
        action, sent = body.get("action"), body.get("fields")
        f: dict[str, Any] = sent if isinstance(sent, dict) else {}

        def planned(title: str, label: str, steps: list[str], notes: list[str], confirm: str | None = None) -> tuple[int, dict[str, Any]]:
            return 200, {"status": "planned", "title": title, "confirm_label": label, "summary": steps, "notes": notes,
                         "confirm_name": confirm, "plan": {"action": action, "fields": f}}
        made_up = "Made up: it is gone when the sample stops."
        if action == "page-line":
            text = str(f.get("dollars", "")).strip()
            if not text.isascii() or not text.isdigit() or not 0 < int(text[:7]) < 100_000:
                return 422, {"message": "Check the amount.", "problems": {"dollars": "whole dollars, from 1"}}
            f["dollars"] = int(text)
            return planned("Change your monthly line?", "Save", [f"Lamps warns above ${f['dollars']}.00 a month."],
                           ["It only warns.", made_up])
        if action == "page-switch" and str(f.get("key")) in SWITCHES and isinstance(f.get("on"), bool):
            if self.on[f["key"]] == f["on"]:
                return 200, {"status": "nothing to do"}
            word = "on" if f["on"] else "off"
            return planned(f"Switch {word} “{SWITCHES[f['key']][0]}”?", f"Switch {word}", [f"{SWITCHES[f['key']][0]} is switched {word}."],
                           ["Nothing else changes.", made_up])
        if action == "page-store" and isinstance(f.get("on"), bool):
            if f["on"]:
                return planned("Store every reading?", "Switch on", [f"Every reading is kept in {STORE}."], [made_up], STORE)
            return planned("Stop storing readings?", "Switch off", ["Nothing new is kept."], [made_up])
        if action == "page-name":
            name = str(f.get("name", "")).strip().lower()
            if not 0 < len(name) <= 40 or not name.isascii() or not name.replace("-", "").isalnum():
                return 422, {"message": "Check the name.", "problems": {"name": "letters, digits and - only"}}
            if name in self.names:
                return 422, {"message": "Check the name.", "problems": {"name": "there is one with this name already"}}
            if f.get("room") not in ROOMS:
                return 422, {"message": "Check the room.", "problems": {"room": "one of the list"}}
            f["name"] = name
            return planned(f"Name a lamp {name}?", "Make the name", [f"The lamp in the {f['room'].lower()} is called {name}."], [made_up])
        if action == "page-forget" and str(f.get("name")) in self.names:
            return planned(f"Delete the name {f['name']}?", "Delete it", ["The lamp stays. Its use no longer shows apart."], [made_up], f["name"])
        return 404, {"message": "That is not there any more."}

    def apply(self, plan: dict[str, Any], confirm: Any) -> tuple[int, dict[str, Any]]:
        """Carries out a plan. confirm: the name somebody typed, where the plan asks for one."""
        status, now = self.plan(plan)  # checked again: someone may have been first
        if status != 200:
            return 409, {"message": "This changed after it was opened. Nothing was saved; look at it again."}
        if now["status"] != "planned":
            return 200, now
        if now["confirm_name"] and confirm != now["confirm_name"]:
            return 422, {"message": "Type the name to confirm.", "problems": {"confirm": "type the name"}}
        action, f = plan["action"], now["plan"]["fields"]
        with self.lock:
            if action == "page-line":
                self.line, said = f["dollars"], f"your monthly line is ${f['dollars']}.00"
            elif action == "page-switch":
                self.on[f["key"]], said = f["on"], f"“{SWITCHES[f['key']][0]}” is {'on' if f['on'] else 'off'}"
            elif action == "page-store":
                self.store, said = f["on"], f"storing readings is {'on' if f['on'] else 'off'}"
            elif action == "page-name":
                self.names[f["name"]], said = f["room"], f"{f['name']} has its name"
            else:
                self.names.pop(f["name"], None)
                said = f"{f['name']} is gone"
        return 200, {"status": "done", "message": f"Saved, read back: {said}."}
