"""Connecting S3: the account that connects is the one entered in the first setup (tool_steps/account_check.py).

Offline: the made-up S3 of test_tool_steps_connect.py; the account numbers are AWS's documentation ones.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import pytest

from test_tool_steps import world as bare  # noqa: F401
from test_tool_steps_connect import OTHER, VALUE, act, aws_back, look, saved, to_aws, wire
from tidewater_console.firstrun.account_number import AccountNumber
from tidewater_console.tool_steps import account_check as A
from tidewater_console.tool_steps import connect_step as S
from tidewater_console.tool_steps.connect import OverCaller

ONE, TWO = "1111" + "2222" + "3333", "4444" + "5555" + "6666"
TOOLS = "/api/v1/setup/tools"
MIXED = {"entered": TWO, "connected": ONE}


@pytest.fixture()
def world(bare):  # noqa: F811
    """test_tool_steps.py's console has no first run of its own: the number is put in as app.py does."""
    bare.data.mkdir(exist_ok=True)
    bare.number = bare.app.state.tool_steps.check.number = AccountNumber(bare.data)
    return bare


def enter(w, number: str | None = TWO) -> None:
    w.number.keep(number)


def use(w, tool: str, account: Any, status: int = 200) -> dict[str, Any]:
    r = w.client.post(f"{TOOLS}/{tool}/use-account", json={"account": account})
    assert r.status_code == status, r.text
    return r.json()


def kept(w) -> str | None:
    return w.number.kept()


def test_the_account_entered_goes_on_without_digits(world):
    tool = wire(world)
    enter(world)
    to_aws(world)
    assert aws_back(world, VALUE, follow_redirects=False).headers["location"].endswith("#confirm")
    assert look(world)["state"]["account_checked"] is True
    assert act(world, "test")["state"]["page"] == "done"
    assert act(world, "finish")["step"]["state"] == "done" and len(tool.saved) == 1


@pytest.mark.parametrize("way", ["link", "paste"])
def test_another_account_connects_nothing_and_keeps_nothing(world, way, caplog):
    caplog.set_level(logging.DEBUG)
    tool = wire(world)
    enter(world)
    to_aws(world)
    if way == "link":
        r = aws_back(world, OTHER, follow_redirects=False)
        assert r.status_code == 303 and r.headers["location"] == "/app/first-run#other-account"
    else:
        act(world, "returned", value=OTHER)
    doc = look(world)
    shown = MIXED if way == "link" else {"entered": TWO}   # a pasted value never has its account number shown
    assert doc["other_account"] == shown and (ONE in json.dumps(doc)) is (way == "link") and doc["state"]["page"] == "aws" and doc["state"]["returned"] is None
    assert doc["left_stack"]["link"].startswith("https://eu-west-1.console.aws.amazon.com/") and doc["left_stack"]["link"].endswith("=tidewater")
    assert doc["left_stack"].get("account") == (ONE if way == "link" else None)
    if way == "paste":
        use(world, "buckets", ONE, 409)
        assert kept(world) == TWO
    else:
        assert saved(world)["return_key"]   # the key stays: the same setup file is uploaded in the right account
    assert ONE not in (world.data / "aws-connect.json").read_text()
    act(world, "test", 409, account=ONE)
    act(world, "finish", 409)
    assert tool.tested == [] and tool.saved == []
    ours = [r.getMessage() for r in caplog.records if r.name.startswith("tidewater")]
    assert ours and not any(ONE in m or TWO in m for m in ours)


def test_use_that_account_instead_replaces_the_number_and_connects_nothing(world):
    tool = wire(world)
    enter(world)
    to_aws(world)
    key = saved(world)["return_key"] or None
    aws_back(world, OTHER)
    assert use(world, "buckets", ONE) == {"number": ONE} and kept(world) == ONE
    doc = look(world)
    assert "other_account" not in doc and doc["state"]["page"] == "aws" and tool.tested == [] and tool.saved == []
    assert use(world, "buckets", ONE, 409)["error"] == A.CHANGED        # pressed twice
    aws_back(world, OTHER, key)                                         # the same stack's link leads on now
    assert look(world)["state"]["page"] == "confirm"
    act(world, "test")
    assert act(world, "finish")["step"]["state"] == "done" and tool.saved[0].account == ONE


def test_use_instead_takes_only_the_account_the_server_refused(world):
    wire(world)
    enter(world)
    to_aws(world)
    use(world, "buckets", ONE, 409)          # nothing was refused yet
    aws_back(world, OTHER)
    for odd in (TWO, ONE[::-1], "", None, 5, [ONE], ONE + " ", "１１１１２２２２３３３３"):
        use(world, "buckets", odd, 409)
    use(world, "nothing", ONE, 404)
    assert kept(world) == TWO
    act(world, "go", page="details")         # another tab went on: the page with the button is out of date
    use(world, "buckets", ONE, 409)
    assert kept(world) == TWO


def test_two_tabs_a_number_entered_or_changed_on_the_way_is_looked_at_again(world):
    tool = wire(world)
    to_aws(world)
    aws_back(world, VALUE)
    act(world, "test", account=TWO)          # no number entered: the yes to the account shown
    enter(world, ONE)                        # the other tab
    assert act(world, "finish")["other_account"] == {"entered": ONE, "connected": TWO}
    assert tool.saved == [] and look(world)["state"]["page"] == "aws"


def test_an_old_or_repeated_link_connects_nothing(world):
    tool = wire(world)
    enter(world)
    to_aws(world)
    key = saved(world)["return_key"]
    assert aws_back(world, OTHER, "x" * 32, follow_redirects=False).headers["location"].endswith("#paste-old")
    assert "other_account" not in look(world)   # a link that is not this step's cannot even change what the page says
    for _ in range(2):
        aws_back(world, OTHER, key)
        assert look(world)["other_account"] == MIXED
    aws_back(world, VALUE, key)
    assert "other_account" not in look(world)
    aws_back(world, OTHER, key)                 # the wrong stack's link again, after the right one
    act(world, "finish", 409)
    assert tool.saved == []


def test_a_link_with_a_wrong_key_leaves_the_different_account_said(world):
    wire(world)
    enter(world)
    to_aws(world)
    aws_back(world, OTHER)
    before = look(world)
    assert before["other_account"] == MIXED
    for value in (VALUE, OTHER, "made-up"):
        assert aws_back(world, value, "x" * 32, follow_redirects=False).headers["location"].endswith("#paste-old")
        assert look(world) == before


def test_no_number_entered_asks_about_the_account_the_link_brought(world):
    tool = wire(world)
    to_aws(world)
    aws_back(world, OTHER)
    doc = look(world)
    assert "account_checked" not in doc["state"] and "other_account" not in doc and doc["state"]["returned"]["account"] == ONE
    act(world, "test", 409)
    assert tool.tested == []
    act(world, "test", account=ONE)
    assert act(world, "finish")["step"]["state"] == "done"


def test_a_number_that_cannot_be_read_connects_nothing(world):
    tool = wire(world)
    enter(world)
    to_aws(world)
    (world.data / "aws-account.json").write_text("{")
    assert act(world, "returned", 409, value=VALUE)["error"] == A.UNREADABLE
    assert aws_back(world, VALUE, follow_redirects=False).headers["location"].endswith("#paste-unusable")
    assert look(world)["state"]["returned"] is None and tool.tested == []


def test_connecting_again_later_is_checked_again(world):
    tool = wire(world)
    enter(world)
    to_aws(world)
    aws_back(world, VALUE)
    act(world, "test")
    act(world, "finish")
    world.app.state.tool_steps.disconnected("buckets")
    to_aws(world)
    assert act(world, "returned", value=OTHER)["other_account"] == {"entered": TWO}
    assert len(tool.saved) == 1
    act(world, "returned", value=VALUE)
    act(world, "test")
    assert act(world, "finish")["step"]["state"] == "done" and len(tool.saved) == 2


@pytest.mark.parametrize("way", ["link", "paste"])
def test_a_number_taken_away_on_the_way_asks_again(world, way):
    tool = wire(world)
    enter(world)
    to_aws(world)
    if way == "link":
        aws_back(world, VALUE)
    else:
        act(world, "returned", value=VALUE)
    enter(world, None)
    doc = look(world)
    assert "account_checked" not in doc["state"] and (TWO in json.dumps(doc)) is (way == "link")
    if way == "link":
        act(world, "test", 409)
    else:   # back to the paste box, with the number beside the value
        doc = act(world, "test")
        assert doc["field_errors"] == {"account": S.TWELVE} and doc["state"]["page"] == "paste" and doc["state"]["returned"] is None
        act(world, "returned", value=VALUE, account=TWO)
    assert tool.tested == []
    act(world, "test", account=TWO)
    assert act(world, "finish")["step"]["state"] == "done"


def test_a_number_changed_between_the_test_and_the_end_saves_nothing(world):
    tool = wire(world)
    enter(world)
    to_aws(world)
    aws_back(world, VALUE)
    act(world, "test")
    enter(world, ONE)
    doc = act(world, "finish")
    assert doc["other_account"] == {"entered": ONE, "connected": TWO} and doc["step"]["state"] == "pending"
    assert tool.saved == []


def test_every_digit_counts():
    """All twelve are compared, not the last four; nothing but twelve plain digits is ever the same."""
    assert A.same(TWO, "4444" + "5555" + "6666")
    for n in range(12):
        near = TWO[:n] + ("0" if TWO[n] != "0" else "1") + TWO[n + 1:]
        assert not A.same(TWO, near)
    for odd in (None, "", 444455556666, TWO + "0", TWO[:-1], "４４４４５５５５６６６６"):
        assert not A.same(odd, odd) and not A.same(TWO, odd)


def test_the_stack_that_is_left_goes_once_its_account_is_the_one_connected(world):
    wire(world)
    enter(world)
    to_aws(world)
    key = saved(world)["return_key"] or None
    aws_back(world, OTHER, key)
    enter(world, ONE)                            # "I entered the wrong number": the number is corrected
    doc = look(world)
    assert "other_account" not in doc and doc["left_stack"]["account"] == ONE
    key = saved(world)["return_key"]
    act(world, "go", page="aws")
    assert key and saved(world)["return_key"] == key
    aws_back(world, OTHER, key)
    assert "left_stack" not in act(world, "test")


def test_the_console_gives_the_step_the_number(tmp_path):
    from test_signin_choice import World
    w = World(tmp_path)
    assert w.app.state.tool_steps.check.number is not None


def test_the_setup_file_names_the_account_only_while_a_number_is_kept(world):
    wire(world)
    asked = lambda: world.client.get("/api/v1/setup/steps/buckets/aws-connect/file")  # noqa: E731
    to_aws(world)
    plain = asked().text
    assert "only" not in plain
    enter(world)
    assert asked().text == plain + f"# For account {TWO} only.\n"
    enter(world, ONE)
    assert asked().text == plain + f"# For account {ONE} only.\n"
    enter(world, None)
    assert asked().text == plain                                        # "I don't know the number": the file as before
    world.number.path.write_text("{}")
    r = asked()
    assert r.status_code == 409 and r.json()["error"] == A.UNREADABLE


def test_the_tool_is_sent_the_account_only_when_there_is_one():
    sent = []

    class Asks(OverCaller):
        def _ask(self, call, body, timeout=None):
            sent.append((call, body))
            return {"text": "x"}

    tool = Asks(None)
    tool.setup_file("us-east-1", "https://console.test", "k")
    tool.setup_file("us-east-1", "https://console.test", "k", TWO)
    plain = {"region": "us-east-1", "address": "https://console.test", "return_key": "k"}
    assert sent == [("file", plain), ("file", {**plain, "account": TWO})]
