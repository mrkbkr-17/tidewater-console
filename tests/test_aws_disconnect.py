"""Settings > AWS connection (aws_disconnect.py): offline, against the stand-in and made-up tools. Nothing in AWS."""

from __future__ import annotations

import json
import logging
import os
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import aws_disconnect as AD

from test_console import become, sample_console
from test_tool_steps import step, world  # noqa: F401  (the fixture)

ACCOUNT, REGION = "444455556666", "us-east-1"
LINK = ("https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1"
        "#/stacks?filteringText=tidewater&filteringStatus=active&viewNested=true")
STACK = {"account": ACCOUNT, "region": REGION, "link": LINK, "stack": "tidewater"}
NEW = {**STACK, "stack": "tidewater-s3", "link": LINK.replace("filteringText=tidewater", "filteringText=tidewater-s3")}   # a new connection's
SERVERS = {**STACK, "stack": "tidewater-ec2", "link": LINK.replace("filteringText=tidewater", "filteringText=tidewater-ec2")}
HOUSE = {"account": "111122223333", "region": "eu-west-1", "stack": "tidewater-redshift", "link": ""}
ALL = "/api/v1/settings/aws/tools"
S3 = {"tool": "buckets", "name": "S3 buckets", "step": "aws-connect"}
CAN = {"can_pause": True}
READS = {"deletes_read": True}
WHERE, GO = "/v1/setup/connect/where", "/v1/setup/connect/disconnect"
OFF = {"connected": False}


def off(pid):
    return f"{ALL}/{pid}/disconnect"


def deleted(pid):
    return f"{ALL}/{pid}/stack-deleted"


def on(at):
    return {"connected": True, **at}


def signed_in(tmp_path, who=None, **env):
    c = sample_console(tmp_path, **env)
    c.get("/signin/start", params={"next": "/app/"}, follow_redirects=False)
    if who and not who({"id": "sam-rivera", "roles": ["tidewater_admin"]}):
        become(c, "jordan-lee")
    return c


def small(leave, left=None):
    """The routes alone, with one signed-in person of the team."""
    app = FastAPI()
    app.include_router(AD.build_router(leave, lambda request: {"id": "a", "name": "A", "roles": ["team"]}, "team", left))
    return TestClient(app, raise_server_exceptions=False)


def rows(r):
    assert r.status_code == 200, r.text
    return {t["tool"]: t for t in r.json()["tools"]}


# ------------------------------------------------------------------ the routes, in sample mode and alone


def test_nothing_without_sign_in_and_only_the_team(tmp_path):
    (tmp_path / "a").mkdir()
    c = sample_console(tmp_path / "a")
    assert c.get(ALL).status_code == c.post(off("buckets"), json={}).status_code == c.post(deleted("buckets"), json={}).status_code == 401
    c = signed_in(tmp_path, who=lambda p: "tidewater_admin" not in p.get("roles", []))
    for r in (c.get(ALL), c.post(off("buckets"), json={}), c.post(deleted("buckets"), json={})):
        assert r.status_code == 403 and r.json()["error"] == AD.TEAM_ONLY
    assert c.app.state.aws_leave.forgotten == 0


def test_a_sample_is_connected_to_a_made_up_account_and_can_be_disconnected(tmp_path):
    c = signed_in(tmp_path)
    s3, ec2, house = c.get(ALL).json()["tools"]
    assert s3 == {**S3, "state": "connected", **NEW, **CAN, **READS}
    assert [(t["tool"], t["state"], t["stack"], t["region"]) for t in (ec2, house)] == [
        ("ec2", "connected", "tidewater-ec2", "us-east-1"), ("redshift", "connected", "tidewater-redshift", "us-west-2")]
    gone = {**S3, "state": "not-connected", "left": NEW}
    assert c.post(off("buckets"), json={}).json() == {**gone, "read_deleted": True, "result": "disconnected"}
    assert c.get(ALL).json() == {"tools": [gone, ec2, house]}         # after a reload too, until the person says it is deleted
    assert c.post(off("buckets"), json={}).json() == {**gone, "result": "was-not-connected"}    # pressed again in another tab
    assert c.app.state.aws_leave.forgotten == 1
    said = {k: NEW[k] for k in ("account", "region", "stack")}
    assert c.post(deleted("buckets"), json={**said, "stack": "another"}).json() == gone         # an old page: this one stays
    for _ in range(2):
        assert c.post(deleted("buckets"), json=said).json() == {**S3, "state": "not-connected"}


def test_there_is_no_way_to_disconnect_all_or_a_tool_that_is_not_there(tmp_path):
    c = signed_in(tmp_path)
    for url in ("/api/v1/settings/aws/disconnect", ALL + "/disconnect"):
        assert c.post(url, json={}).status_code in (404, 405)
    for url in (off("lamps"), deleted("lamps"), off("..")):
        assert c.post(url, json={}).status_code in (404, 405)
    assert c.post(off("lamps"), json={}).json() == {"error": AD.NO_SUCH_TOOL}
    assert c.app.state.aws_leave.forgotten == 0


class Tool:
    """The S3 tool's three functions, as its connect folder names them, with made-up answers."""

    def __init__(self, connected=True, refuse="", fail=False, stack=None):
        at = {"account": ACCOUNT, "region": REGION} | ({"stack": stack} if stack else {})
        self.at = SimpleNamespace(**at) if connected else None
        self.refuse, self.fail, self.asked = refuse, fail, []

    def connected(self, settings):
        self.asked.append(("connected", settings))
        return self.at

    def stack_link(self, region, stack="tidewater"):
        return LINK.replace("us-east-1", region).replace("filteringText=tidewater", f"filteringText={stack}")

    def disconnect(self, settings):
        self.asked.append(("disconnect", settings))
        if self.refuse:
            raise ValueError(self.refuse)
        if self.fail:
            raise PermissionError(13, "Permission denied", "/made-up/state/machine-identity/ca.key")
        was, self.at = self.at, None
        stack = getattr(was, "stack", "tidewater") if was else "tidewater"
        return {"was": {"account": was.account, "region": was.region, "stack": stack} if was else None,
                "link": self.stack_link(was.region, stack) if was else "", "stack": stack, "removed": ["ca.key"] if was else []}


def one(tool, left=None):
    """A console with that one tool, asked in this process."""
    return small(SimpleNamespace(parts=lambda: [AD.Part("buckets", "S3 buckets", AD.FromTool(tool, "its settings"))]), left)


def test_the_tools_own_functions_fit_and_its_stacks_saved_name_is_used():
    tool = Tool(stack="photos-connect")
    c = one(tool)
    got = rows(c.get(ALL))["buckets"]
    assert got["stack"] == "photos-connect" and "filteringText=photos-connect" in got["link"]
    r = c.post(off("buckets")).json()
    assert r["left"]["stack"] == "photos-connect" and "removed" not in r      # file names stay on the server
    assert ("disconnect", "its settings") in tool.asked
    assert rows(one(Tool(stack="<b>x</b>")).get(ALL))["buckets"]["stack"] == "tidewater"     # a wrong shape is never shown


def test_a_file_that_cannot_be_removed_is_said_without_its_path(caplog):
    with caplog.at_level(logging.INFO, logger="tidewater_console"):
        r = one(Tool(fail=True)).post(off("buckets"))
    assert (r.json()["state"], r.json()["result"]) == ("connected", "failed") and "error" not in r.json()
    assert "made-up" not in r.text and "made-up" not in caplog.text


@pytest.mark.parametrize("link", ["https://example.com/cloudformation/home?region=us-east-1", "javascript:alert(1)",
                                  "http://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1",
                                  "https://us-east-1.console.aws.amazon.com.example.com/cloudformation/home?x",
                                  "https://us-east-1.console.aws.amazon.com/cloudformation/home?a\nb"])
def test_only_awss_own_page_is_ever_sent_as_the_link(link):
    assert AD.stack_of(AD.Where(ACCOUNT, REGION, link))["link"] == ""
    assert AD.stack_of(AD.Where(ACCOUNT, REGION, LINK))["link"] == LINK


def test_the_open_code_says_agree_not_the_other_word():
    from pathlib import Path
    for p in (Path(AD.__file__), Path(__file__)):
        text = p.read_text(encoding="utf-8").lower()
        assert "appro" + "ve" not in text and "appro" + "val" not in text, p.name


def test_the_page_is_served_unless_the_setting_turns_it_off(tmp_path):
    from tidewater_console.settings import SettingsError, load

    (tmp_path / "off").mkdir()
    c = signed_in(tmp_path / "off", TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE="off")
    assert c.get(ALL).status_code == c.post(off("buckets"), json={}).status_code == 404
    assert "aws_disconnect_page" not in c.get("/api/v1/me").json() and c.app.state.aws_leave.forgotten == 0
    c = signed_in(tmp_path)
    assert c.get(ALL).status_code == 200 and c.get("/api/v1/me").json()["aws_disconnect_page"] is True
    assert load({}).aws_disconnect_page is True and load({"TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE": " Off "}).aws_disconnect_page is False
    with pytest.raises(SettingsError, match="TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE"):
        load({"TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE": "yes"})


# ------------------------------------------------------------------ a real install: each tool's own service is asked


def plugged(w, pid, at, where=None, disconnect=None, kind="turn-on"):
    """A tool that connects to AWS, plugged in and set up, with its answers to the two calls."""
    tool = w.install(pid, [step(kind, kind=kind) if kind == "aws-connect" else step(kind)])
    tool.answers.update(where=where or [on(at), OFF], disconnect=[disconnect or {"was": at}])
    w.app.state.tool_steps.progress.set(pid, kind, "done")
    return tool


def three(w, **servers):
    """S3, a tool like EC2 (the one that is disconnected) and one like Redshift."""
    w.sign_in()
    return (plugged(w, "buckets", STACK, where=[on(STACK)], kind="aws-connect"), plugged(w, "servers", SERVERS, **servers),
            plugged(w, "warehouse", HOUSE, where=[on(HOUSE)]))


def test_every_tool_says_where_it_is_connected(world):
    three(world)
    lamps = world.install("lamps", [step("first-lamp")])
    r = world.client.get(ALL)
    assert rows(r) == {
        "buckets": {"tool": "buckets", "name": "Buckets", "step": "aws-connect", "state": "connected", **STACK},
        "servers": {"tool": "servers", "name": "Servers", "step": "turn-on", "state": "connected", **SERVERS},
        "warehouse": {"tool": "warehouse", "name": "Warehouse", "step": "turn-on", "state": "connected", **HOUSE}}
    assert lamps.got == [] and world.client.post(off("lamps"), json={}).status_code == 404


def test_disconnect_touches_only_the_tool_it_names(world, caplog):
    s3, ec2, house = three(world)
    with caplog.at_level(logging.INFO):
        r = world.client.post(off("servers"), json={})
    assert r.json() == {"tool": "servers", "name": "Servers", "step": "turn-on", "state": "not-connected", "result": "disconnected", "left": SERVERS}
    assert ACCOUNT not in caplog.text
    # The others were not even asked, and only its own setup step is to be done again.
    assert s3.got == house.got == [] and [p for _, p, _, _ in ec2.got] == [WHERE, GO]
    assert all("X-Tidewater-Person" in h for *_, h in ec2.got)      # signed for the person whose request it is
    assert set(world.app.state.tool_steps.progress.read()) == {"buckets/aws-connect", "warehouse/turn-on"}
    now = rows(world.client.get(ALL))
    assert (now["buckets"]["state"], now["warehouse"]["state"]) == ("connected", "connected")
    assert now["servers"]["left"] == SERVERS and "left" not in now["buckets"]
    assert oct(os.stat(world.data / AD.LEFT_FILE).st_mode & 0o777) == "0o600"


def test_a_tool_that_deletes_what_it_read_says_so_and_what_is_left_can_be_deleted_with_the_same_call(world):
    world.sign_in()
    s3 = plugged(world, "buckets", STACK, where=[{**on(STACK), **READS}], disconnect={"was": STACK, "read_deleted": False}, kind="aws-connect")
    plugged(world, "servers", SERVERS)
    now = rows(world.client.get(ALL))
    assert now["buckets"]["deletes_read"] is True and "deletes_read" not in now["servers"]
    r = world.client.post(off("buckets"), json={}).json()
    assert (r["state"], r["result"], r["read_deleted"], r["left"]) == ("not-connected", "disconnected", False, STACK)
    s3.answers["where"] = [OFF]
    assert rows(world.client.get(ALL))["buckets"]["read_deleted"] is False      # after a reload too
    s3.answers["disconnect"] = [{"was": None, "read_deleted": True}]
    r = world.client.post(off("buckets"), json={}).json()
    assert (r["result"], r["read_deleted"], r["left"]) == ("disconnected", True, STACK)
    assert "read_deleted" not in rows(world.client.get(ALL))["buckets"]
    assert world.client.post(off("buckets"), json={}).json()["result"] == "was-not-connected"      # nothing is left: the tool is not called
    # A tool that says nothing of it: nothing is said for it.
    assert "read_deleted" not in world.client.post(off("servers"), json={}).json()


def test_each_tool_keeps_a_stack_of_its_own(world):
    world.sign_in()
    plugged(world, "buckets", STACK, kind="aws-connect")
    plugged(world, "servers", SERVERS)
    plugged(world, "warehouse", HOUSE)
    for pid in ("buckets", "servers", "warehouse"):
        world.client.post(off(pid), json={})
    now = rows(world.client.get(ALL))
    assert {k: v["left"] for k, v in now.items()} == {"buckets": STACK, "servers": SERVERS, "warehouse": HOUSE}
    world.client.post(deleted("servers"), json=SERVERS)
    now = rows(world.client.get(ALL))
    assert "left" not in now["servers"] and now["buckets"]["left"] == STACK and now["warehouse"]["left"] == HOUSE


@pytest.mark.parametrize("answer,result,words", [
    ((409, {"error": "Setup is making changes. Wait until it is done."}), "failed", "Setup is making changes. Wait until it is done."),
    ((500, {"error": "Its key could not be taken away. Try again."}), "failed", "Its key could not be taken away. Try again."),
    ((500, {"error": "Traceback (most recent call last)"}), "failed", None),
    ({"done": True}, "no-answer", f"Servers: {AD.UNREADABLE}")])
def test_one_that_fails_is_said_to_be_still_connected(world, answer, result, words):
    three(world, where=[on(SERVERS)], disconnect=answer)
    r = world.client.post(off("servers"), json={}).json()
    assert (r["state"], r["result"], r.get("error"), r["stack"]) == ("connected", result, words, "tidewater-ec2")
    assert not (world.data / AD.LEFT_FILE).exists()                 # in use still: not a stack left behind
    assert "servers/turn-on" in world.app.state.tool_steps.progress.read()


def test_a_failed_disconnect_does_not_lose_the_stack_noted_before(world):
    world.sign_in()
    AD.Left(world.data).put("servers", AD.Where(**HOUSE))
    plugged(world, "servers", SERVERS, where=[on(SERVERS)], disconnect=(500, {}))
    world.client.post(off("servers"), json={})
    assert AD.Left(world.data).read() == {"servers": AD.Where(**HOUSE)}


def test_an_answer_lost_on_its_way_is_asked_again(world):
    world.sign_in()
    plugged(world, "servers", SERVERS, disconnect=(502, {}))
    plugged(world, "warehouse", HOUSE, where=[on(HOUSE), (500, {})], disconnect=["?"])
    r = world.client.post(off("servers"), json={}).json()
    assert (r["state"], r["left"]) == ("not-connected", SERVERS)    # it is gone all the same
    r = world.client.post(off("warehouse"), json={}).json()
    assert (r["state"], r["left"]) == ("no-answer", HOUSE)          # not known; its stack may still be in AWS
    assert set(world.app.state.tool_steps.progress.read()) == {"warehouse/turn-on"}


@pytest.mark.parametrize("answer,words", [
    ((404, {"message": "no such page"}), "Update it, then open this page again."),
    ((405, {"message": "use GET"}), "Update it, then open this page again."),
    ((500, {"message": "Traceback"}), "went wrong on its side"),
    ({"connected": "yes"}, AD.UNREADABLE),
    ({"connected": True, "account": "12", "region": REGION, "stack": "tidewater"}, AD.UNREADABLE),
    ({"connected": True, "account": ACCOUNT, "region": REGION, "stack": "<b>x</b>"}, AD.UNREADABLE),
    (["not", "an", "object"], AD.UNREADABLE)])
def test_a_tool_that_cannot_say_is_never_read_as_not_connected(world, answer, words):
    _, ec2, _ = three(world, where=[answer])
    now = rows(world.client.get(ALL))
    assert now["servers"]["state"] == "no-answer" and words in now["servers"]["error"] and now["buckets"]["state"] == "connected"
    r = world.client.post(off("servers"), json={}).json()
    assert (r["state"], r["result"]) == ("no-answer", "no-answer")
    assert all(p == WHERE for _, p, _, _ in ec2.got)


def test_a_tool_the_console_cannot_use_or_that_never_answered_is_not_left_out(world):
    _, ec2, _ = three(world)
    ec2.manifest["contract"] = "v9"
    world.transport.tools.pop("warehouse")
    now = rows(world.client.get(ALL))
    assert now["servers"]["state"] == now["warehouse"]["state"] == "no-answer"
    assert now["warehouse"]["error"].startswith("warehouse: ")


def test_a_tool_that_signs_in_another_way_says_so(world):
    words = "This computer signs in to AWS another way."
    three(world, where=[{"connected": False, "another_way": words}])
    row = {"tool": "servers", "name": "Servers", "step": "turn-on", "state": "not-connected", "another_way": words}
    assert rows(world.client.get(ALL))["servers"] == row
    assert world.client.post(off("servers"), json={}).json() == {**row, "result": "was-not-connected"}


def test_nobody_outside_the_team_makes_the_console_ask_a_tool(world):
    tools = three(world)
    world.app.state.people.lands = lambda groups, on: "console"  # the door held open: the address itself refuses
    world.sign_in("reader", ("reader",))
    for r in (world.client.get(ALL), world.client.post(off("servers"), json={}), world.client.post(deleted("servers"), json={})):
        assert r.status_code == 403
    assert all(t.got == [] for t in tools)


# ------------------------------------------------------------------ Turn off for now, and Connect again


def turn(pid, what):
    return f"{ALL}/{pid}/{what}"


def paused(at):
    return {"connected": False, "state": "paused", **at}


def test_a_sample_plays_off_for_now_a_stack_that_is_gone_and_a_disconnect_that_fails(tmp_path):
    c = signed_in(tmp_path)
    off_now = {**S3, "state": "paused", **NEW, **READS}
    for _ in range(2):          # asked twice, the same answer
        assert c.post(turn("buckets", "pause"), json={}).json() == {**off_now, "result": "paused"}
    assert rows(c.get(ALL))["buckets"] == off_now
    assert c.post(turn("buckets", "resume"), json={}).json() == {**S3, "state": "connected", **NEW, **CAN, **READS, "result": "connected"}
    c.post(turn("ec2", "pause"), json={})
    r = c.post(turn("ec2", "resume"), json={}).json()
    assert (r["state"], r["result"], r["stack"]) == ("paused", "gone", "tidewater-ec2")
    assert c.post(turn("ec2", "resume"), json={}).json()["result"] == "connected"
    r = c.post(off("redshift"), json={}).json()
    assert (r["state"], r["result"]) == ("connected", "failed")
    assert c.post(off("redshift"), json={}).json()["result"] == "disconnected"


def test_turning_off_asks_the_named_tool_alone_and_leaves_setup_and_the_notes_as_they_are(world, caplog):
    s3, ec2, house = three(world, where=[{**on(SERVERS), "state": "on"}])
    ec2.answers["pause"] = [{"state": "paused"}]
    before = world.app.state.tool_steps.progress.read()
    with caplog.at_level(logging.INFO):
        r = world.client.post(turn("servers", "pause"), json={}).json()
    assert r == {"tool": "servers", "name": "Servers", "step": "turn-on", "state": "paused", **SERVERS, "result": "paused"}
    assert [p for _, p, _, _ in ec2.got] == [WHERE, "/v1/setup/connect/pause"] and s3.got == house.got == []
    assert all("X-Tidewater-Person" in h for *_, h in ec2.got) and ACCOUNT not in caplog.text
    assert world.app.state.tool_steps.progress.read() == before and not (world.data / AD.LEFT_FILE).exists()


def test_a_tool_from_before_it_sends_no_state_and_is_never_asked(world):
    _, ec2, _ = three(world, where=[on(SERVERS)])
    assert "can_pause" not in rows(world.client.get(ALL))["servers"]
    r = world.client.post(turn("servers", "pause"), json={}).json()
    assert (r["state"], r["result"], r["error"]) == ("connected", "failed", AD.NO_PAUSE.format(name="Servers"))
    assert {p for _, p, _, _ in ec2.got} == {WHERE}


@pytest.mark.parametrize("answer,result,words", [
    ((409, {"error": "AWS did not accept this computer.", "reason": "gone"}), "gone", None),
    ((409, {"error": "Setup is making changes. Wait until it is done."}), "failed", "Setup is making changes. Wait until it is done."),
    ((503, {"error": "This computer has no network just now."}), "failed", "This computer has no network just now."),
    ((500, {"error": "Traceback (most recent call last)"}), "failed", None),
    ({"state": "?"}, "no-answer", f"Servers: {AD.UNREADABLE}")])
def test_connect_again_that_did_not_work_leaves_it_off_for_now(world, answer, result, words):
    _, ec2, _ = three(world, where=[paused(SERVERS)])
    ec2.answers["resume"] = [answer]
    r = world.client.post(turn("servers", "resume"), json={}).json()
    assert (r["state"], r["result"], r.get("error"), r["stack"]) == ("paused", result, words, "tidewater-ec2")


def test_turning_off_that_failed_changes_nothing_and_an_answer_lost_on_its_way_is_asked_again(world):
    here = {**on(SERVERS), "state": "on"}
    _, ec2, _ = three(world, where=[here, here, here, paused(SERVERS)])
    ec2.answers["pause"] = [(500, {"error": "This computer could not save that it is off."}), (502, {})]
    r = world.client.post(turn("servers", "pause"), json={}).json()
    assert (r["state"], r["result"], r["error"]) == ("connected", "failed", "This computer could not save that it is off.")
    r = world.client.post(turn("servers", "pause"), json={}).json()
    assert (r["state"], r["result"]) == ("paused", "paused") and "error" not in r


def test_disconnect_works_from_off_for_now_and_a_failed_one_leaves_it_so(world):
    _, ec2, _ = three(world, where=[paused(SERVERS)], disconnect=(500, {}))
    r = world.client.post(off("servers"), json={}).json()
    assert (r["state"], r["result"]) == ("paused", "failed") and not (world.data / AD.LEFT_FILE).exists()
    ec2.answers["disconnect"] = [{"was": SERVERS}]
    r = world.client.post(off("servers"), json={}).json()
    assert (r["state"], r["result"], r["left"]) == ("not-connected", "disconnected", SERVERS)
    assert not any(p.endswith("/resume") for _, p, _, _ in ec2.got)


def test_only_the_team_turns_a_tool_off_or_on(world):
    tools = three(world)
    world.app.state.people.lands = lambda groups, on: "console"  # the door held open: the address itself refuses
    world.sign_in("reader", ("reader",))
    for what in ("pause", "resume"):
        assert world.client.post(turn("servers", what), json={}).status_code == 403
        assert world.client.post(turn("lamps", what), json={}).status_code == 403
    assert all(t.got == [] for t in tools)


# ------------------------------------------------------------------ the note of the stacks left behind


def test_a_note_from_before_the_tools_had_their_own_is_s3s_and_a_changed_file_is_not_trusted(tmp_path):
    left = AD.Left(tmp_path)
    left.path.write_text(json.dumps({"version": 1, "stacks": [STACK, HOUSE]}))
    assert left.read() == {"buckets": AD.Where(**STACK)}
    left.put("servers", AD.Where(**SERVERS))
    assert left.read() == {"servers": AD.Where(**SERVERS), "buckets": AD.Where(**STACK)}
    left.put("nobody", None)
    left.drop("buckets", None, None, None)
    assert set(left.read()) == {"servers", "buckets"}
    for bad in ("{", "[]", '{"version": 1, "stacks": 7}', '{"version": 1, "stacks": [7, {"account": "x"}]}', "x" * (AD.MAX_BYTES + 1),
                '{"version": 1, "stacks": [{"account": "1", "region": "us-east-1", "link": "", "stack": "a"}]}',
                json.dumps({"version": 1, "stacks": [{**STACK, "tool": 7}]})):
        left.path.write_text(bad)
        assert left.read() == {}


def test_a_tools_endless_link_never_costs_the_other_tools_notes(tmp_path):
    left, long = AD.Left(tmp_path), LINK + "x" * AD.MAX_BYTES
    left.put("servers", AD.Where(**SERVERS))
    left.put("lamps", AD.Where(ACCOUNT, REGION, long, "tidewater-lamps"))
    assert left.read() == {"lamps": AD.Where(ACCOUNT, REGION, "", "tidewater-lamps"), "servers": AD.Where(**SERVERS)}
    for n in range(AD.MAX_LEFT):     # the fullest file there can be is still read: quotes count double in it
        left.put(f"tool-{n}", AD.Where(ACCOUNT, REGION, LINK.ljust(AD.MAX_LINK, '"'), "s" * 128))
    assert len(left.read()) == AD.MAX_LEFT


def test_a_state_folder_that_cannot_be_written_stops_neither_the_disconnect_nor_the_answer(tmp_path, monkeypatch):
    left = AD.Left(tmp_path)

    def full(*a, **k):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(os, "replace", full)
    r = small(AD.StandIn(), left).post(off("buckets"), json={}).json()
    assert (r["result"], r["left"]) == ("disconnected", NEW)
    assert list(tmp_path.iterdir()) == []       # no half-written file
    monkeypatch.undo()
    left.put("buckets", AD.Where(**NEW))
    monkeypatch.setattr(AD.Path, "unlink", full)
    c = small(AD.StandIn(connected=False), left)
    r = c.post(deleted("buckets"), json=NEW)
    assert r.status_code == 500 and r.json() == {"error": AD.NOT_KEPT}
    for body in (b"{", b"[" * 100_000):  # refused in words, and nothing forgotten
        r = c.post(deleted("buckets"), content=body, headers={"content-type": "application/json"})
        assert r.status_code == 422 and r.json()["error"]
    assert c.get(ALL).json()["tools"][0]["left"] == NEW
