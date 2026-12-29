#!/usr/bin/env python3
"""The fresh-install test's report: summary.json and summary.md in the report folder, from what run.sh and the
browser check left there.

    python3 freshinstall/summary.py OUT RUN MODE INSTALL CHECK [WHY]

INSTALL is ok or failed; CHECK is passed, failed, could-not-start or skipped; WHY says in plain words why the run
stopped early (a copy that failed, a tool that is missing). Reads OUT/doc-gaps.txt, OUT/install.log and
OUT/check/report.json when they are there, and writes both files even when one of them is missing, empty or broken,
so every run leaves a summary. Prints summary.md. Exit 0 = passed, 1 = a scenario failed or the check did not
pass, 2 = the install failed or the summary could not be written (run.sh exits with the same). Needs nothing
installed: json_depth.py of the console, read from the same copy of the repository, uses the standard library only.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from tidewater_console import json_depth  # noqa: E402

INSTALL = ("ok", "failed")
CHECK = ("passed", "failed", "could-not-start", "skipped")
WHY_MAX = 400
LIST_MAX = 20            # left-behind names and page errors listed in summary.md; the rest counted
SURROGATE = re.compile("[" + chr(0xD800) + "-" + chr(0xDFFF) + "]")
STEP = re.compile(r"^== doc step (\S+)")
TIMED_OUT = re.compile(r"\bTimeout(Error)?\b|\btimed out\b", re.IGNORECASE)


def one_line(value: object, limit: int = WHY_MAX) -> str:
    """Any value as one short line of plain text (a why may hold newlines or not be text at all)."""
    text = value if isinstance(value, str) else json.dumps(value) if value is not None else ""
    # A why cut mid-letter (head -c) arrives with lone surrogates; they cannot be written as UTF-8.
    text = SURROGATE.sub(chr(0xFFFD), text)
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def read_text(path: Path) -> str | None:
    """The file's text, or None when it can't be read."""
    try:
        return path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None


def read_gaps(out: Path) -> list[str]:
    """What the docs did not say: one per line, blank lines and repeats left out, in the order found."""
    gaps: list[str] = []
    for line in (read_text(out / "doc-gaps.txt") or "").splitlines():
        gap = one_line(line.removeprefix("GAP: "))
        if gap and gap not in gaps:
            gaps.append(gap)
    return gaps


def read_report(out: Path) -> tuple[dict, str]:
    """The check's report.json, and a plain note when it is there but cannot be read."""
    path = out / "check" / "report.json"
    if not path.exists():
        return {}, ""
    text = read_text(path)
    try:
        rep = json_depth.loads(text) if text is not None else None
    except (ValueError, RecursionError):
        return {}, "the check's report.json is not valid JSON"
    if not isinstance(rep, dict):
        return {}, "the check's report.json is not a report"
    return rep, ""


def scenarios(rep: dict) -> list[dict]:
    """The report's scenarios, each with only what the summary uses; anything but "pass" counts as failed."""
    found = rep.get("scenarios")
    out = []
    for s in found if isinstance(found, list) else []:
        if not isinstance(s, dict):
            continue
        result = "pass" if s.get("result") == "pass" else "fail"
        why = one_line(s.get("why")) or None
        secs = s.get("seconds")
        out.append({"id": one_line(s.get("id"), 120) or "(no id)", "result": result, "why": why,
                    "seconds": seconds(secs),
                    "timed_out": result == "fail" and bool(why and TIMED_OUT.search(why))})
    return out


def seconds(value: object) -> int | None:
    """A scenario's seconds as a whole number, or None when it is not a sound number."""
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value or value < 0:
        return None
    return int(value) if value < 10 ** 9 else None


def names(value: object, limit: int = 300) -> list[str]:
    """A list from the report (left behind, page errors) as short lines, blanks and repeats left out."""
    found: list[str] = []
    for item in value if isinstance(value, list) else []:
        line = one_line(item, limit)
        if line and line not in found:
            found.append(line)
    return found


def last_step(out: Path) -> str:
    """The doc step the install log reached last ("" when it never got to one)."""
    step = ""
    for line in (read_text(out / "install.log") or "").splitlines():
        m = STEP.match(line)
        if m:
            step = m.group(1)
    return step


def build(out: Path, run: str, mode: str, install: str, check: str, why: str = "") -> dict:
    """The whole summary as summary.json holds it."""
    rep, problem = read_report(out)
    if not problem and check in ("passed", "failed") and not (out / "check" / "report.json").exists():
        problem = "the check left no report.json"
    found = scenarios(rep)
    start_failed = one_line(rep.get("start_failed")) or None
    failed = [s["id"] for s in found if s["result"] != "pass"]
    # Passed needs the check's own word (exit 0) and a report that agrees: no failed scenario, no start failure.
    passed = install == "ok" and check == "passed" and not failed and not start_failed and not problem
    summary = {"run": one_line(run, 120), "mode": one_line(mode, 40), "install": install, "check": check,
               "passed": passed, "why": one_line(why) or None, "doc_gaps": read_gaps(out), "scenarios": found,
               "scenarios_passed": len(found) - len(failed), "scenarios_failed": len(failed),
               "start_failed": start_failed, "report_problem": problem or None,
               "left_behind": names(rep.get("left_behind"), 200), "page_errors": names(rep.get("page_errors"))}
    if install != "ok":
        summary["stopped_at_step"] = last_step(out) or None
    return summary


def markdown(s: dict) -> str:
    """The summary for people, summary.md."""
    lines = [f"# Fresh install {s['run']}: {'passed' if s['passed'] else 'FAILED'}", "",
             f"Mode {s['mode']}. Install {s['install']}; browser check {s['check']}.", ""]
    if s.get("why"):
        lines += [f"Why: {s['why']}", ""]
    if s.get("stopped_at_step"):
        lines += [f"The install stopped in doc step {s['stopped_at_step']} (see install.log).", ""]
    elif s["install"] != "ok" and not s.get("why"):
        lines += ["The install did not finish (see install.log).", ""]
    if s.get("start_failed"):
        lines += [f"The check could not start: {s['start_failed']}", ""]
    elif s["check"] == "could-not-start":
        lines += ["The check could not start (see check.log).", ""]
    elif s["install"] == "ok" and s["check"] == "skipped":
        lines += ["The browser check did not run.", ""]
    if s.get("report_problem"):
        lines += [f"Note: {s['report_problem']} (see check.log).", ""]
    if s["check"] in ("passed", "failed") and not s["scenarios"] and not s.get("start_failed"):
        lines += ["The check reported no scenarios.", ""]
    elif s["check"] == "failed" and s["scenarios"] and not s["scenarios_failed"] and not s.get("report_problem"):
        lines += ["The check did not pass, though no scenario failed (see check.log).", ""]
    if s["scenarios"]:
        n, bad = len(s["scenarios"]), s["scenarios_failed"]
        timed = sum(1 for sc in s["scenarios"] if sc.get("timed_out"))
        lines += [f"{n - bad} of {n} scenarios passed" + (f"; {timed} timed out" if timed else "") + ".", ""]
    for sc in s["scenarios"]:
        word = "PASS" if sc["result"] == "pass" else "FAIL"
        took = sc.get("seconds")
        when = (f" (timed out after {took} s)" if sc.get("timed_out") else f" ({took} s)") if took is not None \
            else (" (timed out)" if sc.get("timed_out") else "")
        lines.append(f"- {word} {sc['id']}{when}" + (f": {sc['why']}" if sc.get("why") else ""))
    if s.get("left_behind"):
        shown = s["left_behind"][:LIST_MAX]
        more = len(s["left_behind"]) - len(shown)
        lines += ["", "Left behind for the sandbox cleanup script: " + ", ".join(shown)
                  + (f" and {more} more" if more else "") + "."]
    if s.get("page_errors"):
        shown = s["page_errors"][:LIST_MAX]
        more = len(s["page_errors"]) - len(shown)
        lines += ["", f"Page errors in the browser ({len(s['page_errors'])}):"] + [f"- {e}" for e in shown]
        if more:
            lines.append(f"- and {more} more (see check/report.md)")
    if s["doc_gaps"]:
        lines += ["", "What the docs did not say (the test filled it in):"] + [f"- {g}" for g in s["doc_gaps"]]
    while lines and not lines[-1]:
        lines.pop()
    return "\n".join(lines) + "\n"


def exit_code(s: dict) -> int:
    """0 passed, 2 the install failed, 1 anything else."""
    return 0 if s["passed"] else 2 if s["install"] != "ok" else 1


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) not in (5, 6) or args[3] not in INSTALL or args[4] not in CHECK:
        print(__doc__.split("\n\n")[1], file=sys.stderr)
        return 2
    out = Path(args[0])
    s = build(out, *args[1:])
    text = markdown(s)
    try:
        out.mkdir(parents=True, exist_ok=True)
        (out / "summary.json").write_text(json.dumps(s, indent=2) + "\n", encoding="utf-8")
        (out / "summary.md").write_text(text, encoding="utf-8")
    except OSError as e:
        # Never exit 1 here: run.sh passes this code on, and 1 reads as "a scenario failed".
        print(f"summary: could not write the summary in {out}: {e.strerror or e}", file=sys.stderr)
        return 2
    enc = getattr(sys.stdout, "encoding", None) or "utf-8"
    sys.stdout.write(text.encode(enc, "replace").decode(enc, "replace"))
    return exit_code(s)


if __name__ == "__main__":
    raise SystemExit(main())
