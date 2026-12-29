"""Tools with odd names, titles and versions: what the menu's list and the list on
Services hold, in which order, and what a name on the published tools list may be. Made-up tools only; nothing leaves the
machine. How they are drawn is in web/e2e/tests/odd-names.spec.ts."""

from __future__ import annotations

import json
import os
import sys

import pytest

from test_menu import World, manifest
from tidewater_console import catalog
from tidewater_console.plugins.text import MARKS_MAX, file_words, plain_text

ZW, RLO, BOM, LOST = chr(0x200B), chr(0x202E), chr(0xFEFF), chr(0xFFFD)
ACUTE = chr(0x301)
COOK = chr(0x1F469) + chr(0x200D) + chr(0x1F373)


@pytest.fixture()
def w(tmp_path):
    return World(tmp_path)


ODD = {   # in id order; neither the names nor the versions are
    "a-tool": ("zebra", "10.0.0"),
    "b-tool": (chr(0x6C34) * 40, "9.0.0"),
    "c-tool": (chr(0x63A) + chr(0x644) + " 7", chr(0x7248) + "2"),
    "d-tool": (COOK * 13, "0"),
    "e-tool": ("<b>&amp;</b> {0} %s", "<1.0>"),
    "f-tool": ("Caf" + "e" + ACUTE, "1.2.0-rc.1+build.5"),
    "g-tool": ("Aardvark", "9" * 30),
    "h-tool": ("0", "latest"),
}


def test_odd_names_and_versions_are_sent_as_written_in_id_order(w):
    for pid in reversed(ODD):
        name, version = ODD[pid]
        w.add(pid, {**manifest(pid, name), "version": version})
    doc = w.menu()
    assert [(p["id"], p["name"], p["version"]) for p in doc["plugins"]] == [(k, *v) for k, v in ODD.items()]
    assert [(r["id"], r["name"], r["version"], r["state"]) for r in doc["registered"]] == [(k, *v, "ok") for k, v in ODD.items()]
    assert w.labels() == [name for name, _ in ODD.values()]


@pytest.mark.parametrize("change,reason", [
    ({"name": ""}, "name is missing (plain words, at most 40 characters)"),
    ({"name": ZW}, "name must be plain words, at most 40 characters"),
    ({"name": "x" * 41}, "name must be plain words, at most 40 characters"),
    ({"name": "K" + ACUTE * 30 + "ettles"}, "name must be plain words, at most 40 characters"),
    ({"version": ""}, 'version is missing (text, like "1.2.0")'),
    ({"version": 1.2}, 'version must be text of at most 30 characters, like "1.2.0" (in quotes)'),
    ({"version": "1." * 16}, 'version must be text of at most 30 characters, like "1.2.0" (in quotes)'),
])
def test_a_refused_name_or_version_keeps_its_place_on_services_under_its_id(w, change, reason):
    for pid in ("reef", "sands", "tide"):
        w.add(pid, manifest(pid, pid.title()))
    w.t.manifests["sands"].update(change)
    assert w.ids() == ["reef", "tide"]
    rows = list(w.registered().values())
    assert [r["id"] for r in rows] == ["reef", "sands", "tide"]
    assert rows[1]["name"] == "sands" and rows[1]["state"] == "refused" and rows[1]["reasons"] == [reason]


def test_a_letter_holds_as_many_marks_as_any_language_needs_and_no_more():
    assert plain_text("K" + ACUTE * MARKS_MAX + "ettles" + ACUTE, 40)
    assert plain_text("K" + ACUTE * (MARKS_MAX + 1) + "ettles", 40) is None
    assert plain_text(("e" + ACUTE) * 20, 40)   # counted for each letter, not over the name
    shin = chr(0x5E9) + chr(0x5C1) + chr(0x5BC) + chr(0x5B8) + chr(0x596)   # Hebrew with its vowels and chant marks
    assert plain_text(shin * 3, 40) == shin * 3


@pytest.mark.parametrize("name,shown", [
    ("reef", "reef"), ("r" + chr(0xE9) + "cif", "r" + chr(0xE9) + "cif"), ("a b", "a b"), (ZW, LOST), (ZW + BOM, LOST * 2), (" ", LOST), ("", LOST),
    ("odd-" + RLO + "gnp", "odd-" + LOST + "gnp"), ("a" + chr(10) + "b", "a" + LOST + "b"), ("k" + chr(0xDCFF), "k" + LOST), (chr(0x3164), LOST),
])
def test_a_file_name_is_shown_with_a_sign_for_what_cannot_be_seen(name, shown):
    assert file_words(name) == shown


@pytest.mark.skipif(sys.platform != "linux", reason="file names of any letters")
def test_files_with_names_nobody_can_see_are_each_listed_and_harm_no_other(w):
    w.add("reef", manifest("reef", "Reef"))
    for name in (ZW, BOM, RLO, " "):
        (w.folder / f"{name}.json").write_text(json.dumps({"id": "reef", "base_url": "http://reef.test"}))
    with open(os.fsencode(w.folder) + b"/" + bytes([0xFE]) + b".json", "w") as f:
        f.write("not json")
    rows = w.registered()
    assert set(rows) == {"reef", LOST, *(f"{LOST} ({n})" for n in (2, 3, 4, 5))}
    assert rows["reef"]["state"] == "ok" and w.ids() == ["reef"]
    assert all(r["state"] == "refused" and r["reasons"] for k, r in rows.items() if k != "reef")
    assert set(w.registered()) == set(rows)   # the same names at the next look


# ------------------------------------------------------------ the tools that can be added

def tool(pid: str, **more) -> dict:
    return {"id": pid, "name": pid.title(), "what": "Made up.", **more}


def test_the_tools_list_keeps_its_own_order_whatever_the_names_and_versions():
    tools = catalog.parse({"tools": [tool(k, name=n, version=v[:20], state="available") for k, (n, v) in reversed(ODD.items())]})
    shown = catalog.with_states(tools, {"c-tool": "ok"})
    assert [t["id"] for t in shown] == ["c-tool", *[k for k in reversed(ODD) if k != "c-tool"]]
    assert {t["id"]: t["name"] for t in shown} == {k: n for k, (n, _) in ODD.items()}
    assert catalog.parse({"tools": [tool("reef", version="  ")]})[0]["version"] == ""


@pytest.mark.parametrize("key", ["name", "version"])
@pytest.mark.parametrize("text", [ZW, RLO + "feer", "a" + chr(10) + "b", chr(0x3164), "K" + ACUTE * 19])
def test_a_tools_list_with_a_name_or_version_nobody_can_read_is_refused(key, text):
    with pytest.raises(catalog.CatalogError, match=f'catalog entry "reef": {key} must be plain words'):
        catalog.parse({"tools": [tool("reef", **{key: text})]})
