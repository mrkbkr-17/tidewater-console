"""Costs' Savings and Budgets in sample mode: made-up answers through the console. Offline; nothing reaches a cloud."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from tidewater_console import sample_costs

from test_console import sample_console
from test_sample_costs import HOME, PAGES, be, change


@pytest.fixture
def c(tmp_path) -> TestClient:
    c = sample_console(tmp_path)
    c.get("/signin/start")
    return c


def data(c: TestClient, address: str) -> dict:
    r = c.get(PAGES + address)
    assert r.status_code == 200, address
    return r.json()["data"]


def counts(page: dict) -> dict:
    return {f["key"]: f["count"] for f in page["filters"]}


def test_every_find_has_a_card_and_is_searched_and_narrowed(c):
    be(c, "sam-rivera")
    whole = data(c, "savings")
    assert counts(whole) == {"todo": 10, "off": 1, "no": 1, "saved": 3} and whole["rows"][0]["name"] == "forecast-lab"
    assert whole["tiles"][0]["amount"] == whole["amount"] == "210.93" and whole["rows"][-1]["amount"] is None
    for show in ("todo", "off", "no", "saved"):
        for r in data(c, f"savings?show={show}")["rows"]:
            assert data(c, r["open"].removeprefix("/v1/pages/"))["title"] == r["name"]
    assert [r["name"] for r in data(c, "savings?q=lena")["rows"]] == ["forecast-lab", "export-worker"]
    assert {r["name"] for r in data(c, "savings?tool=glue")["rows"]} == {"sales-crawler", "nightly-merge"}
    box = data(c, "overview")["idle"]  # the same sum and words, and the way there
    assert (box["amount"], box["text"], box["tab"]) == (whole["amount"], whole["tiles"][0]["text"], "costs-savings") and [r["id"] for r in box["first"]] == [r["id"] for r in whole["rows"][:4]]
    assert data(c, "savings?q=zebra")["empty"]["button"]["does"] == "clear"
    for odd in ("savings?show=moon", "savings?skip=x", "saving", "saving?id=nope", "budgets?show=moon", "budgets?skip=-1"):
        assert c.get(PAGES + odd).status_code == 404, odd


def test_put_off_not_for_us_and_undo(c):
    be(c, "sam-rivera")
    lab = "ec2:forecast-lab"
    done = change(c, {"action": "put-off", "id": lab, "for": "month"})
    assert done["message"] == "forecast-lab is put off until Jan 24." and counts(data(c, "savings"))["off"] == 2
    assert data(c, "savings?show=off")["rows"][0]["small"] == "Put off by Sam Rivera"
    assert change(c, done["undo"])["undo"] is None and counts(data(c, "savings"))["off"] == 1
    change(c, {"action": "not-for-us", "id": lab, "reason": "need"})
    assert data(c, "overview")["idle"]["count"] == 9  # it is in no sum of Overview either
    assert change(c, {"action": "bring-back", "id": lab})["message"] == "forecast-lab is back in the list."
    be(c, "jordan-lee")
    assert c.post("/api/v1/plugins/ledger/plan", json={"action": "put-off", "id": lab, "for": "month"}, headers=HOME).status_code == 404


def test_a_budget_is_set_removed_and_its_warning_put_away(c):
    be(c, "sam-rivera")
    whole = data(c, "budgets")
    assert [(r["name"], r["label"]) for r in whole["rows"]] == [("reports", "Passed"), ("shop", "Likely over"), ("research", "Within it"), ("crm", "Within it"), ("website", "No budget")]
    assert [w["row"]["name"] for w in whole["warnings"]] == ["reports", "shop"] and whole["tiles"]["whole"]["words"] == "$68.05 over. So far $474.10."
    done = change(c, {"action": "budget-seen", "id": whole["warnings"][0]["id"]})
    assert len(data(c, "budgets")["warnings"]) == 1
    change(c, done["undo"])
    assert len(data(c, "budgets")["warnings"]) == 2
    done = change(c, {"action": "budget", "name": "shop", "amount": "$1,250"})
    assert done["message"] == "The budget for project shop is $1,250.00 a month." and done["undo"]["amount"] == "220.00"
    for name in ("shop", "reports", "research", "crm"):
        change(c, {"action": "budget", "name": name, "amount": None})
    assert data(c, "budgets")["empty"]["button"] == "Set a budget for shop"


@pytest.mark.parametrize("body", [
    {"action": "put-off", "id": "ec2:forecast-lab", "for": "ever"}, {"action": "put-off", "id": ["x"]}, {"action": "not-for-us", "id": "ec2:forecast-lab", "reason": []},
    {"action": "bring-back", "id": "ec2:forecast-lab"}, {"action": "savings-undo", "id": "ec2:forecast-lab"}, {"action": "budget", "name": ["x"], "amount": "1"}, {"action": "budget", "name": "nope", "amount": "1"},
    {"action": "budget", "name": "shop", "amount": "0"}, {"action": "budget", "name": "shop", "amount": "x"}, {"action": "budget", "name": "shop", "amount": "NaN"},
    {"action": "budget", "name": "shop", "amount": "220"}, {"action": "budget-seen", "id": "x"}, {"action": "budget-seen", "id": ["x"], "back": True}])
def test_what_can_not_be_done_is_refused_in_words(body):
    costs = sample_costs.Costs("tidewater_admin")
    for status, doc in (costs.plan(body), costs.apply({"plan": body})):
        assert status == 422 and all(doc["problems"].values())
