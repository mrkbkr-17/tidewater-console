"""Sample mode's Redshift tool: made-up warehouses, for the screens "Which warehouse" and the tool's settings.

A stand-in for the real tool, under the same id and with the same answers (its GET /v1/setup/warehouse and the `screen` of its settings page;
See everyone's queries is in sample_redshift.py, Why is it slow today in sample_redshift_slow.py, a week’s
busy hours in sample_redshift_week.py),
mounted at /sample-tool-redshift and registered by file like Lamps (sample.py). Four warehouses in us-east-1, over two thousand in us-west-2,
none in eu-west-1, and in eu-central-1 AWS does not answer. What someone picks is kept in memory only. Whether it is connected is what sample
mode's Settings > AWS connection says (aws_disconnect.StandIn), so Turn off, Connect again and Disconnect can be tried from both places.
"""

from __future__ import annotations

import threading
from dataclasses import replace
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse

from . import sample, sample_redshift, sample_redshift_week
from .amounts import usd
from .paging import cut, page_number
from .sample_ec2 import standing

TOOL_ID = "redshift"
AT = "/sample-tool-redshift"
ROWS = 8
LAST = "4821"
REGIONS = ("eu-central-1", "eu-west-1", "us-east-1", "us-west-2")
ADMIN_ONLY = "Only an admin of this tool can do this."
EXAMPLE = "Example only. Nothing is changed."
MAY = {"look": ("View", "See costs, queries, people, backups and security checks. Tidewater changes nothing."),
       "basic": ("Operate", "Everything above, plus pause, start, pausing by itself when idle, and taking backups. "
                 "Tidewater does not change your data, who has access, or any setting."),
       "full": ("Manage", "Also make schemas and give access, load files, tidy tables, set queues and limits, "
                "fix security settings and restore a table.")}
NOW_MAY = ("See everything, pause and start the warehouse, also by itself when idle, and take backups. It does not change your data, who has "
           "access, or any setting.")
Row = tuple[str, str, str, str]     # name, size, state, cost


def _many() -> list[Row]:
    out = []
    for i in range(1, 2001):
        n, paused = i % 4 + 1, i % 3 == 0
        out.append((f"team-{i:04d}", f"{n} {'node' if n == 1 else 'nodes'} · ra3.large", "paused" if paused else "running",
                    f"{usd(.54 * n)} an hour{' when it runs' if paused else ''}"))
    return out


FEW: list[Row] = [("archive", "1 node · ra3.large", "paused", "$0.54 an hour when it runs"),
                  ("orders", "1 node · ra3.large", "running", "$0.54 an hour"),
                  ("reporting", "2 nodes · ra3.xlplus", "running", "$2.17 an hour"),
                  ("try-out", "Serverless · 8 RPU", "ready", "Paid only while it works")]
LISTS: dict[str, list[Row]] = {"us-east-1": FEW, "us-west-2": sorted(FEW + _many()), "eu-west-1": []}


def _value(r: Row) -> str:
    return f"{'serverless' if r[1].startswith('Serverless') else 'provisioned'}:{r[0]}"


def other_account() -> dict[str, Any]:
    """The card behind "Not the right account?"."""
    return {"title": "Use another AWS account", "intro": f"Tidewater is connected to the account ending {LAST}. It works in one account at a time.",
            "choices": [{"label": "Start setup again in another account", "line": "You sign in to the right account in AWS, and make the stack there.",
                         "will": [f"This computer forgets its connection to the account ending {LAST}", "Setup starts again at its first step"],
                         "wont": ["Your warehouses in both accounts stay as they are", f"The stack in the account ending {LAST} stays until you delete it in AWS"],
                         "undo": f"Set it up again in the account ending {LAST}.",
                         "details": "Removes this computer’s Redshift sign-in key.\nNothing is sent to AWS.", "button": "Start setup again",
                         "done": f"Disconnected from the account ending {LAST}.", "after": "Setup starts again at its first step.",
                         "call": None, "then": "setup"}]}


class Warehouses:
    """The stand-in's state. link: what sample mode's Settings > AWS connection says of this tool."""

    def __init__(self, team_role: str, link: Callable[[], Any], more: sample_redshift.Redshift | None = None) -> None:
        self.team_role, self.link, self.more = team_role, link, more or sample_redshift.Redshift(team_role)
        self.lock = threading.Lock()
        self.region, self.picked, self.only = "us-east-1", "orders", True
        self.was: Any = None    # where it was connected, for setting it up again after a disconnect

    def manifest(self, base_url: str) -> dict[str, Any]:
        """What the tool says of itself when the console asks: its tabs, its task and its plain settings."""
        return {"contract": "v1", "id": TOOL_ID, "name": "Redshift (sample)", "version": "1.0.0", "section": {"label": "Redshift", "group": "AWS"},
                "base_url": base_url, "tasks": [{"key": "why-slow", "label": "Find out why queries are slow", "line": "What is slowing them down, and what helps.",
                                                 "words": ["performance", "waiting", "speed", "query"], "opens": {"page": "/v1/slow"}}],
                "tabs": [{"key": "redshift-overview", "label": "Overview", "who": ["everyone"],
                                                "page": {"kind": "summary", "source": "/v1/pages/overview"}},
                                               {"key": "redshift-activity", "label": "Queries", "who": ["everyone"], "words": ["sql", "slow"],
                                                "page": {"kind": "summary", "source": "/v1/pages/queries"}}],
                "settings": {"line": "Made up: nothing here reaches a cloud.", "sections": [{"key": "general", "label": "Money", "fields": [
                    {"key": "limit", "label": "Tell me above", "kind": "number", "default": 100, "min": 0, "max": 10000, "unit": "USD a month",
                     "help": "Needs you says so when a month costs more."}]}, sample_redshift_week.GUARD]}}

    def where(self) -> Any:
        """Where it is connected; None while it is not."""
        part = self.link()
        at = part.where() if part is not None else None
        if at is not None:
            self.was = at
        return at

    def page(self, key: str, example: str = "") -> dict[str, Any] | None:
        """A page of the tool. None: there is no such page."""
        with self.lock:
            name = self.picked or "None picked yet"
        if key == "overview":
            return {"kind": "summary", "title": "Overview", "line": "Made-up warehouses, to try the settings with.", "board": [*self.more.slow.line(example), {"panels": [
                {"kind": "stat", "label": "Warehouse", "value": name}, {"kind": "stat", "label": "This month, all in", "value": "$73.06"}]}]}
        if key == "queries":
            return {"kind": "summary", "title": "Queries", "line": "Made-up queries of the warehouse reporting.",
                    "cards": [{"label": "Queries today", "value": "18,204"}, {"label": "Running now", "value": 5}]}
        if key == "warehouses":
            return {"kind": "list", "title": "Your warehouses", "rows": [
                {"key": _value(r), "title": r[0], "status": r[2].capitalize(), "tone": "idle" if r[2] == "paused" else "ok", "line": f"{r[1]} · {r[3]}"}
                for r in FEW]}
        return None

    def listed(self, query: dict[str, str]) -> tuple[int, dict[str, Any]]:
        """The step "Which warehouse?" for one region: the list, none there, or AWS not answering."""
        with self.lock:
            mine, picked = self.region, self.picked
        region, words, state = query.get("region") or mine, (query.get("search") or "").strip(), query.get("state") or "all"
        if region not in REGIONS or state not in ("all", "running", "paused") or not (query.get("page") or "1").isdecimal():
            return 400, {"message": "This list cannot be asked for like that."}
        path = "/v1/setup/warehouse"
        doc: dict[str, Any] = {"title": "Which warehouse?", "example": True, "region": {"label": "Region", "value": region, "choices": list(REGIONS)},
                               "account": {"ends_in": LAST, "line": f"Connected to the AWS account ending {LAST}.",
                                           "other": {"label": "Not the right account?", "card": other_account()}}}
        again = {"key": "again", "primary": True, "call": {"method": "GET", "path": f"{path}?region={region}&fresh=1"}}
        without = {"key": "without", "label": "Finish without one", "call": {"method": "POST", "path": path, "body": {"region": region, "warehouse": None}}}
        if region not in LISTS:
            why = "AWS did not answer in time."
            return 200, {**doc, "state": "wrong", "heading": "AWS did not give the list of warehouses.", "why": why, "details": why,
                         "line": "Tidewater is connected, so nothing is lost. This is often over in a minute.",
                         "buttons": [{**again, "label": "Try again"}, without]}
        rows = LISTS[region]
        if not rows:
            return 200, {**doc, "state": "empty", "heading": f"No warehouse in {region}",
                         "line": "If yours is in another region, pick that region above. If you have none, make one in AWS first. Tidewater does not make "
                                 "one, because a warehouse can cost money from its first minute.",
                         "buttons": [{**again, "label": "Look again"},
                                     {"key": "make", "label": "Make one in AWS",
                                      "url": f"https://{region}.console.aws.amazon.com/redshiftv2/home?region={region}#create-cluster"}, without]}
        fits = [r for r in rows if (state == "all" or (r[2] == "paused") == (state == "paused"))
                and all(w in f"{r[0]} {r[1]}".casefold() for w in words.casefold().split())]
        part = cut(fits, page_number(query.get("page")), ROWS)
        first = next((r for r in rows if region == mine and r[0] == picked), None) or next(r for r in rows if r[2] == "running")
        shown = [{"value": _value(r), "name": r[0], "status": r[2].capitalize(), "tone": "idle" if r[2] == "paused" else "ok", "size": r[1], "cost": r[3],
                  "line": f"{r[1]} · {r[3]}" + (". Tidewater does not start it to read it." if r[2] == "paused" else ""),
                  "now": region == mine and r[0] == picked} for r in part.rows]
        many = len(rows) > ROWS
        return 200, {**doc, "state": "list", "line": f"You have {len(rows):,}. Pick the one to look at first. You can add the others later, under Switch or add.",
                     "notes": [f"Tidewater manages {picked} now. Picking another takes its place."] if picked else [],
                     "search": {"placeholder": f"Search {len(rows):,} warehouses", "words": words} if many else None,
                     "states": [{"value": k, "label": k.capitalize()} for k in ("all", "running", "paused")] if many else [], "state_picked": state,
                     "rows": shown, "picked": {"value": _value(first), "name": first[0]}, "total": len(rows), "matching": len(fits),
                     "nothing": None if fits else {"heading": f"Nothing fits “{words}”.", "line": "Try fewer letters, or All."},
                     "pager": {**part.pager(), "previous_label": "Previous", "next_label": "Next"},
                     "use": {"label": "Use {name}", "note": "Picking one changes nothing in AWS.",
                             "call": {"method": "POST", "path": path, "body": {"region": region, "warehouse": "{value}"}}}}

    def pick(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Takes the picked warehouse, or none, and connects again when the tool was disconnected."""
        region, value = body.get("region"), body.get("warehouse")
        r = next((r for r in LISTS.get(str(region), []) if _value(r) == value), None)
        if value is not None and r is None:
            return 409, {"message": "That warehouse is not on the list any more. Read the list again, then pick one."}
        if self.where() is None and self.was is not None:
            self.link().at = replace(self.was, paused=False)    # set up again
        with self.lock:
            self.region, self.picked = str(region) if region in REGIONS else self.region, r[0] if r else ""
        if r is not None:
            self.more.look_after(r[0], r[2] == "paused")
        if r is None:
            return 200, {"status": "done", "title": "Setup is done", "message": "Setup is done. The pages ask again until a warehouse is picked.",
                         "warehouse": None, "example": True}
        return 200, {"status": "done", "title": "Setup is done", "message": f"Tidewater manages {r[0]}.",
                     "after": "The first numbers show in about a minute.", "warehouse": {"value": value, "name": r[0], "region": region},
                     "inside_left": True, "left": "One step is left inside the warehouse, so that everyone’s queries show.", "example": True, "note": EXAMPLE}

    def only_row(self) -> dict[str, Any]:
        """The switch that keeps the tool to one AWS account."""
        on = self.only
        return {"key": "only", "label": "Only this account", "on": on, "can_change": True, "why": "",
                "line": "On. A sign-in for any other account is refused." if on else "Off. Another sign-in could show another account here.",
                "button": {"label": "Turn off" if on else "Turn on", "call": {"method": "POST", "path": "/v1/setup/only-account", "body": {"on": not on}}}}

    def flip(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Turns that switch."""
        if not isinstance(body.get("on"), bool):
            return 400, {"message": "Send on: true or false"}
        with self.lock:
            self.only = body["on"]
            return 200, {"status": "done", "on": self.only, "line": self.only_row()["line"], "example": True,
                         "message": f"Only the account ending {LAST} is used now." if self.only else "Any account you sign in to can be used now."}

    def screen(self) -> dict[str, Any]:
        """The tool's settings as cards: not connected, off for now, or connected."""
        at = self.where()
        doc: dict[str, Any] = {"title": "Amazon Redshift", "note": None, "example": True}
        if at is None:
            return {**doc, "state": "not-connected", "pill": {"label": "Not connected", "tone": "idle"}, "cards": [
                {"key": "connect", "title": "Connect Amazon Redshift", "line": "See what your warehouse costs, its queries, who can use it, its security and "
                 "its backups. It takes a few minutes and one visit to AWS.", "buttons": [{"label": "Set it up", "goes": "which-warehouse", "primary": True}]}]}
        off = at.paused
        with self.lock:
            name, region, only = self.picked, self.region, self.only_row()
        if off:
            doc["note"] = {"tone": "idle", "title": "Redshift is off for now.",
                           "line": "Tidewater sends nothing to AWS for it. Your warehouses stay as they are, running or paused.",
                           "buttons": [{"label": "Connect again", "primary": True, "call": {"method": "POST", "path": "/v1/setup/connect/resume", "body": {}}}]}
        level: dict[str, Any] = {"key": "level", "label": MAY["basic"][0], "line": NOW_MAY}
        place: dict[str, Any] = {"key": "region", "label": "Region", "line": region}
        if not off:
            place["button"] = {"label": "Change", "goes": "which-warehouse"}
            level["button"] = {"label": "Change", "card": {
                "title": "What Tidewater may do", "intro": f"Now: {MAY['basic'][0]}. You say yes on AWS’s own page. Tidewater can’t give itself more.",
                "picked": "full", "goes": "change-level",
                "choices": [{"value": k, "label": v[0], "line": v[1], "now": k == "basic"} for k, v in MAY.items()]}}
        house = {"key": "warehouses", "label": "Warehouses", "tone": "ok", "line": f"{name} is managed. 3 more in the account.",
                 "button": {"label": "Switch or add", "opens": "/v1/pages/warehouses"}} if name else \
            {"key": "warehouses", "label": "Warehouses", "tone": "attention", "line": "None is picked yet.", "button": {"label": "Pick one", "goes": "which-warehouse"}}
        here = [house, *self.more.rows(name)]
        return {**doc, "state": "off" if off else "connected", "pill": {"label": "Off for now", "tone": "idle"} if off else {"label": "Connected", "tone": "ok"},
                "cards": [{"key": "account", "title": "AWS account", "rows": [
                              {"key": "account", "label": "Account", "ends_in": LAST, "line": f"Ends in {LAST}",
                               "button": {"label": "Use another", "card": other_account()}}, only, place]},
                          {"key": "level", "title": "What Tidewater may do", "level": "basic", "rows": [level]},
                          {"key": "here", "title": "Set up here", "rows": here},
                          {"key": "off", "title": "Turn it off", "rows": [{
                              "key": "off", "label": "Disconnect for good" if off else "Turn Amazon Redshift off",
                              "line": "For now, or for good. Your warehouses and data are not touched.",
                              "button": {"label": "Disconnect" if off else "Turn off", "goes": "turn-off"}}]}]}


def router(state: Warehouses, token: str, base_url: str) -> APIRouter:
    """The addresses the console asks, with those of sample_redshift.py. Settings and changes are for an admin only."""
    r = sample.open_router(lambda: state.manifest(base_url))
    door = sample.Door(token, TOOL_ID, state.team_role, ADMIN_ONLY)
    limit = {"limit": 100}

    @r.get("/v1/needs")
    def needs(request: Request) -> Any:
        return door.signed_in(request) or {"items": []}

    @r.get("/v1/pages/{key}")
    def page(key: str, request: Request) -> Any:
        return door.signed_in(request) or sample.found(state.page(key, request.query_params.get("example", "")))

    @r.get("/v1/settings")
    def settings(request: Request) -> Any:
        return door.admin(request) or {"values": {**limit, **state.more.week.guard}}

    @r.put("/v1/settings")
    async def save(request: Request) -> Any:
        no = door.admin(request)
        if no:
            return no
        body = await sample.object_body(request) or {}      # nothing sent is told "Send a number." like anything else that is none
        values = body.get("values")
        if isinstance(values, dict) and body.get("section") == "guard":
            state.more.week.save(body)
            return {"values": {**limit, **state.more.week.guard}}
        if not isinstance(values, dict) or type(values.get("limit")) not in (int, float):
            return JSONResponse({"message": "Send a number."}, status_code=422)
        limit["limit"] = values["limit"]
        return {"values": {**limit, **state.more.week.guard}}

    @r.get("/v1/settings/page")
    def cards(request: Request) -> Any:
        return door.admin(request) or {"screen": state.screen()}

    @r.get("/v1/setup/warehouse")
    def listed(request: Request) -> Any:
        return door.admin(request) or sample.answered(state.listed(dict(request.query_params)))

    @r.post("/v1/setup/warehouse")
    async def picked(request: Request) -> Any:
        return await sample.change(request, door.admin, state.pick)

    @r.post("/v1/setup/only-account")
    async def only(request: Request) -> Any:
        return await sample.change(request, door.admin, state.flip)

    sample_redshift.add(r, state.more, door.admin)
    return r


def linked(app: FastAPI) -> Callable[[], Any]:
    """What sample mode's Settings > AWS connection keeps for this tool; asked at each look, as it is made after the tools."""
    def find() -> Any:
        stand = getattr(app.state, "aws_leave", None)
        return next((t for t in (stand, *getattr(stand, "others", ())) if getattr(t, "tool", "") == TOOL_ID), None)
    return find


def install(app: FastAPI, folder: Path, port: int, team_role: str) -> Warehouses | None:
    """Mounted and registered like Lamps. None: a redshift.json that is not the sample's own is in this folder; it is left as it is."""
    def make() -> Warehouses:
        more = sample_redshift.Redshift(team_role, lambda: standing(getattr(app.state, "aws_leave", None), TOOL_ID))
        return Warehouses(team_role, linked(app), more)
    return sample.mount_unless_taken(app, folder, port, TOOL_ID, AT, make, router)
