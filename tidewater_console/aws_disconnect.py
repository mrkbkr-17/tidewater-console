"""Settings > AWS connection: each tool that connects to AWS, and Turn off for now and Disconnect, one tool at a time.

    GET  /api/v1/settings/aws/tools                       every tool that connects to AWS, and where each stands
    POST /api/v1/settings/aws/tools/<tool>/pause          the tool stops using AWS; this computer keeps its key
    POST /api/v1/settings/aws/tools/<tool>/resume         it uses AWS again, with the key that was kept
    POST /api/v1/settings/aws/tools/<tool>/disconnect     take this computer's sign-in for that one tool away (nothing in AWS)
    POST /api/v1/settings/aws/tools/<tool>/stack-deleted  {account, region, stack}: the person says it is deleted

For the console team only. A disconnect asks and changes the named tool alone: no other tool is called, restarted or
forgotten. There is no way to disconnect several at once.

What connecting made in AWS is one stack for each tool. Only its owner deletes it, on AWS's own page: the console gives the
address of that page and never deletes anything in AWS itself. Disconnecting takes away this computer's sign-in and keys for
the tool, so it cannot sign in again even while the stack is still there. What the tool looks after in AWS stays.

"Off for now" is the tool's own state, kept by the tool: the console only asks for it and shows it. A tool from before it
sends no `state` and is never offered it.

The console needs two calls from a tool (`Leave`), and two more from one that can be turned off for now. The tool runs as its own service and holds this computer's key, so on
a real install `OverTools` lists every tool with the setup step "aws-connect" (S3) or "turn-on" (EC2, Redshift) and asks it
over HTTP, for the person whose request it is (`Service`: POST /v1/setup/connect/where, /pause, /resume and /disconnect,
docs/tool-steps.md); `FromTool` fits those answers to the calls. `StandIn` answers with made-up values and reaches
nothing: sample mode uses it.

After a disconnect the tool no longer knows the stack, and the console cannot see whether it is deleted. `Left` keeps
which stack it was, one for each tool (aws-left.json in the state folder, owner-only), until the person says it is gone.
"""

from __future__ import annotations

import json
import logging
import re
import threading
from dataclasses import dataclass, field, replace
from functools import partial
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Callable, Protocol

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import guard
from .aws_link import ACCOUNT, REGION, STACK as A_STACK
from .aws_signin import A_REGION
from .firstrun.state import write_bytes
from .guard import Who
from .json_depth import read_small
from .limits import Unreadable, read_json
from .plugins.client import PluginError
from .plugins.text import own_sentence
from .tool_steps.connect import OLD_STACK, ROUTES, STACK, UNREADABLE
from .tool_steps.connect_step import STEP
from .tool_steps.progress import ProgressError

log = logging.getLogger("tidewater_console")

TURN_ON = "turn-on"        # the setup step of a tool with a role and a stack of its own (EC2, Redshift)
CONNECTS = (STEP, TURN_ON)
S3 = "buckets"             # whose stack a note without a tool is: only S3 could be disconnected when those were written
TEAM_ONLY = "Only the console team sees and changes the AWS connection."
TOO_OLD = "{name} can’t say whether this computer is connected to AWS. Update it, then open this page again."
NOT_YET = "{name}: it has not answered yet"
NOT_USED = "{name}: the console can’t use this version of it, so it was not asked"
NOT_KEPT = "The console could not save that. Try again."
NO_PAUSE = "{name} can’t be turned off for now in this version. Update it, then open this page again."
NO_SUCH_TOOL = "That tool is not plugged in any more, or it does not connect to AWS."
DISCONNECT_SECONDS = 30.0   # the tool takes files away and drops the keys it holds: longer than the caller's usual wait
TURN_SECONDS = 30.0         # it drops the access it holds, or asks AWS once who it is
STATES = ("on", "paused", "left", "off")   # what `where` may say under state; anything else counts as not said
LEFT_FILE = "aws-left.json"
KEPT = ("account", "region", "link", "stack")
MAX_LEFT, MAX_BYTES = 40, 60_000
MAX_LINK, MAX_REGION = 500, 40   # AWS's own are about 250 and 14; with these, a full file stays below MAX_BYTES
MAX_SENTENCE = 500
# AWS's own page for a region's stacks, and nothing else: the address goes into a link someone presses.
AWS_PAGE = re.compile(rf"https://{A_REGION}\.console\.aws\.amazon\.com/cloudformation/home\?[ -~]*")


@dataclass(frozen=True)
class Where:
    """What this computer is connected to: the account, the region, and AWS's page with the stack."""

    account: str
    region: str
    link: str
    stack: str = OLD_STACK  # the name the tool says; tidewater from one that says none (connected before)
    paused: bool = field(default=False, compare=False)      # off for now: nothing is sent to AWS, the key is kept
    can_pause: bool = field(default=False, compare=False)   # the tool can be turned off for now (it sent `state`)
    deletes_read: bool = field(default=False, compare=False)    # its disconnect also deletes what it read from AWS (it says so)


class Refused(Exception):
    """Plain words for the person: nothing was changed."""

    def __init__(self, plain: str) -> None:
        super().__init__(plain)
        self.plain = plain


class Failed(OSError):
    """The tool tried and could not. plain: its own sentence, or "" when it sent none a person can read."""

    def __init__(self, plain: str = "") -> None:
        super().__init__("the tool could not disconnect")
        self.plain = plain


class Gone(Exception):
    """AWS refused the kept key: the stack was deleted or changed. The tool is still off for now."""


class CannotTell(Exception):
    """The tool gave no answer that can be used: it is not known whether this computer is connected."""

    def __init__(self, plain: str, details: str | None = None) -> None:
        super().__init__(plain)
        self.plain, self.details = plain, details


class Leave(Protocol):
    """What the console asks of a tool that connects to AWS."""

    def where(self) -> Where | None: ...     # None: this computer is not connected
    def forget(self) -> Where | None: ...    # take this computer's sign-in away; what it was connected to, or Refused
    # Only asked of a tool whose `where` says can_pause or paused:
    #   pause() -> None     stop using AWS and keep the key, or Refused or Failed: nothing changed
    #   resume() -> None    use AWS again with the kept key, or Gone, Refused or Failed: still off for now


class FromTool:
    """The tool's connect functions (connected, stack_link, disconnect, pause, resume) as the calls above."""

    def __init__(self, tool: Any, settings: Any = None) -> None:
        self.tool, self.settings = tool, settings
        self.read_deleted: bool | None = None   # after forget: whether what it read is deleted too; None: it said nothing

    def where(self) -> Where | None:
        """What the tool is connected to now, None when it is not."""
        found = self.tool.connected(self.settings)
        if found is None:
            return None
        stack = named(getattr(found, "stack", OLD_STACK))
        return Where(str(found.account), str(found.region), str(self.tool.stack_link(found.region, stack)), stack,
                     paused=getattr(found, "paused", False) is True, can_pause=getattr(found, "can_pause", False) is True,
                     deletes_read=getattr(found, "deletes_read", False) is True)

    def pause(self) -> None:
        """The tool stops using AWS and keeps its key."""
        self.tool.pause()

    def resume(self) -> None:
        """The tool uses AWS again, with the key it kept."""
        self.tool.resume()

    def forget(self) -> Where | None:
        """The tool deletes this computer's sign-in. What it was connected to, None when it was not; Refused with the tool's own sentence."""
        try:
            out = self.tool.disconnect(self.settings)
        except ValueError as e:     # the tool's own refusal, one plain sentence
            raise Refused(str(e)) from None
        self.read_deleted = out.get("read_deleted")
        was = out.get("was")
        return Where(str(was["account"]), str(was["region"]), str(out["link"]),
                     named(was.get("stack") or out.get("stack"))) if was else None


class Service:
    """The tool's three functions as FromTool wants them, asked of the tool's own service for one person's request."""

    def __init__(self, caller: Any, registration: dict[str, Any], person: dict[str, Any], name: str) -> None:
        self.caller, self.registration, self.person, self.name = caller, registration, person, name
        self.link = ""
        self.another_way = ""   # not connected by its stack, but signing in to AWS another way: the tool's sentence

    def _ask(self, call: str, timeout: float | None = None) -> dict[str, Any]:
        doc = self.caller.call(self.registration, "POST", ROUTES + call, self.person, {}, timeout=timeout)
        if not isinstance(doc, dict):
            raise CannotTell(f"{self.name}: {UNREADABLE}")
        return doc

    def _place(self, doc: Any) -> Any:
        """An account, a region and a stack's name, or CannotTell; the link is kept beside them."""
        account, region = (doc.get("account"), doc.get("region")) if isinstance(doc, dict) else (None, None)
        stack = doc.get("stack") if isinstance(doc, dict) else None
        if not (isinstance(account, str) and ACCOUNT.fullmatch(account) and isinstance(region, str) and len(region) <= MAX_REGION and REGION.fullmatch(region)
                and isinstance(stack, str) and A_STACK.fullmatch(stack)):
            raise CannotTell(f"{self.name}: {UNREADABLE}")
        self.link = doc["link"] if isinstance(doc.get("link"), str) else ""
        return SimpleNamespace(account=account, region=region, stack=stack)

    def connected(self, settings: Any = None) -> Any:
        """Where the tool stands: its account, region and stack, or None when it is not connected. CannotTell for every answer that does not
        say so clearly."""
        try:
            doc = self._ask("where")
        except PluginError as e:
            if e.status == 404 or (e.details or "").startswith("HTTP 405"):   # a tool from before this call: never read as "not connected"
                raise CannotTell(TOO_OLD.format(name=self.name)) from None
            raise CannotTell(f"{self.name}: {e.plain}", e.details) from None
        state = doc.get("state") if doc.get("state") in STATES else None
        if state == "paused":       # whatever `connected` says: the tool keeps its stack and sends nothing to AWS
            at = self._place(doc)
            at.paused, at.deletes_read = True, doc.get("deletes_read") is True
            return at
        if doc.get("connected") is False:
            self.another_way = own_sentence(doc.get("another_way"), MAX_SENTENCE) or ""
            return None
        if doc.get("connected") is not True:
            raise CannotTell(f"{self.name}: {UNREADABLE}")
        at = self._place(doc)
        at.can_pause, at.deletes_read = state == "on", doc.get("deletes_read") is True
        return at

    def stack_link(self, region: str, stack: str = OLD_STACK) -> str:
        """AWS's page with the stack, as the tool sent it with its last answer."""
        return self.link

    def _change(self, call: str, timeout: float) -> dict[str, Any]:
        """One call that changes something: the answer, or why it did not happen (ValueError: the tool's own refusal)."""
        try:
            return self._ask(call, timeout)
        except PluginError as e:
            if e.status == 409 and e.reason == "gone":
                raise Gone from None
            if 400 <= e.status < 500 and e.details is None:   # its own sentence: nothing was changed
                raise ValueError(e.plain) from None
            if (e.details or "").startswith("HTTP 5"):         # it tried and could not
                # Nothing but the code under Details: the plain words are the tool's own (plugins/client.py).
                raise Failed(e.plain if re.fullmatch(r"HTTP 5\d\d", e.details or "") else "") from None
            raise CannotTell(f"{self.name}: {e.plain}", e.details) from None

    def _turn(self, call: str, state: str) -> None:
        try:
            doc = self._change(call, TURN_SECONDS)
        except ValueError as e:
            raise Refused(str(e)) from None
        if doc.get("state") != state:
            raise CannotTell(f"{self.name}: {UNREADABLE}")

    def pause(self) -> None:
        """Refused, Failed or CannotTell unless the tool says it is off for now."""
        self._turn("pause", "paused")

    def resume(self) -> None:
        """Gone when AWS refused the kept key; else as pause."""
        self._turn("resume", "on")

    def disconnect(self, settings: Any = None) -> dict[str, Any]:
        """{was, link, read_deleted} for FromTool.forget. An answer that does not say what it was connected to counts as none."""
        doc = self._change("disconnect", DISCONNECT_SECONDS)
        if "was" not in doc:
            raise CannotTell(f"{self.name}: {UNREADABLE}")
        was = None if doc["was"] is None else vars(self._place(doc["was"]))
        return {"was": was, "link": self.link, "read_deleted": doc["read_deleted"] if isinstance(doc.get("read_deleted"), bool) else None}


@dataclass(frozen=True)
class Part:
    """One tool that connects to AWS. leave: its two calls; None: it cannot be asked, and `silent` says why.
    step: its setup step that connects it, where Connect leads. gone: called after its connection was taken away."""

    id: str
    name: str
    leave: Any = None
    silent: str = ""
    step: str = ""
    gone: Callable[[], None] = lambda: None


class OverTools:
    """A real install: the tools' own services are asked, for the person whose request it is.
    on_gone(tool, step): called after that tool's connection was taken away, with its own setup step."""

    def __init__(self, registry: Any, caller: Any, on_gone: Callable[[str, str], None] | None = None,
                 person: dict[str, Any] | None = None) -> None:
        self.registry, self.caller, self.on_gone, self.person = registry, caller, on_gone, person

    def asked_by(self, person: dict[str, Any]) -> OverTools:
        """The same tools, asked in this person's name: a tool answers its own admins only."""
        return OverTools(self.registry, self.caller, self.on_gone, person)

    def parts(self) -> list[Part]:
        """Every tool with a step that connects it to AWS; no tool is asked anything yet. One whose steps are not known
        is listed too: it may be connected, so it is never left out in silence."""
        out = []
        for p in self.registry.plugins():
            if p.registration is None:
                continue
            if p.manifest is None:
                out.append(Part(p.id, p.name, silent=(NOT_YET if p.waiting else NOT_USED).format(name=p.name)))
                continue
            steps = [s["id"] for s in p.manifest.get("setup_steps", []) if s["id"] in CONNECTS]
            if steps or p.manifest.get("setup_page"):
                out.append(Part(p.id, p.name, FromTool(Service(self.caller, p.registration, self.person or {}, p.name)),
                                step=steps[0] if steps else TURN_ON, gone=partial(self._gone, p.id, steps)))
        return out

    def _gone(self, tool: str, steps: list[str]) -> None:
        for step in steps if self.on_gone is not None else []:
            self.on_gone(tool, step)


def look_at(part: Part, left: Left | None = None) -> tuple[dict[str, Any], Where | None]:
    """Where one tool stands: state "connected" (can_pause: it can be turned off for now), "paused" (off for now),
    "not-connected" or "no-answer" (with why). Unless it is connected or paused, `left` is the stack it was disconnected from, while nobody has said that it is deleted. Never raises."""
    row: dict[str, Any] = {"tool": part.id, "name": part.name, **({"step": part.step} if part.step else {})}
    note = left.read().get(part.id) if left is not None else None
    behind = {"left": stack_of(note)} if note is not None else {}
    if part.leave is None:
        return {**row, "state": "no-answer", "error": part.silent, **behind}, None
    try:
        at = part.leave.where()
    except CannotTell as e:
        return {**row, "state": "no-answer", "error": e.plain, **({"details": e.details} if e.details else {}), **behind}, None
    except Exception as e:  # noqa: BLE001  (one tool's fault never hides the others)
        log.warning("disconnect from AWS: a tool could not be asked (%s)", type(e).__name__)
        return {**row, "state": "no-answer", "error": f"{part.name}: {UNREADABLE}", **behind}, None
    if at is None:
        other = getattr(getattr(part.leave, "tool", None), "another_way", "")
        rest = {"read_deleted": False} if left is not None and part.id in left.rest else {}
        return {**row, "state": "not-connected", **({"another_way": other} if other else {}), **rest, **behind}, None
    if left is not None:
        left.rest.discard(part.id)      # connected again: what it reads now is its own
    return {**row, **in_use(at)}, at


def in_use(at: Where) -> dict[str, Any]:
    """The state and the stack of a tool that has one in use, or kept while it is off for now."""
    return {"state": "paused" if at.paused else "connected", **stack_of(at), **({"can_pause": True} if at.can_pause and not at.paused else {}),
            **({"deletes_read": True} if at.deletes_read else {})}


def attempt(part: Part, do: Callable[[], Any]) -> tuple[str, dict[str, Any]]:
    """Ask the tool for one change: "" when it said yes, else "failed" (error: the tool's own sentence, when it sent
    one), "gone" or "no-answer", with what to say. Never raises."""
    try:
        do()
        return "", {}
    except Gone:
        return "gone", {}
    except Refused as e:
        return "failed", {"error": e.plain}
    except OSError as e:
        return "failed", {"error": plain} if (plain := getattr(e, "plain", "")) else {}
    except CannotTell as e:
        return "no-answer", {"error": e.plain, **({"details": e.details} if e.details else {})}
    except Exception as e:  # noqa: BLE001
        log.warning("AWS connection: a tool's answer could not be used (%s)", type(e).__name__)
        return "no-answer", {"error": f"{part.name}: {UNREADABLE}"}


def turn(part: Part, left: Left | None, off: bool) -> dict[str, Any]:
    """Turn one tool off for now (off), or on again with the key it kept. The answer is where it stands now, with result:
    "paused" or "connected" (done), "gone" (AWS refused the kept key; still off for now), "failed", "no-answer" or
    "was-not-connected". Turned off once more, the tool is asked all the same; one that is on already is not. Never raises."""
    row, at = look_at(part, left)
    if at is None:
        return {**row, "result": "was-not-connected" if row["state"] == "not-connected" else "no-answer"}
    if off and not (at.paused or at.can_pause):
        return {**row, "result": "failed", "error": NO_PAUSE.format(name=part.name)}
    if not off and not at.paused:
        return {**row, "result": "connected"}
    wanted = "paused" if off else "connected"
    why, said = attempt(part, part.leave.pause if off else part.leave.resume)
    if not why:
        row = {**{k: v for k, v in row.items() if k != "can_pause"}, **in_use(replace(at, paused=off, can_pause=True))}
    else:
        row, _ = look_at(part, left)
        if row["state"] == wanted:      # the answer was lost on its way, and it went through
            why, said = "", {}
    log.info("AWS connection: one tool, %s: %s", "off for now" if off else "on again", why or "done")   # never the account or who
    return {**row, **said, "result": why or wanted}


def take_away(part: Part, left: Left | None) -> dict[str, Any]:
    """Disconnect one tool. The answer is where it stands now (as `look_at` gives it; asked again after anything but a
    plain yes), with result: "disconnected", "was-not-connected", "failed" (error: the tool's own sentence, when it sent
    one) or "no-answer". read_deleted: whether what the tool read from AWS is deleted from this computer too, when it said so;
    after false the same call once more deletes the rest. Never raises."""
    row, at = look_at(part, left)
    if at is None and row.get("read_deleted") is False:
        why, said = attempt(part, part.leave.forget)
        return {**row, **said, **read_too(part, left, why), "result": why or "disconnected"}
    if at is None:
        return {**row, "result": "was-not-connected" if row["state"] == "not-connected" else "no-answer"}
    before = left.read().get(part.id) if left is not None else None
    note(left, part.id, at)   # before the sign-in goes: an answer lost on its way must not lose the stack
    why, said = attempt(part, part.leave.forget)
    result = why or "disconnected"
    if result == "disconnected":
        now = {k: row[k] for k in ("tool", "name", "step") if k in row} | {"state": "not-connected"}
    else:
        now, _ = look_at(part, left)
    if now["state"] in ("connected", "paused"):
        note(left, part.id, before)      # still in use or kept, so not left behind; what was noted before is
    else:
        now["left"] = stack_of(at)       # also when the console could not keep it
    if now["state"] == "not-connected":
        part.gone()
    log.info("disconnect from AWS: one tool, %s", result)   # never the account or who
    return {**now, **said, **read_too(part, left, why), "result": result}


def read_too(part: Part, left: Left | None, why: str) -> dict[str, Any]:
    """After a disconnect that went through: whether what the tool read is deleted too. Not all of it is remembered in `left`."""
    done = None if why else getattr(part.leave, "read_deleted", None)
    if done is None:
        return {}
    if left is not None:
        (left.rest.discard if done else left.rest.add)(part.id)
    return {"read_deleted": done}


def note(left: Left | None, tool: str, at: Where | None) -> None:
    """Keep the tool's stack, or none; a folder that cannot be written stops nothing."""
    try:
        if left is not None:
            left.put(tool, at)
    except OSError as e:
        log.warning("disconnect from AWS: the stack could not be remembered (%s)", type(e).__name__)


class Left:
    """The stack each tool was disconnected from, while nobody has said it is deleted: one for each tool, so one tool's
    note never replaces another's (aws-left.json, owner-only)."""

    def __init__(self, folder: Path) -> None:
        self.path = Path(folder).expanduser() / LEFT_FILE
        self.lock = threading.Lock()
        self.rest: set[str] = set()     # tools that could not delete all they read, until the console starts again

    def read(self) -> dict[str, Where]:
        """By tool, newest first. A file that is missing, too large or changed by hand reads as what can be trusted of it."""
        doc = read_small(self.path, MAX_BYTES)
        rows = doc.get("stacks") if isinstance(doc, dict) and doc.get("version") == 1 else None
        out: dict[str, Where] = {}
        for r in rows if isinstance(rows, list) else []:
            if not isinstance(r, dict) or not all(isinstance(r.get(k), str) for k in KEPT) or not isinstance(r.get("tool", S3), str):
                continue
            if ACCOUNT.fullmatch(r["account"]) and REGION.fullmatch(r["region"]) and A_STACK.fullmatch(r["stack"]):
                out.setdefault(r.get("tool", S3), Where(r["account"], r["region"], r["link"], r["stack"]))
        return out

    def _write(self, stacks: dict[str, Where]) -> None:
        if not stacks:
            self.path.unlink(missing_ok=True)
            return
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        rows = [{"tool": tool, **{k: getattr(s, k) for k in KEPT}, "link": aws_page(s.link)} for tool, s in list(stacks.items())[:MAX_LEFT]]
        write_bytes(self.path, (json.dumps({"version": 1, "stacks": rows}, indent=1) + "\n").encode())

    def put(self, tool: str, at: Where | None) -> None:
        """The tool's stack in place of the one it had; None: it has none."""
        with self.lock:
            now = self.read()
            rest = {k: v for k, v in now.items() if k != tool}
            if at is not None or tool in now:
                self._write({tool: at, **rest} if at is not None else rest)

    def drop(self, tool: str, account: Any, region: Any, stack: Any) -> None:
        """Forget the tool's stack if it is this one; another one (an old page is open somewhere) stays."""
        with self.lock:
            now = self.read()
            s = now.get(tool)
            if s is not None and (s.account, s.region, s.stack) == (account, region, stack):
                self._write({k: v for k, v in now.items() if k != tool})


class StandIn:
    """Made-up answers, nothing in AWS and nothing on this computer. trips: what goes wrong the first time it is asked,
    so a sample shows those states too: "gone" (AWS refuses the kept key), "stuck" (the key cannot be deleted)."""

    def __init__(self, account: str = "444455556666", region: str = "us-east-1", connected: bool = True, *,
                 tool: str = S3, name: str = "S3 buckets", step: str = STEP, stack: str = STACK, trips: tuple[str, ...] = (),
                 deletes_read: bool = False, others: tuple[StandIn, ...] = ()) -> None:
        self.at: Where | None = Where(account, region, (
            f"https://{region}.console.aws.amazon.com/cloudformation/home?region={region}"
            f"#/stacks?filteringText={stack}&filteringStatus=active&viewNested=true"), stack, can_pause=True, deletes_read=deletes_read) if connected else None
        self.deletes_read, self.read_deleted = deletes_read, None
        self.forgotten = 0
        self.tool, self.name, self.step, self.trips, self.others = tool, name, step, set(trips), others

    def parts(self) -> list[Part]:
        """This made-up tool and the others beside it."""
        return [Part(t.tool, t.name, t, step=t.step) for t in (self, *self.others)]

    def where(self) -> Where | None:
        """None once it was disconnected."""
        return self.at

    def pause(self) -> None:
        """Always works."""
        if self.at is not None:
            self.at = replace(self.at, paused=True)

    def resume(self) -> None:
        """Fails once when "gone" is among the trips."""
        if "gone" in self.trips:
            self.trips.remove("gone")
            raise Gone
        if self.at is not None:
            self.at = replace(self.at, paused=False)

    def forget(self) -> Where | None:
        """Fails once when "stuck" is among the trips."""
        if "stuck" in self.trips:
            self.trips.remove("stuck")
            raise Failed
        was, self.at = self.at, None
        self.read_deleted = True if self.deletes_read else None
        self.forgotten += was is not None
        return was


def sample_tools() -> StandIn:
    """What a sample console shows: three tools, each on. S3's Disconnect also deletes what it read. S3 turns off and on again; EC2's first Connect again finds its
    stack gone; Redshift's first Disconnect fails. Tried once more, both work."""
    return StandIn(deletes_read=True, others=(StandIn(tool="ec2", name="EC2 servers", step=TURN_ON, stack="tidewater-ec2", trips=("gone",)),
                           StandIn(region="us-west-2", tool="redshift", name="Redshift warehouse", step=TURN_ON,
                                   stack="tidewater-redshift", trips=("stuck",))))


def named(stack: Any) -> str:
    """The stack's saved name, when it is one; else the one of a computer connected before."""
    return stack if isinstance(stack, str) and A_STACK.fullmatch(stack) else OLD_STACK


def aws_page(link: str) -> str:
    """The link when it is AWS's own page and no longer than those are, else ""."""
    return link if len(link) <= MAX_LINK and AWS_PAGE.fullmatch(link) else ""


def stack_of(at: Where) -> dict[str, Any]:
    """What the page gets. A link that is not AWS's own page is never sent."""
    return {"account": at.account, "region": at.region, "stack": named(at.stack),
            "link": aws_page(at.link)}


def build_router(leave: Any, who: Who, team_role: str, left: Left | None = None) -> APIRouter:
    """leave: the tools (`parts`; one with `asked_by` is asked for the person whose request it is). left: where the
    stacks that may still be in AWS are kept."""
    router = APIRouter()

    def parts(request: Request) -> list[Part] | JSONResponse:
        person = guard.allowed(request, who, guard.has(team_role), TEAM_ONLY)
        if isinstance(person, JSONResponse):
            return person
        bind = getattr(leave, "asked_by", None)
        return (bind(person) if bind is not None else leave).parts()

    def every(request: Request) -> Any:
        found = parts(request)
        return found if isinstance(found, JSONResponse) else {"tools": [look_at(p, left)[0] for p in found]}

    def the_one(request: Request, tool: str, do: Callable[[Part], Any]) -> Any:
        found = parts(request)
        if isinstance(found, JSONResponse):
            return found
        part = next((p for p in found if p.id == tool), None)
        if part is None:
            return JSONResponse({"error": NO_SUCH_TOOL}, status_code=404)
        return do(part)

    @router.get("/api/v1/settings/aws/tools")
    async def get_tools(request: Request) -> Any:
        return await run_in_threadpool(every, request)

    @router.post("/api/v1/settings/aws/tools/{tool}/disconnect")
    async def disconnect(request: Request, tool: str) -> Any:
        return await run_in_threadpool(the_one, request, tool, lambda p: take_away(p, left))

    @router.post("/api/v1/settings/aws/tools/{tool}/pause")
    async def pause(request: Request, tool: str) -> Any:
        return await run_in_threadpool(the_one, request, tool, lambda p: turn(p, left, True))

    @router.post("/api/v1/settings/aws/tools/{tool}/resume")
    async def resume(request: Request, tool: str) -> Any:
        return await run_in_threadpool(the_one, request, tool, lambda p: turn(p, left, False))

    @router.post("/api/v1/settings/aws/tools/{tool}/stack-deleted")
    async def stack_deleted(request: Request, tool: str) -> Any:
        body, unread = None, None
        try:
            body = await read_json(request)
        except Unreadable as e:
            unread = e  # said below, to an admin only
        said = body if isinstance(body, dict) else {}

        def forget(part: Part) -> Any:
            if unread is not None:
                return JSONResponse({"error": unread.words}, status_code=unread.status)
            try:
                if left is not None:
                    left.drop(part.id, said.get("account"), said.get("region"), said.get("stack"))
            except (OSError, ProgressError) as e:
                log.warning("disconnect from AWS: the stack could not be forgotten (%s)", type(e).__name__)
                return JSONResponse({"error": NOT_KEPT}, status_code=500)
            return look_at(part, left)[0]

        return await run_in_threadpool(the_one, request, tool, forget)

    return router
