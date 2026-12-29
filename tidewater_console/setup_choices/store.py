"""The choices, each read from the one place that has it.

    tools              the chosen tools' file (tool_steps/picked.py, setup-tools.json); a tool that is on is always among them
    signin             the sign-in in use, or the choice kept by firstrun/choice.py; one only picked here waits in setup-tools.json
                       ("signin") and goes away the moment that choice is kept
    level, region      a tool that is on says them itself; while its own setup is under way, that setup has them (tool_page.py,
                       connect_step.py); before that they wait in setup-tools.json ("each")
    account            the tool that is on says it. Never asked, never kept
    confirmed          setup-tools.json: when, and what was shown then, with a sum of what each tool said it may do ("says")

So one file holds what is only chosen, written in one step, and it holds over a reload, a closed page and a restart.
A confirmation counts for as long as everything that is not done yet is as it was confirmed: a tool that is on, and a sign-in that is
settled, are done. Changing one here is refused; changing anything else takes the confirmation back.
"""

from __future__ import annotations

import hashlib
import json
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

from ..aws_disconnect import OverTools
from ..aws_link import ACCOUNT
from ..catalog import is_offered
from ..firstrun.identity_center import account_in
from ..firstrun.progress import SIGNIN_CHOSEN, TOOLS_CHOSEN
from ..firstrun.state import StateError
from ..ledger import LEDGER
from ..stamp import utc
from ..tool_install.api import HELPED
from ..tool_steps import level_asks
from ..tool_steps.budget import AMOUNT_NEEDED, EMAIL_NEEDED, WARNS, read_amount, read_emails
from ..tool_steps.connect_step import REGIONS, STEP as CONNECT_STEP
from ..tool_steps.ids import listed, plugged
from ..tool_steps.known import place
from ..tool_steps.picked import MOST, can_connect, stands
from ..tool_steps.progress import NOT_SAVED, ProgressError, key
from ..tool_steps.tool_page import Refused
from ..tool_steps.tool_page_api import ask_for, has_page
from . import words as W
from .kept import Kept

log = logging.getLogger("tidewater_console.setup_choices")
SIGNINS = ("admin", "aws")
KEPT = {"password": "admin", "aws": "aws"}   # the words of firstrun/choice.py
PARTS = ("level", "region")
AGREED = ("levels", "can", "cant")   # of a tool's facts: what a person agrees to
MORE = ("never", "aws")   # and what a tool may say besides; without them the sum is the one of before
Facts = Callable[[dict[str, Any]], list[dict[str, Any]]]


class No(Exception):
    """A request that changes nothing: the HTTP status, plain words, the fields they are about, and a word for the page."""

    def __init__(self, status: int, plain: str, fields: dict[str, str] | None = None, why: str = "") -> None:
        super().__init__(plain)
        self.status, self.plain, self.fields, self.why = status, plain, fields or {}, why


def text(v: Any) -> str | None:
    """The value if it is text with something in it, else None."""
    return v if isinstance(v, str) and v else None


def read_budget(raw: Any) -> dict[str, Any]:
    """Ledger's budget as it is kept with its choice: {amount, emails}, each "" or [] until it is given."""
    raw = raw if isinstance(raw, dict) else {}
    return {"amount": read_amount(raw.get("amount")) or "", "emails": read_emails(raw.get("emails"))[0]}


def with_budget(tool: str, e: dict[str, Any], budget: Any) -> dict[str, Any]:
    """The same choice, with the budget where one belongs to it: Ledger with budget warnings. Every other has no such part."""
    return {**e, "budget": read_budget(budget)} if tool == LEDGER and e.get("level") in WARNS else e


def ticked(e: dict[str, Any]) -> dict[str, bool]:
    """The tick "Also let it make a warehouse" (tool_steps/make_tick.py), only where it is on: a choice without it is the one of before."""
    return {"make": True} if e.get("make") else {}


def besides(e: dict[str, Any]) -> dict[str, Any]:
    """What goes with a level: the tick, and the answers it asks for (tool_steps/level_asks.py). Only what there is."""
    return {**ticked(e), **({"answers": e["answers"]} if "answers" in e else {})}


def asked_by(facts: dict[str, dict[str, Any]], tool: str, level: Any) -> list[dict[str, Any]]:
    """The answers this level of the tool asks for, [] for one that asks nothing or is not known."""
    return level_asks.of_level({"levels": facts.get(tool, {}).get("levels", [])}, level)


def says(facts: dict[str, Any]) -> str:
    """Another one with any change in what a person agrees to."""
    return hashlib.sha256(json.dumps({**{k: facts.get(k) for k in AGREED}, **{k: facts[k] for k in MORE if k in facts}}, sort_keys=True).encode()).hexdigest()[:32]


class Choices:
    """The choices of the first setup: what they are now, changing them, and confirming exactly what was shown."""

    def __init__(self, flow: Any, first_run: Any = None, catalog: Callable[[], list[dict[str, Any]]] = list,
                 clock: Callable[[], float] = time.time, team_role: str = "") -> None:
        """flow: the tools' steps (tool_steps/api.py). first_run: the admin account and the sign-in, None in a sample. catalog: the tools
        this console knows. facts and installing are put in by app.py once those parts are there."""
        self.flow, self.first_run, self.catalog, self.clock, self.team_role = flow, first_run, catalog, clock, team_role
        self.facts: Facts | None = None                       # the tools of GET /api/v1/setup/tool-facts, for that person
        self.installing: Callable[[], bool] = lambda: False   # the install helper is at work
        self.lock = threading.RLock()
        self.kept = Kept(flow.progress.folder)   # which page the person is on, for any browser
        if first_run is not None:
            first_run.choice.settled = flow.picked.signin_settled

    # ------------------------------------------------------------------ what there is

    def _said(self, person: dict[str, Any]) -> dict[str, dict[str, Any]]:
        """Every installed tool that can connect: {on, level, region, account, levels}, as it or its own setup says."""
        there = [p for p in self.flow.registry.plugins() if can_connect(p)]
        records = self.flow.progress.read()
        parts = {x.id: x for x in OverTools(self.flow.registry, self.flow.caller, person=person).parts()}

        def one(p: Any) -> dict[str, Any]:
            page = None
            if has_page(p):
                try:
                    page = ask_for(self.flow, p, person).page()
                except Refused:
                    pass   # it can't be asked just now: what was kept counts (stands)
            on = stands(p, records, page["on"] if page else None) == "on"
            out: dict[str, Any] = {"on": on, "level": None, "region": None, "account": None,
                                   "levels": [x["value"] for x in page["levels"]] if page else None}
            if on and page:
                return {**out, "level": text(page.get("level")), "region": text(page.get("region_now")), "account": text(page.get("account")), "make": page.get("make") is True,
                        "answers": page.get("answers_now", {})}
            if on:
                at = place(parts[p.id]) if p.id in parts and parts[p.id].leave is not None else None
                return {**out, "account": at[0], "region": at[1]} if at else out
            # AWS's value is back: the setup file has run. The account is said as the tool's own pages say it (a pasted one only once it matched).
            if has_page(p):
                s = self.flow.pages.state(p.id)
                if s["begun"] and not s["change"] and not s["done"]:
                    out.update(level=text(s["level"]), region=text(s["region"]), make=s["make"], answers=s["answers"], problems=s["problems"], ran=bool(s["value"]))
                    if s["value"] and (s["matched"] or not s["pasted"]):
                        out["account"] = text(s["account"])
            step = key(p.id, CONNECT_STEP)
            if self.flow.connect.begun(step):
                s = self.flow.connect.state(step)
                if s["detailed"]:
                    out["region"] = text(s["region"])
                if s["returned"]:
                    out["ran"] = True
                    if s["matched"] or not s["pasted"]:
                        out["account"] = text(s["account"])
            return out
        if not there:
            return {}
        with ThreadPoolExecutor(min(8, len(there)), thread_name_prefix="choices") as pool:
            return dict(zip([listed(p.id) for p in there], pool.map(one, there)))

    def _connected(self, person: dict[str, Any]) -> list[tuple[str, str, str]]:
        """(tool, its AWS account, its region) of every tool that is on and says its account."""
        return [(t, s["account"], s["region"] or "") for t, s in self._said(person).items() if s["on"] and s["account"] and ACCOUNT.fullmatch(s["account"])]

    def managed(self, person: dict[str, Any]) -> tuple[str, str]:
        """(the account Tidewater manages, its region), as the first connected tool says; each "" when none does."""
        return next(((account, region) for _, account, region in self._connected(person)), ("", ""))

    def accounts(self, person: dict[str, Any]) -> dict[str, Any]:
        """Which account stands on top of steps on AWS: {managed, tools: {id: number}, sign_in}, None where nothing says it. sign_in is what
        AWS's sign-in file names, a hint only (identity_center.account_in)."""
        tools = {t: account for t, account, _ in self._connected(person)}
        fr = self.first_run
        named = None if fr is None or fr.slot.provider is not None or fr.set_in_file() else account_in(fr.ic.view()["issuer"])
        return {"managed": next(iter(tools.values()), None), "tools": tools, "sign_in": named}

    def _levels(self, facts: dict[str, dict[str, Any]], said: dict[str, dict[str, Any]]) -> dict[str, list[str] | None]:
        """The tools that can be chosen, each with its levels; None: not known before it is installed."""
        known: dict[str, list[str] | None] = {t: [x["value"] for x in f.get("levels", [])] for t, f in facts.items()}
        if self.facts is None:
            # Until the facts are there: the list of tools this console comes with, and what an installed tool says itself.
            known = {t["id"]: None for t in self.catalog() if t["state"] == "available" and t["id"] in HELPED and is_offered(t["id"])}
        for t, s in said.items():
            if known.get(t) is None:
                known[t] = s["levels"]
        return known

    def _signin(self, doc: dict[str, Any]) -> tuple[str | None, bool, bool]:
        """(the choice, it can't be changed here, it is done). A company's own sign-in from the settings file has no word here: None."""
        waits = doc.get("signin") if doc.get("signin") in SIGNINS else None
        fr = self.first_run
        if fr is None:
            return waits, False, False
        try:
            kept = KEPT.get(fr.chosen() or "")
        except StateError:
            kept = None
        if fr.slot.provider is not None or fr.set_in_file():
            return kept, True, True
        if waits is not None:
            return waits, False, False
        try:
            done = self.flow.progress.setup.done(SIGNIN_CHOSEN)
            # Asked once, in the first setup. After it, also on a console set up before there was this question, it is what is set.
            over = done and self.flow.progress.setup.done(TOOLS_CHOSEN)
        except StateError:
            return kept, False, False
        return (kept or "admin", True, True) if over else (kept, False, done and kept is not None)

    # ------------------------------------------------------------------ the answer

    def _now(self, person: dict[str, Any]) -> dict[str, Any]:
        """Everything a request needs, looked up once."""
        said = self._said(person)
        facts = {t["id"]: t for t in self.facts(person)} if self.facts is not None else {}
        self.flow.picked.still({p.id for p in self.flow.registry.plugins()})
        doc = self.flow.picked.doc()
        picked = self.flow.picked.kept()
        tools = self._in_order(picked, [t for t, s in said.items() if s["on"]])
        waits = doc.get("each") if isinstance(doc.get("each"), dict) else {}
        each = {}
        for t in tools:
            s, w = said.get(t, {}), waits.get(t) if isinstance(waits.get(t), dict) else {}
            each[t] = with_budget(t, {**{k: s.get(k) or text(w.get(k)) for k in PARTS}, "account": s.get("account"), "on": s.get("on", False)}, w.get("budget"))
            if facts.get(t, {}).get("makes"):   # said only by a tool that has the tick
                each[t]["make"] = s["make"] if "make" in s else w.get("make") is True
            if asks := asked_by(facts, t, each[t]["level"]):
                each[t]["answers"] = level_asks.rough(asks, s.get("answers", w.get("answers")))
                if s.get("problems"):   # the tool's no to an answer, when it made the setup file
                    each[t]["problems"] = s["problems"]
        signin, fixed, done = self._signin(doc)
        now = {"doc": doc, "said": said, "facts": facts, "makes": {t for t, f in facts.items() if f.get("makes")}, "levels": self._levels(facts, said), "says": {t: says(facts[t]) for t in tools if t in facts}, "tools": tools, "each": each, "signin": signin, "fixed": fixed, "signin_done": done}
        now["mark"] = hashlib.sha256(json.dumps([tools, signin, [
            [t, "on"] if e["on"] else [t, e["level"], e["region"], now["says"].get(t), *([e["budget"]] if "budget" in e else []), *(["make"] if e.get("make") else []), *([e["answers"]] if "answers" in e else [])] for t, e in each.items()]]).encode()).hexdigest()[:32]
        now["confirmed"] = self._confirmed(now)
        now["again"] = self._again(now) if now["confirmed"] is None else []
        return now

    def _again(self, now: dict[str, Any]) -> list[str]:
        """The installed tools that say something else now than was shown when they were confirmed, when that is all that is different."""
        was = now["doc"].get("confirmed")
        if not isinstance(was, dict) or not isinstance(was.get("each"), dict) or not (now["signin_done"] or was.get("signin") == now["signin"]):
            return []
        todo, on = self._to_do(now), {t for t, e in now["each"].items() if e["on"]}
        before = {t: e for t, e in was["each"].items() if t not in on and isinstance(e, dict)}
        if set(before) != set(todo) or any(before[t].get(k) != todo[t].get(k) for t in todo for k in (*PARTS, "budget", "make", "answers")):
            return []
        other = [t for t in todo if before[t].get("says") != todo[t]["says"]]
        good = all(self.flow.registry.get(plugged(self.flow.registry, t)) is not None and (not now["levels"].get(t) or todo[t]["level"] in now["levels"][t]) for t in other)
        return other if good else []

    @staticmethod
    def _to_do(now: dict[str, Any]) -> dict[str, dict[str, Any]]:
        """What a confirmation is about: the tools that are not on, with what they said."""
        return {t: {**{k: e[k] for k in PARTS}, "says": now["says"].get(t), **({"budget": e["budget"]} if "budget" in e else {}), **besides(e)} for t, e in now["each"].items() if not e["on"]}

    def _confirmed(self, now: dict[str, Any]) -> str | None:
        """When it was confirmed, while what is not done yet is as it was then."""
        was = now["doc"].get("confirmed")
        if not isinstance(was, dict) or not isinstance(was.get("each"), dict) or not text(was.get("at")):
            return None
        on = {t for t, e in now["each"].items() if e["on"]}
        if {t: e for t, e in was["each"].items() if t not in on} != self._to_do(now):
            return None
        return was["at"] if now["signin_done"] or was.get("signin") == now["signin"] else None

    def _shown(self, now: dict[str, Any], person: dict[str, Any]) -> dict[str, Any]:
        admin = ""
        if self.first_run is not None:
            try:
                admin = self.first_run.owner.name()
            except StateError:
                pass
        return {"v": 1, "mark": now["mark"], "admin": admin or person["name"], "tools": now["tools"], "signin": now["signin"],
                "signin_fixed": now["fixed"], "each": now["each"], "confirmed": now["confirmed"],
                "begun": "each" in now["doc"], "again": now["again"], "later": self._later()}

    def _later(self) -> bool:
        """The first setup is over: what is chosen now is a tool that is added. AWS sign-in, chosen and not begun, is its last part."""
        if self.flow.picked.doc().get("signin") == "aws":
            return False
        try:
            return bool(self.flow.progress.setup.done(TOOLS_CHOSEN) and self.flow.progress.setup.done(SIGNIN_CHOSEN))
        except StateError:
            return False

    def view(self, person: dict[str, Any]) -> dict[str, Any]:
        """The choices as they are now, for this person."""
        with self.lock:
            return self._shown(self._now(person), person)

    # ------------------------------------------------------------------ changes

    def change(self, person: dict[str, Any], body: dict[str, Any]) -> dict[str, Any]:
        """All of it or nothing. What is chosen already and sent again changes nothing. without: tools that could not be installed, or were
        not confirmed again; they are left out, and what was confirmed for the others stays."""
        if set(body) == {"without"}:
            return self._without(body["without"], person)
        extra = sorted(set(body) - {"tools", "signin", "each"})
        if extra or not body:
            raise No(422, "Send tools, signin or each.", {str(k)[:40]: "not one of these" for k in extra[:5]})
        with self.lock:
            if self.installing():
                raise No(409, W.INSTALLING, why="installing")
            now = self._now(person)
            levels = now["levels"]
            tools = self._tools(body["tools"], now, levels) if "tools" in body else now["tools"]
            signin = self._pick_signin(body["signin"], now) if "signin" in body else now["signin"]
            each = self._each(body["each"], now, tools, levels) if "each" in body else {}
            if tools == now["tools"] and signin == now["signin"] and not each and ("tools" not in body or self.flow.picked.asked()):
                return self._shown(now, person)
            gone = [t for t in now["tools"] if t not in tools]
            if any(now["said"].get(t, {}).get("ran") for t in gone):   # AWS has it already
                raise No(409, W.HAS_RUN, why="on")
            for t in (*each, *gone):   # its own setup was under way with the other choice: that is over, and its file's link leads nowhere
                own = plugged(self.flow.registry, t)
                self.flow.pages.start_again(own)
                self.flow.connect.start_again(key(own, CONNECT_STEP))
            there = {listed(p.id) for p in self.flow.registry.plugins()}

            def write(doc: dict[str, Any]) -> None:
                if "tools" in body:
                    doc["picked"] = tools
                    doc["waiting"] = [t for t in tools if t not in there]
                if signin != now["signin"]:
                    doc["signin"] = signin
                waits = {**(doc["each"] if isinstance(doc.get("each"), dict) else {}), **each}
                doc["each"] = {t: v for t, v in waits.items() if t in tools}
                doc.pop("confirmed", None)
            self.flow.picked.change(write)
            log.info("first setup: the choices changed (%s)", ", ".join(sorted(body)))
            return self._shown(self._now(person), person)

    def _without(self, raw: Any, person: dict[str, Any]) -> dict[str, Any]:
        """Leaving out the last tool ends the part for the tools too."""
        with self.lock:
            if self.installing():
                raise No(409, W.INSTALLING, why="installing")
            now = self._now(person)
            if not isinstance(raw, list) or not raw or not all(isinstance(t, str) for t in raw) or not set(raw) <= {t for t, e in now["each"].items() if not e["on"]}:
                raise No(422, W.NOT_THERE, {"without": W.NOT_THERE})
            left = [t for t in now["tools"] if t not in raw]

            def write(doc: dict[str, Any]) -> None:
                doc["picked"] = left
                doc["waiting"] = [t for t in doc.get("waiting") or [] if t in left]
                for part in (doc, doc.get("confirmed")):
                    if isinstance(part, dict) and isinstance(part.get("each"), dict):
                        part["each"] = {t: v for t, v in part["each"].items() if t in left}
            self.flow.picked.change(write)
            now = self._now(person)
            if now["confirmed"] and all(e["on"] for e in now["each"].values()):
                self.flow.picked.over()
            log.info("first setup: %d tools were left out", len(raw))
            return self._shown(now, person)

    @staticmethod
    def _in_order(picked: list[str], on: list[str]) -> list[str]:
        """The tools that are on first, picked or not, then the others as they were picked."""
        return [t for t in picked if t in on] + [t for t in on if t not in picked] + [t for t in picked if t not in on]

    def _tools(self, raw: Any, now: dict[str, Any], levels: dict[str, Any]) -> list[str]:
        if not isinstance(raw, list) or len(raw) > MOST or not all(isinstance(t, str) for t in raw) or len(set(raw)) != len(raw):
            raise No(422, "tools must be a list of tools, each once", {"tools": "a list of tools"})
        if not set(raw) <= set(levels) | set(now["tools"]):
            raise No(422, W.NOT_THERE, {"tools": W.NOT_THERE})
        return self._in_order(raw, [t for t in now["tools"] if now["each"][t]["on"]])

    def _pick_signin(self, raw: Any, now: dict[str, Any]) -> str:
        if raw not in SIGNINS:
            raise No(422, W.PICK_ONE, {"signin": W.PICK_ONE})
        if now["fixed"] and raw != now["signin"]:
            raise No(409, W.IN_SETTINGS, why="on")
        return str(raw)

    def _each(self, raw: Any, now: dict[str, Any], tools: list[str], levels: dict[str, Any]) -> dict[str, dict[str, Any]]:
        """The tools whose level or region really changes, each with both."""
        if not isinstance(raw, dict):
            raise No(422, "each must be an object", {"each": "an object"})
        out = {}
        for t, v in raw.items():
            if t not in tools:
                raise No(422, W.NOT_THERE, {"each": W.NOT_THERE})
            if not isinstance(v, dict) or not v or not set(v) <= {*PARTS, *(("budget",) if t == LEDGER else ()), *(("make",) if t in now["makes"] else ()),
                                                                   *(("answers",) if any(x.get("asks") for x in now["facts"].get(t, {}).get("levels", [])) else ())}:
                raise No(422, "each tool takes a level and a region", {f"each.{t}": "level, region"})
            if "level" in v and (not isinstance(v["level"], str) or v["level"] not in (levels.get(t) or [])):
                raise No(422, W.PICK_ONE, {f"each.{t}.level": W.PICK_ONE})
            if "region" in v and (not isinstance(v["region"], str) or v["region"] not in REGIONS):
                raise No(422, W.REGION_NEEDED, {f"each.{t}.region": W.REGION_NEEDED})
            if "make" in v and not isinstance(v["make"], bool):
                raise No(422, "make is true or false", {f"each.{t}.make": "true or false"})
            e = now["each"].get(t, {"level": None, "region": None, "on": False})
            both = {k: v.get(k, e[k]) for k in PARTS}
            both = with_budget(t, both, {**e.get("budget", {}), **self._budget(t, v["budget"], both)} if "budget" in v else e.get("budget"))
            both |= ticked({"make": v.get("make", e.get("make"))}) | self._answers(t, v, e, asked_by(now["facts"], t, both["level"]))
            if both == with_budget(t, {k: e[k] for k in PARTS}, e.get("budget")) | besides(e):
                continue
            if e["on"] or now["said"].get(t, {}).get("ran"):
                raise No(409, W.IS_ON if e["on"] else W.HAS_RUN, why="on")
            out[t] = both
        return out

    @staticmethod
    def _answers(tool: str, v: dict[str, Any], e: dict[str, Any], asks: list[dict[str, Any]]) -> dict[str, Any]:
        """{"answers": ...} for a level that asks for some, else {}. What was sent has to be whole; what is only kept is looked at when it is confirmed."""
        if not asks:
            return {}
        if "answers" not in v:
            return {"answers": level_asks.rough(asks, e.get("answers"))}
        answers, wrong = level_asks.answered(asks, v["answers"])
        if wrong:
            raise No(422, level_asks.LOOK_AGAIN, {f"each.{tool}.{at}": why for at, why in level_asks.fields(wrong).items()})
        return {"answers": answers}

    @staticmethod
    def _budget(tool: str, raw: Any, e: dict[str, Any]) -> dict[str, Any]:
        """What was sent of a budget: the amount, the addresses or both. What is wrong is said by its field, never with the address."""
        at = f"each.{tool}.budget"
        if e["level"] not in WARNS or not isinstance(raw, dict) or not raw or not set(raw) <= {"amount", "emails"}:
            raise No(422, "budget takes an amount and emails, with budget warnings", {at: "amount, emails"})
        out: dict[str, Any] = {}
        if "amount" in raw:
            out["amount"] = read_amount(raw["amount"])
            if out["amount"] is None:
                raise No(422, AMOUNT_NEEDED, {f"{at}.amount": AMOUNT_NEEDED})
        if "emails" in raw:
            out["emails"], wrong = read_emails(raw["emails"])
            if wrong:
                raise No(422, wrong, {f"{at}.emails": wrong})
        return out

    def budget_of(self, tool: str) -> dict[str, Any] | None:
        """The amount and the addresses chosen for Ledger, for its setup file (tool_page_api.py). None while one of them is missing."""
        each = self.flow.picked.doc().get("each")
        kept = each.get(tool) if isinstance(each, dict) else None
        found = read_budget(kept.get("budget") if isinstance(kept, dict) else None)
        return found if tool == LEDGER and found["amount"] and found["emails"] else None

    def make_of(self, tool: str) -> bool:
        """Whether "Also let it make a warehouse" was ticked, for the tool's setup file (tool_page_api.py)."""
        each = self.flow.picked.doc().get("each")
        kept = each.get(listed(tool)) if isinstance(each, dict) else None
        return isinstance(kept, dict) and kept.get("make") is True

    def answers_of(self, tool: str) -> dict[str, Any]:
        """The answers given with the chosen level, for the tool's setup file (tool_page_api.py)."""
        each = self.flow.picked.doc().get("each")
        kept = each.get(listed(tool)) if isinstance(each, dict) else None
        found = kept.get("answers") if isinstance(kept, dict) else None
        return found if isinstance(found, dict) else {}

    def confirm(self, person: dict[str, Any], mark: Any, tool: Any = None) -> dict[str, Any]:
        """tool: only that one, which says something else since it was installed (_again); what was confirmed for the others stays."""
        with self.lock:
            now = self._now(person)
            if not isinstance(mark, str) or mark != now["mark"] or (tool is not None and tool not in now["again"]):
                raise No(409, W.CHANGED, why="changed")
            if tool is not None:
                self.flow.picked.change(lambda doc: doc["confirmed"]["each"][tool].update(says=now["says"].get(tool)))
                log.info("first setup: %s was confirmed again", tool)
                return self._shown(self._now(person), person)
            if now["confirmed"]:
                return self._shown(now, person)
            missing = self._missing(now, now["levels"])
            if missing:
                raise No(422, W.NOT_YET, missing)
            at = utc(self.clock())
            was = {"at": at, "signin": now["signin"], "each": self._to_do(now)}
            self.flow.picked.change(lambda doc: doc.update(confirmed=was))
            if not now["tools"]:   # only the console, and that is confirmed: that part of the setup is over, so nobody is led back into it
                self.flow.picked.over()
            if now["signin"] == "admin" and not now["signin_done"] and self.first_run is not None:
                # Nothing is left to set up for it: the admin account works already. Without this mark the setup would ask again.
                try:
                    self.first_run.choose("password", from_setup=True)
                except (StateError, OSError) as e:
                    log.warning("first setup: the sign-in could not be kept (%s)", type(e).__name__)
                    raise ProgressError(NOT_SAVED) from e
            log.info("first setup: the choices were confirmed, %d tools", len(now["tools"]))
            return self._shown(self._now(person), person)

    def _missing(self, now: dict[str, Any], levels: dict[str, Any]) -> dict[str, str]:
        out = {}
        if not now["tools"] and not self.flow.picked.asked():
            out["tools"] = W.PICK_ONE
        if now["signin"] is None and not now["fixed"]:
            out["signin"] = W.PICK_ONE
        for t, e in now["each"].items():
            if e["on"]:
                continue
            if levels.get(t) and e["level"] not in levels[t]:   # also a level this version of the tool no longer has
                out[f"each.{t}.level"] = W.PICK_ONE
            if e["region"] is None:
                out[f"each.{t}.region"] = W.REGION_NEEDED
            if "budget" in e and not e["budget"]["amount"]:
                out[f"each.{t}.budget.amount"] = AMOUNT_NEEDED
            if "budget" in e and not e["budget"]["emails"]:
                out[f"each.{t}.budget.emails"] = EMAIL_NEEDED
            wrong = level_asks.answered(asked_by(now["facts"], t, e["level"]), e.get("answers"))[1]
            out.update({f"each.{t}.{at}": why for at, why in level_asks.fields(wrong).items()})
        return out

    def refusal(self, tool: str, person: dict[str, Any]) -> str:
        """In the first setup, before anything of a tool is set up on AWS (its setup file, its link, its test): "" to go on, else why not.
        Its choice has to be confirmed, and the installed tool has to say itself, now, what was shown then: _now compares it. One that
        does not answer lets nothing go on. An older console, where a tool is on and this one was never picked, is not held up."""
        try:
            if self.flow.progress.setup.done(TOOLS_CHOSEN):
                return ""
        except StateError:
            pass   # in doubt it has to be confirmed
        tool = listed(tool)
        with self.lock:
            now = self._now(person)
        each = now["each"]
        if each.get(tool, {}).get("on") or (tool not in each and any(e["on"] for e in each.values())):
            return ""
        p = self.flow.registry.get(plugged(self.flow.registry, tool))
        if p is not None and has_page(p):
            try:
                ask_for(self.flow, p, person).page()
            except Refused as e:
                return e.plain
        return "" if now["confirmed"] and tool in each else W.CHANGED

    def confirmed_tools(self) -> list[str]:
        """For the installer (tool_install/confirmed.py): the tools of the confirmed choice, none while nothing is confirmed. The console asks itself."""
        asks = {"id": "console", "name": "Tidewater console", "roles": [self.team_role], "groups": []}
        with self.lock:
            now = self._now(asks)
        return now["tools"] if now["confirmed"] else []
