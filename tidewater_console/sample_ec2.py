"""Sample mode's Amazon EC2, as far as its settings go: the page Settings, Amazon EC2. Made-up data.

A stand-in for the real tool, under the same id and with the same answers (its GET /v1/settings/page and the plan set-switch), mounted below Lamps' address and registered by file like it (sample.py). It has no tabs of its own.
Where the installed tool's own sample runs beside the console (sample_programs.py), that one takes its place. What someone changes is kept in
memory only. ?example=empty and ?example=wrong show the two other states, as in the tool's own sample.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, FastAPI, Request

from . import sample

EC2_ID = "ec2"
AT = "/sample-tool/ec2"
ADMINS_ONLY = "Only an admin of Amazon EC2 may see or change its settings."
KEPT = "Kept until the sample console restarts."
OFF = "Amazon EC2 is off for now. Connect it again first."
MOVED = "This was changed after it was opened. Nothing was saved; look at it again."
WRONG = {"title": "EC2 reads and changes nothing now", "button": "Check again",
         "line": "The AWS sign-in on this computer is for another AWS account than the one EC2 is set up for. An admin has to sign in to the right "
                 "account. Your servers stay as they are."}
IS_ON = "On. A person can do it from the list, one at a time. It never happens by itself."
# key: (label, while it is off, the question and what it does when switched on, the same when switched off)
SWITCHES = {
    "close_ports": ("Close open ports", "Tidewater shows ports that are open to everyone. It cannot change them yet.",
                    ("Let people close open ports?", "Editors and admins can then close a port that is open to everyone, from the list, one at a time."),
                    ("Stop closing open ports?", "Tidewater then only shows ports that are open to everyone.")),
    "cleanup": ("Remove loose disks and addresses", "Tidewater shows what you pay for and nothing uses. It cannot change them yet.",
                ("Let people remove loose disks and addresses?",
                 "Editors and admins can then remove a disk or an address that nothing uses, from the list, one at a time."),
                ("Stop removing loose disks and addresses?", "Tidewater then only shows what you pay for and nothing uses.")),
}


class Ec2:
    """The stand-in's state. connection: "on", "paused" or "left", as Settings, AWS connection has it."""

    def __init__(self, team_role: str, connection: Callable[[], str] = lambda: "on") -> None:
        self.team_role, self.connection = team_role, connection
        self.lock = threading.Lock()
        self.on = dict.fromkeys(SWITCHES, False)

    @staticmethod
    def manifest(base_url: str) -> dict[str, Any]:
        """What the tool says of itself when the console asks. No tabs: only its settings are made up here."""
        return {"contract": "v1", "id": EC2_ID, "name": "Amazon EC2 (sample)", "version": "1.0.0", "section": {"label": "EC2", "group": "AWS"},
                "base_url": base_url, "tabs": []}

    def page(self, example: str = "") -> dict[str, Any]:
        """The settings page: the two switches and the two values that are only shown."""
        state = "off" if example == "empty" else self.connection()
        if state in ("off", "left"):
            return {"state": state, "wrong": None, "settings": []}
        wrong = WRONG if example == "wrong" else None
        no = wrong["title"] if wrong else OFF if state == "paused" else ""

        def shown(key: str, label: str, value: Any, line: str, why: str) -> dict[str, Any]:
            return {"key": key, "label": label, "value": value, "line": line, "fixed": False, "can_change": False, "why": why}
        with self.lock:
            switches = [{"key": k, "label": label, "value": self.on[k], "line": IS_ON if self.on[k] else off, "fixed": False, "can_change": not no, "why": no,
                         "button": {"label": "Switch off" if self.on[k] else "Switch on", **({"not_now": no} if no else {}),
                                    "plan": {"type": "ec2", "action": "set-switch", "fields": {"key": k, "on": not self.on[k]}}}}
                        for k, (label, off, _, _) in SWITCHES.items()]
        return {"state": state, "wrong": wrong, "settings": [
            shown("level", "What it may do", "full", "Everything. See everything, start and stop, close open ports, back up and restore, install updates, change a "
                  "size, make new servers and remove stopped ones. It changes only what has Tidewater’s tag.", "The sample has nothing to change here."),
            shown("account_id", "AWS account", "444455556666", "EC2 works only in this account. With a sign-in for another one it stops and says so.",
                  "To move it, disconnect first."), *switches]}

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """What a switch would become, sealed with what it is now so that apply() can tell a change in between."""
        action, fields = body.get("action"), body.get("fields")
        fields = fields if isinstance(fields, dict) else {}
        key, on = fields.get("key"), fields.get("on")
        if action != "set-switch":
            return 422, {"message": "Amazon EC2 does not know this change."}
        if not isinstance(key, str) or key not in SWITCHES or not isinstance(on, bool):
            return 422, {"message": "Say which switch, and on or off."}
        if self.connection() != "on":
            return 409, {"message": OFF}
        title, change = SWITCHES[key][2 if on else 3]
        with self.lock:
            before = self.on[key]
        words = "Switch on" if on else "Switch off"
        notes = ["Nothing in AWS changes now, and no permission changes.", KEPT, f"To undo: switch it {'off' if on else 'on'} again."]
        sealed = {"action": action, "target": key, "before": before, "after": on}
        if before == on:
            return 200, {"action": action, "status": "nothing to do", "summary": ["It is like this already."], "notes": [], "plan": sealed}
        return 200, {"action": action, "status": "planned", "title": title, "confirm_label": words, "summary": [change], "notes": notes, "confirm_name": None,
                     "apply": "/v1/apply", "plan": sealed}

    def apply(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        """Carries out a plan, only while planning it again gives the very same one."""
        p = body.get("plan")
        if not isinstance(p, dict) or not isinstance(p.get("target"), str):
            return 422, {"message": "Send the plan exactly as it was shown."}
        # Planned again: only what a plan of now may do is ever carried out.
        status, now = self.plan({"action": p.get("action"), "fields": {"key": p["target"], "on": p.get("after")}})
        if status != 200:
            return status, now
        if now["plan"] != p:
            return 409, {"message": MOVED}
        with self.lock:
            self.on[p["target"]] = p["after"]
        said = f"{SWITCHES[p['target']][0]} is switched {'on' if p['after'] else 'off'}. Nothing in AWS changed."
        return 200, {"status": "done", "message": f"Saved, read back: {said}"}


def router(state: Ec2, token: str, base_url: str) -> APIRouter:
    """The addresses the console asks. Everything but the manifest and the health check needs a person signed by the console."""
    r = sample.open_router(lambda: state.manifest(base_url))
    door = sample.Door(token, EC2_ID, state.team_role, ADMINS_ONLY)

    @r.get("/v1/needs")
    def needs(request: Request) -> Any:
        return door.signed_in(request) or {"items": []}

    @r.get("/v1/settings/page")
    def page(request: Request) -> Any:
        return door.admin(request) or state.page(request.query_params.get("example", ""))

    @r.post("/v1/plan")
    async def plan(request: Request) -> Any:
        return await sample.change(request, door.admin, state.plan)

    @r.post("/v1/apply")
    async def apply(request: Request) -> Any:
        return await sample.change(request, door.admin, state.apply)

    return r


def standing(leave: Any, tool: str = EC2_ID) -> str:
    """How the sample's AWS connection of one tool stands (aws_disconnect.sample_tools)."""
    part = next((t for t in (leave, *getattr(leave, "others", ())) if getattr(t, "tool", "") == tool), None)
    if part is None:
        return "on"
    return "left" if part.at is None else "paused" if part.at.paused else "on"


def install(app: FastAPI, folder: Path, port: int, team_role: str) -> Ec2 | None:
    """Mounted and registered like Lamps. None: an ec2.json that is not the sample's own is in this folder; it is left as it is."""
    return sample.mount_unless_taken(app, folder, port, EC2_ID, AT, lambda: Ec2(team_role, lambda: standing(getattr(app.state, "aws_leave", None))), router)
