"""How deep JSON may nest, the same on every Python.

Python's own JSON reader refuses nesting only when it runs out of room (RecursionError), and where that happens
differs by version: 3.12 and 3.13 stop near 1,000 levels, 3.14 measures the machine's stack and reads 30,000 levels
as good JSON. So the console counts the levels itself first: more than MAX_DEPTH is not JSON it takes, on any
Python. No real registration, page or answer comes near it.
"""

from __future__ import annotations

import json
import re
from itertools import accumulate
from pathlib import Path
from typing import Any, Callable

MAX_DEPTH = 500  # levels of [ and { (Python 3.12/3.13 refused from about 1,000)

# A string that never ends counts to the end of the text. Without that, each quote in it was tried as a start of its own: one request of
# 1 MB, from anybody, kept the whole console busy for many minutes.
_STRING = re.compile(r'"(?:[^"\\]|\\.)*(?:"|\\?\Z)', re.DOTALL)
_STEP = {"[": 1, "{": 1, "]": -1, "}": -1}
_KEEP = str.maketrans("", "", "".join(chr(c) for c in range(128) if chr(c) not in "[]{}"))


def too_deep(text: str | bytes, limit: int = MAX_DEPTH) -> bool:
    """True when the JSON text opens more than limit levels at once (brackets inside strings do not count)."""
    if isinstance(text, (bytes, bytearray)):
        text = bytes(text).decode("utf-8", "replace")
    if text.count("[") + text.count("{") <= limit:
        return False  # cannot be deeper than it has brackets: the usual case, no scan
    brackets = _STRING.sub("", text).translate(_KEEP)
    return max(accumulate(_STEP.get(c, 0) for c in brackets), default=0) > limit


def loads(text: str | bytes, **kw: Any) -> Any:
    """json.loads with the depth counted first: more than MAX_DEPTH levels raises ValueError like any other bad JSON,
    the same on every Python. Every read of JSON from outside the console goes through here or limits.loads."""
    if too_deep(text):
        doc = text.decode("utf-8", "replace") if isinstance(text, (bytes, bytearray)) else text
        raise json.JSONDecodeError("nested too deep", doc, 0)  # a ValueError, read like any other bad JSON
    return json.loads(text, **kw)


def read_small(path: Path, most: int, loads: Callable[[str], Any] = loads) -> Any:
    """The JSON in one of the console's own files, or None when it is missing, holds more than most bytes or is no JSON: for a file whose loss
    only means that something is asked again. The readers that say what is wrong with a file, or refuse one that is not plain (tags_used,
    update_prefs, registry.read_registration, tool_install/state), stay their own. One that has to be owner-only is read by firstrun/state.py, which says what is wrong with it.
    loads: a stricter reader (limits.loads)."""
    try:
        with open(path, "rb") as f:
            raw = f.read(most + 1)
        return loads(raw.decode("utf-8")) if len(raw) <= most else None
    except (OSError, ValueError):
        return None
