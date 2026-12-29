"""The sample tool's made-up motors: a list whose rows can be picked, started or stopped with one plan (contract section 4,
"Several at once"). Its answers have the shape a real tool's have. In memory; nothing here reaches a cloud.

The motor well-2 refuses its first stop on purpose, so that a change with one that failed can be seen.
"""

from __future__ import annotations

import secrets
import threading
import time
from typing import Any

from .amounts import many, usd

TAB = {"key": "motors", "label": "Motors", "page": {"kind": "list", "source": "/v1/pages/motors"}}
MOST = 50        # in one plan
MOST_NAMES = 200
TAKES = 4.0      # seconds a change is under way
KEPT = 50        # plans remembered
WORDS = {"start": ("Start", "Starting", "Started", "off", "on"), "stop": ("Stop", "Stopping", "Stopped", "on", "off")}
SAID = {"on": "running", "off": "stopped"}
STAYS = "The motors and their fittings stay. What is only in their memory is lost."


class Motors:
    """The motors, the plans that were made and what was applied, so that a plan sent twice changes nothing twice."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        first = (("well-1", "on", "Town house", "Garden", 22.17, ""), ("well-2", "on", "Town house", "Garden", 22.17, "stuck"),
                 ("well-3", "on", "Town house", "Garden", 11.08, "keep"), ("main-feed", "on", "Town house", "Kitchen", 51.16, "prod"),
                 ("pond-1", "on", "Town house", "Pond", 44.34, ""), ("cellar-drain", "off", "Town house", "Cellar", 11.08, ""),
                 ("fire-line", "on", "Town house", "Cellar", 5.54, "lock"), ("test-rig", "off", "Lake house", "Workshop", 51.16, ""),
                 ("jetty-1", "on", "Lake house", "Jetty", 11.08, ""), ("", "on", "Town house", "", 5.54, ""))
        beds = tuple((f"bed-{n:03d}", "off" if n % 3 else "on", "Lake house" if n % 4 == 0 else "Town house", "Garden", 5.54, "")
                     for n in range(1, 303))
        self.motors: dict[str, dict[str, Any]] = {
            f"p-{1001 + n}": {"name": name, "state": state, "house": house, "for": use, "cost": cost, "mark": mark, "way": None}
            for n, (name, state, house, use, cost, mark) in enumerate(first + beds)}
        self.plans: dict[str, dict[str, Any]] = {}      # by the plan's seal
        self.sent: dict[str, dict[str, Any]] = {}       # what was applied: when it is over, and its answer

    def state(self, k: str) -> str:
        """"on", "off", or the word for where it is on its way to."""
        p = self.motors[k]
        if p["way"] and time.monotonic() >= p["way"][2]:
            p["state"], p["way"] = p["way"][1], None
        return p["way"][0] if p["way"] else p["state"]

    def _row(self, k: str) -> dict[str, Any]:
        p, state = self.motors[k], self.state(k)
        word = SAID.get(state, state).capitalize()
        verb = "stop" if state == "on" else "start"
        tags = {"keep": "Tagged Keep", "prod": "Production"}.get(p["mark"])
        return {"key": k, "title": p["name"] or k, "open": f"/v1/pages/motors/{k}", "status": word, "tone": "ok" if state == "on" else "idle",
                "busy": state not in SAID, **({"line": tags} if tags else {}),
                "cells": {"house": p["house"], "for": p["for"], "cost": {"text": usd(p["cost"]), "sort": p["cost"]}},
                "facets": {"state": word, "house": p["house"]},
                "pick": {"id": k, "name": p["name"]} if p["name"] else {"id": k, "not": "Give it a name to pick it here."},
                "actions": [{"key": verb, "label": WORDS[verb][0], "plan": {"action": f"motor-{verb}", "motor": k}}]}

    def page(self, key: str) -> dict[str, Any] | None:
        """The list, or the card of one motor. None: there is no such page."""
        with self.lock:
            if key == "motors":
                return {"contract": "v1", "kind": "list", "title": "Motors", "rows_as": "page", "line": "Every motor of two made-up houses.",
                        "empty": "No motors yet. New ones show up here.", "search": {"placeholder": "Search by name, house or use"},
                        "noun": {"one": "motor", "many": "motors"},
                        "filters": [{"key": "state", "label": "State", "values": ["Running", "Stopped"], "as": "chips"},
                                    {"key": "house", "label": "House"}],
                        "columns": [{"key": "title", "label": "Name"}, {"key": "status", "label": "State"}, {"key": "house", "label": "House"},
                                    {"key": "for", "label": "For"}, {"key": "cost", "label": "A month", "end": True, "mono": True}],
                        "several": {"by": "house", "most": MOST_NAMES, "actions": [
                            {"key": v, "label": w[0], "doing": w[1], "did": w[2], "plan": {"action": f"motor-{v}"}} for v, w in WORDS.items()]},
                        "rows": [self._row(k) for k in self.motors]}
            k = key.removeprefix("motors/")
            if k == key or k not in self.motors:
                return None
            p, row = self.motors[k], self._row(k)
            return {"contract": "v1", "kind": "detail", "title": row["title"], "status": row["status"], "tone": row["tone"], "busy": row["busy"],
                    "details": k, "facts": [{"label": "House", "value": p["house"]}, {"label": "For", "value": p["for"] or "Not said"},
                                            {"label": "A month", "value": usd(p["cost"])}], "history": [], "actions": []}

    def _why_not(self, verb: str, k: str) -> str | None:
        state, mark = self.state(k), self.motors[k]["mark"]
        if state != WORDS[verb][3]:
            return f"is {SAID.get(state, state.lower())} already"
        anyway = f"To {verb} it anyway, open it and do it there."
        if mark == "keep":
            return f"is tagged Keep. {anyway}"
        if mark == "prod":
            return f"is production. {anyway}"
        return "is locked against stopping." if mark == "lock" and verb == "stop" else None

    def _seal(self, verb: str, ids: list[str], notes: list[str]) -> dict[str, Any]:
        plan = {"action": f"motor-{verb}", "motors": ids, "notes": notes, "seal": secrets.token_hex(8)}
        self.plans[plan["seal"]] = plan
        while len(self.plans) > KEPT:
            gone = next(iter(self.plans))
            del self.plans[gone]
            self.sent.pop(gone, None)
        return plan

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What starting or stopping does, for one motor or for several of one house; what is left out is named with the reason."""
        verb = str(body.get("action")).removeprefix("motor-")
        if verb not in WORDS:
            return 422, {"message": "Unknown change."}
        label, _, _, _, end = WORDS[verb]
        with self.lock:
            if "several" not in body:       # one motor from its own row or page
                k = body.get("motor")
                if not isinstance(k, str) or k not in self.motors:
                    return 404, {"message": "No such motor."}
                if self.state(k) != WORDS[verb][3]:
                    return 200, {"status": "nothing to do"}
                name = self.motors[k]["name"] or k
                return 200, {"status": "planned", "plan": self._seal(verb, [k], []), "summary": f"{label} {name}", "confirm_name": None,
                             "title": f"{label} {name}?", "confirm_label": f"{label} {name}"}
            asked = body["several"]
            names = asked.get("names") if isinstance(asked, dict) else None
            if not isinstance(names, list) or not names or len(names) > MOST_NAMES or not all(isinstance(n, str) and n for n in names):
                return 422, {"message": "Pick some motors first.", "problems": {"names": f"a list of 1 to {MOST_NAMES} names"}}
            found = [k for k, p in self.motors.items() if p["name"] in names]
            if len(found) < len(set(names)):
                return 409, {"message": "One of these motors is gone. Nothing changed."}
            if len({self.motors[k]["house"] for k in found}) > 1:
                return 422, {"message": "These motors are in several houses. One plan covers one house."}
            left, go = [], []
            for k in found:
                why = self._why_not(verb, k) or (f"is over the {MOST} of one plan. Plan again after this one." if len(go) >= MOST else None)
                p = self.motors[k]
                if why:
                    left.append({"id": k, "name": p["name"], "why": why})
                else:
                    go.append({"id": k, "name": p["name"], "region": p["house"], "state": SAID[p["state"]], "to": SAID[end], "per_month": p["cost"]})
            if not go:
                return 200, {"status": "nothing to do", "servers": [], "left_out": left}
            total, kind = sum(g["per_month"] for g in go), "saves" if verb == "stop" else "costs"
            notes = [f"Together this {kind} about {usd(total)} a month if they stay {end}. Their fittings cost the same either way.",
                     *([STAYS] if verb == "stop" else [])]
            asks = f"{label} {many(len(go), 'motor')}"
            return 200, {"status": "planned", "plan": self._seal(verb, [g["id"] for g in go], notes), "summary": [f"{label} {g['name']}" for g in go],
                         "notes": notes, "servers": go, "left_out": left, "money": {"kind": kind, "per_month": total, "unknown": 0},
                         "confirm_name": None, "title": f"{asks}?", "confirm_label": asks}

    def apply(self, sent: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """A plan is applied once. Sent again it is only answered: under way, or how it went."""
        with self.lock:
            seal = sent.get("seal")
            plan = self.plans.get(seal) if isinstance(seal, str) else None
            if plan is None or plan != sent:
                return 422, {"message": "Not a plan this tool made."}
            verb = plan["action"].removeprefix("motor-")
            _, doing, did, start, end = WORDS[verb]
            under_way = {"status": "accepted", "message": f"Under way: {doing.lower()} {many(len(plan['motors']), 'motor')}. No need to press again."}
            if seal in self.sent:
                job = self.sent[seal]
                return 200, job["answer"] if time.monotonic() >= job["over"] else under_way
            calls, found, bad, over = [], {}, [], time.monotonic() + TAKES
            for k in plan["motors"]:
                p = self.motors[k]
                if self.state(k) != start:      # changed since the plan
                    bad.append(k)
                    continue
                if verb == "stop" and p["mark"] == "stuck":
                    p["mark"] = ""
                    bad.append(k)
                    calls.append({"operation": "StopMotor", "ok": False, "error": "IncorrectMotorState", "instance": k})
                    continue
                p["way"] = (doing, end, over)
                found[k] = SAID[end]
                calls.append({"operation": f"{verb.capitalize()}Motor", "ok": True, "instance": k})
            names = ", ".join(self.motors[k]["name"] or k for k in bad)
            answer: dict[str, Any] = {
                "status": "done" if not bad else "differs" if found else "failed", "result": {"calls": calls, "found": found},
                "message": f"{did} {len(found)} of {many(len(plan['motors']), 'motor')}." + (f" Did not work: {names}." if bad else "")}
            if found and len(plan["motors"]) > 1:
                answer["undo_plan"] = self._seal("start" if verb == "stop" else "stop", list(found), ["Undo: only the motors that the plan before changed."])
            self.sent[seal] = {"over": over if found else 0.0, "answer": answer}
            return 200, under_way if found else answer
