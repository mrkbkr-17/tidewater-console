"""Settings > Tell me, with made-up data: the sample console's only. NOTHING IS SENT, and nothing here can send.

A real console answers these addresses, all but the last, in tell_me.py, which does send; what both need is in tell_me_parts.py. Here the pages can be
tried as usual, empty and with something wrong. What is kept, in memory and until the sample stops, is the choices: which kinds, how often, quiet hours, how much a
message says, and email, Slack or Teams by name. An address, a server's name or a password is refused, not kept: the form's fields stay in
the browser, and what the page shows afterwards is made up here.

    GET  /api/v1/settings/tell-me            on or off, the choices, the last message (console team)
    PUT  /api/v1/settings/tell-me            some of {on, choices, forget}
    GET  /api/v1/settings/tell-me/kinds      ?q= &show=all|on|off &page=
    PUT  /api/v1/settings/tell-me/kinds/ID   {on: true|false}
    GET  /api/v1/settings/tell-me/sent       ?q= &show=all|ok|bad|test &page=
    PUT  /api/v1/settings/tell-me/shows      {shows: normal|empty|wrong}  what the sample shows
"""

from __future__ import annotations

import datetime as dt
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from .guard import Who, has, refusal
from .ledger import LEDGER_NAME
from .limits import Unreadable, read_json
from .tell_me_parts import AT, CHECKS, TEAM_ONLY, ZONES, Refused, kinds_page, listed, messages_page, when
from .tell_me_parts import fresh as _none_picked

SHOWS = ("normal", "empty", "wrong")
SUGGESTED = ("budget", "backup", "risky")
MUTE = "Amazon EC2"     # the tool that does not answer when something is wrong
# Made up, and the same whatever was typed.
MADE_UP = {"server": "mail.example.com", "port": "587", "from": "tidewater@example.com", "to": "me@example.com"}

# id, tool, what happens, how a message says one, and more; a thing's name, a person, an amount
_KINDS = (
    ("budget", LEDGER_NAME, "Likely over budget", "likely over budget", "likely over budget", "garden", "", "about $212 of $200"),
    ("backup", "Amazon S3", "A backup failed", "failed backup", "failed backups", "photo-archive", "", ""),
    ("risky", "CloudTrail", "A risky change was made", "risky change", "risky changes", "port 22 on orders-api", "Sam", ""),
    ("silent", "Tidewater", "A tool stopped answering", "tool stopped answering", "tools stopped answering", "Glue", "", ""),
    ("jump", LEDGER_NAME, "Costs went up suddenly", "sudden rise", "sudden rises", "maps", "", "$38 more than usual"),
    ("nobudget", LEDGER_NAME, "A project has no budget", "project without a budget", "projects without a budget", "book-club", "", ""),
    ("port", "Amazon EC2", "A server is open to the internet", "server open to the internet", "servers open to the internet", "orders-api", "", ""),
    ("full", "Amazon EC2", "A disk is almost full", "disk almost full", "disks almost full", "report-builder", "", ""),
    ("stop", "Amazon EC2", "A server did not stop at its time", "server did not stop", "servers did not stop", "batch-worker", "", "about $2 a day"),
    ("public", "Amazon S3", "A bucket is open to everyone", "bucket open to everyone", "buckets open to everyone", "museum-map", "", ""),
    ("run", "Glue", "A run failed", "failed run", "failed runs", "nightly-tidy", "", ""),
    ("long", "Glue", "A run goes on too long", "run going on too long", "runs going on too long", "song-lists", "", "about $4 so far"),
    ("space", "Redshift", "A warehouse is almost full", "warehouse almost full", "warehouses almost full", "reading-room", "", ""),
    ("slow", "Redshift", "A question has run for an hour", "long question", "long questions", "reading-room", "Robin", ""),
    ("ai", "Bedrock", "Close to its monthly limit", "monthly limit almost reached", "monthly limits almost reached", "recipe-search", "", "$46 of $50"),
    ("trail", "CloudTrail", "The record of changes stopped", "record of changes stopped", "records of changes stopped", "main record", "", ""),
    ("yes", "Tidewater", "A change waits for your yes", "change waiting for a yes", "changes waiting for a yes", "resize reading-room", "Robin", ""),
    ("update", "Tidewater", "An update is ready", "update ready", "updates ready", "", "", ""),
)
KINDS = [dict(zip(("id", "tool", "title", "one", "many", "thing", "who", "money"), k, strict=True)) for k in _KINDS]
BY_ID = {k["id"]: k for k in KINDS}
# What a real console says of tools that read AWS while it is on; made up here, as nothing is asked.
READS = [{"id": i, "tool": t, "every_minutes": m} for i, t, m in (("ec2", "Amazon EC2", 60), ("redshift", "Amazon Redshift", 1440), ("cloudtrail", "AWS CloudTrail", 60))]

MANY = 2316
TIMES = ("20:10", "18:05", "16:20", "13:45", "11:30", "09:15", "07:00")


def sent(today: dt.date) -> list[dict[str, Any]]:
    """The made-up messages, the newest first: yesterday's at the top. Only counts and tool names, as in the first setup."""
    out: list[dict[str, Any]] = []
    for i in range(MANY):
        day = today - dt.timedelta(days=1 + i // 7)
        a, b = ("backup", "budget", "risky")[i * 5 % 3], ("risky", "backup", "budget")[i * 7 % 3]
        test = i == MANY - 1 or i % 400 == 37
        parts = [(a, 1), (b, 1)] if a != b and i % 4 == 1 else [(a, 2 if i % 11 == 3 else 1)]
        lines = [{"tool": BY_ID[k]["tool"], "n": n, "words": BY_ID[k]["many" if n > 1 else "one"]} for k, n in parts]
        out.append({"id": i, "when": when(day, TIMES[i % 7]), "test": test,
                    "parts": [] if test else lines})
    return out


def fresh() -> dict[str, Any]:
    """The choices nobody has changed yet, with the suggested kinds picked."""
    return {**_none_picked(), "kinds": list(SUGGESTED)}


def _known_kinds(v: Any) -> bool:
    return isinstance(v, list) and len(v) <= len(KINDS) and all(isinstance(k, str) and k in BY_ID for k in v)


_CHECKS: dict[str, Callable[[Any], bool]] = {**CHECKS, "kinds": _known_kinds}


class TellMe:
    """The state of the made-up page: what it shows, whether it is on, and the choices."""

    def __init__(self, today: Callable[[], dt.date] = lambda: dt.datetime.now(dt.timezone.utc).date()) -> None:
        self.today = today
        self.show("normal")

    def show(self, shows: str) -> None:
        """Starts over as usual, empty or with something wrong."""
        self.shows = shows
        self.choices = fresh()
        self.set = self.on = shows != "empty"

    @property
    def wrong(self) -> bool:
        """Whether messages do not arrive now. Not while it is off."""
        return self.shows == "wrong" and self.on

    def doc(self) -> dict[str, Any]:
        """What the page shows."""
        rows = [] if self.shows == "empty" else sent(self.today())[:3]
        picked = self.choices["kinds"]
        return {"example": True, "shows": self.shows, "set": self.set, "on": self.on, "choices": self.choices, "made_up": MADE_UP,
                "zones": list(ZONES), "kinds": len(KINDS), "suggested": [BY_ID[k] for k in SUGGESTED],
                "picked": [BY_ID[k] for k in picked[:4]], "not_sent": 2 if self.wrong else 0,
                "reads": READS,
                "last": (rows[2] if self.wrong else rows[0])["when"] if rows else None}

    def change(self, body: Any) -> None:
        """Some of the choices, all or nothing. A field that is not a choice is refused: no address or password gets in."""
        if not isinstance(body, dict) or not body or set(body) - {"on", "choices", "forget"}:
            raise Refused("Send some of {on, choices, forget}. The sample keeps nothing else.")
        choices = body.get("choices", {})
        if not isinstance(choices, dict) or any(k not in _CHECKS or not _CHECKS[k](v) for k, v in choices.items()):
            raise Refused("The sample keeps only the choices of this page, and no address or password.")
        if any(not isinstance(body.get(k, True), bool) for k in ("on", "forget")):
            raise Refused("Say true or false.")
        new = {**self.choices, **choices}
        new["kinds"] = list(dict.fromkeys(new["kinds"]))
        if new["quiet"] and new["quiet_from"] == new["quiet_until"]:
            raise Refused("Quiet hours start and end at the same time. Change one of them.")
        if body.get("forget"):
            self.set, self.on, self.choices = False, False, fresh()
        else:
            self.choices = new
            if "on" in body:
                self.on = body["on"]
                self.set = self.set or self.on
        # What the page sends after a test that arrived: another place alone, or the whole form with the switch on.
        set_up = set(choices) == {"place"} or ("place" in choices and body.get("on") is True)
        if (set_up or body.get("forget")) and self.shows == "wrong":
            self.shows = "normal"

    def pick(self, kind: str, on: Any) -> None:
        """Switches one kind of message on or off."""
        if kind not in BY_ID or not isinstance(on, bool):
            raise Refused("Tidewater doesn’t know that kind of message.")
        kept = [k for k in self.choices["kinds"] if k != kind]
        self.choices = {**self.choices, "kinds": [*kept, kind] if on else kept}

    def kinds(self, q: str, show: str, page: int) -> dict[str, Any]:
        """One page of the kinds of message, each with whether it is on."""
        on = set(self.choices["kinds"])
        rows = [{**k, "on": k["id"] in on, "suggested": k["id"] in SUGGESTED, "mute": self.shows == "wrong" and k["tool"] == MUTE} for k in KINDS]
        return {**kinds_page(rows, q, show, page), "silent_tool": MUTE if self.shows == "wrong" else None,
                "silent_on": "silent" in on}

    def messages(self, q: str, show: str, page: int) -> dict[str, Any]:
        """One page of the messages that went out."""
        rows = [] if self.shows == "empty" else [{**m, "failed": self.shows == "wrong" and m["id"] < 2} for m in sent(self.today())]
        return messages_page(rows, lambda m: not m["failed"], q, show, page)


def build_router(state: TellMe, who: Who, team_role: str) -> APIRouter:
    """The addresses above. who: the person signed in, or None; team_role: the role it takes."""
    r = APIRouter()

    def refused(request: Request) -> JSONResponse | None:
        return refusal(request, who, has(team_role), TEAM_ONLY)

    async def change(request: Request, make: Callable[[Any], None]) -> Any:
        no = refused(request)
        if no:
            return no
        try:
            make(await read_json(request, 20_000))
        except Unreadable as e:
            return JSONResponse({"error": e.words}, status_code=e.status)
        except Refused as e:
            return JSONResponse({"error": str(e)}, status_code=422)
        return state.doc()

    @r.get(AT)
    def tell_me(request: Request) -> Any:
        return refused(request) or state.doc()

    @r.put(AT)
    async def put(request: Request) -> Any:
        return await change(request, state.change)

    @r.get(AT + "/kinds")
    def kinds(request: Request) -> Any:
        return refused(request) or state.kinds(*listed(request))

    @r.put(AT + "/kinds/{kind}")
    async def pick(kind: str, request: Request) -> Any:
        return await change(request, lambda b: state.pick(kind, b.get("on") if isinstance(b, dict) else None))

    @r.get(AT + "/sent")
    def messages(request: Request) -> Any:
        return refused(request) or state.messages(*listed(request))

    @r.put(AT + "/shows")
    async def shows(request: Request) -> Any:
        def make(b: Any) -> None:
            if not isinstance(b, dict) or b.get("shows") not in SHOWS:
                raise Refused("Say normal, empty or wrong.")
            state.show(b["shows"])
        return await change(request, make)

    return r
