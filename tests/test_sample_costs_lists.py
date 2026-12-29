"""Costs' two long lists in sample mode, Project and owner and What changed: made-up answers through the console. Offline; nothing reaches a cloud."""

from __future__ import annotations

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tidewater_console import sample_costs, sample_costs_lists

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


def test_project_and_owner_is_searched_and_narrowed(c):
    be(c, "sam-rivera")
    whole = data(c, "pair")
    assert ([r["name"] for r in whole["rows"]], whole["amount"]) == (["shop", "reports", "research", "crm", "website", "No project tag"], "474.10")
    assert sum(float(b["amount"]) for b in whole["boxes"].values()) == pytest.approx(474.10)
    assert [r["name"] for r in data(c, "pair?q=lena")["rows"]] == ["reports", "research"]
    assert [r["name"] for r in data(c, "pair?show=noowner")["rows"]] == ["No project tag"]
    assert data(c, "pair?q=zebra")["words"] and all(float(r["change"]) >= 1 for r in data(c, "pair?show=up")["rows"])
    for r in whole["rows"]:
        assert data(c, r["open"].removeprefix("/v1/pages/"))["amount"] == r["amount"]
    for odd in ("pair?show=moon", "pair?skip=-1", "pair?skip=x", "why", "why?key=nope"):
        assert c.get(PAGES + odd).status_code == 404, odd


def test_a_list_is_cut_into_pages():
    lists = sample_costs_lists.Lists()
    row = lists.doc["pair"]["rows"][0]
    lists.doc["pair"]["rows"] = [{**row, "name": f"p{n}"} for n in range(60)]
    seen = [lists.page("pair", {"skip": s}, "3.00") for s in ("0", "25", "50", "999")]
    assert [(len(p["rows"]), p["previous"], p["next"]) for p in seen] == [(25, None, 25), (25, 0, 50), (10, 25, None), (25, None, 25)]


def test_what_changed_and_the_question_for_a_cent(c):
    be(c, "sam-rivera")
    whole = data(c, "changed")
    assert (len(whole["rows"]), whole["change"], whole["smaller"]["change"]) == (8, "62.10", "2.50")
    assert [r["tag"] for r in data(c, "changed?show=on")["rows"]] == ["Still going on"] and data(c, "changed?show=on")["smaller"] is None
    first = whole["rows"][0]
    card = data(c, first["open"].removeprefix("/v1/pages/"))
    assert card["answer"] is None and card["ask"]["may"] and card["ask"]["words"].endswith("This month you paid $0.07 of $3.00.")
    assert len(card["days"]) == 22 and sum(float(d["amount"]) for d in card["days"]) == pytest.approx(float(first["amount"]), abs=0.2)
    plan = c.post("/api/v1/plugins/ledger/plan", json={"action": "why", "key": first["key"]}, headers=HOME).json()
    assert plan["line"] == card["ask"]["words"]
    assert change(c, {"action": "why", "key": first["key"]})["state"] == "ok"
    card = data(c, f"why?key={first['key']}")
    assert card["ask"] is None and card["answer"]["facts"]
    assert "paid $0.08" in data(c, f"why?key={whole['rows'][1]['key']}")["ask"]["words"]
    change(c, {"action": "ask"})  # a new reading: the answer goes
    assert data(c, f"why?key={first['key']}")["answer"] is None


def test_what_can_not_be_asked_is_refused_in_words():
    costs = sample_costs.Costs("tidewater_admin")
    keys = {r["name"]: r["key"] for r in costs.lists.doc["changed"]["rows"]}
    redshift = keys["Amazon Redshift"]
    costs.apply({"plan": {"action": "why", "key": redshift}})
    for key in (None, ["x"], "nope", keys["Tax"], redshift):
        for status, doc in (costs.plan({"action": "why", "key": key}), costs.apply({"plan": {"action": "why", "key": key}})):
            assert status == 422 and doc["problems"]["key"]
    costs.values["limit"] = "0.08"
    status, doc = costs.plan({"action": "why", "key": keys["Amazon S3"]})
    assert status == 422 and "limit of $0.08" in doc["problems"]["ask"]


def test_the_lists_are_in_the_package():
    text = Path(sample_costs_lists.__file__).parents[1].joinpath("pyproject.toml").read_text()
    assert '"sample_costs_lists.json"' in text and sample_costs_lists.DATA.is_file()
