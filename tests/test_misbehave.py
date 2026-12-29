"""A tool that crashes, hangs or answers garbage beside a good one: the menu, Home's
shared lists and the good tool's pages stay whole and quick, and every answer about the bad one is plain words.

Over real HTTP on loopback with the health tests' made-up tool (tests/test_health.py); the console waits 2 seconds for
a tool. Offline: 127.0.0.1 only, made-up tools, names and tokens.
"""

from __future__ import annotations

import json
import time
from typing import Any

import pytest

from test_health import agents, lab, now  # noqa: F401  (lab is a fixture)
from test_live_parts import timed

GARBAGE: list[Any] = [
    None, [], {}, "x", 5, True, [None], [[]], {"items": {}}, {"agents": {}}, {"kind": ["list"]}, {"kind": {}}, {"status": []},
    {"items": [None, 5, [], {}, {"id": [1], "title": {}}, {"id": "a", "title": "t", "choices": [{"key": ["a"], "label": "x"}, None], "action": {"key": [1]}}]},
    {"items": [{"id": "a", "title": "t", "own_words": True, "details": [1], "undo": {}, "choices": {"a": 1}}]},
    {"tone": [1], "line": {}, "numbers": [None, {"label": [], "value": {}}]}, {"tone": {}, "numbers": {}},
    {"agents": [None, 5, {"key": None}, {"key": [1]}, {"key": {"a": 1}}, {"key": "s3-handler", "tone": [1], "line": [1], "count": {}, "last_run": []}]},
    {"values": [], "status": {}, "waiting": 5}, {"plan": [], "status": "planned"},
]
CRASHES: dict[str, tuple[int, Any, dict[str, str]]] = {
    "a traceback": (500, b"Traceback (most recent call last):\n  KeyError: 'bucket'", {"Content-Type": "text/plain"}),
    "a proxy's page": (502, b"<html><h1>Bad Gateway</h1></html>", {"Content-Type": "text/html"}),
    "half an answer": (200, b'{"items": [', {"Content-Type": "application/json"}),
    "not letters": (200, b"\xff\xfe\x00", {"Content-Type": "application/json"}),
    "nested too deep": (200, b"[" * 5000 + b"]" * 5000, {"Content-Type": "application/json"}),
}
OPEN = [("GET", "/v1/needs"), ("GET", "/v1/status"), ("GET", "/v1/agents"), ("GET", "/v1/pages/buckets"), ("GET", "/v1/forms/new-bucket"),
        ("GET", "/v1/settings"), ("POST", "/v1/plan"), ("POST", "/v1/apply")]
TECHNICAL = ("Traceback", "KeyError", "TypeError", "<html", "unhashable")


@pytest.fixture()
def pair(lab):
    """A bad tool (first in the menu) and a good one, both seen well once."""
    bad, good = lab["tools"]("bells", "lamps")
    good.scripted[("GET", "/v1/pages/buckets")] = (200, {"kind": "list", "title": "Lamps", "rows": []}, {})
    good.scripted[("GET", "/v1/needs")] = (200, {"items": [{"id": "q", "title": "Is the lamp on?", "own_words": True}]}, {})
    c = lab["console"]
    assert [p.state for p in c.registry.plugins(force=True)] == ["ok", "ok"]
    return bad, good, c


def good_is_whole(c: Any) -> None:
    doc = c.ask("GET", "/api/v1/plugins").json()
    assert "lamps" in [p["id"] for p in doc["plugins"]]
    assert now(c)["lamps"]["line"] == "lamps is fine."
    assert agents(c)["lamps"]["line"] == "Ran."
    r = c.ask("GET", "/api/v1/plugins/needs")
    assert r.status_code == 200 and "lamps" in [i["plugin"] for i in r.json()["items"]]
    assert c.ask("GET", "/api/v1/plugins/lamps/pages/buckets").json()["title"] == "Lamps"


def ask_everything(c: Any) -> None:
    """Every route that reaches the bad tool: never a 500, and a failure is a sentence that names the tool."""
    for method, path, body in (("GET", "pages/buckets", None), ("GET", "forms/new-bucket", None), ("GET", "settings", None),
                               ("POST", "plan", {"action": "x"}), ("POST", "apply", {"plan": {"a": 1}})):
        r = c.ask(method, f"/api/v1/plugins/bells/{path}", **({"json": body} if body is not None else {}))
        assert r.status_code in (200, 404, 502), (path, r.status_code, r.text[:200])
        if r.status_code == 502:
            said = r.json()["error"]
            assert said.startswith("S3 buckets") and not any(w in said for w in TECHNICAL), said


@pytest.mark.parametrize("garbage", GARBAGE, ids=lambda g: json.dumps(g)[:40])
def test_garbage_stays_with_the_tool_that_sent_it(pair, garbage):
    bad, _, c = pair
    bad.status = bad.agents = garbage
    for call in OPEN:
        if call[1] not in ("/v1/status", "/v1/agents"):
            bad.scripted[call] = (200, garbage, {})
    good_is_whole(c)
    ask_everything(c)


@pytest.mark.parametrize("how", CRASHES)
def test_a_crash_stays_with_the_tool_that_crashed(pair, how):
    bad, _, c = pair
    for call in OPEN:
        bad.scripted[call] = CRASHES[how]
    good_is_whole(c)
    ask_everything(c)
    assert not any(w in now(c)["bells"]["line"] for w in TECHNICAL)


@pytest.mark.parametrize("garbage", GARBAGE, ids=lambda g: json.dumps(g)[:40])
def test_a_garbage_manifest_never_stops_the_menu(pair, garbage):
    bad, _, c = pair
    bad.scripted[("GET", "/v1/plugin.json")] = (200, garbage, {})
    c.registry.plugins(force=True)
    good_is_whole(c)
    [why] = [r for r in c.ask("GET", "/api/v1/plugins").json()["registered"] if r["id"] == "bells"]
    assert why["state"] == "refused" and why["reasons"]


def test_an_agent_key_that_is_no_text_is_not_reported_for_that_tool_only(pair):
    """Before: a list as an agent's key answered 500 for every tool, so all agents left the menu."""
    bad, _, c = pair
    bad.agents = {"agents": [{"key": ["s3-handler"], "tone": "ok"}, {"key": {}, "tone": "ok"}]}
    rows = agents(c)
    assert rows["bells"]["line"] == "Not reported." and rows["lamps"]["line"] == "Ran."


# ------------------------------------------------------------ hanging

def due(c: Any) -> None:
    """The 30-second check is due on the next request."""
    c.registry._scanned = 0.0


def until(fn: Any, seconds: float = 6) -> None:
    end = time.monotonic() + seconds
    while not fn():
        assert time.monotonic() < end, "it never happened"
        time.sleep(0.05)


def test_a_hanging_tool_holds_the_menu_for_a_second_not_its_time_out(pair):
    """Before: every 30 seconds the next request, and all behind it, waited the whole time-out for the hanging tool."""
    bad, _, c = pair
    bad.delay["*"] = 3                       # the console gives up after 2 seconds
    due(c)
    doc, took = timed(lambda: c.ask("GET", "/api/v1/plugins").json())
    assert took < 1.7, took
    assert [(p["id"], p["answering"]) for p in doc["plugins"]] == [("bells", True), ("lamps", True)]   # not known yet
    r, took = timed(lambda: c.ask("GET", "/api/v1/plugins/lamps/pages/buckets"))
    assert r.status_code == 200 and took < 0.5, took
    until(lambda: [p["answering"] for p in c.ask("GET", "/api/v1/plugins").json()["plugins"]] == [False, True])
    assert c.registry.get("bells").reasons == [f"did not answer at {bad.base} (it took too long to answer)"]
    bad.delay.clear()
    due(c)
    assert [p.state for p in c.registry.plugins()] == ["ok", "ok"]      # back as soon as it answers


def test_a_late_answer_of_a_tool_unplugged_meanwhile_is_dropped(pair):
    bad, _, c = pair
    bad.delay["/v1/plugin.json"] = 1.6
    due(c)
    assert [p.id for p in c.registry.plugins()] == ["bells", "lamps"]
    (c.folder / "bells.json").unlink()
    assert [p.id for p in c.registry.plugins()] == ["lamps"]
    time.sleep(1)
    assert [p.id for p in c.registry.plugins()] == ["lamps"]


def test_a_tool_just_plugged_in_is_waited_for_a_moment(lab):
    """A tool just installed shows at once when it answers within the wait (past it: tests/test_slow_start.py)."""
    [slow] = lab["tools"]("lamps")
    slow.delay["/v1/plugin.json"] = 0.4
    assert [(p.id, p.state) for p in lab["console"].registry.plugins()] == [("lamps", "ok")]
