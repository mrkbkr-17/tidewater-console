"""A level that asks for a few answers in step 2, such as folders (tool_steps/level_asks.py; docs/console-plugins.md, "A level that asks for answers").

Offline, with the made-up tool of test_tool_page.py.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from test_tool_page import ONE, PAGE, URL, back, ec2, look, on, press  # noqa: F401
from test_tool_steps import world  # noqa: F401
from tidewater_console.tool_steps import level_asks as A
from tidewater_console.tool_steps import tool_page as T

FOLDERS = {"key": "folders", "kind": "list", "label": "Folders it may read", "line": "One on each line.", "placeholder": "s3://bucket/folder/",
           "required": True, "max": 3}
KEEP = {"key": "keep", "kind": "toggle", "label": "Keep a copy", "line": "AWS charges for the space."}
GOOD = {"folders": ["s3://made-up/sales/"], "keep": True}
ACCESS_KEY = "AKIA" + "EXAMPLE" * 2 + "12"   # made up


def asking(tool, *asks: dict[str, Any]) -> None:
    """The level "basic" asks; "look" does not."""
    tool.page["levels"][1]["asks"] = list(asks or (FOLDERS, KEEP))


def to_step_2(w) -> None:
    press(w, "start")
    press(w, "read")


def to_step_5(w, answers: dict[str, Any]) -> None:
    to_step_2(w)
    press(w, "level", level="basic", answers=answers)
    press(w, "account", path="have")
    press(w, "region", region="eu-west-1")


def file(w, status: int = 200) -> dict[str, Any]:
    r = w.client.get(URL + "/file")
    assert r.status_code == status, r.text
    return r.json()


def test_the_answers_go_with_the_file_and_stay_with_the_place(ec2):  # noqa: F811
    w, tool = ec2
    asking(tool)
    to_step_5(w, {"folders": [" s3://made-up/sales/ ", "", "s3://made-up/sales/"], "keep": True, "other": "x"})
    assert look(w)["state"]["answers"] == GOOD                     # tidied, each once, and nothing that was not asked
    file(w)
    assert tool.got[-1][1]["answers"] == GOOD
    press(w, "leave")                                              # "Finish later"
    press(w, "start")
    assert press(w, "go", step=2)["state"]["answers"] == GOOD


def test_a_level_that_asks_nothing_sends_no_answers(ec2):  # noqa: F811
    w, tool = ec2
    asking(tool)
    to_step_2(w)
    press(w, "level", level="look", answers=GOOD)
    press(w, "account", path="have")
    press(w, "region", region="eu-west-1")
    file(w)
    assert "answers" not in tool.got[-1][1] and "answers" not in look(w)["state"]


@pytest.mark.parametrize(("answers", "wrong"), [
    ({}, {"folders": A.NEEDED}), ({"folders": [" "]}, {"folders": A.NEEDED}), ({"folders": "s3://made-up/"}, {"folders": A.NOT_USABLE}),
    ({"folders": list("abcd")}, {"folders": "At most 3 fit here."}), ({"folders": ["x" * 1001]}, {"folders": A.TOO_LONG}),
    ({"folders": ["a" + chr(7) + "b"]}, {"folders": A.NOT_PLAIN}), ({"folders": ["a"], "keep": "yes"}, {"keep": A.NOT_USABLE}),
    ({"folders": [ACCESS_KEY]}, {"folders": T.LOOKS_LIKE_A_KEY})])
def test_a_wrong_answer_is_said_at_its_field_and_the_step_stays(ec2, answers, wrong):  # noqa: F811
    w, tool = ec2
    asking(tool)
    to_step_2(w)
    r = press(w, "level", 422, level="basic", answers=answers)
    assert r["error"] == A.LOOK_AGAIN and r["fields"] == {"answers." + k: v for k, v in wrong.items()}
    assert look(w)["state"]["step"] == 2 and tool.calls() == []


def test_a_tick_that_is_needed(ec2):  # noqa: F811
    w, tool = ec2
    asking(tool, {**KEEP, "required": True})
    to_step_2(w)
    assert press(w, "level", 422, level="basic", answers={"keep": False})["fields"] == {"answers.keep": A.TICK}
    assert press(w, "level", level="basic", answers={"keep": True})["state"]["step"] == 3


def test_other_answers_make_a_new_key_and_the_same_ones_do_not(ec2):  # noqa: F811
    w, tool = ec2
    asking(tool)
    to_step_5(w, GOOD)
    first = file(w)["key"]
    press(w, "level", level="basic", answers=GOOD)
    assert look(w)["state"]["got"] is True and file(w)["key"] == first
    press(w, "level", level="basic", answers={**GOOD, "keep": False})
    assert look(w)["state"]["got"] is False
    assert file(w)["key"] != first
    back(w, first)
    assert look(w)["state"]["back"] is False                       # the earlier file's link leads nowhere


def test_the_tools_own_no_leads_back_to_step_2_and_stands_at_the_field(ec2):  # noqa: F811
    w, tool = ec2
    asking(tool)
    to_step_5(w, GOOD)
    first = file(w)["key"]
    tool.says["file"] = (422, {"error": "One folder can't be used.", "problems": {"folders": "Write a folder after the bucket.", "secret": "x"}})
    r = file(w, 422)
    assert r["fields"] == {"answers.folders": "Write a folder after the bucket."}
    s = look(w)["state"]
    assert (s["step"], s["got"], s["answers"], s["problems"]) == (2, False, GOOD, {"folders": "Write a folder after the bucket."})
    tool.says.clear()
    assert "problems" not in press(w, "level", level="basic", answers=GOOD)["state"]
    assert press(w, "go", step=5)["state"]["step"] == 5
    assert file(w)["key"] != first


def test_a_no_that_names_no_answer_is_said_as_before(ec2):  # noqa: F811
    w, tool = ec2
    asking(tool)
    to_step_5(w, GOOD)
    tool.says["file"] = (422, {"error": "No file can be made just now.", "problems": {"region": "x"}})
    r = file(w, 422)
    assert r["error"] == "No file can be made just now." and not r.get("fields")
    assert look(w)["state"]["step"] == 5


def test_a_tool_that_asks_for_more_since_leads_back_too(ec2):  # noqa: F811
    w, tool = ec2
    asking(tool, KEEP)
    to_step_5(w, {"keep": True})
    asking(tool)
    assert file(w, 422)["fields"] == {"answers.folders": A.NEEDED}
    assert look(w)["state"]["step"] == 2 and "file" not in tool.calls()


def test_a_change_starts_with_the_answers_the_tool_has(ec2):  # noqa: F811
    w, tool = ec2
    asking(tool)
    on(w, tool)
    tool.page["answers_now"] = {**GOOD, "more": 1}
    s = press(w, "change")["state"]
    assert (s["step"], s["answers"]) == (2, GOOD)
    more = {"folders": ["s3://made-up/sales/", "s3://made-up/web/"], "keep": True}
    assert press(w, "level", level="basic", answers=more)["state"]["step"] == 5
    key = file(w)["key"]
    assert tool.got[-1][1]["answers"] == more and tool.got[-1][1]["change"] is True
    back(w, key)
    assert press(w, "connect", account=ONE)["state"]["done"] is True
    w.sign_in("someone")
    r = look(w)
    assert r["runs"] is False and "answers_now" not in r["page"] and "made-up/sales" not in json.dumps(r)


@pytest.mark.parametrize("asks", [
    {}, [FOLDERS] * 2, [{**KEEP, "key": f"k{n}"} for n in range(6)], [{**FOLDERS, "kind": "text"}], [{**FOLDERS, "key": "A b"}],
    [{**FOLDERS, "label": ""}], [{**FOLDERS, "line": None}], [{**FOLDERS, "max": 0}], [{**FOLDERS, "max": 51}], [{**FOLDERS, "max": True}],
    [{**FOLDERS, "required": "yes"}], ["folders"]])
def test_asks_that_break_a_rule_are_not_half_drawn(asks):
    assert T.clean_page({**PAGE, "levels": [{**PAGE["levels"][0], "asks": asks}]}) is None


def test_asks_as_the_page_gets_them():
    usual = {k: v for k, v in FOLDERS.items() if k != "max"}
    level = T.clean_page({**PAGE, "levels": [{**PAGE["levels"][0], "asks": [{**usual, "odd": 1}, KEEP]}]})["levels"][0]
    assert level["asks"] == [{**FOLDERS, "max": 20}, {**KEEP, "required": False}]
    assert "asks" not in T.clean_page(PAGE)["levels"][0]           # as before without any