"""How far the tools' setup steps have come, kept on the server so setup carries on after the page is closed.

The first run has ONE progress store, the owner sign-in's (`firstrun/progress.py`, `setup-progress.json` in the state
folder, TIDEWATER_CONSOLE_STATE_DIR): a tool's step that is done or skipped is marked there as `tool:<tool id>:<step id>`.
This file adds only the detail that store has no room for, in `tool-steps.json` beside it (owner-only, written aside
and renamed): a step that is partly done, and what the tool said it made.

    {"version": 1, "steps": {"buckets/aws-changes": {"state": "partly-done", "made": ["A limited role ..."], "at": ...}}}

A step in neither is pending. Never what a person typed into a step.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from pathlib import Path
from typing import Any, Callable

from ..firstrun import progress as setup_progress
from ..firstrun import state
from ..firstrun.state import StateError
from ..json_depth import read_small
from ..stamp import utc

log = logging.getLogger("tidewater_console.tool_steps")
STATES = ("pending", "done", "skipped", "partly-done")
FILE = "tool-steps.json"
MAX_BYTES = 1_000_000
NOT_SAVED = "Tidewater could not save this on the computer it runs on. Try again."


class ProgressError(Exception):
    """The progress file cannot be written: plain words."""


def not_saved(what: str, folder: Path, e: Exception) -> ProgressError:
    """The one sentence for the page; what, where and why go in the log."""
    log.warning("first run: could not save %s in %s (%s)", what, folder, type(e).__name__)
    return ProgressError(NOT_SAVED)


def save(path: Path, text: str, what: str) -> None:
    """Write a file of the setup whole and owner-only (firstrun/state.py). what: for the log, when it can't be saved (ProgressError)."""
    try:
        state.folder(path.parent)
        state.write_bytes(path, text.encode())
    except OSError as e:
        raise not_saved(what, path.parent, e) from e


def read_steps(path: Path) -> dict[str, Any]:
    """The records in one of the setup's files, {"version": 1, "steps": {...}}. A file that is missing, too large or not of this
    shape reads as none."""
    doc = read_small(path, MAX_BYTES)
    steps = doc.get("steps") if isinstance(doc, dict) and doc.get("version") == 1 else None
    return steps if isinstance(steps, dict) else {}


def write_steps(path: Path, steps: dict[str, Any], what: str) -> None:
    """The same file written whole. what: as in save."""
    save(path, json.dumps({"version": 1, "steps": steps}, indent=1, sort_keys=True) + "\n", what)


def key(tool: str, step: str) -> str:
    """A step's name in the files of this folder: tool/step."""
    return f"{tool}/{step}"


class Detail:
    """The partly-done steps and what was made (tool-steps.json)."""

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        self.path = Path(folder).expanduser() / FILE
        self.clock = clock
        self.lock = threading.RLock()

    def read(self) -> dict[str, dict[str, Any]]:
        """Every step's record. A file that is missing, too large or not of this shape reads as no progress (every step
        pending again): a tool's own step answers say what is already done, so nothing is made twice."""
        out = {}
        for k, v in read_steps(self.path).items():
            if isinstance(k, str) and isinstance(v, dict) and v.get("state") in STATES[1:]:
                made = v.get("made") if isinstance(v.get("made"), list) else []
                out[k] = {"state": v["state"], "made": [m for m in made if isinstance(m, str)],
                          "at": v.get("at") if isinstance(v.get("at"), str) else ""}
        return out

    def write(self, steps: dict[str, dict[str, Any]]) -> None:
        """The whole file, with these records."""
        write_steps(self.path, steps, "where setup stands")

    def stamp(self) -> str:
        """The time now, in UTC."""
        return utc(self.clock())


def name(tool: str, step: str) -> str:
    """A step's name in the first run's own progress store."""
    return f"tool:{tool}:{step}"


class Progress:
    """The tool steps' view of the first run's progress: done and skipped in the setup store, the rest in Detail."""

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        self.folder = Path(folder).expanduser()
        self.setup = setup_progress.Progress(self.folder, clock)
        self.detail = Detail(self.folder, clock)
        self.lock = threading.RLock()

    def _marked(self) -> dict[str, bool]:
        """tool/step -> skipped, for every tool step the setup store holds."""
        try:
            steps = self.setup.view()["steps"]
        except StateError:
            return {}
        out = {}
        for k, v in steps.items():
            parts = k.split(":")
            if len(parts) == 3 and parts[0] == "tool":
                out[key(parts[1], parts[2])] = bool(v.get("skipped"))
        return out

    def read(self) -> dict[str, dict[str, Any]]:
        """Every step that is not pending, with its state and what was made."""
        detail = self.detail.read()
        out = {k: v for k, v in detail.items() if v["state"] == "partly-done"}
        for k, skipped in self._marked().items():
            made = detail.get(k, {}).get("made", [])
            out[k] = {"state": "skipped" if skipped else "done", "made": made, "at": detail.get(k, {}).get("at", "")}
        return out

    def set(self, tool: str, step: str, state: str, made: list[str] | None = None) -> dict[str, Any]:
        """One step's new state ("pending" removes it); returns the record."""
        with self.lock:
            try:
                self.folder.mkdir(parents=True, exist_ok=True, mode=0o700)
            except OSError as e:
                raise not_saved("where setup stands", self.folder, e) from e
            steps = self.detail.read()
            if state == "pending" or not made and state != "partly-done":
                steps.pop(key(tool, step), None)
                record = {"state": state, "made": [], "at": "" if state == "pending" else self.detail.stamp()}
            else:
                record = {"state": state, "made": list(made or []), "at": self.detail.stamp()}
                steps[key(tool, step)] = record
            self.detail.write(steps)  # first: when it cannot be written, the step stays as it was
            try:
                if state in ("done", "skipped"):
                    self.setup.mark(name(tool, step), skipped=state == "skipped")
                else:
                    self.setup.undo(name(tool, step))
            except (StateError, OSError, ValueError) as e:
                raise not_saved("where setup stands", self.folder, e) from e
            return record

    def keep_only(self, wanted: Callable[[str, str], bool]) -> None:
        """Drop the steps wanted() says no to (a tool removed, a step a tool no longer has)."""
        with self.lock:
            for k in self._marked():
                tool, step = k.split("/", 1)
                if not wanted(tool, step):
                    try:
                        self.setup.undo(name(tool, step))
                    except (StateError, OSError) as e:
                        raise not_saved("where setup stands", self.folder, e) from e
            steps = self.detail.read()
            kept = {k: v for k, v in steps.items() if "/" in k and wanted(*k.split("/", 1))}
            if kept != steps:
                self.detail.write(kept)

    def finish(self) -> None:
        """Every step of the first run is through: the setup store's own mark (Home shows instead of setup)."""
        try:
            if not self.setup.finished():
                self.setup.finish()
        except (StateError, OSError):
            pass  # only a mark; the steps' own state is what counts
