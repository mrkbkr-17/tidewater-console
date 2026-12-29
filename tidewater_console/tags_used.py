"""The tags on what people have in AWS, as each tool sees them (docs/console-plugins.md section 4, "Tags from the one list").

    GET  /api/v1/tags/used            {values: {tag: [values used before]}}, for the pull-downs of a form (console team)
    GET  /api/v1/settings/tags/used   each tool's counts and things, and whose own list is still to copy (console team)
    POST /api/v1/settings/tags/copy   {}: copies the lists the tools kept in their own settings, once for each tool (console team)

Every tool is asked GET /v1/tags as the person who asks, so it answers only what that person may see in it. A tool that doesn't
answer, or answers what can't be read, is left out and not named. Nothing here changes anything in AWS, and nothing is kept but the
note of which tools were copied: <the list>.brought-in.json beside the list, the toolkit's own file and shape.
"""

from __future__ import annotations

import json
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from tidewater_toolkit import tags

from . import guard, people
from . import tag_rules as TR
from .firstrun import state
from .guard import Who
from .plugins.client import Caller, PluginError
from .plugins.registry import MAX_PLUGINS, Plugin, Registry
from .stamp import utc

log = logging.getLogger("tidewater_console")

MAX_THINGS = 10_000
MAX_TEXT = 300
MAX_USED = 200     # values of one tag offered as "Used before"
NOTE_UNREADABLE = "No tags were copied. The file that says which tools' tags were copied before can't be read."


def _count(v: Any, least: int) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and v >= least


def _text(v: Any) -> bool:
    return isinstance(v, str) and 0 < len(v) <= MAX_TEXT


def readable(doc: Any) -> dict[str, Any] | None:
    """The answer with the contract's fields only, else None."""
    if not isinstance(doc, dict) or not isinstance(doc.get("things"), list) or not isinstance(doc.get("tags"), list):
        return None
    read_at = doc.get("read_at")
    if read_at is not None:
        try:
            datetime.strptime(read_at, "%Y-%m-%dT%H:%M:%SZ")
        except (TypeError, ValueError):
            return None
    things, tags = [], []
    for t in doc["things"][:MAX_THINGS]:
        if not isinstance(t, dict) or not _text(t.get("id")) or not _text(t.get("name")) or not isinstance(t.get("tags"), dict) \
                or t["id"].lower().startswith("arn:") or not all(isinstance(v, str) for v in t["tags"].values()):
            return None
        things.append({"id": t["id"], "name": t["name"], "tags": t["tags"]})
    for row in doc["tags"]:
        if not isinstance(row, dict) or not isinstance(row.get("key"), str) or not row["key"] or not isinstance(row.get("values"), list):
            return None
        if not all(isinstance(v, dict) and isinstance(v.get("value"), str) and _count(v.get("count"), 1) for v in row["values"]):
            return None
        tags.append({"key": row["key"], "values": [{"value": v["value"], "count": v["count"]} for v in row["values"]]})
    if not _count(doc.get("total"), len(things)):
        return None
    out = {"read_at": read_at, "total": doc["total"], "tags": tags, "things": things}
    if "own_list" in doc:
        try:
            out["own_list"] = TR.check_rules(doc["own_list"])
        except TR.RulesError:
            return None
    return out


def copied(path: Path) -> dict[str, str] | None:
    """{tool: when its list was copied}; None when the note can't be read (then nothing is copied: it might come back)."""
    try:
        return tags.brought_in(path)
    except tags.TagRulesError:
        return None


def bring_in(rules: list[dict[str, Any]], lists: dict[str, list[dict[str, Any]]]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(the list with the tools' own added to it, what was added). The toolkit's bring_in; a tag that every list has now came from no
    tool, so the page does not name it."""
    found = tags.bring_in(TR.as_toolkit(rules), lists)
    return TR.as_page(found.rules), [a for a in found.added if a["tool"]]


def build_router(path: Path, registry: Registry, caller: Caller, who: Who, team_role: str,
                 tool_role: people.ToolRole | None) -> APIRouter:
    """The routes. path: the shared list; caller: asks a tool as the person; tool_role: who is an admin of a tool (people.is_admin)."""
    router = APIRouter()

    def answers(person: dict[str, Any]) -> list[tuple[Plugin, dict[str, Any]]]:
        """Every tool that answered, for an admin; none for anybody else."""
        def ask(p: Plugin) -> dict[str, Any] | None:
            try:
                doc = readable(caller.call(p.registration, "GET", "/v1/tags", person))
                if doc is None:
                    log.warning("the tags %s sees in AWS were left out: its answer can't be read", p.id)
                return doc
            except PluginError:
                return None  # an older tool (404), or one that is down
            except Exception as e:  # noqa: BLE001 - one tool never stops the others
                log.error("reading the tags of %s failed (%s)", p.id, e.__class__.__name__)
                return None
        shown = [p for p in registry.plugins() if p.usable and people.is_admin(person, p.id, team_role, tool_role)][:MAX_PLUGINS]
        if not shown:
            return []
        with ThreadPoolExecutor(max_workers=min(len(shown), 16), thread_name_prefix="tags") as pool:
            return [(p, doc) for p, doc in zip(shown, pool.map(ask, shown)) if doc is not None]

    def team(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.allowed(request, who, guard.has(team_role), "Only an admin can change the tags.")

    @router.get("/api/v1/tags/used")
    def used_values(request: Request) -> Any:
        person = team(request)
        if isinstance(person, JSONResponse):
            return person
        counts: dict[str, dict[str, int]] = {}
        for _, doc in answers(person):
            for row in doc["tags"]:
                at = counts.setdefault(row["key"], {})
                for v in row["values"]:
                    if v["value"]:
                        at[v["value"]] = at.get(v["value"], 0) + v["count"]
        return {"values": {k: sorted(c, key=lambda v: (-c[v], v))[:MAX_USED] for k, c in counts.items()}}

    @router.get("/api/v1/settings/tags/used")
    def used(request: Request) -> Any:
        person = team(request)
        if isinstance(person, JSONResponse):
            return person
        done = copied(path)
        found = answers(person)
        return {"tools": [{"id": p.id, "name": p.name, **{k: v for k, v in doc.items() if k != "own_list"}} for p, doc in found],
                "to_copy": [p.name for p, doc in found if done is not None and doc.get("own_list") and p.id not in done]}

    @router.post("/api/v1/settings/tags/copy")
    def copy(request: Request) -> Any:
        person = team(request)
        if isinstance(person, JSONResponse):
            return person
        found = {p.id: (p.name, doc["own_list"]) for p, doc in answers(person) if doc.get("own_list")}
        with TR.SAVING:
            done, now = copied(path), TR.read_rules(path)
            if done is None:
                return JSONResponse({"error": NOTE_UNREADABLE}, status_code=409)
            if now["problem"]:
                return JSONResponse({"error": now["problem"]}, status_code=409)
            todo = {pid: rows for pid, (_, rows) in found.items() if pid not in done}
            if not todo:
                return {"added": []}
            rules, added = bring_in(now["rules"], todo)
            when = utc(time.time())
            try:
                if rules != now["rules"]:
                    TR.write_rules(path, rules, now["other_tags"])
                # The list first: a save that stops halfway is only done again.
                note = tags.brought_path(path)
                state.write_bytes(note, (json.dumps({**done, **dict.fromkeys(todo, when)}, indent=2) + "\n").encode(), mode=state.SHARED)
            except OSError as e:
                return JSONResponse({"error": f"The tags could not be copied ({e.strerror or e})."}, status_code=500)
        return {"added": [{**a, "tool": found[a["tool"]][0]} for a in added]}

    return router
