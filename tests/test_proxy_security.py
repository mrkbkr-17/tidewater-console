"""The path from the console to a tool, as someone who means harm would try it.

A crafted address in the browser, or a tool that is not what it says, must not: reach another host or another tool,
open a page its tab hides, pass odd paths or headers through, read the console's session, or answer for another tool.
Stand-in tools are the contract tests' plain-Python tool (tests/test_contract.py) on 127.0.0.1.

Offline: 127.0.0.1 only, made-up names and tokens.
"""

from __future__ import annotations

import json
import time
from typing import Any

import pytest

from test_contract import PEOPLE, TOKEN, Console, Stub, check_person, doc_manifest, write_token
from tidewater_console import session
from tidewater_console.plugins import hooks
from tidewater_console.plugins.api import NOT_PLUGGED_IN, page_visible, send_address
from tidewater_console.plugins.client import DRAWS_HEADER, PERSON_HEADER, Caller, PluginError, odd_part, page_path, plain_address, sign_person
from tidewater_console.plugins.registry import Plugin

OTHER_TOKEN = "made-up-" + "z" * 48
PAGE = {"kind": "summary", "title": "A page"}


def manifest(pid: str, tabs: list[dict[str, Any]]) -> dict[str, Any]:
    return {"contract": "v1", "id": pid, "name": pid.title(), "version": "1.0.0", "tabs": tabs}


def tab(key: str, source: str, who: list[str], kind: str = "summary") -> dict[str, Any]:
    return {"key": key, "label": key.title(), "who": who, "page": {"kind": kind, "source": source}}


class Anything(Stub):
    """A stand-in tool that answers every /v1/pages/ address with a page, so a test sees exactly what reached it."""

    def answer(self, method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any, dict[str, str]]:
        if (method, path) not in self.scripted and method == "GET" and path.startswith("/v1/pages/"):
            return 200, PAGE, {}
        return super().answer(method, path, headers, raw)

    def reached(self) -> list[str]:
        return [c["path"] for c in self.seen if c["path"] != "/v1/plugin.json"]


HARBOR_TABS = [("boats", "/v1/pages/boats", ["everyone"], "summary"), ("cafe", "/v1/pages/caf%C3%A9", ["data_owner"], "summary"),
               ("admin", "/v1/pages/%61dmin", ["data_owner"], "summary"), ("talk", "/v1/pages/talk?room=1", ["everyone"], "chat")]


def harbor_manifest() -> dict[str, Any]:
    return manifest("harbor", [tab(*t) for t in HARBOR_TABS])


@pytest.fixture(scope="module")
def both(tmp_path_factory):
    """Two tools with a token each: harbor (open and hidden tabs, a chat) and lights (the one to be left alone).
    Started once for the file (stopping a stand-in takes half a second); each test gets them clean (two, below)."""
    tmp = tmp_path_factory.mktemp("proxy-security")
    harbor = Anything("harbor", TOKEN, harbor_manifest())
    lights = Anything("lights", OTHER_TOKEN, manifest("lights", [tab("lamps", "/v1/pages/lamps", ["everyone"])]))
    console = Console(tmp / "plugins.d")
    console.register(harbor, write_token(tmp / "tokens" / "harbor.token"))
    console.register(lights, write_token(tmp / "tokens" / "lights.token", OTHER_TOKEN))
    yield {"harbor": harbor, "lights": lights, "console": console, "tmp": tmp}
    harbor.close()
    lights.close()


@pytest.fixture()
def two(both):
    hooks.register_before_apply(None)
    both["harbor"].manifest = harbor_manifest()
    for f in both["console"].folder.iterdir():
        if f.name not in ("harbor.json", "lights.json"):
            f.unlink()
    for name in ("harbor", "lights"):
        both[name].scripted.clear()
        assert both["console"].state(name).state == "ok"
    both["harbor"].seen.clear()
    both["lights"].seen.clear()
    return both


# ------------------------------------------------------------ a hidden tab stays hidden, however its address is written


@pytest.mark.parametrize("asked", ["harbor/pages/café", "harbor/pages/caf%C3%A9", "harbor/pages/%61dmin",
                                   "harbor/pages/admin", "harbor/pages/admin/row-1"])
def test_the_same_through_the_shared_read_of_many_pages(two, asked):
    r = two["console"].ask("GET", "/api/v1/plugins/pages", who="pat", params={"ask": asked})
    lines = [json.loads(x) for x in r.text.splitlines() if x]
    assert [x["status"] for x in lines] == [404] and two["harbor"].reached() == []


def test_those_the_tab_is_for_still_open_it(two):
    for asked, at_tool in (("caf%C3%A9", "/v1/pages/caf%C3%A9"), ("%61dmin", "/v1/pages/admin")):
        r = two["console"].ask("GET", f"/api/v1/plugins/harbor/pages/{asked}", who="sam")
        assert r.status_code == 200 and r.json() == PAGE
        assert two["harbor"].reached()[-1] == at_tool


def test_page_visible_compares_letters_not_escapes():
    """Found here: a tab whose address has an escape matched no address a browser asked for, so its page stayed open when the menu hid it."""
    p = Plugin("x", "x.json", "ok", manifest={"tabs": [
        {"key": "a", "source": "/v1/pages/caf%C3%A9"}, {"key": "b", "source": "/v1/pages/caf%c3%a9/open%20day?x=1"}]})
    now = frozenset({"b"})
    assert not page_visible(p, "café", now) and not page_visible(p, "café/row", now)
    assert page_visible(p, "café", frozenset({"a"})) and page_visible(p, "café/open day", now)
    assert page_visible(p, "cafe", now)  # another page: the tool's own to refuse


# ------------------------------------------------------------ a crafted address reaches no other host, tool or place

HOSTS = ["@evil.test/x", "x@evil:80", "%2F%2Fevil.test%2Fx", "http:%2F%2Fevil.test%2Fx", "evil.test:80",
         "%5Cevil.test", "..%2F..%2Fv1%2Fsettings", "%2E%2E/%2E%2E/v1/settings", "%2e/settings", "boats/..%5C..%5Cx",
         "boats%0d%0aHost:%20evil.test", "boats%00", "boats%7F", "boats%09x", "boats%23frag", "boats%3Fa=b",
         "..;/settings", "%252e%252e/settings", "boats/%2e%2e"]


@pytest.mark.parametrize("asked", HOSTS)
def test_a_crafted_page_address_stays_under_the_tools_own_pages(two, asked):
    """Whatever is typed after /pages/: refused, or passed to this tool as one escaped name under /v1/pages/. Never a
    way up ("..", "."), a backslash, a line end or NUL, a second address, another tool."""
    r = two["console"].ask("GET", f"/api/v1/plugins/harbor/pages/{asked}", who="sam")
    assert r.status_code in (200, 400, 404), r.text
    assert two["lights"].reached() == []
    for path in two["harbor"].reached():
        assert path.startswith("/v1/pages/") and plain_address(path), path
        parts = path[len("/v1/pages/"):].split("/")
        assert all(p and p not in (".", "..") for p in parts) and "\\" not in path
        assert not any(bad in path.lower() for bad in ("%00", "%0a", "%0d", "%09", "%7f", "%5c"))
    if r.status_code == 200:
        assert len(two["harbor"].reached()) == 1


@pytest.mark.parametrize("key", ["..", ".", "a/../b", "a/./b", "a\\b", "a\nb", "a\rb", "a\x00", "a\x7f", "\t", "", "/", "//"])
def test_page_path_refuses_what_is_never_passed_on(key):
    with pytest.raises(PluginError) as e:
        page_path(key)
    assert e.value.status == 400


def test_page_path_writes_every_other_sign_as_an_escape():
    assert page_path("a b/é?x=1#y/@h:1") == "/v1/pages/a%20b/%C3%A9%3Fx%3D1%23y/%40h%3A1"
    assert all(odd_part(p) for p in ("..", ".", "a\\b", "a\n", "\x00")) and not odd_part("row-1.json")


@pytest.mark.parametrize("path, ok", [
    ("/v1/status", True), ("/v1/pages/a/b?x=1&y=../z", False), ("/v1/pages/a?x=1&y=/./", True),
    ("/v1/needs/a%2Fb/answer", True), ("/v2/status", False), ("v1/status", False), ("//evil.test/v1/x", False),
    ("/v1/../etc", False), ("/v1/a/./b", False), ("/v1//a", False), ("/v1/a/", False), ("/v1/a\\b", False),
    ("/v1/a#b", False), ("/v1/a b", False), ("/v1/a\r\nX: y", False), ("/v1/é", False), ("/v1/a\x00", False),
    (None, False)])
def test_the_last_look_at_an_address_before_a_tool(path, ok):
    assert plain_address(path) is ok


def test_the_caller_sends_nothing_for_an_odd_address(two):
    reg = two["console"].registry.get("harbor").registration
    for path in ("/v1/pages/a/../../settings", "/v1/pages/./a", "/v1/pages//a", "/v1/pages/a\\b", "/v1/pages/a b",
                 "/v1/pages/a\r\nX-Odd: 1", "/v1/pages/é", "/etc/passwd", "http://evil.test/v1/x"):
        with pytest.raises(PluginError) as e:
            two["console"].caller.call(reg, "GET", path, PEOPLE["sam"])
        assert e.value.status == 400 and e.value.plain == "not a plug-in address"
    assert two["harbor"].reached() == []


@pytest.mark.parametrize("pid", ["harbor%2F..%2Flights", "..", "%2e%2e", "harbor%00",
                                 "HARBOR", "harbor.json", "harbor%20", "127.0.0.1:1"])
def test_a_crafted_tool_id_is_no_tool(two, pid):
    r = two["console"].ask("GET", f"/api/v1/plugins/{pid}/pages/boats", who="sam")
    assert r.status_code == 404
    assert two["harbor"].reached() == [] and two["lights"].reached() == []


@pytest.mark.parametrize("key", ["s3_bucket%2F..%2F..%2Fsettings", "..", "%2e%2e", "a%5Cb", "a%0Ab", "A", "a.b", "a%20b"])
def test_a_crafted_form_address_reaches_no_tool(two, key):
    r = two["console"].ask("GET", f"/api/v1/plugins/harbor/forms/{key}", who="sam")
    assert r.status_code == 404 and two["harbor"].reached() == []


@pytest.mark.parametrize("item", ["%2E%2E", "%2E", "a%0Ab", "a%00", "a%5Cb", "%7F"])
def test_an_answer_to_a_crafted_item_reaches_no_tool(two, item):
    """Found here: "." went to the tool as /v1/needs/./answer, which a tidy server reads as /v1/needs/answer."""
    r = two["console"].ask("POST", f"/api/v1/plugins/harbor/needs/{item}/answer", who="sam", json={"choice": "yes"})
    assert r.status_code == 410 and two["harbor"].reached() == []


def test_a_tool_cannot_hand_out_an_item_that_could_not_be_answered(two):
    two["harbor"].scripted[("GET", "/v1/needs")] = (200, {"items": [
        {"id": "..", "title": "Up", "own_words": True}, {"id": "a\nb", "title": "Line", "own_words": True},
        {"id": "fine", "title": "Fine", "own_words": True, "plugin": "lights", "plugin_name": "Lights"}]}, {})
    items = two["console"].ask("GET", "/api/v1/plugins/needs", who="sam").json()["items"]
    # ... and it cannot say an item is another tool's: the console names the tool that sent it.
    assert [(i["id"], i["plugin"], i["plugin_name"]) for i in items] == [("fine", "harbor", "Harbor")]


# ------------------------------------------------------------ a chat send goes to the tab's own send address

def test_a_chat_send_goes_before_the_sources_query(two):
    """Found here: with a query in the source, "/send" landed in the query and the message went to the page itself."""
    assert send_address("/v1/pages/talk?room=1") == "/v1/pages/talk/send?room=1"
    assert send_address("/v1/pages/talk") == "/v1/pages/talk/send"
    two["harbor"].scripted[("POST", "/v1/pages/talk/send")] = (200, {"ok": True}, {})
    r = two["console"].ask("POST", "/api/v1/plugins/harbor/chat/talk", who="kim", json={"message": "hello"})
    assert r.status_code == 200
    sent = two["harbor"].calls("POST", "/v1/pages/talk/send")
    assert len(sent) == 1 and sent[0]["query"] == "room=1" and json.loads(sent[0]["body"]) == {"message": "hello"}


@pytest.mark.parametrize("tab_key", ["boats", "lamps", "talk%2Fsend", "..", "talk%3Fx"])
def test_a_chat_send_to_what_is_not_a_chat_tab_of_this_tool_reaches_no_tool(two, tab_key):
    r = two["console"].ask("POST", f"/api/v1/plugins/harbor/chat/{tab_key}", who="sam", json={"message": "hello"})
    assert r.status_code == 404 and two["harbor"].reached() == [] and two["lights"].reached() == []


# ------------------------------------------------------------ a tool cannot send the console to another host

@pytest.mark.parametrize("status", [301, 302, 303, 307, 308])
def test_a_tools_redirect_is_never_followed_to_another_tool_or_host(two, status):
    there = two["lights"].base + "/v1/pages/lamps"
    two["harbor"].scripted[("GET", "/v1/pages/boats")] = (status, {"kind": "summary"}, {"Location": there})
    two["harbor"].scripted[("POST", "/v1/apply")] = (status, {"status": "done"}, {"Location": two["lights"].base + "/v1/apply"})
    r = two["console"].ask("GET", "/api/v1/plugins/harbor/pages/boats", who="sam")
    assert r.status_code == 502 and "location" not in r.headers
    r = two["console"].ask("POST", "/api/v1/plugins/harbor/apply", who="sam", json={"plan": {"n": 1}})
    assert r.status_code == 502 and two["lights"].reached() == []


@pytest.mark.parametrize("address", ["//evil.test/v1/plugin.json", "http://evil.test/v1/plugin.json", "/v1/../x",
                                     "/v1/pages/%2e%2e/x", "/v1/x\\y", "/v1/x#y", "/v1/x y", "/v1/x%0d%0aHost:%20e"])
def test_a_registration_or_manifest_address_that_is_not_under_v1_is_refused(tmp_path, address):
    stub = Anything("pier", TOKEN, manifest("pier", [tab("a", address, ["everyone"])]))
    try:
        console = Console(tmp_path / "plugins.d")
        console.register(stub, write_token(tmp_path / "pier.token"))
        assert console.state("pier").state == "refused"  # a tab with such a source
        console.register(stub, write_token(tmp_path / "pier.token"), manifest=address)
        assert console.state("pier").state == "refused" and stub.seen[1:] == []  # the manifest address itself
    finally:
        stub.close()


@pytest.mark.parametrize("base", ["http://user:pw@127.0.0.1:{port}", "http://127.0.0.1:{port}?x=", "http://127.0.0.1:{port}#x",
                                  "file:///etc/passwd", "ftp://127.0.0.1:{port}", "//127.0.0.1:{port}", "127.0.0.1:{port}",
                                  "http://127.0.0.1:{port} x", "http://127.0.0.1:{port}\n", "unix:/run/x.sock"])
def test_a_registration_names_a_plain_web_address_and_no_file(tmp_path, base):
    stub = Anything("pier", TOKEN, manifest("pier", []))
    try:
        console = Console(tmp_path / "plugins.d")
        stub.base = base.format(port=stub.port)
        console.register(stub, write_token(tmp_path / "pier.token"))
        assert console.state("pier").state == "refused" and stub.seen == []
    finally:
        stub.close()


def test_a_tool_on_another_machine_without_a_token_is_refused_unasked(tmp_path):
    console = Console(tmp_path / "plugins.d")
    (tmp_path / "plugins.d" / "far.json").write_text(json.dumps({"id": "far", "base_url": "http://tool.test:21101"}))
    p = console.state("far")
    assert p.state == "refused" and "token_file is needed" in p.reasons[0]


# ------------------------------------------------------------ headers: nothing odd either way

ODD = {"Cookie": "tw_console=v1.made.up", "Authorization": "Bearer made-up", PERSON_HEADER: "v1.forged.header",
       "X-Forwarded-For": "203.0.113.9", "X-Forwarded-Host": "evil.test", "Forwarded": "for=203.0.113.9", "X-Real-IP": "203.0.113.9",
       "X-Original-URL": "/v1/settings", "X-Rewrite-URL": "/v1/settings", "X-HTTP-Method-Override": "DELETE",
       "Origin": "http://evil.test", "Referer": "http://evil.test/x", "X-Tidewater-Roles": "tidewater_admin", "X-Odd": "1",
       "Proxy-Authorization": "Basic bWFkZS11cA==", "TE": "trailers", "Range": "bytes=0-1", "If-None-Match": "*",
       DRAWS_HEADER: "forged"}
SENT = {"host", "accept", "accept-encoding", "user-agent", "content-type", "content-length", PERSON_HEADER.lower(), DRAWS_HEADER.lower()}


@pytest.mark.parametrize("method, path, body", [
    ("GET", "/api/v1/plugins/harbor/pages/boats", None), ("POST", "/api/v1/plugins/harbor/plan", {"a": 1}),
    ("POST", "/api/v1/plugins/harbor/apply", {"plan": {"a": 1}}),
    ("POST", "/api/v1/plugins/harbor/chat/talk", {"message": "hi"})])
def test_only_the_consoles_own_headers_reach_a_tool(two, method, path, body):
    kw = {"json": body} if body is not None else {}
    two["console"].client.request(method, path, headers={"x-test-person": "kim", **ODD}, **kw)
    call = two["harbor"].seen[-1]
    assert call["path"] != "/v1/plugin.json" and call["method"] == method
    got = {k.lower(): v for k, v in call["headers"].items()}
    assert set(got) <= SENT, sorted(set(got) - SENT)
    assert got["host"] == f"127.0.0.1:{two['harbor'].port}" and got["user-agent"] == "tidewater-console"
    who, why = check_person(got[PERSON_HEADER.lower()], TOKEN, "harbor", time.time())
    assert who is not None and who["sub"] == "kim" and who["roles"] == ["tidewater_admin"], why
    assert got.get(DRAWS_HEADER.lower()) == ("files" if "/pages/" in path else None)  # the console's own word, never the browser's


def test_a_tools_own_headers_never_reach_the_browser(two):
    two["harbor"].scripted[("GET", "/v1/pages/boats")] = (200, PAGE, {
        "Set-Cookie": "tw_console=v1.planted.cookie; Path=/", "Location": "http://evil.test/", "X-Odd": "1",
        "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Credentials": "true", "Refresh": "0; url=http://evil.test/",
        "Content-Type": "text/html", "Content-Disposition": "attachment; filename=x.html", "Clear-Site-Data": "\"cookies\"",
        "WWW-Authenticate": "Basic realm=x", "Link": "<http://evil.test/x.js>; rel=preload"})
    r = two["console"].ask("GET", "/api/v1/plugins/harbor/pages/boats", who="kim")
    assert r.status_code == 200 and r.json() == PAGE
    assert set(k.lower() for k in r.headers) <= {"content-type", "content-length"}
    assert r.headers["content-type"] == "application/json"
    refused = two["harbor"].scripted[("GET", "/v1/pages/boats")] = (403, {"message": "No."}, {
        "Set-Cookie": "a=b", "WWW-Authenticate": "Basic realm=x", "Location": "http://evil.test/"})
    r = two["console"].ask("GET", "/api/v1/plugins/harbor/pages/boats", who="kim")
    assert refused and r.status_code == 403 and set(k.lower() for k in r.headers) <= {"content-type", "content-length"}


def test_a_tools_html_is_never_passed_on_as_a_page(two):
    two["harbor"].scripted[("GET", "/v1/pages/boats")] = (200, b"<script>alert(1)</script>", {"Content-Type": "text/html"})
    r = two["console"].ask("GET", "/api/v1/plugins/harbor/pages/boats", who="kim")
    assert r.status_code == 502 and "script" not in r.text and r.headers["content-type"] == "application/json"


# ------------------------------------------------------------ the console's session stays the console's

def test_a_signed_person_header_is_no_sign_in_even_with_the_session_key():
    """The header and the session cookie are signed the same way. A header is still no cookie: it says which tool it is for, which no
    cookie does, and the console takes only cookies it handed out itself. So not even a tool given the session key as its token could
    mint a sign-in."""
    key = ("made-up-" + "k" * 48).encode()
    sessions = session.Sessions(key, time.time)
    real = sessions.issue("sam", "Sam Rivera", ["tidewater_admin"], 600)
    assert sessions.check(real)["id"] == "sam"
    header = sign_person(key.decode(), "sam", "Sam Rivera", ["tidewater_admin"], "harbor")
    assert session.read(key, header) is None and sessions.check(header) is None
    made = session.make(key, "sam", "Sam Rivera", ["tidewater_admin"], 600)  # shaped like a cookie, by somebody with the key ...
    assert session.read(key, made) is not None and sessions.check(made) is None  # ... and only those the console issued count


def test_no_call_carries_the_session_or_the_token(two):
    cookie = "tw_console=v1.made-up-session.sig"
    for method, path, body in (("GET", "/api/v1/plugins/harbor/pages/boats?cookie=x", None),
                               ("POST", "/api/v1/plugins/harbor/plan", {"a": 1})):
        kw = {"json": body} if body is not None else {}
        two["console"].client.request(method, path, headers={"x-test-person": "sam", "Cookie": cookie}, **kw)
    for call in two["harbor"].seen:
        whole = json.dumps(call["headers"]) + call["path"] + call["query"] + call["body"].decode()
        assert "made-up-session" not in whole and TOKEN not in whole and OTHER_TOKEN not in whole


# ------------------------------------------------------------ a tool answers for itself only

def test_a_header_made_for_one_tool_is_refused_by_another(two):
    two["console"].ask("GET", "/api/v1/plugins/harbor/pages/boats", who="sam")
    two["console"].ask("GET", "/api/v1/plugins/lights/pages/lamps", who="sam")
    for_harbor = two["harbor"].seen[-1]["headers"][PERSON_HEADER]
    for_lights = two["lights"].seen[-1]["headers"][PERSON_HEADER]
    assert check_person(for_harbor, TOKEN, "harbor", time.time())[0]["aud"] == "harbor"
    assert check_person(for_lights, OTHER_TOKEN, "lights", time.time())[0]["aud"] == "lights"
    # A tool that kept the header it was sent cannot use it at the other tool: other token, other name.
    assert check_person(for_harbor, OTHER_TOKEN, "lights", time.time())[1] == "bad signature"
    assert check_person(for_harbor, TOKEN, "lights", time.time())[1] == "meant for another tool"  # even sharing a token


def test_a_tool_that_says_it_is_another_tool_is_refused(two):
    two["harbor"].manifest = manifest("lights", [tab("lamps", "/v1/pages/lamps", ["everyone"])])
    p = two["console"].state("harbor")
    assert p.state == "refused" and "is not the registered id" in p.reasons[0]
    assert two["console"].state("lights").state == "ok"
    r = two["console"].ask("GET", "/api/v1/plugins/harbor/pages/lamps", who="sam")
    assert r.status_code == 404 and r.json() == {"error": NOT_PLUGGED_IN}
    r = two["console"].ask("GET", "/api/v1/plugins/lights/pages/lamps", who="sam")
    assert r.status_code == 200 and two["lights"].reached() == ["/v1/pages/lamps"]


def test_a_registration_file_cannot_take_another_tools_id(two):
    folder = two["console"].folder
    (folder / "lights-2.json").write_text(json.dumps({"id": "lights", "base_url": two["harbor"].base}))
    states = {p.id: p.state for p in two["console"].registry.plugins(force=True)}
    assert states == {"harbor": "ok", "lights": "ok", "lights-2": "refused"}
    two["console"].ask("GET", "/api/v1/plugins/lights/pages/lamps", who="sam")
    assert two["lights"].reached() == ["/v1/pages/lamps"] and two["harbor"].reached() == []


def test_each_tools_rows_carry_the_id_of_the_tool_that_sent_them(two):
    """Now lines, agent rows and the shared read of pages are keyed by the registered tool, never by what it says."""
    r = two["console"].ask("GET", "/api/v1/plugins/pages", who="sam",
                           params={"ask": ["harbor/pages/boats", "lights/pages/lamps"]})
    two["harbor"].scripted[("GET", "/v1/pages/boats")] = (200, {**PAGE, "plugin": "lights"}, {})
    lines = sorted((json.loads(x) for x in r.text.splitlines() if x), key=lambda x: x["n"])
    assert [x["status"] for x in lines] == [200, 200]
    assert two["harbor"].reached() == ["/v1/pages/boats"] and two["lights"].reached() == ["/v1/pages/lamps"]


def test_the_caller_asks_only_the_registered_address(two):
    """base_url comes from the registration file alone: nothing in a manifest, a page or a request moves it."""
    asked: list[str] = []

    def transport(method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float) -> tuple[int, bytes]:
        asked.append(url)
        return 200, b"{}"

    caller = Caller(transport=transport)
    reg = {"id": "pier", "base_url": "http://127.0.0.1:21101", "manifest": "/v1/plugin.json", "token_file": None}
    caller.call(reg, "GET", page_path("@evil.test/x"), None, query={"next": "http://evil.test/", "base_url": "http://evil.test"})
    caller.call(reg, "GET", page_path("http://evil.test/x"), None)
    assert all(u.startswith("http://127.0.0.1:21101/v1/pages/") for u in asked) and len(asked) == 2
    assert asked[0] == "http://127.0.0.1:21101/v1/pages/%40evil.test/x?next=http%3A%2F%2Fevil.test%2F&base_url=http%3A%2F%2Fevil.test"
    assert asked[1] == "http://127.0.0.1:21101/v1/pages/http%3A/evil.test/x"
