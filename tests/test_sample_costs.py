"""Costs and End user services in sample mode: made-up answers through the console as the pages ask for them, and
nothing of either outside sample mode. Offline; nothing reaches a cloud."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tidewater_console import sample, sample_costs
from tidewater_console.app import create_app
from tidewater_console.settings import load

from test_console import become, KEY, sample_console
from test_end_user_services import World

HOME = {"Origin": "http://127.0.0.1:21090"}
PAGES = "/api/v1/plugins/ledger/pages/"


@pytest.fixture
def c(tmp_path) -> TestClient:
    c = sample_console(tmp_path)
    c.get("/signin/start")
    return c


def be(c: TestClient, who: str) -> None:
    become(c, who)


def change(c: TestClient, body: dict) -> dict:
    plan = c.post("/api/v1/plugins/ledger/plan", json=body, headers=HOME).json()
    return c.post("/api/v1/plugins/ledger/apply", json={"plan": plan["plan"]}, headers=HOME).json()


def test_costs_is_there_for_an_admin_and_every_answer_is_marked_as_an_example(c):
    be(c, "sam-rivera")
    tool = next(p for p in c.get("/api/v1/plugins").json()["plugins"] if p["id"] == "ledger")
    assert [t["key"] for t in tool["tabs"]] == ["costs-overview", "costs-where", "costs-changed", "costs-savings", "costs-budgets"]
    asked = ["overview", "idle", "settings", "again", "change", "untagged", "budget", "by-itself", "savings", "budgets"]
    for by in ("tool", "project", "owner"):
        asked.append(f"where?by={by}")
        asked += [r["open"].removeprefix("/v1/pages/") for r in c.get(f"{PAGES}where?by={by}").json()["data"]["rows"]]
    for a in asked:
        doc = c.get(PAGES + a)
        assert doc.status_code == 200 and doc.json()["data"], a
        assert (doc.json()["contract"], doc.json()["example"], doc.json()["may_change"]) == ("costs-1", True, True), a
        assert doc.json()["may_set"] is True and doc.json()["may_press"] == dict.fromkeys(("ask", "hide", "unhide", "seen", "settings", "daily", "budget", "budget-seen"), True), a
    assert c.get(PAGES + "again").json()["data"]["may"] is True
    for gone in ("nope", "one?by=tool&value=nope", "one", "where?by=moon"):
        assert c.get(PAGES + gone).status_code == 404, gone


def test_hide_and_settings_are_kept_in_memory(c):
    be(c, "sam-rivera")
    assert change(c, {"action": "hide", "id": "ec2:forecast-lab"})["status"] == "done"
    idle = c.get(PAGES + "idle").json()["data"]
    assert (idle["amount"], len(idle["rows"]), [r["name"] for r in idle["hidden"]]) == ("91.95", 5, ["forecast-lab"])
    assert c.get(PAGES + "overview").json()["data"]["idle"]["count"] == 9  # Savings' own finds too
    assert c.get(PAGES + "one?by=project&value=research").json()["data"]["idle"] == []
    change(c, {"action": "unhide", "id": "all"})
    assert change(c, {"action": "settings", "values": {"budget": "700", "aws_idle": False, "read": "hand"}})["message"] == "Saved."
    assert c.get(PAGES + "settings").json()["data"]["values"] == {"read": "hand", "limit": "3.00", "budget": "700.00", "aws_idle": False, "early_warning": ["likely"]}
    idle = c.get(PAGES + "idle").json()
    assert {r["from"] for r in idle["data"]["rows"]} == {"ec2", "s3"} and idle["daily"]["next"] is None
    assert change(c, {"action": "ask"})["state"] == "ok"


@pytest.mark.parametrize("body", [
    {}, {"action": "moon"}, {"action": "hide", "id": "x"}, {"action": "hide", "id": "all"}, {"action": "hide", "id": ["x"]}, {"action": "settings"},
    {"action": "settings", "values": {"read": ["day"]}}, {"action": "settings", "values": {"limit": "-1"}}, {"action": "settings", "values": {"budget": 7}},
    {"action": "daily"}, {"action": "daily", "read": "hand"}, {"action": "daily", "read": "day", "most": "9.00"}, {"action": "seen", "id": "x"},
    {"action": "settings", "values": {"early_warning": "likely"}}, {"action": "settings", "values": {"early_warning": ["likely", "likely"]}},
    {"action": "settings", "values": {"early_warning": ["moon"]}}, {"action": "settings", "values": {"aws_idle": 1}}, {"action": "settings", "values": {"other": "x"}}])
def test_an_odd_change_is_refused_in_words(body):
    costs = sample_costs.Costs("tidewater_admin")
    for status, doc in (costs.plan(body), costs.apply({"plan": body}), costs.apply({"plan": None})):
        assert status == 422 and doc["message"]


def test_somebody_who_is_no_admin_gets_nothing_and_the_tool_wants_the_signed_person(c):
    be(c, "jordan-lee")
    r = c.post("/api/v1/plugins/ledger/plan", json={"action": "ask"}, headers=HOME)
    assert r.status_code == 404 and "plan" not in r.json() and c.get(PAGES + "overview").status_code == 404
    for path in ("needs", "pages/overview"):
        assert c.get(f"/sample-tool-costs/v1/{path}").status_code == 401
    for path in ("plan", "apply"):
        assert c.post(f"/sample-tool-costs/v1/{path}", json={}).status_code == 401
    for path in ("user-self-service", "my-access"):  # both addresses, with the same check
        assert c.get(f"/sample-tool/v1/{path}").status_code == 401


@pytest.mark.end_user_services
def test_end_user_services_shows_the_made_up_person_their_own_list(c):
    assert c.get("/api/v1/me").json()["end_user_services"] is True
    doc = c.get("/api/v1/end-user-services").json()
    assert doc["person"] == {"state": "ok", "username": "sam.rivera"} and doc["not_answering"] == []
    (tool,) = doc["tools"]
    answer = tool["answer"]
    assert (answer["state"], answer["complete"], answer["account"]) == ("ready", True, "111122223333")
    assert not any("open" in r for r in answer["rows"])  # no link to a bucket that is not there
    assert [r["owner"]["you"] for r in answer["rows"]] == [True, False, False, False, False]


def test_with_the_sample_tools_off_neither_is_there(tmp_path):
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_SAMPLE_TOOL="off")
    c.get("/signin/start")
    assert "end_user_services" not in c.get("/api/v1/me").json()
    assert c.get("/sample-tool-costs/v1/plugin.json").status_code == 404 and c.get(PAGES + "overview").status_code == 404


def test_a_real_costs_tool_in_a_named_folder_is_left_alone(tmp_path):
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    real = json.dumps({"id": "ledger", "base_url": "http://127.0.0.1:21999"})
    for text in (real, "not json", "[]"):
        (folder / "ledger.json").write_text(text)
        app = create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), key=KEY, folder=folder)
        assert (folder / "ledger.json").read_text() == text and app.state.sample_costs is None
    (folder / "ledger.json").write_text(json.dumps({"id": "ledger", "base_url": "http://127.0.0.1:21999/sample-tool-costs"}))  # an earlier run's own
    assert create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), key=KEY, folder=folder).state.sample_costs is not None
    assert sorted(sample.unplug_leftovers(folder)) == ["ec2", "glue", "lamps", "ledger", "redshift"] and not (folder / ".ledger.token").exists()


@pytest.mark.end_user_services
def test_outside_sample_mode_no_made_up_answer_can_be_reached_and_end_user_services_is_off(tmp_path, monkeypatch):
    def never(*a, **k):
        raise AssertionError("a real install asked for sample data")
    for name in ("Costs", "install", "identity", "access"):
        monkeypatch.setattr(sample_costs, name, never)
    monkeypatch.setenv("TIDEWATER_CONSOLE_SAMPLE_TOOL", "on")
    world = World(tmp_path)
    app = world.app
    assert app.state.settings.sample is False
    assert not hasattr(app.state, "sample_costs") and app.state.end_user_services.on() is False
    assert not any("sample-tool" in getattr(r, "path", "") for r in app.routes)
    assert not (tmp_path / "plugins.d" / "ledger.json").exists()
    # An admin, and somebody with no role here. The admin's own look at End user services holds the real tools' answers only.
    app.state.people.lands = lambda groups, on: "console"  # the door held open: the addresses themselves refuse
    admin, other = world.sign_in(usernames=("alex.moreno",)), world.sign_in(let_in=True, user_id="u-kai", usernames=("kai",), groups=("strangers",))
    for c in (admin, other):
        for path in ("plugin.json", "needs", "pages/overview", "pages/idle"):
            assert c.get(f"/sample-tool-costs/v1/{path}").status_code == 404
        assert c.get("/sample-tool/v1/user-self-service").status_code == 404
        assert c.get(PAGES + "overview").status_code == 404
        assert "end_user_services" not in c.get("/api/v1/me").json()
    assert other.get("/api/v1/end-user-services").status_code == 403
    assert [t["id"] for t in admin.get("/api/v1/end-user-services").json()["tools"]] == ["harbor"]


def test_the_numbers_are_in_the_package():
    text = Path(sample_costs.__file__).parents[1].joinpath("pyproject.toml").read_text()
    assert '"sample_costs.json"' in text and sample_costs.DATA.is_file()
