"""The one key the console brings its tools for their lists of what nobody uses.

A list tells the same AWS thing in two tools by a fingerprint (same_as). A plain one can be tried back to the account's number; one
made with this key can't. So every tool, and Costs, gets the same key in the console's signed note on /v1/unused, and in no other
call (client.py, Caller.unused). It is brought only when Costs says that it takes such lists (list_key in its manifest), and only to
tools on this machine or over https with a checked certificate (client.py, private_connection).

32 random bytes, made at the first use, in the state folder's file list-key (0600). It is never in an answer to a browser, a log
line, the environment or a tool's file; the sample has none. A file that is gone, damaged or readable by others: a new key is made,
and the next round brings it to every tool. A file that can't be read or written: no key, and then no lists go round either
(KeyTrouble), as they would go out with plain fingerprints and nobody would notice.
"""

from __future__ import annotations

import logging
import re
import secrets
from pathlib import Path

from ..firstrun import state
from ..secret_file import SecretFileError, read_owner_only

log = logging.getLogger("tidewater_console.plugins")

FILE = "list-key"
KEY = re.compile(r"[A-Za-z0-9_-]{43}")  # as secrets.token_urlsafe(32) writes 32 bytes; the tools refuse any other


class KeyTrouble(Exception):
    """There is no key to bring now. Holds no part of one."""


class ListKey:
    """Called for the key whenever a round of lists begins; the key is kept in the console's state folder."""

    def __init__(self, folder: str | Path) -> None:
        self.path = Path(folder).expanduser() / FILE

    def __call__(self) -> str:
        """The key, read afresh; made when there is none that can be used."""
        try:
            key = read_owner_only(self.path)  # from here on no log line carries it
            if KEY.fullmatch(key):
                return key
            kind = "damaged"
        except SecretFileError as e:
            kind = e.kind
        if kind == "unreadable":  # perhaps only for now (too many open files): the key there may be a good one
            raise KeyTrouble
        try:
            state.folder(self.path.parent)
            # Missing: two at once, one wins, and both read that one below.
            state.write_bytes(self.path, (secrets.token_urlsafe(32) + "\n").encode(), exclusive=kind == "missing")
            key = read_owner_only(self.path)
        except (OSError, SecretFileError):
            raise KeyTrouble from None
        if not KEY.fullmatch(key):
            raise KeyTrouble
        if kind != "missing":
            log.warning("the key for the lists of what is not in use could not be used any more; a new one was made")
        return key
