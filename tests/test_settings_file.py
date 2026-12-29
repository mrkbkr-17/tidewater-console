"""A damaged settings file: empty, half written, wrong types, unknown keys or
values the console cannot start with. The console starts, says one plain line naming the file and the key, and keeps its
last good settings. Made-up values; every start is the real one (settings_file.start, app_factory) up to the web server."""

from __future__ import annotations

import json
import logging
import os
import stat
import sys

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_console import become
from tidewater_console import __main__ as entry, app as app_mod, naming_rules as NR, settings as S, settings_file as F, tag_rules as TR
from tidewater_console import update_check as U, update_prefs as UP

LIVE = """mode = "live"
port = 21555
product_name = "Harbour"
admin_group = "console-admins"
saml_idp_sso_url = "https://idp.example/sso"
saml_idp_entity_id = "https://idp.example/metadata"
saml_idp_cert = "made up"
saml_sp_entity_id = "tidewater-console"
saml_acs_url = "https://console.example/signin/saml/acs"
"""


@pytest.fixture
def place(tmp_path, monkeypatch):
    """A console's own folders; start(text) is one start of it with that settings file."""
    monkeypatch.setattr(F, "started", F.Started())

    class Place:
        file = tmp_path / "etc" / "settings.toml"
        data = tmp_path / "data"
        copy = tmp_path / "data" / F.COPY

        def env(self, **more):
            return {"TIDEWATER_CONSOLE_SETTINGS_FILE": str(self.file),
                    "TIDEWATER_CONSOLE_SESSION_KEY_FILE": str(self.data / "session.key"), **more}

        def start(self, text, keep=True, **more):
            if text is not None:
                self.file.write_bytes(text if isinstance(text, bytes) else text.encode())
            env = self.env(**more)
            s = F.start(env)
            if keep:
                F.remember(s)
            return S.load(env), s.problem, env
    Place.file.parent.mkdir()
    Place.data.mkdir()
    return Place()


# Every kind of damage: the file's text, and the words that name what is wrong.
DAMAGE = {
    "empty": ("", "is empty"),
    "only blank lines": ("\n  \n", "is empty"),
    "half a line": (LIVE[:LIVE.index("21555")], "line 2 (port) is broken or half written"),
    "half a text": (LIVE[:LIVE.index("console-admins") + 5], "line 4 (admin_group) is broken or half written"),
    "half a name": (LIVE + "sess", "line 10 is broken or half written"),
    "half a long text": (LIVE + 'group_roles = \"\"\"\na=b,\n\n', "(group_roles) is broken or half written"),
    "a name twice": (LIVE + "port = 21556\n", "line 10 (port) is broken"),
    "not text": (b"\xff\xfe\x00m", "not plain text"),
    "yes or no for a number": (LIVE.replace("21555", "true"), "port must be text in quotes or a whole number"),
    "a list": (LIVE + 'environment = ["dev"]\n', "environment must be text in quotes or a whole number"),
    "a table": (LIVE + "[environment]\nname = 1\n", "environment must be text in quotes or a whole number"),
    "words for a number": (LIVE.replace("21555", '"soon"'), "port must be a number"),
    "a number no port has": (LIVE.replace("21555", "99999"), "port must be between 1 and 65535"),
    "a number for an address": (LIVE + "host = 5\n", 'host must be text in quotes, like "127.0.0.1"'),
    "no time at all": (LIVE + 'plugin_timeout = "nan"\n', "plugin_timeout must be a number above 0"),
    "words for a time": (LIVE + 'work_timeout = "soon"\n', "work_timeout must be a number"),
    "a number far too long": (LIVE + "environment = 0x" + "f" * 5000 + "\n", "environment must be text"),
    "a letter that is none": (LIVE + f'environment = "a{chr(92)}U00000000b"\n', "environment holds a character that is not text"),
    "an unknown key": (LIVE + 'colour = "blue"\n', "colour is not a setting"),
    "an odd unknown key": (LIVE + f'"two{chr(92)}nlines" = 1\n', "two?lines is not a setting"),
    "two things": (LIVE + 'colour = "blue"\nenvironment = 1.5\n', "colour is not a setting (and 1 more)"),
    "a value nobody can pick": (LIVE.replace('"live"', '"lively"'), "mode must be one of sample, live"),
    "a whole value lost": (LIVE.replace('admin_group = "console-admins"\n', ""), "Live mode needs admin_group"),
    "the mode lost": (LIVE.replace('mode = "live"\n', ""), "Sample mode refuses to start with real sign-in settings"),
}


@pytest.mark.parametrize("value", ['"on"', '"off"', "5"])
def test_a_setting_an_older_version_had_still_loads_and_does_nothing(place, value):
    plain, _, _ = place.start(LIVE)
    now, problem, env = place.start(LIVE + f"one_setup_file = {value}\n")
    assert (now, problem) == (plain, "") and "TIDEWATER_CONSOLE_ONE_SETUP_FILE" not in env


@pytest.mark.parametrize("kind", DAMAGE)
def test_the_console_starts_on_its_last_good_settings_and_says_what_is_wrong(place, kind):
    text, words = DAMAGE[kind]
    good, problem, _ = place.start(LIVE)
    assert problem == "" and (good.mode, good.port, good.product_name) == ("live", 21555, "Harbour")
    kept = place.copy.read_text()
    now, problem, _ = place.start(text)
    assert now == good
    assert problem.startswith(f"Settings file {place.file}: ") and words in problem, problem
    assert problem.endswith("The console runs on its last good settings until the file is put right and the console restarted.")
    assert "\n" not in problem and "TIDEWATER_CONSOLE" not in problem and ".." not in problem
    # Neither file is changed by it, so a second start is the same, and the file put right counts again.
    assert place.file.read_bytes() == (text if isinstance(text, bytes) else text.encode()) and place.copy.read_text() == kept
    assert place.start(None)[:2] == (good, problem)
    again, problem, _ = place.start(LIVE.replace("Harbour", "Quay"))
    assert problem == "" and again.product_name == "Quay" and "Quay" in place.copy.read_text()


@pytest.mark.parametrize("kind", DAMAGE)
def test_with_nothing_to_go_back_to_it_still_starts_and_never_opens_the_real_tools_to_a_sample(place, kind):
    text, words = DAMAGE[kind]
    real = {"TIDEWATER_CONSOLE_PLUGINS_DIR": "/srv/real/plugins.d", "TIDEWATER_TAGS_FILE": "/srv/real/tags.toml",
            "TIDEWATER_NAMING_FILE": "/srv/real/naming.toml"}
    now, problem, env = place.start(text, **real)
    assert words in problem and not place.copy.exists()
    if now.sample:
        assert "runs as a sample, with nothing real in it" in problem
        assert env["TIDEWATER_CONSOLE_PLUGINS_DIR"] != real["TIDEWATER_CONSOLE_PLUGINS_DIR"]
        assert os.listdir(env["TIDEWATER_CONSOLE_PLUGINS_DIR"]) == [] and (now.tags_file, now.naming_file) == ("", "")
    else:   # what is right in the file is enough to be the live console it says
        assert "The console runs without" in problem and now.product_name == "Harbour"
        assert env["TIDEWATER_CONSOLE_PLUGINS_DIR"] == real["TIDEWATER_CONSOLE_PLUGINS_DIR"]


def test_without_a_copy_only_what_is_wrong_is_left_out(place):
    now, problem, _ = place.start(LIVE.replace("21555", '"soon"') + 'update_check = "weekly"\nupdate_channel = "edge"\n')
    assert (now.mode, now.port, now.update_check, now.update_channel) == ("live", 21090, "daily", "edge")
    assert "port must be a number. The console runs without" in problem
    now, problem, _ = place.start(LIVE + 'colour = 1\nshade = 2\n')
    assert now.mode == "live" and "without what is wrong" in problem


def test_a_sample_that_says_so_goes_on_as_it_is(place):
    now, problem, env = place.start('mode = "sample"\nplugins_dir = "/srv/made-up"\ncolour = 1\n')
    assert now.sample and env["TIDEWATER_CONSOLE_PLUGINS_DIR"] == "/srv/made-up" and "colour is not a setting" in problem
    now, problem, env = place.start("", TIDEWATER_CONSOLE_MODE="sample", TIDEWATER_CONSOLE_PLUGINS_DIR="/srv/made-up")
    assert now.sample and env["TIDEWATER_CONSOLE_PLUGINS_DIR"] == "/srv/made-up" and "is empty" in problem


@pytest.mark.parametrize("text", [None, "# port = 21090\n", chr(0xFEFF) + "port = 21555\n"])
def test_no_file_only_remarks_or_an_editors_mark_is_not_damage(place, text):
    now, problem, _ = place.start(text)
    assert problem == "" and now.sample and now.port == (21555 if text and "21555" in text else 21090)


def test_no_settings_file_named_changes_nothing():
    env = {"TIDEWATER_CONSOLE_PORT": "21777"}
    assert F.start(env) == F.Started() and env == {"TIDEWATER_CONSOLE_PORT": "21777"}


def test_a_file_that_may_not_be_read(place):
    place.start(LIVE)
    place.file.unlink()
    place.file.mkdir()   # a folder: refused for everyone, root too
    now, problem, _ = place.start(None)
    assert now.product_name == "Harbour" and "cannot be read as settings (Is a directory)" in problem


def test_a_variable_still_wins_and_a_wrong_one_still_stops_the_start(place):
    place.start(LIVE)
    now, problem, _ = place.start("", TIDEWATER_CONSOLE_PORT="21666")
    assert now.port == 21666 and now.product_name == "Harbour" and "is empty" in problem
    with pytest.raises(S.SettingsError, match="TIDEWATER_CONSOLE_PORT and _SESSION_MINUTES must be whole numbers"):
        place.start(LIVE, TIDEWATER_CONSOLE_PORT="soon")
    with pytest.raises(S.SettingsError, match="settings.toml: it is empty.*TIDEWATER_CONSOLE_PORT"):
        place.start("", TIDEWATER_CONSOLE_PORT="soon")
    place.copy.unlink()
    with pytest.raises(S.SettingsError, match="cloud credentials"):   # never a sample beside a real account
        place.start("", AWS_PROFILE="made-up")
    with pytest.raises(S.SettingsError, match="Live mode needs"):
        place.start("", TIDEWATER_CONSOLE_MODE="live")


@pytest.mark.parametrize("copy", ["", "{", "[1]", '{"file": "/another/settings.toml", "settings": {"mode": "live"}}',
                                  '{"file": "FILE", "settings": [1]}', '{"file": "FILE", "settings": {"port": 1}}'])
def test_a_copy_that_is_damaged_too_or_another_files_is_not_used(place, copy):
    place.copy.write_text(copy.replace("FILE", str(place.file)))
    now, problem, _ = place.start("")
    assert now.sample and "has no last good settings" in problem


def test_a_copy_from_another_version_keeps_what_this_one_knows(place):
    place.copy.write_text(json.dumps({"file": str(place.file), "settings": {"mode": "sample", "port": "21888", "later": "x"}}))
    now, problem, env = place.start("")
    assert now.port == 21888 and "last good settings" in problem and "TIDEWATER_CONSOLE_LATER" not in env


def test_the_copy_is_its_owners_only_and_a_failed_one_is_one_log_line(place, caplog):
    place.start(LIVE)
    assert stat.S_IMODE(place.copy.stat().st_mode) == 0o600 and os.listdir(place.data) == [F.COPY]
    before = place.copy.stat().st_mtime_ns
    place.start(LIVE)
    assert place.copy.stat().st_mtime_ns == before   # nothing new: not written again
    place.copy.unlink()
    place.copy.mkdir()
    now, problem, _ = place.start(LIVE)
    assert now.port == 21555 and problem == "" and os.listdir(place.data) == [F.COPY]
    assert [r.getMessage() for r in caplog.records] == [f"the last good settings could not be kept in {place.copy} (Is a directory)"]


def test_a_portal_address_that_is_wrong_is_named(place):
    now, problem, _ = place.start(LIVE + 'install_aws_start_url = "portal"\n')
    assert now.mode == "live" and now.install_aws_start_url == "" and "install_aws_start_url must be your AWS access portal" in problem


# ------------------------------------------------------------------ the whole start, and the page


def test_the_command_starts_the_console_and_the_team_sees_the_line(place, monkeypatch, caplog, tmp_path):
    caplog.set_level(logging.INFO)
    monkeypatch.setattr(sys, "argv", ["tidewater-console"])
    monkeypatch.setattr(app_mod.logging, "basicConfig", lambda **kw: None)
    # No loops in the background, and no made-up tools: their folder is this test's own.
    monkeypatch.setattr(app_mod.catalog.Catalog, "start", lambda self: None)
    monkeypatch.setattr(U.Updates, "start", lambda self: None)

    def run(text):
        place.file.write_text(text)
        monkeypatch.setattr(entry.os, "environ", place.env(TIDEWATER_CONSOLE_PLUGINS_DIR=str(tmp_path / "plugins.d")))
        seen = {}
        monkeypatch.setattr(entry.uvicorn, "run", lambda target, **kw: seen.update(kw))
        entry.main()
        return seen["port"], TestClient(app_mod.app_factory(), base_url="http://127.0.0.1:21090")

    good = 'mode = "sample"\nport = 21555\nproduct_name = "Harbour"\nsample_tool = "off"\n'
    port, c = run(good)
    c.get("/signin/start")
    assert port == 21555 and "settings_problem" not in c.get("/api/v1/me").json() and place.copy.is_file()
    port, c = run(good.replace('"off"', '"of'))
    assert port == 21555 and "settings_problem" not in c.get("/api/v1/me").json()   # signed out: nothing is told
    c.get("/signin/start")
    me = c.get("/api/v1/me").json()
    assert me["product"] == {"name": "Harbour"}
    assert f"{place.file}: line 4 (sample_tool) is broken or half written" in me["settings_problem"]
    assert [r.getMessage() for r in caplog.records if "Settings file" in r.getMessage()] == [me["settings_problem"]]
    become(c, "jordan-lee")
    other = c.get("/api/v1/me").json()
    assert other["roles"] != ["tidewater_admin"] and "settings_problem" not in other


def test_settings_the_console_did_not_come_up_with_are_not_kept(place, monkeypatch):
    place.start(LIVE)
    kept = place.copy.read_text()

    def fails(**kw):
        raise S.SettingsError("no such certificate")
    monkeypatch.setattr(app_mod, "create_app", fails)
    place.start(LIVE.replace("made up", "/nowhere/idp.crt"), keep=False)
    with pytest.raises(S.SettingsError):
        app_mod.app_factory()
    assert place.copy.read_text() == kept


# ------------------------------------------------------------------ the choices on Settings > Updates


@pytest.mark.parametrize("text, words, left", [
    ("", "it is empty", {}),
    ('{"check": "of', "it is broken or half written", {}),
    ("[" * 3000, "it is broken or half written", {}),
    ("[1]", "it does not hold check and channel", {}),
    (b"\xff\xfe", "it is not plain text", {}),
    ('{"check": false, "channel": "stable"}', "check must be daily or off", {"channel": "stable"}),
    ('{"check": ["off"], "channel": 1}', "check must be daily or off (and 1 more)", {}),
    ('{"check": "daily", "colour": "red"}', "colour is not a setting", {"check": "daily"}),
])
def test_damaged_update_choices_keep_the_last_good_ones(tmp_path, text, words, left):
    f = tmp_path / "updates.json"
    raw = text if isinstance(text, bytes) else text.encode()

    def console():   # as after a restart
        return U.Updates({"console": "0.1.0"}, prefs_file=str(f), fetch=lambda url: pytest.fail("a check that is off was made"))
    f.write_bytes(raw)   # nothing to go back to: the usual choices
    assert console().prefs() == {"check": "daily", "channel": "stable", **left}
    assert "The usual choices are used" in console().view()["file_problem"]
    f.unlink()
    console().save({"check": "off", "channel": "edge"})
    assert console().view()["file_problem"] is None
    f.write_bytes(raw)
    u = console()
    assert u.prefs() == {"check": "off", "channel": "edge", **left}
    said = u.view()["file_problem"]
    assert said.startswith(f"Settings file {f}: {words}. ") and "last good choices" in said and "\n" not in said
    if u.prefs()["check"] == "off":
        assert u.refresh(force=True) is False
    assert f.read_bytes() == raw
    u.save({"channel": "edge"})
    assert u.view()["file_problem"] is None and json.loads(f.read_text()) == u.prefs()


def test_choices_edited_by_hand_are_the_last_good_ones_after_a_start(tmp_path):
    f = tmp_path / "updates.json"
    f.write_text('{"check": "off"}')
    U.Updates({}, prefs_file=str(f))
    f.write_text("")
    assert UP.read(f)[0] == {"check": "off"}


def test_choices_are_saved_where_no_copy_can_be(tmp_path):
    f = tmp_path / "updates.json"
    (tmp_path / "updates.json.last-good").mkdir()
    UP.write(f, {"check": "off"})
    assert UP.read(f) == ({"check": "off"}, "")
    f.unlink()
    f.mkdir()
    assert "could not be read (Is a directory)" in UP.read(f)[1]


# ------------------------------------------------------------------ the shared tag rules and naming patterns


@pytest.mark.parametrize("raw, words", [(b"", "is empty"), (b" \n", "is empty"), (b"\xff\xfe", "is not plain text"),
                                        (b"x = " + b"[" * 5000, "broken"), (b'version = "1', "broken")])
@pytest.mark.parametrize("rules, read, put", [(TR, TR.read_rules, {"rules": []}), (NR, NR.read_naming, {"patterns": {}})])
def test_damaged_shared_rules_are_said_and_a_save_mends_only_an_empty_file(tmp_path, rules, read, put, raw, words):
    f = tmp_path / "shared.toml"
    f.write_bytes(raw)
    app = FastAPI()
    app.include_router(rules.build_router(f, lambda r: {"id": "a", "name": "Ana Ruiz", "roles": ["tidewater_admin"]}, "tidewater_admin"))
    c = TestClient(app)
    at = "/api/v1/settings/" + ("tags" if rules is TR else "naming")
    doc = c.get(at).json()
    assert words in doc["problem"]
    r = c.put(at, json={**put, "base": doc["base"]})
    if raw.strip():   # not TOML: nobody can say what is in it, so it is never saved over
        assert NR.HELD in doc["problem"] and r.status_code == 422 and r.json()["error"] == doc["problem"]
        assert f.read_bytes() == raw
        return
    assert "Saving here writes a good file." in doc["problem"] and r.status_code == 200
    assert read(f)["problem"] is None
