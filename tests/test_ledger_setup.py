"""Ledger in the first setup: its budget is kept with its choice, goes along when its setup file is asked for, and is read with Ledger
(setup_choices/store.py, tool_steps/tool_page.py, tool_steps/budget.py).

Offline: a made-up Ledger served in process, made-up addresses, AWS's documentation account numbers.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import pytest

from test_setup_choices import confirm, get, patch
from test_tool_page import ONE as ACCOUNT, back, page_tool, press
from test_tool_steps import step, world  # noqa: F401
from tidewater_console.tool_steps import budget as B
from tidewater_console.tool_steps import connect as C

URL, BUDGET = "/api/v1/setup/tools/ledger", "/api/v1/setup/budget"
SAM, BILLS = "sam@example.com", "bills+aws@example.com"
WIRE = {"amount": 50, "spent": 12.5, "points": [50, 80, 100], "emails": [SAM], "read_at": "2026-12-25T16:00:00Z"}
LEVELS = [{"value": v, "title": v, "text": "What it does.", "allows": "What AWS allows."} for v in ("look", "budget", "both")]
OWN = {"text": "{}", "stack": "tidewater-budget", "file": "tidewater-budget-setup.json"}


@pytest.fixture()
def w(world):  # noqa: F811
    world.data.mkdir(exist_ok=True)
    world.sign_in()
    world.app.state.setup_choices.facts = lambda person: [{"id": "ledger", "levels": LEVELS, "can": [], "cant": []}, {"id": "ec2", "levels": LEVELS[:1]}]
    return world


def installed(w) -> Any:
    tool = page_tool(w, "ledger", [])
    tool.page.update(name="Ledger", levels=LEVELS, stack="tidewater-ledger", file="tidewater-ledger-setup.json")
    tool.at["stack"] = "tidewater-ledger"
    return tool


def chosen(w, level: str = "both", **budget: Any) -> dict[str, Any]:
    patch(w, tools=["ledger"], signin="admin", each={"ledger": {"level": level, "region": "us-east-1"}})
    return patch(w, each={"ledger": {"budget": budget}}) if budget else get(w)


def turned_on(w, tool: Any) -> None:
    press(w, "first", url=URL, level="both", region="us-east-1")
    assert w.client.get(URL + "/file").status_code == 200
    back(w, [b for c, b in tool.got if c == "file"][-1]["return_key"], "tidewater-ledger:1:made-up")
    press(w, "connect", url=URL, account=ACCOUNT)
    assert tool.page["on"] is True


def test_the_amount_and_the_addresses_are_part_of_what_is_confirmed(w, caplog):
    assert "budget" not in chosen(w, "look")["each"]["ledger"]
    with caplog.at_level(logging.DEBUG):
        marks = [chosen(w)["mark"], chosen(w, amount=" $1,200.50 ")["mark"], patch(w, each={"ledger": {"budget": {"emails": [SAM, SAM.upper()]}}})["mark"]]
        assert len(set(marks)) == 3 and get(w)["each"]["ledger"]["budget"] == {"amount": "1200.50", "emails": [SAM]}
        assert confirm(w)["confirmed"]
        assert patch(w, each={"ledger": {"budget": {"amount": "1200.50"}}})["confirmed"]          # the same again
        assert patch(w, each={"ledger": {"budget": {"amount": "60"}}})["confirmed"] is None
    assert "example.com" not in caplog.text


def test_nothing_is_confirmed_before_both_are_there(w):
    chosen(w)
    assert set(confirm(w, status=422)["fields"]) == {"each.ledger.budget.amount", "each.ledger.budget.emails"}
    chosen(w, amount="50")
    assert set(confirm(w, status=422)["fields"]) == {"each.ledger.budget.emails"}


def test_without_budget_warnings_nothing_of_a_budget_is_kept(w):
    chosen(w, amount="50", emails=[SAM])
    assert "budget" not in patch(w, each={"ledger": {"level": "look"}})["each"]["ledger"]
    assert SAM not in (w.data / "setup-tools.json").read_text() and w.app.state.setup_choices.budget_of("ledger") is None


@pytest.mark.parametrize("each,field", [
    ({"ledger": {"budget": {"amount": "0"}}}, "each.ledger.budget.amount"), ({"ledger": {"budget": {"emails": ["sam"]}}}, "each.ledger.budget.emails"),
    ({"ledger": {"budget": {}}}, "each.ledger.budget"), ({"ledger": {"budget": {"cents": 5}}}, "each.ledger.budget"), ({"ledger": {"budget": "50"}}, "each.ledger.budget"),
    ({"ledger": {"level": "look", "budget": {"amount": "50"}}}, "each.ledger.budget"), ({"ec2": {"budget": {"amount": "50"}}}, "each.ec2")])
def test_what_is_wrong_is_said_by_its_field_and_nothing_changes(w, each, field):
    chosen(w)
    patch(w, tools=["ledger", "ec2"])
    before = get(w)
    r = patch(w, 422, each=each)
    assert list(r["fields"]) == [field] and get(w) == before


def test_the_setup_file_gets_the_budget_that_was_confirmed_and_none_with_costs_alone(w):
    tool = installed(w)
    chosen(w, amount="50", emails=[SAM, BILLS])
    confirm(w)
    press(w, "first", url=URL, level="both", region="us-east-1")
    assert w.client.get(URL + "/file").status_code == 200
    assert tool.got[-1][1]["budget"] == {"amount": "50", "emails": [SAM, BILLS]}
    patch(w, each={"ledger": {"level": "look"}})
    confirm(w)
    press(w, "first", url=URL, level="look", region="us-east-1")
    assert w.client.get(URL + "/file").status_code == 200 and "budget" not in tool.got[-1][1]


def test_a_change_of_a_ledger_that_has_warnings_leaves_the_budget_to_what_aws_has(w):
    tool = installed(w)
    chosen(w, amount="50", emails=[SAM])
    confirm(w)
    turned_on(w, tool)
    press(w, "leave", url=URL)
    press(w, "change", url=URL)
    press(w, "level", url=URL, level="budget")
    assert w.client.get(URL + "/file").status_code == 200
    assert tool.got[-1][1]["change"] is True and "budget" not in tool.got[-1][1]


def test_the_budget_is_read_with_ledger_and_not_with_s3(w):
    s3 = w.install("buckets", [step("aws-connect")])
    w.app.state.tool_steps.progress.set("buckets", "aws-connect", "done")
    tool = installed(w)
    chosen(w, amount="50", emails=[SAM])
    confirm(w)
    turned_on(w, tool)
    doc = w.client.get(BUDGET).json()
    assert [doc[k] for k in ("ledger", "offered", "state", "amount", "emails", "account", "own_file")] == [True, True, "off", "50", [SAM], ACCOUNT, ""]
    tool.tool.answers["budget"] = [{"budget": WIRE}]
    doc = w.client.post(BUDGET, json={"action": "check"}).json()
    assert doc["budget"] == WIRE and doc["state"] == "on" and tool.tool.got[-1][:3] == ("POST", "/v1/setup/connect/budget", {"fresh": True})
    assert not [g for g in s3.got if g[1].endswith("/budget")]
    tool.tool.answers["budget"] = [(422, {"error": "It can’t be read now.", "reason": "refused"})]
    doc = w.client.post(BUDGET, json={"action": "check"}).json()
    assert (doc["state"], doc["look"], doc["look_problem"], doc["amount"]) == ("on", "no_answer", "It can’t be read now.", "50") and "budget" not in doc
    assert w.client.post(BUDGET, json={"action": "save", "input": {"amount": "5", "emails": [SAM]}}).status_code == 409
    assert w.client.get(BUDGET + "/file").status_code == 409   # it is in Ledger's own file
    w.app.state.tool_steps.disconnected("ledger", "turn-on")
    assert w.app.state.tool_steps.budget.state("ledger/budget")["state"] == "off"


def test_with_a_ledger_for_costs_alone_the_budget_is_the_consoles_own_in_the_same_account(w):
    installed(w).page.update(on=True, level="look", account=ACCOUNT, region_now="eu-west-1")
    doc = w.client.get(BUDGET).json()
    assert (doc["offered"], doc["ledger"], doc["state"], doc["account"]) == (True, False, "off", ACCOUNT) and "region=eu-west-1" in doc["upload"]


def test_a_budget_with_a_file_of_its_own_is_handed_out_apart(w):
    tool = installed(w)
    tool.says["file"] = (200, {"text": "{}", "budget_file": OWN})
    chosen(w, amount="50", emails=[SAM])
    confirm(w)
    turned_on(w, tool)
    doc = w.client.get(BUDGET).json()
    assert (doc["own_file"], doc["stack"]) == (OWN["file"], "tidewater-budget") and "own" not in doc and doc["upload"].endswith("stackName=tidewater-budget")
    r = w.client.get(BUDGET + "/file")
    assert r.text == "{}" and r.headers["content-disposition"] == 'attachment; filename="tidewater-budget-setup.json"'


@pytest.mark.parametrize("raw", [None, "x", {}, {**OWN, "text": ""}, {**OWN, "stack": "other"}, {**OWN, "file": "../x.json"}, {**OWN, "text": "x" * 30_000}])
def test_a_file_that_is_none_is_not_kept(raw):
    assert B.read_own(raw) is None and B.read_own(OWN) == OWN
