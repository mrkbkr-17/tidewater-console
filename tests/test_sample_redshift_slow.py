"""Why is it slow today, and the queries behind it (GET /v1/slow, /v1/slow/queries, /v1/slow/queries/ID) through the console, with the sample's
made-up Redshift: each person their own part, searched and paged by the tool, nothing changed without its plan. Offline; nothing reaches a cloud."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from test_console import become, sample_console
from test_plugins import get, world  # noqa: F401  (the fixture)

HOME = {"Origin": "http://127.0.0.1:21090"}
RS = "/api/v1/plugins/redshift"


@pytest.fixture
def c(tmp_path) -> TestClient:
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE="on")
    c.get("/signin/start")
    return c


def be(c: TestClient, person: str) -> None:
    become(c, person)


def slow(c: TestClient, ask: str = "") -> dict:
    return c.get(f"{RS}/slow{ask}").json()


def helps(doc: dict) -> dict:
    return {h["key"]: h for h in doc["helps"]["rows"]}


def test_overview_says_in_one_line_that_it_is_slow(c):
    for example in ("", "heavy", "tidy", "calm", "empty", "wrong", "paused"):
        board = c.get(f"{RS}/pages/overview?example={example}").json()["board"]
        notes = [p for row in board for p in row["panels"] if p["kind"] == "note"]
        assert len(notes) == (example in ("", "heavy", "tidy")), example
        for n in notes:     # the same answer as the page it leads to
            assert n["title"] + "." == slow(c, f"?example={example}")["answer"]["title"] and n["button"]["open"] == "/v1/slow"


def test_each_day_has_one_answer(c):
    for example, state, cause, yes in (("", "answer", "wait", "waiting"), ("heavy", "answer", "heavy", "heavy"), ("tidy", "answer", "tidy", "tables"),
                                       ("calm", "answer", "calm", None), ("empty", "empty", "", None)):
        doc = slow(c, f"?example={example}")
        assert (doc["state"], doc["answer"]["cause"]) == (state, cause)
        assert [k["key"] for k in doc["checks"] if k["status"] == "yes"] == ([yes] if yes else [])
        assert bool(doc["helps"]) == bool(yes)
    blind = slow(c, "?example=wrong")
    assert blind["state"] == "blind" and blind["answer"] is None and blind["note"]["buttons"][0]["opens"] == "/v1/setup/queries"
    assert slow(c, "?example=paused")["state"] == "paused"


def test_the_list_is_searched_narrowed_and_paged_by_the_tool(c):
    doc = c.get(f"{RS}/slow/queries").json()
    assert doc["total"] == 1316 and len(doc["rows"]) == 8 and doc["pager"]["line"] == "Showing 1 to 8 of 1,316"
    took = [r["wait_seconds"] + r["run_seconds"] for r in doc["rows"]]
    assert took == sorted(took, reverse=True)
    waits = next(f["count"] for f in doc["filters"] if f["key"] == "wait")
    some = c.get(f"{RS}/slow/queries?show=wait&page=2").json()
    assert some["matched"] == waits and some["pager"]["page"] == 2 and {r["kind"] for r in some["rows"]} == {"wait"}
    one = doc["rows"][0]
    assert [r["id"] for r in c.get(f"{RS}/slow/queries?search={one['id']}").json()["rows"]] == [one["id"]]
    none = c.get(f"{RS}/slow/queries?search=zzz").json()
    assert none["rows"] == [] and none["empty"]["title"] == "Nothing matches this search."
    assert c.get(f"{RS}/slow/queries?example=empty").json()["state"] == "empty" and c.get(f"{RS}/slow/queries?example=wrong").json()["state"] == "blind"
    card = c.get(f"{RS}/slow/queries/{one['id']}").json()
    assert card["title"] == f"Query {one['id']}" and card["text"]["text"].startswith("select")
    assert c.get(f"{RS}/slow/queries/1").status_code == 404 and c.get(f"{RS}/slow/queries/a%20b").status_code == 404


def test_what_helps_is_a_plan_a_yes_and_an_undo(c):
    def ask(plan):
        return c.post(f"{RS}/plan", json=plan, headers=HOME).json()

    def yes(p):
        return c.post(f"{RS}/apply", json={"plan": p["plan"]}, headers=HOME)
    first = helps(slow(c))["extra"]
    assert first["suggested"] and first["button"]["primary"]
    p = ask(first["button"]["plan"])
    assert p["status"] == "planned" and p["will"] and p["wont"] and p["undo"] and helps(slow(c))["extra"]["state"] == ""   # a plan changes nothing
    assert yes(p).json()["status"] == "done" and yes(p).status_code == 409   # the same plan again
    on = helps(slow(c))["extra"]
    assert on["state"] == "on" and on["button"]["label"] == "Undo"
    assert yes(ask(on["button"]["plan"])).json()["status"] == "done" and helps(slow(c))["extra"]["state"] == ""
    stop = helps(slow(c, "?example=heavy"))["stop"]["button"]["plan"]
    assert yes(ask(stop)).json()["status"] == "done"
    after = slow(c, "?example=heavy")
    assert after["answer"]["title"] == "The heavy query is stopped." and "stop" not in helps(after)
    assert c.post(f"{RS}/plan", json={"type": "redshift", "action": "slow-help", "fields": {"help": "resize"}}, headers=HOME).status_code == 422


def test_what_is_on_keeps_a_row_with_undo_in_every_state(c):
    def press(button):
        p = c.post(f"{RS}/plan", json=button["plan"], headers=HOME).json()
        assert c.post(f"{RS}/apply", json={"plan": p["plan"]}, headers=HOME).json()["status"] == "done"
    others = ("heavy", "tidy", "calm", "empty", "wrong", "paused")
    assert not any("since" in h["title"] for e in (*others, "unread") if (d := slow(c, f"?example={e}"))["helps"] for h in d["helps"]["rows"])   # nothing is on yet
    press(helps(slow(c))["extra"]["button"])
    for example in others:
        on = helps(slow(c, f"?example={example}"))["extra"]
        assert on["title"].startswith("Extra capacity is on since ") and on["pill"]["label"] == "On" and on["button"]["label"] == "Undo"
    assert [h["key"] for h in slow(c)["helps"]["rows"]].count("extra") == 1   # the day that names it keeps the row it had
    unread = slow(c, "?example=unread")
    held = helps(unread)["extra"]
    assert unread["state"] == "unread" and held["button"] == {"label": "Undo", "disabled": True} and held["line"].startswith("You can’t undo it now.")
    press(helps(slow(c, "?example=calm"))["extra"]["button"])
    assert slow(c, "?example=calm")["helps"] is None and slow(c, "?example=unread")["helps"] is None


def test_somebody_who_is_no_admin_reaches_none_of_it(c):
    tidy = helps(slow(c, "?example=tidy"))["tidy"]["button"]["plan"]
    be(c, "jordan-lee")
    for page in ("slow", "slow/queries", "slow/queries/48299120"):
        assert c.get(f"{RS}/{page}").status_code == 404
    assert c.post(f"{RS}/plan", json=tidy, headers=HOME).status_code == 404


def test_off_for_now_is_said(c):
    c.app.state.sample_warehouses.more.connection = lambda: "paused"
    assert c.get(f"{RS}/slow").status_code == 409


def test_an_older_tool_an_odd_answer_and_what_is_handed_on(world, monkeypatch):
    path = "/api/v1/plugins/lamps/slow"
    assert get(world, path).status_code == 404 and get(world, path + "/queries").status_code == 404
    from tidewater_console.plugins.client import Caller
    real, asked, answer = Caller.call, [], {"state": "answer", "checks": []}

    def call(self, reg, method, at, person=None, body=None, **more):
        if at.startswith("/v1/slow"):
            asked.append((method, at, more.get("query")))
            return answer
        return real(self, reg, method, at, person, body, **more)
    monkeypatch.setattr(Caller, "call", call)
    assert get(world, path + "?fresh=1&as=admin&other=x").json() == answer
    answer = {"state": "list", "rows": []}
    assert get(world, path + "/queries?search=a&show=wait&page=2&as=admin").json() == answer
    assert asked == [("GET", "/v1/slow", {"fresh": "1"}), ("GET", "/v1/slow/queries", {"search": "a", "show": "wait", "page": "2"})]
    for odd in (None, [], {"state": 7}, {"state": "answer"}):
        answer = odd
        assert get(world, path).status_code == 502
