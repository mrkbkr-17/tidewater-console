"""The signed plug-in proxy at its edges, over real HTTP on loopback.

What line coverage does not show: a tool that refuses the console's signature (wrong token, clock off), a tool that
hangs, trickles its answer a byte at a time or sends far too much, a tool that answers JSON the console cannot
pass on (NaN, Infinity, nesting too deep), and a browser that sends too much or odd JSON. Stubs are the contract
tests' plain-Python tool (tests/test_contract.py) and a raw socket tool here for answers HTTP servers will not send.

Offline: 127.0.0.1 only, made-up names and tokens.
"""

from __future__ import annotations

import json
import socket
import threading
import time
from pathlib import Path
from typing import Any, Callable

import pytest
from fastapi.testclient import TestClient

from test_console import sample_console
from test_contract import PEOPLE, TOKEN, Console, Stub, write_token
from tidewater_console import limits
from tidewater_console.limits import MAX_REQUEST, BodyLimit
from tidewater_console.plugins import client, hooks
from tidewater_console.plugins.client import MAX_ANSWER, NOT_SIGNED, TOO_SLOW, Caller, PluginError, http_transport

PLAN = {"action": "switch", "lamp": "hall", "on": True}


@pytest.fixture()
def world(tmp_path):
    stub = Stub()
    console = Console(tmp_path / "plugins.d")
    tok = write_token(tmp_path / "tokens" / "stub.token")
    console.register(stub, tok)
    hooks.register_before_apply(None)
    yield {"stub": stub, "console": console, "tok": tok, "tmp": tmp_path}
    stub.close()


# ------------------------------------------------------------ a raw tool: answers no HTTP server would send

class Raw:
    """A tool on 127.0.0.1 that reads one request and then does what behave(sock) says, byte by byte."""

    def __init__(self, behave: Callable[[socket.socket], None]) -> None:
        self.behave = behave
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(8)
        self.port = self.sock.getsockname()[1]
        self.base = f"http://127.0.0.1:{self.port}"
        self.requests: list[bytes] = []
        self.closed = threading.Event()
        threading.Thread(target=self._serve, daemon=True).start()

    def _serve(self) -> None:
        while not self.closed.is_set():
            try:
                conn, _ = self.sock.accept()
            except OSError:
                return
            threading.Thread(target=self._one, args=(conn,), daemon=True).start()

    def _one(self, conn: socket.socket) -> None:
        with conn:
            data = b""
            while b"\r\n\r\n" not in data:
                got = conn.recv(65536)
                if not got:
                    return
                data += got
            head, _, rest = data.partition(b"\r\n\r\n")
            length = next((int(line.split(b":")[1]) for line in head.split(b"\r\n")
                           if line.lower().startswith(b"content-length:")), 0)
            while len(rest) < length:
                rest += conn.recv(65536)
            self.requests.append(head)
            try:
                self.behave(conn)
            except OSError:  # the console hung up on it: what this test wants
                pass

    def close(self) -> None:
        self.closed.set()
        self.sock.close()


def trickle(chunks: list[bytes], every: float, stop: threading.Event) -> Callable[[socket.socket], None]:
    def behave(conn: socket.socket) -> None:
        for c in chunks:
            if stop.is_set():
                return
            conn.sendall(c)
            time.sleep(every)
    return behave


REG = {"id": "raw", "base_url": "", "manifest": "/v1/plugin.json"}


def call_raw(raw: Raw, timeout: float = 1.0) -> Any:
    return Caller(timeout=timeout).call({**REG, "base_url": raw.base}, "GET", "/v1/status", None)


# ------------------------------------------------------------ the console's signature refused

def test_a_tool_that_refuses_the_signature_is_a_502_not_a_sign_in(world):
    """Wrong token in the console's file: the tool answers 401. The browser must not be sent to sign in again (a
    signed-in person would go round and round); the console says the tool refused its signed call."""
    write_token(world["tok"], "made-up-" + "z" * 48)
    for method, path, body in [("GET", "/api/v1/plugins/stub/settings", None),
                               ("PUT", "/api/v1/plugins/stub/settings", {"section": "naming",
                                                                         "values": {"name_template": "x"}})]:
        r = world["console"].ask(method, path, json=body)
        if method == "GET":  # settings still show, with why they cannot be read
            assert r.status_code == 200 and NOT_SIGNED in r.json()["problem"]
            continue
        assert r.status_code == 502
        assert r.json() == {"error": f"S3 buckets: {NOT_SIGNED}", "about": "tool", "details": "HTTP 401: not signed: bad signature"}
    assert world["stub"].values["name_template"] == "{owner}-{purpose}"


def test_a_page_and_a_plan_refused_for_the_signature_are_502(world):
    world["stub"].scripted[("GET", "/v1/pages/buckets")] = (401, {}, {})
    world["stub"].scripted[("POST", "/v1/plan")] = (401, b"Unauthorized", {"Content-Type": "text/plain"})
    r = world["console"].ask("GET", "/api/v1/plugins/stub/pages/buckets")
    assert r.status_code == 502 and r.json() == {"error": f"S3 buckets: {NOT_SIGNED}", "about": "tool", "details": "HTTP 401"}
    r = world["console"].ask("POST", "/api/v1/plugins/stub/plan", json=PLAN)
    assert r.status_code == 502 and r.json()["details"] == "HTTP 401"


def test_a_console_clock_off_by_minutes_is_refused_by_the_tool_and_said_plainly(world, tmp_path):
    console = Console(tmp_path / "late.d", clock=lambda: time.time() - 600)
    console.register(world["stub"], world["tok"])
    r = console.ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "naming", "values": {"name_template": "x"}})
    assert r.status_code == 502 and r.json()["details"] == "HTTP 401: not signed: expired or too long-lived"


def test_a_refused_signature_leaves_the_tool_quiet_on_home_not_broken_for_everyone(world):
    write_token(world["tok"], "made-up-" + "z" * 48)
    needs = world["console"].ask("GET", "/api/v1/plugins/needs")
    assert needs.status_code == 200 and needs.json()["not_answering"] == ["S3 buckets"]
    now = world["console"].ask("GET", "/api/v1/plugins/now").json()["lines"]
    assert now[0]["tone"] == "broken"


@pytest.mark.parametrize("mode, text, words", [
    (0o640, TOKEN, "can be read by others"),
    (0o600, "short", "too short"),
])
def test_a_token_file_that_breaks_a_rule_stops_the_call_before_it_is_sent(world, mode, text, words):
    write_token(world["tok"], text, mode)
    r = world["console"].ask("POST", "/api/v1/plugins/stub/plan", json=PLAN)
    assert r.status_code == 502 and words in r.json()["error"]
    assert world["stub"].calls("POST", "/v1/plan") == []


# ------------------------------------------------------------ slow tools

def test_a_tool_that_never_answers_is_cut_off_on_time():
    stop = threading.Event()
    raw = Raw(lambda conn: stop.wait(10))
    try:
        t = time.monotonic()
        with pytest.raises(PluginError) as e:
            call_raw(raw, timeout=0.5)
        assert e.value.plain == TOO_SLOW and e.value.status == 502
        assert time.monotonic() - t < 2
    finally:
        stop.set()
        raw.close()


@pytest.mark.parametrize("chunks", [
    # A length it never finishes, one byte every 0.2 s: a socket timeout alone would wait for ever.
    [b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 400\r\n\r\n"] + [b" "] * 400,
    # No length (read to the close): stopping part-way must not pass on half an answer as the whole.
    [b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n\r\n{\"ok\": true}"] + [b" "] * 400,
    # The headers themselves, one byte at a time.
    [bytes([c]) for c in b"HTTP/1.1 200 OK\r\nX-Slow: " + b"a" * 400],
])
def test_a_tool_that_trickles_is_cut_off_at_the_whole_call_deadline(chunks):
    stop = threading.Event()
    raw = Raw(trickle(chunks, 0.2, stop))
    try:
        t = time.monotonic()
        with pytest.raises(PluginError) as e:
            call_raw(raw, timeout=1)
        assert e.value.plain == TOO_SLOW
        assert time.monotonic() - t < 3
    finally:
        stop.set()
        raw.close()


def test_a_slow_but_in_time_answer_is_taken():
    stop = threading.Event()
    body = b'{"ok": true}'
    head = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n" % len(body)
    raw = Raw(trickle([head, body[:5], body[5:]], 0.1, stop))
    try:
        assert call_raw(raw, timeout=2) == {"ok": True}
    finally:
        stop.set()
        raw.close()


def test_one_hanging_tool_does_not_hold_up_another_on_home(world, tmp_path):
    stop = threading.Event()
    raw = Raw(lambda conn: stop.wait(10))
    try:
        reg = {"id": "slow", "base_url": raw.base, "manifest": "/v1/plugin.json",
               "token_file": str(write_token(tmp_path / "tokens" / "slow.token"))}
        # Plugged in while it answered its manifest; then it hangs.
        from test_contract import doc_manifest
        hanging = Stub(pid="slow", manifest={**doc_manifest("slow"), "name": "Slow tool"})
        world["console"].register(hanging, Path(reg["token_file"]))
        assert world["console"].state("slow").state == "ok"
        world["console"].registry.get("slow").registration["base_url"] = raw.base
        world["stub"].scripted[("GET", "/v1/needs")] = (200, {"items": [{"id": "n1", "title": "Look at this", "own_words": True}]}, {})
        t = time.monotonic()
        doc = world["console"].ask("GET", "/api/v1/plugins/needs").json()
        assert doc["starting"] == ["Slow tool"] and doc["not_answering"] == [] and time.monotonic() - t < 4  # its first question
        assert [i["title"] for i in doc["items"]] == ["Look at this"]
        hanging.close()
    finally:
        stop.set()
        raw.close()


def test_nothing_listening_is_did_not_answer_and_an_odd_address_too():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    for url in (f"http://127.0.0.1:{port}/v1/status", "ftp://127.0.0.1/v1/status", "http:///v1/status"):
        with pytest.raises(PluginError) as e:
            http_transport("GET", url, {}, None, 1)
        assert e.value.plain == "it did not answer"


class _FakeTimer:
    """threading.Timer by stand-in: fires at start (late before connecting), or is fired by hand afterwards."""
    made: list["_FakeTimer"] = []

    def __init__(self, seconds: float, fn: Callable[[], None], now: bool) -> None:
        self.fn, self.now, self.daemon = fn, now, False
        _FakeTimer.made.append(self)

    def start(self) -> None:
        if self.now:
            self.fn()

    def cancel(self) -> None:
        pass


@pytest.mark.parametrize("now", [True, False])
def test_the_deadline_by_its_parts(monkeypatch, now):
    raw = Raw(lambda conn: conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}"))
    monkeypatch.setattr(client.threading, "Timer", lambda s, fn: _FakeTimer(s, fn, now))
    try:
        if now:  # the deadline passed while connecting: cut off as soon as there is a socket
            with pytest.raises(PluginError) as e:
                call_raw(raw)
            assert e.value.plain == TOO_SLOW
        else:  # fired after the call ended and the socket closed: nothing to cut, nothing breaks
            assert call_raw(raw) == {}
            _FakeTimer.made[-1].fn()
    finally:
        raw.close()


def test_a_tool_that_hangs_up_mid_answer_did_not_answer():
    raw = Raw(lambda conn: conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\n{\"ok\""))
    try:
        with pytest.raises(PluginError) as e:
            call_raw(raw)
        assert e.value.plain == "it did not answer"
    finally:
        raw.close()


def test_a_tool_that_answers_garbage_did_not_answer():
    raw = Raw(lambda conn: conn.sendall(b"SSH-2.0-OpenSSH_9.6\r\n"))
    try:
        with pytest.raises(PluginError) as e:
            call_raw(raw)
        assert e.value.plain == "it did not answer"
    finally:
        raw.close()


def test_a_chat_send_gets_its_longer_wait_and_other_calls_do_not(monkeypatch):
    stop = threading.Event()
    body = b'{"reply": "hi"}'
    head = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: %d\r\n\r\n" % len(body)
    raw = Raw(trickle([b"", head + body], 1.2, stop))  # answers after 1.2 s
    try:
        caller = Caller(timeout=0.5)
        reg = {**REG, "base_url": raw.base}
        assert caller.call(reg, "POST", "/v1/chat/send", None, {"message": "hi"}, timeout=5) == {"reply": "hi"}
        with pytest.raises(PluginError) as e:
            caller.call(reg, "POST", "/v1/chat/send", None, {"message": "hi"})
        assert e.value.plain == TOO_SLOW
    finally:
        stop.set()
        raw.close()


# ------------------------------------------------------------ large answers

def answer_of(size: int) -> bytes:
    doc = b'{"kind": "list", "x": "' + b"a" * (size - 26) + b'"}'
    assert len(doc) == size - 1
    return doc + b" "


def test_an_answer_of_exactly_the_limit_is_taken_one_byte_more_is_too_much(world):
    world["stub"].scripted[("GET", "/v1/pages/buckets")] = (200, answer_of(MAX_ANSWER), {})
    r = world["console"].ask("GET", "/api/v1/plugins/stub/pages/buckets")
    assert r.status_code == 200 and len(r.json()["x"]) == MAX_ANSWER - 26
    world["stub"].scripted[("GET", "/v1/pages/buckets")] = (200, answer_of(MAX_ANSWER + 1), {})
    r = world["console"].ask("GET", "/api/v1/plugins/stub/pages/buckets")
    assert r.status_code == 502 and r.json()["error"] == "S3 buckets: it answered with too much"


def test_a_failure_with_a_huge_page_is_too_much_not_its_words(world):
    world["stub"].scripted[("POST", "/v1/plan")] = (500, b"<pre>" + b"x" * (MAX_ANSWER + 5), {"Content-Type": "text/html"})
    r = world["console"].ask("POST", "/api/v1/plugins/stub/plan", json=PLAN)
    assert r.status_code == 502 and r.json()["error"] == "S3 buckets: it answered with too much"


def test_a_tool_streaming_without_end_is_read_only_to_the_limit():
    stop = threading.Event()

    def flood(conn: socket.socket) -> None:
        conn.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 50000000\r\n\r\n")
        chunk = b"a" * 65536
        while not stop.is_set():
            conn.sendall(chunk)

    raw = Raw(flood)
    try:
        t = time.monotonic()
        with pytest.raises(PluginError) as e:
            call_raw(raw, timeout=5)
        assert e.value.plain == "it answered with too much" and time.monotonic() - t < 4
    finally:
        stop.set()
        raw.close()


# ------------------------------------------------------------ JSON a tool sends that cannot be passed on

@pytest.mark.parametrize("raw", [b'{"a": NaN}', b'{"a": Infinity}', b'{"a": -Infinity}', b'{"a": 1e999}',
                                 b"[" * 100_000 + b"]" * 100_000, b'{"a": "\xff"}'])
def test_json_the_console_cannot_pass_on_is_an_answer_it_cannot_read(world, raw):
    world["stub"].scripted[("GET", "/v1/pages/buckets")] = (200, raw, {})
    r = world["console"].ask("GET", "/api/v1/plugins/stub/pages/buckets")
    assert r.status_code == 502 and r.json()["error"] == "S3 buckets: it sent an answer the console cannot read"


def test_odd_json_on_a_feed_leaves_that_tool_quiet(world):
    world["stub"].scripted[("GET", "/v1/needs")] = (200, b'{"items": [{"id": "a", "title": "t", "n": NaN}]}', {})
    doc = world["console"].ask("GET", "/api/v1/plugins/needs").json()
    assert doc["not_answering"] == ["S3 buckets"] and doc["items"] == []


def test_a_refusal_with_odd_json_is_still_read_by_its_code(world):
    world["stub"].scripted[("POST", "/v1/plan")] = (403, b'{"message": NaN}', {})
    r = world["console"].ask("POST", "/api/v1/plugins/stub/plan", json=PLAN)
    assert r.status_code == 403 and r.json() == {"error": "S3 buckets: it does not allow this", "details": "HTTP 403"}


def test_big_numbers_that_json_can_carry_are_kept():
    assert limits.loads(b'{"a": 1e308, "b": 12345678901234567890, "c": -0.0}') == \
        {"a": 1e308, "b": 12345678901234567890, "c": -0.0}


# ------------------------------------------------------------ what a browser sends

@pytest.mark.parametrize("path", ["/api/v1/plugins/stub/plan", "/api/v1/plugins/stub/apply",
                                  "/api/v1/plugins/stub/needs/n1/answer"])
def test_a_body_over_one_megabyte_is_refused_before_the_tool(world, path):
    big = {"note": "a" * MAX_REQUEST}
    r = world["console"].ask("POST", path, json=big)
    assert r.status_code == 413 and "at most 1 MB" in r.json()["error"]
    assert world["stub"].calls("POST", path.replace("/api/v1/plugins/stub", "/v1")) == []


def test_a_body_streamed_with_no_length_is_counted_too(world):
    def parts():
        for _ in range(20):
            yield b" " * 100_000
        yield b"{}"
    r = world["console"].client.request("POST", "/api/v1/plugins/stub/plan", content=parts(),
                             headers={"x-test-person": "sam", "content-type": "application/json"})
    assert r.status_code == 413 and world["stub"].calls("POST", "/v1/plan") == []


def test_a_body_just_under_the_limit_reaches_the_tool(world):
    world["stub"].scripted[("POST", "/v1/plan")] = (200, {"status": "planned", "plan": {}, "summary": ["ok"]}, {})
    pad = MAX_REQUEST - len(json.dumps({"note": ""})) - 10
    r = world["console"].ask("POST", "/api/v1/plugins/stub/plan", json={"note": "a" * pad})
    assert r.status_code == 200 and len(world["stub"].calls("POST", "/v1/plan")[0]["body"]) > MAX_REQUEST - 20


@pytest.mark.parametrize("raw", [b'{"a": NaN}', b'{"a": Infinity}', b'{"a": 1e999}', b"[" * 50_000 + b"]" * 50_000,
                                 b'{"a": "\xff"}', b"[1, 2]", b'"text"', b"not json", b""])
def test_odd_json_from_a_browser_is_refused_before_the_tool(world, raw):
    r = world["console"].client.request("POST", "/api/v1/plugins/stub/plan", content=raw,
                             headers={"x-test-person": "sam", "content-type": "application/json"})
    assert r.status_code == 422 and world["stub"].calls("POST", "/v1/plan") == []


def test_the_whole_console_refuses_a_body_over_one_megabyte_on_every_route(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start", follow_redirects=False)
    big = b'{"rules": [' + b'"x",' * 300_000 + b'"x"]}'
    for path in ("/api/v1/settings/tags", "/api/v1/settings/naming"):
        r = c.put(path, content=big, headers={"content-type": "application/json"})
        assert r.status_code == 413 and r.json()["error"] == "That is too much to send at once (at most 1 MB)."
    r = c.put("/api/v1/settings/tags", content=iter([b" " * 600_000, b" " * 600_000]),
              headers={"content-type": "application/json"})
    assert r.status_code == 413
    # Small ones still pass through to the route as before.
    assert c.put("/api/v1/settings/tags", json={"nope": 1}).status_code in (400, 409, 422)
    assert c.get("/healthz").status_code == 200


async def _drive(app: Any, headers: list[tuple[bytes, bytes]], chunks: list[bytes]) -> list[dict[str, Any]]:
    sent: list[dict[str, Any]] = []
    queue = [{"type": "http.request", "body": c, "more_body": i < len(chunks) - 1} for i, c in enumerate(chunks)]

    async def receive() -> dict[str, Any]:
        return queue.pop(0) if queue else {"type": "http.disconnect"}

    async def send(m: dict[str, Any]) -> None:
        sent.append(m)

    await BodyLimit(app, max_bytes=10)({"type": "http", "method": "POST", "path": "/", "query_string": b"",
                                             "headers": headers}, receive, send)
    return sent


def test_body_limit_by_its_parts():
    import asyncio

    async def reader(scope, receive, send):
        while (await receive()).get("more_body"):
            pass
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    async def sees(scope, receive, send):
        got = [await receive(), await receive()]
        await send({"type": "http.response.start", "status": 200, "headers": [], "got": got})

    async def other(scope, receive, send):
        await send({"type": "lifespan.startup.complete"})

    run = asyncio.run
    assert run(_drive(reader, [(b"content-length", b"11")], [b"x" * 11]))[0]["status"] == 413
    assert run(_drive(reader, [(b"content-length", b"lots")], [b"x"]))[0]["status"] == 413
    assert run(_drive(reader, [], [b"x" * 6, b"x" * 6]))[0]["status"] == 413
    assert run(_drive(reader, [(b"content-length", b"10")], [b"x" * 10]))[0]["status"] == 200
    # Gone part-way: the route sees what came and then the disconnect, as without the limit.
    got = run(_drive(sees, [], [b"x" * 3]))[0]["got"]
    assert got == [{"type": "http.request", "body": b"xxx", "more_body": False}, {"type": "http.disconnect"}]

    async def gone():
        return {"type": "http.disconnect"}
    sent2: list[Any] = []

    async def keep(m):
        sent2.append(m)
    run(BodyLimit(sees, max_bytes=10)({"type": "http", "headers": []}, gone, keep))
    assert sent2[0]["got"] == [{"type": "http.disconnect"}, {"type": "http.disconnect"}]
    sent: list[Any] = []

    async def send(m):
        sent.append(m)
    run(BodyLimit(other)({"type": "lifespan"}, None, send))
    assert sent == [{"type": "lifespan.startup.complete"}]
