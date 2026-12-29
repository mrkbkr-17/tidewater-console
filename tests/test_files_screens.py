"""The screens round the Files page's AWS sign-in: the role to use next time, Change role, and the team's
AWS sign-in address in Settings. Offline: the stand-ins of test_files_signin.py, made-up people."""

from __future__ import annotations

import json
import logging
import threading

import pytest
from fastapi.testclient import TestClient

from test_files_attacks import allowed_by, through_aws
from test_files_signin import ACCOUNT, KEY_ID, PAGE, PORTAL, SECRET, SIGN, TOKEN, World
from test_no_role import BASE
from test_users_roles import sign_in
from tidewater_console import team_aws
from tidewater_console.aws_signin import DeviceSignIn
from tidewater_console.firstrun import state
from tidewater_console.plugins import files_signin as F
from tidewater_console.tool_steps import aws_address as A
from tidewater_console.tool_steps.progress import ProgressError

ADDRESS = "/api/v1/settings/aws/address"
TRY = f"{ADDRESS}/try"
TEAM = "https://team.awsapps.com/start"


@pytest.fixture()
def w(tmp_path):
    made = World(tmp_path)
    made.aws.roles = ["Look", "Work"]
    return made


@pytest.fixture()
def bare(tmp_path):
    """No address in the settings file."""
    return World(tmp_path, TIDEWATER_CONSOLE_INSTALL_AWS_START_URL="")


def picked(c, role="Work", keep=True, **start):
    assert c.post(SIGN, json=start).json()["state"] == "code"
    assert c.get(SIGN).json()["state"] == "role"
    assert c.post(f"{SIGN}/role", json={"role": role, "keep": keep}).json()["state"] == "in"


def kept(w):
    return (state.read(w.folder / F.ROLES_FILE) or {}).get("roles", {})


# ------------------------------------------------------------------ the role to use next time

def test_a_kept_role_is_only_a_name_and_is_used_without_asking(w):
    c = w.person("ana")
    picked(c)
    text = (w.folder / F.ROLES_FILE).read_text()
    assert list(kept(w).values()) == ["Work"] and set(json.loads(text)) == {"v", "roles"}
    assert not [v for v in (KEY_ID, SECRET, TOKEN, PORTAL, "KQXT", ACCOUNT, "ana") if v in text]
    assert c.get(PAGE).json()["sign_in"] | {"line": ""} == {"state": "signed-in", "line": "", "role": "Work", "change_role": True}
    assert c.post(f"{SIGN}/end", json={}).json() == {"state": "out"}
    assert c.get(SIGN).json() == {"state": "out", "role": "Work"}
    c.post(SIGN, json={})
    assert c.get(SIGN).json()["state"] == "in" and w.aws.asked[-1][1].endswith("role_name=Work")


def test_not_ticked_forgets_the_kept_one_and_use_another_role_asks(w):
    c = w.person("ana")
    picked(c)
    c.post(f"{SIGN}/end", json={})
    picked(c, "Look", keep=False, another=True)
    assert kept(w) == {}
    c.post(f"{SIGN}/end", json={})
    assert c.get(SIGN).json() == {"state": "out"}


def test_one_persons_kept_role_is_never_used_for_another(w):
    picked(w.person("ana"))
    bo = w.person("bo")
    assert bo.get(SIGN).json() == {"state": "out"}
    bo.post(SIGN, json={})
    assert bo.get(SIGN).json() == {"state": "role", "roles": ["Look", "Work"]}


def test_nor_in_another_aws_account(w):
    c = w.person("ana")
    picked(c)
    c.post(f"{SIGN}/end", json={})
    w.tool.account = "444455556666"
    assert c.get(SIGN).json() == {"state": "out"}
    c.post(SIGN, json={})
    assert c.get(SIGN).json()["state"] == "role"


@pytest.mark.parametrize("left", [["Look", "Other"], ["Look"]])
def test_a_role_taken_away_opens_the_list_and_is_forgotten(w, left):
    c = w.person("ana")
    picked(c)
    c.post(f"{SIGN}/end", json={})
    w.aws.roles = left
    c.post(SIGN, json={})
    assert c.get(SIGN).json() == {"state": "role", "roles": left, "gone": "Work"}     # with one left too
    assert kept(w) == {}


def test_somebody_else_pressing_allow_forgets_nothing_and_names_nothing(w):
    allowed_by(w, "ana")
    c = through_aws(w, "ana", "ana")
    picked(c)
    c.post(f"{SIGN}/end", json={})
    allowed_by(w, "bo")
    w.aws.roles = ["bo-only"]
    c.post(SIGN, json={})
    r = c.get(SIGN)
    assert r.json()["why"] == "someone-else" and "bo-only" not in r.text and list(kept(w).values()) == ["Work"]


def test_a_damaged_file_of_kept_roles_only_asks_again(w):
    c = w.person("ana")
    picked(c)
    c.post(f"{SIGN}/end", json={})
    (w.folder / F.ROLES_FILE).write_text("{")
    c.post(SIGN, json={})
    assert c.get(SIGN).json()["state"] == "role"


def test_no_more_are_kept_than_fit(tmp_path):
    roles = F.KeptRoles(tmp_path)
    for n in range(F.MAX_KEPT + 5):
        roles.put(f"p{n}", ACCOUNT, "R" * 64)
    assert roles.get("p0", ACCOUNT) == "" and roles.get(f"p{F.MAX_KEPT + 4}", ACCOUNT) == "R" * 64
    assert (tmp_path / F.ROLES_FILE).stat().st_size < state.MAX_BYTES
    roles.clear()
    assert not roles.any()


# ------------------------------------------------------------------ Change role

def test_the_sign_in_there_was_works_until_the_new_one_is_done(w):
    c = w.person("ana")
    picked(c)
    before = next(iter(w.files.own.values()))
    assert c.post(SIGN, json={"change": True}).json()["changing"] is True
    assert c.get(PAGE).json()["sign_in"]["role"] == "Work"
    now = c.get(SIGN).json()
    assert now == {"state": "role", "roles": ["Look", "Work"], "in_use": "Work", "changing": True}
    assert before.header and c.get(PAGE).json()["sign_in"]["state"] == "signed-in"
    assert c.post(f"{SIGN}/role", json={"role": "Look", "keep": True}).json() == {"state": "in"}
    assert before.header == "" and not w.files.changing and c.get(PAGE).json()["sign_in"]["role"] == "Look"
    assert list(kept(w).values()) == ["Look"]


def test_keep_this_role_drops_only_the_new_one(w):
    c = w.person("ana")
    picked(c)
    c.post(SIGN, json={"change": True})
    c.get(SIGN)
    new = next(iter(w.files.changing.values()))
    assert c.post(f"{SIGN}/keep", json={}).json() == {"state": "in"}
    assert new.signin is None and not w.files.changing and c.get(PAGE).json()["sign_in"]["role"] == "Work"


def test_a_refused_change_leaves_the_sign_in_and_sign_out_drops_both(w):
    c = w.person("ana")
    picked(c)
    w.aws.allowed = "access_denied"
    c.post(SIGN, json={"change": True})
    assert c.get(SIGN).json() == {"state": "refused", "message": F.DENIED, "changing": True}
    assert c.get(PAGE).json()["sign_in"]["state"] == "signed-in"
    w.app.state.sessions.end("ana")
    assert not w.files.own and not w.files.changing


def test_a_tool_cannot_send_the_consoles_own_marks(bare, monkeypatch):
    import test_files_signin as S
    monkeypatch.setitem(S.NEEDED, "sign_in", {**S.NEEDED["sign_in"], "role": "odd", "change_role": True})
    doc = bare.person("ana").get(PAGE).json()["sign_in"]
    assert "role" not in doc and "change_role" not in doc and doc["no_address"] is True


# ------------------------------------------------------------------ how long AWS's token waits

def test_awss_token_waits_for_a_role_ten_minutes_at_most(w):
    c = w.person("ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json()["state"] == "role"
    own = next(iter(w.files.own.values()))
    signin = own.signin
    w.later = F.PICK_SECONDS - 5
    assert c.get(SIGN).json()["state"] == "role" and signin.signed_in
    w.later = F.PICK_SECONDS + 1
    r = c.post(f"{SIGN}/role", json={"role": "Work", "keep": True})
    assert r.status_code == 409 and r.json()["error"] == F.NOT_PICKED
    assert not signin.signed_in and own.signin is None and own.roles == [] and own.header == "" and kept(w) == {}
    assert c.get(SIGN).json() == {"state": "refused", "message": F.NOT_PICKED}


def test_it_goes_by_itself_when_nobody_asks_again(w, monkeypatch):
    monkeypatch.setattr(F, "PICK_SECONDS", 0)
    c = w.person("ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json()["state"] == "role"
    own = next(iter(w.files.own.values()))
    signin, timer = own.signin, own.timer
    timer.join(5)
    assert not timer.is_alive() and not signin.signed_in and own.signin is None


def test_a_change_of_role_not_picked_in_time_leaves_the_sign_in(w):
    c = w.person("ana")
    picked(c)
    c.post(SIGN, json={"change": True})
    assert c.get(SIGN).json()["state"] == "role"
    new = next(iter(w.files.changing.values()))
    w.later = F.PICK_SECONDS + 1
    assert c.get(SIGN).json() == {"state": "refused", "message": F.NOT_PICKED, "changing": True} and new.signin is None
    assert c.get(PAGE).json()["sign_in"]["role"] == "Work"


# ------------------------------------------------------------------ the team's address

def admin(w):
    c = TestClient(w.app, base_url=BASE, follow_redirects=False)
    sign_in(w.idp, c, ("console-admins",), "sam", "Sam")
    assert c.get("/api/v1/me").json().get("aws_address") is True, c.get("/api/v1/me").text
    return c


def test_an_address_saved_is_used_at_once_and_after_a_change_too(bare):
    made = []
    bare.app.state.team_aws.make = lambda url, region, name: made.append((url, region, name)) or a_signin(bare, url, region, name)
    bare.files.make_signin = lambda: bare.app.state.team_aws.signin("Tidewater")
    sam, ana = admin(bare), bare.person("ana")
    assert sam.get(ADDRESS).json()["from"] == "" and ana.post(SIGN, json={}).status_code == 404
    r = sam.put(ADDRESS, json={"address": "team.awsapps.com/start/#/x", "region": "eu-west-1", "sure": ""}).json()
    assert (r["from"], r["address"], r["region"], r["by"]) == ("admin", TEAM, "eu-west-1", "Sam")
    assert ana.post(SIGN, json={}).json()["state"] == "code" and made[-1] == (TEAM, "eu-west-1", "Tidewater")
    sam.put(ADDRESS, json={"address": "https://d-1.us-west-2.portal.amazonaws.com", "region": "", "sure": ""})
    ana.post(SIGN, json={})
    assert made[-1][:2] == ("https://d-1.us-west-2.portal.amazonaws.com", "us-west-2")


def a_signin(w, url, region, name):
    return DeviceSignIn(url, region, http=w.aws, clock=w.aws.clock, name=name)


@pytest.mark.parametrize("sent, field, words", [
    ({"address": ""}, "address", team_aws.WORDS[A.FIRST]), ({"address": TEAM}, "region", team_aws.WORDS[A.PICK_REGION]),
    ({"address": "https://console.aws.amazon.com/"}, "address", team_aws.WORDS[A.CONSOLE]), ({"address": "a" + "@b.example"}, "address", A.EMAIL),
    ({"address": "AKIA" + "X" * 16}, "address", A.KEY), ({"address": "https://sign.example/x"}, "address", team_aws.WORDS[A.UNKNOWN])])
def test_a_wrong_address_is_said_and_not_kept(bare, sent, field, words):
    sam = admin(bare)
    doc = sam.put(ADDRESS, json={"region": "", "sure": "", **sent}).json()
    assert doc["problems"] == {field: words} and "AKIA" not in json.dumps(doc["address"])
    assert sam.get(ADDRESS).json()["from"] == "" and not (bare.folder / team_aws.FILE).exists()


def test_an_address_of_no_known_shape_is_taken_the_second_time(bare):
    sam = admin(bare)
    doc = sam.put(ADDRESS, json={"address": "https://sign.example/start", "region": "eu-west-1", "sure": ""}).json()
    assert sam.put(ADDRESS, json={"address": doc["address"], "region": "eu-west-1", "sure": doc["sure"]}).json()["address"] == doc["address"]
    assert bare.app.state.team_aws.now() == ("https://sign.example/start", "eu-west-1")


def test_somebody_not_on_the_team_reads_changes_and_tries_nothing(bare):
    bare.app.state.people.lands = lambda groups, on: "console"  # held open: the addresses refuse by themselves, not only the sign-in
    ana, nobody = bare.person("ana", "guests"), TestClient(bare.app, base_url=BASE)
    assert "aws_address" not in ana.get("/api/v1/me").json()
    for c, status in ((ana, 403), (nobody, 401)):
        body = {"address": TEAM, "region": "us-east-1", "sure": ""}
        got = (c.get(ADDRESS), c.put(ADDRESS, json=body), c.get(TRY), c.post(TRY, json={}), c.post(f"{TRY}/end", json={}), c.post(f"{ADDRESS}/remove", json={}))
        assert [r.status_code for r in got] == [status] * 6 and all("awsapps" not in r.text for r in got)
    assert bare.app.state.team_aws.now() is None
    assert admin(bare).put(ADDRESS, json=body, headers={"Origin": "https://elsewhere.example"}).status_code == 403


def test_the_settings_file_wins_and_makes_it_read_only(w):
    sam = admin(w)
    assert sam.get(ADDRESS).json()["from"] == "file"
    assert sam.put(ADDRESS, json={"address": TEAM, "region": "us-east-1", "sure": ""}).status_code == 409 and sam.post(f"{ADDRESS}/remove", json={}).status_code == 409
    w.app.state.team_aws.from_first_setup(TEAM, "us-east-1")
    assert w.app.state.team_aws.now()[0] == "https://made-up.awsapps.com/start" and not (w.folder / team_aws.FILE).exists()


def test_a_setups_address_never_takes_the_place_of_an_admins(bare):
    team = bare.app.state.team_aws
    team._write(TEAM, "us-east-1", **{"from": "setup", "tool": "buckets", "name": "S3 buckets"})   # kept by an earlier version
    assert team.view()["from"] == "setup" and team.view()["tool"] == "buckets"
    admin(bare).put(ADDRESS, json={"address": "https://mine.awsapps.com/start", "region": "eu-west-1", "sure": ""})
    team.from_first_setup(TEAM, "us-east-1")
    assert team.now() == ("https://mine.awsapps.com/start", "eu-west-1")


def test_try_it_says_whether_it_worked_and_keeps_nothing(w, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    w.app.state.team_aws.make = lambda url, region, name: a_signin(w, url, region, name)
    sam = admin(w)
    assert sam.get(TRY).json() == {"state": "out"}
    w.aws.allowed = "authorization_pending"
    assert sam.post(TRY, json={}).json()["code"] == "KQXT-MBWR" and sam.get(TRY).json()["state"] == "code"
    signin = next(iter(w.app.state.aws_tries.live.values()))[0]
    w.aws.allowed, w.later = "yes", 5
    assert sam.get(TRY).json() == {"state": "worked"} and sam.get(TRY).json() == {"state": "out"}
    assert not signin.signed_in and not w.app.state.aws_tries.live and not w.files.own
    assert {a[0] for a in w.aws.asked} == {"/client/register", "/device_authorization", "/token"}     # no role, no access, no files
    held = "".join(p.read_text(errors="replace") for p in tmp_path.rglob("*") if p.is_file())
    assert PORTAL not in held + caplog.text
    w.aws.allowed = "access_denied"
    sam.post(TRY, json={})
    assert sam.get(TRY).json() == {"state": "refused", "message": team_aws.TRY_DENIED}
    sam.post(TRY, json={})
    w.app.state.sessions.end("sam")
    assert not w.app.state.aws_tries.live


def test_a_slow_answer_to_try_it_holds_up_nobody(w):
    """The admin signs out while AWS is asked: the console's sign-ins must not wait for AWS."""
    asked, go = threading.Event(), threading.Event()

    def slow(method, url, headers, body):
        if url.endswith("/token"):
            asked.set()
            go.wait(20)
        return w.aws(method, url, headers, body)
    w.app.state.team_aws.make = lambda url, region, name: DeviceSignIn(url, region, http=slow, clock=w.aws.clock, name=name)
    sam, tries = admin(w), w.app.state.aws_tries
    assert sam.post(TRY, json={}).json()["state"] == "code"
    key, (signin, *_) = next(iter(tries.live.items()))
    said = []
    look = threading.Thread(target=lambda: said.append(tries.look(key)), daemon=True)
    out = threading.Thread(target=lambda: w.app.state.sessions.end("sam"), daemon=True)
    look.start()
    assert asked.wait(5)
    out.start()
    out.join(3)
    waited = out.is_alive()
    go.set()
    look.join(5)
    out.join(5)
    assert not waited and said == [{"state": "out"}] and not signin.signed_in and not tries.live


@pytest.mark.parametrize("before", [None, "https://mine.awsapps.com/start"])
def test_a_save_that_fails_half_way_changes_nothing_as_the_page_says(bare, before):
    team, sam = bare.app.state.team_aws, admin(bare)
    if before:
        sam.put(ADDRESS, json={"address": before, "region": "eu-west-1", "sure": ""})
    was = team.now()

    def full(address):
        raise ProgressError("no room")
    team.on_address = full
    r = sam.put(ADDRESS, json={"address": TEAM, "region": "us-east-1", "sure": ""})
    assert r.status_code == 500 and r.json()["error"] == team_aws.NOT_KEPT and team.now() == was
