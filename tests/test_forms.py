"""Plug-in forms, plans and applies on the console's side, with a made-up tool:
the form as the tool sent it, a plan the browser can act on, an apply answer it can read, and the refusals on the
way (no person, a plug-in the person cannot see, a body that is not an object, no plan to apply). Offline: a scripted
transport answers for the tool."""

from __future__ import annotations

import pytest

from tidewater_console.plugins import hooks

from test_cov_plugins import ask, tool  # noqa: F401  (the scripted Lamps tool and its client)

FORM = {"contract": "v1", "kind": "form", "title": "New lamp",
        "fields": [{"key": "room", "label": "Room", "kind": "text", "required": True}],
        "submit": {"label": "Show the plan", "plan": {"action": "create"}}}
def sent(tool, path):  # noqa: F811
    return [c for c in tool["t"].calls if c["path"] == path]


PLAN = {"status": "planned", "plan": {"action": "create", "lamp": "attic", "seal": "s"}, "summary": ["1. Add a lamp"]}


def test_a_form_is_passed_on_as_the_tool_sent_it(tool):  # noqa: F811
    tool["t"].answers[("GET", "/v1/forms/lamp")] = (200, FORM)
    r = ask(tool, "GET", "/api/v1/plugins/lamps/forms/lamp")
    assert r.status_code == 200 and r.json() == FORM
    tool["t"].answers[("GET", "/v1/forms/lamp")] = (200, {"title": "No fields yet"})
    assert ask(tool, "GET", "/api/v1/plugins/lamps/forms/lamp").json() == {"title": "No fields yet"}


@pytest.mark.parametrize("odd", [["room"], "a form", 7, None, {"fields": {"room": "text"}}, {"fields": "room"}])
def test_a_form_the_console_cannot_draw_is_said_in_words(tool, odd):  # noqa: F811
    tool["t"].answers[("GET", "/v1/forms/lamp")] = (200, odd)
    r = ask(tool, "GET", "/api/v1/plugins/lamps/forms/lamp")
    assert r.status_code == 502 and r.json()["error"] == "Lamps (sample) sent a form the console cannot read."


def test_forms_need_a_person_and_a_plug_in_they_can_see(tool):  # noqa: F811
    tool["t"].answers[("GET", "/v1/forms/lamp")] = (200, FORM)
    assert ask(tool, "GET", "/api/v1/plugins/lamps/forms/lamp", who=None).status_code == 401
    assert ask(tool, "GET", "/api/v1/plugins/nobody/forms/lamp").status_code == 404
    calls = len(tool["t"].calls)
    assert ask(tool, "POST", "/api/v1/plugins/nobody/plan", json={"fields": {}}).status_code == 404
    assert ask(tool, "POST", "/api/v1/plugins/lamps/plan", who=None, json={"fields": {}}).status_code == 401
    assert ask(tool, "POST", "/api/v1/plugins/lamps/apply", who=None, json={"plan": {}}).status_code == 401
    assert len(tool["t"].calls) == calls   # none of them reached the tool


def test_a_plan_goes_to_the_tool_as_the_form_sent_it_signed_for_the_person(tool):  # noqa: F811
    tool["t"].answers[("POST", "/v1/plan")] = (200, PLAN)
    body = {"action": "create", "fields": {"room": "attic", "rows": 4, "crops": ["kale"], "heat": True}}
    r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json=body)
    assert r.status_code == 200 and r.json() == PLAN
    call = tool["t"].calls[-1]
    assert call["path"] == "/v1/plan" and call["body"] == body
    tool["t"].answers[("POST", "/v1/plan")] = (200, {"status": "nothing to do"})
    assert ask(tool, "POST", "/api/v1/plugins/lamps/plan", json=body).json() == {"status": "nothing to do"}


@pytest.mark.parametrize("body", [[1, 2], "create", 3, None])
def test_a_plan_body_that_is_not_an_object_never_reaches_the_tool(tool, body):  # noqa: F811
    calls = len(sent(tool, "/v1/plan"))
    r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json=body)
    assert r.status_code == 422 and r.json() == {"error": "Send a JSON object."}
    r = tool["client"].post("/api/v1/plugins/lamps/plan", content=b"{not json",
                            headers={"x-test-person": "sam", "Content-Type": "application/json"})
    assert r.status_code == 422
    assert len(sent(tool, "/v1/plan")) == calls


@pytest.mark.parametrize("odd", [{"status": "planned"}, {"status": "planned", "plan": "all of it"}, {"plan": {"a": 1}},
                                 {"status": "error", "message": "it broke"}, {"status": 1, "plan": {}}, ["planned"], None])
def test_a_plan_the_browser_could_not_send_back_is_never_offered(tool, odd):  # noqa: F811
    tool["t"].answers[("POST", "/v1/plan")] = (200, odd)
    r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json={"fields": {}})
    assert r.status_code == 502
    assert r.json() == {"error": "Lamps (sample) sent a plan the console cannot read; nothing was changed."}


def test_refused_plan_needs_no_plan_and_keeps_the_full_answer(tool):
    answer = {"status": "refused", "message": "Already resuming.", "result": {"state": "busy"}}
    tool["t"].answers[("POST", "/v1/plan")] = (200, answer)
    r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json={"fields": {}})
    assert r.status_code == 200 and r.json() == answer


def test_the_tools_refusal_of_a_plan_keeps_its_words_and_fields(tool):  # noqa: F811
    tool["t"].answers[("POST", "/v1/plan")] = (422, {"status": "refused", "message": "Check the room.",
                                                      "problems": {"room": "taken", "bench": "none free"}})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json={"fields": {"room": "hall"}})
    assert r.status_code == 422
    assert r.json() == {"error": "Lamps (sample): Check the room.", "fields": {"room": "taken", "bench": "none free"}}


def test_apply_sends_the_plan_and_the_typed_name_and_passes_the_read_back_on(tool):  # noqa: F811
    for answer in ({"status": "done", "result": {"read_back": "as planned"}}, {"status": "differs"},
                   {"status": "failed", "result": {"calls": [{"operation": "Add", "ok": False, "error": "AccessDenied"}]}}):
        tool["t"].answers[("POST", "/v1/apply")] = (200, answer)
        r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": PLAN["plan"], "confirm": "attic"})
        assert r.status_code == 200 and r.json() == answer
        assert tool["t"].calls[-1]["body"] == {"plan": PLAN["plan"], "confirm": "attic"}


@pytest.mark.parametrize("odd", [{}, {"result": 1}, {"status": 7}, {"status": " "}, "done", None, [1]])
def test_an_apply_answer_the_console_cannot_read_is_said_in_words(tool, odd):  # noqa: F811
    tool["t"].answers[("POST", "/v1/apply")] = (200, odd)
    r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1}})
    assert r.status_code == 502
    assert r.json() == {"error": "Lamps (sample) sent an answer the console cannot read; open its page to see what changed."}


@pytest.mark.parametrize("plan", [None, "the plan", [1], 3])
def test_apply_without_a_plan_object_never_reaches_the_tool(tool, plan):  # noqa: F811
    r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": plan, "confirm": "attic"})
    assert r.status_code == 422 and r.json()["fields"] == {"plan": "missing"}
    assert sent(tool, "/v1/apply") == []


def test_the_typed_name_goes_only_as_words(tool):  # noqa: F811
    tool["t"].answers[("POST", "/v1/apply")] = (200, {"status": "done"})
    for confirm in (["attic"], {"name": "attic"}, 1, None):
        ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1}, "confirm": confirm})
        assert tool["t"].calls[-1]["body"] == {"plan": {"a": 1}}


def test_the_tools_refusal_of_an_apply_keeps_its_words(tool):  # noqa: F811
    tool["t"].answers[("POST", "/v1/apply")] = (422, {"message": "Type the lamp's name to confirm.", "problems": {"confirm": "type the name"}})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1}, "confirm": "atic"})
    assert r.status_code == 422
    assert r.json() == {"error": "Lamps (sample): Type the lamp's name to confirm.", "fields": {"confirm": "type the name"}}
    tool["t"].answers[("POST", "/v1/apply")] = (409, {"message": "The lamp changed since the plan; make a new plan."})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1}})
    assert r.status_code == 409 and "make a new plan" in r.json()["error"]


def test_a_held_apply_never_reaches_the_tool(tool):  # noqa: F811
    seen = []
    hooks.register_before_apply(lambda pid, body, person: seen.append((pid, body, person["id"])) or {"status": "held", "message": "Waits."})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1}, "confirm": "attic", "extra": 1})
    assert r.json() == {"status": "held", "message": "Waits."}
    assert seen == [("lamps", {"plan": {"a": 1}, "confirm": "attic"}, "sam")]
    assert sent(tool, "/v1/apply") == []
