"""A tool turned on, off for now, connected again or disconnected: its lists go to Costs and Catalog at once, in the background, and
once more when the tool has read for the first time. Offline: made-up tools."""

from __future__ import annotations

import json
import threading
from typing import Any
from urllib.parse import urlsplit

import pytest

from fake_idp import FakeClock, FakeIdP
from test_no_role import ask, tab
from test_unused import plug
from tidewater_console.app import create_app
from tidewater_console.plugins import unused
from tidewater_console.plugins.client import TURNS_OFF, TURNS_ON, Caller, PluginError
from tidewater_console.settings import load

SENDERS = ("harbor", "orchard")
SAM = {"id": "sam", "name": "Sam", "roles": ["edw_admin"]}
FIRST, SECOND = "2026-12-24T07:00:00+00:00", "2026-12-24T08:00:00+00:00"


class Tools:
    """Costs, Catalog and two tools with both lists. read: {tool: (state, read_at)}; turn: the answer to a setup call."""

    def __init__(self) -> None:
        self.read: dict[str, tuple[str, str | None]] = {t: ("ok", FIRST) for t in SENDERS}
        self.turn: tuple[int, Any] = (200, {"saved": True})
        self.no_list: set[str] = set()
        self.asked: list[tuple[str, str, str]] = []
        self.brought = threading.Event()

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        u = urlsplit(url)
        tool = u.hostname.split(".")[0]
        if u.path == "/v1/plugin.json":
            return 200, json.dumps({"contract": "v1", "id": tool, "name": tool.title(), "version": "1.0.0", "tabs": [tab("boats")]}).encode()
        self.asked.append((tool, method, u.path))
        if u.path.startswith("/v1/setup/"):
            return self.turn[0], json.dumps(self.turn[1]).encode()
        if method == "POST":
            self.brought.set()
            return 200, b'{"status": "done", "refused": {}}'
        if tool not in SENDERS or tool in self.no_list:
            return 404, b"{}"
        state, at = self.read[tool]
        return 200, json.dumps({"from": tool, "state": state, "words": "", "read_at": at, "next": None, "things": []}).encode()

    def gets(self, path: str) -> list[str]:
        return [t for t, m, p in self.asked if (m, p) == ("GET", path)]


@pytest.fixture()
def world(tmp_path):
    folder, tools = tmp_path / "plugins.d", Tools()
    folder.mkdir()
    for name in ("ledger", "catalog", *SENDERS):
        plug(folder, name)
    settings = load({**FakeIdP(FakeClock()).env(), "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"),
                     "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_TAGS_FILE": str(tmp_path / "tags.toml"),
                     "TIDEWATER_CONSOLE_NAMING_FILE": str(tmp_path / "naming.toml")})
    app = create_app(settings, key=b"n" * 40, folder=folder, caller=Caller(tools, timeout=1))
    now = [0.0]
    both = (app.state.unused, app.state.catalog_lists)
    for b in both:
        b.clock = lambda: now[0]
        b.person = {**b.person, "roles": [settings.team_role]}
        assert b.look() is True and b.look() is False
    app.state.unused.caller.tool_role = lambda person, tool: "admin"
    tools.asked.clear()
    return app, tools, now, both


def turn(app, path: str, tool: str = "harbor") -> None:
    app.state.unused.caller.call(app.state.plugins.get(tool).registration, "POST", path, SAM, {})


@pytest.mark.parametrize("path", TURNS_ON + TURNS_OFF)
def test_each_turn_brings_both_lists_in_a_moment_not_in_an_hour(world, path):
    app, tools, now, both = world
    turn(app, path)
    assert tools.gets("/v1/unused") == tools.gets("/v1/catalog") == []  # the press itself waits for no list
    assert [b.look() for b in both] == [False, False]
    now[0] += unused.SETTLE_SECONDS
    assert [b.look() for b in both] == [True, True] and [b.look() for b in both] == [False, False]
    assert ("ledger", "POST", "/v1/unused") in tools.asked and ("catalog", "POST", "/v1/catalog") in tools.asked


def test_several_changes_in_a_row_make_one_round(world):
    app, tools, now, both = world
    for path, tool in ((TURNS_ON[0], "harbor"), (TURNS_OFF[0], "orchard"), (TURNS_ON[2], "orchard")):
        turn(app, path, tool)
        now[0] += unused.SETTLE_SECONDS - 1
        assert [b.look() for b in both] == [False, False]
    now[0] += 1
    assert [b.look() for b in both] == [True, True] and [b.look() for b in both] == [False, False]


def test_once_more_when_the_first_reading_is_done_and_then_no_more(world):
    app, tools, now, both = world
    tools.read["harbor"] = ("never", None)
    turn(app, TURNS_ON[0])
    now[0] += unused.SETTLE_SECONDS
    assert [b.look() for b in both] == [True, True]
    tools.asked.clear()
    now[0] += unused.READ_LOOK_SECONDS
    assert [b.look() for b in both] == [False, False]
    assert tools.asked == [("harbor", "GET", "/v1/unused"), ("harbor", "GET", "/v1/catalog")]  # that tool alone, and nothing brought
    tools.read["harbor"] = ("ok", SECOND)
    assert [b.look() for b in both] == [False, False]  # not asked at every look
    now[0] += unused.READ_LOOK_SECONDS
    assert [b.look() for b in both] == [True, True]
    tools.asked.clear()
    tools.read["harbor"] = ("ok", "2026-12-24T09:00:00+00:00")
    now[0] += unused.READ_LOOK_SECONDS
    assert [b.look() for b in both] == [False, False] and tools.asked == []


def test_a_first_reading_that_failed_is_brought_and_the_next_one_too(world):
    app, tools, now, both = world
    tools.read["harbor"] = ("never", None)
    turn(app, TURNS_ON[1])
    now[0] += unused.SETTLE_SECONDS
    assert both[1].look() is True
    for read in (("failed", None), ("ok", SECOND)):
        tools.read["harbor"] = read
        now[0] += unused.READ_LOOK_SECONDS
        assert both[1].look() is True


@pytest.mark.parametrize("why", ["off again", "no list", "too long"])
def test_the_waiting_for_a_first_reading_ends(world, why):
    app, tools, now, both = world
    tools.read["harbor"] = ("never", None)
    if why == "no list":
        tools.no_list.add("harbor")
    turn(app, TURNS_ON[0])
    if why == "off again":
        turn(app, TURNS_OFF[1])
    now[0] += unused.SETTLE_SECONDS
    assert both[1].look() is True
    now[0] += unused.READ_WAIT_SECONDS if why == "too long" else unused.READ_LOOK_SECONDS
    assert both[1].look() is False
    tools.asked.clear()
    now[0] += unused.READ_LOOK_SECONDS
    assert both[1].look() is False and tools.asked == []


def test_a_refusal_starts_nothing_and_a_lost_answer_does(world):
    app, tools, now, both = world
    tools.turn = (422, {"message": "Not this one."})
    with pytest.raises(PluginError):
        turn(app, TURNS_ON[0])
    now[0] += unused.SETTLE_SECONDS
    assert [b.look() for b in both] == [False, False]
    tools.turn = (500, {})
    with pytest.raises(PluginError):
        turn(app, TURNS_OFF[1])
    now[0] += unused.SETTLE_SECONDS
    assert [b.look() for b in both] == [True, True]


def test_a_page_and_the_other_setup_calls_start_nothing(world):
    app, tools, now, both = world
    ask(app, [app.state.settings.team_role], "GET", "/api/v1/plugins/harbor/pages/boats")
    for call in ("page/test", "page/parse", "connect/where", "connect/test"):
        turn(app, "/v1/setup/" + call)
    now[0] += unused.SETTLE_SECONDS
    assert [b.look() for b in both] == [False, False]


def test_the_consoles_own_thread_wakes_for_it(world, monkeypatch):
    app, tools, _, both = world
    monkeypatch.setattr(unused, "SETTLE_SECONDS", 0.05)
    bringer = both[1]
    bringer.clock = unused.time.monotonic
    bringer._next = bringer.clock() + unused.EVERY_SECONDS
    tools.brought.clear()
    bringer.start()
    assert not tools.brought.wait(0.2)
    turn(app, TURNS_ON[0])
    assert tools.brought.wait(5)  # long before the next look, 15 seconds on
