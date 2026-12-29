"""The sample tool's calmer form (sample_calm.py): it carries every name of the contract's "A calmer form", its plan is the calmer one, and nothing is made."""

from __future__ import annotations

from tidewater_console import sample, sample_calm

GOOD = {"name": "ana-dev-fan", "project": "ana", "env": "dev", "power": "mains", "quiet": "auto", "owner": "ana", "lock": "off", "kind": "standard",
        "tags": [{"key": "project", "value": "ana"}, {"key": "cost-center", "value": "4200"}], "protection_locked": True}


def ask(**more):
    return sample.Lamps().plan({"action": "fan-calm", "fields": {**GOOD, **more}})


def test_the_form_shows_every_small_part():
    doc = sample_calm.form()
    f = {x["key"]: x for x in doc["fields"]}
    assert doc["look"] == "calm" and doc["promise"]["points"] and doc["foot"]
    assert f["tags"]["ask_first"] and f["socket"]["only_when"] and f["lock"]["locked"] and f["lock"]["row"]["off"]
    assert f["kind"]["row"]["label"] == "Advanced settings" and f["kind"]["row"]["untouched"]
    assert f["quiet"]["other"]["inline"] and f["quiet"]["vary"]["values"]["fast"]["allow_other"] is False and f["quiet"]["choices"][0]["line"]
    assert f["power"]["choices"][1]["disabled"] and f["name"]["suffix"]
    assert f["power"]["help_card"]["steps"] and f["socket"]["help_card"]["different"]


def test_a_good_form_gets_the_calmer_plan_and_nothing_is_made():
    status, doc = ask()
    assert status == 200 and doc["title"] == "Check the new fan" and doc["good_to_know"] and doc["confirm_name"] is None and "confirm_warning" not in doc
    assert doc["chosen"][0] == {"label": "Fan name", "value": "ana-dev-fan", "name": True}
    assert {"label": "Power", "value": "From the wall"} in doc["chosen"] and {"label": "Tags", "value": "cost-center=4200"} in doc["chosen"]
    tool = sample.Lamps()
    before = dict(tool.fans)
    assert tool.apply({"plan": doc["plan"]})[1]["message"] == "This is a sample: no fan was made." and tool.fans == before
    assert ask(kind="fast", quiet="never", socket="s4")[1]["plan"]["name"] == "ana-dev-fan--s4--x-fan"
    assert ask(quiet="LOW:30, OFF:90")[0] == 200


def test_wrong_answers_are_said_by_their_field():
    tool = sample.Lamps()
    taken = next(iter(tool.fans))
    for more, field in (({"name": "A"}, "name"), ({"name": taken}, "name"), ({"tags": []}, "tags"), ({"tags": "x"}, "tags"), ({"kind": "fast"}, "socket"), ({"quiet": "soon"}, "quiet"),
                        ({"power": "solar"}, "power"), ({"protection_locked": False, "lock": "soft"}, "lock_days")):
        status, doc = ask(**more)
        assert status == 422 and list(doc["problems"]) == [field]
    assert tool.plan({"action": "fan-calm", "fields": None})[0] == 422


def test_a_hard_lock_asks_for_the_name():
    doc = ask(protection_locked=False, lock="hard", lock_days=30)[1]
    assert doc["confirm_name"] == "ana-dev-fan" and doc["confirm_warning"]["title"] and "30 days" in doc["good_to_know"][0]
    tool = sample.Lamps()
    assert tool.apply({"plan": doc["plan"], "confirm": "other"})[0] == 422
    assert tool.apply({"plan": doc["plan"], "confirm": "ana-dev-fan"})[0] == 200
    assert ask(protection_locked=False, lock="soft", lock_days=30)[1]["confirm_name"] is None
