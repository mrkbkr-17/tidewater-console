"""Plug-in pages on the console's side, with a made-up tool: a page of each
kind the console draws is passed on as the tool sent it (empty, odd parts and long values included: the browser checks
each part where it is drawn), and an answer that is not a page at all is said in words instead. Offline: a scripted
transport answers for the tool."""

from __future__ import annotations

import pytest

from test_cov_plugins import ask, tool  # noqa: F401  (the scripted Lamps tool and its client)
from tidewater_console.plugins.api import FAULT_NEXT

NOT_A_PAGE = {"error": "Lamps (sample) sent a page the console cannot read.", "next": FAULT_NEXT}
LONG = "x" * 200_000


@pytest.mark.parametrize("doc", [
    {"kind": "summary", "title": "Overview"},
    {"kind": "list", "title": "Lamps", "rows": []},
    {"kind": "detail", "title": "Attic", "facts": []},
    {"kind": "form", "title": "New lamp", "fields": []},
    {"kind": "chat", "title": "Chat", "lines": [], "cards": []},
    {"contract": "v1", "kind": "summary", "title": "Odd parts", "cards": {"a": 1}, "rows": "x", "board": [None]},
    {"contract": "v1", "kind": "list", "title": LONG, "rows": [{"key": LONG, "title": LONG, "status": "", "tone": "ok"}]},
    {"kind": "list", "title": "Newer", "gallery": {"x": 1}},
])
def test_a_page_of_a_kind_the_console_draws_is_passed_on_as_sent(tool, doc):  # noqa: F811
    tool["t"].answers[("GET", "/v1/pages/lamps")] = (200, doc)
    r = ask(tool, "GET", "/api/v1/plugins/lamps/pages/lamps")
    assert r.status_code == 200 and r.json() == doc


@pytest.mark.parametrize("odd", [
    None, [], ["lamps"], "a page", 7, True, {}, {"title": "No kind"}, {"kind": None}, {"kind": 5}, {"kind": ["list"]},
    {"kind": "LIST"}, {"kind": " list"},
])
def test_an_answer_that_is_not_a_page_is_said_in_words(tool, odd):  # noqa: F811
    tool["t"].answers[("GET", "/v1/pages/lamps")] = (200, odd)
    r = ask(tool, "GET", "/api/v1/plugins/lamps/pages/lamps")
    assert r.status_code == 502 and r.json() == NOT_A_PAGE


def test_the_words_never_carry_what_the_tool_sent(tool):  # noqa: F811
    tool["t"].answers[("GET", "/v1/pages/lamps")] = (200, {"title": "secret-ish words", "kind": "poster"})
    r = ask(tool, "GET", "/api/v1/plugins/lamps/pages/lamps")
    assert r.status_code == 501 and "secret-ish" not in r.text and "poster" not in r.text


def test_row_cards_and_agent_pages_are_checked_the_same_way(tool):  # noqa: F811
    tool["t"].answers[("GET", "/v1/pages/lamps/attic")] = (200, {"kind": "detail", "title": "Attic"})
    assert ask(tool, "GET", "/api/v1/plugins/lamps/pages/lamps/attic").json() == {"kind": "detail", "title": "Attic"}
    tool["t"].answers[("GET", "/v1/pages/lamps/attic")] = (200, ["Attic"])
    r = ask(tool, "GET", "/api/v1/plugins/lamps/pages/lamps/attic")
    assert r.status_code == 502 and r.json() == NOT_A_PAGE
    tool["t"].answers[("GET", "/v1/pages/agents/lamp-check")] = (200, "fine")
    assert ask(tool, "GET", "/api/v1/plugins/lamps/pages/agents/lamp-check").json() == NOT_A_PAGE


def test_a_tool_that_fails_is_still_said_as_its_failure_not_as_an_odd_page(tool):  # noqa: F811
    tool["t"].answers[("GET", "/v1/pages/lamps")] = (500, {"message": "boom"})
    r = ask(tool, "GET", "/api/v1/plugins/lamps/pages/lamps")
    assert r.status_code == 502 and r.json() != NOT_A_PAGE
