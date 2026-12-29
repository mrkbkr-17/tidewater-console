"""A made-up Amazon EC2 tool (also as Redshift), and a made-up Costs, each with a page of its own (manifest setup_page; docs/console-plugins.md section 5), for the browser
tests of turning a tool on (tests/tool-page.spec.ts). Made-up servers, costs and account; they call nothing."""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from tidewater_console.sample_costs import Costs

ACCOUNT, VALUE = "444455556666", "tidewater-ec2:1:made-up-value"
PAGE: dict[str, Any] = {
    "on": False, "name": "Amazon EC2", "things": "servers", "stack": "tidewater-ec2", "file": "tidewater-ec2-setup.json",
    "shows": "Your servers, what they cost, what is open to the internet and what sits idle.",
    "does": {
        "can": [{"title": "See your servers and what they cost", "text": "In every region of the account."},
                {"title": "Start and stop them, if you let it", "text": "You pick on the next page."},
                {"title": "Read the names of your people and groups", "text": "For the list of owners, if you use IAM Identity Center."}],
        "cannot": [{"title": "Touch the rest of your account", "text": "Not your buckets, databases, users or billing settings."},
                   {"title": "See your AWS password", "text": "You type it only on AWS’s page."}],
        "made": [{"what": "A role that only Tidewater uses", "name": "tidewater-ec2", "cost": "Free"},
                 {"what": "A way for this computer to sign in by itself", "cost": "Free"}],
        "monthly": "Nothing", "undo": "To undo it, delete the stack tidewater-ec2 in AWS. Your servers keep running.",
        "rules": "ec2:Describe*\nec2:StartInstances\nec2:StopInstances"},
    "levels": [
        {"value": "look", "title": "View", "text": "See servers, costs, open ports and what sits unused. It can change nothing.",
         "allows": "The role can only look. It cannot read a server’s disk, but it can read a server’s startup script."},
        {"value": "basic", "title": "Operate", "text": "Everything above, plus start, stop and on and off times.",
         "allows": "The role can look, and start, stop and restart your servers.", "suggested": True},
        {"value": "full", "title": "Everything", "text": "Also make, resize, back up and remove servers.",
         "allows": "The role can run any command on a server with Tidewater’s tag."}]}
# Ledger only reads, so it has one level. These four permissions are all it asks AWS for.
RIGHTS = ["ce:GetCostAndUsage", "ce:GetCostForecast", "compute-optimizer:GetEnrollmentStatus", "compute-optimizer:GetIdleRecommendations"]
COSTS_VALUE = "tidewater-ledger:1:made-up-value"
COSTS_PAGE: dict[str, Any] = {
    "on": False, "name": "Ledger", "things": "costs", "stack": "tidewater-ledger", "file": "tidewater-ledger-setup.json",
    "shows": "What your AWS account spends this month, where it goes, and what you pay for that nothing uses.",
    "does": {
        "can": [{"title": "Read what your account spends", "text": "By service, project and owner, for the whole account."},
                {"title": "Read AWS’s guess for the month", "text": "What the whole month is likely to come to."},
                {"title": "Read what AWS finds is not in use", "text": "Only if you have switched on that free check in AWS."}],
        "cannot": [{"title": "Change, stop or buy anything", "text": "It only reads."},
                   {"title": "See your card or your AWS password", "text": "You type the password only on AWS’s page."}],
        "made": [{"what": "A role that only Tidewater uses", "name": "tidewater-ledger", "cost": "Free"},
                 {"what": "A way for this computer to sign in by itself", "cost": "Free"}],
        "monthly": "About $1.50", "undo": "To undo it, delete the stack tidewater-ledger in AWS. Nothing else changes.", "rules": "\n".join(RIGHTS)},
    "levels": [{"value": "read", "title": "Read only", "text": "See what you spend and what is not in use. It can change nothing.",
                "allows": "The role can read the costs of the whole account, and nothing else."}],
    "aws": ["AWS lets the role do only this: " + ", ".join(RIGHTS) + "."],
    "region": {"lead": "AWS keeps the setup in one region. Tidewater still reads the costs of every region."}}
COSTS_GOOD = [{"ok": True, "title": "Signs in with its own role", "sentence": "No password or access key is kept."},
              {"ok": True, "title": "Reads your costs", "sentence": "AWS answered. That question cost 1 cent."},
              {"ok": True, "title": "Is refused what it may not do", "sentence": "It asked for your list of users, and AWS said no."}]
GOOD = [{"ok": True, "title": "Signs in with its own role", "sentence": "No password or access key is kept."},
        {"ok": True, "title": "Sees your servers", "sentence": "6 servers in 3 regions."},
        {"ok": True, "title": "Is refused what it may not do", "sentence": "It asked for your list of users, and AWS said no."}]
BAD = [{"ok": False, "title": "AWS did not let Tidewater in yet.", "sentence": "A new role can take a minute to work. Nothing is lost.", "exact": "AccessDenied (example)"}]


def leaves(app: FastAPI, stack: str, on: Callable[[], bool], off: Callable[[], None]) -> None:
    """What Settings, AWS connection asks: where the tool stands, and Disconnect. The stack is the tool's own."""
    region = "us-east-1"
    at = {"account": ACCOUNT, "region": region, "stack": stack,
          "link": f"https://{region}.console.aws.amazon.com/cloudformation/home?region={region}#/stacks?filteringText={stack}&filteringStatus=active"}

    @app.post("/v1/setup/connect/where")
    def where() -> dict[str, Any]:
        return {"connected": True, **at} if on() else {"connected": False}

    @app.post("/v1/setup/connect/disconnect")
    def disconnect() -> dict[str, Any]:
        off()
        return {"was": at}


def _steps(page: dict[str, Any], value: str, good: list[dict[str, Any]], refuse: int) -> FastAPI:
    """The page and its five calls. refuse: how many tests AWS says no to first."""
    app, now = FastAPI(), {"page": json.loads(json.dumps(page)), "refuse": refuse}
    app.state.now = now
    leaves(app, page["stack"], lambda: now["page"]["on"], lambda: now["page"].update(on=False))

    @app.get("/v1/setup/page")
    def words() -> dict[str, Any]:
        return now["page"]

    @app.post("/v1/setup/page/{call}")
    async def act(call: str, request: Request) -> Any:
        b = await request.json()
        if call == "file":
            return {"text": json.dumps({"made-up": "setup file", "back": f"{b['address']}/setup/aws?key={b['return_key']}&from={value}"})}
        if call == "parse":
            return {"account": ACCOUNT, "region": "us-east-1", "stack": page["stack"]}
        if call == "test":
            now["refuse"] -= 1
            return {"checks": BAD if now["refuse"] >= 0 else good}
        if call == "save":
            now["page"].update(on=True, level=b["level"], account=ACCOUNT, region_now="us-east-1")
            return {"saved": True}
        return JSONResponse({"message": "No such call."}, status_code=404)

    return app


def ec2(base: str) -> FastAPI:
    app = _steps(PAGE, VALUE, GOOD, 1)
    tabs = [("overview", "Overview", "summary"), ("servers", "Servers", "list"), ("costs", "Costs", "list")]

    @app.get("/v1/plugin.json")
    def manifest() -> dict[str, Any]:
        return {"contract": "v1", "id": "ec2", "name": "Tidewater for Amazon EC2", "version": "0.0.1", "section": {"label": "EC2", "group": "AWS"},
                "base_url": base, "setup_page": True,
                "tabs": [{"key": k, "label": n, "who": ["everyone"], "page": {"kind": kind, "source": f"/v1/pages/{k}"}} for k, n, kind in tabs]}

    @app.get("/v1/pages/{tab}")
    def page(tab: str) -> dict[str, Any]:
        if tab != "overview":
            return {"contract": "v1", "kind": "list", "title": tab.title(), "rows": [], "empty": "None."}
        return {"contract": "v1", "kind": "summary", "title": "Amazon EC2", "line": "All regions.", "cards": [
            {"label": "Running", "value": 4}, {"label": "Stopped", "value": 2}, {"label": "Open to the internet", "value": 1}]}

    return app


def costs(base: str) -> FastAPI:
    """Its tabs and numbers are sample mode's."""
    app, made_up = _steps(COSTS_PAGE, COSTS_VALUE, COSTS_GOOD, 0), Costs("")

    @app.get("/v1/plugin.json")
    def manifest() -> dict[str, Any]:
        return {**made_up.manifest(base), "name": "Ledger", "version": "0.0.1", "setup_page": True}

    @app.get("/v1/pages/{screen}")
    def page(screen: str, request: Request) -> Any:
        doc = made_up.page(screen, dict(request.query_params), True)
        return doc if doc is not None else JSONResponse({"message": "no such page"}, status_code=404)

    return app


def s3(base: str) -> FastAPI:
    """Its manifest and where it stands: what its step asks is answered by the console's own stand-in (signin_consoles.py, /control/plug)."""
    app = FastAPI()
    app.state.saved = []
    leaves(app, "tidewater-s3", lambda: bool(app.state.saved), lambda: app.state.saved.clear())

    @app.get("/v1/plugin.json")
    def manifest() -> dict[str, Any]:
        return {"contract": "v1", "id": "s3", "name": "Tidewater for Amazon S3", "version": "0.0.1", "section": {"label": "S3", "group": "AWS"}, "base_url": base,
                "tabs": [], "setup_steps": [{"id": "aws-connect", "title": "Connect AWS", "description": "Made up.", "endpoint": "/v1/setup/aws-connect"}]}

    return app


def redshift(base: str) -> FastAPI:
    """EC2's page under another name: only for setting several tools up together (tests/stack-per-tool.spec.ts)."""
    app = _steps(json.loads(json.dumps(PAGE).replace("Amazon EC2", "Amazon Redshift").replace("tidewater-ec2", "tidewater-redshift").replace("servers", "warehouses")),
                 VALUE.replace("ec2", "redshift"), json.loads(json.dumps(GOOD).replace("servers", "warehouses")), 1)

    @app.get("/v1/plugin.json")
    def manifest() -> dict[str, Any]:
        return {"contract": "v1", "id": "redshift", "name": "Tidewater for Amazon Redshift", "version": "0.0.1", "section": {"label": "Redshift", "group": "AWS"},
                "base_url": base, "setup_page": True, "tabs": []}

    return app


TOOLS = {"ec2": ec2, "ledger": costs, "s3": s3, "redshift": redshift}
