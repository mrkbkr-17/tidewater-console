"""Settings > People: the two AWS groups changed while Sign in with AWS is on. Set up first in firstrun/; shown by people_page.py.

    POST /api/v1/people/groups/users         {group, name}: this AWS group is for users from now on; End user services goes on with it when
                                             nothing holds it back. Answer: {end_user_services}
    POST /api/v1/people/groups/users/stop    {}: no group for users any more; the group stays in AWS
    POST /api/v1/people/groups/admins/new    {group, name}: the group the asker wants for admins. Nothing changes yet
    GET  /api/v1/people/groups/admins/new    how far they are: {state, name, person, email, said}
    POST /api/v1/people/groups/admins/check  {}: one sign-in with AWS that signs no one in (JSON: {"go": address})
    POST /api/v1/people/groups/admins        {}: the checked group is for admins from now on

Console admins only. Another group for admins is taken only after AWS said, in a sign-in of its own, that the asker is in it, so nobody locks
themselves out; for the admin account, whoever signs in there. The answer is checked like every sign-in (signin/saml.py). What was asked and
the answer are kept in memory only, for ten minutes after the check, and count for the sign-in that was on then.

A change is one write of the sign-in's own file (signin/groups.py has the shape). Whoever's sign-in opens nothing any more is signed out at
once; everybody else stays, and what they may do is asked afresh at every request (people.py).
"""

from __future__ import annotations

import logging
import secrets
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from starlette.concurrency import run_in_threadpool

from . import guard
from .errors import error
from .firstrun import state
from .firstrun.identity_center import NOT_A_GROUP_ID, NOT_A_GROUP_NAME, SAME_GROUP, IdentityCenterSetup, MetadataRefused
from .firstrun.web import FirstRun, page
from .guard import Who
from .limits import Unreadable, read_json
from .people import LONG_ID, OWNER_ID, People, group_name_ok
from .session import Sessions
from .settings import group_key
from .signin import groups as two_groups
from .signin.groups import ADMINS, USERS, Group
from .signin.providers import IdentityCenterProvider, Pending, ProviderSlot, check_test_answer
from .signin.saml import NOT_AWS_ID, SamlRefused, not_aws_id
from .signin.web import BROWSER, OWNER_NAMED, SIGN_IN_OVER, browser_value, keep_browser
from .end_user_services import Switch

log = logging.getLogger("tidewater_console.people")

CHECK_PAGE = "/app/settings/people/check"
CHECKED_SECONDS = 10 * 60
MAX_WAITING = 100
ADMINS_ONLY = "Only an admin can change the groups."
NO_AWS = "Sign in with AWS is not on yet."
USERS_GROUP = "This is the group for users. All of them would become admins. Make a new group and paste its ID."
CHANGED = "Someone just changed the sign-in settings. Reload the page."
CHECK_FIRST = "Check first that you’re in the new group."
NOT_SAVED = "The console could not save this. Nothing was changed."


class GroupRefused(Exception):
    """A change that was not made, in plain words, with the status to answer."""

    def __init__(self, status: int, plain: str) -> None:
        super().__init__(plain)
        self.status, self.plain = status, plain


@dataclass
class New:
    """A group one admin wants for admins."""
    asker: str
    group: str
    name: str
    sign_in: tuple[str, dict[str, Any]]   # the address and the sign-in that was on when they asked
    token: str
    at: float
    state: str = "waiting"   # waiting, in, not_in, someone_else, failed
    person: str = ""
    email: str = ""
    said: str = ""


class GroupChanges:
    """Changes to the two groups of the sign-in that is on, and the checks before a new group for admins."""

    def __init__(self, first_run: FirstRun, people: People, slot: ProviderSlot, sessions: Sessions, own_page: Switch | None,
                 held_back: Callable[[], str] | None, clock: Callable[[], float] = time.time) -> None:
        """own_page: End user services' switch; None: this console doesn't have it, so there is no group for users to change.
        held_back: why it can't be turned on yet, or "" (end_user_services.py)."""
        self.held_back = held_back or (lambda: "")
        self.fr, self.people, self.slot, self.sessions, self.own_page, self.clock = first_run, people, slot, sessions, own_page, clock
        self.pending = Pending()  # checks on their way to AWS and back
        self.new: dict[str, New] = {}  # by who asked: one at a time each
        self.lock = threading.Lock()

    # ------------------------------------------------------------ the sign-in and its groups as they are

    def now(self) -> tuple[tuple[str, dict[str, Any]], Group, Group | None]:
        """The sign-in that is on, with its groups. GroupRefused when none was set up from the console."""
        rule = self.slot.rule
        try:
            found = self.fr.ic.active()
        except state.StateError:
            found = None
        admins = rule.group(ADMINS) if rule is not None else None
        if rule is None or found is None or admins is None:
            raise GroupRefused(409, NO_AWS)
        if found != self.fr.in_use:
            raise GroupRefused(409, CHANGED)
        return found, admins, rule.group(USERS)

    @staticmethod
    def typed(group: str, name: str, other: Group | None, same: str) -> tuple[str, str]:
        """The ID and the name as they are kept, or what is wrong with them. other: the other group; same: said when it is that one."""
        group, name = group.strip().lower(), name.strip()
        if not LONG_ID.fullmatch(group):
            raise GroupRefused(422, NOT_A_GROUP_ID)
        if not group_name_ok(name):
            raise GroupRefused(422, NOT_A_GROUP_NAME)
        if other is not None and group_key(other.aws_group) == group_key(group):
            raise GroupRefused(422, same)
        return group, name

    def _keep(self, was: tuple[str, dict[str, Any]], access: dict[str, Any], learned: dict[str, str], **more: str) -> None:
        """With fr.switching held. was: the sign-in the change is for; the file must still hold that one."""
        base, active = was
        ic = self.fr.ic
        after = {**active, "access": access, **more}
        rule = ic.rule(after)  # read as at every start: nothing is written that would not be read
        try:
            with ic.lock:
                doc = ic.doc()
                if (doc["base"], doc["active"]) != was:
                    raise GroupRefused(409, CHANGED)
                doc["active"] = after
                ic._write(doc)
        except (state.StateError, MetadataRefused, OSError) as e:
            log.error("the groups could not be saved (%s)", e.__class__.__name__)
            raise GroupRefused(500, NOT_SAVED) from None
        # The provider stays the same one, so a sign-in on its way to AWS still counts, under the new groups.
        self.fr.in_use, self.slot.rule = (base, after), rule
        self.people.learn(learned)

    def _end(self) -> None:
        """Whoever's sign-in opens nothing any more is signed out."""
        on = self.own_page is not None and self.own_page.on()
        self.sessions.end_where(lambda groups: not self.people.lands(groups, on))

    # ------------------------------------------------------------ the group for users

    def set_users(self, group: str, name: str) -> bool:
        """Whether its people can open End user services now."""
        assert self.own_page is not None  # build_router
        with self.fr.switching:
            was, admins, _ = self.now()
            group, name = self.typed(group, name, admins, SAME_GROUP)
            self._keep(was, two_groups.written(admins.aws_group, admins.name, group, name), {group: name})
            on = self.own_page.on()
            if not on:
                since = self.own_page.offs
                try:  # the same check as on its own page in Settings, which shows what is still to do
                    on = not self.held_back() and self.own_page.turn_on(since)
                except (state.StateError, OSError) as e:
                    log.error("End user services could not be turned on (%s)", e.__class__.__name__)
            self._end()
        return on

    def stop_users(self) -> None:
        """No group for users any more. Whoever only had that one is signed out."""
        with self.fr.switching:
            was, admins, users = self.now()
            if users is not None:
                self._keep(was, two_groups.written(admins.aws_group, admins.name), {})
            self._end()

    # ------------------------------------------------------------ another group for admins

    def ask(self, asker: str, group: str, name: str) -> None:
        """Notes the group this admin wants for admins, in place of one they asked for before. Nothing changes yet."""
        was, _, users = self.now()
        group, name = self.typed(group, name, users, USERS_GROUP)
        with self.lock:
            self.new.pop(asker, None)
            while len(self.new) >= MAX_WAITING:
                del self.new[next(iter(self.new))]
            self.new[asker] = New(asker, group, name, was, secrets.token_urlsafe(16), self.clock())

    def asked(self, asker: str) -> New | None:
        """What this admin asked for; a check from too long ago is to do again."""
        with self.lock:
            new = self.new.get(asker)
            if new is not None and new.state != "waiting" and self.clock() - new.at > CHECKED_SECONDS:
                new.state = "waiting"
            return new

    def start(self, asker: str, browser: str) -> str:
        """The address at AWS for the check, for this browser only."""
        was, _, _ = self.now()
        new = self.asked(asker)
        if new is None or new.sign_in != was:
            raise GroupRefused(409, CHANGED)
        with self.lock:
            new.state, new.token = "waiting", secrets.token_urlsafe(16)
        # A fresh sign-in: with an older one open there, AWS sends the groups from before.
        provider = IdentityCenterProvider(None, self.pending, saml=IdentityCenterSetup.saml(*was))
        return provider.start(new.token, datetime.now(timezone.utc), browser, force=True)

    async def answer(self, request: Request, form: dict[str, str]) -> Response | None:
        """AWS's answer to a check. It signs no one in and changes nothing. None: it answers no check."""
        rid, now = form.get("RelayState", ""), datetime.now(timezone.utc)
        if not rid or not self.pending.outstanding(rid, now):
            return None
        if not self.pending.asked_by(rid, request.cookies.get(BROWSER, "")):  # the check itself stays open for the one that asked
            return page("The test didn’t work", "<p>This test wasn’t started in this browser, so it doesn’t count here. Test again.</p>", 403)
        token = self.pending.use(rid)
        with self.lock:
            new = next((n for n in self.new.values() if token and n.token == token), None)
        if new is not None:
            found = await run_in_threadpool(self._checked, new, form.get("SAMLResponse", ""), rid, now)
            with self.lock:
                if new.token == token:  # else they asked again meanwhile
                    new.state, new.person, new.email, new.said = found
                    new.at, new.token = self.clock(), ""
        return RedirectResponse(CHECK_PAGE, 303)

    def _checked(self, new: New, raw: str, rid: str, now: datetime) -> tuple[str, str, str, str]:
        """(state, name, email, why): who signed in, and whether AWS says they are in the new group."""
        try:
            was, _, _ = self.now()
        except GroupRefused as e:
            return "failed", "", "", e.plain
        if was != new.sign_in:
            return "failed", "", "", CHANGED
        try:
            who = check_test_answer(raw, IdentityCenterSetup.saml(*was), rid, now, self.pending)
        except SamlRefused as e:
            log.warning("the check of a new group for admins was refused (%s)", e.reason)
            return "failed", "", "", str(e)
        name = who.name or who.username or who.email or who.directory_id
        until = who.session_not_on_or_after
        if who.directory_id == OWNER_ID:
            return "failed", "", "", OWNER_NAMED
        if not_aws_id(who.directory_id, who.name, who.email, who.groups):
            return "failed", "", "", NOT_AWS_ID
        if until is not None and until <= now:
            return "failed", "", "", SIGN_IN_OVER
        if new.asker not in (OWNER_ID, who.directory_id):  # an admin by AWS: they themselves must be in it
            return "someone_else", name, who.email, ""
        return ("in" if group_key(new.group) in set(map(group_key, who.groups)) else "not_in"), name, who.email, ""

    def set_admins(self, asker: str) -> None:
        """The group this admin was checked in is for admins from now on."""
        with self.fr.switching:
            was, _, users = self.now()
            new = self.asked(asker)
            if new is None or new.state != "in":
                raise GroupRefused(409, CHECK_FIRST)
            if new.sign_in != was:
                raise GroupRefused(409, CHANGED)
            # Whoever was checked is an admin for certain, so theirs is the name somebody without access is told to ask.
            self._keep(was, two_groups.written(new.group, new.name, *((users.aws_group, users.name) if users else ())),
                       {new.group: new.name}, admin_name=new.person)
            with self.lock:
                self.new.pop(asker, None)
            self._end()


def build_router(changes: GroupChanges, people: People, who: Who) -> APIRouter:
    """The addresses at the top of this file, for admins only."""
    router = APIRouter()
    at = "/api/v1/people/groups"

    def admin(request: Request) -> str | JSONResponse:
        """The asker's ID, or the refusal."""
        person = guard.allowed(request, who, people.console_admin, ADMINS_ONLY)
        return person if isinstance(person, JSONResponse) else person["id"]

    async def change(request: Request, fields: tuple[str, ...], work: Callable[..., dict[str, Any]]) -> Any:
        """work(asker, *fields), once the asker is an admin and sent these fields, as words, and no others."""
        asker = await run_in_threadpool(admin, request)
        if isinstance(asker, JSONResponse):
            return asker
        try:
            body = await read_json(request)
        except Unreadable as e:
            return error(e.status, e.words)
        if not isinstance(body, dict) or set(body) != set(fields) or not all(isinstance(v, str) for v in body.values()):
            return error(422, f"Send {' and '.join(fields)}, as text." if fields else "Send an empty JSON object.")
        try:
            return await run_in_threadpool(work, asker, *(body[f] for f in fields))
        except GroupRefused as e:
            return error(e.status, e.plain)

    if changes.own_page is not None:
        @router.post(at + "/users")
        async def users(request: Request) -> Any:
            return await change(request, ("group", "name"), lambda _, group, name: {"saved": True, "end_user_services": changes.set_users(group, name)})

        @router.post(at + "/users/stop")
        async def stop(request: Request) -> Any:
            def work(_: str) -> dict[str, Any]:
                changes.stop_users()
                return {"saved": True}
            return await change(request, (), work)

    @router.post(at + "/admins/new")
    async def new(request: Request) -> Any:
        def work(asker: str, group: str, name: str) -> dict[str, Any]:
            changes.ask(asker, group, name)
            return {"saved": True}
        return await change(request, ("group", "name"), work)

    @router.get(at + "/admins/new")
    def how_far(request: Request) -> Any:
        asker = admin(request)
        if isinstance(asker, JSONResponse):
            return asker
        n = changes.asked(asker)
        return {"state": "none"} if n is None else {"state": n.state, "name": n.name, "person": n.person, "email": n.email, "said": n.said}

    @router.post(at + "/admins/check")
    async def check(request: Request) -> Any:
        browser = browser_value(request)
        found = await change(request, (), lambda asker: {"go": changes.start(asker, browser)})
        if isinstance(found, JSONResponse):
            return found
        resp = JSONResponse(found)
        keep_browser(resp, browser)
        return resp

    @router.post(at + "/admins")
    async def admins(request: Request) -> Any:
        def work(asker: str) -> dict[str, Any]:
            changes.set_admins(asker)
            return {"saved": True}
        return await change(request, (), work)

    return router
