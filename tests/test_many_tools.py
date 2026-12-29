"""Twenty tools at once: their pages in one answer
(GET /api/v1/plugins/pages), and the server's reads inside a time budget.

Over real HTTP on loopback with the health tests' made-up tool; the console waits 2 seconds for a tool here. The budgets are several
times what an idle machine takes, and well under what one tool after another would. Offline: made-up tools, names, tokens.
"""

from __future__ import annotations

import json
import threading
from typing import Any
from urllib.parse import quote

import pytest

from test_health import lab  # noqa: F401  (lab is a fixture)
from test_live_parts import close_at_once, timed  # noqa: F401  (close_at_once is a fixture)

from tidewater_console.plugins import api

NAMES = [f"yard-{i:02d}" for i in range(1, 21)]
PAGE = "/v1/pages/buckets"


def together(console: Any, *asks: str, who: str | None = "sam") -> Any:
    return console.ask("GET", "/api/v1/plugins/pages?" + "&".join("ask=" + quote(a, safe="") for a in asks), who=who)


def lines(r: Any) -> dict[int, dict[str, Any]]:
    assert r.status_code == 200 and r.headers["content-type"].startswith("application/x-ndjson")
    got = [json.loads(x) for x in r.text.splitlines()]
    assert len({x["n"] for x in got}) == len(got)
    return {x["n"]: x for x in got}


@pytest.fixture(autouse=True)
def patience(monkeypatch):
    """How long a page may take, as for the other calls here."""
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "2")


@pytest.fixture()
def yards(lab):
    """Made-up tools, each with one page that names it."""
    def make(*ids: str) -> list[Any]:
        made = lab["tools"](*ids)
        for t in made:
            t.scripted[("GET", PAGE)] = (200, {"contract": "v1", "kind": "list", "title": t.pid, "rows": []}, {})
        return made
    return make


# ------------------------------------------------------------ several pages in one answer

def test_each_page_is_what_it_is_when_asked_for_alone(lab, yards):
    _, b, c = yards("yard-01", "yard-02", "yard-03")
    c.scripted[("GET", PAGE)] = (500, {"message": "Traceback"}, {})
    con = lab["console"]
    asks = ["yard-01/pages/buckets", "yard-02/pages/buckets?q=north%20quay&empty=", "yard-03/pages/buckets", "yard-09/pages/buckets",
            "yard-01/pages/..", "nonsense"]
    got = lines(together(con, *asks))
    for n, ask in enumerate(asks[:4]):
        alone = con.ask("GET", "/api/v1/plugins/" + ask)
        assert (got[n]["status"], got[n]["body"]) == (alone.status_code, alone.json()), ask
    assert [got[n]["status"] for n in range(6)] == [200, 200, 502, 404, 400, 404]
    # The query reaches the tool as it does from a page's own address.
    assert {x["query"] for x in b.calls("GET", PAGE)} == {"q=north+quay&empty="}
    assert got[0]["body"]["title"] == "yard-01" and got[1]["body"]["title"] == "yard-02"


def test_who_may_see_a_page_is_the_same_as_alone(lab, yards):
    [t] = yards("yard-01")
    t.manifest = {**t.manifest, "tabs": [{**t.manifest["tabs"][0], "who": ["tidewater_admin"]}]}
    con = lab["console"]
    con.registry.plugins(force=True)
    assert lines(together(con, "yard-01/pages/buckets"))[0]["status"] == 200
    assert lines(together(con, "yard-01/pages/buckets", who="pat"))[0]["status"] == 404
    r = together(con, "yard-01/pages/buckets", who=None)
    assert r.status_code == 401 and r.json() == {"error": "Sign in first."}


def test_none_or_too_many_are_refused(lab):
    con = lab["console"]
    for asks in ([], ["x/pages/y"] * (api.MAX_TOGETHER + 1)):
        r = together(con, *asks)
        assert r.status_code == 422 and r.json()["error"] == "Ask for 1 to 100 pages at once."


def test_a_page_that_cannot_be_worked_out_has_no_line_and_stops_no_other(lab, yards, monkeypatch):
    yards("yard-01", "yard-02")
    con = lab["console"]
    get = con.registry.get
    monkeypatch.setattr(con.registry, "get", lambda pid: get(pid) if pid == "yard-02" else 1 / 0)
    got = lines(together(con, "yard-01/pages/buckets", "yard-02/pages/buckets"))
    assert set(got) == {1} and got[1]["status"] == 200


# ------------------------------------------------------------ time budgets, twenty tools

def test_twenty_slow_pages_take_about_one_and_a_tool_that_hangs_only_its_own(lab, yards):
    tools = yards(*NAMES)
    for t in tools:
        t.delay = {PAGE: 0.5}
    con = lab["console"]
    con.registry.plugins(force=True)
    asks = [f"{n}/pages/buckets" for n in NAMES]
    r, took = timed(lambda: together(con, *asks))
    assert took < 2.5, took                      # one after another: 10 seconds
    assert {x["status"] for x in lines(r).values()} == {200}
    tools[3].delay = {PAGE: 4}
    r, took = timed(lambda: together(con, *asks))
    assert took < 3.5, took                      # its 2-second deadline
    got = lines(r)
    assert got[3]["status"] == 502 and sum(x["status"] == 200 for x in got.values()) == 19
    assert json.loads(r.text.splitlines()[-1])["n"] == 3   # the others were sent before it


def test_the_menu_and_homes_reads_with_twenty_tools(lab):
    lab["tools"](*NAMES)
    con = lab["console"]
    con.registry.plugins(force=True)
    for path, budget in (("/api/v1/plugins", 0.5), ("/api/v1/plugins/needs", 1.5), ("/api/v1/plugins/now", 1.5), ("/api/v1/plugins/agents", 1.5)):
        took = sorted(timed(lambda: con.ask("GET", path))[1] for _ in range(3))
        assert took[1] < budget, (path, took)
    assert [p["id"] for p in con.ask("GET", "/api/v1/plugins").json()["plugins"]] == NAMES


def test_the_menu_answers_while_every_tools_page_hangs(lab, yards):
    for t in yards(*NAMES):
        t.delay = {PAGE: 4}
    con = lab["console"]
    con.registry.plugins(force=True)
    held = [threading.Thread(target=lambda: together(con, *[f"{n}/pages/buckets" for n in NAMES])) for _ in range(3)]
    for th in held:
        th.start()
    r, took = timed(lambda: con.ask("GET", "/api/v1/plugins"))
    assert r.status_code == 200 and took < 1, took
    for th in held:
        th.join()
