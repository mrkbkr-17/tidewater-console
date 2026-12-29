"""Many large or slow requests at the same time: the console holds only so many, tells one more that it is busy in plain
words, at once, and goes on answering. Made-up requests, offline."""

from __future__ import annotations

import asyncio
import http.client
import json
import logging
import socket
import threading
import time

import pytest

from test_huge_input import healthy, live  # noqa: F401
from tidewater_console import end_user_api, errors, held, limits, server

BUSY = errors.words(429)


def scope(method: str = "GET", path: str = "/api/v1/me", **headers: str) -> dict:
    return {"type": "http", "method": method, "path": path, "raw_path": path.encode(), "query_string": b"",
            "headers": [(k.replace("_", "-").encode(), v.encode()) for k, v in headers.items()]}


class Slow:
    """An app that answers only when let go, and counts the requests it has."""

    def __init__(self) -> None:
        self.go = asyncio.Event()
        self.inside = self.most = 0

    async def __call__(self, scope, receive, send) -> None:
        self.inside += 1
        self.most = max(self.most, self.inside)
        try:
            if scope["path"] != "/healthz":
                await self.go.wait()
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"done"})
        finally:
            self.inside -= 1


async def ask(app, sc: dict) -> tuple[int, dict[str, str], bytes]:
    got: list[dict] = []

    async def receive() -> dict:
        raise AssertionError("a refused request's body is never read")

    async def send(message: dict) -> None:
        got.append(message)

    await app(sc, receive, send)
    head = {k.decode(): v.decode() for k, v in got[0]["headers"]}
    return got[0]["status"], head, b"".join(m.get("body", b"") for m in got[1:])


async def settle() -> None:
    for _ in range(5):
        await asyncio.sleep(0)


# ------------------------------------------------------------------ the count


def test_only_the_apps_own_addresses_go_uncounted():
    """Any other address under /api/end-user/ is no call of the app's: it was never counted, so nothing capped how many came."""
    assert held.always(scope(path=end_user_api.BASE + "/me")) and held.FOR_APP == end_user_api.BASE + "/"
    assert not held.always(scope("POST", "/api/end-user/v2/me")) and not held.always(scope("POST", "/api/end-user/x"))


def test_one_more_than_the_cap_is_told_busy_at_once_and_the_rest_are_answered():
    async def run() -> None:
        slow = Slow()
        app = held.Held(slow, most=3)
        first = [asyncio.create_task(ask(app, scope())) for _ in range(3)]
        await settle()
        for _ in range(50):  # a flood of them: each refused, none kept
            status, head, body = await ask(app, scope())
            assert status == 429 and json.loads(body) == {"error": BUSY, "details": "HTTP 429"}
            assert head["retry-after"] == str(held.RETRY_SECONDS) and head["x-frame-options"] == "DENY"
            assert head["x-content-type-options"] == "nosniff"
        assert slow.most == 3 and app.held == 3
        assert (await ask(app, scope(path="/healthz")))[0] == 200  # whatever watches the console is still answered
        slow.go.set()
        assert [r[0] for r in await asyncio.gather(*first)] == [200, 200, 200]
        assert app.held == 0 and (await ask(app, scope()))[0] == 200

    asyncio.run(run())


def test_bodies_have_a_lower_cap_and_a_refused_one_is_not_read():
    async def run() -> None:
        slow = Slow()
        app = held.Held(slow, most=10, sending=2)
        post = scope("POST", "/api/v1/tags", content_length="900000", content_type="application/json")
        first = [asyncio.create_task(ask(app, post)) for _ in range(2)]
        await settle()
        for sent in (post, scope("PUT", "/api/v1/tags", transfer_encoding="chunked")):
            status, head, body = await ask(app, sent)
            assert status == 429 and json.loads(body)["error"] == BUSY
            assert head["connection"] == "close"  # the body was on its way: the connection ends with the answer
        # Reads, and a change with nothing in it, are not held up by the bodies.
        waits = [asyncio.create_task(ask(app, s)) for s in (scope(), scope("POST", "/signin/sign-out", content_length="0"))]
        await settle()
        assert app.held == 4 and app.sending == 2
        slow.go.set()
        assert [r[0] for r in await asyncio.gather(*first, *waits)] == [200] * 4
        assert (app.held, app.sending) == (0, 0)

    asyncio.run(run())


def test_a_request_that_fails_or_is_dropped_gives_its_place_back():
    async def run() -> None:
        async def broken(scope, receive, send) -> None:
            raise RuntimeError("made up")

        app = held.Held(broken, most=1, sending=1)
        for _ in range(3):
            with pytest.raises(RuntimeError):
                await ask(app, scope("POST", content_length="5"))
        assert (app.held, app.sending) == (0, 0)
        slow = Slow()
        app = held.Held(slow, most=1)
        gone = asyncio.create_task(ask(app, scope()))
        await settle()
        gone.cancel()  # the browser went away
        await asyncio.gather(gone, return_exceptions=True)
        assert app.held == 0

    asyncio.run(run())


@pytest.mark.parametrize("odd", [
    scope("POST", "/api/end-user/other", content_length="900000"), scope("POST", "/api/end-user/v10/me", content_length="900000"),
    scope("GET", "/healthz", content_length="900000"), scope("GET", "/healthz", transfer_encoding="chunked")])
def test_an_address_beside_the_apps_calls_and_a_health_check_with_a_body_are_counted(odd):
    """They were let by, so anybody on the network could have the console keep a body of 1 MB for each open connection."""
    async def run() -> None:
        slow = Slow()
        app = held.Held(slow, most=10, sending=1)
        first = asyncio.create_task(ask(app, scope("POST", "/api/v1/tags", content_length="900000")))
        await settle()
        assert (await asyncio.wait_for(ask(app, odd), 2))[0] == 429 and slow.most == 1
        slow.go.set()
        await first

    asyncio.run(run())


def test_the_apps_own_calls_are_let_by_only_where_its_key_is_asked_for():
    call = scope("POST", end_user_api.BASE + "/files/download", content_length="20")
    assert held.FOR_APP == end_user_api.BASE + "/" and held.always(call) and held.always(scope(path="/healthz"))

    async def run() -> None:
        slow = Slow()
        slow.go.set()
        assert (await ask(held.Held(slow, most=0), call))[0] == 200
        assert (await ask(held.Held(slow, most=0, for_app=False), call))[0] == 429  # the sample has no app, so nothing asks for a key

    asyncio.run(run())


def test_a_person_gets_a_small_page_not_json():
    async def run() -> None:
        slow = Slow()
        app = held.Held(slow, most=1)
        one = asyncio.create_task(ask(app, scope()))
        await settle()
        status, head, body = await ask(app, scope(path="/app/", accept="text/html,*/*;q=0.8"))
        assert status == 429 and head["content-type"].startswith("text/html")
        assert "<h1>The console is busy</h1>" in body.decode() and BUSY in body.decode()
        status, head, body = await ask(app, scope("POST", "/signin/sign-out", accept="text/html", content_length="3"))
        assert status == 429 and "<h1>Nothing was changed</h1>" in body.decode() and BUSY in body.decode()
        slow.go.set()
        await one

    asyncio.run(run())


def test_a_flood_of_refusals_is_one_log_line(caplog, monkeypatch):
    monkeypatch.setattr(held, "refusals", held.Refusals())
    with caplog.at_level(logging.WARNING, logger="tidewater_console.held"):
        for _ in range(500):
            held.refusals.one("made up")
    assert len(caplog.records) == 1 and "busy" in caplog.records[0].getMessage()


def test_the_page_has_the_same_words():
    from pathlib import Path
    text = (Path(__file__).resolve().parents[1] / "web" / "src" / "lib" / "api.ts").read_text()
    assert f'429: "{BUSY}"' in text


# ------------------------------------------------------------------ over a real connection, as the console runs


def half_a_body(port: int, sent: bytes = b"abc") -> socket.socket:
    s = socket.create_connection(("127.0.0.1", port), timeout=10)
    s.sendall(b"POST /signin/sign-out HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 900000\r\n\r\n" + sent)
    return s


def answer(s: socket.socket) -> bytes:
    got = b""
    try:
        while part := s.recv(65_536):
            got += part
    except OSError:
        pass
    return got


def get(port: int, path: str) -> tuple[int, bytes]:
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    c.request("GET", path)
    r = c.getresponse()
    return r.status, r.read()


def test_slow_bodies_fill_only_their_own_places(live, monkeypatch):  # noqa: F811
    monkeypatch.setattr(held, "MAX_SENDING", 4)
    slow = [half_a_body(live) for _ in range(4)]
    time.sleep(0.3)
    start = time.monotonic()
    for _ in range(20):
        more = half_a_body(live)
        got = answer(more)  # answered and closed, though its body never came
        assert got.startswith(b"HTTP/1.1 429") and BUSY.encode() in got and b"retry-after: 5" in got.lower()
        more.close()
    assert time.monotonic() - start < 5
    assert get(live, "/api/v1/me")[0] == 401 and healthy(live)  # reads go on
    for s in slow:
        s.close()
    time.sleep(0.3)
    c = http.client.HTTPConnection("127.0.0.1", live, timeout=10)
    c.request("POST", "/signin/sign-out", body=b"{}", headers={"Content-Type": "application/json"})
    assert c.getresponse().status != 429  # the places are free again


def test_many_large_bodies_at_once_are_each_answered(live, monkeypatch):  # noqa: F811
    monkeypatch.setattr(held, "MAX_SENDING", 3)
    seen: list[int] = []

    def send() -> None:
        try:
            c = http.client.HTTPConnection("127.0.0.1", live, timeout=30)
            c.request("POST", "/signin/sign-out", body=b"x" * 900_000, headers={"Content-Type": "application/json"})
            seen.append(c.getresponse().status)
        except OSError:
            seen.append(0)  # refused while it was still sending: the connection ended, as the answer said it would

    threads = [threading.Thread(target=send) for _ in range(40)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(40)
    assert len(seen) == 40 and not [s for s in seen if s >= 500]
    assert healthy(live) and get(live, "/api/v1/me")[0] == 401


def test_a_body_that_trickles_in_is_given_up_on(live, monkeypatch):  # noqa: F811
    monkeypatch.setattr(limits, "BODY_SECONDS", 0.5)
    s = half_a_body(live)
    start = time.monotonic()
    got = answer(s)
    assert got.startswith(b"HTTP/1.1 408") and errors.words(408).encode() in got and time.monotonic() - start < 5
    assert b"connection: close" in got.lower() and healthy(live)


def test_more_connections_than_the_cap_are_told_busy_then_closed(live, monkeypatch):  # noqa: F811
    monkeypatch.setattr(server, "MAX_CONNECTIONS", 5)
    monkeypatch.setattr(server, "MOST_CONNECTIONS", 8)
    idle = [socket.create_connection(("127.0.0.1", live), timeout=10) for _ in range(5)]
    time.sleep(0.2)
    status, body = get(live, "/api/v1/me")
    assert status == 429 and json.loads(body)["error"] == BUSY
    assert healthy(live)  # still answered
    s = socket.create_connection(("127.0.0.1", live), timeout=10)
    s.sendall(b"GET /app/ HTTP/1.1\r\nHost: x\r\nAccept: text/html\r\n\r\n")
    got = answer(s)  # to its end: the connection gave its place back
    assert got.startswith(b"HTTP/1.1 429") and b"The console is busy" in got
    idle += [socket.create_connection(("127.0.0.1", live), timeout=10) for _ in range(3)]
    time.sleep(0.2)
    over = socket.create_connection(("127.0.0.1", live), timeout=10)
    assert answer(over) == b""  # closed, nothing kept
    for s in idle:
        s.close()
    time.sleep(0.3)
    assert get(live, "/api/v1/me")[0] == 401


@pytest.mark.parametrize("sent", [b"", b"GET /app/ HTTP/1.1\r\nHost: x\r\nX-Slow: "])
def test_a_connection_that_never_finishes_its_head_is_closed(live, monkeypatch, sent):  # noqa: F811
    monkeypatch.setattr(server, "HEAD_SECONDS", 0.4)
    s = socket.create_connection(("127.0.0.1", live), timeout=10)
    s.sendall(sent)
    start = time.monotonic()
    assert answer(s) == b"" and time.monotonic() - start < 5
    assert healthy(live)


def test_a_head_that_came_whole_has_no_clock(live, monkeypatch):  # noqa: F811
    monkeypatch.setattr(server, "HEAD_SECONDS", 0.3)
    c = http.client.HTTPConnection("127.0.0.1", live, timeout=10)
    for _ in range(2):  # the second on the same connection, after longer than the clock
        c.request("GET", "/healthz")
        r = c.getresponse()
        assert r.status == 200 and r.read()
        time.sleep(0.6)
    s = half_a_body(live)  # a whole head, a body on its way: the body's own time (limits.BODY_SECONDS) counts, not the head's
    time.sleep(0.8)
    s.sendall(b"x" * (900_000 - 3))
    status = s.recv(12)
    assert status.startswith(b"HTTP/1.1 ") and not status.endswith(b"408")
    s.close()
