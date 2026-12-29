"""The console left running for days: what it remembers has an upper limit, and a short
run of mixed requests against a real sample console leaves threads, open files, temporary files and the log flat.

Memory is judged only by the long check, in the pre-release run (scripts/check.sh sets TIDEWATER_CONSOLE_LONG_RUN=1):
the console's memory climbs while the allocators settle, so a short run is all warm-up and its memory says nothing. The
long check sends 60,000 requests and measures from 25,000 on. What decides is what the console keeps, counted in the
console itself (KEPT_BLOCKS and KEPT_C_KB in scripts/long-run.py): that is level from 20,000 requests on. The process's
whole memory still climbs, most of it in the first 200,000 requests, without anything being kept, so its limit (RSS_KB) is wide and only
catches memory torn into pieces. Before the fix of 2026-12-23 that happened: every call to a tool read the kernel's whole connection table into a list, and it climbed in steps to
250 MB. The hundred thousand requests are scripts/long-run.py, run by hand. Offline: sample mode on this machine only,
made-up people and tools."""

from __future__ import annotations

import importlib.util
import os
import sys
from pathlib import Path

import pytest

from tidewater_console import sample, session

ROOT = Path(__file__).resolve().parents[1]
KEY = b"k" * 40
T0 = 1_800_000_000.0  # a made-up moment


def long_run():
    spec = importlib.util.spec_from_file_location("long_run", ROOT / "scripts" / "long-run.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules["long_run"] = module
    spec.loader.exec_module(module)
    return module


# ------------------------------------------------------------------ what is remembered has a limit


def test_sign_ins_remembered_have_a_limit_and_the_oldest_goes_first():
    s = session.Sessions(KEY, lambda: T0)
    first = s.issue("sam-rivera", "Sam Rivera", ["tidewater_admin"], 3600)
    second = s.issue("jordan-lee", "Jordan Lee", [], 3600)
    for _ in range(session.MAX_ACTIVE - 1):
        last = s.issue("sam-rivera", "Sam Rivera", ["tidewater_admin"], 3600)
    assert len(s.active) == session.MAX_ACTIVE          # it grew by one with every sign-in, for an hour each
    assert s.check(first) is None                       # the oldest is forgotten, as if signed out
    assert s.check(second)["id"] == "jordan-lee" and s.check(last)["id"] == "sam-rivera"
    for _ in range(50):
        s.issue("priya-shah", "Priya Shah", [], 3600)
    assert len(s.active) == session.MAX_ACTIVE and s.check(second) is None


def test_the_made_up_chat_keeps_its_last_lines_only():
    lamps = sample.Lamps()
    for n in range(sample.CHAT_KEPT):
        status, doc = lamps.chat_send({"message": f"Is the hall lamp on? {n}"})
        assert status == 200
    assert len(lamps.chat_lines) == sample.CHAT_KEPT    # two lines a message: it had 400 here, and more with every one
    assert lamps.chat_lines[-2]["text"] == f"Is the hall lamp on? {sample.CHAT_KEPT - 1}"
    assert len(lamps.chat_page()["lines"]) == 50


# ------------------------------------------------------------------ a real console under mixed requests


def test_the_judge_names_what_grew():
    lr = long_run()
    row = {"requests": 1000, "rss_kb": 70_000, "threads": 14, "files": 7, "temp": 3, "log_bytes": 100_000}
    flat = [dict(row, requests=1000 * n, log_bytes=100_000 * n) for n in range(1, 11)]
    assert lr.faults(flat, {200: 10_000}, "") == []
    grown = [dict(r, rss_kb=70_000 + 2_000 * n, files=7 + n, threads=14 + 10 * n, temp=3 + n, log_bytes=r["log_bytes"] * 3)
             for n, r in enumerate(flat)]
    said = " / ".join(lr.faults(grown, {200: 9_990, 500: 10}, "Traceback (most recent call last)"))
    for word in ("memory grew", "threads grew", "open files grew", "temporary files grew", "the log grew by 300 bytes a request",
                 "stack trace", "10 requests were answered 500"):
        assert word in said, word


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="reads /proc")
def test_a_short_run_of_mixed_requests_leaves_nothing_behind(tmp_path):
    lr = long_run()
    got = lr.run(2500, people=4, samples=5, quiet=True, work=tmp_path / "run", memory=False)
    assert got["faults"] == [], got["rows"]
    seen = got["by_status"]
    assert seen.get(200, 0) > 1500 and not seen.get(500) and not seen.get(0)
    # Every kind of answer the mix is meant to draw came: sign-ins, refusals of each kind, changes that someone else made first.
    assert {303, 401, 403, 404, 409, 413, 414, 415, 422} <= set(seen), sorted(seen)
    last = got["rows"][-1]
    assert last["files"] == got["rows"][0]["files"] and last["temp"] == got["rows"][0]["temp"]


@pytest.mark.skipif(not sys.platform.startswith("linux"), reason="reads /proc")
@pytest.mark.skipif(os.environ.get("TIDEWATER_CONSOLE_LONG_RUN") != "1", reason="the pre-release run only (minutes)")
def test_memory_is_flat_after_the_warm_up(tmp_path):
    lr = long_run()
    got = lr.run(60_000, people=4, samples=30, quiet=True, work=tmp_path / "run", warm_up=25_000)
    assert got["faults"] == [], got["rows"]


def test_the_judge_calls_what_the_console_keeps_a_leak_and_settling_none():
    lr = long_run()
    row = {"rss_kb": 130_000, "blocks": 421_200, "c_kb": 18_000, "threads": 14, "files": 7, "temp": 5, "log_bytes": 0}
    warm = dict(row, requests=25_000)
    settled = dict(row, requests=60_000, rss_kb=137_000, blocks=421_300, c_kb=20_300)  # as measured on 2026-12-28
    assert lr.faults([warm, settled], {200: 60_000}, "", warm_up=25_000) == []
    # One small thing kept for every twenty requests: far too little to see in the whole memory.
    for key, more in (("blocks", 1_750), ("c_kb", 5_000)):
        leak = dict(settled, **{key: row[key] + more})
        said = lr.faults([warm, leak], {200: 60_000}, "", warm_up=25_000)
        assert len(said) == 1 and f"keeps {more} more" in said[0] and "a leak" in said[0]
        assert lr.faults([warm, leak], {200: 60_000}, "", warm_up=25_000, memory=False) == []


def test_the_judge_leaves_memory_out_when_asked_and_measures_after_the_warm_up():
    lr = long_run()
    rows = [{"requests": n, "rss_kb": kb, "threads": 10, "files": 5, "temp": 0, "log_bytes": n * 100}
            for n, kb in ((1000, 80_000), (2000, 120_000), (3000, 120_100), (4000, 120_200))]
    assert any("memory grew" in f for f in lr.faults(rows, {200: 4000}, ""))
    assert lr.faults(rows, {200: 4000}, "", memory=False) == []
    assert lr.faults(rows, {200: 4000}, "", warm_up=2000) == []
