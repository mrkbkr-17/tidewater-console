"""A tool's own page and its setup in seven steps (docs/console-plugins.md, "The tool's page and its setup in seven steps").

A tool whose manifest says `setup_page: true` sends its words (GET /v1/setup/page) and answers four calls: file, parse, test
and save. The console draws the steps and keeps the person's place, for each tool apart, in `tool-page.json` in the state
folder (owner-only, written aside and renamed). So one tool left half-way holds up no other.

    1 what Tidewater does   2 what it may do   3 which account   4 region   5 on AWS   6 check the account   7 connected

A step opens only when the ones before it are answered (`reached`). Another region or level drops what AWS made for the first
one: a new return key, so an earlier file's link no longer leads back. The value AWS sends back is kept until step 7 and
never shown or logged. All twelve digits of its account are compared, as for Amazon S3 (connect_step.py, account_check.py). When the
account number was entered in the first setup, nothing is asked, and another account is refused before its value is kept. With none
entered, AWS's link shows its account and only the person's yes to it lets the console test; a pasted value needs the number typed
beside it, and one that does not match is not kept and its account not shown. "No, use another account" (`other`) drops the value and
the return key. A test with no "no" is followed at once by save. Changing what a tool may do runs steps 2, 5, 6 and 7 in the same
way; until save, nothing changes for the tool.

A level may ask for a few answers with it, such as folders (level_asks.py). They are kept with the place and go to the tool with `file` and
`part`; other answers are another file, so they make a new return key too. An answer the tool refuses leads back to step 2, where it is said
at its field.

EC2 and Redshift in the first setup: what it may do and the region are picked on the tool's own short pages, and `first` hands both over at
step 5. From there it is the same file, link, check and save; the link then leads back into the first setup, until AWS is opened from the tool's own page.
"""

from __future__ import annotations

import hmac
import json
import logging
import re
import secrets
import threading
import time
from pathlib import Path
from typing import Any, Callable

from ..aws_link import create_stack, stack_list
from ..firstrun.account_number import NumberRefused, tidy
from ..json_depth import read_small
from ..plugins.client import PluginError
from ..plugins.text import plain_text
from . import level_asks, make_tick
from .account_check import AccountCheck, CannotTell, OtherAccount, same
from .connect import ACCOUNT, MAX_FILE, REGION, STACK_NAME, TEST_SECONDS, UNREADABLE
from .connect_step import ACCESS_KEY, FILE_USED, LOOKS_LIKE_A_KEY, NOT_SEEN, NOTHING_PASTED, TWELVE, standard
from .progress import MAX_BYTES, save

log = logging.getLogger("tidewater_console.tool_steps")
FILE = "tool-page.json"
ROUTE = "/v1/setup/page"
PAGE_SECONDS = 2.0
LEVEL = re.compile(r"[a-z][a-z0-9-]{0,39}")
FILE_NAME = re.compile(r"tidewater-[a-z0-9-]{1,60}\.(?:json|yaml)")
VALUE = re.compile(r"[\x21-\x7e]{1,600}")
LAST = re.compile(r"/v1/pages/[a-z0-9-]{1,60}(?:/[a-z0-9-]{1,60}){0,3}")   # the tool's own last step, opened right after it is connected
RULES_MAX = 60_000
TITLE_MAX, TEXT_MAX = 120, 400
STEPS = 7
PATHS = ("have", "none")
NOT_YET = "Finish the step before this one first."
REGION_NEEDED = "Pick a region."
NOT_THE_VALUE = "That isn’t the value from AWS. Copy it again from the Outputs tab."
OTHER_ACCOUNT = "That is another AWS account than the one this tool is connected to. Choose the stack this tool already has."
NOT_ON = "This tool is not turned on."
IS_ON = "This tool is already on."
NOT_OFFERED = "{name} can’t be set up from this console yet. Nothing was turned on."
ACTIONS = ("start", "again", "first", "change", "leave", "go", "read", "level", "account", "region", "open", "returned", "other", "connect")

START: dict[str, Any] = {
    "begun": False, "first": False, "change": False, "step": 1, "read": False, "level": "", "make": False, "path": "", "region": "", "return_key": "",
    "got": False, "value": "", "account": "", "stack": "", "value_region": "", "value_level": "", "matched": False, "pasted": False,
    "checks": [], "tries": [], "done": False,
    "answers": {}, "problems": {}}   # to what the level asks for, and the tool's no to them, both by key
NO_VALUE = {"value": "", "account": "", "stack": "", "value_region": "", "value_level": "", "matched": False, "pasted": False,
            "checks": [], "tries": [], "done": False}
NO_FILE = {"return_key": "", "got": False}


class Refused(Exception):
    """A press that is not carried out: the HTTP status, plain words, and the fields they belong to."""

    def __init__(self, status: int, plain: str, fields: dict[str, str] | None = None) -> None:
        super().__init__(plain)
        self.status, self.plain, self.fields = status, plain, fields or {}
        self.problems: dict[str, str] = {}   # a tool's own, by its keys: never handed to a page unread


# ------------------------------------------------------------------ what a tool sends


def _lines(raw: Any, least: int, most: int) -> list[dict[str, str]] | None:
    if not isinstance(raw, list) or not least <= len(raw) <= most:
        return None
    out = []
    for r in raw:
        title = plain_text(r.get("title"), TITLE_MAX) if isinstance(r, dict) else None
        # Some lines say it all in their title ("Train a model or make an agent"): the tool sends "" then. A text left out is a mistake.
        text = ("" if r.get("text") == "" else plain_text(r.get("text"), TEXT_MAX)) if isinstance(r, dict) else None
        if not title or text is None:
            return None
        out.append({"title": title, "text": text})
    return out


def _named(raw: Any, most: int) -> list[dict[str, str]] | None:
    """A list of a bold name and one line, which may be missing: [{name, text}]. None: it breaks a rule."""
    if not isinstance(raw, list) or not 1 <= len(raw) <= most:
        return None
    out = []
    for r in raw:
        name = plain_text(r.get("name"), TITLE_MAX) if isinstance(r, dict) else None
        text = plain_text(r["text"], TEXT_MAX) if name and r.get("text") else ""
        if not name or text is None:
            return None
        out.append({"name": name, "text": text})
    return out


def _lists(raw: dict[str, Any]) -> dict[str, Any] | None:
    """A level's list, with the sentence above and under it; {} for an older tool, which has none. None: it breaks a rule."""
    if "list" not in raw:
        return {}
    out: dict[str, Any] = {"list": _named(raw["list"], 12), **{k: plain_text(raw[k], TEXT_MAX) for k in ("lead", "end") if k in raw}}
    return out if all(out.values()) else None


def _exact(raw: Any, limit: int) -> str:
    """Text shown as it is, in a folded box: its lines are kept, other control characters are not."""
    if not isinstance(raw, str):
        return ""
    return "".join(c for c in raw[:limit] if c in "\n\t" or (ord(c) >= 32 and ord(c) != 127)).strip()


# A level is called View, Operate or Manage in every tool. Amazon S3 with one level still sends the older name.
LEVEL_NAMES = {"Manage your buckets": "Manage"}


def clean_page(raw: Any) -> dict[str, Any] | None:
    """GET /v1/setup/page -> what the console draws, or None when a part it needs is missing or breaks a rule."""
    if not isinstance(raw, dict) or not isinstance(raw.get("on"), bool):
        return None
    name, things = plain_text(raw.get("name"), 40), plain_text(raw.get("things"), 30)
    shows = plain_text(raw.get("shows"), TEXT_MAX)
    does = raw.get("does") if isinstance(raw.get("does"), dict) else {}
    can, cannot = _lines(does.get("can"), 1, 8), _lines(does.get("cannot"), 1, 8)
    monthly, undo = plain_text(does.get("monthly"), TITLE_MAX), plain_text(does.get("undo"), TEXT_MAX)
    made = []
    for m in does.get("made") if isinstance(does.get("made"), list) else []:
        what, cost = (plain_text(m.get(k), TITLE_MAX) for k in ("what", "cost")) if isinstance(m, dict) else (None, None)
        if not what or not cost:
            return None
        made.append({"what": what, "cost": cost, "name": plain_text(m.get("name"), TITLE_MAX) or ""})
    levels: list[dict[str, Any]] = []
    for v in raw.get("levels") if isinstance(raw.get("levels"), list) else []:
        if not isinstance(v, dict) or not isinstance(v.get("value"), str) or not LEVEL.fullmatch(v["value"]):
            return None
        words = {k: plain_text(v.get(k), TITLE_MAX if k == "title" else TEXT_MAX) for k in ("title", "text", "allows")}
        words["title"] = LEVEL_NAMES.get(words["title"] or "", words["title"])
        if not all(words.values()) or any(x["value"] == v["value"] for x in levels):
            return None
        more = _lists(v)
        asks = level_asks.clean_asks(v.get("asks"))
        if more is None or asks is None:
            return None
        levels.append({"value": v["value"], **words, "suggested": v.get("suggested") is True, **more, **({"asks": asks} if asks else {}), **({"cost": cost} if (cost := plain_text(v.get("cost"), TEXT_MAX)) else {})})
    never = _named(raw["never"], 8) if "never" in raw else []
    aws = raw.get("aws", [])
    aws = [plain_text(x, TEXT_MAX) for x in aws] if isinstance(aws, list) and len(aws) <= 6 else [None]
    if never is None or not all(aws):
        return None
    stack, file = raw.get("stack"), raw.get("file")
    if not (name and things and shows and can and cannot and monthly and undo and 1 <= len(made) <= 8 and 1 <= len(levels) <= 6
            and sum(x["suggested"] for x in levels) <= 1 and isinstance(stack, str) and re.fullmatch(STACK_NAME, stack)
            and isinstance(file, str) and FILE_NAME.fullmatch(file)):
        return None
    region = raw.get("region") if isinstance(raw.get("region"), dict) else {}
    out: dict[str, Any] = {
        "on": raw["on"], "name": name, "things": things, "shows": shows, "levels": levels, "stack": stack, "file": file,
        "does": {"can": can, "cannot": cannot, "made": made, "monthly": monthly, "undo": undo, "rules": _exact(does.get("rules"), RULES_MAX)},
        "region": {k: plain_text(region.get(k), TEXT_MAX) or "" for k in ("question", "lead")},
        **({"never": never} if never else {}), **({"aws": aws} if aws else {}), **({"makes": True} if raw.get("makes") is True else {})}
    if raw["on"]:
        out["level"] = raw["level"] if any(x["value"] == raw.get("level") for x in levels) else ""
        out["account"] = raw["account"] if isinstance(raw.get("account"), str) and ACCOUNT.fullmatch(raw["account"]) else ""
        out["region_now"] = raw["region_now"] if isinstance(raw.get("region_now"), str) and REGION.fullmatch(raw["region_now"]) else ""
        out["make"] = raw.get("make") is True   # make_tick.py: the connected stack has it
        if asks := level_asks.of_level(out, out["level"]):
            out["answers_now"] = level_asks.rough(asks, raw.get("answers_now"))
        last = raw.get("last") if isinstance(raw.get("last"), dict) else {}
        if isinstance(last.get("open"), str) and LAST.fullmatch(last["open"]):
            out["last"] = last["open"]
    return out


class Tool:
    """The five calls, asked of the tool's own service for the person whose request it is."""

    def __init__(self, caller: Any, registration: dict[str, Any], person: dict[str, Any], name: str, compares: bool = False,
                 called: Callable[[str], str] = str, held: Callable[[], str] = lambda: "", own_stack: Callable[[], str] = lambda: "",
                 offered: Callable[[list[dict[str, Any]], str], list[dict[str, Any]]] = lambda levels, now: levels) -> None:
        """compares: the tool looks itself at the account number entered in the first setup (EC2, Redshift), so it is sent along.
        called: its own name -> the one a person sees (catalog.called). held: the account another tool is connected in, "" when this is
        the first. own_stack: the name AWS sent back for this tool's stack. offered: its levels and the one it has now -> those that
        may be set up (catalog.offered_levels)."""
        self.offered = offered
        self.called, self.held, self.own_stack = called, held, own_stack
        self.caller, self.registration, self.person, self.name, self.compares = caller, registration, person, name, compares

    def _entered(self, entered: str | None) -> dict[str, str]:
        return {"account": entered} if self.compares and entered else {}

    def _ask(self, method: str, path: str, body: Any = None, timeout: float | None = None) -> Any:
        try:
            return self.caller.call(self.registration, method, path, self.person, body, timeout=timeout)
        except PluginError as e:
            raise self._no(e) from None

    def _no(self, e: PluginError) -> Refused:
        own = 400 <= e.status < 500 and e.details is None   # its own sentence, not the console's words for a code
        no = Refused(e.status if own else 502, e.plain if own else f"{self.name}: {e.plain}")
        no.problems = e.problems if e.status == 422 else {}
        return no

    def unreadable(self) -> Refused:
        """The refusal for an answer that is not as agreed."""
        return Refused(502, f"{self.name}: {UNREADABLE}")

    def page(self) -> dict[str, Any]:
        """The tool's page, checked (clean_page), with the name a person sees and only the levels that may be set up."""
        page = clean_page(self._ask("GET", ROUTE, timeout=PAGE_SECONDS))
        if page is None:
            raise Refused(502, f"{self.name} sent its setup in a way this console cannot read. Update the console or the tool. Nothing was turned on.")
        name, levels = self.called(page["name"]), self.offered(page["levels"], page.get("level", ""))
        if not levels:
            raise Refused(409, NOT_OFFERED.format(name=name))
        return {**page, "name": name, "levels": levels}

    def file(self, body: dict[str, Any]) -> tuple[str, Any]:
        """(the setup file, what the answer has as `budget_file`: Ledger's budget, when it needs a file of its own)."""
        doc = self._ask("POST", ROUTE + "/file", body)
        text = doc.get("text") if isinstance(doc, dict) else None
        if not isinstance(text, str) or not text or len(text) > MAX_FILE:
            raise self.unreadable()
        return text, doc.get("budget_file")

    def parse(self, value: str) -> dict[str, str]:
        """What the value from AWS says: its account, region, stack and level ("" when the tool names none)."""
        doc = self._ask("POST", ROUTE + "/parse", {"value": value})
        if not isinstance(doc, dict):
            raise self.unreadable()
        account, region, stack, level = (doc.get(k) for k in ("account", "region", "stack", "level"))
        if not (isinstance(account, str) and ACCOUNT.fullmatch(account) and isinstance(region, str) and REGION.fullmatch(region)
                and isinstance(stack, str) and re.fullmatch(STACK_NAME, stack)):
            raise self.unreadable()
        return {"account": account, "region": region, "stack": stack,
                "level": level if isinstance(level, str) and LEVEL.fullmatch(level) else ""}

    def test(self, value: str, level: str, entered: str | None = None) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
        """(the checks, the tool's list of things to try next). This reaches AWS. entered: the account number for a tool that compares it itself."""
        doc = self._ask("POST", ROUTE + "/test", {"value": value, "level": level, **self._entered(entered)}, TEST_SECONDS)
        raw = doc.get("checks") if isinstance(doc, dict) else None
        if not isinstance(raw, list) or not 1 <= len(raw) <= 6:
            raise self.unreadable()
        checks = []
        for c in raw:
            title, text = (plain_text(c.get(k), n) for k, n in (("title", TITLE_MAX), ("sentence", TEXT_MAX))) \
                if isinstance(c, dict) else (None, None)
            if not title or not text or not (c.get("ok") is None or isinstance(c.get("ok"), bool)):
                raise self.unreadable()
            checks.append({"ok": c.get("ok"), "title": title, "text": text, "exact": _exact(c.get("exact"), 2000)})
        if all(c["ok"] is None for c in checks):   # nothing was tried: that proves no connection
            raise self.unreadable()
        return checks, _lines(doc.get("try"), 1, 4) or []

    def save(self, value: str, level: str, entered: str | None = None) -> None:
        """The tool keeps the connection. Without its clear yes it counts as failed."""
        doc = self._ask("POST", ROUTE + "/save", {"value": value, "level": level, **self._entered(entered)})
        if not isinstance(doc, dict) or doc.get("saved") is not True:
            raise self.unreadable()


# ------------------------------------------------------------------ the steps


def reached(s: dict[str, Any], step: int) -> bool:
    """Whether the answers so far open this step."""
    if s["done"]:   # connected: nothing before it can be answered again
        return step == 7
    if s["change"]:
        return {2: True, 5: bool(s["level"]), 6: bool(s["value"]), 7: bool(s["checks"])}.get(step, False)
    return {1: True, 2: s["read"], 3: s["read"] and bool(s["level"]), 4: s["read"] and bool(s["level"] and s["path"]),
            5: bool(s["read"] and s["level"] and s["path"] and s["region"]), 6: bool(s["value"]), 7: bool(s["checks"])}.get(step, False)


def aws_page(region: str, stack: str, change: bool) -> str:
    """AWS's own page: a new stack from an uploaded file, or the list with the stack the tool already has."""
    return stack_list(region, stack) if change else create_stack(region, stack)


def shown(s: dict[str, Any]) -> dict[str, Any]:
    """The state as the pages get it: never the value or the return key. A pasted value could be anybody's: its account number
    is not given to the browser before it matched."""
    out = {k: s[k] for k in ("begun", "first", "change", "step", "level", "make", "path", "region", "got", "tries", "done")}
    out["checks"] = s["checks"] or None
    out["back"] = bool(s["value"])
    out.update({k: s[k] for k in ("answers", "problems") if s[k]})
    if s["matched"] or (s["value"] and not s["pasted"]):
        out.update(account=s["account"], stack=s["stack"], level=s["value_level"] or s["level"])
    return out


class ToolPages:
    """Where each tool's setup stands (tool-page.json), and every press of its pages."""

    def __init__(self, folder: Path, check: AccountCheck | None = None) -> None:
        self.path = Path(folder).expanduser() / FILE
        self.check = check or AccountCheck()
        self.lock = threading.RLock()
        self.locks: dict[str, threading.RLock] = {}
        self.finished: dict[str, float] = {}   # when a tool was connected or changed here (monotonic)

    def _lock(self, tool: str) -> threading.RLock:
        """One tool's test may take 30 seconds: only that tool's own steps wait for it."""
        with self.lock:
            return self.locks.setdefault(tool, threading.RLock())

    def _all(self) -> dict[str, Any]:
        doc = read_small(self.path, MAX_BYTES)
        return doc if isinstance(doc, dict) else {}

    def state(self, tool: str) -> dict[str, Any]:
        """The kept state, each part of the right type; an odd part is as at the start."""
        with self.lock:
            kept = self._all().get(tool)
        kept = kept if isinstance(kept, dict) else {}
        s = {k: kept[k] if type(kept.get(k)) is type(v) else (type(v)(v) if isinstance(v, (list, dict)) else v) for k, v in START.items()}
        if s["value"] and "pasted" not in kept:   # kept by a version that did not say: as if pasted, so its account is not shown
            s["pasted"] = True
        if not reached(s, s["step"]):
            s["step"] = max((n for n in range(1, STEPS + 1) if reached(s, n)), default=1)
        return s

    def _keep(self, tool: str, s: dict[str, Any] | None) -> None:
        with self.lock:
            doc = self._all()
            if s is None:
                if tool not in doc:
                    return
                doc.pop(tool)
            else:
                doc[tool] = s
            save(self.path, json.dumps(doc), "where setup stands")

    def start_again(self, tool: str) -> None:
        """Nothing of a setup that was under way is kept: its file's link no longer leads here."""
        with self._lock(tool):
            self._keep(tool, None)
            self.check.clear(tool)

    def look(self, tool: str, on: bool, asked: float | None = None) -> dict[str, Any]:
        """The state beside what the tool says of itself. Turned on some other way, or disconnected since: what was kept
        for it is over. asked: when the tool was asked (monotonic); an answer from before it was connected here says nothing."""
        with self._lock(tool):
            s = self.state(tool)
            if asked is not None and asked < self.finished.get(tool, 0.0):
                return s
            if s["begun"] and ((on and not s["change"] and not s["done"]) or (not on and (s["change"] or s["done"]))):
                self._keep(tool, None)
                return self.state(tool)
            return s

    def setup_file(self, tool: str, address: str, ask: Tool, budget: Callable[[str], dict[str, Any] | None] = lambda level: None,
                   own: Callable[[Any], None] = lambda raw: None) -> tuple[str, str]:
        """(the file's name, the file). budget: the amount and the addresses that go along, for the level picked. A change of a tool that has
        budget warnings sends none: the tool takes what AWS has now. own: told the budget's own file, or None."""
        with self._lock(tool):
            page = ask.page()
            s = self._ready(tool, page)
            s["return_key"] = s["return_key"] or secrets.token_urlsafe(24)
            text, apart = self._made(tool, s, page, ask.file, {**self._answers(s, page, budget), "address": address, "return_key": s["return_key"]})
            if s["make"] and not make_tick.held(text):
                raise Refused(409, make_tick.TOO_OLD.format(name=page["name"]))
            own(apart)
            s.update(got=True, problems={})
            self._keep(tool, s)
            return page["file"], text

    def _ready(self, tool: str, page: dict[str, Any]) -> dict[str, Any]:
        """The state of a setup whose file can be made now. The level and its answers are looked at again: the tool may offer or ask for
        something else since they were given."""
        s = self.look(tool, page["on"])
        if not s["begun"] or not reached(s, 5) or not any(x["value"] == s["level"] for x in page["levels"]):
            raise Refused(409, NOT_YET)
        s["answers"], wrong = level_asks.answered(level_asks.of_level(page, s["level"]), s["answers"])
        if wrong:
            raise self._asked_again(tool, s, wrong)
        return s

    def _made(self, tool: str, s: dict[str, Any], page: dict[str, Any], make: Callable[[dict[str, Any]], Any], body: dict[str, Any]) -> Any:
        """What the tool makes of the answers. Its no to one of them leads back to where it was given."""
        try:
            return make(body)
        except Refused as e:
            wrong = level_asks.said_by_tool(level_asks.of_level(page, s["level"]), e.problems)
            if not wrong:
                raise
            raise self._asked_again(tool, s, wrong) from None

    def _asked_again(self, tool: str, s: dict[str, Any], wrong: dict[str, str]) -> Refused:
        """Back to step 2 with what is wrong at its field. The answers stay; a file made with them before leads nowhere."""
        s.update(NO_VALUE, **NO_FILE)
        s.update(problems=wrong, step=2)
        self._keep(tool, s)
        return Refused(422, level_asks.LOOK_AGAIN, level_asks.fields(wrong))

    @staticmethod
    def _answers(s: dict[str, Any], page: dict[str, Any], budget: Callable[[str], dict[str, Any] | None]) -> dict[str, Any]:
        goes = budget(s["level"]) if not (s["change"] and budget(page.get("level", ""))) else None
        return {"level": s["level"], "region": s["region"], "change": s["change"], **({"make": s["make"]} if page.get("makes") else {}),
                **({"answers": s["answers"]} if level_asks.of_level(page, s["level"]) else {}), **({"budget": goes} if goes else {})}

    def whose(self, return_key: str) -> str | None:
        """The tool whose setup file carries this return key."""
        if not return_key or len(return_key) > 200:
            return None
        with self.lock:
            tools = list(self._all())
        return next((t for t in tools if (k := self.state(t)["return_key"])
                     and hmac.compare_digest(k.encode(), return_key.encode())), None)

    def late(self, value: str) -> str | None:
        """The tool of the first setup that a link with another key names (made with other choices, or used up). Says where the browser goes, no more."""
        with self.lock:
            tools = list(self._all())
        return next((t for t in tools if value.startswith(f"tidewater-{t}:") and self.state(t)["first"]), None)

    def act(self, tool: str, action: str, values: dict[str, Any], ask: Tool, link: bool = False) -> dict[str, Any]:
        """One press. Returns what goes beside the state ({"open": AWS's page}); Refused when it cannot be done.
        link: "returned" by AWS's own link, whose return key was looked at (api.py, from_aws). Never what a browser sent."""
        with self._lock(tool):
            page = ask.page()   # inside the lock: a press sent twice finds what the first one did
            self.check.clear(tool)
            s = self.look(tool, page["on"])
            if action in ("start", "again"):
                if page["on"]:
                    raise Refused(409, IS_ON)
                if action == "again" or not s["begun"]:
                    s = {**START, "begun": True}
                self._keep(tool, s)
                return {}
            if action == "first":
                if page["on"]:
                    raise Refused(409, IS_ON)
                self._keep(tool, self._first(s, values, page))
                return {}
            if action == "change":
                if not page["on"]:
                    raise Refused(409, NOT_ON)
                if not page["region_now"]:
                    raise Refused(409, "This tool did not say where its stack is, so it cannot be changed from here.")
                self._keep(tool, {**START, "begun": True, "change": True, "step": 2, "make": page["make"], "region": page["region_now"],
                                  "answers": page.get("answers_now", {})})
                return {}
            if action == "leave":   # a change, or the last page: over. A setup half-way keeps its place
                if s["change"] or s["done"]:
                    self._keep(tool, None)
                return {}
            if not s["begun"]:
                raise Refused(409, NOT_YET)
            if s["done"] and action != "go":
                raise Refused(409, IS_ON)
            try:
                if action == "returned":
                    return self._returned(s, values, page, ask, pasted=not link) or {}
                return getattr(self, "_" + action)(s, values, page, ask) or {}
            except OtherAccount as e:   # nothing AWS sent stays; the return key does, for "Use ... instead"
                s.update(NO_VALUE, step=5)
                if e.fixed:   # nothing leads to "Use ... instead": the file used in that account no longer works
                    s.update(NO_FILE)
                self.check.refuse(tool, e)
                return {}
            except CannotTell as e:
                raise Refused(409, e.plain) from None
            finally:   # a dropped value stays dropped
                self._keep(tool, s)
                if s["done"]:
                    self.finished[tool] = time.monotonic()

    def _entered(self, s: dict[str, Any], page: dict[str, Any], at: dict[str, str], pasted: bool, held: str) -> bool:
        """account_check's answer. held: the account of the tool connected before this one, which wins over a number entered. A change of a tool that is on stays in the account it has, so no other one is refused for it."""
        if s["change"] and page["account"] and at["account"] == page["account"]:
            return self.check.known(at["account"])
        return self.check.right(at["account"], at["region"], at["stack"], pasted, held)

    def asks(self, s: dict[str, Any], page: dict[str, Any]) -> bool:
        """For the page: there is no number to compare a pasted value with, so one is typed beside it. Never raises."""
        if s["change"] and page["account"]:
            return not self.check.known(page["account"])
        try:
            return self.check.entered() is None
        except CannotTell:
            return False   # nothing is connected then, whatever is typed

    def _first(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any]) -> dict[str, Any]:
        """At step 5 with the level and the region picked in the first setup. Other ones than before make a new return key, as in _level and _region."""
        level, region = values.get("level"), values.get("region")
        if not any(x["value"] == level for x in page["levels"]):
            raise Refused(422, "Pick one.", {"level": "Pick one."})
        if not standard(region):
            raise Refused(422, REGION_NEEDED, {"region": REGION_NEEDED})
        make = page.get("makes") is True and values.get("make") is True
        answers = self._answered(page, str(level), values.get("answers"))
        same = s["first"] and (s["level"], s["region"], s["make"], s["answers"]) == (level, region, make, answers)
        return {**(s if same else START), **NO_VALUE, "begun": True, "first": True, "read": True, "path": "have",
                "level": level, "region": region, "make": make, "answers": answers, "step": 5}

    @staticmethod
    def _answered(page: dict[str, Any], level: str, raw: Any) -> dict[str, Any]:
        answers, wrong = level_asks.answered(level_asks.of_level(page, level), raw)
        if wrong:
            raise Refused(422, level_asks.LOOK_AGAIN, level_asks.fields(wrong))
        return answers

    def _go(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool) -> None:
        step = values.get("step")
        if type(step) is not int or not 1 <= step <= STEPS:
            raise Refused(422, "There is no such step.")
        if not reached(s, step):
            raise Refused(409, NOT_YET)
        s["step"] = step

    def _read(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool) -> None:
        if s["change"]:
            raise Refused(409, NOT_YET)
        s.update(read=True, step=2)

    def _level(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool) -> None:
        if not reached(s, 2):
            raise Refused(409, NOT_YET)
        level = values.get("level")
        if not any(x["value"] == level for x in page["levels"]):
            raise Refused(422, "Pick one.", {"level": "Pick one."})
        make = page.get("makes") is True and (values["make"] is True if "make" in values else s["make"])
        # Not sent at all (Settings, "Change what it may do"): the ones there are count.
        answers = self._answered(page, str(level), values.get("answers", s["answers"]))
        if (level, make, answers) != (s["level"], s["make"], s["answers"]):
            s.update(NO_VALUE, **NO_FILE)
        s.update(level=level, make=make, answers=answers, problems={}, step=5 if s["change"] else 3)

    def _account(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool) -> None:
        if s["change"] or not reached(s, 3):
            raise Refused(409, NOT_YET)
        if values.get("path") not in PATHS:
            raise Refused(422, "Pick one.", {"path": "Pick one."})
        s.update(path=values["path"], step=4)

    def _region(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool) -> None:
        if s["change"] or not reached(s, 4):
            raise Refused(409, NOT_YET)
        region = values.get("region")
        if not standard(region):   # the page offers the list of Connect AWS, and the one the other tools use
            raise Refused(422, REGION_NEEDED, {"region": REGION_NEEDED})
        if region != s["region"]:
            if s["value"]:   # its stack is in that region; "No, use another account" starts afresh
                raise Refused(409, FILE_USED, {"region": FILE_USED})
            s.update(NO_VALUE, **NO_FILE)
        s.update(region=region, step=5)

    def _open(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool) -> dict[str, Any]:
        if not reached(s, 5):
            raise Refused(409, NOT_YET)
        s["first"] = values.get("first") is True   # the link leads back to where AWS was opened from
        return {"open": aws_page(s["region"], (ask.own_stack() if s["change"] else "") or page["stack"], s["change"])}

    def _returned(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool, pasted: bool = True) -> None:
        if not reached(s, 5) or not s["got"]:
            raise Refused(409, NOT_YET)
        value = values.get("value")
        value = value.strip() if isinstance(value, str) else ""
        if not value:
            raise Refused(422, NOTHING_PASTED, {"value": NOTHING_PASTED})
        if ACCESS_KEY.match(value):   # never kept, sent or logged
            s.update(NO_VALUE)
            raise Refused(422, LOOKS_LIKE_A_KEY, {"value": LOOKS_LIKE_A_KEY})
        if not VALUE.fullmatch(value):
            raise Refused(422, NOT_THE_VALUE, {"value": NOT_THE_VALUE})
        try:
            at = ask.parse(value)
        except Refused as e:
            raise Refused(e.status, e.plain, {"value": e.plain} if e.status < 500 else {}) from None
        if s["change"] and page["account"] and at["account"] != page["account"]:
            raise Refused(422, OTHER_ACCOUNT, {"value": OTHER_ACCOUNT})
        held = "" if s["change"] else ask.held()
        matched = bool(held)   # or by the number typed beside it; one entered in the first setup is looked at again before the test
        if not self._entered(s, page, at, pasted, held) and pasted:   # no number to compare with, and no key that says whose value this is: it is typed beside it
            try:
                typed = tidy(values.get("account"))
            except NumberRefused:
                raise Refused(422, TWELVE, {"account": TWELVE}) from None
            if not same(typed, at["account"]):
                raise OtherAccount(at["account"], at["region"], at["stack"], typed, typed=True, pasted=True)
            matched = True
        if at["level"] and not any(x["value"] == at["level"] for x in page["levels"]):
            at["level"] = ""
        s.update(NO_VALUE, value=value, account=at["account"], stack=at["stack"], value_region=at["region"],
                 value_level=at["level"], matched=matched, pasted=pasted, step=6)

    def _other(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool) -> None:
        """"No, use another account": a new key, so the first account's stack, its setup file and its link no longer lead here."""
        if not s["value"]:
            raise Refused(409, NOT_YET)
        left = OtherAccount(s["account"], s["value_region"], s["stack"], pasted=s["pasted"] and not s["matched"])
        s.update(NO_VALUE, **NO_FILE)
        s["step"] = 5
        if not s["change"]:   # a change stays in the account the tool has: there is no other one to choose
            raise left

    def _connect(self, s: dict[str, Any], values: dict[str, Any], page: dict[str, Any], ask: Tool) -> None:
        if not s["value"]:
            raise Refused(409, NOT_YET)
        at = {"account": s["account"], "region": s["value_region"], "stack": s["stack"]}
        held = "" if s["change"] else ask.held()
        if self._entered(s, page, at, s["pasted"], held):
            s["matched"] = True   # the account entered, or the other tools': nothing is asked
        if not s["matched"]:
            if s["pasted"]:   # the number it was compared with is gone: it is pasted again, with the number beside it
                s.update(NO_VALUE, step=5)
                raise Refused(422, TWELVE, {"account": TWELVE})
            if not same(values.get("account"), s["account"]):   # the yes is to the account the page showed
                raise Refused(409, NOT_SEEN)
            s["matched"] = True
        level = s["value_level"] or s["level"]
        # The number goes along only where it counts: _entered says no for a change in the account the tool has already.
        checks, tries = ask.test(s["value"], level, (held or self.check.entered()) if self._entered(s, page, at, s["pasted"], held) else None)
        s.update(checks=checks, tries=tries, step=7)
        if any(c["ok"] is False for c in checks):
            return
        held = "" if s["change"] else ask.held()
        known = self._entered(s, page, at, s["pasted"], held)   # the number may have been changed, or another tool connected, while AWS was asked
        ask.save(s["value"], level, (held or self.check.entered()) if known else None)
        self.check.confirm(at["account"])   # the next tool in this account asks nothing
        # Saved with the tool: nothing AWS sent stays here, only what the last page shows.
        s.update(done=True, value="", return_key="")
