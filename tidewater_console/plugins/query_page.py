"""A page for writing a query, with its price before it runs (contract section 4, "Query"): what the console takes from the browser
for the four calls behind the page, and what it takes from the tool.

The person's text and the answer pass through: never in an address, a log or a file, and not kept (once.py leaves the check and
Stop out; of a run it keeps the run's id only). The tool decides what may run; the console looks at shapes and sizes.
"""

from __future__ import annotations

import re
from typing import Any

TEXT_MAX = 262_144   # characters of one query, whatever the page's own max_length says
MARK_MAX = 2_000
ONCE = re.compile(r"[A-Za-z0-9-]{32,128}")
RUN_ID = re.compile(r"[A-Za-z0-9_-]{1,128}")
PAGE_NO = re.compile(r"[1-9][0-9]{0,3}")
CHECKED = ("ok", "wide", "over", "refused")
RAN = ("running", "done", "failed", "stopped")
# When nobody knows whether the tool started it. The same press goes out with the same `once`, so the tool starts it one time.
MAYBE_RAN = "The query may have started. Press Run again: the same query is not started twice."
MAYBE_STOPPED = "It may still be running: look again in a moment."


def sent(call: str, body: dict[str, Any]) -> dict[str, Any] | str:
    """The body for the tool, with nothing in it but the call's own fields; or, in words, why it is not sent."""
    text = body.get("text")
    if not isinstance(text, str):
        return "Send the query as text."
    if len(text) > TEXT_MAX:
        return f"Keep a query under {TEXT_MAX:,} characters."
    if call == "check":
        return {"text": text}
    mark, once = body.get("mark"), body.get("once")
    if not isinstance(mark, str) or not mark or len(mark) > MARK_MAX:
        return "Look at the price first, then press Run."
    if not isinstance(once, str) or not ONCE.fullmatch(once):
        return "This press of Run has no name of its own. Reload the page and try again."
    return {"text": text, "mark": mark, "once": once}


def checked(doc: Any) -> bool:
    """Whether the tool's answer on a query's price can be shown: a state the console knows, and a title."""
    return isinstance(doc, dict) and doc.get("state") in CHECKED and isinstance(doc.get("title"), str)


def started(doc: Any) -> dict[str, str] | None:
    """Only the id: whatever else a tool sends with it (the text, say) goes no further."""
    run = doc.get("id") if isinstance(doc, dict) else None
    return {"id": run} if isinstance(run, str) and RUN_ID.fullmatch(run) else None


def ran(doc: Any) -> bool:
    """Whether the tool's answer about a run can be shown: a state the console knows, and a title."""
    return isinstance(doc, dict) and doc.get("state") in RAN and isinstance(doc.get("title"), str)
