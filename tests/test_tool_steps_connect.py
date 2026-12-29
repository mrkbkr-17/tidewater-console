"""Connect AWS in one visit, the console's step (tool_steps/connect_step.py, connect.py and the routes in api.py):
the step aws-connect and its actions, the return address /setup/aws, saved progress and Back.

Offline: the tool's part is the stand-in (connect.StandIn), the values are made up, nothing is asked of AWS.
"""

from __future__ import annotations

import json
import logging
import os
from typing import Any

import pytest

from test_tool_steps import step, world  # noqa: F401  (the fixture)
from tidewater_console.tool_steps import connect as C
from tidewater_console.tool_steps import connect_step as S
from tidewater_console.tool_steps.progress import ProgressError

A1, A2 = "3f9c2a71-5b0e-4c1d-9a62-e0d4b7a81c55", "b81d04ce-7a23-4f6e-8c90-2d5f1e63a9b7"
VALUE = f"tidewater-connect:1:444455556666:us-east-1:{A1}:{A2}"
OTHER = f"tidewater-connect:1:111122223333:eu-west-1:{A1}:{A2}"
MINE, ONE = "4444" + "5555" + "6666", "1111" + "2222" + "3333"
KEY_LIKE = "AKIA" + "X" * 16   # the shape of an access key, made up
URL = "/api/v1/setup/steps/buckets/aws-connect"


def wire(w, stand_in: C.StandIn | None = None, steps: list[dict[str, Any]] | None = None) -> C.StandIn:
    w.install("buckets", steps or [step("aws-connect"), step("first-bucket")])
    tool = stand_in or C.StandIn()
    w.app.state.tool_steps.connect.connect = tool
    w.sign_in()
    return tool


def act(w, action: str, status: int = 200, **values: Any) -> dict[str, Any]:
    r = w.client.post(URL, json={"action": action, "input": values})
    assert r.status_code == status, r.text
    return r.json()


def look(w) -> dict[str, Any]:
    r = w.client.get(URL)
    assert r.status_code == 200, r.text
    return r.json()


def to_aws(w, path: str = "have", **details: Any) -> dict[str, Any]:
    act(w, "go", page="which")
    act(w, "choose", path=path)
    if path == "none":
        act(w, "go", page="details")
    return act(w, "details", **{"region": "us-east-1", **details})


def aws_back(w, value: str, key: str | None = None, **kw: Any) -> Any:
    """AWS's link back, as the stack writes it: with the step's return key (or the one given)."""
    if key is None:
        try:
            key = saved(w).get("return_key", "")
        except (OSError, KeyError):
            key = ""
    return w.client.get("/setup/aws", params={"key": key, "from": value}, **kw)


def saved(w) -> dict[str, Any]:
    return json.loads((w.data / S.FILE).read_text())["steps"]["buckets/aws-connect"]


# ------------------------------------------------------------------ the path, page by page


def test_the_step_starts_at_the_first_page_and_shows_the_contracts_state(world):
    wire(world)
    doc = look(world)
    assert doc["step"] == {"tool": "buckets", "id": "aws-connect", "state": "pending", "made": []}
    assert doc["state"] == {"page": "intro", "pages": ["intro", "which", "details", "aws", "confirm", "done"], "path": "have",
                            "region": "us-east-1", "upload": "",   # the tool is asked at the AWS page
                            "returned": None, "pasted": False, "checks": None, "other": False}
    assert world.transport.tools["buckets"].got == []   # the console's own step: the tool's endpoint is not asked


def test_an_account_i_already_have_from_the_first_page_to_connected(world):
    tool = wire(world)
    assert act(world, "go", page="which")["state"]["page"] == "which"
    assert act(world, "choose", path="have")["state"]["page"] == "details"
    assert act(world, "details", region="eu-west-1")["state"]["page"] == "aws"
    doc = act(world, "link")
    assert doc["state"]["page"] == "aws"   # no page moves on by itself
    assert doc["open"] == doc["state"]["upload"] == C.upload_page("eu-west-1")

    back = aws_back(world, VALUE, follow_redirects=False)
    assert back.status_code == 303 and back.headers["location"] == "/app/first-run#confirm"
    state = look(world)["state"]
    # The link carried the step's own return key, so the page shows the account and asks.
    assert state["page"] == "confirm" and state["returned"] == {"account": MINE, "region": "us-east-1", "stack": "tidewater"}
    assert state["pasted"] is False
    assert state["region"] == "us-east-1"   # AWS's answer says where the stack is
    assert state["checks"] is None and tool.tested == [] and tool.saved == []   # never tested or saved by itself

    state = act(world, "test", account=MINE)["state"]
    assert state["returned"] == {"account": "444455556666", "region": "us-east-1", "stack": "tidewater"}
    assert state["page"] == "done" and [c["ok"] for c in state["checks"]] == [True, True, True]
    assert "aws_answer" not in state and tool.saved == []
    doc = act(world, "finish")
    assert doc["step"]["state"] == "done" and doc["step"]["made"] == ["AWS account ending 6666. Buckets go in us-east-1."]
    assert tool.saved == [C.Connection("444455556666", "us-east-1", A1, A2)]
    steps = world.client.get("/api/v1/setup/steps").json()
    assert steps["current"] == {"tool": "buckets", "id": "first-bucket"}
    for again in ("other", "test", "finish"):   # from the page left open beside this one, say
        assert act(world, again, 409)["error"] == "This step is already done."
    assert len(tool.saved) == 1
    assert look(world)["state"]["page"] == "done" and look(world)["state"]["upload"] == ""


def test_no_aws_yet_has_the_sign_up_page(world):
    wire(world)
    act(world, "go", page="which")
    doc = act(world, "choose", path="none")
    assert doc["state"]["page"] == "signup" and doc["state"]["pages"][2] == "signup"
    assert act(world, "go", page="details")["state"]["page"] == "details"
    assert act(world, "go", 409, page="aws")["error"] == S.NOT_YET
    assert act(world, "details", region="mars-1")["field_errors"] == {"region": S.REGION_NEEDED}


def test_the_account_kind_new_is_only_for_an_account_that_is_there(world):
    """It is made on its own pages (new_account.py). A setup an earlier version left on it without one starts afresh."""
    wire(world)
    to_aws(world, region="eu-west-2")
    before = saved(world)
    assert act(world, "choose", 409, path="new")["error"] == S.NEW_NOT_READY and saved(world) == before
    world.app.state.tool_steps.connect.saved.write({"buckets/aws-connect": {**before, "path": "new", "account_name": "Files", "can_link": True}})
    state = look(world)["state"]
    assert (state["page"], state["path"], state["region"], state["returned"]) == ("intro", "have", "eu-west-2", None)


def test_a_tool_that_says_no_page_of_aws_is_said_plainly(world):
    tool = wire(world)
    tool.upload_address = lambda *a: ""   # type: ignore[method-assign]
    to_aws(world)
    assert act(world, "link", 409)["error"] == S.NOT_AVAILABLE


# ------------------------------------------------------------------ Back, and pages not reached yet


def test_back_goes_one_page_back_on_every_page_and_stays_on_the_first(world):
    wire(world)
    to_aws(world, "none")
    aws_back(world, VALUE)   # by AWS's link: Back from a pasted value is the paste box (further down)
    act(world, "test", account=MINE)
    seen = [act(world, "back")["state"]["page"] for _ in range(7)]
    assert seen == ["confirm", "aws", "details", "signup", "which", "intro", "intro"]
    # the answers are kept: every page reached before opens again, as the browser's Forward does
    for page in ("which", "signup", "details", "aws", "confirm", "done"):
        assert act(world, "go", page=page)["state"]["page"] == page
    act(world, "go", page="paste")
    assert act(world, "back")["state"]["page"] == "aws"


def test_a_page_whose_questions_are_open_is_not_opened(world):
    wire(world)
    for page in ("signup", "details", "aws", "paste", "confirm", "done"):
        assert act(world, "go", 409, page=page)["error"] == S.NOT_YET
    assert act(world, "go", 422, page="demo")["error"] == "There is no such page."
    for action in ("link", "returned", "other"):
        assert act(world, action, 409, value=VALUE)["error"] == S.NOT_YET
    assert act(world, "test", 409)["error"] == S.NO_VALUE
    assert act(world, "choose", 422, path="mine")["error"] == "Pick one of the three."
    assert look(world)["state"]["page"] == "intro"
    to_aws(world)
    assert act(world, "go", 409, page="confirm")["error"] == S.NOT_YET   # not been to AWS, nothing came back
    assert act(world, "finish", 409)["error"] == S.NO_VALUE
    act(world, "returned", value=VALUE, account=MINE)
    assert act(world, "finish", 409)["error"] == S.NOT_TESTED
    assert act(world, "go", 409, page="done")["error"] == S.NOT_YET


def test_requests_that_are_not_the_steps_are_refused(world):
    wire(world)
    assert world.client.post(URL, json={"action": "start"}).status_code == 422
    assert world.client.post(URL, json={"action": "go", "input": "which"}).status_code == 422
    assert world.client.post(URL, content=b"not json", headers={"Content-Type": "application/json"}).status_code in (400, 422)
    assert world.client.get("/api/v1/setup/steps/nothing/aws-connect").status_code == 404
    world.client.cookies.clear()
    assert world.client.get(URL).status_code == 401
    world.sign_in("someone")
    assert world.client.get(URL).status_code == 403 and world.client.post(URL, json={"action": "back"}).status_code == 403


def test_the_step_waits_for_the_steps_before_it(world):
    wire(world, steps=[step("first"), step("aws-connect")])
    assert world.client.get(URL).status_code == 409
    assert act(world, "back", 409)["error"] == "Finish the steps before this one first."
    aws_back(world, VALUE, follow_redirects=False)
    assert not (world.data / S.FILE).exists()


def test_aws_brings_the_person_back_to_this_step_when_another_tools_step_still_waits(world):
    wire(world)
    world.install("agents", [step("first")])   # before "buckets" in the list
    to_aws(world)
    there = "/app/first-run?step=buckets/aws-connect"
    assert aws_back(world, "nonsense", follow_redirects=False).headers["location"] == there + "#paste-unusable"
    assert aws_back(world, VALUE, follow_redirects=False).headers["location"] == there + "#confirm"
    assert look(world)["state"]["page"] == "confirm"


# ------------------------------------------------------------------ the value: the paste box and the return address


def test_the_paste_box_says_what_is_wrong_in_the_mockups_words(world, caplog):
    wire(world)
    to_aws(world)
    act(world, "go", page="paste")
    with caplog.at_level(logging.DEBUG):
        assert act(world, "returned", value="  ")["field_errors"] == {"value": S.NOTHING_PASTED}
        for wrong in ("arn:aws:cloudformation:us-east-1:444455556666:stack/tidewater", "tidewater-connect:1:44:us-east-1:a:b",
                      "tidewater-connect:" + "x" * 500, VALUE + ":more"):
            doc = act(world, "returned", value=wrong)
            assert doc["field_errors"] == {"value": C.NOT_THE_VALUE} and doc["state"]["returned"] is None
        doc = act(world, "returned", value=VALUE, account=MINE)   # nothing is tested yet
        assert doc["state"]["page"] == "confirm" and doc["state"]["pasted"] is True and world.app.state.tool_steps.connect.connect.tested == []
        act(world, "go", page="paste")
        doc = act(world, "returned", value=KEY_LIKE)
        assert doc["field_errors"] == {"value": S.LOOKS_LIKE_A_KEY} and doc["state"]["returned"] is None   # cleared
    assert KEY_LIKE not in (world.data / S.FILE).read_text() and KEY_LIKE not in caplog.text
    assert VALUE not in caplog.text
    act(world, "returned", value=f"\n{VALUE} ", account=MINE)
    state = act(world, "test", account=MINE)["state"]
    assert state["page"] == "done" and state["pages"][-2] == "confirm"
    assert act(world, "back")["state"]["page"] == "confirm"
    assert act(world, "back")["state"]["page"] == "paste"   # as the mockup: Back from a pasted value is the paste box
    assert act(world, "back")["state"]["page"] == "aws"


def test_a_value_sent_by_the_paste_box_is_a_pasted_one_whichever_page_the_step_was_left_on(world):
    """Two tabs: the paste box is open in one, and the other has moved the step to another page. The value typed in is
    still a pasted one, so it is never taken for one AWS's link brought."""
    wire(world)
    to_aws(world)
    act(world, "go", page="paste")
    act(world, "back")   # the other tab: the step is at the AWS page again
    state = act(world, "returned", value=VALUE, account=MINE)["state"]
    assert (state["page"], state["pasted"]) == ("confirm", True)
    assert act(world, "back")["state"]["page"] == "paste"
    aws_back(world, VALUE)   # the same value by AWS's link is not a pasted one
    assert (look(world)["state"]["page"], look(world)["state"]["pasted"]) == ("confirm", False)


def test_the_return_address_keeps_a_value_only_for_the_signed_in_owner_at_the_aws_pages(world):
    tool = wire(world)
    go = lambda value=VALUE: aws_back(world, value, follow_redirects=False)  # noqa: E731
    r = go()   # the details are not answered yet
    assert r.status_code == 303 and r.headers["location"] == "/app/first-run" and not (world.data / S.FILE).exists()
    to_aws(world)
    for wrong in ("", "nonsense", KEY_LIKE, VALUE + "x"):
        assert go(wrong).headers["location"] == "/app/first-run#paste-unusable"
        assert look(world)["state"]["returned"] is None and look(world)["state"]["page"] == "aws"
    assert world.client.get("/setup/aws", follow_redirects=False).headers["location"] == "/app/first-run#paste-unusable"
    world.client.cookies.clear()
    r = go()
    assert r.status_code == 303 and r.headers["location"] == "/signin/start?next=%2Fapp%2Ffirst-run%23paste-signed-out"
    world.sign_in("someone")
    assert go().headers["location"] == "/app/"
    world.sign_in()
    assert look(world)["state"]["returned"] is None
    act(world, "go", page="paste")
    assert go().headers["location"] == "/app/first-run#confirm" and look(world)["state"]["page"] == "confirm"
    assert go(KEY_LIKE).headers["location"] == "/app/first-run#paste-unusable"   # a later bad one clears nothing
    assert look(world)["state"]["returned"] == {"account": MINE, "region": "us-east-1", "stack": "tidewater"}
    assert look(world)["state"]["pasted"] is False   # the link's way back, though the paste box was open
    act(world, "test", account=MINE)
    act(world, "finish")
    assert go(OTHER).headers["location"] == "/app/first-run"   # done: nothing changes
    assert look(world)["state"]["returned"]["account"] == "444455556666" and len(tool.saved) == 1


def test_before_the_owner_exists_the_return_address_goes_to_setup(world):
    wire(world)
    world.owner.now = "code"
    r = aws_back(world, VALUE, follow_redirects=False)
    assert r.status_code == 307 and r.headers["location"] == "/signin/setup"
    assert not (world.data / S.FILE).exists()


def test_a_console_with_no_tool_step_sends_the_return_address_to_the_setup_pages(world):
    world.install("buckets", [step("first-bucket")])
    world.sign_in()
    r = aws_back(world, VALUE, follow_redirects=False)
    assert r.headers["location"] == "/app/first-run"


# ------------------------------------------------------------------ a different account, and a test that says no


def test_use_a_different_account_clears_the_value_and_keeps_the_other_answers(world):
    wire(world)
    to_aws(world, "none", region="eu-west-2")
    act(world, "link")
    act(world, "returned", value=VALUE, account=MINE)
    act(world, "test", account=MINE)
    state = act(world, "other")["state"]
    assert state["page"] == "details" and state["other"] is True and state["returned"] is None and state["checks"] is None
    assert (state["path"], state["region"]) == ("none", "us-east-1")
    act(world, "details", region="eu-west-2")
    act(world, "returned", value=OTHER, account=ONE)
    state = act(world, "test", account=ONE)["state"]
    assert state["returned"] == {"account": "111122223333", "region": "eu-west-1", "stack": "tidewater"} and state["region"] == "eu-west-1"


def test_another_choice_or_other_details_drop_what_aws_made_for_the_first_and_its_region_stays(world):
    wire(world)
    to_aws(world)
    act(world, "link")
    act(world, "returned", value=VALUE, account=MINE)
    act(world, "go", page="details")
    state = act(world, "details", region="us-east-1")["state"]   # Next with nothing changed keeps it
    assert state["returned"] and state["upload"]
    # AWS made the stack in that region, so another one is refused and nothing is lost.
    assert act(world, "details", region="eu-west-1")["field_errors"] == {"region": S.FILE_USED}
    state = look(world)["state"]
    assert state["returned"] and state["region"] == "us-east-1"
    act(world, "go", page="which")
    assert act(world, "choose", path="have")["state"]["returned"]
    state = act(world, "choose", path="none")["state"]
    assert state["returned"] is None and state["page"] == "signup"


def test_a_computer_aws_does_not_accept_is_shown_with_awss_exact_answer_and_can_be_tested_again(world):
    tool = wire(world, C.StandIn(refuse=True))
    to_aws(world)
    act(world, "returned", value=VALUE, account=MINE)
    state = act(world, "test", account=MINE)["state"]
    assert state["page"] == "done" and [c["ok"] for c in state["checks"]] == [False, False, False]
    assert state["aws_answer"] == C.StandIn.EXACT
    assert act(world, "finish", 409)["error"] == S.NOT_TESTED and tool.saved == []
    tool.refuse = False
    state = act(world, "test")["state"]   # Test again
    assert all(c["ok"] for c in state["checks"]) and "aws_answer" not in state and len(tool.tested) == 2


@pytest.mark.parametrize("oks, title, sentence", [
    ([True, True, False], "It could open a file", "The role allows more than Tidewater’s does. Delete the stack named tidewater in AWS and connect again."),
    ([True, False, False], "It couldn’t see your buckets", "AWS refused the list. The role may have been changed since it was made."),
    ([False, False, False], "This computer couldn’t sign in", "AWS could not be reached. Check this computer’s network and clock."),
])
def test_a_failed_test_gives_the_pages_the_tools_own_heading_and_sentence_and_setup_stops(world, oks, title, sentence):
    no = oks.index(False)
    tool = served(world, test={"checks": [{"ok": ok, "title": title if n == no else f"Heading {n}",
                                           "sentence": sentence if n == no else f"Sentence {n}."} for n, ok in enumerate(oks)]})
    to_aws(world)
    act(world, "returned", value=VALUE, account=MINE)
    state = act(world, "test", account=MINE)["state"]
    assert state["page"] == "done" and [c["ok"] for c in state["checks"]] == oks
    assert state["checks"][no] == {"ok": False, "words": sentence, "title": title}
    assert all("title" not in c for c in state["checks"] if c["ok"])   # a yes is said in the page's own words
    assert look(world)["state"]["checks"] == state["checks"]   # kept: the page opened again says the same
    assert act(world, "finish", 409)["error"] == S.NOT_TESTED
    assert not any(p.endswith("/save") for _, p, *_ in tool.got)


def test_what_the_tool_cannot_do_is_said_plainly_and_changes_nothing(world):
    tool = wire(world)
    to_aws(world)
    act(world, "returned", value=VALUE, account=MINE)

    def fails(*a: Any) -> Any:
        raise C.ConnectError("The S3 tool could not do that.")

    tool.test = tool.certificate = fails   # type: ignore[method-assign]
    assert act(world, "test", 502, account=MINE)["error"] == "The S3 tool could not do that."
    assert act(world, "link", 502)["error"] == "The S3 tool could not do that."
    state = look(world)["state"]
    assert state["page"] == "confirm" and state["checks"] is None and state["returned"]
    del tool.test
    act(world, "test")   # the account matched and is not asked for again
    tool.save = fails   # type: ignore[method-assign]
    assert act(world, "finish", 502)["error"] == "The S3 tool could not do that."
    assert look(world)["step"]["state"] == "pending"
    tool.parse = fails   # type: ignore[method-assign]
    assert act(world, "test", 409)["error"] == "The S3 tool could not do that."


def test_without_the_tools_part_the_pages_before_aws_work_and_the_rest_says_so(world):
    wire(world)
    world.app.state.tool_steps.connect.connect = None
    assert to_aws(world)["state"]["page"] == "aws"
    assert act(world, "link", 503)["error"] == S.NOT_AVAILABLE
    assert act(world, "returned", 503, value=VALUE)["error"] == S.NOT_AVAILABLE
    r = aws_back(world, VALUE, follow_redirects=False)
    assert r.headers["location"] == "/app/first-run#paste-unusable"


# ------------------------------------------------------------------ saved progress


def test_progress_is_saved_owner_only_and_a_restarted_console_carries_on(world):
    wire(world)
    to_aws(world)
    act(world, "link")
    act(world, "returned", value=VALUE, account=MINE)
    path = world.data / S.FILE
    assert oct(path.stat().st_mode & 0o777) == "0o600" and [p.name for p in world.data.glob(".aws-connect*")] == []
    kept = saved(world)
    assert kept["page"] == "confirm" and kept["returned"] == VALUE
    again = S.ConnectStep(world.data, C.StandIn())   # what a console that starts again reads
    assert {**S.shown(again.state("buckets/aws-connect")), "account_checked": True} == look(world)["state"]
    act(world, "test", account=MINE)
    act(world, "finish")
    assert saved(world)["upload"] == ""   # not needed once it is connected


def test_a_skipped_step_that_is_run_again_is_pending_again(world):
    wire(world, steps=[step("aws-connect", skippable=True), step("first-bucket")])
    assert world.client.post(URL + "/skip").json()["step"]["state"] == "skipped"
    assert act(world, "go", page="which")["step"]["state"] == "pending"
    to_aws(world)
    world.client.post(URL + "/skip")
    aws_back(world, VALUE, follow_redirects=False)
    assert look(world)["step"]["state"] == "pending"


def test_a_removed_tools_state_is_dropped(world):
    wire(world)
    to_aws(world)
    world.remove("buckets")
    world.client.get("/api/v1/setup/steps")
    assert json.loads((world.data / S.FILE).read_text())["steps"] == {}


@pytest.mark.parametrize("doc", [b"not json", b"[]", b'{"version": 2, "steps": {}}', b'{"version": 1, "steps": []}',
                                 b"x" * 1_000_001])
def test_a_saved_file_that_cannot_be_read_starts_the_step_again(tmp_path, doc):
    (tmp_path / S.FILE).write_bytes(doc)
    assert S.ConnectStep(tmp_path).state("buckets/aws-connect") == S.START_STATE


def test_a_saved_state_changed_by_hand_never_opens_a_later_page():
    assert S.clean({"page": "done", "path": "have"})["page"] == "which"
    assert S.clean({"page": "paste", "path": "none", "chosen": True})["page"] == "details"
    assert S.clean({"page": "signup", "path": "have", "chosen": True})["page"] == "which"
    assert S.clean({"page": "confirm", "chosen": True, "detailed": True})["page"] == "aws"
    assert S.clean({"page": "nowhere"}) == S.START_STATE and S.clean({"path": "mine"}) == S.START_STATE
    assert S.clean({"region": 7, "other": "yes", "checks": [{"ok": "yes", "words": "w"}]}) == S.START_STATE
    kept = S.clean({"page": "done", "chosen": True, "detailed": True, "returned": VALUE, "account": "444455556666",
                    "matched": True, "checks": [{"ok": True, "words": "w"}]})
    assert kept["page"] == "done" and kept["checks"] == [{"ok": True, "words": "w", "aws": "", "title": ""}]
    # Nothing is tested before the account matched: results without a match are not kept, and a match needs a value.
    early = S.clean({"page": "done", "chosen": True, "detailed": True, "returned": VALUE, "account": "444455556666",
                     "checks": [{"ok": True, "words": "w"}]})
    assert early["page"] == "confirm" and early["checks"] is None
    none = S.clean({"page": "aws", "chosen": True, "detailed": True, "matched": True, "pasted": True})
    assert (none["matched"], none["pasted"]) == (False, False)
    key = S.clean({"page": "done", "chosen": True, "detailed": True, "returned": KEY_LIKE, "checks": []})
    assert key["returned"] == "" and key["page"] == "aws"


def test_a_state_folder_that_cannot_be_written_is_said_plainly(world, tmp_path, caplog):
    wire(world)
    blocked = tmp_path / "a-file"
    blocked.write_text("")
    world.app.state.tool_steps.connect.saved.path = blocked / S.FILE
    assert act(world, "go", 500, page="which")["error"] == "Tidewater could not save this on the computer it runs on. Try again."
    assert "could not save where setup stands in " in caplog.text and str(blocked) in caplog.text
    with pytest.raises(ProgressError):
        S.Saved(blocked).write({})
    world.app.state.tool_steps.connect.saved.path = world.data / S.FILE
    to_aws(world)

    def fails(steps: Any) -> None:
        raise ProgressError("Tidewater could not save this on the computer it runs on. Try again.")

    world.app.state.tool_steps.connect.saved.write = fails
    r = aws_back(world, VALUE, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/app/first-run#paste-unusable"   # not kept: the paste box is the way
    assert look(world)["state"]["returned"] is None


def test_a_write_that_fails_part_way_leaves_no_file_behind(tmp_path, monkeypatch):
    def fails(*a: Any) -> None:
        raise OSError("made up")

    monkeypatch.setattr(os, "replace", fails)
    with pytest.raises(ProgressError):
        S.Saved(tmp_path).write({})
    assert list(tmp_path.iterdir()) == []


# ------------------------------------------------------------------ the tool's part: the adapter and the stand-in


def served(w, **answers: Any):
    """The tool's own six routes (the contract's last section), answered by the made-up tool; the console asks them
    through its caller, as it is switched on in app.py."""
    tool = w.install("buckets", [step("aws-connect"), step("first-bucket")])
    tool.answers.update({
        "certificate": [{"certificate": C.StandIn.CERTIFICATE}],
        "link": [{"link": "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/review?stackName=tidewater",
                  "upload": C.upload_page("us-east-1"), "parameters": {"BucketRegion": "us-east-1"}}],
        "file": [{"name": "tidewater-s3-setup.yaml", "text": "Description: made up, with the answers\n"}],
        "parse": [{"account": "444455556666", "region": "us-east-1"}],
        "test": [{"checks": [{"ok": True, "title": "Signed in", "sentence": "Without your password, and without you.", "exact": ""},
                             {"ok": True, "title": "Sees buckets", "sentence": "There are none yet.", "exact": ""},
                             {"ok": None, "title": "Refused a file", "sentence": "Not tried yet: there is no bucket to try it in."}]}],
        "save": [{"saved": True}], **{k: [v] for k, v in answers.items()}})
    w.sign_in()
    return tool


def test_the_console_asks_the_tools_own_service_for_the_owner_and_connects(world, caplog):
    caplog.set_level(logging.DEBUG)
    assert isinstance(world.app.state.tool_steps.connect.connect, C.OverCaller)   # switched on in app.py
    tool = served(world)
    to_aws(world)
    assert act(world, "link")["open"] == C.upload_page("us-east-1")   # the tool's filled-in address is left alone
    state = act(world, "returned", value=VALUE, account=MINE)["state"]
    assert state["returned"] == {"account": MINE, "region": "us-east-1", "stack": "tidewater"} and state["page"] == "confirm"
    state = act(world, "test", account=MINE)["state"]
    # The third test could not be tried: it is not shown as passed, and it is not in the way.
    assert [c["ok"] for c in state["checks"]] == [True, True, None] and state["page"] == "done"
    assert state["checks"][2]["words"] == "Not tried yet: there is no bucket to try it in."
    assert act(world, "finish")["step"]["state"] == "done"
    asked = [(m, p, b) for m, p, b, _ in tool.got]
    page = [("POST", "/v1/setup/connect/certificate", {}),
            ("POST", "/v1/setup/connect/link", {"region": "us-east-1", "address": "https://console.test",
                                                "certificate": C.StandIn.CERTIFICATE, "return_key": saved(world)["return_key"]})]
    assert asked == [
        *page,   # when the AWS page opens
        *page,   # its button: asked again, for the address the console has now
        ("POST", "/v1/setup/connect/parse", {"value": VALUE}),
        ("POST", "/v1/setup/connect/parse", {"value": VALUE}), ("POST", "/v1/setup/connect/test", {"value": VALUE}),
        ("POST", "/v1/setup/connect/parse", {"value": VALUE}), ("POST", "/v1/setup/connect/save", {"value": VALUE})]
    assert all("X-Tidewater-Person" in h for *_, h in tool.got)   # each one signed for the owner whose request it is
    assert VALUE not in caplog.text and A1 not in caplog.text


def test_the_return_address_asks_the_tool_to_read_the_value_for_the_signed_in_owner(world):
    tool = served(world)
    to_aws(world)
    tool.got.clear()   # the ways, asked when the AWS page opened
    r = aws_back(world, VALUE, follow_redirects=False)
    assert r.headers["location"] == "/app/first-run#confirm"
    assert [(p, b) for _, p, b, _ in tool.got] == [("/v1/setup/connect/parse", {"value": VALUE})]
    assert look(world)["state"]["checks"] is None   # read, never tested or saved by itself


def test_the_tools_refusal_is_said_in_its_own_sentence_and_a_tool_that_is_down_by_its_name(world):
    tool = served(world, parse=(422, {"error": "That value was made for another computer."}))
    to_aws(world)
    r = act(world, "returned", value=VALUE, account=MINE)
    assert r["field_errors"] == {"value": "That value was made for another computer."} and r["state"]["returned"] is None
    tool.answers["parse"] = [(422, {})]   # a refusal with no sentence: the console's words for it, with the tool's name
    assert act(world, "returned", value=VALUE, account=MINE)["field_errors"] == {"value": "Buckets: it could not use what was sent"}
    tool.answers["parse"] = [{"account": "444455556666", "region": "us-east-1"}]
    act(world, "returned", value=VALUE, account=MINE)
    tool.answers["test"] = [(500, {"error": "Traceback"})]
    assert act(world, "test", 502, account=MINE)["error"] == "Buckets: something went wrong on its side; try again in a minute"
    world.transport.tools.pop("buckets")
    assert act(world, "test", 409)["error"] == "Buckets: it did not answer"   # the value cannot be read again just now
    assert look(world)["state"]["checks"] is None and look(world)["step"]["state"] == "pending"


def test_a_tools_refusal_is_read_from_message_first_then_from_error():
    from tidewater_console.plugins.client import Caller, PluginError

    for doc, words in (({"message": "Its message.", "error": "Its error."}, "Its message."), ({"error": " Its error. "}, "Its error."),
                       ({"error": 7}, "it could not use what was sent")):
        with pytest.raises(PluginError) as e:
            Caller(lambda *a, doc=doc: (422, json.dumps(doc).encode())).call({"id": "buckets", "base_url": "https://buckets:21101"},
                                                                         "POST", "/v1/setup/connect/parse", None, {})
        assert (e.value.status, e.value.plain) == (422, words)


@pytest.mark.parametrize("call, answer", [
    ("certificate", {"certificate": ""}), ("certificate", ["not an object"]), ("upload_address", {"upload": 7}),
    ("upload_address", {"upload": "https://us-east-1.console.aws.amazon.com.example.test/cloudformation/home"}),
    ("upload_address", {"upload": C.upload_page("eu-west-1")}), ("upload_address", {"upload": C.upload_page("us-east-1") + "&x=<y>"}),
    ("setup_file", {"name": "tidewater-s3-setup.yaml"}), ("setup_file", {"text": ""}), ("setup_file", {"text": "x" * (C.MAX_FILE + 1)}),
    ("parse", {"account": "444455556666", "region": "us-east-1", "stack": "9 lives"}),
    ("parse", {"account": "4444", "region": "us-east-1"}), ("parse", {"account": "444455556666", "region": "nowhere"}),
    ("test", {"checks": [{"ok": True, "sentence": "one"}]}), ("test", {"checks": [{"ok": "yes", "sentence": "s"}] * 3}),
    ("save", {"saved": "yes"})])
def test_an_answer_of_the_tool_that_is_not_the_contracts_is_not_used(call, answer):
    class Caller:
        def call(self, *a: Any, **k: Any) -> Any:
            return answer

    ask = C.OverCaller(Caller()).asked_by({"id": "buckets"}, {"id": "owner"}, "Amazon S3")
    args = {"certificate": (), "upload_address": ("us-east-1", "https://console.test", "cert", "k" * 32),
            "setup_file": ("us-east-1", "https://console.test", "k" * 32),
            "parse": (VALUE,), "test": (C.Asked("444455556666", "us-east-1", VALUE),), "save": (C.Asked("444455556666", "us-east-1", VALUE),)}
    with pytest.raises(C.ConnectError) as e:
        getattr(ask, call)(*args[call])
    assert e.value.plain == "Amazon S3: " + C.UNREADABLE and VALUE not in repr(C.Asked("444455556666", "us-east-1", VALUE))


@pytest.mark.parametrize("asked, said, fine", [("look", "look", True), ("look", "full", False), ("look", None, False),
                                              ("full", None, True), ("", None, True)])
def test_a_setup_file_for_more_than_was_chosen_is_never_handed_out(asked, said, fine):
    """An older tool that doesn't know the levels answers with its widest file, and says no level."""
    sent: list[Any] = []

    class Caller:
        def call(self, reg: Any, method: str, path: str, person: Any, body: Any, **k: Any) -> Any:
            sent.append(body)
            return {"name": "x", "text": "the file", **({"level": said} if said else {})}

    ask = C.OverCaller(Caller()).asked_by({"id": "buckets"}, {"id": "owner"}, "Amazon S3")
    get = lambda: ask.setup_file("us-east-1", "https://console.test", "k" * 32, level=asked)  # noqa: E731
    if fine:
        assert get() == "the file"
    else:
        with pytest.raises(C.ConnectError) as e:
            get()
        assert e.value.plain == C.OTHER_LEVEL.format(name="Amazon S3")
    assert sent[0].get("level", "") == asked


def test_the_level_chosen_goes_into_the_setup_file_and_another_one_makes_the_old_file_useless(world):
    wire(world)
    assert "level" not in to_aws(world)["state"]
    state = act(world, "details", region="us-east-1", level="look")["state"]
    assert state["level"] == "look" and "# Level look." in world.client.get(FILE_URL).text
    key = saved(world)["return_key"]
    act(world, "details", region="us-east-1")       # not said again: it stays
    assert saved(world)["level"] == "look" and saved(world)["return_key"] == key
    act(world, "details", region="us-east-1", level="full")
    assert "# Level full." in world.client.get(FILE_URL).text and saved(world)["return_key"] != key


def test_nothing_is_asked_of_the_tool_for_nobody():
    class Caller:
        def call(self, *a: Any, **k: Any) -> Any:
            raise AssertionError("asked")

    with pytest.raises(C.ConnectError) as e:
        C.OverCaller(Caller()).certificate()
    assert e.value.plain == C.NOBODY
    assert C.OverCaller(Caller()).asked_by({"id": "buckets"}, {"id": "owner"}, "").name == "The tool"


def test_a_test_that_said_no_or_no_sign_in_is_in_the_way_of_connecting(world):
    tool = wire(world)
    to_aws(world)
    act(world, "returned", value=VALUE, account=MINE)
    for checks in ([C.Check(None, "Not tried."), C.Check(True, "x"), C.Check(True, "x")],
                   [C.Check(True, "x"), C.Check(True, "x"), C.Check(False, "It opened a file.")]):
        tool.test = lambda connection, checks=checks: checks   # type: ignore[method-assign]
        act(world, "test")
        assert act(world, "finish", 409)["error"] == S.NOT_TESTED
    assert tool.saved == []


def test_a_sample_console_answers_with_made_up_values(monkeypatch, tmp_path):
    from tidewater_console.app import create_app
    from tidewater_console.settings import load

    # Read from the environment, not from load(): without it the made-up tools go into the real folder of whoever runs the tests.
    monkeypatch.setenv("TIDEWATER_CONSOLE_PLUGINS_DIR", str(tmp_path))
    app = create_app(load({"TIDEWATER_CONSOLE_MODE": "sample"}))
    assert isinstance(app.state.tool_steps.connect.connect, C.StandIn)


def test_the_stand_in_reads_only_the_contracts_value():
    tool = C.StandIn()
    assert tool.parse(VALUE) == C.Connection("444455556666", "us-east-1", A1, A2)
    for wrong in ("", "tidewater-connect:2:444455556666:us-east-1:" + A1 + ":" + A2, VALUE.upper(), VALUE[:-1]):
        with pytest.raises(C.ConnectError) as e:
            tool.parse(wrong)
        assert e.value.plain == C.NOT_THE_VALUE


# ------------------------------------------------------------------ the setup file, and AWS's page for it

V2 = f"tidewater-connect:2:444455556666:us-east-1:{A1}:{A2}:files-for-tidewater"
FILE_URL = URL + "/file"


def test_aws_opens_at_the_page_for_the_upload_and_other_details_ask_the_tool_again(world):
    wire(world)
    upload = "https://eu-west-1.console.aws.amazon.com/cloudformation/home?region=eu-west-1#/stacks/create/template?stackName=tidewater-s3"
    assert to_aws(world, region="eu-west-1")["state"]["upload"] == upload
    doc = act(world, "link")
    assert doc["open"] == upload and doc["state"]["page"] == "aws"
    assert act(world, "go", page="confirm")["state"]["page"] == "confirm"   # been to AWS: the page that waits can open
    assert act(world, "details", region="eu-west-2")["state"]["upload"] == C.upload_page("eu-west-2")
    assert world.client.post(URL, json={"action": "way", "input": {"way": "link"}}).status_code == 422   # an earlier version's choice


def test_a_tool_that_cannot_say_awss_page_is_asked_again_at_the_next_look(world):
    tool = wire(world)
    right = tool.certificate

    def fails(*a: Any) -> Any:
        raise C.ConnectError("The S3 tool could not do that.")

    tool.certificate = fails   # type: ignore[method-assign]
    state = to_aws(world)["state"]
    assert state["page"] == "aws" and state["upload"] == ""
    assert look(world)["state"]["upload"] == ""
    tool.certificate = right   # type: ignore[method-assign]
    assert look(world)["state"]["upload"]
    assert saved(world)["offered"] is True


def test_the_setup_file_is_a_download_for_the_owner_with_the_answers_in_it(world, caplog):
    tool = wire(world)
    assert world.client.get(FILE_URL).status_code == 409   # the details are not answered yet
    to_aws(world, region="eu-west-2")
    before = saved(world)
    with caplog.at_level(logging.DEBUG):
        r = world.client.get(FILE_URL)
    assert r.status_code == 200 and r.headers["content-disposition"] == 'attachment; filename="tidewater-s3-setup.yaml"'
    assert r.headers["content-type"].startswith("application/yaml") and r.headers["cache-control"] == "no-store"
    assert '  BucketRegion:\n    Type: String\n    Default: "eu-west-2"' in r.text
    assert 'Default: "https://console.test"' in r.text
    assert "BEGIN CERTIFICATE" in r.text and "PRIVATE" not in r.text
    assert saved(world) == before   # reading it changes nothing
    assert "CERTIFICATE" not in caplog.text

    def fails(*a: Any) -> Any:
        raise C.ConnectError("The S3 tool could not do that.")

    tool.setup_file = fails   # type: ignore[method-assign]
    r = world.client.get(FILE_URL)
    assert r.status_code == 502 and r.json()["error"] == "The S3 tool could not do that."


def test_the_setup_file_is_for_nobody_else_and_not_for_a_step_that_is_done(world):
    wire(world)
    to_aws(world)
    world.client.cookies.clear()
    assert world.client.get(FILE_URL).status_code == 401
    world.sign_in("someone")
    assert world.client.get(FILE_URL).status_code == 403
    world.sign_in()
    assert world.client.get("/api/v1/setup/steps/nothing/aws-connect/file").status_code == 404
    assert world.client.post(FILE_URL, json={}).status_code in (404, 405)
    act(world, "returned", value=VALUE, account=MINE)
    act(world, "test", account=MINE)
    act(world, "finish")
    r = world.client.get(FILE_URL)
    assert r.status_code == 409 and r.json()["error"] == "This step is already done."
    world.app.state.tool_steps.connect.connect = None
    world.app.state.tool_steps.progress.set("buckets", "aws-connect", "pending")
    assert world.client.get(FILE_URL).status_code == 503


def test_the_stack_is_named_as_awss_value_names_it(world):
    wire(world)
    to_aws(world)
    assert act(world, "returned", value=V2, account=MINE)["state"]["returned"] == {"account": MINE, "region": "us-east-1", "stack": "files-for-tidewater"}
    assert act(world, "test", account=MINE)["state"]["returned"] == {
        "account": "444455556666", "region": "us-east-1", "stack": "files-for-tidewater"}
    assert act(world, "other")["state"]["returned"] is None
    assert act(world, "returned", value=VALUE, account=MINE)["state"]["returned"]["stack"] == "tidewater"   # version 1: the stack named tidewater
    for wrong in (V2 + ":more", V2.rsplit(":", 1)[0] + ":9lives", V2.rsplit(":", 1)[0] + ":", V2.replace(":2:", ":3:")):
        assert act(world, "returned", value=wrong)["field_errors"] == {"value": C.NOT_THE_VALUE}
    assert C.stack_in(V2) == "files-for-tidewater" and C.stack_in(VALUE) == "tidewater" and C.stack_in(V2 + ":x") == "tidewater"


def test_the_tools_own_service_is_asked_for_the_page_the_file_and_the_stacks_name(world):
    tool = served(world, parse={"account": "444455556666", "region": "us-east-1", "stack": "by-the-tool"})
    state = to_aws(world)["state"]
    assert state["upload"] == C.upload_page("us-east-1")
    tool.got.clear()
    r = world.client.get(FILE_URL)
    assert r.status_code == 200 and r.text == "Description: made up, with the answers\n"
    assert [(p, b) for _, p, b, _ in tool.got] == [("/v1/setup/connect/file", {"region": "us-east-1", "address": "https://console.test",
                                                                   "return_key": saved(world)["return_key"]})]
    assert act(world, "returned", value=V2, account=MINE)["state"]["returned"]["stack"] == "by-the-tool"
    # A tool that reads the value without saying the stack's name: the name the value carries.
    tool.answers["parse"] = [{"account": "444455556666", "region": "us-east-1"}]
    assert act(world, "returned", value=V2, account=MINE)["state"]["returned"]["stack"] == "files-for-tidewater"
    tool.answers["file"] = [(409, {"error": "This computer has no certificate yet."})]
    r = world.client.get(FILE_URL)
    assert r.status_code == 502 and r.json()["error"] == "This computer has no certificate yet."


def test_a_saved_state_with_a_stack_that_cannot_be_is_made_whole_and_an_earlier_versions_parts_are_left_out():
    s = S.clean({**S.START_STATE, "way": "link", "stack": "9 lives", "can_link": True, "link": "https://example.test/"})
    assert s["stack"] == "tidewater" and s.keys() == S.START_STATE.keys()


# ------------------------------------------------------------------ the return key (security review, build 9)

def test_the_link_back_is_kept_only_with_the_steps_return_key(world, caplog):
    """Any web page can send the owner's browser to /setup/aws: a value naming someone else's account must not be kept
    unless the link carries the key written into this step's own stack."""
    caplog.set_level(logging.DEBUG)
    wire(world)
    to_aws(world)
    act(world, "link")
    key = saved(world)["return_key"]
    assert S.RETURN_KEY.fullmatch(key)
    assert key in world.client.get(URL + "/file").text             # the setup file carries it
    for wrong in ("", "x" * 32, key[:-1] + ("A" if key[-1] != "A" else "B")):
        r = aws_back(world, OTHER, key=wrong, follow_redirects=False)
        assert r.headers["location"] == ("/app/first-run#paste-old" if wrong else "/app/first-run#paste-unusable") and look(world)["state"]["returned"] is None
    r = world.client.get("/setup/aws", params={"from": OTHER}, follow_redirects=False)   # no key at all
    assert r.headers["location"] == "/app/first-run#paste-unusable" and look(world)["state"]["returned"] is None
    r = aws_back(world, VALUE, follow_redirects=False)
    assert r.headers["location"] == "/app/first-run#confirm" and look(world)["state"]["returned"] == {"account": MINE, "region": "us-east-1", "stack": "tidewater"}
    # Never logged, and never in what the pages get.
    state = look(world)["state"]
    console_log = "\n".join(r.getMessage() for r in caplog.records if r.name.startswith(("tidewater", "uvicorn")))
    assert key not in console_log and key not in json.dumps(state)


def test_a_different_account_or_new_details_make_a_new_return_key(world):
    wire(world)
    to_aws(world)
    act(world, "link")
    first = saved(world)["return_key"]
    aws_back(world, VALUE, follow_redirects=False)
    act(world, "other")
    assert saved(world)["return_key"] != first
    act(world, "details", region="us-east-1")
    act(world, "link")
    second = saved(world)["return_key"]
    assert second and second != first
    r = aws_back(world, OTHER, key=first, follow_redirects=False)   # the first stack's link no longer leads here
    assert r.headers["location"] == "/app/first-run#paste-old" and look(world)["state"]["returned"] is None
    act(world, "go", page="details")
    act(world, "details", region="eu-west-2")
    act(world, "link")
    assert saved(world)["return_key"] not in ("", second)
    act(world, "details", region="eu-west-2")                       # the same details again keep the key
    kept = saved(world)["return_key"]
    act(world, "link")
    assert saved(world)["return_key"] == kept


def test_the_paste_box_needs_no_key(world):
    """Typing the value in is the owner's own act; the account's number goes with it."""
    wire(world)
    to_aws(world)
    act(world, "go", page="paste")
    state = act(world, "returned", value=VALUE, account=MINE)["state"]
    assert state["returned"] == {"account": MINE, "region": "us-east-1", "stack": "tidewater"} and state["page"] == "confirm" and state["pasted"] is True


# ------------------------------------------------------------------ the account ("Check the account")
# With a number entered in the first setup: test_setup_account_check.py.


def test_from_awss_link_the_account_is_shown_and_only_the_yes_to_it_is_a_match(world, caplog):
    caplog.set_level(logging.DEBUG)
    tool = wire(world)
    to_aws(world)
    aws_back(world, VALUE)
    doc = look(world)
    assert doc["state"]["returned"]["account"] == MINE and doc["state"]["page"] == "confirm" and "account_checked" not in doc["state"]
    for odd in (None, "", "6666", ONE, MINE + " ", "４４４４５５５５６６６６", 444455556666, [MINE]):
        assert act(world, "test", 409, account=odd)["error"] == S.NOT_SEEN
    assert act(world, "test", 409, digits="6666")["error"] == S.NOT_SEEN   # a page from before
    assert tool.tested == [] and saved(world)["matched"] is False
    assert act(world, "finish", 409)["error"] == S.NOT_TESTED
    assert act(world, "test", account=MINE)["state"]["page"] == "done" and len(tool.tested) == 1
    assert act(world, "test")["state"]["page"] == "done" and len(tool.tested) == 2   # Test again asks nothing
    aws_back(world, OTHER)   # another value: nothing of the first one's match is left
    assert look(world)["state"]["checks"] is None
    act(world, "test", 409, account=MINE)
    assert len(tool.tested) == 2
    ours = "\n".join(r.getMessage() for r in caplog.records if r.name.startswith(("tidewater", "uvicorn")))
    assert MINE not in ours and ONE not in ours and VALUE not in ours


def test_a_pasted_value_needs_all_twelve_digits_beside_it(world):
    tool = wire(world)
    to_aws(world)
    act(world, "go", page="paste")
    for typed in (None, "", "6666", MINE[:-1], MINE + "6", "４４４４５５５５６６６６", 444455556666):
        doc = act(world, "returned", value=VALUE, account=typed)
        assert doc["field_errors"] == {"account": S.TWELVE} and doc["state"]["page"] == "paste" and doc["state"]["returned"] is None
        assert MINE not in json.dumps(doc) and "other_account" not in doc
    doc = act(world, "returned", value=VALUE, account="4444 5555-6666")
    assert doc["state"]["account_checked"] is True and doc["state"]["page"] == "confirm" and tool.tested == []
    assert act(world, "test")["state"]["page"] == "done" and len(tool.tested) == 1


def test_a_pasted_value_that_does_not_match_never_shows_its_account(world, caplog):
    caplog.set_level(logging.DEBUG)
    tool = wire(world)
    to_aws(world)
    act(world, "go", page="paste")
    doc = act(world, "returned", value=OTHER, account=MINE)
    assert doc["other_account"] == {"entered": MINE}
    assert doc["left_stack"]["stack"] == "tidewater" and doc["left_stack"]["region"] == "eu-west-1" and "account" not in doc["left_stack"]
    assert doc["state"]["returned"] is None and doc["state"]["page"] == "aws" and tool.tested == []
    use = world.client.post("/api/v1/setup/tools/buckets/use-account", json={"account": ONE})   # no "Use ... instead"
    assert use.status_code == 409
    answers = [doc, look(world), use.json(), act(world, "test", 409), act(world, "go", page="paste"), act(world, "other"), look(world)]
    assert ONE not in json.dumps(answers) and ONE not in (world.data / S.FILE).read_text()
    assert not any(ONE in r.getMessage() for r in caplog.records if r.name.startswith(("tidewater", "uvicorn")))


def test_no_use_another_account_makes_the_old_file_and_link_useless_and_goes_to_the_region(world):
    tool = wire(world)
    to_aws(world)
    old = world.client.get(URL + "/file").text
    key = saved(world)["return_key"]
    aws_back(world, OTHER)
    doc = act(world, "other")
    assert doc["state"]["page"] == "details" and doc["state"]["returned"] is None and doc["other_account"] == {"connected": ONE}
    assert doc["left_stack"] == {"account": ONE, "region": "eu-west-1", "stack": "tidewater",
                                 "link": "https://eu-west-1.console.aws.amazon.com/cloudformation/home?region=eu-west-1#/stacks?filteringText=tidewater"}
    assert aws_back(world, OTHER, key, follow_redirects=False).headers["location"].endswith("#paste-old")
    doc = act(world, "go", page="details")
    assert "other_account" not in doc and doc["left_stack"]["account"] == ONE   # read; the stack is still to be removed
    act(world, "details", region="us-east-1")
    new = world.client.get(URL + "/file").text
    assert key in old and key not in new and saved(world)["return_key"] in new
    aws_back(world, VALUE)
    act(world, "test", account=MINE)
    doc = act(world, "finish")
    assert doc["step"]["state"] == "done" and doc["left_stack"]["account"] == ONE and len(tool.saved) == 1   # on the last page too
    world.app.state.tool_steps.disconnected("buckets")
    assert "left_stack" not in look(world)
