"""Settings > People: another group, a first group for users, none any more, and the check before another group is for admins
(people_groups.py). Offline: made-up tools, people and identity provider."""

from __future__ import annotations

import json

import pytest

import test_people
from fake_idp import FakeIdP
from test_people import manifest
from test_signin_rule import IC, roles
from test_two_groups import ADMINS, USERS, Groups
from tidewater_console import session
from tidewater_console.firstrun import kdf, state

pytestmark = pytest.mark.end_user_services

AT = "/api/v1/people/groups"
NEW = "0a1b2c3d-7777-8888-9999-abcdefabcdef"
TO_USERS, TO_NEW = {"group": USERS, "name": "Tidewater users"}, {"group": NEW, "name": "New admins"}


class World(Groups):
    def post(self, path, body=None, c=None):
        return (c or self.owner).post(AT + path, json={} if body is None else body)

    def groups(self):
        return {g["id"]: g["aws_group"] for g in json.loads(self.kept.read_text())["active"]["access"]["groups"]}

    def check(self, pid, *groups, c=None, **who):
        """One check of the new group; AWS says who signed in."""
        r = self.post("/admins/check", c=c)
        assert r.status_code == 200, r.text
        return self.answer(c or self.owner, r.json()["go"], pid, groups, **who)

    def how(self, c=None):
        return (c or self.owner).get(AT + "/admins/new").json()

    def up(self, *cs):
        return [c.get("/api/v1/me").status_code == 200 for c in cs]


@pytest.fixture()
def w(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    w = World(tmp_path)
    w.both()
    return w


# --- the group for users -------------------------------------------------------------------------------------------

def test_a_first_group_for_users_later_needs_no_new_test_and_signs_nobody_out(w):
    w.both(users="")
    ana = w.person("u-ana", ADMINS)
    r = w.post("/users", TO_USERS, ana)  # an admin by AWS may do it too
    assert r.json() == {"saved": True, "end_user_services": False}  # AWS sent no sign-in name yet: its own page asks for that
    assert w.groups() == {"admins": ADMINS, "users": USERS} and w.up(ana, w.owner) == [True, True]
    w.end_user_services()
    ben = w.person("u-ben", USERS)
    assert roles(ben) == [] and ben.get("/api/v1/plugins").status_code == 403
    w.restart()  # and it is kept
    w.end_user_services()
    w.person("u-ben", USERS)


def test_the_page_goes_on_when_nothing_holds_it_back_as_on_its_own_page(w, monkeypatch):
    """AWS has sent a sign-in name. The app is there, the address is known and a tool says what people can use; no group is matched."""
    monkeypatch.setattr(test_people, "manifest", lambda pid: {**manifest(pid), "user_self_service": True})
    w.restart()
    w.owner = w.password()
    w.both(users="")
    w.end_user_services(on=False)
    assert w.post("/users", TO_USERS).json()["end_user_services"] is False and not w.app.state.end_user_services.on()  # no app yet
    w.app.state.end_user_app.state = lambda: "ready"
    w.app.state.team_aws.save("https://made-up.awsapps.com/start", "us-east-1", "", "Sam")
    assert w.post("/users", TO_USERS).json()["end_user_services"] is True and w.app.state.end_user_services.on()


def test_another_group_for_users_ends_only_the_sign_ins_that_open_nothing_now(w):
    w.end_user_services()
    ana, ben, both = w.person("u-ana", ADMINS), w.person("u-ben", USERS), w.person("u-cy", ADMINS, USERS)
    moved = w.person("u-dev", USERS, NEW)
    assert w.post("/users", {"group": NEW, "name": "Others"}).status_code == 200
    assert w.up(ana, ben, both, moved, w.owner) == [True, False, True, True, True]
    assert w.come("u-ben", USERS)[1].status_code == 403


def test_stop_using_the_users_group(w):
    w.end_user_services()
    ana, ben, both = w.person("u-ana", ADMINS), w.person("u-ben", USERS), w.person("u-cy", ADMINS, USERS)
    for _ in range(2):  # twice is once
        assert w.post("/users/stop").json() == {"saved": True}
    assert w.groups() == {"admins": ADMINS} and w.up(ana, ben, both, w.owner) == [True, False, True, True]
    assert w.come("u-ben", USERS)[1].status_code == 403 and roles(both) == ["tidewater_admin"]


@pytest.mark.parametrize("path", ["/users", "/admins/new"])
def test_an_odd_or_the_other_groups_id_is_refused(w, path):
    before = w.kept.read_bytes()
    other, own = (ADMINS, "This is the group for admins.") if path == "/users" else (USERS, "This is the group for users.")
    r = w.post(path, {"group": f" {other.upper()} ", "name": "x"})
    assert r.status_code == 422 and r.json()["error"].startswith(own)
    for body in ({"group": "crew", "name": "x"}, {"group": "", "name": "x"}, {"group": NEW, "name": ""}, {"group": NEW, "name": NEW},
                 {"group": NEW, "name": "a\nb"}, {"group": NEW}, {"group": 5, "name": "x"}, {**TO_NEW, "more": "x"}, []):
        assert w.post(path, body).status_code == 422, body
    assert w.kept.read_bytes() == before and w.how()["state"] == "none"


# --- another group for admins --------------------------------------------------------------------------------------

def test_the_admin_account_checks_with_whoever_signs_in_to_aws(w):
    w.end_user_services()
    old, ben, cy = w.person("u-old", ADMINS), w.person("u-ben", USERS), w.person("u-cy", ADMINS, NEW)
    before = w.kept.read_bytes()
    assert w.post("/admins").status_code == 409  # not without a check
    assert w.post("/admins/new", TO_NEW).status_code == 200 and w.how()["state"] == "waiting"
    assert w.post("/admins").status_code == 409
    assert w.check("u-ana", ADMINS).headers["location"] == "/app/settings/people/check"
    assert w.how()["state"] == "not_in" and w.post("/admins").status_code == 409
    r = w.check("u-ana", NEW, name="Ana Ruiz")
    assert session.COOKIE + "=" not in r.headers.get("set-cookie", "")  # it signs nobody in
    assert w.how() == {"state": "in", "name": "New admins", "person": "Ana Ruiz", "email": "robin@example.com", "said": ""}
    assert w.kept.read_bytes() == before and w.up(old, ben, cy) == [True] * 3  # nothing changes before the last press
    assert w.post("/admins").json() == {"saved": True}
    assert w.groups() == {"admins": NEW, "users": USERS} and w.up(old, ben, cy, w.owner) == [False, True, True, True]
    assert w.app.state.people.admin_name() == "Ana Ruiz"
    assert w.how()["state"] == "none" and w.post("/admins").status_code == 409  # one check, one change
    assert w.come("u-old", ADMINS)[1].status_code == 403 and roles(w.person("u-ana", NEW)) == ["tidewater_admin"]


def test_an_admin_by_aws_must_be_in_it_themselves(w):
    ana, cy = w.person("u-ana", ADMINS), w.person("u-cy", ADMINS)
    w.post("/admins/new", TO_NEW, ana)
    w.check("u-bo", NEW, c=ana, name="Bo Okafor")
    assert w.how(ana)["state"] == "someone_else" and w.post("/admins", c=ana).status_code == 409
    w.check("u-ana", NEW, c=ana)
    assert w.how(cy)["state"] == "none" and w.post("/admins", c=cy).status_code == 409  # another admin's check is not theirs
    assert w.post("/admins", c=ana).status_code == 200 and w.groups()["admins"] == NEW
    assert w.up(ana, cy) == [False, False]  # both came in with the groups from before


def test_a_check_counts_for_its_group_its_sign_in_and_ten_minutes(w):
    w.post("/admins/new", TO_NEW)
    w.check("u-ana", NEW)
    w.post("/admins/new", {"group": NEW[:-1] + "0", "name": "Third"})  # asked for another one after the check
    assert w.how()["state"] == "waiting" and w.post("/admins").status_code == 409
    w.post("/admins/new", TO_NEW)
    w.check("u-ana", NEW)
    w.now = 10 * 60 + 1
    assert w.how()["state"] == "waiting" and w.post("/admins").status_code == 409
    w.now = 0
    w.post("/admins/new", TO_NEW)
    w.check("u-ana", NEW)
    assert w.post("/users/stop").status_code == 200  # the groups were changed meanwhile
    assert w.post("/admins").status_code == 409 and w.groups() == {"admins": ADMINS}


def test_answers_that_count_for_nothing(w):
    w.post("/admins/new", TO_NEW)
    go = w.post("/admins/check").json()["go"]
    assert w.answer(w.browser(), go, "u-ana", (NEW,)).status_code == 403 and w.how()["state"] == "waiting"  # another browser
    w.answer(w.owner, go, "u-ana", (NEW,))
    assert w.how()["state"] == "in"
    for pid, more in (("owner", {}), ("robin@example.com", {}), ("u-ana", {"key": w.idp.other_key})):
        w.check(pid, NEW, **more)
        assert w.how()["state"] == "failed" and w.how()["said"] and w.post("/admins").status_code == 409, pid
    old = w.post("/admins/check").json()["go"]
    new = w.post("/admins/check").json()["go"]  # pressed again: only the newest one counts
    w.answer(w.owner, old, "u-ana", (NEW,))
    assert w.how()["state"] == "waiting"
    w.answer(w.owner, new, "u-ana", (NEW,))
    assert w.how()["state"] == "in"
    c = w.browser()  # an answer to a check is no sign-in anywhere else
    c.post("/signin/saml/acs", data={"RelayState": FakeIdP.request_id(new), "SAMLResponse": w.idp.response(
        user_id="u-ana", in_response_to=FakeIdP.request_id(new), groups=(NEW,))})
    assert c.get("/api/v1/me").status_code == 401


# --- who may, and saves that fail ----------------------------------------------------------------------------------

def test_only_admins_and_only_with_a_sign_in_set_up_here(w):
    w.end_user_services()
    calls = [("/users", TO_USERS), ("/users/stop", {}), ("/admins/new", TO_NEW), ("/admins/check", {}), ("/admins", {})]
    before = w.kept.read_bytes()
    for c, status in ((w.browser(), 401), (w.person("u-ben", USERS), 403)):
        assert {w.post(p, b, c).status_code for p, b in calls} | {c.get(AT + "/admins/new").status_code} == {status}
    assert w.kept.read_bytes() == before
    assert w.owner.post("/api/v1/signin-choice", json={"choice": "password"}).status_code == 200
    assert {w.post(p, b).status_code for p, b in calls} == {409}


def test_a_failed_save_changes_nothing(w, monkeypatch):
    w.end_user_services()
    ben, before = w.person("u-ben", USERS), w.kept.read_bytes()
    w.post("/admins/new", TO_NEW)
    w.check("u-ana", NEW)

    def full(*a, **k):
        raise OSError("no space")
    with monkeypatch.context() as m:
        m.setattr(state, "write", full)
        assert [w.post(p, b).status_code for p, b in (("/users/stop", {}), ("/users", {"group": NEW[:-1] + "0", "name": "x"}), ("/admins", {}))] == [500] * 3
    assert w.kept.read_bytes() == before and w.up(ben) == [True] and w.owner.get(IC).json()["on"] is True
    assert w.post("/admins").status_code == 200  # the check still counts
