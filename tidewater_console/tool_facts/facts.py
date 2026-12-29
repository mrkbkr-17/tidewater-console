"""The facts of each tool: from its own page when it is installed and answers, else as they were in its package when this console was made.

Regions: the list is the console's own (tool_steps/connect_step.REGIONS, which says where it was read and when), the same for every tool.
A region outside it is not offered here. A tool has the last word: it refuses in its own sentence, when its setup file is asked for, a
region it does not know. releases/tool_facts.py stops when a tool refuses one that is offered.
"""

from __future__ import annotations

import hashlib
import json
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from ..catalog import called, offered_levels
from ..plugins.setup_steps import STEP_ID
from ..tool_steps.connect_step import REGIONS
from ..tool_steps.ids import listed, plugged
from ..tool_steps.tool_page import Refused
from ..tool_steps.tool_page_api import ask_for, has_page
from .shipped import TOOLS

AGREED = ("levels", "can", "cant")   # what a person agrees to; a level's "allows" and its list are in it
MORE = ("never", "aws")   # what a tool may say besides; one that says neither has the same mark as before there was this
OFFERS = "makes"   # the tool offers the tick "Also let it make a warehouse" (tool_steps/make_tick.py): offering it is no part of what a person agrees to
SAME, CHANGED, UNKNOWN = "same", "changed", "unknown"


def of_page(tool: str, page: dict[str, Any]) -> dict[str, Any]:
    """A tool's page, as tool_page.clean_page gives it -> its facts."""
    return {"id": tool, "name": page["name"], "line": page["shows"], "levels": page["levels"], "can": page["does"]["can"],
            "cant": page["does"]["cannot"], **{k: page[k] for k in (*MORE, OFFERS) if k in page}, "region": {k: page["region"][k] for k in ("question", "lead")}}


def mark(facts: dict[str, Any]) -> str:
    """Another one with any change in what a person agrees to. The name, the line and the region question do not count."""
    text = json.dumps({**{k: facts[k] for k in AGREED}, **{k: facts[k] for k in MORE if k in facts}}, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


class ToolFacts:
    """Keeps nothing: made wherever it is needed, from the first run's ToolSteps."""

    def __init__(self, flow: Any, shipped: list[dict[str, Any]] | None = None) -> None:
        self.flow = flow
        self.shipped = [{k: t[k] for k in ("id", "name", "line", *AGREED, *MORE, OFFERS, "region") if k in t} | {"name": called(t["id"], t["name"]), "levels": levels}
                        for t in (TOOLS if shipped is None else shipped) if (levels := offered_levels(t["id"], t["levels"]))]

    def own(self, tool: str, person: dict[str, Any]) -> dict[str, Any] | None:
        """What the installed tool says itself, asked now. None: not installed, or it did not give a page that can be read."""
        p = self.flow.registry.get(plugged(self.flow.registry, tool)) if STEP_ID.fullmatch(tool) else None
        if p is None or not has_page(p):
            return None
        try:
            return of_page(tool, ask_for(self.flow, p, person).page())
        except Refused:
            return None

    def now(self, person: dict[str, Any]) -> list[dict[str, Any]]:
        """Every tool this console was made with, then the others that are installed. A tool's own page wins over the shipped text."""
        known = {t["id"]: t for t in self.shipped}
        ids = [*known, *(p.id for p in self.flow.registry.plugins() if has_page(p) and listed(p.id) not in known)]
        if not ids:
            return []
        with ThreadPoolExecutor(min(8, len(ids)), thread_name_prefix="tool-facts") as pool:
            said = list(pool.map(lambda t: self.own(t, person), ids))
        return [f for t, own in zip(ids, said) if (f := own or known.get(t)) is not None]

    def compare(self, tool: str, agreed: str, person: dict[str, Any]) -> str:
        """After the installation, before anything is set up. agreed: the mark() of the facts the person confirmed.
        "same": go on. "changed": the choice for this tool is not confirmed any more; now() has the tool's own text to confirm.
        "unknown": the tool did not say, so nothing goes on either; ask again."""
        own = self.own(tool, person)
        if own is None:
            return UNKNOWN
        return SAME if mark(own) == agreed else CHANGED


def shown(facts: dict[str, Any]) -> dict[str, Any]:
    """One tool as the page gets it, with the regions to pick from."""
    return {**facts, "region": {**facts["region"], "options": [{"value": k, "label": f"{v}, {k}"} for k, v in REGIONS.items()]}}
