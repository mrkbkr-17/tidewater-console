"""AWS's link brings people back into the first setup for EC2 and Redshift (tool_steps/tool_page.py, `first`; tool_steps/api.py, from_aws).

Offline: made-up tools served in process, as in test_tool_page.py; the account numbers are AWS's documentation ones.
"""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest

from test_setup_tools_server import MIXED, enter, use, world  # noqa: F401
from test_tool_page import BAD, ONE, TWO, URL, VALUE, back, look, on, page_tool, press, to_aws
from test_tool_steps import world as bare  # noqa: F401
from tidewater_console.tool_steps.connect_step import TWELVE

STEP = "/app/first-run?step=ec2/turn-on"


@pytest.fixture()
def ec2(world):  # noqa: F811
    tool = page_tool(world)
    world.sign_in()
    return world, tool


def picked(w, level: str = "basic", region: str = "us-east-2") -> str:
    """The first setup's region page was left: the file's return key."""
    press(w, "first", level=level, region=region)
    return w.client.get(URL + "/file").json()["key"]


def test_the_file_is_for_the_choices_and_its_link_leads_into_the_first_setup(ec2):
    w, tool = ec2
    enter(w, ONE)
    key = picked(w)
    asked = tool.got[-1][1]
    assert (asked["level"], asked["region"], asked["change"]) == ("basic", "us-east-2", False)
    s = look(w)["state"]
    assert (s["first"], s["step"], s["got"]) == (True, 5, True) and key not in str(look(w))
    assert "region=us-east-2" in press(w, "open", first=True)["open"]
    assert back(w, key).headers["location"] == STEP + "#confirm"
    assert look(w)["state"]["account_checked"] is True and "test" not in tool.calls()   # the link alone connects nothing
    assert press(w, "connect")["page"]["on"] is True
    assert [b.get("account") for c, b in tool.got if c in ("test", "save")] == [ONE, ONE]
    # The same link once more: it is used up.
    calls = tool.calls()
    assert back(w, key).headers["location"] == "/app/first-run#on"
    press(w, "connect", 409)
    assert tool.calls() == calls


def test_two_pages_that_connect_at_once_connect_once(ec2):
    """AWS's link opens a second page beside the first: whichever presses second is refused, and nothing is tested or saved again."""
    w, tool = ec2
    enter(w, ONE)
    back(w, picked(w))
    at_once = threading.Barrier(2)

    def go(_: int) -> int:
        at_once.wait()
        return w.client.post(URL, json={"action": "connect", "input": {}}).status_code
    with ThreadPoolExecutor(2) as two:
        assert sorted(two.map(go, range(2))) == [200, 409]
    assert [c for c in tool.calls() if c in ("test", "save")] == ["test", "save"]
    assert look(w)["page"]["on"] is True and look(w)["state"]["done"] is True
    press(w, "returned", 409, value=VALUE)
    press(w, "open", 409, first=True)


def test_a_link_of_an_earlier_choice_or_with_a_made_up_key_keeps_nothing(ec2):
    w, tool = ec2
    keys = [picked(w), picked(w, region="eu-west-1"), picked(w, level="look", region="eu-west-1")]
    assert len(set(keys)) == 3 and picked(w, level="look", region="eu-west-1") == keys[2]   # the same choices: the same link
    for key in (*keys[:2], "", "x" * 32, "é"):
        assert back(w, key).headers["location"] == STEP + "#paste-old"
    assert "parse" not in tool.calls() and look(w)["state"]["back"] is False
    assert back(w, keys[2]).headers["location"] == STEP + "#confirm"


def test_another_account_connects_nothing_and_the_link_stays_good_for_use_instead(ec2):
    w, tool = ec2
    enter(w)
    key = picked(w)
    assert back(w, key).headers["location"] == STEP + "#other-account"
    doc = look(w)
    assert doc["other_account"] == MIXED and doc["state"]["step"] == 5 and doc["state"]["back"] is False
    press(w, "connect", 409, account=ONE)
    back(w, key)
    use(w, "ec2", ONE)
    assert back(w, key).headers["location"] == STEP + "#confirm"
    assert press(w, "connect")["page"]["on"] is True
    assert "save" in tool.calls()


def test_no_number_entered_asks_for_the_yes(ec2):
    w, tool = ec2
    back(w, picked(w))
    assert "account_checked" not in look(w)["state"]
    assert look(w)["state"]["account"] == ONE
    press(w, "connect", 409)
    assert press(w, "connect", account=ONE)["page"]["on"] is True
    assert all("account" not in b for c, b in tool.got if c in ("test", "save"))


def test_a_pasted_value_of_another_account_than_the_one_entered_is_not_shown(ec2):
    w, tool = ec2
    enter(w)
    picked(w)
    assert "type_account" not in look(w)["state"]
    doc = press(w, "returned", value=VALUE)
    assert doc["other_account"] == {"entered": TWO} and ONE not in str(doc) and ONE not in str(look(w))
    assert w.client.post(URL + "/use-account", json={"account": ONE}).status_code == 409 and "test" not in tool.calls()


def test_a_number_taken_away_after_the_value_came_is_asked_about_again(ec2):
    w, tool = ec2
    enter(w, ONE)
    key = picked(w)
    back(w, key)
    enter(w, None)
    assert "account_checked" not in look(w)["state"]
    press(w, "connect", 409)
    enter(w, ONE)
    press(w, "returned", value=VALUE)
    enter(w, None)
    assert ONE not in str(look(w))
    assert press(w, "connect", 422)["fields"] == {"account": TWELVE}
    assert "test" not in tool.calls()


def test_a_number_changed_after_the_link_is_looked_at_again(ec2):
    w, tool = ec2
    enter(w, ONE)
    back(w, picked(w))
    enter(w, TWO)
    assert press(w, "connect")["other_account"] == MIXED
    assert "test" not in tool.calls()


def test_nobody_but_an_admin_comes_back(ec2):
    w, tool = ec2
    key = picked(w)
    w.sign_in("someone")
    assert back(w, key).headers["location"] == "/app/"
    assert w.client.post(URL, json={"action": "first", "input": {"level": "look", "region": "us-east-2"}}).status_code == 403
    w.client.cookies.clear()
    assert back(w, key).headers["location"].startswith("/signin/start")
    assert "parse" not in tool.calls()


def test_a_link_of_another_tool_goes_to_that_tool(ec2):
    w, tool = ec2
    other = page_tool(w, "redshift")
    key = picked(w)
    theirs = to_aws(w, URL.replace("ec2", "redshift"))
    assert back(w, theirs).headers["location"] == "/app/tools/redshift/setup"
    assert "parse" not in tool.calls() and other.calls()[-1] == "parse"
    other.says["parse"] = (422, {"error": "That is not the link from AWS."})
    assert back(w, theirs, VALUE).headers["location"] == "/app/tools/redshift/setup#paste"   # EC2's value with Redshift's key
    assert look(w)["state"]["back"] is False
    assert back(w, key).headers["location"] == STEP + "#confirm"


def test_outside_the_first_setup_the_link_comes_back_as_before(ec2):
    w, _ = ec2
    assert back(w, to_aws(w)).headers["location"] == "/app/tools/ec2/setup"
    assert back(w, "x" * 32).headers["location"] == "/app/first-run"
    # Left in the first setup and carried on from the tool's own page: AWS is opened there, and leads back there.
    key = picked(w)
    press(w, "open")
    assert back(w, key).headers["location"] == "/app/tools/ec2/setup"


def test_a_place_half_way_on_the_tools_own_page_is_not_taken_over_with_its_link(ec2):
    w, _ = ec2
    old = to_aws(w)
    new = picked(w, "look", "eu-west-1")      # the same answers, but a file of its own
    assert new != old and back(w, old).headers["location"] == STEP + "#paste-old"


def test_only_what_the_pages_offer_and_only_while_the_tool_is_off(ec2):
    w, tool = ec2
    for level, region in (("root", "us-east-2"), (None, "us-east-2"), ("look", "cn-north-1"), ("look", "x&key=1"), ("look", None)):
        press(w, "first", 422, level=level, region=region)
    assert look(w)["state"]["begun"] is False
    on(w, tool)
    press(w, "first", 409, level="look", region="us-east-2")
    assert w.client.get(URL + "/file").status_code == 409


def test_a_refused_sign_in_saves_nothing(ec2):
    w, tool = ec2
    enter(w, ONE)
    tool.checks = BAD
    back(w, picked(w))
    doc = press(w, "connect")
    assert doc["state"]["step"] == 7 and doc["page"]["on"] is False and "save" not in tool.calls()
