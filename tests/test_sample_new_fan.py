"""The sample tool's New fan (sample_new_fan.py), and how the console passes a refusal's buttons on."""

from __future__ import annotations

import json

import pytest

from tidewater_console import sample
from tidewater_console.plugins.client import Caller, PluginError, ways_on

GOOD = {"name": "porch-fan", "network": "house", "address": "yes", "reach": "default", "times": "never"}


def ask(tool, **more):
    return tool.plan({"action": "fan-new", "fields": {**GOOD, **more}})


def fields(tool, example=""):
    return {f["key"]: f for f in tool.new_fan.form("new-fan", {"example": example})["fields"]}


def test_the_form_in_its_three_states():
    tool = sample.Lamps()
    normal, empty, wrong = (fields(tool, e) for e in ("", "empty", "wrong"))
    assert len(normal["wall"]["choices"]) > 200 and normal["address"]["vary"]["values"]["office"]["default"] == "shared"
    assert "wall" not in empty and len(empty["reach"]["choices"]) == 1
    assert wrong["wall"]["default"] == "open-remote" and tool.new_fan.form("other", {}) is None


def test_a_plan_leads_back_and_out_of_its_drawback():
    tool = sample.Lamps()
    assert "ways" not in ask(tool)[1] and ask(tool)[1]["back"]["fields"] == GOOD
    for net, label in (("house", "Give it a way out"), ("back-room", "Use the house network")):
        doc = ask(tool, network=net, address="no")[1]
        assert doc["confirm_label"] == "Make it anyway" and doc["ways"][0]["label"] == label
        status, after = tool.plan(doc["ways"][0]["plan"])
        assert status == 200 and "ways" not in after and after["confirm_label"] == "Make this fan"


def test_an_open_group_is_refused_until_its_port_is_closed():
    tool = sample.Lamps()
    status, doc = ask(tool, reach="group", wall="open-remote", times="nights")
    assert status == 422 and list(doc["problems"]) == ["wall"]
    close = doc["ways"][0]
    form = tool.new_fan.form("new-fan-close", {"group": close["form"].partition("group=")[2]})
    plan = tool.plan({**form["submit"]["plan"], "fields": {"pick": "all"}})[1]["plan"]
    assert tool.apply({"plan": plan})[1]["status"] == "done" and tool.apply({"plan": plan})[0] == 409
    status, doc = tool.plan(close["then"])
    assert status == 200 and any(x.startswith("With its times, about") for x in doc["summary"])
    done = tool.apply({"plan": doc["plan"]})[1]
    assert done["status"] == "done" and "times are saved" in done["message"] and "porch-fan" in {r["key"] for r in tool.page("fans")["rows"]}
    assert tool.apply({"plan": doc["plan"]})[0] == 409 and ask(tool)[0] == 422


def test_a_group_opened_after_the_plan_is_refused_at_the_last_step_with_the_same_buttons():
    tool = sample.Lamps()
    status, doc = ask(tool, reach="group", wall="opens-later")
    assert status == 200 and doc["confirm_label"] == "Make this fan"
    status, no = tool.apply({"plan": doc["plan"]})
    assert (status, no["status"], [w["key"] for w in no["ways"]]) == (200, "refused", ["close", "back"]) and "porch-fan" not in tool.fans
    assert no["ways"][1]["back"]["fields"] == no["ways"][0]["then"]["fields"] == {**GOOD, "reach": "group", "wall": "opens-later"}
    tool.apply({"plan": tool.plan({"action": "fan-close", "group": "opens-later"})[1]["plan"]})
    assert tool.apply({"plan": tool.plan(no["ways"][0]["then"])[1]["plan"]})[1]["status"] == "done" and "porch-fan" in tool.fans


@pytest.mark.parametrize("more, wrong", [({"name": "A b"}, "name"), ({"name": 3}, "name"), ({"network": ["x"]}, "network"), ({"address": "shared"}, "address"),
                                         ({"reach": "all"}, "reach"), ({"reach": "group", "wall": "nope"}, "wall"), ({"times": "own", "days": [], "off": "18:00"}, "days")])
def test_a_wrong_answer_is_said_beside_its_field(more, wrong):
    status, doc = ask(sample.Lamps(), **more)
    assert status == 422 and wrong in doc["problems"] and "ways" not in doc


def test_a_refusals_buttons_go_through_with_the_answers_as_they_were(tmp_path):
    then = {"action": "x", "fields": {"tags": ["a=b"], "disk": 8, "note": "111122223333"}}
    sent = [{"key": "close", "label": "Close it", "form": "/v1/forms/c", "then": then}, "odd", *({"label": str(n)} for n in range(9))]
    token = tmp_path / "t"
    token.write_text("t" * 40)
    token.chmod(0o600)
    caller = Caller(transport=lambda *a, **k: (422, json.dumps({"message": "No.", "ways": sent}).encode()))
    reg = {"id": "lamps", "base_url": "http://127.0.0.1:1", "token_file": str(token)}
    with pytest.raises(PluginError) as e:
        caller.call(reg, "POST", "/v1/plan", {"id": "p", "name": "P", "roles": ["tidewater_admin"]}, {})
    assert e.value.ways[0]["then"] == then and len(e.value.ways) == 5
    assert ways_on("no", str, str) == [] and ways_on([{"label": "a SECRET", "then": {"k": ["SECRET"]}}], lambda t: t.replace("SECRET", "-"), str)[0]["then"] == {"k": ["-"]}
