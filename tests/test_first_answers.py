"""A tool in its first moments: too slow for its first question is still starting, not "not answering"
(tidewater_console/plugins/first_answers.py)."""

from __future__ import annotations

import pytest

from test_health import agents, lab, now  # noqa: F401  (lab is a fixture)
from tidewater_console.plugins import first_answers
from tidewater_console.plugins.client import TOO_SLOW, PluginError
from tidewater_console.plugins.first_answers import FIRST_MOMENTS, FirstAnswers
from tidewater_console.plugins.registry import Plugin

LINE = "S3 buckets has not answered yet; it may still be starting."


def needs(console):
    return console.ask("GET", "/api/v1/plugins/needs").json()


def test_a_tool_too_slow_for_its_first_questions_is_starting_everywhere(lab):  # noqa: F811
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    t.delay = {"/v1/needs": 3, "/v1/status": 3, "/v1/agents": 3}   # the console waits 2 seconds
    doc = needs(c)
    assert doc["not_answering"] == [] and doc["starting"] == ["S3 buckets"]
    line, row = now(c)["lamps"], agents(c)["lamps"]
    assert (line["tone"], line["line"]) == ("idle", LINE) and (row["tone"], row["line"]) == ("idle", LINE)


def test_once_it_has_answered_or_the_time_is_up_too_slow_is_said(lab, monkeypatch):  # noqa: F811
    quick, slow = lab["tools"]("bells", "lamps")
    c = lab["console"]
    for t in (quick, slow):
        t.scripted[("GET", "/v1/needs")] = (200, {"items": []}, {})
    slow.delay["/v1/needs"] = 3
    assert needs(c)["starting"] == ["S3 buckets"]          # bells answered, lamps did not
    quick.delay["/v1/needs"] = 3
    slow.delay = {}
    doc = needs(c)
    assert doc["not_answering"] == ["S3 buckets"] and "starting" not in doc   # bells had answered before
    monkeypatch.setattr(first_answers, "FIRST_MOMENTS", 0.0)
    slow.delay["/v1/status"] = 3
    assert now(c)["lamps"]["line"] == "S3 buckets did not answer in time."


def test_only_too_slow_from_a_tool_that_answered_its_manifest_and_only_for_the_first_moments():
    at = [100.0]
    first = FirstAnswers(lambda: at[0])
    reg = {"base_url": "http://127.0.0.1:1"}
    p, slow = Plugin("lamps", "lamps.json", "ok", registration=reg), PluginError(502, TOO_SLOW)

    def fail(e):
        def call():
            raise e
        return call
    with pytest.raises(PluginError):
        first.ask(p, "needs", fail(slow))
    assert first.starting(p, "needs", slow) and not first.starting(p, "status", slow)
    assert not first.starting(Plugin("lamps", "lamps.json", "down", registration=reg), "needs", slow)
    at[0] += FIRST_MOMENTS
    assert not first.starting(p, "needs", slow)
    gone = PluginError(502, "it did not answer")
    with pytest.raises(PluginError):
        first.ask(p, "status", fail(gone))
    assert not first.starting(p, "status", gone) and not first.starting(p, "status", slow)
