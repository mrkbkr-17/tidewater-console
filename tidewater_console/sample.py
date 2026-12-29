"""Sample mode: a made-up admin and a stand-in tool, so the console can be shown with no cloud at all.

The stand-in tool ("Lamps": lamps in a made-up house) speaks contract v1 like any real tool: a manifest, the four
page kinds, Needs you, a Now line, an agent row, plan and apply. It checks the console's signed person header with
the same rules every tool uses. It is mounted inside the console at /sample-tool and registered by file, so the
console reaches it through its normal loader. Nothing in it can reach a cloud account.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import os
import re
import secrets
import threading
import time
from pathlib import Path
from typing import Any, Callable, TypeVar

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse

from . import json_depth, sample_files, sample_months, sample_own_lists, sample_rooms, signed_note
from . import sample_calm, sample_tags
from .amounts import usd
from .ledger import LEDGER
from .limits import request_json
from .plugins.client import PERSON_HEADER, PERSON_WORD
from .sample_clean_up import ACTIONS as CLEAN_UP_ACTIONS, LIST as CLEAN_UP, TAB as CLEAN_UP_TAB, CleanUp
from .sample_new_fan import ACTIONS as NEW_FAN_ACTIONS, FORM as NEW_FAN, NewFan
from .sample_pause import PAGE as PAUSE_PAGE, PauseCards
from .sample_query import KEY as QUERY, SAVE as SAVE_QUERY, TAB as QUERY_TAB, Queries, look as look_at_query
from .sample_records import ACTIONS as RECORDS_ACTIONS, LampRecords
from .sample_settings import SettingsPage
from .sample_several import TAB as MOTORS_TAB, Motors
from .sample_times import ACTIONS as TIMES_ACTIONS, LampTimes
from .settings import TEAM_ROLE
from .stamp import utc as _iso

PERSON_ID, PERSON_NAME = "sam-rivera", "Sam Rivera"
TOOL_ID = "lamps"
CHAT_KEPT = 200  # lines of the made-up chat kept (the page shows the last 50), so it does not grow for as long as the console runs


def person(team_role: str) -> dict[str, Any]:
    """The one made-up person: an admin, as the console is for admins, whatever the team role is called."""
    return {"id": PERSON_ID, "name": PERSON_NAME, "roles": [team_role]}


def tool_role(team_role: str) -> Callable[[dict[str, Any], str], str]:
    """The role in every tool, as in a real console: admin for an admin, nothing for anybody else."""
    return lambda person, tool: "admin" if team_role in person["roles"] else ""


def read_person(secret: str, value: str | None, audience: str, now: float | None = None) -> dict[str, Any] | None:
    """The person in the console's header, or None (wrong signature, another tool's, or older than its two minutes).

    Strict, as a tool should be: a header with other letters is refused
    before it is compared (comparing would fail on them), and a signed payload must name a person (sub), with roles as a
    list of words, issued no more than a few seconds ahead of this clock and living at most two minutes."""
    doc = signed_note.check(secret.encode(), PERSON_WORD, value, to=audience, now=time.time() if now is None else now)
    if doc is None:
        return None
    sub, name, roles = (doc.get(k) for k in ("sub", "name", "roles"))
    if not isinstance(sub, str) or not sub or not isinstance(name, str):
        return None
    if not isinstance(roles, list) or not all(isinstance(r, str) for r in roles):
        return None
    return {"id": sub, "name": name, "roles": list(roles)}


# The stand-in tool's settings: every kind once, a needs_aws one (made up) and the tool's own extra rule.
SETTINGS: dict[str, Any] = {
    "line": "How the sample house is set up. Made up: nothing here reaches a cloud.",
    "sections": [
        {"key": "house", "label": "House", "line": "Rooms and how bright the lamps are.", "fields": [
            {"key": "rooms", "label": "Rooms", "kind": "list", "default": ["hall", "kitchen", "study"],
             "help": "One room per line. New lamps may go in these rooms.", "words": ["places"]},
            {"key": "brightness", "label": "Brightness", "kind": "number", "default": 80, "min": 0, "max": 100, "step": 5,
             "unit": "%", "help": "How bright a lamp is when switched on."},
            {"key": "night_mode", "label": "Night mode", "kind": "toggle", "default": False,
             "help": "Dims every lamp after 22:00 (at most 60%).", "words": ["evening"]}]},
        {"key": "bulbs", "label": "Bulbs", "fields": [
            {"key": "colour", "label": "Colour", "kind": "choice", "default": "warm",
             "choices": [{"value": "warm", "label": "Warm white"}, {"value": "cool", "label": "Cool white"},
                         {"value": "daylight", "label": "Daylight"}], "help": "The colour of new bulbs."},
            {"key": "order_note", "label": "Order note", "kind": "text", "default": "", "max_length": 200,
             "placeholder": "For example: two spare bulbs", "help": "Printed on the next bulb order."},
            {"key": "check_days", "label": "Lamp check days", "kind": "list", "default": ["mon", "thu"],
             "choices": [{"value": d, "label": d.capitalize()} for d in ("mon", "tue", "wed", "thu", "fri", "sat", "sun")],
             "help": "The lamp check runs at 03:00 on these days."}]},
        {"key": "backups", "label": "Backups", "line": "Where the made-up lamp backups are kept.", "fields": [
            {"key": "backup_region", "label": "Backup region", "kind": "choice", "default": "eu-west-2", "needs_aws": True,
             "choices": [{"value": "eu-west-2", "label": "London (eu-west-2)"}, {"value": "eu-west-1", "label": "Ireland (eu-west-1)"},
                         {"value": "us-east-1", "label": "N. Virginia (us-east-1)"}],
             "help": "Moving backups changes the cloud account, so it waits for your yes."}]},
    ],
}


def room_word(v: Any) -> bool:
    """A room the made-up house can have: one lower-case word of letters, at most 20 (the plan's own rule)."""
    return isinstance(v, str) and v.isalpha() and v.islower() and len(v) <= 20


async def object_body(request: Request) -> dict[str, Any] | None:
    """The request's JSON object, or None (not JSON, or JSON that is not an object)."""
    try:
        body = await request_json(request)
    except ValueError:
        return None
    return body if isinstance(body, dict) else None


NOT_AN_OBJECT = {"message": "Send a JSON object."}
NO_PAGE = {"message": "no such page"}
Made = tuple[int, dict[str, Any]]       # a status and what is sent with it
Refusal = Callable[[Request], "JSONResponse | None"]
State = TypeVar("State")


def answered(made: Made) -> JSONResponse:
    """What a made-up tool worked out, as an answer."""
    status, doc = made
    return JSONResponse(doc, status_code=status)


def found(doc: Any, missing: dict[str, str] = NO_PAGE) -> Any:
    """A page as it is, or "no such page" for None."""
    return doc if doc is not None else JSONResponse(missing, status_code=404)


async def change(request: Request, refusal: Refusal, make: Callable[[dict[str, Any]], Made]) -> JSONResponse:
    """The one way every made-up tool takes something sent to it: first who asks, then whether it is a JSON object, and only then `make`."""
    no = refusal(request)
    if no is not None:
        return no
    body = await object_body(request)
    return JSONResponse(NOT_AN_OBJECT, status_code=400) if body is None else answered(make(body))


class Door:
    """Who may ask a made-up tool. Each router says at each address which of the two refusals it takes: who may do what differs from tool to
    tool, as in the real ones. admins_only: that tool's own words for somebody who is no admin."""

    def __init__(self, token: str, tool_id: str, team_role: str = "", admins_only: str = "") -> None:
        self.token, self.tool_id, self.team_role, self.admins_only = token, tool_id, team_role, admins_only

    def person(self, request: Request) -> dict[str, Any] | None:
        """The person the console signed the request for, or None."""
        return read_person(self.token, request.headers.get(PERSON_HEADER), self.tool_id)

    def signed_in(self, request: Request) -> JSONResponse | None:
        """The refusal for anybody the console did not sign for; None for everybody it did."""
        return None if self.person(request) else JSONResponse({"message": "Sign in through the console."}, status_code=401)

    def admin(self, request: Request) -> JSONResponse | None:
        """The refusal for anybody but an admin; None for an admin."""
        who = self.person(request)
        if who is None:
            return self.signed_in(request)
        return None if self.team_role in who["roles"] else JSONResponse({"message": self.admins_only}, status_code=403)


def open_router(manifest: Callable[[], dict[str, Any]]) -> APIRouter:
    """A router with the two addresses every tool answers to anybody: what it is, and that it is there."""
    r = APIRouter()

    @r.get("/v1/plugin.json")
    def plugin() -> Any:
        return manifest()

    @r.get("/v1/health")
    def health() -> Any:
        return {"ok": True}

    return r


def _parse_iso(v: Any) -> float | None:
    """An ISO time from a query (the console sends UTC with a Z) as seconds; anything else is None."""
    if not isinstance(v, str) or len(v) > 40:
        return None
    try:
        d = dt.datetime.fromisoformat(v.replace("Z", "+00:00"))
    except ValueError:
        return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return d.timestamp()

class Lamps:
    """The stand-in tool's state: made-up lamps, in memory."""

    def __init__(self, team_role: str = TEAM_ROLE, tool_id: str = TOOL_ID, name: str = "Lamps (sample)",
                 label: str = "Lamps") -> None:
        self.lock = threading.Lock()
        self.team_role = team_role
        self.tool_id, self.name, self.label = tool_id, name, label
        self.lamps: dict[str, dict[str, Any]] = {
            "hall": {"room": "Hall", "on": False, "bulb": "lamp-hall-01"},
            "kitchen": {"room": "Kitchen", "on": True, "bulb": "lamp-kitchen-01"},
            "study": {"room": "Study", "on": True, "bulb": "lamp-study-01", "kind": "Daylight", "floor": "first"},
        }
        self.fans: dict[str, dict[str, Any]] = {k: {"name": n, "state": s, "size": z, "room": r, "owner": o, "for": t, "cost": c, "way": None}
                                                for k, n, s, z, r, o, t, c in (
            ("hall-fan", "hall-fan", "on", "40 cm", "Hall", "Priya N.", "12 days", 3.4),
            ("kitchen-fan", "kitchen-fan", "on", "60 cm", "Kitchen", "Sam O.", "3 days", 6.47),
            ("attic-fan", "attic-fan", "on", "30 cm", "Attic", "", "41 days", 1.92),
            ("study-fan", "study-fan", "on", "40 cm", "Study", "Lena K.", "9 days", 3.4),
            ("cellar-fan", "cellar-fan", "off", "30 cm", "Cellar", "Sam O.", "41 days", 1.92),
            ("old-fan", "old-fan", "off", "20 cm", "Attic", "", "96 days", 0.9))}
        self.fans["attic-fan"]["stuck"] = True
        self.motors = Motors()  # picked and stopped several at once (sample_several.py)
        self.snoozed: set[str] = set()
        self.times = LampTimes()  # the tab Lamp times (sample_times.py)
        self.pause = PauseCards()
        self.new_fan = NewFan()  # New fan, on the tab Fans (sample_new_fan.py)
        self.records = LampRecords()  # the tab Lamp changes (sample_records.py)
        self.clean_up = CleanUp()  # the tab Clean up (sample_clean_up.py)
        self.queries = Queries()  # the tab Query (sample_query.py)
        # The made-up chat (contract section 4, "Chat"): a stand-in helper that answers in one fixed line.
        self.chat_lines: list[dict[str, Any]] = []
        self.chat_cards: list[dict[str, Any]] = [
            {"id": "ask-bulbs", "kind": "question", "title": "Bulbs", "text": "Which bulbs should the next order be?",
             "choices": ["Warm white", "Daylight", "Smart bulbs"], "pick": 1, "words": True}]
        self.chat_updates: list[str] = ["The lamp check ran at 03:00: every lamp answered."]
        # The made-up settings (contract section 5, "Settings"): kept here, checked here again, saved straight away.
        self.settings: dict[str, Any] = {k: v for s in SETTINGS["sections"] for f in s["fields"] if "default" in f
                                         for k, v in [(f["key"], f["default"])]}
        self.settings_rev = 1
        self.own_page = SettingsPage()
        # A needs_aws setting is only wanted until the person says yes in Needs you (made up: nothing reaches a cloud).
        self.wanted: dict[str, Any] = {}

    # The made-up fans (contract section 4, "Row buttons and columns"): a list with columns that sort, buttons on each row,
    # a sum at the foot. The attic fan's first Stop fails on purpose, so that the message can be seen.
    FAN_WAY = {"stop": ("on", "Stopping", "off"), "start": ("off", "Starting", "on"), "restart": ("on", "Restarting", "on")}

    def fan_state(self, k: str) -> str:
        """The fan's state now: "on", "off", or the word for where it is on its way to (a few seconds)."""
        f = self.fans[k]
        if f["way"] and time.monotonic() >= f["way"][2]:
            f["state"], f["way"] = f["way"][1], None
        return f["way"][0] if f["way"] else f["state"]

    def fan_actions(self, k: str, state: str) -> list[dict[str, Any]]:
        """The buttons of one fan; the ones that need it stopped are grey while it runs, and say so."""
        def fan(key: str, label: str, **kw: Any) -> dict[str, Any]:
            return {"key": key, "label": label, "plan": {"action": f"fan-{key}", "fan": k}, **kw}
        first = "" if state == "off" else "Stop it first"
        shown = [fan("start", "Start", ask={"yes": "Start it", "no": "Leave it off"})] if state == "off" else [
            fan("stop", "Stop", ask={"yes": "Stop it", "no": "Keep running"}),
            fan("restart", "Restart", ask={"yes": "Restart it", "no": "Keep running"})]
        return [*shown, fan("clean", "Clean the blades", menu=True, **({"not_now": first} if first else {})),
                fan("remove", "Remove", menu=True, warn=True, **({"not_now": first} if first else {}))]

    def fans_page(self) -> dict[str, Any]:
        """The tab Fans: a list with columns, chips, row buttons and a sum."""
        rows = []
        for k, f in self.fans.items():
            state = self.fan_state(k)
            cost = f["cost"] if state != "off" else 0.4
            rows.append({"key": k, "title": f["name"], "open": f"/v1/pages/fans/{k}",
                         "status": {"on": "Running", "off": "Stopped"}.get(state, state),
                         "tone": "ok" if state == "on" else "idle", "busy": state not in ("on", "off"),
                         "cells": {"size": f["size"], "room": f["room"], "owner": f["owner"],
                                   "for": {"text": f["for"], "label": "Stopped for" if state == "off" else "Running for"},
                                   "cost": {"text": usd(cost), "sort": cost}},
                         "facets": {"state": "Stopped" if state == "off" else "Running", "room": f["room"],
                                    **({} if f["owner"] else {"gaps": "Tags missing"})},
                         **({} if f["owner"] else {"flag": {"label": "No Owner tag", "tone": "attention"}}),
                         "actions": self.fan_actions(k, state)})
        return {"contract": "v1", "kind": "list", "title": "Fans", "rows_as": "page", "file": sample_files.FANS_FILE, "line": "Every fan in the made-up house.", "empty": "No fans.",
                "actions": [{"key": "new", "label": "New fan", "form": NEW_FAN, "primary": True},
                            {"key": "new-empty", "label": "New fan, no groups yet", "form": f"{NEW_FAN}?example=empty"},
                            {"key": "new-wrong", "label": "New fan, something wrong", "form": f"{NEW_FAN}?example=wrong"},
                            {"key": "new-calm", "label": "New fan, the calmer form", "form": sample_calm.FORM}],
                "search": {"placeholder": "Search by name, size, room or owner"}, "noun": {"one": "fan", "many": "fans"},
                "filters": [{"key": "state", "label": "State", "values": ["Running", "Stopped"], "as": "chips"},
                            {"key": "gaps", "label": "Tags", "values": ["Tags missing"], "as": "chips"},
                            {"key": "room", "label": "Room"}],
                "columns": [{"key": "title", "label": "Name"}, {"key": "status", "label": "State"},
                            {"key": "size", "label": "Size", "mono": True}, {"key": "room", "label": "Room"},
                            {"key": "owner", "label": "Owner"}, {"key": "for", "label": "For"},
                            {"key": "cost", "label": "A month", "end": True, "mono": True}],
                "sum": {"column": "cost", "before": "$", "after": " a month", "digits": 2, "line": "A stopped fan still costs a little."},
                "rows": rows}

    def fan_plan(self, action: str, k: Any, confirm: Any = None) -> tuple[int, dict[str, Any]]:
        """(status, answer) to a planned change of a fan. Changes nothing."""
        if not isinstance(k, str) or k not in self.fans:
            return 404, {"message": "No such fan."}
        name, state = self.fans[k]["name"], self.fan_state(k)
        plan = {"status": "planned", "plan": {"action": action, "fan": k}, "confirm_name": None}
        verb = action.removeprefix("fan-")
        if verb in self.FAN_WAY:
            if state != self.FAN_WAY[verb][0]:
                return 409, {"message": f"{name} is {'running' if state == 'on' else state.lower() if state != 'off' else 'stopped'} now."}
            return 200, {**plan, "summary": f"{verb.capitalize()} {name}"}
        if verb in ("clean", "remove") and state != "off":
            return 409, {"message": f"Stop {name} first."}
        if verb == "clean":
            return 200, {**plan, "summary": f"Clean the blades of {name}", "notes": ["Takes ten made-up minutes."]}
        if verb == "remove":
            # As the other storage providers do: no plan before the name is typed.
            if confirm != k:
                words = f"Type the fan's name to remove it ({k})."
                return 422, {"message": words, "problems": {"confirm": words}}
            return 200, {**plan, "summary": f"Remove {name}", "confirm_name": k}
        return 422, {"message": "Unknown change."}

    def fan_apply(self, p: dict[str, Any], confirm: Any) -> tuple[int, dict[str, Any]]:
        """Makes a planned change of a fan, planned once more first, as the fan may have changed since."""
        with self.lock:
            status, doc = self.fan_plan(str(p.get("action")), p.get("fan"), confirm)
            if status != 200:
                return status, doc
            k, verb = p["fan"], p["action"].removeprefix("fan-")
            if verb == "remove":
                del self.fans[k]
            elif verb in self.FAN_WAY:
                if verb == "stop" and self.fans[k].pop("stuck", None):
                    return 200, {"status": "failed", "message": "The fan is still starting. Nothing changed. Try again in a minute."}
                _, word, end = self.FAN_WAY[verb]
                self.fans[k]["way"] = (word, end, time.monotonic() + 4)
                self.fans[k]["for"] = "1 minute"
        return 200, {"status": "done", "result": {"read_back": "as planned"}}

    def manifest(self, base_url: str) -> dict[str, Any]:
        """What the made-up tool says of itself. It uses as many parts of the contract as it can, so each can be seen without a cloud."""
        return {"contract": "v1", "id": self.tool_id, "name": self.name, "version": "1.0.0", "section": {"label": self.label}, "base_url": base_url,
                "tabs": [{"key": "lamps", "label": "Lamps", "who": ["everyone"], "find": True, "words": ["light", "bulb"],
                          "page": {"kind": "list", "source": "/v1/pages/lamps"}},
                         {"key": "lamps-overview", "label": "Lamp overview", "who": [self.team_role],
                          "page": {"kind": "summary", "source": "/v1/pages/overview"}},
                         {"key": "energy", "label": "Energy", "who": [self.team_role], "words": ["electricity", "power"],
                          "page": {"kind": "summary", "source": "/v1/pages/energy"}},
                         {"key": "chat", "label": "Chat", "who": [self.team_role],
                          "page": {"kind": "chat", "source": "/v1/pages/chat"}},
                         {"key": "fans", "label": "Fans", "who": [self.team_role],
                          "page": {"kind": "list", "source": "/v1/pages/fans"}},
                         {**MOTORS_TAB, "who": [self.team_role]},
                         {"key": "timers", "label": "Lamp times", "who": [self.team_role],
                          "page": {"kind": "list", "source": "/v1/pages/timers"}},
                         {"key": "records", "label": "Lamp changes", "who": [self.team_role],
                          "page": {"kind": "list", "source": "/v1/pages/records"}},
                         {**CLEAN_UP_TAB, "who": [self.team_role]},
                         {**QUERY_TAB, "who": [self.team_role]}],
                "request_types": [{"key": "lamp", "label": "New lamp", "form": "/v1/forms/lamp"}],
                # Tasks for the search box (contract section 3, "Search"): one of each thing a task may open but a page.
                "tasks": [{"key": "new-lamp", "label": "New lamp", "line": "Choose its room and its bulb.", "words": ["create", "add", "light"], "common": True,
                           "opens": {"form": "/v1/forms/lamp"}},
                          {"key": "dim", "label": "Dim the lamps at night", "line": "Opens the setting Night mode.", "words": ["evening", "brightness"],
                           "who": [self.team_role], "opens": {"setting": "night_mode"}},
                          {"key": "energy", "label": "See what the lamps use", "line": "Opens Energy.", "words": ["electricity", "power"],
                           "who": [self.team_role], "opens": {"tab": "energy"}}],
                "agents": [{"key": "lamp-check", "label": "Lamp check", "page": "/v1/pages/agents/lamp-check", "tabs": ["lamps"]}],
                "now_checks": [{"key": "lamps", "label": "Lamps"}],
                "home": {"lead": "lamps-overview"},
                # What the made-up people can use themselves (sample_costs.py): one of the made-up tools answers it.
                **({"user_self_service": True} if self.tool_id == TOOL_ID else {}),
                # A settings page the tool sends itself (sample_settings.py), under its other settings.
                "settings_page": True,
                "settings": SETTINGS}

    def settings_doc(self) -> dict[str, Any]:
        """The answer to GET /v1/settings: the values, what waits for a yes, and two status lines."""
        labels = {c["value"]: c["label"] for c in SETTINGS["sections"][2]["fields"][0]["choices"]}
        waiting = {k: f"Waiting for your yes in Needs you: move backups to {labels.get(v, v)}." for k, v in self.wanted.items()}
        return {"values": dict(self.settings), "base": f"rev-{self.settings_rev}", "waiting": waiting,
                "status": [{"label": "Made-up account", "tone": "ok", "line": "The sample house answers; nothing here reaches a cloud."},
                           {"label": "Lamp check", "tone": "attention" if self.off() else "ok", "line": self.status()["line"]}]}

    def save_settings(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """The tool's own check of a save (the console checked it too): its description, plus one rule of its own."""
        from .plugins.settings import check_change
        with self.lock:
            sent, message, problems = check_change(SETTINGS, body)
            if sent is None:
                return 422, {"message": message, "problems": problems}
            if sent.get("base") not in (None, f"rev-{self.settings_rev}"):
                return 409, {"message": "Someone else saved these settings since you opened them. Look again and redo your change."}
            after = {**self.settings, **sent["values"]}
            if after.get("night_mode") and isinstance(after.get("brightness"), (int, float)) and after["brightness"] > 60:
                return 422, {"message": "Night mode keeps lamps dim.", "problems": {"brightness": "at most 60 with night mode on"}}
            message = "Saved."
            for k, v in sent["values"].items():
                if k == "backup_region":
                    if v != self.settings.get(k):
                        self.wanted[k] = v
                        message = "Saved. Nothing moves until you say yes in Needs you."
                    else:
                        self.wanted.pop(k, None)
                    continue
                self.settings[k] = v
            self.settings_rev += 1
            return 200, {**self.settings_doc(), "message": message}

    def answer_setting(self, key: str, choice: Any) -> dict[str, Any]:
        """The yes or no to a setting that waits for one: yes saves it, anything else drops it."""
        with self.lock:
            v = self.wanted.pop(key, None)
            if choice == "yes" and v is not None:
                self.settings[key] = v
                self.settings_rev += 1
                return {"status": "done", "message": "Backups moved (made up)."}
            return {"status": "dropped"}

    def off(self) -> list[str]:
        """The rooms whose lamp is off."""
        return [k for k, v in self.lamps.items() if not v["on"]]

    def status(self) -> dict[str, Any]:
        """The Now line: how many lamps are off."""
        off = self.off()
        return {"tone": "attention" if off else "ok", "line": f"{len(off)} of {len(self.lamps)} lamps off." if off else "All lamps on.",
                "numbers": [{"label": "Lamps", "value": len(self.lamps)}]}

    def needs(self) -> list[dict[str, Any]]:
        """The questions under Needs you: one for each lamp that is off, one for each setting that waits for a yes."""
        return [{"id": f"off:{k}", "title": f"The {self.lamps[k]['room'].lower()} lamp is off", "why": "Switched off by hand.", "button": "See the options", "tone": "attention",
                 "choices": [{"key": "on", "label": "Switch it on", "what": "Shows the plan first.", "suggested": True},
                             {"key": "later", "label": "Not now", "what": "Hides this until the console restarts."}],
                 "own_words": False, "snooze": False}
                for k in self.off() if f"off:{k}" not in self.snoozed] + [
            {"id": f"settings:{k}", "title": f"Move lamp backups to {v}?", "why": "You changed Backup region in Settings.",
             "choices": [{"key": "yes", "label": "Yes, move them", "what": "Made up: nothing reaches a cloud.", "suggested": True},
                         {"key": "no", "label": "No, keep them where they are", "what": "Drops the change."}],
             "own_words": False, "snooze": False} for k, v in self.wanted.items()]

    def chat_status(self) -> str:
        """The line at the top of the chat."""
        off = len(self.off())
        return f"{off} lamp{'s' if off != 1 else ''} off · {len(self.chat_cards)} question{'s' if len(self.chat_cards) != 1 else ''} for you"

    def chat_page(self) -> dict[str, Any]:
        """The tab Chat: its last 50 lines and the open questions."""
        return {"contract": "v1", "kind": "chat", "title": "Chat", "send": "/v1/pages/chat/send", "backend": "sample",
                "lines": self.chat_lines[-50:], "cards": self.chat_cards, "updates": self.chat_updates,
                "status": self.chat_status()}

    def chat_send(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """A message gets the stand-in's fixed line; a card answer closes the card. Nothing else changes."""
        at = _iso(time.time())
        with self.lock:
            if "message" in body:
                if not isinstance(body["message"], str) or not body["message"].strip():
                    return 422, {"message": "Write a message first."}
                words, reply = body["message"].strip(), "This is the sample house. Try answering the bulbs question."
            else:
                card = next((c for c in self.chat_cards if c["id"] == body.get("card")), None)
                if card is None:
                    return 404, {"message": "That question was answered already."}
                choice, text = body.get("choice"), body.get("text")
                if choice is not None and not (type(choice) is int and 1 <= choice <= len(card["choices"])):
                    return 422, {"message": "Pick one of the card's choices."}
                if choice is None and not (isinstance(text, str) and text.strip()):
                    return 422, {"message": "Pick one of the card's choices, or write your answer."}
                words = card["choices"][choice - 1] if choice is not None else text.strip()
                self.chat_cards.remove(card)
                reply = f"Noted: {words}. The next order will use it."
            updates, self.chat_updates = self.chat_updates, []
            self.chat_lines.append({"at": at, "who": "owner", "text": words})
            status = self.chat_status()
            self.chat_lines.append({"at": at, "who": "coordinator", "text": reply, "updates": updates, "status": status})
            del self.chat_lines[:-CHAT_KEPT]
            return 200, {"v": 1, "reply": reply, "status": status, "updates": updates, "cards": self.chat_cards,
                         "actions": [], "backend": "sample"}

    def page(self, key: str, query: dict[str, str] | None = None) -> dict[str, Any] | None:
        """The page under /v1/pages/ with this key, or None when there is none. Some tabs have a module of their own."""
        if key == "chat":
            return self.chat_page()
        if key.split("/")[0] == QUERY:
            return self.queries.page(key, query or {})
        if key.split("/")[0] == "records":
            return self.records.page(key, query or {})
        if key.startswith(CLEAN_UP):
            return self.clean_up.page(key, query or {})
        if key.split("/")[0] == "timers":
            return self.times.page(key, query or {})
        if key.startswith("named/"):
            return self.own_page.card(key.removeprefix("named/"))
        if key == "lamps":
            return {"contract": "v1", "kind": "list", "title": "Lamps", "line": "Every lamp in the made-up house.",
                    "empty": "No lamps.", "actions": [{"key": "new", "label": "New lamp", "form": "/v1/forms/lamp", "primary": True}],
                    # Search and filters (contract section 4): a box, chips on facets, "2 of 3 lamps".
                    "file": sample_files.LAMPS_FILE, "links": [sample_files.SWITCHES_LINK],
                    "search": {"placeholder": "Search lamps by room, bulb or tag"}, "noun": {"one": "lamp", "many": "lamps"},
                    "filters": [{"key": "status", "label": "Status", "values": ["On", "Off"]}, {"key": "bulb_kind", "label": "Bulb"}],
                    "rows": [{"key": k, "title": v["room"], "status": "On" if v["on"] else "Off",
                              "tone": "ok" if v["on"] else "attention", "open": f"/v1/pages/lamps/{k}", "details": v["bulb"],
                              "rich": {"figures": [{"label": "Power", "value": "6 W" if v["on"] else "0 W"}],
                                       "facets": ["bulb_kind"]},
                              "action": {"key": "toggle", "label": "Plan switch", "plan": {"action": "switch", "lamp": k, "on": not v["on"]}},
                              "facets": {"bulb_kind": v.get("kind", "Warm white")},
                              "tags": {"floor": v.get("floor", "ground")}}
                             for k, v in self.lamps.items()]}
        if key.startswith("lamps/") and key[6:] in self.lamps:
            k = key[6:]
            v = self.lamps[k]
            actions = [{"key": "toggle", "label": "Switch off" if v["on"] else "Switch on",
                        "plan": {"action": "switch", "lamp": k, "on": not v["on"]}, "primary": True},
                       {"key": "remove", "label": "Remove", "plan": {"action": "remove", "lamp": k}, "confirm_name": k}]
            return {"contract": "v1", "kind": "detail", "title": v["room"], "status": "On" if v["on"] else "Off",
                    "tone": "ok" if v["on"] else "attention", "facts": [{"label": "Room", "value": v["room"]},
                                                                        {"label": "Bulb", "value": v["bulb"]}],
                    "history": [], "actions": actions,
                    # Links: another site in a new window, another page in a pop-up card.
                    "links": [{"key": "maker", "label": "Bulb maker's page", "url": f"https://example.com/bulbs/{v['bulb']}",
                               "new_window": True, "details": "made up: example.com"},
                              {"key": "wiring", "label": "How to reach it", "open": f"/v1/pages/lamps/{k}/reach",
                               "details": "its address and commands to copy"}]}
        if key.endswith("/reach") and key.startswith("lamps/") and key[6:-6] in self.lamps:
            k = key[6:-6]
            v = self.lamps[k]
            return {"contract": "v1", "kind": "detail", "title": f"How to reach the {v['room'].lower()} lamp",
                    "example": True, "facts": [
                        {"label": "Address", "value": f"lamp://house/{k}", "copy": True, "details": "for the house tools"},
                        {"label": "Commands", "value": f"lamps status {k}\nlamps switch {k} --on\nlamps switch {k} --off",
                         "copy": True, "details": "read it, switch it on, switch it off"},
                        {"label": "Who can switch it", "value": "Everyone in the house"}],
                    "links": [{"key": "maker", "label": "Bulb maker's page", "url": f"https://example.com/bulbs/{v['bulb']}",
                               "new_window": True, "details": "made up: example.com"}]}
        if key == "switches":
            return sample_files.switches_page()
        if (more := sample_own_lists.page(key, query or {})) is not None:
            return more
        if key == "fans":
            return self.fans_page()
        if key.startswith("fans/") and key[5:] in self.fans:
            f, state = self.fans[key[5:]], self.fan_state(key[5:])
            return {"contract": "v1", "kind": "detail", "title": f["name"], "status": {"on": "Running", "off": "Stopped"}.get(state, state),
                    "tone": "ok" if state == "on" else "idle", "busy": state not in ("on", "off"),
                    "details": f"{f['size']} · {f['room']} · {key[5:]}",
                    "status_line": f"for {f['for']}",
                    "facts": [{"label": "Size", "value": f["size"]}, {"label": "Room", "value": f["room"]},
                              {"label": "Owner", "value": f["owner"] or "None"},
                              {"group": "What it costs a month", "label": "The fan while it runs", "value": usd(f['cost'] - 0.4 if state != 'off' else 0),
                               "group_line": "A stopped fan still costs a little."},
                              {"group": "What it costs a month", "label": "Its place on the wall", "value": "$0.40"},
                              {"group": "Maintenance", "label": "Blades", "details": "Last cleaned in spring",
                               "action": next(a for a in self.fan_actions(key[5:], state) if a["key"] == "clean")}],
                    # A question with cards (contract section 4): every state of it opens from this one fan's page.
                    **({"links": [{"key": "pause", "label": "Pause by itself, to try", "open": f"/v1/pages/{PAUSE_PAGE}"}]} if key[5:] == "cellar-fan" else {}),
                    "history": [], "actions": []}
        if key == "motors" or key.startswith("motors/"):
            return self.motors.page(key)
        if key == sample_rooms.ROOMS or key.startswith((sample_rooms.ROOM, sample_rooms.BULB)):
            return sample_rooms.page(key, query or {})
        if key == PAUSE_PAGE or key.startswith(PAUSE_PAGE + "/"):
            return self.pause.page(key)
        if key == "agents/lamp-check":
            return self.agent_page()
        if key.startswith("agents/lamp-check/runs/"):
            return self.peek_page(key.rsplit("/", 1)[-1])
        if key == "energy":
            return self.energy_page()
        if key == "energy/charts":
            return self.charts_page(query or {})
        if key == "overview":
            off = len(self.off())
            return {"contract": "v1", "kind": "summary", "title": "Lamp overview", "line": "Made-up numbers.",
                    # Needs you first (contract section 4): the sentence only while it is true.
                    "needs_first": {} if off else {"clear": "Every lamp answered the last check."},
                    "cards": [{"label": "Lamps", "value": len(self.lamps), "series": [2, 2, 2, 3, 3, 3, len(self.lamps)], "context": "+1 this week"},
                              {"label": "Off", "value": off, "of": len(self.lamps), "tone": "attention" if off else "ok"},
                              {"label": "Power used", "value": 64, "unit": "W", "of": 70, "context": "Daily average",
                               "series": [42, 44, 41, 47, 52, 50, 49, 55, 61, 58, 57, 63, 66, 64]}],
                    "bar": [{"label": "On", "value": len(self.lamps) - off, "tone": "ok"}, {"label": "Off", "value": off, "tone": "attention"}],
                    "hero": {"label": "Lamps on", "value": len(self.lamps) - off, "of": len(self.lamps),
                             "tone": "attention" if off else "ok", "window": "Lamps on at 9 pm, last 14 days",
                             "line": f"{off} of {len(self.lamps)} lamps off." if off else "All lamps on.",
                             "series": [2, 2, 3, 2, 3, 3, 3, 2, 3, 3, 3, 3, 2, len(self.lamps) - off],
                             "tiles": [{"label": "Power used", "value": 64, "unit": "W", "of": 70},
                                       {"label": "Hours on today", "value": 10, "unit": "h"},
                                       {"label": "Bulbs to order", "value": off}]},
                    "timeline": self.timeline(),
                    **self.dashboard()}
        return None

    def energy_page(self) -> dict[str, Any]:
        """Layout D (contract section 4, "Dashboard board"): every board kind on made-up lamp numbers.
        Rooms stand in for buckets: one ink each (c1 to c8), the same in every chart."""
        rooms = [("hall", "c1", 9.8, 112, 3, 40), ("kitchen", "c2", 6.4, 46, 2, 31), ("study", "c3", 3.6, 27, 140, 22),
                 ("garden", "c4", 2.9, 18, 8, 12), ("attic", "c5", 1.7, 5, 212, 9), ("cellar", "c6", 1.4, 4, None, 5)]
        days = 30
        grow = lambda total, k: [round(total * (i / (days - 1)) ** 1.4 * (0.97 + 0.03 * ((i * (k + 3)) % 5) / 4), 2)  # noqa: E731
                                 for i in range(days)]
        rate = [round(23.1 + 4.3 * (i / (days - 1)) ** 1.2, 2) for i in range(days)]
        hours = [(round(900 + 700 * max(0.0, 1 - abs(h - 12) / 9)), round(120 + 260 * max(0.0, 1 - abs(h - 13) / 8)), h % 7 == 3)
                 for h in range(24)]
        months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
        history = {
            "power": [round(0.62 + 0.07 * i + (0.1 if i == 11 else 0), 2) for i in range(12)],
            "cost": [round(14 + 1.2 * i, 1) for i in range(12)],
        }
        def view(metric: str, rng: str) -> dict[str, Any]:
            vals = history[metric][-3:] if rng == "90d" else history[metric]
            names = months[-len(vals):]
            unit = "MWh" if metric == "power" else "$"
            return {"when": {"metric": metric, "range": rng},
                    "readouts": [{"value": f"+{vals[-1] - vals[0]:.2f}" if metric == "power" else f"+${vals[-1] - vals[0]:.0f}",
                                  "unit": unit if metric == "power" else None, "line": f"grown in {len(vals)} months"},
                                 {"value": "+7.6%", "line": "typical month"},
                                 {"value": names[-1], "line": "biggest month"},
                                 {"value": "Apr 2027", "line": "reaches 2 MWh at this pace"} if metric == "power" else
                                 {"value": "$60", "line": "budget a month"}],
                    "columns": [{"label": n, "value": v, "ghost": round(v * 0.45, 2),
                                 "display": f"{v}" if k in (0, len(vals) - 1) else None} for k, (n, v) in enumerate(zip(names, vals))],
                    "legend": [{"label": "End of month"}, {"label": "Same month last year", "ghost": True}],
                    "line": "Made-up numbers."}
        forgotten = [r for r in rooms if r[4] is not None and r[4] >= 90]
        tile_cost = {"kind": "tile", "key": "forecast", "label": "Month forecast", "value": "$29", "of": "$60",
                     "series": rate, "line": "+$4.30 on last month",
                     "pop": {"title": "Month forecast", "value": "$29", "unit": "forecast for December",
                             "line": "$27.40 a month at today's rate · +$4.30 on November",
                             "aside": {"kind": "budget", "key": "budget", "label": "Budget $29 of $60", "spent": 27.4, "forecast": 29,
                                       "of": 60, "line": "Spent so far · forecast · room left"},
                             "rows": [{"panels": [{"kind": "stacked", "key": "added", "title": "What added to the monthly rate since Nov 18",
                                                   "from": "Nov 18", "to": "today", "start": "+$0.00", "end": "+$4.30",
                                                   "series": [{"label": f"{n} lamp", "ink": ink, "points": grow(c / 2.3, k)}
                                                              for k, (n, ink, c, *_rest) in enumerate(rooms)]}]},
                                      {"panels": [{"kind": "split", "key": "where", "title": "Where the money goes", "segments": [
                                          {"label": "Power", "value": 22.48, "ink": "c1", "display": "$22.48"},
                                          {"label": "Standby", "value": 2.80, "ink": "c4", "display": "$2.80"},
                                          {"label": "Bulbs", "value": 2.12, "ink": "c5", "display": "$2.12"}]},
                                                  {"kind": "split", "key": "by-room", "title": "By room", "segments": [
                                          {"label": f"{n} lamp", "value": c, "ink": ink, "display": usd(c)} for n, ink, c, *_r in rooms]}]}]}}
        tile_data = {"kind": "tile", "key": "hours", "label": "Lamp hours", "value": "1.49", "unit": "MWh", "corner": "+16.6%",
                     "series": [1.28 + 0.21 * (i / (days - 1)) ** 1.3 for i in range(days)],
                     "line": "+217 kWh in 30 days · fastest `hall`",
                     "pop": {"title": "Lamp hours", "value": "1.49", "unit": "MWh now",
                             "line": "up 217 kWh (+16.6%) from 1.28 MWh on Nov 18",
                             "aside": {"kind": "note", "key": "fastest", "over": "Fastest", "title": "`hall` +112 kWh"},
                             "rows": [{"panels": [{"kind": "stacked", "key": "grown", "title": "Added since Nov 18, by room",
                                                   "from": "Nov 18", "to": "today", "start": "+0 kWh", "end": "+217 kWh",
                                                   "series": [{"label": n, "ink": ink, "points": grow(g, k)}
                                                              for k, (n, ink, _c, g, *_r) in enumerate(rooms)]}]},
                                      {"panels": [{"kind": "ranked", "key": "growth", "switch": [{"key": "growth", "label": "Growth",
                                          "title": "Growth by room", "rows": [{"label": n, "value": g, "display": f"+{g} kWh", "ink": ink}
                                                                             for n, ink, _c, g, *_r in sorted(rooms, key=lambda r: -r[3])]},
                                          {"key": "cost", "label": "Cost", "title": "Cost by room",
                                           "rows": [{"label": n, "value": c, "display": usd(c), "ink": ink}
                                                    for n, ink, c, *_ in sorted(rooms, key=lambda r: -r[2])]}]}]}]}}
        tile_forgot = {"kind": "tile", "key": "forgotten", "label": "Forgotten", "value": len(forgotten), "unit": "lamps",
                       "tone": "attention", "series": [0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2],
                       "line": "Not switched on in 90+ days · $3.75/mo",
                       "pop": {"title": "Forgotten lamps", "value": len(forgotten), "unit": "forgotten lamps", "tone": "attention",
                               "line": "Together $3.75 a month · no one switched them on in 90+ days",
                               "rows": [{"panels": [{"kind": "lanes", "key": "since", "title": "Days since each lamp was on · dot size = power",
                                                     "max": 240, "zone": {"from": 90, "label": "forgotten after 90 days"},
                                                     "ticks": [{"at": t, "label": f"{t}d"} for t in (0, 30, 60, 90, 120, 180, 240)],
                                                     "rows": [{"label": n, "value": d, "size": s, "ink": ink,
                                                               "display": "not read yet" if d is None else ("today" if d == 0 else f"{d}d")}
                                                              for n, ink, _c, _g, d, s in rooms]}]},
                                        {"panels": [{"kind": "cards", "key": "each", "items": [
                                            {"title": n, "figures": [{"value": d, "line": "days since on", "tone": "attention"},
                                                                     {"value": usd(c), "line": "a month"},
                                                                     {"value": "$3.10" if n == "study" else "—", "line": "saved if removed",
                                                                      "tone": "ok" if n == "study" else None}],
                                             "button": {"label": "Plan it", "primary": True,
                                                        "action": {"key": f"forget-{n}", "label": "Plan it", "plan": {"action": "switch", "lamp": n, "on": False}}}
                                             if n in self.lamps else None,
                                             "line": None if n in self.lamps else "Lena Fischer started removing it Dec 16"}
                                            for n, _i, c, _g, d, _s in forgotten], "line": "From each lamp's own log (on for all 6)."}]}]}}
        checks = ["Fused", "Own circuit", "Earthed", "Shaded"]
        tile_safe = {"kind": "tile", "key": "safety", "label": "Safety", "value": 92, "of": 100,
                     "segments": [{"label": "safe", "tone": "ok"}] * 7 + [{"label": "attention", "tone": "attention"}] * 2,
                     "line": "0 unsafe · 1 shares a circuit",
                     "pop": {"title": "Safety", "value": 92, "unit": "of 100 · low risk", "line": "2 things cost 8 points · nothing unsafe",
                             "aside": {"kind": "split", "key": "score", "title": "Score", "segments": [
                                 {"label": "safe", "value": 92, "tone": "ok", "display": "92"},
                                 {"label": "shared", "value": 5, "tone": "attention", "display": "5"},
                                 {"label": "earth", "value": 3, "tone": "attention", "display": "3"}]},
                             "rows": [{"panels": [{"kind": "segbars", "key": "checks", "title": "Every lamp, four checks each", "names": checks,
                                                   "items": [{"label": n, "tone": "attention" if n in ("kitchen", "attic") else None,
                                                              "segments": [{"label": c, "tone": "attention" if (n, c) in (("kitchen", "Own circuit"), ("attic", "Earthed")) else "ok"}
                                                                           for c in checks]} for n, *_r in rooms]}]},
                                      {"panels": [{"kind": "figures", "key": "lowers", "title": "What lowers the score", "rows": [
                                          {"label": "Shares a circuit", "line": "kitchen · with the oven", "figure": "-5", "tone": "attention",
                                           "button": {"label": "Review", "open": "/v1/pages/lamps/kitchen"}},
                                          {"label": "Not earthed", "line": "attic · changed by hand 15h ago", "figure": "-3", "tone": "attention",
                                           "button": {"label": "Repair plan", "action": {"key": "repair-hall", "label": "Repair plan",
                                                                                          "plan": {"action": "switch", "lamp": "hall", "on": True}}}}]}]}]}}
        cost_trend = {"kind": "hero", "key": "cost-trend", "label": "Cost trend", "value": "$27.40", "unit": "a month at today's rate",
                      "number": False,   # the tile above has it; an older console draws it here too
                      "legend": "Actual", "range": "30d",
                      "ranges": [{"key": k, "label": k.upper(), "line": "Forecast $29 by Dec 31 · 48% of the $60 budget",
                                  "series": ([round(20 + 3.1 * i / 60, 2) for i in range(60)] + rate)[-n:], "from": f"{n} days ago", "to": "today",
                                  "forecast": {"points": [round(rate[-1] + 0.12 * (i + 1), 2) for i in range(14)],
                                               "label": "Forecast", "end": "$29 by Dec 31"}}
                                 for k, n in (("7d", 7), ("30d", 30), ("90d", 90))],
                      "status": {"segments": [{"label": n, "ink": ink} for n, ink, *_ in rooms],
                                 "over": "Biggest change", "title": "`hall` +$2.90", "line": "86 kWh more in the evenings"}}
        save = {"kind": "figures", "key": "save", "title": "Save money", "corner": "$11.20 / mo", "corner_tone": "ok",
                "rows": [{"label": "Switch off a forgotten lamp", "line": "`study` · not on in 140 days", "figure": "$3.10", "tone": "ok",
                          "button": {"label": "Plan it", "primary": True,
                                     "action": {"key": "save-study", "label": "Plan it", "plan": {"action": "switch", "lamp": "study", "on": False}}}},
                         {"label": "Dim the kitchen after 23:00", "line": "`kitchen` · 313 h a month", "figure": "$3.29", "tone": "ok",
                          "button": {"label": "Plan it", "action": {"key": "save-kitchen", "label": "Plan it",
                                                                     "plan": {"action": "switch", "lamp": "kitchen", "on": False}}}}],
                "line": "Each plan shows what changes and asks first."}
        traffic = {"kind": "bars", "key": "traffic", "title": "Switches · last 24 hours", "corner": "Live",
                   "views": [{"readouts": [{"value": "41,451", "line": "switches · 0.8% refused"},
                                           {"value": "23.6", "unit": "kWh", "line": "used · $2.12"},
                                           {"value": 42, "unit": "ms", "line": "to answer"}],
                              "columns": [{"label": f"{h:02d}:00", "parts": [{"label": "On", "value": a, "ink": "c1"},
                                                                              {"label": "Off", "value": b, "ink": "c2"},
                                                                              {"label": "Refused", "value": 30 if bad else 0, "tone": "broken"}]}
                                          for h, (a, b, bad) in enumerate(hours)],
                              "axis": ["yesterday 21:00", "09:00", "now"],
                              "legend": [{"label": "On", "ink": "c1"}, {"label": "Off", "ink": "c2"}, {"label": "Refused", "tone": "broken"}],
                              "line": "On for 1 of 3 lamps"}]}
        events = {"kind": "events", "key": "recent", "title": "Recent activity", "corner": "90 days",
                  "items": [{"text": "Priya Nair switched on the timer for `kitchen`", "at": _iso(time.time() - 2 * 3600), "tone": "ok"},
                            {"text": "Dimmer turned off by hand (not through the console) on `attic`", "at": _iso(time.time() - 9 * 3600), "tone": "attention"},
                            {"text": "Set night limit for `hall`", "at": _iso(time.time() - 3 * 86400), "tone": "ok"}]}
        hist = {"kind": "bars", "key": "history", "title": "History",
                "switches": [{"key": "metric", "label": "Measure", "items": [{"key": "power", "label": "Power"}, {"key": "cost", "label": "Cost"}]},
                             {"key": "range", "label": "Range", "pick": "1y", "items": [{"key": "90d", "label": "90d"}, {"key": "1y", "label": "1y"}]}],
                "views": [view(m, r) for m in ("power", "cost") for r in ("90d", "1y")]}
        return {"contract": "v1", "kind": "summary", "title": "Energy", "example": True,
                "month_report": {"source": sample_months.SOURCE}, "own_lists": sample_own_lists.OWN_LISTS, "links": [sample_rooms.LINK],
                "line": "6 lamps · 1.49 MWh · forecast $29 this month of a $60 budget",
                "head": {"check": {"text": "1 lamp off its setting", "tone": "attention", "details": "the hall lamp is off; tap for the plan",
                                   "action": {"key": "repair", "label": "Repair plan", "plan": {"action": "switch", "lamp": "hall", "on": True}}},
                         "fresh": {"text": "Readings as of this morning"}},
                # The page's own old list: an older console draws it, this one draws Needs you in its place.
                "needs_first": {},
                "board": [{"panels": [{"kind": "figures", "key": "old-needs", "title": "Needs you", "old_needs": True, "rows": [
                              {"label": n["title"], "line": n["why"], "tone": "attention"} for n in self.needs()]}]},
                          {"panels": [tile_cost, tile_data, tile_forgot, tile_safe]},
                          {"panels": [cost_trend, save], "widths": [2, 1]},
                          {"panels": [traffic, events], "widths": [3, 2]},
                          *self.health_rows(),
                          {"panels": [hist]},
                          {"panels": [{"kind": "stat", "key": "estimate", "label": "Estimated bill", "value": "$29", "of": "$60",
                                       "meter": {"value": 29, "of": 60}, "change": {"direction": "up", "label": "$4.30 since last month"}},
                                      {"kind": "trend", "key": "usage", "title": "Power use",
                                       "items": [{"title": "Daily consumption", "series": [42, 38, 51, 49, 56, 44, 50]}],
                                       "paid": {"price": "About 4 kWh a month", "line": "For each additional lamp",
                                                "button": {"label": "Add lamp", "action": {"key": "new", "label": "Add lamp",
                                                                                          "form": "/v1/forms/lamp"}}}}]}]}

    # Charts over time: made-up readings for any window the console asks for, from the same functions of
    # time, so zooming agrees with the range.
    CHART_RANGES = {"1h": 3600, "6h": 21600, "24h": 86400, "7d": 604800, "30d": 2592000, "90d": 7776000}

    def charts_window(self, query: dict[str, str]) -> tuple[float, float, str | None]:
        """(from, to, range) for the charts: the window asked for, else the range that ends now, 24 hours when none is named. The range is None
        for a window of the person's own."""
        now = time.time()
        a, b = _parse_iso(query.get("from")), _parse_iso(query.get("to"))
        if a is not None and b is not None and b > a:
            b = min(b, now)
            a = max(a, now - 400 * 86400, b - 400 * 86400)
            if b - a >= 60:
                return a, b, None
        r = query.get("range") if query.get("range") in self.CHART_RANGES else "24h"
        # The readings step once a minute, as a real tool's do: a window ending at this very moment would move every point, so
        # two reads seconds apart would show other figures (an axis label going from 0.91 to 0.9).
        now = now // 60 * 60
        return now - self.CHART_RANGES[r], now, r

    def charts_page(self, query: dict[str, str]) -> dict[str, Any]:
        """The charts over time behind the Health cards, for the window or range asked for."""
        a, b, rng = self.charts_window(query)
        now = b if rng else time.time() // 60 * 60
        day = 86400
        recorded = now - 28 * day          # switch numbers turned on 28 days ago
        spike = now - 9.4 * 3600           # refused switches jumped for 20 minutes
        hub_off = (now - 20 * 3600, now - 19.3 * 3600)   # the house hub was offline

        def off(t: float) -> bool:
            return hub_off[0] <= t <= hub_off[1]

        def wave(t: float, s: float) -> float:
            return math.sin(t / 977 * s) * 0.5 + math.sin(t / 311 * s + 1) * 0.3 + math.sin(t / 5003 * s + 2) * 0.2

        def bump(t: float) -> float:
            h = (t % day) / 3600
            return math.exp(-((h - 19) ** 2) / 10)

        gens: list[tuple[dict[str, Any], Any]] = [
            ({"key": "switches", "label": "Switches a minute", "since": _iso(recorded)},
             lambda t: max(0.5, 3 + 9 * bump(t) + 1.5 * wave(t, 1))),
            ({"key": "refused", "label": "Refused", "unit": "%", "warn": 2, "since": _iso(recorded)},
             lambda t: 6.0 if abs(spike - t) < 600 else max(0.0, 0.7 + 0.35 * wave(t, 2))),
            ({"key": "answer", "label": "Answer time, typical", "unit": "ms", "since": _iso(recorded)},
             lambda t: max(6.0, 16 + 9 * bump(t) + 5 * wave(t, 3))),
            ({"key": "power", "label": "Power drawn", "unit": "kW"},
             lambda t: max(0.05, 0.4 + 1.6 * bump(t) + 0.2 * wave(t, 4))),
            ({"key": "healthy", "label": "Bulbs healthy", "unit": "%", "top": 100},
             lambda t: 92.0 if now - t > 61 * day else 100.0),
            ({"key": "hot", "label": "Running hot", "unit": "%", "warn": 15},
             lambda t: 6.2 if now - t < 2 * day else 7.4 - 0.012 * ((now - t) // day - 2)),
            ({"key": "lag", "label": "Timer lag", "unit": "s"},
             lambda t: max(0.0, 1.2 + 0.4 * wave(t, 5))),
            ({"key": "spares", "label": "Spare bulbs", "ink": "warn",
              "line": "Counted each morning"},
             lambda t: float(max(1, 6 - int((now - t) // (15 * day)) % 6))),
        ]
        span = b - a
        n = int(min(300, max(60, span // 60)))
        step = span / n
        metrics = []
        for meta, gen in gens:
            since = _parse_iso(meta.get("since"))
            pts: list[list[Any]] = []
            for i in range(n + 1):
                t = a + i * step
                if off(t) or (since is not None and t < since):
                    pts.append([_iso(t), None])
                    continue
                if step > 3600:   # longer ranges plot averages
                    vals = [gen(t + (j - 6) * step / 12) for j in range(12) if not off(t + (j - 6) * step / 12)]
                    v = sum(vals) / len(vals) if vals else None
                else:
                    v = gen(t)
                pts.append([_iso(t), None if v is None else round(v, 3)])
            metrics.append({**meta, "points": pts})
        events = [
            {"at": _iso(spike), "text": "Refused switches jumped to 6% for 20 minutes",
             "line": "`hall` · a timer used an old code", "tone": "attention"},
            {"at": _iso(hub_off[0]), "text": "The house hub was offline for 40 minutes", "line": "no readings", "tone": "attention"},
            {"at": _iso(now - 2 * day - 4 * 3600), "text": "Night limit set for `hall`", "line": "planned and confirmed in the console",
             "tone": "ok"},
            {"at": _iso(now - 16 * day), "text": "Lamp `garden` added", "ink": "c3"},
            {"at": _iso(now - 28 * day), "text": "Switch numbers turned on", "line": "about $1.20 a month", "ink": "c1"},
            {"at": _iso(now - 61 * day), "text": "New bulbs in `attic` and `cellar`", "tone": "ok"},
        ]
        first = int(a // day) * day + 18 * 3600
        events += [{"at": _iso(t), "text": "Lamps switched on for the evening", "routine": True, "ink": "muted"}
                   for t in range(int(first), int(b) + 1, day) if a <= t <= b]
        doc: dict[str, Any] = {"contract": "v1", "kind": "charts", "title": "Lamps · all rooms", "example": True,
                               "line": "switch numbers since 28 days ago · bulbs counted each morning · kept 15 months",
                               "from": _iso(a), "to": _iso(b), "off_word": "the hub was offline",
                               "metrics": metrics, "events": events}
        if rng:
            doc["range"] = rng
        return doc

    def health_rows(self) -> list[dict[str, Any]]:
        """Health KPI cards for the Energy tab: row 1 use, row 2 the lamps' own health; each opens the charts."""
        def kpi(key: str, label: str, value: Any, unit: str | None, line: str, seed: float, warn: float | None = None,
                tone: str | None = None) -> dict[str, Any]:
            series = [round(0.5 + 0.22 * math.sin(i * seed * 0.37) + 0.14 * math.sin(i * seed * 1.9 + 1) + (0.2 if 18 < i < 23 else 0), 3)
                      for i in range(32)]
            k: dict[str, Any] = {"key": key, "label": label, "value": value, "line": line, "series": series}
            if unit:
                k["unit"] = unit
            if warn is not None:
                k["warn"] = warn
            if tone:
                k["tone"] = tone
            return k
        charts = "/v1/pages/energy/charts"
        return [
            {"panels": [{"kind": "kpis", "key": "health-use", "title": "Health · use", "charts": charts, "charts_title": "Lamps · all rooms",
                         "note": "last 24 hours · switch numbers on for 1 of 3 lamps · dashed line = when we warn",
                         "items": [kpi("switches", "Switches a minute", 9, None, "peak 14 · 3,120 today", 0.7),
                                   kpi("refused", "Refused", "0.8", "%", "timer errors 0.01% · warn over 2%", 1.3, warn=0.85),
                                   kpi("answer", "Answer time, typical", 18, "ms", "slowest 1 in 20: 92 ms", 2.1),
                                   kpi("power", "Power drawn", "1.2", "kW", "today · $2.12 a day at this rate", 0.9)]}]},
            {"panels": [{"kind": "kpis", "key": "health-lamps", "title": "Health · lamps", "charts": charts, "button": False,
                         "charts_title": "Lamps · all rooms", "note": "all 6 lamps · counted each morning",
                         "items": [kpi("healthy", "Bulbs healthy", 100, "%", "6 of 6 lamps", 1.0),
                                   kpi("hot", "Running hot", "6.2", "%", "of hours · warn over 15%", 0.5, warn=0.8),
                                   kpi("lag", "Timer lag", "1.2", "s", "typical, all timers", 1.7),
                                   kpi("spares", "Spare bulbs", 2, None, "order more under 3", 2.6, warn=0.7, tone="attention")]}]},
        ]

    def timeline(self) -> dict[str, Any]:
        """The last 24 hours of the made-up house, one lane per room; time in no span is idle."""
        now = time.time()
        span = lambda a, b, what, ink="accent": {"from": _iso(now - a * 3600), "to": _iso(now - b * 3600), "what": what, "ink": ink}  # noqa: E731
        return {"title": "Lamps, last 24 hours",
                "lanes": [{"key": "hall", "label": "Hall", "ink": "accent",
                           "spans": [span(23, 21.5, "On"), span(7, 3.2, "On"), span(3.2, 3.1, "Switched off by hand", "pink")]},
                          {"key": "kitchen", "label": "Kitchen", "ink": "teal",
                           "spans": [span(17, 14, "On", "teal"), span(6.5, 0, "On", "teal")]},
                          {"key": "check", "label": "Lamp check", "ink": "blue",
                           "spans": [span(12.1, 12, "Nightly check", "blue"), span(0.05, 0, "Running now", "blue")]}],
                "totals": [{"label": "Lamp hours", "value": "13.9 h"}, {"label": "Checks", "value": 2}]}

    def agent_page(self) -> dict[str, Any]:
        """The lamp check's page for the console's agent template: summary parts, How it works and its runs."""
        off = len(self.off())
        return {"contract": "v1", "kind": "summary", "title": "Lamp check", "example": True,
                "line": "Asks every lamp whether it answers, each night at 03:00 and when started by hand.",
                "cards": [{"label": "Lamps answering", "value": len(self.lamps), "of": len(self.lamps)},
                          {"label": "Lamps off", "value": off, "tone": "attention" if off else "ok"},
                          {"label": "Runs this week", "value": 8, "series": [1, 1, 1, 1, 2, 1, 1]}],
                "how": {"steps": [{"title": "Wake up", "line": "At 03:00, or when someone starts it."},
                                  {"title": "Ask each lamp", "line": "One call per lamp; a lamp that does not answer in 5 seconds is noted."},
                                  {"title": "Note lamps left off", "line": "An off lamp becomes a Needs you question."},
                                  {"title": "Write the result", "line": "One line in Activity and a health check."}],
                          "never": ["Switches a lamp on or off by itself.", "Orders bulbs.", "Reads anything outside the house."]},
                "runs": [{"key": "now", "title": "Started by hand", "status": "Running", "tone": "ok", "running": True,
                          "at": _iso(time.time() - 180), "peek": "/v1/pages/agents/lamp-check/runs/now"},
                         {"key": "nightly", "title": "Nightly check", "status": "Done: every lamp answered", "tone": "ok",
                          "at": "2026-12-15T03:00:00Z", "peek": "/v1/pages/agents/lamp-check/runs/nightly"}],
                "activity": [{"at": "2026-12-15T03:00:00Z", "what": "Nightly check: every lamp answered", "tone": "ok"},
                             {"at": "2026-12-14T03:00:00Z", "what": "Nightly check: the hall lamp was off", "tone": "attention"}]}

    def peek_page(self, run: str) -> dict[str, Any] | None:
        """What a run is doing right now (Peek): a short log; the running one moves on every 2 seconds."""
        steps = ["Woke up (started by hand)"] + [f"Asked the {v['room'].lower()} lamp: {'on' if v['on'] else 'off'}"
                                                   for v in self.lamps.values()] + ["Wrote the result"]
        if run == "nightly":
            return {"contract": "v1", "kind": "detail", "title": "Nightly check", "status": "Done", "tone": "ok",
                    "running": False, "log": [{"at": "2026-12-15T03:00:0%dZ" % min(i, 9), "text": s} for i, s in enumerate(steps)]}
        if run != "now":
            return None
        shown = 1 + int(time.time() // 2) % len(steps)
        return {"contract": "v1", "kind": "detail", "title": "Started by hand", "status": "Running", "tone": "ok",
                "running": True, "log": [{"text": s} for s in steps[:shown]]}

    def dashboard(self) -> dict[str, Any]:
        """The dashboard parts of the overview (contract section 4): made-up readings for the last fourteen days."""
        days = [f"2026-12-{d:02d}" for d in range(1, 15)]
        watts = [42, 44, 41, 47, 52, 50, 49, 55, 61, 58, 57, 63, 66, 64]
        hours = [5, 6, 5, 7, 8, 7, 7, 8, 9, 9, 8, 10, 11, 10]
        return {"example": True,
                "charts": [{"key": "power", "title": "Power used", "unit": "W", "window": "Daily average, last 14 days",
                            "series": [{"label": "All lamps", "points": [[d, v] for d, v in zip(days, watts)]}],
                            "limit": {"value": 70, "label": "Limit"}},
                           {"key": "hours", "title": "Hours on", "unit": "h", "kind": "bar", "window": "Per day, last 14 days",
                            "series": [{"label": "Hall", "points": [[d, v // 2] for d, v in zip(days, hours)]},
                                       {"label": "Kitchen", "points": [[d, v - v // 2] for d, v in zip(days, hours)]}]}],
                "checks": [{"label": "Bulbs answer", "tone": "ok", "line": "Every lamp answered the last check.", "at": "2026-12-15T03:00:00Z"},
                           {"label": "Lamps left on", "tone": "attention" if self.off() else "ok",
                            "line": "One lamp is off and may need a new bulb." if self.off() else "Nothing left on overnight.",
                            "at": "2026-12-15T03:00:00Z", "details": "lamp-check nightly"}],
                "activity": [{"at": "2026-12-14T21:10:00Z", "what": "Hall lamp switched off", "tone": "attention"},
                             {"at": "2026-12-14T18:02:00Z", "what": "Kitchen lamp switched on", "tone": "ok"},
                             {"at": "2026-12-13T09:30:00Z", "what": "Lamp check ran: all answered", "tone": "ok"}]}

    def form(self) -> dict[str, Any]:
        """The form New lamp, with most of the field kinds and layout hints a form can have."""
        # Layout hints (contract section 4, "Form layout"): the name preview, chips, groups and More options.
        return {"contract": "v1", "kind": "form", "title": "New lamp",
                "line": "Every lamp gets a timer, a dimmer and a night limit.",
                "chips": ["Timer", "Dimmer", {"label": "Night limit", "details": "never above 30% after 23:00"}],
                "fields": [{"key": "room", "label": "Room", "kind": "choice", "required": True, "allow_other": True, "search": True,
                            "group": "Where",
                            "placeholder": "Search rooms",
                            "choices": [{"value": r, "label": r.capitalize()} for r in
                                        ("attic", "bathroom", "bedroom", "cellar", "garage", "garden", "landing", "study")],
                            "help": "Pick a room, or type one word, like attic.",
                            # One link beside the help (contract section 4, "A link beside a field's help"): only a
                            # page of AWS's own console is drawn as a link, and nothing is asked of it until it is pressed.
                            "help_link": {"label": "Open the AWS console", "url": "https://console.aws.amazon.com/"}},
                           {"key": "floor", "label": "Floor", "kind": "choice", "group": "Where", "default": "ground",
                            "choices": [{"value": f, "label": f} for f in ("ground", "first", "top")]},
                           {"key": "bulb", "label": "Bulb", "kind": "choice", "group": "Light", "default": "led",
                            "group_line": "The bulb is ordered with the lamp.",
                            "choices": [{"value": "led", "label": "LED"}, {"value": "filament", "label": "Filament"}]},
                           {"key": "timer", "label": "Timer", "kind": "choice", "group": "Light", "required": True,
                            "choices": [{"value": "on", "label": "On (every lamp)"}], "help": "Off at midnight unless asked."},
                           {"key": "notes", "label": "Notes for the electrician", "kind": "text", "more": True,
                            "placeholder": "For example: use the old socket"},
                           {"key": "name", "label": "Lamp name", "kind": "text", "suggest": "{room}-{floor}-lamp",
                            "help": "Filled in from the room and floor; change it to name the lamp yourself."},
                           {"key": "tags", "label": "Tags", "kind": "list", "pairs": True, "default": "colour=",
                            "help": "A tag is a label like colour = warm. One per line, like colour=warm.",
                            "hint": "A tag is a label like colour = warm. Value can be left empty.",
                            "rows": [{"key": "Room", "value": "", "locked": True, "from": "room"},
                                     {"key": "colour", "value": "", "locked": True, "choices": ["warm", "cool", "daylight"]}],
                            "quick_keys": ["floor", "owner", "colour"], "add_label": "Add tag", "key_label": "Key", "value_label": "Value",
                            "group": "Tags"}],
                "submit": {"label": "Show the plan", "plan": {"action": "create"}}}

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """(status, answer) to POST /v1/plan: hands it to the part whose action it is, else plans a change of a lamp. Changes nothing."""
        action = body.get("action")
        if action in self.own_page.actions:
            return self.own_page.plan(body)
        if action == "create":
            fields = body.get("fields") or {}
            if not isinstance(fields, dict) or not isinstance(fields.get("tags") or [], list):
                return 422, {"message": "Check the form: its answers did not come as the form asked."}
            room = str(fields.get("room", "")).strip().lower()
            if not room_word(room):
                return 422, {"message": "Check the room.", "problems": {"room": "one word, letters only"}}
            if room in self.lamps:
                return 422, {"message": "Check the room.", "problems": {"room": "that room has a lamp already"}}
            tags = [t for t in (fields.get("tags") or []) if isinstance(t, dict)]
            words = ", ".join(f"{t.get('key')}={t.get('value', '')}" for t in tags if t.get("key") != "Room")
            return 200, {"status": "planned", "plan": {"action": "create", "lamp": room},
                         "summary": [f"1. Add a lamp in the {room}", "2. Switch it on"] + ([f"3. Tag it: {words}"] if words else []),
                         "confirm_name": None}
        if action in NEW_FAN_ACTIONS:
            return self.new_fan.plan(body, set(self.fans))
        if action == sample_calm.ACTION:
            return sample_calm.plan(body, set(self.fans))
        if action == sample_tags.ACTION:
            return sample_tags.plan(body)
        if isinstance(action, str) and action.startswith("fan-"):
            return self.fan_plan(action, body.get("fan"), body.get("confirm"))
        if action in RECORDS_ACTIONS:
            return self.records.plan(body)
        if action in CLEAN_UP_ACTIONS:
            return self.clean_up.plan(body)
        if action == SAVE_QUERY:
            return self.queries.plan(body)
        if isinstance(action, str) and action.startswith("motor-"):
            return self.motors.plan(body)
        if action in TIMES_ACTIONS:
            return self.times.plan(body)
        if (cards := self.pause.plan(body)) is not None:
            return cards
        lamp = body.get("lamp")
        if not isinstance(lamp, str) or lamp not in self.lamps:
            return 404, {"message": "No such lamp."}
        if action == "switch":
            word = "on" if body.get("on") else "off"
            if self.lamps[lamp]["on"] == bool(body.get("on")):
                return 200, {"status": "nothing to do"}
            return 200, {"status": "planned", "plan": {"action": "switch", "lamp": lamp, "on": bool(body.get("on"))},
                         "summary": f"Switch the {lamp} lamp {word}", "confirm_name": None}
        if action == "remove":
            return 200, {"status": "planned", "plan": {"action": "remove", "lamp": lamp}, "summary": f"Remove the {lamp} lamp",
                         "confirm_name": lamp}
        return 422, {"message": "Unknown change."}

    def apply(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """(status, answer) to POST /v1/apply: makes the change in memory. Each part checks the plan again, as the console could send anything."""
        p = body.get("plan")
        if isinstance(p, dict) and p.get("action") == SAVE_QUERY:
            return self.queries.apply(p)
        if isinstance(p, dict) and p.get("action") in NEW_FAN_ACTIONS:
            return self.new_fan.apply(p, self.fans)
        if isinstance(p, dict) and p.get("action") in self.own_page.actions:
            return self.own_page.apply(p, body.get("confirm"))
        if isinstance(p, dict) and p.get("action") == sample_calm.ACTION:
            return sample_calm.apply(p, body.get("confirm"))
        if isinstance(p, dict) and p.get("action") == sample_tags.ACTION:
            return sample_tags.apply()
        if isinstance(p, dict) and isinstance(p.get("action"), str) and p["action"].startswith("fan-"):
            return self.fan_apply(p, body.get("confirm"))
        if isinstance(p, dict) and p.get("action") in RECORDS_ACTIONS:
            return self.records.apply(p)
        if isinstance(p, dict) and p.get("action") in CLEAN_UP_ACTIONS:
            return self.clean_up.apply(p, body.get("confirm"))
        if isinstance(p, dict) and isinstance(p.get("action"), str) and p["action"].startswith("motor-"):
            return self.motors.apply(p)
        if isinstance(p, dict) and p.get("action") in TIMES_ACTIONS:
            return self.times.apply(p)
        if (cards := self.pause.apply(p)) is not None:
            return cards
        if not isinstance(p, dict) or not isinstance(p.get("lamp"), str):
            return 422, {"message": "Not a plan this tool made."}
        with self.lock:
            if p.get("action") == "create" and room_word(p["lamp"]):
                # Applied twice (or planned before someone else added it): the lamp that is there stays as it is.
                if p["lamp"] in self.lamps:
                    return 409, {"message": "That room has a lamp already: nothing changed."}
                self.lamps[p["lamp"]] = {"room": p["lamp"].title(), "on": True, "bulb": f"lamp-{p['lamp']}-01"}
            elif p.get("action") in ("switch", "remove") and p["lamp"] not in self.lamps:
                return 409, {"message": "That lamp is gone: someone removed it after this plan was made. Nothing changed."}
            elif p.get("action") == "switch":
                if self.lamps[p["lamp"]]["on"] == bool(p.get("on")):
                    return 409, {"message": f"The {p['lamp']} lamp is {'on' if p.get('on') else 'off'} already: someone switched it "
                                            "after this plan was made. Nothing changed."}
                self.lamps[p["lamp"]]["on"] = bool(p.get("on"))
            elif p.get("action") == "remove":
                if body.get("confirm") != p["lamp"]:
                    return 422, {"message": "Type the lamp's name to confirm.", "problems": {"confirm": "type the name"}}
                del self.lamps[p["lamp"]]
            else:
                return 422, {"message": "Not a plan this tool made."}
        return 200, {"status": "done", "result": {"read_back": "as planned"}}


def tool_router(state: Lamps, token: str, base_url: str) -> APIRouter:
    """The stand-in tool's /v1/ service. Everybody who is signed in may do everything here."""
    r = open_router(lambda: state.manifest(base_url))
    door = Door(token, state.tool_id)
    person, refusal = door.person, door.signed_in

    @r.get("/v1/status")
    def status(request: Request) -> Any:
        return refusal(request) or state.status()

    @r.get("/v1/needs")
    def needs(request: Request) -> Any:
        return refusal(request) or {"items": state.needs()}

    @r.post("/v1/needs/{item}/answer")
    async def answer(item: str, request: Request) -> Any:
        def make(body: dict[str, Any]) -> Made:
            # An item no longer in the list (answered already, or the lamp is on again) is gone: 410, as the contract says.
            open_item = next((n for n in state.needs() if n["id"] == item), None)
            if open_item is None:
                return 410, {"message": "This question is no longer open."}
            # Only the item's own choices (the console checks this too; the tool does not rely on it).
            if body.get("choice") not in [c["key"] for c in open_item["choices"]]:
                return 422, {"message": "Pick one of the question's choices."}
            if item.startswith("settings:"):
                return 200, state.answer_setting(item.split(":", 1)[1], body.get("choice"))
            lamp = item.split(":", 1)[-1]
            if body.get("choice") == "on" and lamp in state.lamps:
                return 200, {"status": "plan", "plan": {"action": "switch", "lamp": lamp, "on": True},
                             "summary": f"Switch the {lamp} lamp on", "confirm_name": None}
            state.snoozed.add(item)
            return 200, {"status": "snoozed"}
        return await change(request, refusal, make)

    @r.get("/v1/agents")
    def agents(request: Request) -> Any:
        no = refusal(request)
        if no:
            return no
        tone = "attention" if state.off() else "ok"
        return {"agents": [{"key": "lamp-check", "tone": tone, "line": state.status()["line"], "last_run": "2026-12-15T03:00:00Z", "next_run": None}]}

    @r.get("/v1/pages/{key:path}")
    def page(key: str, request: Request) -> Any:
        no = refusal(request)
        if no:
            return no
        if key.startswith("csv/follow/"):
            return answered(state.records.file(key.removeprefix("csv/follow/"), request.query_params.multi_items()))
        if key.startswith("csv/"):
            return answered(sample_files.answer(state, key[4:], request.query_params.multi_items()))
        if key == sample_months.KEY:
            return answered(sample_months.energy(state, request.query_params.get("month")))
        return found(state.page(key, dict(request.query_params)))

    @r.post("/v1/pages/chat/send")
    async def chat_send(request: Request) -> Any:
        return await change(request, refusal, state.chat_send)

    @r.post("/v1/query/{call}")
    async def query_send(call: str, request: Request) -> Any:
        def make(body: dict[str, Any]) -> Made:
            if call == "check" and isinstance(body.get("text"), str):
                return 200, look_at_query(body["text"])
            who = person(request)
            return state.queries.run(who["id"], body) if call == "run" and who else (404, NO_PAGE)
        return await change(request, refusal, make)

    @r.get("/v1/query/runs/{run}")
    def query_run(run: str, request: Request) -> Any:
        who = person(request)
        return answered(state.queries.ran(who["id"], run, request.query_params.get("page", "1"))) if who else refusal(request)

    @r.post("/v1/query/runs/{run}/stop")
    def query_stop(run: str, request: Request) -> Any:
        who = person(request)
        return answered(state.queries.ran(who["id"], run, stop=True)) if who else refusal(request)

    @r.get("/v1/user-self-service")
    @r.get("/v1/my-access")  # the older address, with the same checks
    def end_user_services(request: Request) -> Any:
        who = person(request)
        if not who:
            return refusal(request)
        from .sample_costs import access
        return found(access(who["id"]) if state.tool_id == TOOL_ID else None)

    @r.get("/v1/tags")
    def tags_used(request: Request) -> Any:
        return refusal(request) or found(sample_tags.used() if state.tool_id == TOOL_ID else None)

    @r.get("/v1/settings")
    def settings(request: Request) -> Any:
        return refusal(request) or state.settings_doc()

    @r.get("/v1/settings/{part}")
    def settings_part(part: str, request: Request) -> Any:
        """Lamps sends its page as `kind: "settings"` (sample_settings.py), Garden as rows (sample_records.py): one address, one shape a tool."""
        no = refusal(request)
        if no:
            return no
        if part == "page" and state.tool_id == TOOL_ID:
            return state.own_page.page(dict(request.query_params))
        return found(state.records.settings(part), {"message": "no such settings"})

    @r.put("/v1/settings")
    async def settings_save(request: Request) -> Any:
        return await change(request, refusal, state.save_settings)

    @r.get("/v1/forms/{key}")
    def form(key: str, request: Request) -> Any:
        no = refusal(request)
        if no:
            return no
        shown = dict(request.query_params)
        doc = (state.form() if key == "lamp" else state.times.form(shown.get("lamp", "")) if key == "lamp-times"
               else state.times.form_several(shown) if key == "lamp-times-several"
               else state.own_page.form(key) if key.startswith("page-")
               else sample_calm.form() if key == "new-fan-calm"
               else sample_tags.form(shown.get("id")) if key == "tags" and state.tool_id == TOOL_ID
               else state.clean_up.form(shown) if key == CLEAN_UP
               else state.queries.form(key) if key.startswith(SAVE_QUERY)
               else state.new_fan.form(key, shown) or state.pause.form(key, shown.get("show")))
        return found(doc or None, {"message": "no such form"})

    @r.post("/v1/plan")
    async def plan(request: Request) -> Any:
        return await change(request, refusal, state.plan)

    @r.post("/v1/apply")
    async def apply(request: Request) -> Any:
        return await change(request, refusal, state.apply)

    return r


def new_token(folder: Path, tool: str) -> tuple[str, Path]:
    """A fresh token for a made-up tool and its owner-only file."""
    folder.mkdir(parents=True, exist_ok=True)
    token = secrets.token_urlsafe(32)
    tok = folder / f".{tool}.token"
    fd = os.open(tok, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write(token + "\n")
    os.chmod(tok, 0o600)
    return token, tok


def register(folder: Path, reg: dict[str, Any]) -> None:
    """Writes a made-up tool's registration file whole, so the console never reads half of one."""
    tmp = folder / f".{reg['id']}.json.tmp"
    tmp.write_text(json.dumps(reg))
    os.chmod(tmp, 0o600)
    tmp.replace(folder / f"{reg['id']}.json")


def mount(app: FastAPI, folder: Path, port: int, tool_id: str, at: str, router: Callable[[str, str], APIRouter]) -> None:
    """Puts a made-up tool under its address and registers it in the plug-ins folder (owner-only token file), as a real one would be.
    router: makes the tool's addresses from its token and its own address."""
    token, tok = new_token(folder, tool_id)
    base = f"http://127.0.0.1:{port}{at}"
    app.include_router(router(token, base), prefix=at)
    register(folder, {"id": tool_id, "base_url": base, "manifest": "/v1/plugin.json", "token_file": str(tok)})


def mount_unless_taken(app: FastAPI, folder: Path, port: int, tool_id: str, at: str, make: Callable[[], State],
                       router: Callable[[State, str, str], APIRouter]) -> State | None:
    """The same for a made-up tool under a real tool's id. None: a registration that is not the sample's own is in this folder; it is left as it is."""
    if others_file(folder, tool_id):
        return None
    state = make()
    mount(app, folder, port, tool_id, at, lambda token, base: router(state, token, base))
    return state


def install(app: FastAPI, folder: Path, port: int, team_role: str) -> Lamps:
    """Lamps at /sample-tool. Its id is no real tool's, so an earlier registration is always the sample's own to write again."""
    state = Lamps(team_role)
    mount(app, folder, port, TOOL_ID, "/sample-tool", lambda token, base: tool_router(state, token, base))
    return state


# The addresses the made-up tools are registered at (any port: an earlier run may have used another).
SAMPLE_ADDRESS = re.compile(r"http://127\.0\.0\.1:\d{1,5}/sample-tool(-garden|-costs|-glue|/ec2|-redshift)?")


def others_file(folder: Path, tool_id: str) -> bool:
    """Whether a registration under this id is in the folder that is not the sample's own, or can't be read: it is left as it is."""
    file = folder / f"{tool_id}.json"
    if not file.exists():
        return False
    try:
        old = json_depth.loads(file.read_text()[:4096])
    except (OSError, ValueError):
        return True
    return not isinstance(old, dict) or not SAMPLE_ADDRESS.fullmatch(str(old.get("base_url")))


def unplug_leftovers(folder: Path) -> list[str]:
    """With the sample tool switched off: take out the made-up tools an earlier sample run registered in this folder
    (their own registration and token files only, known by id and address); anyone else's files are left alone."""
    gone = []
    for tid in (TOOL_ID, "garden", LEDGER,   # garden: a made-up tool of earlier versions
                 "ec2", "glue", "redshift"):
        reg = folder / f"{tid}.json"
        try:
            doc = json_depth.loads(reg.read_text()[:4096])
        except (OSError, ValueError):
            continue  # no such file, or not one this console wrote: nothing of the sample's to take out
        if isinstance(doc, dict) and doc.get("id") == tid and isinstance(doc.get("base_url"), str) \
                and SAMPLE_ADDRESS.fullmatch(doc["base_url"]):
            reg.unlink(missing_ok=True)
            (folder / f".{tid}.token").unlink(missing_ok=True)
            gone.append(tid)
    return gone
