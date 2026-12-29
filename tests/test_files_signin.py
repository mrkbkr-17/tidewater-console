"""Each person's own AWS sign-in for the Files page (plugins/files_signin.py). Offline: a made-up AWS that
records what it is asked, a made-up S3 tool beside another tool, made-up people."""

from __future__ import annotations

import base64
import json
import logging
from datetime import datetime, timezone
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from test_no_role import BASE, KEY
from test_users_roles import sign_in
from tidewater_console.app import create_app
from tidewater_console.aws_signin import DeviceSignIn
from tidewater_console.firstrun import state
from tidewater_console.plugins import files_signin as F
from tidewater_console.plugins.client import AWS_SIGN_IN_HEADER, Caller, PluginError
from tidewater_console.settings import load

ACCOUNT = "111122223333"
KEY_ID = "ASIA" + "EXAMPLE" * 2 + "00"
SECRET = "-".join(["made", "up", "first", "value"] * 2)
TOKEN = "-".join(["made", "up", "second", "value"] * 3)
PORTAL = "made-up-portal-value"
PAGE = "/api/v1/plugins/s3/pages/buckets/made-up/files"
SIGN = "/api/v1/plugins/s3/aws-sign-in"
CALL = "/api/v1/plugins/s3/files"
NEEDED = {"kind": "files", "title": "Files", "bucket": "made-up", "rows": [],
          "sign_in": {"state": "needed", "title": "Sign in", "label": "Sign in to AWS", "line": "Your own access."}}


class Aws:
    """IAM Identity Center's public addresses."""

    def __init__(self, clock):
        self.clock, self.roles, self.allowed, self.asked, self.hour = clock, ["Work"], "yes", [], 3600

    def __call__(self, method, url, headers, body):
        path = urlsplit(url).path
        self.asked.append((path, urlsplit(url).query, body))
        if path == "/client/register":
            return 200, {"clientId": "c", "clientSecret": "s"}
        if path == "/device_authorization":
            return 200, {"deviceCode": "d", "userCode": "KQXT-MBWR", "interval": 1, "expiresIn": 600,
                         "verificationUriComplete": "https://device.sso.us-east-1.amazonaws.com/?user_code=KQXT-MBWR"}
        if path == "/token":
            return (200, {"accessToken": PORTAL}) if self.allowed == "yes" else (400, {"error": self.allowed})
        assert headers["x-amz-sso_bearer_token"] == PORTAL
        if path == "/assignment/roles":
            return (200, {"roleList": [{"roleName": r} for r in self.roles]}) if self.roles else (403, {})
        if path == "/federation/credentials":
            return 200, {"roleCredentials": {"accessKeyId": KEY_ID, "secretAccessKey": SECRET, "sessionToken": TOKEN,
                                             "expiration": int((self.clock() + self.hour) * 1000)}}
        return 404, {}


class Tools:
    """The S3 tool, as docs/files-buttons.md has it, and another tool that has a files page too."""

    def __init__(self):
        self.got, self.refuse, self.account = [], None, ACCOUNT

    def __call__(self, method, url, headers, body, timeout):
        u = urlsplit(url)
        pid = {4001: "s3", 4002: "other"}[u.port]
        if u.path == "/v1/plugin.json":
            return 200, json.dumps({"contract": "v1", "id": pid, "name": pid.upper(), "version": "1.0.0",
                                    "tabs": [{"key": "all", "label": "All", "who": ["everyone"], "page": {"kind": "list", "source": "/v1/pages/buckets"}}]}).encode()
        aws = headers.get(AWS_SIGN_IN_HEADER, "")
        self.got.append((pid, u.path, aws))
        if u.path == "/v1/setup/connect/where":
            return 200, json.dumps({"connected": True, "state": "on", "account": self.account, "region": "us-east-1",
                                    "stack": "tidewater", "link": ""}).encode()
        if aws and self.refuse:
            status, doc = self.refuse
            return status, json.dumps(doc).encode()
        if u.path.endswith("/files"):
            if not headers.get("X-Tidewater-Draws"):
                return 200, json.dumps({"kind": "detail", "title": "Commands"}).encode()
            return 200, json.dumps({**NEEDED, "sign_in": {"state": "signed-in", "line": "Signed in to AWS as ana"}} if aws else NEEDED).encode()
        return 200, json.dumps({"status": "done", "kind": "list", "rows": []}).encode()

    def sent(self):
        return [g for g in self.got if g[2]]


class World:
    def __init__(self, tmp_path, base="http://127.0.0.1:4001", tool="s3", **env):
        folder = tmp_path / "plugins.d"
        folder.mkdir()
        for pid, at in ((tool, base), ("other", "http://127.0.0.1:4002")):
            t = tmp_path / f"{pid}.token"
            t.write_text("made-up-token-" + pid * 12)
            t.chmod(0o600)
            (folder / f"{pid}.json").write_text(json.dumps({"id": pid, "base_url": at, "token_file": str(t)}))
        self.clock = FakeClock(datetime.now(timezone.utc).replace(microsecond=0))
        self.idp, self.tool, self.folder = FakeIdP(self.clock), Tools(), tmp_path / "state"
        self.later = 0.0
        now = lambda: datetime.now(timezone.utc).timestamp() + self.later  # noqa: E731
        self.aws = Aws(now)
        given = {"TIDEWATER_CONSOLE_INSTALL_AWS_START_URL": "https://made-up.awsapps.com/start", **env}
        self.app = create_app(load({**self.idp.env(), "TIDEWATER_CONSOLE_STATE_DIR": str(self.folder), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path),
                                    "TIDEWATER_CONSOLE_TAGS_FILE": str(tmp_path / "tags.toml"),
                                    "TIDEWATER_CONSOLE_NAMING_FILE": str(tmp_path / "naming.toml"), **{k: v for k, v in given.items() if v}}),
                              key=KEY, folder=folder, caller=Caller(self.tool, timeout=1), clock=now)
        self.files = self.app.state.files_in
        if self.files.make_signin is not None:
            self.files.make_signin = lambda: DeviceSignIn("https://made-up.awsapps.com/start", "us-east-1", http=self.aws, clock=now, name="Tidewater")
        state.folder(self.folder)

    def person(self, pid, *groups):
        c = TestClient(self.app, base_url=BASE, follow_redirects=False)
        sign_in(self.idp, c, groups or ("console-admins",), pid, pid.title())
        return c

    def signed_in(self, pid="ana"):
        c = self.person(pid)
        assert c.post(SIGN, json={}).json()["state"] == "code"
        assert c.get(SIGN).json() == {"state": "in"}
        return c


@pytest.fixture()
def w(tmp_path):
    return World(tmp_path)


def test_the_code_then_the_files_on_the_persons_own_access(w):
    c = w.person("ana")
    doc = c.get(PAGE).json()
    assert doc["kind"] == "files" and doc["sign_in"]["state"] == "needed" and "problem" not in doc["sign_in"]
    assert c.get(SIGN).json() == {"state": "out"}
    w.aws.allowed = "authorization_pending"
    r = c.post(SIGN, json={})
    assert r.json() == {"state": "code", "code": "KQXT-MBWR", "link": "https://device.sso.us-east-1.amazonaws.com/?user_code=KQXT-MBWR"}
    assert r.headers["cache-control"] == "no-store" and c.get(SIGN).json()["state"] == "code"
    w.aws.allowed, w.later = "yes", 5
    assert c.get(SIGN).json() == {"state": "in"}
    assert w.aws.asked[0][2]["clientName"] == "Tidewater"
    assert f"account_id={ACCOUNT}&role_name=Work" in w.aws.asked[-1][1]
    assert c.get(PAGE).json()["sign_in"]["state"] == "signed-in"
    body = w.tool.sent()[-1][2].removeprefix("v1.")
    got = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    assert (got["access_key_id"], got["secret_access_key"], got["session_token"]) == (KEY_ID, SECRET, TOKEN) and got["expires"].endswith("Z")


def test_it_goes_to_s3s_files_calls_only(w):
    c = w.signed_in()
    for call in ("download", "upload/start", "upload/finish", "upload/stop"):
        assert c.post(f"{CALL}/{call}", json={}).status_code == 200
    assert c.put(f"{CALL}/upload/part", content=b"x", params={"part": "1"}).status_code == 200
    c.get(PAGE)
    assert [p for _, p, _ in w.tool.sent()] == ["/v1/files/download", "/v1/files/upload/start", "/v1/files/upload/finish",
                                                "/v1/files/upload/stop", "/v1/files/upload/part", "/v1/pages/buckets/made-up/files"]
    before = len(w.tool.sent())
    c.get("/api/v1/plugins/s3/pages/buckets")
    c.get("/api/v1/plugins/s3/pages/buckets/made-up")
    c.get("/api/v1/plugins/s3/pages/buckets/made-up/files/more")
    c.post("/api/v1/plugins/s3/plan", json={})
    c.get(PAGE.replace("/s3/", "/other/"))
    c.post(CALL.replace("/s3/", "/other/") + "/download", json={})
    assert len(w.tool.sent()) == before and {p for p, _, _ in w.tool.sent()} == {"s3"}
    assert c.post(SIGN.replace("/s3/", "/other/"), json={}).status_code == 404
    asked = c.get("/api/v1/plugins/pages", params={"ask": "s3/pages/buckets/made-up/files"})
    assert json.loads(asked.text)["body"]["sign_in"]["state"] == "signed-in"


def test_the_caller_itself_gives_it_to_no_other_tool(w):
    reg = w.app.state.plugins.get("other").registration
    with pytest.raises(PluginError):
        Caller(w.tool).call(reg, "GET", "/v1/pages/x", {"id": "a", "roles": []}, headers={AWS_SIGN_IN_HEADER: "v1.x"})
    assert not w.tool.sent()


def test_one_persons_sign_in_is_never_anothers(w):
    w.signed_in("ana")
    bo, again = w.person("bo"), w.person("ana")  # another person, and the same one in another browser
    for c in (bo, again):
        assert c.get(SIGN).json() == {"state": "out"}
        assert c.get(PAGE).json()["sign_in"]["state"] == "needed"
        c.post(f"{CALL}/download", json={})
    assert not w.tool.sent()
    assert w.signed_in("bo").get(PAGE).json()["sign_in"]["state"] == "signed-in"


@pytest.mark.parametrize("how", ["aws", "console", "admin", "provider"])
def test_it_is_gone_at_once_at_every_sign_out(w, how):
    c = w.signed_in()
    own = next(iter(w.files.own.values()))
    if how == "aws":
        assert c.post(f"{SIGN}/end", json={}).json() == {"state": "out"}
        assert c.get(PAGE).json()["sign_in"]["state"] == "needed"
    elif how == "console":
        assert c.post("/signin/sign-out").status_code == 200
    elif how == "admin":
        w.app.state.sessions.end("ana")
    else:
        w.app.state.sessions.end_outside()
    assert not w.files.own and own.header == "" and own.signin is None and own.timer is None
    c.post(f"{CALL}/download", json={})
    assert not w.tool.sent()


def test_it_ends_when_awss_time_or_the_console_sign_in_is_over(w):
    w.aws.hour = 600
    c = w.signed_in()
    w.later = 700
    doc = c.get(PAGE).json()
    assert doc["sign_in"]["problem"] == F.ENDED and doc["sign_in"]["line"] == "Your own access." and not w.tool.sent()
    assert c.get(SIGN).json() == {"state": "ended", "message": F.ENDED}
    assert next(iter(w.files.own.values())).header == ""
    assert c.post(SIGN, json={}).json()["state"] == "code"
    w.later = 100_000
    assert c.get(SIGN).status_code == 401 and not w.files.own


def test_the_tool_says_it_has_ended(w):
    c = w.signed_in()
    w.tool.refuse = (403, {"status": "error", "error": "aws-sign-in", "message": "Your AWS sign-in has ended."})
    assert c.post(f"{CALL}/download", json={}).status_code == 403
    w.tool.refuse = None
    assert c.get(PAGE).json()["sign_in"]["problem"] == F.ENDED
    assert len(w.tool.sent()) == 1


def test_a_bucket_it_may_not_open_says_so_and_the_sign_in_stays(w):
    c = w.signed_in()
    w.tool.refuse = (403, {"status": "error", "message": f"Your AWS sign-in may not look here. {SECRET} {KEY_ID}"})
    doc = c.get(PAGE).json()
    assert doc["sign_in"]["state"] == "needed" and doc["sign_in"]["problem"].startswith("Your AWS sign-in may not look here.")
    assert SECRET not in json.dumps(doc) and KEY_ID not in json.dumps(doc)
    w.tool.refuse = None
    assert c.get(PAGE).json()["sign_in"]["state"] == "signed-in"


def test_only_a_role_aws_named_in_the_connected_account(w):
    w.aws.roles = ["Look", "Work"]
    c = w.person("ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json() == {"state": "role", "roles": ["Look", "Work"]}
    assert c.get(PAGE).json()["sign_in"]["state"] == "needed"
    for odd in ("tidewater-buckets", "", None, ["Work"]):
        assert c.post(f"{SIGN}/role", json={"role": odd}).status_code == 409
    assert not [a for a in w.aws.asked if a[0] == "/federation/credentials"]
    assert c.post(f"{SIGN}/role", json={"role": "Work"}).json() == {"state": "in"}
    assert w.aws.asked[-1][1] == f"account_id={ACCOUNT}&role_name=Work"


@pytest.mark.parametrize("roles, allowed, words", [([], "yes", F.NO_ACCESS), (["Work"], "access_denied", F.DENIED), (["Work"], "expired_token", F.EXPIRED)])
def test_a_refused_sign_in_is_said_in_words(w, roles, allowed, words):
    w.aws.roles, w.aws.allowed = roles, allowed
    c = w.person("ana")
    c.post(SIGN, json={})
    assert c.get(SIGN).json() == {"state": "refused", "message": words}
    assert c.get(PAGE).json()["sign_in"]["problem"] == words and not w.tool.sent()


def test_signed_out_while_aws_was_asked_keeps_nothing(w):
    c = w.person("ana")
    c.post(SIGN, json={})
    real = w.aws.__call__

    class Slow:
        def __call__(self, method, url, headers, body):
            if "/federation/" in url:
                w.app.state.sessions.end("ana")
            return real(method, url, headers, body)
    own = next(iter(w.files.own.values()))
    own.signin.http = Slow()
    c.get(SIGN)
    assert not w.files.own and own.header == "" and own.signin is None


def test_nothing_of_it_is_written_logged_or_shown(w, tmp_path, caplog):
    caplog.set_level(logging.DEBUG)
    c = w.signed_in()
    answers = [c.get(SIGN).text, c.get(PAGE).text, c.post(f"{CALL}/download", json={}).text]
    w.tool.refuse = (409, {"status": "error", "message": f"odd {w.tool.sent()[0][2]} {TOKEN}"})
    answers.append(c.post(f"{CALL}/upload/start", json={}).text)
    kept = "".join(p.read_text(errors="replace") for p in tmp_path.rglob("*") if p.is_file())
    for value in (KEY_ID, SECRET, TOKEN, PORTAL, w.tool.sent()[0][2]):
        assert all(value not in t for t in (*answers, kept, caplog.text, repr(w.files.own)))


def test_without_an_address_the_page_says_so_and_nothing_starts(tmp_path):
    w = World(tmp_path, TIDEWATER_CONSOLE_INSTALL_AWS_START_URL="")
    c = w.person("ana")
    doc = c.get(PAGE).json()
    assert doc["kind"] == "files" and doc["sign_in"]["no_address"] is True and doc["sign_in"]["state"] == "needed"
    assert c.post(SIGN, json={}).status_code == 404 and not w.aws.asked


def test_not_over_plain_http_to_another_machine_and_not_without_an_account(tmp_path, w):
    (tmp_path / "far").mkdir()
    far = World(tmp_path / "far", base="http://192.0.2.7:4001")
    r = far.person("ana").post(SIGN, json={})
    assert r.status_code == 409 and "another machine" in r.json()["error"] and not far.aws.asked
    w.tool.account = "odd"
    r = w.person("ana").post(SIGN, json={})
    assert r.status_code == 409 and r.json()["error"] == F.NO_ACCOUNT and not w.aws.asked


def test_a_stranger_and_another_site_start_nothing(w):
    c = TestClient(w.app, base_url=BASE)
    assert c.get(SIGN).status_code == 401 and c.post(SIGN, json={}).status_code == 401
    ana = w.person("ana")
    assert ana.post(SIGN, json={}, headers={"Origin": "https://elsewhere.example"}).status_code == 403
    assert not w.aws.asked
