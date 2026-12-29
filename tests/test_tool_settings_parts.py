"""A tool's own settings page (GET /v1/settings/page) through the console, with the sample's made-up EC2: for the team only, each change its
plan first. Offline; nothing reaches a cloud."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from test_console import become, sample_console
from test_plugins import get, world  # noqa: F401  (the fixture)
from tidewater_console import sample_ec2

HOME = {"Origin": "http://127.0.0.1:21090"}
EC2 = "/api/v1/plugins/ec2"


@pytest.fixture
def c(tmp_path) -> TestClient:
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE="on")
    c.get("/signin/start")
    return c


def be(c: TestClient, who: str) -> None:
    become(c, who)


def plan(c: TestClient, action: str, **fields):
    return c.post(f"{EC2}/plan", json={"type": "ec2", "action": action, "fields": fields}, headers=HOME)


def save(c: TestClient, action: str, **fields) -> dict:
    return c.post(f"{EC2}/apply", json={"plan": plan(c, action, **fields).json()["plan"]}, headers=HOME).json()


def test_the_page_and_its_other_states(c):
    be(c, "sam-rivera")
    doc = c.get(f"{EC2}/settings/page").json()
    assert (doc["state"], doc["wrong"]) == ("on", None)
    assert [s["key"] for s in doc["settings"]] == ["level", "account_id", "close_ports", "cleanup"]
    assert c.get(f"{EC2}/settings/page?example=empty").json()["state"] == "off"
    wrong = c.get(f"{EC2}/settings/page?example=wrong").json()
    assert wrong["wrong"]["button"] == "Check again" and all(s["button"]["not_now"] for s in wrong["settings"][2:])


def test_a_switch_is_a_plan_then_saved(c):
    be(c, "sam-rivera")
    asked = plan(c, "set-switch", key="cleanup", on=True).json()
    assert (asked["status"], asked["confirm_label"]) == ("planned", "Switch on")
    assert c.get(f"{EC2}/settings/page").json()["settings"][3]["value"] is False   # a plan changes nothing
    assert save(c, "set-switch", key="cleanup", on=True)["status"] == "done"
    row = c.get(f"{EC2}/settings/page").json()["settings"][3]
    assert row["value"] is True and row["button"]["label"] == "Switch off"
    assert plan(c, "set-switch", key="cleanup", on=True).json()["status"] == "nothing to do"
    assert c.post(f"{EC2}/apply", json={"plan": asked["plan"]}, headers=HOME).status_code == 409   # it was changed meanwhile


def test_a_change_it_does_not_know_is_refused(c):
    be(c, "sam-rivera")
    for action, fields in (("moon", {}), ("set-switch", {"key": "moon", "on": True}), ("set-switch", {"key": "cleanup", "on": "yes"})):
        assert plan(c, action, **fields).status_code == 422
    for odd in ({}, {"action": "moon", "target": "x"}, {"action": "set-switch", "target": ["x"]}, {"action": "set-switch", "target": "cleanup", "after": 7}):
        assert c.post(f"{EC2}/apply", json={"plan": odd}, headers=HOME).status_code == 422


def test_off_for_now_and_disconnected_show_on_the_page(c):
    be(c, "sam-rivera")
    aws = "/api/v1/settings/aws/tools/ec2"
    assert c.post(f"{aws}/pause", headers=HOME).status_code == 200
    doc = c.get(f"{EC2}/settings/page").json()
    assert doc["state"] == "paused" and doc["settings"][2]["why"] == sample_ec2.OFF
    assert plan(c, "set-switch", key="cleanup", on=True).status_code == 409
    c.post(f"{aws}/disconnect", headers=HOME)
    assert c.get(f"{EC2}/settings/page").json() == {"state": "left", "wrong": None, "settings": []}


def test_it_is_for_the_team_and_the_tool_checks_the_person_itself(c):
    assert c.get("/sample-tool/ec2/v1/settings/page").status_code == 401
    be(c, "jordan-lee")
    assert c.get(f"{EC2}/settings/page").status_code == 404
    assert plan(c, "set-switch", key="cleanup", on=True).status_code == 404   # no tab of it is theirs, so it is not there for them
    c.cookies.clear()
    assert c.get(f"{EC2}/settings/page").status_code == 401


def test_an_older_tool_and_an_odd_part_are_not_found(world):
    assert get(world, "/api/v1/plugins/lamps/settings/page").status_code == 404
    assert get(world, "/api/v1/plugins/lamps/settings/moon").status_code == 404
    assert get(world, "/api/v1/plugins/lamps/settings/page", who="pat").status_code == 404


def test_only_what_the_page_knows_is_passed_on_and_an_odd_answer_is_said(world, monkeypatch):
    asked, answer = [], {"settings": []}
    from tidewater_console.plugins.client import Caller
    real = Caller.call

    def call(self, reg, method, path, person=None, body=None, **more):
        if path.startswith("/v1/settings/"):
            asked.append((path, more.get("query")))
            return answer
        return real(self, reg, method, path, person, body, **more)
    monkeypatch.setattr(Caller, "call", call)
    assert get(world, "/api/v1/plugins/lamps/settings/page?again=1&other=x").json() == answer
    assert asked == [("/v1/settings/page", {"again": "1"})]
    answer = {"rows": []}
    assert get(world, "/api/v1/plugins/lamps/settings/page").status_code == 502   # no list of settings in it


def test_somebody_elses_ec2_file_is_left_alone(tmp_path):
    folder = tmp_path / "plugins"
    folder.mkdir()
    theirs = json.dumps({"id": "ec2", "base_url": "http://127.0.0.1:21999"})
    (folder / "ec2.json").write_text(theirs)
    from fastapi import FastAPI
    assert sample_ec2.install(FastAPI(), folder, 21090, "tidewater_admin") is None
    assert (folder / "ec2.json").read_text() == theirs
