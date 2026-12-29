"""The list of released tools that can plug into this console, so an empty console shows what can be added.

Where the list comes from, newest first:
1. The published list (plugins.json, attached to each console release): fetched once a day from the address in the
   built-in list's "updates_from", or from TIDEWATER_CONSOLE_CATALOG_URL (your own; "off" stops fetching).
   Kept in a cache file (with a note of the address it came from), so a console offline or restarted still has the
   last good copy; a cache from another address is not used.
2. The built-in copy (catalog.json beside this file), or your own file (TIDEWATER_CONSOLE_CATALOG_FILE).
A published list can be older than the console that reads it (kept from before an update, or no newer one is out yet): a
tool the local list has in a newer version is then taken from the local list. A list from an address somebody set
(TIDEWATER_CONSOLE_CATALOG_URL) is used as it is.
A console installed with apt fetches no list at all (app.py gives "off" as the address): its list is the
built-in copy, which apt brings up to date with the package. No address is asked, the one in
TIDEWATER_CONSOLE_CATALOG_URL neither, and a cache file left by an earlier version is not read.
Releasing a tool = adding or changing its line in catalog.json and publishing a console release.
Every list is checked the same way; a fetched list that fails a check is ignored (the last good one stays). A bad
local file is an error at start, never a half-read list. TIDEWATER_CONSOLE_CATALOG_FILE=off switches the list off.

An entry's "apt" names its Debian package: a console installed with apt then shows apt's one command instead of the
entry's steps, which are for a copy of the source, and apt's own version instead of the list's. A tool that is plugged
in shows the version it reports itself, whatever apt or a list says.

An entry's "page" holds the tool's name and line before it is installed, and what it does when its package has no page of its own (tool_pages.py); a tool with one is listed on a new console's
Home, and its install line is shown there to copy, never run by the console.

An entry's "setup" has one switch for each level the tool's setup can give it ({"look": true, "limits": false}). A level is switched on only once
its AWS permissions have the owner's yes. A tool with every level off can't be set up, and is in no list unless its state is "coming": then its row
stands there with its name and what it does, and nothing to press. To switch such a tool on, make its state "available" too (levels_on). Only this console's own copy of the list
counts for that, never a fetched one or your own file. A tool without "setup" offers every level it sends.

An entry is "installed" when a registered, answering tool has one of its ids; otherwise its own state:
"available" (it can be installed now, with its steps) or "coming" (being built). A key not known here is passed over,
so a list made for an older console still reads.
"""

from __future__ import annotations

import functools
import json
import re
from pathlib import Path
import logging
import threading
import time
import urllib.error
import urllib.request
from typing import Any, Callable, Iterable

from . import json_depth
from .firstrun.state import write_bytes
from .ledger import LEDGER
from .plugins.text import plain_text

log = logging.getLogger("tidewater_console.catalog")
HERE = Path(__file__).resolve().parent
DEFAULT = HERE / "catalog.json"
ID = re.compile(r"[a-z][a-z0-9-]{0,39}")
STATES = ("available", "coming")
PACKAGE = re.compile(r"tidewater-[a-z0-9][a-z0-9-]{0,39}")   # shown inside a sudo command: nothing else gets there


class CatalogError(ValueError):
    """A list that cannot be used. Its words name the entry and what is wrong with it."""

    pass


def _text(entry: dict[str, Any], key: str, limit: int, required: bool = True) -> str:
    v = entry.get(key, "")
    if not isinstance(v, str) or (required and not v.strip()) or len(v) > limit:
        raise CatalogError(f'catalog entry "{entry.get("id", "?")}": {key} must be text of at most {limit} characters')
    # A tool's name and version are plain words, as in a manifest: a name nobody can see was a row with no name.
    if key != "what" and v.strip() and plain_text(v, limit) is None:
        raise CatalogError(f'catalog entry "{entry.get("id", "?")}": {key} must be plain words')
    return v.strip()


def check_page(entry: dict[str, Any], tid: str) -> dict[str, Any] | None:
    """The optional words of the tool before it is installed: its name, a line for Home and the menu, and what it does. A tool whose
    package has a page of its own (tool_pages.py) says what it does there, and has no "does" here."""
    raw = entry.get("page")
    if raw is None:
        return None
    does = raw.get("does", []) if isinstance(raw, dict) else None
    lines = [{k: plain_text(d.get(k), n) for k, n in (("title", 120), ("text", 400))} if isinstance(d, dict) else {}
             for d in does] if isinstance(does, list) and len(does) <= 8 else None
    name, line = (plain_text(raw.get(k), n) for k, n in (("name", 40), ("line", 120))) if isinstance(raw, dict) else (None, None)
    if not name or not line or lines is None or not all(d and all(d.values()) for d in lines):
        raise CatalogError(f'catalog entry "{tid}": page needs a name and a line, and at most 8 of {{title, text}} in does, in plain words')
    return {"name": name, "line": line, "does": lines}


def check_setup(entry: dict[str, Any], tid: str) -> dict[str, bool]:
    """The optional switches of the tool's levels, by the value the tool sends for each."""
    raw = entry.get("setup", {})
    if not isinstance(raw, dict) or len(raw) > 6 or not all(ID.fullmatch(k) and isinstance(v, bool) for k, v in raw.items()):
        raise CatalogError(f'catalog entry "{tid}": setup must be at most 6 levels, each true or false')
    return raw


def check_entry(entry: Any) -> dict[str, Any]:
    """One tool of a list with every key the console uses, or CatalogError."""
    if not isinstance(entry, dict):
        raise CatalogError("each catalog entry must be an object")
    ids = entry.get("ids") or [entry.get("id")]
    if not isinstance(ids, list) or not all(isinstance(i, str) and ID.fullmatch(i) for i in ids):
        raise CatalogError(f'catalog entry "{entry.get("id", "?")}": ids must be lower-case names')
    state = entry.get("state", "coming")
    if state not in STATES:
        raise CatalogError(f'catalog entry "{ids[0]}": state must be one of {", ".join(STATES)}')
    steps = entry.get("steps", [])
    if not isinstance(steps, list) or len(steps) > 6 or not all(
            isinstance(s, dict) and isinstance(s.get("say"), str) and len(s["say"]) <= 200
            and isinstance(s.get("command", ""), str) and len(s.get("command", "")) <= 200 for s in steps):
        raise CatalogError(f'catalog entry "{ids[0]}": steps must be at most 6 of {{say, command}}')
    package = entry.get("apt", "")
    if not isinstance(package, str) or (package and not PACKAGE.fullmatch(package)):
        raise CatalogError(f'catalog entry "{ids[0]}": apt must be a package name that starts with tidewater-')
    return {"id": ids[0], "ids": ids, "apt": package, "page": check_page(entry, ids[0]), "name": _text(entry, "name", 60), "what": _text(entry, "what", 240),
            "state": state, "version": _text(entry, "version", 20, required=False),
            "steps": [{"say": s["say"].strip(), "command": s.get("command", "").strip()} for s in steps],
            "setup": check_setup(entry, ids[0])}


def parse(doc: Any) -> list[dict[str, Any]]:
    """The tools of a whole list, each checked, no id in two of them."""
    entries = doc.get("tools") if isinstance(doc, dict) else None
    if not isinstance(entries, list) or len(entries) > 50:
        raise CatalogError('the catalog must be {"tools": [...]} with at most 50 tools')
    out = [check_entry(e) for e in entries]
    seen: set[str] = set()
    for e in out:
        if seen & set(e["ids"]):
            raise CatalogError(f'catalog: "{e["id"]}" is listed twice')
        seen |= set(e["ids"])
    return out


def read_file(setting: str = "") -> tuple[list[dict[str, Any]], str]:
    """The local list (built-in or your own file) and its updates_from address; ([], "") when switched off."""
    if setting.strip().lower() == "off":
        return [], ""
    path = Path(setting).expanduser() if setting.strip() else DEFAULT
    try:
        doc = json_depth.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise CatalogError(f"TIDEWATER_CONSOLE_CATALOG_FILE: cannot read {path.name} ({e.__class__.__name__})") from e
    src = doc.get("updates_from", "") if isinstance(doc, dict) else ""
    return parse(doc), src if isinstance(src, str) and src.startswith("https://") else ""


def load(setting: str = "") -> list[dict[str, Any]]:
    """The tools of the local list (read_file), without the address it is updated from."""
    return read_file(setting)[0]


@functools.cache
def switches() -> dict[str, dict[str, bool]]:
    """The switches in the built-in list, by every id of a tool that has them."""
    return {i: e["setup"] for e in load() if e["setup"] for i in e["ids"]}


def levels_on(tid: str) -> frozenset[str] | None:
    """The levels that may be set up; an empty set: the tool is offered nowhere. None: the tool has no switches, so whatever it sends."""
    found = switches().get(tid)
    return None if found is None else frozenset(k for k, on in found.items() if on)


def is_offered(tid: str) -> bool:
    """Whether at least one level of the tool may be set up. True for a tool without switches."""
    on = levels_on(tid)
    return on is None or bool(on)


def offered_levels(tid: str, levels: list[dict[str, Any]], now: str = "") -> list[dict[str, Any]]:
    """Of a tool's levels, those that may be set up. now: the level a tool that is on already has, which stays in the list."""
    on = levels_on(tid)
    return levels if on is None else [x for x in levels if x["value"] in on or x["value"] == now]


MAX_BYTES = 512 * 1024
DAY = 24 * 3600


def fetch_https(url: str, timeout: float = 10.0) -> bytes:
    """GET over https only (a release download redirects to GitHub's file host, also https); at most 512 KB."""
    class OnlyHttps(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
            if not newurl.startswith("https://"):
                raise CatalogError("the list's address redirected away from https")
            return super().redirect_request(req, fp, code, msg, headers, newurl)
    if not url.startswith("https://"):
        raise CatalogError("the list's address must be https")
    opener = urllib.request.build_opener(OnlyHttps())
    with opener.open(urllib.request.Request(url, headers={"Accept": "application/json",
                                                          "User-Agent": "tidewater-console"}), timeout=timeout) as r:
        data = r.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise CatalogError("the published list is too large")
    return data


class Catalog:
    """The list in use: the newest good published copy if there is one, else the local one. Refreshed once a day."""

    def __init__(self, file_setting: str = "", url_setting: str = "", cache: Path | None = None,
                 fetch: Callable[[str], bytes] = fetch_https, clock: Callable[[], float] = time.time) -> None:
        self.local, built_in_url = read_file(file_setting)
        off = file_setting.strip().lower() == "off" or url_setting.strip().lower() == "off"
        self.url = "" if off else (url_setting.strip() or built_in_url)
        self.chosen = bool(url_setting.strip())   # somebody's own address: its list is used as it is
        if self.url and not self.url.startswith("https://"):
            raise CatalogError("TIDEWATER_CONSOLE_CATALOG_URL must be an https address (or off)")
        self.cache, self.fetch, self.clock = cache, fetch, clock
        self.online: list[dict[str, Any]] | None = None
        self.checked_at: float | None = None
        self.missed = False   # the last fetch failed (offline, a 404, a bad list)
        self.lock = threading.Lock()
        # The cached copy only counts for the address it came from: a console moved to your own list kept
        # showing the old published one for up to a day.
        if self.url and cache is not None and cache.is_file() and self._cached_from() == self.url:
            try:
                self.online = parse(json_depth.loads(cache.read_text(encoding="utf-8")))
                at = cache.stat().st_mtime
                self.checked_at = at if at <= self.clock() else None   # a cache "from the future" is due now
            except (OSError, ValueError, CatalogError):
                self.online = None

    def _from_file(self) -> Path | None:
        return self.cache.with_name(self.cache.name + ".from") if self.cache is not None else None

    def _cached_from(self) -> str:
        try:
            return self._from_file().read_text(encoding="utf-8").strip()  # type: ignore[union-attr]
        except OSError:
            return ""

    @property
    def tools(self) -> list[dict[str, Any]]:
        """The list to show now: the published one when there is a good one, with newer entries of the local list in it."""
        if self.online is None:
            return self.local
        return self.online if self.chosen else newest(self.online, self.local)

    @property
    def source(self) -> str:
        """Where the shown list comes from, in the words the page knows."""
        if self.online is not None:
            return "published, not reached" if self.missed else "published"
        if not self.local:
            return "off"
        return "built-in, not reached" if self.url and self.missed else "built-in"

    def refresh(self, force: bool = False) -> bool:
        """Fetch the published list when a day has passed (or force). True when a new good list was taken."""
        if not self.url:
            return False
        with self.lock:
            if not force and self.checked_at and self.clock() - self.checked_at < DAY:
                return False
            try:
                data = self.fetch(self.url)
                tools = parse(json_depth.loads(data))
            except Exception as e:  # noqa: BLE001 - offline or a bad list: keep what we have
                # A bad list says what is wrong with it (its own checks' words, never its text).
                why = _why(e)
                self.checked_at, self.missed = self.clock(), True
                log.warning("tool list not refreshed (%s); keeping the %s copy", why, self.source)
                return False
            self.online, self.checked_at, self.missed = tools, self.clock(), False
            if self.cache is not None:
                try:
                    self.cache.parent.mkdir(parents=True, exist_ok=True)
                    write_bytes(self.cache, data, flush=False)
                    self._from_file().write_text(self.url + "\n", encoding="utf-8")  # type: ignore[union-attr]
                except OSError as e:
                    # The new list is in use all the same; without the copy the next start shows the built-in list
                    # until it is fetched again. Said in the log (it was silent before).
                    log.warning("tool list not kept in %s (%s); it is fetched again after a restart", self.cache, e.__class__.__name__)
            return True

    def start(self) -> None:
        """Refresh now and then about once a day, in the background."""
        if not self.url:
            return

        def loop() -> None:
            while True:
                try:
                    self.refresh()
                except Exception as e:  # noqa: BLE001 - never stop the loop (as update_check does): one line, no trace
                    log.warning("tool list check failed (%s)", e.__class__.__name__)
                time.sleep(3600)
        threading.Thread(target=loop, name="tool-list", daemon=True).start()


def _why(e: Exception) -> str:
    """Why a fetch failed, in words for the log (never the list's own text). A private repository's release answers
    404 to a console without a token, and a sign-in page is HTML, not a list; both read only "HTTPError" or
    "JSONDecodeError" before."""
    if isinstance(e, CatalogError):
        return str(e)[:300]
    if isinstance(e, urllib.error.HTTPError):
        hint = " (a private repository answers 404 to a console without a token)" if e.code == 404 else ""
        return f"the address answered HTTP {e.code}{hint}"
    if isinstance(e, (UnicodeDecodeError, json.JSONDecodeError)):
        return "the address did not send a tool list (JSON); a sign-in page in front of it?"
    return e.__class__.__name__


def _number(version: str) -> tuple[tuple[int, ...], bool]:
    """A version to compare: its numbers, then whether it is a finished one ("0.8.0" is after "0.8.0 preview"). One
    that does not start with a number is before every other."""
    m = re.match(r"[0-9]{1,9}(?:\.[0-9]{1,9})*", version)
    if not m:
        return (), False
    return tuple(int(n) for n in m[0].split(".")), m[0] == version


NAMED_HERE = (LEDGER,)    # its name and its line stand in catalog.json alone, whatever the tool or a published list says


def called(tid: str, own: str) -> str:
    """The name a person sees for a tool: its own, but for those named in catalog.json alone."""
    page = next((e["page"] for e in load() if e["id"] == tid), None) if tid in NAMED_HERE else None
    return page["name"] if page else own


@functools.cache
def _programs() -> dict[str, str]:
    return {i: e["name"] for e in load() for i in e["ids"]}


def program(tid: str, own: str) -> str:
    """The name of the program Tidewater installs for a tool, "Tidewater for Amazon S3", for a sentence about that program: installed,
    started, not answering. "Amazon S3" alone is AWS's own service. A tool that isn't in the built-in list keeps its own name. The web
    app has the same names from the same file (web/src/lib/tool-program.ts)."""
    return _programs().get(tid, own)


def newest(published: list[dict[str, Any]], local: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The published entries, each as the local list has it where that is a newer version. The whole entry is taken, so
    the version and the steps always belong together."""
    mine = {e["id"]: e for e in local}
    out = [mine[e["id"]] if e["id"] in mine and _number(mine[e["id"]]["version"]) > _number(e["version"]) else e
           for e in published]
    try:
        # Still one good list: a local entry's ids must not meet another published entry's.
        return parse({"tools": out})
    except CatalogError:
        return published


def for_apt(entries: Iterable[dict[str, Any]], version: Callable[[str], str]) -> list[dict[str, Any]]:
    """The entries as a console installed with apt shows them: apt's command, and the version apt has. A published list
    made before entries named their package gets it from the built-in one; a tool with no package keeps its own steps."""
    known = {e["id"]: e["apt"] for e in load()}
    out = []
    for e in entries:
        package = e["apt"] or known.get(e["id"], "")
        if package and e["state"] == "available":
            e = e | {"version": version(package) or e["version"], "steps": [
                {"say": "On the computer Tidewater is installed on. It plugs itself in; this page shows it within a minute.",
                 "command": f"sudo apt install {package}"}]}
        out.append(e)
    return out


def apt_packages(entries: Iterable[dict[str, Any]]) -> list[tuple[str, str]]:
    """(Debian package, the tool's name) of every tool that has a package: the list's entries, then the built-in ones
    (a published list made before entries named their package)."""
    known = {e["id"]: e["apt"] for e in load()}
    out: dict[str, str] = {}
    for e in [*entries, *load()]:
        package = e.get("apt") or known.get(e["id"], "")
        if package:
            out.setdefault(package, e["name"])
    return list(out.items())


def with_states(entries: Iterable[dict[str, Any]], plugged: dict[str, str],
                versions: dict[str, str] | None = None) -> list[dict[str, Any]]:
    """Each entry with its state for this console: plugged maps a registered tool's id to its state (ok, down, starting,
    refused), versions to the version it reports itself, which is shown before the list's."""
    versions = versions or {}
    out = []
    for place, e in enumerate(entries):   # its place in the list, which the menu keeps when a tool is installed
        hit = next((plugged[i] for i in e["ids"] if i in plugged), None)
        waits = hit is None and not is_offered(e["id"])   # its AWS permissions wait for the owner's yes
        if waits and e["state"] != "coming":
            continue
        state = {"ok": "installed", "down": "not_answering", "starting": "starting", "refused": "refused"}.get(hit or "", e["state"])
        own = next((versions[i] for i in e["ids"] if versions.get(i)), "")
        out.append({k: e[k] for k in ("id", "name", "what", "steps", "version")} | ({"page": e["page"], "ids": e["ids"], "apt": e.get("apt", ""), "place": place} if e.get("page") and not waits else {}) | ({"version": own} if own else {}) | {
            "state": state})
    order = {"installed": 0, "not_answering": 1, "starting": 1, "refused": 1, "available": 2, "coming": 3}
    return sorted(out, key=lambda x: order[x["state"]])   # the list's own order within a state
