"""The monthly budget (tool_steps/budget.py): the console's own, with the file for AWS, its link back and what is kept; and the question to
Ledger whether the budget is there.

Offline: the tool's part is a stand-in, the addresses are made up, nothing is asked of AWS.
"""

from __future__ import annotations

import json
import logging
import re
from typing import Any

import pytest

from test_tool_steps import state as steps_state
from test_tool_steps import step, world  # noqa: F401  (the fixture)
from tidewater_console.tool_steps import budget as B
from tidewater_console.tool_steps import connect as C
from tidewater_console.tool_steps.progress import ProgressError

URL = "/api/v1/setup/budget"
ONE, TWO = "sam@example.com", "bills+aws@example.com"
MINE, OTHER = "444455556666", "111122223333"   # secret-check: made up
WIRE = {"amount": 50, "spent": 12.5, "points": [50, 80, 100], "emails": [ONE], "read_at": "2026-12-25T16:00:00Z"}
CONFIRM, SETTINGS = "/app/setup/budget/confirm", "/app/settings/budget"


def wire(w, account: str = MINE, region: str = "eu-west-1") -> Any:
    """S3, connected in that account; "" for no connected tool."""
    tool = w.install("buckets", [step("aws-connect")]) if account else None
    w.sign_in()
    if account:
        w.app.state.tool_steps.progress.set("buckets", "aws-connect", "done", ["AWS account ending 6666."])
    manage(w, account, region)
    return tool


def manage(w, account: str, region: str = "eu-west-1") -> None:
    w.app.state.tool_steps.managed = lambda person: (account, region if account else "")


def with_ledger(w, monkeypatch) -> Any:
    """Ledger, on with budget warnings."""
    tool = w.install("ledger", [])
    w.sign_in()
    flow = w.app.state.tool_steps
    plugin = next(p for p in flow.registry.plugins(force=True) if p.id == "ledger")
    monkeypatch.setattr(B, "of_ledger", lambda flow, person: B.Reader(plugin, "ledger/budget", MINE, "us-east-1"))
    return tool


def act(w, action: str, status: int = 200, **values: Any) -> dict[str, Any]:
    r = w.client.post(URL, json={"action": action, "input": values})
    assert r.status_code == status, r.text
    return r.json()


def look(w) -> dict[str, Any]:
    r = w.client.get(URL)
    assert r.status_code == 200, r.text
    return r.json()


def link(w, client: Any = None) -> str:
    """The link in the file's Outputs, as its path."""
    return re.search(r'Value: "https://console\.test(/setup/budget\?key=[^"]+)"', w.client.get(URL + "/file").text)[1]


def opened(client: Any, path: str) -> str:
    r = client.get(path, follow_redirects=False)
    assert r.status_code == 303
    return r.headers["location"]


@pytest.mark.parametrize("account,region", [("", "us-east-1"), (MINE, "eu-west-1")])
def test_every_admin_is_offered_one_with_no_tool_and_with_s3_and_setup_says_nothing_of_it(world, account, region):
    tool = wire(world, account)
    before = steps_state(world)
    assert look(world) == {"offered": True, "tool": "", "account": account or None, "account_name": "", "state": "off", "amount": "", "emails": [], "currency": "USD",
                           "points": [50, 80, 100], "stack": "tidewater-budget", "ledger": False, "own_file": "",
                           "upload": f"https://{region}.console.aws.amazon.com/cloudformation/home?region={region}#/stacks/create/template?stackName=tidewater-budget",
                           "look": None, "looked_at": None, "look_problem": "", "look_reason": ""}
    assert not (world.data / B.FILE).exists()
    act(world, "save", amount="50", emails=[ONE])
    act(world, "made")
    assert steps_state(world) == before
    assert not tool or not [g for g in tool.got if g[1].endswith("/budget")]   # nothing is asked of S3


def test_the_account_made_for_tidewater_is_named_only_when_it_is_the_one_connected(world):
    wire(world)
    world.app.state.tool_steps.new_account.have("setup/new-account", {"account": MINE})
    for account, name in ((MINE, "Tidewater files"), (OTHER, ""), ("", "")):
        manage(world, account)
        assert look(world)["account_name"] == name


def test_from_the_amount_to_a_budget_that_is_on_changed_and_turned_off_with_nothing_logged(world, caplog):
    wire(world)
    with caplog.at_level(logging.DEBUG):
        doc = act(world, "save", amount=" $1,200.50 ", emails=[f" {ONE} ", "", ONE.upper(), TWO])
        assert (doc["state"], doc["amount"], doc["emails"]) == ("chosen", "1200.50", [ONE, TWO])
        r = world.client.get(URL + "/file")
        assert r.headers["cache-control"] == "no-store" and r.headers["content-disposition"] == 'attachment; filename="tidewater-budget.yaml"'
        back = link(world)
        assert r.text == B.budget_file("1200.50", [ONE, TWO], "https://console.test" + back)   # the same key as long as the answers stand
        act(world, "save", amount="1200.50", emails=[ONE, TWO])
        assert link(world) == back
        assert opened(world.client, back) == CONFIRM and look(world)["state"] == "on"
        assert opened(world.client, back) == CONFIRM and look(world)["state"] == "on"   # used twice
        assert act(world, "save", 409, amount="60", emails=[ONE])["error"] == B.IS_ON == world.client.get(URL + "/file").json()["error"]
        assert act(world, "amount", amount="x")["field_errors"] == {"amount": B.AMOUNT_NEEDED} and look(world)["amount"] == "1200.50"
        doc = act(world, "amount", amount="$75")
        assert (doc["state"], doc["amount"], doc["emails"]) == ("on", "75", [ONE, TWO])
        doc = act(world, "gone")
        assert (doc["state"], doc["amount"], doc["emails"]) == ("off", "", []) and ONE not in (world.data / B.FILE).read_text()
        assert opened(world.client, back) == SETTINGS and look(world)["state"] == "off"   # the old file's link leads nowhere now
    return_key = back.split("key=")[1]
    ours = "".join(r.getMessage() for r in caplog.records if r.name.startswith("tidewater"))
    assert ours and "example.com" not in ours and return_key not in ours
    assert "key" not in doc


def test_the_file_is_kept_for_its_owner_only(world):
    wire(world)
    act(world, "save", amount="50", emails=[ONE])
    assert (world.data / B.FILE).stat().st_mode & 0o777 == 0o600


@pytest.mark.parametrize("sent", ["", "?key=", "?key=" + "x" * 32, "?key=a%0Ab"])
def test_a_wrong_key_or_none_changes_nothing_and_leads_to_settings(world, sent):
    wire(world)
    act(world, "save", amount="50", emails=[ONE])
    link(world)
    assert opened(world.client, "/setup/budget" + sent) == SETTINGS and look(world)["state"] == "chosen"


def test_a_new_save_has_a_new_key(world):
    wire(world)
    act(world, "save", amount="50", emails=[ONE])
    old = link(world)
    act(world, "save", amount="60", emails=[ONE])
    assert link(world) != old and opened(world.client, old) == SETTINGS and look(world)["state"] == "chosen"


def test_signed_out_on_return_the_key_goes_through_the_sign_in(world):
    from urllib.parse import parse_qs, urlsplit
    wire(world)
    act(world, "save", amount="50", emails=[ONE])
    back = link(world)
    world.client.cookies.clear()
    to = opened(world.client, back)
    assert parse_qs(urlsplit(to).query)["next"] == ["/app/setup/budget/back?" + back.split("?")[1]]   # that page opens the link once more
    world.sign_in()
    assert look(world)["state"] == "chosen" and opened(world.client, back) == CONFIRM


def test_made_without_the_link_and_the_order_of_the_actions(world):
    wire(world)
    for action in ("made", "amount", "gone"):
        assert act(world, action, 409, amount="5")["error"] == B.NOTHING_SAVED
    assert world.client.get(URL + "/file").json()["error"] == B.NOTHING_SAVED
    act(world, "save", amount="50", emails=[ONE])
    for action in ("amount", "gone"):
        act(world, action, 409, amount="5")
    assert act(world, "made")["state"] == "on" and act(world, "made")["state"] == "on"


def test_the_budget_stays_when_s3_is_disconnected_or_removed(world):
    wire(world)
    flow = world.app.state.tool_steps
    act(world, "save", amount="50", emails=[ONE])
    opened(world.client, link(world))
    flow.disconnected("buckets")
    manage(world, "")
    kept = [look(world)[k] for k in ("state", "amount", "emails", "account")]
    assert kept == ["on", "50", [ONE], MINE] and "eu-west-1" in look(world)["upload"]   # where its stack is
    world.remove("buckets")
    flow.registry.plugins(force=True)
    flow.lists()
    assert [look(world)[k] for k in ("state", "amount", "emails", "account")] == kept


def test_a_budget_of_another_account_is_not_shown(world):
    wire(world)
    act(world, "save", amount="50", emails=[ONE])
    opened(world.client, link(world))
    manage(world, OTHER)
    doc = look(world)
    assert (doc["state"], doc["amount"], doc["emails"], doc["account"]) == ("off", "", [], OTHER)
    assert act(world, "gone", 409)["error"] == B.NOTHING_SAVED
    manage(world, MINE)
    assert look(world)["state"] == "on"


def test_one_made_with_no_tool_names_no_account_afterwards(world):
    wire(world, "")
    act(world, "save", amount="50", emails=[ONE])
    opened(world.client, link(world))
    manage(world, OTHER)
    assert (look(world)["state"], look(world)["account"]) == ("on", None)   # nobody said which account it was


def test_the_file_word_for_word():
    text = B.budget_file("50", [ONE], "https://console.test/setup/budget")
    warning = """        - Notification:
            NotificationType: ACTUAL
            ComparisonOperator: GREATER_THAN
            Threshold: {}
            ThresholdType: PERCENTAGE
          Subscribers:
            - SubscriptionType: EMAIL
              Address: "sam@example.com"
"""
    assert text == """AWSTemplateFormatVersion: "2010-09-09"
Description: "A monthly budget for this AWS account. AWS sends an email at 50, 80 and 100 percent of the amount."
Resources:
  MonthlyBudget:
    Type: AWS::Budgets::Budget
    Properties:
      Budget:
        BudgetName: "tidewater-budget"
        BudgetType: COST
        TimeUnit: MONTHLY
        BudgetLimit:
          Amount: 50
          Unit: USD
      NotificationsWithSubscribers:
""" + "".join(warning.format(p) for p in (50, 80, 100)) + """Outputs:
  BackToTidewater:
    Description: "Open this link to go back to Tidewater."
    Value: "https://console.test/setup/budget"
"""


def test_every_text_in_the_file_is_escaped():
    text = B.budget_file("50", ['a"\n  Evil: yes@example.com'], 'https://x"\ny: z')
    assert "\n  Evil" not in text and "\ny: z" not in text
    assert text.count('Address: "a\\"\\n  Evil: yes@example.com"') == 3


@pytest.mark.parametrize("raw,want", [("50", "50"), (50, "50"), (49.5, "49.50"), ("0.01", "0.01"), ("1,000,000", "1000000"),
                                      ("050", "50"), ("50.00", "50"), ("0", None), ("0.00", None), ("-5", None), ("", None),
                                      ("1,50", None), ("1.234", None), ("1e3", None), (True, None), (None, None), ("٥٠", None),
                                      ("1234567890", None), ("50\nx", None)])
def test_the_amount(raw, want):
    assert B.read_amount(raw) == want


def test_what_is_wrong_is_said_by_field_and_nothing_is_kept(world):
    wire(world)
    assert act(world, "save")["field_errors"] == {"amount": B.AMOUNT_NEEDED, "emails": B.EMAIL_NEEDED}
    for bad in ("sam", "a b@example.com", "a@b", "{{resolve}}@example.com", "sam@example.com\nx: y", "x" * 65 + "@example.com", 5):
        doc = act(world, "save", amount="50", emails=[ONE, bad])
        assert doc["field_errors"] == {"emails": "Address 2 doesn’t look like an email address. Check it."}
    ten = [f"p{n}@example.com" for n in range(10)]
    assert act(world, "save", amount="50", emails=[*ten, ONE])["field_errors"] == {"emails": B.TOO_MANY}
    assert look(world)["state"] == "off" and not (world.data / B.FILE).exists()
    assert act(world, "save", amount="50", emails=ten)["emails"] == ten


def test_requests_that_are_not_this_steps_and_people_who_may_not(world):
    wire(world)
    for action in ("delete", "skip", "check", "read"):   # without Ledger nothing is looked for in AWS
        act(world, action, 422)
    assert world.client.post(URL, json={"action": "save", "input": []}).status_code == 422
    assert world.client.post(URL, content=b"x", headers={"Content-Type": "application/json"}).status_code in (400, 422)
    act(world, "save", amount="50", emails=[ONE])
    back = link(world)
    calls = (lambda: world.client.get(URL), lambda: world.client.get(URL + "/file"), lambda: world.client.post(URL, json={"action": "made"}))
    world.sign_in("someone")
    assert [c().status_code for c in calls] == [403] * 3 and ONE not in "".join(c().text for c in calls)
    assert opened(world.client, back) == "/app/"
    world.client.cookies.clear()
    assert [c().status_code for c in calls] == [401] * 3
    assert opened(world.client, "/setup/budget") == "/signin/start?next=%2Fapp%2Fsetup%2Fbudget%2Fback"
    world.owner.now = "code"
    assert [c().status_code for c in calls] == [409] * 3 and world.client.get(back, follow_redirects=False).headers["location"] == "/signin/setup"
    world.owner.now = "ready"
    world.sign_in()
    assert look(world)["state"] == "chosen"


def test_ledger_is_asked_over_its_own_route_and_its_refusals_are_said(world, monkeypatch):
    tool = with_ledger(world, monkeypatch)
    tool.answers["budget"] = [{"budget": WIRE}]
    assert act(world, "check")["budget"] == WIRE and "budget" not in look(world)
    assert tool.got[-1][:3] == ("POST", "/v1/setup/connect/budget", {"fresh": True}) and "X-Tidewater-Person" in tool.got[-1][3]
    assert act(world, "read")["budget"] == WIRE and tool.got[-1][2] == {"fresh": False}   # its kept answer will do
    assert "12.5" not in (world.data / B.FILE).read_text()   # what was spent is not kept
    for said, words in [((404, {"detail": "Not Found"}), C.NO_BUDGETS.format(name="Ledger")),
                        ((405, {}), C.NO_BUDGETS.format(name="Ledger")),
                        ((403, {"error": "AWS didn’t let Tidewater read the budget."}), "AWS didn’t let Tidewater read the budget."),
                        ({}, f"Ledger: {C.UNREADABLE}"), ({"budget": {**WIRE, "spent": "x"}}, f"Ledger: {C.UNREADABLE}"),
                        ({"budget": {**WIRE, "emails": [1]}}, f"Ledger: {C.UNREADABLE}")]:
        tool.answers["budget"] = [said]
        doc = act(world, "check")
        assert (doc["look"], doc["look_problem"]) == ("no_answer", words) and "budget" not in doc
        assert opened(world.client, "/setup/budget") == "/app/setup/budget/missing"
        assert (look(world)["state"], look(world)["look"]) == ("on", "no_answer")   # not read is not "deleted"


def test_the_last_look_tells_not_found_and_no_answer_apart(world, monkeypatch):
    tool = with_ledger(world, monkeypatch)
    world.app.state.tool_steps.budget.clock = lambda: 1_800_000_000
    at, no = "2027-01-15T08:00:00Z", "The budget can’t be read right now."
    last = lambda: tuple(look(world)[f] for f in ("state", "look", "looked_at", "look_problem"))  # noqa: E731
    assert last() == ("off", None, None, "")
    for said, want in [((422, {"error": no}), ("off", "no_answer", at, no)),
                       ({"budget": None}, ("off", "not_found", at, "")),
                       ({"budget": WIRE}, ("on", "found", at, "")),
                       ((404, {}), ("on", "no_answer", at, C.NO_BUDGETS.format(name="Ledger"))),
                       ({"budget": None}, ("deleted", "not_found", at, ""))]:
        tool.answers["budget"] = [said]
        asked = len(tool.got)
        assert opened(world.client, "/setup/budget") == "/app/setup/budget/" + ("confirm" if want[1] == "found" else "missing") and last() == want
        assert [g[2] for g in tool.got[asked:]] == [{"fresh": True}]   # once, and not the tool's kept answer


def test_why_a_budget_cannot_be_read_is_the_tools_word_and_only_one_the_console_knows(world, monkeypatch):
    tool = with_ledger(world, monkeypatch)
    no = "The budget can’t be read from here."
    for said, reason in [*(((422, {"error": no, "message": no, "reason": r}), r) for r in B.REASONS),
                         ((422, {"error": no}), ""), ((422, {"error": no, "reason": "<b>odd</b>"}), ""),
                         ((422, {"error": no, "reason": ["refused"]}), "")]:
        tool.answers["budget"] = [said]
        doc = act(world, "check")
        assert (doc["look"], doc["look_problem"], doc["look_reason"]) == ("no_answer", no, reason)
        assert look(world)["look_reason"] == reason and "odd" not in (world.data / B.FILE).read_text()
    tool.answers["budget"] = [(502, {"error": no, "reason": "refused"})]   # trouble with the tool is not AWS refusing
    assert act(world, "check")["look_reason"] == ""


def test_a_kept_file_that_is_not_whole_counts_as_nothing_chosen(tmp_path):
    b = B.BudgetStep(tmp_path)
    for raw in ("{", "[]", json.dumps({"version": 1, "steps": {B.OWN: {"state": "chosen", "amount": "0", "emails": [ONE]}}}),
                json.dumps({"version": 1, "steps": {B.OWN: {"state": "odd"}}})):
        (tmp_path / B.FILE).write_text(raw)
        assert b.mine(MINE) == B.EMPTY
    old = {"state": "on", "amount": "50", "emails": [ONE]}   # with an odd look, or an account, a region or a key that is none
    for more in ({}, {"look": "odd", "looked_at": "x"}, {"look": ["found"], "looked_at": "x"}, {"look": "found", "looked_at": 5},
                 {"account": "12", "region": "x y", "key": "short"}, {"account": 5, "key": ["x"]}):
        (tmp_path / B.FILE).write_text(json.dumps({"version": 1, "steps": {B.OWN: {**old, **more}}}))
        assert b.mine(MINE) == {**old, **B.NO_LOOK}
    (tmp_path / "file").write_text("x")
    with pytest.raises(ProgressError, match="^Tidewater could not save this on the computer it runs on"):
        B.BudgetStep(tmp_path / "file" / "below").save({"amount": "50", "emails": [ONE]}, "")


def test_the_link_back_is_for_the_address_the_browser_uses(world):
    wire(world)   # a forwarded port: the browser's own address is what comes in as Host
    act(world, "save", amount="50", emails=[ONE])
    text = world.client.get(URL + "/file", headers={"Host": "localhost:9443"}).text
    assert 'BackToTidewater:' in text and 'Value: "https://localhost:9443/setup/budget?key=' in text
