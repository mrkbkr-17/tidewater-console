"""Which tools became ready to add since this computer last knew: Home says so once for each, until it is installed or dismissed.

Kept in new-tools.json in the state folder: {"v": 1, "tools": ["s3"]}, the tools this computer knows already. While the first setup isn't
finished every tool that can be installed goes in, and so it does when there is no list yet (a console updated from one without it): what was
there from the start is no news. After that a tool goes in when it is installed or when an admin dismisses its line, for good and for every admin.
"""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any, Callable

from ..firstrun import state
from ..firstrun.state import StateError
from .api import offered

log = logging.getLogger("tidewater_console")
FILE = "new-tools.json"
Tools = list[dict[str, Any]]


class NewTools:
    """The tools that are ready and not known yet."""

    def __init__(self, folder: Path, entries: Callable[[], Tools | None], installed: Callable[[Tools], set[str]],
                 first_setup: Callable[[], bool]) -> None:
        """entries: the list of tools, None while nobody can say which are ready (tool_ready.py). installed: which of these are here."""
        self.path = Path(folder).expanduser() / FILE
        self.entries, self.installed, self.first_setup = entries, installed, first_setup
        self.lock = threading.Lock()

    def _read(self) -> set[str] | None:
        """The tools known already, None when there is no list yet. StateError: the file can't be used."""
        doc = state.read(self.path)
        if doc is None:
            return None
        tools = doc.get("tools")
        if not isinstance(tools, list) or not all(isinstance(t, str) for t in tools):
            raise StateError(f"{self.path} is damaged")
        return set(tools)

    def _write(self, tools: set[str]) -> None:
        state.folder(self.path.parent)
        state.write(self.path, {"v": 1, "tools": sorted(tools)})

    def now(self) -> list[str]:
        """The ids of the tools Home names, in the list's order. In doubt none, and nothing is written."""
        entries = self.entries()
        if entries is None:
            return []
        ready = offered(entries)
        ids = [t["id"] for t in ready]
        here = self.installed(ready)
        with self.lock:
            try:
                before = self._read()
                known = (before or set()) | (set(ids) if before is None or self.first_setup() else here)
                if known != before:
                    self._write(known)
            except (StateError, OSError) as e:
                log.warning("new tools: the list of known tools could not be read or saved (%s)", e.__class__.__name__)
                return []
        return [i for i in ids if i not in known]

    def dismiss(self, tool: str) -> None:
        """This tool is known from now on. Raises OSError or StateError when that can't be saved."""
        with self.lock:
            known = self._read()
            if known is not None and tool not in known:   # without a list no line was shown, and one with this tool alone would name all others
                self._write(known | {tool})
