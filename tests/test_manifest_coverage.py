"""Plug-in manifest reading with made-up tools: fields missing or of
the wrong kind, bad versions, ids that clash, odd addresses, odd letters in names and labels, and odd file names in
the plug-ins folder, read through the check itself, the registry and the console's own API. Every tool here is made
up (Kettles, Teapots); offline only, nothing is installed."""

from __future__ import annotations

import copy
import json
import os
import sys
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import limits
from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import Caller
from tidewater_console.plugins.registry import Registry, check_manifest, v1_address
from tidewater_console.plugins.settings import check_schema
from tidewater_console.plugins.text import plain_text

PEOPLE = {"sam": {"id": "sam", "name": "Sam Rivera", "roles": ["tidewater_admin"]},
          "pat": {"id": "pat", "name": "Pat Reader", "roles": ["reader"]}}
ZW, WJ, BOM, RLO, LRI, LS, PS, NEL, DEL = (chr(0x200B), chr(0x2060), chr(0xFEFF), chr(0x202E), chr(0x2066),
                                           chr(0x2028), chr(0x2029), chr(0x85), chr(0x7F))
HALF = chr(0xD800)
FILLER = chr(0x3164)


def manifest(pid: str = "kettles", **extra: Any) -> dict[str, Any]:
    """Kettles (made up): a summary tab and a list tab, a form, an agent with a page, a Now line, Home's lead."""
    m: dict[str, Any] = {
        "contract": "v1", "id": pid, "name": "Kettles", "version": "1.2.0",
        "tabs": [{"key": "overview", "label": "Overview", "page": {"kind": "summary", "source": "/v1/pages/overview"}},
                 {"key": "kettles", "label": "Kettles", "page": {"kind": "list", "source": "/v1/pages/kettles"},
                  "find": True}],
        "request_types": [{"key": "kettle", "label": "New kettle", "form": "/v1/forms/kettle"}],
        "agents": [{"key": "descale", "label": "Descale check", "page": "/v1/pages/agents/descale", "tabs": ["kettles"]}],
        "now_checks": [{"key": "boiling", "label": "Boiling"}],
        "home": {"lead": "overview"}}
    m.update(extra)
    return m


def refused(m: Any, pid: str = "kettles") -> list[str]:
    got, problems = check_manifest(m, pid)
    assert got is None and problems, "expected a refusal"
    return problems


def taken(m: Any, pid: str = "kettles") -> dict[str, Any]:
    got, problems = check_manifest(m, pid)
    assert problems == [] and got is not None, problems
    return got


def register(folder: Path, name: str, pid: str | None = None, port: int = 21190) -> Path:
    f = folder / f"{name}.json"
    f.write_text(json.dumps({"id": name if pid is None else pid, "base_url": f"http://127.0.0.1:{port}"}))
    return f


def console(folder: Path, answers: dict[str, Any]) -> tuple[TestClient, Registry]:
    """The console's plug-in API over a registry whose tools answer from answers (raw bytes or a JSON document), keyed
    by port, then by address."""
    def transport(method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        port = url.split(":")[2].split("/")[0]
        path = "/" + url.split("/", 3)[3]
        doc = answers.get(port, {}).get(path)
        if doc is None:
            return 404, b'{"message": "made-up missing page"}'
        return 200, doc if isinstance(doc, bytes) else json.dumps(doc).encode()
    caller = Caller(transport)
    reg = Registry(folder, caller.fetch_manifest)
    app = FastAPI()
    app.include_router(build_router(reg, caller, lambda r: PEOPLE.get(r.headers.get("x-test-person", ""))))
    return TestClient(app), reg


def services(c: TestClient) -> dict[str, dict[str, Any]]:
    r = c.get("/api/v1/plugins", headers={"x-test-person": "sam"})
    assert r.status_code == 200, r.text
    return {p["id"]: p for p in r.json()["registered"]}


# ------------------------------------------------------------ missing fields

@pytest.mark.parametrize("field,reason", [
    ("id", "the manifest's id (None) is not the registered id (kettles)"),
    ("name", "name is missing (plain words, at most 40 characters)"),
    ("version", 'version is missing (text, like "1.2.0")'),
])
def test_each_needed_field_missing_says_that_field_alone(field, reason):
    m = manifest()
    del m[field]
    assert refused(m) == [reason]


def test_no_contract_says_that_alone_whatever_else_is_missing():
    assert refused({"id": "kettles"}) == ["contract is missing (this console speaks 'v1')"]


def test_a_manifest_with_only_the_needed_fields_plugs_in_with_nothing_else():
    got = taken({"contract": "v1", "id": "kettles", "name": "Kettles", "version": "0.1.0"})
    assert got == {"id": "kettles", "name": "Kettles", "version": "0.1.0", "section": {"label": "Kettles"},
                   "tabs": [], "request_types": [], "agents": [], "now_checks": [], "home": {}}


@pytest.mark.parametrize("value", [None, "", "   ", "\t"])
def test_a_null_or_blank_name_or_version_reads_as_missing(value):
    assert refused(manifest(name=value)) == ["name is missing (plain words, at most 40 characters)"]
    assert refused(manifest(version=value)) == ['version is missing (text, like "1.2.0")']


@pytest.mark.parametrize("value", [42, True, ["Kettles"], {"en": "Kettles"}, "K" * 41])
def test_a_name_of_the_wrong_kind_says_so_rather_than_missing(value):
    assert refused(manifest(name=value)) == ["name must be plain words, at most 40 characters"]


@pytest.mark.parametrize("key", ["tabs", "request_types", "agents", "now_checks"])
@pytest.mark.parametrize("value", [None, {}, "overview", 3])
def test_a_list_field_of_another_kind_says_so(key, value):
    assert f"{key} must be a list" in refused(manifest(**{key: value}))


@pytest.mark.parametrize("key", ["tabs", "request_types", "agents", "now_checks"])
def test_an_empty_list_is_taken(key):
    m = manifest(**{key: []})
    if key == "tabs":  # the agent and Home's lead name tabs
        m["agents"][0].pop("tabs")
        m.pop("home")
    assert taken(m)[key] == []


@pytest.mark.parametrize("tab,reason", [
    ({"label": "Overview", "page": {"kind": "summary", "source": "/v1/pages/overview"}},
     "tab None: key must be lower case letters, digits, - or _"),
    ({"key": "overview", "page": {"kind": "summary", "source": "/v1/pages/overview"}},
     "tab 'overview': label is missing (plain words, at most 40 characters)"),
    ({"key": "overview", "label": "Overview"},
     "tab 'overview': page needs a kind (summary, list, detail, form, chat, query) and a /v1/pages/ source"),
    ({"key": "overview", "label": "Overview", "page": {"source": "/v1/pages/overview"}},
     "tab 'overview': page needs a kind (summary, list, detail, form, chat, query) and a /v1/pages/ source"),
    ({"key": "overview", "label": "Overview", "page": {"kind": "summary"}},
     "tab 'overview': page needs a kind (summary, list, detail, form, chat, query) and a /v1/pages/ source"),
    ({"key": "overview", "label": "Overview", "page": "/v1/pages/overview"},
     "tab 'overview': page needs a kind (summary, list, detail, form, chat, query) and a /v1/pages/ source"),
])
def test_a_tab_missing_a_part_names_the_tab_and_the_part(tab, reason):
    m = manifest()
    m["tabs"][0] = tab
    assert reason in refused(m)


@pytest.mark.parametrize("key,item,reason", [
    ("request_types", {"key": "kettle", "label": "New kettle"}, "request type 'kettle': needs a key, a label and a /v1/forms/ address"),
    ("request_types", {"key": "kettle", "form": "/v1/forms/kettle"}, "request type 'kettle': needs a key, a label and a /v1/forms/ address"),
    ("agents", {"key": "descale"}, "agent 'descale': needs a key and a label"),
    ("agents", {"label": "Descale"}, "agent None: needs a key and a label"),
    ("now_checks", {"key": "boiling"}, "Now line 'boiling': needs a key and a label"),
    ("now_checks", "boiling", "Now line None: needs a key and a label"),
])
def test_rows_missing_a_part_say_which(key, item, reason):
    assert refused(manifest(**{key: [item]})) == [reason]


@pytest.mark.parametrize("home", [{"lead": None}, {"lead": ["overview"]}, {"lead": {"key": "overview"}}, {"lead": 1},
                                  {"lead": "kettles"}, {"lead": "nope"}])
def test_a_home_lead_that_is_not_a_summary_tab_key_is_refused_in_words(home):
    # A list or an object as the lead stopped the check with a TypeError: the tool read "could not be checked".
    assert refused(manifest(home=home)) == ["home lead must name one of this tool's summary tabs"]


@pytest.mark.parametrize("home", [None, "overview", ["overview"], "/v1/home", 1, True])
def test_a_home_that_is_not_an_object_is_passed_over_and_the_tool_kept(home):
    # The Redshift tool's manifest sends home as the address of a feed of its own ("/v1/home"); refusing the whole
    # tool for it took Redshift off the menu (2026-12-18). It claims no lead card instead.
    assert taken(manifest(home=home))["home"] == {}


def test_a_home_without_a_lead_is_taken_and_claims_nothing():
    assert taken(manifest(home={}))["home"] == {}


@pytest.mark.parametrize("section,reason", [
    (None, 'section must be an object, for example {"label": "S3"}'),
    ("Kettles", 'section must be an object, for example {"label": "S3"}'),
    ({"label": None}, "section label: plain words, at most 40 characters"),
    ({"label": ""}, "section label: plain words, at most 40 characters"),
    ({"label": ZW}, "section label: plain words, at most 40 characters"),
])
def test_a_section_of_the_wrong_kind_is_refused(section, reason):
    assert refused(manifest(section=section)) == [reason]


def test_a_section_group_is_kept_as_plain_words():
    assert taken(manifest(section={"label": "Amazon S3", "group": " AWS "}))["section"] == {"label": "Amazon S3", "group": "AWS"}


@pytest.mark.parametrize("group", [None, "", ZW, 3, "A" * 25, ["AWS"]])
def test_a_section_group_that_is_not_short_plain_words_is_refused(group):
    assert refused(manifest(section={"label": "S3", "group": group})) == [
        'section group: plain words, at most 24 characters, like "AWS"']


def test_a_section_without_a_label_takes_the_name():
    assert taken(manifest(section={}))["section"] == {"label": "Kettles"}


# ------------------------------------------------------------ versions

@pytest.mark.parametrize("version", [1, 1.2, 0, True, ["1", "2"], {"major": 1}, "1." * 16, "1.0" + DEL,
                                     "1.0" + chr(10) + "2", ZW, "1.0" + RLO, HALF])
def test_a_version_that_is_not_short_plain_text_is_refused_in_words(version):
    assert refused(manifest(version=version)) == ['version must be text of at most 30 characters, like "1.2.0" (in quotes)']


@pytest.mark.parametrize("version", ["1.2.0", "1.2.0-rc.1+build.5", "2026.12.17", "v3", "0.0.0-dev", "1", "x" * 30,
                                     "1.0 (beta)"])
def test_any_short_plain_version_is_kept_as_the_tool_wrote_it(version):
    assert taken(manifest(version=version))["version"] == version


def test_a_version_is_trimmed():
    assert taken(manifest(version="  1.2.0" + chr(10)))["version"] == "1.2.0"


def test_a_new_version_shows_on_services_at_the_next_read(tmp_path):
    register(tmp_path, "kettles")
    answers = {"21190": {"/v1/plugin.json": manifest(version="1.2.0")}}
    c, reg = console(tmp_path, answers)
    assert services(c)["kettles"]["version"] == "1.2.0"
    answers["21190"]["/v1/plugin.json"] = manifest(version="1.3.0")
    reg.plugins(force=True)
    assert services(c)["kettles"]["version"] == "1.3.0"


def test_a_new_version_with_a_bad_version_is_refused_and_says_why(tmp_path):
    register(tmp_path, "kettles")
    answers = {"21190": {"/v1/plugin.json": manifest()}}
    c, reg = console(tmp_path, answers)
    answers["21190"]["/v1/plugin.json"] = manifest(version=2)
    reg.plugins(force=True)
    p = services(c)["kettles"]
    assert p["state"] == "refused" and p["version"] is None
    assert p["reasons"] == ['version must be text of at most 30 characters, like "1.2.0" (in quotes)']


# ------------------------------------------------------------ ids that clash

@pytest.mark.parametrize("pid", ["Kettles", "kettles ", "kettle", "teapots", 7, ["kettles"], ""])
def test_a_manifest_id_other_than_the_registered_one_is_refused(pid):
    assert refused(manifest(pid)) == [f"the manifest's id ({pid!r}) is not the registered id (kettles)"
                                      if isinstance(pid, (str, int)) else
                                      "the manifest's id (a list) is not the registered id (kettles)"]


def test_a_tool_answering_with_another_tools_manifest_is_refused_and_the_other_stays(tmp_path):
    register(tmp_path, "kettles", port=21190)
    register(tmp_path, "teapots", port=21191)
    c, _ = console(tmp_path, {"21190": {"/v1/plugin.json": manifest("kettles")},
                              "21191": {"/v1/plugin.json": manifest("kettles", name="Teapots")}})
    s = services(c)
    assert s["kettles"]["state"] == "ok" and s["kettles"]["name"] == "Kettles"
    assert s["teapots"]["state"] == "refused"
    assert s["teapots"]["reasons"] == ["the manifest's id ('kettles') is not the registered id (teapots)"]


def test_two_files_claiming_one_id_plug_in_once(tmp_path):
    register(tmp_path, "kettles")
    register(tmp_path, "kettles-copy", pid="kettles")
    c, _ = console(tmp_path, {"21190": {"/v1/plugin.json": manifest()}})
    s = services(c)
    assert s["kettles"]["state"] == "ok"
    assert s["kettles-copy"] == {**s["kettles-copy"], "state": "refused",
                                 "reasons": ["the file is named kettles-copy.json but its id is kettles"]}
    menu = c.get("/api/v1/plugins", headers={"x-test-person": "sam"}).json()["plugins"]
    assert [p["id"] for p in menu] == ["kettles"]


def test_a_manifest_with_the_id_written_twice_counts_the_last_one(tmp_path):
    # As every JSON reader does; the first is never seen, so the tool is told when the last is wrong.
    register(tmp_path, "kettles")
    good = json.dumps(manifest())[1:]
    c, _ = console(tmp_path, {"21190": {"/v1/plugin.json": ('{"id": "teapots", ' + good).encode()}})
    assert services(c)["kettles"]["state"] == "ok"
    c, _ = console(tmp_path, {"21190": {"/v1/plugin.json": ("{" + good[:-1] + ', "id": "teapots"}').encode()}})
    assert services(c)["kettles"]["reasons"] == ["the manifest's id ('teapots') is not the registered id (kettles)"]


def test_one_key_may_name_a_tab_an_agent_a_form_and_a_now_line():
    m = manifest()
    for key in ("request_types", "agents", "now_checks"):
        m[key][0]["key"] = "kettles"
    m["agents"][0]["page"] = "/v1/pages/agents/kettles"
    got = taken(m)
    assert {got["tabs"][1]["key"], got["request_types"][0]["key"], got["agents"][0]["key"], got["now_checks"][0]["key"]} == {"kettles"}


def test_a_tab_key_twice_is_refused_even_with_other_pages():
    m = manifest()
    m["tabs"].append({"key": "overview", "label": "Overview again", "page": {"kind": "summary", "source": "/v1/pages/again"}})
    assert refused(m) == ["tab 'overview': the key is used twice"]


def test_two_tabs_on_one_page_are_taken():
    m = manifest()
    m["tabs"].append({"key": "all", "label": "All", "page": {"kind": "list", "source": "/v1/pages/kettles"}})
    assert [t["source"] for t in taken(m)["tabs"]] == ["/v1/pages/overview", "/v1/pages/kettles", "/v1/pages/kettles"]


def test_an_agent_naming_a_tab_twice_lists_it_once():
    m = manifest()
    m["agents"][0]["tabs"] = ["kettles", "kettles", "overview"]
    assert taken(m)["agents"][0]["tabs"] == ["kettles", "overview"]


# ------------------------------------------------------------ odd addresses

ODD = ["", "/", "//x", "/./x", "/x/.", "/x/", "/x//y", "/x#top", "/caf" + chr(0xE9), "/a%zz", "/a%2", "/a%00", "/a%0A",
       "/a%1f", "/a%7F", "/" + chr(0xFF0E) * 2 + "/x", "/x" + HALF, "/x?a#b", "/x" + DEL, "/x" + chr(0xA0)]


@pytest.mark.parametrize("tail", ODD)
def test_odd_page_addresses_are_refused(tail):
    m = manifest()
    m["tabs"][1]["page"]["source"] = "/v1/pages" + (tail if tail.startswith("/") else "/" + tail)
    assert refused(m) == ["tab 'kettles': page needs a kind (summary, list, detail, form, chat, query) and a /v1/pages/ source"]


@pytest.mark.parametrize("tail", ODD)
def test_odd_form_and_agent_addresses_are_refused(tail):
    m = manifest()
    m["request_types"][0]["form"] = "/v1/forms" + (tail if tail.startswith("/") else "/" + tail)
    m["agents"][0]["page"] = "/v1/pages" + (tail if tail.startswith("/") else "/" + tail)
    assert refused(m) == ["request type 'kettle': needs a key, a label and a /v1/forms/ address",
                          "agent 'descale': page must be a /v1/pages/ address"]


@pytest.mark.parametrize("address", ["/v1/pages/caf%C3%A9", "/v1/pages/a/b/c", "/v1/pages/x?room=kitchen&n=2",
                                     "/v1/pages/a-b_c.d~e", "/v1/pages/x?", "/v1/pages/x?q=a/b", "/v1/pages/100%25",
                                     "/v1/pages/" + "k" * 190])
def test_plain_addresses_are_taken_as_written(address):
    m = manifest()
    m["tabs"][1]["page"]["source"] = address
    assert taken(m)["tabs"][1]["source"] == address


@pytest.mark.parametrize("address,ok", [("/v1/plugin.json", True), ("/v1/plugin.json?v=2", True),
                                        ("/v1/plugins/kettles.json", True), ("/v1/", False), ("/v1//plugin.json", False),
                                        ("/v1/plugin.json#x", False), ("/v1/pl" + chr(0xFC) + "gin.json", False)])
def test_the_manifest_address_in_a_registration(address, ok):
    assert v1_address(address, "/v1/") is ok


def test_an_address_with_an_accent_is_refused_before_any_call_fails(tmp_path):
    # It used to plug in: its page opened (the browser escaped it) but a chat send or a form failed every time.
    register(tmp_path, "kettles")
    m = manifest()
    m["tabs"][1]["page"] = {"kind": "chat", "source": "/v1/pages/caf" + chr(0xE9)}
    m["tabs"][1].pop("find")
    m["agents"][0].pop("tabs")
    c, _ = console(tmp_path, {"21190": {"/v1/plugin.json": m}})
    assert services(c)["kettles"]["state"] == "refused"


def test_a_tab_with_nothing_after_pages_no_longer_shows():
    # "/v1/pages/" drew a tab whose page could never open (no page name), and its "who" covered nothing.
    m = manifest()
    m["tabs"][0]["page"]["source"] = "/v1/pages/"
    m["tabs"][0]["who"] = ["data_owner"]
    assert "tab 'overview': page needs a kind (summary, list, detail, form, chat, query) and a /v1/pages/ source" in refused(m)


# ------------------------------------------------------------ odd letters in names and labels

@pytest.mark.parametrize("text", [ZW, ZW * 3, WJ, BOM, FILLER, FILLER + " " + FILLER, chr(0x2800), chr(0x0301),
                                  "Kett" + RLO + "les", LRI + "Kettles", "Ket" + LS + "tles", "Ket" + PS + "tles",
                                  "Ket" + NEL + "tles", "Ket" + DEL + "tles", "Ket" + chr(7) + "tles", "Ket" + HALF])
def test_invisible_turned_or_broken_words_are_not_plain(text):
    assert plain_text(text, 40) is None


@pytest.mark.parametrize("text", ["Caf" + chr(0xE9) + " kettles", chr(0x6C34) + chr(0x58F6),
                                  chr(0x063A) + chr(0x0644) + chr(0x0627) + chr(0x064A) + chr(0x0627) + chr(0x062A),
                                  chr(0x1F469) + chr(0x200D) + chr(0x1F373) + " Cooks", "Kettles & teapots",
                                  "e" + chr(0x0301) + "clair", "100%", "A" + ZW + "B", "Soft" + chr(0xAD) + "ware"])
def test_accents_other_scripts_and_joined_emoji_are_plain(text):
    assert plain_text(text, 40) == text


@pytest.mark.parametrize("where", ["name", "tab", "agent", "request", "now", "section"])
def test_an_invisible_label_anywhere_is_refused(where):
    m = manifest()
    if where == "name":
        m["name"] = ZW + ZW
    elif where == "section":
        m["section"] = {"label": FILLER}
    else:
        part = {"tab": m["tabs"][0], "agent": m["agents"][0], "request": m["request_types"][0],
                "now": m["now_checks"][0]}[where]
        part["label"] = WJ
    assert len(refused(m)) == 1


def test_a_name_that_turns_itself_around_is_refused():
    assert refused(manifest(name=RLO + "selttek")) == ["name must be plain words, at most 40 characters"]


def test_settings_labels_follow_the_same_rule():
    good = {"sections": [{"key": "main", "label": "Main", "fields": [{"key": "room", "label": "Room", "kind": "text"}]}]}
    assert check_schema(good)[1] == []
    bad = copy.deepcopy(good)
    bad["sections"][0]["fields"][0]["label"] = ZW
    bad["sections"][0]["fields"][0]["help"] = "Ket" + LS + "tles"
    assert check_schema(bad) == (None, ["setting 'room': label is missing or too long (plain words, at most 120 characters)"])
    long = copy.deepcopy(good)
    long["sections"][0]["fields"][0]["label"] = "n" * 120
    assert check_schema(long)[1] == []
    long["sections"][0]["fields"][0]["label"] = "n" * 121
    assert len(check_schema(long)[1]) == 1
    bad = copy.deepcopy(good)
    bad["sections"][0]["label"] = RLO + "niam"
    assert check_schema(bad)[1] == ["settings section 'main': label is missing (plain words, at most 40 characters)"]


def test_half_a_letter_in_json_is_not_json():
    # json reads a lone surrogate escape as half a letter, which cannot be sent on as UTF-8.
    slash = chr(92)
    with pytest.raises(ValueError, match="half a letter"):
        limits.loads('{"name": "a' + slash + 'ud800"}')
    with pytest.raises(ValueError, match="half a letter"):
        limits.loads(('["' + slash + 'uDFFF"]').encode())
    pair = limits.loads('"' + slash + 'ud83d' + slash + 'ude00"')  # a whole letter written as a pair
    assert pair == chr(0x1F600)
    assert limits.loads('"' + slash + 'u00e9"') == chr(0xE9)


def test_a_manifest_with_half_a_letter_does_not_stop_the_console(tmp_path):
    # Its name could not be sent to the browser: every page listing plug-ins answered 500.
    register(tmp_path, "kettles", port=21190)
    register(tmp_path, "teapots", port=21191)
    raw = json.dumps(manifest()).replace('"Kettles"', '"Kettles ' + chr(92) + 'ud800"', 1).encode()
    c, _ = console(tmp_path, {"21190": {"/v1/plugin.json": raw},
                              "21191": {"/v1/plugin.json": manifest("teapots", name="Teapots")}})
    s = services(c)
    assert s["kettles"]["state"] == "down" and s["kettles"]["reasons"] == [
        "did not answer at http://127.0.0.1:21190 (it did not answer with JSON)"]
    assert s["teapots"]["state"] == "ok"
    for person in ("sam", "pat"):
        assert c.get("/api/v1/plugins", headers={"x-test-person": person}).status_code == 200


def test_a_page_with_half_a_letter_cannot_be_read_and_is_no_crash(tmp_path):
    register(tmp_path, "kettles")
    page = ('{"kind": "summary", "title": "Boiling ' + chr(92) + 'udc00"}').encode()
    c, _ = console(tmp_path, {"21190": {"/v1/plugin.json": manifest(), "/v1/pages/overview": page}})
    r = c.get("/api/v1/plugins/kettles/pages/overview", headers={"x-test-person": "sam"})
    assert r.status_code == 502 and "the console cannot read" in r.json()["error"]


# ------------------------------------------------------------ odd file names in the plug-ins folder

@pytest.mark.parametrize("name,reason", [
    ("Kettles", "id must be lower case letters, digits and single hyphens, at most 40 characters"),
    ("kettles.json", "the file is named kettles.json.json but its id is kettles"),
    ("kettles ", "the file is named kettles .json but its id is kettles"),
    ("k" + chr(0xE9) + "ttles", "the file is named k" + chr(0xE9) + "ttles.json but its id is kettles"),
])
def test_a_file_name_that_is_not_the_id_is_refused_by_name(tmp_path, name, reason):
    (tmp_path / f"{name}.json").write_text(json.dumps({"id": "kettles" if name != "Kettles" else "Kettles",
                                                       "base_url": "http://127.0.0.1:21190"}))
    c, _ = console(tmp_path, {"21190": {"/v1/plugin.json": manifest()}})
    s = services(c)
    assert s[name]["state"] == "refused" and s[name]["reasons"] == [reason]


@pytest.mark.skipif(sys.platform != "linux", reason="file names of any bytes")
def test_a_file_name_that_is_not_utf8_is_shown_and_does_not_stop_services(tmp_path):
    raw = os.fsencode(tmp_path) + b"/k" + bytes([0xFF]) + b"ttles.json"
    with open(raw, "w") as f:
        f.write(json.dumps({"id": "kettles", "base_url": "http://127.0.0.1:21190"}))
    register(tmp_path, "teapots", port=21191)
    c, _ = console(tmp_path, {"21191": {"/v1/plugin.json": manifest("teapots", name="Teapots")}})
    s = services(c)
    odd = "k" + chr(0xFFFD) + "ttles"
    assert s[odd]["state"] == "refused" and s[odd]["reasons"] == [f"the file is named {odd}.json but its id is kettles"]
    assert s["teapots"]["state"] == "ok"


@pytest.mark.skipif(sys.platform != "linux", reason="file names of any bytes")
def test_a_bad_file_that_is_not_utf8_reads_its_own_reason(tmp_path):
    raw = os.fsencode(tmp_path) + b"/" + bytes([0xFE]) + b".json"
    with open(raw, "w") as f:
        f.write("not json")
    c, _ = console(tmp_path, {})
    s = services(c)
    assert s[chr(0xFFFD)]["reasons"] == ["the registration file is not valid JSON"]


def test_a_registration_whose_manifest_address_is_odd_is_never_fetched(tmp_path):
    (tmp_path / "kettles.json").write_text(json.dumps({"id": "kettles", "base_url": "http://127.0.0.1:21190",
                                                       "manifest": "/v1/plugin.json#latest"}))
    asked: list[str] = []

    def fetch(reg):
        asked.append(reg["manifest"])
        return manifest()
    [p] = Registry(tmp_path, fetch).plugins()
    assert p.state == "refused" and asked == []
    assert p.reasons == ["manifest must be a /v1/ address (normally /v1/plugin.json)"]
