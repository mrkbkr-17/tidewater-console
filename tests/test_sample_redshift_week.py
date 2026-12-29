"""The busy and empty hours of a week, and hour by hour (GET /v1/week, /v1/week/hours) through the console, with the sample's made-up Redshift: each
person their own part, searched and paged by the tool, and a pick of pause times saved with `rule`. Offline; nothing reaches a cloud."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from test_console import sample_console
from test_plugins import get, world  # noqa: F401  (the fixture)
from test_sample_redshift_slow import HOME, RS, be
from tidewater_console.plugins.settings import check_change


@pytest.fixture
def c(tmp_path) -> TestClient:
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE="on")
    c.get("/signin/start")
    return c


def week(c: TestClient, ask: str = "") -> dict:
    return c.get(f"{RS}/week{ask}").json()


def picks(c: TestClient) -> list[dict]:
    return next((h["button"]["card"]["choices"] for h in week(c)["helps"]["rows"] if h["key"] == "pause"), [])


def test_a_week_has_every_hour_once_in_words(c):
    for example, first in (("", "Busy on workdays"), ("serverless", "Most work is on Tuesday")):
        doc = week(c, f"?example={example}")
        assert doc["state"] == "week" and doc["headline"].startswith(first)
        assert [(x["day"], x["hour"]) for x in doc["cells"]] == [(d, h) for d in range(7) for h in range(24)]
        assert all(x["said"] and x["title"] and len(x["rows"]) == 4 for x in doc["cells"])
        assert {x["state"] for x in doc["cells"]} <= {x["state"] for x in doc["legend"]}
    nine = week(c)["cells"][9]
    assert nine["state"] == "wait" and nine["mark"] == "!L" and "and a load ran" in nine["said"]
    assert week(c, "?example=empty")["state"] == "empty"
    wrong = week(c, "?example=wrong")
    assert wrong["state"] == "blind" and not wrong["cells"] and wrong["helps"] is None and wrong["note"]["buttons"][0]["opens"] == "/v1/setup/queries"


def test_hour_by_hour_is_searched_narrowed_and_paged_by_the_tool(c):
    doc = c.get(f"{RS}/week/hours").json()
    assert doc["total"] == 92 * 24 and len(doc["rows"]) == 10 and doc["pager"]["line"].startswith("Showing 1 to 10 of 2,208 hours")
    one = c.get(f"{RS}/week/hours?search=Monday%2009:00&page=2").json()
    assert one["pager"]["page"] == 2 and {r["time"] for r in one["rows"]} == {"09:00 to 10:00 UTC"} and all(r["day"].startswith("Mon") for r in one["rows"])
    for f in doc["filters"]:
        assert f["count"] and c.get(f"{RS}/week/hours?show={f['key']}").json()["matched"] == f["count"]
    assert c.get(f"{RS}/week/hours?search=zzz").json()["empty"]["button"]["opens"] == "/v1/week/hours"
    assert c.get(f"{RS}/week/hours?example=empty").json()["state"] == "empty" and c.get(f"{RS}/week/hours?example=wrong").json()["state"] == "blind"


def test_a_pick_is_saved_in_settings_and_only_with_the_rule_does_it_pause(c):
    keep = picks(c)[0]
    assert keep["suggested"] and keep["settings"]["rule"] is True
    body = {"section": "guard", "values": keep["settings"]["values"], "base": c.get(f"{RS}/settings").json()["base"]}
    assert c.put(f"{RS}/settings", json=body, headers=HOME).status_code == 200
    assert picks(c)     # without the rule the real tool pauses nothing, and still suggests it
    body["base"] = c.get(f"{RS}/settings").json()["base"]
    after = c.put(f"{RS}/settings", json={**body, "rule": True}, headers=HOME).json()
    assert after["values"]["never_pause_hours"] == ["19-03"] and after["values"]["limit"] == 100
    assert not picks(c)


def test_the_other_pick_is_a_question_a_plan_and_a_yes(c):
    form = c.get(f"{RS}/forms/redshift_pause?pick=self&minutes=120").json()
    assert next(f for f in form["fields"] if f["key"] == "minutes")["default"] == "120"
    p = c.post(f"{RS}/plan", json={**form["submit"]["plan"], "fields": {"pick": "self", "minutes": "60"}}, headers=HOME).json()
    assert p["status"] == "planned" and picks(c)
    assert c.post(f"{RS}/apply", json={"plan": p["plan"]}, headers=HOME).json()["status"] == "done" and not picks(c)
    be(c, "jordan-lee")
    assert c.get(f"{RS}/week").status_code == 404 and c.get(f"{RS}/forms/redshift_pause").status_code == 404


def test_the_rule_is_passed_on_only_when_it_is_true():
    schema = {"sections": [{"key": "guard", "fields": [{"key": "idle", "kind": "number"}]}]}
    body = {"section": "guard", "values": {"idle": 60}, "base": "b"}
    assert check_change(schema, body)[0] == body and check_change(schema, {**body, "rule": True})[0] == {**body, "rule": True}
    for odd in (False, 1, "true", None, {}):
        assert check_change(schema, {**body, "rule": odd})[0] is None
    assert check_change(schema, {**body, "other": 1})[0] is None


def test_an_older_tool_an_odd_answer_and_what_is_handed_on(world, monkeypatch):
    path = "/api/v1/plugins/lamps/week"
    assert get(world, path).status_code == 404 and get(world, path + "/hours").status_code == 404
    from tidewater_console.plugins.client import Caller
    real, asked, answer = Caller.call, [], {"state": "week", "cells": []}

    def call(self, reg, method, at, person=None, body=None, **more):
        if at.startswith("/v1/week"):
            asked.append((method, at, more.get("query")))
            return answer
        return real(self, reg, method, at, person, body, **more)
    monkeypatch.setattr(Caller, "call", call)
    assert get(world, path + "?example=empty&as=admin").json() == answer
    answer = {"state": "list", "rows": []}
    assert get(world, path + "/hours?search=a&show=wait&page=2&as=admin").json() == answer
    assert asked == [("GET", "/v1/week", {"example": "empty"}), ("GET", "/v1/week/hours", {"search": "a", "show": "wait", "page": "2"})]
    for odd in (None, [], {"state": 7}, {"state": "week"}):
        answer = odd
        assert get(world, path).status_code == 502
