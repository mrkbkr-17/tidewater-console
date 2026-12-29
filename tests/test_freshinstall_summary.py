"""The fresh-install report writer (freshinstall/summary.py) on made-up runs, offline.

Each test lays out a report folder the way run.sh and the browser check leave it (install.log, doc-gaps.txt,
check/report.json in check.mjs's own shape) and reads back summary.md and summary.json: every scenario passing,
some failing, the install failing or running out of time, steps that timed out, what the check left behind, and
the summary itself not being writable. Nothing runs Docker, a browser or AWS.
"""

from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "freshinstall" / "summary.py"
SPEC = importlib.util.spec_from_file_location("fi_summary_report", SCRIPT)
summary = importlib.util.module_from_spec(SPEC)
sys.modules["fi_summary_report"] = summary
SPEC.loader.exec_module(summary)

REPLACED = chr(0xFFFD)      # what an unreadable letter becomes
SLASH = chr(92)
# Made-up scenarios, in check.mjs's shape (id, title, result, seconds, shots, why on a failure).
IDS = ["harbour", "jetty", "slipway", "lighthouse", "buoy", "mooring", "pontoon", "quay"]
TIMEOUT_WHY = ("TimeoutError: locator.click: Timeout 15000ms exceeded. "
               "locator('button', { name: 'Apply' })")


def scenario(sid: str, result: str = "pass", seconds: object = 12, why: object = None) -> dict:
    sc = {"id": sid, "title": sid.title(), "result": result, "seconds": seconds, "shots": [f"01-{sid}.png"]}
    if why is not None:
        sc["why"] = why
    return sc


def check_report(scenarios: list[dict], **extra) -> dict:
    rep = {"started": "2026-12-17T03:15:00.000Z", "finished": "2026-12-17T03:21:00.000Z", "mode": "sample",
           "base": "http://127.0.0.1:21090", "plugin": "made-up", "scenarios": scenarios, "left_behind": [],
           "page_errors": [], "passed": sum(s["result"] == "pass" for s in scenarios),
           "failed": sum(s["result"] == "fail" for s in scenarios)}
    rep.update(extra)
    return rep


INSTALL_LOG = ("== prepare\napt-get ok\n== doc steps\n== doc step console (README.md)\nok\n"
               "== doc step plug-in (plugin/README.md)\nok\nFI READY\n")


def lay_out(tmp: Path, report: object = None, gaps: str | None = None, log: str | None = INSTALL_LOG) -> Path:
    out = tmp / "fi-20261217-031500"
    (out / "check").mkdir(parents=True)
    if report is not None:
        (out / "check" / "report.json").write_text(report if isinstance(report, str) else json.dumps(report))
    if gaps is not None:
        (out / "doc-gaps.txt").write_text(gaps)
    if log is not None:
        (out / "install.log").write_text(log)
    return out


def run(out: Path, install: str, check: str, why: str | None = None, mode: str = "sample") -> tuple[int, str, dict]:
    args = [str(out), out.name, mode, install, check] + ([why] if why is not None else [])
    code = summary.main(args)
    return code, (out / "summary.md").read_text(encoding="utf-8"), json.loads((out / "summary.json").read_text())


# --- every scenario passes ---------------------------------------------------------------------------------------

def test_all_pass_is_passed_with_a_count_and_exit_0(tmp_path, capsys):
    out = lay_out(tmp_path, check_report([scenario(i, seconds=10 + n) for n, i in enumerate(IDS)]))
    code, md, s = run(out, "ok", "passed")
    assert code == 0 and s["passed"] is True
    lines = md.splitlines()
    assert lines[0] == "# Fresh install fi-20261217-031500: passed"
    assert "Mode sample. Install ok; browser check passed." in lines
    assert "8 of 8 scenarios passed." in lines
    assert [ln for ln in lines if ln.startswith("- ")] == [f"- PASS {i} ({10 + n} s)" for n, i in enumerate(IDS)]
    assert s["scenarios_passed"] == 8 and s["scenarios_failed"] == 0
    assert "FAIL" not in md and "Why" not in md and "Left behind" not in md
    assert capsys.readouterr().out == md      # printed for the nightly job too


def test_all_pass_with_doc_gaps_still_passes_and_lists_them(tmp_path):
    out = lay_out(tmp_path, check_report([scenario(i) for i in IDS[:2]]),
                  gaps="apt-get install curl (not in the docs)\nTW_X set by --env (not in the docs)\n")
    code, md, s = run(out, "ok", "passed")
    assert code == 0 and s["passed"] is True
    assert md.endswith("What the docs did not say (the test filled it in):\n"
                       "- apt-get install curl (not in the docs)\n- TW_X set by --env (not in the docs)\n")


def test_all_pass_in_live_mode_says_live(tmp_path):
    code, md, _ = run(lay_out(tmp_path, check_report([scenario("harbour")])), "ok", "passed", mode="live")
    assert code == 0 and "Mode live." in md


def test_a_passed_check_that_left_no_report_is_not_passed(tmp_path):
    code, md, s = run(lay_out(tmp_path), "ok", "passed")
    assert code == 1 and s["passed"] is False
    assert "Note: the check left no report.json (see check.log)." in md
    assert md.splitlines()[0].endswith("FAILED")


# --- some scenarios fail -----------------------------------------------------------------------------------------

def test_some_fail_reads_failed_with_count_whys_and_exit_1(tmp_path):
    scs = [scenario(i) for i in IDS]
    scs[2] = scenario("slipway", "fail", 31, "step 'read back': archive tiers are not on")
    scs[5] = scenario("mooring", "fail", 8, "the plan named 2 changes, expected 1")
    code, md, s = run(lay_out(tmp_path, check_report(scs)), "ok", "failed")
    assert code == 1 and s["passed"] is False
    assert md.splitlines()[0] == "# Fresh install fi-20261217-031500: FAILED"
    assert "6 of 8 scenarios passed." in md
    assert "- FAIL slipway (31 s): step 'read back': archive tiers are not on" in md
    assert "- FAIL mooring (8 s): the plan named 2 changes, expected 1" in md
    assert "- PASS harbour (12 s)" in md
    assert [x["id"] for x in s["scenarios"] if x["result"] == "fail"] == ["slipway", "mooring"]
    assert s["scenarios_failed"] == 2


def test_every_scenario_failing(tmp_path):
    scs = [scenario(i, "fail", 5, f"{i} went wrong") for i in IDS]
    code, md, s = run(lay_out(tmp_path, check_report(scs)), "ok", "failed")
    assert code == 1 and "0 of 8 scenarios passed." in md and md.count("- FAIL ") == 8


def test_a_fail_with_no_why_has_no_dangling_colon(tmp_path):
    code, md, _ = run(lay_out(tmp_path, check_report([scenario("buoy", "fail", 3)])), "ok", "failed")
    assert "- FAIL buoy (3 s)\n" in md and "buoy (3 s):" not in md


def test_check_exit_0_but_a_failed_scenario_reads_failed(tmp_path):
    scs = [scenario("harbour"), scenario("jetty", "fail", 4, "no Apply button")]
    code, md, s = run(lay_out(tmp_path, check_report(scs)), "ok", "passed")
    assert code == 1 and s["passed"] is False and "1 of 2 scenarios passed." in md


def test_check_failed_but_every_scenario_passed_says_so(tmp_path):
    """The check exited 1 after its scenarios (it crashed writing the report, say): the summary says why it failed."""
    code, md, s = run(lay_out(tmp_path, check_report([scenario(i) for i in IDS[:3]])), "ok", "failed")
    assert code == 1 and s["passed"] is False
    assert "The check did not pass, though no scenario failed (see check.log)." in md
    assert "3 of 3 scenarios passed." in md


# --- steps that timed out ----------------------------------------------------------------------------------------

def test_a_timed_out_step_is_marked_with_its_seconds(tmp_path):
    scs = [scenario("harbour"), scenario("jetty", "fail", 47, TIMEOUT_WHY), scenario("quay")]
    code, md, s = run(lay_out(tmp_path, check_report(scs)), "ok", "failed")
    assert code == 1
    assert "2 of 3 scenarios passed; 1 timed out." in md
    assert f"- FAIL jetty (timed out after 47 s): {TIMEOUT_WHY}" in md
    assert [x["timed_out"] for x in s["scenarios"]] == [False, True, False]


@pytest.mark.parametrize("why, timed", [
    ("TimeoutError: page.waitForURL: Timeout 120000ms exceeded.", True),
    ("step 'apply': the change timed out after 120 s", True),
    ("Error: locator.fill: Target page, context or browser has been closed", False),
    ("step 'read back': timeouts setting is not on", False),     # a word that only looks like it
])
def test_which_whys_read_as_timed_out(tmp_path, why, timed):
    _, md, s = run(lay_out(tmp_path, check_report([scenario("pontoon", "fail", 9, why)])), "ok", "failed")
    assert s["scenarios"][0]["timed_out"] is timed
    assert ("timed out after 9 s" in md) is timed and ("1 timed out" in md) is timed


def test_a_passing_scenario_is_never_timed_out(tmp_path):
    sc = scenario("harbour", "pass", 3, "Timeout 1ms once, retried")
    _, _, s = run(lay_out(tmp_path, check_report([sc])), "ok", "passed")
    assert s["scenarios"][0]["timed_out"] is False


@pytest.mark.parametrize("secs, shown", [(None, None), ("12", None), (True, None), (-1, None), (float("nan"), None),
                                         (1e30, None), (2.7, 2), (0, 0), (3600, 3600)])
def test_odd_seconds_are_left_out_not_shown_wrong(tmp_path, secs, shown):
    text = json.dumps(check_report([scenario("buoy", "fail", secs, TIMEOUT_WHY)]))   # NaN as NaN: a hand-made report
    _, md, s = run(lay_out(tmp_path, text), "ok", "failed")
    assert s["scenarios"][0]["seconds"] == shown
    line = next(ln for ln in md.splitlines() if ln.startswith("- FAIL buoy"))
    assert line.startswith(f"- FAIL buoy (timed out after {shown} s)" if shown is not None else "- FAIL buoy (timed out)")
    assert "NaN" not in (tmp_path / "fi-20261217-031500" / "summary.json").read_text()


# --- the install failed or ran out of time -----------------------------------------------------------------------

def test_install_failed_in_a_doc_step_names_it_and_exits_2(tmp_path):
    log = "== prepare\n== doc steps\n== doc step console (README.md)\nok\n== doc step plug-in (plugin/README.md)\npip: no\n"
    code, md, s = run(lay_out(tmp_path, log=log), "failed", "skipped",
                      "the clean machine stopped before the install finished")
    assert code == 2 and s["passed"] is False and s["stopped_at_step"] == "plug-in"
    assert md.splitlines()[:4] == ["# Fresh install fi-20261217-031500: FAILED", "",
                                   "Mode sample. Install failed; browser check skipped.", ""]
    assert "Why: the clean machine stopped before the install finished" in md
    assert "The install stopped in doc step plug-in (see install.log)." in md
    assert "scenarios" not in md and "did not run" not in md


def test_install_timed_out_says_how_long_and_where(tmp_path):
    log = "== prepare\n== doc steps\n== doc step console (README.md)\nDownloading wheels...\n"
    code, md, s = run(lay_out(tmp_path, log=log), "failed", "skipped", "the install did not finish in 900 seconds")
    assert code == 2 and s["why"] == "the install did not finish in 900 seconds"
    assert "Why: the install did not finish in 900 seconds" in md
    assert "The install stopped in doc step console (see install.log)." in md


def test_install_failed_before_any_step_with_no_log(tmp_path):
    code, md, s = run(lay_out(tmp_path, log=None), "failed", "skipped", "could not mirror tidewater-toolkit")
    assert code == 2 and s["stopped_at_step"] is None
    assert "Why: could not mirror tidewater-toolkit" in md and "did not finish" not in md


def test_install_failed_never_passes_on_an_old_check_report(tmp_path):
    out = lay_out(tmp_path, check_report([scenario(i) for i in IDS]))
    code, md, s = run(out, "failed", "skipped", "the clean machine stopped before the install finished")
    assert code == 2 and s["passed"] is False and md.splitlines()[0].endswith("FAILED")


def test_install_ok_check_skipped_says_the_check_did_not_run(tmp_path):
    code, md, _ = run(lay_out(tmp_path), "ok", "skipped")
    assert code == 1 and "The browser check did not run." in md


# --- the check could not start -----------------------------------------------------------------------------------

def test_check_could_not_start_gives_its_reason(tmp_path):
    rep = check_report([], start_failed="the console does not list the plug-in made-up; it lists other: refused")
    code, md, s = run(lay_out(tmp_path, rep), "ok", "could-not-start")
    assert code == 1 and s["passed"] is False
    assert "The check could not start: the console does not list the plug-in made-up; it lists other: refused" in md
    assert "no scenarios" not in md and "scenarios passed" not in md


# --- what the check left behind ----------------------------------------------------------------------------------

def test_left_behind_buckets_are_named_for_the_cleanup_script(tmp_path):
    scs = [scenario("harbour"), scenario("jetty", "fail", 60, TIMEOUT_WHY)]
    rep = check_report(scs, left_behind=["fi-made-up-jetty-1a2b", "fi-made-up-jetty-1a2b", ""])
    code, md, s = run(lay_out(tmp_path, rep), "ok", "failed", mode="live")
    assert code == 1 and s["left_behind"] == ["fi-made-up-jetty-1a2b"]
    assert "Left behind for the sandbox cleanup script: fi-made-up-jetty-1a2b." in md


def test_a_long_left_behind_list_is_cut_and_counted(tmp_path):
    rep = check_report([scenario("harbour")], left_behind=[f"fi-bucket-{n:03}" for n in range(45)])
    _, md, s = run(lay_out(tmp_path, rep), "ok", "passed")
    assert len(s["left_behind"]) == 45
    line = next(ln for ln in md.splitlines() if ln.startswith("Left behind"))
    assert "fi-bucket-019" in line and "fi-bucket-020" not in line and line.endswith(" and 25 more.")


def test_left_behind_does_not_change_passed(tmp_path):
    rep = check_report([scenario("harbour")], left_behind=["fi-bucket-x"])
    code, _, s = run(lay_out(tmp_path, rep), "ok", "passed")
    assert code == 0 and s["passed"] is True


def test_page_errors_are_listed_and_cut(tmp_path):
    errs = [f"TypeError: cannot read x of undefined at chunk-{n}.js" for n in range(25)] + ["", 7]
    rep = check_report([scenario("harbour")], page_errors=errs)
    _, md, s = run(lay_out(tmp_path, rep), "ok", "passed")
    assert len(s["page_errors"]) == 26             # 25 texts and the 7, blank left out
    assert "Page errors in the browser (26):" in md
    assert "- TypeError: cannot read x of undefined at chunk-19.js" in md and "chunk-20.js" not in md
    assert "- and 6 more (see check/report.md)" in md


@pytest.mark.parametrize("value", ["fi-bucket", {"a": 1}, 3, None])
def test_left_behind_and_page_errors_of_odd_shapes_are_left_out(tmp_path, value):
    rep = check_report([scenario("harbour")], left_behind=value, page_errors=value)
    code, md, s = run(lay_out(tmp_path, rep), "ok", "passed")
    assert code == 0 and s["left_behind"] == [] and s["page_errors"] == []
    assert "Left behind" not in md and "Page errors" not in md


# --- odd text ----------------------------------------------------------------------------------------------------

def test_a_run_name_or_mode_with_a_newline_keeps_the_heading_on_one_line(tmp_path):
    out = lay_out(tmp_path, check_report([scenario("harbour")]))
    assert summary.main([str(out), "fi-1\n# not a heading", "sample\nlive", "ok", "passed"]) == 0
    md = (out / "summary.md").read_text()
    assert md.splitlines()[0] == "# Fresh install fi-1 # not a heading: passed"
    assert "Mode sample live." in md


def test_a_why_cut_mid_letter_is_still_written(tmp_path):
    """run.sh passes head -c 300 of docker's error, which can cut a letter in half: the bytes are not UTF-8."""
    out = tmp_path / "fi-cut"
    why = "docker could not start the clean machine: caf".encode() + "é".encode()[:1]
    env = {**os.environ, "LC_ALL": "C.UTF-8"}
    res = subprocess.run([sys.executable, str(SCRIPT), str(out).encode(), b"fi-cut", b"sample", b"failed",
                          b"skipped", why], capture_output=True, env=env)
    assert res.returncode == 2, res.stderr.decode(errors="replace")
    md = (out / "summary.md").read_text(encoding="utf-8")
    assert "Why: docker could not start the clean machine: caf" + REPLACED in md
    assert json.loads((out / "summary.json").read_text())["why"].startswith("docker could not start")


def test_a_lone_surrogate_in_the_report_is_written(tmp_path):
    rep = ('{"scenarios": [{"id": "jetty' + SLASH + 'ud800", "result": "fail", "why": "bad '
           + SLASH + 'udfff text"}]}')
    code, md, s = run(lay_out(tmp_path, rep), "ok", "failed")
    assert code == 1 and f"- FAIL jetty{REPLACED}: bad {REPLACED} text" in md


def test_a_deeply_nested_report_is_a_note_not_a_crash(tmp_path):
    code, md, s = run(lay_out(tmp_path, "[" * 100000 + "]" * 100000), "ok", "passed")
    assert code == 1 and "is not valid JSON" in s["report_problem"]


def test_a_report_json_that_is_a_folder_is_a_note(tmp_path):
    out = lay_out(tmp_path)
    (out / "check" / "report.json").mkdir()
    code, md, s = run(out, "ok", "passed")
    assert code == 1 and s["report_problem"] == "the check's report.json is not a report"


def test_printing_to_an_ascii_terminal_does_not_crash(tmp_path):
    out = tmp_path / "fi-ascii"
    env = {**os.environ, "PYTHONIOENCODING": "ascii"}
    res = subprocess.run([sys.executable, str(SCRIPT), str(out), "fi-ascii", "sample", "failed", "skipped",
                          "the docs say café " + "x" * 500], capture_output=True, env=env)
    assert res.returncode == 2, res.stderr.decode(errors="replace")
    assert b"Why: the docs say caf? " in res.stdout
    assert "café" in (out / "summary.md").read_text(encoding="utf-8")


# --- the summary cannot be written -------------------------------------------------------------------------------

def test_an_out_that_is_a_file_exits_2_with_words_not_a_traceback(tmp_path, capsys):
    out = tmp_path / "taken"
    out.write_text("a file, not a folder\n")
    assert summary.main([str(out), "r", "sample", "ok", "passed"]) == 2      # never 1, which reads as a fail
    err = capsys.readouterr().err
    assert "could not write the summary in" in err and "Traceback" not in err
    assert out.read_text() == "a file, not a folder\n"


@pytest.mark.skipif(hasattr(os, "geteuid") and os.geteuid() == 0, reason="root can write anywhere")
def test_an_out_that_cannot_be_written_exits_2(tmp_path, capsys):
    out = tmp_path / "locked"
    out.mkdir()
    out.chmod(0o500)
    try:
        assert summary.main([str(out), "r", "sample", "ok", "passed"]) == 2
        assert "could not write the summary" in capsys.readouterr().err
    finally:
        out.chmod(0o700)


def test_nesting_up_to_the_limit_is_read_one_more_is_not_json_on_every_python(tmp_path):
    MAX_DEPTH, too_deep = summary.json_depth.MAX_DEPTH, summary.json_depth.too_deep
    assert not too_deep("[" * MAX_DEPTH + "]" * MAX_DEPTH) and too_deep("[" * (MAX_DEPTH + 1) + "]" * (MAX_DEPTH + 1))
    assert not too_deep('{"a": "' + "[" * 2000 + '"}')                    # brackets inside a string do not count
    code, md, s = run(lay_out(tmp_path, "[" * (MAX_DEPTH + 1) + "]" * (MAX_DEPTH + 1)), "ok", "passed")
    assert code == 1 and "is not valid JSON" in s["report_problem"]
