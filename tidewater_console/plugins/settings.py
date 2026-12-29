"""A tool's settings (contract v1, section 5, "Settings").

The manifest describes them (`settings`: sections of fields); the tool keeps the values and answers
`GET /v1/settings` and `PUT /v1/settings`. The console draws Settings > <tool> from the description, checks every
change against it before it reaches the tool, and the tool checks it again and saves it. A field marked
`needs_aws` changes something in the cloud: the tool keeps the wanted value and asks for a yes (its own Needs you
item) before it changes anything; it never applies itself.

Field kinds: text, choice, toggle, list, number. Each may carry default, help, placeholder and needs_aws (with it, asks_line); choice
and list may carry choices (list with choices = pick several); number may carry min, max, step and unit; text may
carry max_length.
"""

from __future__ import annotations

import hashlib
import json
import math
from typing import Any

from .search_words import add_words
from .text import plain_text

KINDS = ("text", "choice", "toggle", "list", "number")
MAX_SECTIONS = 12
MAX_FIELDS = 40          # per section
MAX_ALL_FIELDS = 120
MAX_CHOICES = 200
MAX_LIST_ITEMS = 100
ITEM_MAX = 200           # one list item
PROBLEMS_MAX = 50        # values refused by name in one answer
TEXT_MAX = 2000          # a text value, unless the field says less
HELP_MAX = 300
FIELD_LABEL_MAX = 120      # a setting's name: a plain sentence fits (the Redshift tool's are up to 80)
LINE_MAX = 200
STATUS_MAX = 8


def _key_ok(k: Any) -> bool:
    from .registry import KEY
    return isinstance(k, str) and bool(KEY.fullmatch(k))


def _plain(v: Any, limit: int) -> str | None:
    """Plain words (plugins/text.py): invisible, turned-around and half letters are refused here too."""
    return plain_text(v, limit)


def _choices(raw: Any, where: str, problems: list[str]) -> list[dict[str, str]] | None:
    if not isinstance(raw, list) or not raw or len(raw) > MAX_CHOICES:
        problems.append(f"{where}: choices must be a list of 1 to {MAX_CHOICES}")
        return None
    out, seen = [], set()
    for c in raw:
        value, label = (c, c) if isinstance(c, str) else ((c.get("value"), c.get("label")) if isinstance(c, dict) else (None, None))
        value = str(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else value
        if _plain(value, ITEM_MAX) is None or _plain(label, 80) is None or value in seen:
            problems.append(f"{where}: each choice needs a value and a label (plain words), each value once")
            return None
        seen.add(value)
        out.append({"value": value, "label": label.strip()})
    return out


def check_schema(raw: Any) -> tuple[dict[str, Any] | None, list[str]]:
    """The manifest's `settings` -> (the description the console uses, problems in plain words)."""
    if not isinstance(raw, dict) or not isinstance(raw.get("sections"), list) or not raw["sections"]:
        return None, ["settings must hold a list of sections"]
    problems: list[str] = []
    if len(raw["sections"]) > MAX_SECTIONS:
        problems.append(f"settings: at most {MAX_SECTIONS} sections")
    sections, section_keys, field_keys = [], set(), set()
    left: list[str] = []  # words for the search that break a rule: named, the setting stays
    for s in raw["sections"][:MAX_SECTIONS]:
        s = s if isinstance(s, dict) else {}
        key, where = s.get("key"), f"settings section {s.get('key')!r}"
        if not _key_ok(key) or key in section_keys:
            problems.append(f"{where}: key must be lower case letters, digits, - or _, used once")
            continue
        section_keys.add(key)
        label = _plain(s.get("label"), 40)
        if not label:
            problems.append(f"{where}: label is missing (plain words, at most 40 characters)")
        line = _plain(s.get("line"), LINE_MAX) if "line" in s else None
        if "line" in s and line is None:
            problems.append(f"{where}: line must be plain words, at most {LINE_MAX} characters")
        raw_fields = s.get("fields")
        if not isinstance(raw_fields, list) or not raw_fields or len(raw_fields) > MAX_FIELDS:
            problems.append(f"{where}: fields must be a list of 1 to {MAX_FIELDS}")
            continue
        fields, newer = [], []
        for f in raw_fields:
            field = _check_field(f if isinstance(f, dict) else {}, field_keys, problems, newer)
            if field is not None:
                add_words(field, f, f"setting {field['key']!r}", left)
                fields.append(field)
        section: dict[str, Any] = {"key": key, "label": label or key, "fields": fields}
        if newer:
            section["newer"] = newer
        if line:
            section["line"] = line
        sections.append(section)
    if len(field_keys) > MAX_ALL_FIELDS:
        problems.append(f"settings: at most {MAX_ALL_FIELDS} fields in all")
    out: dict[str, Any] = {"sections": sections}
    if "line" in raw:
        line = _plain(raw.get("line"), LINE_MAX)
        if line is None:
            problems.append(f"settings line must be plain words, at most {LINE_MAX} characters")
        else:
            out["line"] = line
    if left:
        out["left_out"] = left
    return (None, problems) if problems else (out, [])


def _check_field(f: dict[str, Any], keys: set[str], problems: list[str], newer: list[str]) -> dict[str, Any] | None:
    """One field, or None: a problem is said, or it is a newer tool's kind and its label goes into `newer`."""
    from .registry import newer_kind
    key, where = f.get("key"), f"setting {f.get('key')!r}"
    if not _key_ok(key):
        problems.append(f"{where}: key must be lower case letters, digits, - or _")
        return None
    if key in keys:
        problems.append(f"{where}: the key is used twice (keys are unique across all sections)")
        return None
    keys.add(key)
    kind = f.get("kind")
    if newer_kind(kind, KINDS):
        newer.append(_plain(f.get("label"), FIELD_LABEL_MAX) or key)
        return None
    if kind not in KINDS:
        problems.append(f"{where}: kind must be one of {', '.join(KINDS)}")
        return None
    label = _plain(f.get("label"), FIELD_LABEL_MAX)
    if not label:
        problems.append(f"{where}: label is missing or too long (plain words, at most {FIELD_LABEL_MAX} characters)")
        return None
    out: dict[str, Any] = {"key": key, "label": label, "kind": kind}
    for name, limit in (("help", HELP_MAX), ("placeholder", 80), ("unit", 20)):
        if name in f:
            v = _plain(f[name], limit)
            if v is None:
                problems.append(f"{where}: {name} must be plain words, at most {limit} characters")
            else:
                out[name] = v
    if "needs_aws" in f:
        if not isinstance(f["needs_aws"], bool):
            problems.append(f"{where}: needs_aws must be true or false")
        elif f["needs_aws"]:
            out["needs_aws"] = True
    if "asks_line" in f:
        line = _plain(f["asks_line"], HELP_MAX)
        if line is None or not out.get("needs_aws"):
            problems.append(f"{where}: asks_line must be plain words, at most {HELP_MAX} characters, with needs_aws")
        else:
            out["asks_line"] = line
    if kind == "choice" or (kind == "list" and "choices" in f):
        c = _choices(f.get("choices"), where, problems)
        if c is None:
            return None
        out["choices"] = c
    if kind == "number":
        for name in ("min", "max", "step"):
            if name in f:
                v = f[name]
                if not finite_number(v) or (name == "step" and v <= 0):
                    problems.append(f"{where}: {name} must be a number")
                else:
                    out[name] = v
        if "min" in out and "max" in out and out["min"] > out["max"]:
            problems.append(f"{where}: min is above max")
    if kind == "text" and "max_length" in f:
        n = f["max_length"]
        if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= TEXT_MAX:
            problems.append(f"{where}: max_length must be a whole number from 1 to {TEXT_MAX}")
        else:
            out["max_length"] = n
    if "default" in f:
        _, why = check_value(out, f["default"])
        if why:
            problems.append(f"{where}: its default does not fit ({why})")
        else:
            out["default"] = f["default"]
    return out


def empty_value(field: dict[str, Any]) -> Any:
    """What a field without a default holds before anybody sets it."""
    return {"toggle": False, "list": [], "number": None}.get(field["kind"], "")


def check_value(field: dict[str, Any], v: Any) -> tuple[Any, str | None]:
    """One value against its field -> (the value, or None and a reason in plain words)."""
    kind = field["kind"]
    if kind == "toggle":
        return (v, None) if isinstance(v, bool) else (None, "on or off")
    if kind == "number":
        if not finite_number(v):
            return None, "a number"
        if "min" in field and v < field["min"]:
            return None, f"at least {_num(field['min'])}"
        if "max" in field and v > field["max"]:
            return None, f"at most {_num(field['max'])}"
        return v, None
    allowed = {c["value"] for c in field.get("choices", [])}
    if kind == "choice":
        if not isinstance(v, str):
            return None, "one of the choices"
        return (v, None) if v in allowed or v == "" else (None, "one of the choices")
    if kind == "list":
        if not isinstance(v, list) or len(v) > MAX_LIST_ITEMS:
            return None, f"a list of at most {MAX_LIST_ITEMS}"
        for item in v:
            if not isinstance(item, str) or not item.strip() or len(item) > ITEM_MAX or any(ord(c) < 32 for c in item):
                return None, f"each item plain words, at most {ITEM_MAX} characters"
            if allowed and item not in allowed:
                return None, f"{item} is not one of the choices"
        if len(set(v)) != len(v):
            return None, "each item once"
        return v, None
    # text
    limit = field.get("max_length", TEXT_MAX)
    if not isinstance(v, str) or any(ord(c) < 32 and c not in "\n\t" for c in v):
        return None, "plain words"
    if len(v) > limit:
        return None, f"at most {limit} characters"
    return v, None


def finite_number(v: Any) -> bool:
    """A number that can be counted with and shown: not true or false, not NaN, and no whole number of hundreds of digits, which is good
    JSON but which a browser reads as Infinity and Python's own check stops at with an error."""
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        return False
    try:
        return math.isfinite(v)
    except OverflowError:
        return False


def _num(v: float) -> str:
    return str(int(v)) if float(v).is_integer() else str(v)


OWN_BASE = "console:"


def own_base(doc: dict[str, Any]) -> str:
    """The console's fingerprint of what it showed, for a tool that sends no `base` of its own:
    the values and what waits for a yes, not the status lines, which change by themselves."""
    seen = json.dumps([doc["values"], doc["waiting"]], sort_keys=True, ensure_ascii=True)
    return OWN_BASE + hashlib.sha256(seen.encode()).hexdigest()[:32]


def section_of(schema: dict[str, Any], key: str) -> dict[str, Any] | None:
    """The section with this key, or None."""
    return next((s for s in schema["sections"] if s["key"] == key), None)


def check_change(schema: dict[str, Any], body: Any) -> tuple[dict[str, Any] | None, str, dict[str, str]]:
    """A save from the console's page -> (what goes to the tool, a plain message, problems per field).

    One section at a time; only that section's fields, each checked against its kind. Nothing else is passed on, but `rule: true`: the person
    came from a pick of the tool's own that asks for it (contract section 5, "Busy and empty hours").
    """
    if not isinstance(body, dict) or set(body) - {"section", "values", "base", "rule"} or body.get("rule", True) is not True:
        return None, "Send a section and its values.", {}
    s = section_of(schema, body.get("section")) if isinstance(body.get("section"), str) else None
    if s is None:
        return None, "No such settings section.", {}
    values = body.get("values")
    if not isinstance(values, dict) or not values:
        return None, "Send the section's values.", {}
    fields = {f["key"]: f for f in s["fields"]}
    problems: dict[str, str] = {}
    clean: dict[str, Any] = {}
    for k, v in values.items():
        f = fields.get(k)
        if f is None:
            if len(problems) < PROBLEMS_MAX:  # named in the answer, so not every one of 40,000
                problems[k if len(k) <= ITEM_MAX else k[:ITEM_MAX] + "…"] = "not a setting of this section"
            continue
        got, why = check_value(f, v)
        if why:
            problems[k] = why
        else:
            clean[k] = got
    if problems:
        return None, "Some settings need a change.", problems
    out: dict[str, Any] = {"section": s["key"], "values": clean}
    base = body.get("base")
    if base is not None:
        if not isinstance(base, str) or len(base) > 200:
            return None, "Send the settings exactly as they were read.", {}
        out["base"] = base
    if "rule" in body:
        out["rule"] = True
    return out, "", {}


def described(schema: dict[str, Any], answer: Any) -> dict[str, Any]:
    """The manifest's description, with the sections of the tool's own answer to /v1/settings where it sends any that can be used. The
    manifest is open to anybody who reaches the tool's port; that answer is for an admin only, so names (of groups, say) come with it."""
    if not isinstance(answer, dict) or "sections" not in answer:
        return schema
    own, _ = check_schema({"sections": answer["sections"]})
    return schema if own is None else {**schema, "sections": own["sections"]}


def read_back(schema: dict[str, Any], doc: Any) -> dict[str, Any]:
    """The tool's answer to GET (or PUT) /v1/settings, trimmed to what the console shows: every described field's
    value (its default when the tool sends none), the fingerprint, waiting lines and status lines."""
    doc = doc if isinstance(doc, dict) else {}
    got = doc.get("values") if isinstance(doc.get("values"), dict) else {}
    values: dict[str, Any] = {}
    odd: list[str] = []
    for s in schema["sections"]:
        for f in s["fields"]:
            if f["key"] in got:
                v, why = check_value(f, got[f["key"]])
                if why is None:
                    values[f["key"]] = v
                    continue
                odd.append(f["label"])
            values[f["key"]] = f.get("default", empty_value(f))
    keys = set(values)
    waiting = {k: str(v)[:LINE_MAX] for k, v in (doc.get("waiting") or {}).items()
               if k in keys and isinstance(v, str) and v.strip()} if isinstance(doc.get("waiting"), dict) else {}
    status = []
    for st in (doc.get("status") or [])[:STATUS_MAX] if isinstance(doc.get("status"), list) else []:
        if isinstance(st, dict) and _plain(st.get("label"), 60) and isinstance(st.get("line"), str):
            tone = st.get("tone") if st.get("tone") in ("ok", "attention", "broken", "idle") else "attention"
            row = {"label": st["label"].strip(), "tone": tone, "line": st["line"][:300]}
            if isinstance(st.get("details"), str):
                row["details"] = st["details"][:1000]
            status.append(row)
    out: dict[str, Any] = {"values": values, "waiting": waiting, "status": status,
                           "base": doc["base"] if isinstance(doc.get("base"), str) and len(doc["base"]) <= 200 else None}
    if isinstance(doc.get("message"), str) and doc["message"].strip():
        out["message"] = doc["message"].strip()[:300]
    if odd:
        out["odd"] = odd
    return out
