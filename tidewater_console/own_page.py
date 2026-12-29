"""End user services' own sign-in page, and what each person keeps on their page.

    GET  /end-user-services?next=/app/end-user-services/...   the sign-in page, on the console's address and certificate; somebody who is
                                                     signed in with AWS goes on to their page. out=1: they just signed out
    GET  /api/v1/end-user-services/kept             {"pins": ["bucket/<key>"], "folders": [{"bucket", "prefix"}]}, the person's own
    POST /api/v1/end-user-services/kept/pin         {"pin": "bucket/<key>", "on": true or false}
    POST /api/v1/end-user-services/kept/folder      {"bucket", "prefix"}: a folder they opened now
    POST /api/v1/end-user-services/kept/clear       {}: forgets the folders

What is kept is names only, never what is in a file: one owner-only file for each person in own-pages/ in the state folder, named by a
fingerprint of their sign-in ID. Whose it is comes from their sign-in alone. The page shows only what is still on the person's list.
Whoever opens the sign-in page is not known yet: it names nobody but who an admin wrote down as the one to ask (Shown).
"""

from __future__ import annotations

import hashlib
import html
import logging
import re
import threading
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from starlette.concurrency import run_in_threadpool

from . import guard
from .end_user_plugins import KINDS, OWNERS, PLUGINS, EndUserPlugin
from .firstrun import state
from .firstrun.web import door_page
from .guard import Who
from .limits import Unreadable, read_json
from .session import AwsIdentity
from .signin.web import OLD_DOOR, OWN_DOOR, END_USER_PAGE, SIGNED_IN, on_own_page, safe_next

log = logging.getLogger("tidewater_console")
AwsWho = Callable[[Request], "tuple[str, AwsIdentity | None]"]

FOLDER = "own-pages"
SETTINGS_FILE = "own-page-settings.json"
MAX_HELP, MAX_MESSAGE = 80, 200
API = "/api/v1/end-user-services/kept"
MAX_PINS, MAX_FOLDERS = 50, 3
MAX_BYTES = 256 * 1024  # of one person's file: 50 long names in letters that take six signs each. state.read takes 64 KB by itself
PIN = re.compile(rf"(?:{'|'.join(KINDS)})/.{{1,300}}")
BUCKET = re.compile(r"[a-z0-9][a-z0-9.\-]{1,61}[a-z0-9]")  # a bucket's name as AWS allows it; end_user_services.py has its files page from it
# The words of its sign-in page.
W = {
    "title": "See and use what you have in AWS",
    "lead": "Sign in the way you sign in to AWS at work. Tidewater never sees your password.",
    "button": "Sign in with AWS",
    "yours": "You see your own access and no one else’s. You can download and upload files where your AWS access allows it.",
    "cant": "Can’t sign in? Ask",
    "admin": "Are you a Tidewater admin?",
    "toConsole": "Sign in to the console",
    "backToConsole": "Back to the console",
    "needs": "This page needs your AWS sign-in.",
    "needsLine": "You are signed in to the console with a Tidewater password. AWS doesn’t know that name. Signing in with AWS signs you out of the admin account.",
    "out": "You are signed out of Tidewater.",
    "outLine": "Your browser may still be signed in to AWS. Sign out there too if other people use this computer.",
}
OFF = "End user services is turned off now."
NOT_KNOWN = "Sign in with AWS first."
NOT_KEPT = "Tidewater could not save this. Nothing was changed."
KEEP_ONE = "Keep at least one plug-in on."
NOT_CONNECTED = "This tool isn’t connected in the console."
SWITCHED_OFF = "An admin turned this off."


def _pin(v: Any) -> bool:
    return isinstance(v, str) and v.isprintable() and PIN.fullmatch(v) is not None


def _folder(v: Any) -> bool:
    return (isinstance(v, dict) and set(v) == {"bucket", "prefix"} and isinstance(v["bucket"], str) and BUCKET.fullmatch(v["bucket"]) is not None
            and isinstance(v["prefix"], str) and len(v["prefix"]) <= 1024 and (v["prefix"] == "" or v["prefix"].endswith("/"))
            and (v["prefix"] == "" or v["prefix"].isprintable()))


class Kept:
    """Each person's pins and last folders. A file that cannot be read counts as empty."""

    def __init__(self, folder: Path) -> None:
        self.folder = Path(folder).expanduser() / FOLDER
        self.lock = threading.Lock()

    def _file(self, person: str) -> Path:
        return self.folder / f"{hashlib.sha256(person.encode()).hexdigest()[:40]}.json"

    def read(self, person: str) -> dict[str, list[Any]]:
        """This person's pins and folders; whatever in the file is no pin or folder is left out."""
        try:
            doc = state.read(self._file(person), MAX_BYTES) or {}
        except (state.StateError, OSError) as e:
            log.warning("what somebody keeps on their own page could not be read (%s)", e.__class__.__name__)
            doc = {}
        pins, folders = doc.get("pins"), doc.get("folders")
        return {"pins": [p for p in pins if _pin(p)][:MAX_PINS] if isinstance(pins, list) else [],
                "folders": [f for f in folders if _folder(f)][:MAX_FOLDERS] if isinstance(folders, list) else []}

    def change(self, person: str, edit: Callable[[dict[str, list[Any]]], None]) -> dict[str, list[Any]]:
        """Raises OSError or StateError when it cannot be saved."""
        with self.lock:
            now = self.read(person)
            before = {k: list(v) for k, v in now.items()}
            edit(now)
            if now != before:
                state.folder(self.folder)
                state.write(self._file(person), {"v": 1, **now})
            return now

    def clear_all(self) -> None:
        """Another identity provider: its people are other people."""
        with self.lock:
            for f in self.folder.glob("*.json") if self.folder.is_dir() else ():
                try:
                    f.unlink()
                except OSError as e:
                    log.warning("what somebody kept on their own page could not be removed (%s)", e.__class__.__name__)


class Shown:
    """What an admin chose for everyone's page: the plug-ins and their switches (end_user_plugins/), who to ask for help, and a message at
    the top. The two texts are plain text, never a page. A file that cannot be read leaves nothing out and says nothing.

    The file: "off", the plug-ins from the start that are off, as it was when they were a fixed list of kinds, so an older file is read
    and an older console reads this one; "added", {id: on} of later plug-ins; "switched_off", {id: [switch]}."""

    def __init__(self, folder: Path, plugins: tuple[EndUserPlugin, ...] = PLUGINS) -> None:
        self.path = Path(folder).expanduser() / SETTINGS_FILE
        self.plugins = {p.id: p for p in plugins}
        self.lock = threading.Lock()
        self.off: frozenset[str] = frozenset()
        self.added: dict[str, bool] = {}
        self.switched_off: dict[str, frozenset[str]] = {}
        self.help = self.message = ""
        try:
            doc = state.read(self.path) or {}
        except (state.StateError, OSError) as e:
            log.warning("what the page of End user services shows could not be read (%s)", e.__class__.__name__)
            return
        self._take(doc)

    def _take(self, doc: dict[str, Any]) -> None:
        """What the file says, but for a plug-in or a switch this console does not have."""
        off, added, switched = doc.get("off"), doc.get("added"), doc.get("switched_off")
        if isinstance(off, list):
            self.off = frozenset(i for i, p in self.plugins.items() if p.from_start and i in off)
        if isinstance(added, dict):
            self.added = {i: added[i] is True for i, p in self.plugins.items() if not p.from_start and i in added}
        if isinstance(switched, dict):
            self.switched_off = {i: frozenset(s.key for s in p.switches if s.key in switched[i])
                                 for i, p in self.plugins.items() if isinstance(switched.get(i), list)}
        if texts := self.checked({k: doc.get(k, "") for k in ("help", "message")}):
            self.help, self.message = texts

    @staticmethod
    def checked(body: Any) -> tuple[str, str] | None:
        """The help name and the message, or None when they cannot be used."""
        if not isinstance(body, dict) or set(body) != {"help", "message"}:
            return None
        for key, most in (("help", MAX_HELP), ("message", MAX_MESSAGE)):
            if not isinstance(body[key], str) or len(body[key].strip()) > most or not body[key].isprintable():
                return None
        return body["help"].strip(), body["message"].strip()

    def _write(self, **change: Any) -> None:
        """With `lock` held. Raises OSError or StateError when it cannot be saved; then nothing changed."""
        now = {"off": self.off, "added": self.added, "switched_off": self.switched_off, "help": self.help, "message": self.message, **change}
        state.folder(self.path.parent)
        state.write(self.path, {"v": 1, **now, "off": sorted(now["off"]), "switched_off": {i: sorted(k) for i, k in now["switched_off"].items()}})
        for name, value in now.items():
            setattr(self, name, value)

    def save_texts(self, help_: str, message: str) -> None:
        """Keeps the two texts, which checked has passed."""
        with self.lock:
            self._write(help=help_, message=message)

    def on(self, plugin: str) -> bool:
        """Whether people have this plug-in's part of the page."""
        p = self.plugins.get(plugin)
        return p is not None and (plugin not in self.off if p.from_start else self.added.get(plugin, False))

    def allows(self, plugin: str, switch: str) -> bool:
        """Whether the plug-in is on and this switch of it is not off."""
        return self.on(plugin) and switch not in self.switched_off.get(plugin, frozenset())

    def change(self, plugin: str, on: bool | None, switches: dict[str, bool], connected: Callable[[EndUserPlugin], bool]) -> str:
        """on: None leaves it as it is. "" when it is saved, else why not. connected: whether the console has the tool; one that is not
        there shows people nothing, so it does not count as the one that stays on."""
        with self.lock:
            p = self.plugins[plugin]
            if on and not self.on(plugin) and not connected(p):
                return NOT_CONNECTED
            if on is False and self.on(plugin) and not any(self.on(i) and connected(q) for i, q in self.plugins.items() if i != plugin):
                return KEEP_ONE
            change: dict[str, Any] = {}
            if on is not None and p.from_start:
                change["off"] = self.off - {plugin} if on else self.off | {plugin}
            elif on is not None:
                change["added"] = {**self.added, plugin: on}
            shut = self.switched_off.get(plugin, frozenset())
            change["switched_off"] = {**self.switched_off, plugin: (shut | {k for k, v in switches.items() if not v}) - {k for k, v in switches.items() if v}}
            self._write(**change)
        return ""

    def view(self, connected: Callable[[EndUserPlugin], bool]) -> list[dict[str, Any]]:
        """The plug-ins for the admin page, which draws them from this alone. "new": nobody added it yet."""
        def standing(p: EndUserPlugin) -> str:
            return "new" if not p.from_start and p.id not in self.added else "on" if self.on(p.id) else "off"
        return [{"id": p.id, "name": p.name, "line": p.line, "tool": p.tool_name, "state": standing(p), "connected": connected(p),
                 "switches": [{"key": s.key, "name": s.name, "line": s.line, "on": s.key not in self.switched_off.get(p.id, frozenset())} for s in p.switches]}
                for p in self.plugins.values()]

    def refuses(self, tool: str, method: str, address: str) -> bool:
        """Whether this address of a tool is shut by its plug-in or one of its switches. Asked on every request: the page leaves the
        button out too, but that is not what keeps anybody out."""
        return any(not self.on(p.id) or any((method, address) in s.closes and not self.allows(p.id, s.key) for s in p.switches)
                   for p in self.plugins.values() if p.tool == tool)

    def of(self, doc: Any) -> Any:
        """A tool's list without the plug-ins that are off, and without owners where they are not shown; None when nothing is left of it."""
        if not isinstance(doc, dict):
            return doc
        out = dict(doc)
        if isinstance(doc.get("rows"), list):
            out["rows"] = [self._row(r) for r in doc["rows"] if not self._left_out(r.get("kind") if isinstance(r, dict) else None)]
        if isinstance(doc.get("kinds"), list) and doc["kinds"]:
            out["kinds"] = [k for k in doc["kinds"] if not self._left_out(k)]
            if not out["kinds"]:
                return None
        return out

    def _left_out(self, kind: Any) -> bool:
        """A kind no plug-in is for is passed on: the page leaves out what it does not know."""
        return isinstance(kind, str) and kind in self.plugins and not self.on(kind)

    def _row(self, row: Any) -> Any:
        if not isinstance(row, dict) or row.get("kind") not in self.plugins or self.allows(row["kind"], OWNERS):
            return row
        return {k: v for k, v in row.items() if k != "owner"}


def own_target(value: str) -> str:
    """Where to go after this sign-in: this page or a bucket's files on it, never anywhere else."""
    target = safe_next(value)
    return target if on_own_page(target) or target == SIGNED_IN else END_USER_PAGE


def _e(text: str) -> str:
    return html.escape(text)


def sign_in_page(target: str, action: str, *, password: bool = False, out: bool = False, help: str = "") -> Response:
    """action: where the button leads. password: signed in to the console with the admin account, whose name AWS does not know."""
    above = ""
    if password:
        above = f'<div class="warn"><b>{_e(W["needs"])}</b>{_e(W["needsLine"])}</div>'
    elif out:
        above = f'<div class="okn" role="status"><b>{_e(W["out"])}</b>{_e(W["outLine"])}</div>'
    asks = f'<p class="cap">{_e(W["cant"])} {_e(help)}.</p>' if help else ""
    to, label = ("/app/", W["backToConsole"]) if password else ("/signin/start", W["toConsole"])
    return door_page(W["title"], f"""{above}<p class="muted">{_e(W["lead"])}</p>
<form method="get" action="{_e(action)}"><input type="hidden" name="next" value="{_e(target)}"><button class="wide">{_e(W["button"])}</button></form>
<p class="cap">{_e(W["yours"])}</p>{asks}<p class="cap foot">{_e(W["admin"])} <a href="{to}">{_e(label)}</a></p>""")


def not_yet_page(username: str, ask: str, users_group: str | None, aws: bool = True) -> Response:
    """AWS let them in, but their groups open nothing here. ask: who set the sign-in up, "" when not known. users_group: what the group
    is called; None when there is none, or when End user services is off, as being in it would not help then. aws: False when the
    settings file names the sign-in, which need not be AWS's."""
    tell = " Tell them your sign-in name:" if username else ""
    name = f'<p class="mono pick">{_e(username)}</p>' if username else ""
    whom = ask or ("the person who manages AWS where you work" if aws else "the person who manages sign-ins where you work")
    service = "AWS sign-in" if aws else "sign-in"
    if users_group is None:
        way = f"<p>This Tidewater is only for admins. If you should be one, ask {_e(whom)} to add you.{tell}</p>"
    else:
        way = f"<p>Ask {_e(whom)} to add you to {_e(users_group or 'the group for users')}.{tell}</p>"
    back = OWN_DOOR if users_group is not None else "/signin/start"
    return door_page("You can’t use Tidewater yet", f"<p class=\"muted\">Your {service} worked, but it doesn’t open Tidewater. You are signed out "
                     f"again.</p>{way}{name}<p class=\"cap\">Were you just added? Sign out of your {service} page first, then sign in again.</p>"
                     f'<p><a href="{back}">Back to sign in</a></p>', 403)


def own_door(on: Callable[[], bool], who: Who, aws_who: AwsWho, action: str, shown: Shown) -> Callable[[Request], Response]:
    """The console's own sign-in page, for a console without the app (end_user_app.py). action: the address that starts a sign-in with AWS."""
    def door(request: Request) -> Response:
        if not on():  # that page says so to who is signed in; anybody else signs in to the console
            return RedirectResponse(END_USER_PAGE, 303)
        target, person = own_target(request.query_params.get("next", "")), who(request)
        if person is not None and aws_who(request)[1] is not None:
            return RedirectResponse(target, 303)
        return sign_in_page(target, action, password=person is not None, out=request.query_params.get("out") == "1", help=shown.help)
    return door


def build_router(on: Callable[[], bool], who: Who, aws_who: AwsWho, kept: Kept, shown: Shown) -> APIRouter:
    """on: whether End user services is on."""
    router = APIRouter()

    @router.get(OLD_DOOR)
    def old_door(request: Request) -> Response:
        return RedirectResponse(OWN_DOOR + (f"?{request.url.query}" if request.url.query else ""), 303)

    def person_of(request: Request) -> str | JSONResponse:
        person = guard.signed_in(request, who)
        if isinstance(person, JSONResponse):
            return person
        if not on():
            return JSONResponse({"error": OFF}, status_code=403)
        if aws_who(request)[1] is None:
            return JSONResponse({"error": NOT_KNOWN}, status_code=403)
        return str(person["id"])

    @router.get(API)
    def read(request: Request) -> Any:
        person = person_of(request)
        return person if isinstance(person, JSONResponse) else kept.read(person)

    def changed(person: str, edit: Callable[[dict[str, list[Any]]], None]) -> Any:
        try:
            return kept.change(person, edit)
        except (state.StateError, OSError) as e:
            log.error("what somebody keeps on their own page could not be saved (%s)", e.__class__.__name__)
            return JSONResponse({"error": NOT_KEPT}, status_code=500)

    @router.post(API + "/{what}")
    async def change(what: str, request: Request) -> Any:
        person = await run_in_threadpool(person_of, request)
        if isinstance(person, JSONResponse):
            return person
        try:
            body = await read_json(request)
        except Unreadable as e:
            return JSONResponse({"error": e.words}, status_code=e.status)
        if what == "pin" and isinstance(body, dict) and set(body) == {"pin", "on"} and _pin(body["pin"]) and isinstance(body["on"], bool):
            pin, wanted = body["pin"], body["on"]
            if wanted and pin not in (now := await run_in_threadpool(kept.read, person))["pins"] and len(now["pins"]) >= MAX_PINS:
                return JSONResponse({"error": f"You can pin {MAX_PINS} things at most. Unpin one first."}, status_code=409)

            def edit(doc: dict[str, list[Any]]) -> None:
                if wanted and pin not in doc["pins"]:
                    doc["pins"] = [*doc["pins"], pin][:MAX_PINS]
                elif not wanted:
                    doc["pins"] = [p for p in doc["pins"] if p != pin]
        elif what == "folder" and _folder(body):
            if not shown.on("bucket"):
                return JSONResponse({"error": SWITCHED_OFF}, status_code=403)

            def edit(doc: dict[str, list[Any]]) -> None:
                doc["folders"] = [body, *(f for f in doc["folders"] if f != body)][:MAX_FOLDERS]
        elif what == "clear" and body == {}:
            def edit(doc: dict[str, list[Any]]) -> None:
                doc["folders"] = []
        elif what in ("pin", "folder", "clear"):
            return JSONResponse({"error": "Tidewater could not use what was sent."}, status_code=422)
        else:
            return JSONResponse({"error": "The console has no such address."}, status_code=404)
        return await run_in_threadpool(changed, person, edit)

    return router
