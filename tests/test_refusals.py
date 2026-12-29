"""A tool's own sentence when AWS refuses, and a refusal in a 200 answer.

The stand-in tool answers as a real one does when its role is missing a right: a 502 with one plain sentence. Everything is made
up and offline."""

from __future__ import annotations

import pytest

from test_health import lab  # noqa: F401  (the made-up tools and a console)
from tidewater_console.plugins.setup_steps import clean_answer
from tidewater_console.plugins.text import own_sentence

AWS = ("AWS refused this: the tool's role is missing the permission guardduty:ListMalwareProtectionPlans; nothing denies it. "
       "Run the tool's setup again, or ask whoever manages the AWS account.")
GENERAL = "something went wrong on its side; try again in a minute"
LOOK = "The change may still go through: look again before you redo it."
RAW = [
    "Traceback (most recent call last): KeyError: 'valve'", "KeyError: 'valve' is not there", "botocore.exceptions.ClientError: no",
    "An error occurred (AccessDenied) when calling the ListBuckets operation: no", "upstream connect error or disconnect/reset before headers",
    "<html><body><h1>502 Bad Gateway</h1></body></html>", "502 Bad Gateway", "Internal Server Error", "HTTP 503: Service Unavailable", "boom",
    '{"error": "no such thing"}', "[Errno 111] Connection refused", "First line\nsecond line", "", "   ", None, 7, ["a b"], {"a": "b c"},
]


@pytest.fixture
def one(lab):  # noqa: F811
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    assert [p.state for p in c.registry.plugins(force=True)] == ["ok"]
    return t, c


@pytest.mark.parametrize("status", [500, 502, 503, 504, 418])
def test_the_tools_sentence_is_what_the_person_reads(one, status):
    t, c = one
    t.scripted[("POST", "/v1/plan")] = t.scripted[("GET", "/v1/pages/x")] = (status, {"message": AWS}, {})
    for r in (c.ask("POST", "/api/v1/plugins/lamps/plan", json={"action": "x"}), c.ask("GET", "/api/v1/plugins/lamps/pages/x")):
        assert r.status_code == 502 and r.json() == {"error": f"S3 buckets: {AWS}", "details": f"HTTP {status}", "about": "tool"}


def test_a_change_keeps_look_again_after_the_tools_sentence(one):
    t, c = one
    for said, shown in ((AWS, AWS), ("The disk is full", "The disk is full.")):
        t.scripted[("POST", "/v1/apply")] = (502, {"message": said}, {})
        r = c.ask("POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1}})
        assert r.status_code == 502 and r.json()["error"] == f"S3 buckets: {shown} {LOOK}"


@pytest.mark.parametrize("raw", RAW, ids=str)
def test_nothing_readable_keeps_the_general_line(one, raw):
    t, c = one
    t.scripted[("POST", "/v1/plan")] = (502, {"message": raw}, {})
    doc = c.ask("POST", "/api/v1/plugins/lamps/plan", json={"action": "x"}).json()
    assert doc["error"] == f"S3 buckets: {GENERAL}" and doc["details"].startswith("HTTP 502")


def test_the_sentence_is_letters_only_and_carries_no_secret(one):
    t, c = one
    key = "AKIA" + "ABCDEFGHIJKLMNOP"
    t.scripted[("POST", "/v1/plan")] = (502, {"message": f"AWS refused <b>this</b> key {key} just now."}, {})
    assert c.ask("POST", "/api/v1/plugins/lamps/plan", json={}).json()["error"] == "S3 buckets: AWS refused <b>this</b> key [hidden] just now."
    long = own_sentence("word " * 300, 500)
    assert long is not None and len(long) <= 500 and long.endswith("…")
    assert own_sentence("Turned " + chr(0x202E) + "round words", 500) is None


def test_a_tools_words_that_match_the_consoles_own_are_still_a_failure_of_its_own(one):
    t, c = one
    t.scripted[("POST", "/v1/apply")] = (500, {"message": "it did not answer"}, {})
    doc = c.ask("POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1}}).json()
    assert doc == {"error": f"S3 buckets: it did not answer. {LOOK}", "details": "HTTP 500", "about": "tool"}


def test_an_answer_refused_in_a_200_is_a_refusal(one):
    t, c = one
    for body, words in (({"status": "refused", "message": "The tank is locked."}, "The tank is locked."), ({"status": "refused"}, "it does not allow this")):
        t.scripted[("POST", "/v1/needs/q/answer")] = (200, body, {})
        r = c.ask("POST", "/api/v1/plugins/lamps/needs/q/answer", json={"choice": "yes"})
        assert r.status_code == 422 and r.json() == {"error": f"S3 buckets: {words}"}


def test_a_setup_step_done_beside_an_error_is_not_done():
    bad = clean_answer({"status": "done", "made": ["A role"], "view": {"error": "AWS said no to the log bucket."}}, [])
    assert bad is not None and bad["status"] == "partly-done" and bad["made"] == ["A role"]
    good = clean_answer({"status": "done", "view": {"lead": "All made."}}, [])
    assert good is not None and good["status"] == "done"
