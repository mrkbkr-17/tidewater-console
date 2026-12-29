"""The install helper's state file, read as data: every field against the contract's fixed lists, lengths cut, nothing else kept.

    {"v":1,"on":true,"running":false,"changed":"<UTC time>",
     "tools":{"s3":{"state":"...","reason":null,"detail":"","version":""}}}
"""

from __future__ import annotations

import os
import re
import stat
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Iterable

from .. import json_depth, logs
from .link import NoHelper, is_one

STATES = ("available", "waiting", "installing", "removing", "installed", "failed")
REASONS = ("no_connection", "failed_check", "busy", "disk_full", "stopped", "refused", "not_found", "other")
MAX_FILE = 256 * 1024
MAX_DETAIL = 600
UNREAD = "its state file could not be read"
# A terminal's own commands (colours, titles), then a user or a token in front of an address's host.
TERMINAL = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\^_])")
SIGN_IN = re.compile(r"(://)[^/\s@]+@")


@dataclass(frozen=True)
class Tool:
    """One tool as the helper's file has it: one of STATES, and for "failed" one of REASONS with the computer's last lines."""

    state: str
    reason: str | None = None
    detail: str = ""


@dataclass(frozen=True)
class State:
    """The whole file: whether the helper is on, whether something runs, when it last changed, and each tool by its id."""

    on: bool
    running: bool
    changed: str = ""
    tools: dict[str, Tool] = field(default_factory=dict)


def clean_detail(v: Any) -> str:
    """The computer's own last lines as plain text: no control characters, no secret, no sign-in in an address; the last
    600 characters, since the end is what says why."""
    if not isinstance(v, str):
        return ""
    text = TERMINAL.sub("", v[-8000:]).replace("\r\n", "\n").replace("\r", "\n").replace("\t", " ")
    text = "".join(c for c in text if c == "\n" or not unicodedata.category(c).startswith("C"))
    return SIGN_IN.sub(r"\1" + logs.HIDDEN + "@", logs.scrub(text)).strip()[-MAX_DETAIL:]


def check(doc: Any, known: Iterable[str]) -> State:
    """The file's contents as a State. A tool this console does not know is left out; a wrong word anywhere else makes the
    whole file unreadable, as half an answer could say a tool is there that is not."""
    if not isinstance(doc, dict) or not is_one(doc.get("v")) or not isinstance(doc.get("on"), bool) \
            or not isinstance(doc.get("running"), bool) or not isinstance(doc.get("tools"), dict):
        raise NoHelper(UNREAD)
    tools = {}
    for tid in known:
        if tid not in doc["tools"]:
            continue
        raw = doc["tools"][tid]
        state = raw.get("state") if isinstance(raw, dict) else None
        if not isinstance(state, str) or state not in STATES:
            raise NoHelper(UNREAD)
        if state == "failed":
            why = raw.get("reason")
            tools[tid] = Tool(state, why if isinstance(why, str) and why in REASONS else "other", clean_detail(raw.get("detail")))
        else:
            tools[tid] = Tool(state)
    changed = doc.get("changed")
    return State(doc["on"], doc["running"], changed[:40] if isinstance(changed, str) else "", tools)


def read(path: str, known: Iterable[str]) -> State:
    """The file as it is now. The helper replaces it in one step, so it is never half written. (Not json_depth.read_small: this
    one refuses a link and anything that is no plain file.)"""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW | os.O_CLOEXEC)
        with os.fdopen(fd, "rb") as f:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise NoHelper(UNREAD)
            raw = f.read(MAX_FILE + 1)
        if len(raw) > MAX_FILE:
            raise NoHelper(UNREAD)
        return check(json_depth.loads(raw.decode("utf-8")), known)
    except FileNotFoundError:
        raise NoHelper("there is none on this computer") from None
    except (OSError, ValueError):
        raise NoHelper(UNREAD) from None
