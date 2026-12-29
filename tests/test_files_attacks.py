"""Attacks on the person's own AWS sign-in and the uploads of the Files page. Offline: the stand-ins of
test_files_signin.py, made-up people."""

from __future__ import annotations

import json
import logging
from urllib.parse import parse_qsl, urlsplit

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeIdP
from test_files_signin import ACCOUNT, CALL, KEY_ID, PAGE, SECRET, SIGN, TOKEN, World
from test_no_role import BASE
from tidewater_console import once
from tidewater_console.limits import MAX_PIECE
from tidewater_console.plugins import files_signin as F
from tidewater_console.plugins.client import AWS_SIGN_IN_HEADER

PART = f"{CALL}/upload/part"
ELSE = {"state": "refused", "message": F.SOMEBODY_ELSE, "why": "someone-else"}
NOT_SAID = {"state": "refused", "message": F.NOT_KNOWN_WHOSE, "why": "not-known"}


@pytest.fixture()
def w(tmp_path):
    return World(tmp_path)


def through_aws(w, pid, *usernames, groups=("console-admins",)):
    """Signed in to the console with AWS, which names them."""
    c = TestClient(w.app, base_url=BASE, follow_redirects=False)
    rid = FakeIdP.request_id(c.get("/signin/start").headers["location"])
    r = c.post("/signin/saml/acs", data={"SAMLResponse": w.idp.response(user_id=pid, name=pid.title(), in_response_to=rid, groups=groups,
                                                                       usernames=usernames), "RelayState": rid})
    assert r.status_code == 303
    return c


def allowed_by(w, who, status=200):
    """AWS (STS) says whose access it is: the person who pressed Allow."""
    real = w.files.make_signin

    def make():
        signin = real()
        portal = signin.http

        def http(method, url, headers, body):
            if urlsplit(url).hostname == "sts.us-east-1.amazonaws.com":
                assert SECRET not in json.dumps(headers) and body == b"Action=GetCallerIdentity&Version=2011-06-15"
                arn = f"arn:aws:sts::{ACCOUNT}:assumed-role/AWSReservedSSO_Work_0123456789abcdef/{who}"
                return status, {"GetCallerIdentityResponse": {"GetCallerIdentityResult": {"Arn": arn}}} if status == 200 else {}
            return portal(method, url, headers, body)
        signin.http = http
        return signin
    w.files.make_signin = make


# ------------------------------------------------------------------ a code sent to somebody else

def test_a_code_a_colleague_allowed_gives_nothing(w):
    allowed_by(w, "bo")
    c = through_aws(w, "ana", "ana")
    assert c.post(SIGN, json={}).json()["state"] == "code"
    assert c.get(SIGN).json() == ELSE
    own = next(iter(w.files.own.values()))
    assert own.header == "" and own.signin is None
    assert c.get(PAGE).json()["sign_in"]["problem"] == F.SOMEBODY_ELSE
    c.post(f"{CALL}/download", json={})
    assert not w.tool.sent()


@pytest.mark.parametrize("who, status, words", [("bo", 200, ELSE), ("ana", 403, NOT_SAID), ("ana", 500, NOT_SAID), ("", 200, NOT_SAID)])
def test_with_several_roles_none_is_named_until_aws_says_they_are_theirs(w, caplog, who, status, words):
    """Also when AWS gives no answer: that counts as somebody else's."""
    caplog.set_level(logging.DEBUG)
    w.aws.roles = ["bo-looks", "bo-works"]
    allowed_by(w, who, status)
    c = through_aws(w, "ana", "ana")
    said = [c.post(SIGN, json={}).text]
    r = c.get(SIGN)
    assert r.json() == words
    said += [r.text, c.get(PAGE).text, c.get(SIGN).text, c.post(f"{SIGN}/role", json={"role": "bo-works"}).text]
    assert "bo-" not in "".join(said) + caplog.text
    own = next(iter(w.files.own.values()))
    assert own.header == "" and own.signin is None and own.roles == [] and not w.tool.sent()


def test_no_access_to_ask_with_counts_as_somebody_elses(w):
    w.aws.roles = ["bo-looks", "bo-works"]
    allowed_by(w, "ana")
    real = w.aws.__class__.__call__

    class NoAccess(w.aws.__class__):
        def __call__(self, method, url, headers, body):
            return (500, {}) if "/federation/" in url else real(self, method, url, headers, body)
    w.aws.__class__ = NoAccess
    c = through_aws(w, "ana", "ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json() == NOT_SAID


def test_their_own_roles_are_named_and_the_access_asked_with_is_not_kept(w):
    w.aws.roles = ["Work", "ReadOnlyAccess"]
    allowed_by(w, "ana")
    c = through_aws(w, "ana", "ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json() == {"state": "role", "roles": ["Work", "ReadOnlyAccess"]}
    asked = [q for path, q, _ in w.aws.asked if path == "/federation/credentials"]
    assert asked == [f"account_id={ACCOUNT}&role_name=ReadOnlyAccess"]
    own = next(iter(w.files.own.values()))
    assert own.header == "" and not [v for v in (KEY_ID, SECRET, TOKEN) if v in str(vars(own)) + str(vars(own.signin))]


def test_the_access_of_the_picked_role_is_asked_about_too(w):
    w.aws.roles = ["Look", "Work"]
    allowed_by(w, "ana")
    c = through_aws(w, "ana", "ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json()["state"] == "role"
    own = next(iter(w.files.own.values()))
    before = own.signin.http
    own.signin.http = lambda method, url, headers, body: before(method, url, headers, body) if "sts." not in url else (
        200, {"GetCallerIdentityResponse": {"GetCallerIdentityResult": {"Arn": f"arn:aws:sts::{ACCOUNT}:assumed-role/AWSReservedSSO_Work_0123456789abcdef/bo"}}})
    assert c.post(f"{SIGN}/role", json={"role": "Work"}).json() == ELSE
    assert own.header == ""


@pytest.mark.parametrize("name", ["ana", "Ana"])
def test_their_own_is_taken(w, name):
    allowed_by(w, name)
    c = through_aws(w, "ana", "ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json() == {"state": "in"} and c.get(PAGE).json()["sign_in"]["state"] == "signed-in"


@pytest.mark.parametrize("who, status", [("ana", 403), ("ana", 500), ("ana/more", 200), ("", 200)])
def test_when_aws_does_not_say_whose_it_is_it_is_not_taken(w, who, status):
    allowed_by(w, who, status)
    c = through_aws(w, "ana", "ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json() == NOT_SAID
    assert next(iter(w.files.own.values())).header == ""


# ------------------------------------------------------------------ who else could get the access

def test_the_download_link_is_not_kept_for_a_second_ask():
    def scope(path):
        return {"type": "http", "method": "POST", "path": path, "headers": [(once.HEADER, b"a" * 20)]}
    assert once._key(scope(f"{CALL}/download")) is None
    assert once._key(scope(f"{CALL}/upload/start")) is not None and once._key(scope(f"{CALL}/upload/finish")) is not None


def test_a_browser_cannot_send_an_access_of_its_own(w):
    c = w.person("ana")
    c.post(f"{CALL}/download", json={}, headers={AWS_SIGN_IN_HEADER: "v1.x"})
    c.put(PART, content=b"x", params={"part": "1"}, headers={AWS_SIGN_IN_HEADER: "v1.x"})
    c.get(PAGE, headers={AWS_SIGN_IN_HEADER: "v1.x"})
    assert w.tool.got and not w.tool.sent()


def test_a_link_the_tool_quotes_in_a_refusal_shows_nothing_of_it(w):
    c = w.signed_in()
    link = f"https://made-up.s3.amazonaws.com/a?X-Amz-Credential={KEY_ID}%2F20261224&X-Amz-Security-Token={TOKEN}&X-Amz-Signature=0"
    for status in (409, 500):
        w.tool.refuse = (status, {"status": "error", "message": f"odd {link} {SECRET}"})
        text = c.post(f"{CALL}/download", json={}).text
        assert not [v for v in (KEY_ID, TOKEN, SECRET) if v in text]


# ------------------------------------------------------------------ uploads

@pytest.mark.parametrize("headers", [{"Origin": "https://elsewhere.example"}, {"Origin": "null"}, {"Origin": ""}, {"Sec-Fetch-Site": "cross-site"},
                                     {"Sec-Fetch-Site": "same-site"}])
def test_another_site_uploads_downloads_and_signs_out_nothing(w, headers):
    c = w.signed_in()
    before = len(w.tool.got)
    assert c.put(PART, content=b"x", params={"part": "1"}, headers=headers).status_code == 403
    for at in (f"{CALL}/download", f"{CALL}/upload/start", f"{CALL}/upload/finish", f"{CALL}/upload/stop", SIGN, f"{SIGN}/role", f"{SIGN}/end"):
        assert c.post(at, json={}, headers=headers).status_code == 403
    assert len(w.tool.got) == before and c.get(SIGN).json() == {"state": "in"}


@pytest.mark.parametrize("key", ["../../v1/settings", "a?bucket=other&key=b", "a#b", "a\r\nX-Tidewater-Person: v1.x", "a\\..\\b", "%2e%2e%2f", "a\x00b",
                                 chr(0x202E) + "gpj.exe", "é" * 300])
def test_an_odd_name_stays_a_name(w, key):
    c = w.signed_in()
    seen = []
    plain = w.tool.__class__

    class Watch(plain):
        def __call__(self, method, url, headers, body, timeout):
            seen.append((url, headers))
            return super().__call__(method, url, headers, body, timeout)
    w.tool.__class__ = Watch
    assert c.put(PART, content=b"x", params={"bucket": "made-up", "key": key, "part": "1", "odd": "x"}).status_code == 200
    url, headers = seen[-1]
    assert urlsplit(url).path == "/v1/files/upload/part" and url.isascii() and url.isprintable()
    assert parse_qsl(urlsplit(url).query, keep_blank_values=True) == [("bucket", "made-up"), ("key", key), ("part", "1")]
    assert all("\n" not in v for v in headers.values())


@pytest.mark.parametrize("call", ["upload", "upload/part", "delete", "download/", "upload/start/x", "..%2fsettings", "download%2f..%2f..%2fplan", "%2e%2e%2f%2e%2e%2fsettings"])
def test_only_the_four_calls_and_no_way_round(w, call):
    c = w.signed_in()
    before = len(w.tool.got)
    assert c.post(f"{CALL}/{call}", json={}).status_code in (404, 405)
    assert len(w.tool.got) == before


def test_a_piece_too_large_or_from_nobody_reaches_no_tool(w):
    c = w.signed_in()
    before = len(w.tool.got)
    assert c.put(PART, content=b"x" * (MAX_PIECE + 1), params={"part": "1"}).status_code == 413
    assert TestClient(w.app, base_url=BASE).put(PART, content=b"x", params={"part": "1"}, headers={"Origin": BASE}).status_code == 401
    assert len(w.tool.got) == before
