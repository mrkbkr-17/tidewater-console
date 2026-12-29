"""Setup progress: which first-run steps are done, kept in the state folder so setup goes on where it stopped (a page
closed half-way, another browser, a restart). The one place the setup steps read and write it.

Steps the console itself has: `code` (a setup code was entered; held by the browser's setup pass, see
setup_code.py), `owner` (the owner is made: read from owner.json, never stored twice), `authenticator` (turned on
or skipped) and `signin-chosen` (the first setup's AWS sign-in part is over: AWS turned on, or the password kept; never
taken away, so nobody is sent back into it), `tools-chosen` (the same for the part that chooses the tools) and `asks-tools` (this
console had that part before its admin account was made: a console without it is older, and is over the part). The setup step pages add their own names (a tool's step: `tool:<plug-in id>:<step id>`).

    p = Progress(folder)
    p.done("owner")              True once the owner is made
    p.mark("authenticator", skipped=True)
    p.finish(); p.finished()     the whole first run is over (Home shows instead of setup)
    p.view()                     {"steps": {...}, "finished": bool}: what /api/v1/setup shows
"""

from __future__ import annotations

import re
import threading
import time
from pathlib import Path
from typing import Any, Callable

from . import state
from .owner import FILE as OWNER_FILE

FILE = "setup-progress.json"
SIGNIN_CHOSEN = "signin-chosen"
TOOLS_CHOSEN = "tools-chosen"
ASKS_TOOLS = "asks-tools"
TOOLS_FILE = "setup-tools.json"  # tool_steps/picked.py keeps the chosen tools in it
STEP = re.compile(r"[a-z][a-z0-9-]{0,39}(:[a-z0-9][a-z0-9-]{0,39}){0,2}")


class Progress:
    """The kept steps of the first setup."""

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        self.folder = folder
        self.path = folder / FILE
        self.clock = clock
        self.lock = threading.Lock()

    def _doc(self) -> dict[str, Any]:
        doc = state.read(self.path) or {}
        steps = doc.get("steps") if isinstance(doc.get("steps"), dict) else {}
        return {"v": 1, "steps": steps, "finished_at": doc.get("finished_at")}

    def done(self, step: str) -> bool:
        """Done or skipped. "owner" is read from the owner's own file."""
        if step == "owner":
            return state.read(self.folder / OWNER_FILE) is not None
        return step in self._doc()["steps"]

    def mark(self, step: str, skipped: bool = False) -> None:
        """Notes a step as done, or skipped."""
        if not STEP.fullmatch(step) or step == "owner":
            raise ValueError("a step name: lower case letters, digits and -, up to two : parts (not owner)")
        with self.lock:
            doc = self._doc()
            doc["steps"][step] = {"at": int(self.clock()), "skipped": skipped}
            state.write(self.path, doc)

    def undo(self, step: str) -> None:
        """Takes the mark away, so the step is to do again."""
        with self.lock:
            doc = self._doc()
            if doc["steps"].pop(step, None) is not None:
                state.write(self.path, doc)

    def finish(self) -> None:
        """The first setup is over; the console never starts it again."""
        with self.lock:
            doc = self._doc()
            doc["finished_at"] = int(self.clock())
            state.write(self.path, doc)

    def finished(self) -> bool:
        """Whether finish was called."""
        return self._doc()["finished_at"] is not None

    def view(self) -> dict[str, Any]:
        """The steps for the pages, without the times and the console's own mark."""
        doc = self._doc()
        steps = {k: {"skipped": bool(v.get("skipped"))} for k, v in doc["steps"].items() if isinstance(v, dict) and k != ASKS_TOOLS}
        if self.done("owner"):
            steps["owner"] = {"skipped": False}
        return {"steps": steps, "finished": doc["finished_at"] is not None}
