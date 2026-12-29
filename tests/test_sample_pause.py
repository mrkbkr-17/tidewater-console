"""The made-up fan's cards in the sample copy: every state opens, each pick has its plan, and the cleaning moves by itself."""

from __future__ import annotations

import pytest

from tidewater_console.sample_pause import HOW, STATES, STEP_SECONDS, WORK, PauseCards


@pytest.mark.parametrize("state", STATES)
def test_every_pick_that_is_offered_has_a_plan_and_an_end(state):
    cards = PauseCards()
    form = cards.form("pause", state)
    offered = [c for c in form["fields"][0]["choices"] if not c.get("disabled")]
    assert form["can"] == bool(offered) and ("note" in form) == (state == "look")
    for c in offered:
        status, plan = cards.plan({"action": "pause", "fields": {"pick": c["value"], "minutes": "60", "show": state}})
        assert status == 200 and plan["will"] and plan["wont"] and plan["undo"] and plan["confirm_label"]
        status, done = cards.apply(plan["plan"])
        assert status == 200 and done["message"] and done["next"]


def test_a_pick_or_a_time_that_is_not_offered_is_refused():
    cards = PauseCards()
    for fields, wrong in (({"pick": "self", "show": "look"}, "pick"), ({"pick": ["x"]}, "pick"), ({"pick": "self", "minutes": "7"}, "minutes"), (None, "pick")):
        status, doc = cards.plan({"action": "pause", "fields": fields})
        assert status == 422 and list(doc["problems"]) == [wrong]


def test_the_cleaning_moves_by_itself_and_can_be_stopped_early_only():
    now = [1000.0]
    cards = PauseCards(lambda: now[0])
    assert cards.page(WORK)["steps"] == [] and cards.apply({"action": "clean-stop"})[0] == 409
    assert cards.apply({"action": "clean"})[1]["open"] == f"/v1/pages/{WORK}"
    page = cards.page(WORK)
    assert page["running"] and [s["state"] for s in page["steps"]] == ["now", "wait", "wait", "wait"]
    now[0] += STEP_SECONDS * 2
    assert cards.page(WORK)["actions"] == [] and cards.apply({"action": "clean-stop"})[0] == 409
    now[0] += STEP_SECONDS * 2
    assert not cards.page(WORK)["running"] and cards.page(WORK)["title"] == "Clean 4 blades"
    cards.apply({"action": "clean"})
    assert cards.apply({"action": "clean-stop"})[0] == 200
    now[0] += STEP_SECONDS * 4
    assert cards.page(WORK)["note"]["title"].startswith("Stopped.")


def test_every_example_opens_and_other_addresses_do_not():
    cards = PauseCards()
    for link in cards.page("pause")["links"]:
        assert cards.page(link["open"].removeprefix("/v1/pages/"))["note"]["title"]
    assert len(HOW) == len(cards.page("pause")["links"]) and cards.page(WORK + "/other") is None and cards.form("other", None) is None
    assert cards.plan({"action": "switch"}) is None and cards.apply({"action": "switch"}) is None and cards.apply(None) is None
