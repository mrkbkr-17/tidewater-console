"""The Debian package and a console installed with it: the package's table and
lock, the settings file, and updates left to apt. Made-up values; nothing is built or fetched."""

from __future__ import annotations

import os
import re
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import __main__ as M, __version__, apt, settings as S, update_check as U
from tidewater_console.app import create_app
from tests.test_update_check import ABOUT, GOOD, Fetch, a_set, listing, updates

ROOT = Path(__file__).resolve().parent.parent
PROJECT = tomllib.loads((ROOT / "pyproject.toml").read_text())
DEB = PROJECT["tool"]["tidewater"]["deb"]
TEAM = {"id": "a", "name": "Ana Ruiz", "roles": ["tidewater_admin"]}


@pytest.fixture
def by_apt(tmp_path, monkeypatch):
    """This Python as the package puts it: in a folder of its own, with service.env beside it."""
    home = tmp_path / "opt/tidewater/console"
    (home / "python").mkdir(parents=True)
    (home / "service.env").write_text("")
    monkeypatch.setattr(sys, "prefix", str(home / "python"))


# ------------------------------------------------------------------ the package


def test_the_lock_holds_the_pinned_versions():
    lock = {p["name"]: p["version"] for p in tomllib.loads((ROOT / "uv.lock").read_text())["package"]}
    assert lock["tidewater-console"] == PROJECT["project"]["version"] == __version__
    assert {d: lock.get(d.split("==")[0]) for d in PROJECT["project"]["dependencies"]} == {
        d: d.split("==")[1] for d in PROJECT["project"]["dependencies"]}


def test_the_service_gets_settings_the_console_reads():
    for name in DEB["environment"]:
        key = name.removeprefix("TIDEWATER_CONSOLE_").lower()
        assert key == "settings_file" or key in S.IN_FILE, name
    assert DEB["commands"] == DEB["serve"] == list(PROJECT["project"]["scripts"])


def test_the_package_carries_the_sample_copy():
    name = "packaging/sample/tidewater-console-sample"
    assert DEB["on_demand"] == {"service": f"{name}.service", "socket": f"{name}.socket"}
    assert all((ROOT / f).is_file() for f in DEB["on_demand"].values())


def test_the_starter_settings_work_as_they_are_and_with_every_line_switched_on(tmp_path):
    text = (ROOT / DEB["settings"]).read_text()
    assert tomllib.loads(text) == {"mode": "live", "local_signin": "on", "listen": "lan"}
    on = tmp_path / "settings.toml"
    on.write_text(re.sub(r"(?m)^# (?=[a-z_]+ = )", "", text))
    env = {"TIDEWATER_CONSOLE_SETTINGS_FILE": str(on)}
    S.read_file(env)
    s = S.load(env)
    assert s.mode == "live" and s.admin_group == "console-admins" and s.port == 21090


def test_the_settings_file_may_name_every_setting_the_code_reads():
    code = "\n".join(p.read_text() for p in (ROOT / "tidewater_console").rglob("*.py"))
    read = {k.lower() for k in re.findall(r'\bg\("([A-Z_]+)"', (ROOT / "tidewater_console/settings.py").read_text())}
    read |= {k.lower() for k in re.findall(r'(?:environ\.get|_seconds)\("TIDEWATER_CONSOLE_([A-Z_]+)"', code)}
    assert S.IN_FILE == read | {"plugins_dir"}


# ------------------------------------------------------------------ the settings file


def file_env(tmp_path, text, **env):
    f = tmp_path / "settings.toml"
    f.write_text(text)
    return {"TIDEWATER_CONSOLE_SETTINGS_FILE": str(f), **env}


def test_a_variable_that_is_set_wins_over_the_file(tmp_path):
    env = file_env(tmp_path, 'port = 21555\nproduct_name = "Harbour"\n', TIDEWATER_CONSOLE_PORT="21666")
    S.read_file(env)
    assert (S.load(env).port, S.load(env).product_name) == (21666, "Harbour")


def test_a_file_with_a_setting_that_is_gone_loads_and_the_setting_does_nothing(tmp_path):
    env = file_env(tmp_path, 'port = 21555\nhelper_url = "http://elsewhere.test"\nhelper_token_file = 5\n')
    found, faults = S.parse_file(tmp_path / "settings.toml")
    assert (found, faults) == ({"port": "21555"}, [])
    S.read_file(env)
    assert S.load(env).port == 21555 and not any("HELPER" in k for k in env)
    assert S.load({"TIDEWATER_CONSOLE_HELPER_URL": "http://elsewhere.test"}) == S.load({})


def test_a_settings_file_that_is_a_pipe_a_device_or_endless_is_refused_at_once(tmp_path):
    """The console's user owns the folder, and root's commands read the file: a pipe held them for ever, /dev/zero filled the memory.
    In a program of its own, with a limit on time and memory."""
    f, code = tmp_path / "settings.toml", ("import resource, sys; from pathlib import Path; from tidewater_console import settings\n"
                                           "resource.setrlimit(resource.RLIMIT_AS, (2**30, 2**30))\n"
                                           "print(settings.parse_file(Path(sys.argv[1]))[1][0].words)")
    def said() -> str:
        return subprocess.run([sys.executable, "-c", code, str(f)], capture_output=True, text=True, timeout=20, cwd=ROOT).stdout
    os.mkfifo(f)
    assert "cannot be read as settings (Invalid argument)" in said()
    f.unlink()
    f.symlink_to("/dev/zero")
    assert "cannot be read as settings (Invalid argument)" in said()
    f.unlink()
    f.write_text("#" * (S.MAX_FILE + 1))
    assert "cannot be read as settings (File too large)" in said()


def test_no_file_changes_nothing(tmp_path):
    for env in ({}, {"TIDEWATER_CONSOLE_SETTINGS_FILE": str(tmp_path / "none.toml")}):
        before = dict(env)
        S.read_file(env)
        assert env == before


@pytest.mark.parametrize("text, words", [
    ('colour = "blue"', "colour is not a setting"),
    ("port = true", "port must be text in quotes or a whole number"),
    ("[mode]\nx = 1", "mode must be text"),
    ('mode = "live', "cannot be read as settings"),
])
def test_a_wrong_file_stops_the_start_in_plain_words(tmp_path, text, words):
    with pytest.raises(S.SettingsError, match=words):
        S.read_file(file_env(tmp_path, text))


def test_the_command_reads_the_file_before_it_starts(tmp_path, monkeypatch):
    seen = {}
    monkeypatch.setattr(M.os, "environ", file_env(tmp_path, 'host = "127.0.0.2"\nport = 21777\n'))
    monkeypatch.setattr(M.uvicorn, "run", lambda app, **kw: seen.update(kw))
    monkeypatch.setattr(sys, "argv", ["tidewater-console"])
    M.main()
    assert (seen["host"], seen["port"]) == ("127.0.0.2", 21777)


REAL = {"TIDEWATER_CONSOLE_PLUGINS_DIR": "/etc/tidewater/console/plugins.d",
        "TIDEWATER_TAGS_FILE": "/etc/tidewater/tags/tags.toml", "TIDEWATER_NAMING_FILE": "/etc/tidewater/naming/naming.toml"}


def test_a_sample_console_from_the_package_never_sees_the_real_tools_or_rules(tmp_path, by_apt):
    env = file_env(tmp_path, "", **REAL)
    S.read_file(env)
    assert not REAL.keys() & env.keys()
    env = file_env(tmp_path, 'mode = "sample"\nplugins_dir = "/srv/made-up"\n', **REAL)   # named on purpose: kept
    S.read_file(env)
    assert env["TIDEWATER_CONSOLE_PLUGINS_DIR"] == "/srv/made-up" and "TIDEWATER_TAGS_FILE" not in env
    for text, more in (('mode = "live"', {}), ("", {"TIDEWATER_CONSOLE_MODE": "live"})):
        env = file_env(tmp_path, text, **more, **REAL)
        S.read_file(env)
        assert REAL.items() <= env.items()


def test_a_sample_console_from_the_package_writes_nothing_in_the_home_folders_plug_ins(tmp_path, by_apt, monkeypatch):
    """With the package's own folder taken out, the default one was used when it was there."""
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.delenv("TIDEWATER_CONSOLE_PLUGINS_DIR", raising=False)
    real = tmp_path / ".config/tidewater-console/plugins.d"
    real.mkdir(parents=True)
    (real / "s3.json").write_text("{}")
    for tool in ("on", "off"):
        app = create_app(S.load({"TIDEWATER_CONSOLE_SAMPLE_TOOL": tool}), key=b"k" * 32)
        assert app.state.plugins.folder != real and "tidewater-console-sample-" in str(app.state.plugins.folder)
        assert [p.name for p in real.iterdir()] == ["s3.json"] and (real / "s3.json").read_text() == "{}"


def test_any_other_sample_console_keeps_the_folders_it_is_given(tmp_path):
    env = file_env(tmp_path, "", **REAL)
    S.read_file(env)
    assert REAL.items() <= env.items()


# ------------------------------------------------------------------ updates


def test_the_marker(by_apt):
    assert apt.installed() and not apt.installed("/usr")


def test_rollback_says_apts_line_and_changes_nothing(by_apt, monkeypatch):
    said = []
    assert apt.rollback(machine("2026.12.10"), said.append) == 1
    assert said == ["Stopped: apt installed this console, so apt changes it. To go back to the set before, run: "
                    "sudo apt install tidewater=2026.12.9 tidewater-console=0.2.0-1 tidewater-s3=0.7.0-2"]
    monkeypatch.setattr(M.sys, "argv", ["tidewater-console", "rollback"])
    monkeypatch.setattr(apt, "rollback", lambda: 1)
    with pytest.raises(SystemExit) as stop:
        M.main()
    assert stop.value.code == 1


def machine(installed):
    """apt on a machine that knows three sets, as `apt-cache show` and `dpkg-query` answer (made-up values)."""
    entry = "Package: tidewater\nVersion: {}\nDepends: tidewater-console (= {}), tidewater-s3 (= {})\nDescription-en: x\n more: y\n"
    said = {"dpkg-query": installed, "apt-cache": "\n".join([entry.format("2026.12.10", "0.3.0-1", "0.8.0-1"),
            entry.format("2026.12.9", "0.2.0-1", "0.7.0-2"), entry.format("2026.12.2", "0.1.0-1", "0.7.0-1")])}
    return lambda *args: said[args[0]]


def test_going_back_names_every_part_of_the_set_before():
    assert apt.back(machine("2026.12.9")) == \
        "sudo apt install tidewater=2026.12.2 tidewater-console=0.1.0-1 tidewater-s3=0.7.0-1"


@pytest.mark.parametrize("installed", ["2026.12.2", ""])   # the first set, and the console's package alone
def test_nothing_to_go_back_to(by_apt, installed):
    assert apt.back(machine(installed)) is None
    said = []
    assert apt.rollback(machine(installed), said.append) == 1
    assert "nothing to go back to" in said[0]


def alone(*installed, state="installed", sets=(("2026.12.10", "0.4.1-1", "0.8.0-1", "0.1.1-1"), ("2026.12.9", "0.4.0-1", "0.8.0-1", "0.1.0-1"))):
    """apt on a machine set up with the install guide: the console's package and maybe others, and no package of the whole set."""
    entry = ("Package: tidewater\nVersion: {}\nDepends: tidewater-console (= {}), tidewater-s3 (= {})\n"
             "Suggests: tidewater-end-user-services (= {})\n")
    here = "\n".join(f"{state} {line}" for line in installed) + "\nnot-installed tidewater-console-tools \nconfig-files tidewater-ec2 0.33.0-1\n"
    return lambda *args: "\n".join(entry.format(*s) for s in sets) if args[0] == "apt-cache" else here if args[-1] == "tidewater-*" else ""


@pytest.mark.parametrize("installed, line", [
    (["tidewater-console 0.4.1-1"], "tidewater-console=0.4.0-1"),   # only what is here is named
    (["tidewater-console 0.4.1-1", "tidewater-s3 0.8.0-1", "tidewater-end-user-services 0.1.1-1"],
     "tidewater-console=0.4.0-1 tidewater-s3=0.8.0-1 tidewater-end-user-services=0.1.0-1"),
    (["tidewater-console 0.4.0-1", "tidewater-s3 0.8.0-1"], None),   # the first set
    (["tidewater-console 0.4.1~try6-25"], None),   # never released
])
def test_going_back_where_the_console_was_installed_by_itself(installed, line):
    """The guide's own way in. It said "nothing to go back to" there, always."""
    assert apt.back(alone(*installed)) == (line and f"sudo apt install {line}")


def test_going_back_after_an_update_that_failed_half_way():
    assert apt.back(alone("tidewater-console 0.4.1-1", state="half-configured")) == "sudo apt install tidewater-console=0.4.0-1"


def test_going_back_by_parts_compares_numbers():
    sets = [("2026.12.3", "0.10.0-1", "0.8.0-1", "0.1.0-1"), ("2026.12.2", "0.9.0-10", "0.8.0-1", "0.1.0-1"), ("2026.12.1", "0.9.0-9", "0.8.0-1", "0.1.0-1")]
    assert apt.back(alone("tidewater-console 0.10.0-1", sets=sets)) == "sudo apt install tidewater-console=0.9.0-10"


def test_asking_apt(tmp_path):
    assert apt.ask(sys.executable, "-c", "print('yes')") == "yes\n"
    assert apt.ask(str(tmp_path / "no-such-command")) == ""


def test_the_page_gets_apts_command(tmp_path):
    u = updates(tmp_path, by_apt=True, ask=lambda *args: "", places=apt.Places.under(tmp_path / "root"))
    u.refresh()
    app = FastAPI()
    app.include_router(U.build_router(u, lambda r: TEAM, "tidewater_admin"))
    v = TestClient(app).get("/api/v1/updates").json()
    assert (v["offer"], v["command"], v["by_apt"]) == (None, apt.UPDATE, True)


def test_an_apt_console_is_offered_no_set(tmp_path):
    # Settings > Updates on an apt install reads apt on this computer (tests/test_apt_updates.py), never the list of sets.
    u = updates(tmp_path, Fetch(GOOD), ABOUT, by_apt=True, ask=lambda *args: "", places=apt.Places.under(tmp_path / "root"))
    assert u.refresh() is False and u.offer() is None
    u = updates(tmp_path, Fetch(listing({"set": a_set(console="0.1.1")})), {"console": "0.1.0"})
    u.refresh()
    assert u.offer()["set"] == "2026.12.3"   # not apt: as before
