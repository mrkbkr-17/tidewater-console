"""The sample's fans: Remove makes no plan before the name is typed, as the tools for other storage providers do."""

from __future__ import annotations

from tests.test_sample_mode import signed_in

PLAN, APPLY = "/api/v1/plugins/lamps/plan", "/api/v1/plugins/lamps/apply"
ASK = {"action": "fan-remove", "fan": "old-fan"}
WORDS = "Type the fan's name to remove it (old-fan)."


def test_no_plan_without_the_name_and_none_with_another(tmp_path):
    c = signed_in(tmp_path)
    for body in (ASK, {**ASK, "confirm": "cellar-fan"}, {**ASK, "confirm": ["old-fan"]}):
        r = c.post(PLAN, json=body)
        assert r.status_code == 422 and r.json()["fields"] == {"confirm": WORDS} and r.json()["error"].endswith(WORDS)


def test_the_name_gives_the_plan_and_the_change_still_needs_it(tmp_path):
    c = signed_in(tmp_path)
    plan = c.post(PLAN, json={**ASK, "confirm": "old-fan"}).json()
    assert plan["status"] == "planned" and plan["confirm_name"] == "old-fan"
    r = c.post(APPLY, json={"plan": plan["plan"]})
    assert r.status_code == 422 and r.json()["fields"] == {"confirm": WORDS}
    assert c.post(APPLY, json={"plan": plan["plan"], "confirm": "old-fan"}).json()["status"] == "done"
    assert c.post(PLAN, json={**ASK, "confirm": "old-fan"}).status_code == 404


def test_a_running_fan_is_stopped_first(tmp_path):
    assert signed_in(tmp_path).post(PLAN, json={"action": "fan-remove", "fan": "hall-fan"}).status_code == 409
