"""What a part of setup that stands beside the steps keeps: one small file of records, by the step each belongs to
(<tool>/aws-connect). Owner-only, written aside and renamed. The monthly budget (budget.py) and the new account
(new_account.py) each have one.
"""

from __future__ import annotations

import threading
from pathlib import Path
from typing import Any, Callable

from .progress import read_steps, write_steps


class Kept:
    """One file. A part says its name (file), what it holds in plain words (what), and how a record is made whole (clean)."""

    file_name = ""
    what = ""

    def __init__(self, folder: Path) -> None:
        self.path = Path(folder).expanduser() / self.file_name
        self.lock = threading.RLock()

    def clean(self, raw: Any) -> dict[str, Any]:
        """A record made whole, also from None: each part says what it takes."""
        raise NotImplementedError

    def _read(self) -> dict[str, Any]:
        return read_steps(self.path)

    def _write(self, steps: dict[str, Any]) -> None:
        write_steps(self.path, steps, self.what)

    def state(self, k: str) -> dict[str, Any]:
        """One step's record, made whole."""
        with self.lock:
            return self.clean(self._read().get(k))

    def _keep(self, k: str, record: dict[str, Any]) -> None:
        self._write({**self._read(), k: record})

    def keep_only(self, wanted: Callable[[str, str], bool]) -> None:
        """Drop what belongs to a tool that was removed."""
        with self.lock:
            steps = self._read()
            kept = {k: v for k, v in steps.items() if "/" in k and wanted(*k.split("/", 1))}
            if kept != steps:
                self._write(kept)

    def start_again(self, k: str) -> None:
        """Drop one step's record."""
        with self.lock:
            steps = self._read()
            if steps.pop(k, None) is not None:
                self._write(steps)
