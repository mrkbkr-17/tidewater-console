"""GET /api/v1/setup/tool-facts: what each tool may do and its region question, also before it is installed. Admins only."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from .. import guard
from ..guard import Who
from ..tool_steps.owner import ONLY_ADMIN
from .facts import ToolFacts, shown


def build_router(flow: Any, who: Who) -> APIRouter:
    """The one route. flow: the tools' steps (tool_steps/api.ToolSteps); who: the signed-in person."""
    router = APIRouter()
    facts = ToolFacts(flow)

    def listed(request: Request) -> Any:
        person = guard.allowed(request, who, flow.owner.is_owner, ONLY_ADMIN, flow.owner)
        return person if isinstance(person, JSONResponse) else {"tools": [shown(f) for f in facts.now(person)]}

    @router.get("/api/v1/setup/tool-facts")
    async def tool_facts(request: Request) -> Any:
        return await run_in_threadpool(listed, request)

    return router
