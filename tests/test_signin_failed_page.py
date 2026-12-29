"""A test of the sign-in that failed: which of the fixed reasons the page "The test didn't work" is told, that the reason and its sentence never
come out of AWS's answer or an address, and that a browser that is not signed in learns nothing. Offline: a made-up identity provider."""

from __future__ import annotations

import base64
import html
import json
import re
import zlib
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import pytest

from fake_idp import FakeIdP
from test_first_run import idp_metadata
from test_no_role import BASE
from test_signin_attacks import real, send
from test_signin_rule import IC, w  # noqa: F401
from tidewater_console.signin.saml import REASONS, WHY_FAILED
from tidewater_console import session
from tidewater_console.signin.web import NOT_IN_GROUP, OWNER_NAMED, SIGN_IN_OVER
from tidewater_console.signin.words import WORDS

FAILED = "/app/sign-in/test-failed"
F = WORDS["failed"]
MARK = "zz-from-the-answer"
SIX = [
    ("address", {"audience": f"https://{MARK}.test"}, "meant for another application"),
    ("address", {"recipient": f"https://{MARK}.test/acs"}, "sent to another address"),
    ("subject", {"pid": f"{MARK}@example.com"}, F["said"]["not_aws_id"]),
    ("subject", {"pid": ""}, "does not name the person"),
    ("groups", {"groups": None}, F["said"]["no_groups"]),
    ("file", {"issuer": f"https://{MARK}.test"}, "does not trust"),
    ("file", {"tamper": "email"}, "signature does not check out"),
    ("time", {"lifetime": timedelta(minutes=-10)}, "has expired"),
    ("time", {"rid": "tw_other"}, "wasn’t started here. Sign in again."),
    ("other", {"status": f"urn:{MARK}"}, "did not sign you in"),
]


def begin_test(w, what: str = "") -> str:  # noqa: F811
    return FakeIdP.request_id(w.owner.post(IC + "/test" + what, json={}).json()["go"])


def answer(w, c, rid: str, how: dict):  # noqa: F811
    how = dict(how)
    return send(c, rid, real(w, how.pop("rid", rid), how.pop("pid", "u-ana"), **how))


@pytest.mark.parametrize("again", [False, True])
@pytest.mark.parametrize("reason, how, said", SIX)
def test_each_reason_is_kept_for_the_page_and_nothing_of_the_answer_is(w, reason, how, said, again):  # noqa: F811
    if again:
        w.on()
    else:
        assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    before = w.owner.get(IC).json()
    assert before["failed"] is None
    r = answer(w, w.owner, begin_test(w, "?what=active" if again else ""), how)
    assert r.status_code == 303 and r.headers["location"] == FAILED  # the address says nothing of why
    now = w.owner.get(IC).json()
    assert now["failed"]["reason"] == reason and said in now["failed"]["said"] and now["failed"]["again"] is again
    assert (now["failed"]["acs"], now["failed"]["audience"]) == (f"{BASE}/signin/saml/acs", f"{BASE}/signin/saml")
    assert now["on"] is again and MARK not in json.dumps(now) and MARK not in w.kept.read_text()
    # A test that works ends it.
    r = answer(w, w.owner, begin_test(w, "?what=active" if again else ""), {})
    assert r.headers["location"] == ("/app/settings/sign-in" if again else "/app/sign-in/admins")
    assert w.owner.get(IC).json()["failed"] is None


@pytest.mark.parametrize("how, reason, said", [
    ({"groups": None}, "groups", F["said"]["no_groups"]), ({"groups": ()}, "groups", F["said"]["no_groups"]), ({"groups": ("",)}, "groups", F["said"]["no_groups"]),
    ({"session_end": timedelta(minutes=-1)}, "time", SIGN_IN_OVER),
    ({"groups": ("guests",)}, "not_in_group", NOT_IN_GROUP), ({"groups": ("Crew", "ops")}, "not_in_group", NOT_IN_GROUP), ({"pid": "owner"}, None, OWNER_NAMED)])
def test_from_settings_whoever_a_real_sign_in_refuses_fails_the_test_too(w, how, reason, said):  # noqa: F811
    w.on()
    if "session_end" in how:
        how = {"session_end": datetime.now(timezone.utc) + how["session_end"]}
    c = w.browser()
    r = answer(w, c, FakeIdP.request_id(c.get("/signin/external").headers["location"]), how)
    assert r.status_code == 403 and session.COOKIE not in c.cookies  # the real sign-in
    kept, slot = json.loads(w.kept.read_text()), w.app.state.first_run.slot.provider
    r = answer(w, w.owner, begin_test(w, "?what=active"), how)
    now = w.owner.get(IC).json()
    assert now["last_test"]["worked"] is False and now["on"] is True and w.app.state.first_run.slot.provider is slot
    assert json.loads(w.kept.read_text())["active"] == kept["active"] and w.owner.get("/api/v1/me").json()["person"]["id"] == "owner"
    if reason:
        assert r.status_code == 303 and r.headers["location"] == FAILED
        assert (now["failed"]["reason"], now["failed"]["said"], now["failed"]["again"]) == (reason, said, True)
        assert "guests" not in json.dumps(now) and "guests" not in w.kept.read_text()  # their own groups are never told
    else:  # none of the page's reasons is true: the sign-in's own words, and the way back to Settings
        text = html.unescape(r.text)
        assert r.status_code == 403 and now["failed"] is None and said in text and F["title"] in text
        assert 'href="/app/settings/sign-in"' in text and F["settings"] in text


def test_from_settings_somebody_in_the_group_works_whatever_else_they_are_in(w):  # noqa: F811
    w.on()
    later = datetime.now(timezone.utc) + timedelta(hours=1)
    r = answer(w, w.owner, begin_test(w, "?what=active"), {"pid": "u-kai", "groups": ("guests", "crew"), "session_end": later})
    assert r.status_code == 303 and r.headers["location"] == "/app/settings/sign-in"
    now = w.owner.get(IC).json()
    assert now["last_test"]["worked"] is True and now["failed"] is None and w.owner.get("/api/v1/me").json()["person"]["id"] == "owner"


def request_of(go: str) -> str:
    """The AuthnRequest in an address, without what differs each time."""
    xml = zlib.decompress(base64.b64decode(parse_qs(urlsplit(go).query)["SAMLRequest"][0]), -15).decode()
    return re.sub(r' (ID|IssueInstant)="[^"]*"', "", xml)


def test_only_the_new_files_test_asks_aws_for_a_fresh_sign_in(w):  # noqa: F811
    def test(what: str = "") -> str:
        return w.owner.post(IC + "/test" + what, json={}).json()["go"]
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    first = test()
    assert answer(w, w.owner, FakeIdP.request_id(first), {"groups": None}).headers["location"] == FAILED
    once_more = test()  # "Try again" on the page "The test didn't work"
    w.on()
    settings, everyday = test("?what=active"), w.browser().get("/signin/external").headers["location"]
    assert request_of(first) == request_of(once_more) and request_of(first).count(' ForceAuthn="true"') == 1
    assert "ForceAuthn" not in request_of(settings) + request_of(everyday)
    assert request_of(first).replace(' ForceAuthn="true"', "") == request_of(settings) == request_of(everyday)  # nothing else differs


def test_an_older_sign_in_at_aws_still_passes_the_test_and_its_time_is_not_kept(w, caplog):  # noqa: F811
    """AWS does not say whether it asks again: an answer from a sign-in of hours ago counts as before."""
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    old = datetime.now(timezone.utc) - timedelta(hours=7)
    r = answer(w, w.owner, begin_test(w), {"groups": ("crew",), "authn_instant": old})
    assert r.status_code == 303 and r.headers["location"] == "/app/sign-in/admins"
    view = w.owner.get(IC).json()
    assert view["failed"] is None and view["tested"]["groups"] == ["crew"]
    stamp = old.strftime("%Y-%m-%dT%H:%M")
    assert stamp not in json.dumps(view) + w.kept.read_text() + caplog.text


def test_the_reasons_are_one_fixed_list():
    assert set(WHY_FAILED.values()) | {"other"} == set(REASONS) == set(F["reasons"])


def test_another_file_or_none_is_the_file_reason_and_a_new_file_ends_it(w):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    rid = begin_test(w)
    kept = json.loads(w.kept.read_text())
    w.kept.write_text(json.dumps({**kept, "draft": None}))
    assert answer(w, w.owner, rid, {}).headers["location"] == FAILED
    assert w.owner.get(IC).json()["failed"]["reason"] == "file"
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    assert w.owner.get(IC).json()["failed"] is None


def test_what_was_kept_with_another_reason_is_not_shown(w):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    kept = json.loads(w.kept.read_text())
    for odd in ({"reason": "<b>new</b>", "said": "x"}, "address", ["address"], {"said": "x"}, {"reason": "address", "again": True}):
        w.kept.write_text(json.dumps({**kept, "failed": odd}))
        assert w.owner.get(IC).json()["failed"] is None, odd


def test_another_browser_gets_one_page_whatever_went_wrong_and_nothing_is_kept(w):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    pages = set()
    for _, how, _ in SIX:
        stranger = w.browser()
        r = answer(w, stranger, begin_test(w), how)
        text = html.unescape(r.text)
        assert r.status_code == 403 and F["reasons"]["time"]["box"] in text and all(s in text for s in F["reasons"]["time"]["steps"])
        assert MARK not in text and "Skip" not in text and BASE not in text and "script" not in r.headers["content-security-policy"]
        assert stranger.get(IC).status_code in (401, 403) and "test-failed" not in stranger.get(FAILED).headers.get("location", "")
        pages.add(text)
    assert len(pages) == 1 and w.owner.get(IC).json()["failed"] is None


def test_an_answer_after_ten_minutes_says_so_in_words(w, monkeypatch):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    rid = begin_test(w)
    pending = w.app.state.first_run.test_pending
    nxt, when, *rest = pending.requests[rid]
    pending.requests[rid] = (nxt, when - timedelta(minutes=11), *rest)
    r = answer(w, w.owner, rid, {})
    assert r.status_code == 403 and F["reasons"]["time"]["box"] in html.unescape(r.text) and "has expired" in r.text
    assert w.owner.get(IC).json()["tested"] is None


def test_an_answer_after_a_restart_says_so_in_words(w):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    rid = begin_test(w)
    before = w.kept.read_text()
    w.restart()
    pages = set()
    for how in ({}, {"groups": None}, {"audience": f"https://{MARK}.test"}):
        c = w.browser()
        for name, value in w.owner.cookies.items():  # the very browser that asked
            c.cookies.set(name, value)
        r = answer(w, c, rid, how)
        assert r.status_code == 403 and r.headers["content-type"].startswith("text/html") and session.COOKIE + "=" not in r.headers.get("set-cookie", "")
        pages.add(html.unescape(r.text))
    assert answer(w, w.browser(), rid, {}).status_code == 404  # a browser that never asked is told nothing new
    page = pages.pop()
    assert not pages and F["title"] in page and F["reasons"]["time"]["box"] in page and "wasn’t started here. Sign in again." in page and MARK not in page
    assert w.kept.read_text() == before and w.app.state.first_run.slot.provider is None


def test_after_a_restart_the_sign_in_that_is_on_still_refuses_an_unknown_answer_itself(w):  # noqa: F811
    w.on()
    rid = begin_test(w, "?what=active")
    w.restart()
    c = w.browser()
    r = answer(w, c, rid, {})
    assert r.status_code == 403 and r.headers["content-type"].startswith("text/html") and WORDS["down"]["title"] in html.unescape(r.text)
    assert c.get("/api/v1/me").status_code == 401


def test_the_user_id_owner_keeps_its_own_sentence(w):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    r = answer(w, w.owner, begin_test(w), {"pid": "owner"})
    assert r.status_code == 403 and "Your company’s sign-in service gave you the user ID “owner”." in r.text
