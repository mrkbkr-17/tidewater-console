"""A tool's settings (contract section 5, "Settings"): the description in the manifest, the console's checks, the
signed read and save through /v1/settings, team only, the tool's own refusals passed on, needs_aws kept waiting."""

from __future__ import annotations

import copy

from test_plugins import get, world  # noqa: F401  (the fixture)

from tidewater_console import sample
from tidewater_console.plugins.registry import check_manifest
from tidewater_console.plugins.settings import check_change, check_schema, check_value, read_back

PATH = "/api/v1/plugins/lamps/settings"


def put(w, body, who="sam"):
    return w["client"].put(PATH, json=body, headers={"x-test-person": who})


def manifest(**settings):
    m = sample.Lamps().manifest("http://lamps.test")
    if settings:
        m["settings"] = settings["value"]
    return m


def test_the_sample_description_is_accepted_and_kept():
    m, problems = check_manifest(manifest(), "lamps")
    assert problems == []
    sections = m["settings"]["sections"]
    assert [s["key"] for s in sections] == ["house", "bulbs", "backups"]
    kinds = {f["kind"] for s in sections for f in s["fields"]}
    assert kinds == {"text", "choice", "toggle", "list", "number"}
    region = sections[2]["fields"][0]
    assert region["needs_aws"] is True and region["default"] == "eu-west-2"


def test_a_manifest_without_settings_has_none():
    m = manifest()
    del m["settings"]
    out, problems = check_manifest(m, "lamps")
    assert problems == [] and "settings" not in out


def test_bad_descriptions_are_refused_in_plain_words():
    def problems(value):
        return check_manifest(manifest(value=value), "lamps")[1]

    assert problems([]) == ["settings must hold a list of sections"]
    assert "kind must be one of" in " ".join(problems({"sections": [{"key": "a", "label": "A", "fields": [
        {"key": "x", "label": "X", "kind": "Colour!"}]}]}))
    assert "used twice" in " ".join(problems({"sections": [
        {"key": "a", "label": "A", "fields": [{"key": "x", "label": "X", "kind": "text"}]},
        {"key": "b", "label": "B", "fields": [{"key": "x", "label": "X", "kind": "toggle"}]}]}))
    assert "default does not fit" in " ".join(problems({"sections": [{"key": "a", "label": "A", "fields": [
        {"key": "x", "label": "X", "kind": "number", "max": 5, "default": 9}]}]}))
    assert "choices must be a list" in " ".join(problems({"sections": [{"key": "a", "label": "A", "fields": [
        {"key": "x", "label": "X", "kind": "choice"}]}]}))
    assert "needs_aws must be true or false" in " ".join(problems({"sections": [{"key": "a", "label": "A", "fields": [
        {"key": "x", "label": "X", "kind": "toggle", "needs_aws": "yes"}]}]}))


def test_a_setting_may_send_its_own_asks_first_line_only_with_needs_aws():
    line = "Once you agree to it there, billing splits costs by these tags only after someone turns them on."
    problems = lambda value: check_schema(value)[1]
    one = lambda **f: {"sections": [{"key": "a", "label": "A", "fields": [{"key": "x", "label": "X", "kind": "list", **f}]}]}
    schema, bad = check_schema(one(needs_aws=True, asks_line=line))
    assert not bad and schema["sections"][0]["fields"][0]["asks_line"] == line
    assert "asks_line must be plain words" in " ".join(problems(one(asks_line=line)))
    assert "asks_line must be plain words" in " ".join(problems(one(needs_aws=True, asks_line="x" * 301)))


def test_values_are_checked_by_kind():
    schema, _ = check_schema(sample.SETTINGS)
    f = {x["key"]: x for s in schema["sections"] for x in s["fields"]}
    assert check_value(f["brightness"], 101)[1] == "at most 100"
    assert check_value(f["brightness"], True)[1] == "a number"
    assert check_value(f["night_mode"], "yes")[1] == "on or off"
    assert check_value(f["colour"], "pink")[1] == "one of the choices"
    assert check_value(f["check_days"], ["mon", "fri"]) == (["mon", "fri"], None)
    assert "not one of the choices" in check_value(f["check_days"], ["someday"])[1]
    assert check_value(f["rooms"], ["hall", "hall"])[1] == "each item once"
    assert check_value(f["order_note"], "x" * 201)[1] == "at most 200 characters"


def test_a_whole_number_too_large_to_count_with_is_refused_in_words(world):
    huge = 10 ** 400   # good JSON; Python's own check for a finite number stops with an error on it
    field = {"key": "n", "label": "N", "kind": "number"}
    assert check_value(field, huge) == (None, "a number")
    _, problems = check_schema({"sections": [{"key": "a", "label": "A", "fields": [{**field, "max": huge}]}]})
    assert problems == ["setting 'n': max must be a number"]
    r = put(world, {"section": "house", "values": {"brightness": huge}})
    assert r.status_code == 422 and r.json()["fields"] == {"brightness": "a number"}


def test_a_change_is_one_section_and_nothing_else():
    schema, _ = check_schema(sample.SETTINGS)
    sent, _, _ = check_change(schema, {"section": "house", "values": {"brightness": 40}, "base": "rev-1"})
    assert sent == {"section": "house", "values": {"brightness": 40}, "base": "rev-1"}
    assert check_change(schema, {"section": "house", "values": {"colour": "warm"}})[2] == {"colour": "not a setting of this section"}
    assert check_change(schema, {"section": "nope", "values": {"x": 1}})[1] == "No such settings section."
    assert check_change(schema, {"section": "house", "values": {"brightness": 1}, "extra": 1})[1] == "Send a section and its values."


def test_read_back_fills_defaults_and_flags_odd_values():
    schema, _ = check_schema(sample.SETTINGS)
    doc = read_back(schema, {"values": {"brightness": "loud", "colour": "cool"}, "waiting": {"nope": "x"}, "base": "r"})
    assert doc["values"]["brightness"] == 80 and doc["values"]["colour"] == "cool"
    assert doc["odd"] == ["Brightness"] and doc["waiting"] == {} and doc["base"] == "r"


# ------------------------------------------------------------ through the console


def test_the_team_reads_a_tools_settings_with_its_status(world):
    r = get(world, PATH)
    assert r.status_code == 200
    doc = r.json()
    assert doc["answering"] is True and doc["problem"] is None
    assert doc["plugin"] == {"id": "lamps", "name": "Lamps (sample)", "label": "Lamps"}
    assert doc["values"]["rooms"] == ["hall", "kitchen", "study"] and doc["base"] == "rev-1"
    assert [s["label"] for s in doc["status"]] == ["Made-up account", "Lamp check"]
    listed = get(world, "/api/v1/plugins").json()["plugins"][0]
    assert listed["settings"] is True


def test_settings_are_for_the_team_only(world):
    assert get(world, PATH, who="pat").status_code == 404
    assert put(world, {"section": "house", "values": {"brightness": 10}}, who="pat").status_code == 404
    assert get(world, PATH, who="nobody").status_code == 401
    assert get(world, "/api/v1/plugins", who="pat").json()["plugins"] == []


def test_a_save_reaches_the_tool_signed_and_comes_back(world):
    r = put(world, {"section": "house", "values": {"brightness": 40, "rooms": ["hall", "attic"]}, "base": "rev-1"})
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["saved"] is True and doc["message"] == "Saved." and doc["base"] == "rev-2"
    assert world["tool"].settings["brightness"] == 40 and world["tool"].settings["rooms"] == ["hall", "attic"]
    method, url, headers = world["transport"].calls[-1]
    assert method == "PUT" and url.endswith("/v1/settings") and "X-Tidewater-Person" in headers


def test_the_console_refuses_bad_values_before_the_tool_sees_them(world):
    before = len(world["transport"].calls)
    r = put(world, {"section": "house", "values": {"brightness": 500, "colour": "cool"}})
    assert r.status_code == 422
    assert r.json()["fields"] == {"brightness": "at most 100", "colour": "not a setting of this section"}
    calls = [c for c in world["transport"].calls[before:] if c[0] == "PUT"]
    assert calls == []


def test_the_tools_own_refusals_and_a_stale_save_are_passed_on(world):
    r = put(world, {"section": "house", "values": {"night_mode": True, "brightness": 90}})
    assert r.status_code == 422 and r.json()["fields"] == {"brightness": "at most 60 with night mode on"}
    put(world, {"section": "bulbs", "values": {"colour": "cool"}})
    r = put(world, {"section": "bulbs", "values": {"colour": "daylight"}, "base": "rev-1"})
    assert r.status_code == 409 and "Someone else saved" in r.json()["error"]


def test_a_needs_aws_setting_waits_for_a_yes(world):
    r = put(world, {"section": "backups", "values": {"backup_region": "us-east-1"}})
    doc = r.json()
    assert doc["values"]["backup_region"] == "eu-west-2"
    assert "Waiting for your yes" in doc["waiting"]["backup_region"]
    assert "Nothing moves" in doc["message"]
    needs = get(world, "/api/v1/plugins/needs").json()["items"]
    item = next(i for i in needs if i["id"] == "settings:backup_region")
    r = world["client"].post(f"/api/v1/plugins/lamps/needs/{item['id']}/answer", json={"choice": "yes"},
                             headers={"x-test-person": "sam"})
    assert r.status_code == 200
    doc = get(world, PATH).json()
    assert doc["values"]["backup_region"] == "us-east-1" and doc["waiting"] == {}


def test_a_tool_that_does_not_answer_still_shows_what_can_be_set(world):
    get(world, "/api/v1/plugins")  # loads the manifest first
    world["transport"].down.add("lamps.test")
    doc = get(world, PATH).json()
    assert doc["answering"] is False and "cannot be read or changed now" in doc["problem"]
    assert doc["values"]["brightness"] == 80
    assert put(world, {"section": "house", "values": {"brightness": 10}}).status_code == 502


def test_the_sections_of_the_tools_own_answer_take_the_place_of_the_manifests(world, monkeypatch):
    """The manifest is open to anybody, so a tool may leave its names out of it and send them to an admin only."""
    tool, full = world["tool"], world["tool"].settings_doc
    m = copy.deepcopy(tool.manifest("http://lamps.test"))
    house = m["settings"]["sections"][0]
    house["fields"] = [f for f in house["fields"] if f["key"] != "rooms"]
    monkeypatch.setattr(tool, "manifest", lambda base: m)
    # No base of its own, so the console's fingerprint is made and checked over the same sections.
    monkeypatch.setattr(tool, "settings_doc", lambda: {**{k: v for k, v in full().items() if k != "base"}, "sections": sample.SETTINGS["sections"]})
    world["registry"].plugins(force=True)
    doc = get(world, PATH).json()
    assert "rooms" in [f["key"] for f in doc["sections"][0]["fields"]] and doc["values"]["rooms"] == ["hall", "kitchen", "study"]
    r = put(world, {"section": "house", "values": {"rooms": ["attic"]}, "base": doc["base"]})
    assert r.status_code == 200 and r.json()["values"]["rooms"] == ["attic"] and tool.settings["rooms"] == ["attic"]
    r = put(world, {"section": "house", "values": {"rooms": ["hall"]}, "base": doc["base"]})
    assert r.status_code == 409 and tool.settings["rooms"] == ["attic"]
    # Sections that break a rule are not used: the manifest's are shown, and nothing outside them is saved.
    monkeypatch.setattr(tool, "settings_doc", lambda: {**full(), "sections": [{"key": "house"}]})
    assert "rooms" not in get(world, PATH).json()["values"]
    assert put(world, {"section": "house", "values": {"rooms": ["hall"]}}).status_code == 422


def test_a_tool_without_settings_says_so(world, monkeypatch):
    m = copy.deepcopy(world["tool"].manifest("http://lamps.test"))
    del m["settings"]
    monkeypatch.setattr(world["tool"], "manifest", lambda base: m)
    world["registry"].plugins(force=True)
    r = get(world, PATH)
    assert r.status_code == 404 and r.json()["error"] == "Lamps (sample) has no settings."
