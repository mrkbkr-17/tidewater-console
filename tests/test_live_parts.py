"""The live parts of the console with made-up tools: the Now lines
(/api/v1/plugins/now, read every 30 seconds by the Now box) and the agent rows (/api/v1/plugins/agents, read every 30
seconds by the menu and the agent page), with no data, many tools, and slow updates.

Over real HTTP on loopback with the health tests' made-up tool (tests/test_health.py); the console waits 2 seconds for
a tool. Offline: 127.0.0.1 only, made-up tools, names and tokens.
"""

from __future__ import annotations

import threading
import time
from typing import Any

import pytest

from test_health import agents, lab, now  # noqa: F401  (lab is a fixture)

NAMES = [f"tool{i:02d}" for i in range(50)]


@pytest.fixture(autouse=True)
def close_at_once(lab):
    """The made-up tools closed together at the end (one at a time, 50 took 14 seconds)."""
    made: list[Any] = []
    make = lab["tools"]

    def tools(*ids: str, **kw: Any) -> list[Any]:
        out = make(*ids, **kw)
        made.extend(out)
        return out

    lab["tools"] = tools
    yield
    threads = [threading.Thread(target=t.close) for t in made]
    for th in threads:
        th.start()
    for th in threads:
        th.join()


def timed(fn: Any) -> tuple[Any, float]:
    t0 = time.monotonic()
    out = fn()
    return out, time.monotonic() - t0


# ------------------------------------------------------------ no data

def test_no_tools_no_lines_and_no_rows(lab):
    c = lab["console"]
    assert c.ask("GET", "/api/v1/plugins/now").json() == {"lines": []}
    assert c.ask("GET", "/api/v1/plugins/agents").json() == {"rows": []}


def test_a_tool_with_no_now_check_and_no_agents_adds_no_line_and_no_row(lab):
    [t] = lab["tools"]("lamps")
    t.manifest = {**t.manifest, "now_checks": [], "agents": []}
    c = lab["console"]
    c.registry.plugins(force=True)
    assert now(c) == {} and agents(c) == {}
    assert not t.calls("GET", "/v1/status") and not t.calls("GET", "/v1/agents")


def test_a_status_with_nothing_in_it_says_so_in_words(lab):
    """Before: an empty status answer gave a Now line with a blank text, drawn as a label with nothing beside it."""
    [t] = lab["tools"]("lamps")
    for empty in ({}, {"tone": "ok"}, {"line": "   "}, {"line": None, "numbers": []}):
        t.status = empty
        line = now(lab["console"])["lamps"]
        assert line["line"] == "S3 buckets sent no Now line.", empty
        assert line["numbers"] == []
    t.status = {"tone": "ok", "numbers": [{"label": "Buckets", "value": 0}]}
    line = now(lab["console"])["lamps"]
    assert line["tone"] == "ok" and line["numbers"] == [{"label": "Buckets", "value": 0}]   # a zero is a number


def test_an_agents_answer_with_no_agents_reads_not_reported_for_each(lab):
    [t] = lab["tools"]("lamps")
    t.agents = {"agents": []}
    row = agents(lab["console"])["lamps"]
    assert (row["tone"], row["line"]) == ("broken", "Not reported.")


def test_an_agent_row_with_nothing_but_its_key(lab):
    [t] = lab["tools"]("lamps")
    t.agents = {"agents": [{"key": "s3-handler"}]}
    row = agents(lab["console"])["lamps"]
    assert row["tone"] == "attention" and row["line"] is None
    assert row["last_run"] is None and row["next_run"] is None and row["count"] is None


# ------------------------------------------------------------ many tools

def test_fifty_tools_each_get_one_line_and_one_row_in_id_order(lab):
    lab["tools"](*reversed(NAMES))
    c = lab["console"]
    lines = c.ask("GET", "/api/v1/plugins/now").json()["lines"]
    rows = c.ask("GET", "/api/v1/plugins/agents").json()["rows"]
    assert [x["plugin"] for x in lines] == NAMES and [x["plugin"] for x in rows] == NAMES
    assert all(x["tone"] == "ok" and x["line"] == f"{x['plugin']} is fine." for x in lines)


def test_fifty_tools_one_hanging_the_others_still_read(lab):
    tools = lab["tools"](*NAMES)
    now(lab["console"])                      # past their first moments (test_first_answers.py)
    tools[7].delay["/v1/status"] = 3
    lines, took = timed(lambda: now(lab["console"]))
    assert took < 3.5, took
    assert lines["tool07"]["line"] == "S3 buckets did not answer in time."
    assert sum(1 for x in lines.values() if x["tone"] == "ok") == 49


# ------------------------------------------------------------ slow updates

def test_forty_slow_tools_are_read_at_once_not_eight_at_a_time(lab):
    """Before: the console asked at most 8 tools at once, so 40 tools taking a second each held the Now box for five
    seconds (and 50 hanging tools for 14, past the browser's own wait with Home's other reads queued behind)."""
    for t in lab["tools"](*NAMES[:40]):
        t.delay = {"/v1/status": 1.0, "/v1/agents": 1.0}
    c = lab["console"]
    c.registry.plugins(force=True)
    lines, took = timed(lambda: now(c))
    assert len(lines) == 40 and all(x["tone"] == "ok" for x in lines.values())
    assert took < 3, took
    rows, took = timed(lambda: agents(c))
    assert len(rows) == 40 and all(x["tone"] == "ok" for x in rows.values())
    assert took < 3, took


def test_fifty_hanging_tools_take_one_deadline(lab):
    tools, c = lab["tools"](*NAMES), lab["console"]
    now(c)                                   # past their first moments (test_first_answers.py)
    for t in tools:
        t.delay = {"/v1/status": 3}
    c.registry.plugins(force=True)
    lines, took = timed(lambda: now(c))
    assert took < 4.5, took                  # one 2-second deadline (was 14 seconds)
    assert {x["line"] for x in lines.values()} == {"S3 buckets did not answer in time."}
    assert {x["tone"] for x in lines.values()} == {"broken"}


def test_homes_three_reads_at_once_do_not_queue_behind_each_other(lab):
    """Home asks for Needs you, Now and the agent rows together: each waits about one slow tool, not all of them."""
    for t in lab["tools"](*NAMES[:20]):
        t.delay = {"/v1/status": 1.0, "/v1/agents": 1.0, "/v1/needs": 1.0}
    c = lab["console"]
    c.registry.plugins(force=True)
    took: dict[str, float] = {}
    codes: dict[str, int] = {}

    def read(path: str) -> None:
        r, took[path] = timed(lambda: c.ask("GET", path))
        codes[path] = r.status_code

    paths = ["/api/v1/plugins/needs", "/api/v1/plugins/now", "/api/v1/plugins/agents"]
    threads = [threading.Thread(target=read, args=(p,)) for p in paths]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    assert codes == {p: 200 for p in paths}
    assert max(took.values()) < 3.5, took     # was about 8 seconds (60 calls, 8 at a time)


def test_each_read_is_fresh_a_change_shows_on_the_next_read(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    assert now(c)["lamps"]["tone"] == "ok"
    t.status = {"tone": "broken", "line": "The hall lamp is out.", "numbers": [{"label": "Out", "value": 1}]}
    line = now(c)["lamps"]
    assert (line["tone"], line["line"], line["numbers"]) == ("broken", "The hall lamp is out.", [{"label": "Out", "value": 1}])
    t.agents = {"agents": [{"key": "s3-handler", "tone": "attention", "line": "Running.", "last_run": "2026-12-17T11:00:00Z"}]}
    row = agents(c)["lamps"]
    assert (row["tone"], row["line"], row["last_run"]) == ("attention", "Running.", "2026-12-17T11:00:00Z")


def test_a_tool_slow_once_is_back_on_the_next_read(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    now(c)                                   # past its first moments (test_first_answers.py)
    t.delay = {"/v1/status": 3}
    assert now(c)["lamps"]["line"] == "S3 buckets did not answer in time."
    t.delay = {}
    assert now(c)["lamps"] == {"plugin": "lamps", "label": "Buckets", "tone": "ok", "line": "lamps is fine.",
                               "numbers": [{"label": "Buckets", "value": 3}]}


def test_an_agent_dropped_between_reads_reads_not_reported(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    assert agents(c)["lamps"]["line"] == "Ran."
    t.agents = {"agents": [{"key": "other", "tone": "ok"}]}
    row = agents(c)["lamps"]
    assert (row["key"], row["tone"], row["line"]) == ("s3-handler", "broken", "Not reported.")
