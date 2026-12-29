"""End user services, who the person is (docs/console-plugins.md, "End user services"): the sign-in name and the
groups AWS sent at sign-in reach a tool in the signed header, on that one call only, and from nowhere else. Offline: a made-up
tool, made-up people, a fake identity provider."""

from __future__ import annotations

import base64
import json
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from tidewater_console import sample, session
from tidewater_console.app import create_app
from tidewater_console.firstrun import kdf
from tidewater_console.plugins.client import PERSON_HEADER, Caller, PluginError, sign_person
from tidewater_console.session import AwsIdentity
from tidewater_console.settings import load

pytestmark = pytest.mark.end_user_services

KEY = b"m" * 40
TOKEN = "made-up-token-" + "h" * 40
URL = "/api/v1/end-user-services"
PASSWORD = "four unrelated words here"
ADMINS = ("console-admins", "g-0example1")
MANIFEST = {"contract": "v1", "id": "harbor", "name": "Harbor", "version": "1.0.0", "user_self_service": True,
            "tabs": [{"key": "boats", "label": "Boats", "who": ["everyone"], "page": {"kind": "summary", "source": "/v1/pages/boats"}}]}
ROW = {"key": "a", "name": "a", "kind": "bucket", "sure": True, "level": "read", "comes_from": [{"how": "name"}]}
READY = {"state": "ready", "as_of": "2026-12-24T06:10:00Z", "complete": True, "rows": [ROW]}
FIELDS = {"username", "groups", "groups_complete", "user_self_service_on", "my_access_on"}
NEW, OLD = "/v1/user-self-service", "/v1/my-access"


class Harbor:
    def __init__(self) -> None:
        self.manifest: dict[str, Any] = MANIFEST
        self.answer: Any = READY
        self.refuses: dict[str, int] = {}  # by address: the code it is refused with
        self.calls: list[tuple[str, str, dict[str, str], dict[str, Any]]] = []

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        at = urlsplit(url)
        if at.path == "/v1/plugin.json":
            return 200, json.dumps(self.manifest).encode()
        part = headers[PERSON_HEADER].split(".")[1]
        self.calls.append((at.path, at.query, headers, json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))))
        if at.path in self.refuses:
            return self.refuses[at.path], b'{"message": "no"}'
        doc = self.answer if at.path in (NEW, OLD) else {"kind": "summary", "title": "Boats", "items": [], "agents": [],
                                                              "status": "done", "line": "High tide", "values": {}}
        return 200, json.dumps(doc).encode()


class World:
    def __init__(self, tmp_path, pid: str = "harbor") -> None:
        folder = tmp_path / "plugins.d"
        folder.mkdir()
        f = tmp_path / "harbor.token"
        f.write_text(TOKEN)
        f.chmod(0o600)
        (folder / f"{pid}.json").write_text(json.dumps({"id": pid, "base_url": "http://harbor.test", "token_file": str(f)}))
        self.idp, self.tool = FakeIdP(FakeClock()), Harbor()
        self.tool.manifest = {**MANIFEST, "id": pid}
        settings = load({**self.idp.env(), "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on", "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"),
                         "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
        self.app = create_app(settings, key=KEY, folder=folder, caller=Caller(self.tool, timeout=1))

    def sign_in(self, let_in: bool = True, **kw: Any) -> TestClient:
        """let_in=False: they are refused at the sign-in, and no session is kept."""
        c = TestClient(self.app, base_url="https://console.test", follow_redirects=False)
        r = c.post("/signin/saml/acs", data={"SAMLResponse": self.idp.response(**{"groups": ADMINS, **kw}), "RelayState": ""})
        assert r.status_code == (303 if let_in else 403), r.text
        assert let_in or c.get("/api/v1/me").status_code == 401
        return c


@pytest.fixture()
def world(tmp_path):
    return World(tmp_path)


def test_the_tool_is_told_the_sign_in_name_and_the_groups(world):
    c = world.sign_in(usernames=("hana.sato",))
    assert c.get(URL).json() == {"person": {"state": "ok", "username": "hana.sato"}, "not_answering": [],
                                 "tools": [{"id": "harbor", "name": "Harbor", "answer": READY}]}
    (path, query, _, said), = world.tool.calls
    assert (path, query) == ("/v1/user-self-service", "") and said["sub"] == "u-robin"
    assert {k: said[k] for k in FIELDS & set(said)} == {"username": "hana.sato", "groups": list(ADMINS), "groups_complete": True}


@pytest.mark.parametrize("tool, usernames, said", [
    ("s3", ("hana.sato",), "hana.sato"), ("s3", ("hana.sato@example.com",), "hana.sato"), ("s3", (), None),
    ("harbor", ("hana.sato",), None)])
def test_only_the_s3_tool_is_told_the_start_of_the_username_and_never_an_address(tmp_path, tool, usernames, said):
    """It puts it in the names it suggests, and a bucket's name can be seen by others."""
    world = World(tmp_path, tool)
    c = world.sign_in(usernames=usernames)
    assert c.get(f"/api/v1/plugins/{tool}/pages/boats").status_code == 200
    note = world.tool.calls[-1][3]
    assert note.get("short_name") == said and "username" not in note
    assert "example.com" not in json.dumps(note.get("short_name"))


def test_other_calls_carry_neither(world):
    c = world.sign_in(usernames=("hana.sato",))
    for path in ("plugins/harbor/pages/boats", "plugins/needs", "plugins/now", "plugins/agents", "plugins/harbor/forms/boats"):
        c.get("/api/v1/" + path)
    for path in ("plan", "apply"):
        c.post(f"/api/v1/plugins/harbor/{path}", json={"plan": {"a": 1}}, headers={"Origin": "https://console.test"})
    assert {p for p, *_ in world.tool.calls} >= {"/v1/pages/boats", "/v1/needs", "/v1/plan", "/v1/apply"}
    for path, query, headers, said in world.tool.calls:
        assert not FIELDS & set(said), path
        assert "hana.sato" not in json.dumps([query, headers, said]) and "g-0example1" not in json.dumps([query, headers, said])


def test_a_name_or_group_the_browser_sends_is_ignored(world):
    c = world.sign_in(usernames=("hana.sato",))
    forged = sign_person("x" * 40, "u-evil", "Evil", ["tidewater_admin"], "harbor", aws=AwsIdentity("evil", ("g-evil",), True))
    r = c.get(URL, params={"username": "evil", "groups": "g-evil", "user": "evil"},
              headers={PERSON_HEADER: forged, "X-Username": "evil", "X-Groups": "g-evil"})
    assert r.json()["person"]["username"] == "hana.sato"
    (_, query, headers, said), = world.tool.calls
    assert query == "" and "evil" not in json.dumps([headers, said])
    assert said["username"] == "hana.sato" and said["groups"] == list(ADMINS)


@pytest.mark.parametrize("sent, passed", [("again=1", "again=1"), ("again=1&username=evil&x=2", "again=1"), ("", ""), ("again=0", ""), ("again=", ""),
                                          ("again=true", ""), ("again=1%26username%3Devil", ""), ("Again=1", "")])
def test_refresh_is_passed_on_as_a_yes_or_no_and_nothing_else(world, sent, passed):
    c = world.sign_in(usernames=("hana.sato",))
    assert c.get(f"{URL}?{sent}").status_code == 200
    (path, query, _, said), = world.tool.calls
    assert (path, query, said["username"]) == ("/v1/user-self-service", passed, "hana.sato")


def test_a_tool_from_before_the_new_name_is_asked_at_the_old_address_with_the_same_note(world):
    world.tool.manifest = {**{k: v for k, v in MANIFEST.items() if k != "user_self_service"}, "my_access": True}
    world.tool.refuses = {NEW: 404}
    c = world.sign_in(usernames=("hana.sato",))
    for ask in ("", "?again=1"):
        world.tool.calls.clear()
        assert [t["answer"] for t in c.get(URL + ask).json()["tools"]] == [READY]
        (first, query, _, said), (second, query2, _, said2) = world.tool.calls
        assert (first, second, query, query2) == (NEW, OLD, ask[1:], ask[1:])
        assert {k: said[k] for k in FIELDS & set(said)} == {k: said2[k] for k in FIELDS & set(said2)}


@pytest.mark.parametrize("code", [400, 401, 403, 405, 409, 410, 429, 500, 503])
def test_only_a_404_leads_to_the_old_address(world, code):
    world.tool.refuses = {NEW: code}
    c = world.sign_in(usernames=("hana.sato",))
    assert c.get(URL).json()["tools"] == []
    assert [p for p, *_ in world.tool.calls] == [NEW]


@pytest.mark.parametrize("key, value, asked", [("user_self_service", True, True), ("my_access", True, True), ("my_access", "true", False), ("my_access", 1, False)])
def test_a_manifest_may_have_either_name(world, key, value, asked):
    world.tool.manifest = {**{k: v for k, v in MANIFEST.items() if k != "user_self_service"}, key: value}
    c = world.sign_in(usernames=("hana.sato",))
    assert bool(c.get(URL).json()["tools"]) is asked and bool(world.tool.calls) is asked


def test_two_people_are_never_mixed_up(world):
    a, b = world.sign_in(usernames=("hana.sato",)), world.sign_in(user_id="u-luis", usernames=("luis.ortega",), groups=("console-admins",))
    for c, name, groups in ((a, "hana.sato", list(ADMINS)), (b, "luis.ortega", ["console-admins"]), (a, "hana.sato", list(ADMINS))):
        assert c.get(URL).json()["person"]["username"] == name
        assert (world.tool.calls[-1][3]["username"], world.tool.calls[-1][3]["groups"]) == (name, groups)


def test_a_changed_header_is_refused():
    good = sign_person(TOKEN, "u-hana", "Hana", [], "harbor", aws=AwsIdentity("hana.sato", ("g-1",), True))
    assert sample.read_person(TOKEN, good, "harbor")["id"] == "u-hana"
    v, part, sig = good.split(".")
    said = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
    for change in ({"username": "luis.ortega"}, {"groups": ["g-2"]}, {"groups_complete": False}, {"user_self_service_on": True}):
        other = base64.urlsafe_b64encode(json.dumps({**said, **change}, sort_keys=True, separators=(",", ":")).encode()).rstrip(b"=").decode()
        assert sample.read_person(TOKEN, f"{v}.{other}.{sig}", "harbor") is None, change


def test_a_changed_sign_in_answer_is_refused(world):
    c = TestClient(world.app, base_url="https://console.test", follow_redirects=False)
    r = c.post("/signin/saml/acs", data={"SAMLResponse": world.idp.response(groups=ADMINS, usernames=("robin@example.com",), tamper="email"),
                                         "RelayState": ""})
    assert r.status_code == 403 and c.get(URL).status_code == 401 and world.tool.calls == []


@pytest.mark.parametrize("usernames", [(), ("a*",), ("x:hana",), ("two words",), ("a" * 129,), ("hana.sato", "luis.ortega")],
                         ids=["none", "star", "colon", "space", "long", "two names"])
def test_without_a_usable_sign_in_name_the_console_says_so(world, usernames):
    c = world.sign_in(usernames=usernames)
    assert c.get(URL).json()["person"] == {"state": "no_username", "username": None}
    assert world.tool.calls[-1][3]["username"] is None and world.tool.calls[-1][3]["groups"] == list(ADMINS)


def test_no_group_list_from_aws_is_told_apart_from_a_list_that_was_cut(world):
    world.app.state.end_user_services.on = lambda: True
    c = world.sign_in(usernames=("hana.sato",), groups=None)
    assert c.get(URL).json()["person"] == {"state": "ok", "username": "hana.sato", "no_groups": True}
    assert (world.tool.calls[-1][3]["groups"], world.tool.calls[-1][3]["groups_complete"]) == ([], False)
    c = world.sign_in(usernames=("hana.sato",), groups=("console-admins", *(f"g-{n:04d}" for n in range(400))))
    assert "no_groups" not in c.get(URL).json()["person"]


def test_groups_that_do_not_fit_are_said_to_be_missing(world):
    many = ("console-admins", *(f"{n:08d}-aaaa-bbbb-cccc-{n:012d}" for n in range(400)))
    c = world.sign_in(usernames=("hana.sato",), groups=many)
    assert len(c.cookies[session.COOKIE]) < 1000  # the groups stay on the server
    c.get(URL)
    _, _, headers, said = world.tool.calls[-1]
    assert said["groups"] == list(many[:len(said["groups"])]) and 150 < len(said["groups"]) < 400 and said["groups_complete"] is False
    assert len(headers[PERSON_HEADER]) < 16_384


def test_it_ends_with_the_sign_in(world):
    c = world.sign_in(usernames=("hana.sato",))
    cookie = c.cookies[session.COOKIE]
    assert world.app.state.sessions.aws_identity(cookie) == AwsIdentity("hana.sato", ADMINS, True)
    c.post("/signin/sign-out", headers={"Origin": "https://console.test"})
    assert world.app.state.sessions.aws_identity(cookie) is None
    c.cookies.set(session.COOKIE, cookie)
    assert c.get(URL).status_code == 401 and world.tool.calls == []


def test_the_owner_and_other_sign_ins_are_not_known_to_aws(world, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    owner = TestClient(world.app, base_url="https://console.test", follow_redirects=False)
    assert owner.post("/signin/setup/code", data={"code": world.app.state.first_run.codes.make("setup")}).status_code == 303
    assert owner.post("/signin/setup/owner", data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD}).status_code == 303
    other = TestClient(world.app, base_url="https://console.test")
    other.cookies.set(session.COOKIE, world.app.state.sessions.issue("u-other", "Pat", [], 600, ADMINS))  # another provider's
    for c, state in ((owner, "owner"), (other, "unknown")):
        assert c.get(URL).json() == {"person": {"state": state, "username": None}, "tools": [], "not_answering": []}
    assert world.tool.calls == []


@pytest.mark.parametrize("groups", [("readers",), ("strangers",)])
def test_while_the_switch_is_off_only_an_admin_gets_in(world, groups):
    c = world.sign_in(False, usernames=("hana.sato",), groups=groups)
    assert c.get(URL).status_code == 401 and world.tool.calls == []


@pytest.mark.parametrize("answer", [[], {}, {"state": "ready"}, {"state": "new", "rows": []}, {"state": "ready", "rows": ["a"]},
                                    {"state": "failed", "rows": [ROW]}])
def test_an_answer_that_cannot_be_read_is_not_passed_on(world, answer):
    c = world.sign_in(usernames=("hana.sato",))
    world.tool.answer = answer
    assert c.get(URL).json()["tools"] == []
    assert c.get(URL).json()["not_answering"] == [{"id": "harbor", "name": "Harbor", "message": "Harbor sent an answer the console cannot read."}]


@pytest.mark.parametrize("flag", [None, False, "true", 1])
def test_a_tool_that_does_not_say_it_answers_is_not_asked(world, flag):
    world.tool.manifest = {**MANIFEST, "user_self_service": flag}
    c = world.sign_in(usernames=("hana.sato",))
    assert c.get(URL).json()["tools"] == [] and world.tool.calls == []


def test_a_tool_without_a_token_is_not_asked():
    tool = Harbor()
    with pytest.raises(PluginError, match="no token file"):
        Caller(tool, timeout=1).end_user_services({"id": "harbor", "base_url": "http://harbor.test"}, {"id": "u-hana", "roles": []},
                                          AwsIdentity("hana.sato", (), True))
    assert tool.calls == []
