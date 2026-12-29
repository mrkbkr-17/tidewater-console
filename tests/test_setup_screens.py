"""A tool's own setup screens through the console (plugins/setup_screens.py), with sample mode's made-up warehouses. Offline."""

from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from test_console import become, sample_console
from tidewater_console import sample

HOME = {"Origin": "http://127.0.0.1:21090"}
AT = "/api/v1/plugins/redshift/setup/"
LINK = "/api/v1/settings/aws/tools/redshift/"


@pytest.fixture
def c(tmp_path) -> TestClient:
    c = sample_console(tmp_path)
    c.get("/signin/start")
    be(c, "sam-rivera")
    return c


def be(c: TestClient, who: str) -> None:
    become(c, who)


def pick(c: TestClient, **body):
    return c.post(AT + "warehouse", json=body, headers=HOME)


def row(c: TestClient, key: str) -> dict:
    return next(r for card in c.get(AT + "screen").json()["screen"]["cards"] for r in card["rows"] if r["key"] == key)


def test_the_list_is_searched_and_paged_by_the_tool(c):
    few = c.get(AT + "warehouse").json()
    assert (few["state"], few["total"], few["search"], few["picked"]["name"]) == ("list", 4, None, "orders")
    many = c.get(AT + "warehouse?region=us-west-2&page=2").json()
    assert many["total"] == 2004 and len(many["rows"]) == 8 and (many["pager"]["from"], many["pager"]["previous_label"]) == (9, "Previous")
    found = c.get(AT + "warehouse?region=us-west-2&search=TEAM-0003&state=paused").json()
    assert [r["name"] for r in found["rows"]] == ["team-0003"]
    assert c.get(AT + "warehouse?region=us-west-2&search=nope").json()["nothing"]["heading"] == "Nothing fits “nope”."
    assert c.get(AT + "warehouse?region=eu-west-1").json()["state"] == "empty"
    assert c.get(AT + "warehouse?region=eu-central-1").json()["state"] == "wrong"
    assert c.get(AT + "warehouse?region=moon").status_code == 400


def test_a_pick_and_finish_without_one(c):
    done = pick(c, region="us-west-2", warehouse="provisioned:team-0003").json()
    assert done["message"] == "Tidewater manages team-0003." and row(c, "region")["line"] == "us-west-2"
    assert pick(c, region="us-east-1", warehouse="provisioned:gone").status_code == 409
    assert pick(c, region="us-east-1", warehouse=None).json()["warehouse"] is None
    assert row(c, "warehouses")["button"] == {"label": "Pick one", "goes": "which-warehouse"}


def test_only_what_a_screen_sends_goes_through(c):
    for body in ({}, {"region": "us-east-1"}, {"region": "", "warehouse": None}, {"region": "us-east-1", "warehouse": 3},
                 {"region": "us-east-1", "warehouse": None, "more": 1}):
        assert c.post(AT + "warehouse", json=body, headers=HOME).status_code == 422, body
    for body in ({}, {"on": "yes"}, {"on": 1}, {"on": True, "x": 1}):
        assert c.post(AT + "only-account", json=body, headers=HOME).status_code == 422, body
    assert c.get(AT + "secrets").status_code == 404


def test_the_switch_and_the_connection(c):
    assert c.post(AT + "only-account", json={"on": False}, headers=HOME).json()["message"] == "Any account you sign in to can be used now."
    assert row(c, "only")["on"] is False
    c.post(LINK + "pause", json={}, headers=HOME)
    screen = c.get(AT + "screen").json()["screen"]
    assert screen["state"] == "off" and screen["note"]["title"] == "Redshift is off for now."
    c.post(LINK + "resume", json={}, headers=HOME)
    assert c.get(AT + "screen").json()["screen"]["state"] == "connected"
    c.post(LINK + "disconnect", json={}, headers=HOME)   # the sample's first Disconnect fails on purpose
    c.post(LINK + "disconnect", json={}, headers=HOME)
    assert c.get(AT + "screen").json()["screen"]["state"] == "not-connected"
    pick(c, region="us-east-1", warehouse="provisioned:orders")
    assert c.get(AT + "screen").json()["screen"]["state"] == "connected"


def test_only_an_admin_of_the_tool(c):
    assert c.get(AT + "screen").status_code == c.get(AT + "warehouse").status_code == 200
    be(c, "jordan-lee")   # the same answer as for a tool that is not there
    assert c.get(AT + "screen").status_code == c.get(AT + "warehouse").status_code == 404
    assert pick(c, region="us-east-1", warehouse=None).status_code == 404
    assert c.post(AT + "only-account", json={"on": False}, headers=HOME).status_code == 404


def test_an_older_tool_without_these_answers_opens_as_before(c):
    old = "/api/v1/plugins/lamps/setup/"
    assert c.get(old + "screen").json() == {"screen": None} and c.get(old + "screen?check=1").json() == {"screen": None}
    no = c.get(old + "warehouse")
    assert no.status_code == 404 and "does not have this screen yet" in no.json()["error"]
    assert c.get("/api/v1/plugins/lamps/settings").status_code == 200


def test_a_real_tools_file_is_left_alone(tmp_path):
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    text = json.dumps({"id": "redshift", "base_url": "http://127.0.0.1:9999", "token_file": "/nowhere"})
    (folder / "redshift.json").write_text(text)
    c = sample_console(tmp_path)
    assert (folder / "redshift.json").read_text() == text and c.get("/sample-tool-redshift/v1/plugin.json").status_code == 404
    (folder / "redshift.json").unlink()


def test_the_stand_in_answers_only_the_console(c, tmp_path):
    assert c.get("/sample-tool-redshift/v1/settings/page").status_code == 401
    assert sorted(sample.unplug_leftovers(tmp_path / "plugins.d")) == ["ec2", "glue", "lamps", "ledger", "redshift"]
