"""Sample mode's Ledger and its people's own access: made-up data.

It is a stand-in for the real tool, under the same id and with the same answers (contract costs-1), mounted at /sample-tool-costs and
registered by file like Lamps (sample.py). Its numbers are sample_costs.json: the made-up ones the web app's own Costs tests use
(web/src/test/costs-answer.ts; the test sample-costs.test.ts keeps the two the same). What someone changes is kept in memory only.

End user services: who the made-up people would be in AWS, and what each can use. Lamps answers it. Only app.py's sample mode calls any of this.
"""

from __future__ import annotations

import json
import re
import threading
import time
from decimal import Decimal
from pathlib import Path
from typing import Any

from fastapi import APIRouter, FastAPI, Request

from . import sample, sample_costs_lists, sample_costs_savings, sample_months
from . import sample_costs_budget as more
from .amounts import usd
from .ledger import LEDGER, LEDGER_NAME
from .session import AwsIdentity
from .stamp import utc

COSTS_ID = LEDGER
AT = "/sample-tool-costs"
DATA = Path(__file__).with_name("sample_costs.json")
TEAM_ONLY = "Only the console's owner and admins may read again or change this."
READS = ("day", "week", "hand")
MONEY = re.compile(r"\d{1,6}(\.\d{1,2})?")


class Costs:
    """The stand-in's state: the made-up reading, which things are hidden, and its settings."""

    def __init__(self, team_role: str) -> None:
        doc = json.loads(DATA.read_text(encoding="utf-8"))
        self.team_role, self.head, self.screens = team_role, doc["head"], doc["screens"]
        self.lock = threading.Lock()
        self.hidden: set[str] = set()
        self.values: dict[str, Any] = {**self.screens["settings"]["values"], "early_warning": ["likely"]}
        self.most = Decimal(self.head["daily"]["most"])   # the dollars a month the yes to reading by itself named
        self.seen: set[str] = set()                       # the early warnings somebody pressed Got it on
        self.lists = sample_costs_lists.Lists()
        self.savings, self.budgets = sample_costs_savings.Savings(self.screens["idle"]["rows"]), sample_costs_savings.Budgets()

    def manifest(self, base_url: str) -> dict[str, Any]:
        """What the made-up Ledger says of itself: its five tabs and two tasks for the search box."""
        def tab(key: str, label: str, kind: str, *words: str) -> dict[str, Any]:
            return {"key": f"costs-{key}", "label": label, "who": ["everyone"], "page": {"kind": kind, "source": f"/v1/pages/{key}"}, "words": list(words)}
        return {"contract": "v1", "id": COSTS_ID, "name": f"{LEDGER_NAME} (sample)", "version": "1.0.0", "section": {"label": LEDGER_NAME, "group": "AWS"},
                "base_url": base_url, "tabs": [tab("overview", "Overview", "summary", "bill", "spend", "money", "invoice"), tab("where", "Where it goes", "list"),
                                               tab("changed", "What changed", "list", "why is my bill higher", "spike", "increase"),
                                               tab("savings", "Savings", "list", "save money", "cheaper", "unused"),
                                               tab("budgets", "Budgets", "list", "limit", "overspend", "alert")],
                "tasks": [{"key": "why-more", "label": "Find out why the bill went up", "line": "Compare this month with the last one.", "common": True,
                           "words": ["money", "spend", "increase", "higher", "spike", "cost"], "opens": {"tab": "costs-changed"}},
                          {"key": "budget", "label": "Set a budget", "line": "Get a warning before you go over it.",
                           "words": ["limit", "alert", "overspend", "money", "bill", "spend"], "opens": {"tab": "costs-budgets"}}]}

    def shown(self, row: dict[str, Any]) -> bool:
        """Whether a thing nobody uses is on the list: not hidden, not answered with no, and not AWS's own finding while those are off."""
        return row["id"] not in self.hidden and self.savings.at(row) != "no" and (self.values["aws_idle"] or row["from"] != "aws")

    def page(self, screen: str, query: dict[str, str]) -> dict[str, Any] | None:
        """One screen, or None: there is no such page."""
        key = screen
        if screen in ("report", "report-csv"):
            data = sample_months.costs(query.get("month"), self.screens["again"]) if screen == "report" else sample_months.costs_file(query.get("month"))
            return {**self.head, "screen": screen, "may_change": True, "may_set": True, "may_press": {"ask": True}, "data": data}
        if screen in ("where", "one"):
            key += "/" + query.get("by", "tool")
        if screen == "one":
            key += "/" + ("" if query.get("none") else query.get("value") or "?")
        if screen in sample_costs_lists.SCREENS:
            with self.lock:
                data = self.lists.page(screen, query, self.values["limit"])
        elif screen in sample_costs_savings.SCREENS:
            now, aws = self.screens["overview"], self.values["aws_idle"]
            with self.lock:
                data = self.savings.page(query, aws) if screen == "savings" else self.savings.card(query.get("id"), aws) if screen == "saving" \
                    else self.budgets.page(query, now["so_far"]["amount"], now["likely"]["amount"], self.values["budget"])
        else:
            data = {} if screen in ("budget", "by-itself") else self.screens.get(key)
        if data is None:
            return None
        with self.lock:
            itself = more.Itself(self.head, self.values, self.most)
            head = itself.on_head()
            if screen == "budget":
                data = {"card": more.Budget(self.screens["overview"], self.values).card()}
            elif screen == "by-itself":
                data = itself.page()
            if screen == "settings":
                data = {**data, "values": dict(self.values)}
            elif screen == "one":
                data = {**data, "idle": [r for r in data["idle"] if self.shown(r)]}
            elif screen in ("idle", "overview"):
                things = self.screens["idle"]["rows"]
                rows = [r for r in things if self.shown(r)]
                amount = f"{sum(float(r['amount']) for r in rows):.2f}"
                if screen == "overview":
                    data = {**data, "idle": self.savings.on_overview(self.values["aws_idle"], self.hidden), "early_warning": more.Budget(data, self.values).early(self.seen)}
                else:
                    sources = [{**s, "state": "off"} if s["key"] == "aws" and not self.values["aws_idle"] else s for s in data["sources"]]
                    data = {**data, "amount": amount, "rows": rows, "hidden": [r for r in things if r["id"] in self.hidden], "sources": sources,
                            "asked_about": data["asked_about"] if self.values["aws_idle"] else ""}
        return {**head, "screen": screen, "may_change": True, "may_set": True,
                "may_press": dict.fromkeys(("ask", "hide", "unhide", "seen", "settings", "daily", "budget", "budget-seen"), True), "data": data}

    def problems(self, values: Any) -> dict[str, str]:
        """What is wrong with these settings, by name; empty when they can be saved."""
        if not isinstance(values, dict) or not values:
            return {"values": "Say what to change."}
        good = {"read": lambda v: v in READS, "limit": lambda v: isinstance(v, str) and MONEY.fullmatch(v) is not None,
                "budget": lambda v: v is None or isinstance(v, str) and MONEY.fullmatch(v) is not None, "aws_idle": lambda v: isinstance(v, bool), "early_warning": more.good_warns}
        return {k: "This value can’t be used." for k, v in values.items() if k not in good or not good[k](v)}

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """(status, answer) to POST /v1/plan. Changes nothing."""
        action = body.get("action")
        if action == "ask":
            return 200, {"status": "ready", "line": "Made up: nothing is asked and nothing is paid.", "plan": {"action": "ask"}}
        if action == "settings":
            wrong = self.problems(body.get("values"))
            if wrong:
                return 422, {"message": "Some of this can’t be saved.", "problems": wrong}
            return 200, {"status": "ready", "line": f"{LEDGER_NAME} settings will be saved until the console restarts.",
                         "plan": {"action": "settings", "values": body["values"]}}
        if action == "daily":
            itself = more.Itself(self.head, self.values, self.most)
            if body.get("read") not in ("day", "week"):
                return 422, {"message": "Say how often.", "problems": {"read": "This value can’t be used."}}
            if body.get("most", self.values["limit"]) != self.values["limit"]:
                return 422, {"message": "The limit was changed.", "problems": {"limit": more.LIMIT_CHANGED}}
            if itself.too_low:
                return 422, {"message": "The limit is too low.", "problems": {"limit": "The monthly limit is too low for a reading. Raise it in Settings."}}
            return 200, {"status": "ready", "line": itself.line_for(body["read"]), "plan": {"action": "daily", "read": body["read"], "most": self.values["limit"]}}
        if action == "seen":
            box = more.Budget(self.screens["overview"], self.values).box(self.seen)
            if not box or body.get("id") != box["id"]:
                return 422, {"message": "This is gone.", "problems": {"id": "this early warning is not there any more"}}
            return 200, {"status": "ready", "line": "This early warning goes away here until next month, for everyone. Nothing changes in AWS.",
                         "plan": {"action": "seen", "id": box["id"]}}
        if action == "why":
            return self.lists.plan(body.get("key"), self.values["limit"])
        if action in sample_costs_savings.ACTIONS:
            return (self.budgets if action.startswith("budget") else self.savings).plan(body)
        known = {r["id"]: r["name"] for r in self.screens["idle"]["rows"]}
        if action in ("hide", "unhide"):
            thing = body.get("id")
            if isinstance(thing, str) and (thing in known or (action == "unhide" and thing == "all")):
                return 200, {"status": "ready", "line": f"{known.get(thing, 'Everything you hid')}: only this list changes.", "plan": {"action": action, "id": thing}}
            return 422, {"message": "This is not on the list.", "problems": {"id": "This is not on the list."}}
        return 422, {"message": f"{LEDGER_NAME} does not know this change."}

    def apply(self, body: dict[str, Any], by: str = "you") -> tuple[int, dict[str, Any]]:
        """(status, answer) to POST /v1/apply: plans it once more, then changes it in memory. by: the person's name, for the lists that show it."""
        plan = body.get("plan")
        status, doc = self.plan(plan) if isinstance(plan, dict) else (422, {"message": "Send the plan."})
        if status != 200:
            return status, doc
        plan = doc["plan"]
        with self.lock:
            if plan["action"] == "why":
                return 200, self.lists.answer(plan["key"])
            if plan["action"] in sample_costs_savings.ACTIONS:
                return 200, self.budgets.apply(plan) if plan["action"].startswith("budget") else self.savings.apply(plan, by)
            if plan["action"] == "ask":
                self.lists.asked.clear()  # an answer is kept until the next reading
                return 200, {"status": "done", "state": "ok", "message": "Read. AWS has counted up to Dec 22."}
            if plan["action"] == "settings":
                for k, v in plan["values"].items():
                    self.values[k] = f"{float(v):.2f}" if k in ("limit", "budget") and v is not None else v
                itself = more.Itself(self.head, self.values, self.most)
                if "limit" in plan["values"] and itself.raised:
                    return 200, {"status": "done", "message": f"Saved. Reading by itself still stops at {usd(self.most)} a month, until you say yes to {usd(itself.limit)}.",
                                 "new_yes": itself.on_head()["daily"]["new_yes"]}
                read_by_hand = plan["values"] == {"read": "hand"}
                return 200, {"status": "done", "message": "Saved. Nothing is read by itself." if read_by_hand else "Saved.", "new_yes": None}
            if plan["action"] == "daily":
                self.values["read"], self.most = plan["read"], Decimal(plan["most"])
                return 200, {"status": "done", "message": f"Saved. {more.Itself(self.head, self.values, self.most).on_head()['daily']['words']}"}
            if plan["action"] == "seen":
                budget = more.Budget(self.screens["overview"], self.values)
                self.seen |= {"passed", "likely", "spent"} if budget.state == "passed" else set(budget.kinds())
                return 200, {"status": "done", "message": more.SEEN}
            if plan["action"] == "hide":
                self.hidden.add(plan["id"])
                return 200, {"status": "done", "message": "Hidden here. Nothing changed in AWS."}
            self.hidden -= self.hidden.copy() if plan["id"] == "all" else {plan["id"]}
            return 200, {"status": "done", "message": "Shown again."}


def router(state: Costs, token: str, base_url: str) -> APIRouter:
    """The stand-in's /v1/ service. As in the real tool, every page and change is for the console's team only."""
    r = sample.open_router(lambda: state.manifest(base_url))
    door = sample.Door(token, COSTS_ID, state.team_role, TEAM_ONLY)

    @r.get("/v1/needs")
    def needs(request: Request) -> Any:
        return door.signed_in(request) or {"items": []}

    @r.get("/v1/pages/{screen}")
    def page(screen: str, request: Request) -> Any:
        return door.admin(request) or sample.found(state.page(screen, dict(request.query_params)))

    @r.post("/v1/plan")
    async def plan(request: Request) -> Any:
        return await sample.change(request, door.admin, state.plan)

    @r.post("/v1/apply")
    async def apply(request: Request) -> Any:
        who = door.person(request)
        return await sample.change(request, door.admin, lambda body: state.apply(body, who["name"] if who else ""))

    return r


def install(app: FastAPI, folder: Path, port: int, team_role: str) -> Costs | None:
    """Mounted and registered like Lamps. None: a costs.json that is not the sample's own is in this folder; it is left as it is."""
    return sample.mount_unless_taken(app, folder, port, COSTS_ID, AT, lambda: Costs(team_role), router)


# ------------------------------------------------------------------ End user services

def identity(person_id: str) -> AwsIdentity:
    """Who a made-up person would be in AWS: sam-rivera signs in as sam.rivera."""
    return AwsIdentity(person_id.replace("-", "."), (), True)


def _row(name: str, description: str, level: str | None, group: str | None, owner: str, **more: Any) -> dict[str, Any]:
    source = {"how": "group", "id": f"g-0sample-{group.split()[0].lower()}", "name": group} if group else {"how": "name"}
    return {"key": name, "name": name, "description": description, "kind": "bucket", "comes_from": [source],
            "owner": {"name": owner, "you": False}, "technical": [f"s3://{name}"], "sure": level is not None,
            **({"level": level} if level else {}), **more}


READ = {"can": "See, open and download files.", "cant": "Add, change or delete files."}
WRITE = {"can": "See, open, add, change and delete files.", "cant": "Change who may use the bucket."}
_REPORTS = _row("reports-prod-use1-b7k2", "Monthly reports", "read", "Data readers", "Priya Shah", **READ)
ACCESS: dict[str, list[dict[str, Any]]] = {
    "sam-rivera": [
        _row("platform-logs-use1-c3m9", "Logs of the shop", "admin", "Platform admins", "Sam Rivera",
             can="Everything, also deleting files and changing who may use the bucket."),
        _row("shop-photos-use1-d4p1", "Product photos", "read_write", "Platform admins", "Lena Koch", **WRITE),
        _REPORTS,
        _row("ledger-prod-use1-f2a8", "Monthly ledgers", "read_write", None, "Priya Shah", small_print="one folder, can’t delete",
             can="See, open and add files, only in the folder reports/.", cant="Delete files, or open any other folder."),
        _row("partner-drop-use1-h6t5", "Files from partners", None, "Data readers", "Lena Koch",
             why_not_sure="This bucket opens only from certain networks. Tidewater can’t tell which network you’ll be on.",
             if_it_opens="Read. You could see, open and download files."),
    ],
}


def access(person_id: str) -> dict[str, Any]:
    """What this made-up person can use, as a tool answers GET /v1/user-self-service; read four minutes ago."""
    rows = [{**r, "owner": {**r["owner"], "you": r["owner"]["name"] == sample.PERSON_NAME}} for r in ACCESS.get(person_id, [])]
    return {"state": "ready", "kinds": ["bucket"], "as_of": utc(time.time() - 240),
            "stale": False, "complete": True, "account": "111122223333", "unmatched_groups": [], "rows": rows}
