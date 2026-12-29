"""The tools an admin chose in the first setup ("Which tools do you want?"), kept in the state folder (setup-tools.json).

Ids are the ones of the list of tools (ids.py). Only installed tools that can connect are kept; one that was taken off falls out. Nothing picked is "Skip for now" (and
"Stop here"): the part is over. That is a mark in the first run's progress (`tools-chosen`), never taken away, so nobody is
sent back into it. It is also over once every picked tool is on.

The same file holds what else is only chosen so far (setup_choices/store.py): "waiting" (picked tools that are not installed yet: they
stay picked), "signin", "each" and "confirmed". Every change goes through `change`, which writes the whole file in one step.
"""

from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any, Callable

from ..aws_disconnect import CONNECTS
from ..firstrun import state
from ..firstrun.progress import TOOLS_CHOSEN, TOOLS_FILE as FILE
from ..plugins.registry import Plugin
from .ids import listed
from .progress import NOT_SAVED, ProgressError, key

log = logging.getLogger("tidewater_console.tool_steps")
MOST = 50


def can_connect(p: Plugin) -> bool:
    """A tool this console can turn on: it has a page of its own for it, or a step that connects it to AWS."""
    if p.manifest is None or p.registration is None:
        return False
    return p.manifest.get("setup_page") is True or any(
        s["id"] in CONNECTS for s in p.manifest.get("setup_steps", []))


def stands(p: Plugin, records: dict[str, dict[str, Any]], says: bool | None = None) -> str:
    """on, passed (its steps were skipped) or off. says: what a tool with a page of its own says of itself, None when it can't be asked."""
    if (p.manifest or {}).get("setup_page") is True:   # it says itself whether it is on; when it cannot be asked just now, what was kept counts
        kept = [records.get(key(p.id, s), {}).get("state") for s in CONNECTS]
        return "on" if says or (says is None and "done" in kept) else "passed" if "skipped" in kept else "off"
    said = [records.get(key(p.id, s["id"]), {}).get("state") for s in (p.manifest or {}).get("setup_steps", [])]
    if any(x not in ("done", "skipped") for x in said):
        return "off"
    return "on" if "done" in said else "passed"


class Picked:
    """The file with the chosen tools, and whether the question is over."""

    def __init__(self, folder: Path, setup: Any) -> None:
        """setup: the first run's progress (firstrun/progress.py)."""
        self.path, self.setup = Path(folder).expanduser() / FILE, setup
        self.lock = threading.Lock()
        self.open: Callable[[], bool] = lambda: False   # app.py: the sign-in part is over and this one is not

    def doc(self) -> dict[str, Any]:
        """A file that cannot be read is as nothing chosen: it only says which page comes next."""
        try:
            return state.read(self.path) or {}
        except state.StateError:
            log.warning("first run: the chosen tools could not be read")
            return {}

    @staticmethod
    def _names(raw: Any) -> list[str]:
        return list(dict.fromkeys(listed(t) for t in raw if isinstance(t, str)))[:MOST] if isinstance(raw, list) else []

    def kept(self) -> list[str]:
        """The tools that were picked, in their order."""
        return self._names(self.doc().get("picked"))

    def waiting(self) -> list[str]:
        """Picked, and not installed yet."""
        return self._names(self.doc().get("waiting"))

    def asked(self) -> bool:
        """Somebody answered the question, also with "Skip for now". A file that is there and can't be read says so too."""
        try:
            doc = state.read(self.path)
        except state.StateError:
            return True
        return doc is not None and "picked" in doc

    def change(self, do: Callable[[dict[str, Any]], None]) -> None:
        """do changes what is in the file; it is written whole."""
        with self.lock:
            self._write(do)

    def _write(self, do: Callable[[dict[str, Any]], None]) -> None:
        doc = self.doc()
        do(doc)
        try:
            state.folder(self.path.parent)
            state.write(self.path, {**doc, "v": 1})
        except OSError as e:
            log.warning("first run: the chosen tools could not be saved (%s)", type(e).__name__)
            raise ProgressError(NOT_SAVED) from e

    def signin_settled(self) -> None:
        """The choice of sign-in is being kept in its own file (firstrun/choice.py): the one that waited here is over."""
        if "signin" in self.doc():
            try:
                self.change(lambda doc: doc.pop("signin", None))
            except ProgressError:
                pass   # _write said it in the log

    def keep(self, picked: list[str]) -> None:
        """Keep what was picked now. Nothing picked ends this part of the setup."""
        picked = self._names(picked)
        self.change(lambda doc: doc.update(picked=picked, waiting=[t for t in self._names(doc.get("waiting")) if t in picked]))
        if not picked:
            self.over()

    def still(self, there: set[str]) -> list[str]:
        """What was picked and is still installed, or was not installed yet; one that was taken off falls out of the file."""
        there = {listed(t) for t in there}
        with self.lock:
            kept, waiting = self.kept(), self.waiting()
            left = [t for t in kept if t in there or t in waiting]
            wait = [t for t in waiting if t in kept and t not in there]
            if left != kept or wait != waiting:
                try:
                    self._write(lambda doc: doc.update(picked=left, waiting=wait))
                except ProgressError:
                    pass   # _write said it in the log
            return left

    def over(self) -> None:
        """The question is over, for good."""
        try:
            if not self.setup.done(TOOLS_CHOSEN):
                self.setup.mark(TOOLS_CHOSEN)
        except (state.StateError, OSError) as e:
            log.warning("first run: where setup stands could not be saved (%s)", type(e).__name__)
            raise ProgressError(NOT_SAVED) from e
