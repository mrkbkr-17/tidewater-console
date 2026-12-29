"""Tabs that come and go (contract section 5): a tool with nothing in it yet shows its list alone. Offline, a made-up tool."""

from __future__ import annotations

import json
from typing import Any
from urllib.parse import urlsplit

import pytest

from test_menu import World, manifest, tab

ALL = ["overview", "pots", "costs"]


@pytest.fixture()
def kiln(tmp_path, monkeypatch):
    monkeypatch.setattr("tidewater_console.plugins.tabs_now.KEPT", 0.0)
    w = World(tmp_path)
    tabs = [{**tab("overview", "Overview"), "was": ["start"]}, tab("pots", "Pots", "list"), tab("costs", "Costs", who=["tidewater_admin"])]
    tasks = [{"key": "see", "label": "See the overview", "opens": {"tab": "overview"}}, {"key": "one", "label": "One cost", "opens": {"page": "/v1/pages/costs/one"}},
             {"key": "new", "label": "New pot", "opens": {"form": "/v1/forms/new"}}]
    w.t.manifests["kiln"] = manifest("kiln", "Kiln", tabs, tabs_change=True, tasks=tasks, home={"lead": "overview"})
    w.says: dict[str, Any] = {"/v1/status": {"tone": "idle", "tabs_now": ["pots"]}, "/v1/pages/pots": {"kind": "list", "title": "Pots", "rows": []}}
    plain = w.t.__class__.__call__

    def answer(self, method, url, headers, body, timeout):
        path = urlsplit(url).path
        got = plain(self, method, url, headers, body, timeout)
        return (200, json.dumps(w.says[path]).encode()) if path in w.says else got

    monkeypatch.setattr(w.t.__class__, "__call__", answer)
    w.add("kiln")
    return w


def tool(w: World, who: str = "sam") -> dict[str, Any]:
    [p] = w.menu(who)["plugins"]
    return p


def keys(w: World, who: str = "sam") -> list[str]:
    return [t["key"] for t in tool(w, who)["tabs"]]


def test_nothing_yet_is_one_page_and_the_rest_comes_with_the_first_thing(kiln):
    p = tool(kiln)
    assert [t["key"] for t in p["tabs"]] == ["pots"] and p["away"] == ["overview", "start", "costs"]
    assert "home" not in p and [t["key"] for t in p["tasks"]] == ["new"]
    kiln.says["/v1/status"]["tabs_now"] = ["costs", "pots", "overview", "unknown"]
    p = tool(kiln)
    assert [t["key"] for t in p["tabs"]] == ALL and p["away"] == [] and p["home"] == {"lead": "overview"}
    assert [t["key"] for t in p["tasks"]] == ["see", "one", "new"]


def test_a_hidden_tabs_page_is_refused_and_opens_at_once_with_the_first_thing(kiln):
    for key in ("overview", "costs/one"):
        assert kiln.get(f"/api/v1/plugins/kiln/pages/{key}").status_code == 404
    assert kiln.get("/api/v1/plugins/kiln/pages/pots").status_code == 200
    assert kiln.get("/api/v1/plugins/kiln/pages/elsewhere").status_code == 200   # under no tab: the tool's to refuse
    kiln.says["/v1/status"]["tabs_now"] = ALL
    assert kiln.get("/api/v1/plugins/kiln/pages/overview").status_code == 200


def test_an_answer_a_moment_old_never_refuses_a_page(kiln, monkeypatch):
    monkeypatch.setattr("tidewater_console.plugins.tabs_now.KEPT", 60.0)
    assert keys(kiln) == ["pots"]
    kiln.says["/v1/status"]["tabs_now"] = ALL
    assert keys(kiln) == ["pots"]
    assert kiln.get("/api/v1/plugins/kiln/pages/overview").status_code == 200
    assert keys(kiln) == ALL


def test_a_page_that_says_it_counts_at_once(kiln, monkeypatch):
    monkeypatch.setattr("tidewater_console.plugins.tabs_now.KEPT", 60.0)
    assert keys(kiln) == ["pots"]
    kiln.says["/v1/pages/pots"]["tabs_now"] = ALL
    kiln.get("/api/v1/plugins/kiln/pages/pots")
    assert keys(kiln) == ALL


@pytest.mark.parametrize("odd", [None, [], ["unknown"], "pots", {"pots": True}, [["pots"]]])
def test_not_said_keeps_what_was_said_last_and_is_every_tab_before_that(kiln, odd):
    kiln.says["/v1/status"] = {"tone": "ok", "tabs_now": odd}
    assert keys(kiln) == ALL
    kiln.says["/v1/status"] = {"tabs_now": ["pots"]}
    assert keys(kiln) == ["pots"]
    kiln.says["/v1/status"] = {"tone": "ok", "tabs_now": odd}
    assert keys(kiln) == ["pots"]


def test_somebody_who_is_no_admin_gets_no_tab_whichever_show(kiln):
    for shown in (["pots"], ["costs"], ALL):
        kiln.says["/v1/status"]["tabs_now"] = shown
        assert keys(kiln) == shown and kiln.menu("pat")["plugins"] == []
        for key in ALL:
            assert kiln.get(f"/api/v1/plugins/kiln/pages/{key}", "pat").status_code == 404


def test_a_button_of_needs_you_that_leads_to_a_hidden_tab_is_left_out(kiln):
    kiln.says["/v1/needs"] = {"items": [{"id": "a", "title": "Look at the costs", "own_words": True, "action": {"label": "Open", "page": "/v1/pages/costs"}}]}
    ask = lambda: kiln.get("/api/v1/plugins/needs").json()["items"][0]  # noqa: E731
    assert "action" not in ask()
    kiln.says["/v1/status"]["tabs_now"] = ALL
    assert ask()["action"]["page"] == "/v1/pages/costs"


def test_an_older_tool_is_not_asked_and_keeps_every_tab(kiln):
    del kiln.t.manifests["kiln"]["tabs_change"]
    p = tool(kiln)
    assert [t["key"] for t in p["tabs"]] == ALL and "away" not in p
    assert ("kiln", "/v1/status") not in kiln.t.calls
