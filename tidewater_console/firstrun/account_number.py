"""The number of the AWS account Tidewater is to manage, as an admin typed it (or none: the pages go on without it).

It is shown beside the AWS steps, so a person can check they are in the right account, and a tool that would connect to another
account is refused (tool_steps/account_check.py). It opens nothing and is never written to a log. aws-account.json in the state folder holds it (owner-only).
"""

from __future__ import annotations

import re
import threading
from pathlib import Path
from typing import Any

from ..aws_signin import ACCOUNT
from . import state

FILE = "aws-account.json"
NOT_A_NUMBER = "Type all twelve digits, or continue without the number."


class NumberRefused(Exception):
    """What was typed is no account number, in words the page shows."""


def tidy(typed: Any) -> str:
    """The twelve digits, however they were typed: 4444 5555 6666 and 4444-5555-6666 too."""
    digits = re.sub(r"[\s-]", "", typed) if isinstance(typed, str) and len(typed) <= 64 else ""
    if not ACCOUNT.fullmatch(digits):
        raise NumberRefused(NOT_A_NUMBER)
    return digits


class AccountNumber:
    """The kept number: read, replaced or taken away."""

    def __init__(self, folder: Path) -> None:
        self.path = folder / FILE
        self.lock = threading.Lock()

    def kept(self) -> str | None:
        """The number, None when there is none. StateError when the file cannot be read or holds no number."""
        doc = state.read(self.path)
        if doc is None:
            return None
        number = doc.get("number")
        if not isinstance(number, str) or not ACCOUNT.fullmatch(number):
            raise state.StateError(f"{self.path} holds no account number")
        return number

    def keep(self, typed: Any) -> str | None:
        """None takes the number away. NumberRefused changes nothing."""
        number = None if typed is None else tidy(typed)
        with self.lock:
            if number is None:
                state.remove(self.path)
            else:
                state.write(self.path, {"v": 1, "number": number})
        return number
