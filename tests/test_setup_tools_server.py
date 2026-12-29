"""The first setup's tools, on the server: the chosen tools (tool_steps/picked.py) and the check that the account that connects is
the one entered (tool_steps/account_check.py), for each way a tool is connected.

Offline: made-up tools served in process, as in test_tool_steps.py; the account numbers are AWS's documentation ones.
"""

from __future__ import annotations

import json
import logging
from typing import Any

import pytest

from test_known_user import WHERE, add, stands
from test_tool_page import ONE, TWO, VALUE as PAGE_VALUE, back, page_tool, press, to_aws as page_to_aws
from test_tool_page import look as page_look
from test_tool_steps import step, world as bare  # noqa: F401
from test_signin_choice import World
from test_tool_steps_connect import OTHER, VALUE, act, aws_back, look, saved, to_aws, wire
from tidewater_console.firstrun.account_number import AccountNumber
from tidewater_console.firstrun.progress import SIGNIN_CHOSEN, TOOLS_CHOSEN
from tidewater_console.plugins.client import DRAWS_HEADER
from tidewater_console.tool_steps import account_check as A
from tidewater_console.tool_steps import api as API
from tidewater_console.tool_steps import tool_page_api as P
from tidewater_console.tool_steps.connect import StandIn

TOOLS = "/api/v1/setup/tools"
TURN_ON = "/api/v1/setup/steps/ec2/turn-on"
MIXED = {"entered": TWO, "connected": ONE}


@pytest.fixture()
def world(bare):  # noqa: F811
    """test_tool_steps.py's console has no first run of its own: the number and the setup's marks are put in as app.py does."""
    flow = bare.app.state.tool_steps
    bare.data.mkdir(exist_ok=True)
    bare.setup, bare.number = flow.progress.setup, AccountNumber(bare.data)
    flow.check.number = bare.number
    flow.picked.open = lambda: bare.setup.done(SIGNIN_CHOSEN) and not bare.setup.done(TOOLS_CHOSEN)
    return bare


def enter(w, number: str | None = TWO) -> None:
    w.number.keep(number)


def use(w, tool: str, account: Any, status: int = 200) -> dict[str, Any]:
    r = w.client.post(f"{TOOLS}/{tool}/use-account", json={"account": account})
    assert r.status_code == status, r.text
    return r.json()


def kept(w) -> str | None:
    return w.number.kept()


# ------------------------------------------------------------------ the chosen tools


@pytest.fixture()
def three(world):
    world.install("buckets", [step("aws-connect")])
    page_tool(world)
    world.install("notes", None)   # nothing to connect
    world.sign_in()
    world.setup.mark(SIGNIN_CHOSEN)
    return world


def pick(w, picked: Any, status: int = 200) -> dict[str, Any]:
    r = w.client.post(TOOLS, json={"picked": picked})
    assert r.status_code == status, r.text
    return r.json()


def chosen(w) -> tuple[Any, Any, Any]:
    doc = w.client.get(TOOLS).json()
    return doc["picked"], doc["next"], doc["first_setup"]


def test_the_chosen_tools_are_kept_in_their_order_and_next_moves_on(three):
    w = three
    assert chosen(w) == (None, None, True)   # nobody was asked yet
    assert pick(w, ["ec2", "buckets"]) == {"picked": ["ec2", "buckets"], "next": "ec2", "first_setup": True}
    f = w.data / "setup-tools.json"   # kept under the name in the list of tools (tool_steps/ids.py)
    assert json.loads(f.read_text())["picked"] == ["ec2", "s3"] and f.stat().st_mode & 0o077 == 0
    w.transport.tools["ec2"].page["on"] = True
    assert chosen(w) == (["ec2", "buckets"], "buckets", True)
    w.app.state.tool_steps.progress.set("buckets", "aws-connect", "done")
    assert chosen(w) == (["ec2", "buckets"], None, False)
    w.transport.tools["ec2"].page["on"] = False   # disconnected later: its page is there, nobody is led into the setup again
    assert chosen(w) == (["ec2", "buckets"], "ec2", False)


def test_a_tool_that_was_skipped_is_passed(three):
    pick(three, ["buckets", "ec2"])
    three.app.state.tool_steps.progress.set("buckets", "aws-connect", "skipped")
    assert chosen(three) == (["buckets", "ec2"], "ec2", True)


def test_skip_for_now_ends_the_part_for_good(three):
    assert pick(three, []) == {"picked": [], "next": None, "first_setup": False}
    assert three.setup.done(TOOLS_CHOSEN)
    assert pick(three, ["ec2"]) == {"picked": ["ec2"], "next": "ec2", "first_setup": False}   # later, by choice


def test_a_tool_taken_off_falls_out(three):
    pick(three, ["buckets", "ec2"])
    three.remove("buckets")
    assert chosen(three)[:2] == (["ec2"], "ec2")
    assert json.loads((three.data / "setup-tools.json").read_text())["picked"] == ["ec2"]


@pytest.mark.parametrize("picked", [None, "ec2", ["ec2", "ec2"], [5], ["nothing"], ["notes"], ["../ec2"], ["ec2"] * 99, {"ec2": 1}])
def test_only_installed_tools_that_can_connect_are_taken(three, picked):
    pick(three, ["ec2"])
    pick(three, picked, 422)
    assert chosen(three)[0] == ["ec2"]


def test_a_viewer_sees_no_choice_and_changes_none(three):
    three.app.state.people.lands = lambda groups, on: "self-service"  # the address refuses by itself, not only the sign-in
    three.sign_in("sam", ())
    assert three.client.post(TOOLS, json={"picked": []}).status_code == 403
    assert three.client.post(TOOLS + "/ec2/use-account", json={"account": ONE}).status_code == 403
    assert "picked" not in three.client.get(TOOLS).json()
    three.client.cookies.clear()
    assert three.client.post(TOOLS, json={"picked": []}).status_code == 401
    three.sign_in()
    assert three.client.post(TOOLS, json={"picked": []}, headers={"sec-fetch-site": "cross-site"}).status_code == 403
    assert chosen(three) == (None, None, True)


def test_a_choice_that_cannot_be_saved_says_so_in_one_sentence_and_the_log_says_which(three, monkeypatch, caplog):
    def full(*_: Any) -> None:
        raise OSError(28, "No space left on device")
    monkeypatch.setattr("tidewater_console.tool_steps.picked.state.write", full)
    with caplog.at_level(logging.WARNING):
        assert pick(three, ["ec2"], 500)["error"] == "Tidewater could not save this on the computer it runs on. Try again."
    assert "the chosen tools could not be saved (OSError)" in caplog.text


def test_a_damaged_file_is_as_nothing_chosen(three):
    pick(three, ["ec2"])
    (three.data / "setup-tools.json").write_text("{")
    assert chosen(three) == ([], None, True)


def test_a_console_in_use_is_never_led_there(three):
    three.transport.tools["ec2"].page["on"] = True   # a tool is on and nobody was asked
    assert chosen(three) == (None, None, False) and three.setup.done(TOOLS_CHOSEN)


def test_the_console_puts_the_parts_together_and_a_restart_changes_nothing(tmp_path):
    app = World(tmp_path).app
    first, flow = app.state.first_run, app.state.tool_steps
    assert flow.check.number is first.account and flow.picked.open == first.choosing_tools
    assert first.choosing_tools() is False           # how to sign in comes first
    first.progress.mark(SIGNIN_CHOSEN)
    assert first.choosing_tools() is True            # tests/test_setup_settled.py has who is led there after an update


# ------------------------------------------------------------------ Amazon S3 as it is: a page of its own, and the step aws-connect


@pytest.mark.parametrize("others", [0, 8])
def test_s3_with_a_page_of_its_own_is_connected_by_its_step(world, others):
    """The real S3 says setup_page and lists aws-connect. With one tool or nine the first setup asks, and opens that step."""
    s3 = page_tool(world, "buckets", [{**step("aws-connect"), "kind": "aws-connect"}])
    connects = StandIn()
    world.app.state.tool_steps.connect.connect = connects
    for n in range(others):
        page_tool(world, f"tool{n}")
    world.sign_in()
    world.setup.mark(SIGNIN_CHOSEN)
    enter(world)
    assert chosen(world) == (None, None, True)
    pick(world, ["buckets"])
    assert world.client.get("/api/v1/setup/steps").json()["steps"] == []      # still in no list
    to_aws(world)
    assert aws_back(world, OTHER, follow_redirects=False).headers["location"] == "/app/first-run?step=buckets/aws-connect#other-account"
    assert look(world)["other_account"] == MIXED and connects.tested == []
    assert aws_back(world, VALUE, follow_redirects=False).headers["location"] == "/app/first-run?step=buckets/aws-connect#confirm"
    act(world, "test")
    assert act(world, "finish")["step"]["state"] == "done"
    s3.page.update(on=True, level="look", account=TWO, region_now="us-east-1")
    assert chosen(world) == (["buckets"], None, False) and look(world)["step"]["state"] == "done"
    s3.says["page"] = (500, {})                                                # it cannot be asked just now: what was kept counts
    assert chosen(world) == (["buckets"], None, False)
    s3.says.clear()
    s3.page.update(on=False)                                                   # off since, not by the console
    assert look(world)["step"]["state"] == "pending" and look(world)["state"]["returned"] is None


# ------------------------------------------------------------------ a tool that is skipped or not picked holds up no other


@pytest.fixture()
def both(world):
    """S3 and EC2 as they are: a page of their own, and the step that connects them, which cannot be skipped. S3 comes first by id."""
    s3 = page_tool(world, "buckets", [{**step("aws-connect"), "kind": "aws-connect"}])
    ec2 = page_tool(world, "ec2", [step("turn-on")])
    world.app.state.tool_steps.connect.connect = StandIn()
    world.sign_in()
    world.setup.mark(SIGNIN_CHOSEN)
    enter(world)
    return world, s3, ec2


def ec2_on(w, ec2) -> None:
    assert w.client.get(TURN_ON).status_code == 200
    ec2.tool.answers["turn-on"] = [says("done", TWO)]
    assert turn_on(w, level="look")["step"]["state"] == "done"
    ec2.page.update(on=True, level="look", account=TWO, region_now="us-east-1")


def s3_on(w, s3) -> None:
    to_aws(w)
    assert aws_back(w, VALUE, follow_redirects=False).headers["location"].endswith("#confirm")
    act(w, "test")
    assert act(w, "finish")["step"]["state"] == "done"
    s3.page.update(on=True, level="look", account=TWO, region_now="us-east-1")


def test_ec2_is_set_up_while_s3_is_not_connected_and_s3_later(both):
    w, s3, ec2 = both
    pick(w, ["ec2"])                                    # S3 was not picked
    ec2_on(w, ec2)
    assert chosen(w) == (["ec2"], None, False) and look(w)["step"]["state"] == "pending"
    s3_on(w, s3)                                        # the first setup is over: S3 can still be set up


def test_s3_is_set_up_while_ec2_is_not_connected_and_ec2_later(both):
    w, s3, ec2 = both
    pick(w, ["buckets"])
    s3_on(w, s3)
    assert chosen(w) == (["buckets"], None, False) and w.client.get(TURN_ON).json()["step"]["state"] == "pending"
    ec2_on(w, ec2)


def test_a_picked_tool_left_half_way_can_be_passed_for_the_next(both):
    w, _, ec2 = both
    assert pick(w, ["buckets", "ec2"])["next"] == "buckets"
    to_aws(w)                                           # begun, then left
    assert w.client.post("/api/v1/setup/steps/buckets/aws-connect/skip").status_code == 409
    assert pick(w, ["ec2"]) == {"picked": ["ec2"], "next": "ec2", "first_setup": True}   # how a page passes it
    ec2_on(w, ec2)
    assert look(w)["state"]["page"] == "aws"            # its place is kept


def test_the_order_inside_one_tool_still_holds_beside_another(world):
    world.install("buckets", [step("a"), step("b", skippable=True)])
    world.install("ec2", [step("turn-on"), step("more", skippable=True)])
    world.sign_in()
    c, at = world.client, "/api/v1/setup/steps/"
    for tool, first, second in (("ec2", "turn-on", "more"), ("buckets", "a", "b")):
        later = f"{at}{tool}/{second}"
        # EC2 is done by the second round: another tool's done step opens nothing here.
        for r in (c.get(later), c.post(later, json={}), c.post(later + "/skip")):
            assert r.status_code == 409 and "before this one" in r.json()["error"]
        world.transport.tools[tool].answers[first] = [{"status": "done", "view": {"values": {"account": TWO}}}]
        assert c.post(f"{at}{tool}/{first}", json={}).json()["step"]["state"] == "done"
        assert c.get(later).status_code == 200


# ------------------------------------------------------------------ the account: Connect AWS (S3)


def test_the_account_entered_goes_on_without_digits(world):
    tool = wire(world)
    enter(world)
    to_aws(world)
    assert aws_back(world, VALUE, follow_redirects=False).headers["location"].endswith("#confirm")
    assert look(world)["state"]["account_checked"] is True and look(world)["state"]["returned"]["account"] == TWO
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
        assert act(world, "returned", value=OTHER)["other_account"] == {"entered": TWO}   # a pasted value never shows its account
    doc = look(world)
    assert doc["other_account"] == (MIXED if way == "link" else {"entered": TWO}) and doc["state"]["page"] == "aws" and doc["state"]["returned"] is None
    assert doc["other_stack"].startswith("https://eu-west-1.console.aws.amazon.com/") and doc["other_stack"].endswith("=tidewater")
    assert ONE not in (world.data / "aws-connect.json").read_text()
    act(world, "test", 409, digits="3333")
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
    act(world, "test", account=TWO)          # no number entered: the person said yes to the one shown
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


def test_no_number_entered_asks_about_the_whole_number(world):
    tool = wire(world)
    to_aws(world)
    aws_back(world, OTHER)
    doc = look(world)
    assert "account_checked" not in doc["state"] and "other_account" not in doc
    act(world, "test", 409)                  # nobody said yes to the account shown
    act(world, "test", 409, digits="3333")   # four digits are not enough any more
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


# ------------------------------------------------------------------ the account: a tool's own page


@pytest.fixture()
def ec2(world):
    tool = page_tool(world)
    world.sign_in()
    enter(world)
    return world, tool


def test_a_tools_own_page_refuses_another_account(ec2):
    w, tool = ec2
    key = page_to_aws(w)
    assert back(w, key).headers["location"] == "/app/tools/ec2/setup#other-account"
    doc = page_look(w)
    assert doc["other_account"] == MIXED and doc["state"]["step"] == 5 and doc["state"]["back"] is False
    press(w, "connect", 409, account=ONE)
    assert tool.calls() == ["file", "parse"] and PAGE_VALUE not in (w.data / "tool-page.json").read_text()
    back(w, key)
    use(w, "ec2", ONE)
    assert tool.calls() == ["file", "parse", "parse"]    # nothing connected by itself
    assert back(w, key).headers["location"] == "/app/tools/ec2/setup"
    assert page_look(w)["state"]["account_checked"] is True
    assert press(w, "connect")["state"]["done"] is True


def test_a_number_changed_while_the_tool_is_tested_saves_nothing(ec2):
    w, tool = ec2
    tool.at["account"] = TWO
    back(w, page_to_aws(w))

    class Tests(dict):
        def __contains__(self, call: object) -> bool:
            if call == "test":
                enter(w, ONE)
            return False
    tool.says = Tests()
    assert press(w, "connect")["other_account"] == {"entered": ONE, "connected": TWO}
    assert tool.calls() == ["file", "parse", "test"]


def sent_with(tool, call: str) -> list[Any]:
    return [b.get("account", "none") for c, b in tool.got if c == call]


@pytest.mark.parametrize("tool_id", ["ec2", "redshift"])
def test_the_number_goes_along_to_a_tool_that_compares_it_too(world, tool_id):
    tool = page_tool(world, tool_id)
    world.sign_in()
    enter(world)
    tool.at["account"] = TWO
    back(world, page_to_aws(world, f"{TOOLS}/{tool_id}"))
    assert press(world, "connect", url=f"{TOOLS}/{tool_id}")["state"]["done"] is True
    assert sent_with(tool, "test") == sent_with(tool, "save") == [TWO]
    assert sent_with(tool, "parse") == ["none"]


@pytest.mark.parametrize("tool_id", ["ec2", "redshift"])
def test_a_tool_that_finds_another_account_itself_is_believed(world, tool_id):
    tool = page_tool(world, tool_id)
    world.sign_in()
    enter(world)
    tool.at["account"] = TWO                                  # what it read out of the value, but not where AWS let it in
    back(world, page_to_aws(world, f"{TOOLS}/{tool_id}"))
    tool.says = {"test": (409, {"error": "This is a different AWS account."})}
    press(world, "connect", 409, url=f"{TOOLS}/{tool_id}")
    assert "save" not in tool.calls() and page_look(world, f"{TOOLS}/{tool_id}")["state"]["done"] is False


def test_changing_a_tool_that_is_on_stays_in_its_account(ec2):
    w, tool = ec2
    tool.page.update(on=True, level="look", account=ONE, region_now="eu-west-1")   # connected before the number was entered
    press(w, "change")
    press(w, "level", level="basic")
    key = w.client.get("/api/v1/setup/tools/ec2/file").json()["key"]
    assert back(w, key).headers["location"] == "/app/tools/ec2/setup"
    press(w, "connect", 409)                              # the yes, as without a number
    assert press(w, "connect", account=ONE)["state"]["done"] is True
    assert sent_with(tool, "save") == ["none"]            # and the tool is not asked to compare what does not count here


# ------------------------------------------------------------------ the account: the step turn-on (EC2, Redshift)


def turn_on(w, action: str = "continue", status: int = 200, **values: str) -> dict[str, Any]:
    r = w.client.post(TURN_ON, json={"action": action, "input": values})
    assert r.status_code == status, r.text
    return r.json()


def sent(tool) -> list[Any]:
    return [b for m, p, b, _ in tool.tool.got if p == "/v1/setup/turn-on" and m == "POST"]


def says(status: str, account: Any = None, **view: Any) -> dict[str, Any]:
    return {"status": status, "view": {"mode": "setup-confirm", **view, **({"values": {"account": account}} if account is not None else {})}}


def test_the_step_opens_for_a_tool_with_a_page_and_says_what_is_drawn(ec2):
    w, tool = ec2
    assert w.client.get(TURN_ON).status_code == 200
    turn_on(w, level="look")
    turn_on(w, "back")
    assert [b["action"] for b in sent(tool)] == ["continue", "back"]
    assert sent(tool)[0] == {"action": "continue", "input": {"level": "look"}, "made": [], "account": TWO}
    heads = [{k.lower(): v for k, v in h.items()} for _, p, _, h in tool.tool.got if p == "/v1/setup/turn-on"]
    assert len(heads) == 3 and all(h[DRAWS_HEADER.lower()] == "setup-may setup-region setup-confirm" for h in heads)
    doc = w.client.get("/api/v1/setup/steps").json()
    assert doc["steps"] == [] and doc["current"] is None     # it is in no list: the first setup alone opens it


def test_back_is_for_the_turn_on_step_alone_and_no_number_is_left_out(world):
    ec2, other = add(world, "ec2"), world.install("other", [step("thing")])
    world.sign_in()
    assert world.client.post("/api/v1/setup/steps/other/thing", json={"action": "back"}).status_code == 422 and other.got == []
    turn_on(world, level="look", entered=ONE)                # never one the browser made up
    body = [b for _, p, b, _ in ec2.got if p == "/v1/setup/turn-on"][-1]
    assert "account" not in body and body["input"] == {"level": "look"}


def test_the_tools_word_about_another_account_becomes_the_page(ec2):
    w, tool = ec2
    tool.tool.answers["turn-on"] = [says("waiting", ONE, error="This is a different AWS account.")]
    assert turn_on(w, level="look")["other_account"] == MIXED
    use(w, "ec2", ONE)
    assert kept(w) == ONE and len(sent(tool)) == 1


@pytest.mark.parametrize("line", [f"arn:aws:iam::{ONE}:role/tidewater-ec2", f"tidewater-ec2:1:{ONE}:eu-west-1:a:b"])
def test_a_line_from_another_account_never_reaches_the_tool(ec2, line):
    w, tool = ec2
    doc = turn_on(w, line=line)
    assert doc["other_account"] == MIXED and doc["step"]["state"] == "pending" and sent(tool) == []
    turn_on(w, line=line.replace(ONE, TWO))
    assert len(sent(tool)) == 1


@pytest.mark.parametrize("account, where, status, words", [
    (ONE, None, 409, API.ELSEWHERE), ("", ONE, 409, API.ELSEWHERE), ("", None, 502, API.NOT_SAID), ("12", None, 502, API.NOT_SAID),
    (TWO, None, 200, ""), (None, TWO, 200, "")])
def test_a_tool_that_says_done_is_not_believed_alone(world, account, where, status, words):
    tool = add(world, "ec2")
    world.sign_in()
    enter(world)
    if where:
        stands(tool, where)
    tool.answers["turn-on"] = [says("done", account)]
    for doc in (turn_on(world, status=status, level="look"), world.client.get(TURN_ON).json()):
        assert (doc.get("error") == words.format(name="Ec2")) if words else doc["step"]["state"] == "done"
        assert "other_account" not in doc                    # something is connected: the page must not say that nothing is
    records = world.app.state.tool_steps.progress.read()
    assert (records.get("ec2/turn-on", {}).get("state") == "done") is (status == 200)
    assert WHERE == "/v1/setup/connect/where"


def test_a_step_done_before_stays_done_when_the_number_changes(world):
    tool = add(world, "ec2")
    world.sign_in()
    tool.answers["turn-on"] = [says("done", ONE)]
    assert turn_on(world, level="look")["step"]["state"] == "done"
    enter(world)
    assert world.client.get(TURN_ON).json()["step"]["state"] == "done"


def test_the_words_of_the_refusals_hold_no_number():
    assert not any(c.isdigit() for t in (A.UNREADABLE, A.CHANGED, API.ELSEWHERE, API.NOT_SAID, P.NOT_THERE) for c in t)
    assert ONE not in str(A.OtherAccount(ONE)) and ONE not in repr(A.OtherAccount(ONE))
