"""Two mends of the January sign-in: an email address or a name is never the admin's person ID, and AWS's
answer counts only in the browser that asked for it. Offline: a made-up identity provider and made-up people."""

from __future__ import annotations

import base64
import json

import pytest

from fake_idp import FakeIdP
from test_first_run import idp_metadata
from test_signin_attacks import begin, real, refused, send
from test_signin_rule import IC, PASSWORD, roles, w  # noqa: F401
from tidewater_console.signin.saml import NOT_AWS_ID, not_aws_id
from tidewater_console.signin.web import BROWSER

MAIL = "ana@example.com"
CREW = {"admins": "crew"}


def ask_test(w, what: str = "") -> str:  # noqa: F811
    return FakeIdP.request_id(w.owner.post(IC + "/test" + what, json={}).json()["go"])


def change(w, part: str, **what) -> None:  # noqa: F811
    """What a console from before this change may have kept."""
    kept = json.loads(w.kept.read_text())
    (kept["draft"]["tested"] if part == "tested" else kept["active"]).update(what)
    w.kept.write_text(json.dumps(kept))


# --- the person's ID ----------------------------------------------------------------------------------------------

@pytest.mark.parametrize("pid", [MAIL, "Ana Reed", "ana.reed", "CORP\\ana", "crew"])
def test_the_test_sign_in_refuses_an_id_that_is_not_awss_own(w, pid):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    rid = ask_test(w)
    r = send(w.owner, rid, real(w, rid, pid, name="Ana Reed", email="ana.reed@example.com"))
    assert r.status_code == 303 and w.owner.get(IC).json()["failed"]["reason"] == "subject"
    assert pid not in json.dumps(json.loads(w.kept.read_text())["failed"])
    assert w.owner.get(IC).json()["tested"] is None
    assert w.owner.post(IC + "/activate", json=CREW).status_code == 409 and w.app.state.first_run.slot.provider is None


@pytest.mark.parametrize("pid", ["1234567890-0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d", "0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d", "MDEyMzQ1Njc4OQ=="])
def test_an_opaque_id_is_taken(pid):
    assert not not_aws_id(pid, "Ana Reed", "ana.reed@example.com", ("crew",)) and not not_aws_id(pid)


def test_a_test_from_before_is_not_switched_on(w):  # noqa: F811
    assert w.tested("u-ana", ("crew",)).status_code == 303
    change(w, "tested", id=MAIL)
    r = w.owner.post(IC + "/activate", json=CREW)
    assert r.status_code == 409 and r.json()["error"] == NOT_AWS_ID and w.app.state.first_run.slot.provider is None


# --- the browser that asked ---------------------------------------------------------------------------------------

def test_an_answer_counts_only_in_the_browser_that_asked(w):  # noqa: F811
    w.on()
    mallory, rid = begin(w)
    answer = real(w, rid)
    bystander = w.browser()
    refused(bystander, send(bystander, rid, answer))
    asked_too, _ = begin(w)  # a sign-in of its own under way changes nothing
    refused(asked_too, send(asked_too, rid, answer))
    for value in ("", "x", "a" * 43, chr(233)):
        c = w.browser()
        refused(c, c.post("/signin/saml/acs", data={"RelayState": rid, "SAMLResponse": base64.b64encode(answer).decode()},
                          headers={"cookie": f"{BROWSER}={value}".encode("latin-1")}))
    assert send(mallory, rid, answer).status_code == 303  # the refusals took nothing from the one that asked


def test_two_tabs_of_one_browser_both_get_in(w):  # noqa: F811
    w.on()
    c, first = begin(w)
    second = FakeIdP.request_id(c.get("/signin/external").headers["location"])
    assert send(c, second, real(w, second)).status_code == 303 and send(c, first, real(w, first)).status_code == 303


def test_the_cookie_goes_along_with_awss_post_and_is_kept_from_scripts(w):  # noqa: F811
    w.on()
    said = [v for v in w.browser().get("/signin/external").headers.get_list("set-cookie") if v.startswith(BROWSER)]
    assert len(said) == 1
    assert {p.strip().lower() for p in said[0].split(";")[1:]} == {"httponly", "max-age=600", "path=/", "samesite=none", "secure"}


def test_the_test_sign_in_counts_only_in_the_browser_that_asked(w):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    rid = ask_test(w)
    c = w.browser()
    assert send(c, rid, real(w, rid)).status_code == 403 and w.owner.get(IC).json()["tested"] is None
    assert send(w.owner, rid, real(w, rid, "u-ana")).status_code == 303 and w.owner.get(IC).json()["tested"]
