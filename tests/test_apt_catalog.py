"""A console installed with apt asks no address for the tool list: not the built-in
list's "updates_from", not one somebody set. Its list is the packaged
catalog.json. A console run from a copy of the source fetches as before. Offline: every way out fails and is counted."""

from __future__ import annotations

import json
import socket
import sys
import threading
import urllib.request
from pathlib import Path

import pytest

from tidewater_console import apt, catalog
from tidewater_console.app import create_app
from tidewater_console.settings import load

KEY = b"k" * 40
PUBLISHED = json.loads(catalog.DEFAULT.read_text(encoding="utf-8"))["updates_from"]
OWN = "https://lists.example.test/plugins.json"
KITES = {"tools": [{"id": "kites", "name": "Kites", "what": "Kites.", "state": "available", "version": "9.9.9"}]}


@pytest.fixture
def by_apt(tmp_path, monkeypatch):
    home = tmp_path / "opt/tidewater/console"
    (home / "python").mkdir(parents=True)
    (home / "service.env").write_text("")
    monkeypatch.setattr(sys, "prefix", str(home / "python"))
    monkeypatch.setattr(apt, "version", lambda package: "")   # apt itself is not asked in these tests


@pytest.fixture
def calls(tmp_path, monkeypatch):
    """A client that fails on ANY call, and says what was asked: urllib's opener and the sockets under it."""
    asked: list[str] = []

    def opener_open(self, req, *a, **k):
        asked.append(req if isinstance(req, str) else req.full_url)
        raise OSError("no network in this test")

    def connect(*a, **k):
        asked.append(f"socket {a[-1] if a else k}")
        raise OSError("no network in this test")

    monkeypatch.setattr(urllib.request.OpenerDirector, "open", opener_open)
    monkeypatch.setattr(socket.socket, "connect", connect)
    monkeypatch.setattr(socket, "create_connection", connect)
    monkeypatch.setenv("HOME", str(tmp_path / "home"))   # the cache file's place
    return asked


def a_cache(tmp_path: Path, address: str) -> Path:
    """A list kept by an earlier version that did fetch, with the note of where it came from."""
    cache = tmp_path / "home/.cache/tidewater-console/plugins.json"
    cache.parent.mkdir(parents=True)
    cache.write_text(json.dumps(KITES))
    cache.with_name(cache.name + ".from").write_text(address + "\n")
    return cache


def console(tmp_path: Path, start: bool = True, **more: str):
    (tmp_path / "web").mkdir(exist_ok=True)
    (tmp_path / "web" / "index.html").write_text("<html>app</html>")
    settings = load({"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on",
                     "TIDEWATER_CONSOLE_URL": "https://console.test",
                     "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"),
                     "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path / "web"), **more})
    assert not settings.sample   # a live console: sample mode never fetched
    return create_app(settings, key=KEY, folder=tmp_path / "plugins.d", start_catalog=start)


def tool_list_threads() -> int:
    return sum(t.name == "tool-list" for t in threading.enumerate())


# ------------------------------------------------------------------ the console


@pytest.mark.parametrize("more", [{}, {"TIDEWATER_CONSOLE_CATALOG_URL": OWN}], ids=["built-in address", "an address somebody set"])
def test_an_apt_console_asks_no_address_for_the_list(tmp_path, by_apt, calls, more):
    cache = a_cache(tmp_path, more.get("TIDEWATER_CONSOLE_CATALOG_URL", PUBLISHED))
    before = tool_list_threads()
    tools = console(tmp_path, **more).state.catalog   # started as the service starts it: the daily checks too
    assert tools.url == "" and tool_list_threads() == before
    assert tools.refresh() is False and tools.refresh(force=True) is False
    assert calls == []
    # The packaged list is the list; the copy an earlier version fetched is not read, and stays as it was.
    assert tools.tools == catalog.load() and (tools.source, tools.checked_at) == ("built-in", None)
    assert json.loads(cache.read_text()) == KITES


def test_an_apt_console_still_shows_the_installed_and_the_coming_tools(tmp_path, by_apt, calls):
    tools = console(tmp_path).state.catalog
    rows = catalog.with_states(catalog.for_apt(tools.tools, apt.version), {"s3": "ok"}, {"s3": "0.8.0"})
    states = {r["id"]: r["state"] for r in rows}
    assert states["s3"] == "installed" and "coming" in states.values()
    assert sorted(states) == sorted(e["id"] for e in catalog.load() if catalog.is_offered(e["id"]) or e["state"] == "coming") and calls == []


def test_a_console_from_source_fetches_as_before(tmp_path, calls):
    assert not apt.installed()
    tools = console(tmp_path, start=False).state.catalog   # not started: no daily thread left behind by a test
    assert tools.url == PUBLISHED
    assert tools.refresh(force=True) is False        # asked, and this test's client fails
    assert calls == [PUBLISHED] and tools.source == "built-in, not reached"
    own = console(tmp_path, start=False, TIDEWATER_CONSOLE_CATALOG_URL=OWN).state.catalog
    own.refresh(force=True)
    assert own.url == OWN and calls == [PUBLISHED, OWN]


def test_a_console_from_source_still_reads_its_kept_copy(tmp_path, calls):
    a_cache(tmp_path, PUBLISHED)
    tools = console(tmp_path, start=False).state.catalog
    assert [e["id"] for e in tools.online] == ["kites"] and tools.source == "published" and calls == []
