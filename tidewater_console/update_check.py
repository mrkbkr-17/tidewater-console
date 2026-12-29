"""Is a newer Tidewater release set out? The daily check, the "Update available" line and Settings > Updates.

    GET  /api/v1/updates           what runs, the channel, the last check and the newer set on the channel (if any)
    POST /api/v1/updates/check     check now (nothing is fetched while the check is off)
    PUT  /api/v1/settings/updates  {channel: stable|edge, check: daily|off}

Console team only. The check is a plain GET of the published list of sets (sets.json, an asset of the console's
GitHub release), once a day: nothing about this console or its people is sent, and with the check
off no call is made at all. The list:

    {"sets": [{"set": <a release set, as in releases/sets/>, "notes": {"<part>": "what changed for people"},
               "security": true|false}, ...]}

Each set is checked like a set file (releases.check_doc); a list that fails a check is ignored and the last good one
stays (as the tools list does, catalog.py). Stable offers the newest stable set newer than the running one; Edge the
newest of either channel. Nothing is updated by itself, and nothing from here.

On an apt install (apt.py) apt makes the update, and the console makes NO call for updates at all: no list of sets is
read, no check runs, Check now and the two choices are refused (409). GET /api/v1/updates then carries "apt": what apt
on this computer says of the installed Tidewater packages (installed and newest offered version), when the package
list was last refreshed, and the one update line (apt.UPDATE). Asked of apt again after ten minutes, or
at once when a package was installed or removed here. Stable or Edge is read from the sources file at every look; the
console never changes it (the person runs tidewater-console channel).
In sample mode apt is not asked and none of its files is read, the sources file included: the answer is made up
(_sample_apt), Stable with it.

Settings (environment; the page's choice, saved in the preferences file, wins over the first two):
  TIDEWATER_CONSOLE_UPDATE_CHECK       daily (default) or off
  TIDEWATER_CONSOLE_UPDATE_CHANNEL     stable (default) or edge
  TIDEWATER_CONSOLE_UPDATE_URL         where the list of sets is published (https), or off
  TIDEWATER_CONSOLE_UPDATE_PREFS_FILE  ~/.config/tidewater-console/updates.json
Sample mode never calls out: it offers made-up sets.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import apt, catalog, guard, json_depth, releases, update_prefs
from .guard import Who
from .limits import json_object

log = logging.getLogger("tidewater_console.updates")
DEFAULT_URL = "https://github.com/mrkbkr-17/tidewater-console/releases/latest/download/sets.json"
PREFS = "~/.config/tidewater-console/updates.json"
CHECKS, CHANNELS = update_prefs.CHOICES["check"], update_prefs.CHOICES["channel"]
DAY = 24 * 3600
APT_KEEP = 600   # seconds apt's answers are kept (as app.py keeps a package's version)
MAX_SETS = 20
NOTE_LIMIT = 600
SET_NAME = re.compile(r"[1-9][0-9]{3}\.(?:0[1-9]|1[0-2])\.[1-9][0-9]*")


NO_CHECK = ("There is nothing to check from here. This computer keeps its own list of new versions, and Settings, "
            "Updates shows the line that brings it up to date.")
NO_CHOICES = ("These choices are not used on this computer. It gets Tidewater through its own list of software, and "
              "Settings, Updates shows what is installed.")


class ListError(ValueError):
    """The published list can't be used; the text says why in plain words."""

    pass


def parse(data: bytes | str) -> list[dict[str, Any]]:
    """The published list of sets, every one checked; a ListError (plain words) for the first thing wrong."""
    try:
        doc = json_depth.loads(data if isinstance(data, str) else data.decode("utf-8"),
                               object_pairs_hook=releases.unique)
    except (UnicodeDecodeError, ValueError) as e:
        raise ListError(f"not a list of sets (JSON): {str(e)[:120]}") from None
    entries = doc.get("sets") if isinstance(doc, dict) else None
    if not isinstance(entries, list) or len(entries) > MAX_SETS:
        raise ListError(f'the list must be {{"sets": [...]}} with at most {MAX_SETS} sets')
    out, seen = [], set()
    for e in entries:
        if not isinstance(e, dict) or e.keys() - {"set", "notes", "security"} or "set" not in e:
            raise ListError("each entry is {set, notes, security}")
        try:
            s = releases.check_doc(e["set"])
        except (ValueError, TypeError, KeyError) as err:
            raise ListError(f"a set is refused: {err}") from None
        if s["set"] in seen:
            raise ListError(f"set {s['set']} is listed twice")
        seen.add(s["set"])
        notes = e.get("notes", {})
        if not isinstance(notes, dict) or not all(
                k in s["parts"] and isinstance(v, str) and len(v) <= NOTE_LIMIT for k, v in notes.items()):
            raise ListError(f"set {s['set']}: notes are {{part: text of at most {NOTE_LIMIT} characters}} for its parts")
        security = e.get("security", False)
        if not isinstance(security, bool):
            raise ListError(f"set {s['set']}: security is true or false")
        out.append({"set": s, "notes": {k: v.strip() for k, v in notes.items()}, "security": security})
    return out


def newest(sets: list[dict[str, Any]], channel: str, running: str | None) -> dict[str, Any] | None:
    """The set to offer: the newest on the channel (Edge: either channel) newer than the running one."""
    floor = releases.set_number(running) if running else None
    ok = [e for e in sets if (channel == "edge" or e["set"]["channel"] == "stable")
          and (floor is None or releases.set_number(e["set"]["set"]) > floor)]
    return max(ok, key=lambda e: releases.set_number(e["set"]["set"]), default=None)


def offer_view(e: dict[str, Any], about: dict[str, Any]) -> dict[str, Any]:
    """The offered set as the page shows it: every part that changes with its notes, the security mark."""
    s, now = e["set"], about.get("parts") or {}
    running = about.get("set")
    parts = [{"part": p, "from": now.get(p) or (about.get("console") if p == releases.CONSOLE else None), "to": v,
              "notes": e["notes"].get(p, "")}
             for p, v in sorted(s["parts"].items(), key=lambda kv: (kv[0] != releases.CONSOLE, kv[0]))]
    floor = s["min_upgrade_from"]
    return {"set": s["set"], "channel": s["channel"], "security": e["security"],
            "parts": [p for p in parts if p["from"] != p["to"]],
            "needs_first": floor if floor and running and releases.set_number(running) < releases.set_number(floor)
            else None}


def _sample_sets() -> list[dict[str, Any]]:
    """Made-up sets for sample mode (no call out): a stable one with a security fix and a newer Edge one."""
    from . import __version__

    def one(name: str, channel: str, console: str, s3: str) -> dict[str, Any]:
        return {"set": name, "channel": channel, "contract": "v1",
                "parts": {"tidewater-console": console, "tidewater-toolkit": "0.6.1", "tidewater-s3": s3},
                "sha256": {"tidewater-console": "a" * 64, "tidewater-toolkit": "b" * 64, "tidewater-s3": "c" * 64},
                "requires": {"tidewater-console": {"contracts": ["v1"]},
                             "tidewater-s3": {"contract": "v1", "toolkit": ">=0.6,<0.7"}},
                "min_upgrade_from": None}
    return parse(json.dumps({"sets": [
        {"set": one("2026.12.3", "stable", __version__, "0.7.1"), "security": True,
         "notes": {"tidewater-s3": "Fixed: a bucket shared by a link now says so on its page (security fix, made up)."}},
        {"set": one("2026.12.4", "edge", __version__, "0.8.0"), "security": False,
         "notes": {"tidewater-s3": "Added: a cost line for each bucket on the Overview (made up)."}}]}))


def _sample_apt(now: float) -> dict[str, Any]:
    """A made-up answer for sample mode on an apt install, in the shape of apt.facts: two parts with newer versions
    out, a list refreshed two hours ago. Nothing of this computer is in it: apt is not asked, no file is read."""
    def part(package: str, name: str, installed: str, candidate: str) -> dict[str, Any]:
        return {"package": package, "name": name, "installed": installed, "candidate": candidate, "newer": True}
    return {"state": "newer", "refreshed_at": now - 2 * 3600, "days": 0, "channel": "stable", "source": "apt.example.test",
            "command": apt.UPDATE,
            "parts": [part(apt.CONSOLE, apt.CONSOLE_NAME, "0.3.0", "0.3.1"),
                      part("tidewater-s3", "Tidewater for Amazon S3", "0.8.0", "0.8.1")]}


class Updates:
    """The daily check and the person's choices (channel, check). Thread-safe; one per console."""

    def __init__(self, about: dict[str, Any], *, check: str = "daily", channel: str = "stable", url: str = DEFAULT_URL,
                 prefs_file: str = PREFS, sample: bool = False,
                 fetch: Callable[[str], bytes] = catalog.fetch_https, clock: Callable[[], float] = time.time,
                 by_apt: bool = False, packages: Callable[[], list[tuple[str, str]]] = lambda: [],
                 places: apt.Places | None = None, ask: Callable[..., str] = apt.ask) -> None:
        self.about, self.sample, self.fetch, self.clock, self.by_apt = about, sample, fetch, clock, by_apt
        self.packages, self.places, self.ask = packages, places or apt.Places(), ask
        self.apt_at: float | None = None
        self.packages_at: float | None = None       # apt.packages_changed when apt_facts was asked
        self.apt_facts: dict[str, Any] | None = None
        self.url = "" if sample or by_apt or url.strip().lower() == "off" else url.strip()
        if self.url and not self.url.startswith("https://"):
            raise ValueError("TIDEWATER_CONSOLE_UPDATE_URL must be an https address (or off)")
        self.default = {"check": check, "channel": channel}
        # No file (a console made in a test, sample mode without a folder): the choices last until it stops.
        self.prefs_file = Path(prefs_file).expanduser() if prefs_file else None
        self.memory: dict[str, str] = {}
        if self.prefs_file is not None:
            update_prefs.keep(self.prefs_file)   # a file from before there were copies, or edited by hand
        self.sets: list[dict[str, Any]] | None = None
        self.checked_at: float | None = None
        self.why = ""   # why the last check found nothing usable (offline, a private repository's 404, a bad list)
        self.lock = threading.Lock()

    # -------------------------------------------------------------- the person's choices

    def prefs(self) -> dict[str, str]:
        """The choices in use: the saved ones, else the settings'."""
        out = dict(self.default)
        if self.prefs_file is None:
            return {**out, **self.memory}
        return {**out, **update_prefs.read(self.prefs_file)[0]}   # a damaged file: the last good choices

    def save(self, change: dict[str, Any]) -> dict[str, str]:
        """Keep a changed choice. ValueError with {field: words} when one is not possible."""
        bad = {k: f"{k} is one of {', '.join(v)}" for k, v in (("check", CHECKS), ("channel", CHANNELS))
               if k in change and change[k] not in v}
        if change.keys() - {"check", "channel"}:
            bad["_"] = "only check and channel can be changed here"
        if bad:
            raise ValueError(bad)
        new = {**self.prefs(), **change}
        if self.prefs_file is None:
            self.memory = new
            return new
        update_prefs.write(self.prefs_file, new)
        return new

    # -------------------------------------------------------------- the check

    def refresh(self, force: bool = False) -> bool:
        """Read the list of sets when a day has passed (or force). Off: no call at all. True when a good list came.
        On an apt install nothing is read: the computer's own package list says what is new."""
        if self.by_apt or self.prefs()["check"] == "off":
            return False
        with self.lock:
            if not force and self.checked_at and self.clock() - self.checked_at < DAY:
                return False
            if self.sample:
                self.sets, self.checked_at, self.why = _sample_sets(), self.clock(), ""
                return True
            if not self.url:
                self.checked_at, self.why = self.clock(), "no address to check is set (TIDEWATER_CONSOLE_UPDATE_URL is off)"
                return False
            try:
                sets = parse(self.fetch(self.url))
            except Exception as e:  # noqa: BLE001 - offline or a bad list: keep the last good one
                self.checked_at, self.why = self.clock(), _why(e)
                log.warning("release sets not checked (%s)", self.why)
                return False
            self.sets, self.checked_at, self.why = sets, self.clock(), ""
            return True

    def start(self) -> None:
        """Check now and then about once a day, in the background (each pass asks whether the check is on).
        Not on an apt install: there is nothing to check."""
        if self.by_apt:
            return

        def loop() -> None:
            while True:
                try:
                    self.refresh()
                except Exception as e:  # noqa: BLE001 - never stop the loop
                    log.warning("release set check failed (%s)", e.__class__.__name__)
                time.sleep(3600)
        threading.Thread(target=loop, name="update-check", daemon=True).start()

    def offer(self) -> dict[str, Any] | None:
        """The newer set to show, None when there is none, the check is off or apt does the updates."""
        p = self.prefs()
        if self.by_apt or p["check"] == "off" or not self.sets or self.about.get("problem"):
            return None   # an apt install is offered no set: apt's own list says what is new (apt_view)
        e = newest(self.sets, p["channel"], self.about.get("set"))
        return offer_view(e, self.about) if e else None

    def apt_view(self) -> dict[str, Any]:
        """What apt on this computer says (apt.facts), asked again after ten minutes, or at once when a package was installed
        or removed: pages read this often. Sample mode shows made-up versions and asks this computer nothing."""
        with self.lock:
            now, packages_at = self.clock(), None if self.sample else apt.packages_changed(self.places)
            fresh = self.apt_at is not None and 0 <= now - self.apt_at < APT_KEEP and packages_at == self.packages_at
            if self.apt_facts is None or not fresh:
                self.apt_facts = _sample_apt(now) if self.sample else apt.facts(self.packages(), str(self.about.get("console") or ""), now, self.places, self.ask)
                self.apt_at, self.packages_at = now, packages_at
            if self.sample:   # made up whole: the sources file is not read either
                return self.apt_facts
            # Stable or Edge is read each time (one small file), and as strictly as the command that changes it
            # (channel.py): the page says the new one as soon as the person has run the line.
            return {**self.apt_facts, "channel": apt.channel(self.places)}

    def view(self) -> dict[str, Any]:
        """What Settings > Updates shows."""
        p = self.prefs()
        view = {"check": p["check"], "channel": p["channel"], "sample": self.sample,
                "running": {k: self.about[k] for k in ("set", "channel") if k in self.about} or None,
                "console": self.about.get("console"), "problem": self.about.get("problem"),
                "checked_at": self.checked_at, "reached": None if self.checked_at is None else not self.why,
                "why": self.why, "offer": self.offer(), "by_apt": self.by_apt, "command": apt.UPDATE if self.by_apt else "",
                "file_problem": (update_prefs.read(self.prefs_file)[1] if self.prefs_file else "") or None}
        if self.by_apt:
            view["apt"] = self.apt_view()
        return view


def _why(e: Exception) -> str:
    if isinstance(e, (ListError, catalog.CatalogError)):
        return str(e)[:300]
    return catalog._why(e)


# ------------------------------------------------------------------ the routes


def build_router(updates: Updates, who: Who, team_role: str) -> APIRouter:
    """The three routes, for the console team only."""
    r = APIRouter()

    def team(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.allowed(request, who, guard.has(team_role), "Only the console team sees updates.")

    @r.get("/api/v1/updates")
    def show(request: Request) -> Any:
        p = team(request)
        return p if isinstance(p, JSONResponse) else updates.view()

    @r.post("/api/v1/updates/check")
    def check_now(request: Request) -> Any:
        p = team(request)
        if isinstance(p, JSONResponse):
            return p
        if updates.by_apt:
            return JSONResponse({"error": NO_CHECK}, status_code=409)
        if updates.prefs()["check"] == "off":
            return JSONResponse({"error": "The update check is off: switch it on first."}, status_code=409)
        updates.refresh(force=True)
        return updates.view()

    @r.put("/api/v1/settings/updates")
    async def choose(request: Request) -> Any:
        p = team(request)
        if isinstance(p, JSONResponse):
            return p
        if updates.by_apt:
            return JSONResponse({"error": NO_CHOICES}, status_code=409)
        b = await json_object(request)
        return b if isinstance(b, JSONResponse) else await run_in_threadpool(chosen, b)

    def chosen(b: dict[str, Any]) -> Any:
        """In a thread of its own: the first check fetches the list, and the console answers nobody while its event loop waits."""
        try:
            updates.save(b)
        except ValueError as e:
            fields = e.args[0] if e.args and isinstance(e.args[0], dict) else {}
            return JSONResponse({"error": "Check the choices marked.", "fields": fields}, status_code=422)
        except OSError as e:
            return JSONResponse({"error": f"The choice could not be saved ({e.__class__.__name__} on "
                                          f"{updates.prefs_file.name if updates.prefs_file else 'the preferences'})."}, status_code=500)
        if updates.prefs()["check"] == "daily" and updates.checked_at is None:
            updates.refresh()
        return updates.view()

    return r
