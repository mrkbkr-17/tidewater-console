"""The install helper (packaging/installer, docs/install-helper.md): a refusal for every rule, the contract's lines and state, and
what happens after a half install. A made-up apt answers; nothing is installed and nothing leaves this computer."""

from __future__ import annotations

import fcntl
import gzip
import hashlib
import importlib.util
import json
import os
import re
import socket
import struct
import subprocess
import sys
from importlib.metadata import distribution
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent.parent / "packaging/installer"


def load(name: str):
    spec = importlib.util.spec_from_file_location("installer_" + name, HERE / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module   # dataclasses look their module up
    spec.loader.exec_module(module)
    return module


H, P = load("helper"), load("into_deb")
SOURCES = f"Types: deb\nURIs: {H.REPOSITORY}\nSuites: stable\nComponents: main\nSigned-By: {H.KEYRING}\n"
LIB = ("libnew1", "", "1.2-3", "Debian:13.1/stable")


def test_what_an_install_shows_of_the_setup_code_is_never_kept():
    """The helper keeps apt's and dpkg's own remarks only: not the link, and not the line under it with the code to type."""
    from tidewater_console.firstrun import cli
    line = cli.BESIDE_LINK.format(address="https://192.0.2.10:21090", code="K7QM-4TXD")
    shown = "\n".join(["     1. OPEN THIS LINK", "        https://192.0.2.10:21090/start#K7QM-4TXD", f"    {line}", *(f"    {w}" for w in line.split())])
    assert H.last_lines(f"{shown}\nE: Sub-process /usr/bin/dpkg returned an error code (1)") == "E: Sub-process /usr/bin/dpkg returned an error code (1)"
    stop = H.failed(shown)
    assert "K7QM" not in f"{stop.cause}{stop.remark}{stop.said}"


class Apt:
    """The made-up apt, dpkg and repository. offers: package -> [(name, now, after, origin)] its installation would put there."""

    def __init__(self, place):
        self.place, self.calls, self.debs = place, [], {}
        self.here = {"libc6": ("installed", "ok", "2.41-1")}
        self.offers = {p: [(p, "", "1.0.0-1", "Tidewater:stable")] for p in H.TOOLS.values()}
        self.goes, self.fail, self.base, self.bad_file, self.hook = [], {}, H.REPOSITORY, False, None

    def plan(self, package):
        return [] if self.here.get(package, ("",))[0] == "installed" else self.offers.get(package, [])

    def file(self, name, version):
        return f"{name}_{version}_amd64.deb", f"{name} {version}".encode()

    def __call__(self, args, seconds):
        self.calls.append(args)
        kind = next((k for k in ("--simulate", "--print-uris", "--download-only", "--no-download", "update", "--show", "--configure",
                                 "--compare-versions", "--remove", "--audit", "-W") if k in args), None)
        if self.hook:
            self.hook(kind, args)
        if kind in self.fail:
            said = self.fail[kind]
            return said if isinstance(said, tuple) else (100, said)
        package = args[-1].partition("=")[0]
        if kind == "-W":
            return 0, "".join(f"{n} {s} {f} {v}\n" for n, (s, f, v) in self.here.items())
        if kind == "--simulate":
            if "remove" in args:
                return 0, "".join(f"Remv {n} [1.0.0-1]\n" for n in [package, *self.goes])
            if package not in self.offers:
                return 100, f"E: Unable to locate package {package}\n"
            return 0, "Reading package lists...\n" + "".join(f"Remv {n} [1]\n" for n in self.goes) + "".join(
                f"Inst {n} {f'[{now}] ' if now else ''}({after} {origin} [amd64])\n" for n, now, after, origin in self.plan(package))
        if kind == "--print-uris":
            out, kind = "", "sha256" if "Acquire::ForceHash=SHA256" in args else "md5"   # as the real one
            for n, _, after, origin in self.plan(package):
                name, data = self.file(n, after)
                base = self.base if origin.startswith("Tidewater") else "http://deb.debian.org/debian"
                out += f"'{base}/pool/{name}' {name} {len(data)} {'SHA256' if kind == 'sha256' else 'MD5Sum'}:{hashlib.new(kind, data).hexdigest()}\n"
            return 0, out
        if kind == "--download-only":
            for n, _, after, _ in self.plan(package):
                name, data = self.file(n, after)
                (self.place.archives / name).write_bytes(b"changed" if self.bad_file else data)
            return 0, ""
        if kind == "--show":
            return 0, Path(args[-1]).read_text()
        if kind == "--no-download":
            for n, _, after, _ in self.plan(package):
                self.here[n] = ("installed", "ok", after)
            return 0, ""
        if kind == "--compare-versions":
            return (0 if args[2] >= args[4] else 1), ""
        if kind == "--remove":
            for n in args[args.index("--remove") + 1:]:
                self.here[n] = ("config-files", "ok", "1.0.0-1")
        return 0, ""

    def did(self, word):
        return sum(word in c for c in self.calls)


@pytest.fixture
def place(tmp_path, monkeypatch):
    place = H.Place(str(tmp_path), os.getuid())
    for folder in ("etc/apt/sources.list.d", "etc/dpkg", "usr/share/keyrings", "var/lib/dpkg", "etc/tidewater-installer"):
        (tmp_path / folder).mkdir(parents=True)
    for folder in [tmp_path, *(p for p in tmp_path.rglob("*") if p.is_dir())]:
        folder.chmod(0o755)
    put(place, H.SOURCES, SOURCES)
    put(place, H.KEYRING, "made up")
    monkeypatch.setattr(H, "APT_WAIT", 0.0)
    H.stopping.clear()
    with H.State(place).change() as doc:
        doc["on"] = True
    yield place
    H.stopping.clear()


def put(place, name, text):
    path = place.at(name)
    path.write_bytes(text if isinstance(text, bytes) else text.encode())
    path.chmod(0o644)


@pytest.fixture
def apt(place):
    return Apt(place)


def line(action="install", tools=("s3",), **more):
    return json.dumps({"v": 1, "action": action, "tools": list(tools), **more}).encode() + b"\n"


def ask(place, apt, raw, caller=lambda conn: 7, clock=lambda: 1_800_000_000.0):
    ours, its = socket.socketpair()
    with ours, its:
        ours.sendall(raw)
        assert H.serve(its, place, caller, apt, clock) == 0
        ours.settimeout(2)
        said = ours.recv(1000)
    assert said.endswith(b"\n") and said.count(b"\n") == 1
    return json.loads(said)


def why(doc):
    assert set(doc) == {"v", "ok", "why"} and doc["ok"] is False and doc["why"] in H.WHY
    return doc["why"]


def state(place):
    doc = json.loads(place.state.read_text())
    assert set(doc) == {"v", "on", "running", "changed", "tools"} and set(doc["tools"]) == set(H.TOOLS)
    assert all(set(e) == {"state", "reason", "detail", "version"} and e["state"] in H.STATES and
               (e["reason"] in H.REASONS if e["state"] == "failed" else e["reason"] is None) for e in doc["tools"].values())
    return doc


def refused(place, apt, reason="refused"):
    """The tool failed for this reason, and nothing was changed."""
    assert ask(place, apt, line()) == {"v": 1, "ok": True}
    doc = state(place)
    assert (doc["running"], doc["tools"]["s3"]["state"], doc["tools"]["s3"]["reason"]) == (False, "failed", reason)
    assert not apt.did("--no-download") and not apt.did("--remove")
    return doc["tools"]["s3"]["detail"]


# ------------------------------------------------------------------ it works


def test_it_installs_what_it_looked_at_and_the_state_says_so(place, apt):
    apt.offers["tidewater-s3"].append(LIB)
    seen = []
    apt.hook = lambda kind, args: seen.append(state(place)["tools"]["s3"]["state"])
    assert ask(place, apt, line()) == {"v": 1, "ok": True}
    doc = state(place)
    assert doc["tools"]["s3"] == {"state": "installed", "reason": None, "detail": "", "version": "1.0.0-1"}
    assert doc["running"] is False and doc["on"] is True and set(seen) == {"installing"}
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", doc["changed"]) and place.state.stat().st_mode & 0o777 == 0o640
    last = next(c for c in apt.calls if "--no-download" in c)
    assert last[-1] == "tidewater-s3=1.0.0-1" and "APT::Get::AllowUnauthenticated=false" in last and "--no-remove" in last
    assert not place.archives.exists()


def test_one_that_fails_does_not_stop_the_next(place, apt):
    del apt.offers["tidewater-s3"]
    during = []
    apt.hook = lambda kind, args: during.append((state(place)["running"], state(place)["tools"]["ec2"]["state"]))
    assert ask(place, apt, line(tools=("s3", "ec2")))["ok"] is True
    tools = state(place)["tools"]
    assert (tools["s3"]["reason"], tools["ec2"]["state"]) == ("not_found", "installed")
    assert "Unable to locate package" in tools["s3"]["detail"] and (True, "waiting") in during


def test_it_removes_the_tool_alone_and_a_tool_that_is_there_is_left_as_it_is(place, apt):
    ask(place, apt, line())
    before = apt.did("--no-download")
    ask(place, apt, line())
    assert apt.did("--no-download") == before and state(place)["tools"]["s3"]["state"] == "installed"
    ask(place, apt, line("remove"))
    assert state(place)["tools"]["s3"]["state"] == "available"
    assert [H.DPKG, "--remove", "tidewater-s3"] in apt.calls and not any("purge" in c for c in apt.calls)


def whole_set(apt):
    """The set's package and every tool, as "apt install tidewater" leaves them."""
    for name in ("tidewater", "tidewater-console", *H.TOOLS.values()):
        apt.here[name] = ("installed", "ok", "1.0.0-1")
    apt.goes = ["tidewater"]


def test_a_tool_of_the_whole_set_goes_with_the_sets_package_and_the_others_are_marked_as_wanted_first(place, apt):
    whole_set(apt)
    ask(place, apt, line("remove", ("ec2",)))
    ask(place, apt, line("check", ()))
    tools = state(place)["tools"]
    assert (tools["ec2"]["state"], tools["s3"]["state"], tools["ledger"]["state"]) == ("available", "installed", "installed")
    others = ["tidewater-console", *(p for t, p in H.TOOLS.items() if t != "ec2")]
    mark, gone = [H.MARK, "manual", *others], [H.DPKG, "--remove", "tidewater", "tidewater-ec2"]
    assert apt.calls.index(mark) < apt.calls.index(gone) and apt.did("--remove") == 1
    assert all(apt.here[n][0] == "installed" for n in others)


def test_without_the_set_nothing_is_marked(place, apt):
    ask(place, apt, line())
    ask(place, apt, line("remove"))
    assert not any(c[0] == H.MARK for c in apt.calls)


@pytest.mark.parametrize("more", [["tidewater-s3"], ["tidewater-console"], ["nginx"]])
def test_the_whole_set_and_anything_more_is_refused(place, apt, more):
    whole_set(apt)
    apt.goes = ["tidewater", *more]
    ask(place, apt, line("remove", ("ec2",)))
    assert state(place)["tools"]["ec2"]["reason"] == "refused"
    assert not apt.did("--remove") and not any(c[0] == H.MARK for c in apt.calls)


def test_the_others_not_marked_as_wanted_stops_the_removal(place, apt):
    whole_set(apt)
    apt.hook = lambda kind, args: apt.fail.update({None: (100, "E: made up")} if args[0] == H.MARK else {})
    ask(place, apt, line("remove", ("ec2",)))
    assert state(place)["tools"]["ec2"]["reason"] == "other" and not apt.did("--remove")


def test_a_look_reads_what_is_there(place, apt):
    apt.here["tidewater-ec2"] = ("installed", "ok", "0.9-1")
    assert ask(place, apt, line("check", ())) == {"v": 1, "ok": True}
    assert state(place)["tools"]["ec2"] == H.entry("installed", version="0.9-1") and apt.did("--simulate") == 0


# ------------------------------------------------------------------ rule 1: who and what


@pytest.mark.parametrize("raw", [
    b"", b"{}\n", b"[]\n", b"install s3\n", b"[" * 399 + b"\n", line()[:-1], line() + b"x", line(tools=()), line("check"),
    line(tools=("catalog",)), line(tools=("console",)), line(tools=("tidewater-s3",)), line(tools=("s3", "s3")), line(tools=("s3=0.1",)),
    line(tools=([],)), line("update"), line("purge"), line(None), line(version="1.0"), line(options=["--force"]), line(v=2),
    line(v=True), line(v=1.0), b'{"v":1,"action":"install","tools":"s3"}\n', b'{"v":1,"action":"install","tools":["ec2"],"tools":["s3"]}\n',
    b'{"v":1,"action":"install"}\n', b" " * 400 + line(), line()[:-1] + b" " * 400 + b"\n", b"\xff\xfe\n"])
def test_anything_but_the_contracts_line_is_refused(place, apt, raw, monkeypatch):
    monkeypatch.setattr(H, "REQUEST_SECONDS", 0.1)
    assert why(ask(place, apt, raw)) == "bad_request" and apt.calls == []


def test_only_the_consoles_own_service_may_ask(place, apt, tmp_path):
    me = os.getuid()
    ours, its = socket.socketpair()
    with ours, its:
        pid = os.getpid()
        (tmp_path / f"proc/{pid}").mkdir(parents=True)
        cgroup = tmp_path / f"proc/{pid}/cgroup"
        look = lambda uid: H.check_caller(its, lambda name: uid, str(tmp_path / "proc"))  # noqa: E731
        cgroup.write_text("0::" + H.CALLER_UNIT + "\n")
        if me != 0:
            assert look(me) == pid
        for text in ("0::/system.slice/tidewater-s3.service\n", "0::/user.slice\n", "0::" + H.CALLER_UNIT + "x\n", "",
                     "0::" + H.CALLER_UNIT + "/more\n"):   # a tool runs as the same user, in a service of its own
            cgroup.write_text(text)
            with pytest.raises(H.Stop) as e:
                look(me)
            assert e.value.cause == "refused"
        cgroup.write_text("0::" + H.CALLER_UNIT + "\n")
        with pytest.raises(H.Stop):
            look(me + 1)


def test_the_real_check_refuses_this_test(place, apt):
    assert why(ask(place, apt, line(), caller=H.check_caller)) == "refused" and apt.calls == []


# ------------------------------------------------------------------ rule 2: only Tidewater's signed packages


def test_another_source_is_refused(place, apt):
    apt.base = "https://packages.example.com"
    assert "tidewater-s3" in refused(place, apt)


def test_an_older_version_is_refused(place, apt):
    apt.here["tidewater-console"] = ("installed", "ok", "3.0-1")
    apt.offers["tidewater-s3"].append(("tidewater-console", "3.0-1", "2.0-1", "Tidewater:stable"))
    refused(place, apt)


def test_a_newer_console_that_the_tool_needs_is_not(place, apt):
    apt.here["tidewater-console"] = ("installed", "ok", "3.0-1")
    apt.offers["tidewater-s3"].append(("tidewater-console", "3.0-1", "3.1-1", "Tidewater:stable"))
    ask(place, apt, line())
    assert state(place)["tools"]["s3"]["state"] == "installed"


@pytest.mark.parametrize("extra", [
    ("libc6", "2.41-1", "2.42-1", "Debian:13.1/stable"), ("libnew1", "", "1.2-3", "Somebody:1/stable"),
    ("libnew1", "", "1.2-3", "Tidewater:stable")])
def test_anything_beyond_the_tool_and_new_libraries_is_refused(place, apt, extra):
    apt.offers["tidewater-s3"].append(extra)
    refused(place, apt)


def test_a_removal_beside_it_is_refused(place, apt):
    apt.goes = ["nginx"]
    assert "Remv nginx" in refused(place, apt)
    apt.here["tidewater-s3"] = ("installed", "ok", "1.0.0-1")
    ask(place, apt, line("remove"))
    assert state(place)["tools"]["s3"]["reason"] == "refused" and not apt.did("--remove")


def test_an_unsigned_repository_a_changed_package_and_a_changed_plan(place, apt):
    apt.fail = {"update": "Err:1 https://apt.tidewater.tools stable InRelease\nE: The repository is not signed.\n"}
    assert "is not signed" in refused(place, apt, "failed_check")
    apt.fail, apt.bad_file = {}, True
    refused(place, apt, "failed_check")
    apt.bad_file = False
    apt.hook = lambda kind, args: kind == "--download-only" and apt.offers["tidewater-s3"].append(LIB)
    refused(place, apt, "other")


@pytest.mark.parametrize("text", [
    SOURCES + "Trusted: yes\n", SOURCES + "\n" + SOURCES, SOURCES.replace("stable", "try"), SOURCES + "# note\n",
    SOURCES.replace(H.KEYRING, "/tmp/other.gpg"), SOURCES.replace(H.REPOSITORY, "https://packages.example.com"),
    SOURCES.replace("Signed-By", "X-Signed-By"),
    SOURCES.replace("Types: ", "Types: " + " " * (4097 - len(SOURCES))) + "Trusted: yes\n"])  # past what was once read of it
def test_a_sources_file_that_is_not_the_guides_is_refused(place, apt, text):
    put(place, H.SOURCES, text)
    refused(place, apt)
    assert apt.calls == []


def test_settings_that_others_than_root_can_change_are_refused(place, apt):
    put(place, "/etc/apt/apt.conf", "")
    place.at("/etc/apt/apt.conf").chmod(0o666)
    refused(place, apt)
    place.at("/etc/apt/apt.conf").chmod(0o644)
    place.at("/open").mkdir()
    place.at("/open").chmod(0o777)
    os.symlink(place.at("/open"), place.at("/etc/dpkg/dpkg.cfg.d"))   # a link to a folder everybody writes in
    refused(place, apt)


def test_a_link_that_others_can_turn_and_a_file_in_a_linked_folder_are_refused(place, apt):
    """Both looked like root's own: the first by where it ends today, the second as only the folder itself was looked at."""
    for name, mode in (("/open", 0o777), ("/roots", 0o755)):
        place.at(name).mkdir()
        place.at(name).chmod(mode)
    put(place, "/roots/settings", "")
    os.symlink(place.at("/roots/settings"), place.at("/open/turn"))
    os.symlink(place.at("/open/turn"), place.at("/etc/apt/apt.conf"))
    assert refused(place, apt) == "" and apt.calls == []
    place.at("/etc/apt/apt.conf").unlink()
    os.symlink(place.at("/roots"), place.at("/etc/apt/apt.conf.d"))
    os.symlink(place.at("/etc/apt"), place.at("/roots/round"))   # leads round, which is no fault
    ask(place, apt, line())
    assert state(place)["tools"]["s3"]["state"] == "installed"
    del apt.here["tidewater-s3"]
    apt.calls.clear()
    place.at("/roots/settings").chmod(0o666)
    refused(place, apt)


# ------------------------------------------------------------------ rules 4 and 5: one at a time, not too often, off


def test_two_at_once(place, apt):
    fd = os.open(place.folder / "run.lock", os.O_RDWR | os.O_CREAT)
    fcntl.flock(fd, fcntl.LOCK_EX)
    try:
        assert why(ask(place, apt, line())) == "busy"
        assert ask(place, apt, line("check", ()))["ok"] is True and apt.calls == []
    finally:
        os.close(fd)


def test_the_limit_on_how_often(place, apt):
    now = 1_800_000_000.0
    for n in range(H.STARTS[0][1]):
        assert ask(place, apt, line("remove"), clock=lambda: now)["ok"] is True
    assert why(ask(place, apt, line("remove"), clock=lambda: now + 5)) == "too_often"
    assert ask(place, apt, line("check", ()), clock=lambda: now + 5)["ok"] is True
    assert ask(place, apt, line("remove"), clock=lambda: now + 601)["ok"] is True


def test_off_stays_off_and_ends_what_waits(place, apt):
    apt.hook = lambda kind, args: kind == "--no-download" and H.switch(False, place, apt)
    ask(place, apt, line(tools=("s3", "ec2")))
    doc = state(place)
    assert doc["on"] is False and doc["tools"]["s3"]["state"] == "installed" and doc["tools"]["ec2"]["reason"] == "stopped"
    apt.hook = None
    assert why(ask(place, apt, line())) == "off"
    H.switch(True, place, apt)
    assert state(place)["on"] is True


# ------------------------------------------------------------------ rule 6: half done


def half_install(apt, mended):
    def hook(kind, args):
        if kind == "--no-download":
            apt.here["tidewater-s3"] = ("half-configured", "ok", "1.0.0-1")
            apt.fail[kind] = "dpkg: error processing package tidewater-s3 (--configure):\nSetup code: 1234-5678\n" \
                             "E: Sub-process /usr/bin/dpkg returned an error code (1)\n"
        if kind == "--configure" and mended:
            apt.here["tidewater-s3"] = ("installed", "ok", "1.0.0-1")
        if kind == "--remove" and mended is None:
            apt.fail[kind] = "dpkg: no\n"
    apt.hook = hook


def test_a_half_install_is_finished_or_taken_off_again(place, apt):
    half_install(apt, True)
    ask(place, apt, line())
    assert state(place)["tools"]["s3"]["state"] == "installed"


def test_one_that_cant_be_finished_is_taken_off_and_no_setup_code_shows(place, apt, capsys):
    half_install(apt, False)
    ask(place, apt, line())
    s3 = state(place)["tools"]["s3"]
    assert s3["reason"] == "stopped" and "error processing package" in s3["detail"] and "1234" not in s3["detail"]
    assert "1234" not in capsys.readouterr().out and apt.here["tidewater-s3"][0] == "config-files"


def test_what_is_left_half_done_is_said_in_dpkgs_words(place, apt):
    half_install(apt, None)
    apt.fail["--audit"] = (0, "The following packages are only half configured:\n tidewater-s3\n")
    ask(place, apt, line())
    assert "only half configured" in state(place)["tools"]["s3"]["detail"]


def test_somebody_elses_half_install_is_not_touched(place, apt):
    apt.here["nginx"] = ("unpacked", "ok", "1")
    refused(place, apt, "other")
    assert not apt.did("--configure")


def test_another_program_holds_apt(place, apt):
    apt.fail = {"update": "E: Could not get lock /var/lib/apt/lists/lock. It is held by process 5 (apt-get)\n"}
    refused(place, apt, "busy")


def test_no_connection_and_a_full_disk(place, apt):
    apt.fail = {"update": "Err:1 https://u:pw@h x\n  Could not resolve 'apt.tidewater.tools'\nE: Failed https://u:pw@h/x\n"}
    detail = refused(place, apt, "no_connection")
    assert "u:pw" not in detail and "://***@h/x" in detail
    apt.fail = {"--download-only": "E: You don't have enough free space in /var/cache/apt/archives/.\n"}
    refused(place, apt, "disk_full")


@pytest.mark.parametrize("there, stood, end", [
    (None, "installing", "failed"), ("half-configured", "installing", "failed"), ("installed", "installing", "installed"),
    (None, "waiting", "failed"), ("installed", "removing", "installed"), ("config-files", "removing", "available")])
def test_after_a_restart_of_the_computer_nothing_says_installing_for_ever(place, apt, there, stood, end):
    if there:
        apt.here["tidewater-s3"] = (there, "ok", "1.0.0-1")
    with H.State(place).change() as doc:
        doc["running"], doc["tools"]["s3"] = True, H.entry(stood)
    H.switch(True, place, apt)
    doc = state(place)
    assert doc["running"] is False and doc["tools"]["s3"]["state"] == end
    assert doc["tools"]["s3"]["reason"] == ("stopped" if end == "failed" else None)


def test_after_a_power_cut_only_the_tool_it_was_at_says_what_is_half_done(place, apt):
    apt.here["tidewater-s3"], apt.fail["--audit"] = ("half-configured", "ok", "1.0.0-1"), (0, "only half configured: tidewater-s3\n")
    with H.State(place).change() as doc:
        doc["running"], doc["tools"]["s3"], doc["tools"]["ec2"] = True, H.entry("installing"), H.entry("waiting")
    H.switch(True, place, apt)
    tools = state(place)["tools"]
    assert "half configured" in tools["s3"]["detail"] and tools["ec2"] == H.entry("failed", "stopped")


def test_a_killed_helper_is_tidied_after(place, apt):
    apt.here["tidewater-s3"] = ("half-installed", "ok", "1.0.0-1")
    with H.State(place).change() as doc:
        doc["running"], doc["tools"]["s3"] = True, H.entry("installing")
    H.recover(place, apt, tidy=True)
    assert apt.here["tidewater-s3"][0] == "config-files" and state(place)["running"] is False


def test_the_computer_goes_down_meanwhile(place, apt):
    apt.hook = lambda kind, args: kind == "--no-download" and H.stopping.append(15)
    ask(place, apt, line(tools=("s3", "ec2")))
    tools = state(place)["tools"]
    assert tools["s3"]["state"] == "installed" and tools["ec2"]["reason"] == "stopped"


# ------------------------------------------------------------------ small parts


def test_the_detail_is_plain_short_and_without_secrets():
    text = "\x1b[31mred\x1b[0m\x00\n" + "x" * 900 + "\npassword: hunter\nsetup code: AB12-CD34\nhttp://a:b@c/d"
    e = H.entry("failed", "other", text)
    assert len(e["detail"]) <= 600 and not re.search(r"hunter|AB12|a:b|[^\n -~]", e["detail"])


def test_the_real_dpkg_question_is_read():
    if not os.path.exists(H.QUERY):
        pytest.skip("no dpkg here")
    assert H.Work(H.Place(), "check", "s3").statuses()["dpkg"][0] == "installed"
    assert H.run([H.DPKG, "--compare-versions", "1.0", "lt", "2.0"], 10)[0] == 0


def test_only_root_runs_it():
    assert os.geteuid() == 0 or H.main([]) == 1


# ------------------------------------------------------------------ the package


def test_the_helper_goes_into_the_consoles_package(tmp_path):
    root = tmp_path / "root"
    (root / "DEBIAN").mkdir(parents=True)
    (root / "DEBIAN").chmod(0o755)
    (root / "DEBIAN/control").write_text("Package: tidewater-console\nVersion: 1.0-1\nArchitecture: all\nMaintainer: A <a@example.com>\n"
                                         "Installed-Size: 10\nDescription: made up\n")
    (root / "opt").mkdir()
    (root / "opt/made-up").write_text("made up")
    docs = root / "usr/share/doc/tidewater-console"
    docs.mkdir(parents=True)
    logs = {"changelog.Debian.gz": "tidewater-console (1.0-1) stable; urgency=medium\n\n  * New release.\n\n -- A <a@example.com>  Mon, 28 Dec 2026 13:00:00 -0000\n",
            "changelog.gz": "# Changelog\n\n## 0.9.0\n\n- An older entry.\n" * 200}
    for name, text in logs.items():
        (docs / name).write_bytes(gzip.compress(text.encode()))
    (root / "DEBIAN/md5sums").write_text("".join(f"{hashlib.md5(p.read_bytes()).hexdigest()}  {p.relative_to(root)}\n" for p in
                                                 [root / "opt/made-up", *(docs / name for name in logs)]))
    for name in P.SCRIPTS:
        theirs = P.RUNS_ON.get(name, ("",))[0]
        (root / "DEBIAN" / name).write_text(f"#!/bin/sh\nset -e\nif true; then\n{theirs}    :\nfi\n")
        (root / "DEBIAN" / name).chmod(0o755)
    deb = tmp_path / "c.deb"
    subprocess.run(["dpkg-deb", "--root-owner-group", "--build", root, deb], check=True, capture_output=True)
    assert P.main([str(deb)]) == 0
    listed = subprocess.run(["dpkg-deb", "--contents", deb], check=True, capture_output=True, text=True).stdout
    for name in P.FILES.values():
        assert re.search(rf"^-rw-r--r-- root/root .* \./{re.escape(name)}$", listed, re.M)
    out = tmp_path / "out"
    subprocess.run(["dpkg-deb", "--raw-extract", deb, out], check=True)
    for name in P.SCRIPTS:
        assert subprocess.run(["sh", "-n", out / "DEBIAN" / name], check=False).returncode == 0
        assert "tidewater-installer" in (out / "DEBIAN" / name).read_text()
        theirs, ours = P.RUNS_ON.get(name, ("no line of theirs", ""))
        assert theirs not in (out / "DEBIAN" / name).read_text() and ours in (out / "DEBIAN" / name).read_text()
    listed = (out / "DEBIAN/md5sums").read_text().splitlines()
    assert sorted(line.split("  ")[1] for line in listed) == sorted([*P.FILES.values(), "opt/made-up", *(f"usr/share/doc/tidewater-console/{n}" for n in logs)])
    assert subprocess.run(["md5sum", "--check", "--quiet", "DEBIAN/md5sums"], cwd=out, check=False).returncode == 0
    for name in logs:      # the version, the one line and the date: no older entry
        text = gzip.decompress((out / "usr/share/doc/tidewater-console" / name).read_bytes()).decode()
        head, line, signed = [row for row in text.splitlines() if row]
        assert head.startswith("tidewater-console (") and line == "  * First release." and signed.startswith(" -- ")
    with pytest.raises(SystemExit):
        P.main([str(deb)])   # twice


@pytest.mark.parametrize("why, stops", [("upgrade", False), ("failed-upgrade", False), ("remove", True), ("deconfigure", True)])
def test_an_update_never_stops_the_console_and_a_removal_does(tmp_path, why, stops):
    """An update that is cut off, or fails, before the package's last script leaves the old console running."""
    asked = tmp_path / "deb-systemd-invoke"
    asked.write_text(f'#!/bin/sh\necho "$@" >>{tmp_path}/said\n')
    asked.chmod(0o755)
    subprocess.run(["sh", "-ec", P.RUNS_ON["prerm"][1], "prerm", why, "0.4.1"], check=True, env={"PATH": f"{tmp_path}:{os.environ['PATH']}"})
    assert (tmp_path / "said").exists() is stops


def test_a_toolkit_script_that_changed_stops_the_build(tmp_path):
    (tmp_path / "DEBIAN").mkdir()
    (tmp_path / "DEBIAN/prerm").write_text("#!/bin/sh\nsystemctl stop tidewater-console.service\n")
    with pytest.raises(SystemExit, match="prerm"):
        P.run_on(tmp_path)


def test_the_units_open_no_port_and_keep_the_socket_to_the_console():
    unit, service = (HERE / P.SOCKET).read_text(), (HERE / "tidewater-installer@.service").read_text()
    assert re.findall(r"^Listen\w+=(.*)$", unit, re.M) == ["/run/tidewater-installer/helper.sock"]
    assert "SocketUser=root\nSocketGroup=tidewater\nSocketMode=0660\n" in unit
    assert "User=" not in service and "NoNewPrivileges=yes" in service and "tidewater-console" not in service


def test_the_note_about_the_toolkit_says_what_its_own_licence_says():
    kit = distribution("tidewater-toolkit")
    assert kit.read_text("licenses/NOTICE").endswith(P.KIT_ABOUT.split("\n\n", 1)[1])
    assert f"({kit.metadata['License-Expression']})" in P.KIT_ABOUT


def test_the_package_keeps_the_parts_of_the_toolkit_that_the_console_loads(tmp_path):
    """Every module of the console is loaded, in a Python of its own: what that takes of the toolkit is what stays, and AWS's library is not in it."""
    code = ("import importlib, pkgutil, sys, tidewater_console as t\n"
            "for m in pkgutil.walk_packages(t.__path__, t.__name__ + '.'):\n"
            "    if not m.name.endswith('__main__'): importlib.import_module(m.name)\n"
            "assert 'boto3' not in sys.modules\n"
            "print(*{m.partition('.')[2] or '__init__' for m in sys.modules if m.split('.')[0] == 'tidewater_toolkit'})")
    said = subprocess.run([sys.executable, "-c", code], cwd=Path(__file__).resolve().parents[1], capture_output=True, text=True, check=True).stdout
    assert set(said.split()) == P.KIT_PARTS

    site = tmp_path / "opt/tidewater/console/python/lib/python3.13/site-packages"
    texts = {"tidewater_toolkit/tags.py": "a", "tidewater_toolkit/__pycache__/tags.cpython-313.pyc": "b", "tidewater_toolkit/aws.py": "c" * 2048,
             "tidewater_toolkit/deb/__init__.py": "d", "tidewater_kit/plan.py": "e", "segno.py": "f",
             "tidewater_toolkit-1.dist-info/METADATA": "Name: tidewater-toolkit\n\n# [Read](docs/me.md)\n",
             "tidewater_toolkit-1.dist-info/entry_points.txt": "g", "tidewater_toolkit-1.dist-info/RECORD": ""}
    for name, text in texts.items():
        (site / name).parent.mkdir(parents=True, exist_ok=True)
        (site / name).write_text(text)
    (site / "tidewater_toolkit-1.dist-info/RECORD").write_text("".join(f"{name},sha256=x,1\n" for name in texts))
    (tmp_path / "DEBIAN").mkdir()
    (tmp_path / "DEBIAN/control").write_text("Installed-Size: 10\n")
    (tmp_path / "DEBIAN/md5sums").write_text("".join(f"0  {(site / name).relative_to(tmp_path)}\n" for name in texts))
    P.kit_parts(tmp_path)
    kept = {"tidewater_toolkit/tags.py", "tidewater_toolkit/__pycache__/tags.cpython-313.pyc", "segno.py",
            "tidewater_toolkit-1.dist-info/METADATA", "tidewater_toolkit-1.dist-info/RECORD"}
    assert {p.relative_to(site).as_posix() for p in site.rglob("*") if p.is_file()} == kept and not (site / "tidewater_kit").exists()
    assert {line.split(",")[0] for line in (site / "tidewater_toolkit-1.dist-info/RECORD").read_text().splitlines()} == kept
    assert "docs/me.md" not in (site / "tidewater_toolkit-1.dist-info/METADATA").read_text()
    assert {line.split("  ")[1].split("site-packages/")[1] for line in (tmp_path / "DEBIAN/md5sums").read_text().splitlines()} == kept
    assert (tmp_path / "DEBIAN/control").read_text() == "Installed-Size: 8\n"
