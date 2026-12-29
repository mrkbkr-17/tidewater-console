"""The signed person header at its edges, with a pretend tool on loopback.

The contract tests (tests/test_contract.py) show one signed call is right; the proxy-limits tests
(tests/test_proxy_limits.py) cover timeouts, big answers and bad status. What is left here: every route that calls a
tool signs for the person who asked and only them; the browser cannot put its own header, cookie or sign-in through
to a tool; a header is made fresh for every call, for each tool with that tool's own token; names and ids of any
letters, and the largest person a sign-in can hold, reach the tool whole; nobody signed out reaches a tool at all.
The pretend tool reads the header its own way (check_person, written from the contract text).

Offline: 127.0.0.1 only, made-up people and tokens.
"""

from __future__ import annotations

import base64
import copy
import hashlib
import hmac
import json
import time
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_contract import TOKEN, Stub, check_person, doc_manifest, write_token
from tidewater_console import session
from tidewater_console.app import create_app
from tidewater_console.plugins import hooks
from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import HEADER_SECONDS, PERSON_HEADER, Caller, sign_person
from tidewater_console.plugins.registry import Registry
from tidewater_console.settings import load

SAM = {"id": "sam", "name": "Sam Rivera", "roles": ["tidewater_admin", "data_owner"]}
PAT = {"id": "pat", "name": "Pat Lane", "roles": ["tidewater_admin"]}
PLAN = {"action": "make", "bucket": "made-up-bucket"}


def manifest(pid: str) -> dict[str, Any]:
    m = doc_manifest(pid)
    m["tabs"].append({"key": "talk", "label": "Talk", "who": ["everyone"],
                      "page": {"kind": "chat", "source": "/v1/pages/talk"}})
    return m


def answers(stub: Stub) -> None:
    """A good answer at every address a route calls, so each call is a plain signed call."""
    s = stub.scripted
    s[("GET", "/v1/pages/buckets")] = (200, {"kind": "list", "title": "Buckets", "rows": []}, {})
    s[("GET", "/v1/forms/s3_bucket")] = (200, {"title": "New bucket", "fields": [
        {"key": "name", "label": "Name", "kind": "text"}]}, {})
    s[("POST", "/v1/plan")] = (200, {"status": "plan", "plan": PLAN}, {})
    s[("POST", "/v1/apply")] = (200, {"status": "done", "message": "Made."}, {})
    s[("POST", "/v1/pages/talk/send")] = (200, {"ok": True}, {})
    s[("GET", "/v1/needs")] = (200, {"items": []}, {})
    s[("POST", "/v1/needs/n1/answer")] = (200, {"status": "done", "message": "Done."}, {})
    s[("GET", "/v1/status")] = (200, {"tone": "ok", "line": "All well."}, {})
    s[("GET", "/v1/agents")] = (200, {"agents": []}, {})


class World:
    """The console's plug-in routes, unchanged, with the real HTTP caller; who is signed in is set per request."""

    def __init__(self, folder: Path, clock: Any = time.time) -> None:
        self.people: dict[str, dict[str, Any]] = {"sam": SAM, "pat": PAT}
        self.folder = folder
        folder.mkdir(parents=True, exist_ok=True)
        self.caller = Caller(timeout=2, clock=clock)
        self.registry = Registry(folder, self.caller.fetch_manifest)
        app = FastAPI()
        app.include_router(build_router(self.registry, self.caller,
                                        lambda r: copy.deepcopy(self.people.get(r.headers.get("x-test-person", "")))))
        self.client = TestClient(app)

    def register(self, stub: Stub, token_file: Path | None) -> None:
        reg = {"id": stub.pid, "base_url": stub.base, "manifest": "/v1/plugin.json"}
        if token_file is not None:
            reg["token_file"] = str(token_file)
        (self.folder / f"{stub.pid}.json").write_text(json.dumps(reg))

    def ask(self, method: str, path: str, who: str | None = "sam", headers: dict[str, str] | None = None,
            **kw: Any) -> Any:
        h = {"x-test-person": who} if who else {}
        return self.client.request(method, path, headers={**h, **(headers or {})}, **kw)


def stub_for(pid: str = "stub", token: str | None = TOKEN) -> Stub:
    s = Stub(pid=pid, token=token, manifest=manifest(pid))
    answers(s)
    return s


@pytest.fixture()
def world(tmp_path):
    stub = stub_for()
    w = World(tmp_path / "plugins.d")
    tok = write_token(tmp_path / "tokens" / "stub.token")
    w.register(stub, tok)
    hooks.register_before_apply(None)
    yield {"stub": stub, "w": w, "tok": tok, "tmp": tmp_path}
    hooks.register_before_apply(None)
    stub.close()


# Every console route that calls a tool for a person: (method, console path, body, the tool's method and path).
ROUTES = [
    ("GET", "/api/v1/plugins/stub/pages/buckets", None, "GET", "/v1/pages/buckets"),
    ("GET", "/api/v1/plugins/stub/forms/s3_bucket", None, "GET", "/v1/forms/s3_bucket"),
    ("POST", "/api/v1/plugins/stub/plan", {"request": "s3_bucket", "values": {"name": "x"}}, "POST", "/v1/plan"),
    ("POST", "/api/v1/plugins/stub/apply", {"plan": PLAN}, "POST", "/v1/apply"),
    ("POST", "/api/v1/plugins/stub/chat/talk", {"message": "hello"}, "POST", "/v1/pages/talk/send"),
    ("GET", "/api/v1/plugins/needs", None, "GET", "/v1/needs"),
    ("POST", "/api/v1/plugins/stub/needs/n1/answer", {"own_words": "yes please"}, "POST", "/v1/needs/n1/answer"),
    ("GET", "/api/v1/plugins/now", None, "GET", "/v1/status"),
    ("GET", "/api/v1/plugins/agents", None, "GET", "/v1/agents"),
    ("GET", "/api/v1/plugins/stub/settings", None, "GET", "/v1/settings"),
    ("PUT", "/api/v1/plugins/stub/settings", {"section": "naming", "values": {"name_template": "{owner}"}},
     "PUT", "/v1/settings"),
]
IDS = [r[1].replace("/api/v1/plugins/", "") + " " + r[0] for r in ROUTES]


def header_of(call: dict[str, Any]) -> str:
    return call["headers"][PERSON_HEADER]


@pytest.mark.parametrize("method,path,body,tool_method,tool_path", ROUTES, ids=IDS)
def test_every_route_signs_for_the_person_who_asked(world, method, path, body, tool_method, tool_path):
    r = world["w"].ask(method, path, json=body)
    assert r.status_code == 200, r.text
    calls = world["stub"].calls(tool_method, tool_path)
    assert len(calls) == 1
    who, why = check_person(header_of(calls[0]), TOKEN, "stub", time.time())
    assert why == ""
    assert (who["sub"], who["name"], who["roles"], who["aud"]) == ("sam", "Sam Rivera", ["tidewater_admin", "data_owner"],
                                                                   "stub")
    assert who["exp"] - who["iat"] == HEADER_SECONDS == 120


@pytest.mark.parametrize("method,path,body,tool_method,tool_path", ROUTES, ids=IDS)
def test_nobody_signed_in_reaches_no_tool(world, method, path, body, tool_method, tool_path):
    world["w"].registry.plugins(force=True)  # the manifest is read (an open address); nothing else may be
    before = len(world["stub"].seen)
    r = world["w"].ask(method, path, who=None, json=body)
    assert r.status_code == 401 and r.json()["error"] == "Sign in first."
    assert world["stub"].seen[before:] == []


FORGED = {
    PERSON_HEADER: sign_person(TOKEN, "mallory", "Mallory", ["tidewater_admin"], "stub"),
    "Cookie": "tw_console=v1.made-up.cookie; other=1",
    "Authorization": "Bearer made-up-bearer",
    "X-Forwarded-For": "203.0.113.9",
    "X-Forwarded-User": "mallory",
    "X-Real-IP": "203.0.113.9",
    "Origin": "http://elsewhere.example",
    "Referer": "http://elsewhere.example/page",
    "X-Tidewater-Person-2": "v1.a.b",
}


@pytest.mark.parametrize("method,path,body,tool_method,tool_path", ROUTES, ids=IDS)
def test_the_browser_cannot_put_its_own_headers_through_to_a_tool(world, method, path, body, tool_method, tool_path):
    # A browser (or a page someone made) sends a header signed for another person, its cookie, a bearer token and
    # forwarding headers: the tool sees only the console's own few headers, and the person is the signed-in one.
    r = world["w"].ask(method, path, json=body, headers=FORGED)
    assert r.status_code == 200, r.text
    call = world["stub"].calls(tool_method, tool_path)[-1]
    sent = {k.lower() for k in call["headers"]}
    assert sent <= {"host", "accept-encoding", "accept", "user-agent", "x-tidewater-person", "content-type",
                    "content-length", "connection", "x-tidewater-draws"}
    assert call["headers"].get("X-Tidewater-Draws", "files") == "files"  # the console's own word, on a page only
    assert header_of(call) != FORGED[PERSON_HEADER]
    assert check_person(header_of(call), TOKEN, "stub", time.time())[0]["sub"] == "sam"
    assert "mallory" not in json.dumps(call["headers"]) and "made-up-bearer" not in json.dumps(call["headers"])


def test_a_header_is_made_fresh_for_every_call_never_reused(world, tmp_path):
    # The console's clock moves on 10 minutes between two calls: the second header is new, so a tool whose clock
    # moves with it still takes it (a header kept from the first call would be eight minutes out of date).
    now = [time.time()]
    w = World(tmp_path / "fresh.d", clock=lambda: now[0])
    w.register(world["stub"], world["tok"])
    world["stub"].clock = lambda: now[0]
    assert w.ask("GET", "/api/v1/plugins/stub/settings").json()["answering"] is True
    first = header_of(world["stub"].calls("GET", "/v1/settings")[-1])
    now[0] += 600
    assert w.ask("GET", "/api/v1/plugins/stub/settings").json()["answering"] is True
    second = header_of(world["stub"].calls("GET", "/v1/settings")[-1])
    assert first != second
    a, b = (check_person(h, TOKEN, "stub", now[0])[0] for h in (first, second))
    assert a is None and b is not None  # the first is out of date by now; the second is good
    assert check_person(first, TOKEN, "stub", now[0] - 600)[0]["iat"] + 600 == b["iat"]


def test_a_header_lives_two_minutes_to_the_second():
    h = sign_person(TOKEN, "sam", "Sam", [], "stub", now=1_000_000.75)
    assert check_person(h, TOKEN, "stub", 1_000_000)[1] == ""
    assert check_person(h, TOKEN, "stub", 1_000_119.99)[1] == ""
    assert check_person(h, TOKEN, "stub", 1_000_120)[1] == "expired or too long-lived"


def test_two_people_one_after_the_other_each_signed_as_themselves(world):
    for who, want in (("sam", SAM), ("pat", PAT), ("sam", SAM)):
        world["w"].ask("GET", "/api/v1/plugins/stub/pages/buckets", who=who)
        got = check_person(header_of(world["stub"].calls("GET", "/v1/pages/buckets")[-1]), TOKEN, "stub",
                           time.time())[0]
        assert (got["sub"], got["name"], got["roles"]) == (want["id"], want["name"], want["roles"])


def test_needs_asks_for_the_person_in_the_header_and_nobody_else(world):
    # The query names the same person the header does; a browser's own ?user= is not passed on.
    world["w"].ask("GET", "/api/v1/plugins/needs?user=pat", who="sam")
    call = world["stub"].calls("GET", "/v1/needs")[-1]
    assert parse_qs(call["query"]) == {"user": ["sam"]}
    assert check_person(header_of(call), TOKEN, "stub", time.time())[0]["sub"] == "sam"


ODD_PEOPLE = [
    {"id": "zoë", "name": "Zoë Ōkubo-Ñúñez", "roles": ["tidewater_admin"]},
    {"id": "李", "name": "李小龍 🌊", "roles": ["tidewater_admin"]},
    {"id": "o'neil", "name": 'Pat "the reader" O\'Neil', "roles": ["tidewater_admin"]},
    {"id": "new\nline", "name": "Two\r\nlines\x00and a nul", "roles": ["tidewater_admin"]},
    {"id": "dots.in.id", "name": "v1.not.a.header", "roles": ["tidewater_admin"]},
    {"id": "x", "name": "", "roles": ["tidewater_admin"]},
    {"id": "long", "name": "N" * 2000, "roles": ["tidewater_admin"]},
    {"id": "surrogate", "name": "half " + chr(0xD800) + " a letter", "roles": ["tidewater_admin"]},
]


@pytest.mark.parametrize("person", ODD_PEOPLE, ids=[p["id"].encode("unicode_escape").decode() for p in ODD_PEOPLE])
def test_names_and_ids_of_any_letters_reach_the_tool_whole(world, person):
    world["w"].people["odd"] = person
    r = world["w"].ask("GET", "/api/v1/plugins/stub/pages/buckets", who="odd")
    assert r.status_code == 200, r.text
    h = header_of(world["stub"].calls("GET", "/v1/pages/buckets")[-1])
    assert h.isascii() and h.count(".") == 2 and not any(c in h for c in "\r\n\x00 =")
    got = check_person(h, TOKEN, "stub", time.time())[0]
    assert (got["sub"], got["name"], got["roles"]) == (person["id"], person["name"], person["roles"])


def test_the_largest_person_a_sign_in_holds_fits_a_tool_header(tmp_path):
    # A session cookie is at most 4 KB (session.MAX_COOKIE); the person it holds, signed for a tool with the
    # longest id, stays under 8 KB, the smallest header limit common web servers keep.
    key = b"k" * 40
    roles = [f"made-up-role-{i:03d}" for i in range(60)]
    name = "A" * 4096
    while len(session.make(key, "p" * 64, name, roles, 3600)) > session.MAX_COOKIE:
        name = name[:-16]
    person = session.read(key, session.make(key, "p" * 64, name, roles, 3600))
    assert person is not None
    h = sign_person(TOKEN, person["id"], person["name"], person["roles"], "t" * 64)
    assert len(f"{PERSON_HEADER}: {h}") < 8 * 1024


def test_many_tools_at_once_each_get_their_own_header(world, tmp_path):
    # Home asks every tool at once (a pool of 8): each call carries its own tool's id and is signed with its own
    # token, never another's, however the calls interleave.
    stubs, tokens = [], {}
    try:
        for i in range(10):
            pid = f"tool{i}"
            tokens[pid] = f"made-up-token-{i}-" + chr(ord("a") + i) * 40
            s = stub_for(pid, tokens[pid])
            stubs.append(s)
            world["w"].register(s, write_token(tmp_path / "tokens" / f"{pid}.token", tokens[pid]))
        for _ in range(3):
            assert world["w"].ask("GET", "/api/v1/plugins/needs").json()["not_answering"] == []
        for s in stubs:
            for call in s.calls("GET", "/v1/needs"):
                assert check_person(header_of(call), tokens[s.pid], s.pid, time.time())[1] == ""
                assert check_person(header_of(call), TOKEN, "stub", time.time())[1] == "bad signature"
            assert len(s.calls("GET", "/v1/needs")) == 3
    finally:
        for s in stubs:
            s.close()


def test_a_tool_without_a_token_gets_no_person_on_any_route(world, tmp_path):
    open_stub = stub_for("open", token=None)
    try:
        world["w"].register(open_stub, None)
        for method, path, body, _, _ in ROUTES:
            world["w"].ask(method, path.replace("/plugins/stub/", "/plugins/open/"), json=body)
        assert open_stub.seen and all(PERSON_HEADER not in c["headers"] for c in open_stub.seen)
    finally:
        open_stub.close()


def test_a_tool_refusing_the_header_never_sends_the_person_to_sign_in(world):
    # A tool that takes no header (its token differs) answers 401 on every route: the person reads the console's
    # plain words, never a 401 (the browser's "sign in again").
    world["stub"].token = "made-up-other-token-" + "z" * 40  # secret-check: made up
    world["stub"].scripted.clear()
    for method, path, body, _, _ in ROUTES:
        r = world["w"].ask(method, path, json=body)
        assert r.status_code != 401, path


# ------------------------------------------------------------ the whole console: a real sign-in cookie

def test_a_real_sign_in_reaches_the_tool_as_that_person(tmp_path):
    key = b"k" * 40
    stub = stub_for()
    try:
        folder = tmp_path / "plugins.d"
        folder.mkdir()
        tok = write_token(tmp_path / "tokens" / "stub.token")
        (folder / "stub.json").write_text(json.dumps({"id": "stub", "base_url": stub.base,
                                                       "manifest": "/v1/plugin.json", "token_file": str(tok)}))
        dist = tmp_path / "dist"
        dist.mkdir()
        (dist / "index.html").write_text("<!doctype html><title>console</title>")
        settings = load({"TIDEWATER_CONSOLE_WEB_DIR": str(dist), "TIDEWATER_CONSOLE_SAMPLE_TOOL": "off"})
        app = create_app(settings, key=key, caller=Caller(timeout=2), folder=folder)
        c = TestClient(app, base_url="http://127.0.0.1:21090")
        cookie = app.state.sessions.issue("zoë", "Zoë Ōkubo", ["reader", "tidewater_admin"], 600)
        c.cookies.set(session.COOKIE, cookie)
        r = c.get("/api/v1/plugins/stub/pages/buckets", headers={PERSON_HEADER: FORGED[PERSON_HEADER]})
        assert r.status_code == 200, r.text
        call = stub.calls("GET", "/v1/pages/buckets")[-1]
        got = check_person(header_of(call), TOKEN, "stub", time.time())[0]
        assert (got["sub"], got["name"], sorted(got["roles"])) == ("zoë", "Zoë Ōkubo", ["reader", "tidewater_admin"])
        assert "cookie" not in {k.lower() for k in call["headers"]} and cookie not in json.dumps(call["headers"])
        # Signed out (cookie gone): nothing more reaches the tool.
        c.cookies.clear()
        before = len(stub.seen)
        assert c.get("/api/v1/plugins/stub/pages/buckets").status_code == 401
        assert [x["path"] for x in stub.seen[before:]] in ([], ["/v1/plugin.json"])
    finally:
        stub.close()


# ------------------------------------------------------------ a tool's reader: the sample tool, as tools should read it

def _signed(payload: Any, token: str = TOKEN) -> str:
    body = base64.urlsafe_b64encode(payload if isinstance(payload, bytes) else json.dumps(payload).encode())
    body_s = body.rstrip(b"=").decode()
    sig = base64.urlsafe_b64encode(hmac.new(token.encode(), f"v1.{body_s}".encode(), hashlib.sha256).digest())
    return f"v1.{body_s}.{sig.rstrip(b'=').decode()}"


NOW = 1_000_000
GOOD = {"sub": "sam", "name": "Sam", "roles": ["reader"], "aud": "lamps", "iat": NOW, "exp": NOW + 120}
REFUSED = {
    "no person": {k: v for k, v in GOOD.items() if k != "sub"},
    "empty person": {**GOOD, "sub": ""},
    "person as a number": {**GOOD, "sub": 7},
    "no name": {k: v for k, v in GOOD.items() if k != "name"},
    "roles as one word": {**GOOD, "roles": "tidewater_admin"},
    "roles not words": {**GOOD, "roles": ["reader", None, 1]},
    "no roles": {k: v for k, v in GOOD.items() if k != "roles"},
    "no iat": {k: v for k, v in GOOD.items() if k != "iat"},
    "iat as text": {**GOOD, "iat": str(NOW)},
    "exp true": {**GOOD, "exp": True},
    "exp a float": {**GOOD, "exp": NOW + 120.5},
    "lives a year": {**GOOD, "exp": NOW + 365 * 86400},
    "stamped ahead": {**GOOD, "iat": NOW + 60, "exp": NOW + 180},
    "another tool": {**GOOD, "aud": "garden"},
    "a list": [GOOD],
}


def test_the_sample_reader_takes_a_good_header_and_a_few_seconds_of_clock_difference():
    from tidewater_console import sample
    assert sample.read_person(TOKEN, _signed(GOOD), "lamps", now=NOW) == {"id": "sam", "name": "Sam",
                                                                         "roles": ["reader"]}
    assert sample.read_person(TOKEN, _signed(GOOD), "lamps", now=NOW - 5) is not None  # the tool's clock behind
    assert sample.read_person(TOKEN, _signed(GOOD), "lamps", now=NOW - 6) is None
    assert sample.read_person(TOKEN, _signed(GOOD), "lamps", now=NOW + 119) is not None
    assert sample.read_person(TOKEN, _signed(GOOD), "lamps", now=NOW + 120) is None
    real = sign_person(TOKEN, "sam", "Sam", ["reader"], "lamps", now=NOW)
    assert sample.read_person(TOKEN, real, "lamps", now=NOW + 1)["id"] == "sam"


@pytest.mark.parametrize("why", list(REFUSED))
def test_the_sample_reader_refuses_a_signed_header_that_does_not_name_a_person_properly(why):
    # Signed with the right token, so only the payload is wrong: before, these read as a person called "None", roles
    # spelled one letter each, or a header good for a year.
    from tidewater_console import sample
    assert sample.read_person(TOKEN, _signed(REFUSED[why]), "lamps", now=NOW + 1) is None


@pytest.mark.parametrize("value", [
    "v1.abc.d" + chr(233) + "f", "v1." + chr(0x2603) + ".x", "v1.a.b.c", "v2.a.b", "v1..", "", "v1",
    "v1." + "A" * 20000 + ".x", "v1.!!!.x",
], ids=["accented", "snowman", "four parts", "v2", "empty parts", "blank", "one part", "huge", "not base64"])
def test_the_sample_reader_refuses_odd_headers_without_failing(value):
    from tidewater_console import sample
    assert sample.read_person(TOKEN, value, "lamps") is None


def test_signed_garbage_is_refused():
    from tidewater_console import sample
    for payload in (b"\xff\xfe", b"not json", b'{"sub": "a", "exp": NaN}', b"[1,2"):
        assert sample.read_person(TOKEN, _signed(payload), "lamps", now=NOW) is None


def test_the_sample_tool_answers_an_accented_header_with_its_refusal_not_a_500(tmp_path):
    # Anyone who reaches the console can reach the sample tool's own address; an accented header gave it a 500.
    from test_console import sample_console
    c = sample_console(tmp_path)
    for path in ("/sample-tool/v1/status", "/sample-tool/v1/settings", "/sample-tool/v1/pages/lamps"):
        r = c.get(path, headers={PERSON_HEADER: ("v1.abc.d" + chr(233) + "f").encode("latin-1")})
        assert r.status_code == 401 and r.json() == {"message": "Sign in through the console."}, (path, r.text)
