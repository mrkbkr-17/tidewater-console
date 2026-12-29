"""Files in End user services: somebody with no role reaches a bucket's files page, its five calls and their own sign-in to AWS, and no
other address of the S3 tool or the console; and those only with their own AWS sign-in. Offline: the stand-ins of
test_files_signin.py, made-up people."""

from __future__ import annotations

import base64
import json
from urllib.parse import urlsplit

import pytest

from fake_idp import IDP_ENTITY
from test_files_attacks import allowed_by, through_aws
from test_files_signin import CALL, PAGE, SIGN, Tools, World
from test_no_role import FILLED
from test_sessions import walk
from tidewater_console import end_user_services as U
from tidewater_console.plugins.client import AWS_SIGN_IN_HEADER, PERSON_HEADER

pytestmark = pytest.mark.end_user_services

HOME = {"Origin": "https://console.test"}
CALLS = [("POST", f"{CALL}/download"), ("POST", f"{CALL}/upload/start"), ("PUT", f"{CALL}/upload/part"), ("POST", f"{CALL}/upload/finish"),
         ("POST", f"{CALL}/upload/stop")]
SIGNS = [("GET", SIGN), ("POST", SIGN), ("POST", f"{SIGN}/role"), ("POST", f"{SIGN}/keep"), ("POST", f"{SIGN}/end")]
WANTED = {("GET", PAGE), *CALLS, *SIGNS}
# The S3 tool's own addresses as its openapi.json had them on 2026-12-26, with what its pages are called. One that is not here is refused
# all the same: the test below asks for made-up ones too.
S3 = """health plugin.json openapi.json status needs needs/one/answer agents pages/overview pages/overview/charts pages/buckets pages/check
pages/buckets/made-up pages/buckets/made-up/export pages/buckets/made-up/who pages/buckets/made-up/storage pages/buckets/made-up/growth
pages/buckets/made-up/access pages/buckets/made-up/access-points pages/buckets/made-up/access-points/one pages/tables/made-up pages/broke
forms/bucket plan apply user-self-service my-access settings unused grew catalog groups group-people files files/upload files/delete
setup/aws-signin setup/aws-changes setup/connect/certificate setup/connect/template setup/connect/link setup/connect/file
setup/connect/parse setup/connect/test setup/connect/save setup/connect/where setup/connect/disconnect setup/connect/pause
setup/connect/resume setup/connect/budget setup/page setup/page/file setup/page/parse setup/page/test setup/page/save""".split()
ODD = """pages/buckets/made-up/files/more pages/buckets/made-up/files/ pages/buckets/made-up/new-thing pages/buckets//files
pages/buckets/../files pages/buckets/a..b/files pages/buckets/Made/files pages/buckets/a%2Fb/files pages/tables/made-up/files pages/files
files/download/ files/download/more files/upload/part/more files/new aws-sign-in/ aws-sign-in/new brand-new pages/brand-new""".split()


@pytest.fixture()
def w(tmp_path, monkeypatch):
    made = World(tmp_path)
    made.mine = made.app.state.end_user_services
    made.mine.tested, made.mine.wanted = IDP_ENTITY, True
    made.notes = []
    plain = Tools.__call__

    def noted(tool, method, url, headers, body, timeout):
        if PERSON_HEADER in headers:
            part = headers[PERSON_HEADER].split(".")[1]
            made.notes.append((method, urlsplit(url).path, json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4))), headers))
        return plain(tool, method, url, headers, body, timeout)
    monkeypatch.setattr(Tools, "__call__", noted)
    return made


def hana(w):
    """Somebody in no group that gives a role here."""
    c = through_aws(w, "hana", "hana.sato", groups=("staff",))
    assert c.get("/api/v1/me").json()["roles"] == [] and c.get("/api/v1/plugins").status_code == 403
    w.notes.clear()
    return c


def ask(c, method, path):
    return c.request(method, "https://console.test" + path, headers=HOME, **({} if method == "GET" else {"content": b"x"} if method == "PUT" else {"json": {}}))


def hers(w):
    return [(m, p) for m, p, said, _ in w.notes if said["sub"] == "hana"]


def test_only_files_and_the_sign_in_are_open(w):
    """Every route of the console with the S3 tool in it, every address that tool has, and some nobody has made yet."""
    c, asked = hana(w), set()
    for r in walk(w.app.routes):
        path = r.path.replace("{pid}", "s3").replace("{tool}", "s3")
        for name, value in FILLED.items():
            path = path.replace(name, value)
        asked |= {(m, path) for m in r.methods - {"HEAD", "OPTIONS"}}
    asked |= {(m, f"/api/v1/plugins/s3/{a}") for a in S3 + ODD for m in ("GET", "POST", "PUT", "DELETE")}
    asked |= {(m, p) for _, p in WANTED for m in ("GET", "POST", "PUT", "DELETE", "PATCH")}
    asked |= {(m, p.replace("/s3/", "/other/")) for m, p in WANTED}
    shut = {(m, p) for m, p in asked - WANTED if p not in U.OPEN and not p.startswith(U.OPEN_UNDER)}
    assert len(shut) > 300
    for m, p in sorted(shut):
        got = ask(c, m, p)
        assert got.status_code in (403, 404), (m, p)
        assert got.status_code == 404 or got.json()["error"] == U.ONE_PAGE, (m, p)
    assert hers(w) == []  # not one call to a tool for her
    for m, p in WANTED:
        assert ask(c, m, p).json().get("error") != U.ONE_PAGE, (m, p)


def test_without_their_own_aws_sign_in_no_call_reaches_the_tool(w):
    c = hana(w)
    for m, p in CALLS:
        r = ask(c, m, p)
        assert r.status_code == 403 and "Sign in to AWS first" in r.json()["error"], p
        assert r.json()["why"] == "aws-sign-in", p
    assert hers(w) == []
    assert c.get(PAGE).json()["sign_in"]["state"] == "needed"


def test_files_read_with_the_tools_role_are_not_passed_on(w, monkeypatch):
    c = hana(w)
    monkeypatch.setattr("test_files_signin.NEEDED", {"kind": "files", "title": "Files", "rows": [{"key": "secret.csv"}], "sign_in": {"state": "example"}})
    r = c.get(PAGE)
    assert r.status_code == 403 and "secret" not in r.text


def test_with_it_everything_works_and_the_note_says_no_role_and_who_they_are_in_aws(w):
    c = hana(w)
    allowed_by(w, "hana.sato")
    assert c.post(SIGN, json={}, headers=HOME).json()["state"] == "code"
    assert c.get(SIGN).json()["state"] == "in"
    w.notes.clear()
    assert c.get(PAGE).json()["sign_in"]["state"] == "signed-in"
    for m, p in CALLS:
        assert ask(c, m, p).status_code == 200, p
    assert len(hers(w)) == 6
    for _, path, said, headers in w.notes:
        assert (said["roles"], said["team"], said["user_self_service_on"]) == ([], False, True) and headers[AWS_SIGN_IN_HEADER], path
        assert said["username"] == "hana.sato" and isinstance(said["groups"], list) and isinstance(said["groups_complete"], bool), path


@pytest.mark.parametrize("word", ["aws-sign-in", "other-sign-in", "upload-gone", "uploads-full", "brand-new"])
def test_the_page_hears_why_an_upload_waits(w, monkeypatch, word):
    c = hana(w)
    allowed_by(w, "hana.sato")
    c.post(SIGN, json={}, headers=HOME)
    assert c.get(SIGN).json()["state"] == "in"
    was = Tools.__call__
    monkeypatch.setattr(Tools, "__call__", lambda self, method, url, *rest: (
        403, json.dumps({"status": "error", "error": word, "message": "It waits."}).encode()) if url.endswith("/upload/start") else was(self, method, url, *rest))
    r = ask(c, "POST", f"{CALL}/upload/start")
    assert r.status_code == 403 and r.json().get("why") == (None if word == "brand-new" else word)


def test_somebody_elses_aws_sign_in_is_not_taken(w):
    c = hana(w)
    allowed_by(w, "bo")
    c.post(SIGN, json={}, headers=HOME)
    assert c.get(SIGN).json()["state"] == "refused"
    assert ask(c, "POST", f"{CALL}/download").status_code == 403 and not w.tool.sent()


def test_with_no_sign_in_name_from_aws_nothing_starts(w):
    c = through_aws(w, "kim", groups=("staff",))
    r = c.post(SIGN, json={}, headers=HOME)
    assert r.status_code == 403 and "sign-in name" in r.json()["error"] and c.get(PAGE).status_code == 403


def test_the_package_plugs_in_as_buckets_and_its_files_open_all_the_same(tmp_path, monkeypatch):
    """The page always asks for "s3"; for an admin too."""
    plain = Tools.__call__
    monkeypatch.setattr(Tools, "__call__", lambda self, method, url, *rest: (
        200, plain(self, method, url, *rest)[1].replace(b'"id": "s3"', b'"id": "buckets"')) if url.endswith("plugin.json") else plain(self, method, url, *rest))
    made = World(tmp_path, tool="buckets")
    made.app.state.end_user_services.tested, made.app.state.end_user_services.wanted = IDP_ENTITY, True
    allowed_by(made, "hana.sato")
    for admin in (False, True):
        c = through_aws(made, "hana", "hana.sato", groups=("console-admins",) if admin else ("staff",))
        assert c.get(PAGE).json()["sign_in"]["state"] == "needed", admin
        c.post(SIGN, json={}, headers=HOME)
        assert c.get(SIGN).json()["state"] == "in" and c.get(PAGE).json()["sign_in"]["state"] == "signed-in"
        assert ask(c, "POST", f"{CALL}/download").status_code == 200
        assert c.get("/api/v1/plugins/buckets/pages/buckets/made-up/files").status_code == (200 if admin else 403)
        c.post(f"{SIGN}/end", json={}, headers=HOME)


def test_switched_off_it_all_ends_at_once(w):
    c = hana(w)
    w.mine.wanted = False
    for m, p in WANTED:
        assert ask(c, m, p).status_code == 401, p  # their sign-in counts no longer
    assert hers(w) == []
