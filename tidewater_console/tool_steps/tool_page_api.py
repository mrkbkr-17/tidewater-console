"""The routes of a tool's own page (tool_page.py; docs/console-plugins.md, "The tool's page and its setup in seven steps").

    GET  /api/v1/setup/tools                  which tools with a page of their own are on, for anyone with a console role; for an admin
                                              also the first setup's choice: {picked, next, first_setup}
    POST /api/v1/setup/tools                  {"picked": [ids]}: the tools chosen, [] for "Skip for now"; admins only
    POST /api/v1/setup/tools/<tool>/use-account   {"account"}: "Use ... instead", for the account refused last (account_check.py)
    GET  /api/v1/setup/tools/<tool>           one tool's words, whether it is on, and (the owner) where its setup stands
    POST /api/v1/setup/tools/<tool>           {action, input}: one press; the owner only
    GET  /api/v1/setup/tools/<tool>/file      the setup file, as a download; the owner only

AWS's link comes back to /setup/aws, as for Connect AWS in one visit (api.py): the return key says whose it is.
"""

from __future__ import annotations

import logging
import time
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from starlette.concurrency import run_in_threadpool

from .. import guard, people
from ..aws_disconnect import TURN_ON
from ..catalog import called, offered_levels
from ..firstrun.state import StateError
from ..ledger import LEDGER, old_stack
from ..errors import error
from ..guard import Who
from ..limits import json_object
from ..plugins.registry import Plugin
from ..plugins.setup_steps import STEP_ID
from . import ids
from .account_check import CHANGED
from .budget import LEDGER_STEP, WARNS, read_own
from .known import stack_of
from .picked import MOST, NOT_SAVED, can_connect, stands
from .progress import ProgressError, key
from .tool_page import ACTIONS, Refused, Tool, shown

log = logging.getLogger("tidewater_console.tool_steps")
NO_SUCH = "There is no such tool here. It may have been removed, or it is still starting."
NO_ROLE = "You have no role in this console yet, so no tool shows here."
ONLY_OWNER = "Only an admin of this console can turn a tool on."
NOT_THERE = "One of these tools is not installed, or it cannot be turned on from here. Reload the page."


def has_page(p: Plugin) -> bool:
    """Whether the tool runs and has a setup page of its own."""
    return p.registration is not None and (p.manifest or {}).get("setup_page") is True


def ask_for(flow: Any, p: Plugin, person: dict[str, Any]) -> Tool:
    """The calls of one tool, made as this person, with what the other tools and the catalog say about it."""
    compares = any(s["id"] == TURN_ON for s in (p.manifest or {}).get("setup_steps", []))   # EC2 and Redshift, as with that step
    return Tool(flow.caller, p.registration or {}, person, p.name, compares, called=partial(called, ids.listed(p.id)), held=partial(flow.held, person, p.id),
                own_stack=partial(stack_of, flow.registry, flow.caller, person, p.id), offered=partial(offered_levels, ids.listed(p.id)))


def any_on(flow: Any, person: dict[str, Any]) -> bool | None:
    """Whether a tool with a page of its own is turned on, asked of the tools themselves: once its last page is left, the console
    keeps nothing of that setup. None: no tool says so, but one could not be asked just now."""
    there = flow.registry.plugins()
    asked = [p for p in there if has_page(p)]
    doubt = any(p.waiting for p in there)

    def one(p: Plugin) -> bool | None:
        try:
            return ask_for(flow, p, person).page()["on"] is True
        except Refused:
            return None
    if asked:
        with ThreadPoolExecutor(min(8, len(asked)), thread_name_prefix="tool-page") as pool:
            said = list(pool.map(one, asked))
        if True in said:
            return True
        doubt = doubt or None in said
    return None if doubt else False


def build_router(flow: Any, who: Who, team_role: str, tool_role: people.ToolRole | None = None) -> APIRouter:
    """tool_role: as in plugins/api.py."""
    router = APIRouter()
    pages = flow.pages

    def sees(p: Plugin, person: dict[str, Any]) -> bool:
        return people.is_admin(person, p.id, team_role, tool_role)

    def someone(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.signed_in(request, who, flow.owner)

    def the_tool(tool: str, person: dict[str, Any]) -> Plugin | JSONResponse:
        p = flow.registry.get(tool) if STEP_ID.fullmatch(tool) else None
        if p is None or not has_page(p) or not sees(p, person):
            return error(404, NO_SUCH)
        return p

    def refused(e: Refused) -> JSONResponse:
        return error(e.status, e.plain, e.fields)

    def listed(request: Request) -> Any:
        person = someone(request)
        if isinstance(person, JSONResponse):
            return person
        runs = flow.owner.is_owner(person)
        if team_role not in person["roles"]:
            return error(403, NO_ROLE)
        there = [p for p in flow.registry.plugins() if has_page(p) and sees(p, person)]

        def one(p: Plugin) -> tuple[str, dict[str, Any]]:
            asked = time.monotonic()
            try:
                page = ask_for(flow, p, person).page()
            except Refused:
                return p.id, {"on": None}   # not known just now: never said to be off
            s = pages.look(p.id, page["on"], asked) if runs else None
            half = s is not None and s["begun"] and not s["change"] and not s["done"]
            return p.id, {"on": page["on"], "name": page["name"], **({"step": s["step"]} if half and s else {}),
                          **(old_stack(p.id, flow.registry.get) if runs else {})}
        found: dict[str, dict[str, Any]] = {}
        if there:
            with ThreadPoolExecutor(min(8, len(there)), thread_name_prefix="tool-page") as pool:
                found = dict(pool.map(one, there))
        return {"tools": found, "runs": runs, **(chosen({t: v["on"] for t, v in found.items()}) if runs else {})}

    def chosen(on: dict[str, bool | None]) -> dict[str, Any]:
        """picked: what was chosen and is still installed, null when nobody was ever asked. next: the first of those not turned on yet, or null. first_setup: the
        page that asks is still to be answered or its tools turned on, so the app leads an admin there; in doubt, no.
        on: what the tools with a page of their own say of themselves."""
        there = flow.registry.plugins()
        able = {p.id: p for p in there if can_connect(p)}
        records = flow.progress.read()
        picked = [ids.plugged(flow.registry, t) for t in flow.picked.still({p.id for p in there})]
        states = {t: stands(p, records, on.get(t)) for t, p in able.items()}
        todo = [t for t in picked if states.get(t) == "off"]
        leads = flow.picked.open()
        if leads and (all(t in states and states[t] != "off" for t in picked) if picked else "on" in states.values()):
            leads = False
            try:
                flow.picked.over()
            except ProgressError as e:
                log.warning("first run: %s", e)
        return {"picked": picked if picked or flow.picked.asked() else None, "next": todo[0] if todo else None, "first_setup": leads and bool(able)}

    def pick_now(request: Request, body: Any) -> Any:
        person = someone(request)
        if isinstance(person, JSONResponse):
            return person
        if not flow.owner.is_owner(person):
            return error(403, ONLY_OWNER)
        if isinstance(body, JSONResponse):
            return body
        picked = body.get("picked")
        if not isinstance(picked, list) or len(picked) > MOST or not all(isinstance(t, str) for t in picked) \
                or len(set(picked)) != len(picked):
            return error(422, "picked must be a list of tools, each once", {"picked": "a list of tools"})
        if not {ids.listed(t) for t in picked} <= {ids.listed(p.id) for p in flow.registry.plugins() if can_connect(p)} | set(flow.picked.waiting()):
            return error(422, NOT_THERE, {"picked": NOT_THERE})
        try:
            flow.picked.keep(picked)
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("first run: %d tools chosen", len(picked))
        doc = listed(request)
        return doc if isinstance(doc, JSONResponse) else {k: doc[k] for k in ("picked", "next", "first_setup")}

    @router.post("/api/v1/setup/tools")
    async def pick(request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(pick_now, request, body)

    def use_now(tool: str, request: Request, body: Any) -> Any:
        """The number is replaced and nothing is connected: the step is at its AWS page already, where the refusal put it."""
        person = someone(request)
        if isinstance(person, JSONResponse):
            return person
        if not flow.owner.is_owner(person):
            return error(403, ONLY_OWNER)
        if isinstance(body, JSONResponse):
            return body
        if not STEP_ID.fullmatch(tool) or flow.registry.get(tool) is None:
            return error(404, NO_SUCH)
        try:
            number = flow.check.use(tool, body.get("account"))
        except (StateError, OSError) as e:
            log.warning("first run: the account number could not be saved (%s)", type(e).__name__)
            return error(500, NOT_SAVED)
        if number is None:
            return error(409, CHANGED)
        log.info("first run: %s, the account that was refused is now the one to use", tool)
        return {"number": number}

    @router.post("/api/v1/setup/tools/{tool}/use-account")
    async def use_account(tool: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(use_now, tool, request, body)

    @router.get("/api/v1/setup/tools")
    async def tools(request: Request) -> Any:
        return await run_in_threadpool(listed, request)

    def reply(p: Plugin, person: dict[str, Any], extra: dict[str, Any] | None = None) -> Any:
        asked = time.monotonic()
        try:
            page = ask_for(flow, p, person).page()
        except Refused as e:
            return refused(e)
        if not flow.owner.is_owner(person):
            # Which account and what was picked half-way are the owner's; what the tool may do is for whoever may use it.
            return {"tool": p.id, "page": {k: v for k, v in page.items() if k not in ("account", "region_now", "answers_now")}, "runs": False, "state": None}
        s = pages.look(p.id, page["on"], asked)
        # What the other tools use, asked only where it is drawn, and not kept.
        known = flow.in_use(person, p.id)[0] if s["begun"] and not page["on"] and s["step"] in (3, 4, 5) else {}
        if s["change"]:   # the stack that is there goes by the name AWS sent back
            page["stack"] = stack_of(flow.registry, flow.caller, person, p.id) or page["stack"]
        ok = {"account_checked": True} if s["value"] and (s["matched"] or flow.check.known(s["account"])) else {}   # nothing is asked
        if s["begun"] and not s["done"] and not known and pages.asks(s, page):
            ok["type_account"] = True
        return {"tool": p.id, "page": page, "runs": True, "state": {**shown(s), **ok}, **flow.check.shown(p.id), **({"known": known} if known else {}),
                **old_stack(p.id, flow.registry.get), **(extra or {})}

    def view_now(tool: str, request: Request) -> Any:
        person = someone(request)
        if isinstance(person, JSONResponse):
            return person
        p = the_tool(tool, person)
        return p if isinstance(p, JSONResponse) else reply(p, person)

    @router.get("/api/v1/setup/tools/{tool}")
    async def view(tool: str, request: Request) -> Any:
        return await run_in_threadpool(view_now, tool, request)

    def owners(tool: str, request: Request) -> tuple[Plugin, dict[str, Any]] | JSONResponse:
        person = someone(request)
        if isinstance(person, JSONResponse):
            return person
        if not flow.owner.is_owner(person):
            return error(403, ONLY_OWNER)
        p = the_tool(tool, person)
        return p if isinstance(p, JSONResponse) else (p, person)

    def run_now(tool: str, request: Request, body: Any) -> Any:
        asked = owners(tool, request)
        if isinstance(asked, JSONResponse):
            return asked
        if isinstance(body, JSONResponse):
            return body
        p, person = asked
        action, values = body.get("action"), body.get("input", {})
        if action not in ACTIONS:
            return error(422, "action must be one of: " + ", ".join(ACTIONS), {"action": "not one of these"})
        if not isinstance(values, dict):
            return error(422, "input must be an object", {"input": "an object"})
        if why := flow.agreed(p.id, person):
            return error(409, why)
        if action == "first":   # what was confirmed on "Check your choices", never what the page sends
            values = {**values, "make": flow.make_of(p.id), "answers": flow.answers_of(p.id)}
        try:
            extra = pages.act(p.id, action, values, ask_for(flow, p, person))
        except Refused as e:
            return refused(e)
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("tool page: %s %s", p.id, action)   # the action's name only, never what was sent
        return reply(p, person, extra)

    @router.post("/api/v1/setup/tools/{tool}")
    async def run(tool: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(run_now, tool, request, body)

    def file_now(tool: str, request: Request) -> Any:
        asked = owners(tool, request)
        if isinstance(asked, JSONResponse):
            return asked
        p, person = asked
        if why := flow.agreed(p.id, person):
            return error(409, why)
        try:
            more = {"budget": lambda level: flow.budget_of(p.id) if level in WARNS else None,
                    "own": lambda raw: flow.budget.keep_own(key(p.id, LEDGER_STEP), read_own(raw))} if p.id == LEDGER else {}
            name, text = pages.setup_file(p.id, str(request.base_url).rstrip("/"), ask_for(flow, p, person), **more)
        except Refused as e:
            return refused(e)
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("tool page: %s setup file handed out", p.id)
        return Response(text, media_type="application/json" if name.endswith(".json") else "application/yaml",
                        headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})

    @router.get("/api/v1/setup/tools/{tool}/file")
    async def file(tool: str, request: Request) -> Any:
        return await run_in_threadpool(file_now, tool, request)

    return router
