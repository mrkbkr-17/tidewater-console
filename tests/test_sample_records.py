"""The sample tool's list in pages and its settings as rows (tidewater_console/sample_records.py), through the console."""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.test_console import become
from tests.test_sample_mode import sample_install_garden, signed_in

PAGES, SETTINGS = "/api/v1/plugins/lamps/pages/records", "/api/v1/plugins/garden/settings-rows"


def ask(c: TestClient, query: str = "") -> dict:
    r = c.get(PAGES + query)
    assert r.status_code == 200, r.text
    return r.json()


def test_thousands_of_rows_come_one_page_at_a_time(tmp_path):
    c = signed_in(tmp_path)
    first = ask(c)
    assert len(first["rows"]) == 10 and first["paged"]["total"] == 3000 and first["paged"]["previous"] is None
    second = ask(c, "?" + first["paged"]["next"].partition("?")[2])
    assert second["paged"]["from"] == 11 and not {r["key"] for r in first["rows"]} & {r["key"] for r in second["rows"]}
    last = ask(c, "?page=99999")
    assert last["paged"]["page"] == 300 and last["paged"]["next"] is None
    assert all("".join(p["text"] for p in r["parts"]) == r["title"] for r in first["rows"])


def test_words_and_picks_narrow_it_and_stay_in_the_next_page(tmp_path):
    c = signed_in(tmp_path)
    doc = ask(c, "?search=reyes+hall&show=look")
    assert all("Ana Reyes" in r["title"] and "hall" in r["title"] and r["status"] == "Needs a look" for r in doc["rows"])
    many = ask(c, "?person=Tom+Lind&kind=dim")
    assert "person=Tom+Lind" in many["paged"]["next"] and "kind=dim" in many["paged"]["next"]
    assert ask(c, "?search=nobody")["rows"] == []


def test_the_empty_and_the_wrong_state(tmp_path):
    c = signed_in(tmp_path)
    assert ask(c, "?example=empty")["rows"] == [] and ask(c, "?example=empty")["empty"].startswith("No lamp was changed.")
    wrong = ask(c, "?example=wrong")
    assert wrong["board"][0]["panels"][0]["kind"] == "note" and "example=wrong" in wrong["paged"]["next"]


def test_a_rule_is_switched_through_a_plan_and_read_back(tmp_path):
    c = signed_in(tmp_path)
    sample_install_garden(c)   # Lamps sends its settings in another shape
    row = next(r for r in c.get(SETTINGS + "/rules").json()["rows"] if r["key"] == "late")
    plan = c.post("/api/v1/plugins/garden/plan", json=row["button"]["plan"]).json()
    assert plan["confirm_label"] == "Switch off" and c.get(SETTINGS + "/rules").json()["on"] == 3
    assert c.post("/api/v1/plugins/garden/apply", json={"plan": plan["plan"]}).json()["status"] == "done"
    assert c.get(SETTINGS + "/rules").json()["on"] == 2
    assert c.post("/api/v1/plugins/garden/plan", json={"action": "set-lamp-rule", "fields": {"rule": "x", "on": 1}}).status_code == 422


def test_settings_as_rows_are_the_team_s_and_only_parts_the_tool_knows(tmp_path):
    c = signed_in(tmp_path)
    sample_install_garden(c)   # Lamps sends its settings in another shape
    garden = next(p for p in c.get("/api/v1/plugins").json()["plugins"] if p["id"] == "garden")
    assert garden["settings"] is True and garden["settings_page"] is True
    assert c.get(SETTINGS + "/page").json()["settings"][0]["open"] == "/v1/settings/rules"
    assert c.get(SETTINGS + "/nothing").status_code == 404 and c.get(SETTINGS + "/No.Such").status_code == 404
    become(c, "jordan-lee")
    assert c.get(SETTINGS + "/page").status_code == 404


def test_lamps_page_is_of_another_shape_and_not_handed_on_as_rows(tmp_path):
    c = signed_in(tmp_path)
    assert c.get("/api/v1/plugins/lamps/settings-rows/page").status_code == 404 and c.get("/api/v1/plugins/lamps/settings-page").status_code == 200
    sample_install_garden(c)
    assert c.get("/api/v1/plugins/garden/settings-page").status_code == 404 and c.get("/api/v1/plugins/ec2/settings-rows/page").status_code == 404
