"""Who may sign in with AWS once it was set up from the console: the members of the group for
admins, whoever did the test (people.py, firstrun/identity_center.py). Both groups: tests/test_two_groups.py. Offline: made-up tools and people, a made-up identity provider."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeIdP
from test_first_run import idp_metadata
from test_no_role import BASE, KEY, PASSWORD
from test_people import World as Tooled
from tidewater_console import session
from tidewater_console.app import create_app
from tidewater_console.firstrun import kdf, state
from tidewater_console.plugins.client import Caller

IC = "/api/v1/identity-center"
NOT_IN_FILE = {f"TIDEWATER_CONSOLE_SAML_{k}": "" for k in ("SP_ENTITY_ID", "ACS_URL", "IDP_ENTITY_ID", "IDP_SSO_URL", "LOGOUT_URL", "IDP_CERT")}


class World(Tooled):
    """Two tools, the owner by password, and Sign in with AWS set up from the console. The settings still name an admin group
    (console-admins) and a group for the team role (ops), but no provider: neither may count."""

    def __init__(self, tmp_path) -> None:
        super().__init__(tmp_path, **NOT_IN_FILE, TIDEWATER_CONSOLE_LOCAL_SIGNIN="on", TIDEWATER_CONSOLE_GROUP_ROLES="ops=edw_admin")
        self.settings, self.plugins, self.now = self.app.state.settings, tmp_path / "plugins.d", 0.0
        self.kept = tmp_path / "state" / "identity-center.json"
        self.restart()
        self.owner = self.browser()
        self.owner.post("/signin/setup/code", data={"code": self.app.state.first_run.codes.make("setup")})
        self.owner.post("/signin/setup/owner", data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD})

    def restart(self) -> None:
        import time
        self.app = create_app(self.settings, key=KEY, folder=self.plugins, caller=Caller(self.tool, timeout=1),
                              clock=lambda: time.time() + self.now)

    def browser(self) -> TestClient:
        return TestClient(self.app, base_url=BASE, follow_redirects=False)

    def password(self) -> TestClient:
        c = self.browser()
        assert c.post("/signin/local", json={"name": "Sam", "password": PASSWORD}).json()["ok"]
        return c

    def tested(self, pid: str = "u-ana", groups: tuple[str, ...] = ("crew", "guests")):
        assert self.owner.post(IC + "/file", content=idp_metadata(self.idp)).status_code == 200
        return self.answer(self.owner, self.owner.post(IC + "/test", json={}).json()["go"], pid, groups)

    def answer(self, c, go, pid, groups, **who):
        rid = FakeIdP.request_id(go)
        return c.post("/signin/saml/acs", data={"RelayState": rid, "SAMLResponse": self.idp.response(
            user_id=pid, in_response_to=rid, groups=groups, **who)})

    def on(self, group: str = "crew") -> None:
        assert self.tested().status_code == 303
        assert self.owner.post(IC + "/activate", json={"admins": group}).status_code == 200

    def come(self, pid: str, *groups: str, **who):
        """A browser of its own, and what the console answered to the sign-in."""
        c = self.browser()
        return c, self.answer(c, c.get("/signin/external").headers["location"], pid, groups, **who)

    def person(self, pid: str, *groups: str, **who):
        c, r = self.come(pid, *groups, **who)
        assert r.status_code == 303
        return c


@pytest.fixture()
def w(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    return World(tmp_path)


def roles(c) -> list[str]:
    return c.get("/api/v1/me").json()["roles"]


def test_outside_the_group_is_refused_at_sign_in(w):
    w.on()
    for groups in ((), ("guests",), ("Crew",), ("console-admins", "ops")):
        c, r = w.come("u-kai", *groups)
        assert r.status_code == 403 and "You can’t use Tidewater yet" in r.text and session.COOKIE + "=" not in r.headers.get("set-cookie", "")
        assert c.get("/api/v1/me").status_code == 401
    assert [p["id"] for p in w.owner.get("/api/v1/people").json()["people"]] == ["owner"]
    w.person("u-kai", "crew")


def test_an_admin_is_one_after_a_restart_and_with_a_new_name_too(w):
    w.on()
    for how in ({}, {"name": "Ana Newname", "email": "new@example.com"}):
        c = w.person("u-ana", "crew", **how)
        assert roles(c) == ["tidewater_admin"] and set(w.seen_by(c)) == {"harbor", "garden"}
        c.get("/api/v1/plugins/harbor/pages/all")
        assert w.tool.last()["roles"] == ["admin"] and w.tool.last()["team"] is True
        w.restart()


def test_removed_from_the_group_in_aws_is_refused_at_the_next_sign_in_and_when_an_open_one_ends(w):
    w.on()
    kai, ana = w.person("u-kai", "crew"), w.person("u-ana", "crew")
    # Now AWS no longer names the group for either; the admin is refused like anybody else.
    assert w.come("u-kai", "guests")[1].status_code == 403 and w.come("u-ana", "guests")[1].status_code == 403
    # A sign-in that is open is not asked about in AWS: it ends by itself after the session's time (60 minutes), or at once with
    # Sign out now, and then they cannot come back.
    assert kai.get("/api/v1/me").status_code == ana.get("/api/v1/me").status_code == 200
    assert w.owner.post("/api/v1/people/sign-out", json={"person": "u-kai"}).status_code == 200
    assert kai.get("/api/v1/me").status_code == 401
    w.now = 60 * 60 + 1
    assert ana.get("/api/v1/me").status_code == 401


def test_the_owners_password_works_with_aws_off_or_down(w):
    w.on()
    for text in (None, "{half"):
        if text:
            w.kept.write_text(text)  # nothing of AWS can be read
        else:
            assert w.owner.post("/api/v1/signin-choice", json={"choice": "password"}).json()["on"] is False
        w.restart()
        assert "Sign in with AWS" not in w.browser().get("/signin/local").text
        c = w.password()
        assert roles(c) == ["tidewater_admin"] and set(w.seen_by(c)) == {"harbor", "garden"}


@pytest.mark.parametrize("body", [{"group": "guests"}, {"admins": "guests", "users": "guests"}, {"starting_role": "viewer"},
                                  {"admins": "ops"}, {"admin_group": "guests"}])
def test_the_groups_are_kept_with_the_sign_in_or_not_at_all(w, body, monkeypatch):
    w.on()
    assert w.tested("u-bo").status_code == 303
    before = w.kept.read_bytes()
    assert w.owner.post(IC + "/activate", json=body).status_code in (409, 422) and w.kept.read_bytes() == before

    def full(*a, **k):
        raise OSError("no space")
    with monkeypatch.context() as m:
        m.setattr(state, "write", full)
        c = TestClient(w.app, base_url=BASE, cookies=w.owner.cookies, raise_server_exceptions=False)
        assert c.post(IC + "/activate", json={"admins": "guests"}).status_code == 500
    assert w.kept.read_bytes() == before
    for _ in range(2):  # the old group still counts, after a restart too
        assert roles(w.person("u-ana", "crew")) == ["tidewater_admin"] and w.come("u-bo", "guests")[1].status_code == 403
        w.restart()


def test_a_test_sign_in_as_owner_or_for_a_file_replaced_meanwhile_is_not_kept(w):
    assert w.tested("owner").status_code == 403 and w.owner.get(IC).json()["tested"] is None
    go = w.owner.post(IC + "/test", json={}).json()["go"]
    draft = json.loads(w.kept.read_text())
    draft["draft"]["saved_at"] += 1  # the same as another file, saved a second later
    real = w.app.state.first_run.ic.record_test

    def replaced(*a):
        state.write(w.kept, draft)
        return real(*a)
    w.app.state.first_run.ic.record_test = replaced
    assert w.answer(w.owner, go, "u-ana", ("crew",)).headers["location"] == "/app/sign-in/test-failed"
    now = w.owner.get(IC).json()
    assert now["tested"] is None and now["failed"]["reason"] == "file"


def test_the_group_for_admins_after_the_test_as_a_form(w):
    w.tested()
    r = w.owner.get("/signin/identity-center/tested", follow_redirects=False)  # an earlier build's page: the app asks now
    assert r.status_code == 303 and r.headers["location"] == "/app/sign-in/admins" and w.owner.get(IC).json()["on"] is False
    r = w.owner.post(IC + "/activate", data={"admins": "crew"})
    assert r.status_code == 303 and w.seen_by(w.person("u-kai", "crew")) .keys() == {"harbor", "garden"}
