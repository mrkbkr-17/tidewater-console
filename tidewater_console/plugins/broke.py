"""What broke in a tool in the last 7 days, for the Weekly summary (contract section 4, "The Weekly summary"): GET /v1/pages/broke, days or times
with a start and an end. It is no page to draw, so it has an address of its own here. Only what the contract names is passed on."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from .text import one_line

PAGE = "broke"
MAX_ITEMS = 2000  # as many as S3 sends at most
_WHEN = re.compile(r"\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:\d\d))?", re.ASCII)


def moment(v: Any) -> str | None:
    """A day ("2026-12-21") or a time with its zone, as sent; None for anything else. A day stays a day: nobody said at what time."""
    if not isinstance(v, str) or not _WHEN.fullmatch(v):
        return None
    try:
        datetime.fromisoformat(v)
    except ValueError:
        return None
    return v


WORDS_MAX, WHY_MAX = 500, 2000   # characters


def week(doc: Any) -> dict[str, Any] | None:
    """The tool's answer as the web app takes it, or None when it is not one. An item without a thing, words or a start is not left out in
    silence: `cut` says that there is more than is shown."""
    if not isinstance(doc, dict) or doc.get("kind") != "broke" or not isinstance(doc.get("items"), list):
        return None
    items: list[dict[str, Any]] = []
    for i in doc["items"][:MAX_ITEMS]:
        if not isinstance(i, dict):
            continue
        thing, what, start = one_line(i.get("thing"), WORDS_MAX), one_line(i.get("what"), WORDS_MAX), moment(i.get("start"))
        if not (thing and what and start):
            continue
        page = i.get("page")
        items.append({"id": one_line(i.get("id"), WORDS_MAX) or f"{thing}/{start}", "thing": thing, "what": what, "why": one_line(i.get("why"), WHY_MAX), "region": one_line(i.get("region"), WORDS_MAX),
                      "start": start, "before": i.get("start_or_before") is True, "end": moment(i.get("end")),
                      # An end that cannot be read is no "still broken".
                      "over": i.get("end") is not None, "end_before": i.get("end_or_before") is True, **({"page": page} if isinstance(page, str) and page.startswith("/v1/pages/") else {})})
    # From when on the tool knows it all, only from one that tells times: one that tells days (Bedrock) reads whole days back and names its first day there.
    return {"items": items, "cut": len(items) < len(doc["items"]), "unread": one_line(doc.get("unread"), WHY_MAX), "read_at": moment(doc.get("read_at")),
            **({"first": moment(doc.get("first"))} if doc.get("by") == "time" else {})}
