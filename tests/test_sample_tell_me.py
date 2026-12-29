"""Settings > Tell me in the sample console: made-up lists with search and pages, choices kept in memory, and nothing that sends or keeps an address."""

from __future__ import annotations

import ast
import datetime as dt
from pathlib import Path

import pytest

from tidewater_console import sample_tell_me as T

from test_console import become, sample_console

AT = "/api/v1/settings/tell-me"


def signed_in(tmp_path, team=True):
    c = sample_console(tmp_path)
    c.get("/signin/start", params={"next": "/app/"}, follow_redirects=False)
    if not team:
        become(c, "jordan-lee")
    return c


def test_only_the_team_and_only_signed_in(tmp_path):
    (tmp_path / "a").mkdir()
    assert sample_console(tmp_path / "a").get(AT).status_code == 401
    c = signed_in(tmp_path, team=False)
    for path in ("", "/kinds", "/sent"):
        assert c.get(AT + path).status_code == 403
    assert c.put(AT, json={"on": False}).status_code == 403


def test_nothing_in_it_can_send():
    def uses(file: str) -> set[str | None]:
        nodes = list(ast.walk(ast.parse(Path(T.__file__).with_name(file).read_text())))
        return {a.name for n in nodes if isinstance(n, ast.Import) for a in n.names} | {n.module for n in nodes if isinstance(n, ast.ImportFrom)}
    assert uses("sample_tell_me.py") == {"__future__", "datetime", "typing", "fastapi", "fastapi.responses", "guard", "limits", "ledger", "tell_me_parts"}
    assert uses("tell_me_parts.py") == {"__future__", "datetime", "typing", "fastapi", None}      # None: from . import paging
    assert uses("paging.py") == {"__future__", "collections.abc", "dataclasses", "typing"}


@pytest.mark.parametrize("body", [
    {"password": "x"}, {"choices": {"pass": "x"}}, {"choices": {"to": "a@example.com"}}, {"choices": {"slack": "https://example.com/x"}}, {"choices": {"place": "https://example.com"}},
    {"choices": {"kinds": ["nope"]}}, {"choices": {"at": 24}}, {"choices": {"at": True}}, {"choices": {"zone": "me@example.com"}}, {"on": "yes"}, {}, [], None])
def test_an_address_a_password_or_nonsense_is_refused_and_not_kept(tmp_path, body):
    c = signed_in(tmp_path)
    before = c.get(AT).json()
    r = c.put(AT, json=body)
    assert r.status_code == 422 and r.json()["error"]
    assert c.get(AT).json() == before


def test_choices_quiet_hours_off_and_forget(tmp_path):
    c = signed_in(tmp_path)
    doc = c.get(AT).json()
    assert doc["on"] and doc["set"] and doc["not_sent"] == 0 and doc["kinds"] == 18 and [k["id"] for k in doc["picked"]] == ["budget", "backup", "risky"]
    r = c.put(AT, json={"choices": {"quiet_from": 7, "quiet_until": 7}})
    assert r.status_code == 422 and "same time" in r.json()["error"]
    assert c.put(AT, json={"choices": {"place": "slack", "money": True}}).json()["choices"]["place"] == "slack"
    assert c.put(AT, json={"on": False}).json()["on"] is False
    gone = c.put(AT, json={"forget": True}).json()
    assert (gone["set"], gone["on"], gone["choices"]["place"]) == (False, False, "email")


def test_kinds_search_pick_and_stop(tmp_path):
    c = signed_in(tmp_path)
    first = c.get(AT + "/kinds").json()
    assert (len(first["rows"]), first["total"], first["from"], first["to"]) == (8, 18, 1, 8) and first["counts"] == {"all": 18, "on": 3, "off": 15}
    assert [k["id"] for k in c.get(AT + "/kinds", params={"q": " EC2  a disk"}).json()["rows"]] == ["full"]
    assert c.put(AT + "/kinds/full", json={"on": True}).status_code == 200
    assert c.get(AT + "/kinds", params={"show": "on"}).json()["total"] == 4
    c.put(AT + "/kinds/full", json={"on": False})
    assert c.get(AT + "/kinds", params={"show": "on"}).json()["total"] == 3
    assert c.put(AT + "/kinds/nope", json={"on": True}).status_code == 422


def test_thousands_of_messages_in_pages(tmp_path):
    c = signed_in(tmp_path)
    doc = c.get(AT + "/sent").json()
    assert doc["total"] == 2316 and len(doc["rows"]) == 8
    last = c.get(AT + "/sent", params={"page": "999999"}).json()
    assert (last["page"], last["from"], last["to"], len(last["rows"])) == (290, 2313, 2316, 4)
    assert c.get(AT + "/sent", params={"page": "x"}).json()["page"] == 1
    tests = c.get(AT + "/sent", params={"show": "test"}).json()
    assert tests["total"] == tests["counts"]["test"] == 7 and all(m["test"] for m in tests["rows"])
    none = c.get(AT + "/sent", params={"q": "zebra"}).json()
    assert (none["total"], none["rows"], none["from"], none["to"]) == (0, [], 0, 0)
    assert all("failed backup" in p["words"] for m in c.get(AT + "/sent", params={"q": "2 failed backups"}).json()["rows"] for p in m["parts"][:1])


def test_empty_and_wrong(tmp_path):
    c = signed_in(tmp_path)
    doc = c.put(AT + "/shows", json={"shows": "empty"}).json()
    assert (doc["set"], doc["on"], doc["last"]) == (False, False, None) and c.get(AT + "/sent").json()["total"] == 0
    assert c.put(AT, json={"choices": doc["choices"], "on": True}).json()["set"] is True
    doc = c.put(AT + "/shows", json={"shows": "wrong"}).json()
    assert doc["not_sent"] == 2 and c.get(AT + "/sent", params={"show": "bad"}).json()["total"] == 2
    kinds = c.get(AT + "/kinds").json()
    assert kinds["silent_tool"] == "Amazon EC2" and not kinds["silent_on"]
    assert c.put(AT, json={"on": False}).json()["not_sent"] == 0
    assert c.put(AT, json={"on": True}).json()["shows"] == "wrong"  # the switch alone, or other choices, is no new place
    assert c.put(AT, json={"choices": doc["choices"]}).json()["shows"] == "wrong"
    assert c.put(AT, json={"choices": {"place": "slack"}}).json()["shows"] == "normal"
    c.put(AT + "/shows", json={"shows": "wrong"})
    assert c.put(AT, json={"choices": doc["choices"], "on": True}).json()["shows"] == "normal"
    assert c.put(AT, json={"on": True, "mended": True}).status_code == 422
    assert c.put(AT + "/shows", json={"shows": "else"}).status_code == 422


def test_the_newest_message_is_from_yesterday():
    rows = T.sent(dt.date(2026, 12, 25))
    assert rows[0]["when"] == "Thu 24 Dec, 20:10" and rows[7]["when"] == "Wed 23 Dec, 20:10"


def test_a_real_console_has_no_such_address(tmp_path, monkeypatch):
    app = Path(T.__file__).with_name("app.py").read_text()
    assert app.count("sample_tell_me.build_router") == 1
    assert "    if settings.sample:   # Settings > Tell me" in app
