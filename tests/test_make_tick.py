"""The tick "Also let it make a warehouse" and the last step after connecting (tool_steps/make_tick.py, tool_page.py, setup_choices/store.py).

Offline: made-up tools served in process, as in test_tool_page.py.
"""

from __future__ import annotations

from typing import Any

import pytest

from test_setup_choices import confirm, get, patch
from test_tool_page import ONE, back, look, page_tool, press, to_aws
from test_tool_steps import world  # noqa: F401

URL = "/api/v1/setup/tools/redshift"
HELD = "tidewater-redshift:1:made-up-value:make"


@pytest.fixture()
def red(world):  # noqa: F811
    tool = page_tool(world, "redshift")
    tool.page["makes"] = True
    world.sign_in()
    return world, tool


def file_of(tool) -> dict[str, Any]:
    return [b for c, b in tool.got if c == "file"][-1]


def test_the_tick_is_off_until_somebody_ticks_it(red):
    w, tool = red
    assert look(w, URL)["page"]["makes"] is True and look(w, URL)["state"]["make"] is False
    tool.says["file"] = (200, {"text": '{"made": "up"}'})
    press(w, "start", url=URL), press(w, "read", url=URL), press(w, "level", level="look", url=URL)
    press(w, "account", path="have", url=URL), press(w, "region", region="eu-west-1", url=URL)
    assert w.client.get(URL + "/file").status_code == 200 and file_of(tool)["make"] is False


def test_ticked_it_is_handed_to_the_setup_file_and_a_change_makes_the_old_file_useless(red):
    w, tool = red
    tool.says["file"] = (200, {"text": '{"value": "x:make"}'})
    press(w, "start", url=URL), press(w, "read", url=URL)
    assert press(w, "level", level="look", make=True, url=URL)["state"]["make"] is True
    press(w, "account", path="have", url=URL), press(w, "region", region="eu-west-1", url=URL)
    assert w.client.get(URL + "/file").status_code == 200 and file_of(tool)["make"] is True
    press(w, "go", step=2, url=URL)
    s = press(w, "level", level="look", make=False, url=URL)["state"]
    assert s["make"] is False and s["got"] is False


def test_a_redshift_that_does_not_know_the_tick_gives_no_file_for_it(red):
    w, tool = red
    press(w, "start", url=URL), press(w, "read", url=URL), press(w, "level", level="look", make=True, url=URL)
    press(w, "account", path="have", url=URL), press(w, "region", region="eu-west-1", url=URL)
    r = w.client.get(URL + "/file")
    assert r.status_code == 409 and "make a warehouse yet" in r.text and look(w, URL)["state"]["got"] is False


@pytest.mark.parametrize("pid", ["ec2", "redshift"])
def test_a_tool_that_does_not_say_the_word_has_no_tick_and_is_never_sent_one(world, pid):  # noqa: F811
    tool, url = page_tool(world, pid), URL.replace("redshift", pid)
    world.sign_in()
    to_aws(world, url)
    assert "makes" not in look(world, url)["page"] and "make" not in file_of(tool)


def test_the_last_step_is_said_once_it_is_on_and_only_an_address_of_the_tools_own_pages(red):
    w, tool = red
    key = to_aws(w, URL)
    tool.page["last"] = {"open": "/v1/pages/all-warehouses/first"}
    assert "last" not in look(w, URL)["page"]
    back(w, key)
    assert press(w, "connect", account=ONE, url=URL)["page"]["last"] == "/v1/pages/all-warehouses/first"
    for bad in ("https://example.com", "/v1/plan", "/v1/pages/../plan", 5, None):
        tool.page["last"] = {"open": bad}
        assert "last" not in look(w, URL)["page"]


def test_in_the_choices_it_is_kept_confirmed_and_a_change_takes_the_confirmation_back(world):  # noqa: F811
    world.data.mkdir(exist_ok=True)
    world.sign_in()
    facts = [{"id": "redshift", "levels": [{"value": "look"}], "makes": True}, {"id": "ec2", "levels": [{"value": "look"}]}]
    store = world.app.state.setup_choices
    store.facts = lambda person: facts
    patch(world, tools=["redshift", "ec2"], signin="admin", each={t: {"level": "look", "region": "eu-west-1"} for t in ("redshift", "ec2")})
    assert get(world)["each"]["redshift"]["make"] is False and "make" not in get(world)["each"]["ec2"]
    confirm(world)
    assert store.make_of("redshift") is False
    assert patch(world, each={"redshift": {"make": True}})["confirmed"] is None
    assert get(world)["each"]["redshift"]["make"] is True
    confirm(world)
    assert store.make_of("redshift") is True and store.make_of("ec2") is False
    for bad in ({"redshift": {"make": "yes"}}, {"ec2": {"make": True}}):
        patch(world, 422, each=bad)
