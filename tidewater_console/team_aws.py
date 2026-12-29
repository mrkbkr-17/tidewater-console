"""The team's AWS sign-in address: the AWS access portal where people sign in, and its region.

    GET  /api/v1/settings/aws/address            what is known: address, region, where it came from (console team)
    PUT  /api/v1/settings/aws/address            {"address", "region", "sure"}: checked, kept and used at once
    POST /api/v1/settings/aws/address/remove     it is forgotten here; nothing changes in AWS
    GET, POST /api/v1/settings/aws/address/try   one sign-in for the admin, to show that the address works; it keeps nothing
    POST /api/v1/settings/aws/address/try/end    Cancel

Used for the Files page's sign-in and an install's, asked for at every sign-in (now), so a change needs no restart. The settings file
wins: when it names an address, that one is used and nothing can be changed here. Else the one kept in the state folder: saved by
an admin, or filled in from the first setup (from_first_setup), which never takes the place of an admin's. One an earlier version
kept from a tool's setup counts as before. It is no secret and gives nobody access. It is never called: only AWS's own addresses for the region are (tool_steps/aws_address.py).
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from . import guard
from .aws_signin import REGION, SignInError
from .errors import error, words
from .firstrun import state
from .guard import Who
from .limits import MAX_REQUEST, Unreadable, read_json
from .stamp import utc
from .tool_steps import aws_address
from .tool_steps.progress import ProgressError

log = logging.getLogger("tidewater_console")
FILE = "aws-sign-in-address.json"
MAX_NAME = 80

TEAM_ONLY = "Only the console team sees and changes the AWS connection."
IN_FILE = "This is set in the console’s settings file, so it’s read-only here."
NOT_KEPT = "The console could not save the address. Nothing has changed."
NOT_REMOVED = "The console could not remove the address. Try again."
NONE_YET = "Add the address first."
# This page's own words for some of the check's problems; any other is shown in the check's words.
WORDS = {
    aws_address.FIRST: "Paste the address first. It ends in awsapps.com/start.",
    aws_address.NOT_ADDRESS: "This isn’t an AWS sign-in page. The address starts with https:// and usually ends in awsapps.com/start.",
    aws_address.CONSOLE: "That's the AWS console. Tidewater needs the page before it, where you choose an account.",
    aws_address.PICK_REGION: "This kind of address doesn't say its region. Pick the one your sign-in page is in.",
    aws_address.UNKNOWN: "That doesn't look like an AWS sign-in address. If your company has its own address for it, press Save again.",
}
TRY_DENIED = "AWS did not allow the sign-in."
TRY_EXPIRED = "The code ran out before it was allowed in AWS."


class TeamAws:
    """file: the address and region in the settings file, or none. make: a sign-in for an address, a region and the name AWS shows."""

    def __init__(self, in_file: tuple[str, str] | None, folder: Path | None, make: Callable[[str, str, str], Any],
                 clock: Callable[[], float] = time.time) -> None:
        self.in_file, self.path = in_file, folder / FILE if folder is not None else None
        self.make, self.clock = make, clock
        self.lock = threading.Lock()
        # Both set by app.py. The buttons that open AWS use the setup's copy of the address, so it follows an admin's change ("": removed).
        self.on_address: Callable[[str], None] = lambda address: None
        self.region_known: Callable[[], str] = lambda: ""     # the region in the sign-in file from AWS, "" when it names none

    def _kept(self) -> dict[str, Any]:
        """What the state folder holds, only when it is whole and still passes the check."""
        if self.path is None:
            return {}
        try:
            doc = state.read(self.path) or {}
        except state.StateError as e:
            log.warning("the AWS sign-in address cannot be read: %s", e)
            return {}
        address, region = doc.get("address"), doc.get("region")
        if not isinstance(address, str) or not isinstance(region, str) or not REGION.fullmatch(region):
            return {}
        return doc if aws_address.check(address, address).ok else {}

    def now(self) -> tuple[str, str] | None:
        """(address, region) to sign in with, or None while nobody has said it."""
        if self.in_file is not None:
            return self.in_file
        doc = self._kept()
        return (doc["address"], doc["region"]) if doc else None

    def signin(self, name: str) -> Any:
        """A new sign-in at the address as it is now; None without one."""
        at = self.now()
        return self.make(*at, name) if at is not None else None

    def view(self) -> dict[str, Any]:
        """What the page gets: the address, its region, where it came from, and the regions to pick from."""
        regions = [{"value": k, "label": f"{v}, {k}"} for k, v in aws_address.SIGNIN_REGIONS.items()]
        if self.in_file is not None:
            return {"from": "file", "address": self.in_file[0], "region": self.in_file[1], "regions": regions}
        doc = self._kept()
        if not doc:
            known = self.region_known()
            return {"from": "", "address": "", "region": "", "regions": regions, **({"known_region": known} if known else {})}
        came = {k: doc[k] for k in ("by", "tool", "name", "at") if isinstance(doc.get(k), str)}
        return {"from": "setup" if doc.get("from") == "setup" else "admin", "address": doc["address"], "region": doc["region"],
                **came, "regions": regions}

    def _write(self, address: str, region: str, **came: str) -> None:
        assert self.path is not None
        state.folder(self.path.parent)
        state.write(self.path, {"v": 1, "address": address, "region": region,
                                "at": utc(self.clock()), **came})

    def save(self, raw: str, picked: str, sure: str, by: str) -> dict[str, Any]:
        """What an admin typed: kept, or {"problems": {"address" or "region": why}}. sure: the address warned about on the last press."""
        checked = aws_address.check(raw, sure)
        problems: dict[str, str] = {}
        region = checked.region
        if not checked.ok:
            problems["address"] = WORDS.get(checked.problem, checked.problem)
        else:
            region, why = aws_address.signin_region(checked, picked)
            if why:
                problems["region"] = WORDS.get(why, why)
        if problems:
            return {"problems": problems, "address": checked.address, "region": region or picked,
                    **({"sure": checked.address} if checked.unsure else {})}
        assert self.path is not None
        with self.lock:
            before = self.path.read_bytes() if self.path.exists() else None
            self._write(checked.address, region, **{"from": "admin", "by": by[:MAX_NAME]})
        try:
            self.on_address(checked.address)
        except (OSError, state.StateError, ProgressError):
            self._put_back(before)   # the page says that nothing has changed
            raise
        return self.view()

    def _put_back(self, before: bytes | None) -> None:
        """The file as it was before a save that failed half-way."""
        assert self.path is not None
        with self.lock:
            if before is None:
                self.path.unlink(missing_ok=True)
            else:
                state.write_bytes(self.path, before)

    def remove(self) -> dict[str, Any]:
        """The setup's copy goes first: while it is there, the next start would fill the address in again (from_first_setup)."""
        self.on_address("")
        if self.path is not None:
            with self.lock:
                self.path.unlink(missing_ok=True)
        return self.view()

    def from_first_setup(self, address: str, region: str) -> None:
        """The address of the AWS sign-in page the first setup was told, and the region in the sign-in file from AWS ("": not known).
        A region in the address itself wins. Only while there is none, or one from here before: never in place of an admin's or of one
        a tool connected with. With no region known nothing is kept."""
        if self.in_file is not None or self.path is None or not address:
            return
        checked = aws_address.check(address)
        if not checked.ok:
            return
        region, why = aws_address.signin_region(checked, region)
        if why:
            return
        try:
            with self.lock:
                doc = self._kept()
                if doc and (doc.get("from") != "setup" or doc.get("tool") or (doc["address"], doc["region"]) == (checked.address, region)):
                    return
                self._write(checked.address, region, **{"from": "setup"})
        except (OSError, state.StateError) as e:
            log.warning("the AWS sign-in address could not be kept (%s)", type(e).__name__)


class Tries:
    """Try it: one sign-in for each console sign-in, in memory. What AWS gives for it is dropped the moment it is there."""

    def __init__(self, team: TeamAws) -> None:
        self.team = team
        self.live: dict[bytes, tuple[Any, dict[str, str], threading.Lock]] = {}
        self.lock = threading.Lock()

    def start(self, key: bytes) -> dict[str, Any]:
        """Begin a sign-in at AWS for this console sign-in; one that was under way ends. The code to type and AWS's page come back."""
        self.end(key)
        signin = self.team.signin("Tidewater")
        if signin is None:
            raise SignInError(NONE_YET)
        got = signin.start()
        code = {"code": str(got["user_code"]), "link": got["link"]}
        with self.lock:
            twice = self.live.get(key)
            self.live[key] = (signin, code, threading.Lock())
        if twice is not None:       # pressed twice at once: the last one counts
            twice[0].drop()
        return {"state": "code", **code}

    def look(self, key: bytes) -> dict[str, Any]:
        """AWS is asked without self.lock: keep_only needs it while the console's sign-ins are locked, so a slow answer would
        hold up everybody."""
        with self.lock:
            found = self.live.get(key)
        if found is None:
            return {"state": "out"}
        signin, code, asking = found
        if not asking.acquire(blocking=False):      # another tab is asking
            return {"state": "code", **code}
        try:
            now = signin.poll()
        except SignInError:
            now = "pending"     # AWS did not answer: asked again at the next look
        finally:
            asking.release()
        with self.lock:
            left = self.live.get(key)
            if left is found and now != "pending":
                del self.live[key]
        if left is not found:       # cancelled, signed out or begun again while AWS was asked
            signin.drop()
            return {"state": "code", **left[1]} if left is not None else {"state": "out"}
        if now == "pending":
            return {"state": "code", **code}
        signin.drop()
        if now == "done":
            return {"state": "worked"}
        return {"state": "refused", "message": TRY_DENIED if now == "denied" else TRY_EXPIRED}

    def end(self, key: bytes) -> None:
        """Drop the sign-in under way, if there is one."""
        with self.lock:
            found = self.live.pop(key, None)
        if found is not None:
            found[0].drop()

    def keep_only(self, alive: set[bytes]) -> None:
        """Console sign-ins ended (session.Sessions.on_gone)."""
        for key in [k for k in list(self.live) if k not in alive]:
            self.end(key)


def build_router(team: TeamAws, tries: Tries, who: Who, team_role: str,
                 held_as: Callable[[Request], "tuple[bytes, float] | None"]) -> APIRouter:
    """The routes, for the console team only. held_as: the key of the person's console sign-in, which a try belongs to."""
    router = APIRouter()

    def refused(request: Request) -> JSONResponse | None:
        return guard.refusal(request, who, guard.has(team_role), TEAM_ONLY)

    def sent(doc: dict[str, Any]) -> JSONResponse:
        return JSONResponse(doc, headers={"Cache-Control": "no-store"})

    @router.get("/api/v1/settings/aws/address")
    def look(request: Request) -> Any:
        return refused(request) or sent(team.view())

    @router.put("/api/v1/settings/aws/address")
    async def save(request: Request) -> Any:
        no = refused(request)
        if no is not None:
            return no
        try:
            body = await read_json(request, MAX_REQUEST)
        except Unreadable as e:
            return JSONResponse({"error": e.words}, status_code=e.status)
        given = [body.get(k, "") for k in ("address", "region", "sure")] if isinstance(body, dict) else [None]
        if not all(isinstance(v, str) for v in given):
            return JSONResponse({"error": "Send the address and its region."}, status_code=422)
        if team.in_file is not None:
            return JSONResponse({"error": IN_FILE}, status_code=409)
        person = who(request) or {}
        try:
            return sent(await run_in_threadpool(team.save, *given, str(person.get("name") or "")))
        except (OSError, state.StateError, ProgressError) as e:
            log.warning("the AWS sign-in address could not be saved (%s)", type(e).__name__)
            return JSONResponse({"error": NOT_KEPT}, status_code=500)

    @router.post("/api/v1/settings/aws/address/remove")
    def remove(request: Request) -> Any:
        no = refused(request)
        if no is not None:
            return no
        if team.in_file is not None:
            return JSONResponse({"error": IN_FILE}, status_code=409)
        try:
            return sent(team.remove())
        except (OSError, state.StateError, ProgressError) as e:
            log.warning("the AWS sign-in address could not be removed (%s)", type(e).__name__)
            return JSONResponse({"error": NOT_REMOVED}, status_code=500)

    def trying(request: Request, call: Callable[[bytes], dict[str, Any]]) -> Any:
        no = refused(request)
        if no is not None:
            return no
        mine = held_as(request)
        if mine is None:
            return error(401, words(401))
        try:
            return sent(call(mine[0]))
        except SignInError as e:
            return JSONResponse({"error": e.plain[:1].upper() + e.plain[1:].rstrip(".") + "."}, status_code=409)

    @router.get("/api/v1/settings/aws/address/try")
    def try_look(request: Request) -> Any:
        return trying(request, tries.look)

    @router.post("/api/v1/settings/aws/address/try")
    def try_start(request: Request) -> Any:
        return trying(request, tries.start)

    @router.post("/api/v1/settings/aws/address/try/end")
    def try_end(request: Request) -> Any:
        def out(key: bytes) -> dict[str, Any]:
            tries.end(key)
            return {"state": "out"}
        return trying(request, out)

    return router
