"""Which tools of the list can really be installed on this computer: apt's own package list is asked, nothing is downloaded.

A tool the list calls available, whose package is not in the package list that this computer has of Tidewater's repository, is
shown as "coming": no button and no command, as both would fail. When apt has no list of that repository at all (never
refreshed, or the console came from a file) nothing can be said, and every tool stays as the list has it.
"""

from __future__ import annotations

import re
import threading
import time
from typing import Any, Callable, Iterable

from . import apt, catalog

KEPT = 60.0   # seconds an answer counts: pages read this often
HEAD = re.compile(rf"({apt.PACKAGE}):")
SOURCE = re.compile(r" +-?[0-9]+ (?:https?|file|copy):.*")   # a version's place in the version table; dpkg's own status file is a plain path


def missing(packages: Iterable[str], ask: Callable[..., str] | None = None) -> set[str]:
    """The packages that apt neither has installed nor could install."""
    return look(packages, ask) or set()


def look(packages: Iterable[str], ask: Callable[..., str] | None = None) -> set[str] | None:
    """The same, but None when nothing can be said: no package to ask for, or apt has no list of the repository."""
    names = {p for p in packages if re.fullmatch(apt.PACKAGE, p)}
    if not names:
        return None
    found: set[str] = set()
    name, listed = "", False
    for line in (ask or apt.ask)("apt-cache", "policy", *sorted(names | {apt.CONSOLE})).splitlines():
        if head := HEAD.fullmatch(line):
            name = head[1]
        elif re.fullmatch(rf"  Candidate: {apt.FULL}", line):
            found.add(name)
        elif SOURCE.fullmatch(line):
            listed = True
    return names - found if listed else None


class Ready:
    """The list of tools, with those that can't be installed from here shown as coming. apt's answer counts for a minute."""

    def __init__(self, entries: Callable[[], list[dict[str, Any]]], on: bool) -> None:
        """on: apt installed this console. Else apt is never asked, and the list stays as it is."""
        self.entries, self.on = entries, on
        self.lock = threading.Lock()
        self.kept: tuple[float, frozenset[str], set[str] | None] = (float("-inf"), frozenset(), None)

    def _missing(self, packages: frozenset[str]) -> set[str] | None:
        with self.lock:
            at, asked, gone = self.kept
            if asked != packages or time.monotonic() - at >= KEPT:
                gone = look(packages)
                self.kept = (time.monotonic(), packages, gone)
            return gone

    def tools(self) -> list[dict[str, Any]]:
        """The list, each tool "available" only when apt could install it."""
        return self._looked()[0]

    def sure(self) -> list[dict[str, Any]] | None:
        """The same list, None while nobody can say which tools are ready: apt is not asked, or has no list of the repository."""
        tools, known = self._looked()
        return tools if known else None

    def _looked(self) -> tuple[list[dict[str, Any]], bool]:
        entries = self.entries()
        if not self.on:
            return entries, False
        known = {e["id"]: e["apt"] for e in catalog.load()}   # as catalog.for_apt: an older published list names no package
        package = {e["id"]: e["apt"] or known.get(e["id"], "") for e in entries if e["state"] == "available"}
        gone = self._missing(frozenset(p for p in package.values() if p))
        if gone is None:
            return entries, False
        # No version either: the list's is of a package that isn't out.
        return [e | {"state": "coming", "version": ""} if package.get(e["id"]) in gone else e for e in entries], True
