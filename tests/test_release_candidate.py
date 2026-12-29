"""The release candidate (releases/candidate.py), offline: made-up repositories on
this disk, a stand-in GitHub, and stand-in gate scripts. Nothing is published, downloaded or started."""

from __future__ import annotations

import datetime as dt
import hashlib
import importlib.util
import io
import json
import shutil
import subprocess
import sys
import urllib.error
from pathlib import Path

import pytest

from tidewater_console import releases, update_check

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("release_candidate", ROOT / "releases" / "candidate.py")
rc = importlib.util.module_from_spec(SPEC)
sys.modules["release_candidate"] = rc
SPEC.loader.exec_module(rc)
TODAY = dt.date(2026, 12, 29)
C, K, S = "tidewater-console", "tidewater-toolkit", "tidewater-s3"


def sh(cwd, *args):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=cwd, check=True,
                          capture_output=True, text=True).stdout.strip()


def release(base, part, version, *, deps=(), kit=None, log=None, says=None, annotated=False):
    """One more release of a made-up part: its files committed and tagged; the commit."""
    repo = base / f"{part}.git"
    if not repo.exists():
        repo.mkdir(parents=True)
        sh(repo, "init", "-q", "-b", "main")
    (repo / "pyproject.toml").write_text(
        f'[project]\nname = "{part}"\nversion = "{says or version}"\ndependencies = {json.dumps(list(deps))}\n')
    old = (repo / "CHANGELOG.md").read_text().split("## Unreleased\n", 1)[-1] if (repo / "CHANGELOG.md").exists() else ""
    entry = log if log is not None else f"### Fixed\n\n- {part} {version} does a thing better.\n"
    (repo / "CHANGELOG.md").write_text(f"# Changelog\n\n## Unreleased\n\n## {version} (2026-12-28)\n\n{entry}\n{old}")
    if kit:
        (repo / "uv.lock").write_text(f'[[package]]\nname = "{K}"\nversion = "{kit[0]}"\n'
                                      f'source = {{ git = "https://example.com/kit.git?rev={kit[1]}#{kit[1]}" }}\n')
    sh(repo, "add", "-A")
    sh(repo, "commit", "-q", "-m", version)
    sh(repo, "tag", *(["-a", "-m", "r"] if annotated else []), f"v{version}")
    return sh(repo, "rev-parse", "HEAD")


class FakeGitHub:
    private = True
    ci: dict = {}
    missing: set = set()
    changed: set = set()

    def __init__(self, owner):
        assert owner == "example"

    def get(self, path):
        if path == C:
            return {"private": self.private}
        part, _, rest = path.partition("/")
        commit = rest.split("head_sha=")[1].split("&")[0]
        runs = self.ci.get(part, [("completed", "success")])
        return {"workflow_runs": [{"path": ".github/workflows/ci.yml", "head_sha": commit, "run_number": i, "status": s,
                                   "conclusion": c} for i, (s, c) in enumerate(runs)]
                + [{"path": ".github/workflows/other.yml", "head_sha": commit, "run_number": 99, "status": "completed",
                    "conclusion": "failure"}]}

    def download(self, part, version, name, dest):
        if name in self.missing:
            raise rc.Stop(f"the release v{version} of {part} carries no file {name}")
        dest.write_bytes(f"{name}{' rebuilt' if name in self.changed else ''}".encode())
        return rc.sha256(dest)


@pytest.fixture(scope="module")
def made(tmp_path_factory):
    """The made-up repositories, built once; each test works in a copy of its own (world)."""
    base = tmp_path_factory.mktemp("made") / "git"
    kit = release(base, K, "0.6.1", annotated=True)
    release(base, C, "0.2.0")
    release(base, S, "0.7.0", deps=["boto3>=1.35", f"{K}>=0.6,<0.7"], kit=("0.6.1", kit))
    return base, kit


@pytest.fixture
def world(made, tmp_path, monkeypatch):
    """A console, a toolkit and the S3 tool with one release each, and an empty releases/sets."""
    base, kit = tmp_path / "git", made[1]
    shutil.copytree(made[0], base)
    sets = tmp_path / "sets"
    sets.mkdir()
    monkeypatch.setattr(rc, "SETS", sets)
    monkeypatch.setattr(rc, "origin", lambda: ("example", f"file://{base}/{{part}}.git"))
    gh = type("GH", (FakeGitHub,), {"ci": {}, "missing": set(), "changed": set()})

    class W:
        work = tmp_path / "work"
    w = W()
    w.base, w.kit, w.sets, w.gh, w.tmp, w.calls, w.fail = base, kit, sets, gh, tmp_path, [], {}

    def step(args, cwd=None, env=None, log=None):
        name = Path(args[0]).name
        w.calls.append((name, args[1:], env or {}))
        code = w.fail.get((name, *args[1:2]), w.fail.get(name, 0))
        if "--out" in args:
            out = Path(args[args.index("--out") + 1])
            assert not out.exists()
            out.mkdir(parents=True)
            good = code == 0
            (out / "summary.json").write_text(json.dumps(
                {"passed": good, "scenarios_passed": 8 if good else 7, "scenarios_failed": 0 if good else 1,
                 "scenarios": [{"id": "data-lake", "result": "pass" if good else "fail", "why": "tiers are not on"}]}
                if name == "run.sh" else
                {"verdict": "passed" if good else "failed", "passed": 6 if good else 2, "of": 6,
                 "steps": [{"id": "update", "result": "passed" if good else "failed", "detail": "it went back"}]}))
        return code
    w.step = step
    w.main = lambda *a: rc.main(list(a), github=gh, step=step, today=TODAY)
    w.prepare = lambda work=None, *a: w.main("prepare", "--work", str(work or w.work), *a)
    w.gates = lambda *a, work=None: w.main("gates", "--work", str(work or w.work), *a)
    w.publish = lambda *a, work=None: w.main("publish", "--work", str(work or w.work), *a)
    monkeypatch.setenv("TW_FI_AWS_PROFILE", "made-up-sandbox")
    listed = tmp_path / "kept-outside.txt"   # publish looks for the home network's web address on it
    listed.write_text("lamp-7.cloud\n")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(listed))
    return w


# ------------------------------------------------------------------ prepare


def test_the_first_candidate(world, capsys):
    assert world.prepare() == 0
    doc = releases.read_set(world.work / "release" / "2026.12.1.json")
    assert doc["parts"] == {C: "0.2.0", K: "0.6.1", S: "0.7.0"} and doc["channel"] == "stable"
    assert doc["min_upgrade_from"] is None
    assert doc["requires"] == {C: {"contracts": ["v1"]}, S: {"contract": "v1", "toolkit": ">=0.6,<0.7"}}
    assert doc["sha256"][S] == hashlib.sha256(b"tw-s3-0.7.0-image.tar").hexdigest()
    names = {f.name for f in (world.work / "release").iterdir()}
    assert names == {"2026.12.1.json", f"{C}-0.2.0.tar", f"{S}-0.7.0.tar", "tidewater_toolkit-0.6.1-py3-none-any.whl"}
    cand = json.loads((world.work / "candidate.json").read_text())
    assert cand["previous"] is None and cand["commits"][K] == world.kit   # the commit, not the annotated tag's own id
    assert list(world.sets.iterdir()) == []
    assert world.prepare() == 2 and "not an empty folder" in capsys.readouterr().err


def ship(world, name="first"):
    work = world.tmp / name
    assert world.prepare(work) == 0 and world.gates("--live", work=work) == 0 and world.publish(work=work) == 0
    return work


def test_the_next_candidate_updates_from_the_one_before(world, capsys):
    ship(world)
    assert world.prepare(world.tmp / "same") == 3 and "nothing new" in capsys.readouterr().err
    release(world.base, C, "0.10.0")   # newer than 0.2.0 as a number, not as text
    assert world.prepare() == 0
    doc = releases.read_set(world.work / "release" / "2026.12.2.json")
    assert doc["parts"][C] == "0.10.0" and doc["min_upgrade_from"] == "2026.12.1"
    assert (world.work / "release" / "2026.12.1.json").is_file() and (world.work / "release" / f"{C}-0.2.0.tar").is_file()


def test_the_set_before_must_still_have_its_files(world, capsys):
    ship(world)
    release(world.base, C, "0.3.0")
    world.gh.changed = {"tidewater-console-0.2.0-image.tar"}
    assert world.prepare() == 2 and "not the file 2026.12.1 was published with" in capsys.readouterr().err


@pytest.mark.parametrize("change,why", [
    (lambda w: w.gh.missing.add("tidewater_toolkit-0.6.1-py3-none-any.whl"), "carries no file tidewater_toolkit"),
    (lambda w: release(w.base, S, "0.8.0", deps=[f"{K}>=0.6"], kit=("0.6.1", "f" * 40)), "not its release v0.6.1"),
    (lambda w: release(w.base, S, "0.8.0", deps=[f"{K}>=0.6"], kit=("0.6.2", w.kit)), "no tag v0.6.2"),
    (lambda w: release(w.base, S, "0.8.0", deps=[f"{K}>=0.7"], kit=("0.6.1", w.kit)), "do not fit together"),
    (lambda w: release(w.base, S, "0.8.0", deps=["boto3"], kit=("0.6.1", w.kit)), "names no toolkit range"),
    (lambda w: release(w.base, C, "0.3.0", says="0.2.0"), "the tag v0.3.0 holds version 0.2.0"),
    (lambda w: sh(w.base / f"{C}.git", "tag", "-d", "v0.2.0"), "has no release yet"),
])
def test_what_stops_prepare(world, capsys, change, why):
    change(world)
    assert world.prepare() == 2
    assert why in capsys.readouterr().err


def test_names_follow_the_month():
    def s(name):
        return {"set": name}
    assert rc.next_name([], TODAY) == "2026.12.1"
    assert rc.next_name([s("2026.11.9"), s("2026.12.10")], TODAY) == "2026.12.11"
    assert rc.next_name([s("2026.12.3")], dt.date(2027, 1, 5)) == "2027.01.1"
    with pytest.raises(rc.Stop, match="date right"):
        rc.next_name([s("2027.01.1")], TODAY)


# ------------------------------------------------------------------ the gates


def test_all_gates_pass_then_publish(world, capsys):
    world.prepare()
    assert world.gates("--live") == 0
    names = [c[0] for c in world.calls]
    assert names == ["run.sh", "cleanup.sh", "run.sh", "cleanup.sh", "web-e2e.sh"]
    fresh = world.calls[0][1]
    assert fresh[:2] == ["--mode", "sample"] and f"{C}=v0.2.0" in fresh and f"{S}=v0.7.0" in fresh
    assert world.calls[1][1] == [] and world.calls[3][1] == ["--apply"]   # the guard's dry run, then the clean-up
    assert world.calls[1][2] == {"TW_FI_SANDBOX_PROFILE": "made-up-sandbox"}
    text = (world.work / "summary.md").read_text()
    assert "# Release candidate 2026.12.1: PASSED" in text
    assert list(world.sets.iterdir()) == []   # the gates publish nothing
    assert world.publish() == 0
    notes = json.loads((world.sets / "2026.12.1.notes.json").read_text())
    assert notes["notes"][S] == "Fixed: tidewater-s3 0.7.0 does a thing better." and set(notes["gates"]) == set("12356")
    out = world.tmp / "sets.json"
    capsys.readouterr()
    assert world.main("list", "--out", str(out)) == 0 and capsys.readouterr().out == "0.2.0\n"
    assert update_check.parse(out.read_text())[0]["set"]["set"] == "2026.12.1"


def test_the_live_gate_only_when_asked_and_only_in_the_sandbox(world, monkeypatch):
    world.prepare()
    assert world.gates("--only", "3") == 1 and world.calls == []
    world.fail["cleanup.sh"] = 3   # the guard: not the sandbox account
    assert world.gates("--live", "--only", "3") == 1
    assert [c[0] for c in world.calls] == ["cleanup.sh"]   # nothing was run there
    world.fail = {("cleanup.sh", "--apply"): 1}
    world.gates("--live", "--only", "3")
    g = json.loads((world.work / "candidate.json").read_text())["gates"]["3"]
    assert g["passed"] is False and "could not be emptied" in g["detail"]
    monkeypatch.delenv("TW_FI_AWS_PROFILE")
    world.calls.clear()
    world.gates("--live", "--only", "3")
    assert world.calls == []


@pytest.mark.parametrize("fail,gate,why", [
    ("run.sh", "2", "7 of 8 scenarios passed. data-lake: tiers are not on"),
    ("web-e2e.sh", "5", "exit 1"),
])
def test_one_failed_gate_publishes_nothing(world, capsys, fail, gate, why):
    world.prepare()
    world.fail[fail] = 1
    assert world.gates("--live") == 1
    cand = json.loads((world.work / "candidate.json").read_text())
    assert cand["gates"][gate]["passed"] is False and why in cand["gates"][gate]["detail"]
    assert set(cand["gates"]) == set("12356")   # the rest still ran, so one run says everything that is wrong
    assert "NOT PASSED" in (world.work / "summary.md").read_text()
    assert world.publish() == 1 and f"{gate} (" in capsys.readouterr().err
    assert list(world.sets.iterdir()) == []
    world.fail.clear()
    # Run again alone, the others kept (the fresh install is also what the live gate runs).
    assert world.gates("--live", "--only", "2,3" if gate == "2" else gate) == 0


@pytest.mark.parametrize("runs,why", [
    ([], "never ran"), ([("completed", "success"), ("completed", "failure")], "CI is failure"),
    ([("in_progress", None)], "CI is in_progress"), ([("completed", "cancelled")], "CI is cancelled"),
])
def test_ci_must_be_green_on_the_tagged_commit(world, runs, why):
    world.prepare()
    world.gh.ci = {S: runs}
    world.gates("--only", "1")
    g = json.loads((world.work / "candidate.json").read_text())["gates"]["1"]
    assert g["passed"] is False and g["detail"].startswith(f"{S}: ") and why in g["detail"]


def test_a_gate_that_breaks_is_not_a_pass(world):
    world.prepare()

    def broken(*a, **k):
        raise FileNotFoundError("web-e2e.sh")
    assert rc.main(["gates", "--work", str(world.work), "--only", "5"], github=world.gh, step=broken) == 1
    assert "could not run" in (world.work / "summary.md").read_text()


# ------------------------------------------------------------------ publish


def test_publish_refuses_a_file_that_was_not_tested(world, capsys):
    world.prepare()
    world.gates("--live")
    (world.work / "release" / f"{S}-0.7.0.tar").write_bytes(b"another build")
    assert world.publish() == 1 and "not the file that was tested" in capsys.readouterr().err
    assert list(world.sets.iterdir()) == []


def test_publish_refuses_a_file_with_a_part_of_the_tests(world, capsys, monkeypatch):
    assert world.prepare() == 0 and world.gates("--live") == 0
    monkeypatch.setattr(rc.no_test_parts, "look", lambda path: [f"{path.name}: a.sh: a script of the test build"])
    assert world.publish() == 1 and "a script of the test build" in capsys.readouterr().err
    assert list(world.sets.iterdir()) == []


def test_publish_refuses_when_another_set_came_first(world, capsys):
    world.prepare()
    world.gates("--live")
    ship(world, "other")
    assert world.publish() == 1 and "published since this candidate" in capsys.readouterr().err


def test_the_first_public_release_needs_marks_yes(world, capsys):
    ship(world)   # while private: no yes needed
    world.gh.private = False
    assert world.main("list", "--public", "--out", str(world.tmp / "l.json")) == 1
    release(world.base, C, "0.3.0")
    world.prepare()
    world.gates("--live")
    assert world.publish() == 1 and "the owner's yes" in capsys.readouterr().err
    assert world.publish("--yes", "yes, go public (2026-12-29)") == 0
    assert world.main("list", "--public", "--out", str(world.tmp / "l.json")) == 0
    release(world.base, C, "0.4.0")
    ship(world, "third")   # after the first, a passing set ships on its own


def test_visibility_not_known_counts_as_public(world, capsys):
    world.prepare()
    world.gates("--live")
    world.gh.private = None
    assert world.publish() == 1 and "the owner's yes" in capsys.readouterr().err


def test_list_needs_sets_with_notes(world, capsys):
    out = world.tmp / "l.json"
    assert world.main("list", "--out", str(out)) == 3 and not out.exists()
    ship(world)
    (world.sets / "2026.12.1.notes.json").unlink()
    assert world.main("list", "--out", str(out)) == 1 and "no notes file" in capsys.readouterr().err
    (world.sets / "2026.12.1.notes.json").write_text('{"notes": {"other": "x"}, "security": false}')
    assert world.main("list", "--out", str(out)) == 1 and "refused by the console" in capsys.readouterr().err


def test_gates_without_a_candidate(world, capsys):
    assert world.gates() == 2 and "run prepare first" in capsys.readouterr().err


# ------------------------------------------------------------------ changelogs


LOG = """# Changelog

## Unreleased

### Added

- Not out yet.

## [0.8.0] (2026-12-28)

### Added

- A `cost` line on [every bucket](docs/x.md),
  with its month.

### Fixed

- Security fix: a shared link now **says so**.

## 0.7.1 (2026-12-20)

### Fixed

- A small thing.

## 0.7.0 (2026-12-15)

- Old style, no heading.
"""


def test_entries_take_every_version_since_the_set_before():
    got = rc.entries(LOG, "0.7.0", "0.8.0")
    assert [k for k, _ in got] == ["Added", "Fixed", "Fixed"]
    assert rc.note(got) == ("Added: A cost line on every bucket, with its month. Fixed: Security fix: a shared link now "
                            "says so. Fixed: A small thing.")
    assert len(rc.entries(LOG, None, "0.8.0")) == 2   # a first set: that version only


@pytest.mark.parametrize("text,upto,why", [
    (LOG, "0.9.0", "no section for 0.9.0"),
    (LOG, "0.7.0", "no entry under"),
    ("## 1.0.0\n\n### Fixed\n\n- It works (In" "let job x).\n", "1.0.0", "jobs or tests"),
    ("## 1.0.0\n\n### Fixed\n\n- It works,\n  12 tests.\n", "1.0.0", "jobs or tests"),
])
def test_entries_refused(text, upto, why):
    with pytest.raises(ValueError, match=why):
        rc.entries(text, None, upto)


def test_notes_are_cut_at_an_entry():
    long = rc.note([("Fixed", "x" * 250)] * 4)
    assert len(long) <= rc.NOTE_LIMIT and long.count("Fixed") == 2 and long.endswith("And 2 more in the changelog.")
    one = rc.note([("Added", "y" * 900)])
    assert len(one) == rc.NOTE_LIMIT and one.endswith("…")


def test_changelog_gate_and_the_security_mark(world):
    release(world.base, S, "0.8.0", deps=[f"{K}>=0.6"], kit=("0.6.1", world.kit), log="Nothing written down.\n")
    world.prepare()
    world.gates("--only", "6")
    g = json.loads((world.work / "candidate.json").read_text())["gates"]["6"]
    assert g["passed"] is False and g["detail"].startswith(f"{S}: no entry")
    release(world.base, S, "0.9.0", deps=[f"{K}>=0.6"], kit=("0.6.1", world.kit),
            log="### Fixed\n\n- Security fix: a link.\n")
    ship(world, "fixed")
    assert json.loads((world.sets / "2026.12.1.notes.json").read_text())["security"] is True


# ------------------------------------------------------------------ GitHub, git and the pieces around it


def github(tmp_path, monkeypatch, answers):
    token = tmp_path / "read.token"
    token.write_text("made-up\n")
    token.chmod(0o600)
    monkeypatch.setenv("TW_FI_GITHUB_TOKEN_FILE", str(token))

    def opener(req, timeout):
        assert req.get_method() == "GET" and req.get_header("Authorization") == "Bearer made-up"
        got = answers[req.full_url.removeprefix(rc.github_read.API)]
        if isinstance(got, int):
            raise urllib.error.HTTPError(req.full_url, got, "no", {}, None)
        if isinstance(got, Exception):
            raise got
        return io.BytesIO(got if isinstance(got, bytes) else json.dumps(got).encode())
    return rc.GitHub("example", opener)


def test_download_reads_the_release_file(tmp_path, monkeypatch):
    digest = hashlib.sha256(b"bytes").hexdigest()
    asset = {"name": "f.tar", "url": f"{rc.github_read.API}/repos/example/p/releases/assets/1", "digest": f"sha256:{digest}"}
    answers = {"/repos/example/p/releases/tags/v1.0.0": {"assets": [asset]}, "/repos/example/p/releases/assets/1": b"bytes"}
    gh = github(tmp_path, monkeypatch, answers)
    assert gh.download("p", "1.0.0", "f.tar", tmp_path / "f") == digest and (tmp_path / "f").read_bytes() == b"bytes"
    with pytest.raises(rc.Stop, match="carries no file g.tar"):
        gh.download("p", "1.0.0", "g.tar", tmp_path / "g")
    answers["/repos/example/p/releases/assets/1"] = b"other"
    with pytest.raises(rc.Stop, match="does not match the checksum"):
        gh.download("p", "1.0.0", "f.tar", tmp_path / "f")


@pytest.mark.parametrize("answer,why", [(404, "may the read token see it"), (500, "answered 500"),
                                        (TimeoutError(), "did not answer"), (b"<html>", "not JSON")])
def test_github_failures_in_plain_words(tmp_path, monkeypatch, answer, why):
    with pytest.raises(rc.Stop, match=why):
        github(tmp_path, monkeypatch, {"/repos/example/p": answer}).get("p")


def test_a_read_that_fails_is_said_in_one_sentence(world, capsys):
    def github(owner):
        raise rc.github_read.ReadError("the GitHub read token file can be read by others")
    assert rc.main(["prepare", "--work", str(world.work)], github=github, today=TODAY) == 2
    assert capsys.readouterr().err == "Stopped: the GitHub read token file can be read by others\n"


@pytest.mark.parametrize("url", ["git" "@github.com:example/tidewater-console.git", "https://github.com/example/tidewater-console"])
def test_origin(monkeypatch, url):
    monkeypatch.setattr(rc, "git", lambda *a, **k: url)
    owner, address = rc.origin()
    assert owner == "example" and address.format(part=S) == url.removesuffix(".git").replace(C, S) + ".git"
    monkeypatch.setattr(rc, "git", lambda *a, **k: "https://github.com/example/other.git")
    with pytest.raises(rc.Stop):
        rc.origin()


def test_run_gives_the_exit_code_and_keeps_the_output(tmp_path):
    log = tmp_path / "x.log"
    assert rc.run(["sh", "-c", "echo $A; exit 3"], env={"A": "seen"}, log=log) == 3 and log.read_text() == "seen\n"


def test_parts_and_workflows_agree():
    """The console's release file, the paths that publish, and the files a release carries, named in three places."""
    parts = json.loads((ROOT / "releases" / "parts.json").read_text())
    assert set(parts) >= {C, K, S}
    build = (ROOT / ".github/workflows/image-release.yml").read_text()
    assert parts[C]["file"].replace("{version}", "$V") in build and "--prerelease" in build
    publish = (ROOT / ".github/workflows/release-set.yml").read_text()
    assert 'paths: ["releases/sets/2*.json"]' in publish and "sets.json plugins.json" in publish
    for doc in rc.published(ROOT / "releases" / "sets"):   # every set in this repository is one the list takes
        rc.build_list([doc], {}, ROOT / "releases" / "sets")
