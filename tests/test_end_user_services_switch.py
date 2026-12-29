"""End user services: its switch, the three checks and what the server refuses (tidewater_console/end_user_services.py).
Offline: a made-up tool, made-up people, a fake identity provider."""

from __future__ import annotations

import base64
import dataclasses
import json
import threading
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient

from fake_idp import IDP_ENTITY
from test_end_user_services import KEY, MANIFEST, READY, TOKEN, URL, World
from test_no_role import FILLED, walk
from tidewater_console import end_user_services, sample, session
from tidewater_console.app import create_app
from tidewater_console.end_user_services import NOBODY
from tidewater_console.plugins.client import PERSON_HEADER, Caller, PluginError, sign_person
from tidewater_console.signin.web import BROWSER
from tidewater_console.signin.providers import IdentityCenterProvider

pytestmark = pytest.mark.end_user_services

SWITCH = "/api/v1/settings/end-user-services"
HOME = {"Origin": "https://console.test"}


@pytest.fixture()
def world(tmp_path):
    w = World(tmp_path)
    tool, w.settings_doc = w.tool, {"values": {}, "status": [{"label": "Groups", "tone": "ok", "line": "Every group has its role."}]}

    def answer(method, url, headers, body, timeout):
        status, raw = tool(method, url, headers, body, timeout)
        return (200, json.dumps(w.settings_doc).encode()) if urlsplit(url).path == "/v1/settings" else (status, raw)

    # The team's AWS sign-in address is known, which files need (one of the checks).
    settings = dataclasses.replace(w.app.state.settings, install_aws_start_url="https://made-up.awsapps.com/start", install_aws_region="us-east-1")
    w.app = create_app(settings, key=KEY, folder=tmp_path / "plugins.d", caller=Caller(answer, timeout=1))
    w.mine = w.app.state.end_user_services
    w.app.state.end_user_app.state = lambda: "ready"  # the app itself: test_end_user_api.py
    w.again = lambda: create_app(w.app.state.settings, key=KEY, folder=tmp_path / "plugins.d", caller=Caller(answer, timeout=1))
    return w


def switch_on(w) -> None:
    w.mine.tested, w.mine.wanted = IDP_ENTITY, True
    w.mine._write(True, IDP_ENTITY)


def run_test(w, admin, **kw):
    go = admin.post(SWITCH + "/test", json={}, headers=HOME).json()["go"]
    rid = parse_qs(urlsplit(go).query)["RelayState"][0]
    c = TestClient(w.app, base_url="https://console.test", follow_redirects=False)
    c.cookies.set(BROWSER, admin.cookies[BROWSER])  # the same browser, with nobody signed in
    r = c.post("/signin/saml/acs", data={"SAMLResponse": w.idp.response(in_response_to=rid, **kw), "RelayState": rid})
    return c, r


def test_off_by_default_and_then_nobody_else_gets_it(world):
    admin, kai = world.sign_in(usernames=("alex.moreno",)), world.sign_in(False, user_id="u-kai", usernames=("kai",), groups=("strangers",))
    assert admin.get(SWITCH).json() == {
        "on": False, "address": "https://console.test", "sign_in": True, "username": False, "test": None,
        "groups": {"done": True, "why": "", "counts": None, "tools": []}, "kinds": [],
        "page": {"help": "", "message": ""}, "plugins": world.app.state.own_shown.view(lambda p: False), "held_back": end_user_services.NOT_READY, "users": None, "aws_address": True}
    assert kai.get(URL).status_code == 401


def test_joined_with_who_runs_setup_and_with_the_lists_for_costs(world):
    # Two answers of /api/v1/me that came from two branches, and two calls only the console makes.
    switch_on(world)
    admin, kai = world.sign_in(usernames=("alex.moreno",)), world.sign_in(user_id="u-kai", usernames=("kai",), groups=("strangers",))
    me = admin.get("/api/v1/me").json()
    assert me["end_user_services"] is True and "runs_setup" not in me  # an admin who signed in with AWS may run setup too
    me = kai.get("/api/v1/me").json()
    assert me["end_user_services"] is True and "runs_setup" not in me
    assert kai.get("/api/v1/plugins/harbor/pages/boats").status_code == 403
    world.tool.calls.clear()
    world.app.state.unused._ask(world.app.state.plugins.plugins())
    (path, _, _, said), = world.tool.calls
    assert path == "/v1/unused" and not {"username", "groups", "groups_complete"} & set(said)


def test_the_signed_note_says_the_switch_is_on_and_only_while_it_is(world):
    admin = world.sign_in(usernames=("alex.moreno",))
    forged = sign_person("x" * 40, "u-evil", "Evil", ["tidewater_admin"], "harbor", aws=NOBODY, user_self_service_on=True)

    def told(c) -> dict:
        world.tool.calls.clear()
        assert c.get(URL, params={"user_self_service_on": "true", "on": "1"}, headers={PERSON_HEADER: forged, "X-User-Self-Service-On": "true", "X-My-Access-On": "true"}).status_code == 200
        (path, query, _, said), = world.tool.calls
        assert (path, query, said["username"]) == ("/v1/user-self-service", "", "alex.moreno")
        assert said.get("my_access_on") == said.get("user_self_service_on")  # its older name says the same
        return said

    assert "user_self_service_on" not in told(admin)  # off, whatever the browser sends; the team is answered all the same
    switch_on(world)
    assert told(admin)["user_self_service_on"] is True
    assert told(world.sign_in(user_id="u-alex", usernames=("alex.moreno",), groups=("strangers",)))["user_self_service_on"] is True
    world.mine.turn_off()
    assert "user_self_service_on" not in told(admin)


def test_a_note_with_the_switch_changed_is_refused():
    for on in (True, False):
        good = sign_person(TOKEN, "u-hana", "Hana", [], "harbor", aws=NOBODY, user_self_service_on=on)
        assert sample.read_person(TOKEN, good, "harbor")["id"] == "u-hana"
        v, part, sig = good.split(".")
        said = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
        assert (said.pop("user_self_service_on", None) is True) is on
        other = json.dumps(said if on else {**said, "user_self_service_on": True}, sort_keys=True, separators=(",", ":")).encode()
        assert sample.read_person(TOKEN, f"{v}.{base64.urlsafe_b64encode(other).rstrip(b'=').decode()}.{sig}", "harbor") is None


def test_no_other_call_says_the_switch_is_on(world):
    switch_on(world)
    admin = world.sign_in(usernames=("alex.moreno",))
    for path in ("harbor/pages/boats", "harbor/forms/boats", "harbor/settings", "needs", "now", "agents"):
        admin.get("/api/v1/plugins/" + path)
    for path in ("plan", "apply"):
        admin.post(f"/api/v1/plugins/harbor/{path}", json={"plan": {"a": 1}}, headers=HOME)
    admin.get(SWITCH)
    plugged = world.app.state.plugins.plugins()
    world.app.state.unused._ask(plugged)
    world.app.state.catalog_lists._ask(plugged)
    seen = {p for p, *_ in world.tool.calls}
    assert seen >= {"/v1/pages/boats", "/v1/needs", "/v1/plan", "/v1/apply", "/v1/settings", "/v1/unused", "/v1/catalog", "/v1/user-self-service"}
    for path, _, _, said in world.tool.calls:
        assert (said.get("user_self_service_on") is True) is (path == "/v1/user-self-service"), path


def test_what_a_tool_can_list_is_asked_once_and_as_nobody(world):
    admin = world.sign_in(usernames=("alex.moreno",))
    world.tool.answer = {**READY, "rows": []}
    assert admin.get(SWITCH).json()["kinds"] == []  # not said: asked again
    world.tool.answer = {"state": "needs_permission", "rows": [], "kinds": ["warehouse", "bucket", "boat", ["x"]]}
    world.tool.calls.clear()
    for _ in range(2):
        assert admin.get(SWITCH).json()["kinds"] == ["bucket", "warehouse"]
    (_, _, _, said), = [c for c in world.tool.calls if c[0] == "/v1/user-self-service"]
    assert (said["username"], said["groups"], said["groups_complete"]) == (None, [], False)
    world.tool.manifest = {**MANIFEST, "user_self_service": False}
    world.app.state.plugins.__init__(world.app.state.plugins.folder, lambda *a, **k: world.tool.manifest)
    assert admin.get(SWITCH).json()["kinds"] == []


def test_turn_on_waits_for_what_it_needs_and_not_for_the_groups_match(world):
    admin = world.sign_in(usernames=("alex.moreno",))
    r = admin.post(SWITCH, json={"on": True}, headers=HOME)
    assert (r.status_code, r.json()["error"]) == (409, end_user_services.NOT_READY) and not world.mine.on()
    run_test(world, admin, usernames=("alex.moreno",))
    world.settings_doc = {"status": [{"label": "Groups", "tone": "idle", "line": "2 of 3"}]}
    now = admin.post(SWITCH, json={"on": True}, headers=HOME).json()
    assert now["on"] is True and now["groups"]["why"] == "to_match" and now["held_back"] == ""  # still shown as to do
    assert world.mine.turn_off()
    world.app.state.team_aws.in_file = None  # where the team signs in to AWS is not known
    assert admin.post(SWITCH, json={"on": True}, headers=HOME).status_code == 409 and not world.mine.on()


def test_the_test_signs_no_one_in_and_then_it_can_be_turned_on_and_off(world):
    admin = world.sign_in(usernames=("alex.moreno",))
    c, r = run_test(world, admin, usernames=("alex.moreno",), user_id="u-alex")
    assert (r.status_code, r.headers["location"]) == (303, "/app/settings/end-user-services#tested")
    assert session.COOKIE not in c.cookies and c.get("/api/v1/me").status_code == 401
    now = admin.get(SWITCH).json()
    assert now["username"] is True and now["test"] == {"state": "worked", "username": "alex.moreno"}
    assert "alex.moreno" not in world.mine.path.read_text()  # the name stays in memory
    assert admin.post(SWITCH, json={"on": True}, headers=HOME).json()["on"] is True
    assert admin.get("/api/v1/me").json()["end_user_services"] is True
    assert world.again().state.end_user_services.on() is True  # kept over a restart
    assert admin.post(SWITCH, json={"on": False}, headers=HOME).json()["on"] is False
    assert world.again().state.end_user_services.on() is False


def test_a_switch_saved_before_the_new_name_is_still_on(world):
    folder = world.mine.path.parent
    folder.mkdir(mode=0o700, exist_ok=True)
    old = folder / "my-access.json"
    old.write_text(json.dumps({"v": 1, "on": True, "tested": IDP_ENTITY, "at": 1766700000}))
    old.chmod(0o600)
    again = world.again()
    assert again.state.end_user_services.on() is True and sorted(p.name for p in folder.glob("*self-service*")) == []
    assert again.state.end_user_services.turn_off() and json.loads(old.read_text())["on"] is False


def test_a_test_without_a_name_or_with_a_changed_answer_does_not_count(world):
    admin = world.sign_in(usernames=("alex.moreno",))
    run_test(world, admin)
    assert admin.get(SWITCH).json()["test"] == {"state": "no_username", "username": None}
    run_test(world, admin, usernames=("robin@example.com",), tamper="email")
    now = admin.get(SWITCH).json()
    assert now["test"]["state"] == "refused" and now["username"] is False


def test_a_test_answer_counts_once(world):
    admin = world.sign_in(usernames=("alex.moreno",))
    go = admin.post(SWITCH + "/test", json={}, headers=HOME).json()["go"]
    rid = parse_qs(urlsplit(go).query)["RelayState"][0]
    form = {"SAMLResponse": world.idp.response(in_response_to=rid, usernames=("alex.moreno",)), "RelayState": rid}
    c = TestClient(world.app, base_url="https://console.test", follow_redirects=False)
    c.cookies.set(BROWSER, admin.cookies[BROWSER])
    assert c.post("/signin/saml/acs", data=form).status_code == 303
    assert c.post("/signin/saml/acs", data=form).status_code == 403 and session.COOKIE not in c.cookies


def test_another_identity_provider_has_to_be_tested_again(world):
    switch_on(world)
    assert world.mine.named()
    world.mine.tested = "https://other.test/saml"
    assert not world.mine.named()


@pytest.mark.parametrize("doc, want", [
    ({"groups": {"matched": 3, "total": 3}}, (True, (3, 3))), ({"groups": {"matched": 2, "total": 3}}, (False, (2, 3))),
    ({"groups": {"matched": 0, "total": 0}}, (False, (0, 0))), ({"groups": {"matched": True, "total": 1}}, (False, None)),
    ({"groups": {"matched": 4, "total": 3}}, (False, None)), ({"status": [{"label": "groups", "tone": "ok"}]}, (True, None)),
    ({"status": [{"label": "Groups", "tone": "idle"}]}, (False, None)), ({"status": "x"}, (False, None)), ([], (False, None)), ({}, (False, None))])
def test_how_a_tools_groups_stand(doc, want):
    assert end_user_services.groups_of(doc) == want


def test_the_tools_to_open_are_named_to_the_team(world):
    admin = world.sign_in(usernames=("alex.moreno",))
    world.settings_doc = {"groups": {"matched": 2, "total": 3}}
    assert admin.get(SWITCH).json()["groups"] == {"done": False, "why": "to_match", "counts": {"matched": 2, "total": 3},
                                                  "tools": [{"id": "harbor", "name": "Harbor"}]}
    world.tool.manifest = {**MANIFEST, "user_self_service": False}
    world.app.state.plugins.__init__(world.app.state.plugins.folder, lambda *a, **k: world.tool.manifest)
    world.mine.tested = IDP_ENTITY
    now = admin.get(SWITCH).json()
    assert now["groups"]["why"] == "no_tool" and now["held_back"] == end_user_services.NOT_READY  # nothing to show people
    assert admin.post(SWITCH, json={"on": True}, headers=HOME).status_code == 409 and not world.mine.on()


@pytest.mark.parametrize("groups", [("readers",), ("strangers",)])
def test_only_the_team_sees_or_turns_the_switch(world, groups):
    for on, refused in ((False, 401), (True, 403)):  # off: not even signed in
        if on:
            switch_on(world)
        c = world.sign_in(on, usernames=("hana.sato",), groups=groups)
        assert c.get(SWITCH).status_code == refused
        assert c.post(SWITCH, json={"on": not on}, headers=HOME).status_code == refused
        assert c.post(SWITCH + "/test", json={}, headers=HOME).status_code == refused
        assert world.mine.on() is on
    stranger = TestClient(world.app, base_url="https://console.test")
    assert stranger.get(SWITCH).status_code == 401 and stranger.post(SWITCH, json={"on": False}, headers=HOME).status_code == 401


@pytest.mark.parametrize("body", [{}, {"on": "true"}, {"on": 1}, [], None])
def test_only_a_real_yes_or_no_turns_it(world, body):
    admin = world.sign_in(usernames=("alex.moreno",))
    switch_on(world)
    assert admin.post(SWITCH, json=body, headers=HOME).status_code == 422 and world.mine.on()


def test_somebody_with_no_role_gets_their_list_and_no_tools_name(world):
    switch_on(world)
    c = world.sign_in(user_id="u-hana", name="Hana", usernames=("hana.sato",), groups=("strangers",))
    assert c.get("/api/v1/me").json()["end_user_services"] is True and c.get("/api/v1/me").json()["roles"] == []
    assert c.get(URL).json() == {"person": {"state": "ok", "username": "hana.sato"}, "tools": [{"answer": READY}], "not_answering": []}
    assert world.tool.calls[-1][3]["roles"] == [] and world.tool.calls[-1][3]["username"] == "hana.sato"
    world.tool.answer = {}
    r = c.get(URL)
    assert r.json()["not_answering"] == [{}] and "arbor" not in r.text


def test_every_other_address_is_refused_to_somebody_with_no_role(world):
    """Every route of the console, and some that are none: only the ones named in end_user_services.OPEN and under it answer."""
    switch_on(world)
    c = world.sign_in(user_id="u-hana", usernames=("hana.sato",), groups=("strangers",))
    seen = 0
    for r in walk(world.app.routes):
        path = r.path
        for name, value in FILLED.items():
            path = path.replace(name, value)
        if path in end_user_services.OPEN or path.startswith(end_user_services.OPEN_UNDER):
            continue
        for m in r.methods - {"HEAD", "OPTIONS"}:
            got = c.request(m, path, headers=HOME, json=None if m == "GET" else {"plan": {}})
            assert (got.status_code, got.json()["error"]) == (403, end_user_services.ONE_PAGE), (m, path)
            seen += 1
    assert seen > 40 and world.tool.calls == []
    for path in ("/api/v1/end-user-services/x", "/api/v1/end-user-services/", "/api/v1/ME", "//api/v1/plugins", "/api/v1/me/../plugins", "/api/v1/%70lugins",
                 "/app/../api/v1/plugins", "/docs", "/x"):
        got = c.get("https://console.test" + path)
        assert got.status_code in (403, 404, 503) and "arbor" not in got.text, path
    assert world.tool.calls == []
    assert c.post("/signin/sign-out", headers=HOME).json()["signed_out"] is True


def test_turned_off_it_ends_at_once_for_who_is_signed_in(world):
    switch_on(world)
    c = world.sign_in(usernames=("hana.sato",), groups=("strangers",))
    assert c.get(URL).status_code == 200
    assert world.mine.turn_off()
    assert c.get(URL).status_code == c.get("/api/v1/me").status_code == 401


def test_it_is_not_on_without_identity_center(world):
    switch_on(world)
    world.app.state.provider.set(None, None)
    assert not world.mine.on()


@pytest.mark.parametrize("text", ["{", "[]", '{"on": "yes"}', '{"on": 1, "tested": 5}'])
def test_a_damaged_file_means_off(world, text):
    world.mine.path.write_text(text)
    world.mine.path.chmod(0o600)
    assert world.again().state.end_user_services.on() is False


def test_the_consoles_sign_in_page_only_adds_the_way_to_end_user_services_while_it_is_on(world, monkeypatch):
    c = TestClient(world.app, base_url="https://console.test", follow_redirects=False)
    monkeypatch.setattr(world.app.state.first_run.owner, "exists", lambda: True)
    before = c.get("/signin/local?next=/app/settings/tags").text
    switch_on(world)
    door = c.get("/signin/local?next=/app/settings/tags").text
    link = '<p class="cap">Not an admin? <a href="/end-user-services">Go to End user services</a></p>'
    assert link not in before and door.replace(link, "") == before and "Sign in with AWS" in door and 'type="password"' not in door
    assert "next=%2Fapp%2Fsettings%2Ftags&amp;owner=1" in door
    assert 'type="password"' in c.get("/signin/local?owner=1&next=/app/settings/tags").text
    assert "back from AWS" in c.get("/signin/local?next=/app/first-run%23paste-signed-out").text
    assert "//evil" not in c.get("/signin/local?next=//evil.test").text


def test_sample_mode_has_no_switch(tmp_path):
    from test_console import sample_console
    c = sample_console(tmp_path)
    c.get("/signin/start")
    # The page is there, with made-up lists (tests/test_sample_costs.py); its switch is not.
    assert c.get(SWITCH).status_code == 404 and c.get("/api/v1/me").json()["end_user_services"] is True


# The finds of the security read: a turn-off wins, only the tested provider counts,
# off counts before it is saved, and a list on its way is not sent.

class Gate:
    """Holds a call where a test wants it: `inside` once it is there, `go` to let it on."""

    def __init__(self) -> None:
        self.inside, self.go = threading.Event(), threading.Event()

    def wait(self) -> None:
        self.inside.set()
        assert self.go.wait(10)


def beside(call) -> tuple[threading.Thread, dict]:
    got: dict = {}
    t = threading.Thread(target=lambda: got.update(r=call()))
    t.start()
    return t, got


def saved(w) -> dict:
    return json.loads(w.mine.path.read_text())


def other_provider(w, entity="https://other.test/saml") -> None:
    slot = w.app.state.provider
    slot.set(IdentityCenterProvider(None, saml=dataclasses.replace(slot.provider.saml, idp_entity_id=entity)), slot.rule)


def test_a_test_answer_during_a_turn_off_does_not_turn_it_on_again(world, monkeypatch):
    switch_on(world)
    admin = world.sign_in(usernames=("alex.moreno",))
    gate, real = Gate(), end_user_services.state.write

    def slow(path, doc, *a, **kw):
        if doc.get("on") is False and not gate.inside.is_set():
            gate.wait()
        return real(path, doc, *a, **kw)

    monkeypatch.setattr(end_user_services.state, "write", slow)
    off, said = beside(lambda: admin.post(SWITCH, json={"on": False}, headers=HOME))
    assert gate.inside.wait(10)
    test, _ = beside(lambda: run_test(world, admin, usernames=("alex.moreno",)))
    test.join(1)  # it has read the switch by now, or waits for the turn-off
    gate.go.set()
    off.join(10), test.join(10)
    assert said["r"].json()["on"] is False
    assert not world.mine.on() and saved(world)["on"] is False and world.mine.named()


def test_a_turn_off_while_a_test_is_being_saved_wins(world, monkeypatch):
    switch_on(world)
    admin = world.sign_in(usernames=("alex.moreno",))
    gate, real = Gate(), end_user_services.state.write

    def slow(path, doc, *a, **kw):
        if doc.get("on") is True:
            gate.wait()
        return real(path, doc, *a, **kw)

    monkeypatch.setattr(end_user_services.state, "write", slow)
    test, _ = beside(lambda: run_test(world, admin, usernames=("alex.moreno",)))
    assert gate.inside.wait(10)
    off, _ = beside(lambda: admin.post(SWITCH, json={"on": False}, headers=HOME))
    off.join(1)
    assert not world.mine.on()  # at once, before the disk is free
    gate.go.set()
    test.join(10), off.join(10)
    assert not world.mine.on() and saved(world)["on"] is False


@pytest.mark.parametrize("held", ["groups", "disk"])
def test_a_turn_on_that_began_before_a_turn_off_is_dropped(world, monkeypatch, held):
    switch_on(world)
    admin = world.sign_in(usernames=("alex.moreno",))
    assert admin.post(SWITCH, json={"on": False}, headers=HOME).json()["on"] is False
    gate, groups, write = Gate(), end_user_services.groups_of, end_user_services.state.write

    def slow_groups(doc):
        if not gate.inside.is_set():
            gate.wait()
        return groups(doc)

    def slow_write(path, doc, *a, **kw):
        if doc.get("on") is True:
            gate.wait()
        return write(path, doc, *a, **kw)

    if held == "groups":
        monkeypatch.setattr(end_user_services, "groups_of", slow_groups)
    else:
        monkeypatch.setattr(end_user_services.state, "write", slow_write)
    on, got = beside(lambda: admin.post(SWITCH, json={"on": True}, headers=HOME))
    assert gate.inside.wait(10)
    off, said = beside(lambda: admin.post(SWITCH, json={"on": False}, headers=HOME))
    off.join(1)
    gate.go.set()
    on.join(10), off.join(10)
    assert (got["r"].status_code, got["r"].json()["error"]) == (409, end_user_services.TURNED_OFF)
    assert said["r"].json()["on"] is False and not world.mine.on() and saved(world)["on"] is False
    assert admin.post(SWITCH, json={"on": True}, headers=HOME).json()["on"] is True  # a new press counts


def test_another_identity_center_turns_it_off_and_ends_the_sign_ins_through_the_old_one(world):
    switch_on(world)
    hana = world.sign_in(user_id="u-hana", usernames=("hana.sato",), groups=("strangers",))
    owner = TestClient(world.app, base_url="https://console.test")
    owner.cookies.set(session.COOKIE, world.app.state.sessions.issue("u-owner", "Sam", [], 600, ("console-admins",)))  # not through a provider
    assert hana.get(URL).status_code == 200
    calls = len(world.tool.calls)
    other_provider(world)
    assert not world.mine.on() and not world.mine.named() and saved(world)["on"] is False
    assert hana.get(URL).status_code == 401 and hana.get("/api/v1/me").status_code == 401 and len(world.tool.calls) == calls
    assert owner.get("/api/v1/me").status_code == 200
    other_provider(world, IDP_ENTITY)  # the first one again: tested before, but not turned on since
    assert not world.mine.on() and hana.get(URL).status_code == 401


def test_the_same_identity_center_again_ends_nothing(world):
    switch_on(world)
    hana = world.sign_in(user_id="u-hana", usernames=("hana.sato",), groups=("strangers",))
    other_provider(world, IDP_ENTITY)  # another admin group, say, or a new certificate
    assert world.mine.on() and hana.get(URL).status_code == 200


def test_a_sign_in_under_way_through_the_old_provider_is_not_kept(world, monkeypatch):
    provider = world.app.state.provider.provider
    real = provider.finish

    def finish(form, now, browser=""):
        found = real(form, now, browser)
        other_provider(world)
        return found

    monkeypatch.setattr(provider, "finish", finish)
    c = TestClient(world.app, base_url="https://console.test", follow_redirects=False)
    r = c.post("/signin/saml/acs", data={"SAMLResponse": world.idp.response(groups=("console-admins",), usernames=("hana.sato",)), "RelayState": ""})
    assert r.status_code == 403 and "changed just now" in r.text and c.get("/api/v1/me").status_code == 401


def test_after_a_restart_with_another_provider_it_is_off_for_good(world):
    switch_on(world)
    world.mine._write(True, "https://other.test/saml")
    assert not world.again().state.end_user_services.on() and saved(world)["on"] is False


def test_a_test_that_brings_no_name_turns_it_off(world):
    switch_on(world)
    admin = world.sign_in(usernames=("alex.moreno",))
    run_test(world, admin)
    assert not world.mine.on() and saved(world)["on"] is False
    run_test(world, admin, usernames=("alex.moreno",))
    assert world.mine.named() and not world.mine.on()


def test_a_turn_off_that_cannot_be_saved_is_off_all_the_same(world, monkeypatch):
    switch_on(world)
    admin = world.sign_in(usernames=("alex.moreno",))
    hana = world.sign_in(user_id="u-hana", usernames=("hana.sato",), groups=("strangers",))

    def full(*a, **kw):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(end_user_services.state, "write", full)
    r = admin.post(SWITCH, json={"on": False}, headers=HOME)
    assert (r.status_code, r.json()["error"]) == (500, end_user_services.OFF_NOT_SAVED)
    assert not world.mine.on() and hana.get(URL).status_code == 401
    r = admin.post(SWITCH, json={"on": True}, headers=HOME)
    assert (r.status_code, r.json()["error"]) == (500, end_user_services.NOT_SAVED) and not world.mine.on()


@pytest.mark.parametrize("what, status", [("off", 401), ("provider", 401)])
def test_a_list_on_its_way_is_not_sent(world, monkeypatch, what, status):
    switch_on(world)
    hana = world.sign_in(user_id="u-hana", usernames=("hana.sato",), groups=("strangers",))
    gate, real = Gate(), Caller.end_user_services

    def slow(self, *a):
        gate.wait()
        return real(self, *a)

    monkeypatch.setattr(Caller, "end_user_services", slow)
    t, got = beside(lambda: hana.get(URL))
    assert gate.inside.wait(10)
    if what == "off":
        world.mine.turn_off()
    else:
        other_provider(world)
    gate.go.set()
    t.join(10)
    assert got["r"].status_code == status and "rows" not in got["r"].text


def several(*tools):
    """The switch's page with these made-up tools: (name, its settings, its kinds)."""
    from types import SimpleNamespace as NS

    from fastapi import FastAPI

    there = [NS(id=n.lower(), name=n, usable=True, registration=(settings, kinds), manifest={"user_self_service": True, "version": "1"})
             for n, settings, kinds in tools]
    caller = NS(call=lambda reg, *a: reg[0], end_user_services=lambda reg, *a, **k: {"kinds": reg[1]} if reg[1] else {})
    switch = NS(on=lambda: False, provider=lambda: None, named=lambda: False, last=None)
    app = FastAPI()
    app.include_router(end_user_services.build_router(switch, NS(plugins=lambda: there, get=lambda i: None), caller, lambda r: {"roles": ["team"]}, "team", lambda: "",
                                                      NS(help="", message="", view=lambda connected: []), lambda: {"users": None, "aws_address": True}, lambda: ""))
    return TestClient(app).get(SWITCH).json()


def test_several_tools_count_the_same_groups_so_they_are_not_added_up():
    three = {"groups": {"matched": 3, "total": 3}}
    doc = several(("S3", three, ["bucket"]), ("EC2", three, ["server"]), ("Redshift", three, ["warehouse"]))
    assert doc["groups"] == {"done": True, "why": "", "counts": {"matched": 3, "total": 3}, "tools": []}
    assert doc["kinds"] == ["bucket", "server", "warehouse"]
    doc = several(("S3", three, ["bucket"]), ("EC2", {"groups": {"matched": 1, "total": 3}}, ["server"]))
    assert doc["groups"] == {"done": False, "why": "to_match", "counts": None, "tools": [{"id": "ec2", "name": "EC2"}],
                             "each": [{"name": "S3", "matched": 3, "total": 3}, {"name": "EC2", "matched": 1, "total": 3}]}


def test_no_kind_is_named_while_one_tool_has_not_said_its_own():
    fine = {"status": [{"label": "Groups", "tone": "ok"}]}
    assert several(("S3", fine, ["bucket"]), ("EC2", fine, None))["kinds"] == []


def test_a_note_with_no_role_is_for_end_user_services_alone_and_only_while_it_is_on(tmp_path):
    """Three tools beside each other: one list each, and nothing else for somebody with no role in any of them."""
    said, token = [], tmp_path / "made-up.token"
    token.write_text(TOKEN)
    token.chmod(0o600)

    def answer(method, url, headers, body, timeout):
        said.append((urlsplit(url).path, headers.get(PERSON_HEADER)))
        return 200, json.dumps(READY).encode()
    caller, hana = Caller(answer, timeout=1), {"id": "u-hana", "name": "Hana", "roles": []}
    caller.tool_role = lambda person, tool: ""
    who = end_user_services.NOBODY
    for tool in ("ec2", "redshift", "s3"):
        reg = {"id": tool, "base_url": "http://127.0.0.1:1", "manifest": "/v1/plugin.json", "token_file": str(token)}
        assert caller.end_user_services(reg, hana, who, on=True) == READY
        note = json.loads(base64.urlsafe_b64decode(said[-1][1].split(".")[1] + "=="))
        assert (note["roles"], note["team"], note["user_self_service_on"], note["aud"]) == ([], False, True, tool)
        n = len(said)
        for refused in (lambda: caller.end_user_services(reg, hana, who, on=False), lambda: caller.call(reg, "GET", "/v1/pages/x", hana),
                        lambda: caller.call(reg, "GET", "/v1/user-self-service", hana), lambda: caller.call(reg, "GET", "/v1/my-access", hana), lambda: caller.call(reg, "POST", "/v1/apply", hana, {})):
            with pytest.raises(PluginError) as e:
                refused()
            assert e.value.status == 403
        assert len(said) == n


def test_a_test_answer_counts_only_in_the_browser_that_asked(world):
    """As with the sign-in and its own test (test_signin_mends.py): nobody finishes the admin's test with a sign-in of their own."""
    admin = world.sign_in(usernames=("alex.moreno",))
    go = admin.post(SWITCH + "/test", json={}, headers=HOME).json()["go"]
    rid = parse_qs(urlsplit(go).query)["RelayState"][0]
    form = {"SAMLResponse": world.idp.response(in_response_to=rid, usernames=("mallory",)), "RelayState": rid}
    for value in (None, "x" * 43):
        other = TestClient(world.app, base_url="https://console.test", follow_redirects=False)
        if value:
            other.cookies.set(BROWSER, value)
        r = other.post("/signin/saml/acs", data=form)
        assert r.status_code == 403 and "This test wasn’t started in this browser" in r.text
    assert world.mine.last is None and not world.mine.tested
    r = admin.post("/signin/saml/acs", data={"SAMLResponse": world.idp.response(in_response_to=rid, usernames=("alex.moreno",)), "RelayState": rid})
    assert r.status_code == 303 and world.mine.last == {"state": "worked", "username": "alex.moreno"}
