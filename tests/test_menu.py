"""The menu across tools: the order of the tools' entries, duplicates (labels,
tabs, Home lead claims, registration files) and hidden entries, with made-up tools through a scripted transport.
Nothing leaves the machine; the tools' names say nothing about any real product."""

from __future__ import annotations

import json
import os
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import Caller
from tidewater_console.plugins.registry import MAX_PLUGINS, Registry, check_manifest

TOKEN = "made-up-token-" + "m" * 40
PEOPLE = {
    "pat": {"id": "pat", "name": "Pat Reader", "roles": ["reader"]},
    "dana": {"id": "dana", "name": "Dana Owner", "roles": ["data_owner"]},
    "sam": {"id": "sam", "name": "Sam Team", "roles": ["tidewater_admin"]},
}


def tab(key: str, label: str, kind: str = "summary", who: Any = None, source: str | None = None) -> dict:
    t: dict[str, Any] = {"key": key, "label": label, "page": {"kind": kind, "source": source or f"/v1/pages/{key}"}}
    if who is not None:
        t["who"] = who
    return t


def manifest(pid: str, name: str, tabs: list[dict] | None = None, **more: Any) -> dict:
    return {"contract": "v1", "id": pid, "name": name, "version": "1.0.0",
            "tabs": tabs if tabs is not None else [tab("main", "Main")], **more}


class Scripted:
    """Answers for every made-up host by its first label (http://<host>.test); a host in down does not answer."""

    def __init__(self) -> None:
        self.manifests: dict[str, Any] = {}
        self.down: set[str] = set()
        self.calls: list[tuple[str, str]] = []

    def __call__(self, method, url, headers, body, timeout):
        parts = urlsplit(url)
        host = parts.hostname.split(".")[0]
        self.calls.append((host, parts.path))
        if host in self.down:
            raise ConnectionRefusedError("nothing listening")
        if parts.path == "/v1/plugin.json":
            return 200, json.dumps(self.manifests[host]).encode()
        return 200, json.dumps({"kind": "summary", "title": f"{host} {parts.path}"}).encode()


class World:
    def __init__(self, tmp_path) -> None:
        self.tok = tmp_path / "tools.token"
        self.tok.write_text(TOKEN)
        os.chmod(self.tok, 0o600)
        self.folder = tmp_path / "plugins.d"
        self.folder.mkdir()
        self.t = Scripted()
        caller = Caller(self.t, timeout=1)
        self.registry = Registry(self.folder, caller.fetch_manifest)
        app = FastAPI()
        app.include_router(build_router(self.registry, caller, lambda r: PEOPLE.get(r.headers.get("x-test-person", ""))))
        self.client = TestClient(app)

    def add(self, pid: str, m: dict | None = None, host: str | None = None, file: str | None = None) -> None:
        host = host or pid
        if m is not None:
            self.t.manifests[host] = m
        (self.folder / (file or f"{pid}.json")).write_text(
            json.dumps({"id": pid, "base_url": f"http://{host}.test", "token_file": str(self.tok)}))

    def menu(self, who: str = "sam") -> dict[str, Any]:
        r = self.client.get("/api/v1/plugins", headers={"x-test-person": who})
        assert r.status_code == 200
        return r.json()

    def ids(self, who: str = "sam") -> list[str]:
        return [p["id"] for p in self.menu(who)["plugins"]]

    def labels(self, who: str = "sam") -> list[str]:
        return [p["section"]["label"] for p in self.menu(who)["plugins"]]

    def registered(self) -> dict[str, dict]:
        return {r["id"]: r for r in self.menu()["registered"]}

    def get(self, path: str, who: str = "sam"):
        return self.client.get(path, headers={"x-test-person": who})


@pytest.fixture()
def w(tmp_path):
    return World(tmp_path)


# ------------------------------------------------------------ the order of the entries


def test_entries_come_in_id_order_whatever_order_the_files_were_written(w):
    for pid in ("tides", "anchors", "moorings", "buoys"):
        w.add(pid, manifest(pid, pid.title()))
    assert w.ids() == ["anchors", "buoys", "moorings", "tides"]
    assert list(w.registered()) == ["anchors", "buoys", "moorings", "tides"]


def test_an_id_that_starts_another_comes_first(w):
    # Found by these tests: files were sorted by file name, so "reef-log.json" came before "reef.json" ("-" sorts before
    # "."), and Home's lead, "the first tool by id" (contract section 3), went to reef-log.
    for pid in ("reef2", "reef-log", "reef", "reefs"):
        w.add(pid, manifest(pid, pid))
    assert w.ids() == ["reef", "reef-log", "reef2", "reefs"]


def test_a_tool_that_stops_answering_and_comes_back_keeps_its_place(w):
    for pid in ("anchors", "buoys", "charts"):
        w.add(pid, manifest(pid, pid))
    assert w.ids() == ["anchors", "buoys", "charts"]
    w.t.down.add("buoys")
    w.registry.plugins(force=True)
    doc = w.menu()
    assert [p["id"] for p in doc["plugins"]] == ["anchors", "buoys", "charts"]
    assert [p["answering"] for p in doc["plugins"]] == [True, False, True]
    w.t.down.clear()
    w.registry.plugins(force=True)
    assert w.ids() == ["anchors", "buoys", "charts"]


def test_a_new_tool_takes_its_place_by_id_and_a_removed_one_leaves_no_gap(w):
    for pid in ("anchors", "charts"):
        w.add(pid, manifest(pid, pid))
    assert w.ids() == ["anchors", "charts"]
    w.add("buoys", manifest("buoys", "buoys"))
    w.registry.plugins(force=True)
    assert w.ids() == ["anchors", "buoys", "charts"]
    (w.folder / "anchors.json").unlink()
    w.registry.plugins(force=True)
    assert w.ids() == ["buoys", "charts"]


def test_the_order_is_by_id_not_by_label_or_name(w):
    w.add("anchors", manifest("anchors", "Zulu", section={"label": "Zulu"}))
    w.add("buoys", manifest("buoys", "Alpha"))
    assert w.labels() == ["Zulu", "Alpha"]


def test_a_refused_tool_between_two_others_leaves_them_in_order(w):
    w.add("anchors", manifest("anchors", "A"))
    w.add("buoys", {"contract": "v1", "id": "buoys"})  # no name, no version
    w.add("charts", manifest("charts", "C"))
    assert w.ids() == ["anchors", "charts"]
    assert w.registered()["buoys"]["state"] == "refused"
    assert list(w.registered()) == ["anchors", "buoys", "charts"]


def test_past_the_limit_the_last_ids_are_left_out_not_the_last_files_written(w):
    ids = [f"t{n:02d}" for n in range(MAX_PLUGINS)] + ["t-extra"]
    for pid in reversed(ids):
        w.add(pid, manifest(pid, pid))
    # "t-extra" sorts before "t00" by id: the one left out is the last by id, t49.
    shown = w.ids()
    assert len(shown) == MAX_PLUGINS
    assert shown[0] == "t-extra" and "t49" not in shown
    assert w.registered()["t49"]["state"] == "refused"


def test_tabs_keep_manifest_order(w):
    w.add("buoys", manifest("buoys", "Buoys", [
        tab("zeta", "Zeta", who=["reader"]), tab("alpha", "Alpha", who=["tidewater_admin"]), tab("mid", "Mid"),
        tab("beta", "Beta", who=["reader"])]))
    assert [t["key"] for t in w.menu()["plugins"][0]["tabs"]] == ["zeta", "alpha", "mid", "beta"]


def test_the_shared_lists_follow_the_menus_order(w):
    for pid in ("reef-log", "reef"):
        w.add(pid, manifest(pid, pid, agents=[{"key": "a", "label": "A"}], now_checks=[{"key": "n", "label": "N"}]))
    rows = w.get("/api/v1/plugins/agents").json()["rows"]
    assert [r["plugin"] for r in rows] == ["reef", "reef-log"]
    lines = w.get("/api/v1/plugins/now").json()["lines"]
    assert [ln["plugin"] for ln in lines] == ["reef", "reef-log"]


# ------------------------------------------------------------ duplicates


def test_two_tools_with_the_same_entry_label_both_keep_their_own_entry_and_addresses(w):
    w.add("anchors", manifest("anchors", "Anchor log", section={"label": "Harbour"}))
    w.add("buoys", manifest("buoys", "Buoy watch", section={"label": "Harbour"}))
    doc = w.menu()
    assert [(p["id"], p["section"]["label"]) for p in doc["plugins"]] == [("anchors", "Harbour"), ("buoys", "Harbour")]
    assert w.get("/api/v1/plugins/anchors/pages/main").json()["title"] == "anchors /v1/pages/main"
    assert w.get("/api/v1/plugins/buoys/pages/main").json()["title"] == "buoys /v1/pages/main"


def test_a_tool_may_take_the_name_of_a_console_entry_and_keeps_its_own_id(w):
    w.add("homes", manifest("homes", "Home", section={"label": "Settings"}))
    p = w.menu()["plugins"][0]
    assert (p["id"], p["name"], p["section"]["label"]) == ("homes", "Home", "Settings")


def test_two_tools_may_use_the_same_tab_keys(w):
    w.add("anchors", manifest("anchors", "A", [tab("overview", "Overview"), tab("list", "List", "list")]))
    w.add("buoys", manifest("buoys", "B", [tab("overview", "Overview"), tab("list", "List", "list")]))
    doc = w.menu()
    assert [[t["key"] for t in p["tabs"]] for p in doc["plugins"]] == [["overview", "list"], ["overview", "list"]]
    w.t.calls.clear()
    assert w.get("/api/v1/plugins/buoys/pages/list").status_code == 200
    assert ("buoys", "/v1/pages/list") in w.t.calls and not any(h == "anchors" for h, _ in w.t.calls)


def test_a_tab_key_twice_in_one_tool_refuses_the_manifest(w):
    w.add("buoys", manifest("buoys", "B", [tab("main", "One"), tab("main", "Two", source="/v1/pages/two")]))
    assert w.ids() == []
    assert w.registered()["buoys"]["reasons"] == ["tab 'main': the key is used twice"]


def test_two_tabs_with_the_same_label_in_one_tool_are_both_kept(w):
    w.add("buoys", manifest("buoys", "B", [tab("north", "Fleet", "list"), tab("south", "Fleet", "list")]))
    assert [(t["key"], t["label"]) for t in w.menu()["plugins"][0]["tabs"]] == [("north", "Fleet"), ("south", "Fleet")]


def test_labels_that_differ_only_by_spaces_are_trimmed_to_one_text(w):
    m, problems = check_manifest(manifest("buoys", "  Buoys  ", [tab("a", " Fleet "), tab("b", "Fleet")],
                                          section={"label": "  Harbour "}), "buoys")
    assert problems == []
    assert m["name"] == "Buoys" and m["section"] == {"label": "Harbour"}
    assert [t["label"] for t in m["tabs"]] == ["Fleet", "Fleet"]


def test_two_tools_claiming_homes_lead_both_send_the_claim_in_id_order(w):
    # Contract section 3: several claims, the first tool by id leads. The browser takes the first claim in the order
    # the server sends, so the server's order must be by id.
    w.add("reef-log", manifest("reef-log", "Log", home={"lead": "main"}))
    w.add("reef", manifest("reef", "Reef", home={"lead": "main"}))
    doc = w.menu()
    assert [(p["id"], p.get("home")) for p in doc["plugins"]] == [("reef", {"lead": "main"}), ("reef-log", {"lead": "main"})]


def test_two_registration_files_for_one_tool_plug_in_the_one_whose_id_it_says(w):
    w.t.manifests["kelp"] = manifest("kelp", "Kelp")
    w.add("kelp", host="kelp")
    w.add("kelp-copy", host="kelp")
    assert w.ids() == ["kelp"]
    assert w.registered()["kelp-copy"]["state"] == "refused"
    assert w.registered()["kelp-copy"]["reasons"] == ["the manifest's id ('kelp') is not the registered id (kelp-copy)"]


def test_files_that_are_not_registrations_make_no_entry(w):
    w.add("kelp", manifest("kelp", "Kelp"))
    w.add("kelp", file=".kelp.json")
    w.add("kelp", file="kelp.json.bak")
    w.add("kelp", file="kelp.JSON")
    (w.folder / "folder.json").mkdir()
    assert w.ids() == ["kelp"]
    assert list(w.registered()) == ["kelp"]


def test_a_file_name_in_capitals_is_refused_not_a_second_entry(w):
    w.add("kelp", manifest("kelp", "Kelp"))
    (w.folder / "Kelp.json").write_text(json.dumps({"id": "Kelp", "base_url": "http://kelp.test"}))
    assert w.ids() == ["kelp"]
    assert w.registered()["Kelp"]["state"] == "refused"


def test_a_tool_asking_for_two_entries_is_refused(w):
    w.add("anchors", manifest("anchors", "A", [tab("a", "A", who=["reader", "reader"])]))
    w.add("buoys", manifest("buoys", "B", sections=[{"label": "B1"}, {"label": "B2"}]))
    assert w.ids("sam") == ["anchors"]
    assert w.registered()["buoys"]["reasons"] == ["a plug-in has one menu entry of its own (section), never several"]


# ------------------------------------------------------------ hidden entries


def test_the_menu_is_an_admins_and_nobody_elses_whatever_who_says(w):
    for pid, who in (("anchors", ["data_owner"]), ("buoys", ["reader"]), ("charts", ["tidewater_admin"]), ("docks", ["everyone"])):
        w.add(pid, manifest(pid, pid, [tab("main", "Main", who=who)]))
    assert w.ids("sam") == ["anchors", "buoys", "charts", "docks"]
    assert w.ids("pat") == w.ids("dana") == []
    assert w.get("/api/v1/plugins/buoys/pages/main", "pat").status_code == 404


def test_a_tool_with_no_tabs_has_no_entry_for_anyone_but_is_listed_for_the_team(w):
    w.add("anchors", manifest("anchors", "A", []))
    assert w.menu("pat")["plugins"] == []
    assert w.menu()["plugins"][0]["tabs"] == []  # the team's list: the browser draws no entry for it
    assert w.registered()["anchors"]["state"] == "ok"


def test_a_hidden_entrys_agents_now_lines_and_settings_are_not_sent_to_a_reader(w):
    w.add("anchors", manifest("anchors", "A", [tab("main", "Main", who=["tidewater_admin"])],
                              agents=[{"key": "a", "label": "A"}], now_checks=[{"key": "n", "label": "N"}]))
    assert w.menu("pat")["plugins"] == []
    assert "registered" not in w.menu("pat")
    assert w.get("/api/v1/plugins/anchors/pages/main", "pat").status_code == 404
    assert w.get("/api/v1/plugins/anchors/settings", "pat").status_code in (403, 404)


def test_a_tool_not_answering_whose_entry_was_hidden_stays_hidden(w):
    w.add("anchors", manifest("anchors", "A", [tab("main", "Main", who=["tidewater_admin"])]))
    assert w.ids("pat") == []
    w.t.down.add("anchors")
    w.registry.plugins(force=True)
    assert w.ids("pat") == []
    assert w.ids("sam") == ["anchors"]
