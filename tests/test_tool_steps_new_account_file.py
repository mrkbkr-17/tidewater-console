"""A new AWS account made by the person (tool_steps/new_account.py): the file for AWS, the link back, what is kept, and what
Connect AWS does once the number is known.

Offline: the tool's part is a stand-in, the names, numbers and addresses are made up, nothing is asked of AWS.
"""

from __future__ import annotations

import json
import logging
import re
import threading
from typing import Any

import pytest

from test_tool_steps import state as steps_state
from test_tool_steps import step, world  # noqa: F401  (the fixture)
from tidewater_console.tool_steps import connect as C
from tidewater_console.tool_steps import connect_step as S
from tidewater_console.tool_steps import new_account as N
from tidewater_console.tool_steps.account_check import OtherAccount
from tidewater_console.tool_steps.progress import ProgressError

URL = "/api/v1/setup/new-account"
CONNECT = "/api/v1/setup/steps/buckets/aws-connect"
MAIL = "new@example.com"
NEW, MAIN = "444455556666", "111122223333"
IDS = "11111111-2222-3333-4444-555555555555:66666666-7777-8888-9999-000000000000"   # secret-check: made up


def value(account: str) -> str:
    return f"tidewater-connect:1:{account}:us-east-1:{IDS}"


def wire(w) -> Any:
    w.install("buckets", [step("first"), step("aws-connect")])   # a step before it is still open
    w.app.state.tool_steps.connect.connect = C.StandIn()
    w.sign_in()
    return w.app.state.tool_steps


def act(w, action: str, status: int = 200, **values: Any) -> dict[str, Any]:
    r = w.client.post(URL, json={"action": action, "input": values})
    assert r.status_code == status, r.text
    return r.json()


def look(w) -> dict[str, Any]:
    r = w.client.get(URL)
    assert r.status_code == 200, r.text
    return r.json()


def hand_out(w) -> str:
    """The file is handed out; the link's address up to the number."""
    r = w.client.get(URL + "/file")
    assert r.status_code == 200, r.text
    return re.search(r'- - "https://console\.test(/setup/new-account\?key=[\w-]+&account=)"', r.text)[1]


def back(w, address: str) -> str:
    r = w.client.get(address, follow_redirects=False)
    assert r.status_code == 303
    return r.headers["location"]


def connect(w, action: str, status: int = 200, **values: Any) -> dict[str, Any]:
    r = w.client.post(CONNECT, json={"action": action, "input": values})
    assert r.status_code == status, r.text
    return r.json()


def test_the_file_word_for_word():
    assert N.account_file("Tidewater files", MAIL, "https://console.test/setup/new-account?key=k&account=") == """AWSTemplateFormatVersion: "2010-09-09"
Description: "A new AWS account under this one. Nothing else is made, and the account stays if you delete this stack."
Resources:
  NewAccount:
    Type: AWS::Organizations::Account
    DeletionPolicy: Retain
    Properties:
      AccountName: "Tidewater files"
      Email: "new@example.com"
Outputs:
  BackToTidewater:
    Description: "Open this link to go back to Tidewater."
    Value:
      Fn::Join:
        - ""
        - - "https://console.test/setup/new-account?key=k&account="
          - Ref: NewAccount
"""
    odd = N.account_file('a"\n  Evil: yes', MAIL, 'https://x"\ny: z')
    assert "\n  Evil" not in odd and "\ny: z" not in odd


def test_the_account_is_made_before_connect_aws_has_its_turn_and_the_number_is_kept(world, caplog):
    flow = wire(world)
    before = steps_state(world)
    assert look(world) == {"offered": True, "state": "off", "name": "", "email": "", "account": "", "upload": "",
                           "role": "OrganizationAccountAccessRole", "stack": "tidewater-new-account"}
    assert world.client.get(URL + "/file").json()["error"] == N.NOTHING_SAVED
    with caplog.at_level(logging.DEBUG):
        doc = act(world, "save", name="", email=f" {MAIL} ")
        assert (doc["state"], doc["name"], doc["email"]) == ("named", "Tidewater files", MAIL)
        assert doc["upload"] == ("https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1"
                                 "#/stacks/create/template?stackName=tidewater-new-account")
        r = world.client.get(URL + "/file")
        assert r.headers["cache-control"] == "no-store"
        assert r.headers["content-disposition"] == 'attachment; filename="tidewater-new-account.yaml"'
        link = hand_out(world)
        assert look(world)["state"] == "started" and "key" not in look(world)
        assert back(world, link + NEW) == "/app/sign-in/new-account"
    doc = look(world)
    assert (doc["state"], doc["name"], doc["account"], doc["email"], doc["upload"]) == ("made", "Tidewater files", NEW, "", "")
    mine = "\n".join(r.getMessage() for r in caplog.records if r.name.startswith("tidewater"))
    assert mine and not any(secret in mine for secret in (NEW, MAIL, link))
    kept = world.data / N.FILE
    assert kept.stat().st_mode & 0o777 == 0o600 and MAIL not in kept.read_text()
    assert N.NewAccount(world.data).state("buckets/aws-connect")["account"] == NEW   # a console that starts again
    assert steps_state(world) == before
    flow.disconnected("buckets")   # the account is still there
    assert look(world)["account"] == NEW


def test_the_account_is_never_offered_twice(world):
    wire(world)
    act(world, "save", name="One", email=MAIL)
    act(world, "save", name="Two", email=MAIL)   # still open: no file was handed out
    link = hand_out(world)
    assert hand_out(world) == link   # the same file again
    assert act(world, "save", 409, name="Three", email="other@example.com")["error"] == N.MAYBE_MADE
    assert act(world, "not_made")["state"] == "named"   # AWS refused the email address
    act(world, "save", name="Two", email="other@example.com")
    later = hand_out(world)
    assert later != link and back(world, link + NEW) == "/app/sign-in/new-account#old"
    back(world, later + NEW)
    for action in ("save", "not_made"):
        assert act(world, action, 409, name="X", email=MAIL)["error"] == N.IS_MADE
    assert world.client.get(URL + "/file").json()["error"] == N.IS_MADE
    assert back(world, later + NEW) == "/app/sign-in/new-account"   # the link once more


def test_i_have_the_account_and_a_number_typed_wrong(world):
    wire(world)
    act(world, "save", name="Mine", email=MAIL)
    link = hand_out(world)
    for bad in ("", "12", "44445555666x", "٤" * 12, 5, None):
        assert act(world, "have", account=bad)["field_errors"] == {"account": N.NUMBER_NEEDED}
    assert look(world)["state"] == "started"
    doc = act(world, "have", account=" 4444-5555-6667 ")
    assert (doc["state"], doc["name"], doc["account"]) == ("made", "Mine", NEW[:-1] + "7")
    assert back(world, link + NEW) == "/app/sign-in/new-account" and look(world)["account"] == NEW   # AWS's link puts it right
    assert act(world, "have", account=MAIN)["account"] == MAIN


def test_a_link_from_anywhere_else_changes_nothing(world):
    wire(world)
    assert back(world, f"/setup/new-account?key={'x' * 32}&account={NEW}") == "/app/sign-in/new-account#old"
    act(world, "save", email=MAIL)
    link = hand_out(world)
    for address, why in [(f"/setup/new-account?key={'x' * 32}&account={NEW}", "old"), (f"/setup/new-account?account={NEW}", "unusable"),
                         (link, "unusable"), (link + "12", "unusable"), ("/setup/new-account?key=%C3%A9&account=" + NEW, "old")]:
        assert back(world, address) == "/app/sign-in/new-account#" + why
    assert look(world)["state"] == "started"


@pytest.mark.parametrize("name,email,wrong", [
    ("x" * 51, MAIL, {"name"}), ("José", MAIL, {"name"}), ("a\nb", MAIL, {"name"}), ("{{resolve:x}}", MAIL, {"name"}), (5, MAIL, {"name"}),
    ("x", "", {"email"}), ("x", "sam", {"email"}), ("x", "{{a}}@example.com", {"email"}), ("x", "a@" + "b" * 60 + ".com", {"email"}),
    ("José", None, {"name", "email"})])
def test_what_is_wrong_is_said_by_field_and_nothing_is_kept(world, name, email, wrong):
    wire(world)
    assert set(act(world, "save", name=name, email=email)["field_errors"]) == wrong
    assert look(world)["state"] == "off" and not (world.data / N.FILE).exists()


def test_people_who_may_not_requests_that_are_not_this_ones_and_when_it_is_not_offered(world):
    assert (world.sign_in(), look(world)["offered"])[1] is True   # the account comes before any tool
    flow = wire(world)
    assert world.client.post(URL, json={"action": "delete"}).status_code == 422
    assert world.client.post(URL, json={"action": "save", "input": []}).status_code == 422
    act(world, "save", email=MAIL)
    link = hand_out(world)
    calls = (lambda: world.client.get(URL), lambda: world.client.get(URL + "/file"),
             lambda: world.client.post(URL, json={"action": "have", "input": {"account": NEW}}))
    world.sign_in("someone")
    assert [c().status_code for c in calls] == [403] * 3 and back(world, link + NEW) == "/app/"
    world.client.cookies.clear()
    assert [c().status_code for c in calls] == [401] * 3
    assert back(world, link + NEW) == "/signin/start?next=%2Fapp%2Fsign-in%2Fnew-account%23signed-out"
    world.sign_in()
    assert look(world)["state"] == "started"
    flow.progress.set("buckets", "aws-connect", "done")
    assert look(world)["offered"] is False and [c().status_code for c in calls] == [200, 409, 409]
    assert back(world, link + NEW) == "/app/sign-in/new-account" and flow.new_account.number("buckets/aws-connect") == ""


def ready(w) -> Any:
    """Connect AWS has its turn, on its way "new"."""
    flow = wire(w)
    flow.progress.set("buckets", "first", "done")
    act(w, "have", account=NEW)
    connect(w, "choose", path="new")
    return flow


def test_connect_aws_uses_the_usual_setup_file_in_the_new_account_and_takes_no_other(world):
    flow = ready(world)
    doc = connect(world, "details", region="us-east-1")   # no name and no email: the account is there
    assert "field_errors" not in doc and doc["state"]["page"] == "aws"
    assert connect(world, "link")["open"] == doc["state"]["upload"]
    text = world.client.get(CONNECT + "/file").text
    assert "ReturnKey" in text
    k = flow.connect.state("buckets/aws-connect")["return_key"]
    said = connect(world, "returned", value=value(MAIN))
    assert said["field_errors"] == {"value": S.WRONG_ACCOUNT} and said["in_main"] is True and said["state"]["returned"] is None and MAIN not in json.dumps(said)
    assert back(world, f"/setup/aws?key={k}&from={value(MAIN)}") == "/app/first-run#paste-other-account"
    assert flow.connect.state("buckets/aws-connect")["returned"] == ""
    assert back(world, f"/setup/aws?key={k}&from={value(NEW)}") == "/app/first-run#confirm"
    assert "new_account" not in (world.data / S.FILE).read_text()
    connect(world, "test", digits=NEW[-4:])
    connect(world, "finish")
    assert flow.connect.connect.saved[0].account == NEW


class Entered:
    """The number typed in the first setup (firstrun/account_number.py)."""

    def kept(self) -> str | None:
        return self.now

    def keep(self, typed: Any) -> str | None:
        self.now = typed
        return typed


def test_every_tool_is_held_to_the_new_account_and_not_to_the_main_ones_number_entered_before(world):
    flow = ready(world)
    flow.check.number = Entered()
    flow.check.number.keep(MAIN)
    connect(world, "details", region="us-east-1")
    assert connect(world, "returned", value=value(NEW))["state"]["account_checked"] is True
    connect(world, "test")   # no digits are asked
    connect(world, "finish")
    assert flow.check.right(NEW) is True   # EC2 and Redshift ask here too
    with pytest.raises(OtherAccount) as other:
        flow.check.right(MAIN)
    # "Use 1111 2222 3333 instead" on another tool's page: the person's pick wins, and S3 stays connected.
    flow.check.refuse("ec2", other.value)
    assert flow.check.shown("ec2")["other_account"] == {"entered": NEW, "connected": MAIN}
    assert flow.check.use("ec2", MAIN) == MAIN and flow.check.right(MAIN) is True
    assert flow.connect.connect.saved[0].account == NEW and flow.new_account.number("buckets/aws-connect") == NEW


def test_a_value_kept_before_the_number_was_corrected_is_not_tested_or_saved(world):
    flow = ready(world)
    act(world, "have", account=MAIN)   # typed wrong
    connect(world, "details", region="us-east-1")
    connect(world, "returned", value=value(MAIN), account=MAIN)
    act(world, "have", account=NEW)
    assert connect(world, "test", 409, digits=MAIN[-4:])["error"] == S.WRONG_ACCOUNT
    assert connect(world, "finish", 409)["error"] == S.WRONG_ACCOUNT
    assert flow.connect.connect.tested == [] and flow.connect.connect.saved == []


def test_an_account_i_already_have_is_not_held_to_the_new_one(world):
    ready(world)
    connect(world, "choose", path="have")
    connect(world, "details", region="us-east-1")
    assert connect(world, "returned", value=value(MAIN), account=MAIN)["state"]["page"] == "confirm"


def test_a_removed_tool_and_a_file_that_is_not_whole_or_not_writable(tmp_path):
    k, n = "t/aws-connect", N.NewAccount(tmp_path)
    n.have(k, {"account": NEW})
    n.keep_only(lambda tool, s: tool != "t")
    assert n.state(k) == N.EMPTY
    for record in ({"state": "odd"}, {"state": "made", "account": "12"}, {"state": "named", "email": "x"},
                   {"state": "started", "name": "x", "email": MAIL}):
        (tmp_path / N.FILE).write_text(json.dumps({"version": 1, "steps": {k: record}}))
        assert n.state(k) == N.EMPTY
    (tmp_path / "file").write_text("x")
    with pytest.raises(ProgressError, match="^Tidewater could not save this on the computer it runs on"):
        N.NewAccount(tmp_path / "file" / "below").have(k, {"account": NEW})


def test_use_this_account_never_waits_for_a_press_that_waits_for_it(world):
    """Connect AWS holds its own lock while it asks the account check: "Use ... instead" must not hold the account check's lock and wait
    for that one, or both stand still until the console is started again."""
    flow = ready(world)
    flow.check.number = Entered()
    flow.check.number.keep(MAIN)
    flow.check.refuse("ec2", OtherAccount(NEW, entered=MAIN))
    inside, seen = threading.Event(), []

    def press() -> None:   # as ConnectStep.act does it
        with flow.connect.lock:
            inside.set()
            seen.append(flow.check.lock.acquire(timeout=5))
            if seen[0]:
                flow.check.lock.release()

    leave = flow.connect.leave_new
    other = threading.Thread(target=press)

    def leave_while_pressed() -> None:
        other.start()
        inside.wait(5)
        leave()
    flow.connect.leave_new = leave_while_pressed
    assert flow.check.use("ec2", NEW) == NEW
    other.join(10)
    assert seen == [True] and flow.check.shown("ec2") == {}


def test_a_number_that_cannot_be_saved_leaves_the_refusal(world):
    flow = ready(world)

    class Full(Entered):
        def keep(self, typed: Any) -> str | None:
            raise OSError("no room")
    flow.check.number = Full()
    flow.check.number.now = MAIN
    flow.check.new = None
    flow.check.refuse("ec2", OtherAccount(NEW, entered=MAIN))
    with pytest.raises(OSError):
        flow.check.use("ec2", NEW)
    assert flow.check.shown("ec2")["other_account"] == {"entered": MAIN, "connected": NEW}
