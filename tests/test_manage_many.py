"""Managing some or all of what is in AWS already, through the console (plugins/manage_many.py): who may ask, what goes on to the tool, and
what comes back. Offline, with a made-up tool."""

from __future__ import annotations

import pytest
from test_plugins import get, post, world  # noqa: F401  (the fixture)

from tidewater_console.plugins.client import Caller, PluginError

ROOT = "/api/v1/plugins/lamps/manage-many"
RUN = {"run": "9f2c", "state": "running", "of": 3, "done": 0, "failed": 0, "message": None}
PLAN = {"plan": "9f2c", "state": "reading", "read": {"done": 0, "of": 3}}


@pytest.fixture
def asked(monkeypatch):
    """What the tool was asked, and its answers by "METHOD path"; any other call goes the usual way."""
    calls, answers, usual = [], {}, Caller.call

    def call(self, reg, method, path, person, body=None, query=None, **kw):
        if not path.startswith("/v1/manage-many"):
            return usual(self, reg, method, path, person, body, query, **kw)
        calls.append((method, path, body, query))
        answer = answers.get(f"{method} {path}", PluginError(404, "it has no such page"))
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(Caller, "call", call)
    return calls, answers


def test_a_tool_that_has_no_such_pages_or_cannot_now_shows_nothing(world, asked):
    _, answers = asked
    for no in (PluginError(404, "no"), PluginError(403, "no"), PluginError(409, "off"), PluginError(502, "slow"), ["odd"]):
        answers["GET /v1/manage-many"] = no
        r = get(world, ROOT)
        assert r.status_code == 200 and r.json() == {"state": "none"}
    answers["GET /v1/manage-many"] = {"state": "ok", "managed": 1}
    assert get(world, ROOT).json()["managed"] == 1


def test_a_list_is_asked_with_the_search_the_filter_and_the_page_only(world, asked):
    calls, answers = asked
    answers["GET /v1/manage-many/list"] = {"state": "ok", "rows": []}
    assert get(world, ROOT + "/list?filter=cant&q=crm&page=2&account=other").status_code == 200
    assert calls[-1] == ("GET", "/v1/manage-many/list", None, {"filter": "cant", "q": "crm", "page": "2"})
    answers["GET /v1/manage-many/list"] = {"state": "ok"}
    assert get(world, ROOT + "/list").status_code == 502


def test_the_buckets_to_know_about_are_asked_as_the_list_is(world, asked):
    calls, answers = asked
    assert get(world, ROOT + "/notes").status_code == 404   # a tool from before this
    answers["GET /v1/manage-many/notes"] = {"state": "ok", "all": 0, "rows": []}
    assert get(world, ROOT + "/notes?q=crm&page=2&account=other").json()["all"] == 0
    assert calls[-1] == ("GET", "/v1/manage-many/notes", None, {"q": "crm", "page": "2"})
    answers["GET /v1/manage-many/notes"] = {"state": "ok"}
    assert get(world, ROOT + "/notes").status_code == 502
    before = len(calls)
    assert get(world, ROOT + "/notes", who="nobody").status_code == 401 and len(calls) == before


def test_look_again_sends_nothing_along_and_answers_the_cards(world, asked):
    calls, answers = asked
    answers["POST /v1/manage-many/check"] = {"state": "never", "check": {"may": True, "running": True}}
    assert post(world, ROOT + "/check", {"region": "x"}).json()["check"]["running"] is True and calls[-1][:3] == ("POST", "/v1/manage-many/check", {})
    answers["POST /v1/manage-many/check"] = {"odd": 1}
    assert post(world, ROOT + "/check", {}).status_code == 502


def test_what_was_chosen_goes_on_as_it_came_and_nothing_beside_it(world, asked):
    calls, answers = asked
    answers.update({"POST /v1/manage-many/plan": PLAN, "POST /v1/manage-many/run": RUN, "POST /v1/manage-many/run/again": RUN,
                    "POST /v1/manage-many/plan/9f2c/leave-out": PLAN, "PUT /v1/manage-many/later": {"mode": "choose"}})
    pick = {"all": {"q": "crm"}, "except": ["crm-logs-2022"]}
    assert post(world, ROOT + "/plan", {"pick": pick, "fields": {"owner": "sam"}, "extra": 1}).json() == PLAN
    assert calls[-1][2] == {"pick": pick, "fields": {"owner": "sam"}}
    assert post(world, ROOT + "/run", {"plan": "9f2c", "count": 3}).json() == RUN and calls[-1][2] == {"plan": "9f2c", "count": 3}
    assert post(world, ROOT + "/run/again", {"run": "9f2c"}).json() == RUN
    assert post(world, ROOT + "/plan/9f2c/leave-out", {"bucket": "a"}).json() == PLAN
    r = world["client"].put(ROOT + "/later", json={"mode": "choose"}, headers={"x-test-person": "sam"})
    assert r.json() == {"mode": "choose"}


def test_refusals_come_back_by_field_and_a_lost_change_says_to_look_first(world, asked):
    _, answers = asked
    answers["POST /v1/manage-many/plan"] = PluginError(422, "Pick a project.", {"project": "Pick a project."})
    r = post(world, ROOT + "/plan", {"pick": {"ids": ["a"]}, "fields": {}})
    assert r.status_code == 422 and r.json()["fields"] == {"project": "Pick a project."}
    answers["POST /v1/manage-many/run"] = {"status": "refused", "message": "Another run is going on."}
    assert post(world, ROOT + "/run", {"plan": "9f2c", "count": 3}).status_code == 422
    answers["POST /v1/manage-many/run"] = "odd"
    r = post(world, ROOT + "/run", {"plan": "9f2c", "count": 3})
    assert r.status_code == 502 and "before you redo it" in r.json()["error"]


def test_an_odd_plan_never_reaches_the_tool_and_only_an_admin_asks(world, asked):
    calls, _ = asked
    assert get(world, ROOT + "/plan/a.b").status_code == 404
    assert post(world, ROOT + "/plan/a%20b/leave-out", {"bucket": "a"}).status_code == 404
    assert get(world, ROOT, who="nobody").status_code == 401
    assert post(world, ROOT + "/run", {"plan": "9f2c", "count": 3}, who="nobody").status_code == 401
    assert calls == []
