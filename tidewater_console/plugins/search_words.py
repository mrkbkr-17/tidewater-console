"""What a tool says so that the search box finds it by everyday words (contract v1, section 3, "Search").

Three optional parts of a manifest: `tasks` (a line in the box that opens one of the tool's own tabs, pages, forms or settings), `words` on
a tab and `words` on a setting. None of them can refuse a tool: a task or a list of words that breaks a rule is left out and named on
Operate > Services, and the rest of the tool works. A task never does anything by itself; it only opens something.
"""

from __future__ import annotations

from typing import Any

from .text import plain_text, shown

MAX_TASKS = 30
MAX_WORDS = 20
WORD_MAX = 40          # characters in one everyday word, or a few that belong together ("save space")
TASK_LABEL_MAX = 60
TASK_LINE_MAX = 120
OPENS = ("tab", "page", "form", "setting")


def words(raw: Any) -> list[str] | None:
    """Everyday words, each once; None when they break a rule."""
    if not isinstance(raw, list) or len(raw) > MAX_WORDS:
        return None
    out = [plain_text(w, WORD_MAX) for w in raw]
    return None if None in out else list(dict.fromkeys(w for w in out if w))


def add_words(item: dict[str, Any], raw: dict[str, Any], where: str, left: list[str]) -> None:
    """Puts `raw`'s words on `item`, or says why they are left out."""
    if "words" not in raw:
        return
    got = words(raw["words"])
    if got is None:
        left.append(f"{where}: its words for the search are left out (a list of at most {MAX_WORDS}, each plain words of at most {WORD_MAX} characters)")
    elif got:
        item["words"] = got


def _opens(raw: Any, tabs: set[str], settings: set[str]) -> dict[str, str] | None:
    from .registry import v1_address
    from .slow_screen import leads
    if not isinstance(raw, dict) or len(raw) != 1:
        return None
    (kind, at), = raw.items()
    if not isinstance(at, str):
        return None
    good = {"tab": at in tabs, "setting": at in settings, "page": v1_address(at, "/v1/pages/") or leads(at), "form": v1_address(at, "/v1/forms/")}.get(kind, False)
    return {kind: at} if good else None


def check_tasks(raw: Any, tabs: set[str], settings: set[str], left: list[str]) -> list[dict[str, Any]]:
    """The manifest's `tasks` as the console uses them. `tabs` and `settings` are the keys the same manifest names."""
    from .registry import KEY
    if raw is None:
        return []
    if not isinstance(raw, list):
        left.append("tasks must be a list: none of them is shown in the search")
        return []
    out: list[dict[str, Any]] = []
    for t in raw[:MAX_TASKS]:
        t = t if isinstance(t, dict) else {}
        key, where = t.get("key"), f"task {shown(t.get('key'))} is left out"
        if not isinstance(key, str) or not KEY.fullmatch(key):
            left.append(f"{where}: key must be lower case letters, digits, - or _")
            continue
        if any(x["key"] == key for x in out):
            left.append(f"{where}: the key is used twice")
            continue
        label = plain_text(t.get("label"), TASK_LABEL_MAX)
        if not label:
            left.append(f"{where}: label is missing or too long (plain words, at most {TASK_LABEL_MAX} characters)")
            continue
        line = plain_text(t.get("line"), TASK_LINE_MAX) if "line" in t else None
        if "line" in t and not line:
            left.append(f"{where}: line must be plain words, at most {TASK_LINE_MAX} characters")
            continue
        found = words(t.get("words", []))
        if found is None:
            left.append(f"{where}: words must be a list of at most {MAX_WORDS}, each plain words of at most {WORD_MAX} characters")
            continue
        if not isinstance(t.get("common", False), bool):
            left.append(f"{where}: common is true or false")
            continue
        opens = _opens(t.get("opens"), tabs, settings)
        if opens is None:
            left.append(f"{where}: opens must be one of {', '.join(OPENS)}: a tab or a setting of this manifest, a /v1/pages/ or a /v1/forms/ address, or /v1/slow as a page")
            continue
        out.append({"key": key, "label": label, **({"line": line} if line else {}), **({"words": found} if found else {}),
                    **({"common": True} if t.get("common") else {}), "opens": opens})  # its `who` is ignored, as a tab's
    if len(raw) > MAX_TASKS:
        left.append(f"at most {MAX_TASKS} tasks: {len(raw) - MAX_TASKS} more are left out")
    return out
