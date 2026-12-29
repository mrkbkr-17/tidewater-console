"""The page of a tool before it is installed, in the tool's own words and with its own pictures.

    GET /api/v1/tool-pages/<tool>                {"state":"ready","page":{...}}: the tool's texts, each picture with the address below
                                                 {"state":"unread"}: this computer has no package list of Tidewater yet
                                                 {"state":"none"}: the tool sends no page, so the list of tools says what there is
    GET /api/v1/tool-pages/<tool>/<sha256>.png   one of its pictures; 404 when it can't be had

Nothing about a tool is written here, and what a page may hold is checked by the toolkit's own code
(tidewater_toolkit/tool_page.py), the same that made the page when the tool's package was built. The texts are the field Tidewater-Page of its package, in the package list that apt has already
checked against Tidewater's key. That list also has each picture's checksum, so a picture may come from a plain file server: only from the
address in Tidewater's own sources file, only under pages/<the package>/, and it counts only when the checksum is right. The console gets
it, never the browser, and only once somebody opens the page.

A tool that isn't out has no package in that list. The console brings the page of such a tool itself, in coming_pages/ (made by
scripts/coming_pages.py): the same field, read by the same code, with its pictures beside it, so nothing is fetched. It is used only when
the list was read and doesn't have the tool; a page in the package list always wins.

Kept in tool-pages/ in the state folder: each tool's field and its pictures. The field is read again when the package list has changed.
While the list can't be read, the last good texts and pictures stay.
"""

from __future__ import annotations

import functools
import logging
import re
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any, Callable, Iterable
from urllib.parse import quote

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from tidewater_toolkit.tool_page import FIELD, MAX_PICTURE, picture_matches, read as read_page

from . import apt, channel, guard, tool_ready
from .firstrun import state
from .guard import Who
from .tool_steps.owner import ONLY_ADMIN

log = logging.getLogger("tidewater_console")
FOLDER = "tool-pages"
COMING_PAGES = Path(__file__).resolve().parent / "coming_pages"
COMING = "coming"         # stands where a page has its package's version: a tool that isn't out has none
API = "/api/v1/tool-pages"
KEPT_LIMIT = 128 * 1024   # a kept field: at most 32 KB, and its quotes are written with a backslash
WAIT = 15                 # seconds without a byte
LONGEST = 30.0            # seconds for one picture
AGAIN = 60.0              # seconds before a picture that couldn't be had is asked for again
SHA256 = re.compile(r"[0-9a-f]{64}")
FOREVER = "private, max-age=31536000, immutable"   # a picture's address has its checksum, so it never changes


def read_fields(packages: Iterable[str], ask: Callable[..., str] | None = None) -> dict[str, tuple[str, str]]:
    """(version, the field, "" without one) of each package that apt's list has."""
    names = sorted({p for p in packages if re.fullmatch(apt.PACKAGE, p)})
    out: dict[str, tuple[str, str]] = {}
    if not names:
        return out
    for entry in (ask or apt.ask)("apt-cache", "show", "--no-all-versions", *names).split("\n\n"):
        found = dict(line.split(": ", 1) for line in entry.splitlines() if re.match(r"[A-Z][A-Za-z0-9-]*: ", line))
        if found.get("Package") in names and "Version" in found:
            out.setdefault(found["Package"], (found["Version"], found.get(FIELD, "")))
    return out


@functools.cache
def coming_page(package: str) -> dict[str, Any] | None:
    """The page the console brings for a tool that isn't out; None without one."""
    try:
        field = (COMING_PAGES / package.removeprefix("tidewater-") / "page.json").read_text(encoding="utf-8")
    except OSError:
        return None
    return read_page(field, package, COMING)


def shot_of(page: dict[str, Any] | None, sha: str) -> dict[str, Any] | None:
    """The picture of a page that has this checksum."""
    return next((s for s in page["shots"] if s["sha256"] == sha), None) if page else None


def coming_picture(package: str, sha: str) -> bytes | None:
    """A picture of such a page, from the console's own folder. Its address has its checksum, so apt needn't be asked again."""
    shot = shot_of(coming_page(package), sha)
    if shot is None:
        return None
    try:
        data = (COMING_PAGES / package.removeprefix("tidewater-") / Path(shot["path"]).name).read_bytes()
    except OSError:
        return None
    return data if picture_matches(data, shot) else None


def repository() -> str | None:
    """Where this computer gets Tidewater from, as its own sources file says."""
    return apt.address()


def fetch(url: str) -> bytes | None:
    """One GET of a picture: no redirect is followed, no proxy is used. None when it isn't there or is too large."""
    until = time.monotonic() + LONGEST
    data = b""
    try:
        with channel.opener().open(urllib.request.Request(url, headers={"User-Agent": "tidewater-console"}), timeout=WAIT) as answer:
            if answer.status != 200:
                return None
            while piece := answer.read1(65536):
                data += piece
                if len(data) > MAX_PICTURE or time.monotonic() > until:
                    return None
    except (OSError, ValueError):   # not there, not reached, or a redirect
        return None
    return data


class ToolPages:
    """The pages and pictures of the tools in the package list, kept in the state folder."""

    def __init__(self, entries: Callable[[], list[dict[str, Any]]], on: bool, folder: str | Path, places: apt.Places = apt.Places(),
                 get: Callable[[str], bytes | None] = fetch) -> None:
        """on: apt installed this console. Else apt is never asked, and no tool has such a page."""
        self.entries, self.on, self.folder, self.places, self.get = entries, on, Path(folder).expanduser() / FOLDER, places, get
        self.lock = threading.Lock()
        self.pages: dict[str, dict[str, Any]] | None = None   # by package; None until the kept ones are read
        self.listed: set[str] = set()                         # the packages apt's list had, the last time it was read
        self.read_at: tuple[Any, ...] | None = None           # which package list that was
        self.getting: dict[str, threading.Lock] = {}          # by checksum: two windows get a picture once
        self.failed: dict[str, float] = {}                    # by checksum: when it couldn't be had

    # ------------------------------------------------------------ the texts

    def _list_now(self) -> tuple[Any, ...]:
        """Changes when apt gets another package list, or looked and found the same one."""
        try:
            changed = self.places.lists.stat().st_mtime_ns   # the folder's own time: the files in it have the server's
        except OSError:
            changed = None
        return changed, apt.refreshed(self.places), tuple(sorted(self._packages().values()))

    def _packages(self) -> dict[str, str]:
        return {i: e["apt"] for e in self.entries() if e.get("apt") for i in e["ids"]}

    def _kept(self) -> dict[str, dict[str, Any]]:
        """The pages from before the console started, checked again."""
        out = {}
        for package in set(self._packages().values()):
            try:
                doc = state.read(self.folder / f"{package}.json", KEPT_LIMIT) or {}
            except (state.StateError, OSError, ValueError):
                doc = {}
            field, version = doc.get("field"), doc.get("version")
            page = read_page(field, package, version) if isinstance(field, str) and isinstance(version, str) else None
            if page:
                out[package] = page
        return out

    def _read(self) -> dict[str, dict[str, Any]]:
        """Every tool's page as the package list has it now. The caller holds the lock."""
        if self.pages is None:
            self.pages = self._kept()
        now = self._list_now()
        if now == self.read_at:
            return self.pages
        found = read_fields(self._packages().values())
        if not found:
            return self.pages   # it can't be read: what there was stays, and the next page that opens looks again
        self.read_at, self.listed = now, set(found)
        for package, (version, field) in found.items():
            page = read_page(field, package, version) if field else None
            if field and not page:
                log.warning("tool page: the field %s of %s %s is not as agreed, so it is not used", FIELD, package, version)
            if page == self.pages.get(package):
                continue
            if page:
                self.pages[package] = page
            else:
                self.pages.pop(package, None)
            self._keep(package, version, field if page else "")
        self._clear()
        return self.pages

    def _keep(self, package: str, version: str, field: str) -> None:
        path = self.folder / f"{package}.json"
        try:
            if field:
                state.folder(self.folder)
                state.write(path, {"v": 1, "version": version, "field": field})
            else:
                path.unlink(missing_ok=True)
        except OSError as e:
            log.warning("tool page: %s could not be kept (%s)", package, e.__class__.__name__)

    def _clear(self) -> None:
        """The pictures of older versions go."""
        wanted = {shot["sha256"] for page in (self.pages or {}).values() for shot in page["shots"]}
        try:
            for path in self.folder.glob("*.png"):
                if path.stem not in wanted:
                    path.unlink(missing_ok=True)
        except OSError as e:
            log.warning("tool page: old pictures could not be removed (%s)", e.__class__.__name__)

    def view(self, tool: str) -> dict[str, Any]:
        """What the browser gets for one tool."""
        package = self._packages().get(tool) if self.on else None
        if not package:
            return {"state": "none"}
        with self.lock:
            page, listed = self._read().get(package), package in self.listed
        # A list that is there and doesn't have the tool is no unread list: the tool isn't ready yet.
        absent = not page and not listed and bool(tool_ready.missing([package]))
        if absent:
            page = coming_page(package)
        if page:
            shots = [{k: s[k] for k in ("label", "alt", "width", "height")} | {"src": f"{API}/{tool}/{s['sha256']}.png"} for s in page["shots"]]
            return {"state": "ready", "page": page | {"shots": shots}}
        return {"state": "none" if listed or absent else "unread"}

    # ------------------------------------------------------------ the pictures

    def picture(self, tool: str, sha: str) -> bytes | None:
        """A picture of the tool's page, from this computer or else from the repository. None: the page goes without it."""
        package = self._packages().get(tool) if self.on else None
        if not package:
            return None
        with self.lock:
            shot = shot_of(self._read().get(package), sha)
            if shot is None:
                return coming_picture(package, sha)
            one = self.getting.setdefault(sha, threading.Lock())
        with one:
            path = self.folder / f"{sha}.png"
            try:
                data = path.read_bytes()
            except OSError:
                data = b""
            if data and picture_matches(data, shot):
                return data
            if time.monotonic() - self.failed.get(sha, float("-inf")) < AGAIN:
                return None
            where = repository()
            got = self.get(f"{where}/{quote(shot['path'], safe='/+~:')}") if where else None
            if got is None or not picture_matches(got, shot):
                self.failed[sha] = time.monotonic()
                log.warning("tool page: a picture of %s %s", package, "could not be had" if got is None else "is not the one in the package list")
                return None
            try:
                state.folder(self.folder)
                state.write_bytes(path, got)
            except OSError as e:
                log.warning("tool page: a picture could not be kept (%s)", e.__class__.__name__)
            return got


def build_router(pages: ToolPages, who: Who, team_role: str) -> APIRouter:
    """The two routes, for the people who see the list of tools."""
    router = APIRouter(prefix=API)

    def refused(request: Request) -> JSONResponse | None:
        """The same people as the list of tools (app.py): nobody else is told which tools there are."""
        return guard.refusal(request, who, guard.has(team_role), ONLY_ADMIN)

    @router.get("/{tool}")
    def show(tool: str, request: Request) -> Any:
        return refused(request) or pages.view(tool)

    @router.get("/{tool}/{name}")
    def picture(tool: str, name: str, request: Request) -> Any:
        if no := refused(request):
            return no
        sha = name.removesuffix(".png")
        data = pages.picture(tool, sha) if SHA256.fullmatch(sha) else None
        if data is None:
            return JSONResponse({"error": "There is no such picture."}, status_code=404)
        return Response(data, media_type="image/png", headers={"Cache-Control": FOREVER})

    return router
