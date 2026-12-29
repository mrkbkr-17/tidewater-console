"""The sample tool's lamp changes, followed by lamp and by person (tidewater_console/sample_follow.py), through the console."""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.test_sample_mode import signed_in
from tidewater_console.sample_follow import READS_FOR, Follow
from tidewater_console.sample_records import BY_KEY, LAST, RECORDS, SOURCE, _row

PAGES, FILES = "/api/v1/plugins/lamps/pages/records", "/api/v1/plugins/lamps/list-file/csv/follow"


def ask(c: TestClient, path: str) -> dict:
    r = c.get(f"{PAGES}/{path}")
    assert r.status_code == 200, r.text
    return r.json()


def test_the_card_leads_to_a_lamp_and_a_person_by_day(tmp_path):
    c = signed_in(tmp_path)
    items = ask(c, "change-3")["board"][0]["panels"][0]["items"]
    assert [i["button"]["open"] for i in items] == [f"{SOURCE}/change-3/lamp", f"{SOURCE}/change-3/person"]
    doc = ask(c, "change-3/person?days=30")
    who = BY_KEY["change-3"]["who"]
    assert doc["paged"]["total"] > 100 and len(doc["rows"]) == 10 and all(who in r["title"] for r in doc["rows"])
    assert all(r["day"]["clock"] and r["day"]["label"] for r in doc["rows"])
    second = ask(c, "change-3/person?" + doc["paged"]["next"].partition("?")[2])
    assert second["paged"]["from"] == 11 and "days=30" in second["paged"]["next"]
    assert c.get(f"{PAGES}/change-3/nothing").status_code == 404 and c.get(f"{PAGES}/change-99999/lamp").status_code == 404


def test_show_it_in_the_list_leads_to_the_page_with_the_change(tmp_path):
    c = signed_in(tmp_path)
    doc = ask(c, "change-200/person")
    button = next(p["items"][0]["button"] for b in doc["board"] for p in b["panels"] if p.get("title") == "You came from this change")
    page = ask(c, "change-200/person?" + button["open"].partition("?")[2])
    assert [r["key"] for r in page["rows"] if r.get("from")] == ["change-200"]


def test_ninety_days_are_read_first_and_can_be_stopped():
    now = [0.0]
    f = Follow(RECORDS, LAST, lambda: now[0])

    def page(**more: str) -> dict:
        return f.page(SOURCE, BY_KEY["change-3"], "lamp", _row, {"days": "90", **more})

    assert page()["head"]["refresh"]["reading"] and "file" not in page()
    assert page(stop="1")["empty"] == "Not read." and "refresh" not in page()["head"]
    now[0] += READS_FOR
    assert page()["empty"] == "Not read."   # looking again does not start it
    assert page(again="1")["empty"] == "Still reading."
    now[0] += READS_FOR
    assert page()["rows"] and page()["file"]["ask"]["title"] == "Download the list"


def test_empty_wrong_and_the_file(tmp_path):
    c = signed_in(tmp_path)
    assert len(ask(c, "change-3/lamp?example=empty")["rows"]) == 1
    assert "file" not in ask(c, "change-3/lamp?example=wrong")
    total = ask(c, "change-3/person?days=30&show=look")["paged"]["total"]
    part = c.get(f"{FILES}/change-3/person?days=30&show=look").json()
    assert part["rows"] == total == part["total"] and part["after"] is None
    assert c.get(f"{FILES}/change-3/person?room=x").status_code == 422 and c.get(f"{FILES}/change-3/x").status_code == 404


def test_a_file_for_days_the_list_does_not_have_is_refused():
    f = Follow(RECORDS, LAST)
    assert f.file(BY_KEY["change-3"], "lamp", [("days", "30")])[0] == 200
    for days in ("abc", "99999999999", ""):
        assert f.file(BY_KEY["change-3"], "lamp", [("days", days)])[0] == 422
