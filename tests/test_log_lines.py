"""The console's and the install helper's log lines with made-up actions.

What reaches a log: what happened and to which ids (method, path, status; a tool id; the kind of a failure), never a
value someone typed or a tool sent (a setting, an answer, a search, a plan's fields, a credential, a token). The
console is run as it runs in its container, under uvicorn on loopback with uvicorn's own log setup, and every line any
logger writes is caught. The helper is run as its own HTTP server. This is the operations log; the open console keeps
no record of who decided what (that is another module's).

Offline: 127.0.0.1 only, made-up people, tools, values and tokens.
"""

from __future__ import annotations

import json
import logging
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import pytest
import uvicorn

from test_console import KEY, sample_console
from test_contract import free_port
from tidewater_console import logs
from tidewater_console.app import create_app
from tidewater_console.plugins.client import Caller, http_transport
from tidewater_console.settings import load

V = "VALUE-7f3a"  # in every made-up value: no log line may carry it
W = "zqvaluemarker"  # the same, for fields that take letters only (a room)


class Catch(logging.Handler):
    """Every line, formatted as the console's own format would write it (uvicorn's access logger does not
    propagate to the root, so the handler goes on each logger by name)."""

    def __init__(self) -> None:
        super().__init__(logging.DEBUG)
        self.lines: list[str] = []
        self.records: list[logging.LogRecord] = []

    def attach(self) -> None:
        for n in NAMES:
            lg = logging.getLogger(n)
            if self not in lg.handlers:
                lg.addHandler(self)

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)
        text = record.getMessage()
        if record.exc_info:
            text += "\n" + logging.Formatter().formatException(record.exc_info)
        self.lines.append(f"{record.name} {record.levelname} {text}")


# The root, and uvicorn's two loggers that do not pass their lines up (uvicorn.error passes to uvicorn).
NAMES = ("", "uvicorn", "uvicorn.access")


@pytest.fixture()
def caught():
    c = Catch()
    saved = {n: logging.getLogger(n).level for n in NAMES}
    c.attach()
    logging.getLogger("tidewater_console").setLevel(logging.DEBUG)
    yield c
    for n in NAMES:
        logging.getLogger(n).removeHandler(c)
        logging.getLogger(n).setLevel(saved[n])


# ------------------------------------------------------------ the console as it runs: uvicorn on loopback

class Live:
    """The console in sample mode (with its stand-in tool) under uvicorn, as `python -m tidewater_console` runs it."""

    def __init__(self, tmp: Path, caught: Catch) -> None:
        self.port = free_port()
        dist = tmp / "dist"
        dist.mkdir()
        (dist / "index.html").write_text("<!doctype html><title>console</title>")
        settings = load({"TIDEWATER_CONSOLE_WEB_DIR": str(dist), "TIDEWATER_CONSOLE_PORT": str(self.port)})
        self.app = create_app(settings, key=KEY, caller=Caller(http_transport, timeout=3), folder=tmp / "plugins.d")
        self.server = uvicorn.Server(uvicorn.Config(self.app, host="127.0.0.1", port=self.port, proxy_headers=True))
        caught.attach()  # uvicorn's log setup (made with its Config) replaces its loggers' handlers
        self.thread = threading.Thread(target=self.server.run, daemon=True)
        self.thread.start()
        for _ in range(200):
            if self.server.started:
                break
            time.sleep(0.02)
        assert self.server.started
        self.cookie = ""

    def ask(self, method: str, path: str, body: Any = None, headers: dict[str, str] | None = None) -> tuple[int, Any]:
        data = None if body is None else json.dumps(body).encode()
        h = {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{self.port}", **({"Cookie": self.cookie} if self.cookie else {}), **(headers or {})}
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, method=method, headers=h)
        opener = urllib.request.build_opener(NoRedirect)
        try:
            with opener.open(req, timeout=5) as r:
                status, raw, got = r.status, r.read(), r.headers
        except urllib.error.HTTPError as e:
            status, raw, got = e.code, e.read(), e.headers
        set_cookie = got.get("set-cookie") or ""
        if set_cookie.startswith("tw_session=") or "=" in set_cookie.split(";")[0] and not self.cookie:
            self.cookie = set_cookie.split(";")[0]
        try:
            return status, json.loads(raw or b"null")
        except ValueError:
            return status, raw

    def sign_in(self) -> None:
        status, _ = self.ask("GET", "/signin/start?next=/app/" + V)
        assert status == 303 and self.cookie

    def close(self) -> None:
        self.server.should_exit = True
        self.thread.join(5)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a: Any, **kw: Any) -> None:
        return None


@pytest.fixture()
def live(tmp_path, caught):
    c = Live(tmp_path, caught)
    yield c
    c.close()


def no_value(caught: Catch) -> None:
    leaked = [line for line in caught.lines if V in line or W in line]
    assert not leaked, leaked


def access(caught: Catch) -> list[str]:
    return [line for line in caught.lines if line.startswith("uvicorn.access ")]


def test_made_up_actions_leave_lines_with_ids_and_never_a_value(live, caught):
    live.sign_in()
    lamp = {"fields": {"room": f"hall {V}", "tags": [{"key": "owner", "value": V}]}, "form": "lamp"}
    actions = [
        ("GET", f"/app/lamps/lamps?q={V}&tab={V}", None),                      # a search kept in the address
        ("GET", f"/api/v1/plugins/lamps/pages/lamps?q={V}", None),             # the same search sent to the tool
        ("GET", f"/api/v1/plugins/lamps/forms/lamp?room={V}", None),           # a form's starting answer
        ("PUT", "/api/v1/plugins/lamps/settings", {"section": "backups", "values": {"backup_region": V}, "base": V}),
        ("PUT", "/api/v1/plugins/lamps/settings", {"section": "bulbs", "values": {"order_note": f"two {V}"}}),  # saved
        ("POST", "/api/v1/plugins/lamps/plan", lamp),
        ("POST", "/api/v1/plugins/lamps/plan", {"action": "create", "fields": {"room": W, "tags": [{"key": "o", "value": V}]}}),
        ("POST", "/api/v1/plugins/lamps/apply", {"plan": {"action": "create", "lamp": W}}),  # a lamp named like a value
        ("POST", "/api/v1/plugins/lamps/apply", {"plan": {"action": "switch", "lamp": V, "on": True}, "confirm": V}),
        ("POST", "/api/v1/plugins/lamps/needs/off:hall/answer", {"choice": "later", "own_words": V}),
        ("POST", "/api/v1/plugins/lamps/needs/ask-bulbs/answer", {"choice": V}),
        ("POST", "/api/v1/plugins/lamps/chat/chat", {"text": V}),
        ("PUT", "/api/v1/settings/tags", {"rules": [{"key": V, "required": True}], "base": V}),
        ("PUT", "/api/v1/settings/naming", {"patterns": {V: V}, "base": V}),
        ("POST", "/api/v1/updates/check", {"tool": V}),
        ("POST", "/signin/sign-out", {"next": V}),
    ]
    answers = [live.ask(method, path, body)[0] for method, path, body in actions]
    assert answers.count(200) >= 5, answers  # a value saved, planned and applied, not only refused
    live.close()
    no_value(caught)
    lines = access(caught)
    assert len(lines) >= len(actions)
    for method, path, _ in actions:
        shown = urllib.parse.quote(path.split("?")[0])  # uvicorn writes the path quoted (off%3Ahall)
        assert any(f'"{method} {shown} HTTP/1.1"' in line for line in lines), (method, path, lines)


def test_an_access_line_keeps_method_path_and_status_and_drops_the_query(live, caught):
    live.sign_in()
    live.ask("GET", f"/api/v1/plugins/lamps/pages/lamps?q={V}&page=2#{V}")
    live.close()
    line = next(x for x in access(caught) if "/api/v1/plugins/lamps/pages/lamps" in x)
    assert '"GET /api/v1/plugins/lamps/pages/lamps HTTP/1.1" 200' in line
    assert "?" not in line
    no_value(caught)


def test_the_sign_in_start_drops_its_next_address(live, caught):
    live.sign_in()
    live.close()
    assert any('"GET /signin/start HTTP/1.1" 303' in x for x in access(caught))
    no_value(caught)


def test_a_route_that_fails_is_one_line_with_the_kind_of_failure_and_plain_words(live, caught, monkeypatch):
    live.sign_in()

    def broken(*a: Any, **kw: Any) -> Any:
        raise RuntimeError(f"the setting was {V}")

    monkeypatch.setattr(live.app.state.plugins, "plugins", broken)
    status, doc = live.ask("GET", f"/api/v1/plugins?q={V}")
    live.close()
    assert status == 500 and "Something went wrong in the console" in doc["error"]
    no_value(caught)
    assert any("tidewater_console ERROR GET /api/v1/plugins failed (RuntimeError)" == x for x in caught.lines)
    assert not any("Traceback" in x for x in caught.lines)
    assert not any(r.exc_info for r in caught.records)


def test_nothing_writes_a_session_cookie_or_a_tool_token(live, caught):
    live.sign_in()
    token = (live.app.state.plugins.folder / ".lamps.token").read_text().strip()
    live.ask("GET", "/api/v1/plugins/lamps/pages/lamps")
    live.ask("GET", "/api/v1/plugins/needs")
    live.close()
    cookie = live.cookie.split("=", 1)[1]
    for line in caught.lines:
        assert cookie not in line and token not in line


def test_a_request_too_broken_to_read_is_one_line_without_what_it_sent(live, caught):
    with socket.create_connection(("127.0.0.1", live.port), timeout=3) as s:
        s.sendall(f"GARBAGE {V} {V} {V}\r\n\r\n".encode())
        s.recv(1000)
    live.close()
    no_value(caught)


# ------------------------------------------------------------ what the filter and the failure middleware do

def test_bare_keeps_the_path_only():
    assert logs.bare("/a/b?q=1#x") == "/a/b"
    assert logs.bare("/a#x?y") == "/a"
    assert logs.bare("") == "-" and logs.bare(None) == "-" and logs.bare("?q=1") == "-"


def test_the_access_filter_changes_only_uvicorns_five_part_line():
    f = logs.NoQuery()
    r = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d',
                          ("127.0.0.1:5", "GET", f"/x?q={V}", "1.1", 200), None)
    assert f.filter(r) and r.getMessage() == '127.0.0.1:5 - "GET /x HTTP/1.1" 200'
    other = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, "%s", (f"?{V}",), None)
    assert f.filter(other) and other.args == (f"?{V}",)
    plain = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, "no args", None, None)
    assert f.filter(plain) and plain.getMessage() == "no args"


def test_the_filter_goes_on_once_however_many_consoles_are_made(tmp_path):
    sample_console(tmp_path / "a")
    sample_console(tmp_path / "b")
    assert sum(isinstance(f, logs.NoQuery) for f in logging.getLogger("uvicorn.access").filters) == 1


def test_a_failure_after_the_answer_started_closes_without_a_second_answer(caught):
    async def half(scope: Any, receive: Any, send: Any) -> None:
        await send({"type": "http.response.start", "status": 200, "headers": []})
        raise ValueError(V)

    sent: list[dict[str, Any]] = []

    async def send(m: dict[str, Any]) -> None:
        sent.append(m)

    import asyncio
    asyncio.run(logs.PlainFailure(half)({"type": "http", "method": "GET", "path": "/x"}, None, send))
    assert [m["type"] for m in sent] == ["http.response.start"]
    assert "tidewater_console ERROR GET /x failed (ValueError)" in caught.lines
    no_value(caught)


def test_other_kinds_of_connection_pass_straight_through():
    seen = []

    async def app(scope: Any, receive: Any, send: Any) -> None:
        seen.append(scope["type"])

    import asyncio
    asyncio.run(logs.PlainFailure(app)({"type": "lifespan"}, None, None))
    assert seen == ["lifespan"]


def test_a_failing_route_through_the_test_client_reads_plain_words(tmp_path, caught, monkeypatch):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    monkeypatch.setattr(c.app.state.plugins, "plugins", lambda: (_ for _ in ()).throw(KeyError(V)))
    r = c.get("/api/v1/catalog")
    assert r.status_code == 500 and "Something went wrong" in r.json()["error"]
    no_value(caught)
