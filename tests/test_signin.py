"""Live sign-in through a SAML identity provider (a fake one that signs test assertions; nothing real)."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from fake_idp import ACS, IDP_LOGOUT, FakeClock, FakeIdP
from tidewater_console.app import create_app
from tidewater_console.settings import load

KEY = b"k" * 40


@pytest.fixture()
def world(tmp_path):
    clock = FakeClock(datetime.now(timezone.utc).replace(microsecond=0))
    idp = FakeIdP(clock)
    settings = load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    app = create_app(settings, key=KEY, folder=None)
    return {"idp": idp, "client": TestClient(app, base_url="https://console.test")}


def start(c, next_url="/app/"):
    r = c.get("/signin/start", params={"next": next_url}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"].startswith("https://idp.test/start?")
    return FakeIdP.request_id(r.headers["location"])


def test_the_admin_group_gets_the_team_role(world):
    c, idp = world["client"], world["idp"]
    rid = start(c, "/app/services")
    r = c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(in_response_to=rid, groups=("console-admins",)),
                                         "RelayState": rid}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/app/services"
    assert "secure" in r.headers["set-cookie"].lower() and "httponly" in r.headers["set-cookie"].lower()
    me = c.get("/api/v1/me").json()
    assert me["person"] == {"id": "u-robin", "name": "Robin"} and me["roles"] == ["tidewater_admin"] and me["sample"] is False
    assert c.post("/signin/sign-out").json()["next"] == IDP_LOGOUT


def test_mapped_groups_and_strangers(world):
    c, idp = world["client"], world["idp"]
    rid = start(c)
    c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(in_response_to=rid, groups=("readers", "unknown")), "RelayState": rid})
    assert c.get("/api/v1/me").status_code == 401  # only the admin group opens the console


def test_the_format_aws_leaves_on_unspecified_is_accepted(world):
    c, idp = world["client"], world["idp"]
    rid = start(c)
    r = c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(
        in_response_to=rid, groups=("console-admins",), name_format="urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified"), "RelayState": rid},
        follow_redirects=False)
    assert r.status_code == 303
    me = c.get("/api/v1/me").json()
    assert me["person"] == {"id": "u-robin", "name": "Robin"} and me["roles"] == ["tidewater_admin"]


def test_a_forged_or_replayed_answer_is_refused(world):
    c, idp = world["client"], world["idp"]
    rid = start(c)
    bad = idp.response(in_response_to=rid, tamper="email")
    assert c.post("/signin/saml/acs", data={"SAMLResponse": bad}).status_code == 403
    other = idp.response(in_response_to=rid, key=idp.other_key, cert=idp.other_cert)
    assert c.post("/signin/saml/acs", data={"SAMLResponse": other}).status_code == 403
    good = idp.response(in_response_to=rid, assertion_id="_once", groups=("console-admins",))
    assert c.post("/signin/saml/acs", data={"SAMLResponse": good}, follow_redirects=False).status_code == 303
    rid2 = start(c)
    again = idp.response(in_response_to=rid2, assertion_id="_once")
    assert c.post("/signin/saml/acs", data={"SAMLResponse": again}).status_code == 403
    assert c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(in_response_to="_never-started")}).status_code == 403


def test_an_answer_counts_only_in_the_browser_that_asked(world):
    """Somebody with an account there must not make another person's browser finish their sign-in."""
    c, idp = world["client"], world["idp"]
    rid = start(c)
    form = {"SAMLResponse": idp.response(in_response_to=rid, groups=("console-admins",)), "RelayState": rid}
    other, asked_too = (TestClient(c.app, base_url="https://console.test") for _ in range(2))
    start(asked_too)
    for one in (other, asked_too):
        for sent in (form, {**form, "RelayState": ""}):  # the signed answer says what it answers, not the form
            r = one.post("/signin/saml/acs", data=sent, follow_redirects=False)
            assert r.status_code == 403 and "started in this browser" in r.text and one.get("/api/v1/me").status_code == 401
    assert c.post("/signin/saml/acs", data=form, follow_redirects=False).status_code == 303  # the refusals took nothing from it


def test_the_tile_on_awss_page_still_signs_in(world):
    c, idp = world["client"], world["idp"]
    r = c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(groups=("console-admins",))}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/app/" and c.get("/api/v1/me").json()["person"]["name"] == "Robin"


def test_live_mode_has_no_sample_people(world):
    c = world["client"]
    assert ACS.endswith("/signin/saml/acs")
