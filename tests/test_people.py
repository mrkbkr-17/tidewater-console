"""Admin or nothing, in every tool (people.py), where the settings file names the identity provider. Offline: made-up tools and people, a
made-up identity provider."""

from __future__ import annotations

import base64
import json
import os
from datetime import datetime, timezone
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from test_no_role import BASE, KEY, PASSWORD
from test_users_roles import sign_in
from tidewater_console import people, sample, session
from tidewater_console.app import create_app
from tidewater_console.firstrun import kdf, state
from tidewater_console.plugins.client import PERSON_HEADER, Caller, PluginError
from tidewater_console.settings import Settings, SettingsError, load

READER_GUID = "0a1b2c3d-1111-2222-3333-abcdefabcdef"


def tab(key, who):
    return {"key": key, "label": key.title(), "who": who, "page": {"kind": "summary", "source": f"/v1/pages/{key}"}}


def manifest(pid):
    return {"contract": "v1", "id": pid, "name": pid.title(), "version": "1.0.0",
            "tabs": [tab("all", ["everyone"]), tab("edit", ["editor"]), tab("rule", ["admin"]), tab("old", ["reader"])],
            "now_checks": [{"key": "tide", "label": "Tide"}], "agents": [{"key": "watch", "label": "Watch"}],
            "settings": {"sections": [{"key": "main", "label": "Main", "fields": [
                {"key": "berths", "label": "Berths", "kind": "number", "default": 4}]}]}}


class Tools:
    """Two tools, harbor and garden, that say yes to whatever reaches them and keep each note."""

    def __init__(self):
        self.notes = []

    def __call__(self, method, url, headers, body, timeout):
        u = urlsplit(url)
        pid = u.hostname.split(".")[0]
        if u.path == "/v1/plugin.json":
            return 200, json.dumps(manifest(pid)).encode()
        self.notes.append((pid, u.path, headers[PERSON_HEADER]))
        return 200, json.dumps({"kind": "summary", "title": "x", "items": [], "agents": [], "line": "ok", "values": {}}).encode()

    def last(self):
        part = self.notes[-1][2].split(".")[1]
        return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))


def token(pid):
    return "made-up-token-" + pid * 8


class World:
    def __init__(self, tmp_path, **env):
        folder = tmp_path / "plugins.d"
        folder.mkdir()
        for pid in ("harbor", "garden"):
            t = tmp_path / f"{pid}.token"
            t.write_text(token(pid))
            t.chmod(0o600)
            (folder / f"{pid}.json").write_text(json.dumps({"id": pid, "base_url": f"http://{pid}.test", "token_file": str(t)}))
        self.idp = FakeIdP(FakeClock(datetime.now(timezone.utc).replace(microsecond=0)))
        self.tool, self.file = Tools(), tmp_path / "state" / "tool-roles.json"
        self.app = create_app(load({**self.idp.env(), "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"),
                                    "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_TAGS_FILE": str(tmp_path / "tags.toml"),
                                    "TIDEWATER_CONSOLE_NAMING_FILE": str(tmp_path / "naming.toml"), **env}),
                              key=KEY, folder=folder, caller=Caller(self.tool, timeout=1))

    def person(self, pid, *groups, let_in=True):
        """A browser of its own, signed in through the made-up identity provider; let_in=False: refused there."""
        c = TestClient(self.app, base_url=BASE, follow_redirects=False)
        sign_in(self.idp, c, groups, pid, pid.title(), let_in)
        return c

    def roles(self, **tools):
        state.folder(self.file.parent)
        state.write(self.file, {"v": 1, "tools": tools})

    def seen_by(self, c):
        return {p["id"]: [t["key"] for t in p["tabs"]] for p in c.get("/api/v1/plugins").json()["plugins"]}


@pytest.fixture()
def w(tmp_path):
    return World(tmp_path)


# --- what a role shows and what the note says ---------------------------------------------------------------------

def test_an_admin_sees_every_tab_and_the_note_says_admin(w):
    c = w.person("ana", "console-admins")
    assert w.seen_by(c) == dict.fromkeys(("harbor", "garden"), ["all", "edit", "rule", "old"])
    assert c.get("/api/v1/plugins/harbor/pages/all").status_code == 200
    note = w.tool.last()
    assert set(note) == {"sub", "name", "roles", "team", "aud", "iat", "exp"} and note["exp"] == note["iat"] + 120
    assert (note["sub"], note["name"], note["roles"], note["team"], note["aud"]) == ("ana", "Ana", ["admin"], True, "harbor")


@pytest.mark.parametrize("role", ["viewer", "editor", "admin"])
def test_a_role_kept_from_before_opens_nothing(w, role):
    w.roles(harbor={"people": {"ana": role}, "groups": {"crew": role}})
    c = w.person("ana", "crew", let_in=False)
    assert c.get("/api/v1/plugins").status_code == c.get("/api/v1/plugins/harbor/pages/all").status_code == 401
    assert c.get("/api/v1/people").status_code == c.put("/api/v1/settings/tags", json={"rules": [], "base": "none"}).status_code == 401
    assert w.tool.notes == []


def test_a_note_for_one_tool_is_refused_by_another(w):
    w.person("ana", "console-admins").get("/api/v1/plugins/harbor/pages/all")
    note = w.tool.notes[-1][2]
    assert sample.read_person(token("harbor"), note, "harbor")["roles"] == ["admin"]
    assert sample.read_person(token("garden"), note, "garden") is None  # another token
    assert sample.read_person(token("harbor"), note, "garden") is None  # and by its name, also with the same token


def test_no_admin_no_sign_in_and_nothing_reaches_a_tool(w):
    c = w.person("kai", "strangers", "readers", let_in=False)
    assert c.get("/api/v1/plugins").status_code == c.get("/api/v1/plugins/needs").status_code == 401
    assert c.get("/api/v1/plugins/harbor/pages/all").status_code == 401
    assert c.post("/api/v1/plugins/harbor/apply", json={"plan": {}}).status_code == 401 and w.tool.notes == []


# --- admins everywhere --------------------------------------------------------------------------------------------

# These consoles have their identity provider, and so their admin group, in the settings file. Sign in with AWS set up from the
# console has its two groups: tests/test_two_groups.py.
def test_the_settings_files_admin_group_is_admin_everywhere_with_no_roles_file(w):
    c = w.person("ana", "console-admins")
    assert not w.file.exists() and set(w.seen_by(c)) == {"harbor", "garden"}
    for pid in ("harbor", "garden"):
        c.get(f"/api/v1/plugins/{pid}/pages/all")
        assert w.tool.last()["roles"] == ["admin"] and w.tool.last()["team"] is True


def test_the_admin_group_stays_admin_whatever_the_file_says(w):
    w.roles(harbor={"people": {"ana": "viewer"}, "groups": {"console-admins": "viewer"}})
    w.person("ana", "console-admins").get("/api/v1/plugins/harbor/pages/all")
    assert w.tool.last()["roles"] == ["admin"]


def test_the_owner_is_always_admin(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    w = World(tmp_path, TIDEWATER_CONSOLE_LOCAL_SIGNIN="on")
    c = TestClient(w.app, base_url=BASE, follow_redirects=False)
    code = w.app.state.first_run.codes.make("setup")
    c.post("/signin/setup/code", data={"code": code})
    c.post("/signin/setup/owner", data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD})
    w.roles(harbor={"people": {"owner": "viewer"}})  # by hand: no route writes it
    c.get("/api/v1/plugins/harbor/pages/all")
    assert w.tool.last()["sub"] == "owner" and w.tool.last()["roles"] == ["admin"]
    # Another console admin may sign people out, but not the owner.
    ana = w.app.state.sessions.issue("ana", "Ana", [], 600, ["console-admins"])
    other = TestClient(w.app, base_url=BASE, cookies={session.COOKIE: ana})
    assert other.post("/api/v1/people/sign-out", json={"person": "owner"}).status_code == 403
    assert c.get("/api/v1/me").status_code == 200


def test_somebody_a_provider_calls_owner_is_nobody_special_without_the_owners_sign_in(w):
    w.person("owner", let_in=False)


# --- worked out on every request, never kept in the session -------------------------------------------------------

def test_the_cookie_holds_no_role_and_one_written_in_it_is_not_read(w):
    c = w.person("ana", "console-admins")
    assert session.read(KEY, c.cookies.get(session.COOKIE))["roles"] == []
    c.cookies.clear()
    c.cookies.set(session.COOKIE, w.app.state.sessions.issue("bo", "Bo", ["tidewater_admin", "admin"], 600))
    assert c.get("/api/v1/me").status_code == 401


def test_a_role_taken_away_while_a_request_is_under_way_sends_no_note():
    c = Caller(lambda *a: pytest.fail("it was sent"))
    c.tool_role = lambda person, tool: ""
    with pytest.raises(PluginError) as e:
        c.call({"id": "harbor", "base_url": "http://harbor.test", "token_file": "/none"}, "GET", "/v1/needs", {"id": "ana", "name": "Ana"})
    assert e.value.status == 403


def test_who_am_i_names_no_roles_in_tools_to_an_admin(w):
    assert "tool_roles" not in w.person("cy", "console-admins").get("/api/v1/me").json()


# --- the list, and sign out now ------------------------------------------------------------------------------------

def test_the_list_holds_id_name_and_last_time_and_nothing_else(w):
    w.person("kai", "crew", let_in=False)  # refused: not somebody who has signed in
    w.person("bo", "console-admins", "crew")
    c = w.person("ana", "console-admins")
    doc = c.get("/api/v1/people").json()
    assert sorted(p["id"] for p in doc["people"]) == ["ana", "bo"]
    assert all(set(p) == {"id", "name", "last"} and type(p["last"]) is int for p in doc["people"])
    kept = (w.file.parent / people.SEEN_FILE)
    assert "crew" not in kept.read_text() and "example.com" not in kept.read_text() and kept.stat().st_mode & 0o077 == 0
    assert doc["tools"] == ["garden", "harbor"] and doc["admin_group"] == "console-admins"


def test_the_list_never_outgrows_its_file_and_drops_who_was_away_longest(tmp_path):
    now = [0]
    p = people.People(tmp_path, Settings(), lambda: None, None, lambda: now[0])
    for i in range(400):
        now[0] = i
        p.signed_in(f"id-{i}-" + "x" * 150, "n" * 100)
    seen = p.seen()
    assert seen[0]["id"].startswith("id-399-") and 100 < len(seen) < 400


def test_a_list_that_cannot_be_written_keeps_nobody_out(w):
    w.file.parent.mkdir(exist_ok=True)
    (w.file.parent / people.SEEN_FILE).write_text("{half")
    os.chmod(w.file.parent / people.SEEN_FILE, 0o600)
    c = w.person("ana", "console-admins")
    assert set(w.seen_by(c)) == {"harbor", "garden"} and c.get("/api/v1/people").status_code == 500


def test_sign_out_now_ends_every_sign_in_of_that_person_only(w):
    admin, one, two, other = (w.person(pid, "console-admins") for pid in ("ana", "bo", "bo", "cy"))
    assert admin.post("/api/v1/people/sign-out", json={"person": "bo"}).json() == {"signed_out": True}
    assert [c.get("/api/v1/me").status_code for c in (one, two, other, admin)] == [401, 401, 200, 200]


@pytest.mark.parametrize("text", ["{half", '{"v": 1, "tools": {"harbor": {"people": {"ana": "admin"}, "groups": {"crew": "admin"}}}}'])
def test_the_roles_file_from_before_is_never_read_and_stays_as_it_is(w, text):
    w.file.parent.mkdir(exist_ok=True)
    w.file.write_text(text)
    w.file.chmod(0o600)
    w.person("ana", "crew", let_in=False)
    admin = w.person("cy", "console-admins")
    assert set(w.seen_by(admin)) == {"harbor", "garden"}
    assert admin.put("/api/v1/people/role", json={"tool": "harbor", "role": "admin", "person": "ana"}).status_code in (404, 405)
    assert admin.get("/api/v1/people").status_code == 200 and w.file.read_text() == text


def test_nobody_signed_in_gets_nothing(w):
    c = TestClient(w.app, base_url=BASE)
    assert [c.get("/api/v1/people").status_code,
            c.post("/api/v1/people/sign-out", json={"person": "x"}).status_code] == [401, 401]


@pytest.mark.parametrize("word", ["viewer", "editor"])
def test_the_team_role_cannot_be_called_like_a_lower_role(word):
    with pytest.raises(SettingsError):
        load({"TIDEWATER_CONSOLE_TEAM_ROLE": word})
