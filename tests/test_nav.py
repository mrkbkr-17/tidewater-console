"""The console menu built from plug-in manifests: each tool its own entry with
its tabs in manifest order, who may see each tab, and the pages behind tabs a person may not see. Made-up tools
answer through a scripted transport; nothing leaves the machine."""

from __future__ import annotations

import copy
import json
import os
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console.plugins.api import NOT_PLUGGED_IN, build_router, page_visible
from tidewater_console.plugins.client import Caller
from tidewater_console.plugins.registry import MAX_TABS, Plugin, Registry, check_manifest

TOKEN = "made-up-token-" + "n" * 40
PEOPLE = {
    "pat": {"id": "pat", "name": "Pat Reader", "roles": ["reader"]},
    "dana": {"id": "dana", "name": "Dana Owner", "roles": ["data_owner"]},
    "ollie": {"id": "ollie", "name": "Ollie Both", "roles": ["reader", "project_owner"]},
    "nobody": {"id": "nobody", "name": "No Roles", "roles": []},
    "sam": {"id": "sam", "name": "Sam Team", "roles": ["tidewater_admin"]},
}


def tab(key: str, label: str, kind: str = "summary", who: Any = None, source: str | None = None, **more: Any) -> dict:
    t = {"key": key, "label": label, "page": {"kind": kind, "source": source or f"/v1/pages/{key}"}, **more}
    if who is not None:
        t["who"] = who
    return t


def manifest(pid: str, name: str, tabs: list[dict], **more: Any) -> dict:
    return {"contract": "v1", "id": pid, "name": name, "version": "1.0.0", "tabs": tabs, **more}


# Five made-up tools: their names say nothing about any real product.
TOOLS = {
    "anchors": manifest("anchors", "Anchor log", [tab("log", "Log", "list", ["everyone"], find=True)]),
    "buoys": manifest("buoys", "Buoy watch", [
        tab("overview", "Overview", who=["everyone"]),
        tab("fleet", "Fleet", "list", ["data_owner"]),
        tab("admin", "Admin", "list", ["tidewater_admin"]),
        tab("chat", "Chat", "chat", ["project_owner"]),
    ], section={"label": "Buoys"}, home={"lead": "overview"}),
    "charts": manifest("charts", "Chart room", [
        tab("secret", "Secret", who=[]),
        tab("both", "Both", "list", ["everyone", "data_owner"]),
        tab("single", "Single", who="reader"),
    ], section={"label": "Charts", "icon": "anchor"}, colour="teal"),
    "docks": manifest("docks", "Dock team", [
        tab("board", "Board", who=["tidewater_admin"]), tab("rota", "Rota", "list", ["tidewater_admin"]),
    ], home={"lead": "board"}, settings={"sections": [{"key": "main", "label": "Main", "fields": [
        {"key": "berths", "label": "Berths", "kind": "number", "default": 4}]}]}),
    "eddies": manifest("eddies", "Eddy finder", [
        tab("summary", "Summary", who=["everyone"]),
        tab("hidden", "Hidden", "list", ["data_owner"], source="/v1/pages/area"),
        tab("open", "Open", "list", ["everyone"], source="/v1/pages/area/open"),
        tab("same-a", "Same A", "list", ["data_owner"], source="/v1/pages/shared"),
        tab("same-b", "Same B", "list", ["reader"], source="/v1/pages/shared"),
        tab("query", "Query", "list", ["data_owner"], source="/v1/pages/q?view=wide"),
    ], home={"lead": "summary"}),
}


class Scripted:
    def __init__(self, manifests: dict[str, dict]) -> None:
        self.manifests = manifests
        self.calls: list[tuple[str, str]] = []
        self.down: set[str] = set()

    def __call__(self, method, url, headers, body, timeout):
        parts = urlsplit(url)
        host = parts.hostname.split(".")[0]
        self.calls.append((host, parts.path))
        if host in self.down:
            raise ConnectionRefusedError("nothing listening")
        if parts.path == "/v1/plugin.json":
            return 200, json.dumps(self.manifests[host]).encode()
        return 200, json.dumps({"kind": "summary", "title": f"{host} {parts.path}"}).encode()


@pytest.fixture()
def world(tmp_path):
    tok = tmp_path / "tools.token"
    tok.write_text(TOKEN)
    os.chmod(tok, 0o600)
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    manifests = copy.deepcopy(TOOLS)
    for pid in manifests:
        (folder / f"{pid}.json").write_text(json.dumps({"id": pid, "base_url": f"http://{pid}.test", "token_file": str(tok)}))
    t = Scripted(manifests)
    caller = Caller(t, timeout=1)
    reg = Registry(folder, caller.fetch_manifest)
    app = FastAPI()
    app.include_router(build_router(reg, caller, lambda r: PEOPLE.get(r.headers.get("x-test-person", ""))))
    return {"t": t, "client": TestClient(app), "registry": reg, "folder": folder}


def menu(w, who: str) -> dict[str, Any]:
    r = w["client"].get("/api/v1/plugins", headers={"x-test-person": who})
    assert r.status_code == 200
    return r.json()


def entries(w, who: str) -> dict[str, list[str]]:
    return {p["section"]["label"]: [t["key"] for t in p["tabs"]] for p in menu(w, who)["plugins"]}


def page(w, who: str, pid: str, key: str):
    return w["client"].get(f"/api/v1/plugins/{pid}/pages/{key}", headers={"x-test-person": who})


# ------------------------------------------------------------ one entry per tool, tabs in manifest order

def test_the_team_sees_one_entry_per_tool_in_file_order_with_every_tab_in_manifest_order(world):
    assert entries(world, "sam") == {
        "Anchor log": ["log"],
        "Buoys": ["overview", "fleet", "admin", "chat"],
        "Charts": ["secret", "both", "single"],
        "Dock team": ["board", "rota"],
        "Eddy finder": ["summary", "hidden", "open", "same-a", "same-b", "query"],
    }


def test_the_entry_label_is_the_section_label_else_the_name_and_unknown_fields_are_ignored(world):
    tools = {p["id"]: p for p in menu(world, "sam")["plugins"]}
    assert tools["anchors"]["section"] == {"label": "Anchor log"}
    assert tools["charts"]["section"] == {"label": "Charts"}  # its icon and colour are not passed on
    assert "colour" not in tools["charts"]
    assert set(tools["anchors"]["tabs"][0]) == {"key", "label", "kind", "source", "find"}
    assert "who" not in tools["buoys"]["tabs"][0]  # the browser never learns who else may see a tab


def test_a_tool_not_answering_keeps_its_entry_and_says_so(world):
    menu(world, "sam")
    world["t"].down.add("buoys")
    world["registry"].plugins(force=True)
    tools = {p["id"]: p for p in menu(world, "sam")["plugins"]}
    assert tools["buoys"]["answering"] is False and [t["key"] for t in tools["buoys"]["tabs"]][0] == "overview"


def test_a_tool_never_seen_and_not_answering_has_no_entry(world):
    world["t"].down.add("anchors")
    assert "Anchor log" not in entries(world, "sam")
    assert next(r for r in menu(world, "sam")["registered"] if r["id"] == "anchors")["state"] == "down"


# ------------------------------------------------------------ who may see

@pytest.mark.parametrize("who", ["pat", "dana", "ollie", "nobody"])
def test_somebody_who_is_no_admin_sees_no_tool_whatever_its_who_says(world, who):
    assert entries(world, who) == {} and "registered" not in menu(world, who)
    for pid, key in (("anchors", "log"), ("buoys", "admin"), ("charts", "both"), ("eddies", "shared")):
        assert page(world, who, pid, key).json() == {"error": NOT_PLUGGED_IN}
    assert not [c for c in world["t"].calls if c[1] != "/v1/plugin.json"]


def test_a_person_with_no_roles_sees_no_tool_not_even_a_tab_for_everyone(world):
    # It used to show them every tab for everyone: "everyone" is everyone with a role.
    assert entries(world, "nobody") == {}
    assert page(world, "nobody", "anchors", "log").json() == {"error": NOT_PLUGGED_IN}


def test_a_tool_whose_tabs_are_all_for_the_team_has_no_entry_for_others(world):
    for who in ("pat", "dana", "ollie", "nobody"):
        assert "Dock team" not in entries(world, who)
        assert page(world, who, "docks", "board").status_code == 404


def test_an_admin_has_the_settings_and_home_of_each_tool(world):
    team = {p["id"]: p for p in menu(world, "sam")["plugins"]}
    assert len(menu(world, "sam")["registered"]) == 5 and team["docks"]["settings"] is True
    assert {k: team[k].get("home") for k in ("buoys", "docks", "eddies")} == {
        "buoys": {"lead": "overview"}, "docks": {"lead": "board"}, "eddies": {"lead": "summary"}}


def test_a_team_role_set_by_the_console_sees_every_tab(world, tmp_path):
    caller = Caller(world["t"], timeout=1)
    app = FastAPI()
    app.include_router(build_router(world["registry"], caller, lambda r: {"id": "o", "name": "Op", "roles": ["operators"]},
                                    team_role="operators"))
    got = TestClient(app).get("/api/v1/plugins").json()
    assert {p["id"]: len(p["tabs"]) for p in got["plugins"]} == {"anchors": 1, "buoys": 4, "charts": 3, "docks": 2, "eddies": 6}


# ------------------------------------------------------------ Home's lead names a tab


# ------------------------------------------------------------ the pages behind the tabs

def test_an_admin_opens_every_page_whatever_its_who_says(world):
    for pid, key in (("buoys", "admin"), ("buoys", "fleet"), ("charts", "secret"), ("eddies", "area/x"), ("eddies", "q")):
        assert page(world, "sam", pid, key).status_code == 200


def test_a_card_under_a_hidden_tab_is_refused_too(world):
    assert page(world, "pat", "buoys", "admin/row-1").status_code == 404
    assert page(world, "pat", "buoys", "admin//row-1/").status_code == 404
    assert page(world, "sam", "buoys", "admin/row-1").json()["title"] == "buoys /v1/pages/admin/row-1"


def test_a_page_under_no_tab_is_the_tools_to_refuse(world):
    r = page(world, "sam", "buoys", "agents/runner")
    assert r.status_code == 200 and ("buoys", "/v1/pages/agents/runner") in world["t"].calls


def test_a_tool_the_person_has_no_tab_of_is_not_there_at_all(world):
    assert page(world, "pat", "docks", "anything").json() == {"error": NOT_PLUGGED_IN}


def test_page_visible_on_its_own():
    p = Plugin("x", "x.json", "ok", manifest={"tabs": [
        {"key": "a", "source": "/v1/pages/a"}, {"key": "b", "source": "/v1/pages/a/b"},
        {"key": "c", "source": "/v1/pages/shared"}, {"key": "d", "source": "/v1/pages/shared"}, {"key": "e", "source": "/v1/pages/q?view=wide"}]})
    now = frozenset({"b", "c"})   # what the tool shows now (tabs_now.py)
    assert page_visible(p, "a/b/c", now) and not page_visible(p, "a", now) and not page_visible(p, "a/c", now)   # the nearest tab decides
    assert page_visible(p, "shared", now) and not page_visible(p, "q", now)   # one of two tabs on a page is enough; a tab's query is not its page
    assert page_visible(p, "agents/runner", now) and page_visible(p, "ab", now)   # under no tab: the tool's to refuse
    assert page_visible(p, "a/c") and page_visible(Plugin("y", "y.json", "ok"), "a", now)


# ------------------------------------------------------------ manifests that ask for more than the menu allows

def check(m: dict) -> list[str]:
    got, problems = check_manifest(m, m["id"])
    assert got is None
    return problems


def test_a_tool_asks_for_one_entry_only():
    for extra in ({"sections": [{"label": "A"}, {"label": "B"}]}, {"menu": []}, {"menu_entries": 2}):
        assert "a plug-in has one menu entry of its own (section), never several" in check(
            manifest("x", "X", [tab("a", "A")], **extra))


def test_an_entry_label_is_plain_and_short():
    assert "section label: plain words, at most 40 characters" in check(manifest("x", "X", [tab("a", "A")], section={"label": "L" * 41}))
    assert "section label: plain words, at most 40 characters" in check(manifest("x", "X", [tab("a", "A")], section={"label": "a\nb"}))
    assert "section label: plain words, at most 40 characters" in check(manifest("x", "X", [tab("a", "A")], section={"label": 7}))
    assert 'section must be an object, for example {"label": "S3"}' in check(manifest("x", "X", [tab("a", "A")], section="S3"))


def test_an_entry_label_is_trimmed_and_an_empty_section_takes_the_name():
    got, _ = check_manifest(manifest("x", "X tool", [tab("a", "A")], section={"label": "  Docks  "}), "x")
    assert got["section"] == {"label": "Docks"}
    got, _ = check_manifest(manifest("x", "X tool", [tab("a", "A")], section={}), "x")
    assert got["section"] == {"label": "X tool"}


def test_tabs_have_limits():
    many = [tab(f"t{i}", f"T{i}") for i in range(MAX_TABS + 1)]
    assert f"at most {MAX_TABS} tabs" in check(manifest("x", "X", many))
    assert "tab 'a': the key is used twice" in check(manifest("x", "X", [tab("a", "A"), tab("a", "B")]))
    assert "tab 'a': label is missing (plain words, at most 40 characters)" in check(manifest("x", "X", [tab("a", "")]))
    assert "tab 'A B': key must be lower case letters, digits, - or _" in check(manifest("x", "X", [tab("A B", "A")]))
    assert "tabs must be a list" in check(manifest("x", "X", {"a": tab("a", "A")}))  # type: ignore[arg-type]
    assert "tab 'a': page needs a kind (summary, list, detail, form, chat, query) and a /v1/pages/ source" in check(
        manifest("x", "X", [tab("a", "A", source="/v1/pages/../admin")]))


@pytest.mark.parametrize("who", [["reader", "reader"], "everyone", [], ["Readers!"], [3], {"role": "reader"}, None])
def test_who_is_ignored_whatever_it_says(who):
    got, problems = check_manifest(manifest("x", "X", [{**tab("a", "A"), "who": who}]), "x")
    assert not problems and "who" not in got["tabs"][0]


def test_a_tool_with_no_tabs_has_no_entry_but_is_plugged_in(world):
    world["t"].manifests["anchors"]["tabs"] = []
    world["registry"].plugins(force=True)
    team = menu(world, "sam")
    assert next(p for p in team["plugins"] if p["id"] == "anchors")["tabs"] == []
    assert next(r for r in team["registered"] if r["id"] == "anchors")["state"] == "ok"
    assert "Anchor log" not in entries(world, "pat")


def test_a_tool_refused_later_loses_its_entry(world):
    assert "Anchor log" in entries(world, "sam")
    world["t"].manifests["anchors"]["sections"] = [{"label": "A"}, {"label": "B"}]
    world["registry"].plugins(force=True)
    assert "Anchor log" not in entries(world, "sam")
    reg = next(r for r in menu(world, "sam")["registered"] if r["id"] == "anchors")
    assert reg["state"] == "refused" and reg["reasons"] == ["a plug-in has one menu entry of its own (section), never several"]


def test_a_tabs_old_section_field_is_ignored(world):
    world["t"].manifests["anchors"]["tabs"][0]["section"] = "operate"
    world["registry"].plugins(force=True)
    assert entries(world, "sam")["Anchor log"] == ["log"]


def test_signed_out_there_is_no_menu(world):
    assert world["client"].get("/api/v1/plugins").status_code == 401
