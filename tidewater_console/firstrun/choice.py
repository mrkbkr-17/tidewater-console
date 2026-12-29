"""How people sign in to this console, as the admin chose it: kept in the state folder, so it holds over a restart.

    aws        Sign in with AWS (IAM Identity Center, set up from the console: identity_center.py)
    password   the owner's name and password only

None: nobody chose yet, and the page asks. The owner's password works with every choice. signin-choice.json holds it
(owner-only). A file that cannot be read never switches a sign-in on.
"""

from __future__ import annotations

import threading
import time
from pathlib import Path
from typing import Any, Callable

from . import state

FILE = "signin-choice.json"
CHOICES = ("aws", "password")


class SignInChoice:
    """The kept choice. Making it so is FirstRun.choose (web.py)."""

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        self.path = folder / FILE
        self.clock = clock
        self.lock = threading.Lock()
        self.settled: Callable[[], None] = lambda: None   # a choice only picked so far (setup_choices/) is over: this one counts

    def kept(self) -> str | None:
        """The choice in the file, None when there is no file. StateError when it cannot be read or names no choice."""
        doc: dict[str, Any] | None = state.read(self.path)
        if doc is None:
            return None
        if doc.get("choice") not in CHOICES:
            raise state.StateError(f"{self.path} names no sign-in this console knows")
        return str(doc["choice"])

    def keep(self, choice: str) -> None:
        """Writes the choice down; it switches nothing by itself."""
        if choice not in CHOICES:
            raise ValueError("one of: " + ", ".join(CHOICES))
        with self.lock:
            state.write(self.path, {"v": 1, "choice": choice, "at": int(self.clock())})
        self.settled()
