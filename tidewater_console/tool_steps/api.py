"""The first run's routes, and the gate that keeps every other route shut until the console has its owner.

    GET  /api/v1/setup/steps                             where the tools' steps stand (before the owner exists: the phase only)
    GET  /api/v1/setup/steps/<tool>/<step>               the step's page, from the tool (GET <endpoint>)
    POST /api/v1/setup/steps/<tool>/<step>               start, continue or try again: {action, input} to the tool
    POST /api/v1/setup/steps/<tool>/<step>/skip          skip it, when the tool says it may be skipped
    POST /api/v1/setup/help                              "Get help from an AI assistant": the fixed text to copy
    GET  /api/v1/setup/steps/<tool>/aws-connect          Connect AWS in one visit: the step's state (connect_step.py)
    POST /api/v1/setup/steps/<tool>/aws-connect          {action, input}: one of its actions
    GET  /api/v1/setup/steps/<tool>/aws-connect/file     the setup file for the upload way, as a download (the owner only)
    GET  /setup/aws?key=<return key>&from=<value>       where AWS's link sends the browser back: the owner's sign-in is
                                                         needed; the value is kept, never tested or saved, and the browser
                                                         goes to the page that asks "Is this the right account?", or, with
                                                         an account number entered in the first setup, to its own answer

The optional monthly budget after Connect AWS (budget.py) and a new AWS account before it (new_account.py) have routes of their
own.

GET /api/v1/setup (the owner sign-in's own route, firstrun/web.py) says where the console's own steps stand.

The order (docs/tool-steps.md): (a) the setup code, (b) the owner's sign-in, (c) each installed tool's steps, tools by
id and each tool's steps as its manifest lists them. A step is run only when every step of the same tool before it is done
or skipped: one tool's waiting step never keeps another tool's shut (Connect on one tool in Settings opens that tool's step).
After (b) every route here needs the owner's session. Before (b) the gate lets through only the setup routes, the
setup page (/signin/setup) and the web app's files, the health check and the installers' /v1/console.json: a page is sent to the setup page,
anything else is answered 409 with where setup is.
"""

from __future__ import annotations

import hmac
import logging
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import quote

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from starlette.concurrency import run_in_threadpool

from ..aws_disconnect import CONNECTS, TURN_ON
from ..ledger import LEDGER, LEDGER_NAME
from .. import guard
from ..errors import error
from ..guard import Who
from ..limits import json_object
from ..plugins.client import DRAWS_HEADER, Caller, PluginError
from ..plugins.registry import Plugin, Registry
from ..plugins.setup_steps import STEP_ID, check_input, clean_answer
from ..signin.web import BACK_FROM_AWS, BROWSER
from . import budget as aws_budget
from . import help as ai_help
from . import new_account as aws_new_account
from .account_check import AccountCheck, CannotTell, Number, OtherAccount, same
from .connect import FILE_NAME as SETUP_FILE
from .connect import ACCOUNT, Connect
from .connect_step import ACTIONS as CONNECT_ACTIONS
from .connect_step import STEP as CONNECT_STEP
from .connect_step import ConnectStep, Refused, reached, shown
from .known import in_use, of_aws, place_of
from .owner import ONLY_ADMIN, SETUP_PAGE, OwnerSetup, not_set_up
from .picked import Picked
from .progress import Progress, ProgressError, key
from .tool_page import Refused as PageRefused
from .tool_page import ToolPages
from .tool_page_api import ask_for, has_page
from . import windows as aws_windows

log = logging.getLogger("tidewater_console.tool_steps")
LEDGER_BUDGET = key(LEDGER, aws_budget.LEDGER_STEP)

# What answers before the owner exists: the owner sign-in's own pages and routes (everything under /signin/, which
# send people to setup themselves; /api/v1/setup and below, where the tools' steps are too, each answering only the
# owner once the owner exists; Identity Center's routes, for the team only; /api/v1/me, which says "sign in first"),
# the health check, the installers' /v1/console.json, the link the install shows (/start) and the web app's files.
OPEN_EXACT = frozenset({"/healthz", "/v1/console.json", "/api/v1/me", "/api/v1/setup", "/api/v1/identity-center",
                        "/app/theme.css", "/start"})
OPEN_PREFIXES = ("/api/v1/setup/", "/api/v1/identity-center/", "/signin/", "/app/assets/", "/app/brand/")
WAITING = "waiting"  # a tool whose service has not answered yet: its steps are not known
REFUSED = "refused"
ACTIONS = ("start", "continue", "retry")
# The turn-on step in three short pages: what this console draws, said to the tool, and one page back.
TURN_ON_DRAWS = {DRAWS_HEADER: "setup-may setup-region setup-confirm"}
BACK = "back"
ELSEWHERE = ("{name} is connected to a different AWS account than the one you entered. Disconnect it in Settings, AWS connection, or "
             "enter that account’s number.")
NOT_SAID = "{name} did not say which AWS account it is connected to, so the console could not check it. Try again."
# Connect AWS in one visit: where AWS's link comes back to, and the web app's pages it sends the browser on to.
RETURN_ADDRESS = "/setup/aws"
CONNECT_PAGES = "/app/first-run"


def is_open(path: str) -> bool:
    """Whether this address answers before the console has its owner."""
    return path in OPEN_EXACT or path.startswith(OPEN_PREFIXES)


def install_gate(app: FastAPI, owner: OwnerSetup, sample: bool) -> None:
    """Every route but the open ones waits for the owner (sample mode has made-up people and no setup)."""
    if sample:
        return

    @app.middleware("http")
    async def first_run_gate(request: Request, call_next: Any) -> Response:
        path = request.url.path
        if is_open(path) or owner.phase() == "ready":
            return await call_next(request)
        if request.method in ("GET", "HEAD") and not path.startswith(("/api/", "/v1/")):
            return RedirectResponse(SETUP_PAGE, status_code=307)
        return not_set_up({"Location": SETUP_PAGE})


@dataclass
class Found:
    """One step of one tool: its place among all steps, and how far it is."""

    plugin: Plugin
    step: dict[str, Any]
    index: int
    record: dict[str, Any]


class ToolSteps:
    """The tools' steps in order, with their progress."""

    def __init__(self, registry: Registry, caller: Caller, progress: Progress, owner: OwnerSetup,
                 connect: Connect | None = None, number: Number | None = None) -> None:
        """number: the AWS account entered in the first setup (firstrun/account_number.py)."""
        self.registry, self.caller, self.progress, self.owner = registry, caller, progress, owner
        # Connect AWS in one visit (connect_step.py). `connect` is the tool's part; without it the pages before AWS work.
        self.check = AccountCheck(number, progress.folder / "aws-confirmed.json")
        self.new_account = aws_new_account.NewAccount(progress.folder)   # beside the steps; kept over a disconnect
        self.connect = ConnectStep(progress.folder, connect, self.check, self.new_account.number)
        self.check.new = self.connect
        self.connect.held = self.held
        self.budget = aws_budget.BudgetStep(progress.folder)   # optional, never among the steps
        self.pages = ToolPages(progress.folder, self.check)   # the tools with a page of their own (tool_page.py)
        self.windows = aws_windows.Windows()   # which Tidewater window goes on when AWS sends the person back
        self.picked = Picked(progress.folder, progress.setup)   # the first setup's "Which tools do you want?"
        self.sample = False   # app.py: sample mode has no setup, so no budget either
        # app.py: (the AWS account the connected tools are in, its region), each "" when no tool says it (setup_choices/store.py)
        self.managed: Callable[[dict[str, Any]], tuple[str, str]] = lambda person: ("", "")
        self.budget_of: Callable[[str], dict[str, Any] | None] = lambda tool: None   # app.py: the amount and addresses chosen for Ledger (store.py)
        self.make_of: Callable[[str], bool] = lambda tool: False   # app.py: the tick "Also let it make a warehouse" as it was chosen (store.py)
        self.answers_of: Callable[[str], dict[str, Any]] = lambda tool: {}   # app.py: the answers its chosen level asks for (store.py)
        # app.py: in the first setup, why a tool may not be set up on AWS yet, "" when it may (setup_choices/store.py, refusal)
        self.agreed: Callable[[str, dict[str, Any]], str] = lambda tool, person: ""

    def lists(self, every: bool = False) -> tuple[list[tuple[Plugin, dict[str, Any]]], list[dict[str, Any]]]:
        """(every known step with its tool, in order; the tools whose steps cannot be known yet). Records of tools no
        longer registered, and of steps a tool no longer lists, are dropped. every: also the step that connects a tool with a page of
        its own ("turn-on", or S3's "aws-connect"), which the first setup opens; it is in no list and leads nobody anywhere."""
        steps: list[tuple[Plugin, dict[str, Any]]] = []
        blocked: list[dict[str, Any]] = []
        known: dict[str, set[str] | None] = {}
        for p in self.registry.plugins():  # in id order
            if p.manifest is not None and p.registration is not None:
                # A tool with a page of its own is turned on there; its steps are for a console from before that.
                own = p.manifest.get("setup_steps", [])
                if has_page(p):
                    own = [s for s in own if s["id"] in CONNECTS and s["kind"] in ("tool", CONNECT_STEP)]
                known[p.id] = {s["id"] for s in own}
                if every or not has_page(p):
                    steps.extend((p, s) for s in own)
            else:
                known[p.id] = None  # registered, but its manifest is not known now: keep its progress
                blocked.append({"tool": p.id, "name": p.program, "why": REFUSED if p.state == REFUSED else WAITING})
        try:
            wanted = lambda tool, step: tool in known and (known[tool] is None or step in known[tool])  # noqa: E731
            self.progress.keep_only(wanted)
            self.connect.keep_only(wanted)
            self.budget.keep_only(lambda tool, step: key(tool, step) == LEDGER_BUDGET and tool in known)
            self.new_account.keep_only(wanted)
        except ProgressError as e:
            log.warning("first run: %s", e)
        return steps, blocked

    def state(self) -> dict[str, Any]:
        """Where all steps stand, and the one to do now. With none left the first run is marked as finished."""
        steps, blocked = self.lists()
        records = self.progress.read()
        out, current = [], None
        for p, s in steps:
            r = records.get(key(p.id, s["id"]), {"state": "pending", "made": []})
            item = {"tool": p.id, "tool_name": p.name, "id": s["id"], "title": s["title"], "description": s["description"],
                    "menu": (p.manifest.get("section") or {}).get("label") or p.name, "skippable": s["skippable"], "fields": s["fields"], "state": r["state"], "made": r["made"]}
            if current is None and r["state"] in ("pending", "partly-done"):
                current = {"tool": p.id, "id": s["id"]}
            out.append(item)
        if current is None and not blocked:
            self.progress.finish()  # the setup store's mark: the first run is over (a tool added later reopens steps here)
        return {"phase": "steps" if current else "done", "console_steps": [{"id": "setup-code", "state": "done"},
                                                                          {"id": "owner", "state": "done"}],
                "steps": out, "waiting": blocked, "current": current,
                "pending": sum(i["state"] in ("pending", "partly-done") for i in out)}

    def find(self, tool: str, step: str) -> Found | None:
        """One tool's step, None when there is no such one or its tool is not known yet."""
        steps, _ = self.lists(every=True)
        records = self.progress.read()
        for n, (p, s) in enumerate(steps):
            if p.id == tool and s["id"] == step:
                return Found(p, s, n, records.get(key(tool, step), {"state": "pending", "made": []}))
        return None

    def before_open(self, found: Found) -> bool:
        """Every step of the same tool before it is done or skipped. Another tool's step may still wait."""
        steps, _ = self.lists(every=True)
        records = self.progress.read()
        return all(records.get(key(p.id, s["id"]), {}).get("state") in ("done", "skipped")
                   for p, s in steps[:found.index] if p.id == found.plugin.id)

    def record(self, found: Found, answer: dict[str, Any], looked: bool = False) -> dict[str, Any]:
        """The step's state after the tool's answer: done, partly done (what was made), or as it was (a skipped one
        that is run again counts as pending again). looked: its page was only read. Reading never undoes a skip: the
        web app reads the step once more right after Skip for now, and the next tool's step then stayed shut."""
        tool, step, was = found.plugin.id, found.step["id"], found.record["state"]
        if answer["status"] == "done":
            return self.progress.set(tool, step, "done", answer["made"])  # kept: the last page says what was set up
        if looked and was == "skipped":
            return found.record
        if answer["status"] == "partly-done":
            return self.progress.set(tool, step, "partly-done", answer["made"])
        if was in ("skipped", "done"):
            return self.progress.set(tool, step, "pending")
        return found.record

    def in_use(self, person: dict[str, Any], but: str) -> tuple[dict[str, str], bool]:
        """Where the tool that was connected first is (known.py)."""
        return in_use(self.registry, self.caller, person, but, self.picked.kept())

    def held(self, person: dict[str, Any], but: str) -> str:
        """The AWS account every later tool uses, "" while none is connected. When a tool can't say, the account last confirmed counts."""
        at, all_said = self.in_use(person, but)
        return at.get("account", "") or ("" if all_said else self.check.confirmed())

    def disconnected(self, tool: str, step: str = CONNECT_STEP) -> None:
        """This computer was disconnected from AWS (Settings): the tool's own step that connects it is to be done again
        (Connect AWS at its first page; any other step, such as "turn-on", asks its tool where it stands)."""
        self.check.unconfirm()
        try:
            self.progress.set(tool, step, "pending")
            if step == CONNECT_STEP:
                self.connect.start_again(key(tool, step))
            if tool == LEDGER:
                self.budget.start_again(LEDGER_BUDGET)
        except ProgressError as e:
            log.warning("first run: %s", e)

    def open_again(self, found: Found, step: str, person: dict[str, Any]) -> dict[str, str] | None:
        """An answer's back_to: an earlier step of the same tool counts as pending again, so the person can do it once
        more (a sign-in that ran out). Any other name is dropped."""
        steps, _ = self.lists(every=True)
        if not any(p.id == found.plugin.id and s["id"] == step for p, s in steps[:found.index]):
            return None
        self.progress.set(found.plugin.id, step, "pending")
        return {"tool": found.plugin.id, "id": step}


def build_router(flow: ToolSteps, who: Who) -> APIRouter:
    """The routes in the list above, with those of the budget, the new account and the windows. who: the signed-in person."""
    router = APIRouter()
    owner = flow.owner

    def owner_or_error(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.allowed(request, who, owner.is_owner, ONLY_ADMIN, owner)

    aws_budget.add_routes(router, flow, who, owner_or_error)
    aws_new_account.add_routes(router, flow, who, owner_or_error)

    def tool_name(tool: str) -> str:
        """As the menu calls it, for the window that says it is done on AWS."""
        p = next((p for p in flow.registry.plugins() if p.id == tool), None)
        return LEDGER_NAME if tool == LEDGER else "" if p is None else ((p.manifest or {}).get("section") or {}).get("label") or p.name

    aws_windows.add_routes(router, flow.windows, owner_or_error, lambda request: request.cookies.get(BROWSER, ""), tool_name)

    def step_or_error(tool: str, step: str) -> Found | JSONResponse:
        if not STEP_ID.fullmatch(step) or not STEP_ID.fullmatch(tool):
            return error(404, "There is no such setup step.")
        found = flow.find(tool, step)
        if found is None:
            return error(404, "There is no such setup step. The tool may have been removed, or it is still starting.")
        return found

    def ask(found: Found, person: dict[str, Any], method: str, body: Any) -> Any:
        p = found.plugin
        draws = {"headers": TURN_ON_DRAWS} if found.step["id"] == TURN_ON else {}
        try:
            raw = flow.caller.call(p.registration or {}, method, found.step["endpoint"], person, body, **draws)
        except PluginError as e:
            return error(e.status, f"{p.name}: {e.plain}", e.problems, e.details)
        return reply(found, person, raw, looked=method == "GET")

    def console_screen(found: Found, raw: dict[str, Any]) -> Any:
        """An answer of the console's own: shown, the step's state unchanged."""
        answer = clean_answer(raw, [])
        r = found.record
        return {"step": {"tool": found.plugin.id, "id": found.step["id"], "state": r["state"], "made": r["made"]},
                "answer": answer, **flow.check.shown(found.plugin.id)}

    def another_account(found: Found, other: OtherAccount) -> Any:
        """Refused before the tool was sent anything: the step stays where it is."""
        flow.check.refuse(found.plugin.id, other)
        return console_screen(found, {"status": "waiting", "made": [], "view": {}})

    def checked(found: Found, person: dict[str, Any], answer: dict[str, Any]) -> JSONResponse | None:
        """The console's own look at the account a tool's turn-on step names, whatever the tool made of the number it was sent.
        A tool that is on elsewhere, or does not say where, does not get its tick; that is an error, as something is connected."""
        p, said = found.plugin, answer["view"].get("values", {}).get("account", "")
        try:
            if answer["status"] != "done":
                if ACCOUNT.fullmatch(said):
                    flow.check.right(said)
                return None
            if flow.check.entered() is None:
                return None
            if not ACCOUNT.fullmatch(said):
                said = place_of(flow.registry, flow.caller, person, p.id)
            if not said:
                return error(502, NOT_SAID.format(name=p.name))
            if not same(said, flow.held(person, p.id)):   # the other tools' account is right, whatever number was entered
                flow.check.right(said)
        except CannotTell as e:
            return error(409, e.plain)
        except OtherAccount as e:
            if answer["status"] == "done":
                return error(409, ELSEWHERE.format(name=p.name))
            flow.check.refuse(p.id, e)
        return None

    def reply(found: Found, person: dict[str, Any], raw: Any, looked: bool = False) -> Any:
        p = found.plugin
        answer = clean_answer(raw, found.step["fields"])
        if answer is None:
            return error(502, f"{p.name}: it answered in a way the console cannot read",
                         details="a setup step's answer needs a status: working, waiting, partly-done or done")
        if found.step["id"] == TURN_ON and found.record["state"] != "done" and (no := checked(found, person, answer)) is not None:
            return no
        back = answer.pop("back_to", None)
        try:
            record = flow.record(found, answer, looked)
            back = flow.open_again(found, back, person) if back else None
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("first run: %s/%s is %s", p.id, found.step["id"], record["state"])
        return {"step": {"tool": p.id, "id": found.step["id"], "state": record["state"], "made": record["made"]},
                "answer": answer, **({"back": back} if back else {}), **flow.check.shown(p.id)}

    @router.get("/api/v1/setup/steps")
    def state(request: Request) -> Any:
        phase = owner.phase()
        if phase != "ready":
            # Before the owner exists, nobody is signed in: where setup stands, and nothing about the tools.
            return {"phase": phase, "setup": SETUP_PAGE}
        person = owner_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        return flow.state()

    def view_now(tool: str, step: str, request: Request) -> Any:
        person = owner_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        found = step_or_error(tool, step)
        if isinstance(found, JSONResponse):
            return found
        if found.record["state"] not in ("done", "skipped") and not flow.before_open(found):
            return error(409, "Finish the steps before this one first.")
        return ask(found, person, "GET", None)

    # ------------------------------------------------------------------ Connect AWS in one visit (before the routes
    # for any step, which would hand this one to the tool)

    def connect_step(tool: str, request: Request) -> tuple[Found, dict[str, Any]] | JSONResponse:
        person = owner_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        found = step_or_error(tool, CONNECT_STEP)
        if isinstance(found, JSONResponse):
            return found
        if found.record["state"] == "done" and has_page(found.plugin) and off_now(found, person):   # done here once, and off since
            flow.disconnected(tool)
            found = flow.find(tool, CONNECT_STEP) or found
        if found.record["state"] != "done" and not flow.before_open(found):
            return error(409, "Finish the steps before this one first.")
        return found, person

    def off_now(found: Found, person: dict[str, Any]) -> bool:
        """A tool with a page of its own says itself whether it is on. In doubt it is as it was."""
        try:
            return ask_for(flow, found.plugin, person).page()["on"] is False
        except PageRefused:
            return False

    def connect_reply(found: Found, record: dict[str, Any] | None = None, extra: dict[str, Any] | None = None) -> Any:
        r = record or found.record
        s = flow.connect.state(key(found.plugin.id, CONNECT_STEP))
        # account_checked: AWS's value names the account entered, the new one, or the one typed beside it, so the page asks nothing and
        # the test is next.
        ok = {"account_checked": True} if s["returned"] and (s["matched"] or flow.check.known(s["account"])) else {}
        return {"step": {"tool": found.plugin.id, "id": CONNECT_STEP, "state": r["state"], "made": r["made"]},
                "state": {**shown(s), **ok}, **flow.check.shown(found.plugin.id, s["account"] if s["matched"] else ""), **(extra or {})}

    def fill_in_region(found: Found, person: dict[str, Any]) -> None:
        """Connect AWS starts with the region the other connected tools use, until the person has begun the step."""
        k = key(found.plugin.id, CONNECT_STEP)
        if found.record["state"] != "done" and not flow.connect.begun(k):
            flow.connect.start_in(k, of_aws(flow.registry, flow.caller, person, found.plugin.id).get("region", ""))

    def connect_view_now(tool: str, request: Request) -> Any:
        found = connect_step(tool, request)
        if isinstance(found, JSONResponse):
            return found
        fill_in_region(*found)
        if found[0].record["state"] != "done":   # the AWS page needs its address on AWS
            try:
                flow.connect.look(key(tool, CONNECT_STEP), str(request.base_url).rstrip("/"),
                                  (found[0].plugin.registration, found[1], found[0].plugin.name))
            except ProgressError as e:
                log.warning("first run: %s", e)
        return connect_reply(found[0])

    def connect_file_now(tool: str, request: Request) -> Any:
        """The setup file, as a download: the owner only, made for this computer and the answers
        so far. It holds this computer's public certificate and no key; it is not kept or logged here."""
        asked = connect_step(tool, request)
        if isinstance(asked, JSONResponse):
            return asked
        found, person = asked
        if found.record["state"] == "done":
            return error(409, "This step is already done.")
        if why := flow.agreed(tool, person):
            return error(409, why)
        try:
            text = flow.connect.setup_file(key(tool, CONNECT_STEP), str(request.base_url).rstrip("/"),
                                           (found.plugin.registration, person, found.plugin.name))
        except Refused as e:
            return error(e.status, e.plain)
        log.info("first run: %s/%s setup file handed out", tool, CONNECT_STEP)
        return Response(text, media_type="application/yaml", headers={
            "Content-Disposition": f'attachment; filename="{SETUP_FILE}"', "Cache-Control": "no-store"})

    @router.get("/api/v1/setup/steps/{tool}/" + CONNECT_STEP + "/file")
    async def connect_file(tool: str, request: Request) -> Any:
        return await run_in_threadpool(connect_file_now, tool, request)

    @router.get("/api/v1/setup/steps/{tool}/" + CONNECT_STEP)
    async def connect_view(tool: str, request: Request) -> Any:
        return await run_in_threadpool(connect_view_now, tool, request)

    def connect_run_now(tool: str, request: Request, body: Any) -> Any:
        asked = connect_step(tool, request)
        if isinstance(asked, JSONResponse):
            return asked
        found, person = asked
        if isinstance(body, JSONResponse):
            return body
        action, values = body.get("action"), body.get("input", {})
        if action not in CONNECT_ACTIONS:
            return error(422, "action must be one of: " + ", ".join(CONNECT_ACTIONS), {"action": "not one of this step's"})
        if not isinstance(values, dict):
            return error(422, "input must be an object", {"input": "an object"})
        if found.record["state"] == "done":
            return error(409, "This step is already done.")
        if why := flow.agreed(tool, person):
            return error(409, why)
        k, record = key(tool, CONNECT_STEP), None
        fill_in_region(found, person)
        try:
            extra = flow.connect.act(k, action, values, str(request.base_url).rstrip("/"),
                                     (found.plugin.registration, person, found.plugin.name))
            connection = extra.pop("connection", None)
            if connection is not None:   # finish: the tool has saved it
                words = f"AWS account ending {str(connection.account)[-4:]}. Buckets go in {connection.region}."
                record = flow.progress.set(tool, CONNECT_STEP, "done", [words])
                flow.connect.finished(k)
            elif found.record["state"] == "skipped":   # a skipped step that is run again counts as pending again
                record = flow.progress.set(tool, CONNECT_STEP, "pending")
        except Refused as e:
            return error(e.status, e.plain)
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("first run: %s/%s %s", tool, CONNECT_STEP, action)   # the action's name only, never what was sent
        return connect_reply(found, record, extra)

    @router.post("/api/v1/setup/steps/{tool}/" + CONNECT_STEP)
    async def connect_run(tool: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(connect_run_now, tool, request, body)

    def link_place(return_key: str, value: str) -> str:
        """The tool AWS's link is about, by its return key; for S3's step also with another key, as its page then says what is wrong."""
        steps, _ = flow.lists(every=True)
        return flow.pages.whose(return_key) or flow.pages.late(value) or next((p.id for p, s in steps if s["id"] == CONNECT_STEP), "")

    def carries_key(tool: str, return_key: str) -> bool:
        kept = flow.connect.state(key(tool, CONNECT_STEP))["return_key"] if tool else ""
        return flow.pages.whose(return_key) is not None or bool(kept and return_key and hmac.compare_digest(kept.encode(), return_key.encode()))

    def from_aws_now(request: Request) -> Response:
        """AWS's link, and which window goes on with it (windows.py). Nobody signed in at this address: only a link with this setup's own
        return key, while an admin's window waits for it, is looked at, as that admin's; anything else is as it was before windows.py."""
        person, return_key = who(request), request.query_params.get("key", "")
        place = link_place(return_key, request.query_params.get("from", "")) if person is None or owner.is_owner(person) else ""
        waits = flow.windows.waiter(place) if person is None and carries_key(place, return_key) else None
        if waits is not None and not owner.is_owner(waits):
            waits = None
        answer = from_aws_as(request, person or waits)
        return aws_windows.on_to(flow.windows, place if person or waits else "", answer, person)

    def from_aws_as(request: Request, person: dict[str, Any] | None) -> Response:
        """AWS's link FinishInTidewater. The value is kept for the page that asks "Is this the right account?"; nothing
        is tested or saved here, and nothing is kept for anyone but the signed-in owner, or for a step that is not at
        its AWS pages. A value that is not kept is dropped, and the browser goes to the page with the paste box; the end of
        the address (#paste-signed-out, #paste-old, #paste-other-account, #paste-unusable) tells that page which words to say."""
        if person is None:   # before the owner exists the gate has sent the browser to setup already. The value is not carried through the sign-in: the pages say so, and what to do
            return RedirectResponse("/signin/start?next=" + quote(BACK_FROM_AWS, safe=""), status_code=303)
        if not owner.is_owner(person):
            return RedirectResponse("/app/", status_code=303)
        return_key, value = request.query_params.get("key", ""), request.query_params.get("from", "")

        def in_first_setup(tool: str, came: str) -> Response:
            """EC2 and Redshift, set up from the first setup: back to their step there, or to what is on."""
            to = "#on" if flow.pages.state(tool)["done"] else f"?step={tool}/{TURN_ON}#{came}"
            return RedirectResponse(CONNECT_PAGES + to, status_code=303)
        if (mine := flow.pages.whose(return_key)) is not None and (p := flow.registry.get(mine)) is not None and has_page(p):
            came, first = "confirm", flow.pages.state(mine)["first"]
            try:
                flow.pages.act(mine, "returned", {"value": value}, ask_for(flow, p, person), link=True)
            except (PageRefused, ProgressError):
                came = "paste"   # the value is dropped: the page with the paste box says so
            if came == "confirm" and "other_account" in flow.check.shown(mine):   # a stack left elsewhere earlier says nothing about this one
                came = "other-account"   # not the account entered: nothing was kept
            log.info("tool page: %s came back from AWS, value %s", mine, "kept" if came == "confirm" else "not kept")
            if first:
                return in_first_setup(mine, came)
            return RedirectResponse(f"/app/tools/{mine}/setup" + ("" if came == "confirm" else "#" + came), status_code=303)
        if (late := flow.pages.late(value)) is not None:   # a used link, or one of other choices: nothing of it is kept
            log.info("tool page: %s came back from AWS by an older link, value not kept", late)
            return in_first_setup(late, "paste-old")
        steps, _ = flow.lists(every=True)
        tool = next((p.id for p, s in steps if s["id"] == CONNECT_STEP), None)
        found = flow.find(tool, CONNECT_STEP) if tool else None
        if found is None or found.record["state"] == "done" or not flow.before_open(found):
            return RedirectResponse(CONNECT_PAGES, status_code=303)
        k = key(found.plugin.id, CONNECT_STEP)
        try:
            came = flow.connect.came_back(k, value, (found.plugin.registration, person, found.plugin.name), return_key)
            kept = came == "kept"
            if kept and found.record["state"] == "skipped":
                flow.progress.set(found.plugin.id, CONNECT_STEP, "pending")
        except ProgressError as e:
            log.warning("first run: %s", e)
            came, kept = "unusable", False
        log.info("first run: %s/%s came back from AWS, value %s", found.plugin.id, CONNECT_STEP, "kept" if kept else "not kept")
        # The page opens the step to do now; when that is another tool's, the address names this one.
        mine = {"tool": found.plugin.id, "id": CONNECT_STEP}
        pages = CONNECT_PAGES if flow.state()["current"] == mine else f"{CONNECT_PAGES}?step={found.plugin.id}/{CONNECT_STEP}"
        if kept:
            return RedirectResponse(pages + "#confirm", status_code=303)
        if came == "other":
            return RedirectResponse(pages + "#other-account", status_code=303)
        there = reached(flow.connect.state(k), "paste")
        return RedirectResponse(pages + (f"#paste-{came}" if there else ""), status_code=303)

    @router.get(RETURN_ADDRESS)
    async def from_aws(request: Request) -> Response:
        return await run_in_threadpool(from_aws_now, request)

    @router.get("/api/v1/setup/steps/{tool}/{step}")
    async def view(tool: str, step: str, request: Request) -> Any:
        return await run_in_threadpool(view_now, tool, step, request)

    def run_now(tool: str, step: str, request: Request, body: Any) -> Any:
        person = owner_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        if isinstance(body, JSONResponse):
            return body
        action = body.get("action", "continue")
        if action not in ACTIONS and not (action == BACK and step == TURN_ON):
            return error(422, "action must be start, continue or retry", {"action": "start, continue or retry"})
        values, problem = check_input(body.get("input"))
        if values is None:
            return error(422, problem or "input", {"input": problem or ""})
        found = step_or_error(tool, step)
        if isinstance(found, JSONResponse):
            return found
        if found.record["state"] == "done":
            return error(409, "This step is already done.")
        if not flow.before_open(found):
            return error(409, "Finish the steps before this one first.")
        if why := flow.agreed(tool, person):
            return error(409, why)
        flow.check.clear(tool)
        # Try again carries on: the tool gets what the console knows was made, and decides itself what is left.
        body = {"action": action, "input": values, "made": found.record["made"]}
        # A tool that connects to AWS with a role of its own is told where the others are; no other tool hears of it.
        if step == TURN_ON:
            try:
                entered = flow.check.entered()
                flow.check.lines(values)
            except CannotTell as e:
                return error(409, e.plain)
            except OtherAccount as e:
                return another_account(found, e)
            # The number entered goes beside the input, never in it, and never one the browser sent.
            values.pop("entered", None)
            if entered is not None:
                body["account"] = entered
            if known := of_aws(flow.registry, flow.caller, person, tool):
                body["known"] = known
        return ask(found, person, "POST", body)

    @router.post("/api/v1/setup/steps/{tool}/{step}")
    async def run(tool: str, step: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(run_now, tool, step, request, body)

    def skip_now(tool: str, step: str, request: Request) -> Any:
        person = owner_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        found = step_or_error(tool, step)
        if isinstance(found, JSONResponse):
            return found
        if not found.step["skippable"]:
            return error(409, "This step cannot be skipped.")
        if found.record["state"] in ("done", "skipped"):
            return error(409, f"This step is already {found.record['state']}.")
        if not flow.before_open(found):
            return error(409, "Finish the steps before this one first.")
        try:
            record = flow.progress.set(tool, step, "skipped", found.record["made"])
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("first run: %s/%s is skipped", tool, step)
        return {"step": {"tool": tool, "id": step, "state": record["state"], "made": record["made"]}}

    @router.post("/api/v1/setup/steps/{tool}/{step}/skip")
    async def skip(tool: str, step: str, request: Request) -> Any:
        return await run_in_threadpool(skip_now, tool, step, request)

    @router.post("/api/v1/setup/help")
    async def help_text(request: Request) -> Any:
        """"Get help from an AI assistant": the fixed text to copy, with AWS's own error scrubbed. Sends nothing. Open
        while the console is being set up (the setup code has help too); after that, for anyone signed in."""
        if owner.phase() == "ready" and isinstance(no := guard.signed_in(request, who), JSONResponse):
            return no
        body = await json_object(request)
        if isinstance(body, JSONResponse):
            return body
        topic, tool, said = body.get("topic"), body.get("tool", ""), body.get("error", "")
        if not isinstance(tool, str) or not isinstance(said, str) or not isinstance(topic, str):
            return error(422, "Send a topic, and a tool and an error as text.")
        text = ai_help.text(topic, tool, said)
        if text is None:
            return error(404, "There is no help text for that.")
        return {"text": text}

    return router
