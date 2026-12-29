"""A tool's first-run steps: `setup_steps` in its manifest, and the answers its step address gives (docs/tool-steps.md).

A tool's manifest (the one it serves at its manifest address, normally /v1/plugin.json) may list the steps it needs the
first time the console is set up: sign in to the cloud, then make its changes. The console runs them
after its own setup code and owner sign-in, in a fixed order (tools by id, each tool's steps as listed).

Checked strictly, unlike the rest of the manifest: an unknown key, a wrong type, a long text or a bad id refuses the
manifest with plain reasons on Operate > Services. A step the console cannot read must never be half-run.

    setup_steps: [
      {id: "bucket",                     ^[a-z0-9-]{1,40}$, once per tool
       title: "Your first bucket",       plain words, at most 40 characters (the progress list)
       description: "...",               plain words, at most 300 characters
       skippable: false,                 optional, default false
       endpoint: "/v1/setup/bucket",     the tool's own address for this step, under /v1/setup/
       fields: [...]}                    optional: the step's settings with their starting values (below)
    ]

A field: {key, label, kind: "text" | "choice", help?, options? (choice: [{value, label, hint?}]), default?, required?}.

The tool's answer to GET or POST <endpoint> is cleaned by `clean_answer`: a status (working, waiting, partly-done, done),
the made list of a step that was partly done, and a view of fixed parts the console draws. Unknown parts of an answer are
dropped (it is the tool's data, and a newer tool may say more), texts are cut to their limits.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

from .text import plain_text, shown

STEP_ID = re.compile(r"[a-z0-9-]{1,40}")
FIELD_KEY = re.compile(r"[a-z0-9][a-z0-9_-]{0,39}")
OPTION_VALUE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,59}")
PREFIX = "/v1/setup/"
MAX_STEPS = 10
MAX_FIELDS = 10
MAX_OPTIONS = 20
TITLE_MAX = 40
DESCRIPTION_MAX = 300
LABEL_MAX = 60
HELP_MAX = 200
HINT_MAX = 80
DEFAULT_MAX = 200
FIELD_KINDS = ("text", "choice")
STEP_KEYS = frozenset({"id", "title", "description", "skippable", "endpoint", "fields", "kind"})
# Who runs a step's screens: the tool (its endpoint answers every press), or Connect AWS in one visit, whose pages are the
# console's own and which asks the tool's /v1/setup/connect/ calls (tool_steps/connect_step.py).
STEP_KINDS = ("tool", "aws-connect")
MODE = re.compile(r"[a-z][a-z0-9-]{0,39}")
VALUE_MAX = 300
FIELD_KEYS = frozenset({"key", "label", "kind", "help", "options", "default", "required"})
OPTION_KEYS = frozenset({"value", "label", "hint"})

# What a tool may answer for a step (clean_answer).
STATUSES = ("working", "waiting", "partly-done", "done")
MAX_MADE = 50
MADE_MAX = 120
MAX_ITEMS = 50
ITEM_STATES = ("planned", "waiting", "making", "made", "failed")
VIEW_TEXT = {"heading": 120, "lead": 400, "code": 40, "note": 400, "error": 400, "continue_label": 40, "cost": 60}
DETAILS_MAX = 60_000  # a plan's exact calls, a role's permissions among them
INPUT_MAX = 20
INPUT_VALUE_MAX = 1000


def _unknown(obj: dict[str, Any], allowed: frozenset[str]) -> list[str]:
    return sorted(str(k) for k in obj if k not in allowed)


def _words(v: Any, limit: int) -> str | None:
    """Plain words for a manifest's texts: plain_text, and never markup or a web address (they are shown as letters
    anyway, but a manifest has no use for them)."""
    t = plain_text(v, limit)
    return None if t is None or "<" in t or ">" in t or "://" in t else t


def check_fields(raw: Any, where: str) -> tuple[list[dict[str, Any]], list[str]]:
    """A step's fields -> (the fields, problems)."""
    problems: list[str] = []
    if not isinstance(raw, list):
        return [], [f"{where}: fields must be a list"]
    if len(raw) > MAX_FIELDS:
        problems.append(f"{where}: at most {MAX_FIELDS} fields")
    out: list[dict[str, Any]] = []
    for f in raw[:MAX_FIELDS]:
        if not isinstance(f, dict):
            problems.append(f"{where}: each field must be an object")
            continue
        key = f.get("key")
        here = f"{where}, field {shown(key)}"
        extra = _unknown(f, FIELD_KEYS)
        if extra:
            problems.append(f"{here}: unknown keys {', '.join(shown(k) for k in extra[:5])}")
        if not isinstance(key, str) or not FIELD_KEY.fullmatch(key):
            problems.append(f"{here}: key must be lower case letters, digits, - or _, at most 40 characters")
            continue
        if any(x["key"] == key for x in out):
            problems.append(f"{here}: the key is used twice")
            continue
        label = _words(f.get("label"), LABEL_MAX)
        if not label:
            problems.append(f"{here}: label must be plain words, at most {LABEL_MAX} characters")
        kind = f.get("kind")
        if kind not in FIELD_KINDS:
            problems.append(f"{here}: kind must be {' or '.join(FIELD_KINDS)}")
        field: dict[str, Any] = {"key": key, "label": label, "kind": kind}
        if "help" in f:
            text = _words(f["help"], HELP_MAX)
            if not text:
                problems.append(f"{here}: help must be plain words, at most {HELP_MAX} characters")
            field["help"] = text
        if "required" in f:
            if not isinstance(f["required"], bool):
                problems.append(f"{here}: required is true or false")
            field["required"] = f["required"] is True
        options: list[dict[str, Any]] = []
        if kind == "choice":
            raw_options = f.get("options")
            if not isinstance(raw_options, list) or not 1 <= len(raw_options) <= MAX_OPTIONS:
                problems.append(f"{here}: a choice needs 1 to {MAX_OPTIONS} options")
                raw_options = []
            for o in raw_options:
                if not isinstance(o, dict) or _unknown(o, OPTION_KEYS):
                    problems.append(f"{here}: an option is an object with value, label and hint only")
                    continue
                value, olabel = o.get("value"), _words(o.get("label"), LABEL_MAX)
                if not isinstance(value, str) or not OPTION_VALUE.fullmatch(value) or not olabel:
                    problems.append(f"{here}: option {shown(value)} needs a value (letters, digits, _ . : -) and a label")
                    continue
                if any(x["value"] == value for x in options):
                    problems.append(f"{here}: option {shown(value)} is given twice")
                    continue
                option = {"value": value, "label": olabel}
                if "hint" in o:
                    hint = _words(o["hint"], HINT_MAX)
                    if not hint:
                        problems.append(f"{here}: option {shown(value)}: hint must be plain words, at most {HINT_MAX} characters")
                    option["hint"] = hint
                options.append(option)
            field["options"] = options
        elif "options" in f:
            problems.append(f"{here}: only a choice has options")
        if "default" in f:
            d = f["default"]
            if not isinstance(d, str) or len(d) > DEFAULT_MAX or (d and not _words(d, DEFAULT_MAX)):
                problems.append(f"{here}: default must be plain text, at most {DEFAULT_MAX} characters")
            elif kind == "choice" and options and d and d not in {o["value"] for o in options}:
                problems.append(f"{here}: default must be one of its options")
            field["default"] = d
        out.append(field)
    return out, problems


def check_setup_steps(raw: Any) -> tuple[list[dict[str, Any]], list[str]]:
    """A manifest's setup_steps -> (the steps, problems in plain words). Any problem refuses the manifest."""
    if not isinstance(raw, list):
        return [], ["setup_steps must be a list"]
    problems: list[str] = []
    if len(raw) > MAX_STEPS:
        problems.append(f"setup_steps: at most {MAX_STEPS} steps")
    steps: list[dict[str, Any]] = []
    for s in raw[:MAX_STEPS]:
        if not isinstance(s, dict):
            problems.append("setup_steps: each step must be an object")
            continue
        sid = s.get("id")
        where = f"setup step {shown(sid)}"
        extra = _unknown(s, STEP_KEYS)
        if extra:
            problems.append(f"{where}: unknown keys {', '.join(shown(k) for k in extra[:5])}")
        if not isinstance(sid, str) or not STEP_ID.fullmatch(sid):
            problems.append(f"{where}: id must be lower case letters, digits and -, at most 40 characters")
            continue
        if any(x["id"] == sid for x in steps):
            problems.append(f"{where}: the id is used twice")
            continue
        title = _words(s.get("title"), TITLE_MAX)
        if not title:
            problems.append(f"{where}: title must be plain words, at most {TITLE_MAX} characters")
        description = _words(s.get("description"), DESCRIPTION_MAX)
        if not description:
            problems.append(f"{where}: description must be plain words, at most {DESCRIPTION_MAX} characters")
        skippable = s.get("skippable", False)
        if not isinstance(skippable, bool):
            problems.append(f"{where}: skippable is true or false")
        endpoint = s.get("endpoint")
        if not setup_address(endpoint):
            problems.append(f"{where}: endpoint must be a {PREFIX} address of the tool's own")
        kind = s.get("kind", "tool")
        if kind not in STEP_KINDS:
            problems.append(f"{where}: kind must be {', '.join(STEP_KINDS[:-1])} or {STEP_KINDS[-1]}")
        step = {"id": sid, "title": title, "description": description, "skippable": skippable is True,
                "endpoint": endpoint, "fields": [], "kind": kind}
        if "fields" in s:
            step["fields"], more = check_fields(s["fields"], where)
            problems.extend(more)
        steps.append(step)
    return steps, problems


def setup_address(v: Any) -> bool:
    """A /v1/setup/ address: printable ASCII, no way out of the prefix, no query or fragment, at most 200 characters."""
    from .registry import v1_address
    return v1_address(v, PREFIX) and "?" not in v


# ------------------------------------------------------------------ the tool's answers


def _https(v: Any) -> str | None:
    if not isinstance(v, str) or len(v) > 500 or any(ord(c) <= 32 or ord(c) == 127 for c in v):
        return None
    try:
        parts = urlsplit(v)
    except ValueError:
        return None
    return v if parts.scheme == "https" and parts.hostname and not parts.username and not parts.password else None


def clean_view(raw: Any, manifest_fields: list[dict[str, Any]]) -> dict[str, Any]:
    """What the page draws for a step, from the tool's view: fixed parts only, each checked and cut short."""
    view: dict[str, Any] = {}
    if not isinstance(raw, dict):
        raw = {}
    for key, limit in VIEW_TEXT.items():
        text = plain_text(raw.get(key), limit)
        if text:
            view[key] = text
    details = raw.get("details")
    if isinstance(details, str) and details.strip():
        # Details are shown as they are, in a folded box (AWS's exact answer, the calls a plan makes): lines kept.
        kept = "".join(c for c in details[:DETAILS_MAX] if c in "\n\t" or (ord(c) >= 32 and ord(c) != 127))
        # On "Confirm on AWS" they end in the tool's setup file, which the page saves as it is: its last line break too.
        view["details"] = kept.lstrip() if raw.get("mode") == "setup-confirm" else kept.strip()
    link = raw.get("link")
    if isinstance(link, dict):
        url, label = _https(link.get("url")), plain_text(link.get("label"), LABEL_MAX)
        if url and label:
            view["link"] = {"url": url, "label": label}
    items = raw.get("items")
    if isinstance(items, list):
        out = []
        for i in items[:MAX_ITEMS]:
            if not isinstance(i, dict) or not plain_text(i.get("label"), 120):
                continue
            item: dict[str, Any] = {"label": plain_text(i.get("label"), 120)}
            for k, limit in (("text", 300), ("cost", 60)):
                t = plain_text(i.get(k), limit)
                if t:
                    item[k] = t
            if i.get("state") in ITEM_STATES:
                item["state"] = i["state"]
            out.append(item)
        if out:
            view["items"] = out
    fields = raw.get("fields")
    if fields is not None:
        checked, problems = check_fields(fields, "view")
        view["fields"] = checked if not problems else manifest_fields
    elif manifest_fields:
        view["fields"] = manifest_fields
    if raw.get("poll") is True:
        view["poll"] = True
    # Which of the console's short pages draws it, and the values its fields show. A mode starting aws- is no tool's to name.
    for k in ("mode", "help_topic"):
        if isinstance(raw.get(k), str) and MODE.fullmatch(raw[k]) and (k != "mode" or not raw[k].startswith("aws-")):
            view[k] = raw[k]
    errors = raw.get("field_errors")
    if isinstance(errors, dict):
        said = {k: plain_text(v, 300) for k, v in list(errors.items())[:MAX_FIELDS * 2]
                if isinstance(k, str) and FIELD_KEY.fullmatch(k) and plain_text(v, 300)}
        if said:
            view["field_errors"] = said
    values = raw.get("values")
    if isinstance(values, dict):
        kept = {k: v[:VALUE_MAX] for k, v in list(values.items())[:MAX_FIELDS * 2]
                if isinstance(k, str) and FIELD_KEY.fullmatch(k) and isinstance(v, str) and (not v or plain_text(v, VALUE_MAX))}
        if kept:
            view["values"] = kept
    return view


def clean_answer(raw: Any, manifest_fields: list[dict[str, Any]]) -> dict[str, Any] | None:
    """A tool's answer for a step -> {status, made, view}, or None when it is not one (no known status)."""
    if not isinstance(raw, dict) or raw.get("status") not in STATUSES:
        return None
    made = raw.get("made", [])
    made = [t for t in (plain_text(m, MADE_MAX) for m in (made if isinstance(made, list) else [])[:MAX_MADE]) if t]
    answer = {"status": raw["status"], "made": made, "view": clean_view(raw.get("view"), manifest_fields)}
    # "done" beside an error of its own is no success: the step gets no tick and can be tried again.
    if raw["status"] == "done" and answer["view"].get("error"):
        answer["status"] = "partly-done"
    # The tool needs one of its earlier steps again: tool_steps/api.py opens that step.
    if raw["status"] in ("waiting", "partly-done") and isinstance(raw.get("back_to"), str) and STEP_ID.fullmatch(raw["back_to"]):
        answer["back_to"] = raw["back_to"]
    return answer


def check_input(raw: Any) -> tuple[dict[str, str] | None, str | None]:
    """What the page sends with Continue: {key: text}, at most INPUT_MAX keys of fields' shape. (input, problem)."""
    if raw is None:
        return {}, None
    if not isinstance(raw, dict) or len(raw) > INPUT_MAX:
        return None, f"input must be an object of at most {INPUT_MAX} values"
    for k, v in raw.items():
        if not FIELD_KEY.fullmatch(k) or not isinstance(v, str) or len(v) > INPUT_VALUE_MAX:
            return None, f"input {shown(k)}: a field key and text of at most {INPUT_VALUE_MAX} characters"
    return dict(raw), None
