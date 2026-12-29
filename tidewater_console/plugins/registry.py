"""Registered plug-ins: registration files, manifests and their checks (contract v1, sections 3 and 8b).

Registration is by file: an installer writes `<plugins_dir>/<id>.json`::

    {"id": "buckets", "base_url": "http://127.0.0.1:21101", "manifest": "/v1/plugin.json",
     "token_file": "~/.config/tidewater-console/tokens/buckets.token"}

The console reads the folder (again every 30 seconds, and whenever a file changes), fetches each manifest and
checks it. A plug-in whose file or manifest breaks a rule is refused with plain reasons (shown on Operate >
Services); one that stops answering keeps its last good manifest and shows as not answering. Same id again
replaces it; a file removed unplugs it. The last good manifest of each tool is also kept in a folder of the console's own, so
a tool that is down when the console starts is in the menu at once, as not answering. No request waits for a slow tool longer than RESCAN_WAIT: one that has not
answered by then is "starting" until its answer, or its time-out, comes in, and a tool that does not answer is asked
again in the background every RECHECK_SECONDS.

Settings: TIDEWATER_CONSOLE_PLUGINS_DIR (default ~/.config/tidewater-console/plugins.d/; an empty value
switches the loader off), TIDEWATER_CONSOLE_PLUGIN_TIMEOUT (seconds per call, default 5),
TIDEWATER_CONSOLE_MANIFESTS_DIR (where the last good manifests are kept, default ~/.cache/tidewater-console/manifests/;
an empty value keeps none).
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from concurrent.futures import Future, ThreadPoolExecutor, wait
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlsplit

from ..catalog import is_offered, program
from ..firstrun.state import write_bytes
from ..json_depth import read_small
from ..limits import loads
from ..stamp import utc
from .search_words import add_words, check_tasks
from .text import file_words, plain_text, shown

log = logging.getLogger("tidewater_console.plugins")

CONTRACT = "v1"
# Each plug-in has its own menu entry. A tab's old "section" field is read but no longer used.
# "chat": a conversation with
# one-tap card answers; its sends go to <source>/send through the console's signed send route.
# "query": a text box with a price under it before it runs (query_page.py).
PAGE_KINDS = ("summary", "list", "detail", "form", "chat", "query")
DEFAULT_DIR = "~/.config/tidewater-console/plugins.d"
# Each tool's last good manifest, kept for the next start of the console: a cache, safe to delete (the tools are asked again).
DEFAULT_KEPT = "~/.cache/tidewater-console/manifests"
MAX_KEPT = 4_000_000  # bytes of one kept file: a manifest is at most 2 MB as it comes (client.MAX_ANSWER)
RESCAN_SECONDS = 30
# Seconds a request waits for a check of the tools. A tool that takes longer keeps its last state until its answer, or
# its time-out, comes in, so that one that hangs does not hold up the menu and every other tool's pages. Also on the
# console's first check and when a file comes, changes or goes.
RESCAN_WAIT = 1.0
# Seconds between two background looks at a tool that does not answer: one that starts late or restarts is back soon.
RECHECK_SECONDS = 5
STARTING = "has not answered yet; it may still be starting"
MAX_PLUGINS = 50
MAX_TABS = 20
# Agents, request types and Now lines per tool: without a limit one manifest could fill Home and Services with thousands of rows.
MAX_ITEMS = 50
MAX_REGISTRATION = 64 * 1024  # bytes: a registration file is a few lines
MAX_ADDRESS = 200  # characters in a /v1/ address from a registration or a manifest
MAX_REASONS = 20  # reasons shown for one refused tool; the rest are counted
LOOPBACK = ("127.0.0.1", "localhost", "::1")
# Encoded dots, slashes and backslashes: a tool's address that would leave /v1/pages/ (or /v1/forms/) once decoded.
ENCODED = re.compile(r"%(2e|2f|5c)", re.IGNORECASE)
# A % that is not followed by two hex digits, or one that stands for a control character (%00 to %1f, %7f).
BAD_ESCAPE = re.compile(r"%(?![0-9a-f]{2})|%[01][0-9a-f]|%7f", re.IGNORECASE)
ID = re.compile(r"[a-z][a-z0-9]*(-[a-z0-9]+)*")
KEY = re.compile(r"[a-z0-9][a-z0-9_-]{0,62}")
# The word a kind is written as. A kind this console does not know is a newer tool's when it is such a word: that tab or
# setting is said and the rest of the tool stays; anything else is a mistake.
KIND = re.compile(r"[a-z][a-z0-9_-]{1,30}")
CONTRACT_NO = re.compile(r"v(0|[1-9][0-9]{0,3})")
NEWER = "a newer console may know it"
# A tool made for another console than this one: which way, and what to do. The
# reason beside it keeps the contract words, for whoever makes the tool.
UPDATE_CONSOLE = "Update the console: Settings > Updates says whether a newer one is out."
FITS = {
    "newer": ("It is made for a newer console than this one, so this console cannot use it yet.",
              f"{UPDATE_CONSOLE} Or install an older version of the tool."),
    "older": ("It is made for an older console than this one, so this console can no longer use it.",
              "Update the tool: install its newest version. The console itself needs nothing."),
    "unknown": ("It does not say, in a way this console can read, which console it is made for.",
                "Install the tool's newest version. If it still says this, tell whoever makes the tool."),
    "partly": ("It is made for a newer console than this one: the parts named here may not show, the rest of it works.",
               UPDATE_CONSOLE),
}
# The user a tool's service runs as when it is not the console's own (`account`): always one of Tidewater's.
ACCOUNT = re.compile(r"tidewater-[a-z0-9-]+")
ACCOUNT_MAX = 32  # as long as a Linux user's name may be
LABEL_MAX = 40


def _folder(environ: dict[str, str] | None, name: str, default: str) -> Path | None:
    """The folder a setting names: its default when it is not set, None when it is set to nothing."""
    raw = (os.environ if environ is None else environ).get(name)
    raw = (default if raw is None else raw).strip()
    return Path(raw).expanduser() if raw else None


def plugins_dir(environ: dict[str, str] | None = None) -> Path | None:
    """Where the tools' registration files are, or None when TIDEWATER_CONSOLE_PLUGINS_DIR is set to nothing: then no tool is loaded."""
    return _folder(environ, "TIDEWATER_CONSOLE_PLUGINS_DIR", DEFAULT_DIR)


def manifests_dir(environ: dict[str, str] | None = None) -> Path | None:
    """Where the last good manifests are kept, or None when TIDEWATER_CONSOLE_MANIFESTS_DIR is set to nothing."""
    return _folder(environ, "TIDEWATER_CONSOLE_MANIFESTS_DIR", DEFAULT_KEPT)


def _text(v: Any, limit: int = LABEL_MAX) -> str | None:
    return plain_text(v, limit)


NEED_KIND = re.compile(r"[a-z][a-z0-9-]{0,39}")
MAX_NEED_KINDS = 40


def needs_you(v: Any) -> dict[str, Any] | None:
    """What a tool says for Tell me: its kinds of things that need somebody, and how often it may be asked. A part that can't be used is left
    out, never a reason to refuse the tool; None: the tool is not asked."""
    if not isinstance(v, dict) or not isinstance(v.get("asks_aws"), bool) or not isinstance(v.get("kinds"), list):
        return None
    every = v.get("every_minutes")
    if v["asks_aws"] and (type(every) is not int or not 60 <= every <= 10080):
        return None   # it would call AWS each time and doesn't say how often is right
    kinds: dict[str, dict[str, str]] = {}
    for k in v["kinds"][:MAX_NEED_KINDS]:
        name = _text(k.get("name"), 60) if isinstance(k, dict) else None
        if name and isinstance(k.get("key"), str) and NEED_KIND.fullmatch(k["key"]):
            kinds.setdefault(k["key"], {"key": k["key"], "name": name, "one": _text(k.get("one"), 60) or name, "many": _text(k.get("many"), 60) or name})
    # idle_check: EC2's own, whether its check for idle servers is on. Not said by an older one: then nobody knows.
    return {"asks_aws": v["asks_aws"], "kinds": list(kinds.values()), **({"every_minutes": every} if v["asks_aws"] else {}),
            **({"idle_check": v["idle_check"]} if isinstance(v.get("idle_check"), bool) else {})}


def _blank(v: Any) -> bool:
    """Not given at all: missing, null, or only spaces."""
    return v is None or (isinstance(v, str) and not v.strip())


def newer_kind(v: Any, known: tuple[str, ...]) -> bool:
    """A kind this console does not know, written as a kind is: a newer tool's, not a mistake."""
    return isinstance(v, str) and v not in known and bool(KIND.fullmatch(v))


def contract_fit(m: Any) -> str | None:
    """How the contract a manifest names stands to this console's: "newer", "older", "unknown" (none named, or not written
    as a contract is), or None when it is the same one, or there is no manifest to read it from."""
    if not isinstance(m, dict) or m.get("contract") == CONTRACT:
        return None
    said = m.get("contract")
    no = CONTRACT_NO.fullmatch(said) if isinstance(said, str) else None
    if no is None:
        return "unknown"
    return "newer" if int(no[1]) > int(CONTRACT[1:]) else "older"


def v1_address(v: Any, prefix: str) -> bool:
    """A /v1/ address a tool gave: under prefix, at most MAX_ADDRESS characters, no way out of prefix (.., a
    backslash, or the same written as %2e, %2f, %5c). Also:
    printable ASCII only (other letters written as %C3%A9, as in any web address), no # (it would go to the tool as part of the path), a % only as a
    proper escape that is not a control character, and a name after prefix with no empty or "." parts ("/v1/pages/"
    alone, "//x", "/./x" and "x/" would draw tabs that never open, or open to a page their "who" did not cover).
    A query after ? is allowed."""
    if not isinstance(v, str) or not v.startswith(prefix) or len(v) > MAX_ADDRESS:
        return False
    if not all(33 <= ord(c) <= 126 for c in v) or ".." in v or "\\" in v or "#" in v:
        return False
    if ENCODED.search(v) or BAD_ESCAPE.search(v):
        return False
    return all(s not in ("", ".") for s in v.split("?", 1)[0][len(prefix):].split("/"))


def plain_base(base: Any) -> Any:
    """base_url split, or None when it is not a plain http(s) address: no user or password, no query or fragment
    (not even an empty one: "...:21101?" would end up in the middle of every address), no spaces or control
    characters, a port that is a port, at most 300 characters."""
    if not isinstance(base, str) or len(base) > 300 or "?" in base or "#" in base \
            or any(c.isspace() or ord(c) < 32 or ord(c) == 127 for c in base):
        return None
    try:
        parts = urlsplit(base)
        parts.port  # noqa: B018  (raises ValueError for a port out of range or not a number)
    except ValueError:  # "http://[::1" (an unclosed address), ":99999", ":abc"
        return None
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password:
        return None
    return parts


def private_way(base_url: str) -> bool:
    """Whether what is sent to this tool stays on this machine or goes over https (checked certificate): asked before
    AWS credentials are handed over."""
    parts = urlsplit(base_url)
    return parts.scheme == "https" or parts.hostname in LOOPBACK


def check_registration(doc: Any, file_id: str) -> tuple[dict[str, Any] | None, list[str]]:
    """A registration file's contents -> (the registration, problems in plain words)."""
    if not isinstance(doc, dict):
        return None, ["the file must hold a JSON object"]
    problems: list[str] = []
    pid = doc.get("id")
    if not isinstance(pid, str) or not ID.fullmatch(pid) or len(pid) > 40:
        problems.append("id must be lower case letters, digits and single hyphens, at most 40 characters")
    elif pid != file_id:
        problems.append(f"the file is named {file_id}.json but its id is {pid}")
    base = doc.get("base_url")
    parts = plain_base(base)
    if parts is None:
        problems.append("base_url must be a plain http or https address, like http://127.0.0.1:21101")
    manifest = doc.get("manifest", "/v1/plugin.json")
    if not v1_address(manifest, "/v1/"):
        problems.append("manifest must be a /v1/ address (normally /v1/plugin.json)")
    token = doc.get("token_file")
    if token is not None and (not isinstance(token, str) or not token.strip() or len(token) > 1000
                              or any(ord(c) < 32 for c in token)):
        problems.append("token_file must name a file")
    # Only a tool on this machine (loopback) may go without a token; said only when the address itself is good.
    if token is None and parts is not None and parts.hostname not in LOOPBACK:
        problems.append("token_file is needed for a plug-in on another machine")
    account = doc.get("account")
    if account is not None:
        if not isinstance(account, str) or len(account) > ACCOUNT_MAX or not ACCOUNT.fullmatch(account):
            problems.append(f"account must be a user whose name starts with tidewater-, in small letters, digits and hyphens, at most {ACCOUNT_MAX} characters")
        elif parts is not None and parts.hostname not in LOOPBACK:
            problems.append("account is only for a tool on this machine")
    if problems:
        return None, problems
    return {"id": pid, "base_url": base.rstrip("/"), "manifest": manifest,
            "token_file": token.strip() if isinstance(token, str) else None, **({"account": account} if account else {})}, []


def check_manifest(m: Any, pid: str) -> tuple[dict[str, Any] | None, list[str]]:
    """A manifest -> (the parts the console uses, problems in plain words). Unknown fields are ignored. A tab or a setting
    of a kind this console does not know (a newer tool) refuses nothing: `newer` says it in plain words, and the rest of the tool works."""
    if not isinstance(m, dict):
        return None, ["the manifest is not a JSON object"]
    # A tool written for another contract is refused for that alone:
    # the rest of its manifest follows other rules, so listing every rule it breaks here would only hide the reason.
    if m.get("contract") != CONTRACT:
        said = m.get("contract")
        if said is None:
            return None, [f"contract is missing (this console speaks {CONTRACT!r})"]
        said_text = repr(said) if isinstance(said, str) and len(said) <= 20 else "something else"
        return None, [f"contract must be {CONTRACT!r} (it says {said_text}): install a version of the tool made for "
                      f"contract {CONTRACT}" + (", or a newer console" if contract_fit(m) == "newer" else "")]
    problems: list[str] = []
    if m.get("id") != pid:
        problems.append(f"the manifest's id ({shown(m.get('id'))}) is not the registered id ({pid})")
    name, version = _text(m.get("name")), _text(m.get("version"), 30)
    if not name:
        problems.append("name is missing (plain words, at most 40 characters)" if _blank(m.get("name"))
                        else "name must be plain words, at most 40 characters")
    # A version is the tool's own text, shown as it is (no numbering scheme is required); said apart from a missing
    # one (1.2 as a number is there, and is not text).
    if not version:
        problems.append("version is missing (text, like \"1.2.0\")" if _blank(m.get("version"))
                        else "version must be text of at most 30 characters, like \"1.2.0\" (in quotes)")
    if "menu" in m or "menu_entries" in m or "sections" in m:
        problems.append("a plug-in has one menu entry of its own (section), never several")
    sec = m.get("section", {})
    section_label = _text(sec.get("label")) if isinstance(sec, dict) and "label" in sec else name
    if isinstance(sec, dict) and "label" in sec and not section_label:
        problems.append("section label: plain words, at most 40 characters")
    if not isinstance(sec, dict):
        problems.append("section must be an object, for example {\"label\": \"S3\"}")
    # A small heading the menu entry sits under, shared by tools that give the same words (the AWS
    # tools under "AWS"). Optional; plain words, at most 24 characters.
    section_group = _text(sec.get("group"), 24) if isinstance(sec, dict) and "group" in sec else None
    if isinstance(sec, dict) and "group" in sec and not section_group:
        problems.append("section group: plain words, at most 24 characters, like \"AWS\"")

    def items(key: str, words: str | None = None) -> list[Any]:
        v = m.get(key, [])
        if not isinstance(v, list):
            problems.append(f"{key} must be a list")
            return []
        if words is not None and len(v) > MAX_ITEMS:
            problems.append(f"at most {MAX_ITEMS} {words}")
            return v[:MAX_ITEMS]
        return v

    tabs, seen = [], set()
    newer: list[str] = []
    left: list[str] = []  # tasks and words for the search that break a rule: said on Services, never a reason to refuse
    raw_tabs = items("tabs")
    if len(raw_tabs) > MAX_TABS:
        problems.append(f"at most {MAX_TABS} tabs")
    for t in raw_tabs[:MAX_TABS]:
        t = t if isinstance(t, dict) else {}
        key = t.get("key")
        where = f"tab {shown(key)}"
        if not isinstance(key, str) or not KEY.fullmatch(key):
            problems.append(f"{where}: key must be lower case letters, digits, - or _")
            continue
        if key in seen:
            problems.append(f"{where}: the key is used twice")
        seen.add(key)
        label = _text(t.get("label"))
        if not label:
            problems.append(f"{where}: label is missing (plain words, at most 40 characters)")
        page = t.get("page") if isinstance(t.get("page"), dict) else {}
        source = page.get("source")
        unknown = newer_kind(page.get("kind"), PAGE_KINDS)
        if (page.get("kind") not in PAGE_KINDS and not unknown) or not v1_address(source, "/v1/pages/"):
            problems.append(f"{where}: page needs a kind ({', '.join(PAGE_KINDS)}) and a /v1/pages/ source")
        elif unknown:
            newer.append(f"{where}: this console does not know its page kind {shown(page['kind'])} ({NEWER})")
        # Its `who` is ignored, whatever it says: the console is for admins, who see every tab. Tools go on sending it.
        tab = {"key": key, "label": label, "kind": page.get("kind"), "source": source}
        # Ctrl K finds the rows of a list tab marked find (contract section 3).
        if "find" in t:
            if unknown:
                pass  # whether such a page has rows to find is not known here
            elif not isinstance(t["find"], bool) or (t["find"] and page.get("kind") != "list"):
                problems.append(f"{where}: find is true or false, and only on a list tab")
            elif t["find"]:
                tab["find"] = True
        # The keys this tab had before: an old address in the browser leads to it. Anything else in the list is passed over.
        if isinstance(t.get("was"), list):
            was = [k for k in t["was"] if isinstance(k, str) and KEY.fullmatch(k)][:MAX_TABS]
            if was:
                tab["was"] = list(dict.fromkeys(was))
        add_words(tab, t, where, left)
        tabs.append(tab)
    request_types: list[dict[str, Any]] = []
    for r in items("request_types", "request types"):
        r = r if isinstance(r, dict) else {}
        form = r.get("form")
        if not isinstance(r.get("key"), str) or not KEY.fullmatch(r["key"]) or not _text(r.get("label")) \
                or not v1_address(form, "/v1/forms/"):
            problems.append(f"request type {shown(r.get('key'))}: needs a key, a label and a /v1/forms/ address")
            continue
        # Each kind of key once: two with one key could not be told apart (Home's rows, Ctrl K, an answer meant for one reaching either).
        if any(x["key"] == r["key"] for x in request_types):
            problems.append(f"request type {shown(r['key'])}: the key is used twice")
            continue
        request_types.append({"key": r["key"], "label": r["label"].strip(), "form": form})
    tab_keys = {t["key"]: t["kind"] for t in tabs}
    agents: list[dict[str, Any]] = []
    for a in items("agents", "agents"):
        a = a if isinstance(a, dict) else {}
        if not isinstance(a.get("key"), str) or not KEY.fullmatch(a["key"]) or not _text(a.get("label")):
            problems.append(f"agent {shown(a.get('key'))}: needs a key and a label")
            continue
        if any(x["key"] == a["key"] for x in agents):
            problems.append(f"agent {shown(a['key'])}: the key is used twice")
            continue
        agent: dict[str, Any] = {"key": a["key"], "label": a["label"].strip()}
        # The agent page template: its own summary page and the
        # keys of the tool's tabs that are this agent's own.
        if "page" in a:
            page = a.get("page")
            if not v1_address(page, "/v1/pages/"):
                problems.append(f"agent {a['key']!r}: page must be a /v1/pages/ address")
            else:
                agent["page"] = page
        if "tabs" in a:
            own = a.get("tabs")
            if not isinstance(own, list) or not all(isinstance(k, str) and k in tab_keys for k in own):
                problems.append(f"agent {a['key']!r}: tabs must name this tool's own tabs")
            else:
                agent["tabs"] = list(dict.fromkeys(own))[:MAX_TABS]
        agents.append(agent)
    # Home's lead card: a tool may claim it by naming one of its own summary tabs.
    home: dict[str, Any] = {}
    if "home" in m:
        h = m.get("home")
        lead = h.get("lead") if isinstance(h, dict) else None
        # A lead that is not text is refused like any other wrong lead.
        # Home as an address ("/v1/home", a feed of its own the contract does not have) is said as such, so the tool's author sees the shape wanted.
        # A home that is not an object is passed over, not a
        # reason to refuse the whole tool; the tool simply claims no lead card on Home.
        if not isinstance(h, dict):
            pass
        elif isinstance(lead, str) and newer_kind(tab_keys.get(lead), PAGE_KINDS):
            pass  # its lead is a page this console cannot draw: no lead card, the tool stays
        elif "lead" in h and (not isinstance(lead, str) or tab_keys.get(lead) != "summary"):
            problems.append("home lead must name one of this tool's summary tabs")
        elif lead is not None:
            home["lead"] = lead
    # The tool's settings: sections of fields the console draws under Settings; the values live in the tool (/v1/settings).
    settings = None
    if "settings" in m:
        from .settings import check_schema
        settings, more = check_schema(m.get("settings"))
        problems.extend(more)
        left.extend((settings or {}).pop("left_out", []))
        for s in (settings or {}).get("sections", []):
            newer.extend(f"setting {shown(x)}: this console does not know its kind ({NEWER})" for x in s.get("newer", []))
    # Tasks for the search box: each opens something of this tool's own.
    tasks = check_tasks(m.get("tasks"), {t["key"] for t in tabs}, {f["key"] for s in (settings or {}).get("sections", []) for f in s["fields"]}, left)
    now: list[dict[str, Any]] = []
    for n in items("now_checks", "Now lines"):
        n = n if isinstance(n, dict) else {}
        if not isinstance(n.get("key"), str) or not KEY.fullmatch(n["key"]) or not _text(n.get("label")):
            problems.append(f"Now line {shown(n.get('key'))}: needs a key and a label")
            continue
        if any(x["key"] == n["key"] for x in now):
            problems.append(f"Now line {shown(n['key'])}: the key is used twice")
            continue
        now.append({"key": n["key"], "label": n["label"].strip()})
    # First-run steps (docs/tool-steps.md): checked strictly; any problem refuses the manifest.
    setup_steps: list[dict[str, Any]] = []
    if "setup_steps" in m:
        from .setup_steps import check_setup_steps
        setup_steps, more = check_setup_steps(m.get("setup_steps"))
        problems.extend(more)
    if problems:
        return None, few(problems)
    # A tool whose AWS permissions wait for the owner's yes is not set up from this console: it has no setup here (catalog.json, "setup").
    set_up = is_offered(pid)
    return {"id": pid, "name": name, "version": version, "section": {"label": section_label or name, **({"group": section_group} if section_group else {})}, "tabs": tabs, "request_types": request_types,
            "agents": agents, "now_checks": now, "home": home, **({"settings": settings} if settings else {}),
            **({"setup_steps": setup_steps} if setup_steps and set_up else {}),
            **({"user_self_service": True} if m.get("user_self_service") is True or m.get("my_access") is True else {}),  # my_access: its older name
            **({"tabs_change": True} if m.get("tabs_change") is True else {}),  # it says which of its tabs it shows now (tabs_now.py)
            **({"setup_page": True} if m.get("setup_page") is True and set_up else {}),
            **({"settings_page": True} if m.get("settings_page") is True else {}),  # a settings page the tool sends itself
            **({"needs_you": y} if (y := needs_you(m.get("needs_you"))) else {}),  # it may be asked while no page is open (tell_me.py)
            # How S3 names access points, for Settings > Naming (naming_rules.py): said but unreadable is None, not said is no line.
            **({"naming": {"access_point": _text(n["access_point"], 120)}} if isinstance(n := m.get("naming"), dict) and "access_point" in n else {}),
            **({"list_key": True} if m.get("list_key") is True else {}),  # Costs takes lists made with the console's key (unused.py)
            **({"tasks": tasks} if tasks else {}),
            **({"left_out": few(left, "more like these")} if left else {}),
            **({"newer": few(newer, "more like these")} if newer else {})}, []


def few(problems: list[str], rest: str = "more problems like these") -> list[str]:
    """At most MAX_REASONS reasons, the same one once, the rest counted (Services lists them all on one card)."""
    out = list(dict.fromkeys(problems))
    if len(out) <= MAX_REASONS:
        return out
    return out[:MAX_REASONS] + [f"and {len(out) - MAX_REASONS} {rest}"]


@dataclass
class Plugin:
    """One registered plug-in. state: ok (plugged in), refused (a rule broken), down (not answering), starting (asked
    for the first time, no answer yet)."""

    id: str
    file: str
    state: str
    reasons: list[str] = field(default_factory=list)
    registration: dict[str, Any] | None = None
    manifest: dict[str, Any] | None = None
    checked_at: float = 0.0
    # Made for another console: a key of FITS. A tool refused for that has no manifest here; what it calls itself and its
    # version are kept in `said`, so its card names the tool and the version to change.
    fit: str | None = None
    said: dict[str, str | None] = field(default_factory=dict)

    @property
    def usable(self) -> bool:
        """Its tabs and rows show: plugged in, or not answering but with a good manifest from before."""
        return self.manifest is not None and self.registration is not None and self.state in ("ok", "down")

    @property
    def waiting(self) -> bool:
        """Registered, but it has never answered since the console (or its file) came: no menu entry, no pages yet."""
        return self.manifest is None and self.state in ("starting", "down")

    @property
    def name(self) -> str:
        """Its name from the manifest, else what a refused tool calls itself, else its id."""
        return (self.manifest or self.said).get("name") or self.id

    @property
    def program(self) -> str:
        """Its name in a sentence about the program itself (catalog.program)."""
        return program(self.id, self.name)

    def summary(self) -> dict[str, Any]:
        """Its row on Operate > Services: the state, the reasons, and what to do when it is made for another console."""
        line, step = FITS[self.fit] if self.fit else (None, None)
        return {"id": self.id, "name": self.name, "state": self.state, "reasons": self.reasons,
                "fit": {"which": self.fit, "line": line, "next": step} if self.fit else None,
                "version": (self.manifest or self.said).get("version"),
                "address": (self.registration or {}).get("base_url"),
                "tabs": len((self.manifest or {}).get("tabs", [])),
                "checked_at": utc(self.checked_at) if self.checked_at else None}


FetchManifest = Callable[[dict[str, Any]], Any]


class Registry:
    """The registered plug-ins, read from the folder; rescanned when older than RESCAN_SECONDS or a file changed."""

    def __init__(self, folder: Path | None, fetch_manifest: FetchManifest, clock: Callable[[], float] = time.time,
                 kept: Path | None = None) -> None:
        self.folder = folder
        # A folder of the console's own for each tool's last good manifest (None: none is kept).
        self.kept = kept
        self._kept_text: dict[str, str] = {}  # what was last written for each tool, so the same is not written again
        self.fetch_manifest = fetch_manifest
        self.clock = clock
        self._plugins: dict[str, Plugin] = {}
        self._stamp: tuple[Any, ...] | None = None
        self._scanned = 0.0
        self._lock = threading.RLock()
        self._scan_no = 0
        self._looked = 0.0  # the last background look at the tools that do not answer
        self._asking: set[str] = set()  # tools whose check is still out: never asked twice at once
        # Why the folder itself could not be read, in plain words (None when it could, or when there is none yet):
        # shown on Services, so an unreadable folder is not mistaken for "no tool is plugged in".
        self.problem: str | None = None

    def _files(self) -> list[Path]:
        """Every registration file, in id order (the file name less .json). A folder that is there but cannot be listed is said, not taken for an
        empty one."""
        self.problem = None
        if self.folder is None:
            return []
        try:
            names = os.listdir(self.folder)
        except FileNotFoundError:
            return []  # not made yet: the first install makes it
        except NotADirectoryError:
            self.problem = f"{self.folder} is not a folder"
            return []
        except OSError:
            self.problem = f"the plug-ins folder {self.folder} cannot be read"
            return []
        # By id, not by file name: "reef-log.json" sorts before "reef.json" ("-" comes before "."), and the menu, the shared
        # lists and Home's lead go by "the first tool by id" (contract section 3).
        return sorted((p for p in (self.folder / n for n in names if n.endswith(".json") and not n.startswith("."))
                       if p.is_file()), key=lambda p: p.stem)

    def _stamp_now(self, files: list[Path]) -> tuple[Any, ...]:
        out = []
        for p in files:
            try:
                st = p.stat()
                out.append((p.name, st.st_mtime_ns, st.st_size))
            except OSError:
                # Gone between the listing and this look (a tool being unplugged). Left out, so the stamp differs
                # from the last one and the scan that follows says what is there now.
                continue
        return tuple(out)

    def stamp(self) -> tuple[Any, ...]:
        """What the folder's files are now: another answer when a tool was plugged in or out. Asks no tool."""
        with self._lock:
            return self._stamp_now(self._files())

    def plugins(self, force: bool = False) -> list[Plugin]:
        """Every registered tool, in id order. Reads the folder and asks the tools again when that is due; force: now, and waits for every answer."""
        with self._lock:
            files = self._files()
            stamp = self._stamp_now(files)
            new = force or stamp != self._stamp
            if new or self.clock() - self._scanned >= RESCAN_SECONDS:
                self._scan(files, None if force else RESCAN_WAIT)
                self._stamp = stamp
                self._scanned = self._looked = self.clock()
            elif self.clock() - self._looked >= RECHECK_SECONDS:
                self._look_again(files)
                self._looked = self.clock()
            return list(self._plugins.values())

    def get(self, pid: str) -> Plugin | None:
        """The tool plugged in under this id, or None."""
        return next((p for p in self.plugins() if p.id == pid), None)

    def _scan(self, files: list[Path], patience: float | None = None) -> None:
        """Every file at once, so one slow or hanging tool does not hold the others' checks and every request that waits on the scan.
        patience: seconds to wait; a check that takes longer ends on its own, and meanwhile a tool already known keeps its
        last state and a new one is "starting" (None: wait for all)."""
        self._scan_no += 1
        self._asking = set()  # answers still out belong to the scan before: _came_in drops them
        self._tidy_kept(files)
        if not files:
            self._plugins = {}
            return
        # Past MAX_PLUGINS (by id) a file is refused, never read, and said so.
        over = [Plugin(_name(p.stem), _name(p.name), "refused", [f"more than {MAX_PLUGINS} tools are registered: this one is left "
                                                   "out (remove a registration file you no longer use)"],
                       checked_at=self.clock()) for p in files[MAX_PLUGINS:]]
        pool = ThreadPoolExecutor(max_workers=min(len(files), MAX_PLUGINS), thread_name_prefix="plugin-scan")
        checks = [(_name(p.stem), pool.submit(self._guarded, p)) for p in files[:MAX_PLUGINS]]
        pool.shutdown(wait=False)  # takes no more work; what runs ends by the call's own time-out
        wait([f for _, f in checks], timeout=patience)
        known, late = self._plugins, []
        found = []
        for pid, check in checks:
            if check.done():
                found.append(check.result())
            else:
                found.append(self._meanwhile(pid, known.get(pid)))
                late.append((pid, check))
        self._plugins = {}
        for p in found + over:
            # Two files whose names read the same once shown (letters that cannot be seen): both are listed.
            first, n = p.id, 2
            while p.id in self._plugins:
                p.id, n = f"{first} ({n})", n + 1
            self._plugins[p.id] = p
        for pid, check in late:
            self._hear(pid, check)

    def _meanwhile(self, pid: str, before: Plugin | None) -> Plugin:
        """What a tool counts as while its check is still out: its last state, or "starting" when it is new or its file
        now says something else (an old manifest is never used with a new address)."""
        path = self.folder / f"{pid}.json"
        doc, why = read_registration(path)
        reg = check_registration(doc, pid)[0] if why is None else None
        if before is not None and before.registration == reg:
            return before
        return Plugin(pid, _name(path.name), "starting", [STARTING], reg, None, 0.0)

    def _look_again(self, files: list[Path]) -> None:
        """Ask the tools that do not answer again, waiting for none of them."""
        ask = [(pid, p) for p in files[:MAX_PLUGINS] if (pid := _name(p.stem)) not in self._asking
               and (known := self._plugins.get(pid)) is not None and known.state in ("down", "starting")]
        if not ask:
            return
        pool = ThreadPoolExecutor(max_workers=len(ask), thread_name_prefix="plugin-look")
        checks = [(pid, pool.submit(self._guarded, p)) for pid, p in ask]
        pool.shutdown(wait=False)
        for pid, check in checks:
            self._hear(pid, check)

    def _hear(self, pid: str, check: Future[Plugin]) -> None:
        self._asking.add(pid)
        check.add_done_callback(lambda f, no=self._scan_no: self._came_in(pid, f, no))

    def _came_in(self, pid: str, check: Future[Plugin], no: int) -> None:
        """A check that outlasted the wait: its answer counts unless a newer scan has started or the tool is gone."""
        with self._lock:
            if no != self._scan_no:
                return
            self._asking.discard(pid)
            if pid in self._plugins:
                self._plugins[pid] = check.result()

    def _guarded(self, path: Path) -> Plugin:
        """One file's check; whatever goes wrong in it stays with that file: one bad file must not stop the scan, and with it every page."""
        try:
            return self._one(path)
        except Exception as e:  # noqa: BLE001
            return Plugin(_name(path.stem), _name(path.name), "refused", [f"the registration could not be checked ({type(e).__name__})"],
                          checked_at=self.clock())

    def _one(self, path: Path) -> Plugin:
        file_id, fname = _name(path.stem), _name(path.name)
        doc, why = read_registration(path)
        if why is not None:
            return Plugin(file_id, fname, "refused", [why], checked_at=self.clock())
        reg, problems = check_registration(doc, file_id)
        if reg is None:
            return Plugin(file_id, fname, "refused", problems, checked_at=self.clock())
        before = self._plugins.get(file_id)
        try:
            raw = self.fetch_manifest(reg)
        except Exception as e:  # noqa: BLE001  (any failure to reach it: shown in plain words)
            keep = before.manifest if before is not None and before.registration == reg else None
            # Not seen since the console started: its last good manifest from before the restart, when one was kept for
            # this very registration. A tool refused since then has none (see below), so it is not brought back.
            if keep is None and (before is None or before.state == "starting"):
                keep = self._read_kept(file_id, reg)
            return Plugin(file_id, fname, "down", [f"did not answer at {reg['base_url']} ({_why(e)})"],
                          reg, keep, self.clock())
        manifest, problems = check_manifest(raw, file_id)
        if manifest is None:
            fit = contract_fit(raw)
            said = {"name": _text(raw.get("name")), "version": _text(raw.get("version"), 30)} if fit else {}
            self._forget_kept(file_id)  # it answered, and what it says now breaks a rule: the old one is not kept
            return Plugin(file_id, fname, "refused", problems, reg, None, self.clock(), fit, said)
        # Its token file is checked with the manifest: every page of a tool whose token cannot
        # be used fails. It stays plugged in (the token is read afresh for every call, so a fix counts at once); the reason says why its
        # pages fail meanwhile.
        notes = []
        if reg["token_file"]:
            from .client import PluginError, read_token
            try:
                read_token(reg["token_file"])
            except PluginError as e:
                notes.append(f"{e.plain}: its pages cannot be opened until that is fixed")
        self._keep(file_id, reg, raw)
        return Plugin(file_id, fname, "ok", notes + manifest.get("newer", []) + manifest.get("left_out", []), reg, manifest, self.clock(),
                      "partly" if manifest.get("newer") else None)

    # ---- the last good manifests, kept for the next start. None of it may stop a check: a folder that cannot be
    # written or a damaged file only means the tool has no menu entry after a restart until it answers, as before.

    def _kept_file(self, pid: str) -> Path | None:
        return self.kept / f"{pid}.json" if self.kept is not None and ID.fullmatch(pid) else None

    def _keep(self, pid: str, reg: dict[str, Any], raw: Any) -> None:
        """The manifest as the tool gave it, with the registration it was read through; checked again when read."""
        path = self._kept_file(pid)
        if path is None:
            return
        try:
            text = json.dumps({"registration": reg, "manifest": raw}, sort_keys=True)
            if self._kept_text.get(pid) == text or len(text) > MAX_KEPT:
                return
            self._kept_text[pid] = text  # also when the write fails: tried again when the manifest changes, not every look
            try:
                if path.read_text(encoding="utf-8") == text:
                    return
            except (OSError, ValueError):
                pass
            path.parent.mkdir(parents=True, exist_ok=True)
            write_bytes(path, text.encode(), flush=False)
        except (OSError, TypeError, ValueError) as e:
            log.warning("the last good manifest of %s was not kept in %s (%s); after a restart it has no menu entry until "
                        "it answers", pid, self.kept, e.__class__.__name__)

    def _read_kept(self, pid: str, reg: dict[str, Any]) -> dict[str, Any] | None:
        """The kept manifest, when it was read through this same registration (never an old manifest with a new
        address or token) and still passes this console's rules (the console may be a newer one than wrote it)."""
        path = self._kept_file(pid)
        if path is None:
            return None
        doc = read_small(path, MAX_KEPT, loads)
        if not isinstance(doc, dict) or doc.get("registration") != reg:
            return None
        try:
            return check_manifest(doc.get("manifest"), pid)[0]
        except Exception:  # noqa: BLE001  (a kept file is checked like a tool's answer, and trusted no more)
            return None

    def _forget_kept(self, pid: str) -> None:
        path = self._kept_file(pid)
        self._kept_text.pop(pid, None)
        if path is not None:
            try:
                path.unlink()
            except OSError:
                pass

    def _tidy_kept(self, files: list[Path]) -> None:
        """An unplugged tool's kept manifest goes with its file. Only when the tools' folder is there and could be read:
        a folder missing for a moment (a disk not there yet at start) must not empty the kept ones."""
        if self.kept is None or self.folder is None or self.problem is not None or not self.folder.is_dir():
            return
        here = {p.stem for p in files}
        try:
            names = os.listdir(self.kept)
        except OSError:
            return
        for n in names:
            if n.endswith(".json") and not n.startswith(".") and n[:-5] not in here:
                self._forget_kept(n[:-5]) if ID.fullmatch(n[:-5]) else None


def read_registration(path: Path) -> tuple[Any, str | None]:
    """A registration file's JSON, or why it cannot be used. At most MAX_REGISTRATION bytes are read; a UTF-8
    BOM is allowed (some editors write one); NaN, Infinity and nesting too deep for Python are not JSON. (json_depth.read_small does not say why.)"""
    try:
        with open(path, "rb") as f:
            raw = f.read(MAX_REGISTRATION + 1)
    except OSError:
        return None, "the registration file cannot be read"
    if len(raw) > MAX_REGISTRATION:
        return None, f"the registration file is too large (at most {MAX_REGISTRATION // 1024} KB)"
    if not raw.strip():
        # Caught as it is being written, or left so: said as such, so nobody looks for a wrong shape.
        return None, "the registration file is empty (it may still be being written)"
    try:
        return loads(raw.decode("utf-8-sig")), None
    except (UnicodeDecodeError, ValueError):
        return None, "the registration file is not valid JSON"


def _name(text: str) -> str:
    """A file name as it can be shown: bytes that are not UTF-8 (Python keeps them as half letters) become the
    replacement sign (the browser can't be sent them), and so do letters that cannot be seen or turn the text."""
    return file_words(text)


def _why(e: Exception) -> str:
    msg = getattr(e, "plain", None)
    return msg if isinstance(msg, str) else type(e).__name__
