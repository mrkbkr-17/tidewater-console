"""The console in sample mode, end to end in process: sign-in, who is looking, the stand-in tool through the
normal loader, the web app's addresses, and the settings rules."""

from __future__ import annotations

import os
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from tidewater_console import __version__
from tidewater_console import session
from tidewater_console.app import create_app
from tidewater_console.plugins.client import Caller
from tidewater_console.settings import SettingsError, load, session_key
from tidewater_console.signin.web import safe_next

KEY = b"k" * 40


def sample_console(tmp_path: Path, **env: str) -> TestClient:
    holder: dict[str, TestClient] = {}

    def transport(method, url, headers, body, timeout):
        parts = urlsplit(url)
        target = parts.path + (f"?{parts.query}" if parts.query else "")
        r = holder["c"].request(method, target, headers=headers, content=body)
        return r.status_code, r.content

    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>console</title>")
    (dist / "assets" / "app.js").write_text("console.log(1)")
    settings = load({"TIDEWATER_CONSOLE_WEB_DIR": str(dist), **env})
    app = create_app(settings, key=KEY, caller=Caller(transport, timeout=1), folder=tmp_path / "plugins.d")
    holder["c"] = TestClient(app, base_url="http://127.0.0.1:21090")
    return holder["c"]


def become(c: TestClient, person: str) -> None:
    """Signed in as the sample's made-up admin (sam-rivera), or as somebody who is no admin. Nobody gets such a sign-in from the console:
    it is made here, for the tests that the addresses and the made-up tools refuse by themselves."""
    c.cookies.clear()
    if person == "sam-rivera":
        c.get("/signin/start")
    else:
        c.cookies.set(session.COOKIE, c.app.state.sessions.issue(person, person.replace("-", " ").title(), ["reader"], 3600))
    assert c.get("/api/v1/me").json()["person"]["id"] == person


def test_nothing_without_sign_in(tmp_path):
    c = sample_console(tmp_path)
    assert c.get("/healthz").json()["mode"] == "sample"
    assert c.get("/api/v1/me").status_code == 401
    assert c.get("/api/v1/plugins").status_code == 401


def test_sample_sign_in_and_the_stand_in_tool(tmp_path):
    c = sample_console(tmp_path)
    r = c.get("/signin/start", params={"next": "/app/services"}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/app/services"
    me = c.get("/api/v1/me").json()
    assert me["person"]["name"] == "Sam Rivera" and me["roles"] == ["tidewater_admin"] and me["sample"] is True
    assert me["team_role"] == "tidewater_admin" and me["product"] == {"name": "Tidewater"}
    doc = c.get("/api/v1/plugins").json()
    assert [p["id"] for p in doc["plugins"]] == ["ec2", "glue", "lamps", "ledger", "redshift"] and {r["state"] for r in doc["registered"]} == {"ok"}
    assert c.get("/api/v1/plugins/needs").json()["total"] == 1
    assert c.get("/api/v1/plugins/now").json()["lines"][0]["line"] == "1 of 3 lamps off."
    # Plan, then apply, through the loader to the stand-in tool.
    plan = c.post("/api/v1/plugins/lamps/plan", json={"action": "switch", "lamp": "hall", "on": True}).json()
    assert c.post("/api/v1/plugins/lamps/apply", json={"plan": plan["plan"]}).json()["status"] == "done"
    assert c.get("/api/v1/plugins/now").json()["lines"][0]["line"] == "All lamps on."
    # The token file the console wrote is owner-only.
    tok = tmp_path / "plugins.d" / ".lamps.token"
    assert oct(os.stat(tok).st_mode & 0o777) == "0o600"


def test_the_stand_in_tool_refuses_calls_without_the_console(tmp_path):
    c = sample_console(tmp_path)
    assert c.get("/sample-tool/v1/plugin.json").status_code == 200  # the manifest is open
    assert c.get("/sample-tool/v1/pages/lamps").status_code == 401
    assert c.post("/sample-tool/v1/apply", json={"plan": {"action": "remove", "lamp": "hall"}}).status_code == 401


def test_the_sample_has_one_made_up_admin_and_sign_out(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    me = c.get("/api/v1/me").json()
    assert (me["person"]["name"], me["roles"]) == ("Sam Rivera", ["tidewater_admin"])
    for method, path in (("GET", "/signin/sample/people"), ("POST", "/signin/sample/switch")):
        assert c.request(method, path, json={"person_id": "jordan-lee"}).status_code in (404, 405)
    become(c, "jordan-lee")
    doc = c.get("/api/v1/plugins").json()
    assert "registered" not in doc and doc["plugins"] == []
    assert c.get("/api/v1/plugins/now").json() == {"lines": []}
    out = c.post("/signin/sign-out").json()
    assert out == {"signed_out": True, "next": "/signin/signed-out"}
    assert c.get("/api/v1/me").status_code == 401
    assert "signed out" in c.get("/signin/signed-out").text


def test_changes_from_another_site_are_refused(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    r = c.post("/api/v1/plugins/lamps/plan", json={"action": "switch", "lamp": "hall", "on": True},
               headers={"Origin": "https://elsewhere.example"})
    assert r.status_code == 403
    ok = c.post("/api/v1/plugins/lamps/plan", json={"action": "switch", "lamp": "hall", "on": True},
                headers={"Origin": "http://127.0.0.1:21090"})
    assert ok.status_code == 200


def test_web_app_addresses(tmp_path):
    c = sample_console(tmp_path)
    assert c.get("/", follow_redirects=False).headers["location"] == "/app/"
    assert "console" in c.get("/app/").text
    assert "console" in c.get("/app/p/lamps/lamps").text  # one page app: any route gets index.html
    assert c.get("/app/assets/app.js").text == "console.log(1)"
    for sneaky in ("/app/../../etc/passwd", "/app/%2e%2e/%2e%2e/etc/passwd", "/app/..%2f..%2fetc/passwd"):
        assert "root:" not in c.get(sneaky).text  # never a file outside the app
    assert c.get("/app/theme.css").headers["content-type"].startswith("text/css")


def test_next_stays_on_this_console():
    assert safe_next("/app/services") == "/app/services"
    for bad in ("https://evil.example/app", "//evil.example/app", "/elsewhere", "", None, "/app\\..\\x"):
        assert safe_next(bad) == "/app/"


def test_sessions_cannot_be_altered_and_end():
    v = session.make(KEY, "sam", "Sam", ["tidewater_admin"], 60, now=1000)
    assert session.read(KEY, v, now=1010)["roles"] == ["tidewater_admin"]
    assert session.read(KEY, v, now=1061) is None
    assert session.read(b"x" * 40, v, now=1010) is None
    head, body, sig = v.split(".")
    import base64
    import json
    doc = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    doc["roles"] = ["owner_of_everything"]
    forged = base64.urlsafe_b64encode(json.dumps(doc).encode()).rstrip(b"=").decode()
    assert session.read(KEY, f"{head}.{forged}.{sig}", now=1010) is None


def test_sample_mode_refuses_real_settings_and_credentials():
    with pytest.raises(SettingsError, match="real sign-in settings"):
        load({"TIDEWATER_CONSOLE_SAML_IDP_SSO_URL": "https://idp.example/start"})
    with pytest.raises(SettingsError, match="cloud credentials"):
        load({"AWS_PROFILE": "someone"})
    assert load({}).sample


def test_live_mode_needs_its_identity_provider_and_admin_group():
    with pytest.raises(SettingsError) as e:
        load({"TIDEWATER_CONSOLE_MODE": "live"})
    assert "TIDEWATER_CONSOLE_SAML_IDP_SSO_URL" in str(e.value) and "TIDEWATER_CONSOLE_ADMIN_GROUP" in str(e.value)
    with pytest.raises(SettingsError, match="one of sample, live"):
        load({"TIDEWATER_CONSOLE_MODE": "open"})


def test_settings_in_plain_words():
    s = load({"TIDEWATER_CONSOLE_GROUP_ROLES": "readers=reader, more=operators",
              "TIDEWATER_CONSOLE_OTHER_SCREENS": "Gateway|https://gw.example/ui", "TIDEWATER_CONSOLE_TEAM_ROLE": "operators"})
    assert s.group_roles == {"readers": ["reader"], "more": ["operators"]}
    assert s.other_screens == [{"label": "Gateway", "url": "https://gw.example/ui"}]
    assert s.roles_for(["readers", "strangers"]) == [] and s.roles_for(["more"]) == ["operators"] and s.unknown_roles() == ["reader"]
    with pytest.raises(SettingsError, match="group=role"):
        load({"TIDEWATER_CONSOLE_GROUP_ROLES": "readers"})
    with pytest.raises(SettingsError, match="Label"):
        load({"TIDEWATER_CONSOLE_OTHER_SCREENS": "javascript:alert(1)"})


def test_the_session_key_is_made_owner_only(tmp_path):
    p = tmp_path / "k" / "session.key"
    key = session_key(str(p))
    assert len(key) >= 32 and oct(os.stat(p).st_mode & 0o777) == "0o600"
    assert session_key(str(p)) == key
    os.chmod(p, 0o644)
    with pytest.raises(SettingsError, match="owner only"):
        session_key(str(p))


def test_about_bad_set_keeps_console_available(tmp_path):
    bad = tmp_path / "active.json"
    bad.write_text("{not a set")
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_RELEASE_SET_FILE=str(bad))
    c.get("/signin/start", follow_redirects=False)
    assert "problem" in c.get("/api/v1/me").json()["about"]


def test_about_before_the_first_update_has_no_problem(tmp_path):
    """The set file is named but not written yet: nothing is wrong, so About does not warn."""
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_RELEASE_SET_FILE=str(tmp_path / "release" / "active.json"))
    c.get("/signin/start", follow_redirects=False)
    assert c.get("/api/v1/me").json()["about"] == {"console": __version__}
