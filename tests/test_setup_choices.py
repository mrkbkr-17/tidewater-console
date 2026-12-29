"""The first setup's choices in one place (setup_choices/): what is kept, what is read from where it already is, and the confirmation.

Offline: made-up tools served in process, as in test_tool_steps.py; the account numbers are AWS's documentation ones.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from test_known_user import WHERE, stands  # noqa: F401
from test_signin_choice import CHOICE, World
from test_tool_page import ONE, page_tool, press, to_aws
from test_tool_steps import step, world  # noqa: F401
from tidewater_console.firstrun import kdf
from tidewater_console.firstrun.progress import SIGNIN_CHOSEN, TOOLS_CHOSEN

URL = "/api/v1/setup/choices"
TOOLS = "/api/v1/setup/tools"
EMPTY = {"level": None, "region": None, "account": None, "on": False}


def get(w) -> dict[str, Any]:
    r = w.client.get(URL)
    assert r.status_code == 200, r.text
    return r.json()


def patch(w, status: int = 200, **body: Any) -> dict[str, Any]:
    r = w.client.patch(URL, json=body)
    assert r.status_code == status, r.text
    return r.json()


def confirm(w, mark: Any = None, status: int = 200) -> dict[str, Any]:
    r = w.client.post(URL + "/confirm", json={"mark": get(w)["mark"] if mark is None else mark})
    assert r.status_code == status, r.text
    return r.json()


@pytest.fixture()
def w(world):  # noqa: F811
    """No tool is installed; the facts of two are known."""
    world.data.mkdir(exist_ok=True)
    world.sign_in()
    world.facts = [{"id": "s3", "levels": []}, {"id": "ec2", "levels": [{"value": "look"}, {"value": "basic"}], "can": ["See servers"]}]
    world.app.state.setup_choices.facts = lambda person: world.facts
    return world


def all_chosen(w) -> dict[str, Any]:
    return patch(w, tools=["s3", "ec2"], signin="admin", each={"s3": {"region": "us-east-1"}, "ec2": {"level": "look", "region": "eu-west-1"}})


def test_nothing_chosen_yet(w):
    doc = get(w)
    assert {k: v for k, v in doc.items() if k != "mark"} == {
        "v": 1, "admin": "Owner", "tools": [], "signin": None, "signin_fixed": False, "each": {}, "confirmed": None,
        "begun": False, "again": [], "later": False}


def test_the_choices_are_kept_in_one_owner_only_file_and_the_mark_changes_each_time(w):
    marks = [get(w)["mark"]]
    for body in ({"tools": ["s3", "ec2"]}, {"signin": "aws"}, {"each": {"ec2": {"level": "look"}}}, {"each": {"ec2": {"region": "eu-west-1"}}}):
        marks.append(patch(w, **body)["mark"])
    assert len(set(marks)) == 5
    doc = get(w)
    assert (doc["tools"], doc["signin"], doc["each"]) == (["s3", "ec2"], "aws", {"s3": EMPTY, "ec2": {**EMPTY, "level": "look", "region": "eu-west-1"}})
    f = w.data / "setup-tools.json"
    assert f.stat().st_mode & 0o077 == 0 and json.loads(f.read_text())["picked"] == ["s3", "ec2"]
    assert not (w.data / "signin-choice.json").exists()   # only chosen: nothing is switched on


def test_picked_tools_stay_picked_while_they_are_not_installed_also_for_the_older_pages(w):
    patch(w, tools=["ec2", "s3"])
    assert w.client.get(TOOLS).json()["picked"] == ["ec2", "s3"]
    page_tool(w)
    assert w.client.get(TOOLS).json()["next"] == "ec2"
    assert w.client.post(TOOLS, json={"picked": ["ec2", "s3"]}).status_code == 200
    assert get(w)["tools"] == ["ec2", "s3"]
    w.remove("ec2")   # it was there and was taken off
    assert get(w)["tools"] == ["s3"]


@pytest.mark.parametrize("body", [
    {}, {"account": ONE}, {"admin": "x"}, {"confirmed": "now"}, {"tools": "s3"}, {"tools": ["s3", "s3"]}, {"tools": ["nothing"]}, {"tools": [5]}, {"signin": "google"},
    {"signin": None}, {"signin": ["aws"]}, {"each": []}, {"each": {"redshift": {"region": "us-east-1"}}}, {"each": {"ec2": {}}},
    {"each": {"ec2": {"level": "all"}}}, {"each": {"ec2": {"level": ["look"]}}}, {"each": {"s3": {"level": "look"}}},
    {"each": {"ec2": {"region": "mars-1"}}}, {"each": {"ec2": {"region": "cn-north-1"}}}, {"each": {"ec2": {"region": ["us-east-1"]}}},
    {"each": {"ec2": {"account": ONE}}}, {"each": {"ec2": {"on": True}}},
    {"tools": ["s3"], "signin": "aws", "each": {"s3": {"region": "nowhere"}}}])
def test_only_what_is_on_the_lists_is_taken_and_all_or_nothing(w, body):
    before = patch(w, tools=["ec2", "s3"])
    patch(w, 422, **body)
    assert get(w) == before


def test_confirming_exactly_what_was_shown(w):
    old = get(w)["mark"]
    all_chosen(w)
    assert confirm(w, old, 409)["why"] == "changed"
    for bad in (5, "", ["x"]):
        confirm(w, bad, 409)
    done = confirm(w)
    assert done["confirmed"].endswith("Z") and get(w) == done and confirm(w) == done   # pressed twice: the same


@pytest.mark.parametrize("change", [{"tools": ["s3"]}, {"signin": "aws"}, {"each": {"ec2": {"level": "basic"}}}, {"each": {"s3": {"region": "eu-west-1"}}}])
def test_a_change_takes_the_confirmation_back_and_the_same_again_does_not(w, change):
    all_chosen(w)
    done = confirm(w)
    assert all_chosen(w) == done
    assert patch(w, **change)["confirmed"] is None
    assert all_chosen(w)["confirmed"] is None   # back to what it was: asked again all the same


def test_what_is_missing_is_named_and_nothing_is_confirmed(w):
    assert set(confirm(w, status=422)["fields"]) == {"tools", "signin"}
    patch(w, tools=["s3", "ec2"])
    assert set(confirm(w, status=422)["fields"]) == {"signin", "each.s3.region", "each.ec2.level", "each.ec2.region"}
    assert get(w)["confirmed"] is None


def test_no_tool_can_be_confirmed_too_and_ends_that_part(w):
    setup = w.app.state.tool_steps.progress.setup
    patch(w, tools=[], signin="admin")
    assert not setup.done(TOOLS_CHOSEN)
    assert confirm(w)["confirmed"] and setup.done(TOOLS_CHOSEN)


def test_the_installer_is_told_the_confirmed_tools(w):
    choices = w.app.state.setup_choices
    all_chosen(w)
    assert choices.confirmed_tools() == []
    confirm(w)
    assert choices.confirmed_tools() == ["s3", "ec2"]
    patch(w, signin="aws")
    assert choices.confirmed_tools() == []


def test_a_tool_that_says_more_than_was_shown_is_confirmed_again(w):
    old = all_chosen(w)["mark"]
    w.facts[1] = {**w.facts[1], "can": ["See servers", "Remove servers"]}
    assert confirm(w, old, 409)["why"] == "changed"
    assert confirm(w)["confirmed"]
    w.facts[1] = {**w.facts[1], "can": ["Everything"]}   # its own page, once it is installed
    assert get(w)["confirmed"] is None


def test_without_the_facts_the_consoles_own_list_of_tools_counts(w):
    w.app.state.setup_choices.facts = None
    assert patch(w, tools=["s3", "redshift"])["tools"] == ["s3", "redshift"]
    patch(w, 422, tools=["catalog"])
    assert patch(w, tools=["ledger"])["tools"] == ["ledger"]
    page_tool(w)
    assert patch(w, tools=["ec2"], each={"ec2": {"level": "look"}})["each"]["ec2"]["level"] == "look"


def test_s3_stays_confirmed_once_its_package_plugs_in_under_its_own_id(w):
    patch(w, tools=["s3"], signin="admin", each={"s3": {"region": "us-east-1"}})
    at = confirm(w)["confirmed"]
    page_tool(w, "buckets")   # as the real package does
    assert (get(w)["tools"], get(w)["confirmed"]) == (["s3"], at)
    r = w.client.post(TOOLS, json={"picked": ["buckets"]})   # the page tells it by the tool's own id
    assert r.status_code == 200 and (r.json()["picked"], r.json()["next"]) == (["buckets"], "buckets")
    doc = get(w)
    assert (doc["tools"], doc["confirmed"], doc["each"]["s3"]["region"]) == (["s3"], at, "us-east-1")
    assert w.app.state.setup_choices.refusal("buckets", {"id": "owner", "name": "Owner", "roles": ["tidewater_admin"], "groups": []}) == ""
    w.remove("buckets")
    assert get(w)["tools"] == []


def test_nothing_changes_while_tools_are_being_installed(w):
    before = all_chosen(w)
    w.app.state.setup_choices.installing = lambda: True
    assert patch(w, 409, signin="aws")["why"] == "installing"
    assert get(w) == before


def test_a_tool_that_is_on_says_it_all_itself_and_the_rest_stays_confirmed(w):
    tool = page_tool(w)
    all_chosen(w)
    at = confirm(w)["confirmed"]
    tool.page.update(on=True, level="basic", account=ONE, region_now="us-west-2")
    doc = get(w)
    assert doc["each"]["ec2"] == {"level": "basic", "region": "us-west-2", "account": ONE, "on": True} and doc["confirmed"] == at
    assert patch(w, 409, each={"ec2": {"level": "look"}})["why"] == "on"
    assert patch(w, tools=["s3"])["tools"] == ["ec2", "s3"]   # one that is on is not taken away here
    assert get(w)["confirmed"] == at
    assert patch(w, each={"s3": {"region": "eu-west-1"}})["confirmed"] is None


def test_a_setup_under_way_has_the_choice_and_a_change_ends_it(w):
    page_tool(w)
    all_chosen(w)
    confirm(w)
    press(w, "first", level="look", region="eu-west-1")
    assert get(w)["confirmed"]
    press(w, "first", level="basic", region="eu-west-1")   # changed on the tool's own page
    doc = get(w)
    assert doc["each"]["ec2"]["level"] == "basic" and doc["confirmed"] is None
    assert patch(w, each={"ec2": {"region": "us-west-2"}})["each"]["ec2"] == {**EMPTY, "level": "basic", "region": "us-west-2"}
    assert w.app.state.tool_steps.pages.state("ec2")["begun"] is False


def test_a_setup_file_from_before_a_change_leads_nowhere(w):
    page_tool(w)
    patch(w, tools=["ec2"])
    key = to_aws(w)
    pages = w.app.state.tool_steps.pages
    assert pages.whose(pages.state("ec2")["return_key"]) == "ec2", key
    was = pages.state("ec2")["return_key"]
    level = get(w)["each"]["ec2"]["level"]
    patch(w, each={"ec2": {"level": "look" if level == "basic" else "basic"}})
    assert pages.whose(was) is None


@pytest.mark.parametrize("left", [["s3"], []])
def test_an_installed_tool_can_be_unticked_before_aws_has_it(w, left):
    page_tool(w)
    all_chosen(w)
    confirm(w)
    to_aws(w)
    pages = w.app.state.tool_steps.pages
    was = pages.state("ec2")["return_key"]
    assert was and get(w)["confirmed"]
    doc = patch(w, tools=left)
    assert doc["tools"] == left and set(doc["each"]) == set(left) and doc["confirmed"] is None      # it is asked again
    assert pages.whose(was) is None and pages.state("ec2")["begun"] is False
    kept = json.loads((w.data / "setup-tools.json").read_text())
    assert kept["waiting"] == left and set(kept["each"]) == set(left)
    assert confirm(w)["confirmed"] and w.app.state.setup_choices.confirmed_tools() == left
    assert w.app.state.tool_steps.registry.get("ec2") is not None                                   # still installed, and not connected
    assert w.app.state.tool_steps.progress.setup.done(TOOLS_CHOSEN) is (not left)


def test_a_tool_whose_setup_file_was_used_in_aws_is_not_unticked(w):
    page_tool(w)
    patch(w, tools=["ec2"])
    to_aws(w)
    press(w, "returned", value="tidewater-ec2:1:made-up", account=ONE)
    assert patch(w, 409, tools=[])["error"].startswith("The setup file was already used in AWS")
    assert get(w)["tools"] == ["ec2"] and w.app.state.tool_steps.pages.state("ec2")["begun"]


def test_a_console_set_up_before_this_shows_its_tools_and_their_account(w):
    s3 = w.install("s3", [step("aws-connect")])
    stands(s3)
    w.app.state.tool_steps.progress.set("s3", "aws-connect", "done")
    doc = get(w)
    assert doc["tools"] == ["s3"] and doc["each"]["s3"] == {"level": None, "region": "eu-west-1", "account": ONE, "on": True}
    assert patch(w, 409, each={"s3": {"region": "us-east-1"}})["why"] == "on"


def test_s3_half_way_on_the_older_pages_keeps_its_region_until_it_is_changed(w):
    w.install("s3", [step("aws-connect")])
    patch(w, tools=["s3"])
    connect = w.app.state.tool_steps.connect
    connect.act("s3/aws-connect", "choose", {"path": "have"})
    assert get(w)["each"]["s3"]["region"] is None   # the one filled in beforehand is nobody's choice
    s = connect.state("s3/aws-connect")
    connect._keep("s3/aws-connect", {**s, "detailed": True, "region": "eu-west-1"})
    assert get(w)["each"]["s3"]["region"] == "eu-west-1"
    assert patch(w, each={"s3": {"region": "us-west-2"}})["each"]["s3"]["region"] == "us-west-2"
    assert not connect.begun("s3/aws-connect")


def test_a_file_of_the_older_kind_and_a_damaged_one(w):
    f = w.data / "setup-tools.json"
    page_tool(w)
    f.write_text('{"v":1,"picked":["ec2"]}')
    f.chmod(0o600)
    assert get(w)["tools"] == ["ec2"]
    f.write_text('{"v":1,"picked":["ec2"],"each":5,"waiting":"x","signin":7,"confirmed":{"at":1}}')
    assert get(w)["each"] == {"ec2": EMPTY} and get(w)["signin"] is None
    f.write_text("{")
    assert get(w)["tools"] == []
    assert patch(w, tools=["ec2"])["tools"] == ["ec2"]


def test_an_admin_only_and_only_from_the_consoles_own_pages(w):
    w.sign_in("sam", ())
    assert (w.client.get(URL).status_code, w.client.patch(URL, json={"tools": []}).status_code,
            w.client.post(URL + "/confirm", json={"mark": "x"}).status_code) == (401, 401, 401)   # no admin: as good as not signed in
    w.client.cookies.clear()
    assert w.client.get(URL).status_code == 401
    w.sign_in()
    assert w.client.patch(URL, json={"tools": []}, headers={"origin": "https://other.test"}).status_code == 403
    assert w.client.patch(URL, content="[]", headers={"content-type": "application/json"}).status_code == 422


def test_a_choice_that_cannot_be_saved_changes_nothing(w, monkeypatch):
    before = patch(w, tools=["s3"])

    def full(*_: Any) -> None:
        raise OSError(28, "No space left on device")
    with monkeypatch.context() as m:
        m.setattr("tidewater_console.tool_steps.picked.state.write", full)
        assert patch(w, 500, signin="aws")["error"] == "Tidewater could not save this on the computer it runs on. Try again."
    assert get(w) == before


# ------------------------------------------------------------------ with the real sign-in


@pytest.fixture()
def real(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    return World(tmp_path)


def test_the_choice_of_sign_in_moves_when_it_is_made_so_and_holds_over_a_restart(real):
    c = real.make_owner()
    assert c.get(URL).json()["admin"] == "Sam" and c.get(URL).json()["signin"] is None
    assert c.patch(URL, json={"signin": "aws"}).json()["signin"] == "aws"
    assert c.get(CHOICE).json()["choice"] is None and c.get(CHOICE).json()["first_setup"] is True   # nothing happened yet
    real.start()
    c = real.by_password()
    assert c.get(URL).json()["signin"] == "aws"
    assert c.post(CHOICE, json={"choice": "password"}).status_code == 200
    assert "signin" not in json.loads((real.folder / "setup-tools.json").read_text())
    assert c.get(URL).json()["signin"] == "admin"
    assert real.app.state.first_run.progress.done(SIGNIN_CHOSEN)


def test_with_aws_sign_in_on_it_is_shown_and_not_changed_here(real):
    c = real.make_owner()
    c.patch(URL, json={"signin": "admin"})
    real.turn_on_aws(c)
    assert c.get(URL).json()["signin"] == "aws"
    r = c.patch(URL, json={"signin": "admin"})
    assert r.status_code == 409 and r.json()["why"] == "on"
    assert real.app.state.first_run.slot.provider is not None
    assert c.patch(URL, json={"signin": "aws"}).status_code == 200


def test_no_secret_is_in_the_answer(real):
    c = real.make_owner()
    from test_signin_choice import PASSWORD
    c.patch(URL, json={"tools": [], "signin": "admin"})
    assert set(c.get(URL).json()) == {"v", "mark", "admin", "tools", "signin", "signin_fixed", "each", "confirmed", "begun", "again", "later"}
    assert PASSWORD not in c.get(URL).text
