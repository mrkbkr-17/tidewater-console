"""The numbers on Overview of End user services (end_user_counts.py). Offline: made-up tools, people and AWS."""

from __future__ import annotations

import json
from datetime import datetime, timedelta

import pytest

from test_files_attacks import allowed_by
from test_files_signin import CALL, SIGN, Tools
from test_self_service_files import HOME, ask, hana, w  # noqa: F401 (the fixture)
from tidewater_console.end_user_counts import API, FILE, KEEP_DAYS, Counts
from tidewater_console.firstrun import state

pytestmark = pytest.mark.end_user_services

LIST = "/api/v1/end-user-services"
NOON = datetime(2026, 12, 27, 12)  # on this computer's own clock, as the days are


class Clock:
    now = NOON.timestamp()

    def __call__(self) -> float:
        return self.now

    def day(self, n: int) -> None:
        self.now = (NOON + timedelta(days=n)).timestamp()


@pytest.fixture()
def clock():
    return Clock()


def cannot_save(*_a, **_k):
    raise OSError("the disk is full")


def test_a_person_counts_once_in_the_range_and_once_a_day(tmp_path, clock):
    counts = Counts(tmp_path, clock)
    for day, people in ((0, ("u-ana", "u-ben")), (35, ("u-ana",)), (40, ("u-ana", "u-ana", "u-cleo"))):
        clock.day(day)
        for person in people:
            counts.used(person)
    seen = Counts(tmp_path, clock).view()  # as it is after a restart
    assert seen["people"] == {"7": 2, "30": 2, "90": 3} and seen["since"] == "2026-12-27"
    assert [d["people"] for d in seen["days"] if d["people"]] == [2, 1, 2] and len(seen["days"]) == KEEP_DAYS
    assert "u-ana" not in json.dumps(seen)


def test_the_file_is_the_owners_only_and_a_day_goes_after_ninety(tmp_path, clock):
    counts = Counts(tmp_path, clock)
    counts.used("u-ana")
    counts.uploaded(5)
    assert (tmp_path / FILE).stat().st_mode & 0o777 == 0o600
    clock.day(KEEP_DAYS - 1)
    counts.tidy()
    assert "u-ana" in (tmp_path / FILE).read_text() and counts.view()["days"][0]["bytes"] == 5
    clock.day(KEEP_DAYS)
    counts.tidy()
    assert "u-ana" not in (tmp_path / FILE).read_text() and counts.view()["people"]["90"] == 0


def test_what_could_not_be_saved_goes_with_the_next_one(tmp_path, clock, monkeypatch):
    counts = Counts(tmp_path, clock)
    with monkeypatch.context() as broken:
        broken.setattr(state, "write", cannot_save)
        counts.used("u-ana")
        counts.downloaded()
    assert not (tmp_path / FILE).exists()
    counts.downloaded()
    today = Counts(tmp_path, clock).view()["days"][-1]
    assert (today["people"], today["downloads"]) == (1, 2)


@pytest.mark.parametrize("text", ["{half", '{"days": []}', '{"since": 3, "days": {"soon": {}, "2026-12-27": {"people": "u", "downloads": -1, "bytes": true}}}'])
def test_a_damaged_file_counts_as_empty(tmp_path, clock, text):
    state.write_bytes(tmp_path / FILE, text.encode())
    counts = Counts(tmp_path, clock)
    assert not any(v for d in counts.view()["days"] for k, v in d.items() if k != "day")
    counts.uploaded("7")  # a size that is no number adds none
    assert counts.view()["days"][-1] == {"day": "2026-12-27", "people": 0, "downloads": 0, "uploads": 1, "bytes": 0}


def with_files(w, monkeypatch):  # noqa: F811
    """Hana, signed in to AWS for files, with a tool whose answers to the files calls can be changed."""
    said = {"/v1/files/download": {"status": "ready", "url": "https://files.example/x"}, "/v1/files/upload/start": {"status": "started"}}
    plain = Tools.__call__

    def answers(tool, method, url, *rest):
        got = plain(tool, method, url, *rest)
        path = "/v1/" + url.split("/v1/")[1].split("?")[0]
        return (200, json.dumps(said[path]).encode()) if path in said else got
    monkeypatch.setattr(Tools, "__call__", answers)
    c = hana(w)
    allowed_by(w, "hana.sato")
    c.post(SIGN, json={}, headers=HOME)
    assert c.get(SIGN).json()["state"] == "in"
    return c, said


def send(c, call, **body):
    return c.post(f"{CALL}/{call}", json={"bucket": "made-up", "key": "secret-plan.csv", **body}, headers=HOME)


def today(w):  # noqa: F811
    return w.app.state.end_user_counts.view()["days"][-1]


def numbers(w):  # noqa: F811
    return {k: v for k, v in today(w).items() if k != "day"}


def test_a_download_counts_with_its_link_and_an_upload_when_aws_has_it(w, monkeypatch):  # noqa: F811
    c, said = with_files(w, monkeypatch)
    assert c.get(LIST).status_code == 200
    assert send(c, "download").status_code == send(c, "upload/start", size=900).status_code == 200
    assert ask(c, "PUT", f"{CALL}/upload/part").status_code == 200
    assert numbers(w) == {"people": 1, "downloads": 1, "uploads": 0, "bytes": 0}
    assert send(c, "upload/finish", size=900).status_code == 200
    said["/v1/files/download"] = {"status": "gone", "message": "It is not there."}
    said["/v1/files/upload/finish"] = {"status": "exists"}
    said["/v1/files/upload/start"] = {"status": "done"}  # an empty file has no pieces
    for call, size in (("download", 0), ("upload/finish", 70), ("upload/start", 0)):
        assert send(c, call, size=size).status_code == 200
    assert numbers(w) == {"people": 1, "downloads": 1, "uploads": 2, "bytes": 900}
    kept = (w.folder / FILE).read_text()
    assert "secret-plan" not in kept and "made-up" not in kept and "Hana" not in kept


def test_a_count_that_cannot_be_saved_stops_no_sign_in_and_no_file(w, monkeypatch):  # noqa: F811
    real = state.write
    monkeypatch.setattr(state, "write", lambda path, *a, **k: cannot_save() if path.name == FILE else real(path, *a, **k))
    c, _ = with_files(w, monkeypatch)
    assert c.get(LIST).status_code == 200 and send(c, "download").json()["status"] == "ready"
    assert send(c, "upload/finish", size=1).json()["status"] == "done"
    assert not (w.folder / FILE).exists() and today(w)["downloads"] == 1


def test_an_admins_own_files_in_the_console_are_not_counted(w, monkeypatch):  # noqa: F811
    with_files(w, monkeypatch)
    before = today(w)
    assert send(w.person("ana"), "download").json()["status"] == "ready" and today(w) == before


def test_the_numbers_are_for_admins_and_hold_no_ids(w):  # noqa: F811
    c = hana(w)
    c.get(LIST)
    assert c.get(API).status_code == 403
    ana = w.person("u-ana-id")
    got = ana.get(API)
    assert got.status_code == 200 and got.json()["people"]["7"] == 1 and "u-ana-id" not in got.text and '"hana"' not in got.text
    assert sorted((p["name"], p["now"]) for p in got.json()["signed_in"]) == [("Hana", True), ("U-Ana-Id", True)]
    w.app.state.sessions.end("hana")
    assert [(p["name"], p["now"]) for p in ana.get(API).json()["signed_in"]] == [("U-Ana-Id", True), ("Hana", False)]


def test_turning_off_keeps_the_numbers_and_counts_nothing_more(w):  # noqa: F811
    hana(w).get(LIST)
    before = today(w)
    assert before["people"] == 1 and w.mine.turn_off()
    w.person("ana").get(LIST)
    assert today(w) == before
