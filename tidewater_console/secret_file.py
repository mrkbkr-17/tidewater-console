"""Reading an owner-only secret file (a plug-in's token, the session key, a client secret).

One reader for every secret the console keeps in a file. It opens the file once and checks what it opened: a regular file (a folder, a
pipe or a device is refused, so a pipe can never hold a request for ever), readable by its owner only, at most
MAX_BYTES, and text. The secret itself is never put in an error: only a kind, which each caller words its own way.
"""

from __future__ import annotations

import os
import stat
from pathlib import Path

from . import logs

MAX_BYTES = 4096  # a token or key is a line; anything bigger is not one


class SecretFileError(Exception):
    """Why a secret file could not be used. kind: missing, not_file, unreadable, too_open, too_large, not_text."""

    def __init__(self, kind: str) -> None:
        super().__init__(kind)
        self.kind = kind


# Plain words for each kind, after "the file ..." or "its token file ...".
WORDS = {
    "missing": "is not there",
    "not_file": "is not a file",
    "unreadable": "cannot be read",
    "too_open": "can be read by others (it must be readable by its owner only: chmod 600)",
    "too_large": "is too large to hold a token",
    "not_text": "does not hold text",
}


def read_owner_only(path: str | Path) -> str:
    """The file's text with the ends trimmed, or SecretFileError. Follows a symbolic link (a mounted secret often is
    one) and checks the file it reaches, as opened, so a file swapped between the check and the read is not read."""
    p = Path(path).expanduser()
    try:
        fd = os.open(p, os.O_RDONLY | os.O_NONBLOCK | getattr(os, "O_CLOEXEC", 0))
    except FileNotFoundError as e:
        raise SecretFileError("missing") from e
    except OSError as e:  # no permission, a link that goes round, a folder on the way that is not one
        raise SecretFileError("unreadable") from e
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode):
            raise SecretFileError("not_file")
        if st.st_mode & (stat.S_IRWXG | stat.S_IRWXO):
            raise SecretFileError("too_open")
        if st.st_size > MAX_BYTES:
            raise SecretFileError("too_large")
        try:
            raw = os.read(fd, MAX_BYTES + 1)
        except OSError as e:
            raise SecretFileError("unreadable") from e
        if len(raw) > MAX_BYTES:
            raise SecretFileError("too_large")
        try:
            value = raw.decode("utf-8").strip()
            logs.hold(value)  # from here on no log line and no error words carry it (logs.py)
            return value
        except UnicodeDecodeError as e:
            raise SecretFileError("not_text") from e
    finally:
        os.close(fd)
