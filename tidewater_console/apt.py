"""A console installed with apt (docs/apt.md).

The Debian package carries its own Python in /opt/tidewater/console/python and writes service.env beside it. That file
is the marker: it is there only when apt put this console here, for the service and for a command run by hand. Then apt
is the only thing that changes the console's files: `tidewater-console rollback` only says
which apt command to run.

Going back names every part: apt refuses `apt install tidewater=<set>` alone, because it would have to take older
packages nobody asked for (tried on Debian 12 and 13, Ubuntu 24.04 and 26.04).
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Iterable
from urllib.parse import urlsplit

from . import releases

# The one update line (Settings > Updates). Only Tidewater's packages, nothing new pulled
# in. channel.py has the same line, as it loads nothing else while it runs as root.
UPDATE = "sudo apt update && sudo apt install --only-upgrade 'tidewater*'"
CONSOLE = "tidewater-console"
CONSOLE_NAME = "Tidewater console"
STALE = 7 * 24 * 3600   # a package list older than this says nothing about what is newest
# What the package's service.env points at. A sample console must not see them: its sign-in is made up, so anyone who
# opens it could use the real tools and change the real rules.
REAL = ("TIDEWATER_CONSOLE_PLUGINS_DIR", "TIDEWATER_TAGS_FILE", "TIDEWATER_NAMING_FILE")


SET = re.compile(r"[1-9][0-9]{3}\.(?:0[1-9]|1[0-2])\.[1-9][0-9]*")
PART = re.compile(r"([a-z][a-z0-9-]*) \(= ([0-9][0-9A-Za-z.+~-]*)\)")
RELEASED = re.compile(r"[0-9]+(?:\.[0-9]+)*-[0-9]+")


def ask(*args: str) -> str:
    """What one of apt's read-only commands says (in apt's own English, whatever the computer's language); nothing
    when it cannot be run."""
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL, check=False,
                              env={**os.environ, "LC_ALL": "C", "LANGUAGE": "C"}).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def sets(ask: Callable[..., str] = ask) -> dict[str, dict[str, str]]:
    """The packages of the whole sets that apt knows, by the set's name: each one's fields."""
    found = {}
    for entry in ask("apt-cache", "show", "tidewater").split("\n\n"):
        fields = dict(line.split(": ", 1) for line in entry.splitlines() if re.match(r"[A-Z][A-Za-z-]*: ", line))
        if SET.fullmatch(fields.get("Version", "")):
            found[fields["Version"]] = fields
    return found


def back(ask: Callable[..., str] = ask) -> str | None:
    """The command that goes back to the set before the installed one, or None when apt knows no such set."""
    now = ask("dpkg-query", "-W", "-f", "${Version}", "tidewater").strip()
    if not SET.fullmatch(now):
        return back_by_parts(ask)
    older = {name: PART.findall(fields.get("Depends", "")) for name, fields in sets(ask).items()
             if releases.set_number(name) < releases.set_number(now)}
    if not older:
        return None
    name = max(older, key=releases.set_number)
    return " ".join(["sudo apt install", f"tidewater={name}", *(f"{part}={version}" for part, version in older[name])])


def back_by_parts(ask: Callable[..., str] = ask) -> str | None:
    """The same where the package of the whole set isn't installed: the install guide installs the console alone, and the console
    adds the tools. The set before is then the newest one that has something older than what is here, and nothing newer. The command
    names only what is installed, so going back adds nothing."""
    listed = ask("dpkg-query", "-W", "-f", "${db:Status-Status} ${Package} ${Version}\n", "tidewater-*")
    # Also one that an update left half done: that is when somebody wants to go back.
    here = {words[1]: words[2] for words in map(str.split, listed.splitlines())
            if len(words) == 3 and words[0] not in ("not-installed", "config-files")}
    for _, fields in sorted(sets(ask).items(), key=lambda found: releases.set_number(found[0]), reverse=True):
        named = PART.findall(f"{fields.get('Depends', '')}, {fields.get('Suggests', '')}")
        parts = {part: version for part, version in named if part in here}
        if not all(RELEASED.fullmatch(v) for part in parts for v in (parts[part], here[part])):
            continue   # a build that was never released has no place in this order
        if any(parts[part] != here[part] for part in parts) and all(_order(parts[part]) <= _order(here[part]) for part in parts):
            return " ".join(["sudo apt install", *(f"{part}={version}" for part, version in parts.items())])
    return None


def _order(version: str) -> list[int]:
    """A released version (0.4.0-1) as numbers, to compare."""
    return [int(number) for number in re.split(r"[.-]", version)]


def rollback(ask: Callable[..., str] = ask, out: Callable[[str], None] = print) -> int:
    """`tidewater-console rollback`: says which apt line goes back, and changes nothing. Exit 1, as nothing went back."""
    line = back(ask)
    out("Stopped: " + ("apt installed this console, so apt changes it. " if installed() else "") + (
        f"To go back to the set before, run: {line}" if line else
        "apt knows no earlier set than the one installed here, so there is nothing to go back to."))
    return 1


def version(package: str, ask: Callable[..., str] = ask) -> str:
    """The version of a package here, or the one apt would install, as people write it (0.8.0, not 0.8.0-1); "" when apt
    does not know the package."""
    state, _, found = ask("dpkg-query", "-W", "-f", "${db:Status-Status} ${Version}", package).strip().partition(" ")
    if state != "installed":
        found = next((line[9:] for line in ask("apt-cache", "show", "--no-all-versions", package).splitlines()
                      if line.startswith("Version: ")), "")
    return people(found.strip())


def installed(prefix: str | None = None) -> bool:
    """Whether the Python running this console came with the Debian package."""
    return (Path(prefix or sys.prefix).parent / "service.env").is_file()


# ------------------------------------------------------------------ Settings > Updates on an apt install
#
# Everything below is read on this computer: apt's own answers, our sources file, one stamp file's time and the names
# (never the times) of apt's list files. No call to the internet.


@dataclass(frozen=True)
class Places:
    """The files of this computer that say where Tidewater comes from and when the package list was last refreshed."""
    sources: Path = Path("/etc/apt/sources.list.d/tidewater.sources")   # the file the install guide writes
    # Every `apt update` that worked moves this file's modified time, and nothing else does (seen on a clean
    # install of Ubuntu 26.04). It is the only time read. update-stamp beside it also moves when the daily job
    # runs and fails, so it is not read.
    stamp: Path = Path("/var/lib/apt/periodic/update-success-stamp")
    # apt's list files. Only their names are read (listed): apt sets their times to the server's Last-Modified, which
    # says when the list was published, not when this computer looked.
    lists: Path = Path("/var/lib/apt/lists")
    # dpkg writes this file again whenever a package is installed, updated or removed. Only its time is read.
    dpkg: Path = Path("/var/lib/dpkg/status")

    @classmethod
    def under(cls, root: Path) -> "Places":
        """The same files under another folder (a test's stand-in)."""
        real = cls()
        move = lambda p: Path(root) / p.relative_to("/")  # noqa: E731
        return cls(move(real.sources), move(real.stamp), move(real.lists), move(real.dpkg))


PACKAGE = r"[a-z0-9][a-z0-9+.-]{1,62}"
FULL = r"(?:[0-9]{1,4}:)?[0-9][0-9A-Za-z.+~-]{0,39}"
HOST = re.compile(r"[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?")


def people(full: str) -> str:
    """A package's version as people write it (0.3.0, not 0.3.0-9 or 1:0.3.0-9); "" for anything else."""
    if not re.fullmatch(FULL, full):
        return ""
    found = full.split(":", 1)[-1].rsplit("-", 1)[0]
    return found if re.fullmatch(r"[0-9][0-9A-Za-z.+~]{0,19}", found) else ""


def installed_versions(packages: Iterable[str], ask: Callable[..., str] = ask) -> dict[str, str]:
    """The packages that are installed here, each with its full version, as dpkg says. A line that is not exactly
    "name installed version" is left out."""
    names = [p for p in packages if re.fullmatch(PACKAGE, p)]
    if not names:
        return {}
    out = {}
    for line in ask("dpkg-query", "-W", "-f", "${Package} ${db:Status-Status} ${Version}\n", *names).splitlines():
        m = re.fullmatch(rf"({PACKAGE}) installed ({FULL})", line)
        if m and m[1] in names:
            out[m[1]] = m[2]
    return out


def candidates(packages: Iterable[str], ask: Callable[..., str] = ask) -> dict[str, tuple[str, str]]:
    """What `apt-cache policy` says of each package: (installed, candidate), full versions. Only a package whose two
    lines read exactly as apt writes them is in the answer."""
    names = [p for p in packages if re.fullmatch(PACKAGE, p)]
    if not names:
        return {}
    out: dict[str, tuple[str, str]] = {}
    lines = ask("apt-cache", "policy", *names).splitlines()
    for i, line in enumerate(lines):
        head = re.fullmatch(rf"({PACKAGE}):", line)
        if not head or head[1] not in names or head[1] in out or i + 2 >= len(lines):
            continue
        have = re.fullmatch(rf"  Installed: ({FULL})", lines[i + 1])
        offer = re.fullmatch(rf"  Candidate: ({FULL})", lines[i + 2])
        if have and offer:
            out[head[1]] = (have[1], offer[1])
    return out


def source(places: Places = Places()) -> tuple[str | None, str | None]:
    """(host, channel) from our own sources file: the host name the computer installs from, and stable or edge from
    its Suites word. None for a part that cannot be read or is not written as the install guide writes it."""
    try:
        if not places.sources.is_file() or places.sources.stat().st_size > 16_384:
            return None, None
        text = places.sources.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return None, None
    fields: dict[str, list[str]] = {"uris": [], "suites": []}
    for line in text.splitlines():
        key, colon, value = line.partition(":")
        if colon and key.lower() in fields:
            fields[key.lower()].append(value.strip())
    host = channel = None
    if len(fields["uris"]) == 1 and len(fields["uris"][0].split()) == 1:
        try:
            parts = urlsplit(fields["uris"][0])
            name = (parts.hostname or "").lower() if parts.scheme in ("https", "http") else ""
        except ValueError:
            name = ""
        host = name if HOST.fullmatch(name) else None
    if fields["suites"] in (["stable"], ["edge"]):
        channel = fields["suites"][0]
    return host, channel


def _strictly(places: Places) -> tuple[str, str] | None:
    """(address, channel) of our own sources file, read as strictly as the command that changes it reads it (channel.py):
    None for a file that command would refuse (not written as the install guide writes it, a link, missing). Owner and
    mode are the command's to check; the service only reads."""
    from . import channel as command
    try:
        if places.sources.is_symlink() or not places.sources.is_file() or places.sources.stat().st_size > command.LIMIT:
            return None
        address, _, suite, _, _ = command.parse(places.sources.read_bytes())
        return address, suite
    except (OSError, command.Refused):
        return None


def channel(places: Places = Places()) -> str | None:
    """stable or edge; None for a file the command would refuse, so the page offers no line that would be refused."""
    found = _strictly(places)
    return found[1] if found else None


def address(places: Places = Places()) -> str | None:
    """Where this computer gets Tidewater from, without a slash at the end; None when the file isn't the guide's."""
    found = _strictly(places)
    return found[0] if found else None


def refreshed(places: Places = Places()) -> float | None:
    """When this computer last refreshed its package list: the modified time of apt's success stamp, and of nothing
    else. None when that file is not there (a computer without Ubuntu's update-notifier-common has none) or cannot be
    read: the page then says "not known" and offers the line that looks and updates."""
    try:
        return places.stamp.stat().st_mtime if places.stamp.is_file() else None
    except OSError:
        return None


def packages_changed(places: Places = Places()) -> float | None:
    """When a package was last installed, updated or removed on this computer. None when that can't be read."""
    try:
        return places.dpkg.stat().st_mtime
    except OSError:
        return None


def listed(suite: str, places: Places = Places()) -> bool:
    """Whether apt has a list of that suite (stable, edge) from our source on this computer, told by a file's NAME
    alone: <host[:port]>_dists_<suite>_InRelease under apt's lists folder. After a switch to Edge and an `apt update`
    the one for edge is there. No time is read from these files (see Places.lists)."""
    host, _ = source(places)
    if not host or suite not in ("stable", "edge"):
        return False
    name = re.compile(re.escape(host) + r"(?::[0-9]{1,5})?_dists_" + suite + "_InRelease")
    try:
        return any(name.fullmatch(f.name) and f.is_file() for f in places.lists.iterdir())
    except OSError:
        return False


def facts(tools: Iterable[tuple[str, str]], running: str, now: float, places: Places = Places(),
          ask: Callable[..., str] = ask) -> dict[str, Any]:
    """What Settings > Updates shows on an apt install. tools: (package, name as people read it) of every tool that
    has a package; only the installed ones are listed, after the console. running: the console's own version, shown
    when dpkg does not answer.

    state: current (every part's newest offered version is the installed one), newer (some part's differs), stale (the
    list is older than a week, so nothing is said of what is newest), never (no success stamp, so no refresh time), unknown (the list is
    fresh but apt's answer for a part could not be read)."""
    named = {CONSOLE: CONSOLE_NAME}
    for package, name in tools:
        if re.fullmatch(PACKAGE, package) and package != CONSOLE:
            named.setdefault(package, name)
    have = installed_versions(named, ask)
    offered = candidates(have, ask) if have else {}
    host, channel = source(places)
    at = refreshed(places)
    age = None if at is None else max(0.0, now - at)
    old = age is None or age > STALE
    parts = []
    for package, name in named.items():
        if package not in have and package != CONSOLE:
            continue
        full = have.get(package, "")
        seen, offer = offered.get(package, ("", ""))
        known = bool(full) and seen == full and not old
        parts.append({"package": package, "name": name, "installed": people(full) or (running if not full else "") or None,
                      "candidate": (people(offer) or None) if known else None,
                      "newer": known and bool(people(offer)) and offer != full})
    if age is None:
        state = "never"
    elif old:
        state = "stale"
    elif any(p["newer"] for p in parts):
        state = "newer"
    else:
        state = "current" if all(p["candidate"] for p in parts) else "unknown"
    return {"state": state, "parts": parts, "refreshed_at": at, "days": None if age is None else int(age // 86400),
            "channel": channel, "source": host, "command": UPDATE}
