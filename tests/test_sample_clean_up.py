"""The sample tool's tab Clean up (tidewater_console/sample_clean_up.py), through the console: its two pages, and every answer to its end."""

from __future__ import annotations

from urllib.parse import parse_qsl

from fastapi.testclient import TestClient

from tests.test_sample_mode import signed_in
from tidewater_console.sample_clean_up import CleanUp

LAMPS = "/api/v1/plugins/lamps"


def ask(c: TestClient, query: str = "") -> dict:
    r = c.get(f"{LAMPS}/pages/clean-up{query}")
    assert r.status_code == 200, r.text
    return r.json()


def planned(tool: CleanUp, row: dict, answer: str | None = None) -> tuple[int, dict]:
    """The plan behind a row's button, as the console asks for it: the form's own answers are all of its fields."""
    act = row["action"]
    if "plan" in act:
        return tool.plan(act["plan"])
    form = tool.form(dict(parse_qsl(act["form"].partition("?")[2])))
    assert form is not None
    return tool.plan({**form["submit"]["plan"], "fields": {"pick": answer or form["fields"][0]["default"]}})


def rows(tool: CleanUp, show: str, **query: str) -> list[dict]:
    doc = tool.page("clean-up", {"show": show, **query})
    assert doc is not None
    return doc["rows"]


def test_both_pages_search_pick_and_page(tmp_path):
    c = signed_in(tmp_path)
    first = ask(c)
    costs = [r["cells"]["cost"]["sort"] for r in first["rows"]]
    assert len(costs) == 10 and costs == sorted(costs, reverse=True)
    counts = {x["value"]: x["count"] for x in first["long"]["pick"]["choices"]}
    assert counts["all"] == counts["night"] + counts["unused"] + counts["empty"] > 200
    second = ask(c, "?page=2")
    assert second["long"]["pager"]["from"] == 11 and not {r["key"] for r in second["rows"]} & {r["key"] for r in first["rows"]}
    assert all("barn" in r["title"] and "Reyes" in r["line"] for r in ask(c, "?q=reyes+barn")["rows"])
    assert ask(c, "?q=zebra")["empty"] == "Nothing matches this search."
    assert ask(c, "?show=odd&page=x")["long"]["pick"]["value"] == "all"
    rule = ask(c, "/rule")
    assert rule["long"]["pick"]["value"] == "off" and all(r["status"] != "The same rule" for r in rule["rows"])
    assert [v["open"] for v in rule["views"]["items"]] == ["/v1/pages/clean-up", "/v1/pages/clean-up/rule"]


def test_the_empty_and_the_wrong_state(tmp_path):
    c = signed_in(tmp_path)
    empty = ask(c, "?shows=empty")
    assert empty["kind"] == "summary" and empty["head"]["check"]["tone"] == "ok" and "long" not in empty
    assert ask(c, "/rule")["empty"].startswith("No lamps yet.")
    assert ask(c, "?shows=wrong")["board"][0]["panels"][0]["title"] == "These prices are 4 days old"
    assert ask(c, "/rule")["head"]["check"]["text"] == "The check did not finish"
    assert "head" not in ask(c, "?again=1")


def test_what_cannot_be_undone_needs_the_name():
    tool = CleanUp()
    row = rows(tool, "empty")[0]
    assert row["cells"]["what"]["warn"].startswith("Cannot be undone")
    _, plan = planned(tool, row)
    assert plan["confirm_name"] == row["title"]
    assert tool.apply(plan["plan"], "another")[0] == 422 and row["title"] in tool.lamps
    assert tool.apply(plan["plan"], row["title"])[0] == 200 and row["title"] not in tool.lamps
    assert tool.apply(plan["plan"], row["title"])[0] == 409


def test_under_way_can_be_stopped_and_kept_can_be_shown_again():
    tool = CleanUp()
    row = rows(tool, "night")[0]
    was = tool.lamps[row["title"]]["hours"]
    _, plan = planned(tool, row)
    assert plan["confirm_name"] is None and plan["back"]["fields"] == {"pick": "default"}
    assert tool.apply(plan["plan"], None)[0] == 200 and tool.lamps[row["title"]]["hours"] == 7
    going = rows(tool, "going")
    assert [r["title"] for r in going] == [row["title"]] and going[0]["action"]["label"] == "Stop"
    assert tool.apply(planned(tool, going[0])[1]["plan"], None)[0] == 200
    assert tool.lamps[row["title"]]["hours"] == was and rows(tool, "night")[0]["title"] == row["title"]
    unused = rows(tool, "unused")[0]
    assert tool.apply(planned(tool, unused, "keep")[1]["plan"], None)[0] == 200
    kept = rows(tool, "kept")
    assert kept[0]["action"]["label"] == "Show again" and tool.apply(planned(tool, kept[0])[1]["plan"], None)[0] == 200
    assert rows(tool, "unused")[0]["title"] == unused["title"]


def test_the_rule_page_puts_the_rule_on_and_odd_answers_are_refused():
    tool = CleanUp()
    row = tool.page("clean-up/rule", {"show": "none"})["rows"][0]
    status, plan = planned(tool, row)
    assert status == 200 and tool.apply(plan["plan"], None)[0] == 200
    assert row["title"] in [r["title"] for r in rows(tool, "going")]
    for body in ({}, {"lamp": 7, "clean": [], "fields": 3}, {"lamp": row["title"], "clean": "rule", "fields": {"pick": "default"}}, {"lamp": row["title"], "clean": "night", "fields": {"pick": []}}):
        assert tool.plan(body)[0] == 422
    assert tool.apply({"lamp": [], "clean": {}, "pick": None}, None)[0] == 409
    tool.shows = "wrong"
    assert tool.apply(planned(tool, rows(tool, "night")[0])[1]["plan"], None) == (409, {"message": "The hub refused the change. Nothing was changed."})
