"""Which of its tabs a tool shows now (contract section 5, "Tabs that come and go"): a tool with nothing in it yet shows its list alone.

Only a tool whose manifest says `tabs_change` is asked. Its status says `tabs_now`, a list of tab keys, and its pages may say it too, so the
tabs are there with the answer that shows the first thing. Not known is not none: a tool that does not say keeps what it said last, and one
that never said shows every tab."""

from __future__ import annotations

import threading
import time
from typing import Any, Callable

from .client import Caller, PluginError
from .registry import Plugin

KEPT = 5.0  # seconds an answer counts before the tool is asked again
WAIT = 2.0  # seconds the status may take


def said(p: Plugin, doc: Any) -> frozenset[str] | None:
    """The tool's own tabs that an answer names; None when it names none of them, which is not said."""
    keys = doc.get("tabs_now") if isinstance(doc, dict) else None
    if not isinstance(keys, list):
        return None
    own = {t["key"] for t in (p.manifest or {}).get("tabs", [])}
    return frozenset(k for k in keys if isinstance(k, str) and k in own) or None


class TabsNow:
    """Keeps what each tool last said about its tabs, and asks it again when that is more than a few seconds old."""

    def __init__(self, caller: Caller, clock: Callable[[], float] = time.monotonic) -> None:
        self.caller, self.clock = caller, clock
        self._lock = threading.Lock()
        self._last: dict[tuple[str, str], tuple[float, frozenset[str] | None]] = {}  # (tool, its address) -> when, what it said

    @staticmethod
    def changes(p: Plugin) -> bool:
        """Whether this tool has tabs that come and go; no other tool is ever asked."""
        return (p.manifest or {}).get("tabs_change") is True

    @staticmethod
    def _key(p: Plugin) -> tuple[str, str]:
        return p.id, str((p.registration or {}).get("base_url"))

    def _keep(self, p: Plugin, now: frozenset[str] | None) -> frozenset[str] | None:
        with self._lock:
            if now is None:
                now = self._last.get(self._key(p), (0.0, None))[1]
            self._last[self._key(p)] = (self.clock(), now)
        return self._own(p, now)

    @staticmethod
    def _own(p: Plugin, now: frozenset[str] | None) -> frozenset[str] | None:
        """What was said before, against the manifest of now: a key that is gone is no tab, and none left is not said."""
        return now and (now & {t["key"] for t in (p.manifest or {}).get("tabs", [])} or None)

    def learn(self, p: Plugin, doc: Any) -> None:
        """A page's answer that says it too."""
        now = said(p, doc) if self.changes(p) else None
        if now is not None:
            self._keep(p, now)

    def shown(self, p: Plugin, person: dict[str, Any], fresh: bool = False) -> frozenset[str] | None:
        """The keys of the tabs that show now; None: all of them. fresh: what was said a moment ago does not do."""
        if not self.changes(p):
            return None
        with self._lock:
            last = self._last.get(self._key(p))
        if p.state != "ok" or (last is not None and not fresh and self.clock() - last[0] < KEPT):
            return self._own(p, last[1]) if last else None
        try:
            doc = self.caller.call(p.registration, "GET", "/v1/status", person, timeout=WAIT)
        except PluginError:
            doc = None
        return self._keep(p, said(p, doc))
