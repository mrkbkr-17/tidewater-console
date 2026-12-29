"""The page kind "query" (docs/console-plugins.md section 4, "Query"): the console hands the four calls on for people who may see the tab,
keeps nothing of them and writes nothing down; and the sample tool's own page. Made-up tables, offline."""

from __future__ import annotations

import json
import logging
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_console import sample_console
from test_plugins import PEOPLE, TOKEN, register, token_file
from tidewater_console import sample, sample_query
from tidewater_console.plugins import query_page
from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import PERSON_HEADER, Caller
from tidewater_console.plugins.registry import Registry, check_manifest

API = "/api/v1/plugins/lamps/query"
ONCE = "a" * 32
SECRET = "select 'canal-secret-words' from house.lamps"


class Tool:
    """The sample's manifest, and the query calls answered as told; keeps what it was sent."""

    def __init__(self) -> None:
        app = FastAPI()
        app.include_router(sample.tool_router(sample.Lamps(), TOKEN, "http://lamps.test"))
        self.lamps = TestClient(app)
        self.answer: tuple[int, object] = (200, {"state": "ok", "title": "Costs at most"})
        self.got: list[tuple[str, str, dict[str, str], bytes | None]] = []

    def __call__(self, method, url, headers, body, timeout):
        path = urlsplit(url).path
        if path == "/v1/plugin.json":
            r = self.lamps.get(path)
            return r.status_code, r.content
        self.got.append((method, url, headers, body))
        return self.answer[0], json.dumps(self.answer[1]).encode()


@pytest.fixture()
def tool():
    return Tool()


@pytest.fixture()
def console(tmp_path, tool):
    folder = tmp_path / "plugins.d"
    register(folder, token_file(tmp_path))
    caller = Caller(tool)
    app = FastAPI()
    app.include_router(build_router(Registry(folder, caller.fetch_manifest), caller, lambda request: PEOPLE.get(request.headers.get("x-test-person", ""))))
    return TestClient(app, headers={"x-test-person": "sam"})


def test_a_tab_may_be_a_query_page():
    _, problems = check_manifest(sample.Lamps().manifest("http://lamps.test"), "lamps")
    assert problems == []


def test_each_call_goes_to_its_own_address_signed_with_the_text_in_the_body(console, tool):
    assert console.post(f"{API}/check", json={"text": SECRET, "more": 1}).status_code == 200
    tool.answer = (200, {"id": "run-1", "text": SECRET})
    assert console.post(f"{API}/run", json={"text": SECRET, "mark": "m", "once": ONCE, "x": 1}).json() == {"id": "run-1"}
    tool.answer = (200, {"state": "running", "title": "Reading your files"})
    assert console.get(f"{API}/runs/run-1?page=3&other=x").json()["state"] == "running"
    assert console.post(f"{API}/runs/run-1/stop", json={}).status_code == 200
    assert [(m, u.partition("/v1/")[2]) for m, u, _, _ in tool.got] == [
        ("POST", "query/check"), ("POST", "query/run"), ("GET", "query/runs/run-1?page=3"), ("POST", "query/runs/run-1/stop")]
    assert json.loads(tool.got[0][3]) == {"text": SECRET} and json.loads(tool.got[1][3]) == {"text": SECRET, "mark": "m", "once": ONCE}
    assert all(h[PERSON_HEADER] for _, _, h, _ in tool.got) and not any("canal" in u for _, u, _, _ in tool.got)


def test_somebody_who_may_not_see_the_tab_reaches_none_of_it(console, tool):
    for who, code in (("pat", 404), ("", 401)):
        h = {"x-test-person": who}
        for r in (console.post(f"{API}/check", json={"text": "x"}, headers=h), console.post(f"{API}/run", json={"text": "x", "mark": "m", "once": ONCE}, headers=h),
                  console.get(f"{API}/runs/run-1", headers=h), console.post(f"{API}/runs/run-1/stop", json={}, headers=h)):
            assert r.status_code == code, who
    assert tool.got == []


@pytest.mark.parametrize("call, body", [
    ("check", {}), ("check", {"text": 5}), ("check", {"text": "x" * (query_page.TEXT_MAX + 1)}), ("run", {"text": "x"}), ("run", {"text": "x", "mark": "", "once": ONCE}),
    ("run", {"text": "x", "mark": "m"}), ("run", {"text": "x", "mark": "m", "once": "short"}), ("run", {"text": "x", "mark": "m", "once": "é" * 32})])
def test_a_body_that_is_no_query_is_not_sent(console, tool, call, body):
    assert console.post(f"{API}/{call}", json=body).status_code == 422
    assert tool.got == []


def test_no_other_address_reaches_the_tool(console, tool):
    assert console.post(f"{API}/save", json={"text": "x"}).status_code == 404
    assert console.get(f"{API}/runs/a.b").status_code == 404
    assert console.get(f"{API}/runs/run-1?page=0").status_code == 422
    assert tool.got == []


@pytest.mark.parametrize("answer", [None, [], "ok", {}, {"state": "maybe", "title": "x"}, {"state": "ok"}, {"id": "a b"}, {"id": 5}])
def test_an_answer_the_console_cannot_read_is_said_so(console, tool, answer):
    tool.answer = (200, answer)
    assert console.post(f"{API}/check", json={"text": "x"}).status_code == 502
    assert console.get(f"{API}/runs/run-1").status_code == 502
    made = console.post(f"{API}/run", json={"text": "x", "mark": "m", "once": ONCE})
    assert made.status_code == 502 and "not started twice" in made.json()["error"]


def test_a_refusal_is_the_tools_own_words(console, tool):
    tool.answer = (403, {"message": "This needs the level Look and query."})
    r = console.post(f"{API}/run", json={"text": "x", "mark": "m", "once": ONCE})
    assert r.status_code == 403 and "This needs the level Look and query." in r.json()["error"]


def test_nothing_of_a_query_is_written_down(console, tool, caplog):
    caplog.set_level(logging.DEBUG)
    for status in (200, 422, 500):
        tool.answer = (status, {"message": SECRET})
        console.post(f"{API}/check", json={"text": SECRET})
        console.post(f"{API}/run", json={"text": SECRET, "mark": "m", "once": ONCE})
    assert "canal-secret-words" not in caplog.text


# ------------------------------------------------------------------ the sample, through the whole console

@pytest.fixture()
def sample_page(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    return c


def send(c, path, body, name="0123456789abcdef0123456789abcdef"):
    return c.post(f"{API}/{path}", json=body, headers={"Origin": "http://127.0.0.1:21090", "X-Tidewater-Once": name})


def kept(c):
    app = c.app.middleware_stack
    while app is not None:
        if type(app).__name__ == "Once":
            return app.kept
        app = getattr(app, "app", None)
    raise AssertionError("no Once")


def test_a_check_and_its_words_are_not_kept_for_a_second_send(sample_page):
    wide = dict((k, t) for k, _, t in sample_query.SAVED)["every-day"]
    first = send(sample_page, "check", {"text": wide}).json()
    assert first["state"] == "wide" and "2026-12-25" in first["more"]["text"]
    assert send(sample_page, "check", {"text": "delete from house.lamps"}).json()["state"] == "refused"   # the same name, asked anew
    assert not kept(sample_page)
    run = send(sample_page, "run", {"text": wide, "mark": first["mark"], "once": ONCE}).json()["id"]
    assert len(kept(sample_page)) == 1
    assert "group by" not in repr([k.answer for k in kept(sample_page).values()])
    assert send(sample_page, f"runs/{run}/stop", {}).json()["state"] == "stopped"
    assert len(kept(sample_page)) == 1


def test_the_sample_shows_every_state(monkeypatch):
    q = sample_query.Queries()
    states = {k: sample_query.look(t)["state"] for k, _, t in sample_query.SAVED}
    assert (states["rooms"], states["every-day"], states["too-large"], states["not-allowed"]) == ("ok", "wide", "over", "refused")
    assert sample_query.look("")["state"] == "refused" and sample_query.look(sample_query.look(q.saved[2][2])["more"]["text"])["state"] == "ok"
    assert "empty" in q.page("query", {"example": "none"}) and "note" in q.page("query", {"example": "look"})
    assert [r["key"] for r in q.page("query", {"database": "power"})["tables"]["rows"]] == ["power.readings", "power.prices"]
    ids = {}
    for k, _, text in q.saved:
        found = sample_query.look(text)
        status, doc = q.run("sam", {"text": text, "mark": found["mark"], "once": k})
        assert (status == 200) == found["run"]["on"], k
        ids[k] = doc.get("id")
    assert q.run("sam", {"text": q.saved[0][2], "mark": sample_query.look(q.saved[0][2])["mark"], "once": "rooms"})[1]["id"] == ids["rooms"]   # one press
    assert q.run("sam", {"text": q.saved[0][2], "mark": "old", "once": "other"})[0] == 409
    assert q.ran("sam", ids["rooms"])[1]["state"] == "running" and q.ran("pat", ids["rooms"])[0] == 404
    monkeypatch.setattr(sample_query, "SECONDS", 0)
    done = q.ran("sam", ids["long"], "5")[1]
    assert (done["state"], done["pager"]["pages"], len(done["rows"])) == ("done", 5, 40)
    assert q.ran("sam", ids["fails"])[1]["state"] == "failed" and len(q.ran("sam", ids["wide"])[1]["columns"]) == 24
    assert q.ran("sam", ids["slow"], stop=True)[1]["state"] == "stopped"
    assert q.ran("sam", ids["rooms"], stop=True)[1]["state"] == "done"   # over already: its answer stays


def test_a_query_is_saved_by_a_plan(sample_page):
    text = sample_query.FIRST
    run = send(sample_page, "run", {"text": text, "mark": sample_query.mark(text), "once": ONCE}).json()["id"]
    form = sample_page.get(f"/api/v1/plugins/lamps/forms/save-query-{run}").json()
    h = {"Origin": "http://127.0.0.1:21090"}
    plan = sample_page.post("/api/v1/plugins/lamps/plan", json={**form["submit"]["plan"], "fields": {"name": "Mine"}}, headers=h).json()
    assert sample_page.post("/api/v1/plugins/lamps/apply", json={"plan": plan["plan"]}, headers=h).json()["status"] == "done"
    rows = sample_page.get("/api/v1/plugins/lamps/pages/query").json()["saved"]["rows"]
    assert rows[-1]["title"] == "Mine" and rows[-1]["button"]["text"] == text
