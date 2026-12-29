"""The sample tool's on and off times (contract section 4, "On and off times"): a made-up tab, Lamp times, kept in memory.

The tab's own list (two timers) has the link `times`, so the console draws the page of times on the tab itself. Two more links
show that page without any times and with something wrong. Nothing here is checked at a time of day or switches a lamp.

Several lamps at once ("Several at once, with a form"): the ticks go to a form and then to one plan, with one Undo. The lamp attic-06 does not
answer the first time on purpose, so that a change with one that failed can be seen.
"""

from __future__ import annotations

import re
import threading
from typing import Any
from urllib.parse import quote

from .amounts import many, usd

DAYS = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
NAMES = {"mon": "Mon", "tue": "Tue", "wed": "Wed", "thu": "Thu", "fri": "Fri", "sat": "Sat", "sun": "Sun"}
NIGHTS = {"days": list(DAYS[:5]), "on": "08:00", "off": "18:00", "time_zone": "UTC"}
PLACES = ("porch", "gate", "path", "garden", "garage", "attic", "cellar", "landing", "stairs", "study", "kitchen", "hall")
CLOCK = re.compile(r"([01]\d|2[0-3]):[0-5]\d")
ACTIONS = ("times-set", "times-yes", "times-several")
MOST, IN_ONE = 200, 50     # ticked at once, and changed by one plan
KEPT = 50                  # plans remembered
NO_TIMER = "It has no timer, so it cannot have times."
LEFT = {"hall-01": "in use day and night. To do it anyway, press Set times beside it", "attic-03": "in use day and night. To do it anyway, press Set times beside it",
        "attic-05": "tagged Keep. To do it anyway, press Set times beside it"}
BY_ITSELF = "Runs until somebody stops it"
WAITS = "Waits for an admin's yes"
A_MONTH = 4.0   # what one of these made-up lamps costs when it is always on
LINE = "A lamp that is off at night and on weekends costs about a third. Made up: no lamp is switched by these times."


def words(t: dict[str, Any]) -> str:
    """On and off times in one line."""
    days = "Monday to Friday" if t["days"] == NIGHTS["days"] else "Every day" if len(t["days"]) == 7 else ", ".join(NAMES[d] for d in t["days"])
    on = f", on {t['on']}" if t["on"] != "none" else ""
    return f"{days}{on}, off {t['off']} ({t['time_zone']})"


def saves(t: dict[str, Any]) -> float | None:
    """About how much a month; None where people decide how long it is on, or it stays on past midnight."""
    if t["on"] == "none" or t["on"] >= t["off"]:
        return None
    hours = [int(x[:2]) + int(x[3:]) / 60 for x in (t["on"], t["off"])]
    return round(A_MONTH * (1 - len(t["days"]) * (hours[1] - hours[0]) / 168), 2)


def asked(fields: Any) -> tuple[dict[str, Any] | None, dict[str, str]]:
    """The form's answers as times (None for never), and what is wrong by field."""
    if not isinstance(fields, dict) or fields.get("times") not in ("nights", "own", "never"):
        return None, {"times": "Pick one of the three."}
    zone = fields.get("time_zone") or "UTC"
    if fields["times"] == "never":
        return None, {}
    if zone not in ("UTC", "Europe/Berlin", "America/New_York"):
        return None, {"time_zone": "Pick a time zone from the list."}
    if fields["times"] == "nights":
        return {**NIGHTS, "time_zone": zone}, {}
    sent = fields.get("days") if isinstance(fields.get("days"), list) else []
    days, on, off = [d for d in DAYS if d in sent], fields.get("on"), fields.get("off")
    wrong = {} if days else {"days": "Pick at least one day."}
    if on != "none" and not (isinstance(on, str) and CLOCK.fullmatch(on)):
        wrong["on"] = "Pick a time to start."
    if not (isinstance(off, str) and CLOCK.fullmatch(off)):
        wrong["off"] = "Pick a time to stop."
    elif on == off:
        wrong["off"] = "The on and off time are the same. Change one of them."
    return {"days": days, "on": on, "off": off, "time_zone": zone}, wrong


class LampTimes:
    """The lamps with their times, which of them wait for a yes, and the plans for several that can still be used."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        # More than the 200 rows a list draws at first, so its button for more can be tried.
        names = [f"{p}-{n:02d}" for n in range(1, 21) for p in PLACES]
        self.times: dict[str, dict[str, Any] | None] = {k: dict(NIGHTS) if n % 5 == 1 else None for n, k in enumerate(names)}
        self.times["cellar-01"] = {"days": list(DAYS[:4]), "on": "09:00", "off": "17:00", "time_zone": "Europe/Berlin"}
        self.waits = {"cellar-01"}
        self.stuck = {"attic-06"}
        self.made: list[dict[str, Any]] = []    # plans for several, each good once

    def page(self, key: str, query: dict[str, str]) -> dict[str, Any] | None:
        """The tab Timers or the page of times. None: another page's key."""
        if key == "timers":
            return {"contract": "v1", "kind": "list", "title": "Timers", "line": "The timers of the made-up house.", "empty": "No timers.",
                    "rows": [{"key": "dusk", "title": "Dusk", "status": "Daily at 21:00", "tone": "ok"},
                             {"key": "dawn", "title": "Dawn", "status": "Daily at 06:00", "tone": "idle"}],
                    "links": [{"key": "times", "label": "Set on and off times", "open": "/v1/pages/timers/times"},
                              {"key": "see-empty", "label": "See it with no times", "open": "/v1/pages/timers/times?example=empty"},
                              {"key": "see-wrong", "label": "See it with something wrong", "open": "/v1/pages/timers/times?example=wrong"}]}
        return self.times_page(query.get("example", "")) if key == "timers/times" else None

    def times_page(self, example: str) -> dict[str, Any]:
        """Every lamp with its times; example: empty or wrong for the other two states."""
        with self.lock:
            times = {k: None if example == "empty" else t for k, t in self.times.items()}
            waits = set() if example == "empty" else set(self.waits)
        timed = [k for k, t in times.items() if t]
        wrong = example == "wrong"
        board: list[dict[str, Any]] = []
        if wrong:
            board = [{"panels": [{"kind": "note", "key": "stopped", "title": "Checking on and off times has stopped", "tone": "broken",
                                  "line": "They were last checked at 09:05 UTC. No lamp is switched until it can check again."}]},
                     {"panels": [{"kind": "figures", "key": "still-on", "title": "Still on after its off time", "rows": [
                         {"label": "gate-01", "figure": "On", "tone": "attention", "line": "Its off time passed while no one could check. It is not switched off later by itself."}]}]}]
        if timed:
            total = sum(saves(t) or 0 for k, t in times.items() if t and k not in waits)
            board.append({"panels": [
                {"kind": "stat", "key": "with", "label": "With times", "value": str(len(timed)), "line": f"of {len(times)} lamps. {len(times) - len(timed)} without times."},
                {"kind": "stat", "key": "saves", "label": "Saves about", "value": usd(total), "line": "a month. An estimate, not a bill."},
                {"kind": "stat", "key": "checked", "label": "Last checked", "value": "09:05 UTC" if wrong else "19:40 UTC",
                 "line": "Should be every 5 minutes." if wrong else "Every 5 minutes.", **({"tone": "broken"} if wrong else {})}]})
        else:
            board.append({"panels": [{"kind": "note", "key": "none", "title": "No lamp has times yet",
                                      "line": "Pick a lamp below and press Set times. \"Off every night and weekend\" saves about two thirds of what a lamp costs."}]})
        check = ({"text": "Checking has stopped", "tone": "broken"} if wrong else
                 {"text": f"{len(waits)} wait{'s' if len(waits) == 1 else ''} for a yes", "tone": "attention"} if waits else None)
        return {"contract": "v1", "kind": "list", "title": "On and off times", "line": LINE, "empty": "No lamps.", "board": board,
                **({"head": {"check": check}} if check else {}),
                "search": {"placeholder": "Search by name"}, "noun": {"one": "lamp", "many": "lamps"},
                "several_form": {"key": "set-times-several", "label": "Set times", "most": MOST, "hint": "Tick lamps to change several at once.",
                                 "form": "/v1/forms/lamp-times-several"},
                "columns": [{"key": "title", "label": "Lamp"}, {"key": "times", "label": "On and off times"}, {"key": "status", "label": "Next"}],
                "filters": [{"key": "times", "label": "Times", "values": ["With times", "No times"], "as": "chips"},
                            *([{"key": "yes", "label": "Yes", "values": ["Waits for a yes"], "as": "chips"}] if waits else [])],
                "rows": [self._row(k, times[k], k in waits, wrong) for k in sorted(times)]}

    def _row(self, k: str, t: dict[str, Any] | None, waits: bool, wrong: bool) -> dict[str, Any]:
        actions: list[dict[str, Any]] = [{"key": "set-times", "label": "Change" if t else "Set times", "form": f"/v1/forms/lamp-times?lamp={quote(k)}",
                                          **({"not_now": NO_TIMER} if k == "attic-07" else {})}]
        if waits:
            actions.insert(0, {"key": "say-yes", "label": "Say yes", "plan": {"action": "times-yes", "lamp": k}})
        status, tone = ((BY_ITSELF, "idle") if not t else (WAITS, "attention") if waits else ("Once checking works again", "attention") if wrong
                        else (f"It stops at {t['off']}", "ok"))
        return {"key": k, "title": k, "status": status, "tone": tone, "cells": {"times": words(t) if t else "None"}, "actions": actions,
                "pick": {"id": k, "not": NO_TIMER} if k == "attic-07" else {"id": k, "name": k, **({"has": True} if t else {})},
                "facets": {"times": "With times" if t else "No times", **({"yes": "Waits for a yes"} if waits else {})}}

    def form(self, lamp: str) -> dict[str, Any] | None:
        """The form for the times of one lamp, or None when there is no such lamp."""
        if lamp not in self.times:
            return None
        return self._form(lamp, self.times[lamp], {"action": "times-set", "lamp": lamp})

    def form_several(self, query: dict[str, str]) -> dict[str, Any]:
        """The form for the ticked lamps. The address says how many there are, and how many have times already."""
        n, has = (int(v) if (v := query.get(k, "")).isascii() and v.isdigit() and len(v) < 4 else 0 for k in ("servers", "with"))
        doc = self._form(many(n, 'lamp') if n else "several lamps", None, {"action": "times-several"})
        if has:
            doc["fields"].append({"key": "replace", "label": f"Also change the {many(has, 'lamp')} that {'has' if has == 1 else 'have'} times already", "kind": "check",
                                  "default": False, "more": False, "help": "Not ticked: they keep what they have."})
        return doc

    def _form(self, whom: str, t: dict[str, Any] | None, plan: dict[str, Any]) -> dict[str, Any]:
        now = t or NIGHTS
        clock = [{"value": f"{h:02d}:00", "label": f"{h:02d}:00"} for h in range(24)]
        kind = "nights" if (now["days"], now["on"], now["off"]) == (NIGHTS["days"], NIGHTS["on"], NIGHTS["off"]) else "own"
        own = {"group": "My own times", "more": False}
        return {"contract": "v1", "kind": "form", "title": f"On and off times for {whom}", "fields": [
            {"key": "times", "label": "When it is on", "kind": "choice", "required": True, "default": kind, "more": False, "choices": [
                {"value": "nights", "label": "Off every night and weekend: on Monday to Friday from 08:00 to 18:00 (suggested)"},
                {"value": "own", "label": "My own times: pick the days and the hours"},
                {"value": "never", "label": "Never: it runs until somebody stops it"}]},
            {"key": "days", "label": "On these days", "kind": "choices", "default": now["days"], **own,
             "group_line": "These three count only with \"My own times\".", "choices": [{"value": d, "label": NAMES[d]} for d in DAYS]},
            {"key": "on", "label": "Start at", "kind": "choice", "default": now["on"], "choices": [{"value": "none", "label": "I start it myself"}, *clock], **own},
            {"key": "off", "label": "Stop at", "kind": "choice", "default": now["off"], "choices": clock, **own},
            {"key": "time_zone", "label": "Time zone", "kind": "choice", "default": now["time_zone"], "search": True, "group": "Time zone", "more": False,
             "choices": [{"value": z, "label": z} for z in ("UTC", "Europe/Berlin", "America/New_York")]}],
            "submit": {"label": "Continue", "plan": plan}}

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What new times, none, or a yes to waiting ones would do for one lamp."""
        if body.get("action") == "times-several":
            return self.plan_several(body)
        k = body.get("lamp")
        if not isinstance(k, str) or k not in self.times:
            return 404, {"message": "No such lamp."}
        if body.get("action") == "times-yes":
            if k not in self.waits:
                return 409, {"message": f"{k} waits for no yes any more."}
            return 200, {"status": "planned", "plan": {"action": "times-yes", "lamp": k, "times": self.times[k]}, "title": f"Start and stop {k} at its set times?",
                         "summary": [words(self.times[k] or NIGHTS)], "confirm_label": "Say yes", "confirm_name": None}
        t, wrong = asked(body.get("fields"))
        if wrong:
            return 422, {"message": "Check the times.", "problems": wrong}
        if t is None and self.times[k] is None:
            return 200, {"status": "nothing to do"}
        will = [f"{words(t)}.", f"Next: it stops at {t['off']}."] if t else [f"Nothing starts or stops {k} by itself any more."]
        if t and (amount := saves(t)) is not None:
            will.append(f"Saves about {usd(amount)} a month. An estimate, not a bill.")
        wont = ["Nothing happens to the lamp right now.", "You can still switch it yourself at any time."]
        undo = "Open this again and pick Never, or other times." if t else "Open this again and pick other times."
        return 200, {"status": "planned", "plan": {"action": "times-set", "lamp": k, "times": t}, "title": f"On and off times for {k}",
                     "will": will, "wont": wont, "undo": undo, "technical": ["Kept in the sample's memory. Nothing here reaches a cloud."],
                     "summary": ["What will happen", *(f"- {x}" for x in will), "", "What will not change", *(f"- {x}" for x in wont), "", "To undo", undo],
                     "confirm_label": "Set these times" if t else "Take the times away", "confirm_name": None}

    def apply(self, p: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Sets the times of one lamp, or says yes to the ones that wait."""
        if p["action"] == "times-several":
            return self.apply_several(p)
        k, t = p.get("lamp"), p.get("times")
        if not isinstance(k, str) or k not in self.times:
            return 404, {"message": "No such lamp."}
        with self.lock:
            if p["action"] == "times-yes":
                if k not in self.waits or t != self.times[k]:
                    return 409, {"message": f"The times of {k} changed after this plan was made. Nothing changed."}
                self.waits.discard(k)
                return 200, {"status": "done", "message": f"{k} now goes by its times."}
            if t is not None:
                t, wrong = asked({**t, "times": "own"} if isinstance(t, dict) else None)
                if wrong:
                    return 422, {"message": "Not a plan this tool made."}
            self.times[k] = t
            self.waits.discard(k)
        return 200, {"status": "done", "message": f"The times are set. {k} stops at {t['off']}." if t else f"The times are gone. {k} stays as it is now."}

    def plan_several(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """One plan for the ticked lamps, at most 50. What is left out is named with the reason."""
        asked_for = body.get("several")
        keys = asked_for.get("keys") if isinstance(asked_for, dict) else None
        if not isinstance(keys, list) or not 0 < len(keys) <= MOST or not all(isinstance(k, str) and k in self.times for k in keys):
            return 422, {"message": "Tick some lamps first.", "problems": {"several": f"a list of 1 to {MOST} lamps"}}
        t, wrong = asked(body.get("fields"))
        if wrong:
            return 422, {"message": "Check the times.", "problems": wrong}
        replace, go, left = body["fields"].get("replace") is True, [], []
        with self.lock:
            for k in sorted(set(keys)):
                now = self.times[k]
                why = (("without times already" if now is None else None) if t is None else "without a timer, so they cannot have times" if k == "attic-07"
                       else LEFT.get(k) or ("set to these times already" if now == t else
                                            "set to other times already, and you chose to leave those" if now and not replace else None))
                if not why and len(go) >= IN_ONE:
                    why = f"over the {IN_ONE} of one plan. Plan again after this one"
                if why:
                    left.append({"id": k, "name": k, "why": why})
                else:
                    go.append({"lamp": k, "before": now, "after": t, "waits": k in self.waits})
            if not go:
                return 200, {"status": "nothing to do", "title": "Nothing to change", "servers": [], "left_out": left,
                             "summary": ["None of these lamps would change.", "Go back and pick other times, or pick other lamps."]}
            plan = self._keep({"action": "times-several", "undo": False, "lamps": go})
        will = [f"{words(t)}.", f"Next: each of them stops at {t['off']}."] if t else ["Nothing starts or stops them by itself any more."]
        if t and (amount := saves(t)) is not None:
            will.append(f"Saves about {usd(amount * len(go))} a month together. An estimate, not a bill.")
        wont, undo = ["Nothing happens to any lamp right now."], "Press Undo after it. Each lamp gets back what it had before."
        return 200, {"status": "planned", "plan": plan, "title": f"On and off times for {many(len(keys), 'lamp')}", "will": will, "wont": wont, "undo": undo,
                     "technical": ["Kept in the sample's memory. Nothing here reaches a cloud."],
                     "summary": ["What will happen", *(f"- {x}" for x in will), "", "What will not change", *(f"- {x}" for x in wont), "", "To undo", undo],
                     "go_title": f"{many(len(go), 'lamp')} {'gets' if len(go) == 1 else 'get'} {'these times' if t else 'no times any more'}",
                     "left_title": f"{many(len(left), 'lamp')} {'is' if len(left) == 1 else 'are'} left out, and nothing changes there" if left else None,
                     "servers": [{"id": x["lamp"], "name": x["lamp"]} for x in go], "left_out": left, "confirm_name": None,
                     "confirm_label": f"{'Set times for' if t else 'Remove times from'} {len(go)}"}

    def _keep(self, plan: dict[str, Any]) -> dict[str, Any]:
        self.made = [*self.made[-KEPT + 1:], plan]
        return plan

    def apply_several(self, p: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Carries out a plan for several, once, and answers with the plan that undoes it. A lamp that changed since is left alone."""
        with self.lock:
            if p not in self.made:
                return 409, {"message": "This plan was used already, or this tool did not make it. Nothing was changed."}
            self.made.remove(p)
            back, bad = [], []
            for x in p["lamps"]:
                k = x["lamp"]
                if self.times[k] != x["before"] or k in self.stuck:
                    bad.append({"id": k, "name": k, "why": "did not answer" if k in self.stuck else "its times changed after the plan was made"})
                    self.stuck.discard(k)
                    continue
                back.append({"lamp": k, "before": x["after"], "after": x["before"], "waits": k in self.waits})
                self.times[k] = x["after"]
                (self.waits.add if p["undo"] and x["waits"] else self.waits.discard)(k)
            said = " ".join(f"{b['name']}: {b['why']}." for b in bad[:5])
            if not back:
                return 200, {"status": "refused", "message": f"Nothing was saved. {said}"}
            answer: dict[str, Any] = {"status": "differs" if bad else "done", "not_done": bad, "message": f"{len(back)} done, {len(bad)} not. {said} The others are saved." if bad
                                      else f"{'Undone' if p['undo'] else 'Times saved'} for {many(len(back), 'lamp')}. Read back: all as {'before' if p['undo'] else 'planned'}."}
            if not p["undo"]:
                answer["undo_plan"] = self._keep({"action": "times-several", "undo": True, "lamps": back})
                answer["undo_card"] = {"title": f"Undo this for {many(len(back), 'lamp')}?", "will": ["Each lamp gets back the times it had before, or none."],
                                       "wont": ["No lamp is switched now."], "confirm_label": "Undo it", "notes": []}
            return 200, answer
