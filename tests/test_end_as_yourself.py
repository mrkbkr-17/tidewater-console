"""The end of the setup with AWS sign-in on: the admin account goes on as the AWS person, through the ordinary sign-in. Its own sign-in
ends when AWS's is there, and not before. Offline, with the fake identity provider."""

from __future__ import annotations

import pytest

from fake_idp import FakeIdP
from test_signin_choice import World
from tidewater_console import session

LEAVE = "/signin/external?next=%2Fapp%2F%23from-setup"


@pytest.fixture
def at_the_end(tmp_path):
    w = World(tmp_path)
    c = w.make_owner()
    w.turn_on_aws(c)
    assert me(c)["identity"] == "owner"
    return w, c


def me(c):
    return c.get("/api/v1/me").json()


def kept(c) -> str:
    return c.cookies.get(session.COOKIE)


def answer(w, c, rid, **who):
    """AWS posts it from its own site, so the browser sends no session cookie with it (SameSite=Lax)."""
    held = kept(c)
    c.cookies.delete(session.COOKIE)
    r = c.post("/signin/saml/acs", data={"SAMLResponse": w.idp.response(in_response_to=rid, **who), "RelayState": rid})
    if session.COOKIE not in c.cookies:
        c.cookies.set(session.COOKIE, held, domain="console.test", path="/")
    return r


def with_cookie(w, value):
    c = w.browser()
    c.cookies.set(session.COOKIE, value)
    return c.get("/api/v1/me").status_code


def test_the_person_goes_on_as_themself_and_the_admin_sign_in_ends_then(at_the_end):
    w, c = at_the_end
    admin, elsewhere = kept(c), w.by_password()
    rid = FakeIdP.request_id(c.get(LEAVE).headers["location"])
    assert with_cookie(w, admin) == 200   # on the way to AWS
    r = answer(w, c, rid, user_id="u-ana", name="Ana Ruiz", groups=("crew",))
    assert (r.status_code, r.headers["location"]) == (303, "/app/#from-setup")
    now = me(c)
    assert now["person"]["name"] == "Ana Ruiz" and now["identity"] == "identity-center" and now["team_role"] in now["roles"]
    assert with_cookie(w, admin) == 401
    assert me(elsewhere)["identity"] == "owner"   # the admin account in another browser is left alone


@pytest.mark.parametrize("who", [{"groups": ("others",)}, {"audience": "https://other.test"}])
def test_refused_the_admin_account_still_works(at_the_end, who):
    w, c = at_the_end
    rid = FakeIdP.request_id(c.get(LEAVE).headers["location"])
    assert answer(w, c, rid, **{"user_id": "u-ana", "groups": ("crew",), **who}).status_code == 403
    assert me(c)["identity"] == "owner"
    assert c.get("/api/v1/signin-choice").json()["on"] is True


def test_an_answer_in_another_browser_ends_nothing(at_the_end):
    w, c = at_the_end
    rid = FakeIdP.request_id(c.get(LEAVE).headers["location"])
    assert answer(w, w.by_password(), rid, user_id="u-ana", groups=("crew",)).status_code == 403
    assert me(c)["identity"] == "owner"


def test_the_sign_in_name_before_the_long_id(at_the_end):
    w, c = at_the_end
    rid = FakeIdP.request_id(c.get(LEAVE).headers["location"])
    answer(w, c, rid, user_id="u-ana", name="", email="", usernames=("ana",), groups=("crew",))
    assert me(c)["person"]["name"] == "ana"


def test_the_button_can_name_who_did_the_test_sign_in(at_the_end):
    _, c = at_the_end
    said = c.get("/api/v1/signin-choice").json()
    assert said["on"] is True and said["person"] and said["person"] != "u-ana"
    assert c.post("/api/v1/signin-choice", json={"choice": "password"}).json()["person"] == ""   # AWS sign-in is off
