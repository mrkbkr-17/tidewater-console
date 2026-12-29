"""Error pages and plain failure messages.

Two halves:
- The console's own refusals: an address it does not have, a method an address does not take, a request it cannot
  read, a file of an older web build. Each is {"error": plain words} (the web app reads that; FastAPI's own
  {"detail": ...} read "Something went wrong."), and a browser that opens such an address gets a page, not JSON.
- A made-up plug-in (Gauge, on 127.0.0.1) that goes wrong in every way a tool can: down, hanging, hanging up,
  not HTTP, cut short, an empty answer, HTML, JSON the console cannot read, a proxy's error page, a traceback. Every
  route that calls a tool answers in the same shape: a plain sentence naming the tool, never a traceback, an
  address or a Python name, with the technical part (if any) under "details".

Offline: 127.0.0.1 only, made-up names and tokens.
"""

from __future__ import annotations

import json
import socket
import threading
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_console import sample_console
from test_contract import Console, doc_manifest, write_token
from tidewater_console import errors
from tidewater_console.plugins import hooks
from tidewater_console.plugins.client import ON_ITS_SIDE, TOO_SLOW

# ------------------------------------------------------------ the console's own refusals

ADDRESSES = ["/api/v1/nope", "/api/v1/plugins/x/y/z/q", "/api/nope", "/v1/nope", "/signin/nope", "/nope",
             "/sample-tool/nope/x", "/healthz/x", "/api/v1/me/x"]


@pytest.fixture()
def console(tmp_path):
    return sample_console(tmp_path)


def plain(doc: Any) -> str:
    """The plain words of a console answer, checked for shape: {"error": text} with an optional text "details" and "next",
    and the mark "about": "tool" on a failure answer about a tool."""
    assert isinstance(doc, dict) and set(doc) <= {"error", "details", "fields", "next", "about"}, doc
    assert doc.get("about", "tool") == "tool", doc
    assert isinstance(doc["error"], str) and doc["error"].strip(), doc
    assert "detail" not in doc
    return doc["error"]


@pytest.mark.parametrize("path", ADDRESSES)
def test_an_address_the_console_does_not_have_is_plain_words(console, path):
    r = console.get(path, headers={"Accept": "application/json"})
    assert r.status_code == 404
    assert plain(r.json()) == "The console has no such address."
    assert r.json()["details"] == "HTTP 404"


@pytest.mark.parametrize("method,path", [("POST", "/api/v1/me"), ("DELETE", "/api/v1/plugins"), ("PUT", "/healthz"),
                                         ("PATCH", "/api/v1/catalog"), ("GET", "/api/v1/plugins/x/plan"),
                                         ("DELETE", "/api/v1/settings/tags"), ("POST", "/signin/start")])
def test_a_method_an_address_does_not_take_is_plain_words_and_keeps_allow(console, method, path):
    r = console.request(method, path)
    assert r.status_code == 405
    assert plain(r.json()) == "That address does not take this kind of request."
    assert r.headers.get("allow"), "which methods it takes stays on the answer"


def test_a_browser_that_opens_a_wrong_address_gets_a_page_with_a_way_home(console):
    r = console.get("/nope", headers={"Accept": "text/html,application/xhtml+xml,*/*;q=0.8"})
    assert r.status_code == 404 and r.headers["content-type"].startswith("text/html")
    assert "<title>Not here</title>" in r.text and "The console has no such address." in r.text
    assert 'href="/app/"' in r.text and "detail" not in r.text


def test_a_wrong_method_in_a_browser_reads_plainly_too(console):
    r = console.get("/signin/sign-out", headers={"Accept": "text/html"})
    assert r.status_code == 405 and "The console could not do that" in r.text


@pytest.mark.parametrize("path", ["/api/v1/nope", "/v1/nope", "/sample-tool/x/nope", "/app/assets/gone.js"])
def test_machine_addresses_stay_json_even_when_a_browser_asks_for_html(console, path):
    r = console.get(path, headers={"Accept": "text/html"})
    assert r.status_code == 404 and r.headers["content-type"] == "application/json"
    plain(r.json())


def test_a_post_to_a_wrong_address_is_json_whatever_it_accepts(console):
    r = console.post("/nope", headers={"Accept": "text/html"})
    assert r.status_code == 404 and r.headers["content-type"] == "application/json"


def test_the_words_never_echo_what_was_typed(console):
    odd = "/api/v1/<script>alert(1)</script>"
    for accept in ("text/html", "application/json"):
        r = console.get(odd, headers={"Accept": accept})
        assert "<script>" not in r.text and "alert" not in r.text


def test_a_request_the_console_cannot_read_is_a_422_in_plain_words_without_what_was_sent():
    """No route of the console types its own query values today; a route that does (a test-only one here) must not
    answer FastAPI's list of what failed, which quotes the input."""
    app = FastAPI()
    errors.install(app)

    @app.get("/api/v1/count")
    def count(n: int) -> Any:
        return {"n": n}

    c = TestClient(app)
    r = c.get("/api/v1/count?n=secret-word")
    assert r.status_code == 422 and plain(r.json()) == "The console could not use what was sent."
    assert "secret-word" not in r.text
    assert c.get("/api/v1/count?n=3").json() == {"n": 3}
    page = c.get("/count", headers={"Accept": "text/html"})
    assert page.status_code == 404 and "Not here" in page.text


def test_any_other_refusal_code_has_words():
    assert errors.words(418) == errors.OTHER and errors.words(413).startswith("That is too much")
    app = FastAPI()
    errors.install(app)
    from starlette.exceptions import HTTPException

    @app.get("/api/v1/teapot")
    def teapot() -> Any:
        raise HTTPException(418, "internal words")

    @app.get("/api/v1/odd")
    def odd() -> Any:
        raise HTTPException(405)  # a 405 with no Allow of its own

    c = TestClient(app)
    r = c.get("/api/v1/teapot")
    assert r.status_code == 418 and plain(r.json()) == errors.OTHER and "internal words" not in r.text
    r = c.get("/api/v1/odd")
    assert r.status_code == 405 and "allow" not in r.headers


# ------------------------------------------------------------ the web app's files

def test_a_file_of_an_older_build_is_a_404_never_the_app_page(console):
    assert console.get("/app/assets/app.js").text == "console.log(1)"
    gone = console.get("/app/assets/index-old.js")
    assert gone.status_code == 404 and "Reload the page" in plain(gone.json())
    assert console.get("/app/assets/").status_code == 404
    assert console.get("/app/assets/../../etc/passwd").status_code in (200, 404)  # never a file outside dist
    assert "root:" not in console.get("/app/assets/../../etc/passwd").text
    # Pages of the app itself still get the app (it draws its own Not here).
    for path in ("/app/", "/app/p/x/y", "/app/no/such/page", "/app/assetsx"):
        r = console.get(path)
        assert r.status_code == 200 and "<title>console</title>" in r.text, path


# ------------------------------------------------------------ a made-up tool that goes wrong in every way

TRACE = (b"Traceback (most recent call last):\n  File \"/srv/gauge/app.py\", line 12, in read\n"
         b"psycopg.OperationalError: connection to 192.0.2.5 refused")
HTML = b"<html><body><h1>502 Bad Gateway</h1><p>upstream connect error or disconnect/reset</p></body></html>"


def http(status: int, body: bytes, kind: str = "application/json", length: int | None = None) -> bytes:
    reason = {200: "OK", 403: "Forbidden", 404: "Not Found", 409: "Conflict", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable",
              504: "Gateway Timeout"}[status]
    n = len(body) if length is None else length
    return (f"HTTP/1.1 {status} {reason}\r\nContent-Type: {kind}\r\nContent-Length: {n}\r\nConnection: close\r\n\r\n"
            .encode() + body)


# What the tool does with every call but its manifest: bytes to send, or a word for a behaviour.
WAYS: dict[str, Any] = {
    "down": "down",                    # nothing listens on its port any more
    "hangs": "hang",                   # takes the call and never answers
    "hangs up": "close",               # takes the call and closes the connection
    "not a web service": b"SSH-2.0-OpenSSH_9.6\r\n",
    "cut short": http(200, b'{"kind": "list", "ro', length=400),
    "empty": http(200, b""),
    "html page": http(200, b"<html><body>Sign in to the proxy</html>", "text/html"),
    "broken json": http(200, b'{"kind": "list", "rows": ['),
    "a list": http(200, b"[1, 2, 3]"),
    "a word": http(200, b'"ok"'),
    "a number": http(200, b"42"),
    "proxy 502": http(502, HTML, "text/html"),
    "proxy 503": http(503, b"Service Unavailable", "text/plain"),
    "proxy 504": http(504, b"<html>Gateway Timeout</html>", "text/html"),
    "traceback 500": http(500, TRACE, "text/plain"),
    "json 500": http(500, json.dumps({"message": TRACE.decode()}).encode()),
}


def gauge_manifest() -> dict[str, Any]:
    m = doc_manifest("gauge")
    m["name"] = "Gauge"
    m["section"] = {"label": "Gauge"}
    m["tabs"].append({"key": "chat", "label": "Chat", "who": ["everyone"],
                      "page": {"kind": "chat", "source": "/v1/pages/chat"}})
    return m


class Gauge:
    """A made-up tool on 127.0.0.1: its manifest always, everything else as WAYS[self.way] says."""

    def __init__(self) -> None:
        self.way = "fine"
        self.stop = threading.Event()
        self.sock = socket.socket()
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(16)
        self.port = self.sock.getsockname()[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.pid = "gauge"
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self) -> None:
        while not self.stop.is_set():
            try:
                conn, _ = self.sock.accept()
            except OSError:
                return
            threading.Thread(target=self._one, args=(conn,), daemon=True).start()

    def _one(self, conn: socket.socket) -> None:
        with conn:
            data = b""
            try:
                while b"\r\n\r\n" not in data:
                    got = conn.recv(65536)
                    if not got:
                        return
                    data += got
                path = data.split(b" ", 2)[1].decode()
                if path == "/v1/plugin.json":
                    conn.sendall(http(200, json.dumps(gauge_manifest()).encode()))
                    return
                way = WAYS.get(self.way)  # "fine": a read before go() (a Now or agents look) is hung up on
                if way is None:
                    return
                if way == "hang":
                    self.stop.wait(10)
                elif way in ("close", "down"):  # down: a request already let in as the tool went down
                    return
                else:
                    conn.sendall(way)
            except OSError:
                pass

    def go_down(self) -> None:
        self.sock.close()

    def close(self) -> None:
        self.stop.set()
        try:
            self.sock.close()
        except OSError:
            pass


@pytest.fixture()
def gauge(tmp_path, monkeypatch):
    monkeypatch.setenv("TIDEWATER_CONSOLE_CHAT_TIMEOUT", "5")  # the shortest a chat send may wait
    tool = Gauge()
    c = Console(tmp_path / "plugins.d")
    c.caller.timeout = 0.5
    c.register(tool, write_token(tmp_path / "tokens" / "gauge.token"))
    hooks.register_before_apply(None)
    assert c.state("gauge").state == "ok"
    yield tool, c
    tool.close()


def go(tool: Gauge, c: Console, way: str) -> None:
    c.state("gauge")  # the manifest read while it still answers
    tool.way = way
    if WAYS[way] == "down":
        tool.go_down()


# Every route that calls a tool for one person's request, and what the browser sends it.
CALLS = [
    ("GET", "/api/v1/plugins/gauge/pages/buckets", None),
    ("GET", "/api/v1/plugins/gauge/forms/s3_bucket", None),
    ("POST", "/api/v1/plugins/gauge/plan", {"action": "new", "name": "made-up"}),
    ("POST", "/api/v1/plugins/gauge/apply", {"plan": {"action": "new", "name": "made-up"}}),
    ("POST", "/api/v1/plugins/gauge/chat/chat", {"message": "How full is the made-up tank?"}),
    ("PUT", "/api/v1/plugins/gauge/settings", {"section": "naming", "values": {"name_template": "{owner}"}}),
    ("POST", "/api/v1/plugins/gauge/needs/n1/answer", {"choice": "yes"}),
]
NEVER = ("Traceback", "File \"", "127.0.0.1", "192.0.2.5", "Errno", "Error", "Exception", "psycopg", "<html", "None",
         "upstream", "SSH-")


def plain_failure(r: Any, way: str, what: str) -> str:
    assert r.status_code in (502, 504) or (r.status_code == 410 and "needs" in what), (way, what, r.status_code, r.text)
    words = plain(r.json())
    assert words.startswith("Gauge"), (way, what, words)
    assert not any(n in words for n in NEVER), (way, what, words)
    assert len(words) <= 200, (way, what, words)
    assert len(r.json().get("details") or "") <= 520
    assert not any(n in r.json().get("next", "") for n in NEVER)
    return words


@pytest.mark.parametrize("way", list(WAYS))
def test_every_call_to_a_tool_that_goes_wrong_is_one_plain_sentence(gauge, way, monkeypatch):
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "1")  # the same short wait on every route here
    tool, c = gauge
    go(tool, c, way)
    for method, path, body in CALLS:
        r = c.ask(method, path, json=body)
        words = plain_failure(r, way, path)
        if way in ("hangs",):
            assert TOO_SLOW in words, (path, words)
            assert ("may still go through" in words) == path.endswith("/apply"), (path, words)
        # A connection that drops part-way (the tool hangs up, or stops in the middle of its answer) is the same for a
        # change: the tool had it. Only a tool that is down never had it.
        if way in ("hangs up", "cut short", "not a web service"):
            assert "did not answer" in words, (path, words)
            assert ("may still go through" in words) == path.endswith("/apply"), (path, words)
            assert ("try again" in r.json().get("next", "")) == (not path.endswith(("/apply", "/chat/chat", "/answer"))), (path, r.json())
        if way == "down":
            assert "may still go through" not in words and "try again" in r.json()["next"], (path, words)


@pytest.mark.parametrize("way", list(WAYS))
def test_a_tool_that_goes_wrong_leaves_the_shared_lists_whole_and_says_so(gauge, way):
    tool, c = gauge
    for feed in ("needs", "now", "agents"):  # it has answered these before: not its first moments (test_first_answers.py)
        assert c.ask("GET", f"/api/v1/plugins/{feed}").status_code == 200
    go(tool, c, way)
    needs = c.ask("GET", "/api/v1/plugins/needs")
    assert needs.status_code == 200 and needs.json()["not_answering"] == ["Gauge"] and needs.json()["items"] == []
    now = c.ask("GET", "/api/v1/plugins/now").json()["lines"]
    assert [x["tone"] for x in now] == ["broken"]
    agents = c.ask("GET", "/api/v1/plugins/agents").json()["rows"]
    assert [x["tone"] for x in agents] == ["broken"]
    for line in (now[0]["line"], agents[0]["line"]):
        assert line.startswith("Gauge") and not any(n in line for n in NEVER), line
    menu = c.ask("GET", "/api/v1/plugins").json()
    assert [p["id"] for p in menu["plugins"]] == ["gauge"], "its menu entry stays (last good manifest)"
    s = c.ask("GET", "/api/v1/plugins/gauge/settings")
    assert s.status_code == 200
    doc = s.json()
    assert doc["answering"] is False, (way, doc)
    assert doc["problem"].startswith("Gauge") and not any(n in doc["problem"] for n in NEVER), doc["problem"]


def test_a_slow_tool_is_cut_off_on_time_on_every_route(gauge, monkeypatch):
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "1")  # pages, forms, plan, apply wait longer on purpose
    tool, c = gauge
    go(tool, c, "hangs")
    for method, path, body in CALLS:
        if "/chat/" in path:
            continue  # a chat send waits longer on purpose (TIDEWATER_CONSOLE_CHAT_TIMEOUT)
        t0 = time.monotonic()
        c.ask(method, path, json=body)
        assert time.monotonic() - t0 < 2.5, path


def test_a_tool_that_comes_back_works_again_with_no_restart(gauge):
    tool, c = gauge
    go(tool, c, "proxy 502")
    assert c.ask("GET", "/api/v1/plugins/gauge/pages/buckets").status_code == 502
    tool.way = "fine"
    WAYS["fine"] = http(200, json.dumps({"kind": "list", "title": "Buckets", "rows": []}).encode())
    try:
        r = c.ask("GET", "/api/v1/plugins/gauge/pages/buckets")
        assert r.status_code == 200 and r.json()["kind"] == "list"
    finally:
        del WAYS["fine"]


def test_a_failure_on_its_side_keeps_its_words_under_details_only(gauge):
    tool, c = gauge
    go(tool, c, "json 500")
    r = c.ask("GET", "/api/v1/plugins/gauge/pages/buckets")
    assert r.json()["error"] == f"Gauge: {ON_ITS_SIDE}"
    assert r.json()["details"].startswith("HTTP 500: Traceback")


def test_the_socket_timing_out_first_still_reads_too_slow(monkeypatch):
    """Both clocks run out at about the same moment; whichever is first, the person reads the same words."""
    import http.client as hc
    from tidewater_console.plugins import client as cl

    class Slow(hc.HTTPConnection):
        def getresponse(self):  # the socket's timeout, before the deadline's timer has fired
            raise TimeoutError("timed out")

    tool = Gauge()
    try:
        monkeypatch.setattr(cl.http.client, "HTTPConnection", Slow)
        with pytest.raises(cl.PluginError) as e:
            cl.http_transport("GET", tool.base + "/v1/status", {}, None, 30)
        assert e.value.plain == TOO_SLOW
    finally:
        tool.close()


def test_a_refused_page_names_the_pages_one_may_open_instead(gauge, monkeypatch):
    """Contract section 4, "A list under a row": links with a 403 of a page, and only there; what is no link is left out."""
    tool, c = gauge
    good = {"key": "thing", "label": "Everything that happened to it", "open": "/v1/pages/changes/x/thing"}
    said = {"message": "Only an admin can open this page.", "links": [{**good, "more": 1}, 7, {"label": "No address"}, {"open": "/v1/pages/x"}]}
    monkeypatch.setitem(WAYS, "refused", http(403, json.dumps(said).encode()))
    monkeypatch.setitem(WAYS, "clash", http(409, json.dumps(said).encode()))
    go(tool, c, "refused")
    r = c.ask("GET", "/api/v1/plugins/gauge/pages/buckets")
    assert r.status_code == 403 and r.json()["links"] == [good]
    assert "links" not in c.ask("POST", "/api/v1/plugins/gauge/plan", json={"action": "new"}).json()
    go(tool, c, "clash")
    assert "links" not in c.ask("GET", "/api/v1/plugins/gauge/pages/buckets").json()
