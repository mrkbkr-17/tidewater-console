"""Who may do what: the one place that decides it (opens, may).

    GET  /api/v1/people           people who have signed in, and the groups of Sign in with AWS (console admins only)
    POST /api/v1/people/sign-out  {person: <id>}: every sign-in of that person ends now (console admins only)

Two files in the state folder, owner-only: people.json (ID, name and last sign-in of who has signed in, nothing else) and group-names.json (what AWS calls the groups, only to be shown: AWS names a group by a long ID at
sign-in). The rules, asked afresh on every request and every call to a tool, from the groups AWS sent at the sign-in:

1. With Sign in with AWS set up from the console there are two AWS groups (signin/groups.py). The admins open the console: every
   tool and every setting. The users open End user services. In both: both. In neither: nothing, and no sign-in is kept.
2. The owner (the admin account) is in no group and always an admin.
3. Where the settings file itself names the identity provider, its admin group is the admins group (settings.roles_for) and there is
   no users group: anybody else that directory lets in has End user services while it is on, and else no sign-in is kept.
4. A tool is told "admin" of an admin and nothing of anybody else, who does not reach it (role).

A later group is a new row in signin/groups.py and what its values mean in may() here. No check goes anywhere else.
The page Settings > People is drawn from people_page.py, and its groups are changed by people_groups.py.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from pathlib import Path
from typing import Any, Callable, Iterable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import guard
from .errors import error
from .firstrun import state
from .firstrun.owner import OWNER_ID
from .guard import Who
from .limits import json_object
from .settings import GUID, Settings, group_key
from .signin.groups import CONSOLE, SELF_SERVICE, USERS
from .signin.providers import SignInRule

log = logging.getLogger("tidewater_console.people")

ADMIN = "admin"  # the one word a tool is told
SEEN_FILE = "people.json"
NAMES_FILE = "group-names.json"
LONG_ID = re.compile(r"(?:[0-9a-fA-F]{10}-)?" + GUID.pattern)  # how AWS names a group at sign-in
MAX_NAME = 256
MAX_FILE = 60_000  # state.read takes 64 KB
ADMINS_ONLY = "Only an admin can see who can use Tidewater."
UNREADABLE = "The saved list of people can’t be read."


ToolRole = Callable[["dict[str, Any]", str], str]


def is_admin(person: dict[str, Any], tool: str, team_role: str, tool_role: ToolRole | None) -> bool:
    """Whether this person is an admin of this tool: the one question every address of a tool asks first. tool_role: People.role; None
    in a sample whose made-up tools go by the console's team role alone."""
    return team_role in (person.get("roles") or ()) if tool_role is None else tool_role(person, tool) == ADMIN


def opened(rule: SignInRule, groups: Iterable[str]) -> frozenset[str]:
    """What the kept groups open for somebody AWS names these groups for."""
    theirs = set(map(group_key, groups))
    return frozenset(what for g in rule.groups if group_key(g.aws_group) in theirs for what in g.opens)


def folder_of(settings: Settings) -> Path:
    """The state folder, where the two files are."""
    return Path(settings.state_dir).expanduser()


def _size(doc: dict[str, Any]) -> int:
    return len(json.dumps(doc, separators=(",", ":")))


def _name_ok(v: Any) -> bool:
    return isinstance(v, str) and 0 < len(v) <= MAX_NAME and v == v.strip() and v.isprintable()


def group_name_ok(v: Any) -> bool:
    """A name for a group. One that looks like an ID is none."""
    return _name_ok(v) and not LONG_ID.fullmatch(v)


class People:
    """Who may do what, asked afresh each time, and the kept names of people and groups."""

    def __init__(self, folder: Path, settings: Settings, rule: Callable[[], SignInRule | None], owner: Callable[[], bool] | None,
                 clock: Callable[[], float] = time.time, owner_name: Callable[[], str] = lambda: "") -> None:
        """rule: what was picked with Sign in with AWS, as it is now (it can be switched while the console runs); None when the
        settings file names the provider. owner: whether the owner exists; None when this console has no owner sign-in, and
        then the ID "owner" is a person like any other."""
        self.seen_path, self.names_path = folder / SEEN_FILE, folder / NAMES_FILE
        self.learned: dict[str, str] = {}  # what AWS said since the console started; the ones that matter are kept in the file
        self.team_role, self.settings, self.rule, self.owner, self.clock = settings.team_role, settings, rule, owner, clock
        self.owner_name = owner_name
        self.lock = threading.Lock()

    # ------------------------------------------------------------ who may sign in, and who is a console admin

    def opens(self, groups: Iterable[str]) -> frozenset[str]:
        """What these AWS groups open: CONSOLE, SELF_SERVICE, both or nothing. The owner is in no group: ask may() of a person."""
        rule = self.rule()
        if rule is None:
            admin = self.team_role in self.settings.roles_for(tuple(groups))
            return frozenset({CONSOLE, SELF_SERVICE} if admin else {SELF_SERVICE})
        return opened(rule, groups)

    def may(self, person: dict[str, Any], tool: str, action: str = "any", thing: str | None = None) -> bool:
        """May this person (as app.py's who() gives them) do this, in this tool, to this thing? Today an admin may do all of it and
        nobody else anything, so tool, action and thing change no answer yet. Ask with them all the same: a later group may be for
        some tools, for looking only, or for some things."""
        return self.console_admin(person)

    def lands(self, groups: Iterable[str], self_service_on: bool) -> str:
        """Where a sign-in with these groups goes: CONSOLE (the page they asked for), SELF_SERVICE, or "" for nowhere: no sign-in is
        kept then. The same whoever names the identity provider, the console or its settings file. Asked at every request too, so it
        ends with End user services being turned off."""
        found = self.opens(groups)
        return CONSOLE if CONSOLE in found else SELF_SERVICE if SELF_SERVICE in found and self_service_on else ""

    def console_roles(self, person_id: str, groups: Iterable[str]) -> list[str]:
        """The console's own roles of a signed-in person: the one place that says who is a console admin."""
        if self.owner is not None and person_id == OWNER_ID:
            return [self.team_role]
        if self.rule() is None:
            return self.settings.roles_for(tuple(groups))
        return [self.team_role] if CONSOLE in self.opens(groups) else []

    def console_admin(self, person: dict[str, Any]) -> bool:
        """Whether this person, as who() gives them, holds the console's own role."""
        return self.team_role in (person.get("roles") or ())

    def role(self, person: dict[str, Any], tool: str) -> str:
        """What the tool is told of this person: admin, or "" for somebody who does not reach it."""
        return ADMIN if self.may(person, tool) else ""

    def users_group(self) -> str | None:
        """What the users group is called: None when there is none, "" when its name is not known."""
        rule = self.rule()
        found = rule.group(USERS) if rule is not None else None
        return None if found is None else found.name or self.group_names().get(group_key(found.aws_group), "")

    def who_gives_roles(self) -> list[str]:
        """The names somebody whose sign-in opens nothing may ask: the person who set up Sign in with AWS, or was checked for a new group for admins. The admin account is an account, not
        somebody to ask; with nobody to name, the page says "the person who runs this console"."""
        name = self.admin_name() if self.rule() else ""
        return [name] if name else []

    def admin_name(self) -> str:
        """The name of who set up Sign in with AWS, or was checked for its present group for admins, as AWS gave it. "" when it is not known."""
        rule = self.rule()
        return rule.admin_name if rule is not None else ""

    # ------------------------------------------------------------ what a group is called

    def _saved_names(self) -> dict[str, str]:
        try:
            found = (state.read(self.names_path) or {}).get("names")
        except (state.StateError, OSError):
            return {}
        return {k: v for k, v in found.items() if _name_ok(k) and _name_ok(v)} if isinstance(found, dict) else {}

    def group_names(self) -> dict[str, str]:
        """{group as AWS sends it, in small letters: its name}, for showing only. A name decides nothing."""
        return {**self._saved_names(), **self.learned}

    def learn(self, names: dict[str, str]) -> None:
        """What AWS calls these groups now."""
        self.learned.update({group_key(k): v for k, v in names.items() if group_name_ok(v)})
        self.keep_names()

    def keep_names(self) -> None:
        """Save the names of the two groups, so they show also when AWS can't be asked. A file that
        can't be written only means an unknown name later."""
        try:
            with self.lock:
                saved, rule = self._saved_names(), self.rule()
                shown = {group_key(g.aws_group) for g in (rule.groups if rule else ())}
                names = {k: v for k, v in {**saved, **self.learned}.items() if k in shown}
                if names != saved and _size(names) <= MAX_FILE:
                    state.folder(self.names_path.parent)
                    state.write(self.names_path, {"v": 1, "names": names})
        except (state.StateError, OSError) as e:
            log.warning("the names of the groups could not be saved (%s)", e.__class__.__name__)

    # ------------------------------------------------------------ who has signed in

    def signed_in(self, person_id: str, name: str) -> None:
        """Kept at each sign-in: ID, name, when. A list that cannot be written never keeps anyone out."""
        if not _name_ok(person_id):
            return
        try:
            with self.lock:
                people = {p["id"]: p for p in self.seen()}
                people[person_id] = {"id": person_id, "name": name[:MAX_NAME], "last": int(self.clock())}
                kept = sorted(people.values(), key=lambda p: -p["last"])
                while len(kept) > 1 and _size({"people": kept}) > MAX_FILE:
                    kept.pop()  # who has been away the longest
                state.folder(self.seen_path.parent)
                state.write(self.seen_path, {"v": 1, "people": kept})
        except (state.StateError, OSError) as e:
            log.warning("the list of people who signed in could not be saved (%s)", e.__class__.__name__)

    def seen(self) -> list[dict[str, Any]]:
        """Who has signed in, the last to come first. StateError when the file cannot be read."""
        found = (state.read(self.seen_path) or {}).get("people")
        return [{"id": p["id"], "name": p["name"], "last": p["last"]} for p in (found if isinstance(found, list) else [])
                if isinstance(p, dict) and isinstance(p.get("id"), str) and isinstance(p.get("name"), str)
                and type(p.get("last")) is int]


def build_router(people: People, who: Who, tools: Callable[[], list[str]], end: Callable[[str], None]) -> APIRouter:
    """tools: the ids of the tools plugged in now. end: ends every sign-in of a person (session.Sessions.end)."""
    router = APIRouter()

    @router.get("/api/v1/people")
    def listed(request: Request) -> Any:
        no = guard.refusal(request, who, people.console_admin, ADMINS_ONLY)
        if no is not None:
            return no
        try:
            seen = people.seen()
        except (state.StateError, OSError):
            return error(500, UNREADABLE)
        rule = people.rule()
        return {"people": seen, "tools": sorted(tools()), "admin_group": people.settings.admin_group if rule is None else "",
                "sign_in": {"groups": [{"id": g.id, "aws_group": g.aws_group, "name": g.name} for g in rule.groups]} if rule else None}

    @router.post("/api/v1/people/sign-out")
    async def sign_out(request: Request) -> Any:
        return await run_in_threadpool(sign_out_now, request, await json_object(request))

    def sign_out_now(request: Request, body: dict[str, Any] | JSONResponse) -> Any:
        person = guard.allowed(request, who, people.console_admin, "Only the console’s admins can sign someone out.")
        if isinstance(person, JSONResponse):
            return person
        if isinstance(body, JSONResponse):
            return body
        name = body.get("person")
        if set(body) != {"person"} or not isinstance(name, str) or not name:
            return error(422, "Say who to sign out.")
        if name == OWNER_ID and people.owner is not None and person["id"] != OWNER_ID:
            return error(403, "Only the admin account can sign itself out.")
        end(name)
        return {"signed_out": True}

    return router
