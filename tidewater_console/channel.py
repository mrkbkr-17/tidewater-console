"""tidewater-console channel: which versions this computer gets from apt, Stable or Edge.

    tidewater-console channel              says which one this computer follows (no root needed)
    sudo tidewater-console channel edge    follow Edge
    sudo tidewater-console channel stable  follow Stable

THIS CODE RUNS AS ROOT. Everything it may touch is named here, and nothing comes from the command line but one of the
two words, and nothing from the environment at all.

Reads:   /etc/apt/sources.list.d/tidewater.sources (at most 4097 bytes, never through a link)
Writes:  /etc/apt/sources.list.d/.tidewater.sources.new (the new text, written aside), renamed over
         /etc/apt/sources.list.d/tidewater.sources with the old file's owner, group and mode
Calls:   one GET of <the file's own URIs address>/dists/edge/InRelease, only before writing edge; no proxy, no
         redirect followed, 15 seconds, at most 64 KiB read, nothing kept. The answer is not checked for its signature
         (apt does that at its next update): it only says whether Edge is offered there.
Runs:    no other program. Installs nothing.

The only bytes it changes are the word after "Suites: ". A file that is not written as the install guide writes it
(releases/apt_repo.py, SOURCES) is refused with one sentence and left as it is: a second Suites line, a comment, a
second block, another key file, a link, another owner. So are a run without root and any word but stable or edge.

Only the standard library is used here, and no other module of the console.
"""

from __future__ import annotations

import http.client
import os
import re
import stat
import urllib.error
import urllib.request
from dataclasses import dataclass
from typing import Callable
from urllib.parse import urlsplit

FOLDER = "/etc/apt/sources.list.d"
NAME = "tidewater.sources"
ASIDE = ".tidewater.sources.new"   # apt reads no file whose name starts with a dot
KEY = "/usr/share/keyrings/tidewater-archive-keyring.gpg"
CHANNELS = ("stable", "edge")
LIMIT = 4096        # the guide's file is under 200 bytes
ANSWER = 65536      # how much of InRelease is read
WAIT = 15           # seconds
SIGNED = b"-----BEGIN PGP SIGNED MESSAGE-----"
# The same line as apt.UPDATE (a test holds them equal); written again so that this file loads nothing else as root.
UPDATE = "sudo apt update && sudo apt install --only-upgrade 'tidewater*'"
USAGE = "Use: tidewater-console channel (says which one), or sudo tidewater-console channel stable, or sudo tidewater-console channel edge."

HOST = re.compile(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?")
WHERE = re.compile(r"[A-Za-z0-9._~/-]*")
ARCHES = {"amd64", "arm64"}
# Every line the guide's file may have, in any order, each at most once. All but Architectures must be there.
MUST = {"Types": "deb", "Components": "main", "Signed-By": KEY}


class Refused(Exception):
    """Why nothing was changed, in one plain sentence."""


@dataclass(frozen=True)
class Place:
    """Where the sources file is, and who must own it. Only tests give another one (a stand-in folder of their own);
    nothing a person types or sets can."""
    folder: str = FOLDER
    owner: int = 0

    @property
    def path(self) -> str:
        """The sources file itself."""
        return self.folder + "/" + NAME


@dataclass(frozen=True)
class Found:
    """The file as read: its bytes, the address it names, its channel, and where the channel's word sits."""
    text: bytes
    address: str
    host: str
    channel: str
    start: int
    end: int
    st: os.stat_result


def _address(value: str) -> tuple[str, str]:
    """(address without a trailing slash, host) of a URIs value; Refused unless it is one plain http or https address."""
    try:
        parts = urlsplit(value)
        port = parts.port
        host = (parts.hostname or "").lower()
    except ValueError:
        raise Refused("") from None
    plain = (parts.scheme in ("https", "http") and HOST.fullmatch(host) and parts.username is None and parts.password is None
             and not parts.query and not parts.fragment and "?" not in value and "#" not in value and "@" not in value
             and WHERE.fullmatch(parts.path) and ".." not in parts.path and "//" not in parts.path)
    if not plain:
        raise Refused("")
    return f"{parts.scheme}://{host}{'' if port is None else ':' + str(port)}{parts.path.rstrip('/')}", host


def parse(text: bytes) -> tuple[str, str, str, int, int]:
    """(address, host, channel, start, end) of a sources file written as the guide writes it; start and end are where
    the channel's word is in text. Refused (with no words: the caller has the sentence) for any other file."""
    if len(text) > LIMIT or not text.endswith(b"\n") or b"\r" in text or b"\0" in text:
        raise Refused("")
    try:
        lines = text.decode("ascii").split("\n")[:-1]
    except UnicodeDecodeError:
        raise Refused("") from None
    seen: dict[str, str] = {}
    at = 0
    spot = (0, 0)
    for line in lines:
        m = re.fullmatch(r"([A-Za-z-]+): (\S(?:.*\S)?)", line)
        if not m or m[1] in seen:
            raise Refused("")   # a blank line, a comment, a line carried on, a key twice
        seen[m[1]] = m[2]
        if m[1] == "Suites":
            spot = (at + len("Suites: "), at + len(line))
        at += len(line) + 1
    arches = seen.pop("Architectures", None)
    if arches is not None and not set(arches.split(" ")) <= ARCHES:
        raise Refused("")
    if set(seen) != {*MUST, "URIs", "Suites"} or any(seen[k] != v for k, v in MUST.items()) or seen["Suites"] not in CHANNELS:
        raise Refused("")
    address, host = _address(seen["URIs"])
    return address, host, seen["Suites"], spot[0], spot[1]


def _open_folder(place: Place) -> int:
    """The folder itself (never a link to one), owned by the right user and writable by nobody else."""
    try:
        fd = os.open(place.folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
    except OSError:
        raise Refused(f"This computer does not get Tidewater with apt: there is no file {place.path}.") from None
    st = os.fstat(fd)
    if st.st_uid != place.owner or st.st_mode & 0o022:
        os.close(fd)
        raise Refused(f"The folder {place.folder} can be changed by others than root, so nothing in it was touched.")
    return fd


def read(place: Place = Place(), folder: int | None = None) -> Found:
    """The sources file, read once, through no link; Refused with one sentence when it is missing, is not a plain file
    of the right owner, or is not written as the install guide writes it."""
    odd = (f"The file {place.path} is not written the way the install guide writes it (someone changed it, or it has "
           "more than one Suites line), so it was left as it is. Change the word after Suites in it by hand.")
    mine = folder is None
    dir_fd = _open_folder(place) if folder is None else folder
    try:
        try:
            fd = os.open(NAME, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC, dir_fd=dir_fd)
        except FileNotFoundError:
            raise Refused(f"This computer does not get Tidewater with apt: there is no file {place.path}.") from None
        except OSError:
            raise Refused(f"The file {place.path} is a link or cannot be read, so it was left as it is.") from None
        try:
            st = os.fstat(fd)
            if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_uid != place.owner or st.st_mode & 0o7022:
                raise Refused(f"The file {place.path} is not a plain file that only root can change, so it was left as it is.")
            text = os.read(fd, LIMIT + 1)
        finally:
            os.close(fd)
    finally:
        if mine:
            os.close(dir_fd)
    try:
        address, host, channel, start, end = parse(text)
    except Refused:
        raise Refused(odd) from None
    return Found(text, address, host, channel, start, end, st)


def opener() -> urllib.request.OpenerDirector:
    """Asks one address and no other: no proxy, no redirect, nothing from the environment. For the place Tidewater comes from, and for the
    sign-in to AWS (aws_signin.py), whose headers must not go on to an address a redirect names."""
    out = urllib.request.OpenerDirector()
    for handler in (urllib.request.HTTPHandler(), urllib.request.HTTPSHandler(), urllib.request.HTTPDefaultErrorHandler(),
                    urllib.request.HTTPErrorProcessor()):
        out.add_handler(handler)
    return out


def offered(address: str) -> bool | None:
    """Whether Edge is offered at this address: one GET of dists/edge/InRelease. True: it is there. False: the place
    answered and it is not. None: the place could not be reached. No proxy, no redirect, nothing from the environment."""
    request = urllib.request.Request(address + "/dists/edge/InRelease", headers={"User-Agent": "tidewater-console"})
    try:
        with opener().open(request, timeout=WAIT) as answer:
            return answer.status == 200 and answer.read(ANSWER).startswith(SIGNED)
    except urllib.error.HTTPError:
        return False   # 404 and the like, and a redirect (not followed)
    except (OSError, ValueError, http.client.HTTPException):   # the last: cut off, or no web server
        return None


def write(place: Place, folder: int, was: Found, text: bytes) -> None:
    """The new text in the file's place: written aside in the same folder with the old file's owner, group and mode,
    then renamed over it. If the file changed since it was read, nothing is done."""
    def aside() -> int:
        return os.open(ASIDE, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600, dir_fd=folder)
    try:
        try:
            fd = aside()
        except FileExistsError:   # left by a run that was cut short; the folder is root's alone
            os.unlink(ASIDE, dir_fd=folder)
            fd = aside()
        try:
            try:
                os.fchown(fd, was.st.st_uid, was.st.st_gid)
                os.fchmod(fd, stat.S_IMODE(was.st.st_mode))
                done = 0
                while done < len(text):
                    done += os.write(fd, text[done:])
                os.fsync(fd)
            finally:
                os.close(fd)
            now = os.stat(NAME, dir_fd=folder, follow_symlinks=False)
            if (now.st_ino, now.st_dev, now.st_mtime_ns, now.st_size) != (was.st.st_ino, was.st.st_dev, was.st.st_mtime_ns, was.st.st_size):
                raise Refused(f"The file {place.path} changed while this ran, so it was left as it is. Run the line again.")
            os.rename(ASIDE, NAME, src_dir_fd=folder, dst_dir_fd=folder)
        except BaseException:
            try:
                os.unlink(ASIDE, dir_fd=folder)
            except OSError:
                pass
            raise
        os.fsync(folder)
    except OSError:
        raise Refused(f"The file {place.path} could not be written, so it is as it was.") from None


def switch(to: str, place: Place = Place(), euid: int | None = None, offered: Callable[[str], bool | None] = offered) -> str:
    """Follow the channel named. Returns what to tell the person; Refused when nothing was changed and why."""
    if to not in CHANNELS:
        raise Refused(USAGE)
    if (os.geteuid() if euid is None else euid) != 0:
        raise Refused(f"Changing this needs root. Run: sudo tidewater-console channel {to}")
    folder = _open_folder(place)
    try:
        was = read(place, folder)
        if was.channel == to:
            return f"This computer already gets {to.capitalize()} versions of Tidewater. Nothing was changed."
        if to == "edge":
            there = offered(was.address)
            if there is None:
                raise Refused(f"Could not reach {was.host} to see whether Edge is offered there. Nothing was changed.")
            if not there:
                raise Refused("Edge isn't offered from where this computer gets Tidewater. Nothing was changed.")
        text = was.text[:was.start] + to.encode("ascii") + was.text[was.end:]
        if parse(text)[2] != to:   # never write a file this command would itself refuse
            raise Refused(f"The file {place.path} was left as it is.")
        write(place, folder, was, text)
    finally:
        os.close(folder)
    lines = [f"This computer now gets {to.capitalize()} versions of Tidewater.",
             f"Changed: one line of {place.path}, from \"Suites: {was.channel}\" to \"Suites: {to}\". Nothing was installed.",
             "To bring them, run:" if to == "edge" else
             "You keep the version you have until Stable catches up with it. To look for updates, run:",
             "  " + UPDATE]
    return "\n".join(lines)


def main(argv: list[str], place: Place = Place(), euid: int | None = None, offered: Callable[[str], bool | None] = offered,
         out: Callable[[str], None] = print) -> int:
    """argv: the words after "tidewater-console", so ["channel"] or ["channel", "edge"]. 0 when it said or did what
    was asked, 1 when it refused (one sentence, nothing changed), 2 for other words."""
    words = argv[1:]
    try:
        if not words:
            out(f"This computer gets {read(place).channel.capitalize()} versions of Tidewater.")
            return 0
        if len(words) != 1 or words[0] not in CHANNELS:
            out(USAGE)
            return 2
        out(switch(words[0], place, euid, offered))
        return 0
    except Refused as why:
        out(str(why))
        return 1
