"""The choice of sign-in (firstrun/choice.py) and who may run a tool's setup steps: the owner, and an admin who signed in with
AWS. Offline: a made-up tool, made-up people, a fake identity provider."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from test_first_run import idp_metadata
from test_tool_steps import TOKEN, Tool, Transport, step
from tidewater_console.app import create_app
from tidewater_console.firstrun import kdf
from tidewater_console.plugins.client import Caller
from tidewater_console.settings import load

KEY = b"c" * 40
BASE = "https://console.test"
PASSWORD = "four unrelated words here"
STEP = "/api/v1/setup/steps/buckets/a"
CHOICE = "/api/v1/signin-choice"


class World:
    def __init__(self, tmp_path, **env: str) -> None:
        self.folder, plugins, token = tmp_path / "state", tmp_path / "plugins.d", tmp_path / "t.token"
        plugins.mkdir()
        token.write_text(TOKEN)
        token.chmod(0o600)
        self.transport = Transport()
        self.tool = self.transport.tools["buckets"] = Tool("buckets", [step("a", skippable=True)])
        (plugins / "buckets.json").write_text(json.dumps({"id": "buckets", "base_url": "https://buckets:21101",
                                                          "token_file": str(token)}))
        self.idp = FakeIdP(FakeClock(datetime.now(timezone.utc).replace(microsecond=0)))
        self.settings = load({"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on",
                              "TIDEWATER_CONSOLE_STATE_DIR": str(self.folder), "TIDEWATER_CONSOLE_URL": BASE,
                              "TIDEWATER_CONSOLE_GROUP_ROLES": "viewers=reader",
                              "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), **env})
        self.plugins = plugins
        self.start()

    def start(self) -> None:
        """The console starts (again): everything in memory is gone, the state folder stays."""
        self.app = create_app(self.settings, key=KEY, folder=self.plugins, caller=Caller(self.transport))

    def browser(self) -> TestClient:
        return TestClient(self.app, base_url=BASE, follow_redirects=False)

    def make_owner(self) -> TestClient:
        c = self.browser()
        c.post("/signin/setup/code", data={"code": self.app.state.first_run.codes.make("setup")})
        r = c.post("/signin/setup/owner", data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD})
        assert r.status_code == 303
        return c

    def by_password(self) -> TestClient:
        c = self.browser()
        assert c.post("/signin/local", json={"name": "Sam", "password": PASSWORD}).json()["ok"]
        assert c.get("/api/v1/me").json()["identity"] == "owner"
        return c

    def turn_on_aws(self, c: TestClient, group: str = "crew", starting: str = "none", tester: str = "u-ana") -> None:
        """tester: the AWS person ID of who does the test sign-in, and so the admin."""
        assert c.post("/api/v1/identity-center/file", content=idp_metadata(self.idp)).status_code == 200
        rid = FakeIdP.request_id(c.post("/api/v1/identity-center/test", json={}).json()["go"])
        answer = self.idp.response(user_id=tester, in_response_to=rid, groups=("crew", "second-crew"))
        assert c.post("/signin/saml/acs", data={"SAMLResponse": answer, "RelayState": rid}).status_code == 303
        assert c.post("/api/v1/identity-center/activate", json={"admins": group}).json()["ok"]

    def by_aws(self, who: str, *groups: str, let_in: bool = True) -> TestClient:
        """let_in=False: they are refused at the sign-in, and no session is kept."""
        c = self.browser()
        rid = FakeIdP.request_id(c.get("/signin/external").headers["location"])
        answer = self.idp.response(user_id=who, name=who, in_response_to=rid, groups=groups)
        assert c.post("/signin/saml/acs", data={"SAMLResponse": answer, "RelayState": rid}).status_code == (303 if let_in else 403)
        me = c.get("/api/v1/me")
        assert me.json()["person"]["id"] == who if let_in else me.status_code == 401
        return c

    def no_tools_for_now(self, owner: TestClient) -> None:
        """The first setup's tools are skipped: from then on a step needs no confirmed choice (setup_choices/store.py, refusal)."""
        assert owner.post("/api/v1/setup/tools", json={"picked": []}).status_code == 200


@pytest.fixture()
def world(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    return World(tmp_path)


def aws_offered(w: World) -> bool:
    return "Sign in with AWS" in w.browser().get("/signin/local").text


@pytest.mark.parametrize("choice", ["aws", "password"])
def test_the_choice_is_kept_over_a_restart(world, choice):
    c = world.make_owner()
    first = c.get(CHOICE).json()
    assert first["choice"] is None and first["choices"] == ["aws", "password"]  # nobody chose: the page asks
    assert first["first_setup"] is True  # tests/test_setup_path.py has the whole rule
    assert c.post(CHOICE, json={"choice": choice}).json()["choice"] == choice
    world.start()
    got = world.by_password().get(CHOICE).json()
    assert got["choice"] == choice and got["on"] is False and got["password"] is True and got["problem"] == ""
    assert (world.folder / "signin-choice.json").stat().st_mode & 0o077 == 0


def test_only_the_team_reads_or_changes_the_choice(world):
    world.turn_on_aws(world.make_owner())
    for c, status in ((world.browser(), 403), (world.by_aws("u-ana", "crew"), 200)):
        assert c.get(CHOICE).status_code == status
        assert c.post(CHOICE, json={"choice": "aws"}).status_code == status
    c = world.by_password()
    for bad in ({"choice": "google"}, {"choice": "company"}, {"choice": ["aws"]}, {}):
        assert c.post(CHOICE, json=bad).status_code == 422
    assert c.get(CHOICE).json()["choice"] == "aws"


def test_an_admin_by_aws_runs_a_step(world):
    owner = world.make_owner()
    world.turn_on_aws(owner)
    world.no_tools_for_now(owner)
    c = world.by_aws("u-ana", "crew")
    assert c.get("/api/v1/me").json()["roles"] == ["tidewater_admin"]
    assert c.get("/api/v1/setup/steps").json()["current"] == {"tool": "buckets", "id": "a"}
    assert c.get(STEP).status_code == 200 and c.post(STEP, json={"action": "start"}).status_code == 200
    assert c.post(STEP + "/skip").status_code == 200
    # Only the owner has the owner's own things: the authenticator app is theirs.
    assert c.get("/api/v1/setup/authenticator").status_code == 401


def test_the_password_works_with_aws_off_and_the_admins_are_signed_out(world):
    owner = world.make_owner()
    world.turn_on_aws(owner)
    admin = world.by_aws("u-ana", "crew")
    assert aws_offered(world)
    rid = FakeIdP.request_id(world.browser().get("/signin/external").headers["location"])   # one still under way
    got = owner.post(CHOICE, json={"choice": "password"}).json()
    assert got["on"] is False and got["aws_ready"] is True
    assert admin.get("/api/v1/me").status_code == 401 and admin.get(STEP).status_code == 401
    assert owner.get("/api/v1/me").status_code == 200  # the owner stays
    late = world.browser().post("/signin/saml/acs", data={"RelayState": rid, "SAMLResponse": world.idp.response(
        in_response_to=rid, groups=("crew",))})
    assert late.status_code == 404 and not aws_offered(world)
    assert world.browser().get("/signin/external").headers["location"].startswith("/signin/local")
    world.start()
    assert not aws_offered(world)
    c = world.by_password()
    assert c.get(STEP).status_code == 200
    # AWS again: the file, the group and the admin are still there. Whoever was signed in before is not signed in again.
    assert c.post(CHOICE, json={"choice": "aws"}).json()["on"] is True and aws_offered(world)
    assert admin.get("/api/v1/me").status_code == 401
    world.by_password()


def test_the_same_choice_again_signs_no_one_out(world):
    world.turn_on_aws(world.make_owner())
    admin = world.by_aws("u-ana", "crew")
    assert admin.post(CHOICE, json={"choice": "aws"}).json()["on"] is True
    assert admin.get("/api/v1/me").status_code == 200


def test_another_group_ends_the_old_sign_ins(world):
    owner = world.make_owner()
    world.turn_on_aws(owner)
    admin = world.by_aws("u-ana", "crew")
    world.turn_on_aws(owner, "second-crew", tester="u-bo")
    assert admin.get("/api/v1/me").status_code == 401
    assert world.by_aws("u-bo", "second-crew").get(STEP).status_code == 200


def test_turning_aws_on_is_choosing_it(world):
    c = world.make_owner()
    c.post(CHOICE, json={"choice": "password"})
    world.turn_on_aws(c)
    assert c.get(CHOICE).json()["choice"] == "aws" and aws_offered(world)


def test_a_console_that_had_aws_on_before_the_choice_was_kept_goes_on(world):
    world.turn_on_aws(world.make_owner())
    (world.folder / "signin-choice.json").unlink()
    world.start()
    assert aws_offered(world) and world.by_password().get(CHOICE).json()["choice"] == "aws"


@pytest.mark.parametrize("text", ["not json", '{"v":1,"choice":"anyone"}', "{}"])
def test_a_choice_that_cannot_be_read_leaves_only_the_password(world, text):
    world.turn_on_aws(world.make_owner())
    (world.folder / "signin-choice.json").write_text(text)
    world.start()
    assert not aws_offered(world)
    c = world.by_password()
    got = c.get(CHOICE).json()
    assert got["choice"] is None and got["on"] is False and "Choose again" in got["problem"]
    assert c.post(CHOICE, json={"choice": "aws"}).json()["on"] is True and aws_offered(world)


def test_a_sign_in_the_settings_file_names_is_not_changed_here(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    env = {k: v for k, v in FakeIdP(FakeClock()).env().items() if "SAML" in k or "ADMIN" in k}
    w = World(tmp_path, **env)
    c = w.make_owner()
    got = c.get(CHOICE).json()
    assert got["choice"] == "aws" and got["from_settings"] is True and got["on"] is True
    assert c.post(CHOICE, json={"choice": "password"}).status_code == 409 and aws_offered(w)
