"""The console's own edges, offline with made-up data: how it starts, its settings refusals, the stand-in tool's
refusals and the shared tag and naming files' refusals (raises the server's line coverage)."""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import __main__ as entry
from tidewater_console import app as app_mod
from tidewater_console import naming_rules as NR
from tidewater_console import sample
from tidewater_console import tag_rules as TR
from tidewater_console.plugins.client import PERSON_HEADER, sign_person
from tidewater_console.settings import Settings, SettingsError, load, session_key

from test_console import KEY, sample_console


# ------------------------------------------------------------------ starting the console


def test_the_command_runs_the_console(monkeypatch):
    ran: dict = {}
    monkeypatch.setattr(entry.uvicorn, "run", lambda target, **kw: ran.update(target=target, **kw))
    monkeypatch.setattr(sys, "argv", ["tidewater-console"])
    monkeypatch.setenv("TIDEWATER_CONSOLE_PORT", "21555")
    for k in ("TIDEWATER_CONSOLE_HOST", "AWS_PROFILE", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.delenv(k, raising=False)
    entry.main()
    assert ran["target"] == "tidewater_console.app:app_factory" and ran["factory"] is True
    assert ran["host"] == "127.0.0.1" and ran["port"] == 21555


def test_python_dash_m_runs_the_console(monkeypatch):
    import runpy
    ran = []
    monkeypatch.setattr(entry.uvicorn, "run", lambda target, **kw: ran.append(target))
    monkeypatch.setattr(sys, "argv", ["tidewater-console"])
    for k in ("AWS_PROFILE", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.delenv(k, raising=False)
    runpy.run_module("tidewater_console", run_name="__main__")
    assert ran == ["tidewater_console.app:app_factory"]


def test_the_factory_starts_the_tool_list(monkeypatch):
    seen = {}
    monkeypatch.setattr(app_mod, "create_app", lambda **kw: seen.update(kw) or "app")
    monkeypatch.setattr(app_mod.settings_file, "started", app_mod.settings_file.Started())
    assert app_mod.app_factory() == "app" and isinstance(seen.pop("settings"), Settings)
    assert seen == {"start_catalog": True, "settings_problem": "", "sample_roles": False}


def test_the_web_app_folder_defaults_beside_the_package():
    d = app_mod.web_dir(Settings())
    assert d.name in ("web", "dist")
    assert app_mod.web_dir(Settings(web_dir="~/built")) == Path("~/built").expanduser()


def test_sample_mode_without_a_plugins_folder_uses_a_temporary_one(tmp_path, monkeypatch):
    missing = tmp_path / "not-there"
    monkeypatch.setattr(app_mod, "plugins_dir", lambda: missing)
    started = []
    monkeypatch.setattr(app_mod.catalog.Catalog, "start", lambda self: started.append(True))
    app = app_mod.create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), key=KEY, start_catalog=True)
    assert started == [True]
    assert not missing.exists()
    reg = app.state.plugins
    folder = reg.folder if hasattr(reg, "folder") else None
    assert folder is None or "tidewater-console-sample-" in str(folder)
    assert app.state.sample_tool is not None


def test_sample_mode_makes_and_uses_a_plugins_folder_that_was_named(tmp_path, monkeypatch):
    named = tmp_path / "named" / "plugins.d"
    monkeypatch.setenv("TIDEWATER_CONSOLE_PLUGINS_DIR", str(named))
    app = app_mod.create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), key=KEY)
    assert app.state.plugins.folder == named
    assert (named / "lamps.json").exists()


def test_live_mode_wires_the_teams_aws_sign_in(tmp_path):
    from fake_idp import FakeClock, FakeIdP
    from datetime import datetime, timezone
    idp = FakeIdP(FakeClock(datetime.now(timezone.utc)))
    s = load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path),
              "TIDEWATER_CONSOLE_INSTALL_AWS_START_URL": "https://example.awsapps.com/start",
              "TIDEWATER_CONSOLE_INSTALL_AWS_REGION": "eu-west-2"})
    app = app_mod.create_app(s, key=KEY, folder=None)
    signin = app.state.team_aws.signin("Tidewater")
    assert signin.start_url == "https://example.awsapps.com/start" and signin.region == "eu-west-2"


def test_the_web_app_not_built_says_so(tmp_path):
    c = sample_console(tmp_path)
    os.remove(tmp_path / "dist" / "index.html")
    r = c.get("/app/")
    assert r.status_code == 503 and "not built" in r.json()["error"]
    assert c.get("/app/theme.css").headers["content-type"].startswith("text/css")
    assert c.get("/", follow_redirects=False).headers["location"] == "/app/"


# ------------------------------------------------------------------ settings refusals


@pytest.mark.parametrize("env, words", [
    ({"TIDEWATER_CONSOLE_PORT": "eighty"}, "whole numbers"),
    ({"TIDEWATER_CONSOLE_SESSION_MINUTES": "1"}, "between 5 and 1440"),
    ({"TIDEWATER_CONSOLE_SESSION_MINUTES": "99999"}, "between 5 and 1440"),
    ({"TIDEWATER_CONSOLE_TEAM_ROLE": "Admins!"}, "lower case letters"),
    ({"TIDEWATER_CONSOLE_ENTRA_CLIENT_ID": "x"}, "real sign-in settings"),
])
def test_settings_that_cannot_work_are_refused_in_plain_words(env, words):
    with pytest.raises(SettingsError, match=words):
        load(env)


def test_live_install_sign_in_must_be_a_real_portal_address():
    from fake_idp import FakeClock, FakeIdP
    from datetime import datetime, timezone
    idp = FakeIdP(FakeClock(datetime.now(timezone.utc)))
    with pytest.raises(SettingsError, match="access portal"):
        load({**idp.env(), "TIDEWATER_CONSOLE_INSTALL_AWS_START_URL": "http://portal.example"})
    with pytest.raises(SettingsError, match="AWS region"):
        load({**idp.env(), "TIDEWATER_CONSOLE_INSTALL_AWS_START_URL": "https://example.awsapps.com/start",
              "TIDEWATER_CONSOLE_INSTALL_AWS_REGION": "moon"})


def test_a_short_session_key_is_refused(tmp_path):
    p = tmp_path / "session.key"
    p.write_text("short\n")
    os.chmod(p, 0o600)
    with pytest.raises(SettingsError, match="too short"):
        session_key(str(p))


# ------------------------------------------------------------------ the stand-in tool


def lamps_client(state=None):
    state = state or sample.Lamps()
    app = FastAPI()
    app.include_router(sample.tool_router(state, "secret-for-tests", "http://127.0.0.1/x"), prefix="/t")
    return state, TestClient(app)


def signed(state, aud=None, exp=120):
    return {PERSON_HEADER: sign_person("secret-for-tests", "sam-rivera", "Sam Rivera", ["tidewater_admin"], aud or state.tool_id)}


def test_every_stand_in_call_needs_the_console_header():
    _, c = lamps_client()
    calls = [("GET", "/t/v1/status"), ("GET", "/t/v1/needs"), ("POST", "/t/v1/needs/off:hall/answer"),
             ("GET", "/t/v1/agents"), ("GET", "/t/v1/pages/lamps"), ("POST", "/t/v1/pages/chat/send"),
             ("GET", "/t/v1/settings"), ("PUT", "/t/v1/settings"), ("GET", "/t/v1/forms/lamp"),
             ("POST", "/t/v1/plan"), ("POST", "/t/v1/apply")]
    for method, path in calls:
        r = c.request(method, path, json={})
        assert r.status_code == 401 and r.json()["message"] == "Sign in through the console.", path
    assert c.get("/t/v1/health").json() == {"ok": True}


def test_the_stand_in_reads_only_its_own_fresh_header():
    s = sample.Lamps()
    good = signed(s)[PERSON_HEADER]
    assert sample.read_person("secret-for-tests", good, s.tool_id)["id"] == "sam-rivera"
    assert sample.read_person("secret-for-tests", good, "garden") is None
    assert sample.read_person("other-secret", good, s.tool_id) is None
    assert sample.read_person("secret-for-tests", "v2.a.b", s.tool_id) is None
    assert sample.read_person("secret-for-tests", good, s.tool_id, now=10**12) is None
    assert sample.read_person("secret-for-tests", None, s.tool_id) is None
    import base64, hashlib, hmac
    body = "!!notbase64json"
    sig = base64.urlsafe_b64encode(hmac.new(b"secret-for-tests", f"v1.{body}".encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    assert sample.read_person("secret-for-tests", f"v1.{body}.{sig}", s.tool_id) is None


def test_stand_in_pages_and_forms_that_do_not_exist():
    s, c = lamps_client()
    h = signed(s)
    assert c.get("/t/v1/pages/nothing", headers=h).status_code == 404
    assert c.get("/t/v1/forms/other", headers=h).status_code == 404
    assert c.get("/t/v1/forms/lamp", headers=h).json()["kind"] == "form"
    assert c.get("/t/v1/pages/agents/lamp-check/runs/nightly", headers=h).json()["running"] is False
    assert c.get("/t/v1/pages/agents/lamp-check/runs/now", headers=h).json()["running"] is True
    assert c.get("/t/v1/pages/agents/lamp-check/runs/other", headers=h).status_code == 404
    assert c.get("/t/v1/agents", headers=h).json()["agents"][0]["tone"] == "attention"


def test_stand_in_needs_answers():
    s, c = lamps_client()
    h = signed(s)
    r = c.post("/t/v1/needs/off:hall/answer", headers=h, json={"choice": "on"}).json()
    assert r["status"] == "plan" and r["plan"] == {"action": "switch", "lamp": "hall", "on": True}
    assert c.post("/t/v1/needs/off:hall/answer", headers=h, json={"choice": "later"}).json() == {"status": "snoozed"}
    assert c.get("/t/v1/needs", headers=h).json()["items"] == []
    # A setting that was never asked for is not open: refused (410), not applied; so is a lamp answered already.
    r = c.post("/t/v1/needs/settings:backup_region/answer", headers=h, json={"choice": "yes"})
    assert r.status_code == 410 and r.json() == {"message": "This question is no longer open."}
    assert c.post("/t/v1/needs/off:hall/answer", headers=h, json={"choice": "on"}).status_code == 410


def test_stand_in_settings_refusals_and_a_region_that_waits():
    s, c = lamps_client()
    h = signed(s)
    base = c.get("/t/v1/settings", headers=h).json()["base"]
    bad = c.put("/t/v1/settings", headers=h, json={"base": base, "section": "house", "values": {"brightness": "loud"}})
    assert bad.status_code == 422
    night = c.put("/t/v1/settings", headers=h, json={"base": base, "section": "house", "values": {"night_mode": True}})
    assert night.status_code == 422 and night.json()["problems"] == {"brightness": "at most 60 with night mode on"}
    stale = c.put("/t/v1/settings", headers=h, json={"base": "rev-0", "section": "house", "values": {"brightness": 50}})
    assert stale.status_code == 409
    moved = c.put("/t/v1/settings", headers=h, json={"base": base, "section": "backups", "values": {"backup_region": "eu-west-1"}}).json()
    assert moved["message"].startswith("Saved. Nothing moves") and "backup_region" in moved["waiting"]
    # Asking for the region it already has drops the wait.
    same = c.put("/t/v1/settings", headers=h, json={"base": moved["base"], "section": "backups", "values": {"backup_region": "eu-west-2"}}).json()
    assert same["waiting"] == {} and same["message"] == "Saved."
    again = c.put("/t/v1/settings", headers=h, json={"base": same["base"], "section": "backups", "values": {"backup_region": "us-east-1"}}).json()
    done = c.post("/t/v1/needs/settings:backup_region/answer", headers=h, json={"choice": "yes"}).json()
    assert done["status"] == "done" and s.settings["backup_region"] == "us-east-1" and again["waiting"]
    # No keeps them where they are; the question is then closed.
    c.put("/t/v1/settings", headers=h, json={"base": c.get("/t/v1/settings", headers=h).json()["base"], "section": "backups",
                                              "values": {"backup_region": "eu-west-1"}})
    kept = c.post("/t/v1/needs/settings:backup_region/answer", headers=h, json={"choice": "no"}).json()
    assert kept == {"status": "dropped"} and s.settings["backup_region"] == "us-east-1"
    assert c.post("/t/v1/needs/settings:backup_region/answer", headers=h, json={"choice": "no"}).status_code == 410


def test_stand_in_chat_refusals():
    s, c = lamps_client()
    h = signed(s)
    r = c.post("/t/v1/pages/chat/send", headers=h, json={"card": "ask-bulbs", "choice": 9})
    assert r.status_code == 422
    r = c.post("/t/v1/pages/chat/send", headers=h, json={"card": "ask-bulbs", "text": "Smart ones"})
    assert r.status_code == 200 and r.json()["reply"] == "Noted: Smart ones. The next order will use it."
    assert c.post("/t/v1/pages/chat/send", headers=h, json={"card": "ask-bulbs", "choice": 1}).status_code == 404


def test_stand_in_plan_and_apply_refusals():
    s, c = lamps_client()
    h = signed(s)
    plan = lambda body: c.post("/t/v1/plan", headers=h, json=body)  # noqa: E731
    apply = lambda body: c.post("/t/v1/apply", headers=h, json=body)  # noqa: E731
    assert plan({"action": "create", "fields": {"room": "two words"}}).json()["problems"]["room"] == "one word, letters only"
    assert plan({"action": "create", "fields": {"room": "Hall"}}).json()["problems"]["room"] == "that room has a lamp already"
    assert plan({"action": "switch", "lamp": "attic"}).status_code == 404
    assert plan({"action": "dance", "lamp": "hall"}).json()["message"] == "Unknown change."
    made = plan({"action": "create", "fields": {"room": "attic", "tags": [{"key": "Room", "value": "attic"}, {"key": "colour", "value": "warm"}]}}).json()
    assert made["summary"][-1] == "3. Tag it: colour=warm"
    assert apply({"plan": made["plan"]}).json()["status"] == "done" and s.lamps["attic"]["on"]
    off = plan({"action": "switch", "lamp": "attic", "on": False}).json()
    assert apply({"plan": off["plan"]}).status_code == 200 and not s.lamps["attic"]["on"]
    rm = plan({"action": "remove", "lamp": "attic"}).json()
    assert rm["confirm_name"] == "attic"
    assert apply({"plan": rm["plan"], "confirm": "nope"}).status_code == 422 and "attic" in s.lamps
    assert apply({"plan": rm["plan"], "confirm": "attic"}).status_code == 200 and "attic" not in s.lamps
    assert apply({"plan": {"action": "remove", "lamp": "attic"}}).json()["message"].startswith("That lamp is gone")


# ------------------------------------------------------------------ the shared tag and naming files


@pytest.mark.parametrize("items, field, words", [
    ("Owner", None, "as a list"),
    ([{"key": f"K{n}"} for n in range(TR.MAX_RULES + 1)], None, "At most"),
    (["Owner"], "rules.0", "Each rule has"),
    ([{"key": ""}], "rules.0.key", "Give the tag a key"),
    ([{"key": "K" * (TR.MAX_KEY + 1)}], "rules.0.key", "at most"),
    ([{"key": "aws:owner"}], "rules.0.key", "kept by AWS"),
    ([{"key": "bad*key"}], "rules.0.key", "A key may use"),
    ([{"key": "Owner"}, {"key": "Owner"}], "rules.1.key", "twice"),
    ([{"key": "Owner", "rule": "maybe"}], "rules.0.rule", "required or suggested"),
    ([{"key": "Owner", "values": [1]}], "rules.0.values", "words"),
    ([{"key": "Owner", "values": ["v" * (TR.MAX_VALUE + 1)]}], "rules.0.values", "at most"),
    ([{"key": "Owner", "values": ["bad*value"]}], "rules.0.values", "a value may use"),
    ([{"key": "Owner", "values": [f"v{n}" for n in range(TR.MAX_VALUES + 1)]}], "rules.0.values", "allowed values"),
    ([{"key": "Owner", "help": "two\nlines"}], "rules.0.help", "one line"),
])
def test_tag_rules_refusals_name_the_field(items, field, words):
    with pytest.raises(TR.RulesError) as e:
        TR.check_rules(items)
    if field:
        assert words in e.value.fields[field]
    else:
        assert words in str(e.value)


def test_tag_rules_empty_and_repeated_values_are_dropped():
    assert TR.check_rules([{"key": "Env", "values": "dev, ,dev\nprod"}])[0]["values"] == ["dev", "prod"]


def test_tag_rules_file_of_another_version_or_unreadable(tmp_path):
    p = tmp_path / "tags.toml"
    p.write_text("version = 2\n")
    assert "version 1" in TR.read_rules(p)["problem"]
    d = tmp_path / "a-folder.toml"
    d.mkdir()
    doc = TR.read_rules(d)
    assert doc["base"] == "unreadable" and "could not be read" in doc["problem"]


@pytest.mark.parametrize("rules_or_naming", ["tags", "naming"])
def test_shared_file_saves_refuse_bad_bodies_and_say_when_writing_fails(tmp_path, rules_or_naming):
    from test_tag_rules import signed_in as tags_in
    from test_naming_rules import signed_in as naming_in
    c = (tags_in if rules_or_naming == "tags" else naming_in)(tmp_path)
    url = f"/api/v1/settings/{rules_or_naming}"
    assert c.put(url, content=b"not json", headers={"content-type": "application/json"}).status_code == 400
    assert c.put(url, json=["a list"]).status_code == 400
    base = c.get(url).json()["base"]
    cfg = tmp_path / "cfg"
    cfg.mkdir(exist_ok=True)
    os.chmod(cfg, 0o500)
    try:
        body = {"base": base, "rules": [{"key": "Owner"}]} if rules_or_naming == "tags" else \
            {"base": base, "patterns": {"s3": "{scope}-{environment}-{code}"}}
        r = c.put(url, json=body)
    finally:
        os.chmod(cfg, 0o700)
    assert r.status_code == 500 and "could not be written" in r.json()["error"]


@pytest.mark.parametrize("pattern, words", [
    ("   ", "Give the S3 bucket pattern"),
    ("{scope}-" + "x" * NR.MAX_PATTERN, "at most"),
    ("{scope}-{colour}-{code}", "not {colour}"),
    ("{scope}-{code}-{", "Write each part as {name}"),
    ("{environment}-{code}", "says who it is for"),
    ("{scope}-{environment}", "names stay apart"),
    ("{scope}_{code}", "may hold only"),
])
def test_naming_pattern_refusals(pattern, words):
    assert words in NR.pattern_problem(NR.BY_KEY["s3"], pattern)


def test_naming_patterns_refusals_name_the_service():
    with pytest.raises(NR.NamingError, match="object"):
        NR.check_patterns(["s3"])
    with pytest.raises(NR.NamingError) as e:
        NR.check_patterns({"dynamo": "{scope}", "s3": 7})
    assert "not a service" in e.value.fields["patterns.dynamo"] and "is text" in e.value.fields["patterns.s3"]
    assert NR.check_patterns({"s3": None, "redshift_schema": " {scope}_{environment} "}) == {"redshift_schema": "{scope}_{environment}"}


def test_naming_file_of_another_version_extra_settings_or_unreadable(tmp_path):
    p = tmp_path / "naming.toml"
    p.write_text("version = 2\n")
    assert "version 1" in NR.read_naming(p)["problem"]
    p.write_text('[s3]\npattern = "{scope}-{code}"\nmax = 3\n')
    assert "holds one setting" in NR.read_naming(p)["problem"]
    d = tmp_path / "folder.toml"
    d.mkdir()
    doc = NR.read_naming(d)
    assert doc["base"] == "unreadable" and "could not be read" in doc["problem"]


def test_live_naming_file_defaults_to_the_shared_place():
    assert NR.file_for("", sample=False) == Path(NR.DEFAULT_FILE).expanduser()
