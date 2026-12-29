"""The sample tool's tab Lamp times (sample_times.py): the list in its three states, the form, the plan, the save and the yes. In memory only."""

from __future__ import annotations

import pytest

from tidewater_console import sample

OWN = {"times": "own", "days": ["tue", "mon"], "on": "09:00", "off": "17:00", "time_zone": "UTC"}


def row(tool, key, example=""):
    doc = tool.page("timers/times", {"example": example})
    return doc, next(r for r in doc["rows"] if r["key"] == key)


def ask(tool, fields, lamp="porch-01"):
    return tool.plan({"action": "times-set", "lamp": lamp, "fields": fields})


def test_the_tab_leads_to_the_list_in_its_three_states():
    tool = sample.Lamps()
    links = tool.page("timers")["links"]
    assert links[0]["key"] == "times" and links[0]["open"] == "/v1/pages/timers/times"
    normal, empty, wrong = (row(tool, "gate-01", e)[0] for e in ("", "empty", "wrong"))
    assert len(normal["rows"]) == 240 and normal["head"]["check"]["text"] == "1 waits for a yes"
    assert "head" not in empty and {r["cells"]["times"] for r in empty["rows"]} == {"None"}
    assert empty["board"][0]["panels"][0]["title"] == "No lamp has times yet"
    assert wrong["head"]["check"] == {"text": "Checking has stopped", "tone": "broken"}
    assert tool.page("timers/other") is None


def test_times_are_set_changed_and_taken_away():
    tool = sample.Lamps()
    status, card = ask(tool, OWN)
    assert status == 200 and card["will"][0] == "Mon, Tue, on 09:00, off 17:00 (UTC)." and card["confirm_label"] == "Set these times"
    assert row(tool, "porch-01")[1]["cells"]["times"] == "None"   # a plan changes nothing
    assert tool.apply({"plan": card["plan"]})[1]["status"] == "done"
    assert row(tool, "porch-01")[1]["actions"][0]["label"] == "Change"
    assert {f["key"]: f["default"] for f in tool.times.form("porch-01")["fields"]} == {**OWN, "days": ["mon", "tue"]}
    away = ask(tool, {"times": "never"})[1]
    assert away["confirm_label"] == "Take the times away" and tool.apply({"plan": away["plan"]})[0] == 200
    assert ask(tool, {"times": "never"})[1] == {"status": "nothing to do"}


def test_a_yes_holds_for_the_times_that_were_shown():
    tool = sample.Lamps()
    yes = row(tool, "cellar-01")[1]["actions"][0]
    assert yes["label"] == "Say yes"
    plan = tool.plan(yes["plan"])[1]["plan"]
    tool.apply({"plan": ask(tool, OWN, "cellar-01")[1]["plan"]})
    assert tool.apply({"plan": plan})[0] == 409
    other = sample.Lamps()
    assert other.apply({"plan": other.plan(yes["plan"])[1]["plan"]})[0] == 200
    assert "yes" not in row(other, "cellar-01")[1]["facets"]


@pytest.mark.parametrize("fields, wrong", [
    ({**OWN, "days": []}, "days"), ({**OWN, "off": "09:00"}, "off"), ({**OWN, "off": None}, "off"), ({**OWN, "on": "9"}, "on"),
    ({**OWN, "time_zone": "Mars"}, "time_zone"), ({**OWN, "times": ["own"]}, "times"), (None, "times"), ("own", "times")])
def test_a_wrong_answer_is_said_beside_its_field(fields, wrong):
    status, doc = ask(sample.Lamps(), fields)
    assert status == 422 and list(doc["problems"]) == [wrong]


def test_odd_plans_change_nothing():
    tool = sample.Lamps()
    before = row(tool, "porch-01")[0]
    assert ask(tool, OWN, ["x"])[0] == 404 and tool.times.form("nope") is None
    for plan in ({"lamp": "nope"}, {"lamp": "porch-01", "times": "soon"}, {"lamp": "porch-01", "times": {"days": []}}):
        assert tool.apply({"plan": {"action": "times-set", **plan}})[0] in (404, 422)
    assert row(tool, "porch-01")[0] == before


def ask_many(tool, keys, fields):
    return tool.plan({"action": "times-several", "several": {"keys": keys}, "fields": fields})


def test_several_lamps_get_times_with_one_plan_and_one_undo():
    tool = sample.Lamps()
    page = row(tool, "attic-01")[0]
    assert page["several_form"]["form"] == "/v1/forms/lamp-times-several" and row(tool, "attic-07")[1]["pick"] == {"id": "attic-07", "not": "It has no timer, so it cannot have times."}
    assert "replace" not in [f["key"] for f in tool.times.form_several({"servers": "3", "with": "0"})["fields"]]
    assert tool.times.form_several({"servers": "3", "with": "x"})["title"] == "On and off times for 3 lamps"
    assert tool.times.form_several({"servers": "3", "with": "1"})["fields"][-1]["label"] == "Also change the 1 lamp that has times already"
    keys = [f"attic-{n:02d}" for n in range(1, 8)] + ["cellar-01"]
    card = ask_many(tool, keys, {**OWN, "replace": True})[1]
    assert [s["id"] for s in card["servers"]] == ["attic-01", "attic-02", "attic-04", "attic-06", "cellar-01"] and len(card["left_out"]) == 3
    assert row(tool, "attic-01")[1]["cells"]["times"] == "None"   # a plan changes nothing
    done = tool.apply({"plan": card["plan"]})[1]
    assert done["status"] == "differs" and [b["name"] for b in done["not_done"]] == ["attic-06"]
    assert tool.apply({"plan": card["plan"]})[0] == 409           # good once
    assert tool.apply({"plan": done["undo_plan"]})[1]["message"] == "Undone for 4 lamps. Read back: all as before."
    assert row(tool, "attic-04")[1]["cells"]["times"].startswith("Monday to Friday") and "yes" in row(tool, "cellar-01")[1]["facets"]


def test_several_with_nothing_left_to_do_or_nothing_ticked():
    tool = sample.Lamps()
    assert ask_many(tool, ["attic-04", "attic-03"], {**OWN, "replace": False})[1]["status"] == "nothing to do"
    assert ask_many(tool, ["attic-01"], {"times": "never"})[1]["left_out"][0]["why"] == "without times already"
    for keys in ([], ["nope"], "attic-01", [["x"]], ["attic-01"] * 201):
        assert ask_many(tool, keys, OWN)[0] == 422
    assert ask_many(tool, ["attic-01"], {**OWN, "days": []})[0] == 422
    assert tool.apply({"plan": {"action": "times-several", "undo": False, "lamps": []}})[0] == 409
