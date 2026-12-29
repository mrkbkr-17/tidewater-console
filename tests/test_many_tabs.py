"""Two browser tabs, or two people, changing the same thing at once: the second is told
plainly and nothing is saved over unseen. Settings (Tags, Naming, Updates, a tool's own with and without a `base`) and
plans. Offline: made-up tools in process."""

from __future__ import annotations

import json
import threading
import time
from urllib.parse import urlsplit

import pytest

from test_console import sample_console
from test_cov_plugins import ask, tool  # noqa: F401  (the scripted Lamps tool and its client)
from test_misbehave import until

from tidewater_console.plugins.api import NOT_PLUGGED_IN
from tidewater_console.plugins.client import PluginError
from tidewater_console.plugins.settings import OWN_BASE
from tidewater_console.tag_rules import SEED

PATH = "/api/v1/plugins/lamps/settings"


class Plain:
    """A tool that keeps settings and sends no `base`: it takes every save as it comes."""

    def __init__(self, scripted, own_base=None):
        self.scripted = scripted
        self.values = {"brightness": 80, "night_mode": False, "colour": "warm"}
        self.base = own_base
        self.waiting = {}
        self.line = "All well."
        self.puts = []
        self.wait = 0.0

    def doc(self):
        return {"values": dict(self.values), "waiting": dict(self.waiting),
                "status": [{"label": "House", "tone": "ok", "line": self.line}], **({"base": self.base} if self.base else {})}

    def __call__(self, method, url, headers, body, timeout):
        if urlsplit(url).path != "/v1/settings":
            return self.scripted(method, url, headers, body, timeout)
        if method == "PUT":
            time.sleep(self.wait)
            sent = json.loads(body)
            self.puts.append(sent)
            self.values.update(sent["values"])
        return 200, json.dumps(self.doc()).encode()


@pytest.fixture()
def plain(tool):  # noqa: F811
    p = Plain(tool["t"])
    tool["registry"].plugins()
    use(tool, p)
    return tool, p


def use(w, transport):
    w["registry"].fetch_manifest.__self__.transport = transport


def save(w, values, base, section="house"):
    return ask(w, "PUT", PATH, json={"section": section, "values": values, **({"base": base} if base else {})})


def test_a_tool_without_a_base_is_not_saved_over_unseen(plain):
    w, p = plain
    first = second = ask(w, "GET", PATH).json()["base"]
    assert first.startswith(OWN_BASE)
    r = save(w, {"brightness": 40}, first)
    assert r.status_code == 200 and r.json()["saved"] is True
    stale = save(w, {"brightness": 60}, second)
    assert stale.status_code == 409 and "someone saved these settings after you opened them, so nothing was saved" in stale.json()["error"]
    assert p.values["brightness"] == 40
    # With what is there now it goes through, and the answer to a save is good for the next one.
    now = ask(w, "GET", PATH).json()
    assert now["values"]["brightness"] == 40 and now["base"] == r.json()["base"]
    again = save(w, {"brightness": 60}, now["base"])
    assert again.status_code == 200 and save(w, {"colour": "cool"}, again.json()["base"], "bulbs").status_code == 200
    assert p.values["brightness"] == 60 and p.values["colour"] == "cool"
    assert all("base" not in put for put in p.puts)   # the console's own mark never reaches the tool


def test_a_save_the_tool_failed_on_is_not_followed_by_try_again_but_a_failed_look_before_it_is(plain):
    """A failure of the tool's own on the save itself: it had the save and may have kept part of it, and the page goes on to say
    it is not known whether this was saved, so "try again in a minute" is left off.
    When the look before the save fails, nothing was sent, and trying again is the right advice."""
    w, p = plain
    base = ask(w, "GET", PATH).json()["base"]

    def fails_on(which):
        def transport(method, url, headers, body, timeout):
            if urlsplit(url).path == "/v1/settings" and method == which:
                return 500, json.dumps({"message": "Traceback: disk full"}).encode()
            return p(method, url, headers, body, timeout)
        return transport

    use(w, fails_on("PUT"))
    r = save(w, {"brightness": 40}, base)
    doc = r.json()
    assert r.status_code == 502 and doc["error"].endswith(": something went wrong on its side"), doc
    assert doc["details"] == "HTTP 500: Traceback: disk full" and "next" not in doc and "saved" not in doc
    use(w, fails_on("GET"))
    r = save(w, {"brightness": 40}, base)
    assert r.status_code == 502 and r.json()["error"].endswith(": something went wrong on its side; try again in a minute")
    assert p.puts == []


def test_a_status_line_that_moves_is_no_change_but_a_wait_for_a_yes_is(plain):
    w, p = plain
    base = ask(w, "GET", PATH).json()["base"]
    p.line = "One lamp off."
    assert save(w, {"brightness": 70}, base).status_code == 200
    base = ask(w, "GET", PATH).json()["base"]
    p.waiting = {"backup_region": "Waiting for your yes in Needs you."}
    assert save(w, {"brightness": 75}, base).status_code == 409


def test_two_saves_at_the_same_moment_only_one_is_made(plain):
    w, p = plain
    p.wait = 0.1
    base = ask(w, "GET", PATH).json()["base"]
    got = []
    both = [threading.Thread(target=lambda n=n: got.append(save(w, {"brightness": n}, base).status_code)) for n in (10, 20)]
    for t in both:
        t.start()
    for t in both:
        t.join()
    assert sorted(got) == [200, 409] and len(p.puts) == 1


def test_a_tool_that_cannot_be_read_before_the_save_is_not_saved_to(plain):
    w, p = plain
    base = ask(w, "GET", PATH).json()["base"]
    broken = [PluginError(504, "it took too long to answer"), (200, b"[]")]

    def transport(method, url, headers, body, timeout):
        assert method == "GET"
        got = broken.pop(0)
        if isinstance(got, Exception):
            raise got
        return got

    use(w, transport)
    assert save(w, {"brightness": 40}, base).status_code == 504
    r = save(w, {"brightness": 40}, base)
    assert r.status_code == 502 and "nothing was saved" in r.json()["error"]
    use(w, p)
    assert p.puts == [] and save(w, {"brightness": 40}, base).status_code == 200


def test_a_tools_own_base_is_its_to_judge(tool):  # noqa: F811
    tool["registry"].plugins()
    p = Plain(tool["t"], own_base="rev-7")
    use(tool, p)
    assert ask(tool, "GET", PATH).json()["base"] == "rev-7"
    assert save(tool, {"brightness": 40}, "rev-6").status_code == 200   # passed on as it is: this tool did not mind
    assert p.puts == [{"section": "house", "values": {"brightness": 40}, "base": "rev-6"}]
    # A tool whose own base happens to look like the console's still gets it.
    p.base = OWN_BASE + "mine"
    assert save(tool, {"brightness": 50}, p.base).status_code == 200 and p.puts[-1]["base"] == p.base


def test_a_tool_that_does_not_answer_has_no_base(tool):  # noqa: F811
    tool["registry"].plugins()
    tool["t"].answers[("GET", "/v1/settings")] = PluginError(502, "it did not answer")
    doc = ask(tool, "GET", PATH).json()
    assert doc["answering"] is False and doc["base"] is None


# ------------------------------------------------------------ two sessions on one console


def answered(c):
    """Waits for the tools' first check. The console waits a second for it and then calls the tool "starting" (a loaded machine
    is enough); only that is waited for: a tool that is down or refused fails here at once."""
    look = c.app.state.plugins.plugins
    until(lambda: "starting" not in [p.state for p in look()])
    assert {p.state for p in look()} == {"ok"}, look()


@pytest.fixture()
def starting(tmp_path):
    from fastapi.testclient import TestClient
    one = sample_console(tmp_path)
    other = TestClient(one.app, base_url=str(one.base_url))
    for c in (one, other):
        c.get("/signin/start")
    assert one.cookies != other.cookies
    return one, other


@pytest.fixture()
def two(starting):
    answered(starting[0])
    return starting


@pytest.mark.parametrize("what, mine, theirs", [
    ("tags", {"rules": [*SEED, {"key": "Budget"}]}, {"rules": [*SEED, {"key": "Team"}]}),   # SEED: the three that can't be taken off
    ("naming", {"patterns": {"s3": "{scope}-{code}"}}, {"patterns": {"s3": "{scope}-{environment}-{code}"}}),
])
def test_tags_and_naming_the_second_session_is_refused(two, what, mine, theirs):
    one, other = two
    path = f"/api/v1/settings/{what}"
    base, late = one.get(path).json()["base"], other.get(path).json()["base"]
    assert one.put(path, json={**mine, "base": base}).status_code == 200
    r = other.put(path, json={**theirs, "base": late})
    assert r.status_code == 409 and "Someone saved" in r.json()["error"] and "nothing was saved" in r.json()["error"]
    now = other.get(path).json()
    assert now == one.get(path).json()
    assert other.put(path, json={**theirs, "base": now["base"]}).status_code == 200


def test_updates_different_choices_from_two_sessions_are_both_kept(two):
    one, other = two
    assert other.get("/api/v1/updates").json()["channel"] == "stable"
    one.put("/api/v1/settings/updates", json={"channel": "edge"})
    v = other.put("/api/v1/settings/updates", json={"check": "off"}).json()
    assert v["channel"] == "edge" and v["check"] == "off"


def plan(c, **body):
    r = c.post("/api/v1/plugins/lamps/plan", json=body)
    assert r.status_code == 200, r.text
    return r.json()


def carry_out(c, made, **more):
    return c.post("/api/v1/plugins/lamps/apply", json={"plan": made["plan"], **more})


def test_two_sessions_with_the_same_switch_open(two):
    one, other = two
    mine, theirs = (plan(c, action="switch", lamp="hall", on=True) for c in two)
    assert carry_out(one, mine).status_code == 200
    r = carry_out(other, theirs)
    assert r.status_code == 409 and "someone switched it after this plan was made. Nothing changed." in r.json()["error"]
    assert plan(other, action="switch", lamp="hall", on=True) == {"status": "nothing to do"}


def test_a_plan_asked_while_the_tool_is_still_starting_is_told_so_and_goes_through_after(starting):
    """The console has just started and the tool takes 1.5 s to answer its check. A person can meet this too:
    the answer says that the tool may still be starting, and the same plan asked again goes through."""
    one, other = starting
    registry = one.app.state.plugins
    fetch = registry.fetch_manifest

    def slow(reg):
        time.sleep(1.5)
        return fetch(reg)

    registry.fetch_manifest = slow
    ask_for = {"action": "create", "fields": {"room": "attic"}}
    r = one.post("/api/v1/plugins/lamps/plan", json=ask_for)
    assert r.status_code == 404 and r.json() == {"error": NOT_PLUGGED_IN}
    assert other.get("/api/v1/plugins").json()["waiting"] == 5  # the sample's other four too
    answered(one)
    assert carry_out(one, plan(other, **ask_for)).status_code == 200


def test_two_sessions_making_or_removing_the_same_lamp(two):
    one, other = two
    made = [plan(c, action="create", fields={"room": "attic"}) for c in two]
    assert carry_out(one, made[0]).status_code == 200
    assert carry_out(other, made[1]).status_code == 409
    gone = [plan(c, action="remove", lamp="attic") for c in two]
    switch = plan(other, action="switch", lamp="attic", on=False)
    assert carry_out(one, gone[0], confirm="attic").status_code == 200
    for r in (carry_out(other, gone[1], confirm="attic"), carry_out(other, switch)):
        assert r.status_code == 409 and "someone removed it" in r.json()["error"]
