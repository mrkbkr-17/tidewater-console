"""A tool's own page and its setup in seven steps (tool_steps/tool_page.py; docs/console-plugins.md, "The tool's page").

Offline: made-up tools served in process, as in test_tool_steps.py; the account numbers are AWS's documentation ones.
"""

from __future__ import annotations

import json
from typing import Any
from urllib.parse import parse_qs, quote, urlsplit

import pytest

from test_known_user import add, stands
from test_tool_steps import Tool, state, step, world  # noqa: F401
from tidewater_console import ledger
from tidewater_console.tool_steps import tool_page as T
from tidewater_console.tool_steps.connect_step import NOT_SEEN, REGIONS, TWELVE

ONE, TWO = "111122223333", "444455556666"
URL = "/api/v1/setup/tools/ec2"
VALUE = "tidewater-ec2:1:made-up-value"
PAGE = {
    "on": False, "name": "Amazon EC2", "things": "servers", "shows": "Your servers and what they cost.",
    "does": {"can": [{"title": "See your servers", "text": "In every region."}],
             "cannot": [{"title": "See your AWS password", "text": "You type it only on AWS’s page."}],
             "made": [{"what": "A role that only Tidewater uses", "name": "tidewater-ec2", "cost": "Free"}],
             "monthly": "Nothing", "undo": "Delete the stack tidewater-ec2 in AWS.", "rules": "{\n  exact\n}"},
    "levels": [{"value": "look", "title": "View", "text": "It can change nothing.", "allows": "The role can only look."},
               {"value": "basic", "title": "Operate", "text": "Also start and stop.", "allows": "It can start.", "suggested": True}],
    "stack": "tidewater-ec2", "file": "tidewater-ec2-setup.json"}
GOOD = [{"ok": True, "title": "Signs in with its own role", "sentence": "No password is kept."},
        {"ok": None, "title": "Sees your servers", "sentence": "There are none yet."}]
BAD = [{"ok": False, "title": "AWS did not let Tidewater in yet.", "sentence": "A new role can take a minute.", "exact": "AccessDenied (example)"}]


class PageTool:
    """A tool with a page of its own; `says` changes one call's answer."""

    def __init__(self, tool: Tool) -> None:
        self.tool, self.page, self.got, self.says = tool, json.loads(json.dumps(PAGE)), [], {}
        self.at = {"account": ONE, "region": "eu-west-1", "stack": "tidewater-ec2"}
        self.checks: Any = GOOD
        tool.manifest["setup_page"] = True

    def __call__(self, method: str, path: str, body: Any, headers: dict[str, str]) -> tuple[int, Any]:
        if not path.startswith("/v1/setup/page"):
            return self.tool(method, path, body, headers)
        call = path.rsplit("/", 1)[1]
        if method == "POST":
            self.got.append((call, body))
        if call in self.says:
            return self.says[call]
        if call == "page":
            return 200, self.page
        if call == "file":
            return 200, {"text": json.dumps({"key": body["return_key"], "region": body["region"], "level": body["level"]})}
        if call == "parse":
            return 200, self.at
        if call == "test":
            return 200, {"checks": self.checks}
        self.page.update(on=True, level=body["level"], account=self.at["account"], region_now=self.at["region"])
        return 200, {"saved": True}

    def calls(self) -> list[str]:
        return [c for c, _ in self.got]


def page_tool(w, pid: str = "ec2", steps: list[dict[str, Any]] | None = None) -> PageTool:
    tool = PageTool(w.install(pid, steps if steps is not None else [step("turn-on")]))
    w.transport.tools[pid] = tool
    return tool


@pytest.fixture()
def ec2(world):  # noqa: F811
    tool = page_tool(world)
    world.sign_in()
    return world, tool


def press(w, action: str, status: int = 200, url: str = URL, **values: Any) -> dict[str, Any]:
    r = w.client.post(url, json={"action": action, "input": values})
    assert r.status_code == status, r.text
    return r.json()


def look(w, url: str = URL) -> dict[str, Any]:
    r = w.client.get(url)
    assert r.status_code == 200, r.text
    return r.json()


def to_aws(w, url: str = URL) -> str:
    """Steps 1 to 5 and the download; the return key in the file."""
    press(w, "start", url=url)
    press(w, "read", url=url)
    press(w, "level", level="look", url=url)
    press(w, "account", path="have", url=url)
    press(w, "region", region="eu-west-1", url=url)
    r = w.client.get(url + "/file")
    assert r.status_code == 200, r.text
    return r.json()["key"]


def back(w, key: str, value: str = VALUE):
    return w.client.get(f"/setup/aws?key={quote(key)}&from={quote(value)}", follow_redirects=False)


# ------------------------------------------------------------------ the whole way


def test_the_seven_steps_from_off_to_on(ec2):
    w, tool = ec2
    assert w.client.get("/api/v1/setup/tools").json() == {"tools": {"ec2": {"on": False, "name": "Amazon EC2"}}, "runs": True,
                                                            "picked": None, "next": None, "first_setup": False}
    assert look(w)["state"]["begun"] is False
    key = to_aws(w)
    s = look(w)["state"]
    assert (s["step"], s["got"], s["region"], s["level"]) == (5, True, "eu-west-1", "look")
    assert key not in json.dumps(look(w))
    assert press(w, "open")["open"] == ("https://eu-west-1.console.aws.amazon.com/cloudformation/home?region=eu-west-1"
                                        "#/stacks/create/template?stackName=tidewater-ec2")
    assert back(w, key).headers["location"] == "/app/tools/ec2/setup"
    seen = json.dumps(look(w))
    assert look(w)["state"]["step"] == 6 and look(w)["state"]["account"] == ONE and VALUE not in seen
    assert tool.calls() == ["file", "parse"]                     # the link alone tests nothing
    done = press(w, "connect", account=ONE)
    assert done["page"]["on"] is True and done["state"]["done"] is True and done["state"]["step"] == 7
    assert done["state"]["account"] == ONE and [c["ok"] for c in done["state"]["checks"]] == [True, None]
    assert tool.calls() == ["file", "parse", "test", "save"]
    assert VALUE not in (w.data / T.FILE).read_text()            # nothing AWS sent is kept once the tool has it
    assert w.client.get("/api/v1/setup/tools").json()["tools"]["ec2"] == {"on": True, "name": "Amazon EC2"}
    assert press(w, "leave")["state"]["begun"] is False


def test_the_file_is_a_download_with_the_answers_and_the_tools_own_name(ec2):
    w, tool = ec2
    assert w.client.get(URL + "/file").status_code == 409        # not before step 5
    to_aws(w)
    r = w.client.get(URL + "/file")
    assert r.headers["content-disposition"] == 'attachment; filename="tidewater-ec2-setup.json"'
    assert r.headers["cache-control"] == "no-store"
    first, second = (b for c, b in tool.got if c == "file")
    assert first == second == {"level": "look", "region": "eu-west-1", "address": "https://console.test",
                               "return_key": first["return_key"], "change": False}


def test_no_step_opens_before_the_ones_before_it(ec2):
    w, tool = ec2
    press(w, "read", 409)                                          # not begun
    press(w, "start")
    for action, values in (("level", {"level": "look"}), ("account", {"path": "have"}), ("region", {"region": "eu-west-1"}),
                           ("open", {}), ("returned", {"value": VALUE}), ("connect", {"account": ONE}), ("go", {"step": 5})):
        press(w, action, 409, **values)
    press(w, "go", 422, step=8)
    press(w, "go", 422, step="2")
    press(w, "sideways", 422)
    press(w, "read")
    press(w, "level", 422, level="everything")
    press(w, "level", level="look")
    press(w, "account", 422, path="new")
    press(w, "account", path="none")
    press(w, "region", 422, region="mars-1")
    press(w, "region", region="us-east-1")
    assert press(w, "open")["open"]                                # AWS's page is always there; its answer needs the file
    assert press(w, "go", step=2)["state"]["step"] == 2            # Back keeps the answers
    assert tool.calls() == []


# ------------------------------------------------------------------ any order, half-way, one tool apart from another


def test_one_tool_half_way_holds_up_no_other(ec2):
    w, _ = ec2
    redshift = page_tool(w, "redshift")
    other = "/api/v1/setup/tools/redshift"
    to_aws(w)
    key = to_aws(w, other)
    assert back(w, key).headers["location"] == "/app/tools/redshift/setup"
    assert press(w, "connect", account=ONE, url=other)["page"]["on"] is True
    assert redshift.page["on"] is True
    tools = w.client.get("/api/v1/setup/tools").json()["tools"]
    assert tools["ec2"]["step"] == 5 and "step" not in tools["redshift"]


def test_left_half_way_the_place_is_kept_and_the_link_still_works(ec2):
    w, _ = ec2
    key = to_aws(w)
    assert press(w, "leave")["state"]["step"] == 5
    assert press(w, "start")["state"]["step"] == 5                 # Carry on
    assert back(w, key).headers["location"] == "/app/tools/ec2/setup"
    assert press(w, "again")["state"] | {"begun": True, "step": 1, "level": "", "back": False} == look(w)["state"]
    assert back(w, key).headers["location"] == "/app/first-run"    # Start again: the earlier file leads nowhere


def test_another_region_or_level_makes_a_new_key(ec2):
    w, _ = ec2
    first = to_aws(w)
    press(w, "region", region="eu-west-1")
    assert look(w)["state"]["got"] is True                         # the same answer changes nothing
    press(w, "region", region="us-east-2")
    assert look(w)["state"]["got"] is False
    second = w.client.get(URL + "/file").json()["key"]
    press(w, "level", level="basic")
    third = w.client.get(URL + "/file").json()["key"]
    assert len({first, second, third}) == 3
    back(w, first)
    assert look(w)["state"]["back"] is False


# ------------------------------------------------------------------ back from AWS: the whole account number


@pytest.mark.parametrize("sent", [{}, {"account": ONE[-4:]}, {"digits": ONE[-4:]}, {"account": TWO}, {"account": 111122223333}])
def test_the_link_shows_its_account_and_only_the_yes_to_it_tests(ec2, sent):
    w, tool = ec2
    back(w, to_aws(w))
    s = look(w)["state"]
    assert s["account"] == ONE and "account_checked" not in s
    assert press(w, "connect", 409, **sent)["error"] == NOT_SEEN    # not a yes to the account the page showed
    assert "test" not in tool.calls()
    assert press(w, "connect", account=ONE)["state"]["done"] is True


def test_no_use_another_account_connects_nothing_and_ends_that_link(ec2):
    w, tool = ec2
    key = to_aws(w)
    back(w, key)
    doc = press(w, "other")
    assert doc["other_account"] == {"connected": ONE} and doc["other_stack"].endswith("filteringText=tidewater-ec2")
    assert (doc["state"]["step"], doc["state"]["back"], doc["state"]["got"], doc["state"]["region"]) == (5, False, False, "eu-west-1")
    back(w, key)
    assert look(w)["state"]["back"] is False and "test" not in tool.calls()
    assert w.client.get(URL + "/file").json()["key"] != key
    press(w, "other", 409)


@pytest.mark.parametrize("typed", [None, "", ONE[-4:], ONE + "1", "11112222333x", 111122223333])
def test_a_pasted_value_needs_the_twelve_digits_beside_it(ec2, typed):
    w, tool = ec2
    to_aws(w)
    assert look(w)["state"]["type_account"] is True
    r = press(w, "returned", 422, value=VALUE, account=typed)
    assert r["fields"] == {"account": TWELVE} and ONE not in json.dumps(r)
    s = look(w)
    assert s["state"]["back"] is False and ONE not in json.dumps(s) and VALUE not in (w.data / T.FILE).read_text()


def test_a_pasted_value_of_another_account_never_has_its_number_shown(ec2):
    w, tool = ec2
    to_aws(w)
    doc = press(w, "returned", value=VALUE, account=TWO)
    assert doc["other_account"] == {"entered": TWO} and doc["state"]["step"] == 5 and doc["state"]["back"] is False
    assert ONE not in json.dumps(doc) and ONE not in json.dumps(look(w))
    assert w.client.post(URL + "/use-account", json={"account": ONE}).status_code == 409
    kept = (w.data / T.FILE).read_text()
    assert ONE not in kept and TWO not in kept and VALUE not in kept
    press(w, "connect", 409, account=ONE)
    assert tool.calls() == ["file", "parse"]


def test_a_browser_cannot_say_that_a_pasted_value_came_by_the_link(ec2):
    w, _ = ec2
    to_aws(w)
    for more in ({"link": True}, {"pasted": False}):
        r = press(w, "returned", 422, value=VALUE, **more)
        assert ONE not in json.dumps(r) and ONE not in json.dumps(look(w))


def test_a_value_kept_by_an_earlier_version_is_as_if_pasted(ec2):
    w, tool = ec2
    back(w, to_aws(w))
    doc = json.loads((w.data / T.FILE).read_text())
    del doc["ec2"]["pasted"]
    (w.data / T.FILE).write_text(json.dumps(doc))
    assert ONE not in json.dumps(look(w))
    assert press(w, "connect", 422, account=ONE)["fields"] == {"account": TWELVE}
    assert look(w)["state"]["step"] == 5 and "test" not in tool.calls()


@pytest.mark.parametrize("value", ["", "AKIA" + "EXAMPLE" * 2 + "12", "two words", "x" * 601, "é"])
def test_a_value_that_is_none_never_reaches_the_tool(ec2, value):
    w, tool = ec2
    key = to_aws(w)
    assert back(w, key, value).headers["location"] == "/app/tools/ec2/setup#paste"
    assert "value" in press(w, "returned", 422, value=value)["fields"]
    assert "parse" not in tool.calls()


def test_the_paste_box_and_a_value_the_tool_does_not_know(ec2):
    w, tool = ec2
    to_aws(w)
    tool.says["parse"] = (422, {"error": "That is not the value from this stack."})
    r = press(w, "returned", 422, value=VALUE)
    assert r["fields"]["value"]
    tool.says.clear()
    assert press(w, "returned", value=f"  {VALUE} ", account="1111-2222 3333")["state"]["step"] == 6
    assert look(w)["state"]["account_checked"] is True             # typed beside it: no more questions
    assert press(w, "connect")["state"]["done"] is True


def test_only_the_owner_comes_back_from_aws(ec2):
    w, tool = ec2
    key = to_aws(w)
    w.sign_in("someone")
    assert back(w, key).headers["location"] == "/app/"
    w.client.cookies.clear()
    assert back(w, key).headers["location"].startswith("/signin/start")
    assert "parse" not in tool.calls()


# ------------------------------------------------------------------ AWS said no


def test_aws_said_no_saves_nothing_and_can_be_tried_again(ec2):
    w, tool = ec2
    back(w, to_aws(w))
    tool.checks = BAD
    r = press(w, "connect", account=ONE)
    s = r["state"]
    assert s["step"] == 7 and s["done"] is False and r["page"]["on"] is False
    assert s["checks"][0]["exact"] == "AccessDenied (example)" and s["tries"] == []
    assert "save" not in tool.calls()
    tool.checks = GOOD
    assert press(w, "connect")["state"]["done"] is True            # the yes is not asked again


@pytest.mark.parametrize("answer", [
    (200, {"checks": []}), (200, {"checks": [{"ok": "yes", "title": "T", "sentence": "S s"}]}), (200, []), (500, {"error": "x"}),
    (200, {"checks": [{"ok": None, "title": "T", "sentence": "Not tried."}]})])
def test_a_test_that_cannot_be_read_turns_nothing_on(ec2, answer):
    w, tool = ec2
    back(w, to_aws(w))
    tool.says["test"] = answer
    press(w, "connect", 502, account=ONE)
    assert "save" not in tool.calls() and look(w)["state"]["done"] is False


def test_a_save_that_fails_is_not_on(ec2):
    w, tool = ec2
    back(w, to_aws(w))
    tool.says["save"] = (200, {"saved": "maybe"})
    press(w, "connect", 502, account=ONE)
    s = look(w)
    assert s["page"]["on"] is False and s["state"]["done"] is False
    tool.says.clear()
    assert press(w, "connect")["state"]["done"] is True


# ------------------------------------------------------------------ changing what it may do


def on(w, tool: PageTool) -> None:
    tool.page.update(on=True, level="basic", account=ONE, region_now="eu-west-1")


def test_change_what_it_may_do(ec2):
    w, tool = ec2
    press(w, "change", 409)
    on(w, tool)
    press(w, "start", 409)
    s = press(w, "change")["state"]
    assert (s["change"], s["step"]) == (True, 2)
    press(w, "go", 409, step=4)
    assert press(w, "level", level="look")["state"]["step"] == 5
    key = w.client.get(URL + "/file").json()["key"]
    assert tool.got[-1][1]["change"] is True and tool.got[-1][1]["region"] == "eu-west-1"
    assert urlsplit(press(w, "open")["open"]).fragment == "/stacks?filteringText=tidewater-ec2"
    tool.at["account"] = TWO
    assert back(w, key).headers["location"].endswith("#paste")     # another account's stack is refused
    tool.at["account"] = ONE
    back(w, key)
    assert tool.page["level"] == "basic"                           # until save, as before
    assert press(w, "connect", account=ONE)["page"]["level"] == "look"


def test_a_change_asks_the_same_and_no_leaves_the_tool_as_it_is(ec2):
    w, tool = ec2
    on(w, tool)
    press(w, "change")
    press(w, "level", level="look")
    back(w, w.client.get(URL + "/file").json()["key"])
    press(w, "connect", 409)
    doc = press(w, "other")
    assert "other_account" not in doc and doc["state"]["step"] == 5 and doc["page"]["level"] == "basic"
    w.client.get(URL + "/file")
    assert press(w, "returned", 422, value=VALUE)["fields"] == {"account": TWELVE}
    press(w, "returned", value=VALUE, account=ONE)
    assert press(w, "connect")["page"]["level"] == "look"


def test_a_change_that_is_left_is_forgotten(ec2):
    w, tool = ec2
    on(w, tool)
    press(w, "change")
    assert press(w, "leave")["state"]["begun"] is False


def test_the_level_in_the_value_wins(ec2):
    w, tool = ec2
    tool.at["level"] = "basic"
    back(w, to_aws(w))
    assert press(w, "connect", account=ONE)["state"]["level"] == "basic"
    assert tool.got[-1] == ("save", {"value": VALUE, "level": "basic"})


def test_disconnected_or_turned_on_elsewhere_ends_what_was_kept(ec2):
    w, tool = ec2
    to_aws(w)
    on(w, tool)                                                     # through the older setup, say
    assert look(w)["state"]["begun"] is False
    tool.page = json.loads(json.dumps(PAGE))
    back(w, to_aws(w))
    press(w, "connect", account=ONE)
    tool.page = json.loads(json.dumps(PAGE))                        # disconnected in Settings
    assert look(w)["state"]["begun"] is False


# ------------------------------------------------------------------ what is known, older tools, who may


def test_the_known_account_and_region_come_in_at_their_steps_only(ec2):
    w, tool = ec2
    stands(add(w, "buckets", "aws-connect"))
    press(w, "start")
    assert "known" not in press(w, "read")
    assert press(w, "level", level="look")["known"] == {"account": ONE, "region": "eu-west-1", "tool": "s3", "name": "Buckets"}
    assert press(w, "account", path="have")["known"]["region"] == "eu-west-1"
    assert press(w, "region", region="us-west-2")["state"]["region"] == "us-west-2"   # it may be changed
    assert ONE not in json.dumps(tool.got)


# ------------------------------------------------------------------ one Tidewater, one AWS account


@pytest.mark.parametrize("way", ["link", "paste"])
def test_a_later_tool_made_in_another_account_is_not_connected_and_nothing_is_kept(ec2, way):
    w, tool = ec2
    stands(add(w, "buckets", "aws-connect"))                        # in ONE
    tool.at["account"] = TWO
    key = to_aws(w)
    assert "type_account" not in look(w)["state"]                   # there is an account to compare with: no number is asked for
    if way == "link":
        assert back(w, key).headers["location"] == "/app/tools/ec2/setup#other-account"
    else:
        press(w, "returned", value=VALUE)
    doc = look(w)
    assert doc["other_account"] == {"entered": ONE, "fixed": True, **({"connected": TWO} if way == "link" else {})}
    assert (TWO in json.dumps(doc)) is (way == "link")
    assert (doc["state"]["step"], doc["state"]["back"], doc["state"]["got"]) == (5, False, False)
    assert w.client.post(URL + "/use-account", json={"account": TWO}).status_code == 409   # no other account is offered
    assert look(w)["other_account"]["entered"] == ONE
    back(w, key)                                                    # the file used there no longer leads here
    assert look(w)["state"]["back"] is False and set(tool.calls()) == {"file", "parse"}
    assert VALUE not in (w.data / "tool-page.json").read_text() and key not in (w.data / "tool-page.json").read_text()
    # A new file, in the right account.
    tool.at["account"] = ONE
    new = w.client.get(URL + "/file").json()["key"]
    assert new != key and back(w, new).headers["location"] == "/app/tools/ec2/setup"
    assert look(w)["state"]["account_checked"] is True
    assert press(w, "connect")["state"]["done"] is True             # nobody is asked


def test_a_later_tools_pasted_value_needs_no_number(ec2):
    w, tool = ec2
    stands(add(w, "buckets", "aws-connect"))
    to_aws(w)
    assert press(w, "returned", value=VALUE)["state"]["account_checked"] is True
    assert press(w, "connect")["page"]["on"] is True
    assert dict(tool.got)["save"]["account"] == ONE                 # the tool is told which account it has to be


def test_another_tool_connected_on_the_way_decides_the_account(ec2):
    w, tool = ec2
    s3 = add(w, "buckets", "aws-connect")
    key = to_aws(w)
    back(w, key)
    assert look(w)["state"]["account"] == ONE
    stands(s3, TWO)
    assert press(w, "connect", account=ONE)["other_account"] == {"entered": TWO, "connected": ONE, "fixed": True}
    assert "test" not in tool.calls()


def test_tools_in_two_accounts_go_on_and_a_new_one_goes_to_the_first(ec2):
    w, _ = ec2
    stands(add(w, "buckets", "aws-connect"), TWO)
    stands(add(w, "redshift"), ONE)
    w.client.post("/api/v1/setup/tools", json={"picked": ["redshift", "buckets"]})
    press(w, "start"), press(w, "read")
    assert press(w, "level", level="look")["known"]["account"] == ONE


def test_a_tool_that_cannot_say_where_it_is_leaves_the_account_confirmed_last(ec2):
    w, tool = ec2
    s3 = add(w, "buckets", "aws-connect")
    s3.answers["where"] = [(500, {"error": "made up"})]
    w.app.state.tool_steps.check.confirm(TWO)
    key = to_aws(w)
    back(w, key)
    assert look(w)["other_account"] == {"entered": TWO, "connected": ONE, "fixed": True} and "test" not in tool.calls()


def test_step_four_takes_every_region_of_connect_aws_and_one_in_use_that_is_not_in_the_list(ec2):
    w, _ = ec2
    for action, values in (("start", {}), ("read", {}), ("level", {"level": "look"}), ("account", {"path": "have"})):
        press(w, action, **values)
    for region in [*REGIONS, "sa-west-1"]:
        assert press(w, "region", region=region)["state"]["region"] == region
        press(w, "go", step=4)
    for bad in ("cn-north-1", "us-gov-west-1", "", None, ["us-east-1"], {}):
        press(w, "region", 422, region=bad)


def test_a_tool_with_a_page_is_left_out_of_the_older_setup_and_the_older_ones_stay(ec2):
    w, _ = ec2
    w.install("minio", [step("address")])
    assert [(s["tool"], s["id"]) for s in state(w)["steps"]] == [("minio", "address")]
    assert w.client.get("/api/v1/setup/tools/minio").status_code == 404
    assert "minio" not in w.client.get("/api/v1/setup/tools").json()["tools"]
    listed = {p["id"]: p for p in w.client.get("/api/v1/plugins").json()["plugins"]}
    assert listed["ec2"]["setup_page"] is True and "setup_page" not in listed["minio"]


def test_only_the_owner_runs_it_and_others_learn_no_account(ec2):
    w, tool = ec2
    on(w, tool)
    w.sign_in("someone")
    r = look(w)
    assert r["runs"] is False and r["state"] is None and ONE not in json.dumps(r)
    press(w, "change", 403)
    assert w.client.get(URL + "/file").status_code == 403
    w.client.cookies.clear()
    assert w.client.get(URL).status_code == 401 and w.client.get("/api/v1/setup/tools").status_code == 401


def test_the_stack_of_ledgers_early_try_is_named_to_an_admin_only_where_that_try_was_and_is_gone(ec2, tmp_path, monkeypatch):
    w, _ = ec2
    page_tool(w, "ledger")
    at, rows = "/api/v1/setup/tools/ledger", lambda: w.client.get("/api/v1/setup/tools").json()["tools"]
    monkeypatch.setattr(ledger, "OLD_DATA", tmp_path / "early")
    assert "old_stack" not in look(w, at) and not any("old_stack" in r for r in rows().values())
    (tmp_path / "early").mkdir()
    assert look(w, at)["old_stack"] == rows()["ledger"]["old_stack"] == "tidewater-costs"
    assert "old_stack" not in look(w) and "old_stack" not in rows()["ec2"]
    page_tool(w, "costs")      # it is still installed: its stack may be in use
    assert "old_stack" not in look(w, at) and "old_stack" not in rows()["ledger"]


def test_a_tools_page_is_for_admins_only(ec2):
    w, tool = ec2
    for one in (tool, page_tool(w, "ledger")):
        one.tool.manifest["tabs"] = [{"key": "list", "label": "List", "who": ["everyone"], "page": {"kind": "summary", "source": "/v1/pages/list"}}]
    on(w, tool)
    w.sign_in("hana", ())
    assert w.client.get(URL).status_code == 401  # no sign-in counts for who is no admin
    w.app.state.people.lands = lambda groups, on: "self-service"  # and with one the address refuses by itself
    assert w.client.get("/api/v1/setup/tools").status_code == 403
    assert w.client.get(URL).status_code == 404 and w.client.get("/api/v1/setup/tools/ledger").status_code == 404


def test_before_the_owner_exists_nothing_answers(ec2):
    w, _ = ec2
    w.owner.now = "setup-code"
    assert w.client.get(URL).status_code == 409 and w.client.get("/api/v1/setup/tools").status_code == 409


@pytest.mark.parametrize("change", [
    {"on": "yes"}, {"name": ""}, {"things": None}, {"levels": []}, {"levels": PAGE["levels"] + [PAGE["levels"][0]]},
    {"levels": [{**x, "suggested": True} for x in PAGE["levels"]]}, {"does": {}}, {"does": {**PAGE["does"], "made": [{"what": "x"}]}},
    {"does": {**PAGE["does"], "can": [{"title": "only"}]}}, {"stack": "a b"}, {"file": "../setup.json"}, {"file": "setup.exe"}])
def test_a_page_that_breaks_a_rule_is_not_half_drawn(ec2, change):
    w, tool = ec2
    tool.page.update(change)
    r = w.client.get(URL)
    assert r.status_code == 502 and "Nothing was turned on" in r.json()["error"]
    assert w.client.get("/api/v1/setup/tools").json()["tools"]["ec2"] == {"on": None}
    press(w, "start", 502)


def test_a_line_that_says_it_all_in_its_title_and_a_longer_monthly_cost_are_kept():
    """As Amazon Bedrock sends them (2026-12-28)."""
    does = {**PAGE["does"], "cannot": [{"title": "Train a model", "text": ""}], "monthly": "About $0.30, and 1 cent for every 1,000 numbers it reads about use"}
    page = T.clean_page({**PAGE, "does": does})
    assert page["does"]["cannot"] == does["cannot"] and page["does"]["monthly"] == does["monthly"]


def test_the_rules_keep_their_lines_and_unknown_keys_are_dropped():
    page = T.clean_page({**PAGE, "surprise": 1})
    assert page["does"]["rules"] == "{\n  exact\n}" and "surprise" not in page
    assert "account" not in T.clean_page({**PAGE, "account": ONE})   # only with on: true


def test_a_state_file_that_cannot_be_used_is_a_new_start(ec2):
    w, _ = ec2
    to_aws(w)
    f = w.data / T.FILE
    assert f.stat().st_mode & 0o777 == 0o600
    doc = json.loads(f.read_text())
    doc["ec2"].update(step=7, level=3)
    f.write_text(json.dumps(doc))
    assert look(w)["state"]["step"] == 2                             # no further than what is answered
    f.write_text("not json")
    assert look(w)["state"]["begun"] is False


def test_the_aws_address_carries_no_answer():
    assert parse_qs(urlsplit(T.aws_page("us-east-1", "tidewater-ec2", False)).query) == {"region": ["us-east-1"]}
