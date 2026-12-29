"""A tool that needs one of its earlier steps again (docs/tool-steps.md, "Going back to an earlier step"): its AWS sign-in
ran out, or the tool was restarted and forgot it. Nobody gets stuck on a step that says it is done. Offline."""

from __future__ import annotations

import pytest

from test_tool_steps import ids, state, step, world  # noqa: F401 (world is a fixture)
from tidewater_console.aws_signin import DeviceSignIn
from tidewater_console.plugins.setup_steps import clean_answer

STEPS = "/api/v1/setup/steps/buckets"
GONE = {"status": "waiting", "back_to": "aws-signin",
        "view": {"heading": "Connect to AWS again", "lead": "The sign-in ran out.", "continue_label": "Connect again"}}


def connected(world, *later):  # noqa: F811
    """A tool whose first step, its sign-in, is done; its next one waits."""
    tool = world.install("buckets", [step("aws-signin"), step("aws-changes"), *later])
    world.sign_in()
    tool.answers["aws-signin"] = [{"status": "done"}]
    world.client.post(f"{STEPS}/aws-signin", json={})
    return tool


def test_a_step_that_needs_the_sign_in_again_opens_it(world, how):  # noqa: F811
    tool = connected(world)
    tool.answers["aws-changes"] = [GONE]
    url = f"{STEPS}/aws-changes"
    r = world.client.get(url) if how == "GET" else world.client.post(url, json={"action": "continue"})
    doc = r.json()
    assert doc["back"] == {"tool": "buckets", "id": "aws-signin"} and "back_to" not in doc["answer"]
    assert doc["answer"]["view"]["continue_label"] == "Connect again"
    assert ids(state(world)) == [("buckets", "aws-signin", "pending"), ("buckets", "aws-changes", "pending")]
    assert state(world)["current"] == {"tool": "buckets", "id": "aws-signin"}
    assert world.client.post(url, json={}).status_code == 409       # not before the sign-in
    tool.answers["aws-signin"] = [{"status": "done"}]                # connected again
    world.client.post(f"{STEPS}/aws-signin", json={})
    tool.answers["aws-changes"] = [{"status": "done"}]
    assert world.client.post(url, json={}).json()["step"]["state"] == "done"
    assert state(world)["phase"] == "done"


test_a_step_that_needs_the_sign_in_again_opens_it = pytest.mark.parametrize("how", ["GET", "POST"])(test_a_step_that_needs_the_sign_in_again_opens_it)


def test_what_was_made_stays_known_on_the_way_back(world):  # noqa: F811
    tool = connected(world)
    tool.answers["aws-changes"] = [{**GONE, "status": "partly-done", "made": ["A limited role"]}]
    assert world.client.post(f"{STEPS}/aws-changes", json={}).json()["step"]["made"] == ["A limited role"]
    assert ids(state(world))[1] == ("buckets", "aws-changes", "partly-done")


def test_only_an_earlier_step_of_the_same_tool_can_be_opened_again(world, name):  # noqa: F811
    world.install("archive", [step("nothing")])
    tool = connected(world, step("later"))
    world.transport.tools["archive"].answers["nothing"] = [{"status": "done"}]
    world.client.post("/api/v1/setup/steps/archive/nothing", json={})
    tool.answers["aws-changes"] = [{**GONE, "back_to": name}]
    assert "back" not in world.client.post(f"{STEPS}/aws-changes", json={}).json()
    assert [s for _, _, s in ids(state(world))] == ["done", "done", "pending", "pending"]


test_only_an_earlier_step_of_the_same_tool_can_be_opened_again = pytest.mark.parametrize("name", ["aws-changes", "later", "nothing", "../x", 7, None])(test_only_an_earlier_step_of_the_same_tool_can_be_opened_again)


def test_a_working_or_done_answer_never_goes_back():
    for status in ("working", "done"):
        assert "back_to" not in clean_answer({**GONE, "status": status}, [])
    assert clean_answer(GONE, [])["back_to"] == "aws-signin"


def test_the_tool_is_told_when_the_sign_in_ends():
    class Portal:
        def __call__(self, method, url, headers, body):
            return 200, {"roleCredentials": {"accessKeyId": "A", "secretAccessKey": "B", "sessionToken": "C",
                                             "expiration": self.ends}}
    portal = Portal()
    s = DeviceSignIn("https://d-1.awsapps.com/start", "us-east-1", http=portal)
    s._token = "made-up"
    portal.ends = 1798761600000
    assert s.credentials("111122223333", "Admin")["expires_at"] == "2027-01-01T00:00:00Z"
    for portal.ends in (None, "soon", -1, True, 10**20):
        assert "expires_at" not in s.credentials("111122223333", "Admin")
