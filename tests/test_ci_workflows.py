"""CI may skip a push only when it changes nothing but the status, decisions and handoff notes, and the release workflow builds its
packages with the toolkit commit that pyproject.toml names. Read as text: the test pins have no YAML reader.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import textwrap
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / ".github" / "workflows"
NOTES = ["docs/status.md", "docs/decisions.md", "docs/handoff/**"]


def code(text: str) -> str:
    return "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("#"))


def ignored(text: str) -> list[list[str]]:
    """Every paths-ignore list; one written any other way than on one line, in double quotes, is refused."""
    lists = re.findall(r"^ +paths-ignore: (\[.*\])$", code(text), re.MULTILINE)
    assert len(lists) == code(text).count("paths-ignore"), "write paths-ignore as one line: [\"a\", \"b\"]"
    return [json.loads(x) for x in lists]


def test_only_the_three_notes_are_ever_skipped():
    files = sorted(p for p in WORKFLOWS.iterdir() if p.suffix in {".yml", ".yaml"})
    assert files
    for f in files:
        text = f.read_text(encoding="utf-8")
        for paths in ignored(text):
            assert set(paths) <= set(NOTES), f"{f.name} skips more than the notes: {sorted(set(paths) - set(NOTES))}"


def test_ci_runs_on_releases_and_weekly_and_skips_the_notes():
    text = (WORKFLOWS / "ci.yml").read_text(encoding="utf-8")
    assert ignored(text) == [NOTES]
    trigger = code(text).split("\non:\n")[1].split("\npermissions:")[0]
    assert re.findall(r"^  (\w+):", trigger, re.MULTILINE) == ["push", "schedule", "workflow_dispatch"]
    # A save to main or a pull request starts no run (each minute is charged); a release branch still runs everything, and so does Monday.
    assert "    branches: ['release/**']\n" in trigger and re.search(r'- cron: "\d+ \d+ \* \* [0-6]"', trigger)
    assert "run: scripts/check.sh" in text and 'python: ["3.12", "3.14"]' in text   # what a run checks is whole


def command_of(step: str) -> str:
    """What a step of the release workflow runs."""
    text = (WORKFLOWS / "image-release.yml").read_text(encoding="utf-8")
    return textwrap.dedent(text.split(f"      - name: {step}\n")[1].split("\n      - ")[0].split("        run: |\n")[1])


def toolkit_commit(tmp_path: Path, pyproject: str) -> tuple[int, str, str]:
    """The release workflow's own command, run as GitHub runs it (bash -e) on this pyproject.toml: exit code, output, what it hands on."""
    command = command_of("The toolkit commit pyproject.toml names")
    (tmp_path / "console").mkdir(parents=True)
    (tmp_path / "console" / "pyproject.toml").write_text(pyproject, encoding="utf-8")
    handed = tmp_path / "output"
    handed.touch()
    done = subprocess.run(["bash", "-e", "-c", command], cwd=tmp_path, env={"PATH": "/usr/bin:/bin", "GITHUB_OUTPUT": str(handed)},
                          capture_output=True, text=True)
    return done.returncode, done.stdout, handed.read_text(encoding="utf-8")


def test_the_packages_are_built_with_the_toolkit_commit_pyproject_names(tmp_path):
    pyproject = (ROOT / "pyproject.toml").read_text(encoding="utf-8")
    named = tomllib.loads(pyproject)["tool"]["uv"]["sources"]["tidewater-toolkit"]["rev"]
    assert re.fullmatch(r"[0-9a-f]{40}", named)
    assert toolkit_commit(tmp_path, pyproject) == (0, "", f"rev={named}\n")
    assert "          ref: ${{ steps.rev.outputs.rev }}\n" in (WORKFLOWS / "image-release.yml").read_text(encoding="utf-8")
    line, = re.findall(r"^KIT_REV=.*$", (ROOT / "scripts" / "deb.sh").read_text(encoding="utf-8"), re.MULTILINE)
    said = subprocess.run(["bash", "-c", line + '\nprintf %s "$KIT_REV"'], env={"PATH": "/usr/bin:/bin", "ROOT": str(ROOT)},
                          capture_output=True, text=True, check=True).stdout
    assert said == named


@pytest.mark.parametrize("revs", [[], [""], ["main"], ["v0.8.4"], ["25b6b5fb"], ["a" * 41], ["a" * 40, "b" * 40]],
                         ids=["no line", "empty", "a branch", "a tag", "short", "too long", "two lines"])
def test_the_release_workflow_stops_when_pyproject_names_no_full_commit(tmp_path, revs):
    code, said, handed = toolkit_commit(tmp_path, "".join(f'tidewater-toolkit = {{ git = "x", rev = "{r}" }}\n' for r in revs))
    assert code == 1 and handed == ""
    assert said.startswith("::error ") and "does not name one full toolkit commit" in said


@pytest.mark.parametrize("line, code", [("TRY=", 0), ('TRY=""', 0), ("TRY=try6", 1), ("", 1)])
def test_a_release_tag_never_builds_a_test_build(tmp_path, line, code):
    (tmp_path / "scripts").mkdir()
    (tmp_path / "tidewater_console").mkdir()
    (tmp_path / "scripts/deb.sh").write_text(f"REVISION=1\n{line}\n")
    for file in ("LICENSE", "scripts/licence_owner.py"):   # the same step asks that the licence names its owner
        (tmp_path / file).write_text((ROOT / file).read_text(encoding="utf-8"), encoding="utf-8")
    (tmp_path / "pyproject.toml").write_text('[project]\nversion = "1.2.3"\n')
    (tmp_path / "tidewater_console/__init__.py").write_text('__version__ = "1.2.3"\n')
    done = subprocess.run(["bash", "-e", "-c", command_of("The tag matches the version")], cwd=tmp_path, capture_output=True, text=True,
                          env={"PATH": os.environ["PATH"], "GITHUB_REF_NAME": "v1.2.3", "GITHUB_OUTPUT": str(tmp_path / "output")})
    assert done.returncode == code, done.stdout + done.stderr
    assert ("a test build" in done.stdout) == bool(code)


@pytest.mark.parametrize("names, code", [("Kite Ledger\nlamp_gateway", 0), ("", 1)])
def test_the_packages_are_built_only_with_the_list_of_private_names(tmp_path, names, code):
    done = subprocess.run(["bash", "-e", "-c", command_of("The list of private names")], capture_output=True, text=True,
                          env={"PATH": os.environ["PATH"], "PRIVATE_NAMES": names, "RUNNER_TEMP": str(tmp_path)})
    kept = tmp_path / "private-names.txt"
    assert done.returncode == code and "Kite" not in done.stdout
    assert (kept.read_text() if kept.exists() else "") == (names + "\n" if names else "")
    build = (WORKFLOWS / "image-release.yml").read_text(encoding="utf-8").split("- name: Build, check and attach\n")[1]
    assert "TIDEWATER_PRIVATE_NAMES: ${{ runner.temp }}/private-names.txt" in build
