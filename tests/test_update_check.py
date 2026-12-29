"""Update available: the published list of sets, the daily check, the channel and
check choices, and Settings > Updates' routes. Made-up sets only; nothing here reaches the internet."""

from __future__ import annotations

import json
import os
import stat

import pytest

from tidewater_console import update_check as U
from tidewater_console.settings import SettingsError, load

SHA = "d" * 64


def a_set(name="2026.12.3", channel="stable", console="0.1.0", s3="0.7.0", floor=None):
    return {"set": name, "channel": channel, "contract": "v1",
            "parts": {"tidewater-console": console, "tidewater-toolkit": "0.6.1", "tidewater-s3": s3},
            "sha256": {"tidewater-console": SHA, "tidewater-toolkit": SHA, "tidewater-s3": SHA},
            "requires": {"tidewater-console": {"contracts": ["v1"]},
                         "tidewater-s3": {"contract": "v1", "toolkit": ">=0.6,<0.7"}},
            "min_upgrade_from": floor}


def listing(*entries):
    return json.dumps({"sets": list(entries)}).encode()


GOOD = listing({"set": a_set("2026.12.2"), "notes": {}, "security": False},
               {"set": a_set("2026.12.3", s3="0.7.1"), "notes": {"tidewater-s3": " Fixed: a made-up thing. "},
                "security": True},
               {"set": a_set("2026.12.4", "edge", s3="0.8.0"), "notes": {"tidewater-s3": "Added: more."}})
ABOUT = {"console": "0.1.0", "set": "2026.12.2", "channel": "stable",
         "parts": {"tidewater-console": "0.1.0", "tidewater-toolkit": "0.6.1", "tidewater-s3": "0.7.0"}}


class Clock:
    def __init__(self):
        self.t = 1_000_000.0

    def __call__(self):
        return self.t


class Fetch:
    def __init__(self, *answers):
        self.answers, self.urls = list(answers), []

    def __call__(self, url):
        self.urls.append(url)
        a = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        if isinstance(a, Exception):
            raise a
        return a


def updates(tmp_path, fetch=None, about=None, **kw):
    kw.setdefault("url", "https://releases.example/sets.json")
    kw.setdefault("prefs_file", str(tmp_path / "updates.json"))
    return U.Updates(dict(ABOUT if about is None else about), fetch=fetch or Fetch(GOOD), clock=kw.pop("clock", Clock()), **kw)


# ------------------------------------------------------------------ the published list


def test_the_list_is_read_and_every_set_checked():
    sets = U.parse(GOOD)
    assert [e["set"]["set"] for e in sets] == ["2026.12.2", "2026.12.3", "2026.12.4"]
    assert sets[1]["notes"] == {"tidewater-s3": "Fixed: a made-up thing."} and sets[1]["security"] is True
    assert sets[2]["security"] is False and U.parse(GOOD.decode()) == sets


@pytest.mark.parametrize("data, words", [
    (b"\xff", "not a list of sets"),
    (b"<html>sign in</html>", "not a list of sets"),
    (b'{"sets": {}}', "at most 20"),
    (b'[]', "at most 20"),
    (listing(*[{"set": a_set(f"2026.12.{i}")} for i in range(1, 22)]), "at most 20"),
    (listing("x"), "each entry"),
    (listing({"notes": {}}), "each entry"),
    (listing({"set": a_set(), "extra": 1}), "each entry"),
    (listing({"set": {**a_set(), "channel": "beta"}}), "a set is refused"),
    (listing({"set": "2026.12.3"}), "a set is refused"),
    (listing({"set": a_set()}, {"set": a_set()}), "listed twice"),
    (listing({"set": a_set(), "notes": {"tidewater-glue": "x"}}), "notes are"),
    (listing({"set": a_set(), "notes": {"tidewater-s3": "x" * 601}}), "notes are"),
    (listing({"set": a_set(), "notes": ["x"]}), "notes are"),
    (listing({"set": a_set(), "security": "yes"}), "security is true or false"),
    (b'{"sets": [], "sets": []}', "not a list of sets"),
])
def test_a_bad_list_is_refused_in_words(data, words):
    with pytest.raises(U.ListError, match=words):
        U.parse(data)


def test_the_newest_set_on_the_channel_newer_than_the_running_one():
    sets = U.parse(GOOD)
    assert U.newest(sets, "stable", "2026.12.2")["set"]["set"] == "2026.12.3"
    assert U.newest(sets, "edge", "2026.12.2")["set"]["set"] == "2026.12.4"
    assert U.newest(sets, "stable", "2026.12.3") is None
    assert U.newest(sets, "stable", None)["set"]["set"] == "2026.12.3"   # not on a set yet: the newest is offered
    assert U.newest(sets, "edge", "2026.12.4") is None


def test_the_offer_lists_only_the_parts_that_change_with_their_notes():
    e = U.parse(GOOD)[1]
    v = U.offer_view(e, ABOUT)
    assert v == {"set": "2026.12.3", "channel": "stable", "security": True, "needs_first": None,
                 "parts": [{"part": "tidewater-s3", "from": "0.7.0", "to": "0.7.1", "notes": "Fixed: a made-up thing."}]}
    # Not on a set yet: the console's own version is known, the rest is not.
    v = U.offer_view(e, {"console": "0.1.0"})
    assert [(p["part"], p["from"]) for p in v["parts"]] == [("tidewater-s3", None), ("tidewater-toolkit", None)]
    v = U.offer_view(e, {"console": "0.0.9"})
    assert v["parts"][0] == {"part": "tidewater-console", "from": "0.0.9", "to": "0.1.0", "notes": ""}
    floor = U.parse(listing({"set": a_set("2026.12.5", floor="2026.12.3")}))[0]
    assert U.offer_view(floor, ABOUT)["needs_first"] == "2026.12.3"
    assert U.offer_view(floor, {**ABOUT, "set": "2026.12.4"})["needs_first"] is None


# ------------------------------------------------------------------ the daily check


def test_checked_once_a_day_and_the_offer_follows_the_channel(tmp_path):
    clock, fetch = Clock(), Fetch(GOOD)
    u = updates(tmp_path, fetch, clock=clock)
    assert u.view()["offer"] is None and u.view()["reached"] is None
    assert u.refresh() is True and fetch.urls == ["https://releases.example/sets.json"]
    assert u.refresh() is False and len(fetch.urls) == 1          # within the day: no second call
    clock.t += U.DAY
    assert u.refresh() is True and len(fetch.urls) == 2
    assert u.refresh(force=True) is True and len(fetch.urls) == 3  # Check now
    v = u.view()
    assert v["offer"]["set"] == "2026.12.3" and v["offer"]["security"] is True and v["reached"] is True
    assert v["command"] == "" and v["running"] == {"set": "2026.12.2", "channel": "stable"}
    u.save({"channel": "edge"})
    assert u.view()["offer"]["set"] == "2026.12.4" and u.view()["channel"] == "edge"


def test_off_makes_no_call_at_all(tmp_path):
    def never(url):
        raise AssertionError("called out while the check is off")
    u = updates(tmp_path, never, check="off")
    assert u.refresh() is False and u.refresh(force=True) is False
    assert u.view()["check"] == "off" and u.view()["offer"] is None
    u2 = updates(tmp_path / "b", Fetch(GOOD))
    u2.refresh()
    u2.save({"check": "off"})
    assert u2.offer() is None   # a list already read is not offered either once it is off


def test_a_failed_check_keeps_the_last_good_list_and_says_why(tmp_path):
    import urllib.error
    clock = Clock()
    fetch = Fetch(GOOD, urllib.error.HTTPError("u", 404, "Not Found", {}, None), b'{"sets": 3}', OSError("down"))
    u = updates(tmp_path, fetch, clock=clock)
    u.refresh()
    for words in ("404", "at most 20", "OSError"):
        clock.t += U.DAY
        assert u.refresh() is False
        v = u.view()
        assert words in v["why"] and v["reached"] is False and v["offer"]["set"] == "2026.12.3"


def test_no_address_and_a_bad_set_file(tmp_path):
    u = updates(tmp_path, url="off")
    assert u.refresh() is False and "is off" in u.view()["why"]
    with pytest.raises(ValueError, match="https"):
        updates(tmp_path, url="http://releases.example/sets.json")
    # The running set could not be read (About warns): nothing is offered, not "every set is newer".
    u = updates(tmp_path, about={"console": "0.1.0", "problem": "The release set could not be read or is incompatible."})
    u.refresh()
    assert u.offer() is None and u.view()["problem"]


def test_sample_mode_offers_made_up_sets_and_never_calls_out(tmp_path):
    def never(url):
        raise AssertionError("sample mode called out")
    u = updates(tmp_path, never, about={"console": "0.1.0"}, sample=True)
    assert u.url == "" and u.refresh() is True
    assert u.view()["offer"]["set"] == "2026.12.3" and u.view()["offer"]["security"] is True
    u.save({"channel": "edge"})
    assert u.view()["offer"]["set"] == "2026.12.4"


def test_the_background_check(tmp_path, monkeypatch):
    started = []

    class T:
        def __init__(self, target, name, daemon):
            started.append(name)
            self.target = target

        def start(self):
            calls = []

            def sleep(s):
                calls.append(s)
                if len(calls) == 2:
                    raise SystemExit
            monkeypatch.setattr(U.time, "sleep", sleep)
            with pytest.raises(SystemExit):
                self.target()
            assert calls == [3600, 3600]
    monkeypatch.setattr(U.threading, "Thread", T)
    u = updates(tmp_path)
    real, passes = u.refresh, []

    def refresh():
        passes.append(1)
        if len(passes) == 1:
            raise RuntimeError("made up")   # a pass that fails never stops the next one
        return real()
    u.refresh = refresh
    u.start()
    assert started == ["update-check"] and len(passes) == 2 and u.sets is not None


# ------------------------------------------------------------------ the choices


def test_choices_are_saved(tmp_path):
    u = updates(tmp_path)
    assert u.prefs() == {"check": "daily", "channel": "stable"}
    assert u.save({"channel": "edge"}) == {"check": "daily", "channel": "edge"}
    f = tmp_path / "updates.json"
    assert json.loads(f.read_text()) == {"check": "daily", "channel": "edge"} and stat.S_IMODE(f.stat().st_mode) == 0o644
    with pytest.raises(ValueError) as e:
        u.save({"channel": "beta", "check": "weekly", "colour": "red"})
    assert set(e.value.args[0]) == {"channel", "check", "_"}
    # A damaged file: the last good choices (tests/test_settings_file.py has every kind of damage).
    f.write_text('{"channel": "beta", "check": "never"}')
    assert u.prefs() == {"check": "daily", "channel": "edge"}
    m = updates(tmp_path, prefs_file="")
    assert m.save({"check": "off"}) == {"check": "off", "channel": "stable"} and m.prefs()["check"] == "off"


def test_settings_for_the_check():
    s = load({})
    assert (s.update_check, s.update_channel, s.update_url, s.update_prefs_file) == (
        "daily", "stable", U.DEFAULT_URL, U.PREFS)
    s = load({"TIDEWATER_CONSOLE_UPDATE_CHECK": "OFF", "TIDEWATER_CONSOLE_UPDATE_CHANNEL": "edge",
              "TIDEWATER_CONSOLE_UPDATE_URL": "off"})
    assert (s.update_check, s.update_channel, s.update_url) == ("off", "edge", "off")
    assert load({"TIDEWATER_CONSOLE_UPDATE_URL": "https://mirror.example/sets.json"}).update_url == "https://mirror.example/sets.json"
    for k, v in (("UPDATE_CHECK", "weekly"), ("UPDATE_CHANNEL", "beta"), ("UPDATE_URL", "http://x.example/s.json"),
                 ("UPDATE_URL", "https://x.example/a b")):
        with pytest.raises(SettingsError, match=f"TIDEWATER_CONSOLE_{k}"):
            load({f"TIDEWATER_CONSOLE_{k}": v})


# ------------------------------------------------------------------ the routes, in a sample console


def test_sample_console_settings_updates(tmp_path):
    from test_console import become, sample_console
    c = sample_console(tmp_path)
    assert c.get("/api/v1/updates").status_code == 401
    c.get("/signin/start")
    v = c.get("/api/v1/updates").json()
    assert v["check"] == "daily" and v["sample"] is True and "button" not in v and v["offer"] is None
    v = c.post("/api/v1/updates/check").json()
    assert v["offer"]["set"] == "2026.12.3" and v["offer"]["security"] is True and v["reached"] is True
    v = c.put("/api/v1/settings/updates", json={"channel": "edge"}).json()
    assert v["channel"] == "edge" and v["offer"]["set"] == "2026.12.4"
    assert (tmp_path / "plugins.d" / ".updates.json").is_file()   # sample mode: never the real preferences file
    r = c.put("/api/v1/settings/updates", json={"channel": "beta"})
    assert r.status_code == 422 and r.json()["fields"] == {"channel": "channel is one of stable, edge"}
    assert c.put("/api/v1/settings/updates", content=b"{", headers={"content-type": "application/json"}).status_code == 422
    assert c.put("/api/v1/settings/updates", json=[1]).status_code == 422
    assert c.post("/api/v1/updates/apply", json={"to": "2026.12.4"}).status_code in (404, 405)   # nothing is updated from here
    v = c.put("/api/v1/settings/updates", json={"check": "off"}).json()
    assert v["check"] == "off" and v["offer"] is None
    assert c.post("/api/v1/updates/check").status_code == 409
    become(c, "jordan-lee")
    for r in (c.get("/api/v1/updates"), c.post("/api/v1/updates/check"), c.put("/api/v1/settings/updates", json={})):
        assert r.status_code == 403


def test_choosing_daily_checks_at_once(tmp_path):
    from test_console import sample_console
    c = sample_console(tmp_path)
    c.get("/signin/start")
    assert c.put("/api/v1/settings/updates", json={"check": "daily"}).json()["offer"]["set"] == "2026.12.3"


def test_a_preferences_file_that_cannot_be_written(tmp_path):
    from test_console import sample_console
    ro = tmp_path / "ro"
    ro.mkdir()
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_UPDATE_PREFS_FILE=str(ro / "sub" / "updates.json"))
    c.get("/signin/start")
    os.chmod(ro, 0o500)
    try:
        r = c.put("/api/v1/settings/updates", json={"channel": "edge"})
    finally:
        os.chmod(ro, 0o700)
    assert r.status_code == 500 and "could not be saved" in r.json()["error"] and "updates.json" in r.json()["error"]


def test_the_first_check_does_not_hold_up_the_console(tmp_path):
    """The list is fetched outside the event loop: on it, nobody else would get an answer until the fetch ends."""
    import asyncio

    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    on_the_loop = []

    def fetch(url):
        try:
            asyncio.get_running_loop()
            on_the_loop.append(True)
        except RuntimeError:
            on_the_loop.append(False)
        return GOOD
    app = FastAPI()
    app.include_router(U.build_router(updates(tmp_path, fetch, check="off"), lambda request: {"roles": ["team"]}, "team"))
    v = TestClient(app).put("/api/v1/settings/updates", json={"check": "daily"}).json()
    assert v["offer"]["set"] == "2026.12.3" and on_the_loop == [False]
