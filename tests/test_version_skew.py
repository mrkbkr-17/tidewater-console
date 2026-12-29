"""Tools made for a newer or an older console: what this console does not know
is said in plain words, the rest of the tool stays, and no page breaks.

Over real HTTP on loopback with the health tests' made-up tools. Offline: 127.0.0.1 only, made-up tools, names and tokens.
"""

from __future__ import annotations

from typing import Any

import pytest

from test_contract import doc_manifest
from test_health import lab, services  # noqa: F401  (lab is a fixture)
from tidewater_console.plugins.api import UPDATE_MAY_HELP
from tidewater_console.plugins.registry import MAX_REASONS, check_manifest

PAGE = "/v1/pages/buckets"


def tab(key: str, kind: Any, **more: Any) -> dict[str, Any]:
    return {"key": key, "label": key.title(), "page": {"kind": kind, "source": f"/v1/pages/{key}"}, **more}


def field(key: str, kind: Any, **more: Any) -> dict[str, Any]:
    return {"key": key, "label": key.title(), "kind": kind, **more}


def newer_manifest(pid: str = "lamps") -> dict[str, Any]:
    """Contract v1 grown by things this console has never heard of."""
    m = doc_manifest(pid)
    m["tabs"].append(tab("atlas", "map", find=True, zoom=3))
    m["home"] = {"lead": "atlas", "mood": "bright"}
    m["settings"] = {"sections": [{"key": "look", "label": "Look", "fields": [field("shade", "text"), field("glow", "colour", default=[1, 2])]},
                                  {"key": "when", "label": "When", "fields": [field("dusk", "time")]}]}
    m["webhooks"] = [{"key": "x"}]
    return m


def test_a_newer_tool_stays_plugged_in_and_services_says_what_is_unknown(lab):
    """Before: one tab or one setting of an unknown kind refused the tool, and all of it left the menu."""
    lab["tools"]("lamps", manifest=newer_manifest())
    c = lab["console"]
    s = services(c)["lamps"]
    assert s["state"] == "ok" and s["reasons"] == [
        "tab 'atlas': this console does not know its page kind 'map' (a newer console may know it)",
        "setting 'Glow': this console does not know its kind (a newer console may know it)",
        "setting 'Dusk': this console does not know its kind (a newer console may know it)"]
    [p] = c.ask("GET", "/api/v1/plugins").json()["plugins"]
    assert [(t["key"], t["kind"], "find" in t) for t in p["tabs"]][-1] == ("atlas", "map", False)
    assert "home" not in p and p["settings"] is True


def test_a_page_of_an_unknown_kind_is_said_plainly_and_the_other_pages_open(lab):
    [t] = lab["tools"]("lamps", manifest=newer_manifest())
    t.scripted[("GET", "/v1/pages/atlas")] = (200, {"contract": "v1", "kind": "map", "title": "Atlas", "pins": []}, {})
    t.scripted[("GET", PAGE)] = (200, {"kind": "list", "title": "Lamps", "rows": [], "hologram": {"a": 1}}, {})
    c = lab["console"]
    r = c.ask("GET", "/api/v1/plugins/lamps/pages/atlas")
    assert r.status_code == 501
    assert r.json() == {"error": f"S3 buckets sent a kind of page this console does not know. {UPDATE_MAY_HELP}"}
    assert c.ask("GET", "/api/v1/plugins/lamps/pages/buckets").json()["title"] == "Lamps"
    # A tool may answer an older console with a kind it knows: that page is simply drawn.
    t.scripted[("GET", "/v1/pages/atlas")] = (200, {"kind": "list", "title": "Atlas as a list", "rows": []}, {})
    assert c.ask("GET", "/api/v1/plugins/lamps/pages/atlas").json()["title"] == "Atlas as a list"


@pytest.mark.parametrize("kind", [None, 5, "", "Map", "a map", "<b>", "x" * 40, ["map"]])
def test_a_kind_that_is_no_word_is_a_mistake_not_a_newer_tool(lab, kind):
    [t] = lab["tools"]("lamps")
    t.scripted[("GET", PAGE)] = (200, {"kind": kind, "title": "x"}, {})
    r = lab["console"].ask("GET", "/api/v1/plugins/lamps/pages/buckets")
    assert r.status_code == 502 and r.json()["error"] == "S3 buckets sent a page the console cannot read."
    m = doc_manifest("lamps")
    m["tabs"] = [tab("atlas", kind)]
    assert "page needs a kind" in check_manifest(m, "lamps")[1][0]
    m = doc_manifest("lamps")
    m["settings"] = {"sections": [{"key": "a", "label": "A", "fields": [field("x", kind)]}]}
    assert "kind must be one of" in check_manifest(m, "lamps")[1][0]


def test_an_unknown_kind_excuses_no_broken_rule():
    m = doc_manifest("lamps")
    m["tabs"] = [{**tab("atlas", "map"), "page": {"kind": "map", "source": "/v1/apply"}}]
    assert "page needs a kind" in check_manifest(m, "lamps")[1][0]
    m["tabs"] = [tab("atlas", "map"), tab("atlas", "map")]
    assert check_manifest(m, "lamps")[1] == ["tab 'atlas': the key is used twice"]


def test_many_unknown_things_are_counted_not_listed_for_ever():
    m = doc_manifest("lamps")
    m["settings"] = {"sections": [{"key": "a", "label": "A", "fields": [field(f"f{i}", "dial") for i in range(MAX_REASONS + 5)]}]}
    newer = check_manifest(m, "lamps")[0]["newer"]
    assert len(newer) == MAX_REASONS + 1 and newer[-1] == "and 5 more like these"


def test_settings_of_an_unknown_kind_are_named_and_never_sent(lab):
    [t] = lab["tools"]("lamps", manifest=newer_manifest())
    t.scripted[("GET", "/v1/settings")] = (200, {"values": {"shade": "warm", "glow": [9, 9], "dusk": "18:00"}}, {})
    t.scripted[("PUT", "/v1/settings")] = (200, {"values": {"shade": "cold", "glow": [9, 9]}}, {})
    c = lab["console"]
    doc = c.ask("GET", "/api/v1/plugins/lamps/settings").json()
    assert [(s["key"], [f["key"] for f in s["fields"]], s.get("newer")) for s in doc["sections"]] == [
        ("look", ["shade"], ["Glow"]), ("when", [], ["Dusk"])]
    assert doc["values"] == {"shade": "warm"} and doc["problem"] is None
    r = c.ask("PUT", "/api/v1/plugins/lamps/settings", json={"section": "look", "values": {"shade": "cold"}})
    assert r.status_code == 200
    r = c.ask("PUT", "/api/v1/plugins/lamps/settings", json={"section": "look", "values": {"glow": [1]}})
    assert r.status_code == 422 and r.json()["fields"] == {"glow": "not a setting of this section"}


def test_an_older_tool_with_only_the_needed_fields_works(lab):
    """Nothing but what contract v1 has always asked for; its answers lack every later field."""
    old = {"contract": "v1", "id": "lamps", "name": "Old lamps", "version": "0.1", "tabs": [tab("buckets", "list")]}
    [t] = lab["tools"]("lamps", manifest=old)
    t.scripted[("GET", PAGE)] = (200, {"kind": "list", "rows": [{"key": "a", "title": "Hall"}]}, {})
    t.scripted[("GET", "/v1/needs")] = (200, {"items": [{"id": "q", "title": "On?", "own_words": True}]}, {})
    c = lab["console"]
    assert services(c)["lamps"]["reasons"] == []
    [p] = c.ask("GET", "/api/v1/plugins").json()["plugins"]
    assert p["section"] == {"label": "Old lamps"} and p["agents"] == [] and "settings" not in p
    assert c.ask("GET", "/api/v1/plugins/lamps/pages/buckets").status_code == 200
    assert [i["id"] for i in c.ask("GET", "/api/v1/plugins/needs").json()["items"]] == ["q"]
    assert c.ask("GET", "/api/v1/plugins/lamps/settings").json() == {"error": "Old lamps has no settings."}


def test_a_tool_updated_past_this_console_says_both_ways_out(lab):
    [t, _] = lab["tools"]("lamps", "bells")
    c = lab["console"]
    assert c.state("lamps").state == "ok"
    t.manifest = {**t.manifest, "contract": "v2"}
    c.registry.plugins(force=True)
    s = services(c)
    assert s["lamps"]["state"] == "refused" and s["lamps"]["reasons"] == [
        "contract must be 'v1' (it says 'v2'): install a version of the tool made for contract v1, or a newer console"]
    assert s["bells"]["state"] == "ok"
