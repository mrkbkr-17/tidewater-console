"""The sample Glue's Crawlers and jobs, Costs of runs and settings (sample_glue_works.py): offline, made-up data."""

import pytest

from test_console import become, sample_console
from test_sample_glue import get
from tidewater_console import sample_glue
from tidewater_console.sample_glue_works import Works

API = "/api/v1/plugins/glue/"


@pytest.fixture
def c(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    return c


@pytest.fixture
def works():
    return Works(sample_glue.WORKS)


def test_the_list_is_searched_picked_and_paged_here(c):
    first = get(c, "work")
    assert [r["status"] for r in first["rows"][:4]] == ["Failed", "Failed", "Failed", "Running"] and len(first["rows"]) == 10
    chips = {x["value"]: x["count"] for x in first["long"]["pick"]["choices"]}
    assert chips == {"": 35, "failed": 3, "running": 1, "crawler": 17, "job": 18} and first["long"]["pick"]["as"] == "chips"
    failed = get(c, "work?f.last=Failed")      # the way Overview's card asks
    assert failed["long"]["pick"]["value"] == "failed" and {r["open_label"] for r in failed["rows"]} == {"See why"}
    assert get(c, "work?show=job&q=weather")["rows"][0]["title"] == "weather-daily"
    assert get(c, "work?q=zebra")["rows"] == [] and get(c, "work?page=99")["long"]["pager"]["next"] is False
    there = get(c, "work?open=job-us-east-1-year-summary&show=failed")
    assert "job-us-east-1-year-summary" in [r["key"] for r in there["rows"]] and there["long"]["pick"]["value"] == ""


def test_costs_come_dearest_first_with_a_bar_each(c):
    doc = get(c, "costs")
    amounts = [r["meter"]["value"] for r in doc["rows"]]
    assert amounts == sorted(amounts, reverse=True) and doc["rows"][0]["meter"]["of"] == amounts[0] and "check" not in doc["head"]
    get(c, "overview?shows=wrong")
    over = get(c, "costs")
    assert over["head"]["check"]["text"] == "Over your limit" and over["board"][0]["panels"][0]["title"].endswith("over your limit")
    assert "not clear" in get(c, "work")["board"][0]["panels"][0]["title"] and get(c, "work?fresh=1")["board"] == []
    get(c, "overview?shows=empty")
    assert get(c, "costs")["rows"] == get(c, "work")["rows"] == [] and "long" not in get(c, "work")


def test_a_failed_run_says_why_and_can_be_run_again(c, works):
    doc = get(c, "work/job/us-east-1/loans-report/why")
    assert [f["label"] for f in doc["facts"]] == ["What went wrong", "What to do", "Before this", "Glue's own words"]
    assert get(c, "work/job/us-east-1/clean-loans/why")["status"] == "Fine"     # it did not fail: its card
    plan = works.plan(doc["actions"][0]["plan"])[1]
    assert plan["status"] == "planned" and works.all["loans-report"].last == "Failed"
    assert works.apply(plan["plan"])[1]["message"] == "loans-report runs now."
    assert works.one(["work", "job", "us-east-1", "loans-report"])["status"] == "Running"
    assert works.plan(doc["actions"][0]["plan"])[1] == {"status": "nothing to do"}


def test_a_schedule_is_paused_and_resumed(works):
    card = works.one(["work", "crawler", "us-east-1", "garden-photos"])
    assert [a["key"] for a in card["actions"]] == ["pause", "start"] and len(card["board"][0]["panels"][0]["views"][0]["columns"]) == 14
    works.apply(works.plan(card["actions"][0]["plan"])[1]["plan"])
    card = works.one(["work", "crawler", "us-east-1", "garden-photos"])
    assert card["actions"][0]["key"] == "resume" and card["facts"][2]["value"] == "Paused"


@pytest.mark.parametrize("typed, limit", [("250", 250.0), ("$1,250", 1250.0), ("99.50", 99.5), (300, 300.0), ("0", None), ("-5", None), ("ten", None), (None, None), (True, None), ("1,2", None), ("9999999", None)])
def test_what_a_limit_may_be(works, typed, limit):
    status, doc = works.plan({"action": "set-limit", "fields": {"limit": typed}})
    assert (status == 200) == (limit is not None)
    if limit is None:
        assert list(doc["problems"]) == ["limit"]
    else:
        assert works.apply(doc["plan"])[0] == 200 and works.limit == limit


def test_the_settings_through_the_console(c):
    tool = next(p for p in c.get("/api/v1/plugins").json()["plugins"] if p["id"] == "glue")
    assert tool["settings_page"] is True
    page = c.get(API + "settings-rows/page").json()
    rows = {r["key"]: r for r in page["settings"]}
    assert list(rows) == ["account", "regions", "role", "limit", "stop_runs", "outside"] and page["not_yet"]
    plan = c.post(API + "plan", json=rows["stop_runs"]["button"]["plan"])
    assert plan.status_code == 200, plan.text
    assert c.post(API + "apply", json={"plan": plan.json()["plan"]}).json()["status"] == "done"
    assert {r["key"]: r["value"] for r in c.get(API + "settings-rows/page").json()["settings"] if "value" in r} == {"stop_runs": True}
    bad = c.post(API + "plan", json={"type": "glue", "action": "set-limit", "fields": {"limit": "none"}})
    assert bad.status_code == 422 and "limit" in bad.text
    get(c, "overview?shows=wrong")
    wrong = c.get(API + "settings-rows/page").json()
    assert wrong["wrong"] and all(r["button"]["not_now"] for r in wrong["settings"] if "button" in r)
    assert c.get(API + "settings-rows/page?again=1").json()["wrong"] is None
    get(c, "overview?shows=empty")
    assert c.get(API + "settings-rows/page").json()["settings"] == []


def test_only_the_console_asks_it_and_only_for_an_admin(c):
    start = {"action": "job-start", "name": "clean-loans"}
    for at in ("plan", "apply"):     # past the check of the page it came from: the signed person is the proof
        assert c.post(f"/sample-tool-glue/v1/{at}", json=start, headers={"Origin": "https://elsewhere.example"}).status_code == 401
    assert c.get("/sample-tool-glue/v1/settings/page").status_code == 401
    become(c, "jordan-lee")
    for page in ("pages/work", "pages/work/job/us-east-1/clean-loans", "settings-rows/page"):
        assert c.get(API + page).status_code == 404
    assert c.post(API + "plan", json=start).status_code == 404


@pytest.mark.parametrize("body", [{}, {"action": "set-limit"}, {"action": "job-start"}, {"action": "job-start", "name": ["x"]}, {"action": "crawler-start", "name": "loans-report"},
                                  {"action": "job-delete", "name": "loans-report"}, {"action": ["job-start"], "name": "loans-report"},
                                  {"action": "set-switch", "fields": {"key": "other", "on": True}}, {"action": "job-schedule", "name": "year-summary"}])
def test_an_odd_plan_changes_nothing(works, body):
    before = works.now()
    assert works.plan(body)[0] == 422 and works.apply(body)[0] == 422 and works.apply(None)[0] == 422 and works.now() == before
