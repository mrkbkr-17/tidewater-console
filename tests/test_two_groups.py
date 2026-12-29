"""The two AWS groups: how they are kept, who gets where, and that nobody gets further by calling an address directly
(signin/groups.py, people.py, signin/web.py). Offline: made-up tools, people and identity provider."""

from __future__ import annotations

import copy
import json
import re

import pytest

from fake_idp import FakeIdP
from test_first_run import idp_metadata
from test_sessions import walk
from test_signin_rule import IC, World, roles
from tidewater_console import session
from tidewater_console.firstrun import kdf, state
from tidewater_console.own_page import not_yet_page
from tidewater_console.signin import groups as two
from tidewater_console.signin.web import BROWSER, TILE

pytestmark = pytest.mark.end_user_services

ADMINS, USERS = "0a1b2c3d-1111-2222-3333-abcdefabcdef", "0a1b2c3d-4444-5555-6666-abcdefabcdef"
OLD = ("group", "starting_role", "admin_id")


class Groups(World):
    def both(self, users: str = USERS, **names):
        assert self.tested("u-ana", (ADMINS, "guests")).status_code == 303
        body = {"admins": ADMINS, "admins_name": "Tidewater admins", **({"users": users, "users_name": "Tidewater users"} if users else {}), **names}
        r = self.owner.post(IC + "/activate", json=body)
        assert r.status_code == 200, r.text

    def end_user_services(self, on: bool = True) -> None:
        mine = self.app.state.end_user_services
        mine.tested, mine.wanted = mine.provider().saml.idp_entity_id, on

    def change(self, edit) -> None:
        doc = json.loads(self.kept.read_text())
        edit(doc["active"])
        state.write(self.kept, doc)
        self.restart()

    def aws_on(self) -> bool:
        return "Sign in with AWS" in self.browser().get("/signin/local").text


@pytest.fixture()
def w(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    return Groups(tmp_path)


# --- how it is kept -----------------------------------------------------------------------------------------------

def test_the_groups_are_written_with_the_sign_in_and_nothing_of_the_one_group(w):
    w.both()
    active = json.loads(w.kept.read_text())["active"]
    assert active["access"] == {"v": 1, "groups": [
        {"id": "admins", "aws_group": ADMINS, "name": "Tidewater admins",
         "opens": [{"what": "console", "tools": "all", "may": "all", "things": "all"}]},
        {"id": "users", "aws_group": USERS, "name": "Tidewater users", "opens": [{"what": "self-service"}]}]}
    assert not set(OLD) & set(active)
    view = w.owner.get(IC).json()
    assert view["on"] and [g["id"] for g in view["groups"]] == ["admins", "users"] and view["problem"] == ""


def older_reader(active):
    """The reader of the console before this one, as it was (firstrun/identity_center.py at 0cf1a7d4)."""
    if "admin_group" in active and "group" not in active:
        group, starting, admin = active["admin_group"], "none", ""
    else:
        group, starting, admin = active.get("group"), active.get("starting_role"), active.get("admin_id")
        if not isinstance(admin, str) or not admin or admin == "owner":
            raise state.StateError("names no admin")
    if not isinstance(group, str) or not group or starting not in ("none", "viewer"):
        raise state.StateError("does not say who may sign in")
    return group, starting, admin


def test_an_older_console_finds_no_group_and_keeps_aws_off(w):
    for users in (USERS, ""):
        w.both(users)
        with pytest.raises(state.StateError):
            older_reader(json.loads(w.kept.read_text())["active"])


@pytest.mark.parametrize("left", [{"group": "crew", "starting_role": "viewer", "admin_id": "u-ana"}, {"admin_group": "crew"}])
def test_a_console_with_one_group_keeps_aws_off_says_so_and_can_be_set_up_again(w, left):
    w.both()

    def one_group(active):
        del active["access"]
        active.update(left)
    w.change(one_group)
    assert not w.aws_on()
    owner = w.owner = w.password()
    assert roles(owner) == ["tidewater_admin"]
    view, choice = owner.get(IC).json(), owner.get("/api/v1/signin-choice").json()
    assert view["on"] is False and view["problem"] == "one_group" and choice["on"] is choice["aws_ready"] is False
    assert "Set it up again" in choice["problem"]
    assert owner.post("/api/v1/signin-choice", json={"choice": "aws"}).json()["on"] is False  # its file is to be tested anew
    assert owner.get(IC).json()["file_saved"] is True
    w.both()
    assert roles(w.person("u-ana", ADMINS)) == ["tidewater_admin"]


def rows(doc):
    return doc["groups"]


DAMAGE = {
    "newer": lambda a: a.update(v=2), "v as a word": lambda a: a.update(v="1"), "v true": lambda a: a.update(v=True), "no v": lambda a: a.pop("v"),
    "a field more": lambda a: a.update(more=1), "no groups": lambda a: a.pop("groups"), "groups no list": lambda a: a.update(groups={}),
    "empty": lambda a: rows(a).clear(), "no admins": lambda a: rows(a).pop(0), "a row more": lambda a: rows(a).append({**rows(a)[1], "id": "guests", "aws_group": "x"}),
    "admins twice": lambda a: rows(a).append({**rows(a)[0], "aws_group": "x"}), "a row no object": lambda a: rows(a).append("users"),
    "id no word": lambda a: rows(a)[1].update(id=["users"]),
    "same group": lambda a: rows(a)[1].update(aws_group=ADMINS), "same group in capitals": lambda a: rows(a)[1].update(aws_group=ADMINS.upper()),
    "no group": lambda a: rows(a)[1].update(aws_group=""), "group a list": lambda a: rows(a)[1].update(aws_group=[USERS]),
    "a row field more": lambda a: rows(a)[1].update(note="x"), "a row field less": lambda a: rows(a)[1].pop("name"),
    "odd name": lambda a: rows(a)[1].update(name=7), "unknown what": lambda a: rows(a)[1]["opens"][0].update(what="reports"),
    "unknown tools": lambda a: rows(a)[0]["opens"][0].update(tools=["s3"]), "unknown may": lambda a: rows(a)[0]["opens"][0].update(may="look"),
    "unknown things": lambda a: rows(a)[0]["opens"][0].update(things=["b"]), "opens nothing": lambda a: rows(a)[0].update(opens=[]),
    "an opens field more": lambda a: rows(a)[1]["opens"][0].update(until="x"), "users open the console": lambda a: rows(a)[1].update(opens=rows(a)[0]["opens"]),
}


@pytest.mark.parametrize("how", DAMAGE)
def test_one_odd_part_is_refused_whole(how):
    doc = copy.deepcopy(two.written(ADMINS, "A", USERS, "U"))
    assert [g.id for g in two.read(doc)] == ["admins", "users"]
    DAMAGE[how](doc)
    with pytest.raises(two.BadGroups):
        two.read(doc)


@pytest.mark.parametrize("how", ["newer", "same group", "unknown what"])
def test_a_damaged_file_keeps_aws_off_and_lets_the_admin_account_in(w, how):
    w.both()
    w.change(lambda active: DAMAGE[how](active["access"]))
    assert not w.aws_on() and roles(w.password()) == ["tidewater_admin"]
    assert w.password().get(IC).json()["problem"] == "damaged"


def test_an_old_group_beside_the_two_is_damage_too(w):
    w.both()
    w.change(lambda active: active.update(group="crew"))
    assert not w.aws_on()


@pytest.mark.parametrize("body, said", [
    ({"admins": ADMINS, "users": ADMINS}, "This is the group for admins"), ({"admins": ADMINS, "users": ADMINS.upper()}, "This is the group for admins"),
    ({"admins": USERS}, "Pick the group for admins"), ({}, "Pick the group for admins"), ({"admins": ADMINS, "users": "Tidewater users"}, "isn’t a Group ID"),
    ({"admins": ADMINS, "admins_name": ADMINS}, "not its ID"), ({"group": ADMINS, "starting_role": "none"}, "older version")])
def test_a_wrong_pick_turns_nothing_on(w, body, said):
    assert w.tested("u-ana", (ADMINS,)).status_code == 303
    before = w.kept.read_bytes()
    r = w.owner.post(IC + "/activate", json=body)
    assert r.status_code in (409, 422) and said in r.json()["error"] and w.kept.read_bytes() == before and not w.aws_on()


# --- who gets where -----------------------------------------------------------------------------------------------

def test_admins_open_the_console_and_every_tool_hears_admin(w):
    w.both()
    c = w.person("u-kai", ADMINS.upper())
    assert roles(c) == ["tidewater_admin"] and set(w.seen_by(c)) == {"harbor", "garden"}
    c.get("/api/v1/plugins/harbor/pages/all")
    assert w.tool.last()["roles"] == ["admin"] and w.tool.last()["team"] is True


def test_both_groups_go_where_they_were_going(w):
    w.both()
    w.end_user_services()
    c = w.browser()
    go = c.get("/signin/external?next=/app/settings").headers["location"]
    r = w.answer(c, go, "u-kai", (USERS, ADMINS))
    assert r.headers["location"] == "/app/settings" and roles(c) == ["tidewater_admin"]


def test_users_land_on_their_own_page(w):
    w.both()
    w.end_user_services()
    for asked, to in (("/app/settings", "/app/end-user-services#from-console"), ("/app/end-user-services", "/app/end-user-services"),
                      ("/app/end-user-services?x=1", "/app/end-user-services?x=1"), ("/app/end-user-servicess", "/app/end-user-services#from-console")):
        c = w.browser()
        r = w.answer(c, c.get("/signin/external", params={"next": asked}).headers["location"], "u-ben", (USERS,))
        assert r.status_code == 303 and r.headers["location"] == to
        me = c.get("/api/v1/me").json()
        assert me["roles"] == [] and "tool_roles" not in me and me["end_user_services"] is True


def every_address(app):
    for route in walk(app.routes):
        for method in sorted(route.methods - {"HEAD", "OPTIONS"}):
            yield method, re.sub(r"\{(\w+)[^}]*\}", lambda m: "harbor" if m[1] in ("pid", "tool") else "all", route.path)


def test_a_user_is_refused_at_every_other_address(w):
    w.both()
    w.end_user_services()
    c = w.person("u-ben", USERS)
    kept = "/api/v1/end-user-services/kept"
    open_to_all = {"/", "/healthz", "/v1/console.json", "/api/v1/me", "/api/v1/end-user-services", "/app", "/end-user-services", "/user-self-service",
                   kept, kept + "/pin", kept + "/folder", kept + "/clear"}
    asked = [(m, p) for m, p in every_address(w.app) if p not in open_to_all and not p.startswith(("/app/", "/signin/", "/end-user-services/"))]
    assert len(asked) > 60
    w.tool.notes.clear()
    for method, path in asked:
        assert c.request(method, path, **({} if method == "GET" else {"json": {}})).status_code == (401 if path.startswith("/api/end-user/") else 403), (method, path)  # 401: not the app
    for path in ("/api/v1/plugins/harbor/pages/all", "/api/v1/plugins/harbor/settings", "/api/v1/not-there"):
        assert c.get(path).status_code == 403
    assert w.tool.notes == []
    assert c.get("/signin/identity-center/metadata.xml").status_code == 403


def test_a_user_with_self_service_off_is_not_let_in_and_one_who_is_in_loses_it(w):
    w.both()
    w.end_user_services()
    c = w.person("u-ben", USERS)
    w.end_user_services(False)
    assert c.get("/api/v1/me").status_code == c.get("/api/v1/plugins").status_code == 401
    d, r = w.come("u-ben", USERS)
    assert r.status_code == 403 and "only for admins" in r.text and session.COOKIE not in d.cookies


def test_in_neither_group_no_sign_in_is_kept(w):
    w.both()
    for on in (True, False):
        w.end_user_services(on)
        c, r = w.come("u-kai", "guests", "console-admins", "ops", usernames=("kai.moss",), name="Kai")
        assert r.status_code == 403 and "You can’t use Tidewater yet" in r.text and "kai.moss" in r.text
        assert ("Tidewater users" in r.text) is on and session.COOKIE not in c.cookies
        assert c.get("/api/v1/me").status_code == 401
    assert [p["id"] for p in w.owner.get("/api/v1/people").json()["people"]] == ["owner"]


def test_a_name_from_aws_is_never_markup_on_that_page():
    page = not_yet_page("<u>", "<i>Alex</i>", "<b>x</b>").body.decode()
    assert not [t for t in ("<u>", "<i>", "<b>") if t in page] and "&lt;i&gt;Alex" in page


def test_admins_only_says_so(w):
    w.both(users="")
    w.end_user_services()
    _, r = w.come("u-kai", USERS)
    assert r.status_code == 403 and "This Tidewater is only for admins." in r.text


def test_the_person_of_the_test_is_an_admin_by_the_group_only(w):
    w.both()
    assert w.come("u-ana", "guests")[1].status_code == 403
    assert roles(w.person("u-ana", ADMINS)) == ["tidewater_admin"]


def test_taken_out_of_the_group_then_signed_out_now(w):
    w.both()
    c = w.person("u-kai", ADMINS)
    assert w.owner.post("/api/v1/people/sign-out", json={"person": "u-kai"}).status_code == 200
    assert c.get("/api/v1/me").status_code == 401 and w.come("u-kai", "guests")[1].status_code == 403


def test_other_groups_end_every_sign_in_but_the_admin_accounts(w):
    w.both()
    c = w.person("u-kai", ADMINS)
    w.both(users="")
    assert c.get("/api/v1/me").status_code == 401 and roles(w.owner) == ["tidewater_admin"]


def test_kept_roles_of_before_open_nothing(w):
    w.both()
    w.end_user_services()
    w.roles(harbor={"people": {"u-ben": "admin"}, "groups": {USERS: "admin", "guests": "admin"}})
    c = w.person("u-ben", USERS, "guests")
    assert roles(c) == [] and c.get("/api/v1/plugins").status_code == 403
    assert w.come("u-kai", "guests")[1].status_code == 403


def test_opens_and_may(w):
    w.both()
    access = w.app.state.people
    assert access.opens((ADMINS,)) == {"console"} and access.opens((USERS,)) == {"self-service"}
    assert access.opens((USERS.upper(), ADMINS)) == {"console", "self-service"} and access.opens(("guests",)) == access.opens(()) == set()
    for groups, yes in (((ADMINS,), True), ((USERS,), False), ((), False)):
        person = {"id": "u-kai", "name": "Kai", "roles": access.console_roles("u-kai", groups), "groups": groups}
        assert access.may(person, "harbor") is access.may(person, "harbor", "delete", "a-bucket") is yes
        assert access.role(person, "harbor") == ("admin" if yes else "")
    assert access.may({"id": "owner", "name": "Sam", "roles": access.console_roles("owner", ()), "groups": ()}, "harbor")


# --- the tile on AWS's sign-in page --------------------------------------------------------------------------------

def test_the_tile_starts_a_sign_in_of_its_own_and_lands_in_the_console(w):
    w.both()
    c = w.browser()
    r = c.post("/signin/saml/acs", data={"SAMLResponse": w.idp.response(user_id="u-kai", in_response_to=None, groups=(ADMINS,))})
    assert r.status_code == 303 and r.headers["location"] == "/signin/external" and session.COOKIE not in c.cookies and TILE in c.cookies
    r = w.answer(c, c.get("/signin/external").headers["location"], "u-kai", (ADMINS,))
    assert r.headers["location"] == "/app/" and roles(c) == ["tidewater_admin"] and TILE not in c.cookies


def test_an_answer_nobody_asked_for_never_signs_anyone_in(w):
    w.both()
    known = FakeIdP.request_id(w.browser().get("/signin/external").headers["location"])
    for raw in ("", "not xml", w.idp.response(user_id="u-mal", in_response_to=None, groups=(ADMINS,)),
                w.idp.response(user_id="u-mal", in_response_to=known, groups=(ADMINS,)),
                w.idp.response(user_id="u-mal", in_response_to=None, groups=(ADMINS,), key=w.idp.other_key)):
        for relay in ({}, {"RelayState": ""}, {"RelayState": "https://evil.test/"}):
            c = w.browser()
            r = c.post("/signin/saml/acs", data={"SAMLResponse": raw, **relay})
            assert r.headers["location"] == "/signin/external" and session.COOKIE not in c.cookies
            assert c.get("/api/v1/me").status_code == 401
            r = c.post("/signin/saml/acs", data={"SAMLResponse": raw, **relay})  # once, then a page: never round and round
            assert r.status_code == 403 and session.COOKIE not in c.cookies and TILE not in c.cookies
    c = w.browser()  # with a number, it is an answer, and looked at as ever
    assert c.post("/signin/saml/acs", data={"RelayState": known, "SAMLResponse": w.idp.response(
        user_id="u-mal", in_response_to=known, groups=(ADMINS,))}).status_code == 403
    assert BROWSER not in c.cookies and session.COOKIE not in c.cookies


# --- the setup's pages: both groups typed, kept, and turned on together (G2) -----------------------------------------

def typed(w, which, group, name):
    return w.owner.post(IC + "/group", json={"for": which, "id": group, "name": name})


def test_both_groups_are_kept_with_the_file_and_the_same_one_twice_is_refused(w):
    assert w.tested("u-ana", (ADMINS,)).status_code == 303
    assert w.owner.get(IC).json()["users_group"] is None
    assert typed(w, "admins", ADMINS.upper(), "Tidewater admins").status_code == 200
    for same in (ADMINS, ADMINS.upper()):
        r = typed(w, "users", same, "Tidewater users")
        assert r.status_code == 422 and r.json()["error"].startswith("This is the group for admins.")
    assert typed(w, "users", USERS, "Tidewater users").status_code == 200
    r = typed(w, "admins", USERS, "Tidewater admins")
    assert r.status_code == 422 and r.json()["error"].startswith("This is the group for other people.")
    assert typed(w, "guests", USERS, "x").status_code == 422
    assert w.tested("u-ana", (ADMINS,)).status_code == 303  # another file: what was typed stays
    view = w.owner.get(IC).json()
    assert view["own_group"] == {"id": ADMINS, "name": "Tidewater admins"} and view["users_group"] == {"id": USERS, "name": "Tidewater users"}
    assert typed(w, "users", "", "Tidewater users").status_code == 200  # Not now, only admins
    assert w.owner.get(IC).json()["users_group"]["id"] == ""


def test_swapped_ids_are_noticed_where_aws_gives_the_names(w):
    assert w.tested("u-ana", (ADMINS, USERS)).status_code == 303  # in both groups: the test can't notice it
    fr = w.app.state.first_run
    fr.aws_groups = lambda person: {ADMINS: "Tidewater admins", USERS: "Tidewater users"}
    assert typed(w, "admins", USERS, "Tidewater admins").status_code == 200  # the wrong one, and nothing to compare it with yet
    r = typed(w, "users", ADMINS, "Tidewater users")
    assert r.status_code == 422 and r.json()["error"].startswith("This is the group for admins.")
    r = w.owner.post(IC + "/activate", json={"admins": USERS, "users": ADMINS})
    assert r.status_code == 409 and r.json()["error"].startswith("This is the group for admins.") and not w.aws_on()
    fr.aws_groups = lambda person: None  # AWS doesn't say: nothing is compared
    assert typed(w, "users", ADMINS, "Tidewater users").status_code == 200


def test_the_group_given_for_users_never_becomes_the_one_for_admins(w):
    assert w.tested("u-ben", (USERS,)).status_code == 303
    assert typed(w, "users", USERS, "Tidewater users").status_code == 200
    for body in ({"admins": USERS}, {"admins": USERS, "users": USERS}, {"admins": USERS, "users": ADMINS}):
        r = w.owner.post(IC + "/activate", json=body)
        assert r.status_code == 409 and not w.aws_on(), body
    assert typed(w, "admins", ADMINS, "Tidewater admins").status_code == 200 and typed(w, "users", USERS, "Tidewater users").status_code == 200
    assert w.owner.post(IC + "/activate", json={"admins": ADMINS, "users": USERS}).status_code == 409 and not w.aws_on()  # the test didn't name it


def test_the_short_address_leads_to_the_page(w):
    r = w.browser().get("/end-user-services", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/app/end-user-services"


def test_the_addresses_from_before_the_new_name_lead_to_the_same_page(w):
    r = w.browser().get("/user-self-service?next=/app/user-self-service/files/lake", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/end-user-services?next=/app/user-self-service/files/lake"
    w.both()
    w.end_user_services()
    for asked, to in (("/app/user-self-service/files/lake?p=a/", "/app/end-user-services/files/lake?p=a/"), ("/app/user-self-service", "/app/end-user-services"),
                      ("/app/my-access#b", "/app/end-user-services#b"), ("/app/user-self-services", "/app/end-user-services#from-console")):
        c = w.browser()
        r = w.answer(c, c.get("/signin/external", params={"next": asked}).headers["location"], "u-ben", (USERS,))
        assert r.headers["location"] == to
