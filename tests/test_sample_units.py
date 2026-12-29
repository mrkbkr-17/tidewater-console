"""The sample copy's two service files (packaging/sample/): the locks, line by line. The answer of 2026-12-23: always
installed with the console, starts on demand, stops when idle, cannot reach AWS or real data, purge removes it.

Offline: the files are read, and the console is made with exactly the settings the service would give it. What only a
real install can show (the network lock refusing a call on purpose) is the fresh-install check's, not this file's."""

from __future__ import annotations

import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from tidewater_console import __main__ as entry, memory_note, on_demand, sample_programs, settings as S
from tests.test_sample_no_outside import asked, console, walk  # noqa: F401  (asked is a fixture)

ROOT = Path(__file__).resolve().parent.parent
UNITS = ROOT / "packaging" / "sample"
NAME = "tidewater-console-sample"
RUN = f"/run/{NAME}"
REAL_PORTS = {21090}   # the real console


def read(kind: str) -> dict[str, dict[str, list[str]]]:
    """A unit file as {section: {key: [every value, in order]}}."""
    out: dict[str, dict[str, list[str]]] = {}
    section = ""
    for line in (UNITS / f"{NAME}.{kind}").read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith(("#", ";")):
            continue
        if line.startswith("["):
            section = line.strip("[]")
            out[section] = {}
            continue
        key, _, value = line.partition("=")
        out[section].setdefault(key.strip(), []).append(value.strip())
    return out


def environment(service: dict) -> dict[str, str]:
    env = {}
    for line in service["Service"]["Environment"]:
        name, _, value = line.partition("=")
        assert name not in env, f"{name} is set twice"
        env[name] = value.replace("%t", "/run")
    return env


SERVICE, SOCKET = read("service"), read("socket")


def test_only_these_two_files_and_their_note_are_the_copy():
    assert sorted(p.name for p in UNITS.iterdir()) == ["README.md", f"{NAME}.service", f"{NAME}.socket"]


# ------------------------------------------------------------------ always there, started on demand


def test_the_socket_is_what_is_switched_on_and_the_service_is_never_started_by_itself():
    assert SOCKET["Install"] == {"WantedBy": ["sockets.target"]}
    assert "Install" not in SERVICE                      # nothing starts it at boot: only a visit does
    assert SERVICE["Unit"]["Requires"] == [f"{NAME}.socket"] and SERVICE["Unit"]["After"] == [f"{NAME}.socket"]
    assert SERVICE["Service"]["Restart"] == ["no"]       # after it stopped itself it stays stopped until the next visit
    assert "Accept" not in SOCKET["Socket"]              # one console for every visit, handed the listening socket


def test_its_port_is_its_own_and_the_console_is_told_the_same_one():
    (listen,) = SOCKET["Socket"]["ListenStream"]
    assert listen == "21190" and int(listen) not in REAL_PORTS
    assert environment(SERVICE)["TIDEWATER_CONSOLE_PORT"] == listen


def test_it_is_the_installed_console_itself_with_no_second_copy_of_the_program():
    assert SERVICE["Service"]["ExecStart"] == ["/opt/tidewater/console/bin/tidewater-console"]


# ------------------------------------------------------------------ stops when idle


def test_it_stops_itself_after_fifteen_idle_minutes():
    env = environment(SERVICE)
    assert on_demand.idle_seconds(env, S.load(env)) == 15 * 60


# ------------------------------------------------------------------ cannot reach AWS


def test_the_service_has_no_network_of_its_own_and_no_address_but_its_own_loopback():
    service = SERVICE["Service"]
    assert service["PrivateNetwork"] == ["yes"]
    assert service["IPAddressDeny"] == ["any"] and service["IPAddressAllow"] == ["localhost"]
    assert service["RestrictAddressFamilies"] == ["AF_INET AF_INET6 AF_UNIX"]


def test_the_socket_only_listens_and_says_nothing_about_what_the_service_may_reach():
    """Who can open the copy is the socket's one line (every address of this machine, as the real console listens);
    the locks are the service's, and a socket's own address rules would not cover the service anyway."""
    assert SOCKET["Socket"] == {"ListenStream": ["21190"], "BindIPv6Only": ["both"]}


def test_the_settings_it_starts_with_make_a_sample_that_asks_no_address():
    env = environment(SERVICE)
    s = S.load(env)
    assert sample_programs.folder(env, s) == Path("/opt/tidewater")   # where the packages put the tools, and nothing else
    assert s.sample and not s.sample_tool and s.update_check == "off" and s.update_url == "off"
    assert s.listen == "" and s.url == "" and not s.secure_cookies   # plain HTTP: it makes no certificate
    # No real sign-in, no cloud credentials, no settings file: none is named, and a sample refuses to start beside them.
    assert not [k for k in env if k in S.CLOUD_CREDENTIALS or k.startswith(("AWS_", "AZURE_", "GOOGLE_"))]
    assert not [k for k in env if "SAML" in k or "ENTRA" in k or k == "TIDEWATER_CONSOLE_SETTINGS_FILE"]
    with pytest.raises(S.SettingsError, match="refuses to start beside cloud credentials"):
        S.load({**env, "AWS_PROFILE": "made-up"})


def test_a_console_with_exactly_those_settings_walked_end_to_end_makes_no_call_at_all(tmp_path, asked):  # noqa: F811
    env = {k: v for k, v in environment(SERVICE).items() if k.startswith("TIDEWATER_CONSOLE_")}
    c = console(tmp_path, asked, **env)
    c.get("/signin/start")
    assert c.get("/api/v1/plugins").json()["plugins"] == []
    assert walk(c) > 40
    assert asked == []


# ------------------------------------------------------------------ cannot reach real data; purge leaves nothing


def test_it_runs_as_a_user_of_its_own_that_exists_only_while_it_runs():
    service = SERVICE["Service"]
    assert service["DynamicUser"] == ["yes"]
    assert "User" not in service and "Group" not in service and "SupplementaryGroups" not in service


def test_the_real_settings_and_data_are_hidden_from_it():
    service = SERVICE["Service"]
    assert service["InaccessiblePaths"] == ["-/etc/tidewater", "-/var/lib/tidewater"]
    assert "EnvironmentFile" not in service              # not the real console's service.env, nor any other file
    assert "ReadWritePaths" not in service and "BindPaths" not in service and "BindReadOnlyPaths" not in service
    assert service["ProtectSystem"] == ["strict"] and service["ProtectHome"] == ["yes"] and service["PrivateTmp"] == ["yes"]


def test_everything_it_writes_is_in_one_folder_in_memory_that_goes_at_each_stop():
    service = SERVICE["Service"]
    assert service["RuntimeDirectory"] == [NAME] and service["RuntimeDirectoryMode"] == ["0700"]
    # Nothing that outlives a stop: so a start is a fresh sample, and a remove or purge has nothing to delete.
    for kept in ("StateDirectory", "CacheDirectory", "LogsDirectory", "ConfigurationDirectory", "RuntimeDirectoryPreserve"):
        assert kept not in service, kept
    env = environment(SERVICE)
    assert env["HOME"] == RUN
    paths = {k: v for k, v in env.items() if v.startswith("/")}
    assert paths.pop(sample_programs.SETTING) == "/opt/tidewater"   # read only (ProtectSystem=strict): programs, not data
    assert set(paths) == {"HOME", "TIDEWATER_CONSOLE_STATE_DIR", "TIDEWATER_CONSOLE_SESSION_KEY_FILE"}
    assert all(v == RUN or v.startswith(RUN + "/") for v in paths.values()), paths
    text = "".join((UNITS / f"{NAME}.{kind}").read_text() for kind in ("service", "socket"))
    lines = [x for x in text.splitlines() if not x.startswith("#")]
    for real in ("/etc/tidewater", "/var/lib/tidewater"):
        assert [x for x in lines if real in x and not x.startswith("InaccessiblePaths=-")] == []


def test_the_usual_locks_of_a_tidewater_service_are_all_on():
    service = SERVICE["Service"]
    assert service["CapabilityBoundingSet"] == [""] and service["UMask"] == ["0077"]
    for lock in ("NoNewPrivileges", "PrivateDevices", "ProtectControlGroups", "ProtectKernelModules", "ProtectKernelTunables",
                 "RestrictSUIDSGID", "LockPersonality", "ProtectClock", "ProtectHostname", "ProtectKernelLogs",
                 "RestrictNamespaces", "RestrictRealtime"):
        assert service[lock] == ["yes"], lock


# ------------------------------------------------------------------ the memory limit

BUSIEST = 277   # MB, the most seen: the console and five tools' samples together, 50 askers for a minute (2026-12-24)


def test_the_limit_has_a_wide_margin_and_its_two_numbers_are_24_mb_apart():
    service = SERVICE["Service"]
    (high,), (most,) = service["MemoryHigh"], service["MemoryMax"]
    assert high.endswith("M") and most.endswith("M")
    assert int(high[:-1]) > 2.5 * BUSIEST and int(most[:-1]) - int(high[:-1]) == 24
    assert service["OOMPolicy"] == ["kill"]   # all of it at once: one tool's sample must not be gone from a copy that goes on


def test_the_guide_gives_the_same_numbers_and_how_to_set_your_own():
    notes = " ".join((ROOT / "docs/apt.md").read_text(encoding="utf-8").split())
    high, most = (SERVICE["Service"][k][0].removesuffix("M") for k in ("MemoryHigh", "MemoryMax"))
    part = notes.split("**The sample copy's memory limit.**")[1].split(" - ")[0]
    assert f"{high} MB" in part and f"{most} MB" in part and f"sudo systemctl edit {NAME}" in part


@pytest.fixture
def stopped(tmp_path, monkeypatch, capsys):
    """The command the service runs after a stop, with this machine's /proc and /sys swapped for a folder."""
    group = tmp_path / "sys/system.slice/copy.service"
    group.mkdir(parents=True)
    (tmp_path / "cgroup").write_text("0::/system.slice/copy.service\n")
    monkeypatch.setattr(memory_note, "PROC", tmp_path / "cgroup")
    monkeypatch.setattr(memory_note, "GROUPS", tmp_path / "sys")

    def call(result: str, oom: int | None, most: str = "805306368") -> str:
        if oom is not None:
            (group / "memory.events").write_text(f"low 0\nhigh 9\nmax 7\noom {oom}\noom_kill 1\n")
            (group / "memory.max").write_text(most + "\n")
        monkeypatch.setenv("SERVICE_RESULT", result)
        (line,) = SERVICE["Service"]["ExecStopPost"]
        program, word = line.split(" ")
        assert program == SERVICE["Service"]["ExecStart"][0]   # the toolkit takes only the package's own commands
        monkeypatch.setattr(sys, "argv", [program, word])
        with pytest.raises(SystemExit) as end:
            entry.main()
        assert end.value.code == 0                             # it never turns a good stop into a failed one
        return capsys.readouterr().err
    return call


def test_the_log_says_in_plain_words_that_it_was_the_limit(stopped):
    assert stopped("oom-kill", 1).splitlines() == [
        f"<4>{NAME} was stopped because it reached its memory limit of 768 MB (MemoryMax). It starts again when someone opens it.",
        f"<4>If this happens again, give it more: sudo systemctl edit {NAME}"]
    assert "reached its memory limit (MemoryMax)" in stopped("oom-kill", 1, "max")


@pytest.mark.parametrize("result, oom", [("success", 0), ("success", 1), ("exit-code", 0), ("oom-kill", 0), ("oom-kill", None)])
def test_any_other_stop_is_not_called_the_limit(stopped, result, oom):
    """The last two: the whole computer ran out of memory, and a computer that does not say."""
    assert stopped(result, oom) == ""


# ------------------------------------------------------------------ systemd reads them


@pytest.mark.skipif(not shutil.which("systemd-analyze"), reason="systemd-analyze is not on this machine")
def test_systemd_itself_finds_nothing_wrong_in_them(tmp_path):
    """systemd's own check of both files, in a folder of the test's (nothing is installed or started). The program's
    path is swapped for one that is on every machine: the console is not installed where the tests run."""
    for kind in ("service", "socket"):
        text = (UNITS / f"{NAME}.{kind}").read_text(encoding="utf-8")
        (tmp_path / f"{NAME}.{kind}").write_text(re.sub(r"(?m)^(ExecStart|ExecStopPost)=.*$", r"\1=/bin/true", text))
    done = subprocess.run(["systemd-analyze", "verify", "--man=no", str(tmp_path / f"{NAME}.socket"),
                           str(tmp_path / f"{NAME}.service")], capture_output=True, text=True, timeout=60)
    said = [x for x in (done.stdout + done.stderr).splitlines() if NAME in x]
    assert done.returncode == 0 and said == [], done.stdout + done.stderr
