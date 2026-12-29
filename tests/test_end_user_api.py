"""The app of End user services and the server side: the API as end_user_api_v1.json describes it (end_user_api.py), what the console passes
on (end_user_app.py), and an update from a console without the split. Offline: made-up people, tools and AWS, and a small stand-in for the
app on this computer."""

from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

import pytest
from fastapi.testclient import TestClient

from fake_idp import IDP_ENTITY
from test_files_attacks import allowed_by, through_aws
from test_files_signin import KEY as CONSOLE_KEY
from test_self_service_files import HOME, hana, w  # noqa: F401 (the fixture)
from tidewater_console import end_user_api as A
from tidewater_console import end_user_app, end_user_counts, limits, own_page, session
from tidewater_console.app import create_app
from tidewater_console.plugins.client import HEADER_SECONDS, Caller, address_on
from tidewater_console.signed_note import sign

pytestmark = pytest.mark.end_user_services

CONTRACT = json.loads((Path(A.__file__).parent / "end_user_api_v1.json").read_text(encoding="utf-8"))
DOOR, KEY = "/end-user-services", "made-up-app-key-" * 3
SWITCH = "/api/v1/settings/end-user-services"


def note(now, key=KEY, word=A.APP_WORD, **other):
    return sign(key.encode(), word, {"sub": A.APP_ID, "aud": A.CONSOLE_ID, "iat": int(now), "exp": int(now) + HEADER_SECONDS, **other})


class App:
    """The stand-in: answers /app.json, and keeps what it was sent. ask(): one call of the API, as the app makes it."""

    def __init__(self, w):  # noqa: F811
        self.w, self.api, self.got, self.answer = w, [1], [], (200, {"Content-Type": "text/html"}, b"<p>their page</p>")
        self.on_request = None
        outer = self

        class Handler(BaseHTTPRequestHandler):
            def handle_any(self):
                body = self.rfile.read(int(self.headers.get("content-length") or 0))
                if self.path == "/app.json":
                    status, headers, raw = 200, {}, json.dumps({"id": A.APP_ID, "version": "0.1.0", "api": outer.api}).encode()
                else:
                    outer.got.append((self.command, self.path, {k.lower(): v for k, v in self.headers.items()}, body))
                    if outer.on_request is not None:
                        outer.on_request(self.headers.get(A.PASS_HEADER, ""))
                    status, headers, raw = outer.answer
                self.send_response(status)
                for k, v in {**headers, "Content-Length": str(len(raw))}.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(raw)
            do_GET = do_POST = do_PUT = handle_any

            def log_message(self, *_):
                pass
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.file = w.app.state.end_user_app.file
        key = self.file.parent / "app.key"
        key.write_text(KEY + "\n")
        key.chmod(0o600)
        self.file.write_text(json.dumps({"id": "end-user-services", "base_url": f"http://127.0.0.1:{self.server.server_port}", "token_file": str(key)}))

    def stop(self):
        self.server.shutdown()
        self.server.server_close()

    def ask(self, method, path, person="", **more):
        headers = {A.APP_HEADER: note(self.w.app.state.sessions.clock()), **({A.PASS_HEADER: person} if person else {}), **more.pop("headers", {})}
        return TestClient(self.w.app, base_url="https://console.test", follow_redirects=False).request(method, A.BASE + path, headers=headers, **more)


@pytest.fixture()
def app(w):  # noqa: F811
    made = App(w)
    yield made
    made.stop()


def pass_of(w, c):  # noqa: F811
    return w.app.state.end_user_passes.make(c.cookies[session.COOKIE])


def concrete(call):
    return call["path"].replace("{bucket}", "made-up")


def sent(call):
    if call["method"] == "GET":
        return {}
    if call["method"] == "PUT":
        return {"content": b"x"}
    return {"json": {"/kept/pin": {"pin": "bucket/a", "on": True}, "/kept/folder": {"bucket": "made-up", "prefix": "a/"}}.get(call["path"], {})}


def test_a_fast_script_keeps_only_its_newest_passes_and_nobody_elses_go(monkeypatch):
    monkeypatch.setattr(A, "MOST_PASSES", 3)
    passes = A.Passes()
    other = passes.make("hana")
    made = [passes.make("script") for _ in range(5)]
    assert [passes.sign_in(p) for p in made] == [None, None, "script", "script", "script"]
    assert passes.sign_in(other) == "hana" and len(passes.kept) == 4


# --- the file and the server say the same ---------------------------------------------------------------------------

def test_the_file_names_every_call_and_every_reason_the_server_has():
    calls = CONTRACT["calls"]
    assert CONTRACT["base"] == A.BASE and CONTRACT["version"] == end_user_app.SPEAKS
    assert {(c["method"], c["path"]) for c in calls} == set(A.CALLS) and len(calls) == len(A.CALLS)
    assert {c["path"] for c in calls if c["person"] == "nobody"} == A.NO_PERSON
    assert {c["path"] for c in calls if c.get("also_while_off")} == A.WHILE_OFF
    assert {k: v["status"] for k, v in CONTRACT["errors"]["reasons"].items()} == {k: v[0] for k, v in A.REASONS.items()}
    proof, passed = CONTRACT["proof"], CONTRACT["app"]["passed_on"]
    assert (proof["app"]["header"], proof["person"]["header"], proof["person"]["seconds"]) == (A.APP_HEADER, A.PASS_HEADER, A.PASS_SECONDS)
    assert tuple(passed["request_headers"]) == end_user_app.TO_APP and tuple(passed["answer_headers"]) == end_user_app.FROM_APP
    assert limits.PIECE_PATH.fullmatch(passed["upload_part"].split()[1])


def test_every_call_answers_with_the_fields_the_file_names(w, app):  # noqa: F811
    c = hana(w)
    allowed_by(w, "hana.sato")
    c.post("/api/v1/plugins/s3/aws-sign-in", json={}, headers=HOME)
    assert app.ask("GET", "/aws-sign-in", pass_of(w, c)).json()["state"] == "in"
    last = ("/aws-sign-in/end", "/sign-out")
    for call in sorted(CONTRACT["calls"], key=lambda one: last.index(one["path"]) if one["path"] in last else -1):
        if call["path"] in ("/aws-sign-in/role", "/aws-sign-in/keep") or (call["method"], call["path"]) == ("POST", "/aws-sign-in"):
            continue  # each needs a sign-in to AWS half-way: test_files_signin.py
        r = app.ask(call["method"], concrete(call), pass_of(w, c), **sent(call))
        assert r.status_code == 200, (call["path"], r.text)
        assert {k for k in call["answer"] if k != "..."} <= set(r.json()), call["path"]
        assert "set-cookie" not in r.headers
    assert c.get("/api/v1/me").status_code == 401  # signed out by the last call


# --- who asks -------------------------------------------------------------------------------------------------------

def test_without_the_apps_key_nothing_answers_whoever_is_signed_in(w, app):  # noqa: F811
    c, now = hana(w), w.app.state.sessions.clock()
    bad = ["", "x", note(now, "another-key-" * 4), note(now, word="v1"), note(now - 300), note(now + 300), note(now, exp=int(now) + 9999),
           note(now, sub="hana"), note(now, aud="s3"), note(now) + "x"]
    for call in CONTRACT["calls"]:
        for value in bad:
            r = c.request(call["method"], A.BASE + concrete(call), headers={**HOME, A.APP_HEADER: value, A.PASS_HEADER: pass_of(w, c)}, **sent(call))
            assert r.status_code == 401 and r.json()["reason"] == "app-key", call["path"]
    assert c.get("/api/v1/me").status_code == 200
    app.file.unlink()  # no app: no key is good
    assert app.ask("GET", "/sign-in-page").json()["reason"] == "app-key"


def test_only_the_pass_says_who_it_is(w, app):  # noqa: F811
    c, clock = hana(w), w.app.state.end_user_passes
    cookie = {"Cookie": f"{session.COOKIE}={c.cookies[session.COOKIE]}"}
    for call in CONTRACT["calls"]:
        if call["person"] == "pass":
            for person in ("", "hana", c.cookies[session.COOKIE]):
                r = app.ask(call["method"], concrete(call), person, headers=cookie, **sent(call))
                assert r.status_code == 401 and r.json()["reason"] == "sign-in", call["path"]
    ben = through_aws(w, "ben", "ben.ito", groups=("staff",))
    assert app.ask("GET", "/me", pass_of(w, ben), headers=cookie).json()["username"] == "ben.ito"
    good = pass_of(w, c)
    real, clock.clock = clock.clock, lambda: real() + A.PASS_SECONDS + 1
    assert app.ask("GET", "/me", good).json()["reason"] == "sign-in"
    clock.clock = real
    w.app.state.sessions.end("hana")
    assert app.ask("GET", "/me", good).json()["reason"] == "sign-in"


def test_what_is_switched_off_is_refused_for_everybody(w, app):  # noqa: F811
    people, shown = [hana(w), through_aws(w, "ana", "ana", groups=("console-admins",))], w.app.state.own_shown
    for closed, change in (({"download"}, {"download": False}), ({"download", "upload"}, {"upload": False})):
        shown.change("bucket", None, change, lambda p: True)
        for c in people:
            assert app.ask("GET", "/page", pass_of(w, c)).json()["plugins"][0]["switches"] == {"download": False, "upload": "upload" not in closed, "owners": True}
            for call in CONTRACT["calls"]:
                if call.get("switch") in closed:
                    r = app.ask(call["method"], concrete(call), pass_of(w, c), **sent(call))
                    assert r.status_code == 403 and r.json()["reason"] == "switched-off", call["path"]
    shown.change("bucket", False, {}, lambda p: True)
    for c in people:
        for call in CONTRACT["calls"]:
            if call.get("plugin") == "bucket":
                assert app.ask(call["method"], concrete(call), pass_of(w, c), **sent(call)).status_code == 403, call["path"]
    w.mine.wanted = False
    for call in CONTRACT["calls"]:
        r = app.ask(call["method"], concrete(call), pass_of(w, people[1]), **sent(call))
        assert (r.json().get("reason") == "turned-off") is not bool(call.get("also_while_off")), call["path"]


def test_no_other_address_of_the_console_is_reached(w, app):  # noqa: F811
    c = through_aws(w, "ana", "ana", groups=("console-admins",))
    for path in ("", "/", "/plugins", "/settings", "/me/", "/buckets/{bucket}/files", "/buckets/a/b/files", "/files/delete", "/kept/other", "/../../v1/me"):
        assert app.ask("GET", path, pass_of(w, c)).status_code in (401, 404), path
    assert app.ask("DELETE", "/me", pass_of(w, c)).json()["reason"] == "no-call"


# --- what is passed on ----------------------------------------------------------------------------------------------

def test_a_request_reaches_the_app_with_a_pass_and_no_cookie(w, app):  # noqa: F811
    c, seen = hana(w), []
    app.on_request = lambda person: seen.append(app.ask("GET", "/me", person).json())
    app.answer = (200, {"Content-Type": "text/html", "Set-Cookie": "tw_console=x", "X-Other": "1", "Location": "//evil.test"}, b"<p>their page</p>")
    r = c.get(DOOR + "/files/a%20b?prefix=x%2Fy", headers={A.PASS_HEADER: "made-up", A.APP_HEADER: "made-up", "X-Forwarded-For": "1.2.3.4"})
    assert r.status_code == 200 and "their page" in r.text and "script-src 'self'" in r.headers["content-security-policy"]
    assert not {"set-cookie", "x-other", "location"} & set(r.headers)
    (method, path, headers, _), = app.got
    assert (method, path) == ("GET", DOOR + "/files/a%20b?prefix=x%2Fy") and headers["x-tidewater-pass"] != "made-up"
    assert not {"cookie", "x-tidewater-app", "x-forwarded-for"} & set(headers) and session.COOKIE not in json.dumps(headers)
    assert seen == [{"name": "Hana", "username": "hana.sato", "state": "ok", "console": False}]
    nobody = TestClient(w.app, base_url="https://console.test", follow_redirects=False)
    nobody.get(DOOR)
    assert "x-tidewater-pass" not in app.got[-1][2]


@pytest.mark.parametrize("method", ["GET", "PUT"])
def test_an_address_never_leads_to_another_computer(w, app, method):  # noqa: F811
    asked = []

    class Other(BaseHTTPRequestHandler):
        def handle_any(self):
            asked.append(self.path)
            self.send_response(200)
            self.send_header("Content-Length", "0")
            self.end_headers()
        do_GET = do_PUT = handle_any

        def log_message(self, *_):
            pass
    other = ThreadingHTTPServer(("127.0.0.1", 0), Other)
    threading.Thread(target=other.serve_forever, daemon=True).start()
    host = f"127.0.0.1:{other.server_port}"

    def ask(raw):
        async def as_sent(scope, receive, send):  # the test client would tidy such an address, a server hands it on as it came
            await w.app({**scope, "raw_path": raw.encode()} if scope["type"] == "http" else scope, receive, send)
        c = TestClient(as_sent, base_url="https://console.test", follow_redirects=False)
        return c.request(method, unquote(raw), headers=HOME)
    try:
        for raw in (f"%2Fend-user-services%2F@{host}/x", f"%2fend-user-services/@{host}/x"):
            assert ask(raw).status_code == 400, raw
        assert app.got == []
        for raw in (f"{DOOR}/@{host}/x", f"{DOOR}//{host}/x", f"{DOOR}/%2F%2F{host}/x", f"{DOOR}/\\\\{host}/x", f"{DOOR}/http://{host}/x"):
            assert ask(raw).status_code == 200, raw
            assert app.got[-1][1] == raw
        assert asked == []
    finally:
        other.shutdown()
        other.server_close()


def test_an_address_is_made_from_its_parts():
    for path in ("@other.test/x", "%2F@127.0.0.9/x", "//other.test/x", "/@other.test/x", "/\\other.test/x", "http://other.test/x", ".other.test/x", ":1/x"):
        at = urlsplit(address_on("http://127.0.0.1:21101", path, "a=@b"))
        assert (at.hostname, at.port, at.username, at.query) == ("127.0.0.1", 21101, None, "a=@b"), path
    assert address_on("https://tools.test/s3/", "/v1/a%2Fb") == "https://tools.test/s3/v1/a%2Fb"


def test_a_change_from_another_site_never_reaches_the_app(w, app):  # noqa: F811
    c = hana(w)
    assert c.post(DOOR + "/x", json={}, headers={"Origin": "https://evil.test"}).status_code == 403 and app.got == []
    assert c.post(DOOR + "/x", json={"a": 1}, headers=HOME).status_code == 200 and json.loads(app.got[0][3]) == {"a": 1}


def test_a_piece_of_eight_megabytes_goes_through_and_is_counted_once(w, app, monkeypatch):  # noqa: F811
    monkeypatch.setattr(limits, "MAX_PIECES", 1)
    c, said, piece = hana(w), [], b"x" * limits.MAX_PIECE
    app.on_request = lambda person: said.append(app.ask("PUT", "/files/upload/part", person, content=piece))
    assert c.put(DOOR + "/files/upload/part", content=piece, headers=HOME).status_code == 200
    assert len(app.got[0][3]) == limits.MAX_PIECE and said[0].status_code == 403 and said[0].json()["why"] == "aws-sign-in"
    assert c.put(DOOR + "/other", content=piece, headers=HOME).status_code == 413


def test_signing_out_through_the_app_takes_the_cookies_away(w, app):  # noqa: F811
    c = hana(w)
    app.on_request = lambda person: app.ask("POST", "/sign-out", person, json={})
    r = c.post(DOOR + "/sign-out", json={}, headers=HOME)
    assert r.status_code == 200 and session.COOKIE not in c.cookies and c.cookies[session.SIGNED_OUT] == "1"


def test_the_older_pages_lead_to_the_app_and_a_stopped_one_gives_a_plain_page(w, app):  # noqa: F811
    c = hana(w)
    for old, new in (("", ""), ("/files/a?prefix=b/", "/files/a?prefix=b/")):
        assert c.get("/app/end-user-services" + old).headers["location"] == DOOR + new
    app.stop()
    r = c.get(DOOR, headers={"Accept": "text/html"})
    assert r.status_code == 502 and end_user_app.STOPPED in r.text and c.get("/api/v1/me").status_code == 200
    assert c.post(DOOR + "/x", json={}, headers=HOME).json()["error"].startswith(end_user_app.STOPPED)
    w.mine.wanted = False
    admin = through_aws(w, "ana", "ana", groups=("console-admins",))
    assert admin.get(DOOR).headers["location"] == "/app/end-user-services" == admin.get(DOOR + "/files/a").headers["location"]


# --- turning on, and an update --------------------------------------------------------------------------------------

def test_turn_on_waits_for_an_app_that_is_new_enough(w, app):  # noqa: F811
    admin, own = through_aws(w, "ana", "ana", groups=("console-admins",)), w.app.state.end_user_app
    w.mine.wanted = False

    def said():
        own.said = None
        return admin.get(SWITCH).json()["held_back"], admin.post(SWITCH, json={"on": True}, headers=HOME).json().get("error")
    assert not {*said()} & {*end_user_app.NOT_YET.values()}
    app.api = [2]
    assert said() == (end_user_app.NOT_YET["old"],) * 2
    app.file.unlink()
    assert said() == (end_user_app.NOT_YET["missing"],) * 2 and not w.mine.on()


def test_after_an_update_from_a_console_without_the_split_everything_is_still_there(w):  # noqa: F811
    """The files as the console before the split wrote them. No app is installed yet: the pages stay the console's own."""
    folder = w.app.state.end_user_services.path.parent
    pins = own_page.Kept(folder)._file("hana")
    files = {folder / "my-access.json": {"v": 1, "on": True, "tested": IDP_ENTITY, "at": 1798400000},
             folder / "own-page-settings.json": {"v": 1, "off": ["warehouse"], "added": {}, "switched_off": {"bucket": ["upload"]}, "help": "Sam", "message": "Hello"},
             pins: {"v": 1, "pins": ["bucket/a"], "folders": [{"bucket": "made-up", "prefix": "a/"}]},
             folder / end_user_counts.FILE: {"v": 1, "since": "2026-12-27", "days": {"2026-12-27": {"people": ["hana"], "downloads": 2, "uploads": 1, "bytes": 5}}}}
    pins.parent.mkdir(mode=0o700, exist_ok=True)
    for f, doc in files.items():
        f.write_text(json.dumps(doc))
        f.chmod(0o600)
    was = w.app
    w.app = create_app(was.state.settings, key=CONSOLE_KEY, folder=was.state.plugins.folder, caller=Caller(w.tool, timeout=1),
                       clock=was.state.sessions.clock)
    assert w.app.state.end_user_services.on() and w.app.state.end_user_app.state() == "missing"
    c = through_aws(w, "hana", "hana.sato", groups=("staff",))
    assert c.get(own_page.API).json() == {"pins": ["bucket/a"], "folders": [{"bucket": "made-up", "prefix": "a/"}]}
    page = c.get("/api/v1/me").json()["end_user_page"]
    assert (page["help"], page["message"], page["download"], page["upload"]) == ("Sam", "Hello", True, False)
    assert not w.app.state.own_shown.on("warehouse")
    assert any(d["downloads"] == 2 and d["people"] == 1 for d in w.app.state.end_user_counts.view()["days"])
    assert c.get(DOOR).headers["location"] == "/app/end-user-services"
    later = App(w)  # the app is installed: the same pins, through it
    try:
        assert later.ask("GET", "/kept", pass_of(w, c)).json()["pins"] == ["bucket/a"]
        assert c.get(DOOR).text == "<p>their page</p>"
    finally:
        later.stop()
