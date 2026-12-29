"""The sample Glue's Chains, All runs and what was changed outside Tidewater (sample_glue_chains.py): offline, made-up data."""

import csv
import io

import pytest

from test_console import become, sample_console
from test_sample_glue import get
from tidewater_console import sample_glue

API = "/api/v1/plugins/glue/"
CARD = "chains/us-east-1/library-nightly"


@pytest.fixture
def c(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    return c


@pytest.fixture
def glue():
    return sample_glue.Glue()


def change(c, plan):
    r = c.post(API + "plan", json=plan)
    assert r.status_code == 200, r.text
    done = c.post(API + "apply", json={"plan": r.json()["plan"]})
    assert done.status_code == 200, done.text
    return r.json(), done.json()


def test_chains_come_with_the_stopped_first_and_a_part_for_each_step(c):
    doc = get(c, "chains")
    assert [r["status"] for r in doc["rows"][:4]] == ["Stopped", "Stopped", "Stopped", "Running"] and doc["long"]["total"] == 15
    assert doc["rows"][0]["cells"]["steps"]["parts"] == ["fine", "fine", "failed", ""] and doc["head"]["check"]["text"] == "3 stopped"
    assert {x["value"]: x["count"] for x in doc["long"]["pick"]["choices"]} == {"": 15, "stopped": 3, "running": 1, "off": 1}
    assert [r["title"] for r in get(c, "chains?q=clean-loans")["rows"]] == ["library-nightly"]       # a step finds its chain
    assert [r["title"] for r in get(c, "chains?show=off")["rows"]] == ["birds-weekly"] and len(get(c, "chains?page=2")["rows"]) == 5
    assert get(c, "chains?q=zebra")["rows"] == []


def test_a_chain_starts_again_from_the_step_it_stopped_at(c):
    card = get(c, CARD)
    steps = card["board"][0]["panels"][0]
    assert steps["look"] == "steps" and [s["state"] for s in steps["rows"]] == ["fine", "fine", "failed", "not-run"]
    assert card["board"][1]["panels"][0]["at_step"] == 3 and card["line"] == "It stopped at step 3 of 4, the last 3 times."
    plan, done = change(c, card["actions"][-1]["plan"])
    assert plan["will"][0] == "loans-report starts now." and plan["wont"][0] == "Steps 1 to 2 are not run or paid again." and plan["technical"]
    assert done["message"].startswith("loans-report runs now.") and get(c, CARD)["status"] == "Running"
    assert c.post(API + "plan", json=card["actions"][-1]["plan"]).status_code == 409        # one of its steps runs


def test_a_chain_is_switched_off_and_on(c):
    for key in ("off", "on"):
        action = next(a for a in get(c, CARD)["actions"] if a["key"] == key)
        assert change(c, action["plan"])[1]["message"] == f"library-nightly is {key}."
    assert get(c, CARD)["status"] == "Stopped"


def test_all_runs_are_searched_filtered_and_paged_here(c):
    doc = get(c, "work/runs")
    assert doc["paged"]["total"] > 300 and doc["paged"]["next"] == "/v1/pages/work/runs?page=2" and [v["key"] for v in doc["views"] if v.get("on")] == ["runs"]
    starts = [r["cells"]["started"] for r in doc["rows"]]
    assert starts == sorted(starts, reverse=True) and doc["board"][0]["panels"][0]["rows"][0]["meter"]["tone"] == "broken"
    them = get(c, doc["board"][0]["panels"][0]["rows"][0]["button"]["open"].removeprefix("/v1/pages/"))
    assert {r["status"] for r in them["rows"]} == {"Failed"} and len({r["title"] for r in them["rows"]}) == 1
    assert {r["title"] for r in get(c, "work/runs?search=weather-morning&days=7")["rows"]} == {"weather-stations", "weather-daily"}
    assert all(r["line"].startswith("Crawler") for r in get(c, "work/runs?kind=crawler")["rows"]) and get(c, "work/runs?search=zebra")["rows"] == []
    card = get(c, them["rows"][0]["open"].removeprefix("/v1/pages/"))
    assert card["facts"][0]["label"] == "What went wrong" and card["actions"][0]["label"] in ("Run only this", "Run it again")


def test_all_runs_are_a_file_too_as_the_weekly_summary_reads_it(c):
    doc = c.get("/api/v1/plugins/glue/list-file/work/runs/csv?days=7").json()
    rows = list(csv.DictReader(io.StringIO(doc["text"])))
    assert doc["rows"] == len(rows) == get(c, "work/runs?days=7")["paged"]["total"] and doc["after"] is None
    failed = [r for r in rows if r["Result"] == "Failed"]
    assert failed and all(r["Why it failed"] and r["Name"] and r["Started (UTC)"] for r in failed)


def test_drift_is_kept_or_put_back_and_opens_no_files(c):
    doc = get(c, "drift")
    assert doc["head"]["check"]["text"] == "Columns not checked" and len(doc["rows"]) == 3 and get(c, "drift/files")["status"] == "Off"
    assert "actions" not in get(c, "drift/files")
    back, keep = get(c, "drift/us-east-1/clean-loans")["actions"]
    change(c, keep["plan"])
    assert [r["title"] for r in get(c, "drift?show=kept")["rows"]] == ["clean-loans"]
    change(c, back["plan"])
    assert len(get(c, "drift")["rows"]) == 2 and c.get(API + "pages/drift/us-east-1/clean-loans").status_code == 404


def test_a_line_on_tables_says_what_was_changed_outside(c):
    def line(shows="normal"):
        get(c, f"overview?shows={shows}")
        doc = get(c, "data")
        assert "views" not in doc
        row = next(r for r in doc["board"] if r["panels"][0].get("button", {}).get("open") == "/v1/pages/drift")
        return row.get("under", False), row["panels"][0]
    under, note = line()
    assert not under and note["news"] and note["title"] == "3 things were changed outside Tidewater"
    assert note["line"].startswith("1 table, 1 job and 1 schedule or chain step. Checked ")
    under, note = line("wrong")
    assert not under and "news" not in note and note["title"] == "The check of last night did not finish"
    under, note = line("empty")
    assert under and note["small"] and note["title"] == "Nothing was changed outside Tidewater."
    line()
    for name in ("weather.stations", "clean-loans", "garden-photos"):
        change(c, get(c, f"drift/us-east-1/{name}")["actions"][1]["plan"])
        under, note = line()
        assert under == (name == "garden-photos")
    assert note["title"] == "Nothing new was changed outside Tidewater."


def test_empty_and_wrong(c):
    get(c, "overview?shows=empty")
    for page in ("chains", "work/runs", "drift"):
        doc = get(c, page)
        assert doc["rows"] == [] and doc["empty"] and "long" not in doc and "paged" not in doc and len(doc.get("views", [])) == (0 if page == "drift" else 3)
    for page, words in (("chains", "not clear"), ("work/runs", "cannot read Glue"), ("drift", "did not finish")):
        get(c, "overview?shows=wrong")
        assert words in get(c, page)["board"][0]["panels"][0]["title"]
    gone = get(c, "chains/us-east-1/weather-morning")
    assert gone["status"] == "Step missing" and gone["board"][1]["panels"][0]["at_step"] == 2 and [a["key"] for a in gone["actions"]] == ["off"]
    get(c, "chains?fresh=1")
    assert get(c, "chains/us-east-1/weather-morning")["status"] == "Fine"


def test_somebody_who_is_no_admin_reaches_none_of_it(c):
    become(c, "jordan-lee")
    for page in (CARD, "work/runs/job/us-east-1/loans-report/0", "drift/us-east-1/clean-loans"):
        assert c.get(API + "pages/" + page).status_code == 404
    assert c.post(API + "plan", json={"action": "chain-off", "name": "library-nightly"}).status_code == 404


@pytest.mark.parametrize("body", [{"action": "chain-again", "name": "library-nightly"}, {"action": "chain-again", "name": "library-nightly", "fields": {"step": 9}},
                                  {"action": "chain-again", "name": "library-nightly", "fields": {"step": True}}, {"action": "chain-off", "name": ["x"]}, {"action": "chain-off", "name": "x"},
                                  {"action": "chain-delete", "name": "library-nightly"}, {"action": "drift-keep", "name": "x"}, {"action": "drift-keep"}])
def test_an_odd_plan_changes_nothing(glue, body):
    assert glue.plan(body)[0] == 422 and glue.apply(body)[0] == 422 and not glue.chains.settled and glue.chains.off == {"birds-weekly"}


@pytest.mark.parametrize("path", ["chains/x", "chains/us-east-1/x", "chains/eu-west-1/library-nightly", "work/runs/job", "work/runs/job/us-east-1/loans-report/x",
                                  "work/runs/crawler/us-east-1/loans-report/0", "drift/us-east-1/x", "drift/a/b/files"])
def test_no_such_page(glue, path):
    assert glue.page(path, {}) is None
