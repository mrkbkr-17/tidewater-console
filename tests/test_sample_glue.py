"""The sample copy's AWS Glue (sample_glue.py) and old tab keys (`was`): offline, made-up data."""

import json

import pytest

from test_console import sample_console
from tidewater_console import sample_glue
from tidewater_console.plugins.registry import check_manifest

PAGES = "/api/v1/plugins/glue/pages/"


@pytest.fixture
def c(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    return c


def get(c, path):
    r = c.get(PAGES + path)
    assert r.status_code == 200, r.text
    return r.json()


def test_old_tab_keys_reach_the_page(c):
    tool = next(p for p in c.get("/api/v1/plugins").json()["plugins"] if p["id"] == "glue")
    assert {t["key"]: t.get("was") for t in tool["tabs"]} == {
        "glue-overview": None, "glue-data": ["glue-databases", "glue-tables"], "glue-work": ["glue-crawlers", "glue-jobs"], "glue-costs": ["glue-spend"]}


def test_the_search_the_pick_and_the_pages_are_answered_here(c):
    first = get(c, "data")["long"]
    assert first["pager"]["pages"] > 200 and first["matched"] == first["total"] > 2000
    second = get(c, "data?page=2")
    assert (second["long"]["pager"]["from"], second["long"]["pager"]["to"], len(second["rows"])) == (11, 20, 10)
    picked = get(c, "data?database=us-east-1%2Flibrary&q=loans")
    assert [r["title"] for r in picked["rows"]] == ["loans", "loans_clean"] and picked["long"]["title"] == "Tables in library"
    none = get(c, "data?q=zebra")
    assert none["rows"] == [] and none["long"]["matched"] == 0 and none["empty"]
    assert get(c, "data?page=99999")["long"]["pager"]["next"] is False


def test_a_link_to_a_table_opens_the_page_it_is_on(c):
    key = "us-east-1-archive.loans_2023_05_01"
    doc = get(c, f"data?open={key}&database=us-east-1%2Fmaps")
    assert key in [r["key"] for r in doc["rows"]] and doc["long"]["pick"]["value"] == ""


def test_every_card_behind_a_row_or_a_button_is_there(c):
    def opens(v):
        if isinstance(v, dict):
            if isinstance(v.get("open"), str):
                yield v["open"]
            v = list(v.values())
        if isinstance(v, list):
            for x in v:
                yield from opens(x)
    for page in ("overview", "data", "work", "costs"):
        for at in set(opens(get(c, page))):
            if "shows=" not in at:
                get(c, at.removeprefix("/v1/pages/"))
    for gone in ("work/none", "work/job/us-east-1/none", "work/crawler/us-east-1/loans-report", "work/job/us-east-1/loans-report/why/x", "data/us-east-1/library/none", "data/us-east-1", "nothing"):
        assert c.get(PAGES + gone).status_code == 404


def test_the_three_looks_and_try_again(c):
    get(c, "overview?shows=empty")
    assert get(c, "data")["rows"] == [] and "long" not in get(c, "data")
    wrong = get(c, "overview?shows=wrong")
    assert wrong["board"][0]["panels"][0]["button"]["in_place"] is True and wrong["head"]["check"]["tone"] == "broken"
    data = get(c, "data")
    assert not any(r["line"].startswith("maps ") for r in data["rows"]) and data["head"]["check"]["text"] == "Not complete"
    assert "could not be read" not in json.dumps(get(c, "data?fresh=1"))
    assert get(c, "overview")["head"]["check"]["text"] == "5 things need a look"


def test_it_wants_the_signed_person_and_leaves_a_real_glue_alone(c, tmp_path):
    assert c.get("/sample-tool-glue/v1/pages/overview").status_code == 401
    folder = tmp_path / "other"
    folder.mkdir()
    real = json.dumps({"id": "glue", "base_url": "http://127.0.0.1:21999"})
    (folder / "glue.json").write_text(real)
    assert sample_glue.install(None, folder, 21190) is None and (folder / "glue.json").read_text() == real


@pytest.mark.parametrize("was, kept", [(["old", "old", "older"], ["old", "older"]), (["Bad Key", 7, None, "old"], ["old"]), ("old", None), ([], None), ({}, None)])
def test_odd_old_keys_never_refuse_a_tool(was, kept):
    doc = sample_glue.Glue().manifest("http://127.0.0.1:1")
    doc["tabs"][0]["was"] = was
    assert check_manifest(doc, "glue")[0]["tabs"][0].get("was") == kept
