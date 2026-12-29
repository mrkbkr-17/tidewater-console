"""Plug-in plan screens on the console's side: a long plan passed
on whole and sent back whole, plan parts of odd shapes left to the browser to read, plans that fail said in words with
no plan to confirm, and an apply sent twice. Offline: the scripted Lamps tool from test_cov_plugins answers."""

from __future__ import annotations

import pytest

from test_cov_plugins import ask, tool  # noqa: F401  (the scripted Lamps tool and its client)


def sent(tool, path):  # noqa: F811
    return [c for c in tool["t"].calls if c["path"] == path]


def test_a_long_plan_is_passed_on_whole_and_goes_back_whole(tool):  # noqa: F811
    plan = {"action": "rewire", "lamps": [{"n": n, "room": f"room-{n}", "watts": n % 60} for n in range(3000)], "seal": "s"}
    doc = {"status": "planned", "plan": plan, "summary": [f"{n + 1}. Rewire lamp {n + 1}" for n in range(3000)],
           "notes": ["Turn the power off first."] * 200}
    tool["t"].answers[("POST", "/v1/plan")] = (200, doc)
    r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json={"action": "rewire"})
    assert r.status_code == 200 and r.json() == doc
    tool["t"].answers[("POST", "/v1/apply")] = (200, {"status": "done"})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": r.json()["plan"]})
    assert r.status_code == 200
    assert sent(tool, "/v1/apply")[-1]["body"] == {"plan": plan}


@pytest.mark.parametrize("odd", [{"summary": {"a": 1}}, {"notes": "one note"}, {"notes": [{"a": 1}, 2]},
                                 {"cost": {"usd": 4}}, {"confirm_name": 42}, {"confirm_label": ["Go"]}, {"warn": True}, {"warn": "yes"}])
def test_odd_plan_parts_beside_a_sound_plan_are_passed_on_for_the_browser_to_read(tool, odd):  # noqa: F811
    # The plan itself is sound, so the person can still confirm; the browser leaves out what it cannot draw
    # (cleanPlanAnswer) rather than the console refusing the whole plan.
    doc = {"status": "planned", "plan": {"a": 1}, **odd}
    tool["t"].answers[("POST", "/v1/plan")] = (200, doc)
    r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json={})
    assert r.status_code == 200 and r.json() == doc


def test_plans_that_fail_are_said_in_words_with_no_plan_to_confirm(tool):  # noqa: F811
    for answer, status in (((500, {"message": "boom"}), 502), ((503, b"<html>down</html>"), 502),
                           ((409, {"message": "Another change is under way."}), 409),
                           ((403, {"message": "Only the grounds team."}), 403), (RuntimeError("socket gone"), 502)):
        tool["t"].answers[("POST", "/v1/plan")] = answer
        r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json={})
        assert r.status_code == status, answer
        body = r.json()
        assert isinstance(body.get("error"), str) and body["error"].startswith("Lamps (sample)")
        assert "plan" not in body and "Traceback" not in body["error"]
    assert sent(tool, "/v1/apply") == []


def test_an_apply_sent_twice_reaches_the_tool_twice_and_its_seal_decides(tool):  # noqa: F811
    # The browser sends a confirm once (the button is held while the change is made); the console keeps no memory
    # of applies, so a second send of the same plan goes to the tool, whose sealed plan refuses a stale one.
    tool["t"].answers[("POST", "/v1/apply")] = (200, {"status": "done"})
    first = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1, "seal": "s"}})
    tool["t"].answers[("POST", "/v1/apply")] = (409, {"message": "This plan was already used; make a new plan."})
    second = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1, "seal": "s"}})
    assert first.json() == {"status": "done"}
    assert second.status_code == 409 and "make a new plan" in second.json()["error"]
    assert len(sent(tool, "/v1/apply")) == 2
