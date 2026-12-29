"""What Settings > People shows: the two AWS groups, and who can use Tidewater through them.

    GET /api/v1/people/list     the groups, the people, and the address of End user services
    GET /api/v1/people/group-names?group=ID   {names: {ID: name}, aws: [ID]} for the sign-in pages; aws: the ones AWS named just now

Console admins only, and only reads: the groups are changed by people_groups.py. What a group opens is asked of people.py.

Who is in a group: a person who is signed in has the groups their sign-in named, as those are what counts. For everybody else
AWS is asked through the S3 tool (GET /v1/group-people, admins only; read each time, never kept). That answer names people by
their AWS user name, and the sign-in by its own ID (the SAML subject). Whether the two are the same word is AWS's choice and is
not assumed: they are only when somebody known here by ID is in a group by that very user name. Until that is seen, the group of
somebody who signed in before is not known unless they are signed in now, and a person of the same name is not listed twice.

What a group is called: its name comes from AWS, else from the last time AWS said it (people.py, group-names.json), else it is the one
typed at the setup. Its long ID is never shown: with no name, a group shows as "Group with an ID ending in 1a2b".
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Iterable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from . import guard
from .errors import error
from .firstrun import state
from .guard import Who
from .people import ADMINS_ONLY, LONG_ID, OWNER_ID, UNREADABLE, People
from .plugins.client import PluginError
from .session import Sessions
from .settings import group_key
from .signin.groups import ADMINS

MAX_ASKED = 8  # groups one page asks AWS about, at the same time: each is a read of the whole directory
MAX_NAMED = 200


class NoReader(Exception):
    """No tool here can read a group for this person."""


# (the asker, a group's name or ID) -> the S3 tool's answer; NoReader or PluginError when there is none
Directory = Callable[[dict[str, Any], str], Any]
# (the asker) -> the S3 tool's list of every group, the same way
AllGroups = Callable[[dict[str, Any]], Any]


class Members:
    """The people of some groups, asked for at the same time. A group that could not be read is in `failed`."""

    def __init__(self, directory: Directory, asker: dict[str, Any], groups: Iterable[str]) -> None:
        self.names: dict[str, str] = {}                 # group -> its name in AWS
        self.people: dict[str, dict[str, str]] = {}     # group -> {user name: name}
        self.complete: set[str] = set()                 # the groups whose list is whole
        self.failed: dict[str, Exception] = {}
        asked = list(dict.fromkeys(groups))[:MAX_ASKED]
        if not asked:
            return

        def one(group: str) -> Any:
            try:
                return directory(asker, group)
            except (NoReader, PluginError) as e:
                return e
        with ThreadPoolExecutor(max_workers=len(asked), thread_name_prefix="people") as pool:
            for group, doc in zip(asked, pool.map(one, asked)):
                if isinstance(doc, Exception):
                    self.failed[group] = doc
                elif not self._take(group, doc):
                    self.failed[group] = PluginError(502, "it sent an answer the console cannot read")

    def _take(self, group: str, doc: Any) -> bool:
        listed = doc.get("people") if isinstance(doc, dict) else None
        if not isinstance(listed, list) or not isinstance(doc.get("group"), str) or not all(
                isinstance(p, dict) and isinstance(p.get("name"), str) and isinstance(p.get("user_name"), str) for p in listed):
            return False
        self.names[group] = doc["group"] or group
        self.people[group] = {p["user_name"]: p["name"] or p["user_name"] for p in listed if p["user_name"]}
        if doc.get("complete") is True:
            self.complete.add(group)
        return True


def names_in_aws(ask: AllGroups, asker: dict[str, Any]) -> dict[str, str] | None:
    """{group: its name} of every group in AWS now, for this page and the setup's; None when AWS or the tool doesn't say."""
    try:
        doc = ask(asker)
    except (NoReader, PluginError):
        return None
    found = doc.get("groups") if isinstance(doc, dict) else None
    if not isinstance(found, list) or not all(
            isinstance(g, dict) and isinstance(g.get("id"), str) and g["id"] and isinstance(g.get("name"), str) for g in found):
        return None
    return {group_key(g["id"]): g["name"] for g in found}


def shown_as(group: str, names: dict[str, str]) -> str:
    """A group's name for a page, never its long ID: with no name known, the ID's last four signs tell it from another."""
    return names.get(group) or (f"Group with an ID ending in {group[-4:]}" if LONG_ID.fullmatch(group) else group)


def _read_state(members: Members, groups: list[str]) -> dict[str, str]:
    """How reading the groups went, the worst of them: read, refused (AWS says no), none (no tool to read them) or failed (anything else)."""
    said = [members.failed[g] for g in groups if g in members.failed]
    if not said:
        return {"state": "read", "why": ""}
    if any(isinstance(e, NoReader) for e in said):
        return {"state": "none", "why": ""}
    why = next((e.plain for e in said if isinstance(e, PluginError)), "")
    return {"state": "refused" if "permission" in why.lower() or "not allow" in why.lower() else "failed", "why": why}


def build_router(people: People, who: Who, sessions: Sessions, directory: Directory, all_groups: AllGroups, mode: Callable[[], str],
                 own_page: Callable[[], dict[str, Any] | None]) -> APIRouter:
    """mode: "aws" (set up from the console), "password" (only the admin account signs in) or "file" (the settings file names it).
    own_page: whether End user services is on, and its address; None: this console doesn't have it, and the group for users opens nothing."""
    router = APIRouter()

    def admin(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.allowed(request, who, people.console_admin, ADMINS_ONLY)

    @router.get("/api/v1/people/list")
    def listed(request: Request) -> Any:
        me = admin(request)
        if isinstance(me, JSONResponse):
            return me
        try:
            seen = {p["id"]: p for p in people.seen()}
        except (state.StateError, OSError):
            return error(500, UNREADABLE)
        rule, how = people.rule(), mode()
        own = own_page()
        kept = {g.id: g for g in rule.groups if g.id == ADMINS or own is not None} if rule is not None and how == "aws" else {}
        aws = {i: group_key(g.aws_group) for i, g in kept.items()}  # admins and users -> as AWS sends them
        members = Members(directory, me, aws.values())
        people.learn(members.names)
        known = people.group_names()
        opened = sessions.open_groups()

        here = {u: n for g in aws.values() for u, n in members.people.get(g, {}).items()}
        read = bool(aws) and all(g in members.people for g in aws.values())
        whole = read and all(g in members.complete for g in aws.values())
        same = any(u in {*seen} - {OWNER_ID} for u in here)  # AWS's user names are the IDs the sign-in uses

        def in_groups(pid: str, by_name: bool) -> list[str] | None:
            """The groups of Tidewater they are in; None when that is not known. by_name: the ID is AWS's user name."""
            mark = sessions.owner_of(pid)
            if mark in opened:
                if how == "file":
                    return [ADMINS] if people.console_roles(pid, opened[mark]) else []
                theirs = set(map(group_key, opened[mark]))
                return [i for i, g in aws.items() if g in theirs]
            if not by_name:
                return None
            found = [i for i, g in aws.items() if pid in members.people.get(g, {})]
            return found if found or whole else None

        def row(pid: str, name: str, last: int | None, by_name: bool) -> dict[str, Any]:
            return {"id": pid, "name": name, "last": last, "me": pid == me["id"], "signed_in": sessions.owner_of(pid) in opened,
                    "in": in_groups(pid, by_name), "gone": False}

        rows: list[dict[str, Any]] = []
        if how != "password":
            for p in seen.values():
                if p["id"] == OWNER_ID and people.owner is not None:
                    continue  # the admin account is in no group: the page says so in a card of its own
                r = row(p["id"], p["name"], p["last"], same)
                r["gone"] = whole and same and p["id"] not in here
                if not r["gone"] or r["signed_in"]:  # taken out in AWS: only while they can still be in here
                    rows.append(r)
            names = {r["name"].casefold() for r in rows}
            for user, name in here.items():
                if user in seen or user == OWNER_ID or (not same and name.casefold() in names):
                    continue
                rows.append(row(user, name, None, True))
        rows.sort(key=lambda r: (r["name"].casefold(), r["id"]))

        groups = [{"id": i, "name": known.get(g) or kept[i].name or shown_as(g, {}),
                   "people": len(members.people[g]) if g in members.complete else None} for i, g in aws.items()]
        return {"mode": how, "minutes": people.settings.session_minutes, "read": _read_state(members, list(aws.values())) if aws else None,
                "cut": read and not whole, "groups": groups, "people": rows, **({"end_user_services": own} if own is not None else {})}

    @router.get("/api/v1/people/group-names")
    def named(request: Request) -> Any:
        """Names for the groups a test sign-in sent, and for the ones in use. A group with no known name is left out."""
        person = admin(request)
        if isinstance(person, JSONResponse):
            return person
        asked = request.query_params.getlist("group")[:MAX_NAMED]
        ids = {g: group_key(g) for g in asked if LONG_ID.fullmatch(g)}
        every = names_in_aws(all_groups, person) if ids else None
        if every is not None:
            people.learn({k: every[k] for k in ids.values() if k in every})
        known = people.group_names()
        return {"names": {g: known[k] for g, k in ids.items() if k in known}, "aws": [g for g, k in ids.items() if every is not None and k in every]}

    return router
