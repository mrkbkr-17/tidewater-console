"""The console started on demand and stopped when idle (tidewater_console/on_demand.py; the sample copy,
packaging/sample/). Offline: the one real start listens on this machine only, on a port the system picks."""

from __future__ import annotations

import asyncio
import http.client
import json
import os
import socket
import subprocess
import sys
from pathlib import Path

import pytest

from tidewater_console import __main__ as entry, app as app_mod, on_demand as D
from tidewater_console.settings import Settings, SettingsError

ROOT = Path(__file__).resolve().parent.parent
SAMPLE, LIVE = Settings(), Settings(mode="live")


# ------------------------------------------------------------------ the handed-over socket


@pytest.mark.parametrize("env, want", [
    ({}, None),
    ({"LISTEN_FDS": "1"}, None),                              # meant for nobody
    ({"LISTEN_PID": "4242", "LISTEN_FDS": "1"}, 3),
    ({"LISTEN_PID": "4243", "LISTEN_FDS": "1"}, None),        # meant for another process (left in the environment)
    ({"LISTEN_PID": "4242", "LISTEN_FDS": "0"}, None),
    ({"LISTEN_PID": "4242", "LISTEN_FDS": "many"}, None),
    ({"LISTEN_PID": "me", "LISTEN_FDS": "1"}, None),
])
def test_the_socket_systemd_hands_over_is_taken_only_by_the_process_it_is_meant_for(env, want):
    assert D.listen_fd(env, pid=4242) == want


def test_two_handed_over_sockets_are_refused_in_plain_words():
    with pytest.raises(SettingsError, match="handed 2 sockets"):
        D.listen_fd({"LISTEN_PID": str(os.getpid()), "LISTEN_FDS": "2"})


# ------------------------------------------------------------------ the setting


def test_idle_stop_is_off_unless_set_and_reads_minutes():
    assert D.idle_seconds({}, SAMPLE) == 0 and D.idle_seconds({D.SETTING: " "}, LIVE) == 0
    assert D.idle_seconds({D.SETTING: "15"}, SAMPLE) == 900
    assert D.idle_seconds({D.SETTING: "0.5"}, SAMPLE) == 30


@pytest.mark.parametrize("raw", ["0", "-1", "soon", "nan", "inf", "1441"])
def test_a_wrong_idle_time_stops_the_start(raw):
    with pytest.raises(SettingsError, match="number of minutes above 0"):
        D.idle_seconds({D.SETTING: raw}, SAMPLE)


def test_a_real_console_never_stops_by_itself():
    with pytest.raises(SettingsError, match="sample console only"):
        D.idle_seconds({D.SETTING: "15"}, LIVE)


# ------------------------------------------------------------------ the idle watch, on a clock of the test's own


class Clock:
    now = 100.0

    def __call__(self) -> float:
        return self.now


def idle(seconds=60.0):
    clock, stops = Clock(), []
    gate = asyncio.Event()

    async def app(scope, receive, send):
        if scope["type"] == "http":
            await gate.wait()

    return D.Idle(app, seconds, lambda: stops.append(clock.now), clock), clock, stops, gate


def test_it_stops_once_after_the_idle_time_and_not_before():
    watch, clock, stops, _ = idle()
    clock.now += 59
    assert not watch.check() and stops == []
    clock.now += 1
    assert watch.check() and watch.check() and stops == [160.0]


def test_a_request_at_work_keeps_it_up_and_its_end_starts_the_wait_again():
    async def go():
        watch, clock, stops, gate = idle()
        long_one = asyncio.create_task(watch({"type": "http"}, None, None))
        await asyncio.sleep(0)
        clock.now += 600                      # ten minutes into one request (a long answer): still at work
        assert watch.at_work == 1 and not watch.check() and watch.due() == 60
        gate.set()
        await long_one
        assert watch.at_work == 0 and not watch.check()   # the wait starts at the request's end
        clock.now += 59
        assert not watch.check()
        clock.now += 1
        assert watch.check() and stops == [760.0]
        watch.watcher.cancel()
    asyncio.run(go())


def test_a_request_that_fails_still_counts_as_ended():
    async def go():
        async def broken(scope, receive, send):
            raise RuntimeError("no")
        watch = D.Idle(broken, 60, lambda: None, Clock())
        with pytest.raises(RuntimeError):
            await watch({"type": "http"}, None, None)
        assert watch.at_work == 0
        watch.watcher.cancel()
    asyncio.run(go())


def test_the_watch_starts_with_the_server_and_stops_it_when_nobody_ever_asks():
    async def go():
        stops = []

        async def app(scope, receive, send):
            pass
        watch = D.Idle(app, 0.05, lambda: stops.append(True))
        await watch({"type": "lifespan"}, None, None)      # the server's own first call: no request yet
        assert watch.at_work == 0 and stops == []
        await asyncio.wait_for(watch.watcher, 5)
        assert stops == [True]
    asyncio.run(go())


# ------------------------------------------------------------------ how the console is started


class FakeServer:
    made: list["FakeServer"] = []

    def __init__(self, config):
        self.config, self.should_exit, self.ran = config, False, False
        FakeServer.made.append(self)

    def run(self):
        self.ran = True


@pytest.fixture
def started(monkeypatch, tmp_path):
    FakeServer.made = []
    ran = []
    monkeypatch.setattr(entry.uvicorn, "Server", FakeServer)
    monkeypatch.setattr(entry.uvicorn, "Config", lambda target, **kw: {"target": target, **kw})
    monkeypatch.setattr(entry.uvicorn, "run", lambda target, **kw: ran.append(kw))
    monkeypatch.setattr(sys, "argv", ["tidewater-console"])
    monkeypatch.setattr(D, "stop", None)
    for k in [k for k in os.environ if k.startswith(("AWS_", "TIDEWATER_", "LISTEN_"))]:
        monkeypatch.delenv(k)
    monkeypatch.setenv("TIDEWATER_CONSOLE_SESSION_KEY_FILE", str(tmp_path / "session.key"))
    return ran


def test_without_a_socket_or_an_idle_time_the_console_starts_as_it_always_did(started):
    entry.main()
    assert len(started) == 1 and started[0]["port"] == 21090 and started[0]["host"] == "127.0.0.1"
    assert started[0]["proxy_headers"] is False   # no url is set, so no proxy says who is calling
    assert FakeServer.made == [] and D.stop is None


def test_on_a_handed_over_socket_it_opens_none_of_its_own(started, monkeypatch):
    monkeypatch.setenv("LISTEN_PID", str(os.getpid()))
    monkeypatch.setenv("LISTEN_FDS", "1")
    monkeypatch.setenv(D.SETTING, "15")
    entry.main()
    (server,) = FakeServer.made
    assert started == [] and server.ran
    assert server.config["fd"] == 3 and "host" not in server.config and "port" not in server.config
    assert "ssl_certfile" not in server.config and server.config["proxy_headers"] is False
    D.stop()                                   # what the idle watch calls: the server's own way to stop cleanly
    assert server.should_exit is True


def test_an_idle_time_alone_keeps_the_usual_address(started, monkeypatch):
    monkeypatch.setenv(D.SETTING, "15")
    monkeypatch.setenv("TIDEWATER_CONSOLE_PORT", "21555")
    entry.main()
    (server,) = FakeServer.made
    assert server.config["port"] == 21555 and server.config["host"] == "127.0.0.1" and "fd" not in server.config
    assert server.config["proxy_headers"] is False


def test_a_wrong_idle_time_is_said_in_plain_words_and_nothing_starts(started, monkeypatch):
    monkeypatch.setenv(D.SETTING, "soon")
    with pytest.raises(SystemExit) as stop:
        entry.main()
    assert "number of minutes above 0" in str(stop.value) and started == [] and FakeServer.made == []


def test_the_factory_adds_the_idle_watch_only_when_asked_and_only_under_a_server_it_can_stop(monkeypatch, tmp_path):
    class App:
        def __init__(self):
            self.state = type("State", (), {"settings": SAMPLE})()
            self.added = []

        def add_middleware(self, kind, **kw):
            self.added.append((kind, kw))

    monkeypatch.setattr(app_mod, "create_app", lambda **kw: App())
    monkeypatch.setattr(app_mod.settings_file, "started", app_mod.settings_file.Started())
    monkeypatch.delenv(D.SETTING, raising=False)
    stop = lambda: None  # noqa: E731
    monkeypatch.setattr(D, "stop", stop)
    assert app_mod.app_factory().added == []
    monkeypatch.setenv(D.SETTING, "2")
    assert app_mod.app_factory().added == [(D.Idle, {"seconds": 120.0, "stop": stop})]
    monkeypatch.setattr(D, "stop", None)
    assert app_mod.app_factory().added == []


# ------------------------------------------------------------------ one real start


def test_a_real_start_on_a_handed_over_socket_serves_and_stops_itself_when_idle(tmp_path):
    """As systemd does it: the test holds the listening socket, starts the console with it as file 3, asks one
    address, then asks nothing. The console stops by itself with status 0 and the socket is still the test's."""
    listening = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    listening.bind(("127.0.0.1", 0))
    listening.listen(16)
    port = listening.getsockname()[1]
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<!doctype html><title>console</title>")
    home = tmp_path / "home"
    home.mkdir()
    env = {"PATH": os.environ["PATH"], "HOME": str(home), "PYTHONPATH": str(ROOT), "LISTEN_FDS": "1",
           "TIDEWATER_CONSOLE_MODE": "sample", "TIDEWATER_CONSOLE_SAMPLE_TOOL": "off",
           "TIDEWATER_CONSOLE_WEB_DIR": str(dist), "TIDEWATER_CONSOLE_UPDATE_CHECK": "off",
           "TIDEWATER_CONSOLE_PORT": "21190",                  # not the port it serves on: the socket decides
           "TIDEWATER_CONSOLE_SESSION_KEY_FILE": str(home / "session.key"),
           D.SETTING: "0.03"}                                  # about two seconds
    start = ("import os, sys; os.dup2(int(sys.argv[1]), 3, inheritable=True); os.environ['LISTEN_PID'] = str(os.getpid()); "
             "os.execv(sys.executable, [sys.executable, '-m', 'tidewater_console'])")
    console = subprocess.Popen([sys.executable, "-c", start, str(listening.fileno())], env=env, cwd=tmp_path,
                               pass_fds=[listening.fileno()], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        ask = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
        ask.request("GET", "/healthz")
        answer = ask.getresponse()
        assert answer.status == 200 and json.loads(answer.read())["mode"] == "sample"
        ask.close()
        assert console.wait(timeout=30) == 0, "it must stop by itself, cleanly"
    finally:
        if console.poll() is None:
            console.kill()
        said = console.communicate()[0].decode(errors="replace")
    assert "Traceback" not in said, said
    assert not (home / ".config").exists()   # nothing kept in a home folder but the key it was told to make there
    # The socket never was the console's: the next visit is still taken (systemd would start the console again).
    again = socket.create_connection(("127.0.0.1", port), timeout=5)
    again.close()
    listening.close()
