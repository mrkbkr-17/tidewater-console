"""The few answers a tool's level can ask for in step 2, such as folders (`asks`; docs/console-plugins.md, "A level that asks for answers").

At most five fields under the picked level: a list (one on each line) or a tick box. The console looks at their shape only: how many, how
long, and whether a needed one is there. What an answer means is the tool's to check, when it makes the setup file.
"""

from __future__ import annotations

import json
import re
from typing import Any

from ..plugins.text import plain_text
from .connect_step import ACCESS_KEY, LOOKS_LIKE_A_KEY

KEY = re.compile(r"[a-z][a-z0-9_]{0,39}")
KINDS = ("list", "toggle")
ASKS_MAX, LINES_MAX, LINES_USUAL = 5, 50, 20
LINE_MAX, ALL_MAX = 1_000, 20_000   # characters: one line, and one tool's answers together
LABEL_MAX, HELP_MAX = 120, 400
FIELD = "answers."   # before a key among the fields of a refusal, so that none is taken for one of the console's own
NEEDED, TICK, NOT_USABLE = "Write at least one.", "Tick this to go on.", "This can’t be used. Look at it again."
TOO_LONG, NOT_PLAIN = "This is too long. Write fewer or shorter lines.", "One line has a character that can’t be used. Type it again."
LOOK_AGAIN = "Something you wrote needs a look. Nothing was made."


def most(n: int) -> str:
    """The sentence for a list with more than n lines."""
    return "Only one fits here." if n == 1 else f"At most {n} fit here."


def clean_asks(raw: Any) -> list[dict[str, Any]] | None:
    """A level's `asks` as the page draws them, [] without any, None when one breaks a rule."""
    if raw is None:
        return []
    if not isinstance(raw, list) or len(raw) > ASKS_MAX:
        return None
    out: list[dict[str, Any]] = []
    for a in raw:
        if not isinstance(a, dict) or a.get("kind") not in KINDS or not isinstance(a.get("key"), str) or not KEY.fullmatch(a["key"]):
            return None
        label, line = plain_text(a.get("label"), LABEL_MAX), plain_text(a.get("line"), HELP_MAX)
        if not label or not line or any(x["key"] == a["key"] for x in out) or not isinstance(a.get("required", False), bool):
            return None
        ask: dict[str, Any] = {"key": a["key"], "kind": a["kind"], "label": label, "line": line, "required": a.get("required") is True}
        if a["kind"] == "list":
            n = a.get("max", LINES_USUAL)
            if type(n) is not int or not 1 <= n <= LINES_MAX:
                return None
            ask.update(max=n, placeholder=plain_text(a.get("placeholder"), LABEL_MAX) or "")
        out.append(ask)
    return out


def of_level(page: dict[str, Any], level: str) -> list[dict[str, Any]]:
    """What this level of the tool's page asks for; [] for a level that is not there."""
    return next((v.get("asks", []) for v in page["levels"] if v["value"] == level), [])


def answered(asks: list[dict[str, Any]], raw: Any) -> tuple[dict[str, Any], dict[str, str]]:
    """(the answers as the tool gets them, what is wrong with them by key). An answer nothing asks for is left out."""
    raw = raw if isinstance(raw, dict) else {}
    out: dict[str, Any] = {}
    wrong: dict[str, str] = {}
    for a in asks:
        key, given = a["key"], raw.get(a["key"])
        if a["kind"] == "toggle":
            if given is not None and not isinstance(given, bool):
                wrong[key] = NOT_USABLE
            elif a["required"] and not given:
                wrong[key] = TICK
            out[key] = given is True
            continue
        given = [] if given is None else given
        if not isinstance(given, list) or not all(isinstance(x, str) for x in given):
            wrong[key], out[key] = NOT_USABLE, []
            continue
        lines = list(dict.fromkeys(x.strip() for x in given if x.strip()))
        out[key] = lines
        if any(ACCESS_KEY.match(x) for x in lines):   # never kept or sent
            wrong[key], out[key] = LOOKS_LIKE_A_KEY, [x for x in lines if not ACCESS_KEY.match(x)]
        elif a["required"] and not lines:
            wrong[key] = NEEDED
        elif len(lines) > a["max"]:
            wrong[key] = most(a["max"])
        elif any(len(x) > LINE_MAX for x in lines):
            wrong[key] = TOO_LONG
        elif any(plain_text(x, LINE_MAX) is None for x in lines):
            wrong[key] = NOT_PLAIN
    if not wrong and size(out) > ALL_MAX:
        wrong = {max(out, key=lambda k: size(out[k])): TOO_LONG}
    return out, wrong


def size(v: Any) -> int:
    """How many characters the answers take when they are sent."""
    return len(json.dumps(v, ensure_ascii=False))


def rough(asks: list[dict[str, Any]], raw: Any) -> dict[str, Any]:
    """What was typed and not sent yet, to show it again: any words, but no access key, and nothing at all when it is too much."""
    typed, _ = answered(asks, raw)
    return typed if size(typed) <= ALL_MAX else {}


def fields(wrong: dict[str, str]) -> dict[str, str]:
    """The refusals with FIELD before each key, as the page looks for them."""
    return {FIELD + k: v for k, v in wrong.items()}


def said_by_tool(asks: list[dict[str, Any]], problems: dict[str, str]) -> dict[str, str]:
    """The tool's own no for each answer. One for something it did not ask is not a word about an answer."""
    return {a["key"]: plain_text(problems[a["key"]], HELP_MAX) or NOT_USABLE for a in asks if a["key"] in problems}
