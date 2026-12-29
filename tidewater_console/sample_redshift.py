"""Sample mode's Redshift, one more of its screens: See everyone's queries. Made-up data.

A part of the one made-up Redshift (sample_warehouses.py), with the real tool's answers: its GET and POST /v1/setup/queries, and the plan start.
What someone changes is kept in memory only. The other states by the address: ?example=done, paused, wrong or none.
"""

from __future__ import annotations

import threading
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from . import sample, sample_redshift_slow, sample_redshift_week

TOOL_ID = "redshift"
NOT_ON = "Amazon Redshift is not connected now. Connect it again first."
KEPT = "Kept until the sample console restarts."
MOVED = "This was changed after it was opened. Nothing was saved; look at it again."

# ------------------------------------------------------------ everyone's queries
QUERIES = "See everyone’s queries"
THE_LINE = 'ALTER USER "IAMR:tidewater-redshift" SYSLOG ACCESS UNRESTRICTED;'
EDITOR = "https://us-east-1.console.aws.amazon.com/sqlworkbench/home?region=us-east-1#/client"
PLACE = "provisioned.us-east-1."


class Redshift:
    """The stand-in's state. connection: "on", "paused" or "left", as Settings, AWS connection has it."""

    def __init__(self, team_role: str, connection: Callable[[], str] = lambda: "on") -> None:
        self.team_role, self.connection = team_role, connection
        self.lock = threading.Lock()
        self.sees = {"orders": False, "reporting": True, "archive": False}
        self.paused = {"archive"}
        self.slow = sample_redshift_slow.Slow()     # Why is it slow today
        self.week = sample_redshift_week.Week()     # the busy and empty hours of a week

    def look_after(self, name: str, paused: bool) -> None:
        """Picked under "Which warehouse?": the step in it is asked for first."""
        with self.lock:
            self.sees = {name: self.sees.get(name, False), **{n: s for n, s in self.sees.items() if n != name}}
            if paused:
                self.paused.add(name)

    def rows(self, name: str) -> list[dict[str, Any]]:
        """The line on the tool's settings that leads here; none without a warehouse."""
        if not name:
            return []
        with self.lock:
            sees = self.sees.get(name, False)
        return [{"key": "queries", "label": "Everyone’s queries", "tone": "ok" if sees else "attention",
                 "line": f"Tidewater sees everyone’s queries in {name}." if sees else f"In {name} one step is left.",
                 "button": {"label": "Open" if sees else "Finish it", "goes": "everyones-queries"}}]

    def queries(self, query: dict[str, str], checked: str = "") -> tuple[int, dict[str, Any]]:
        """The screen for one warehouse; checked: the one that was just looked at."""
        if self.connection() != "on":
            return 409, {"message": NOT_ON}
        example = query.get("example", "")
        if example == "none":
            return 200, {"state": "none", "title": QUERIES, "pill": None, "line": "", "warehouse": None, "steps": [], "more": None,
                         "note": {"tone": "idle", "title": "No warehouse is managed here yet.", "line": "Pick one first. Then this step shows its line."},
                         "buttons": [{"label": "Pick one", "goes": "which-warehouse", "primary": True}]}
        with self.lock:
            left = [n for n, sees in self.sees.items() if not sees]
            name = (checked or query.get("warehouse", "")).removeprefix(PLACE) or next(iter(left), "orders")
            if name not in self.sees:
                return 409, {"message": "That warehouse is no longer managed."}
            paused = example == "paused" or (not example and name in self.paused)
            if checked and not paused and example != "wrong":
                self.sees[name] = True
            done = example == "done" or (not example and self.sees[name])
        other = next((n for n in left if n != name), None)
        doc: dict[str, Any] = {
            "state": "todo", "title": QUERIES, "pill": {"label": "One step left", "tone": "attention"}, "warehouse": {"value": PLACE + name, "name": name},
            "line": f"Now Tidewater sees only its own queries in {name}. A database administrator runs one line, once, and it can see when everyone’s queries ran and "
                    "how they did. It still can’t read your tables.", "note": None, "steps": [], "buttons": [],
            "more": {"value": PLACE + other, "name": other, "line": f"This step is also left in {other}."} if other else None}
        later = {"label": "Later", "goes": "settings"}
        if done:
            return 200, {**doc, "state": "done", "pill": {"label": "Done", "tone": "ok"},
                         "line": f"An administrator ran the line in {name}, so Tidewater can see when everyone’s queries ran and how they did. It still can’t read your tables.",
                         "note": {"tone": "ok", "title": "Tidewater sees everyone’s queries.",
                                  "line": "The Queries tab is complete, and the warehouse can pause by itself."},
                         "buttons": [{"label": "Open Amazon Redshift", "opens": "/v1/pages/overview", "primary": True}]}
        if paused:
            return 200, {**doc, "state": "paused", "note": {"tone": "attention", "title": f"{name} is paused, so the line can’t run now.",
                         "line": "Start it first. It is ready in about five minutes and costs $0.54 an hour while it runs."},
                         "buttons": [{"label": f"Start {name}", "primary": True, "plan": {"type": TOOL_ID, "action": "start", "fields": {"warehouse": PLACE + name}}}, later]}
        if example == "wrong":
            doc.update(state="wrong", note={"tone": "attention", "title": "Checked just now: Tidewater still can’t see everyone’s queries.",
                       "line": "The line may have run in another warehouse, or by someone who is not an administrator there. Check that the editor shows "
                               f"{name}, then run it again."})
        said = (f"Could you run this once in the Redshift warehouse {name}, as an administrator?\n\n{THE_LINE}\n\nIt lets Tidewater see when queries ran and how they "
                "did. It does not let it read any table.")
        doc["steps"] = [
            {"key": "copy", "title": "1. Copy the line", "text": THE_LINE, "buttons": [{"label": "Copy the line", "copy": THE_LINE}]},
            {"key": "run", "title": "2. Run it in AWS", "line": f"Open the query editor, sign in to {name} as an administrator, paste the line and press Run.",
             "buttons": [{"label": "Open the query editor", "url": EDITOR},
                         {"label": "Send it to someone else", "card": {"title": "Send it to an administrator", "text": said,
                          "intro": "Copy this and send it yourself. Tidewater sends nothing.",
                          "buttons": [{"label": "Close"}, {"label": "Copy the message", "copy": said, "primary": True}]}}]},
            {"key": "check", "title": "3. Check it here", "line": "Until then the rest works. Only everyone’s queries and pausing by itself wait for this.",
             "buttons": [{"label": "Check now", "primary": True, "call": {"method": "POST", "path": "/v1/setup/queries", "body": {"warehouse": PLACE + name}}}, later]}]
        return 200, doc

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What a change would do, sealed with what is there now. The help for slow queries and the pause times plan their own."""
        action, fields = body.get("action"), body.get("fields")
        fields = fields if isinstance(fields, dict) else {}
        if self.connection() != "on":
            return 409, {"message": NOT_ON}
        if action in ("slow-help", "maintain"):
            return self.slow.plan(body)
        if action == "stop":
            return self.week.plan(body)
        if action != "start":
            return 422, {"message": "Amazon Redshift does not know this change."}
        name = str(fields.get("warehouse")).removeprefix(PLACE)
        with self.lock:
            if name not in self.sees:
                return 422, {"message": "That warehouse is no longer managed."}
            before = name in self.paused
        change, notes = f"{name} starts.", ["It costs $0.54 an hour while it runs.", KEPT]
        sealed = {"action": action, "target": name, "before": before, "after": False}
        if not before:
            return 200, {"action": action, "status": "nothing to do", "summary": ["It is like this already."], "notes": [], "plan": sealed}
        return 200, {"action": action, "status": "planned", "title": f"Start {name}?", "confirm_label": "Start it", "summary": [change], "notes": notes, "confirm_name": None,
                     "apply": "/v1/apply", "plan": sealed}

    def apply(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Carries out a plan, only while planning it again gives the very same one."""
        p = body.get("plan")
        if isinstance(p, dict) and p.get("action") in ("slow-help", "maintain") and self.connection() == "on":
            return self.slow.apply(p)
        if isinstance(p, dict) and p.get("action") == "stop" and self.connection() == "on":
            return self.week.apply(p)
        if not isinstance(p, dict) or not isinstance(p.get("target"), str):
            return 422, {"message": "Send the plan exactly as it was shown."}
        # Planned again: only what a plan of now may do is ever carried out.
        status, now = self.plan({"action": p.get("action"), "fields": {"warehouse": p["target"]}})
        if status != 200:
            return status, now
        if now["plan"] != p:
            return 409, {"message": MOVED}
        with self.lock:
            self.paused.discard(p["target"])
        return 200, {"status": "done", "message": f"{p['target']} is running."}


def add(r: APIRouter, state: Redshift, refusal: sample.Refusal) -> None:
    """Its addresses, on the made-up Redshift's own router. refusal: why this person gets nothing here; None when it is an admin of the tool."""
    def closed(request: Request) -> JSONResponse | None:
        return refusal(request) if state.connection() == "on" else JSONResponse({"message": NOT_ON}, status_code=409)
    sample_redshift_slow.add(r, state.slow, closed)
    sample_redshift_week.add(r, state.week, closed)

    @r.get("/v1/setup/queries")
    def queries(request: Request) -> Any:
        return refusal(request) or sample.answered(state.queries(dict(request.query_params)))

    @r.post("/v1/setup/queries")
    async def check(request: Request) -> Any:
        return await sample.change(request, refusal, lambda body: state.queries(dict(request.query_params), str(body.get("warehouse") or "-")))

    @r.post("/v1/plan")
    async def plan(request: Request) -> Any:
        return await sample.change(request, refusal, state.plan)

    @r.post("/v1/apply")
    async def apply(request: Request) -> Any:
        return await sample.change(request, refusal, state.apply)
