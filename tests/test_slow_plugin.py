"""A tool that answers slowly, runs out of time, or sends broken or far too much JSON: the
answer names the tool, says what to try and keeps the technical part under Details; every other tool answers at once
meanwhile; and a change the tool may have made is never followed by "try again".

Over real HTTP on loopback with the health tests' made-up tools; the console waits 2 seconds. Offline, made-up data.
"""

from __future__ import annotations

import threading
import time
from typing import Any

import pytest

from test_health import lab, now  # noqa: F401  (lab is a fixture)
from tidewater_console.plugins.client import MAX_ANSWER

JSON = {"Content-Type": "application/json"}
SLOW, BROKEN, BIG = "it took too long to answer", "it sent an answer the console cannot read", "it answered with too much"
SENT: dict[str, tuple[bytes | None, str, str]] = {   # what the tool sends (None: nothing in time), its words, what to try
    "out of time": (None, SLOW, "Try again in a minute"),
    "half an answer": (b'{"kind": "list", "rows": [', BROKEN, "the tool has a fault"),
    "a web page": (b"<html>Sign in</html>", BROKEN, "the tool has a fault"),
    "a number that is none": (b'{"kind": "list", "n": NaN}', BROKEN, "the tool has a fault"),
    "nested too deep": (b"[" * 200_000, BROKEN, "the tool has a fault"),
    "far too much": (b'{"kind": "list", "x": "' + b"a" * MAX_ANSWER + b'"}', BIG, "Trying again may not help"),
}
ASKS = [("GET", "pages/buckets", "/v1/pages/buckets", None), ("GET", "forms/new-bucket", "/v1/forms/new-bucket", None),
        ("POST", "plan", "/v1/plan", {"action": "x"})]


@pytest.fixture()
def pair(lab, monkeypatch):  # noqa: F811
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "2")
    bad, good = lab["tools"]("bells", "lamps")
    good.scripted[("GET", "/v1/pages/buckets")] = (200, {"kind": "list", "title": "Lamps", "rows": []}, {})
    c = lab["console"]
    assert [p.state for p in c.registry.plugins(force=True)] == ["ok", "ok"]
    return bad, good, c


def goes_wrong(bad: Any, method: str, path: str, how: str) -> None:
    raw = SENT[how][0]
    if raw is None:
        bad.delay[path] = 3
    else:
        bad.scripted[(method, path)] = (200, raw, JSON)


@pytest.mark.parametrize("how", SENT)
def test_the_answer_names_the_tool_and_says_what_to_try(pair, how):
    bad, _, c = pair
    _, words, step = SENT[how]
    for method, ask, path, body in ASKS:
        goes_wrong(bad, method, path, how)
        t = time.monotonic()
        r = c.ask(method, f"/api/v1/plugins/bells/{ask}", **({"json": body} if body else {}))
        assert time.monotonic() - t < 2.8, ask
        doc = r.json()
        assert r.status_code == 502 and doc["error"] == f"S3 buckets: {words}", (ask, doc)
        assert step in doc["next"] and " under " in doc["next"] and "whoever" not in doc["next"]   # what to do, not whom to ask
        assert "JSON" not in doc["error"] + doc["next"]


def test_the_technical_part_is_under_details(pair):
    bad, _, c = pair
    for how, details in (("half an answer", "The answer was not valid JSON."), ("far too much", "The answer was over 2 MB.")):
        goes_wrong(bad, "GET", "/v1/pages/buckets", how)
        assert c.ask("GET", "/api/v1/plugins/bells/pages/buckets").json()["details"] == details


def test_a_page_or_form_of_the_wrong_shape_says_what_to_try_too(pair):
    bad, _, c = pair
    for _, ask, path, _ in ASKS[:2]:
        bad.scripted[("GET", path)] = (200, ["not", "it"], {})
        doc = c.ask("GET", f"/api/v1/plugins/bells/{ask}").json()
        assert doc["error"].startswith("S3 buckets sent a") and "the tool has a fault" in doc["next"]


@pytest.mark.parametrize("how", SENT)
def test_every_other_tool_answers_at_once_meanwhile(pair, how):
    bad, _, c = pair
    for method, _, path, _ in ASKS:
        goes_wrong(bad, method, path, how)
    asked = [threading.Thread(target=c.ask, args=("GET", "/api/v1/plugins/bells/pages/buckets")) for _ in range(8)]
    for a in asked:
        a.start()
    try:
        for ask in ("lamps/pages/buckets", "lamps/pages/buckets"):
            t = time.monotonic()
            r = c.ask("GET", f"/api/v1/plugins/{ask}")
            assert r.json()["title"] == "Lamps" and time.monotonic() - t < 1
        t = time.monotonic()
        assert [p["id"] for p in c.ask("GET", "/api/v1/plugins").json()["plugins"]] == ["bells", "lamps"]
        assert time.monotonic() - t < 1
    finally:
        for a in asked:
            a.join()


def test_the_now_line_of_a_tool_that_sends_broken_json_is_plain(pair):
    bad, _, c = pair
    goes_wrong(bad, "GET", "/v1/status", "half an answer")
    lines = now(c)
    assert lines["bells"]["line"] == "S3 buckets sent an answer the console cannot read." and lines["lamps"]["line"] == "lamps is fine."


# ------------------------------------------------------------ a change the tool may have made

@pytest.mark.parametrize("how", SENT)
def test_a_change_the_tool_had_is_never_followed_by_try_again(pair, how):
    """Before: only running out of time said so; a broken or huge answer to a change read as if nothing had happened."""
    bad, _, c = pair
    for path, ask, body, look in (
            ("/v1/apply", "apply", {"plan": {"a": 1}}, "The change may still go through: look again before you redo it."),
            ("/v1/needs/q/answer", "needs/q/answer", {"own_words": "yes"}, "It may have your answer: look again before you answer again.")):
        goes_wrong(bad, "POST", path, how)
        r = c.ask("POST", f"/api/v1/plugins/bells/{ask}", json=body)
        doc = r.json()
        assert r.status_code == 502 and doc["error"] == f"S3 buckets: {SENT[how][1]}. {look}"
        assert "next" not in doc


@pytest.mark.parametrize("status", [500, 503, 302, 418])
def test_a_change_the_tool_failed_on_with_an_error_of_its_own_says_look_again(pair, status):
    """Before: "something went wrong on its side; try again in a minute", though the tool may have made part of the change.
    A read or a plan changes nothing, so it keeps those words."""
    bad, _, c = pair
    for path, ask, body, look in (
            ("/v1/apply", "apply", {"plan": {"a": 1}}, "The change may still go through: look again before you redo it."),
            ("/v1/needs/q/answer", "needs/q/answer", {"own_words": "yes"}, "It may have your answer: look again before you answer again.")):
        bad.scripted[("POST", path)] = (status, {"message": "Traceback: disk full"}, {})
        r = c.ask("POST", f"/api/v1/plugins/bells/{ask}", json=body)
        doc = r.json()
        assert r.status_code == 502 and doc["error"] == f"S3 buckets: something went wrong on its side. {look}"
        assert doc["details"] == f"HTTP {status}: Traceback: disk full" and "next" not in doc
        assert "try again" not in doc["error"].lower()
    bad.scripted[("POST", "/v1/plan")] = (status, {"message": "Traceback: disk full"}, {})
    doc = c.ask("POST", "/api/v1/plugins/bells/plan", json={"action": "x"}).json()
    assert doc["error"] == "S3 buckets: something went wrong on its side; try again in a minute"


def test_a_tools_refusal_of_a_change_keeps_its_own_words(pair):
    bad, _, c = pair
    bad.scripted[("POST", "/v1/apply")] = (429, {}, {})
    r = c.ask("POST", "/api/v1/plugins/bells/apply", json={"plan": {"a": 1}})
    assert r.status_code == 429 and r.json()["error"] == "S3 buckets: it is busy; try again in a minute"


def test_a_change_that_never_reached_the_tool_says_what_to_try(pair):
    bad, _, c = pair
    bad.close()
    doc = c.ask("POST", "/api/v1/plugins/bells/apply", json={"plan": {"a": 1}}).json()
    assert doc["error"] == "S3 buckets: it did not answer" and "may be restarting" in doc["next"]
