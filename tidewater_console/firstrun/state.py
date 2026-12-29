"""The state folder of the first run and the owner sign-in (TIDEWATER_CONSOLE_STATE_DIR).

The package puts it at /var/lib/tidewater/console, owned by the user the console runs as. Every file in it is
owner-only (0600) and written whole: to a new file beside it, then renamed, so nothing ever reads half a file and a
link planted in the folder is replaced, never followed. A command run with sudo first becomes the folder's owner
(drop_to_owner), so root never writes in a folder another user owns.
"""

from __future__ import annotations

import contextlib
import fcntl
import json
import os
import secrets
import stat
from pathlib import Path
from typing import Any, Iterator

SHARED = 0o644   # for a file with no secret that others read: the certificate, the tag and naming rules every tool uses
MAX_BYTES = 64 * 1024  # every state file is small; anything bigger is not one of ours


class StateError(Exception):
    """A state file or the folder cannot be used. The message is plain words and never holds a secret."""


def folder(path: str | Path, make: bool = True) -> Path:
    """The folder's path, made owner-only when it is not there (make)."""
    p = Path(path).expanduser()
    if make and not p.exists():
        p.mkdir(parents=True, mode=0o700)
    return p


def write(path: Path, doc: dict[str, Any], exclusive: bool = False) -> bool:
    """Write doc as JSON, owner-only, whole. exclusive: only when no such file is there yet (False when one is)."""
    return write_bytes(path, (json.dumps(doc, sort_keys=True, separators=(",", ":")) + "\n").encode(), exclusive)


def write_bytes(path: Path, data: bytes, exclusive: bool = False, mode: int = 0o600, flush: bool = True) -> bool:
    """The one way the console writes a file it keeps: aside and renamed, so nobody reads half of one and a failure leaves the old one.
    exclusive: as in write. mode: owner-only unless the caller says SHARED, whatever the umask is. The folder stays as it is: one that the
    package closed keeps others out of a SHARED file too. flush: wait until the disk has it, so it is there after a power cut too; False for a
    copy the console makes again by itself, as a busy disk can take seconds. (channel.py runs as root and loads nothing else, so it has its own.)
    Not the toolkit's files.write_private: on a disk without hard links that one replaces a taken name after all, and exclusive must never."""
    tmp = path.with_name(f".{path.name}.{secrets.token_hex(6)}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0),
                 0o600)
    try:
        with os.fdopen(fd, "wb") as f:
            os.fchmod(fd, mode)  # whatever the umask is
            f.write(data)
            if flush:
                f.flush()
                os.fsync(f.fileno())
        if exclusive:
            try:
                os.link(tmp, path)  # fails when the name is taken, a link included: two at once, one wins
            except FileExistsError:
                return False
            return True
        os.replace(tmp, path)
        return True
    finally:
        try:
            os.unlink(tmp)
        except FileNotFoundError:
            pass


def read(path: Path, most: int = MAX_BYTES) -> dict[str, Any] | None:
    """The JSON in an owner-only state file, None when there is none. most: for the few files that may be bigger. A file others can read, a link, a folder or
    something that is not ours stops with StateError: it was not written by the console."""
    try:
        fd = os.open(path, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_CLOEXEC", 0) | os.O_NONBLOCK)
    except FileNotFoundError:
        return None
    except OSError:
        raise StateError(f"{path} cannot be read (a link, or no permission: run the command with sudo)") from None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o077 or st.st_size > most:
            raise StateError(f"{path} is not one of the console's files (it must be a small owner-only file)")
        raw = os.read(fd, most + 1)
    finally:
        os.close(fd)
    try:
        doc = json.loads(raw)
    except ValueError:
        raise StateError(f"{path} is damaged (not JSON)") from None
    if not isinstance(doc, dict):
        raise StateError(f"{path} is damaged")
    return doc


@contextlib.contextmanager
def held(path: Path) -> Iterator[None]:
    """Only one at a time reads a state file and writes it back: the console's threads and the commands run with sudo,
    which are processes of their own and share nothing else with it. Not to be taken again while held."""
    fd = os.open(path.with_name(f".{path.name}.lock"), os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0)
                 | getattr(os, "O_CLOEXEC", 0), 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def remove(path: Path) -> None:
    """Deletes a state file; one that is not there is fine."""
    try:
        path.unlink()
    except FileNotFoundError:
        pass


def drop_to_owner(path: Path, euid: int | None = None) -> None:
    """Run as root (sudo): become the user who owns the state folder, so every file is written as the console's user
    and root never writes in a folder someone else owns. Run as anyone else: that user must own the folder."""
    euid = os.geteuid() if euid is None else euid
    try:
        st = path.stat()
    except FileNotFoundError:
        raise StateError(f"{path} is not there: is the console installed?") from None
    if euid == 0:
        if st.st_uid == 0:
            return
        os.setgroups([])
        os.setgid(st.st_gid)
        os.setuid(st.st_uid)
        os.umask(0o077)
        return
    if st.st_uid != euid:
        raise StateError("Run it with sudo: the console's setup files belong to the console's own user.")
    os.umask(0o077)
