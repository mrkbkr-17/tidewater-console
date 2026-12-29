"""A tool's first moments: just after an install a tool may have answered its manifest and still be too slow for its first question
(Needs you, its Now line, its agents). For FIRST_MOMENTS after the console first asked it that, "too slow" counts as still starting, not
as not answering. Once it has answered that question, or the time is up, too slow is said as before; a tool that cannot be reached
at all is said at once."""

from __future__ import annotations

import threading
import time
from typing import Any, Callable

from .client import TOO_SLOW, PluginError
from .registry import STARTING, Plugin

FIRST_MOMENTS = 30.0  # seconds from the first ask


class FirstAnswers:
    """Remembers when each tool was first asked each question, and whether it has answered since."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self._lock = threading.Lock()
        # (tool, its address, the question) -> when it was first asked; None once it has answered.
        self._asked: dict[tuple[str, str, str], float | None] = {}

    def ask(self, p: Plugin, question: str, call: Callable[[], Any]) -> Any:
        """call(), with what came of it remembered for starting()."""
        key = self._key(p, question)
        with self._lock:
            self._asked.setdefault(key, self.clock())
        try:
            doc = call()
        except PluginError as e:
            if e.plain != TOO_SLOW:
                self._answered(key)
            raise
        self._answered(key)
        return doc

    def starting(self, p: Plugin, question: str, err: PluginError | None) -> bool:
        """Whether this failure is a tool still in its first moments."""
        if err is None or err.plain != TOO_SLOW or p.state != "ok":
            return False
        with self._lock:
            since = self._asked.get(self._key(p, question))
        return since is not None and self.clock() - since < FIRST_MOMENTS

    def _answered(self, key: tuple[str, str, str]) -> None:
        with self._lock:
            self._asked[key] = None

    @staticmethod
    def _key(p: Plugin, question: str) -> tuple[str, str, str]:
        return p.id, str((p.registration or {}).get("base_url")), question


def starting_line(p: Plugin) -> str:
    """The sentence for a tool that is still in its first moments."""
    return f"{p.program} {STARTING}."
