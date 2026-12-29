"""The sample console's Costs: the early warning of the monthly budget and the new yes to a raised limit, as the real tool answers them. Offline."""

from __future__ import annotations

import pytest

from tidewater_console.sample_costs import Costs


@pytest.fixture
def costs() -> Costs:
    return Costs("tidewater_admin")


def page(costs: Costs, screen: str) -> dict:
    return costs.page(screen, {})


def change(costs: Costs, body: dict) -> dict:
    status, plan = costs.plan(body)
    assert status == 200, plan
    status, done = costs.apply({"plan": plan["plan"]})
    assert status == 200 and done["status"] == "done"
    return done


def early(costs: Costs) -> dict:
    return page(costs, "overview")["data"]["early_warning"]


@pytest.mark.parametrize("budget, state, passes, box, home, title", [
    ("600", "likely", "2026-12-29", "AWS's guess is $668, $68 more than your $600. At this pace you pass it around Dec 29.", "Likely over by $68", "Likely passed around Dec 29."),
    ("450", "passed", "2026-12-21", "You passed $450 on Dec 21. Now it is $474.10, and AWS's guess for the month is $668. Nothing was stopped.", "Over by $24", "Passed on Dec 21."),
    ("700", "ok", None, None, "Likely to stay under", "Likely to stay under."),
    (None, "none", None, None, "None", "No budget yet."),
])
def test_the_month_against_a_budget(costs, budget, state, passes, box, home, title):
    change(costs, {"action": "settings", "values": {"budget": budget}})
    e, card = early(costs), page(costs, "budget")["data"]["card"]
    assert (e["state"], e["passes"], (e["box"] or {}).get("words"), e["home"]["value"]) == (state, passes, box, home)
    assert (card["state"], card["passes"], card["title"], len(card["line"])) == (state, passes, title, 31)
    assert (card["line"][21]["spent"], card["line"][22], card["line"][30]["guess"]) == ("474.10", {"day": "2026-12-23", "spent": None, "guess": None}, "668.05")


def test_got_it_hides_every_warning_true_now_and_the_choices_count(costs):
    change(costs, {"action": "settings", "values": {"budget": "590", "early_warning": ["spent"]}})
    assert early(costs)["box"]["title"] == "80% of your budget is spent"
    change(costs, {"action": "settings", "values": {"early_warning": ["likely", "spent"]}})
    change(costs, {"action": "seen", "id": early(costs)["box"]["id"]})
    assert early(costs)["box"] is None and early(costs)["home"]["value"] == "Likely over by $78"
    change(costs, {"action": "settings", "values": {"budget": "450"}})
    assert early(costs)["box"]["kind"] == "passed"


def test_a_raised_limit_waits_for_a_new_yes(costs):
    done = change(costs, {"action": "settings", "values": {"limit": "5"}})
    assert done["message"] == "Saved. Reading by itself still stops at $3.00 a month, until you say yes to $5.00." and done["new_yes"]["to"] == "5.00"
    data = page(costs, "by-itself")["data"]
    assert (data["box"]["kind"], data["meter"]["stops_at"], data["meter"]["text"]) == ("new_yes", "3.00", "5 cents each morning. At $3.00 it stops, until the new yes.")
    assert [f["amount"] for f in data["card"]["new_amount"]["figures"]] == ["3.00", "5.00", "0.07"]
    assert "until an admin says yes" not in data["line"]
    assert change(costs, data["card"]["choices"][0]["plan"])["message"] == "Saved. Next reading: Dec 25 06:00 UTC."
    data = page(costs, "by-itself")["data"]
    assert (data["box"], data["card"]["new_amount"], data["meter"]["stops_at"]) == (None, None, "5.00")


@pytest.mark.parametrize("limit, kind, title", [("0.10", "stopped", "Reading stopped at $0.10 for this month"), ("0.05", "too_low", "The monthly limit is too low for a reading"),
                                                ("0", "too_low", "The monthly limit is too low for a reading")])
def test_a_low_limit_stops_it(costs, limit, kind, title):
    change(costs, {"action": "settings", "values": {"limit": limit}})
    doc = page(costs, "by-itself")
    assert (doc["state"], doc["data"]["box"]["kind"], doc["data"]["box"]["title"], doc["data"]["meter"]["full"]) == ("limit", kind, title, True)
    assert doc["data"]["box"]["button"]["opens"] == "settings"


def test_only_by_hand(costs):
    assert change(costs, page(costs, "by-itself")["data"]["card"]["choices"][2]["plan"])["message"] == "Saved. Nothing is read by itself."
    data = page(costs, "by-itself")["data"]
    assert data["line"] == "Costs are read only when someone asks." and data["card"]["choices"][2]["chosen"] and data["box"] is None
