"""What is already known of AWS when another tool is added: the account and the region the connected tools use.

The console keeps neither. It asks each connected tool where it stands (POST /v1/setup/connect/where, as Settings > AWS
connection does), for the owner who runs setup, and hands the answer to the tool being set up as
`known: {account, region}` (docs/tool-steps.md). Only what every connected tool agrees on is said: with two accounts the
console does not guess, and a region without its account is not said either. Nothing else goes over: no role, stack, link,
key or name of the other tool. A tool that is off for now still counts; one that was disconnected does not.

A tool that does not answer in time is left out: setup never waits for it, nor fails by it.
"""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor, wait
from typing import Any

from ..aws_disconnect import OverTools, Part, Where, look_at
from .ids import listed

log = logging.getLogger("tidewater_console.tool_steps")
SECONDS = 2.0   # for all of them together: the person waits for the page
MOST = 8        # tools asked at once


def of_aws(registry: Any, caller: Any, person: dict[str, Any], but: str) -> dict[str, str]:
    """{account, region}, {account} when the tools are in several regions, or {}. but: the tool being set up."""
    places = [(at.account, at.region) for _, at, _ in look_round(registry, caller, person, but) if at is not None]
    if len({account for account, _ in places}) != 1:
        return {}
    regions = {region for _, region in places}
    return {"account": places[0][0], **({"region": regions.pop()} if len(regions) == 1 else {})}


def look_round(registry: Any, caller: Any, person: dict[str, Any], but: str) -> list[tuple[Part, Where | None, bool]]:
    """Every other tool, where it is connected (None: it is not), and whether it said so in time."""
    parts = [p for p in OverTools(registry, caller, person=person).parts() if p.id != but and p.leave is not None]
    if not parts:
        return []
    pool = ThreadPoolExecutor(MOST, thread_name_prefix="known")
    try:
        asked = [pool.submit(look_at, p) for p in parts]
        _, late = wait(asked, timeout=SECONDS)
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    if late:
        log.info("first run: %d connected tools did not say in time where they are", len(late))
    said = [(p, *f.result()) if f not in late else (p, {"state": "no-answer"}, None) for p, f in zip(parts, asked)]
    return [(p, at, row["state"] != "no-answer") for p, row, at in said]


def in_use(registry: Any, caller: Any, person: dict[str, Any], but: str, order: list[str]) -> tuple[dict[str, str], bool]:
    """One Tidewater manages one AWS account: the one of the tool that was connected first, {account, region, tool, name}, or {}. A console
    whose tools are in two accounts keeps them; order (the tools as they were chosen) then says which one was first. The second
    answer: every tool said where it stands, so {} means that none is connected."""
    round_ = look_round(registry, caller, person, but)
    there = [(listed(p.id), p.name, at) for p, at, _ in round_ if at is not None]
    there.sort(key=lambda t: order.index(t[0]) if t[0] in order else len(order))
    first = {"account": there[0][2].account, "region": there[0][2].region, "tool": there[0][0], "name": there[0][1]} if there else {}
    silent = any(p.leave is None and p.id != but for p in OverTools(registry, caller, person=person).parts())   # not read yet, so it may be connected
    return first, not silent and all(ok for _, _, ok in round_)


def stack_of(registry: Any, caller: Any, person: dict[str, Any], tool: str) -> str:
    """The name AWS sent back for this tool's own stack, "" when the tool does not say."""
    at = _where(registry, caller, person, tool)
    return at.stack if at is not None else ""


def place_of(registry: Any, caller: Any, person: dict[str, Any], tool: str) -> str:
    """The account this one tool says it is connected to, "" when it does not say."""
    at = _where(registry, caller, person, tool)
    return at.account if at is not None else ""


def _where(registry: Any, caller: Any, person: dict[str, Any], tool: str) -> Where | None:
    """Where this one tool is connected; None when it is not, or does not say."""
    part = next((p for p in OverTools(registry, caller, person=person).parts() if p.id == tool and p.leave is not None), None)
    return look_at(part)[1] if part is not None else None


def place(part: Part) -> tuple[str, str] | None:
    """(account, region) where a tool is connected, None when it is not or does not say."""
    _, at = look_at(part)   # never raises
    return (at.account, at.region) if at is not None else None
