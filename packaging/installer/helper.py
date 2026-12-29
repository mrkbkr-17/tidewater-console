"""The install helper: installs or removes Tidewater's own tools for the console (docs/install-helper.md).

THIS CODE RUNS AS ROOT. systemd starts it for one request on the file socket /run/tidewater-installer/helper.sock and hands
it the connection as standard input. It uses the standard library alone and no other module of the console.

A request is one line of JSON, {"v":1,"action":"install"|"remove"|"check","tools":["s3"]}, with names of TOOLS below and
nothing else. One line comes back at once: {"v":1,"ok":true}, or {"v":1,"ok":false,"why":"..."}. The caller may hang up
then: the work goes on, tool by tool, and STATE says where it stands.

Who may ask: the process that connected must run as the user tidewater and belong to tidewater-console.service, both as the
kernel says. Tidewater's tools run as the same user, in services of their own, so the user alone is not enough.

What it trusts: root's own files, checked to be root's, and what apt found signed. It works out what apt would do, refuses
anything outside the rules (check_plan), gets the packages into an empty folder of its own, compares each with the signed
list's checksum, and lets apt install from that folder alone with no download and no removal. A removal takes the named tool
and, when it is there, the package of the whole set (SET), which holds no program; anything more in apt's plan stops it.
"""

from __future__ import annotations

import errno
import fcntl
import grp
import hashlib
import json
import os
import pwd
import re
import select
import shutil
import signal
import socket
import stat
import struct
import subprocess
import sys
import tempfile
import time
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Iterable, Iterator
from urllib.parse import quote, urlsplit

VERSION = 1
ACTIONS = ("install", "remove", "check")
# The whole list. The console's own package is not in it, so it can't be named.
TOOLS = {"s3": "tidewater-s3", "ec2": "tidewater-ec2", "redshift": "tidewater-redshift", "ledger": "tidewater-ledger", "athena": "tidewater-athena",
         "rds": "tidewater-rds", "lambda": "tidewater-lambda", "glue": "tidewater-glue", "cloudtrail": "tidewater-cloudtrail", "bedrock": "tidewater-bedrock"}
# The package of a whole set (releases/apt_repo.py): no program, only the set's file, and it needs every tool. So it can't stay when
# one of them goes. Nobody can ask for it by name.
SET = "tidewater"
REPOSITORY = "https://apt.tidewater.tools"
SOURCES, KEYRING = "/etc/apt/sources.list.d/tidewater.sources", "/usr/share/keyrings/tidewater-archive-keyring.gpg"
SUITES = ("stable", "edge")
CALLER_USER, CALLER_UNIT = "tidewater", "/system.slice/tidewater-console.service"
OURS = re.compile(r"tidewater(?:-[a-z0-9]+)*")
# The computer's own repositories, by the label in their signed Release file. Only new packages may come from them.
COMPUTERS_OWN = ("Debian", "Debian-Security", "Ubuntu")
MAX_NEW = 40                        # more new packages than this is not "a few libraries"
REQUEST_MAX, REQUEST_SECONDS = 400, 5.0
STARTS = ((600, 10), (86400, 40))   # at most this many installs and removals in so many seconds
CHECKS = ((600, 600),)              # and looks: a page may ask every second
APT_WAIT = 120.0                    # how long another program may hold apt
LOOK_SECONDS, REFRESH_SECONDS, GET_SECONDS, CHANGE_SECONDS = 120, 300, 1800, 1800
DETAIL_MAX = 600
SO_PEERPIDFD = 77                   # Linux 6.5; Python has no name for it yet
APT, DPKG, QUERY, DEB = "/usr/bin/apt-get", "/usr/bin/dpkg", "/usr/bin/dpkg-query", "/usr/bin/dpkg-deb"
MARK = "/usr/bin/apt-mark"
ENV = {"PATH": "/usr/sbin:/usr/bin:/sbin:/bin", "HOME": "/root", "LC_ALL": "C", "LANGUAGE": "C",
       "DEBIAN_FRONTEND": "noninteractive", "APT_LISTCHANGES_FRONTEND": "none", "NEEDRESTART_SUSPEND": "1"}
# On the command line, so they win over every file under /etc/apt.
STRICT = {"APT::Get::AllowUnauthenticated": "false", "Acquire::AllowInsecureRepositories": "false",
          "Acquire::AllowDowngradeToInsecureRepositories": "false", "Acquire::AllowWeakRepositories": "false",
          "APT::Get::allow-downgrades": "false", "APT::Get::allow-remove-essential": "false",
          "APT::Get::allow-change-held-packages": "false", "APT::Get::force-yes": "false",
          "APT::Get::AutomaticRemove": "false", "APT::Install-Recommends": "false", "APT::Install-Suggests": "false",
          "APT::Keep-Downloaded-Packages": "true", "Acquire::Retries": "1", "Acquire::http::Timeout": "20",
          "Acquire::https::Timeout": "20", "Dpkg::Use-Pty": "0"}


STATES = ("available", "waiting", "installing", "removing", "installed", "failed")
UNDER_WAY = ("waiting", "installing", "removing")
REASONS = ("no_connection", "failed_check", "busy", "disk_full", "stopped", "refused", "not_found", "other")
WHY = ("busy", "off", "refused", "too_often", "bad_request")
stopping: list[int] = []            # not empty once systemd asked this to end


class Stop(Exception):
    """Why it ends: one of REASONS (or of WHY, before the work began), a remark for the system's log only, and the
    computer's own lines, which the console may show."""

    def __init__(self, cause: str, remark: str = "", said: str = "") -> None:
        super().__init__(cause)
        self.cause, self.remark, self.said = cause, remark, said


@dataclass(frozen=True)
class Place:
    """Every path. Only the tests give another root and owner; nothing in a request can."""
    root: str = "/"
    owner: int = 0

    def at(self, path: str) -> Path:
        """A path of the computer below root; a test has a root of its own."""
        return Path(self.root) / path.lstrip("/")

    @property
    def folder(self) -> Path:
        """The helper's own folder."""
        return self.at("/var/lib/tidewater-installer")

    @property
    def state(self) -> Path:
        """What is installed and what failed, as the console reads it."""
        return self.folder / "state.json"

    @property
    def archives(self) -> Path:
        """Where apt keeps the packages it fetched for the helper."""
        return self.at("/var/cache/tidewater-installer/archives")

    @property
    def dpkg_lock(self) -> Path:
        """The lock every program that installs packages takes."""
        return self.at("/var/lib/dpkg/lock-frontend")


# A terminal's own commands (colours, titles); a sign-in in front of an address's host; a value named like a secret.
TERMINAL = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[@-Z\\^_])")
SIGN_IN = re.compile(r"(://)[^/\s@]+@")
SECRET = re.compile(r"(?i)\b([a-z0-9_-]*(?:password|passwd|secret|token|credential|api[_-]?key|access[_-]?key|(?:setup|recovery)[ _-]?code)[a-z0-9_-]*\s*[:=]\s*)\S+")


def clean(text: str) -> str:
    """Plain text for the state and the log: no control characters, no secret, no address with a sign-in."""
    text = TERMINAL.sub("", text).replace("\r", "\n").replace("\t", " ")
    text = "".join(c for c in text if c == "\n" or c.isprintable())
    return SECRET.sub(r"\1***", SIGN_IN.sub(r"\1***@", text)).strip()


def say(text: str) -> None:
    """One line in the system's log (the service's standard output)."""
    print(" ".join(clean(text).split())[:1500], flush=True)


# ------------------------------------------------------------------ the request


def in_console(cgroup: str) -> bool:
    """Whether /proc/<pid>/cgroup names the console's own service (one version 2 line, exactly)."""
    return [x for x in cgroup.splitlines() if x.startswith("0::")] == ["0::" + CALLER_UNIT]


def check_caller(conn: socket.socket, uid_of: Callable[[str], int] | None = None, proc: str = "/proc") -> int:
    """The caller's process id, or Stop. The process is held by a pidfd while it is looked at, so its number can't be
    given to another process in between."""
    pid, uid, _ = struct.unpack("3i", conn.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
    try:
        wanted = uid_of(CALLER_USER) if uid_of else pwd.getpwnam(CALLER_USER).pw_uid
    except KeyError:
        raise Stop("refused", "there is no user " + CALLER_USER) from None
    if uid != wanted or uid == 0 or pid <= 0:
        raise Stop("refused", f"asked by user {uid}, process {pid}")
    try:
        try:
            held = conn.getsockopt(socket.SOL_SOCKET, SO_PEERPIDFD)
        except OSError:   # before Linux 6.5
            held = os.pidfd_open(pid)
        try:
            cgroup = Path(proc, str(pid), "cgroup").read_text()
            gone = select.select([held], [], [], 0)[0]
        finally:
            os.close(held)
    except OSError:
        raise Stop("refused", f"process {pid} is gone") from None
    if gone or not in_console(cgroup):
        raise Stop("refused", f"process {pid} is not the console's service")
    return pid


def once(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    """For json.loads: refuses an object that names a key twice, as two readers could each take another one."""
    if len({k for k, _ in pairs}) != len(pairs):
        raise ValueError("a name twice")
    return dict(pairs)


def read_request(conn: socket.socket, seconds: float = REQUEST_SECONDS) -> tuple[str, list[str]]:
    """(action, tools): one line, whole, with exactly the three fields. Anything else is refused."""
    end, got = time.monotonic() + seconds, b""
    try:
        while b"\n" not in got and len(got) <= REQUEST_MAX:
            conn.settimeout(max(0.01, end - time.monotonic()))
            more = conn.recv(REQUEST_MAX + 1 - len(got))
            if not more:
                break
            got += more
    except OSError:
        raise Stop("bad_request", "the request did not all arrive") from None
    line, newline, rest = got.partition(b"\n")
    if not newline or rest or len(got) > REQUEST_MAX:
        raise Stop("bad_request", "not one line of at most 400 bytes")
    try:
        doc = json.loads(line.decode("utf-8"), object_pairs_hook=once)
    except (ValueError, RecursionError):
        raise Stop("bad_request", "not JSON") from None
    if not isinstance(doc, dict) or set(doc) != {"v", "action", "tools"} or type(doc["v"]) is not int or doc["v"] != VERSION:
        raise Stop("bad_request", "not the three fields of version 1")
    action, tools = doc["action"], doc["tools"]
    if not isinstance(action, str) or action not in ACTIONS or not isinstance(tools, list):
        raise Stop("bad_request", "an action or a list that is not known")
    if not all(isinstance(t, str) and t in TOOLS for t in tools) or len(set(tools)) != len(tools):
        raise Stop("bad_request", "a name that is not in the list, or one twice")
    if bool(tools) == (action == "check"):
        raise Stop("bad_request", "a look names no tool, anything else at least one")
    return action, tools


def answer(conn: socket.socket, why: str = "") -> None:
    """Tell the caller yes, or no and why. A caller that has gone changes nothing."""
    doc: dict[str, Any] = {"v": VERSION, "ok": False, "why": why} if why else {"v": VERSION, "ok": True}
    try:
        conn.settimeout(REQUEST_SECONDS)
        conn.sendall(json.dumps(doc, separators=(",", ":")).encode() + b"\n")
        conn.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass   # the caller has gone: the work does not depend on it


# ------------------------------------------------------------------ files


def root_only(path: Path, place: Place) -> None:
    """Stop unless the file (or folder), every link on the way to it, what each of them leads to, and every folder above belong
    to root and nobody else can write there."""
    todo, seen = [Path(os.path.abspath(path)), Path(os.path.realpath(path))], set()
    while todo:
        p = todo.pop()
        if p in seen or (place.root != "/" and not p.is_relative_to(place.root)):   # the second: a test's stand-in root
            continue
        seen.add(p)
        st = os.lstat(p)
        link = stat.S_ISLNK(st.st_mode)
        if st.st_uid != place.owner or (not link and st.st_mode & 0o022):
            raise Stop("refused", f"{p} can be changed by others than root")
        if link:   # a link may lead to another link, in a folder of somebody else's
            todo.append(Path(os.path.normpath(os.path.join(os.path.realpath(p.parent), os.readlink(p)))))
        todo.append(p.parent)


def check_config(place: Place) -> None:
    """Everything apt and dpkg read as settings is root's alone, also in a folder that a link leads to."""
    todo = [top for top in (place.at("/etc/apt"), place.at("/etc/dpkg")) if top.is_dir()]
    seen = set()
    while todo:
        folder = todo.pop()
        root_only(folder, place)
        real = os.path.realpath(folder)
        if real in seen:   # links that lead round
            continue
        seen.add(real)
        for p in folder.iterdir():
            if p.is_dir():
                todo.append(p)
            elif p.exists():   # a link that leads nowhere is not read
                root_only(p, place)


def address(text: Any) -> str:
    """One plain http or https address without its last slash, or ""."""
    if not isinstance(text, str) or "/.." in text or \
            not re.fullmatch(r"https?://[A-Za-z0-9.-]{1,253}(?::[0-9]{1,5})?(?:/[A-Za-z0-9._~-]+)*/?", text):
        return ""
    try:
        return text.rstrip("/") if urlsplit(text).port != 0 else ""
    except ValueError:
        return ""


@dataclass(frozen=True)
class Source:
    """Where Tidewater's packages come from: the address, and the sources file apt reads it from."""
    base: str
    file: Path


def check_sources(place: Place, name: str, keyring: str, suites: Iterable[str], wanted: str) -> None:
    """A sources file, every line of it: nothing in it may switch the signature check off ("Trusted: yes"), name another
    key or address, or add a source."""
    path = place.at(name)
    if not path.exists():
        raise Stop("not_found", f"there is no {path}")
    root_only(path, place)
    seen: dict[str, str] = {}
    text = path.read_text(encoding="utf-8", errors="replace")
    if len(text) > 4096:  # apt reads all of it, so a longer one is refused and not read in part
        raise Stop("refused", f"{path} is not written as the install guide writes it")
    for line in text.splitlines():
        key, colon, value = line.partition(": ")
        if not colon or key in seen or line != line.strip():
            raise Stop("refused", f"{path} is not written as the install guide writes it")
        seen[key] = value.strip()
    if not set(seen.pop("Architectures", "amd64").split()) <= {"amd64", "arm64"} or \
            set(seen) != {"Types", "URIs", "Suites", "Components", "Signed-By"} or seen["Types"] != "deb" or \
            seen["Components"] != "main" or seen["Signed-By"] != keyring or seen["Suites"] not in suites:
        raise Stop("refused", f"{path} is not written as the install guide writes it")
    if address(seen["URIs"]) != wanted:
        raise Stop("refused", f"{path} names another repository")
    if not place.at(keyring).is_file():
        raise Stop("failed_check", "the repository's key is not here")
    root_only(place.at(keyring), place)


def repository(place: Place) -> Source:
    """Tidewater's own repository, and no other."""
    check_sources(place, SOURCES, KEYRING, SUITES, REPOSITORY)
    return Source(REPOSITORY, place.at(SOURCES))


def write_json(path: Path, doc: dict[str, Any], mode: int = 0o600, group: int = -1) -> None:
    """In one step: a reader sees the old file or the new one, never half of it."""
    tmp = path.with_name(f".{path.name}.new")
    try:
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600), "w") as f:
            if group >= 0:
                os.fchown(f.fileno(), -1, group)
            os.fchmod(f.fileno(), mode)
            json.dump(doc, f)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except OSError as e:   # a full disk: the work and the log say the rest
        say(f"could not write {path}: {e.strerror}")


def read_json(path: Path) -> dict[str, Any]:
    """The JSON object in a file; {} when there is none to read."""
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}
    return doc if isinstance(doc, dict) else {}


def lock(path: Path, wait: bool) -> int:
    """The lock, held until its number is closed. BlockingIOError when another process has it and wait is false."""
    fd = os.open(path, os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | (0 if wait else fcntl.LOCK_NB))
    except OSError:
        os.close(fd)
        raise
    return fd


# ------------------------------------------------------------------ the state


def entry(state: str = "available", reason: str | None = None, detail: str = "", version: str = "") -> dict[str, Any]:
    """One tool's line in the state file; of a long detail the end is kept."""
    text = clean(detail)
    if len(text) > DETAIL_MAX:   # the end says why; from the start of a line where there is one
        text = text[-DETAIL_MAX:].partition("\n")[2] or text[-DETAIL_MAX:]
    return {"state": state, "reason": reason, "detail": text.strip(), "version": version}


class State:
    """/var/lib/tidewater-installer/state.json: root writes it, the console's group reads it. Each change reads the file
    again under a lock of its own, as the switch (--on, --off) may write while a run is under way."""

    def __init__(self, place: Place, clock: Callable[[], float] = time.time) -> None:
        self.place, self.clock = place, clock

    def read(self) -> dict[str, Any]:
        """The state as it is on disk; a tool whose line can't be read counts as available."""
        doc = read_json(self.place.state)
        tools = doc.get("tools") if isinstance(doc.get("tools"), dict) else {}
        kept = {t: tools[t] if isinstance(tools.get(t), dict) and set(tools[t]) == set(entry()) and
                tools[t]["state"] in STATES else entry() for t in TOOLS}
        return {"v": VERSION, "on": doc.get("on") is True, "running": doc.get("running") is True, "changed": "", "tools": kept}

    @contextmanager
    def change(self) -> Iterator[dict[str, Any]]:
        """The state to change inside a with block: locked, then written in one step for the console's group to read."""
        self.place.folder.mkdir(parents=True, exist_ok=True)
        held = lock(self.place.folder / "state.lock", wait=True)
        try:
            doc = self.read()
            yield doc
            doc["changed"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(self.clock()))
            try:
                group = grp.getgrnam(CALLER_USER).gr_gid if self.place.owner == 0 else -1
            except KeyError:   # no console here: nobody but root reads it
                group = -1
            write_json(self.place.state, doc, 0o640, group)
        finally:
            os.close(held)

    def put(self, tool: str, *what: Any, **more: Any) -> None:
        """Set one tool's line; the arguments are entry()'s."""
        with self.change() as doc:
            doc["tools"][tool] = entry(*what, **more)

    @property
    def on(self) -> bool:
        """Whether installing from the console is switched on."""
        return self.read()["on"]


def count(place: Place, name: str, limits: tuple[tuple[int, int], ...], now: float) -> None:
    """At most so many in each stretch of time, or Stop."""
    path = place.folder / f"{name}.json"
    kept = read_json(path).get("at")
    at = [t for t in kept if isinstance(t, (int, float)) and now - limits[-1][0] < t <= now] if isinstance(kept, list) else []
    if any(sum(now - t < seconds for t in at) >= most for seconds, most in limits):
        raise Stop("too_often", "the limit on how often")
    write_json(path, {"at": [*at, now]})


# ------------------------------------------------------------------ apt


Run = Callable[[list[str], float], "tuple[int, str]"]


def run(args: list[str], seconds: float) -> tuple[int, str]:
    """One program, by its fixed path and with an argument list, never a shell: (exit code, all it said). One that
    changes packages is never cut short when systemd asks this to end; any other is."""
    changes = args[0] == DPKG or "--no-download" in args
    end = time.monotonic() + seconds
    with tempfile.TemporaryFile() as out:
        p = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=out, stderr=subprocess.STDOUT, env=ENV, cwd="/")
        while True:
            try:
                code = p.wait(1)
                break
            except subprocess.TimeoutExpired:
                if time.monotonic() < end and (changes or not stopping):
                    continue
            p.send_signal(signal.SIGTERM)   # apt lets dpkg finish the package it is at
            try:
                p.wait(60)
            except subprocess.TimeoutExpired:
                p.kill()
                p.wait()
            code = 124
            break
        out.seek(0)
        return code, out.read(4_000_000).decode(errors="replace")


# In this order: the first that fits is the cause. A disk that is full or a lock also makes later lines fail.
SIGNS = (("disk_full", r"No space left on device|enough free space"),
         ("busy", r"Could not get lock|Unable to acquire the dpkg frontend lock|locked by another process|Unable to lock"),
         ("no_connection", r"Could not resolve|Temporary failure resolving|Could not connect|Unable to connect|Connection timed out|"
                           r"connection timed out|Network is unreachable|Connection refused|Connection failed|No route to host|"
                           r"Could not wait for server|Connection reset"),
         ("failed_check", r"not signed|NO_PUBKEY|BADSIG|EXPKEYSIG|signatures? (?:were|was|couldn't|could not)|signature verification|"
                          r"verify signature|Missing key|Hash Sum mismatch|unexpected size|does not have a Release file|"
                          r"no longer has a Release file|Release file .*(?:expired|not valid)|cannot be authenticated|"
                          r"unauthenticated|Clearsigned file isn't valid"),
         ("not_found", r"Unable to locate package|no installation candidate|404 +Not Found|was not found"))


def cause_of(text: str, otherwise: str = "other") -> str:
    """The short name of what went wrong, from the words of apt or dpkg."""
    return next((name for name, words in SIGNS if re.search(words, text)), otherwise)


APTS_OWN = re.compile(r"(?:E|W|dpkg|Err):| [a-z0-9][a-z0-9+.:-]+ : (?:Pre-?)?Depends: ")


def last_lines(text: str) -> str:
    """apt's and dpkg's own last remarks. Never what a package's script printed: that may hold a setup code."""
    return "\n".join([x.strip() for x in text.splitlines() if APTS_OWN.match(x)][-8:])


def failed(text: str, otherwise: str = "other") -> Stop:
    """The Stop for a command that failed, with the last lines it said."""
    said = last_lines(text)
    return Stop(cause_of(text, otherwise), said.replace("\n", " | "), said)


@dataclass
class Plan:
    """What apt would do: name -> (version now or "", version after, where from as apt says it), and what would go."""
    puts: dict[str, tuple[str, str, str]] = field(default_factory=dict)
    goes: list[str] = field(default_factory=list)


def parse_plan(text: str) -> Plan:
    """apt-get --simulate's Inst and Remv lines. One that can't be read stops everything."""
    plan = Plan()
    for line in text.splitlines():
        if not re.match(r"(?:Inst|Remv|Purg)\b", line):
            continue
        m = re.fullmatch(r"Inst ([a-z0-9][a-z0-9+.-]+)(?::[a-z0-9-]+)? (?:\[([^\]\s]+)\] )?\((\S+) (.*?)\s*\[[a-z0-9-]+\]\)(?: \[.*\])*\s*", line)
        gone = re.fullmatch(r"(?:Remv|Purg) ([a-z0-9][a-z0-9+.-]+)(?::[a-z0-9-]+)? .*", line)
        if m and m[1] not in plan.puts:
            plan.puts[m[1]] = (m[2] or "", m[3], m[4])
        elif gone:
            plan.goes.append(gone[1])
        else:
            raise Stop("refused", f"apt's plan has a line that can't be read: {line[:200]}")
    return plan


def parse_uris(text: str) -> dict[str, tuple[str, str]]:
    """apt-get --print-uris: file name -> (address, checksum as "SHA256:...")."""
    out = {}
    for line in text.splitlines():
        if not line.startswith("'"):
            continue
        m = re.fullmatch(r"'([^'\s]+)' ([A-Za-z0-9.+~%_-]+\.deb) [0-9]+ ((?:SHA256|SHA512):[0-9a-f]{64,128})\s*", line)
        if not m or m[2] in out:
            raise Stop("refused", f"apt's list of files has a line that can't be read: {line[:200]}")
        out[m[2]] = (m[1], m[3])
    return out


def check_plan(package: str, plan: Plan, uris: dict[str, tuple[str, str]], base: str,
               older: Callable[[str, str], bool]) -> dict[str, tuple[str, str, str]]:
    """THE RULES. File name -> (package, version, checksum) of what may be installed, or Stop("refused")."""
    if plan.goes:
        raise Stop("refused", "it would remove " + ", ".join(plan.goes[:10]))
    if package not in plan.puts:
        raise Stop("refused", "the plan is for something else")
    if len(plan.puts) > MAX_NEW or len(uris) != len(plan.puts):
        raise Stop("refused", f"{len(plan.puts)} packages would change, {len(uris)} would be downloaded")
    files = {}
    for name, (now, after, origin) in plan.puts.items():
        start = f"{name}_{quote(after, safe='+~.-')}_"
        found = [f for f in uris if f.startswith(start) and re.fullmatch(r"[a-z0-9-]+\.deb", f[len(start):])]
        if len(found) != 1:
            raise Stop("refused", f"no single file for {name} {after}")
        url, checksum = uris[found[0]]
        from_us = url.startswith(base + "/") and "/.." not in url
        if OURS.fullmatch(name):
            if not from_us:
                raise Stop("refused", f"{name} would come from another source")
            if now and older(after, now):
                raise Stop("refused", f"{name} {after} is older than {now}")
        elif from_us:
            raise Stop("refused", f"Tidewater's repository offers {name}, which is not Tidewater's")
        elif now:
            raise Stop("refused", f"it would change {name}, which is installed already")
        elif origin.split(":")[0] not in COMPUTERS_OWN:
            raise Stop("refused", f"{name} would come from {origin}")
        files[found[0]] = (name, after, checksum)
    return files


class Work:
    """One tool's install or removal: a transaction of its own."""

    def __init__(self, place: Place, action: str, tool: str, run: Run = run,
                 sleep: Callable[[float], None] = time.sleep) -> None:
        self.place, self.action, self.run, self.sleep = place, action, run, sleep
        self.package = TOOLS[tool]
        self.names: list[str] = [self.package]   # what this run may leave half done
        self.aim = ""                            # the version it is about to put there
        self.seen = ""                           # apt's own lines on what it would do
        self.changing = False

    # -------------------------------------------------- small questions

    def apt(self, *args: str, more: Iterable[tuple[str, str]] = ()) -> list[str]:
        """An apt-get command with the helper's strict options."""
        options = [*STRICT.items(), ("Dir::Cache::archives", str(self.place.archives)), *more]
        return [APT, *(x for k, v in options for x in ("-o", f"{k}={v}")), *args]

    def statuses(self) -> dict[str, tuple[str, str]]:
        """Every package dpkg knows: (status, version)."""
        code, text = self.run([QUERY, "-W", "-f", "${Package} ${db:Status-Status} ${db:Status-Eflag} ${Version}\n"],
                              LOOK_SECONDS)
        out: dict[str, tuple[str, str]] = {}
        for line in text.splitlines():
            part = line.split(" ")
            if len(part) == 4 and (part[0] not in out or part[1] == "installed"):
                out[part[0]] = (part[1] if part[2] == "ok" else "half-installed", part[3])
        if code or not out:
            raise Stop("other", "dpkg did not answer", last_lines(text))
        return out

    def older(self, a: str, b: str) -> bool:
        """a is older than b, and also when dpkg can't say."""
        return self.run([DPKG, "--compare-versions", a, "ge", b], LOOK_SECONDS)[0] != 0

    @staticmethod
    def half(statuses: dict[str, tuple[str, str]]) -> list[str]:
        """The packages that dpkg left half-way."""
        return [n for n, (s, _) in statuses.items() if s in ("half-installed", "half-configured", "unpacked")]

    def wait_for_apt(self) -> None:
        """Until no other program holds apt; it is looked at, not kept."""
        until = time.monotonic() + APT_WAIT
        while True:
            try:
                fd = os.open(self.place.dpkg_lock, os.O_RDWR | os.O_CREAT | os.O_CLOEXEC, 0o640)
                try:
                    fcntl.lockf(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    return
                finally:
                    os.close(fd)
            except OSError as e:
                if e.errno not in (errno.EACCES, errno.EAGAIN):
                    raise
            if time.monotonic() >= until or stopping:
                raise Stop("busy", "another program holds apt")
            self.sleep(3)

    def patient(self, args: list[str], seconds: float) -> tuple[int, str]:
        """A program, run again while another one holds apt."""
        until = time.monotonic() + APT_WAIT
        while True:
            code, text = self.run(args, seconds)
            if not code or cause_of(text) != "busy" or time.monotonic() >= until or stopping:
                return code, text
            self.sleep(3)

    # -------------------------------------------------- the two actions

    def go(self) -> str:
        """Do it; the version that is there afterwards ("" when none)."""
        check_config(self.place)
        source = repository(self.place) if self.action == "install" else None
        self.wait_for_apt()
        here = self.statuses()
        if self.half(here):
            here = self.finish_earlier(here)
        status, version = here.get(self.package, ("not-installed", ""))
        if source is None:
            if status == "installed":
                self.remove(here)
            return ""
        return version if status == "installed" else self.put(source)

    def finish_earlier(self, here: dict[str, tuple[str, str]]) -> dict[str, tuple[str, str]]:
        """Something was left half done before this run. Ours is tidied; anybody else's is not ours to touch."""
        half = self.half(here)
        if all(OURS.fullmatch(n) for n in half):
            self.tidy(half)
            here = self.statuses()
            half = self.half(here)
        if half:
            raise Stop("other", "half installed before: " + ", ".join(half[:10]), self.audit())
        return here

    def refresh_ours(self, source: Source) -> None:
        """Read Tidewater's own package list anew, and no other; any fault is a Stop."""
        code, text = self.patient(self.apt("update", more=(
            ("Dir::Etc::sourcelist", str(source.file)), ("Dir::Etc::sourceparts", "-"), ("APT::Get::List-Cleanup", "false"),
            ("APT::Update::Error-Mode", "any"), ("Acquire::https::Verify-Peer", "true"),
            ("Acquire::https::Verify-Host", "true"))), REFRESH_SECONDS)
        if code:
            raise failed(text)

    def read_plan(self, text: str) -> Plan:
        """What apt says it would do; its lines are kept in seen."""
        self.seen = "\n".join(x for x in text.splitlines() if x.startswith(("Inst ", "Remv ", "Purg ")))
        return parse_plan(text)

    def look(self) -> Plan:
        """What apt would do now. Changes nothing."""
        code, text = self.run(self.apt("--simulate", "--no-remove", "install", self.package), LOOK_SECONDS)
        # --no-remove makes apt fail over a removal: that is a refusal, not a fault.
        if code:
            plan = Plan() if "Remv" not in text else self.read_plan(text)
            if plan.goes or "Packages need to be removed" in text:
                raise Stop("refused", "it would remove " + (", ".join(plan.goes[:10]) or "packages"), last_lines(text))
            raise failed(text, "refused")
        return self.read_plan(text)

    def put(self, source: Source) -> str:
        """Install it: the version put there."""
        self.refresh_ours(source)
        try:
            plan = self.look()
            whole = all(OURS.fullmatch(n) for n in plan.puts)
        except Stop as e:
            if e.cause != "refused":
                raise
            whole = False
        if not whole:   # it needs something of the computer's own: those lists may be old or missing
            code, text = self.patient(self.apt("update"), REFRESH_SECONDS)
            if code:
                say("the computer's own lists were not all refreshed: " + last_lines(text))
            plan = self.look()
        if not plan.puts and not plan.goes:
            raise Stop("not_found", "apt has nothing to install")
        shutil.rmtree(self.place.archives, ignore_errors=True)
        self.place.archives.mkdir(parents=True, mode=0o755)
        try:
            code, text = self.run(self.apt("-qq", "--print-uris", "--no-remove", "install", self.package,
                                          more=(("Acquire::ForceHash", "SHA256"),)), LOOK_SECONDS)   # without it: MD5 alone
            if code:
                raise failed(text, "refused")
            files = check_plan(self.package, plan, parse_uris(text), source.base, self.older)
            say("plan: " + ", ".join(f"{n} {was or 'new'} -> {after}" for n, (was, after, _) in plan.puts.items()))
            self.names, self.aim = list(plan.puts), plan.puts[self.package][1]
            exact = f"{self.package}={self.aim}"
            code, text = self.patient(self.apt("-y", "--download-only", "--no-remove", "install", exact), GET_SECONDS)
            if code:
                raise failed(text)
            self.check_files(files)
            if self.look() != plan:
                raise Stop("other", "apt's plan changed meanwhile")
            if stopping:
                raise Stop("stopped", "asked to end before anything was changed")
            self.changing = True
            code, text = self.run(self.apt("-y", "--no-download", "--no-remove", "install", exact, more=(
                ("DPkg::Lock::Timeout", "120"), ("Dpkg::Options::", "--force-confdef"), ("Dpkg::Options::", "--force-confold"))),
                CHANGE_SECONDS)
            if code:
                raise failed(text, "stopped")
            if self.statuses().get(self.package) != ("installed", self.aim):
                raise Stop("stopped", "apt ended well but the package is not there", last_lines(text))
            self.changing = False
            return self.aim
        finally:
            shutil.rmtree(self.place.archives, ignore_errors=True)

    def check_files(self, files: dict[str, tuple[str, str, str]]) -> None:
        """Exactly the files of the plan are in the folder, each with the signed list's checksum and the right name inside."""
        there = {p.name for p in self.place.archives.glob("*.deb")}
        if there != set(files):
            raise Stop("other", "the downloaded files are not the plan's")
        for name, (package, version, checksum) in files.items():
            kind, _, wanted = checksum.partition(":")
            path = self.place.archives / name
            with path.open("rb") as f:
                if hashlib.file_digest(f, kind.lower()).hexdigest() != wanted:
                    raise Stop("failed_check", f"{name} has another checksum")
            code, text = self.run([DEB, "--show", "--showformat=${Package} ${Version}", str(path)], LOOK_SECONDS)
            if code or text.strip() != f"{package} {version}":
                raise Stop("failed_check", f"{name} holds something else")

    def remove(self, here: dict[str, tuple[str, str]]) -> None:
        """The tool's package and nothing else, except the set's own package when the tool came with it. Settings and data
        stay, as with apt remove."""
        code, text = self.run(self.apt("--simulate", "remove", self.package), LOOK_SECONDS)
        if code:
            raise failed(text, "refused")
        plan = self.read_plan(text)
        with_set = SET in plan.goes
        goes = [SET, self.package] if with_set else [self.package]
        if plan.puts or sorted(plan.goes) != sorted(goes):
            raise Stop("refused", "others would change too: " + ", ".join([*plan.goes, *plan.puts][:10]))
        if with_set:
            self.keep([n for n, (s, _) in here.items() if s == "installed" and OURS.fullmatch(n) and n not in goes])
            self.names = goes
        self.changing = True
        # dpkg itself: it removes these packages alone, whatever changed since the look, and none that another one needs.
        code, text = self.patient([DPKG, "--remove", *goes], CHANGE_SECONDS)
        if code:
            raise failed(text, "stopped")
        self.changing = False

    def keep(self, names: list[str]) -> None:
        """Say to apt that they are wanted. They came in for the set's sake, so without it apt would call them no longer needed, and the
        next "apt autoremove" would take the console and every other tool away."""
        if not names:
            return
        code, text = self.patient([MARK, "manual", *names], LOOK_SECONDS)
        if code:
            raise failed(text)
        say("the whole set's package goes too; marked as wanted: " + ", ".join(names))

    # -------------------------------------------------- after a half install

    def tidy(self, names: Iterable[str]) -> list[str]:
        """Finish what dpkg left half done among these packages; a tool that can't be finished is taken off again. What
        is still half done afterwards."""
        names = list(names)
        here = self.statuses()
        ready = [n for n in self.half(here) if n in names and here[n][0] != "half-installed"]
        if ready:
            self.patient([DPKG, "--force-confdef", "--force-confold", "--configure", *ready], CHANGE_SECONDS)
        for n in [n for n in self.half(self.statuses()) if n in names and n in TOOLS.values()]:
            self.patient([DPKG, "--force-remove-reinstreq", "--remove", n], CHANGE_SECONDS)
        return [n for n in self.half(self.statuses()) if n in names]

    def audit(self) -> str:
        """dpkg's own words on what is half done."""
        return self.run([DPKG, "--audit"], LOOK_SECONDS)[1][:DETAIL_MAX]

    def finish(self) -> dict[str, Any]:
        """Run it to its end, whatever happens; the end as the state keeps it."""
        try:
            version = self.go()
            return entry("installed", version=version) if version else entry()
        except Stop as e:
            cause, remark, said = e.cause, e.remark, e.said or (self.seen if e.cause == "refused" else "")
        except OSError as e:
            cause, remark, said = ("disk_full" if e.errno in (errno.ENOSPC, errno.EDQUOT) else "other"), \
                f"{e.__class__.__name__} {e.strerror}", ""
        except Exception as e:   # noqa: BLE001 - its kind only
            cause, remark, said = "other", e.__class__.__name__, ""
        if stopping and not self.changing:
            cause = "stopped"
        if self.changing:
            try:
                left = self.tidy(self.names)
                state, version = self.statuses().get(self.package, ("", ""))
                if self.action == "install" and state == "installed" and version == self.aim and not left:
                    say("finished while tidying")
                    return entry("installed", version=version)
                if left:
                    remark, said = f"{remark}; still half done: {', '.join(left)}", f"{said}\n{self.audit()}"
            except (Stop, OSError) as e:
                say(f"tidying did not end well: {getattr(e, 'remark', '') or e.__class__.__name__}")
        say(f"why: {cause}: {remark}")
        return entry("failed", cause if cause in REASONS else "other", said)


# ------------------------------------------------------------------ one request


def look_again(place: Place, state: State, run: Run) -> None:
    """What dpkg says now of each tool that no run is busy with. A failure stays until the tool is there or is tried
    again."""
    try:
        here = Work(place, "check", next(iter(TOOLS)), run).statuses()
    except Stop as e:
        say(f"no look: {e.remark}")
        return
    with state.change() as doc:
        for tool, package in TOOLS.items():
            status, version = here.get(package, ("", ""))
            if status == "installed":
                doc["tools"][tool] = entry("installed", version=version)
            elif doc["tools"][tool]["state"] != "failed":
                doc["tools"][tool] = entry()


def close_open(place: Place, state: State, run: Run, tidy: bool) -> None:
    """A run with no end whose helper is gone (the caller holds the run's lock): the computer stopped, or the helper was
    killed. What it left half done is tidied when asked, and each of its tools gets its end."""
    doc = state.read()
    was = {t: e["state"] for t, e in doc["tools"].items() if e["state"] in UNDER_WAY}
    if not doc["running"] and not was:
        return
    work, here, said = Work(place, "check", next(iter(TOOLS)), run), {}, ""
    try:
        here = work.statuses()
        ours = [n for n in work.half(here) if OURS.fullmatch(n)]
        if ours:
            said = work.audit()
            if tidy:
                left = work.tidy(ours)
                here, said = work.statuses(), work.audit() if left else ""
    except (Stop, OSError) as e:
        say(f"tidying did not end well: {getattr(e, 'remark', '') or e.__class__.__name__}")
    with state.change() as doc:
        doc["running"] = False
        for tool, stood in was.items():
            status, version = here.get(TOOLS[tool], ("", ""))
            if status == "installed" and stood != "removing":
                doc["tools"][tool] = entry("installed", version=version)
            elif status in ("", "not-installed", "config-files") and stood == "removing" and here:
                doc["tools"][tool] = entry()
            else:
                doc["tools"][tool] = entry("failed", "stopped", said if stood != "waiting" else "")
    say("a run was stopped half way: " + ", ".join(was))


def serve(conn: socket.socket, place: Place = Place(), caller: Callable[[socket.socket], int] = check_caller,
          run: Run = run, clock: Callable[[], float] = time.time) -> int:
    """One connection, start to end."""
    held, state = None, State(place, clock)
    try:
        try:
            pid = caller(conn)
            action, tools = read_request(conn)
            if not state.on:
                raise Stop("off", "it is switched off")
            place.folder.mkdir(parents=True, exist_ok=True)
            try:
                held = lock(place.folder / "run.lock", wait=False)
            except BlockingIOError:
                if action != "check":
                    raise Stop("busy", "one at a time") from None
            if action == "check":
                count(place, "checks", CHECKS, clock())
                if held is not None:   # else a run is under way, and it keeps the state itself
                    close_open(place, state, run, tidy=False)
                    look_again(place, state, run)
                say(f"check, asked by the console, process {pid}: done")
                answer(conn)
                return 0
            count(place, "starts", STARTS, clock())
            close_open(place, state, run, tidy=False)   # the tidying itself is part of the work below
        except Stop as e:
            say(f"not done: {e.cause}: {e.remark}")
            answer(conn, e.cause if e.cause in WHY else "refused")
            return 0
        what = f"{action} {', '.join(tools)}"
        say(f"{what}, asked by the console, process {pid}")
        with state.change() as doc:
            doc["running"] = True
            for tool in tools:
                doc["tools"][tool] = entry("waiting", version=doc["tools"][tool]["version"])
        answer(conn)
        ends = {}
        for tool in tools:
            if stopping or not state.on:   # switched off meanwhile, or the computer goes down
                ends[tool] = entry("failed", "stopped")
            else:
                state.put(tool, "installing" if action == "install" else "removing")
                ends[tool] = Work(place, action, tool, run).finish()
            state.put(tool, **ends[tool])
            say(f"{action} {tool} ended: {ends[tool]['reason'] or 'done'}")
        with state.change() as doc:
            doc["running"] = False
        say(f"{what}: ended, {sum(e['state'] != 'failed' for e in ends.values())} of {len(ends)} done")
        return 0
    finally:
        if held is not None:
            os.close(held)


def recover(place: Place, run: Run, tidy: bool) -> None:
    """Close a run that nobody is busy with any more."""
    place.folder.mkdir(parents=True, exist_ok=True)
    try:
        held = lock(place.folder / "run.lock", wait=False)
    except BlockingIOError:
        return   # it is under way
    try:
        close_open(place, State(place), run, tidy)
    finally:
        os.close(held)


def switch(on: bool, place: Place = Place(), run: Run = run) -> int:
    """systemd runs this when the socket starts and when it stops, so the state says which."""
    state = State(place)
    if on:
        recover(place, run, tidy=False)
        if not state.read()["running"]:
            look_again(place, state, run)
    with state.change() as doc:
        doc["on"] = on
    say("ready for the console" if on else "off")
    return 0


def main(argv: list[str]) -> int:
    os.umask(0o022)
    if os.geteuid() != 0:
        print("Only systemd starts this, as root (docs/install-helper.md).", file=sys.stderr)
        return 1
    if argv in (["--on"], ["--off"]):
        return switch(argv == ["--on"])
    if argv == ["--after"]:   # when the service ended, however it ended (ExecStopPost)
        recover(Place(), run, tidy=True)
        return 0
    if argv:
        return 2
    signal.signal(signal.SIGPIPE, signal.SIG_IGN)
    signal.signal(signal.SIGTERM, lambda number, _: stopping.append(number))
    return serve(socket.socket(fileno=os.dup(0)))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
