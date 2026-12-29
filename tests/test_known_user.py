"""A tool added after another one is told the AWS account and region already in use (tool_steps/known.py), and nothing else.

Offline: made-up tools served in process, as in test_tool_steps.py; the account numbers are AWS's documentation ones.
"""

from __future__ import annotations

import time
from typing import Any

import pytest

from test_tool_steps import Tool, step, world  # noqa: F401
from tidewater_console.tool_steps import connect as C
from tidewater_console.tool_steps import known as K

ONE, TWO = "111122223333", "444455556666"
WHERE = "/v1/setup/connect/where"
URL = "/api/v1/setup/steps/buckets/aws-connect"


def stands(tool: Tool, account: str = ONE, region: str = "eu-west-1", **more: Any) -> None:
    """The tool is connected there, as its own service says it."""
    tool.answers["where"] = [{"connected": True, "state": "on", "account": account, "region": region, "stack": "tidewater",
                              "link": f"https://{region}.console.aws.amazon.com/cloudformation/home?region={region}#/stacks",
                              "role": "tidewater-buckets", **more}]


def add(w, pid: str, sid: str = "turn-on") -> Tool:
    tool = w.install(pid, [step(sid)])
    tool.answers["where"] = [{"connected": False, "state": "off", "stack": "tidewater"}]
    return tool


def press(w, pid: str, sid: str = "turn-on") -> dict[str, Any]:
    """Continue on the tool's step; what the tool was sent."""
    r = w.client.post(f"/api/v1/setup/steps/{pid}/{sid}", json={"action": "continue", "input": {"level": "look"}})
    assert r.status_code == 200, r.text
    return [body for _, path, body, _ in w.transport.tools[pid].got if path == f"/v1/setup/{sid}"][-1]


@pytest.fixture()
def two(world):  # noqa: F811
    s3, ec2 = add(world, "buckets", "aws-connect"), add(world, "ec2")
    world.sign_in()
    return world, s3, ec2


def test_the_new_tool_gets_the_account_and_the_region_and_nothing_else(two):
    w, s3, ec2 = two
    stands(s3)
    assert press(w, "ec2") == {"action": "continue", "input": {"level": "look"}, "made": [], "known": {"account": ONE, "region": "eu-west-1"}}
    assert [p for _, p, _, _ in s3.got] == [WHERE]            # asked where it stands, told nothing
    assert WHERE not in [p for _, p, _, _ in ec2.got]         # not asked about itself


@pytest.mark.parametrize("says", [
    {"connected": False, "state": "off", "stack": "tidewater"},
    {"connected": False, "state": "left", "stack": "tidewater"},
    {"connected": False, "another_way": "It signs in with a role of its own."},
    (404, {"error": "not found"}),
    (500, {"error": "broken"}),
    {"connected": True, "account": "not a number", "region": "eu-west-1", "stack": "tidewater"},
    ["not an object"],
])
def test_no_connected_tool_or_one_that_cannot_say_sends_nothing(two, says):
    w, s3, _ = two
    s3.answers["where"] = [says]
    assert "known" not in press(w, "ec2")


def test_a_tool_that_is_off_for_now_still_counts(two):
    w, s3, _ = two
    stands(s3, state="paused")
    assert press(w, "ec2")["known"] == {"account": ONE, "region": "eu-west-1"}


def test_only_what_every_connected_tool_agrees_on_is_said(two):
    w, s3, _ = two
    redshift = add(w, "redshift")
    stands(s3)
    stands(redshift)
    assert press(w, "ec2")["known"] == {"account": ONE, "region": "eu-west-1"}
    stands(redshift, region="us-east-2")
    assert press(w, "ec2")["known"] == {"account": ONE}
    stands(redshift, account=TWO)
    assert "known" not in press(w, "ec2")


def test_a_step_that_does_not_turn_on_aws_never_hears_of_the_account(two):
    w, s3, _ = two
    w.install("minio", [step("address")])
    stands(s3)
    assert "known" not in press(w, "minio", "address")
    assert s3.got == []


def test_a_browser_cannot_say_what_is_known(two):
    w, _, ec2 = two
    r = w.client.post("/api/v1/setup/steps/ec2/turn-on", json={"action": "continue", "input": {}, "known": {"account": TWO}})
    assert r.status_code == 200
    assert "known" not in ec2.got[-1][2]


def test_a_tool_that_does_not_answer_holds_nobody_up(two, monkeypatch):
    w, s3, _ = two
    monkeypatch.setattr(K, "SECONDS", 0.05)
    stands(s3)

    def slow(method, path, body, headers):
        if path == WHERE:
            time.sleep(1)
        return s3(method, path, body, headers)

    press(w, "ec2")   # the manifests are read
    w.transport.tools["buckets"] = slow
    began = time.monotonic()
    assert "known" not in press(w, "ec2")
    assert time.monotonic() - began < 0.9


# ------------------------------------------------------------ S3 added after EC2: Connect AWS starts in the region in use

def act(w, action: str, **values: Any) -> dict[str, Any]:
    r = w.client.post(URL, json={"action": action, "input": values})
    assert r.status_code == 200, r.text
    return r.json()["state"]


def test_connect_aws_starts_with_the_region_in_use_and_it_can_be_changed(two):
    w, _, ec2 = two
    w.app.state.tool_steps.connect.connect = C.StandIn()
    stands(ec2)
    state = w.client.get(URL).json()["state"]
    assert (state["page"], state["region"]) == ("intro", "eu-west-1")
    assert ONE not in str(state)                              # the four digits stay the person's own check
    act(w, "go", page="which")
    stands(ec2, region="us-west-2")                           # begun: what the page showed stays
    assert act(w, "choose", path="have")["region"] == "eu-west-1"
    assert act(w, "details", region="ca-central-1")["region"] == "ca-central-1"
    assert w.client.get(URL).json()["state"]["region"] == "ca-central-1"


@pytest.mark.parametrize("region", ["eu-north-1", "sa-west-1"])   # the second is not on the page's list
def test_the_region_in_use_is_picked_and_taken_whichever_it_is(two, region):
    w, _, ec2 = two
    w.app.state.tool_steps.connect.connect = C.StandIn()
    stands(ec2, region=region)
    assert w.client.get(URL).json()["state"]["region"] == region
    act(w, "go", page="which")
    act(w, "choose", path="have")
    state = act(w, "details", region=region)
    assert (state["page"], state["region"]) == ("aws", region)


@pytest.mark.parametrize("region", ["us-gov-west-1", "cn-north-1", None])
def test_a_region_apart_from_the_standard_ones_or_none_known_starts_as_before(two, region):
    w, _, ec2 = two
    w.app.state.tool_steps.connect.connect = C.StandIn()
    if region:
        stands(ec2, region=region)
    assert w.client.get(URL).json()["state"]["region"] == "us-east-1"
