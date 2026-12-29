"""A settings page the tool sends itself (contract section 5, "A settings page the tool sends") and a tab's old keys: the route, who may
read it, an older tool without one, and the sample's made-up page in its three states."""

from __future__ import annotations

import pytest

from test_plugins import get, world  # noqa: F401  (the fixture)
from test_sample_mode import signed_in, tool

from tidewater_console import sample
from tidewater_console.plugins.registry import check_manifest

PATH = "/api/v1/plugins/lamps/settings-page"


def manifest(**more):
    return {**sample.Lamps().manifest("http://lamps.test"), **more}


def test_the_manifest_mark_and_a_tabs_old_keys_are_kept_and_odd_ones_passed_over():
    m = manifest()
    m["tabs"][0]["was"] = ["bulbs", "bulbs", 4, "Not A Key", None]
    out, problems = check_manifest(m, "lamps")
    assert problems == [] and out["settings_page"] is True and out["tabs"][0]["was"] == ["bulbs"]
    assert "was" not in out["tabs"][1]
    for odd in ("yes", 1, None, {}):
        out, problems = check_manifest(manifest(settings_page=odd), "lamps")
        assert problems == [] and "settings_page" not in out
    m["tabs"][0]["was"] = "bulbs"
    out, problems = check_manifest(m, "lamps")
    assert problems == [] and "was" not in out["tabs"][0]


def test_the_list_says_which_tools_have_only_a_page_of_their_own_and_those_answer_404_for_settings(tmp_path):
    c = signed_in(tmp_path)
    tools = [p for p in c.get("/api/v1/plugins").json()["plugins"] if p.get("settings")]
    only = {p["id"] for p in tools if p.get("only_own_page")}
    assert only and "lamps" not in only  # Lamps describes settings and sends a page too
    for p in tools:
        got = c.get(f"/api/v1/plugins/{p['id']}/settings").status_code
        assert got == (404 if p["id"] in only else 200), p["id"]


def test_the_page_comes_through_the_console_for_the_team_only(tmp_path):
    c = signed_in(tmp_path)
    lamps = next(p for p in c.get("/api/v1/plugins").json()["plugins"] if p["id"] == "lamps")
    assert lamps["settings"] is True and lamps["settings_page"] is True
    doc = c.get(PATH).json()
    assert doc["kind"] == "settings" and doc["state"] == "on" and len(doc["apps"]["rows"]) == 25 and doc["apps"]["pages"] == 3
    found = c.get(PATH + "?q=attic&page=9&user=somebody").json()["apps"]
    assert found["matched"] == 5 and found["total"] == 60 and found["page"] == 1
    assert c.get("/api/v1/plugins/none/settings-page").status_code == 404


@pytest.mark.parametrize("who,want", [("sam", 200), ("pat", 404)])
def test_only_who_may_change_settings_reads_it(world, who, want):  # noqa: F811
    assert world["client"].get(PATH, headers={"x-test-person": who}).status_code == want


def test_a_tool_without_one_says_so_and_an_odd_answer_is_no_page(world, monkeypatch):  # noqa: F811
    page = sample.SettingsPage.page
    monkeypatch.setattr(sample.SettingsPage, "page", lambda self, q: {"kind": "list", "rows": []})
    got = world["client"].get(PATH, headers={"x-test-person": "sam"})
    assert got.status_code == 502 and "cannot read" in got.json()["error"]
    monkeypatch.setattr(sample.SettingsPage, "page", page)
    monkeypatch.setattr(sample, "TOOL_ID", "another")  # an older tool: it knows no such address
    got = world["client"].get(PATH, headers={"x-test-person": "sam"})
    assert got.status_code == 404 and got.json()["error"].endswith("has no settings.")


def test_the_samples_three_states():
    _, c, h = tool()
    ask = lambda q="": c.get("/t/v1/settings/page" + q, headers=h).json()  # noqa: E731
    on, empty, wrong = ask(), ask("?example=empty"), ask("?example=wrong")
    assert on["wrong"] is on["empty"] is None and on["stored"]["rows"][0]["on"] is False
    assert empty["empty"]["title"] and empty["settings"] == [] and empty["apps"] is None
    assert wrong["wrong"]["button"]["source"] and all(s["button"]["not_now"] for s in wrong["settings"]) and wrong["apps"]["rows"] == []


@pytest.mark.parametrize("action,fields,confirm,said", [
    ("page-line", {"dollars": "35"}, None, "$35.00"), ("page-switch", {"key": "try_scene", "on": True}, None, "is on"),
    ("page-store", {"on": True}, "example-readings-kept", "is on"), ("page-name", {"name": "attic-9", "room": "Attic"}, None, "has its name"),
    ("page-forget", {"name": "attic-1"}, "attic-1", "is gone")])
def test_every_change_is_a_plan_then_read_back(action, fields, confirm, said):
    state, c, h = tool()
    plan = c.post("/t/v1/plan", json={"action": action, "fields": fields}, headers=h).json()
    assert plan["status"] == "planned" and plan["confirm_name"] == confirm
    if confirm:
        assert c.post("/t/v1/apply", json={"plan": plan["plan"], "confirm": "no"}, headers=h).status_code == 422
    done = c.post("/t/v1/apply", json={"plan": plan["plan"], "confirm": confirm}, headers=h).json()
    assert done["status"] == "done" and said in done["message"]


@pytest.mark.parametrize("body", [{"action": "page-line", "fields": {"dollars": "-1"}}, {"action": "page-line"}, {"action": "page-switch", "fields": {"key": [], "on": True}},
                                  {"action": "page-name", "fields": {"name": "a b", "room": "Attic"}}, {"action": "page-name", "fields": {"name": "attic-1", "room": "Attic"}},
                                  {"action": "page-forget", "fields": {"name": {}}}, {"action": "page-store", "fields": []}])
def test_odd_answers_change_nothing(body):
    state, c, h = tool()
    assert c.post("/t/v1/plan", json=body, headers=h).status_code in (404, 422)
    assert c.post("/t/v1/apply", json={"plan": body}, headers=h).status_code == 409
