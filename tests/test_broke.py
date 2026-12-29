"""What broke in a tool in 7 days, for the Weekly summary: what of the tool's answer is passed on. Offline, made-up data."""

from __future__ import annotations

import json

import pytest

from test_sample_mode import signed_in
from test_tell_me import Looks
from tidewater_console.plugins import broke, list_files, registry
from tidewater_console.plugins.api import need_item
from tidewater_console.plugins.client import PluginError

ITEM = {"id": "throttles:eu-west-1:m:2026-12-21", "kind": "throttles", "thing": "Dune Compact", "model": "m", "region": "eu-west-1", "what": "Many calls were refused",
        "why": "AWS refused 294 calls.", "start": "2026-12-21", "start_or_before": False, "end": "2026-12-23", "page": "/v1/pages/limits"}
DOC = {"contract": "v1", "kind": "broke", "days": 7, "by": "day", "read_at": "2026-12-25T10:00:00+00:00", "unread": None, "items": [ITEM]}


def test_only_what_the_contract_names_is_passed_on():
    got = broke.week(DOC)
    assert got == {"cut": False, "unread": "", "read_at": "2026-12-25T10:00:00+00:00", "items": [
        {"id": ITEM["id"], "thing": "Dune Compact", "what": ITEM["what"], "why": ITEM["why"], "region": "eu-west-1", "start": "2026-12-21", "before": False,
         "end": "2026-12-23", "over": True, "end_before": False, "page": "/v1/pages/limits"}]}
    still = broke.week({**DOC, "items": [{**ITEM, "end": None, "start_or_before": True, "page": "https://example.com"}]})["items"][0]
    assert (still["over"], still["before"], "page" in still) == (False, True, False)


def test_a_tool_with_times_says_from_when_on_it_knows_it_all():
    """Redshift's form. Bedrock's first day is no such time: it reads whole days, and its week would look cut."""
    times = {**DOC, "by": "time", "first": "2026-12-20T18:00:00Z", "items": [{**ITEM, "start": "2026-12-21T00:00:00Z", "end": "2026-12-21T03:00:00Z", "end_or_before": True}]}
    got = broke.week(times)
    assert got["first"] == "2026-12-20T18:00:00Z" and got["items"][0]["start"] == "2026-12-21T00:00:00Z" and got["items"][0]["end_before"] is True
    assert [broke.week({**times, "first": v})["first"] for v in (None, "soon")] == [None, None]
    assert "first" not in broke.week({**DOC, "first": "2026-12-19"})


def test_s3s_answer_a_sign_in_has_no_region_and_2000_items_are_read():
    sign_in = {"id": "sign-in:aws:2026-12-25T14:00:00Z", "kind": "sign-in", "thing": "AWS sign-in", "region": None, "what": "Tidewater could not sign in to AWS", "why": "AWS refused the sign-in.",
               "start": "2026-12-25T14:00:00Z", "start_or_before": True, "end": None, "end_or_before": False, "page": "/v1/pages/overview"}
    s3 = {**DOC, "by": "time", "days": 7, "looks_for": ["sign-in", "key", "copies"], "first": "2026-11-25T17:00:00Z", "items": [sign_in] * 2000}
    got = broke.week(s3)
    assert (len(got["items"]), got["cut"], got["first"]) == (2000, False, "2026-11-25T17:00:00Z")
    assert (got["items"][0]["region"], got["items"][0]["before"], got["items"][0]["over"]) == ("", True, False)
    assert broke.week({**s3, "items": [sign_in] * 2001})["cut"] is True


def test_what_cannot_be_read_is_said_not_dropped_in_silence():
    got = broke.week({**DOC, "unread": "eu-west-1 could not be read.", "items": [ITEM, 7, {**ITEM, "start": "Monday"}, {**ITEM, "thing": ""}]})
    assert len(got["items"]) == 1 and got["cut"] and got["unread"] == "eu-west-1 could not be read."
    for odd in (None, [], {}, {**DOC, "kind": "list"}, {**DOC, "items": None}):
        assert broke.week(odd) is None


@pytest.mark.parametrize("v, same", [("2026-12-21", True), ("2026-12-21T10:00:00Z", True), ("2026-12-21T10:00:00.123456+01:00", True), ("2026-13-41", False), ("2026-12-21T10:00:00", False),
                                     ("2026-12-21\n", False), (None, False), (20261221, False)])
def test_a_day_or_a_time_with_its_zone(v, same):
    assert broke.moment(v) == (v if same else None)


def test_a_need_says_since_when_and_stays_the_same_question():
    class P:
        id, name, manifest = "ec2", "EC2", {}
    item = {"id": "a", "title": "A server is stopped", "choices": [{"key": "ok", "label": "Fine"}]}
    plain, day, odd = (need_item({**item, **more}, P(), lambda page: True) for more in ({}, {"since": "2026-12-12", "since_or_before": True}, {"since": "long ago", "since_or_before": True}))
    assert (day["since"], day["since_or_before"], day["seen"]) == ("2026-12-12", True, plain["seen"])
    assert odd == plain and "since" not in plain


def test_a_file_says_from_when_on_it_notes():
    part = {"kind": "csv", "text": "A\n", "rows": 0, "after": None}
    assert list_files.part({**part, "since": "2026-12-20T08:00:00Z"})["since"] == "2026-12-20T08:00:00Z"
    assert "since" not in list_files.part({**part, "since": None})


def test_the_route(tmp_path, monkeypatch):
    w = Looks(tmp_path, monkeypatch)
    answers = {"harbor": (200, DOC), "garden": (200, {"kind": "broke"})}
    plain = w.app.state.tell_me.caller.transport

    def answer(method, url, headers, body, timeout):
        for pid, (status, doc) in answers.items():
            if url.split("?")[0].endswith("/v1/pages/broke") and pid in url:
                if status == 404:
                    raise PluginError(404, "it has no such page")
                return status, json.dumps(doc).encode()
        return plain(method, url, headers, body, timeout)
    w.app.state.tell_me.caller.transport = answer
    assert w.admin.get("/api/v1/plugins/harbor/broke").json()["items"][0]["thing"] == "Dune Compact"
    assert w.admin.get("/api/v1/plugins/garden/broke").status_code == 502
    answers["garden"] = (404, None)
    assert w.admin.get("/api/v1/plugins/garden/broke").status_code == 404


def test_the_sample_tool_has_none_and_nobody_reads_it_unsigned(tmp_path):
    c = signed_in(tmp_path)
    assert c.get("/api/v1/plugins/lamps/broke").status_code == 404
    c.cookies.clear()
    assert c.get("/api/v1/plugins/lamps/broke").status_code == 401


def test_the_manifest_says_whether_the_idle_check_is_on():
    says = {"asks_aws": True, "every_minutes": 60, "kinds": []}
    assert [registry.needs_you({**says, **more}).get("idle_check") for more in ({}, {"idle_check": False}, {"idle_check": True}, {"idle_check": "no"})] == [None, False, True, None]
