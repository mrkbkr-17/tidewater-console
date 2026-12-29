"""Each tool's list of what nobody uses, brought to Costs by the console itself. Above all:
no browser reaches either address, whoever asks, and a tool never learns of another. Offline: made-up tools and people."""

from __future__ import annotations

import base64
import json
import logging
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest

from fake_idp import FakeClock, FakeIdP
from test_no_role import FILLED, ask, every_route, tab
from tidewater_console.app import create_app
from tidewater_console.plugins import unused
from tidewater_console.plugins.client import PERSON_HEADER, Caller, PluginError
from tidewater_console.settings import load

PATH = "/v1/unused"
TOOLS = ("ledger", "harbor", "orchard", "quarry")
SECRET_NAME = "boat-nobody-sails"


def a_list(sender: str, name: str = SECRET_NAME) -> dict[str, Any]:
    return {"from": sender, "state": "ok", "words": "", "read_at": "2026-12-24T07:00:00+00:00", "things": [{"id": f"{sender}:1", "name": name}]}


class Tools:
    """Four made-up tools behind one transport: what each was asked, and what it says to /v1/unused."""

    def __init__(self) -> None:
        self.asked: list[tuple[str, str, str, dict[str, str], bytes | None]] = []
        self.says: dict[str, tuple[int, Any]] = {"harbor": (200, a_list("harbor")), "orchard": (200, a_list("orchard")),
                                                 "quarry": (404, {"message": "not found"}), "ledger": (200, {"status": "done", "refused": {}})}

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        parts = urlsplit(url)
        tool = parts.hostname.split(".")[0]
        if parts.path == "/v1/plugin.json":
            return 200, json.dumps({"contract": "v1", "id": tool, "name": tool.title(), "version": "1.0.0",
                                    "tabs": [tab("boats"), tab("talk", "chat")]}).encode()
        self.asked.append((tool, method, parts.path, headers, body))
        if parts.path == PATH:
            status, doc = self.says[tool]
            return status, json.dumps(doc).encode()
        return 200, json.dumps({"kind": "summary", "title": "Boats", "status": "done", "items": [], "agents": [], "values": {}}).encode()

    def unused(self, *tools: str) -> list[tuple[str, str]]:
        return [(t, m) for t, m, path, _, _ in self.asked if path == PATH and (not tools or t in tools)]

    def bodies(self) -> list[dict[str, Any]]:
        return [json.loads(b) for t, _, path, _, b in self.asked if t == "ledger" and path == PATH and b]


def plug(folder: Path, name: str) -> None:
    token = folder.parent / f"{name}.token"
    token.write_text(f"made-up-token-{name}-" + "h" * 40)
    token.chmod(0o600)
    (folder / f"{name}.json").write_text(json.dumps({"id": name, "base_url": f"http://{name}.test", "token_file": str(token)}))


@pytest.fixture()
def world(tmp_path):
    folder, tools = tmp_path / "plugins.d", Tools()
    folder.mkdir()
    for name in TOOLS:
        plug(folder, name)
    settings = load({**FakeIdP(FakeClock()).env(), "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"),
                     "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_TAGS_FILE": str(tmp_path / "tags.toml"),
                     "TIDEWATER_CONSOLE_NAMING_FILE": str(tmp_path / "naming.toml")})
    app = create_app(settings, key=b"n" * 40, folder=folder, caller=Caller(tools, timeout=1))
    return app, tools, folder


def test_every_list_goes_to_costs_unchanged_and_a_tool_without_one_is_left_out(world):
    app, tools, _ = world
    assert app.state.unused.round() is True
    assert sorted(tools.unused()) == [("harbor", "GET"), ("ledger", "POST"), ("orchard", "GET"), ("quarry", "GET")]
    assert tools.bodies() == [{"plugged": ["harbor", "orchard"], "lists": [
        {"tool": "harbor", "name": "Harbor", "list": a_list("harbor")}, {"tool": "orchard", "name": "Orchard", "list": a_list("orchard")}]}]
    claims = [json.loads(base64.urlsafe_b64decode(h[PERSON_HEADER].split(".")[1] + "==")) for _, _, p, h, _ in tools.asked if p == PATH]
    # As that tool's admin, the one role each tool knows: the console's own old team role is refused there.
    assert all(c["team"] is True and c["roles"] == ["admin"] and c["sub"] == "console" for c in claims) and {c["aud"] for c in claims} == set(TOOLS)


def test_a_tool_is_told_of_no_other_tool(world):
    app, tools, _ = world
    app.state.unused.round()
    for tool, _, path, headers, body in tools.asked:
        if tool == "ledger":
            continue
        claims = base64.urlsafe_b64decode(headers[PERSON_HEADER].split(".")[1] + "==").decode()
        told = " ".join([path, claims, *(f"{k}: {v}" for k, v in headers.items() if k != PERSON_HEADER), str(body)]).lower()
        assert body is None and not [other for other in TOOLS if other != tool and other in told]


def test_no_route_reaches_either_address_whoever_asks(world):
    app, tools, _ = world
    odd = ["unused", "../unused", "%2e%2e/unused", "..%2funused", "%2e%2e%2funused", "boats/../../unused", "%75nused", "/v1/unused", "..\\unused"]
    ways = [(m, path.replace("harbor", tool)) for m, _, path in every_route(app) for tool in ("harbor", "ledger")]
    for m, route, _ in every_route(app):
        for name in [n for n in FILLED if n in route and n != "{pid}"]:
            for tool in ("harbor", "ledger"):
                for value in odd:
                    path = route.replace(name, value).replace("{pid}", tool)
                    for other, filled in FILLED.items():
                        path = path.replace(other, filled)
                    ways.append((m, path))
    ways += [(m, f"/api/v1/plugins/{t}/unused") for m in ("GET", "POST", "PUT") for t in ("harbor", "ledger")]
    ways += [(m, p) for m in ("GET", "POST") for p in (PATH, "/api/v1/unused", "/api/v1/plugins/pages?ask=harbor/pages/../unused")]
    team = app.state.settings.team_role
    for roles in ([team], ["reader"], []):
        for m, path in ways:
            r = ask(app, roles, m, path, **({} if m == "GET" else {"json": {"plugged": [], "lists": []}}))
            assert SECRET_NAME not in r.text, (m, path)
    assert len(tools.asked) > 20 and tools.unused() == []


@pytest.mark.parametrize("path", [PATH, PATH + "?a=1", "/v1/%75nused", "/v1/unuse%64"])
@pytest.mark.parametrize("method", ["GET", "POST"])
def test_the_call_every_route_makes_refuses_the_address(path, method):
    tools = Tools()
    with pytest.raises(PluginError) as e:
        Caller(tools, timeout=1).call({"id": "harbor", "base_url": "http://harbor.test"}, method, path, None)
    assert e.value.status == 404 and tools.asked == []


def test_only_the_timer_uses_the_way_in():
    here = Path(unused.__file__).parent.parent
    users = [p.name for p in here.rglob("*.py") if ".unused(" in p.read_text(encoding="utf-8")]
    assert users == ["unused.py"]


def test_a_silent_tool_stays_plugged_and_is_tried_again_sooner(world):
    app, tools, _ = world
    tools.says["orchard"] = (500, {"message": "it broke"})
    assert app.state.unused.round() is False
    assert tools.bodies()[0]["plugged"] == ["harbor", "orchard"] and [x["tool"] for x in tools.bodies()[0]["lists"]] == ["harbor"]


def test_on_time_and_when_a_tool_is_plugged_in_or_out_not_when_a_page_opens(world):
    app, tools, folder = world
    bringer, now = app.state.unused, [0.0]
    bringer.clock = lambda: now[0]
    assert bringer.look() is True and bringer.look() is False
    ask(app, [app.state.settings.team_role], "GET", "/api/v1/plugins/ledger/pages/boats")
    now[0] = unused.EVERY_SECONDS - 1
    assert bringer.look() is False
    (folder / "orchard.json").unlink()
    assert bringer.look() is True and tools.bodies()[-1]["plugged"] == ["harbor"]
    now[0] += unused.EVERY_SECONDS
    assert bringer.look() is True and bringer.look() is False
    tools.says["harbor"] = (503, {})
    now[0] += unused.EVERY_SECONDS
    assert bringer.look() is True
    now[0] += unused.AGAIN_SECONDS
    assert bringer.look() is True


def test_a_press_on_try_again_makes_one_round_however_often_it_is_pressed(world):
    app, tools, _ = world
    bringer, now, again = app.state.unused, [0.0], "/api/v1/plugins/ledger/lists/again"
    bringer.clock = lambda: now[0]
    team = app.state.settings.team_role
    assert bringer.look() is True and bringer.look() is False
    now[0], before = 100.0, len(tools.unused())
    for _ in range(3):
        r = ask(app, [team], "POST", again, json={})
        assert r.status_code == 200 and r.json() == {"status": "asked"}
    assert len(tools.unused()) == before                          # the press asks no tool: the console's own thread does
    assert bringer.look() is True and bringer.look() is False and len(tools.unused()) > before
    ask(app, [team], "POST", again, json={})                     # pressed again at once: not before PRESS_SECONDS are over
    assert bringer.look() is False
    now[0] += unused.PRESS_SECONDS
    assert bringer.look() is True and bringer.look() is False


def test_only_an_admin_asks_the_tools_again(world):
    app, _, _ = world
    team, again = app.state.settings.team_role, "/api/v1/plugins/ledger/lists/again"
    assert ask(app, ["reader"], "POST", again, json={}).status_code in (401, 404)   # no admin
    assert ask(app, [team], "POST", "/api/v1/plugins/harbor/lists/again", json={}).status_code == 404
    assert app.state.unused._soon is None
    assert ask(app, [team], "POST", again, json={}).status_code == 200 and app.state.unused._soon is not None


def test_without_costs_no_tool_is_asked(world):
    app, tools, folder = world
    (folder / "ledger.json").unlink()
    assert app.state.unused.round() is True and tools.unused() == []


def test_large_lists_go_one_a_call_always_with_every_id(world, monkeypatch):
    app, tools, _ = world
    monkeypatch.setattr(unused, "MAX_BODY", 700)
    tools.says["harbor"] = (200, a_list("harbor", "é" * 150))
    tools.says["orchard"] = (200, a_list("orchard", "o" * 300))
    app.state.unused.round()
    assert [([x["tool"] for x in b["lists"]], b["plugged"]) for b in tools.bodies()] == [
        (["harbor"], ["harbor", "orchard"]), (["orchard"], ["harbor", "orchard"])]
    assert all(len(b) <= 700 for t, _, p, _, b in tools.asked if t == "ledger" and p == PATH)
    tools.asked.clear()
    tools.says["harbor"] = (200, a_list("harbor", "e" * 900))   # never fits: left out, the other still goes
    app.state.unused.round()
    assert [([x["tool"] for x in b["lists"]], b["plugged"]) for b in tools.bodies()] == [(["orchard"], ["harbor", "orchard"])]


def test_what_costs_refused_is_logged_once_and_no_name_of_a_thing(world, caplog):
    app, tools, _ = world
    tools.says["ledger"] = (200, {"status": "done", "refused": {"harbor": "This list was not taken: thing 1 has no kind."}})
    with caplog.at_level(logging.INFO):
        app.state.unused.round()
        app.state.unused.round()
    lines = [r.getMessage() for r in caplog.records if "did not take" in r.getMessage()]
    assert lines == ["Ledger did not take harbor's list: This list was not taken: thing 1 has no kind."]
    assert SECRET_NAME not in caplog.text


def test_a_costs_tool_that_is_older_is_not_asked_again_soon(world):
    app, tools, _ = world
    tools.says["ledger"] = (404, {"message": "not found"})
    assert app.state.unused.round() is True
