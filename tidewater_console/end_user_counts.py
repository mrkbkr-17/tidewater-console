"""The numbers on Overview of End user services: how many people used the page, and how many files went down and up, day by day.

    GET /api/v1/settings/end-user-services/numbers   {since, days: [{day, people, downloads, uploads, bytes}], people: {"7", "30", "90"},
                                                     signed_in: [{name, last, now}] or null when that list can't be read} (console admins only)

Kept: one line a day for 90 days in end-user-counts.json in the state folder (owner-only). Beside each day stand the sign-in IDs of who
used the page, as only they tell that somebody who came on two days is one person; they are never shown, sent or logged. Never a file's
name or whose it was. The day is this computer's own. A count that cannot be saved stops nothing: it is kept in memory and goes with the
next one that can.
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import asdict, dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, Request

from . import guard
from .firstrun import state
from .guard import Who
from .people import ADMINS_ONLY, People
from .session import Sessions

log = logging.getLogger("tidewater_console")

FILE = "end-user-counts.json"
KEEP_DAYS = 90
RANGES = (7, 30, 90)  # what the page offers; people are counted once in each
MAX_BYTES = 32 * 1024 * 1024  # 90 days of thousands of people's IDs; state.read takes 64 KB by itself
API = "/api/v1/settings/end-user-services/numbers"


@dataclass
class Day:
    """One day's numbers. people: the sign-in IDs of who came, only ever counted."""

    people: list[str] = field(default_factory=list)
    downloads: int = 0
    uploads: int = 0
    bytes: int = 0


def _whole(v: Any) -> int:
    """A number from outside: a whole one from 0 up, else 0."""
    return v if type(v) is int and v >= 0 else 0


def _is_day(v: Any) -> bool:
    try:
        return isinstance(v, str) and date.fromisoformat(v).isoformat() == v
    except ValueError:
        return False


def _day(doc: dict[str, Any]) -> Day:
    people = doc.get("people")
    return Day([p for p in people if isinstance(p, str)] if isinstance(people, list) else [],
               *(_whole(doc.get(k)) for k in ("downloads", "uploads", "bytes")))


class Counts:
    """The days are held in memory and written whole at each change. A file that cannot be read counts as empty."""

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        self.path, self.clock = Path(folder).expanduser() / FILE, clock
        self.lock = threading.Lock()
        self.days: dict[str, Day] = {}
        self.since = ""  # the day counting began
        try:
            doc = state.read(self.path, MAX_BYTES) or {}
        except (state.StateError, OSError) as e:
            log.warning("the numbers of End user services could not be read (%s)", e.__class__.__name__)
            return
        days = doc.get("days")
        self.days = {k: _day(v) for k, v in days.items() if _is_day(k) and isinstance(v, dict)} if isinstance(days, dict) else {}
        self.since = doc["since"] if _is_day(doc.get("since")) else ""
        self.tidy()

    def used(self, person_id: str) -> None:
        """Somebody opened the page. Asked at every request of theirs, so a second time on the same day writes nothing."""
        with self.lock:
            day = self._today()
            if person_id not in day.people:
                day.people.append(person_id)
                self._save()

    def downloaded(self) -> None:
        """A download's link was handed out: AWS sends the file itself, so nobody here sees it arrive."""
        with self.lock:
            self._today().downloads += 1
            self._save()

    def uploaded(self, size: Any) -> None:
        """AWS has the whole file. size: as the browser said it, in bytes."""
        with self.lock:
            day = self._today()
            day.uploads += 1
            day.bytes += _whole(size)
            self._save()

    def tidy(self) -> None:
        """Removes what is older than 90 days, also when nobody uses the page any more."""
        with self.lock:
            if self._drop_old():
                self._save()

    def view(self) -> dict[str, Any]:
        """Every day of the last 90, the oldest first, with how many people and never who."""
        with self.lock:
            if not self.since:  # an admin looks before anybody came: counting begins today
                self._today()
                self._save()
            now = self._date()
            names = [(now - timedelta(days=n)).isoformat() for n in reversed(range(KEEP_DAYS))]
            days = [self.days.get(name) or Day() for name in names]
            return {"since": self.since,
                    "days": [{"day": name, **asdict(d), "people": len(d.people)} for name, d in zip(names, days)],
                    "people": {str(n): len({p for d in days[-n:] for p in d.people}) for n in RANGES}}

    # ------------------------------------------------------------ with the lock held

    def _date(self) -> date:
        return date.fromtimestamp(self.clock())

    def _today(self) -> Day:
        today = self._date().isoformat()
        self.since = self.since or today
        return self.days.setdefault(today, Day())

    def _drop_old(self) -> bool:
        first = (self._date() - timedelta(days=KEEP_DAYS - 1)).isoformat()
        old = [name for name in self.days if name < first]
        for name in old:
            del self.days[name]
        return bool(old)

    def _save(self) -> None:
        """Never raises: no sign-in and no file waits for a number."""
        self._drop_old()
        try:
            state.folder(self.path.parent)
            state.write(self.path, {"v": 1, "since": self.since, "days": {name: asdict(d) for name, d in self.days.items()}})
        except (state.StateError, OSError) as e:
            log.warning("the numbers of End user services could not be saved (%s)", e.__class__.__name__)


def signed_in(people: People, sessions: Sessions) -> list[dict[str, Any]] | None:
    """Who has signed in to Tidewater, those signed in now first, then the last to come: names and times, no IDs."""
    try:
        seen = people.seen()
    except (state.StateError, OSError):
        return None
    here = sessions.open_groups()
    rows = [{"name": p["name"], "last": p["last"], "now": sessions.owner_of(p["id"]) in here} for p in seen]
    return sorted(rows, key=lambda r: (not r["now"], -r["last"]))


def build_router(counts: Counts, people: People, sessions: Sessions, who: Who) -> APIRouter:
    """The one address the numbers are read from."""
    router = APIRouter()

    @router.get(API)
    def numbers(request: Request) -> Any:
        return guard.refusal(request, who, people.console_admin, ADMINS_ONLY) or {**counts.view(), "signed_in": signed_in(people, sessions)}

    return router
