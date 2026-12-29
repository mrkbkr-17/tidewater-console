"""A signed-in person with no console role reaches no tool, on the server. They used to
get every tab "for everyone", and could plan and apply a change. Also the header's "team" claim, which tells a tool who
holds the console's team role. Offline: a made-up tool, made-up people, a fake identity provider."""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from test_console import become, sample_console
from test_sessions import walk
from tidewater_console import session
from tidewater_console.app import create_app
from tidewater_console.firstrun import kdf
from tidewater_console.plugins.api import NOT_PLUGGED_IN
from tidewater_console.plugins.client import PERSON_HEADER, Caller
from tidewater_console.settings import load

KEY = b"n" * 40
BASE = "https://console.test"
PASSWORD = "four unrelated words here"


def tab(key: str, kind: str = "summary") -> dict[str, Any]:
    return {"key": key, "label": key.title(), "who": ["everyone"], "page": {"kind": kind, "source": f"/v1/pages/{key}"}}


MANIFEST = {"contract": "v1", "id": "harbor", "name": "Harbor", "version": "1.0.0", "tabs": [tab("boats"), tab("talk", "chat"), tab("ask", "query")],
            "now_checks": [{"key": "tide", "label": "Tide"}], "agents": [{"key": "watch", "label": "Watch"}],
            "settings": {"sections": [{"key": "main", "label": "Main", "fields": [
                {"key": "berths", "label": "Berths", "kind": "number", "default": 4}]}]}}


class Harbor:
    """A tool that says yes to whatever reaches it, and keeps who was named in each signed call."""

    def __init__(self) -> None:
        self.asked: list[tuple[str, str, dict[str, Any]]] = []

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        path = urlsplit(url).path
        if path == "/v1/plugin.json":
            return 200, json.dumps(MANIFEST).encode()
        part = headers[PERSON_HEADER].split(".")[1]
        self.asked.append((method, path, json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))))
        return 200, json.dumps({"kind": "summary", "title": "Boats", "items": [], "agents": [], "status": "done",
                                "line": "High tide", "values": {}}).encode()


def plug_in(tmp_path: Path) -> Path:
    folder, token = tmp_path / "plugins.d", tmp_path / "harbor.token"
    folder.mkdir()
    token.write_text("made-up-token-" + "h" * 40)
    token.chmod(0o600)
    (folder / "harbor.json").write_text(json.dumps({"id": "harbor", "base_url": "http://harbor.test", "token_file": str(token)}))
    return folder


@pytest.fixture()
def world(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    tool = Harbor()
    settings = load({**FakeIdP(FakeClock()).env(), "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on",
                     "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path),
                     "TIDEWATER_CONSOLE_TAGS_FILE": str(tmp_path / "tags.toml"),
                     "TIDEWATER_CONSOLE_NAMING_FILE": str(tmp_path / "naming.toml")})
    app = create_app(settings, key=KEY, folder=plug_in(tmp_path), caller=Caller(tool, timeout=1))
    # The sign-in lets nobody without a role in, and a kept one counts no longer (tests/test_users_roles.py). Here that door is held open, as
    # each address has to refuse them by itself too: people of End user services do have a sign-in.
    app.state.people.lands = lambda groups, on: "console"
    return app, tool


def ask(app: Any, roles: list[str], method: str, path: str, **kw: Any):
    c = TestClient(app, base_url=BASE, follow_redirects=False)
    # What is in the cookie as roles counts for nothing in a live console: the groups do.
    c.cookies.set(session.COOKIE, app.state.sessions.issue("u-kai", "Kai", roles, 600, [GROUP.get(r, r) for r in roles]))
    return c.request(method, path, **kw)


GROUP = {"tidewater_admin": "console-admins", "reader": "readers"}  # the group that gives it (fake_idp.py, settings)
FILLED = {"{pid}": "harbor", "{key:path}": "boats", "{key}": "boats", "{tab}": "talk", "{item}": "one", "{tool}": "harbor",
          "{step}": "one", "{iid}": "one", "{name}": "one", "{path:path}": "first", "{call:path}": "download", "{one}": "one", "{part}": "page",
          "{kind}": "one", "{what}": "pin", "{landing}": "one", "{rest:path}": "one", "{call}": "check", "{run}": "one", "{plan}": "one"}
BODY = {"choice": "yes", "plan": {"a": 1}, "fields": {}}
OWN_BODY = {"/api/v1/plugins/{pid}/chat/{tab}": {"message": "hello"}, "/api/v1/setup/help": {"topic": "code"}, "/api/v1/plugins/{pid}/query/{call}": {"text": "x"},
            "/api/v1/plugins/{pid}/settings": {"section": "main", "values": {"berths": 5}}}

# What answers a person with no role with a 2xx, and why it may. Everything else has to refuse them (or send them on to
# another page). A new route fails here until someone has decided which of the two it is.
STILL_WORKS = {
    ("GET", "/healthz"), ("GET", "/v1/console.json"),                      # for anyone, signed in or not
    ("GET", "/api/v1/me"), ("POST", "/signin/sign-out"), ("GET", "/signin/signed-out"),
    ("GET", "/api/v1/plugins"), ("GET", "/api/v1/plugins/needs"),          # empty lists: see EMPTY
    ("GET", "/api/v1/plugins/now"), ("GET", "/api/v1/plugins/agents"),
    ("GET", "/api/v1/plugins/pages"),                                      # a line for each page asked, each a refusal
    ("GET", "/api/v1/catalog"), ("GET", "/api/v1/setup"),                  # nothing about the setup: see EMPTY
    ("GET", "/signin/setup"), ("GET", "/start"), ("GET", "/signin/local"), ("POST", "/signin/local"),  # setup and sign-in
    ("POST", "/api/v1/setup/help"),                                        # a fixed text to copy; names no tool here
    ("GET", "/app/theme.css"), ("GET", "/app/plain.css"),
}
EMPTY = {"/api/v1/plugins": {"plugins": [], "waiting": 0}, "/api/v1/plugins/needs": {"items": [], "total": 0, "not_answering": []},
         "/api/v1/plugins/now": {"lines": []}, "/api/v1/plugins/agents": {"rows": []},
         "/api/v1/catalog": {"tools": [], "source": "off", "checked_at": None},
         "/api/v1/setup": {"owner": False, "owner_name": "", "pass": False, "authenticator": None}}


def every_route(app: Any) -> list[tuple[str, str, str]]:
    """(method, the route as written, an address of it) for every route of the console."""
    out = []
    for r in walk(app.routes):
        path = r.path
        for name, value in FILLED.items():
            path = path.replace(name, value)
        assert "{" not in path, f"{r.path}: say in FILLED what goes in its address"
        out += [(m, r.path, path) for m in sorted(r.methods - {"HEAD", "OPTIONS"})]
    return out


def walked(app: Any, roles: list[str]) -> dict[tuple[str, str], Any]:
    return {(m, route): ask(app, roles, m, path, params={"ask": "harbor/pages/boats"} if route.endswith("/plugins/pages") else None,
                            json=None if m == "GET" else OWN_BODY.get(route, BODY)) for m, route, path in every_route(app)}


def test_no_route_of_the_console_lets_a_person_with_no_role_reach_a_tool(world):
    app, tool = world
    got = walked(app, [])
    assert tool.asked == []  # not one call for them, by any route
    assert {k for k, r in got.items() if r.is_success} - STILL_WORKS == set()
    assert not [k for k, r in got.items() if r.status_code >= 500 and k != ("GET", "/app/{path:path}")]  # (no web app built here)
    for path, want in EMPTY.items():
        assert got["GET", path].json() == want
    for (method, path), r in got.items():
        if path.startswith("/api/v1/plugins/{pid}/"):
            assert r.status_code == 404 and r.json() == {"error": NOT_PLUGGED_IN}, path
    assert json.loads(got["GET", "/api/v1/plugins/pages"].text) == {"n": 0, "status": 404, "body": {"error": NOT_PLUGGED_IN}}


def test_the_same_walk_as_the_admin_does_reach_the_tool(world):
    """So that the walk above proves something: its addresses are real ones."""
    app, tool = world
    walked(app, ["tidewater_admin"])
    assert {(m, p) for m, p, _ in tool.asked} >= {
        ("GET", "/v1/needs"), ("POST", "/v1/needs/one/answer"), ("GET", "/v1/status"), ("GET", "/v1/agents"), ("GET", "/v1/pages/boats"),
        ("GET", "/v1/forms/boats"), ("POST", "/v1/plan"), ("POST", "/v1/apply"), ("POST", "/v1/pages/talk/send"),
        ("GET", "/v1/settings"), ("PUT", "/v1/settings"), ("POST", "/v1/files/download"), ("PUT", "/v1/files/upload/part"),
        ("POST", "/v1/query/check"), ("GET", "/v1/query/runs/one"), ("POST", "/v1/query/runs/one/stop")}


def test_who_they_are_and_sign_out_still_work_with_no_role(world):
    app, _ = world
    me = ask(app, [], "GET", "/api/v1/me")
    assert me.status_code == 200 and me.json()["roles"] == [] and me.json()["person"]["id"] == "u-kai"
    # The name of the team role is told to who holds it, nobody else.
    assert me.json()["team_role"] == "" and "tidewater_admin" not in me.text
    assert ask(app, ["tidewater_admin"], "GET", "/api/v1/me").json()["team_role"] == "tidewater_admin"
    assert ask(app, [], "POST", "/signin/sign-out").json()["signed_out"] is True


def test_a_role_this_console_does_not_know_counts_as_none(world):
    app, tool = world
    assert ask(app, ["left_over"], "GET", "/api/v1/me").json()["roles"] == []
    assert ask(app, ["left_over"], "POST", "/api/v1/plugins/harbor/plan", json=BODY).status_code == 404 and tool.asked == []


@pytest.mark.parametrize("roles", [["tidewater_admin"], ["tidewater_admin", "reader"]])
def test_the_header_says_admin_for_who_holds_the_team_role(world, roles):
    app, tool = world
    assert ask(app, roles, "GET", "/api/v1/plugins/harbor/pages/boats").status_code == 200
    assert tool.asked[-1][2]["roles"] == ["admin"] and tool.asked[-1][2]["team"] is True


def test_another_role_from_the_group_mapping_is_no_role(world):
    app, tool = world  # each tool has its own (tests/test_people.py)
    assert ask(app, ["reader"], "GET", "/api/v1/me").json()["roles"] == []
    assert ask(app, ["reader"], "GET", "/api/v1/plugins/harbor/pages/boats").status_code == 404 and tool.asked == []


def test_the_owner_by_password_holds_the_team_role(world):
    app, tool = world
    c = TestClient(app, base_url=BASE, follow_redirects=False)
    code = app.state.first_run.codes.make("setup")
    assert c.post("/signin/setup/code", data={"code": code}).status_code == 303
    assert c.post("/signin/setup/owner", data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD}).status_code == 303
    assert c.get("/api/v1/me").json()["identity"] == "owner"
    assert c.get("/api/v1/plugins/harbor/pages/boats").status_code == 200
    assert tool.asked[-1][2]["sub"] == "owner" and tool.asked[-1][2]["team"] is True


def test_a_person_with_no_role_learns_nothing_about_the_setup(world):
    app, _ = world
    c = TestClient(app, base_url=BASE, follow_redirects=False)
    assert c.post("/signin/setup/code", data={"code": app.state.first_run.codes.make("setup")}).status_code == 303
    assert c.post("/signin/setup/owner", data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD}).status_code == 303
    app.state.first_run.progress.mark("tool:harbor:connect")
    short = {"owner": True, "owner_name": "", "pass": False, "authenticator": None}
    assert ask(app, [], "GET", "/api/v1/setup").json() == ask(app, ["left_over"], "GET", "/api/v1/setup").json() == short
    # Signing out tells no more: a stranger gets the same answer.
    assert TestClient(app, base_url=BASE).get("/api/v1/setup").json() == short
    # The owner, in the middle of setup, is told everything, and which tools there are.
    full = c.get("/api/v1/setup").json()
    assert full["owner_name"] == "Sam" and full["authenticator"] is False and "tool:harbor:connect" in full["progress"]["steps"]
    assert {"code", "identity_center"} <= set(full) and c.get("/api/v1/catalog").json()["tools"]
    # A browser with a good recovery code still sees how that code stands, and not whose console it is.
    again = TestClient(app, base_url=BASE, follow_redirects=False)
    assert again.post("/signin/setup/code", json={"code": app.state.first_run.codes.make("recovery")}).status_code == 200
    got = again.get("/api/v1/setup").json()
    assert got["pass"] is True and got["code"]["kind"] == "recovery" and got["owner_name"] == ""


def test_an_admin_gets_the_list_of_tools(world):
    app, _ = world
    assert ask(app, ["tidewater_admin"], "GET", "/api/v1/catalog").json()["tools"]


def test_the_claim_follows_the_team_role_whatever_it_is_called(tmp_path):
    tool = Harbor()
    settings = load({**FakeIdP(FakeClock()).env(), "TIDEWATER_CONSOLE_TEAM_ROLE": "house_admin",
                     "TIDEWATER_CONSOLE_GROUP_ROLES": "old=edw_admin", "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    app = create_app(settings, key=KEY, folder=plug_in(tmp_path), caller=Caller(tool, timeout=1))
    assert ask(app, ["tidewater_admin"], "GET", "/api/v1/plugins/harbor/pages/boats").status_code == 200  # by the admin group
    assert tool.asked[-1][2]["team"] is True
    assert ask(app, ["old"], "GET", "/api/v1/plugins/harbor/pages/boats").status_code == 401  # only called edw_admin
    assert len(tool.asked) == 1


def test_in_sample_mode_too(tmp_path):
    c = sample_console(tmp_path)
    become(c, "sam-rivera")
    assert c.get("/api/v1/plugins/lamps/pages/lamps").status_code == 200
    c.cookies.clear()
    c.cookies.set(session.COOKIE, c.app.state.sessions.issue("u-kai", "Kai", [], 600))
    assert c.get("/api/v1/plugins").json()["plugins"] == []
    assert c.get("/api/v1/plugins/lamps/pages/lamps").status_code == 404
