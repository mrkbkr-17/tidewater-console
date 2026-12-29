"""Settings > Tags: the shared tag rules every Tidewater tool reads (one file on this machine).

    GET /api/v1/settings/tags    the rules, where the file is, and a fingerprint of what was read (console team)
    PUT /api/v1/settings/tags    {rules: [...], other_tags, base: <fingerprint>}  the whole list afterwards (console team)
    GET /api/v1/tags             the same list for the tag part of a form (console team; tags_used.py has the rest)

The file is the tools' own (the toolkit's tags module reads it; its docs/tags.md has the format): TOML, version 1, one
[[tag]] per key with rule (required or suggested; the screen says Optional), values (the ones to pick from; empty for any),
new_values (people may also type a new one) and help; other_tags on top (people may also type tags that are not on the list).
A toolkit before 0.9.3 refuses a file with one of those two, so they are written only when they are on. A new install starts with
the file (start_list, called by the package's install step). With no file, as on an older install, each tool uses its own
required_tags setting. Saving checks every rule the tools check, writes the file aside and
renames it (readable by the tools; nothing secret in it), and refuses when someone else saved since it was read. A file
that is not TOML, is not plain text or may not be read is never saved over, as nobody can say what would be lost.
A plain settings file: no history, no sign-off; whoever is on the console team edits it.
"""

from __future__ import annotations

import os
import re
import tempfile
import threading
import tomllib
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from tidewater_toolkit import tags
from tidewater_toolkit.tags import (BUILT_IN, CHARS, ENVIRONMENT, KEY_RE, MAX_HELP, MAX_KEY, MAX_RULES, MAX_VALUE, MAX_VALUES,
                                    REQUIRED, SUGGESTED, VALUE_RE, is_own, same_name)

from . import guard
from .firstrun import state
from .guard import Who
from .limits import Unreadable, read_json
from .naming_rules import HELD, fingerprint
from .plugins.text import odd_letter, plain_text

DEFAULT_FILE = tags.DEFAULT_PATH
SEED = [dict(r) for r in tags.SEED]   # what a new install starts with: Owner, Project and Environment
SAMPLE_RULES = [
    SEED[0],
    {**SEED[1], "values": ["crm", "finance", "web-shop"], "new_values": True},
    SEED[2],
    {"key": "cost-center", "rule": REQUIRED, "values": ["4200", "4310", "5100"], "help": "Which budget pays for it"},
    {"key": "team", "rule": SUGGESTED, "values": ["data", "platform", "web"], "new_values": True, "help": "The team that uses it"},
    {"key": "source-system", "rule": SUGGESTED, "help": "Where the data comes from",
     "values": ["erp", "helpdesk", "loyalty", "payroll", "point-of-sale", "shipping", "warehouse-stock", "web-analytics"]},
]


class RulesError(ValueError):
    """Rules that cannot be saved or read. fields: {"rules.<n>.<field>": plain words}."""

    def __init__(self, message: str, fields: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.fields = fields or {}


def file_for(setting: str, sample: bool) -> Path:
    """The rules file: the setting, else the default; sample mode without a setting gets a made-up one."""
    if setting:
        return Path(setting).expanduser()
    if sample:
        folder = Path(tempfile.mkdtemp(prefix="tidewater-console-sample-tags-"))
        path = folder / "tags.toml"
        write_rules(path, SAMPLE_RULES)
        return path
    return Path(DEFAULT_FILE).expanduser()


def as_toolkit(rules: list[dict[str, Any]], other_tags: bool = False) -> tags.TagRules:
    """Checked rules in the toolkit's form, for its code to write or add to."""
    return tags.TagRules(tuple(tags.TagRule(r["key"], r["rule"], tuple(r["values"]), r["help"], bool(r.get("new_values"))) for r in rules),
                         "file", other_tags=other_tags)


def as_page(rules: tags.TagRules) -> list[dict[str, Any]]:
    """The toolkit's rules in the form of check_rules: new_values is named only when it is on, as in the file."""
    return [{"key": r.key, "rule": r.rule, "values": list(r.values), "help": r.help, **({"new_values": True} if r.new_values else {})}
            for r in rules.rules]


def list_problems(new: list[dict[str, Any]], was: list[dict[str, Any]]) -> dict[str, str]:
    """{field: sentence} for a change to the list that can't be saved. What is on it already stays allowed, also a name that
    could not be added today, so an older list can always be saved again. The toolkit's check_list says the same, but one sentence for each
    tag; the page puts each beside its own field, so this stays apart."""
    old = {r["key"]: r for r in was}
    kept = [r["key"] for r in new if r["key"] in old]
    out: dict[str, str] = {}
    for n, r in enumerate(new):
        key, had = r["key"], old.get(r["key"])
        if had is None:
            if is_own(key):
                out[f"rules.{n}.key"] = f"Tidewater adds {key} by itself. Use another name."
            elif other := same_name(key, kept):
                out[f"rules.{n}.key"] = f'{other} is already on the list. AWS would see "{key}" as another tag.'
            kept.append(key)
        if key == ENVIRONMENT and not r["values"] and (had is None or had["values"]):
            out[f"rules.{n}.values"] = "Keep at least one value for Environment."
        if key in BUILT_IN and r["rule"] != REQUIRED and (had is None or had["rule"] == REQUIRED):
            out[f"rules.{n}.rule"] = f"{key} is always required."
    there = {r["key"] for r in new}
    for key in BUILT_IN:
        if key in old and key not in there:
            out["rules"] = f"{key} can't be removed from the list. Every form has it."
    return out


def check_rules(items: Any) -> list[dict[str, Any]]:
    """The rules as the tools would read them, or RulesError naming each rule's field (rules.<n>.<field>, from 0). The limits are the
    toolkit's; its own parse_rules stops at the first mistake, and the page shows them all at once."""
    if not isinstance(items, list):
        raise RulesError("Send the rules as a list.")
    if len(items) > MAX_RULES:
        raise RulesError(f"At most {MAX_RULES} tag rules (AWS allows {MAX_RULES} tags on a resource).")
    fields: dict[str, str] = {}
    out: list[dict[str, Any]] = []
    seen: set[str] = set()
    for n, item in enumerate(items):
        at = f"rules.{n}"
        if not isinstance(item, dict):
            fields[at] = "Each rule has a key, a rule, values and help."
            continue
        # A key that is not text (5, true, a list) is refused, never saved as its Python spelling ("5", "True").
        raw_key = item.get("key")
        key = raw_key.strip() if isinstance(raw_key, str) else ""
        if raw_key is not None and not isinstance(raw_key, str):
            fields[f"{at}.key"] = "A key is text, like Owner."
        elif not key:
            fields[f"{at}.key"] = "Give the tag a key, like Owner."
        elif len(key) > MAX_KEY:
            fields[f"{at}.key"] = f"A key is at most {MAX_KEY} characters."
        elif key.lower().startswith("aws:"):
            fields[f"{at}.key"] = "Keys starting with aws: are kept by AWS; pick another key."
        elif not KEY_RE.fullmatch(key):
            fields[f"{at}.key"] = f"A key may use {CHARS}; not {odd_letter(key, KEY_RE)}."
        elif key in seen:
            fields[f"{at}.key"] = f"{key} is there twice; keep one."
        seen.add(key)
        rule = item.get("rule")
        rule = REQUIRED if rule is None or rule == "" else rule
        if rule not in (REQUIRED, SUGGESTED):
            fields[f"{at}.rule"] = "Pick required or suggested."
        raw = item.get("values") or []
        if isinstance(raw, str):
            raw = re.split(r"[\n,]", raw)
        values: list[str] = []
        if not isinstance(raw, list) or not all(isinstance(v, str) for v in raw):
            fields[f"{at}.values"] = "Allowed values are words, one per line."
        else:
            values = list(dict.fromkeys(v for v in (x.strip() for x in raw) if v))
            # Counted before each is looked at: tens of thousands of pasted values would hold the whole console for seconds.
            for v in values if len(values) <= MAX_VALUES else ():
                if len(v) > MAX_VALUE:
                    fields[f"{at}.values"] = f"A value is at most {MAX_VALUE} characters."
                elif not VALUE_RE.fullmatch(v):
                    fields[f"{at}.values"] = f"{v}: a value may use {CHARS}; not {odd_letter(v, KEY_RE)}."
            if len(values) > MAX_VALUES:
                fields[f"{at}.values"] = f"At most {MAX_VALUES} allowed values."
        help_text = item.get("help")
        help_text = "" if help_text is None else help_text
        # Plain words only: with a control character in the file the tools could not read it, and would refuse new resources.
        if not isinstance(help_text, str) or len(help_text) > MAX_HELP or (
                help_text.strip() and plain_text(help_text, MAX_HELP) is None):
            fields[f"{at}.help"] = f"Help is one line of at most {MAX_HELP} characters."
            help_text = ""
        new_values = item.get("new_values", False)
        if not isinstance(new_values, bool):
            fields[f"{at}.new_values"] = "Pick whether people may type a new value."
        # Named only when it is on, as in the file.
        out.append({"key": key, "rule": rule, "values": values, "help": help_text.strip(),
                    **({"new_values": True} if new_values is True and values else {})})
    if fields:
        raise RulesError("Some rules need a change: " + " ".join(sorted(set(fields.values()))), fields)
    return out


def rules_text(rules: list[dict[str, Any]], other_tags: bool = False) -> str:
    """The rules as the file's text (TOML), as the toolkit writes it."""
    return tags.rules_text(as_toolkit(rules, other_tags))


def write_rules(path: Path, rules: list[dict[str, Any]], other_tags: bool = False) -> str:
    """Write the file aside and rename it (0644: the tools read it). Returns the text written. Not the toolkit's files.write_whole, whose
    words for a failed save are others than this page's."""
    text = rules_text(check_rules(rules), other_tags)
    path.parent.mkdir(parents=True, exist_ok=True)
    state.write_bytes(path, text.encode("utf-8"), mode=state.SHARED)
    return text


def start_list(path: Path) -> bool:
    """A new install's first list: Owner, Project and Environment (SEED). Whether it was written.

    Only where there never was one: not over a file or a link, and not beside the note of the lists that were copied, as then an
    admin took the list away. The toolkit's seed_rules looks at neither the link nor the note, so this stays apart."""
    if os.path.lexists(path) or os.path.lexists(tags.brought_path(path)):
        return False
    text = rules_text(check_rules(SEED))
    path.parent.mkdir(parents=True, exist_ok=True)
    return state.write_bytes(path, text.encode("utf-8"), exclusive=True, mode=state.SHARED)   # never over a list saved just now


def read_rules(path: Path) -> dict[str, Any]:
    """What the page shows: the rules, whether the file is there, a fingerprint, and plain words if it is broken."""
    return _read(path)[0]


def _read(path: Path) -> tuple[dict[str, Any], bool]:
    """What read_rules gives, and whether the file is held: it cannot be read as TOML, so it is never saved over."""
    try:
        text: str | None = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        text = None
    except OSError as e:
        return {"file": str(path), "exists": True, "rules": [], "base": "unreadable",
                "problem": f"The tag rules file could not be read ({e.strerror or e}). {HELD}"}, True
    except ValueError:  # not text at all
        return {"file": str(path), "exists": True, "rules": [], "base": "unreadable",
                "problem": f"The tag rules file {path} is not plain text. {HELD}"}, True
    doc: dict[str, Any] = {"file": str(path), "exists": text is not None, "rules": [], "other_tags": False,
                           "base": fingerprint(text), "problem": None}
    if text is None:
        return doc, False
    if not text.strip():   # this page always writes something, so an empty file has lost its rules
        doc["problem"] = f"The tag rules file {path} is empty, so its rules are lost. Saving here writes a good file."
        return doc, False
    try:
        data = tomllib.loads(text)
        if data.get("version", 1) != 1:
            raise RulesError(f"This console reads version 1 tag rules, not {data.get('version')!r}.")
        if not isinstance(data.get("other_tags", False), bool):
            raise RulesError("other_tags must be true or false.")
        doc["rules"] = check_rules(data.get("tag", []))
        doc["other_tags"] = data.get("other_tags", False)
    except RulesError as e:
        doc["problem"] = (f"The tag rules file is broken, so the tools refuse new resources until it is fixed: {e}. "
                          "Saving here writes a good file.")
    except (ValueError, RecursionError) as e:   # not TOML
        doc["problem"] = f"The tag rules file {path} is broken, so the tools refuse new resources until it is fixed: {e}. {HELD}"
        return doc, True
    return doc, False


# One save at a time: a person's, and the copy of the lists tools kept of their own (tags_used.py).
SAVING = threading.Lock()


def build_router(path: Path, who: Who, team_role: str) -> APIRouter:
    """The routes of Settings > Tags. path: the rules file; who: the signed-in person; team_role: the role that may read and change it."""
    router = APIRouter()

    def team_or_error(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.allowed(request, who, guard.has(team_role), "Only the console team changes the tag rules.")

    @router.get("/api/v1/settings/tags")
    def get_tags(request: Request) -> Any:
        person = team_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        return read_rules(path)

    @router.get("/api/v1/tags")
    def tag_list(request: Request) -> Any:
        """The list as a form needs it. No list (no file, or one that can't be read): the form is drawn as the tool sent it."""
        person = team_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        doc = read_rules(path)
        listed = doc["exists"] and doc["problem"] is None
        return {"listed": listed, "rules": doc["rules"] if listed else [], "other_tags": listed and doc["other_tags"]}

    @router.put("/api/v1/settings/tags")
    async def put_tags(request: Request) -> Any:
        person = team_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        try:
            body = await read_json(request)
        except Unreadable as e:
            # Too large (413), not marked as JSON (415) or not strict JSON (400).
            return JSONResponse({"error": "Send the rules as JSON." if e.status == 422 else e.words},
                                status_code=400 if e.status == 422 else e.status)
        if not isinstance(body, dict):
            return JSONResponse({"error": "Send {rules, base}."}, status_code=400)
        return await run_in_threadpool(save, body)

    def save(body: dict[str, Any]) -> Any:
        with SAVING:
            now, held = _read(path)
            if body.get("base") != now["base"]:
                return JSONResponse({"error": "Someone saved the tags after you opened this page, so nothing "
                                              "was saved. Look at what is there now, then save yours again."}, status_code=409)
            if held:
                return JSONResponse({"error": now["problem"], "fields": {}}, status_code=422)
            other = body.get("other_tags", now.get("other_tags", False))  # a page from before the switch leaves it as it is
            if not isinstance(other, bool):
                return JSONResponse({"error": "Pick whether people may type tags of their own.", "fields": {}}, status_code=422)
            try:
                rules = check_rules(body.get("rules"))
                if wrong := list_problems(rules, now["rules"]):
                    raise RulesError(" ".join(dict.fromkeys(wrong.values())), wrong)
                write_rules(path, rules, other)
            except RulesError as e:
                return JSONResponse({"error": str(e), "fields": e.fields}, status_code=422)
            except OSError as e:
                return JSONResponse({"error": f"The tag rules file could not be written ({e.strerror or e})."},
                                    status_code=500)
            return {**read_rules(path), "saved": True}

    return router
