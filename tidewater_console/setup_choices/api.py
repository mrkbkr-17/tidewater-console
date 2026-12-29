"""The routes of the choices (store.py), for an admin only.

    GET   /api/v1/setup/choices            {v, mark, admin, tools, signin, signin_fixed, each: {id: {level, region, account, on}}, confirmed, begun, again}
                                           begun: something was answered here. again: tools that say something else now than was confirmed
                                           later: the first setup is over, this adds a tool
    PATCH /api/v1/setup/choices            any of {tools, signin, each: {id: {level, region}}}; the same answer. {without: [id]}: left out, the rest stays confirmed
    POST  /api/v1/setup/choices/confirm    {mark}: exactly what was shown; another mark, 409. The same answer. {mark, tool}: only that one of "again"
    GET   /api/v1/setup/place              {v, kept}: where the person is in the setup (kept.py); kept null: nothing was ever kept here
    PATCH /api/v1/setup/place              any of its fields, null takes one away; the same answer
    POST  /api/v1/setup/aws-link           {page, region, stack, account, to}, where a button into an AWS account leads (../aws_link.py): {v, kind, open, page, portal}
    GET   /api/v1/setup/aws-accounts       {v, managed, tools: {id: number}, sign_in}: the account Tidewater manages, each connected tool's, and the one AWS's sign-in file names

A refusal has {error, fields?, why?}; why: changed, installing or on. Never a password, a setup code or a key in any answer.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .. import aws_link, guard
from ..errors import error
from ..guard import Who
from ..limits import json_object
from ..tool_steps.progress import ProgressError
from ..tool_steps.tool_page_api import ONLY_OWNER
from .store import Choices, No

NO_PAGE = "Tidewater doesn’t know that page of AWS."


def build_router(choices: Choices, who: Who) -> APIRouter:
    """The routes. who: the person signed in, or None. Each answer waits in a thread, as a look at the choices asks the tools."""
    router = APIRouter()

    def answer(request: Request, do: Callable[[dict[str, Any]], dict[str, Any]], body: Any = None) -> Any:
        owner = choices.flow.owner
        person = guard.allowed(request, who, owner.is_owner, ONLY_OWNER, owner)
        if isinstance(person, JSONResponse):
            return person
        if isinstance(body, JSONResponse):
            return body
        try:
            return JSONResponse(do(person), headers={"Cache-Control": "no-store"})
        except No as e:
            return error(e.status, e.plain, e.fields, why=e.why)
        except ProgressError as e:
            return error(500, e.args[0])

    @router.get("/api/v1/setup/choices")
    async def view(request: Request) -> Any:
        return await run_in_threadpool(answer, request, choices.view)

    @router.patch("/api/v1/setup/choices")
    async def change(request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(answer, request, lambda person: choices.change(person, body), body)

    @router.get("/api/v1/setup/place")
    async def place(request: Request) -> Any:
        return await run_in_threadpool(answer, request, lambda person: {"v": 1, "kept": choices.kept.read()})

    def keep(body: dict[str, Any]) -> dict[str, Any]:
        try:
            return {"v": 1, "kept": choices.kept.change(body)}
        except ValueError:
            raise No(422, "This can’t be kept.") from None

    @router.patch("/api/v1/setup/place")
    async def keep_place(request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(answer, request, lambda person: keep(body), body)

    def to_aws(body: dict[str, Any]) -> dict[str, Any]:
        said = {k: body.get(k) or "" for k in ("page", "region", "stack", "account", "to")}
        if not all(isinstance(v, str) for v in said.values()):
            raise No(422, NO_PAGE)
        try:
            return {"v": 1, **aws_link.link(**said, portal=(choices.kept.read() or {}).get("link") or "")}
        except ValueError:
            raise No(422, NO_PAGE) from None

    @router.post("/api/v1/setup/aws-link")   # nothing is changed; an account number belongs in no address and no log
    async def link(request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(answer, request, lambda person: to_aws(body), body)

    @router.get("/api/v1/setup/aws-accounts")   # which account to name on top of steps on AWS; for an admin only, as all of these
    async def accounts(request: Request) -> Any:
        return await run_in_threadpool(answer, request, lambda person: {"v": 1, **choices.accounts(person)})

    @router.post("/api/v1/setup/choices/confirm")
    async def confirm(request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(answer, request, lambda person: choices.confirm(person, body.get("mark"), body.get("tool")), body)

    return router
