"""One switch for each tool and level (catalog.json, "setup"), and a level's answers on the way through the first setup's choices.

Offline: made-up tools served in process, as in test_tool_page.py.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from test_setup_choices import confirm, get, patch
from test_tool_page import PAGE, look, page_tool, press
from test_tool_page_asks import FOLDERS, KEEP
from test_tool_steps import world  # noqa: F401
from tidewater_console import catalog
from tidewater_console.tool_facts.facts import ToolFacts
from tidewater_console.tool_facts.shipped import TOOLS as SHIPPED
from tidewater_console.tool_install import api
from tidewater_console.tool_steps import level_asks as A

TOOLS = "/api/v1/setup/tools"
SIX = ("athena", "rds", "lambda", "glue", "cloudtrail", "bedrock")
NO = "Write a folder after the bucket."


@pytest.fixture()
def w(world):  # noqa: F811
    world.data.mkdir(exist_ok=True)
    world.sign_in()
    return world


# ------------------------------------------------------------------ the switches


@pytest.fixture()
def switch(monkeypatch):
    """Other switches for some tools than the ones in catalog.json."""
    def to(**tools: dict[str, bool]) -> None:
        now = {**catalog.switches(), **tools}
        monkeypatch.setattr(catalog, "switches", lambda: now)
    return to


def test_only_what_has_the_owners_yes_is_on():
    """His typed yes of 2026-12-28: every level of four tools, and only View for CloudTrail and Bedrock."""
    assert set(catalog.switches()) == set(SIX)
    assert {t: sorted(catalog.levels_on(t)) for t in SIX} == {
        "athena": ["limits", "look", "query"], "rds": ["everything", "look", "start-stop-backup"], "lambda": ["limits", "look", "run-stop"],
        "glue": ["basic", "full", "look"], "cloudtrail": ["look"], "bedrock": ["look"]}
    assert catalog.levels_on("s3") is None and catalog.is_offered("s3")


def test_the_six_can_be_added_and_their_facts_have_the_levels_that_are_on():
    rows = {t["id"]: t for t in catalog.with_states(catalog.load(), {})}
    assert {i for i in rows if rows[i]["state"] == "coming"} == {"catalog"}
    assert set(SIX) <= {t["id"] for t in api.offered(catalog.load())}
    assert all(rows[i]["state"] == "available" and rows[i]["page"]["does"] for i in SIX)
    levels = {t["id"]: {x["value"] for x in t["levels"]} for t in SHIPPED}
    assert {i: levels[i] for i in SIX} == {i: catalog.levels_on(i) for i in SIX}


@pytest.fixture()
def glue_off(switch):
    switch(glue={"look": False, "basic": False, "full": False})


def test_a_tool_that_is_switched_off_can_not_be_picked_and_the_server_refuses_it(glue_off, w):   # off first: the console reads the switches at its start
    off = page_tool(w, "glue")   # also when its package is on this computer
    assert "glue" not in {t["id"] for t in catalog.with_states(catalog.load(), {})}
    assert "glue" not in {t["id"] for t in api.offered(catalog.load())}
    assert "glue" not in {t["id"] for t in w.client.get("/api/v1/setup/tool-facts").json()["tools"]}
    assert "glue" not in w.client.get(TOOLS).json()["tools"]
    patch(w, 422, tools=["glue"])
    assert w.client.post(TOOLS, json={"picked": ["glue"]}).status_code == 422
    assert w.client.get(f"{TOOLS}/glue").status_code == 404 and w.client.get(f"{TOOLS}/glue/file").status_code == 404
    press(w, "first", 404, url=f"{TOOLS}/glue", level="look", region="eu-west-1")
    assert off.calls() == []


def test_a_level_that_is_switched_off_is_not_shown_and_is_refused(w, switch):
    switch(athena={"look": True, "query": True, "limits": False})
    tool, url = page_tool(w, "athena"), f"{TOOLS}/athena"
    tool.page["levels"] = [{**PAGE["levels"][0], "value": v} for v in ("look", "query", "limits")]
    assert [x["value"] for x in look(w, url)["page"]["levels"]] == ["look", "query"]
    press(w, "first", 422, url=url, level="limits", region="eu-west-1")
    press(w, "first", url=url, level="query", region="eu-west-1")
    assert w.client.get(url + "/file").status_code == 200


def test_a_published_list_switches_nothing_on(switch):
    switch(glue={"look": False})
    mine = {"id": "glue", "name": "Glue", "what": "Tables.", "state": "available", "apt": "tidewater-glue", "setup": {"look": True}}
    listed = catalog.parse({"tools": [mine]})
    assert catalog.with_states(listed, {}) == [] and api.offered(listed) == []


# ------------------------------------------------------------------ the answers, through the choices


def asking(w, *asks: dict[str, Any]):
    """A stand-in tool, installed, whose level "basic" asks."""
    tool = page_tool(w)
    tool.page["levels"][1]["asks"] = list(asks)
    w.app.state.setup_choices.facts = ToolFacts(w.app.state.tool_steps).now
    return tool


def chosen(w, answers: dict[str, Any], status: int = 200) -> dict[str, Any]:
    patch(w, tools=["ec2"], signin="admin")
    return patch(w, status, each={"ec2": {"level": "basic", "region": "eu-west-1", "answers": answers}})


def test_a_tool_that_asks_for_folders_goes_through_the_choices_to_its_setup_file(w):
    tool = asking(w, FOLDERS)
    assert chosen(w, {"folders": []}, 422)["fields"] == {"each.ec2.answers.folders": A.NEEDED}
    patch(w, each={"ec2": {"level": "basic", "region": "eu-west-1"}})
    assert confirm(w, status=422)["fields"] == {"each.ec2.answers.folders": A.NEEDED}
    folders = {"folders": ["s3://made-up/sales/"]}
    assert chosen(w, folders)["each"]["ec2"]["answers"] == folders
    assert confirm(w)["confirmed"]
    press(w, "first", level="basic", region="eu-west-1", answers={"folders": ["s3://not-what-was-confirmed/"]})
    assert w.client.get(f"{TOOLS}/ec2/file").status_code == 200 and tool.got[-1][1]["answers"] == folders
    assert patch(w, each={"ec2": {"answers": {"folders": ["s3://made-up/web/"]}}})["confirmed"] is None   # another choice


def test_the_tools_no_to_a_folder_stands_with_the_choice_until_it_is_changed(w):
    tool = asking(w, FOLDERS)
    chosen(w, {"folders": ["s3://made-up"]})
    confirm(w)
    press(w, "first", level="basic", region="eu-west-1")
    tool.says["file"] = (422, {"error": "One folder can't be used.", "problems": {"folders": NO}})
    r = w.client.get(f"{TOOLS}/ec2/file")
    assert r.status_code == 422 and r.json()["fields"] == {"answers.folders": NO}
    each = get(w)["each"]["ec2"]
    assert each["problems"] == {"folders": NO} and each["answers"] == {"folders": ["s3://made-up"]}
    assert "problems" not in chosen(w, {"folders": ["s3://made-up/sales/"]})["each"]["ec2"]


def test_a_tick_that_a_tool_asks_for_goes_through_the_choices_too(w):
    tool = asking(w, KEEP)
    assert chosen(w, {})["each"]["ec2"]["answers"] == {"keep": False}   # off until somebody ticks it
    assert chosen(w, {"keep": True})["each"]["ec2"]["answers"] == {"keep": True}
    confirm(w)
    press(w, "first", level="basic", region="eu-west-1")
    w.client.get(f"{TOOLS}/ec2/file")
    assert tool.got[-1][1]["answers"] == {"keep": True} and "make" not in tool.got[-1][1]
    patch(w, 422, each={"ec2": {"answers": {"keep": "yes"}}})
    assert patch(w, each={"ec2": {"level": "look"}})["each"]["ec2"].get("answers") is None   # that level asks for nothing
    assert "made-up" not in json.dumps(get(w))
