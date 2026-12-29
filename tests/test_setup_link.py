"""A tool names one of its own setup steps (docs/tool-steps.md, "A link to a setup step"): on a page, a button, a Needs you
item and its status. Only the id of a step in the tool's own manifest passes; anything else is dropped, never followed.

Offline: 127.0.0.1 only, a made-up tool.
"""

from __future__ import annotations

from typing import Any

import pytest

from test_contract import Console, Stub, doc_manifest, write_token

BAD = ["elsewhere", "", "/app/settings", "https://example.com/", "../turn-on", "kiln/turn-on", 7, None, ["turn-on"], {"id": "turn-on"}]
CHOICES = [{"key": "later", "label": "Not now", "what": "Asks again tomorrow."}]


@pytest.fixture()
def kiln(tmp_path):
    console = Console(tmp_path / "plugins.d")
    m = doc_manifest("kiln")
    m["setup_steps"] = [{"id": "turn-on", "title": "Turn on the kiln", "description": "Made up.", "endpoint": "/v1/setup/turn-on"}]
    stub = Stub(pid="kiln", manifest=m)
    console.register(stub, write_token(tmp_path / "tokens" / "kiln.token"))
    yield console, stub
    stub.close()


def says(kiln: Any, path: str, doc: Any, ask: str) -> Any:
    console, stub = kiln
    stub.scripted[("GET", path)] = (200, doc, {})
    r = console.ask("GET", ask)
    assert r.status_code == 200
    return r.json()


def test_the_tool_list_names_the_steps_and_nothing_more_of_them(kiln):
    [tool] = kiln[0].ask("GET", "/api/v1/plugins").json()["plugins"]
    assert tool["setup_steps"] == [{"id": "turn-on", "title": "Turn on the kiln"}]


def page(step: Any) -> dict[str, Any]:
    button = {"key": "on", "label": "Turn on", "setup_step": step}
    return {"kind": "list", "title": "Buckets", "setup_step": step, "actions": [dict(button)],
            "rows": [{"key": "a", "title": "A", "action": dict(button)}],
            "board": [{"panels": [{"kind": "stat", "label": "Pots", "value": 0, "button": {"label": "Turn on", "action": dict(button)}}]}]}


def test_a_page_and_its_buttons_name_an_own_step(kiln):
    assert reader_page(kiln, {"tone": "ok"}, page("turn-on")) == page("turn-on")


@pytest.mark.parametrize("bad", BAD)
def test_anything_else_is_dropped_from_the_page_and_every_button(kiln, bad):
    doc = says(kiln, "/v1/pages/buckets", page(bad), "/api/v1/plugins/kiln/pages/buckets")
    assert "setup_step" not in str(doc)
    assert doc["title"] == "Buckets" and doc["rows"][0]["action"] == {"key": "on", "label": "Turn on"}


OFF = {"tone": "idle", "line": "The kiln is off.", "setup_step": "turn-on"}


def reader_page(kiln: Any, status: Any, page: dict[str, Any], code: int = 200) -> dict[str, Any]:
    kiln[1].scripted[("GET", "/v1/status")] = (code, status, {})
    return says(kiln, "/v1/pages/buckets", page, "/api/v1/plugins/kiln/pages/buckets")


@pytest.mark.parametrize("empty", [{"kind": "list", "title": "Pots", "rows": []}, {"kind": "summary", "title": "Pots", "empty": "None yet."},
                                   {"kind": "detail", "title": "Pots", "links": [{"label": "Guide", "url": "https://example.com/"}]}])
def test_an_empty_page_without_the_key_is_marked_from_the_tools_status(kiln, empty):
    assert reader_page(kiln, OFF, empty) == {**empty, "not_set_up": True}


def test_every_page_is_marked_also_one_that_names_the_step_or_holds_something(kiln):
    empty = {"kind": "list", "title": "Pots", "rows": []}
    for sent in ({**empty, "setup_step": "turn-on"}, {**empty, "rows": [{"key": "a", "title": "A"}]}):
        assert reader_page(kiln, OFF, sent) == {**sent, "not_set_up": True}


def test_the_mark_needs_a_grey_status_that_names_an_own_step(kiln):
    empty = {"kind": "list", "title": "Pots", "rows": []}
    for status, code in (({**OFF, "tone": "ok"}, 200), ({**OFF, "setup_step": "elsewhere"}, 200), ({"tone": "idle"}, 200), ([], 200), (OFF, 500)):
        assert reader_page(kiln, status, {**empty, "not_set_up": True, "off_for_now": True}, code) == empty  # never a page's to send


def test_off_for_now_is_marked_from_a_grey_status_that_says_so(kiln):
    empty = {"kind": "list", "title": "Pots", "rows": []}
    assert reader_page(kiln, {"tone": "idle", "off_for_now": True}, empty) == {**empty, "off_for_now": True}
    for status in ({"tone": "ok", "off_for_now": True}, {"tone": "idle", "off_for_now": "yes"}):
        assert reader_page(kiln, status, empty) == empty


def test_off_for_now_is_marked_too_for_a_tool_with_only_a_page_of_its_own(tmp_path):
    console = Console(tmp_path / "plugins.d")
    stub = Stub(pid="kiln", manifest={**doc_manifest("kiln"), "setup_page": True})
    console.register(stub, write_token(tmp_path / "tokens" / "kiln.token"))
    empty = {"kind": "list", "title": "Pots", "rows": []}
    assert reader_page((console, stub), {"tone": "idle", "off_for_now": True}, empty) == {**empty, "off_for_now": True}
    stub.close()


def test_a_tab_refused_while_the_tool_is_off_leads_to_the_way_back(kiln):
    console, stub = kiln
    stub.scripted[("GET", "/v1/pages/buckets")] = (409, {"error": "The kiln is off for now."}, {})
    stub.scripted[("GET", "/v1/status")] = (200, {"tone": "idle", "off_for_now": True}, {})
    r = console.ask("GET", "/api/v1/plugins/kiln/pages/buckets")
    assert r.status_code == 200 and r.json() == {"kind": "summary", "title": "", "off_for_now": True}
    stub.scripted[("GET", "/v1/status")] = (200, {"tone": "ok"}, {})
    assert console.ask("GET", "/api/v1/plugins/kiln/pages/buckets").status_code == 409


def needs(kiln: Any, **item: Any) -> list[dict[str, Any]]:
    return says(kiln, "/v1/needs", {"items": [{"id": "off", "title": "Not turned on yet", **item}]}, "/api/v1/plugins/needs")["items"]


def test_a_needs_you_item_names_an_own_step_beside_its_choices_or_alone(kiln):
    [item] = needs(kiln, setup_step="turn-on", choices=CHOICES)
    assert item["setup_step"] == "turn-on" and item["choices"] == CHOICES
    [alone] = needs(kiln, setup_step="turn-on")
    assert alone["setup_step"] == "turn-on"
    [action] = needs(kiln, action={"key": "on", "label": "Turn on", "setup_step": "turn-on"})
    assert action["action"] == {"key": "on", "label": "Turn on", "setup_step": "turn-on"}
    assert len({item["seen"], alone["seen"], action["seen"]}) == 3


@pytest.mark.parametrize("bad", BAD)
def test_a_needs_you_item_with_another_step_keeps_its_choices_and_with_nothing_else_is_left_out(kiln, bad):
    [item] = needs(kiln, setup_step=bad, choices=CHOICES)
    assert "setup_step" not in item and item["choices"] == CHOICES
    assert needs(kiln, setup_step=bad) == []
    assert needs(kiln, action={"key": "on", "label": "Turn on", "setup_step": bad}) == []


def now(kiln: Any, **status: Any) -> dict[str, Any]:
    [line] = says(kiln, "/v1/status", {"line": "The kiln is off.", **status}, "/api/v1/plugins/now")["lines"]
    return line


def test_only_a_grey_status_with_an_own_step_is_not_set_up(kiln):
    assert now(kiln, tone="idle", setup_step="turn-on")["setup_step"] == "turn-on"
    for tone in ("ok", "attention", "broken", "odd"):
        assert "setup_step" not in now(kiln, tone=tone, setup_step="turn-on")
    for bad in BAD:
        assert "setup_step" not in now(kiln, tone="idle", setup_step=bad)
    assert now(kiln, tone="idle") == {"plugin": "kiln", "label": "Buckets", "tone": "idle", "line": "The kiln is off.", "numbers": []}


def test_the_agents_of_a_tool_that_is_not_set_up_never_look_fine(kiln):
    console, stub = kiln
    key = stub.manifest["agents"][0]["key"]
    sent = {"agents": [{"key": key, "tone": "ok", "line": "No action is needed.", "last_run": None, "next_run": None}]}
    stub.scripted[("GET", "/v1/agents")] = (200, sent, {})
    row = says(kiln, "/v1/status", {"tone": "idle", "line": "The kiln is off.", "setup_step": "turn-on"}, "/api/v1/plugins/agents")["rows"][0]
    assert (row["tone"], row["line"], row["setup_step"]) == ("idle", "Not set up. The kiln is off.", "turn-on")
    row = says(kiln, "/v1/status", {"tone": "ok", "line": "The kiln is on."}, "/api/v1/plugins/agents")["rows"][0]
    assert (row["tone"], row["line"]) == ("ok", "No action is needed.") and "setup_step" not in row


def test_a_line_that_names_the_button_has_the_buttons_own_words(tmp_path):
    """The button of a tool with a page of its own reads Turn on and the tool's name (SetupStepButton)."""
    line, step = "The kiln is not turned on yet. To turn it on, press Turn on the kiln.", {"id": "turn-on", "title": "Turn on the kiln", "description": "Made up.", "endpoint": "/v1/setup/turn-on"}
    for own_page, want in ((True, line.replace("Turn on the kiln", "Turn on Amazon Kiln")), (False, line)):
        console = Console(tmp_path / f"plugins{own_page}.d")
        stub = Stub(pid="kiln", manifest={**doc_manifest("kiln"), "name": "Pots (Amazon Kiln)", "section": {"label": "Amazon Kiln"}, "setup_steps": [step], **({"setup_page": True} if own_page else {})})
        console.register(stub, write_token(tmp_path / "tokens" / f"{own_page}.token"))
        both = (console, stub)
        doc = reader_page(both, OFF, {"kind": "detail", "title": "Pots", "line": line, "facts": [{"label": "Kiln", "value": "Off", "details": line}]})
        assert (doc["line"], doc["facts"][0]["details"]) == (want, want)
        [item] = needs(both, setup_step="turn-on", why=line, details=line)
        assert (item["why"], item["details"]) == (want, want)
        stub.close()
