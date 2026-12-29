"""End user services and its switch (docs/console-plugins.md section 5, "End user services").

    GET  /api/v1/settings/end-user-services        whether it is on, the address to send people, the three checks (console team)
    POST /api/v1/settings/end-user-services/test   {}: one sign-in with AWS that signs no one in (JSON: {"go": address})
    POST /api/v1/settings/end-user-services        {"on": true or false}; on is refused while held_back says why
    POST /api/v1/settings/end-user-services/page   {"help": who to ask, "message": at the top}: the same for everyone
    POST /api/v1/settings/end-user-services/plugin {"id", "on"?: true or false, "switches"?: {key: true or false}}: one plug-in, for everyone

Off by default. On, everyone who signs in with AWS sees one page, what they can use themselves; somebody with no console role gets
that page, with the files of their buckets, and nothing else (Gate: every other address is refused here, whatever the menu shows). It counts as on only while people
sign in through the IAM Identity Center that was tested: no other sign-in says who someone is in AWS, and another Identity Center
turns it off. A turn-off always wins: it counts in memory at once, and neither a test nor a turn-on that began before it undoes it.

my-access.json (its older name) in the state folder (owner-only) holds the switch and when the test last worked, for which identity provider. The name
the test brought is kept in memory only.
"""

from __future__ import annotations

import functools
import html
import logging
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from starlette.concurrency import run_in_threadpool

from . import guard
from .end_user_plugins import KINDS, EndUserPlugin
from .firstrun import state
from .firstrun.web import page
from .guard import Who
from .limits import Unreadable, read_json
from .own_page import BUCKET
from .plugins.client import FILES_TOOL, Caller, PluginError
from .plugins.registry import Plugin, Registry
from .session import AwsIdentity
from .signin.providers import IdentityCenterProvider, Pending, ProviderSlot, check_test_answer
from .signin.saml import SamlRefused
from .signin.web import BROWSER, OLD_DOOR, OWN_DOOR, browser_value, keep_browser
from .signin.words import WORDS
from .tool_steps.ids import plugged

log = logging.getLogger("tidewater_console")

# Whether this console has End user services at all. Off: it comes as an add-on after the first release. Off, app.py makes no Switch, so
# none of its addresses is there, nobody without a role gets a page, and Settings > People has the group for admins only.
OFFERED = False

FILE = "my-access.json"  # an older name, kept: the switch stays as it was after an update, and after going back
PAGE = "/app/settings/end-user-services"
BACK = f'<p><a href="{PAGE}">{html.escape(WORDS["common"]["back"])}</a></p>'
TEAM_ONLY = "Only the console team can turn End user services on or off."
ONE_PAGE = "End user services is the only page you can open here."
NOT_READY = "Finish the step marked To do first."
NO_AWS = "Sign in with AWS is not on yet."
NOT_SAVED = "The console could not save this. Nothing was changed."
OFF_NOT_SAVED = "End user services is off now, but the console could not save that. After a restart it may be on again, so check here then."
TURNED_OFF = "End user services was turned off while this was being checked. It is still off."
# All that somebody with no role may ask for once End user services is on. The rest is refused, a new address too.
OPEN = frozenset({"/", *(f"/api/end-user/v1/{call}" for call in ("sign-in-page", "me", "page")),  # these three: end_user_api.py
                  "/healthz", "/v1/console.json", "/api/v1/me", "/api/v1/end-user-services", "/app", OWN_DOOR, OLD_DOOR,
                  *(f"/api/v1/end-user-services/kept{part}" for part in ("", "/pin", "/folder", "/clear"))})  # what they keep on their page (own_page.py)
OPEN_UNDER = ("/app/", "/signin/", OWN_DOOR + "/")  # the web app's own files (nothing of anyone's), signing in and out, and their app (end_user_app.py)
# Files in End user services: a bucket's files page, its five calls and the person's own sign-in to AWS, of the S3 tool only. An allowed
# list: any other address of the tool, and one it gets later, is refused by itself (tests/test_self_service_files.py).
FILES_TOOL_AT = f"/api/v1/plugins/{FILES_TOOL}/"
FILES_OPEN = frozenset({("POST", "files/download"), ("POST", "files/upload/start"), ("PUT", "files/upload/part"), ("POST", "files/upload/finish"),
                        ("POST", "files/upload/stop"), ("GET", "aws-sign-in"), ("POST", "aws-sign-in"), ("POST", "aws-sign-in/role"),
                        ("POST", "aws-sign-in/keep"), ("POST", "aws-sign-in/end")})
FILES_PAGE = re.compile(rf"pages/buckets/{BUCKET.pattern}/files")  # and nothing under the page
NOBODY = AwsIdentity("", (), False)  # no name and no group: a tool matches nothing, so its answer holds no person's own access
GROUPS_LINE = "groups"  # the label of a tool's status line about its groups


PAGE_WRONG = "The name can have 80 characters, and the message 200, each on one line."
PLUGIN_WRONG = "Tidewater could not use what was sent."
PAGE_NOT_SAVED = "Tidewater could not save this. Nothing was changed."


class Switch:
    """Whether End user services is on, the test that has to work before, and the file that keeps both."""

    def __init__(self, folder: Path, slot: ProviderSlot, clock: Callable[[], float] = time.time) -> None:
        self.path, self.slot, self.clock = Path(folder).expanduser() / FILE, slot, clock
        self.lock = threading.Lock()  # wanted, tested and offs; never held while the disk is written
        self.disk = threading.Lock()  # one write at a time; taken before `lock`, never after it
        self.offs = 0  # how many times it was turned off: a turn-on that began before the last one is dropped
        self.pending = Pending()  # tests started from the page
        self.last: dict[str, Any] | None = None  # how the last test ended: {state, username}
        self.wanted, self.tested = False, ""
        try:
            doc = state.read(self.path) or {}
        except (state.StateError, OSError) as e:
            log.warning("End user services is off: its file could not be used (%s)", e.__class__.__name__)
            doc = {}
        self.wanted = doc.get("on") is True
        self.tested = doc["tested"] if isinstance(doc.get("tested"), str) else ""
        if self.wanted and not self.named():
            log.warning("End user services is off: people sign in through another identity provider than the one that was tested")
            self.turn_off()

    def provider(self) -> IdentityCenterProvider | None:
        """The IAM Identity Center people sign in through, None when they sign in another way."""
        p = self.slot.provider
        return p if isinstance(p, IdentityCenterProvider) else None

    def on(self) -> bool:
        """On for people now: turned on, and still the sign-in that was tested."""
        return self.wanted and self.named()

    def named(self) -> bool:
        """AWS sent a sign-in name in the last test, and it is still the same identity provider."""
        p = self.provider()
        return p is not None and bool(self.tested) and self.tested == p.saml.idp_entity_id

    def _write(self, on: bool, tested: str) -> None:
        """With `disk` held."""
        state.folder(self.path.parent)
        state.write(self.path, {"v": 1, "on": on, "tested": tested, "at": int(self.clock())})

    def turn_off(self, *, untested: bool = False) -> bool:
        """Off in memory first, whatever the disk does. False: it is off, but that could not be saved.
        untested: the test no longer counts either."""
        with self.lock:
            self.offs += 1
            self.wanted = False
            if untested:
                self.tested = ""
        with self.disk:
            with self.lock:
                on, tested = self.wanted, self.tested  # as it is now: a write that waited here never brings back what was
            try:
                self._write(on, tested)
            except (state.StateError, OSError) as e:
                log.error("End user services is off, but that could not be saved (%s)", e.__class__.__name__)
                return False
        return True

    def turn_on(self, since: int) -> bool:
        """since: `offs` when the turn-on began. False: it was turned off meanwhile and stays off. Raises when it cannot be saved."""
        with self.disk:
            with self.lock:
                if self.offs != since or not self.named():
                    return False
                tested = self.tested
            self._write(True, tested)
            with self.lock:
                if self.offs != since:  # that turn-off is waiting for the disk, and writes "off" after this
                    return False
                self.wanted = True
        return True

    def from_setup(self, entity: str) -> None:
        """The setup saved a users group, and its test through this identity provider brought a sign-in name: on, with the sign-in.
        Should that not be saved it stays off, and End user services says so."""
        since = self.offs
        try:
            if self._worked(entity):
                self.turn_on(since)
        except (state.StateError, OSError) as e:
            log.error("End user services could not be switched on with the sign-in (%s)", e.__class__.__name__)

    def _worked(self, entity: str) -> bool:
        """A test through this identity provider brought a name. It never turns anything on. False: another provider by now."""
        with self.disk:
            with self.lock:
                p = self.provider()
                if p is None or p.saml.idp_entity_id != entity:
                    return False
                on = self.wanted and self.tested == entity
            self._write(on, entity)
            with self.lock:  # `wanted` is left as it is: it may have been turned off during the write
                self.wanted = self.wanted and self.tested == entity
                self.tested = entity
        return True

    def provider_changed(self) -> None:
        """Another identity provider: off until it is tested and turned on again."""
        self.last = None
        with self.lock:
            nothing = not self.wanted and not self.tested
            self.offs += nothing
        if not nothing:  # else there is nothing to save: it was never tested here
            self.turn_off(untested=True)

    def start_test(self, browser: str) -> str | None:
        """browser: the value the browser that asks holds (signin/web.py); AWS's answer counts in that one only."""
        p = self.provider()
        if p is None:
            return None
        return IdentityCenterProvider(None, self.pending, saml=p.saml).start(PAGE, datetime.now(timezone.utc), browser)

    async def test_answer(self, request: Request, form: dict[str, str]) -> Response | None:
        """The test's answer: checked like any sign-in, signs no one in. None: it answers no test of this page."""
        rid, now = form.get("RelayState", ""), datetime.now(timezone.utc)
        if not rid or not self.pending.outstanding(rid, now):
            return None
        if not self.pending.asked_by(rid, request.cookies.get(BROWSER, "")):  # the test itself stays open for the one that asked
            return page("The test didn’t work", "<p>This test wasn’t started in this browser, so it doesn’t count here. Test again.</p>"
                        + BACK, 403)
        self.pending.use(rid)
        p = self.provider()
        found = {"state": "refused", "username": None}
        if p is not None:
            try:
                # Used answers are kept with the real sign-in's: one that names no request (AWS's tile) would do for both.
                who = check_test_answer(form.get("SAMLResponse", ""), p.saml, rid, now, p.pending)
                found = {"state": "worked", "username": who.username} if who.username else {"state": "no_username", "username": None}
            except SamlRefused as e:
                log.warning("the test sign-in for End user services was refused (%s)", e.reason)
        if p is not None and found["state"] == "worked":
            try:
                if not await run_in_threadpool(self._worked, p.saml.idp_entity_id):
                    found = {"state": "refused", "username": None}
            except (state.StateError, OSError) as e:
                log.warning("the test for End user services could not be saved (%s)", e.__class__.__name__)
                found = {"state": "not_saved", "username": None}
        elif found["state"] == "no_username":  # the check is to do again, and it is not on while one is
            await run_in_threadpool(functools.partial(self.turn_off, untested=True))
        self.last = found  # a refused answer says nothing about the name
        return RedirectResponse(PAGE + "#tested", 303)


def files_address(method: str, path: str) -> bool:
    """Whether this is one of the addresses files need, exactly as written. path: with its escapes read, as the router matches it."""
    if not path.startswith(FILES_TOOL_AT):
        return False
    rest = path[len(FILES_TOOL_AT):]
    return (method, rest) in FILES_OPEN or (method == "GET" and FILES_PAGE.fullmatch(rest) is not None and ".." not in rest)


def refused(method: str, path: str, person: dict[str, Any] | None, on: bool, no_role: Callable[[dict[str, Any]], bool],
            shut: Callable[[str, str], bool] = lambda method, path: False) -> bool:
    """Whether this address is refused to this person: with End user services on, somebody with no role has that page and its files alone.
    no_role: whether they have none, in the console and in every tool; asked last, as it reads the roles. shut: switched_off, below."""
    return (on and person is not None and path not in OPEN and not path.startswith(OPEN_UNDER) and not (files_address(method, path) and not shut(method, path))
            and no_role(person))


def switched_off(shown: Any, method: str, path: str) -> bool:
    """Whether it is one of the addresses files need, but an admin switched it off (own_page.Shown)."""
    return files_address(method, path) and shown.refuses(FILES_TOOL, method, path[len(FILES_TOOL_AT):])


def refusal(words: str = ONE_PAGE) -> JSONResponse:
    """The answer to somebody without a role who asked for more than their page."""
    return JSONResponse({"error": words}, status_code=403)


def _whole(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool) and 0 <= v <= 1_000_000


def groups_of(doc: Any) -> tuple[bool, tuple[int, int] | None]:
    """(every group has its role, (matched, total) when the tool counts them), from a tool's GET /v1/settings (contract section 5,
    "End user services"): `groups` {matched, total}, or else its status line labelled Groups, which is ok when all are matched."""
    if not isinstance(doc, dict):
        return False, None
    g = doc.get("groups")
    if isinstance(g, dict) and _whole(g.get("matched")) and _whole(g.get("total")) and g["matched"] <= g["total"]:
        return g["matched"] == g["total"] > 0, (g["matched"], g["total"])
    lines = doc.get("status") if isinstance(doc.get("status"), list) else []
    return any(isinstance(s, dict) and str(s.get("label")).strip().lower() == GROUPS_LINE and s.get("tone") == "ok" for s in lines), None


def feeding(registry: Registry) -> list[Plugin]:
    """The tools that say what people can use."""
    return [p for p in registry.plugins() if p.usable and (p.manifest or {}).get("user_self_service")]


def held_back(switch: Switch, registry: Registry, facts: dict[str, Any], app_not_yet: str) -> str:
    """Why End user services can't be turned on yet, "" when it can. The one check for its own page and for Settings, People.
    Groups that are not matched to their roles don't hold it back: people then only see less. facts, app_not_yet: as in build_router."""
    if app_not_yet:
        return app_not_yet
    users = facts["users"]
    ready = switch.named() and facts["aws_address"] and (users is None or users["done"]) and feeding(registry)
    return "" if ready else NOT_READY


def build_router(switch: Switch, registry: Registry, caller: Caller, who: Who, team_role: str,
                 address: Callable[[], str], shown: Any, facts: Callable[[], dict[str, Any]], not_yet: Callable[[], str]) -> APIRouter:
    """shown: what everyone's page shows (own_page.Shown). facts: "users", the group for users, {done, name}, or None where the settings file
    says who may sign in; "aws_address", whether the team's AWS sign-in address is known. not_yet: held_back, above, as things stand now."""
    router = APIRouter()
    said: dict[tuple[str, str], frozenset[str]] = {}  # by tool and its version: each is asked once for its kinds

    def team(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.allowed(request, who, guard.has(team_role), TEAM_ONLY)

    def named(p: Plugin) -> str:
        return (p.manifest or {}).get("section", {}).get("label") or p.name

    def learn_kinds(p: Plugin, person: dict[str, Any]) -> None:
        """What this tool can list, asked as nobody: the page says only that. Not told or no answer: it is asked again next time."""
        at = (p.id, str((p.manifest or {}).get("version")))
        if at in said:
            return
        try:
            doc = caller.end_user_services(p.registration, person, NOBODY, on=switch.on())
        except PluginError:
            return
        except Exception as e:  # noqa: BLE001
            log.error("reading what %s can list failed (%s)", p.id, e.__class__.__name__)
            return
        kinds = doc.get("kinds") if isinstance(doc, dict) else None
        if isinstance(kinds, list):
            said[at] = frozenset(k for k in KINDS if k in kinds)

    def kinds() -> list[str]:
        """Empty while one of the tools has not said: the page then names no kind, rather than only some."""
        known = [said.get((p.id, str((p.manifest or {}).get("version"))), frozenset()) for p in feeding(registry)]
        return [k for k in KINDS if any(k in one for one in known)] if all(known) else []

    def groups(person: dict[str, Any]) -> dict[str, Any]:
        """Still to do until every tool that feeds the page has a role for each of its groups. Only no such tool at all holds turning on back."""
        tools = feeding(registry)

        def ask(p: Plugin) -> tuple[Plugin, bool, tuple[int, int] | None, bool]:
            try:
                found = groups_of(caller.call(p.registration, "GET", "/v1/settings", person))
                learn_kinds(p, person)  # only once it answered: a silent tool is not waited for twice
                return (p, *found, True)
            except PluginError:
                return p, False, None, False
            except Exception as e:  # noqa: BLE001
                log.error("reading the groups of %s failed (%s)", p.id, e.__class__.__name__)
                return p, False, None, False

        if not tools:
            return {"done": False, "why": "no_tool", "counts": None, "tools": []}
        with ThreadPoolExecutor(max_workers=len(tools)) as pool:
            found = list(pool.map(ask, tools))
        open_ = [f for f in found if not f[1]]
        counts = [f[2] for f in found if f[2]]
        # Every tool counts the same people's groups, so they are never added up: one count when all agree, else each tool's own.
        same = len(counts) == len(found) and (len(found) == 1 or (not open_ and len(set(counts)) == 1))
        each = [{"name": named(p), "matched": c[0], "total": c[1]} for p, _, c, _ in found if c] if len(found) > 1 and not same else []
        return {"done": not open_, "why": "" if not open_ else "to_match" if all(f[3] for f in open_) else "silent",
                "counts": {"matched": counts[0][0], "total": counts[0][1]} if same else None, **({"each": each} if each else {}),
                "tools": [{"id": p.id, "name": named(p)} for p, *_ in open_]}

    def connected(p: EndUserPlugin) -> bool:
        """The console has the tool this plug-in asks, whichever id its package plugs in under."""
        tool = registry.get(plugged(registry, p.tool))
        return tool is not None and tool.usable

    def view(person: dict[str, Any]) -> dict[str, Any]:
        return {"on": switch.on(), "address": address(), "sign_in": switch.provider() is not None, "username": switch.named(),
                "groups": groups(person), "kinds": kinds(), "test": switch.last, "page": {"help": shown.help, "message": shown.message},
                "plugins": shown.view(connected), "held_back": not_yet(), **facts()}

    @router.get("/api/v1/settings/end-user-services")
    def get_view(request: Request) -> Any:
        person = team(request)
        return person if isinstance(person, JSONResponse) else view(person)

    @router.post("/api/v1/settings/end-user-services/test")
    def test(request: Request) -> Any:
        person = team(request)
        if isinstance(person, JSONResponse):
            return person
        browser = browser_value(request)
        go = switch.start_test(browser)
        if not go:
            return JSONResponse({"error": NO_AWS}, status_code=409)
        resp = JSONResponse({"go": go})
        keep_browser(resp, browser)
        return resp

    def turn(person: dict[str, Any], on: bool, since: int) -> Any:
        if not on:
            return view(person) if switch.turn_off() else JSONResponse({"error": OFF_NOT_SAVED}, status_code=500)
        now = view(person)  # asks the tools: as long as the slowest one takes
        if now["held_back"]:
            return JSONResponse({"error": now["held_back"] if switch.offs == since else TURNED_OFF}, status_code=409)
        try:
            if not switch.turn_on(since):
                return JSONResponse({"error": TURNED_OFF}, status_code=409)
        except (state.StateError, OSError) as e:
            log.error("the switch of End user services could not be saved (%s)", e.__class__.__name__)
            return JSONResponse({"error": NOT_SAVED}, status_code=500)
        return view(person)

    @router.post("/api/v1/settings/end-user-services")
    async def set_on(request: Request) -> Any:
        since = switch.offs
        person = await run_in_threadpool(team, request)
        if isinstance(person, JSONResponse):
            return person
        try:
            body = await read_json(request)
        except Unreadable as e:
            return JSONResponse({"error": e.words}, status_code=e.status)
        if not isinstance(body, dict) or not isinstance(body.get("on"), bool):
            return JSONResponse({"error": "Say on: true or false."}, status_code=422)
        return await run_in_threadpool(turn, person, body["on"], since)

    def saved(person: dict[str, Any], save: Callable[[], str | None]) -> Any:
        """save: "" or None when it is saved, else why it was not."""
        try:
            why = save()
        except (state.StateError, OSError) as e:
            log.error("what the page of End user services shows could not be saved (%s)", e.__class__.__name__)
            return JSONResponse({"error": PAGE_NOT_SAVED}, status_code=500)
        return JSONResponse({"error": why}, status_code=409) if why else view(person)

    async def asked(request: Request) -> tuple[dict[str, Any], Any] | JSONResponse:
        """Who asks, when an admin does, and what they sent."""
        person = await run_in_threadpool(team, request)
        if isinstance(person, JSONResponse):
            return person
        try:
            return person, await read_json(request)
        except Unreadable as e:
            return JSONResponse({"error": e.words}, status_code=e.status)

    @router.post("/api/v1/settings/end-user-services/page")
    async def set_page(request: Request) -> Any:
        got = await asked(request)
        if isinstance(got, JSONResponse):
            return got
        texts = shown.checked(got[1])
        if texts is None:
            return JSONResponse({"error": PAGE_WRONG}, status_code=422)
        return await run_in_threadpool(saved, got[0], lambda: shown.save_texts(*texts))

    @router.post("/api/v1/settings/end-user-services/plugin")
    async def set_plugin(request: Request) -> Any:
        got = await asked(request)
        if isinstance(got, JSONResponse):
            return got
        person, body = got
        if not plugin_change(body, shown.plugins):
            return JSONResponse({"error": PLUGIN_WRONG}, status_code=422)
        return await run_in_threadpool(saved, person, lambda: shown.change(body["id"], body.get("on"), body.get("switches", {}), connected))

    return router


def plugin_change(body: Any, plugins: dict[str, EndUserPlugin]) -> bool:
    """Whether this is a change to a plug-in there is, and to switches it has."""
    if not isinstance(body, dict) or not {"id"} < set(body) <= {"id", "on", "switches"} or not isinstance(body["id"], str) or body["id"] not in plugins:
        return False
    switches = body.get("switches", {})
    return (isinstance(body.get("on", True), bool) and isinstance(switches, dict) and set(switches) <= {s.key for s in plugins[body["id"]].switches}
            and all(isinstance(v, bool) for v in switches.values()))
