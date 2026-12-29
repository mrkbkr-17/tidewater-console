"""What S3 and Redshift worked out, brought to Costs by the console itself, in the round of the unused things (test_unused.py). Offline: made-up tools."""

from __future__ import annotations

import base64
import json
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest

from fake_idp import FakeClock, FakeIdP
from test_no_role import ask, tab
from test_unused import plug
from tidewater_console.app import create_app
from tidewater_console.plugins import unused
from tidewater_console.plugins.client import OWN_PATHS, PERSON_HEADER, Caller, PluginError
from tidewater_console.settings import load

GREW, WEEK, TAKES = "/v1/grew", "/v1/week/savings", "/v1/from-tools"


class Tools:
    """Costs, S3, Redshift and one more. says: the status and answer of an address of a tool."""

    def __init__(self) -> None:
        self.asked: list[tuple[str, str, str, str, dict[str, str], bytes | None]] = []
        self.says: dict[tuple[str, str], tuple[int, Any]] = {
            ("s3", GREW): (200, {"from": "s3", "things": [{"name": "harbor-photos"}]}), ("redshift", WEEK): (200, {"from": "redshift", "kind": "week-savings", "warehouses": []}),
            ("ledger", TAKES): (200, {"status": "done", "kept": [], "refused": []}), ("ledger", "/v1/unused"): (200, {"status": "done", "refused": {}})}

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        u = urlsplit(url)
        tool = (u.hostname or "").split(".")[0]
        if u.path == "/v1/plugin.json":
            return 200, json.dumps({"contract": "v1", "id": tool, "name": tool.title(), "version": "1.0.0", "tabs": [tab("boats")]}).encode()
        self.asked.append((tool, method, u.path, u.query, headers, body))
        status, doc = self.says.get((tool, u.path), (404, {}))
        if u.path == GREW and status == 200:
            doc = {**doc, "days": int(u.query.split("=")[1])}
        return status, json.dumps(doc).encode()

    def seen(self) -> list[tuple[str, str, str, str]]:
        return [a[:4] for a in self.asked if a[2] in (GREW, WEEK, TAKES)]

    def bodies(self) -> list[dict[str, Any]]:
        return [json.loads(b) for t, _, p, _, _, b in self.asked if t == "ledger" and p == TAKES and b]


@pytest.fixture()
def world(tmp_path):
    folder, tools = tmp_path / "plugins.d", Tools()
    folder.mkdir()
    for name in ("ledger", "s3", "redshift", "harbor"):
        plug(folder, name)
    settings = load({**FakeIdP(FakeClock()).env(), "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path),
                     "TIDEWATER_CONSOLE_TAGS_FILE": str(tmp_path / "tags.toml"), "TIDEWATER_CONSOLE_NAMING_FILE": str(tmp_path / "naming.toml")})
    return create_app(settings, key=b"n" * 40, folder=folder, caller=Caller(tools, timeout=1)), tools, folder


def test_each_answer_goes_to_costs_unchanged_as_the_console_itself(world):
    app, tools, _ = world
    assert app.state.unused.round() is True
    first, *rest = tools.bodies()
    assert first["answers"] == [] and all(sorted(b["plugged"]) == ["harbor", "redshift", "s3"] for b in tools.bodies())
    grew = {"from": "s3", "things": [{"name": "harbor-photos"}]}
    assert sorted((b["answers"] for b in rest), key=str) == sorted([
        [{"tool": "s3", "name": "S3", "answer": {**grew, "days": 30}}], [{"tool": "s3", "name": "S3", "answer": {**grew, "days": 90}}],
        [{"tool": "redshift", "name": "Redshift", "answer": tools.says[("redshift", WEEK)][1]}]], key=str)
    for _, _, path, _, headers, _ in tools.asked:
        if path in (GREW, WEEK, TAKES):
            says = json.loads(base64.urlsafe_b64decode(headers[PERSON_HEADER].split(".")[1] + "=="))
            assert says["team"] is True and says["roles"] == ["admin"] and says["sub"] == "console"


def test_an_older_costs_is_asked_once_and_no_tool_for_it(world):
    app, tools, _ = world
    tools.says[("ledger", TAKES)] = (404, {})
    assert app.state.unused.round() is True
    assert tools.seen() == [("ledger", "POST", TAKES, "")]


def test_an_older_tool_is_left_out_and_still_named_as_plugged(world):
    app, tools, _ = world
    del tools.says[("s3", GREW)]
    assert app.state.unused.round() is True
    assert [a["tool"] for b in tools.bodies() for a in b["answers"]] == ["redshift"] and all("s3" in b["plugged"] for b in tools.bodies())


@pytest.mark.parametrize("who", [("s3", GREW), ("ledger", TAKES)])
def test_what_does_not_answer_is_tried_again_soon_and_stops_no_other(world, who):
    app, tools, _ = world
    tools.says[who] = (500, {})
    assert app.state.unused.round() is False
    if who[0] == "s3":
        assert [a["tool"] for b in tools.bodies() for a in b["answers"]] == ["redshift"]


def test_one_costs_did_not_take_is_logged_and_the_others_go_on(world, caplog):
    app, tools, _ = world
    tools.says[("ledger", TAKES)] = (200, {"status": "done", "kept": [], "refused": [{"tool": "s3", "words": "This answer was not taken: days."}]})
    assert app.state.unused.round() is True
    assert "Ledger did not take what s3 worked out: This answer was not taken: days." in caplog.text and len(tools.bodies()) == 4


def test_one_too_large_is_not_sent(world, monkeypatch):
    app, tools, _ = world
    monkeypatch.setattr(unused, "MAX_ANSWERS", 60)
    assert app.state.unused.round() is True
    assert [b["answers"] for b in tools.bodies()] == [[]]


def test_try_again_brings_them_anew(world):
    app, tools, _ = world
    bringer, now = app.state.unused, [0.0]
    bringer.clock = lambda: now[0]
    assert bringer.look() is True
    before, now[0] = len(tools.bodies()), 100.0
    assert ask(app, [app.state.settings.team_role], "POST", "/api/v1/plugins/ledger/lists/again", json={}).status_code == 200
    assert bringer.look() is True and len(tools.bodies()) == 2 * before


@pytest.mark.parametrize("path", [*OWN_PATHS, "/v1/%66rom-tools", "/v1/grew?days=30", "/v1/week/savings?a=1"])
@pytest.mark.parametrize("method", ["GET", "POST"])
def test_the_call_every_route_makes_refuses_these_addresses(path, method):
    tools = Tools()
    with pytest.raises(PluginError) as e:
        Caller(tools, timeout=1).call({"id": "ledger", "base_url": "http://ledger.test"}, method, path, None)
    assert e.value.status == 404 and tools.asked == []


def test_only_the_timer_uses_the_way_in():
    here = Path(unused.__file__).parent.parent
    assert [p.name for p in here.rglob("*.py") if "caller.worked_out(" in p.read_text(encoding="utf-8")] == ["unused.py"]
