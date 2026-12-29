"""A stop signal lets a running change finish: nothing new is taken, what is at work is answered,
and after STOP_SECONDS the console ends all the same. The real web server on loopback, with a made-up slow app; offline."""

from __future__ import annotations

import http.client
import signal
import socket
import ssl
import subprocess
import sys
import textwrap
import threading
import time

import pytest

from tidewater_console import server
from tidewater_console.firstrun import tls
from tidewater_console.plugins.api import work_timeout

from test_contract import free_port
from test_sample_units import SERVICE

APP = textwrap.dedent('''
    import os, time
    import uvicorn
    from starlette.applications import Starlette
    from starlette.concurrency import run_in_threadpool
    from starlette.responses import PlainTextResponse
    from starlette.routing import Route
    from tidewater_console import __main__ as entry, server

    async def change(request):
        print("at work", flush=True)
        await run_in_threadpool(time.sleep, float(os.environ["WORK"]))   # as an apply waits for its tool
        return PlainTextResponse("changed")

    async def page(request):
        return PlainTextResponse("x" * int(request.query_params.get("size", "1")))

    entry.STOP_SECONDS = float(os.environ["LIMIT"])
    app = Starlette(routes=[Route("/change", change, methods=["POST"]), Route("/page", page)])
    https = {"ssl_certfile": os.environ["CRT"], "ssl_keyfile": os.environ["KEY"]} if "CRT" in os.environ else {}
    run = uvicorn.run
    uvicorn.run = lambda target, **kw: run(app, **{**kw, "factory": False, "port": int(os.environ["PORT"]), "host": "127.0.0.1", **https})
    entry.main()
''')


def started(tmp_path, work: float, limit: float, https: bool = False):
    port = free_port()
    script = tmp_path / "slow.py"
    script.write_text(APP.replace("sys.argv = sys.argv[:1]", "args = sys.argv; sys.argv = Args(args)")
                      .replace("async def change", "class Args(list):\n    def __getitem__(self, i):\n"
                               "        return [] if isinstance(i, slice) else list.__getitem__(self, i)\n\nasync def change"))
    env = {"PATH": "/usr/bin:/bin", "PYTHONPATH": ":".join(p for p in sys.path if p), "HOME": str(tmp_path),
           "PORT": str(port), "WORK": str(work), "LIMIT": str(limit),
           "TIDEWATER_CONSOLE_SESSION_KEY_FILE": str(tmp_path / "session.key")}
    if https:
        tls.ensure(tmp_path)
        env["CRT"], env["KEY"] = map(str, tls.files(tmp_path))
    proc = subprocess.Popen([sys.executable, str(script)], env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    for _ in range(200):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=1).close()
            return proc, port
        except OSError:
            assert proc.poll() is None, "it did not start"
            time.sleep(0.05)
    raise AssertionError("it did not start")


def change(port: int, got: list) -> None:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
    try:
        conn.request("POST", "/change")
        r = conn.getresponse()
        got.append((r.status, r.read()))
    except OSError as e:
        got.append(e)
    except http.client.HTTPException as e:
        got.append(e)


@pytest.mark.parametrize("work, limit, finishes", [(1.5, 15, True), (12, 1, False)])
def test_a_stop_signal_waits_for_the_change_but_not_for_ever_and_takes_nothing_new(tmp_path, work, limit, finishes):
    proc, port = started(tmp_path, work, limit)
    try:
        got: list = []
        asked = threading.Thread(target=change, args=(port, got))
        asked.start()
        assert proc.stdout.readline().strip() == "at work"
        proc.send_signal(signal.SIGTERM)
        began = time.monotonic()
        time.sleep(0.5)
        assert proc.poll() is None
        with pytest.raises(OSError):
            socket.create_connection(("127.0.0.1", port), timeout=1)
        proc.wait(timeout=10)
        took = time.monotonic() - began
        asked.join(timeout=10)
        assert (got == [(200, b"changed")]) is finishes
        assert took < 6
    finally:
        proc.kill()
        proc.wait()


def test_the_limit_is_past_a_change_and_short_of_the_units_own(monkeypatch):
    monkeypatch.delenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", raising=False)
    assert work_timeout() < server.STOP_SECONDS < int(SERVICE["Service"]["TimeoutStopSec"][0])
    assert server.STOP_SECONDS < 90   # systemd's own default, which the installed console's unit leaves as it is


class Browser:
    """One HTTPS connection as a browser with an open page holds it: after its answer it reads nothing more, so it doesn't
    answer the server's goodbye (TLS close_notify) either."""

    def __init__(self, port: int, asks: str, small: bool = False) -> None:
        context = ssl.create_default_context()
        context.check_hostname, context.verify_mode = False, ssl.CERT_NONE
        plain = socket.socket()
        if small:   # a slow reader: little of the answer fits on the way
            plain.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
        plain.settimeout(20)
        plain.connect(("127.0.0.1", port))
        self.tls = context.wrap_socket(plain)
        self.tls.sendall(f"{asks} HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\n\r\n".encode())

    def answer(self, end: bytes) -> bytes:
        """Reads up to `end`, or to the end of the connection."""
        got = b""
        while not got.endswith(end) and (more := self.tls.recv(65536)):
            got += more
        return got


def stop_seconds(proc) -> float:
    began = time.monotonic()
    proc.wait(timeout=40)
    return time.monotonic() - began


@pytest.mark.parametrize("page_open, running", [(True, False), (False, True), (True, True)])
def test_an_open_page_does_not_hold_the_stop_and_a_running_change_is_still_answered(tmp_path, page_open, running):
    proc, port = started(tmp_path, 2.5, 15, https=True)
    try:
        if page_open:
            page = Browser(port, "GET /page")
            assert page.answer(b"x").endswith(b"\r\n\r\nx")
        if running:
            asked = Browser(port, "POST /change")
            assert "at work" in (line.strip() for line in proc.stdout)   # after the page's line in the log
        proc.send_signal(signal.SIGTERM)
        if running:
            assert asked.answer(b"changed").startswith(b"HTTP/1.1 200")   # longer at work than GOODBYE_SECONDS
        assert stop_seconds(proc) < 3
    finally:
        proc.kill()
        proc.wait()


def test_a_long_answer_reaches_a_slow_reader_whole_on_a_stop(tmp_path):
    proc, port = started(tmp_path, 0, 25, https=True)
    size = 12_000_000
    try:
        slow = Browser(port, f"GET /page?size={size}", small=True)
        time.sleep(0.5)
        proc.send_signal(signal.SIGTERM)
        time.sleep(server.GOODBYE_SECONDS + 1.5)
        assert proc.poll() is None   # most of it is still to be sent
        assert slow.answer(b"never").count(b"x") >= size
        assert stop_seconds(proc) < 3
    finally:
        proc.kill()
        proc.wait()
