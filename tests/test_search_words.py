"""What a tool says for the search box: `tasks`, and `words` on tabs and settings (contract v1, section 3, "Search", 2026-12-25). A broken one is
left out and named, never a reason to refuse the tool, and nobody is sent a task they may not open. Made-up tools; offline."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from test_manifest_coverage import manifest
from test_plugins import get, world  # noqa: F401 (the sample tool behind the loader)

from tidewater_console.plugins.registry import check_manifest

GOOD: dict[str, Any] = {"key": "fill", "label": "Fill a kettle", "line": "Choose how much.", "words": ["water", "boil"], "common": True, "opens": {"form": "/v1/forms/kettle"}}
SETTINGS = {"sections": [{"key": "heat", "label": "Heat", "fields": [{"key": "limit", "label": "Limit", "kind": "number", "words": ["hot"]}]}]}


def read(**extra: Any) -> dict[str, Any]:
    out, problems = check_manifest(manifest(**extra), "kettles")
    assert problems == [] and out
    return out


def test_an_older_tool_reads_as_before():
    out = read()
    assert "tasks" not in out and "left_out" not in out and all("words" not in t for t in out["tabs"])


@pytest.mark.parametrize("opens", [{"form": "/v1/forms/kettle"}, {"tab": "kettles"}, {"page": "/v1/pages/kettles/new"}, {"page": "/v1/slow"}, {"setting": "limit"}])
def test_a_task_opens_one_thing_of_the_tools_own(opens):
    out = read(settings=SETTINGS, tasks=[{**GOOD, "opens": opens}])
    assert out["tasks"] == [{**GOOD, "opens": opens}] and "left_out" not in out


@pytest.mark.parametrize("bad", [
    {"opens": {"tab": "nowhere"}}, {"opens": {"setting": "nowhere"}}, {"opens": {"page": "https://example.com/"}}, {"opens": {"page": "//example.com/v1/pages/x"}},
    {"opens": {"form": "/v1/pages/x"}}, {"opens": {"page": "/v1/pages/../plan"}}, {"opens": {"page": "https://example.com/v1/slow"}},
    {"opens": {"page": "//example.com/v1/slow"}}, {"opens": {"page": "/v1/slow/queries"}}, {"opens": {"page": "/v1/slow/../plan"}}, {"opens": {"form": "/v1/slow"}}, {"opens": {"link": "/v1/pages/x"}}, {"opens": {}}, {"opens": "kettles"},
    {"opens": {"tab": ["kettles"]}}, {"opens": {"tab": "kettles", "form": "/v1/forms/kettle"}}, {"label": "x" * 61}, {"label": " "}, {"line": "x" * 121}, {"line": 4},
    {"words": "water"}, {"words": ["w"] * 21}, {"words": [1]}, {"words": ["x" * 41]}, {"common": "yes"}, {"key": "Fill It"}, {"key": None}])
def test_a_task_that_breaks_a_rule_is_left_out_and_named_and_the_rest_stays(bad):
    out = read(tasks=[{**GOOD, **bad}, {**GOOD, "key": "other"}])
    assert [t["key"] for t in out["tasks"]] == ["other"]
    assert len(out["left_out"]) == 1 and "is left out" in out["left_out"][0]
    assert "newer" not in out


def test_twice_the_same_key_too_many_and_no_list():
    assert "used twice" in read(tasks=[GOOD, GOOD])["left_out"][0]
    many = read(tasks=[{**GOOD, "key": f"t{n}"} for n in range(33)])
    assert len(many["tasks"]) == 30 and many["left_out"] == ["at most 30 tasks: 3 more are left out"]
    assert "tasks" not in read(tasks={"a": 1}) and "tasks" not in read(tasks=["x", None, 3])


def test_words_on_tabs_and_settings():
    tabs = manifest()["tabs"]
    out = read(tabs=[{**tabs[0], "words": ["steam", "steam", "tea"]}, {**tabs[1], "words": "tea"}], settings=SETTINGS)
    assert out["tabs"][0]["words"] == ["steam", "tea"] and "words" not in out["tabs"][1]
    assert out["settings"]["sections"][0]["fields"][0]["words"] == ["hot"] and "left_out" not in out["settings"]
    assert len(out["left_out"]) == 1 and "words for the search" in out["left_out"][0]
    bad = {"sections": [{"key": "heat", "label": "Heat", "fields": [{"key": "limit", "label": "Limit", "kind": "number", "words": 7}]}]}
    out = read(settings=bad)
    assert "words" not in out["settings"]["sections"][0]["fields"][0] and "'limit'" in out["left_out"][0]


def plugin(w, who: str) -> dict[str, Any]:
    return get(w, "/api/v1/plugins", who).json()["plugins"][0]


@pytest.mark.parametrize("who", [3, ["Not A Role"], ["reader"], []])
def test_a_tasks_who_is_ignored_whatever_it_says(who):
    out = read(tasks=[{**GOOD, "who": who}])
    assert [t["key"] for t in out["tasks"]] == ["fill"] and "who" not in out["tasks"][0] and "left_out" not in out


def test_a_task_that_opens_why_it_is_slow_goes_with_the_queries_tab(world, monkeypatch):  # noqa: F811
    from tidewater_console import sample
    real = sample.Lamps.manifest

    def more(self, *a, **k):
        m = real(self, *a, **k)
        return {**m, "tabs": [*m["tabs"], {"key": "queries", "label": "Queries", "page": {"kind": "summary", "source": "/v1/pages/queries"}}],
                "tasks": [{"key": "one", "label": "One", "opens": {"page": "/v1/slow"}}]}
    monkeypatch.setattr(sample.Lamps, "manifest", more)
    assert [t["key"] for t in plugin(world, "sam")["tasks"]] == ["one"]


def test_services_names_what_was_left_out_and_the_tool_keeps_working(world, monkeypatch):  # noqa: F811
    from tidewater_console import sample
    real = sample.Lamps.manifest
    monkeypatch.setattr(sample.Lamps, "manifest", lambda self, *a, **k: {**real(self, *a, **k), "tasks": [{"key": "one", "label": "One", "opens": {"tab": "nowhere"}}]})
    doc = get(world, "/api/v1/plugins").json()
    assert "tasks" not in doc["plugins"][0] and doc["plugins"][0]["tabs"]
    entry = doc["registered"][0]
    assert entry["state"] == "ok" and entry["fit"] is None and any("task 'one' is left out" in r for r in entry["reasons"])


def test_the_sample_tool_sends_an_admin_all_three(world):  # noqa: F811
    sam = plugin(world, "sam")
    assert [t["key"] for t in sam["tasks"]] == ["new-lamp", "dim", "energy"] and all("who" not in t for t in sam["tasks"])
    assert [t.get("words") for t in sam["tabs"] if t["key"] == "lamps"] == [["light", "bulb"]]
