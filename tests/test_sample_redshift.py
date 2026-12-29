"""See everyone's queries (GET and POST /v1/setup/queries) through the console, with the sample's made-up Redshift: for the team only,
nothing changed without its plan. Offline; nothing reaches a cloud."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from test_console import become, sample_console
from test_plugins import get, world  # noqa: F401  (the fixture)

HOME = {"Origin": "http://127.0.0.1:21090"}
RS = "/api/v1/plugins/redshift"
AT = "provisioned.us-east-1."


@pytest.fixture
def c(tmp_path) -> TestClient:
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE="on")
    c.get("/signin/start")
    return c


def plan(c: TestClient, action: str, **fields):
    return c.post(f"{RS}/plan", json={"type": "redshift", "action": action, "fields": fields}, headers=HOME)


def test_the_step_is_checked_and_a_paused_warehouse_is_started_first(c):
    doc = c.get(f"{RS}/setup/queries").json()
    assert doc["state"] == "todo" and doc["warehouse"]["name"] == "orders" and doc["more"]["name"] == "archive" and len(doc["steps"]) == 3
    assert c.post(f"{RS}/setup/queries", json={"warehouse": AT + "orders"}, headers=HOME).json()["state"] == "done"
    doc = c.get(f"{RS}/setup/queries").json()   # the next one with the step to do
    assert doc["state"] == "paused" and doc["warehouse"]["name"] == "archive" and doc["more"] is None
    assert c.post(f"{RS}/setup/queries", json={"warehouse": AT + "archive"}, headers=HOME).json()["state"] == "paused"
    start = plan(c, "start", warehouse=AT + "archive").json()
    assert c.post(f"{RS}/apply", json={"plan": start["plan"]}, headers=HOME).json()["status"] == "done"
    assert c.get(f"{RS}/setup/queries").json()["state"] == "todo"
    assert c.post(f"{RS}/apply", json={"plan": start["plan"]}, headers=HOME).status_code == 409   # the same plan again
    assert plan(c, "start", warehouse=AT + "archive").json()["status"] == "nothing to do"
    assert plan(c, "start", warehouse=AT + "gone").status_code == 422 and plan(c, "moon").status_code == 422
    for example in ("done", "paused", "wrong", "none"):
        assert c.get(f"{RS}/setup/queries?example={example}").json()["state"] == example
    assert c.post(f"{RS}/setup/queries?example=wrong", json={"warehouse": AT + "orders"}, headers=HOME).json()["state"] == "wrong"
    assert c.get(f"{RS}/setup/queries?warehouse=gone").status_code == 409
    for body in ({}, {"warehouse": 7}, {"warehouse": "x" * 301}):
        assert c.post(f"{RS}/setup/queries", json=body, headers=HOME).status_code == 422


def test_off_for_now_and_somebody_who_is_no_admin(c):
    c.app.state.sample_warehouses.more.connection = lambda: "paused"
    assert c.get(f"{RS}/setup/queries").status_code == 409 and plan(c, "start", warehouse=AT + "archive").status_code == 409
    c.app.state.sample_warehouses.more.connection = lambda: "on"
    become(c, "jordan-lee")
    assert c.get(f"{RS}/setup/queries").status_code == 404
    assert c.post(f"{RS}/setup/queries", json={"warehouse": AT + "orders"}, headers=HOME).status_code == 404


def test_an_older_tool_a_reader_and_an_odd_answer(world, monkeypatch):
    path = "/api/v1/plugins/lamps/setup/queries"
    assert get(world, path).status_code == 404 and get(world, path, who="pat").status_code == 404
    from tidewater_console.plugins.client import Caller
    real, asked, answer = Caller.call, [], {"state": "todo", "steps": []}

    def call(self, reg, method, at, person=None, body=None, **more):
        if at == "/v1/setup/queries":
            asked.append((method, body, more.get("query")))
            return answer
        return real(self, reg, method, at, person, body, **more)
    monkeypatch.setattr(Caller, "call", call)
    assert get(world, path + "?warehouse=a&other=x").json() == answer and asked == [("GET", None, {"warehouse": "a"})]
    answer = {"steps": "x"}
    assert get(world, path).status_code == 502


def test_its_settings_lead_to_the_screen_and_say_how_it_stands(c):
    def rows():
        cards = c.get(f"{RS}/setup/screen").json()["screen"]["cards"]
        return {r["key"]: r for r in next(k for k in cards if k["key"] == "here")["rows"]}
    now = rows()
    assert now["queries"]["button"]["goes"] == "everyones-queries"
    assert now["queries"]["line"] == "In orders one step is left."
    c.post(f"{RS}/setup/queries", json={"warehouse": AT + "orders"}, headers=HOME)
    assert rows()["queries"]["tone"] == "ok"
    # Another one is picked: its step is asked for first.
    assert c.post(f"{RS}/setup/warehouse", json={"region": "us-east-1", "warehouse": "provisioned:archive"}, headers=HOME).status_code == 200
    assert rows()["queries"]["line"] == "In archive one step is left."
    assert c.get(f"{RS}/setup/queries").json()["warehouse"]["name"] == "archive"
