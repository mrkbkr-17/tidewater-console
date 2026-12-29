"""Each tool's list of what it looks after, brought to Catalog by the console itself.
Above all: no browser reaches the address, whoever asks, and nothing of a list is logged. Offline: made-up tools and people."""

from __future__ import annotations

import base64
import json
import logging
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, urlsplit

import pytest

from fake_idp import FakeClock, FakeIdP
from test_no_role import FILLED, ask, every_route, tab
from test_unused import plug
from tidewater_console.app import create_app
from tidewater_console.plugins import catalog_lists
from tidewater_console.plugins.client import PERSON_HEADER, Caller, PluginError
from tidewater_console.settings import load

PATH = "/v1/catalog"
TOOLS = ("catalog", "harbor", "orchard", "quarry")
SECRET_NAME = "boats.nobody_may_see"
READ_AT = "2026-12-24T07:00:00+00:00"


def a_part(sender: str, n: int = 1, of: int = 1, name: str = SECRET_NAME, read_at: str = READ_AT) -> dict[str, Any]:
    table = {"id": f"{sender}:{n}", "kind": "table", "name": name, "place": "north", "description": None, "owner": "Robin Reed",
             "rows": 48213, "bytes": None, "facts": [], "columns": [["id", "bigint", None]], "use": None, "url": f"/p/{sender}/tables"}
    return {"from": sender, "state": "ok", "words": "", "read_at": read_at, "next": f"p {n + 1}&" if n < of else None, "things": [table]}


def parts(sender: str, of: int, **more: Any) -> list[tuple[int, Any]]:
    return [(200, a_part(sender, n, of, **more)) for n in range(1, of + 1)]


class Tools:
    """Made-up tools behind one transport. says: each tool's answers to GET, in turn; the last one stays."""

    def __init__(self) -> None:
        self.asked: list[tuple[str, str, str, str | None, dict[str, str], bytes | None]] = []
        self.says: dict[str, list[tuple[int, Any]]] = {"harbor": parts("harbor", 1), "orchard": parts("orchard", 1),
                                                       "quarry": [(404, {"message": "not found"})]}
        self.catalog: Any = lambda body: (200, {"status": "done"})

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        u = urlsplit(url)
        tool = u.hostname.split(".")[0]
        if u.path == "/v1/plugin.json":
            return 200, json.dumps({"contract": "v1", "id": tool, "name": tool.title(), "version": "1.0.0",
                                    "tabs": [tab("boats"), tab("talk", "chat")]}).encode()
        self.asked.append((tool, method, u.path, parse_qs(u.query).get("after", [None])[0], headers, body))
        if u.path != PATH:
            return 200, json.dumps({"kind": "summary", "title": "Boats", "status": "done", "items": [], "agents": [], "values": {}}).encode()
        if method == "POST":
            status, doc = self.catalog(json.loads(body))
        else:
            status, doc = self.says[tool].pop(0) if len(self.says[tool]) > 1 else self.says[tool][0]
        return status, json.dumps(doc).encode()

    def gets(self, tool: str) -> list[str | None]:
        return [after for t, m, path, after, _, _ in self.asked if (t, m, path) == (tool, "GET", PATH)]

    def bodies(self, tool: str | None = None) -> list[dict[str, Any]]:
        all_ = [json.loads(b) for t, m, path, _, _, b in self.asked if (t, m, path) == ("catalog", "POST", PATH)]
        return [b for b in all_ if tool is None or b.get("tool") == tool]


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


def test_three_parts_go_on_one_by_one_unchanged_and_only_the_last_says_so(world):
    app, tools, _ = world
    tools.says["harbor"] = parts("harbor", 3)
    assert app.state.catalog_lists.round() is True
    assert tools.gets("harbor") == [None, "p 2&", "p 3&"] and tools.gets("catalog") == []
    sent = tools.bodies("harbor")
    assert [b["part"] for b in sent] == [a_part("harbor", n, 3) for n in (1, 2, 3)]
    assert [b["last"] for b in sent] == [False, False, True]
    assert len({b["round"] for b in sent}) == 1 and sent[0]["round"] != tools.bodies("orchard")[0]["round"]
    assert set(sent[0]) == {"plugged", "tool", "name", "round", "last", "part"} and sent[0]["name"] == "Harbor"
    assert all(b["plugged"] == ["harbor", "orchard"] for b in tools.bodies())  # quarry said 404: it has no list
    claims = [json.loads(base64.urlsafe_b64decode(h[PERSON_HEADER].split(".")[1] + "==")) for _, _, p, _, h, _ in tools.asked if p == PATH]
    assert all(c["team"] is True and c["sub"] == "console" for c in claims)


def test_a_tool_that_fails_halfway_never_says_last_and_stops_no_other(world, caplog):
    app, tools, _ = world
    tools.says["harbor"] = [*parts("harbor", 3)[:2], (500, {"message": f"{SECRET_NAME} broke"})]
    with caplog.at_level(logging.INFO):
        assert app.state.catalog_lists.round() is False
    assert [b["last"] for b in tools.bodies("harbor")] == [False, False]
    assert [b["last"] for b in tools.bodies("orchard")] == [True]
    assert "harbor did not give its list for Catalog (HTTP 502)" in caplog.text and SECRET_NAME not in caplog.text


def test_a_silent_tool_stays_plugged(world):
    app, tools, _ = world
    tools.says["harbor"] = [(503, {})]
    assert app.state.catalog_lists.round() is False
    assert [(b["tool"], b["plugged"]) for b in tools.bodies()] == [("orchard", ["harbor", "orchard"])]


def test_409_starts_that_tool_over_at_most_twice(world):
    app, tools, _ = world
    tools.says["harbor"] = [parts("harbor", 2)[0], (409, {}), *parts("harbor", 2)]
    assert app.state.catalog_lists.round() is True
    sent = tools.bodies("harbor")
    assert tools.gets("harbor") == [None, "p 2&", None, "p 2&"] and [b["last"] for b in sent] == [False, False, True]
    assert sent[0]["round"] != sent[1]["round"] == sent[2]["round"]
    tools.asked.clear()
    tools.says["harbor"] = [(409, {})]
    assert app.state.catalog_lists.round() is False
    assert tools.gets("harbor") == [None] * 3 and tools.bodies("harbor") == [] and len(tools.bodies("orchard")) == 1


def test_two_readings_are_never_mixed(world):
    app, tools, _ = world
    tools.says["harbor"] = [parts("harbor", 2)[0], (200, a_part("harbor", 2, 2, read_at="2026-12-24T08:00:00+00:00")), *parts("harbor", 1)]
    assert app.state.catalog_lists.round() is True
    assert [(b["last"], b["part"]["read_at"]) for b in tools.bodies("harbor")] == [(False, READ_AT), (True, READ_AT)]


def test_an_unplugged_tool_is_no_longer_named_also_when_no_list_is_left(world):
    app, tools, folder = world
    bringer, now = app.state.catalog_lists, [0.0]
    bringer.clock = lambda: now[0]
    assert bringer.look() is True and bringer.look() is False
    ask(app, [app.state.settings.team_role], "GET", "/api/v1/plugins/harbor/pages/boats")
    assert bringer.look() is False  # opening a page starts nothing
    (folder / "orchard.json").unlink()
    assert bringer.look() is True and tools.bodies()[-1]["plugged"] == ["harbor"]
    (folder / "harbor.json").unlink()
    assert bringer.look() is True and tools.bodies()[-1] == {"plugged": []}
    now[0] += catalog_lists.TOOL_SECONDS * 10
    assert bringer.look() is True


def test_a_part_too_large_is_not_sent_and_the_others_are(world, monkeypatch, caplog):
    app, tools, _ = world
    monkeypatch.setattr(catalog_lists, "MAX_PART", 700)
    tools.says["harbor"] = [parts("harbor", 2)[0], (200, a_part("harbor", 2, 2, name=SECRET_NAME * 40))]
    with caplog.at_level(logging.INFO):
        assert app.state.catalog_lists.round() is True  # soon again would not help
        assert app.state.catalog_lists.round() is True
    assert not any(b["last"] for b in tools.bodies("harbor")) and tools.bodies("orchard")[0]["last"] is True
    assert caplog.text.count("harbor's list cannot be sent to Catalog") == 1 and SECRET_NAME not in caplog.text


@pytest.mark.parametrize("answer", [[], "x", {**a_part("harbor"), "next": True}, {**a_part("harbor"), "next": ""}, {**a_part("harbor"), "next": "same"}])
def test_an_answer_in_another_form_or_without_an_end_stops_that_tool_only(world, answer):
    app, tools, _ = world
    tools.says["harbor"] = [(200, answer)]
    app.state.catalog_lists.round()
    assert len(tools.gets("harbor")) <= 2 and not any(b["last"] for b in tools.bodies("harbor"))
    assert tools.bodies("orchard")[0]["last"] is True


def test_a_slow_tool_and_one_with_endless_parts_are_stopped(world, monkeypatch):
    app, tools, _ = world
    tools.says["harbor"] = parts("harbor", 9)
    monkeypatch.setattr(catalog_lists, "MAX_PARTS", 4)
    app.state.catalog_lists.round()
    assert len(tools.bodies("harbor")) == 4 and len(tools.bodies("orchard")) == 1
    tools.asked.clear()
    tools.says["harbor"], ticks = parts("harbor", 9), iter(range(0, 10**9, 400))
    app.state.catalog_lists.clock = lambda: next(ticks)
    assert app.state.catalog_lists.round() is False
    assert len(tools.bodies("harbor")) == 2 and len(tools.bodies("orchard")) == 1


def test_one_list_catalog_refuses_stops_no_other_and_its_reason_is_not_logged(world, caplog):
    app, tools, _ = world
    tools.catalog = lambda b: (422, {"message": f"{SECRET_NAME} has no kind"}) if b["tool"] == "harbor" else (200, {})
    with caplog.at_level(logging.INFO):
        assert app.state.catalog_lists.round() is True
    assert "Catalog did not take harbor's list (HTTP 422)" in caplog.text and SECRET_NAME not in caplog.text
    assert len(tools.bodies("orchard")) == 1


@pytest.mark.parametrize("status, enough", [(404, True), (500, False)])
def test_a_catalog_that_is_older_or_fails_gets_one_call_not_one_for_each_tool(world, status, enough):
    app, tools, _ = world
    tools.catalog = lambda b: (status, {})
    assert app.state.catalog_lists.round() is enough and len(tools.bodies()) == 1


def test_without_catalog_no_tool_is_asked(world):
    app, tools, folder = world
    (folder / "catalog.json").unlink()
    assert app.state.catalog_lists.round() is True and tools.asked == []


def test_a_tool_is_told_of_no_other_tool(world):
    app, tools, _ = world
    app.state.catalog_lists.round()
    for tool, _, _, _, headers, body in tools.asked:
        if tool != "catalog":
            claims = base64.urlsafe_b64decode(headers[PERSON_HEADER].split(".")[1] + "==").decode().lower()
            assert body is None and not [o for o in ("harbor", "orchard", "quarry") if o != tool and o in claims]


def test_no_route_reaches_the_address_whoever_asks(world):
    app, tools, _ = world
    odd = ["catalog", "../catalog", "%2e%2e/catalog", "..%2fcatalog", "%2e%2e%2fcatalog", "boats/../../catalog", "%63atalog", PATH, "..\\catalog"]
    ways = [(m, path.replace("harbor", tool)) for m, _, path in every_route(app) for tool in ("harbor", "catalog")]
    for m, route, _ in every_route(app):
        for name in [n for n in FILLED if n in route and n != "{pid}"]:
            for tool in ("harbor", "catalog"):
                for value in odd:
                    path = route.replace(name, value).replace("{pid}", tool)
                    for other, filled in FILLED.items():
                        path = path.replace(other, filled)
                    ways.append((m, path))
    ways += [(m, f"/api/v1/plugins/{t}/catalog") for m in ("GET", "POST", "PUT") for t in ("harbor", "catalog")]
    ways += [(m, p) for m in ("GET", "POST") for p in (PATH, "/api/v1/plugins/pages?ask=harbor/pages/../catalog")]
    for roles in ([app.state.settings.team_role], ["reader"], []):
        for m, path in ways:
            r = ask(app, roles, m, path, **({} if m == "GET" else {"json": {"plugged": []}}))
            assert SECRET_NAME not in r.text, (m, path)
    assert len(tools.asked) > 20 and [a for a in tools.asked if a[2].rstrip("/") == PATH] == []


@pytest.mark.parametrize("path", [PATH, PATH + "?after=1", PATH + "%2f", "/v1/%63atalog", "/v1/catalo%67"])
@pytest.mark.parametrize("method", ["GET", "POST"])
def test_the_call_every_route_makes_refuses_the_address(path, method):
    tools = Tools()
    with pytest.raises(PluginError) as e:
        Caller(tools, timeout=1).call({"id": "harbor", "base_url": "http://harbor.test"}, method, path, None)
    assert e.value.status == 404 and tools.asked == []


def test_only_the_timer_uses_the_way_in():
    here = Path(catalog_lists.__file__).parent.parent
    assert [p.name for p in here.rglob("*.py") if "caller.catalog(" in p.read_text(encoding="utf-8")] == ["catalog_lists.py"]


@pytest.mark.parametrize("mode", ["sample", "live"])
def test_the_timer_runs_in_sample_mode_too(tmp_path, monkeypatch, mode):
    """Real tools on their made-up data, plugged into a sample console, come into Catalog as they do in a live one."""
    started: list[str] = []
    monkeypatch.setattr("tidewater_console.plugins.unused.Bringer.start", lambda self: started.append(type(self).__name__))
    env = {"TIDEWATER_CONSOLE_MODE": "sample"} if mode == "sample" else FakeIdP(FakeClock()).env()
    create_app(load(env), key=b"k" * 32, folder=tmp_path / "plugins.d", start_catalog=True)
    assert started == (["CatalogBringer"] if mode == "sample" else ["Bringer", "CatalogBringer"])
