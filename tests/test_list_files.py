"""Download as CSV: the route for one part of a list's file, which lists get the button, and the sample's files. Offline, made-up data."""

from __future__ import annotations

import csv
import io
from types import SimpleNamespace
from typing import Any

import pytest

from test_sample_mode import signed_in
from tidewater_console import sample_files, sample_own_lists
from tidewater_console.plugins import list_files
from tidewater_console.plugins.client import PluginError

API = "/api/v1/plugins/lamps"


def rows_of(text: str) -> list[list[str]]:
    assert text.startswith(sample_files.UTF8)
    return list(csv.reader(io.StringIO(text[1:])))


def test_a_list_says_where_its_file_is_and_the_file_has_its_rows(tmp_path):
    c = signed_in(tmp_path)
    page = c.get(f"{API}/pages/lamps").json()
    assert page["file"] == sample_files.LAMPS_FILE
    got = c.get(f"{API}/list-file/csv/lamps").json()
    assert got["rows"] == got["total"] == len(page["rows"]) and got["after"] is None
    assert len(rows_of(got["text"])) == 1 + len(page["rows"])


def test_a_long_list_comes_in_parts_and_a_filter_can_be_there_twice(tmp_path):
    c = signed_in(tmp_path)
    page = c.get(f"{API}/pages/switches").json()
    one = c.get(f"{API}/list-file/csv/switches").json()
    two = c.get(f"{API}/list-file/csv/switches", params={"after": one["after"]}).json()
    assert (one["rows"], two["rows"], one["total"], two["after"]) == (5000, 1210, 6210, None)
    assert len(page["rows"]) == 6210 and len({tuple(r) for p in (one, two) for r in rows_of(p["text"])[1:]}) == 6210
    both = c.get(f"{API}/list-file/csv/switches", params=[("room", "Hall"), ("room", "Attic"), ("search", "priya..")]).json()
    assert both["rows"] == 0
    assert c.get(f"{API}/list-file/csv/switches", params=[("room", "Hall"), ("room", "Attic")]).json()["rows"] == 2484


def test_what_goes_wrong_is_said(tmp_path):
    c = signed_in(tmp_path)
    first, again = c.get(f"{API}/list-file/csv/fans"), c.get(f"{API}/list-file/csv/fans")
    assert first.status_code >= 400 and first.json()["error"] and again.status_code == 200
    assert c.get(f"{API}/list-file/csv/lamps", params={"colour": "red"}).status_code == 422
    assert c.get(f"{API}/list-file/csv/nothing").status_code == 404
    odd = c.get(f"{API}/list-file/lamps")   # a page, no file
    assert odd.status_code == 502 and "a file the console cannot read" in odd.json()["error"]


def test_a_part_whichever_way_the_tool_writes_it():
    base = {"kind": "csv", "text": "A\n1\n", "rows": 1}
    assert list_files.part({**base, "after": None, "total": 1, "unread": " ", "read_at": "2026-12-24"}) == {
        "text": "A\n1\n", "rows": 1, "after": None, "total": 1, "read_at": "2026-12-24"}
    other = {"type": "text/csv", "text": "A\n1\n", "rows": 1}
    assert list_files.part({**other, "next": "/v1/pages/csv?after=word%2012"}) == {"text": "A\n1\n", "rows": 1, "after": "word 12", "total": None}
    wrapped = {"contract": "catalog-1", "now": "2026-12-24T14:05:00+00:00", "read_at": None, "data": {**other, "next": None}}
    assert list_files.part(wrapped) == {"text": "A\n1\n", "rows": 1, "after": None, "total": None, "read_at": "2026-12-24T14:05:00+00:00"}
    for doc in (None, [], {}, {"data": {}}, {"data": []}, {**base, "kind": "list"}, {**base, "text": 1}, {**base, "rows": True}, {**base, "rows": -1}, {**base, "after": 3},
                {**base, "after": ""}, {**other, "next": "/v1/pages/csv"}):
        assert list_files.part(doc) is None


class Tool:
    def __init__(self, doc: Any) -> None:
        self.doc, self.asked = doc, 0

    def call(self, reg: Any, method: str, path: str, person: Any, timeout: float) -> Any:
        assert (method, path) == ("GET", "/v1/openapi.json")
        self.asked += 1
        if isinstance(self.doc, Exception):
            raise self.doc
        return self.doc


def plugin(pid: str = "ec2", version: str = "1") -> Any:
    return SimpleNamespace(id=pid, registration={}, manifest={"version": version})


LIST = {"kind": "list", "rows": []}


def test_a_known_list_gets_its_button_only_when_the_tool_has_the_file():
    tool = Tool({"paths": {"/v1/pages/csv/servers": {}}})
    files = list_files.ListFiles(tool)
    assert files.mark(plugin(), "tab/servers", {}, LIST)["file"]["name"] == "ec2-servers"
    assert files.mark(plugin(), "hidden", {}, LIST) == LIST and tool.asked == 1       # kept, and this one it does not have
    assert files.mark(plugin(version="2"), "tab/servers", {}, LIST)["file"] and tool.asked == 2
    own = {**LIST, "file": {"source": "/v1/pages/csv/own", "name": "own"}}
    assert files.mark(plugin(), "tab/servers", {}, own) is own
    summary = {"kind": "summary"}
    assert files.mark(plugin(), "tab/servers", {}, summary) is summary


@pytest.mark.parametrize("doc", [PluginError(404, "no"), None, [], {}, {"paths": []}, {"paths": {"/v1/pages/{key}": {}}}])
def test_an_older_tool_keeps_its_page_as_it_was(doc):
    assert list_files.ListFiles(Tool(doc)).mark(plugin(), "tab/servers", {}, LIST) is LIST


def test_a_tool_that_was_only_busy_is_looked_at_again_soon(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(list_files.time, "monotonic", lambda: now[0])
    tool = Tool(PluginError(502, "it took too long to answer"))
    files = list_files.ListFiles(tool)
    assert files.mark(plugin(), "tab/servers", {}, LIST) is LIST and files.mark(plugin(), "tab/servers", {}, LIST) is LIST
    assert tool.asked == 1   # not at every page while it is busy
    tool.doc = {"paths": {"/v1/pages/csv/servers": {}}}
    now[0] += list_files.AGAIN_SECONDS + 1
    assert files.mark(plugin(), "tab/servers", {}, LIST)["file"]["name"] == "ec2-servers"


def test_a_tool_nobody_knows_is_not_asked():
    tool = Tool({})
    assert list_files.ListFiles(tool).mark(plugin("harbor"), "boats", {}, LIST) is LIST and tool.asked == 0


def test_a_name_that_is_a_formula_is_no_formula_in_the_file():
    state = SimpleNamespace(lamps={"x": {"room": "=1+1", "on": True, "bulb": "b"}})
    assert rows_of(sample_files.answer(state, "lamps", [])[1]["text"])[1][0] == "'=1+1"


def test_the_words_for_a_pick_are_added_to_a_file_that_has_none():
    files = list_files.ListFiles(Tool({"paths": {"/v1/pages/csv/changes": {}, "/v1/pages/csv/risky": {}}}))
    trail = plugin("cloudtrail")
    changes = files.mark(trail, "changes", {}, LIST)["file"]
    assert set(changes["filters"]) == {"person", "kind", "day", "show"} and changes["captions"]["day"]["168"] == "All {rows} of the last 7 days"
    assert set(files.mark(trail, "risky", {}, LIST)["file"]["captions"]["show"]) == {"look", "expected"}
    runs = {**LIST, "file": {"source": "/v1/pages/work/runs/csv", "name": "glue-runs"}}
    assert files.mark(plugin("glue"), "work/runs", {}, runs)["file"]["captions"]["days"]["30"] == "All {rows} of the last 30 days"
    own = {**LIST, "file": {**runs["file"], "captions": {}}}
    assert files.mark(plugin("glue"), "work/runs", {}, own) is own and files.mark(plugin("glue"), "work/runs", {}, LIST) is LIST
    odd = {**LIST, "file": "x"}
    assert files.mark(plugin("glue"), "work/runs", {}, odd) is odd


def test_hidden_costs_get_a_card_of_their_own_once_the_tool_has_the_file():
    files = list_files.ListFiles(Tool({"paths": {"/v1/pages/csv/hidden": {}}}))
    assert files.mark(plugin(), "tab/costs", {}, LIST)["own_lists"] == [
        {"source": "/v1/pages/hidden", "instead_of": {"filter": "show", "value": "Hidden costs"}}]
    assert files.mark(plugin(), "hidden", {}, LIST)["noun"]["many"] == "hidden costs"
    own = {**LIST, "own_lists": []}
    assert files.mark(plugin(), "tab/costs", {}, own) is own
    assert list_files.ListFiles(Tool({})).mark(plugin(), "tab/costs", {}, LIST) is LIST


@pytest.mark.parametrize(("state", "count"), [("", 37), ("/empty", 0), ("/wrong", 30)])
def test_the_samples_list_on_a_card_of_its_own(tmp_path, state, count):
    c = signed_in(tmp_path)
    assert c.get(f"{API}/pages/energy").json()["own_lists"] == [{"source": "/v1/pages/spare"}]
    page, got = c.get(f"{API}/pages/spare{state}").json(), c.get(f"{API}/list-file/csv/spare{state}").json()
    assert len(page["rows"]) == got["rows"] == len(rows_of(got["text"])) - 1 == count
    assert got.get("unread") == (sample_own_lists.WRONG if state == "/wrong" else None)
    if not state:
        assert c.get(f"{API}/list-file/csv/spare", params={"kind": "Shade"}).json()["rows"] == 12


@pytest.mark.parametrize("asked", [{}, {"day": "168"}, {"day": "168", "show": "look"}, {"show": "look"}, {"search": "priya hall"}])
def test_the_samples_file_goes_by_the_days_and_picks_of_its_page(tmp_path, asked):
    c = signed_in(tmp_path)
    page, got = c.get(f"{API}/pages/touched", params=asked).json(), c.get(f"{API}/list-file/csv/touched", params=asked).json()
    assert page["paged"]["total"] == got["rows"] > 0 and bool(page["paged"]["next"]) == (got["rows"] > 10)
    assert got["rows"] == {(): 77, ("day",): 611}.get(tuple(asked), got["rows"])
