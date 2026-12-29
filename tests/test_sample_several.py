"""The sample tool's Motors: several picked, one plan, one that fails, Undo (contract section 4, "Several at once")."""

import pytest

from tidewater_console import sample_several
from tidewater_console.sample import Lamps


@pytest.fixture
def clock(monkeypatch):
    now = [100.0]
    monkeypatch.setattr(sample_several.time, "monotonic", lambda: now[0])
    return now


def plan(tool, verb, *names):
    return tool.plan({"action": f"motor-{verb}", "several": {"names": list(names)}})


def state(tool, name):
    return next(r["status"] for r in tool.page("motors")["rows"] if r["title"] == name)


def test_the_list_is_long_and_only_a_named_motor_can_be_picked(clock):
    rows = Lamps().page("motors")["rows"]
    assert len(rows) == 312 and len({r["key"] for r in rows}) == 312
    assert [r["pick"].get("not") for r in rows if "name" not in r["pick"]] == ["Give it a name to pick it here."]


def test_stop_several_one_fails_then_undo(clock):
    tool = Lamps()
    status, doc = plan(tool, "stop", "well-1", "well-2", "well-3", "main-feed", "fire-line", "cellar-drain")
    assert status == 200 and [s["name"] for s in doc["servers"]] == ["well-1", "well-2"] and doc["title"] == "Stop 2 motors?"
    assert {x["name"]: x["why"] for x in doc["left_out"]} == {
        "well-3": "is tagged Keep. To stop it anyway, open it and do it there.",
        "main-feed": "is production. To stop it anyway, open it and do it there.",
        "fire-line": "is locked against stopping.", "cellar-drain": "is stopped already"}
    assert state(tool, "well-1") == "Running"       # a plan changes nothing
    assert tool.apply({"plan": doc["plan"]})[1]["status"] == "accepted" and state(tool, "well-1") == "Stopping"
    clock[0] += 5
    status, went = tool.apply({"plan": doc["plan"]})      # sent again: only answered
    assert went["status"] == "differs" and list(went["result"]["found"].values()) == ["stopped"]
    assert (state(tool, "well-1"), state(tool, "well-2")) == ("Stopped", "Running")
    back = went["undo_plan"]
    assert back["action"] == "motor-start" and tool.apply({"plan": back})[1]["status"] == "accepted"
    clock[0] += 5
    assert state(tool, "well-1") == "Running"


def test_what_cannot_be_planned_or_applied(clock):
    tool = Lamps()
    assert plan(tool, "stop", "well-3")[1]["status"] == "nothing to do"
    assert plan(tool, "stop", "well-1", "jetty-1")[0] == 422        # two houses
    assert plan(tool, "stop", "nobody")[0] == 409 and plan(tool, "stop")[0] == 422 and plan(tool, "burn", "well-1")[0] == 422
    good = plan(tool, "stop", "well-1")[1]["plan"]
    assert tool.apply({"plan": {**good, "motors": ["p-1004"]}})[0] == 422        # not as it was made
    assert tool.plan({"action": "motor-stop", "motor": "p-1004"})[1]["status"] == "planned"      # one by one, production too
    assert tool.plan({"action": "motor-stop", "motor": ["x"]})[0] == 404
    assert tool.page("motors/p-1004")["title"] == "main-feed" and tool.page("motors/none") is None


def test_at_most_fifty_in_one_plan(clock):
    tool = Lamps()
    names = [r["title"] for r in tool.page("motors")["rows"] if r["status"] == "Stopped" and r["facets"]["house"] == "Town house"][:60]
    doc = plan(tool, "start", *names)[1]
    assert len(doc["servers"]) == 50 and len(doc["left_out"]) == 10
