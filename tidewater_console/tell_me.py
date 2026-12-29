"""Settings > Tell me, for a real console: a short message by email, Slack or Teams when something new needs somebody.

Off until an admin sets it up and a test went out to that very place. Then, every 5 minutes, the console asks each tool that knows how
(needs_you in its manifest) what needs somebody, with a header that can read that and nothing else (client.py, sign_alone), and sends
what is new as the page says. Off means that nothing is asked and nothing is sent. The sample console has its own (sample_tell_me.py) and never sends.

    GET  /api/v1/settings/tell-me            on or off, the choices, where (no password, no channel address), the last message
    PUT  /api/v1/settings/tell-me            some of {on, choices, forget, use}; use: the word a test that went out was answered with
    POST /api/v1/settings/tell-me/test       {place, typed, home?, plain?}: a test to what was typed; {}: to the place that is set
    GET  /api/v1/settings/tell-me/kinds      ?q= &show=all|on|off &page=
    PUT  /api/v1/settings/tell-me/kinds/ID   {on: true|false}
    GET  /api/v1/settings/tell-me/sent       ?q= &show=all|ok|bad|test &page=

Three owner-only files in the state folder: tell-me-place.json (where to send, with the password or the channel's address: written only after a
test, read only to send, never in an answer, a log line or an error), tell-me.json (the choices, what was told already, what waits) and
tell-me-sent.json (the messages, for a year). What was not picked for messages (names, amounts) is in none of them. When tell-me.json is damaged
Tell me is off, and the page and Home say so (went_off) until somebody sets it up again or leaves it off.

Never twice: what is about to go out is written down first (out), under a lock that every console on this folder takes. A console that
stops in the middle leaves that note; the next one lists the message as not sure to have arrived and does not send it again.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import secrets
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import guard, logs, tell_send
from .firstrun import state
from .guard import Who
from .limits import Unreadable, read_json
from .plugins.client import TOO_SLOW, Caller, PluginError
from .plugins.registry import Registry
from .secret_file import SecretFileError, read_owner_only
from .tell_me_parts import AT, CHECKS, PLACES, TEAM_ONLY, Refused, fresh, kinds_page, listed, messages_page, when
from .tell_send import NotSent

log = logging.getLogger("tidewater_console.tell_me")

LOOK_SECONDS = 300       # between two looks
FIRST_SECONDS = 60       # after the console's start, so its tools are up
BREAK_SECONDS = 900      # no look for longer: this computer was off, and what is new comes in one message
FORGET_SECONDS = 86400   # a thing gone for a day and back again is new
CLAIM_SECONDS = 180      # a send takes at most 30 or so; an older note is of a console that stopped
TRIES = 3                # then the amber line, and one try an hour
AGAIN_SECONDS = 3600
EACH_AN_HOUR = 10
YEAR = 366 * 86400
MAX_ROWS, MAX_ITEMS = 10_000, 200
MAX_DOC, MAX_SENT = 4_000_000, 16_000_000
TEST_SECONDS, TESTS = 600, 10       # at most so many tests in so long
TRIED_SECONDS = 1800                # how long a test that went out can be turned on
ZONES = {"UTC": "UTC", "London": "Europe/London", "Berlin": "Europe/Berlin", "New York": "America/New_York"}
TIDEWATER = "Tidewater"
SILENT, OTHER = "silent", "other"
OWN_KINDS = {SILENT: {"tool": TIDEWATER, "title": "A tool stopped answering", "one": "tool stopped answering", "many": "tools stopped answering"},
             OTHER: {"tool": "Any tool", "title": "Something else needs you", "one": "other thing", "many": "other things"}}
SUGGESTED = ("budget-likely", "backup-failed", "risky-change")   # the keys of the three the page suggests, whichever tool has them
TEST = ("Tidewater: a test", "This is a test from Tidewater.\nIf you can read it, messages arrive here.\nNothing needs you now because of it.")
MAIL_FIELDS = ("to", "from", "server", "port", "user")
# What a mail program, Slack or Teams makes a link of by itself: text of a tool brings none. An S3 path is a name, not a link, and a
# bare name such as db.example.com stays, as it can be a server's.
LINK = re.compile(r"\b(?!s3://)[a-z][a-z0-9+.-]*://\S*|\bwww\.\S+|\b(?:[\w-]+\.)+[^\W\d_]{2,}(?::\d+)?/\S*|\b(?:mailto|tel):\S+", re.I)
MAX_SEEN = 2000   # things remembered of one tool: a tool with new names at every look would fill the file until it can't be read
ACCOUNT = re.compile(r"(?<!\d)\d{4}([ -]?)\d{4}\1\d{4}(?!\d)")
SERVICE = {"email": "Your mail server", "slack": "Slack", "teams": "Teams"}
WHY = {"password": "{it} did not accept the password.", "address": "{it} did not accept the address.",
       "refused": "{it} did not accept the “Send from” or “Send to” address.", "silent": "{it} did not answer.",
       "busy": "{it} asked Tidewater to try again later.", "plain": "{it} does not offer encryption.",
       "certificate": "Tidewater couldn’t confirm that this is really {its}.",
       "home": "This mail server is on your own network.", "inside": "For safety, Tidewater doesn’t connect to the address given for {its}. Use a different one.",
       "file": "Tidewater couldn’t read the sending details saved on this computer. Enter them again."}
MAYBE = "Tidewater can’t tell whether this arrived. It won’t be sent again, so you don’t get it twice."


def why_words(why: str, place: str) -> str:
    """One sentence for the page: why a message did not go out, with the name of the service. why: a word of NotSent; place: email, slack
    or teams."""
    it = SERVICE[place]
    return WHY[why].format(it=it, its=it[0].lower() + it[1:] if place == "email" else it)


def _line(v: Any, most: int) -> str:
    """A tool's own words as part of a message: one line, no secret, no account number."""
    # Not plugins/text.one_line: this one also takes out signs that cannot be seen, as it goes into a message.
    text = " ".join("".join(c if c.isprintable() else " " for c in v).split()) if isinstance(v, str) else ""
    text = ACCOUNT.sub("(number removed)", logs.scrub(text))
    return text if len(text) <= most else text[:most - 1] + "…"


def _no_link(text: str) -> str:
    return LINK.sub("(link removed)", text)


def _new() -> dict[str, Any]:
    return {"v": 1, "on": False, "gen": 0, "choices": fresh(), "where": None, "tools": {}, "pending": [], "out": None, "trouble": None,
            "stamps": [], "last_day": "", "looked": 0.0, "row": 0, "changed": None}


def _only_picked(d: dict[str, Any]) -> None:
    """Before each save: of what waits, the tool's own words stay only as far as they were picked for messages (as in parts_of)."""
    c = d["choices"]
    for i in [*d["pending"], *(d["out"]["items"] if d["out"] else [])]:
        told = i["kind"] in c["kinds"] and c["things"]
        if not told:
            i["title"] = ""
        if not (told and c["people"] and c["money"]):
            i["why"] = ""


def _when(at: float) -> str:
    d = datetime.fromtimestamp(at, timezone.utc)
    return when(d, f"{d:%H:%M}")


def parts_of(items: list[dict[str, Any]], c: dict[str, Any]) -> list[dict[str, Any]]:
    """The lines of one message: a count for each tool and kind, and the tool's own words only as far as was picked. A title can hold a
    thing's name; the sentence under it (why) people and amounts too, so that needs all three."""
    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for i in items:
        groups.setdefault((i["tool_name"], i["kind"]), []).append(i)
    out = []
    for (tool, _), some in groups.items():
        more = []
        if c["things"]:
            every = c["people"] and c["money"]
            more = [_no_link(i["title"]) + (f": {_no_link(i['why'])}" if every and i["why"] else "") for i in some if i["title"]][:3]
            if more and len(some) > len(more):   # also those that came up while names were not picked
                more.append(f"and {len(some) - len(more)} more")
        out.append({"tool": _no_link(tool), "n": len(some), "words": _no_link(some[0]["one" if len(some) == 1 else "many"]) + (f" ({'; '.join(more)})" if more else "")})
    return out


def message(parts: list[dict[str, Any]]) -> tuple[str, str]:
    """(subject, text) of one message, from the lines parts_of made."""
    n = sum(p["n"] for p in parts)
    s = "1 thing needs you" if n == 1 else f"{n} things need you"
    lines = "\n".join(f"{p['tool']}: {p['n']} {p['words']}" for p in parts)
    return f"Tidewater: {s}", f"{s}.\n\n{lines}\n\nOpen Tidewater on your computer to see more."


class TellMe:
    """The whole of Tell me for one state folder: its three files, the look every five minutes, sending, and what the page shows and
    changes."""

    def __init__(self, folder: str | Path, registry: Registry, caller: Caller, clock: Callable[[], float] = time.time) -> None:
        self.folder = Path(folder).expanduser()
        self.path, self.place_path, self.sent_path = (self.folder / n for n in ("tell-me.json", "tell-me-place.json", "tell-me-sent.json"))
        self.registry, self.caller, self.clock = registry, caller, clock
        self._tried: dict[str, dict[str, Any]] = {}   # tests that went out, for who may turn them on: in memory only
        self._tests: list[float] = []
        self._lock, self._one_test, self._wake = threading.Lock(), threading.Lock(), threading.Event()

    # ------------------------------------------------------------ the files

    def read(self) -> dict[str, Any]:
        """What is kept, or a fresh start without a file. A damaged file reads as off, marked broken."""
        try:
            doc = state.read(self.path, MAX_DOC)
            if doc is None:
                return _new()
        except state.StateError:
            doc = {}
        if doc.get("v") != 1 or not set(_new()) <= set(doc):
            log.warning("Tell me is off: its file cannot be used")
            # broken is kept until the next setup or "Leave it off". The messages in the list keep their numbers, so a new one replaces none.
            return {**_new(), "broken": True, "row": max((r["id"] for r in self.rows()), default=0)}
        return doc

    def _change(self, make: Callable[[dict[str, Any]], Any]) -> Any:
        """The one way the file is changed: read, changed and written while no other thread or console does."""
        state.folder(self.folder)
        with state.held(self.path):
            doc = self.read()
            out = make(doc)
            _only_picked(doc)
            state.write(self.path, doc)
            return out

    def rows(self) -> list[dict[str, Any]]:
        """The messages, the oldest first."""
        try:
            doc = state.read(self.sent_path, MAX_SENT)
        except state.StateError:
            log.warning("the list of Tell me's messages cannot be used; a new one is begun")
            return []
        rows = (doc or {}).get("rows")
        return rows if isinstance(rows, list) else []

    def _put_row(self, row: dict[str, Any]) -> None:
        """Only while the lock is held. The same id again: the message as it stands now."""
        now = self.clock()
        rows = [r for r in self.rows() if r["id"] != row["id"] and now - r["at"] < YEAR]
        rows = [*rows, row][-MAX_ROWS:]
        while len(rows) > 1 and len(json.dumps(rows)) > MAX_SENT - 1000:   # too big a file can't be read again, and the whole list would be gone
            rows = rows[len(rows) // 10 + 1:]
        state.write(self.sent_path, {"rows": rows})

    def _place(self) -> dict[str, Any]:
        try:
            doc = json.loads(read_owner_only(self.place_path))
            logs.hold(doc["secret"])
            return doc
        except (SecretFileError, ValueError, KeyError, TypeError):
            raise NotSent("file") from None

    # ------------------------------------------------------------ what there is to tell

    def kinds(self) -> list[dict[str, Any]]:
        """What the tools here say can need somebody, then the console's own two."""
        out = []
        for p in self.registry.plugins():
            if p.usable:
                out += [self._kind(f"{p.id}.{k['key']}", {"tool": p.name, "title": k["name"], "one": k["one"], "many": k["many"]}, k["key"] in SUGGESTED)
                        for k in ((p.manifest or {}).get("needs_you") or {}).get("kinds", [])]
        some = any(k["suggested"] for k in out)
        return [*out, *(self._kind(i, k, i == SILENT and not some) for i, k in OWN_KINDS.items())]

    def reads(self) -> list[dict[str, Any]]:
        """The tools that read AWS because Tell me is on, by their name in the menu, and how often. EC2 is known by its id: its check for idle
        servers costs a little, unless it says that the check is off."""
        out = []
        for p in self.registry.plugins():
            says = (p.manifest or {}).get("needs_you") if p.usable else None
            if says and says["asks_aws"]:
                out.append({"id": p.id, "tool": p.manifest["section"]["label"], "every_minutes": says["every_minutes"],
                            **({"idle_check": False} if says.get("idle_check") is False else {})})
        return out

    @staticmethod
    def _kind(key: str, k: dict[str, str], suggested: bool) -> dict[str, Any]:
        # thing and money: what a message adds when it may say more. The words are the tool's, so here only what kind of words.
        silent = key == SILENT
        return {"id": key, **k, "thing": "the tool’s name" if silent else "its title, with the name", "who": "",
                "money": "" if silent else "its full sentence", "suggested": suggested}

    def look(self) -> None:
        """Once: ask the tools, note what is new, send what is due."""
        with self._lock:   # a password or an address that was tried and not turned on is not kept for longer than it can be
            self._tried = {w: x for w, x in self._tried.items() if self.clock() - x["at"] < TRIED_SECONDS}
        doc = self.read()
        if not doc["on"]:
            return
        self._recover()
        now = self.clock()
        here = self.registry.plugins()
        due = [p for p in here if p.usable and p.state != "down" and (p.manifest or {}).get("needs_you")
               and now >= doc["tools"].get(p.id, {}).get("next", 0)]
        answers: dict[str, Any] = {}
        if due:
            with ThreadPoolExecutor(max_workers=min(len(due), 8), thread_name_prefix="tell-me") as pool:
                answers = dict(zip((p.id for p in due), pool.map(self._ask, due), strict=True))
        self._change(lambda d: self._note(d, doc["gen"], here, answers, self.clock()))
        for _ in range(EACH_AN_HOUR + 2):
            if not self._send_next():
                break

    def _ask(self, p: Any) -> Any:
        """The tool's answer, "down" when it does not answer, or None when it can't be used this time."""
        try:
            doc = self.caller.needs_alone(p.registration)
        except PluginError as e:
            return "down" if e.plain in (TOO_SLOW, "it did not answer") else None
        except Exception as e:  # noqa: BLE001 - one tool never stops the look
            log.warning("Tell me could not ask %s (%s)", p.id, e.__class__.__name__)
            return None
        return doc if isinstance(doc, dict) and isinstance(doc.get("items"), list) else None

    def _note(self, d: dict[str, Any], gen: int, here: list[Any], answers: dict[str, Any], now: float) -> None:
        """What the tools said, put beside what is known. The first answer of a tool after Tell me went on is where it starts: not told."""
        if not d["on"] or d["gen"] != gen:
            return   # turned off, or off and on, while the tools were answering
        held = self._quiet(d, now) or (d["looked"] > 0 and now - d["looked"] > BREAK_SECONDS)
        d["looked"] = now
        d["tools"] = {p.id: d["tools"][p.id] for p in here if p.id in d["tools"]}
        d["pending"] = [i for i in d["pending"] if i["from"] in {p.id for p in here}]
        for p in here:
            if not p.usable:
                continue
            answer, new = answers.get(p.id), p.id not in d["tools"]
            t = d["tools"].setdefault(p.id, {"seen": None, "miss": 0, "next": 0})
            if p.state == "down" or answer == "down":
                t["miss"] = 2 if new else min(t["miss"] + 1, 3)   # not answering when Tell me went on is nothing new
                if not new and t["miss"] == 2:
                    d["pending"].append({"from": p.id, "tool_name": TIDEWATER, "key": SILENT, "kind": SILENT, "title": _line(p.program, 80), "why": "",
                                         "one": OWN_KINDS[SILENT]["one"], "many": OWN_KINDS[SILENT]["many"], "held": held})
                continue
            t["miss"] = 0
            d["pending"] = [i for i in d["pending"] if (i["from"], i["key"]) != (p.id, SILENT)]   # it is back
            if isinstance(answer, dict):
                self._items(d, p, t, answer, held, now)

    def _items(self, d: dict[str, Any], p: Any, t: dict[str, Any], answer: dict[str, Any], held: bool, now: float) -> None:
        says = p.manifest["needs_you"]
        # Asking must cost nothing: a tool that would ask AWS is asked as often as it reads anyway; one that did so unannounced, once a day.
        t["next"] = now + says["every_minutes"] * 60 - 30 if says["asks_aws"] else now + 86400 if answer.get("asked_aws") is True else 0
        kinds = {k["key"]: k for k in says["kinds"]}
        first, seen, there = t["seen"] is None, t["seen"] or {}, set()
        for i in answer["items"][:MAX_ITEMS]:
            if not isinstance(i, dict) or not isinstance(i.get("id"), str) or not i["id"]:
                continue
            key = hashlib.sha256(i["id"].encode("utf-8", "replace")).hexdigest()[:20]
            if key in there:
                continue
            there.add(key)
            k = kinds.get(i["kind"]) if isinstance(i.get("kind"), str) else None
            if key not in seen and not first:
                d["pending"].append({"from": p.id, "tool_name": p.name, "key": key, "kind": f"{p.id}.{k['key']}" if k else OTHER,
                                     "one": (k or OWN_KINDS[OTHER])["one"], "many": (k or OWN_KINDS[OTHER])["many"],
                                     "title": _line(i.get("title"), 160), "why": _line(i.get("why"), 240), "held": held})
            seen[key] = now
        t["seen"] = dict(sorted(((k, at) for k, at in seen.items() if now - at < FORGET_SECONDS), key=lambda x: -x[1])[:MAX_SEEN])
        d["pending"] = [i for i in d["pending"] if i["from"] != p.id or i["key"] in there or i["key"] == SILENT]   # done meanwhile: not told

    # ------------------------------------------------------------ when, and how many at once

    @staticmethod
    def _local(d: dict[str, Any], now: float) -> datetime:
        zone = ZONES[d["choices"]["zone"]]
        return datetime.fromtimestamp(now, timezone.utc if zone == "UTC" else ZoneInfo(zone))

    @staticmethod
    def _in_quiet(c: dict[str, Any], h: int) -> bool:
        a, b = c["quiet_from"], c["quiet_until"]
        return c["quiet"] and (a <= h < b if a < b else h >= a or h < b)

    def _quiet(self, d: dict[str, Any], now: float) -> bool:
        return self._in_quiet(d["choices"], self._local(d, now).hour)

    def _next(self, d: dict[str, Any], now: float) -> list[dict[str, Any]]:
        """What goes into the next message, now; nothing when none is due."""
        c, trouble, local = d["choices"], d["trouble"], self._local(d, now)
        d["stamps"] = [s for s in d["stamps"] if 0 <= now - s < 3600]
        d["pending"] = [i for i in d["pending"] if i["kind"] in c["kinds"]]   # what is not picked is on Home, as always
        some = d["pending"]
        if trouble and not some and not trouble["stopped"]:
            d["trouble"] = trouble = None   # nothing waits any more
        if trouble and (trouble["stopped"] or now < trouble["next"]):
            return []
        if self._quiet(d, now):
            some = [i for i in some if c["through"] and i["kind"].partition(".")[2].startswith("risky")] if c["often"] != "day" else []
        if not some or trouble:
            return some
        if c["often"] == "day":
            due = c["quiet_until"] if self._in_quiet(c, c["at"]) else c["at"]
            today = local.date().isoformat()
            if local.hour < due or d["last_day"] == today:
                return []
            d["last_day"] = today
            return some
        n = len(d["stamps"])
        if c["often"] == "hour":
            return some if n == 0 else []
        if n > EACH_AN_HOUR:
            return []
        waited = [i for i in some if i["held"]]
        return some if n == EACH_AN_HOUR else waited or some[:1]

    def _claim(self, d: dict[str, Any]) -> dict[str, Any] | None:
        now = self.clock()
        if not d["on"] or d["out"]:
            return None
        items = self._next(d, now)
        if not items:
            return None
        if d["trouble"]:
            row = d["trouble"]["row"]
        else:
            row = d["row"] = d["row"] + 1
        gone = {(i["from"], i["key"]) for i in items}
        d["pending"] = [i for i in d["pending"] if (i["from"], i["key"]) not in gone]
        d["stamps"].append(now)
        d["out"] = {"row": row, "at": now, "gen": d["gen"], "items": items, "parts": parts_of(items, d["choices"]), "word": secrets.token_hex(8)}
        return d["out"]

    def _send_next(self) -> bool:
        """One message, if one is due. True when it went out and there may be more."""
        out = self._change(self._claim)
        if out is None:
            return False
        failed: NotSent | None = None
        try:
            self._send(self._place(), *message(out["parts"]))
        except NotSent as e:
            failed = e
        except Exception as e:  # noqa: BLE001 - whatever it was, the note must be cleared; its words are not logged
            log.warning("a message of Tell me failed (%s)", e.__class__.__name__)
            failed = NotSent("silent", maybe=True)
        self._change(lambda d: self._finish(d, out, failed))
        return failed is None

    @staticmethod
    def _send(place: dict[str, Any], subject: str, body: str) -> None:
        if place["place"] == "email":
            tell_send.mail(place["where"], place["secret"], subject, body)
        else:
            tell_send.channel(place["place"], place["secret"], body)

    def _finish(self, d: dict[str, Any], out: dict[str, Any], failed: NotSent | None) -> None:
        mine = d["out"] is not None and d["out"]["word"] == out["word"]
        if not mine:
            return   # another console took this one for stopped and has written it down
        d["out"], now = None, self.clock()
        row = {"id": out["row"], "at": out["at"], "test": False, "parts": out["parts"], "result": "sent", "why": ""}
        same = d["on"] and d["gen"] == out["gen"]
        if failed is None:
            d["trouble"] = None
        elif failed.maybe:
            row.update(result="maybe", why=MAYBE)
            d["trouble"] = None
            log.warning("a message of Tell me may not have arrived (%s)", failed.why)
        else:
            tries = (d["trouble"]["tries"] if d["trouble"] else 0) + 1
            stopped = failed.why in tell_send.STOPS or failed.why == "file"
            seen = stopped or tries >= TRIES
            row.update(result="failed" if seen or not same else "trying", why=why_words(failed.why, d["choices"]["place"]))
            d["stamps"] = [s for s in d["stamps"] if s != out["at"]]
            if same:
                back = {(i["from"], i["key"]) for i in d["pending"]}
                d["pending"] = [i for i in out["items"] if (i["from"], i["key"]) not in back] + d["pending"]
                d["trouble"] = {"row": out["row"], "tries": tries, "why": failed.why, "stopped": stopped, "seen": seen,
                                "next": now + (AGAIN_SECONDS if tries >= TRIES else LOOK_SECONDS - 30)}
            log.warning("a message of Tell me was not sent (%s %s), try %d", failed.why, failed.code, tries)
        self._put_row(row)

    def _recover(self) -> None:
        """A note of a send that nobody finished: its console stopped. It may have gone out, so it is not sent again."""
        def make(d: dict[str, Any]) -> None:
            out = d["out"]
            if out and not 0 <= self.clock() - out["at"] < CLAIM_SECONDS:
                if not any(r["id"] == out["row"] and r["result"] in ("sent", "maybe") for r in self.rows()):
                    self._put_row({"id": out["row"], "at": out["at"], "test": False, "parts": out["parts"], "result": "maybe", "why": MAYBE})
                d["out"] = d["trouble"] = None
        if self.read()["out"]:
            self._change(make)

    def start(self) -> None:
        """Look every five minutes in the background, and at once after a change."""
        def loop() -> None:
            self._wake.wait(FIRST_SECONDS)
            while True:
                self._wake.clear()
                try:
                    self.look()
                except Exception as e:  # noqa: BLE001 - never stop the loop
                    log.warning("Tell me's look failed (%s)", e.__class__.__name__)
                self._wake.wait(LOOK_SECONDS)
        threading.Thread(target=loop, name="tell-me", daemon=True).start()

    # ------------------------------------------------------------ the page

    def doc(self) -> dict[str, Any]:
        """What the page shows. Never the password or a channel's address."""
        d, rows, kinds = self.read(), self.rows(), self.kinds()
        known = {k["id"]: k for k in kinds}
        picked = [k for k in d["choices"]["kinds"] if k in known]
        suggested = [k for k in kinds if k["suggested"]]
        choices = {**d["choices"], "kinds": picked if d["where"] else [k["id"] for k in suggested]}
        trouble = d["trouble"] if d["trouble"] and d["trouble"]["seen"] else None
        last = next((r for r in reversed(rows) if r["result"] == "sent"), None)
        return {"example": False, "shows": "empty" if not rows else "wrong" if trouble else "normal", "set": bool(d["where"]), "on": d["on"], "went_off": bool(d.get("broken")), "choices": choices,
                "where": d["where"], "zones": list(ZONES), "kinds": len(kinds), "suggested": suggested, "picked": [known[k] for k in picked[:4]],
                "not_sent": 1 if trouble else 0, "last": _when(last["at"]) if last else None, "changed": d["changed"], "reads": self.reads(),
                **({"why": why_words(trouble["why"], d["choices"]["place"]), "why_key": trouble["why"], "stopped": trouble["stopped"]} if trouble else {})}

    def change(self, body: Any, person: dict[str, Any]) -> None:
        """Carry out what the page sent: on or off, the choices, forget, or the place a test went out to. Refused: nothing was changed."""
        if not isinstance(body, dict) or not body or set(body) - {"on", "choices", "forget", "use"}:
            raise Refused("Send some of {on, choices, forget, use}.")
        choices = body.get("choices", {})
        if not isinstance(choices, dict) or any(k != "kinds" and (k not in CHECKS or not CHECKS[k](v)) for k, v in choices.items()):
            raise Refused("One of your choices can’t be used. Reload the page and pick again.")
        if any(not isinstance(body.get(k, True), bool) for k in ("on", "forget")):
            raise Refused("Say true or false.")
        kinds = {k["id"] for k in self.kinds()}
        if "kinds" in choices and not (isinstance(choices["kinds"], list) and all(isinstance(k, str) and k in kinds for k in choices["kinds"])):
            raise Refused("Tidewater doesn’t know that kind of message.")
        place = self._take(body["use"], person) if "use" in body else None

        def make(d: dict[str, Any]) -> str:
            if body.get("forget"):
                state.remove(self.place_path)
                d.pop("broken", None)
                d.update({**_new(), "gen": d["gen"] + 1, "row": d["row"], "out": d["out"], "stamps": d["stamps"]})
                return "forgotten"
            new = {**d["choices"], **choices}
            new["kinds"] = list(dict.fromkeys([*new["kinds"], *(k for k in d["choices"]["kinds"] if k not in kinds)]))   # a tool that is away keeps its own
            if new["quiet"] and new["quiet_from"] == new["quiet_until"]:
                raise Refused("Quiet hours start and end at the same time. Change one of them.")
            try:
                self._local({"choices": new}, 0)
            except (OSError, ValueError, KeyError):   # ZoneInfoNotFoundError is a KeyError: a computer without the list of time zones
                raise Refused("This computer doesn’t know that time zone. Pick UTC.") from None
            if new["place"] != (place["place"] if place else d["choices"]["place"]) or (body.get("on") and not (place or d["where"])):
                raise Refused("Send a test first.")
            if place:
                state.write(self.place_path, place)
                d["where"], d["trouble"] = place["where"], None
                d.pop("broken", None)
            d["choices"] = new
            if "on" in body and body["on"] != d["on"]:
                # What needs somebody already is not told: the next look starts afresh.
                now = self.clock()
                local = self._local({"choices": new}, now)
                d.update(on=body["on"], gen=d["gen"] + 1, tools={}, pending=[], trouble=None, looked=0.0,
                         last_day=local.date().isoformat() if local.hour >= new["at"] else "")
                return "on" if body["on"] else "off"
            return "changed"

        def noted(d: dict[str, Any]) -> str:
            what = make(d)
            d["changed"] = {"by": _line(person.get("name"), 80), "when": _when(self.clock())}
            return what
        log.info("Tell me: %s", self._change(noted))   # never where to, and never who
        if body.get("forget"):
            with self._lock:
                self._tried.clear()   # what was tried is forgotten too
        self._wake.set()

    def pick(self, kind: str, on: Any, person: dict[str, Any]) -> None:
        """One kind of message on or off."""
        if not isinstance(on, bool) or kind not in {k["id"] for k in self.kinds()}:
            raise Refused("Tidewater doesn’t know that kind of message.")

        def make(d: dict[str, Any]) -> None:
            if not d["where"]:
                raise Refused("Set up Tell me first.")
            kept = [k for k in d["choices"]["kinds"] if k != kind]
            d["choices"]["kinds"] = [*kept, kind] if on else kept
            d["changed"] = {"by": _line(person.get("name"), 80), "when": _when(self.clock())}
        self._change(make)

    # ------------------------------------------------------------ the test

    def typed(self, body: dict[str, Any]) -> dict[str, Any]:
        """What was typed, as it is kept. A refusal never repeats any of it."""
        place, t = body.get("place"), body.get("typed")
        if set(body) - {"place", "typed", "home", "plain"} or place not in PLACES or not isinstance(t, dict) \
                or any(not isinstance(v, str) or len(v) > tell_send.MAX_ADDRESS for v in t.values()) \
                or any(not isinstance(body.get(k, False), bool) for k in ("home", "plain")):
            raise Refused("Enter the address that messages should go to.")
        if place != "email":
            address = t.get(place, "").strip()
            problem = tell_send.channel_problem(place, address)
            if problem:
                raise Refused(problem)
            return {"place": place, "where": {}, "secret": address}
        w = {k: t.get(k, "").strip() for k in MAIL_FIELDS}
        for key, words in (("to", "Type the email address to send to."), ("from", "Type the email address to send from.")):
            if not tell_send.MAIL.fullmatch(w[key]):
                raise Refused(words)
        if not tell_send.HOST.fullmatch(w["server"]):
            raise Refused("Type the name of your mail server.")
        if w["port"] not in tell_send.PORTS:
            raise Refused("Pick port 587 or 465.")
        if not w["user"] or len(w["user"]) > 254 or not w["user"].isprintable():
            raise Refused("Enter the name you sign in with.")
        password = t.get("pass", "")
        if not password or len(password) > 500 or not password.isprintable():
            raise Refused("Type the password.")
        return {"place": place, "where": {**w, "home": body.get("home") is True, "plain": body.get("plain") is True}, "secret": password}

    def test(self, body: Any, person: dict[str, Any]) -> dict[str, Any]:
        """Send a test to what was typed, or with an empty body to the place that is set. {took: true, use: word}: the word turns that
        place on."""
        if not isinstance(body, dict):
            raise Refused("Enter the address that messages should go to.")
        fresh_one = self.typed(body) if body else None
        if fresh_one is None and not self.read()["where"]:
            raise Refused("Enter the address that messages should go to.")
        now = self.clock()
        with self._lock:
            self._tests = [t for t in self._tests if 0 <= now - t < TEST_SECONDS]
            if len(self._tests) >= TESTS:
                raise Refused("Too many tests. Wait ten minutes.")
            self._tests.append(now)
        name = (fresh_one or self.read()["choices"])["place"]   # before the lock: a file that can't be read must not leave it taken
        if not self._one_test.acquire(blocking=False):
            raise Refused("Another test is still being sent. Wait until it is done.")
        try:
            place = fresh_one or self._place()
            logs.hold(place["secret"])
            self._send(place, *TEST)
        except NotSent as e:
            log.info("a test of Tell me was not sent (%s %s)", e.why, e.code)
            return {"took": False, "why": why_words(e.why, name), "why_key": e.why, "code": e.code}
        finally:
            self._one_test.release()

        def make(d: dict[str, Any]) -> None:
            d["row"] += 1
            self._put_row({"id": d["row"], "at": now, "test": True, "parts": [], "result": "sent", "why": ""})
            if fresh_one is None:
                d["trouble"] = None   # it works again: the next look sends what waits, in one message
        self._change(make)
        if fresh_one is None:
            self._wake.set()
            return {"took": True}
        word = secrets.token_urlsafe(24)
        with self._lock:
            self._tried = {w: x for w, x in self._tried.items() if now - x["at"] < TRIED_SECONDS and x["by"] != person["id"]}
            self._tried[word] = {"at": now, "by": person["id"], "place": fresh_one}
        return {"took": True, "use": word}

    def _take(self, word: Any, person: dict[str, Any]) -> dict[str, Any]:
        """What a test of this very person went out to. Kept until it is replaced or too old, as the change after it can still be refused."""
        with self._lock:
            found = self._tried.get(word) if isinstance(word, str) else None
        if found is None or found["by"] != person["id"] or self.clock() - found["at"] >= TRIED_SECONDS:
            raise Refused("Send a test first.")
        return found["place"]

    # ------------------------------------------------------------ the lists

    def kind_list(self, q: str, show: str, page: int) -> dict[str, Any]:
        """One page of the kinds of message, and the tool that does not answer now, if there is one."""
        d = self.read()
        on = set(d["choices"]["kinds"])
        silent = {p.name: p.program for p in self.registry.plugins() if p.usable and (p.state == "down" or d["tools"].get(p.id, {}).get("miss", 0) >= 2)}
        rows = [{**k, "on": k["id"] in on, "mute": k["tool"] in silent} for k in self.kinds()]
        return {**kinds_page(rows, q, show, page), "silent_tool": next(iter(silent.values()), None), "silent_on": SILENT in on}

    def messages(self, q: str, show: str, page: int) -> dict[str, Any]:
        """One page of the messages that were sent or tried, the newest first."""
        rows = [{"id": r["id"], "when": _when(r["at"]), "test": r["test"], "parts": r["parts"], "failed": r["result"] == "failed",
                 **({"state": r["result"], "why": r["why"]} if r["result"] != "sent" else {})} for r in reversed(self.rows())]
        return messages_page(rows, lambda m: "state" not in m, q, show, page)


def build_router(tell: TellMe, who: Who, team_role: str) -> APIRouter:
    """The routes, for the console team only."""
    r = APIRouter()

    team = guard.has(team_role)

    def refused(request: Request) -> JSONResponse | None:
        return guard.refusal(request, who, team, TEAM_ONLY)

    async def act(request: Request, make: Callable[[Any, dict[str, Any]], Any]) -> Any:
        person = guard.allowed(request, who, team, TEAM_ONLY)
        if isinstance(person, JSONResponse):
            return person
        try:
            body = await read_json(request, 20_000)
            return await run_in_threadpool(make, body, person) or await run_in_threadpool(tell.doc)
        except Unreadable as e:
            return JSONResponse({"error": e.words}, status_code=e.status)
        except Refused as e:
            return JSONResponse({"error": str(e)}, status_code=422)
        except OSError as e:
            log.warning("Tell me could not be saved (%s)", e.__class__.__name__)
            return JSONResponse({"error": "Tidewater could not save this on the computer it runs on."}, status_code=500)

    @r.get(AT)
    def get(request: Request) -> Any:
        return refused(request) or tell.doc()

    @r.put(AT)
    async def put(request: Request) -> Any:
        return await act(request, tell.change)

    @r.post(AT + "/test")
    async def test(request: Request) -> Any:
        return await act(request, tell.test)

    @r.get(AT + "/kinds")
    def kinds(request: Request) -> Any:
        return refused(request) or tell.kind_list(*listed(request))

    @r.put(AT + "/kinds/{kind}")
    async def pick(kind: str, request: Request) -> Any:
        return await act(request, lambda b, person: tell.pick(kind, b.get("on") if isinstance(b, dict) else None, person))

    @r.get(AT + "/sent")
    def sent(request: Request) -> Any:
        return refused(request) or tell.messages(*listed(request))

    return r
