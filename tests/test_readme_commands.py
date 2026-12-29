"""The install and check commands in README.md and the docs stay runnable as written:
every script, folder, option, image and pin they name is there and
agrees with the files that use it. Offline: reads files only; the commands themselves were run on a clean copy and
the fresh-install test runs the README's marked steps (freshinstall/)."""

from __future__ import annotations

import json
import os
import re
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SOURCE = "docs/from-source.md"   # the commands for a copy of the repository; the README is the package's own
DOCS = ["README.md", "CONTRIBUTING.md", "docs/settings.md", SOURCE, "freshinstall/README.md", "docs/sign-in.md", "CLAUDE.md"]


def text(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def blocks(rel: str) -> list[str]:
    """Command lines of a Markdown file: fenced blocks, and blocks indented four spaces after a blank line."""
    out, fence, prev_blank, indented = [], False, True, False
    for line in text(rel).splitlines():
        if line.startswith("```"):
            fence, prev_blank = not fence, False
            continue
        if fence:
            out.append(line.strip())
            continue
        indented = line.startswith("    ") and bool(line.strip()) and (prev_blank or indented)
        if indented:
            out.append(line.strip())
        prev_blank = not line.strip()
    return [x for x in out if x]


def readme_cmd(rel: str, needle: str) -> str:
    found = [b for b in blocks(rel) if needle in b]
    assert found, f"{rel} has no command with {needle!r}"
    return found[0]


@pytest.mark.parametrize("rel", DOCS)
def test_every_script_a_doc_names_is_there_and_runs(rel):
    named = set(re.findall(r"(?<![\w/.])((?:scripts|freshinstall|hooks)/[\w./-]+\.(?:sh|py|mjs))", text(rel)))
    for p in named:
        f = ROOT / p
        assert f.is_file(), f"{rel} names {p}, which is not there"
        if f.suffix == ".sh":
            assert os.access(f, os.X_OK), f"{p} is not executable"


@pytest.mark.parametrize("rel", [SOURCE, "CLAUDE.md"])
def test_the_hooks_path_folder_has_a_pre_commit_hook_that_runs_the_check(rel):
    paths = re.findall(r"core\.hooksPath (\S+?)`?\s", text(rel))
    assert paths, f"{rel} does not say how to turn the hook on"
    for p in paths:
        hook = ROOT / p / "pre-commit"
        assert hook.is_file() and os.access(hook, os.X_OK), f"{rel}: {p}/pre-commit is not there or not executable"
        assert "scripts/check.sh" in hook.read_text()


def test_what_contributing_asks_for_is_there():
    said = text("CONTRIBUTING.md")
    assert "`scripts/check.sh --quick`" in said and (ROOT / "scripts/check.sh").is_file()
    assert (ROOT / "CONTRIBUTOR-AGREEMENT.md").is_file() and all((ROOT / t).is_file() for t in re.findall(r"\]\(([^)]+)\)", said))


def test_the_sentence_that_agrees_is_the_same_on_every_page():
    agree = "I have read the contributor agreement, version 1, and I agree to it."
    assert all(agree in text(page) for page in ("CONTRIBUTING.md", "CONTRIBUTOR-AGREEMENT.md", ".github/PULL_REQUEST_TEMPLATE.md"))


def test_both_checks_look_at_the_types_of_the_browser_tests():
    quick, full = text("scripts/check.sh").split("  exit 0\nfi\n", 1)
    assert "tsc -p e2e/tsconfig.json" in quick and 'in_web "$E2E_TYPES"' in quick and 'in_web "$E2E_TYPES"' in full


def test_the_sample_commands_match_the_package():
    # The image you build yourself is `local`, not a version: a release changes only the package's version, so a version
    # written here went stale with every release (0.2.0, 2026-12-21).
    build = readme_cmd(SOURCE, "docker build")
    run = readme_cmd(SOURCE, "docker run")
    assert build == "docker build -t tidewater-console:local ."
    assert run.endswith(" tidewater-console:local")
    from tidewater_console.settings import load
    port = load().port
    assert f"-p 127.0.0.1:{port}:{port}" in run and f"http://127.0.0.1:{port}/" in text(SOURCE)
    assert re.search(rf"EXPOSE {port}\b", text("Dockerfile"))
    start = readme_cmd(SOURCE, "python -m tidewater_console")
    assert start == "uv run --no-project --with-requirements requirements-dev.txt python -m tidewater_console"
    assert readme_cmd(SOURCE, "npm ci") == "(cd web && npm ci && npm run build)"
    assert json.loads(text("web/package.json"))["scripts"]["build"]


def test_node_is_the_same_everywhere():
    major = re.search(r"Node\.js (\d+)", text(SOURCE)).group(1)
    image = re.search(r"^FROM (node:\S+) AS web", text("Dockerfile"), re.M).group(1)
    assert image.startswith(f"node:{major}-")
    assert f'NODE_IMAGE="{image}"' in text("scripts/check.sh")


def kit_version() -> str:
    """The toolkit's version, as the lock file has it."""
    return next(x["version"] for x in tomllib.loads(text("uv.lock"))["package"] if x["name"] == "tidewater-toolkit")


def test_requirements_pins_are_pyprojects():
    p = tomllib.loads(text("pyproject.toml"))["project"]
    want = sorted(p["dependencies"] + p["optional-dependencies"]["dev"])
    got = sorted(l.strip() for l in text("requirements-dev.txt").splitlines() if l.strip() and not l.startswith("#"))
    # The toolkit comes from its repository, not from a package index: the same commit in both files and in the lock.
    kit = tomllib.loads(text("pyproject.toml"))["tool"]["uv"]["sources"]["tidewater-toolkit"]
    line = f"tidewater-toolkit @ git+{kit['git']}@{kit['rev']}"
    assert line in got and f"{kit['git']}?rev={kit['rev']}#{kit['rev']}" in text("uv.lock")
    got = sorted("tidewater-toolkit==" + kit_version() if x == line else x for x in got)
    assert got == want
    assert all(re.fullmatch(r"[\w.-]+==[\w.]+", x) for x in got), "every requirement is pinned exactly"


def test_the_browser_check_runs_in_the_runners_image():
    image = re.search(r'CHECK_IMAGE="\$\{TW_FI_CHECK_IMAGE:-([^}]+)\}"', text("freshinstall/run.sh")).group(1)
    cmd = readme_cmd("freshinstall/README.md", "docker run")
    assert f" {image} " in cmd and "node check.mjs" in cmd
    version = json.loads(text("freshinstall/check/package.json"))["dependencies"]["playwright"]
    assert f"playwright:v{version}-" in image
    lock = json.loads(text("freshinstall/check/package-lock.json"))
    assert lock["packages"]["node_modules/playwright"]["version"] == version
    host = readme_cmd("freshinstall/README.md", "npx playwright install")
    assert host.index("npx playwright install chromium") < host.index("node check.mjs"), "the browser is downloaded first"


def test_options_the_docs_give_are_read():
    run_sh = text("freshinstall/run.sh")
    for cmd in [b for b in blocks("freshinstall/README.md") if b.startswith("freshinstall/run.sh")]:
        for opt in re.findall(r"(--[a-z-]+)", cmd):
            assert re.search(rf"^\s+{opt}\)", run_sh, re.M), f"run.sh does not read {opt}"
    head = text("freshinstall/check/check.mjs").split("import ")[0]
    for cmd in [b for b in blocks("freshinstall/README.md") if "check.mjs" in b]:
        for opt in re.findall(r"check\.mjs((?: --[a-z-]+ \S+)*)", cmd)[0].split():
            if opt.startswith("--"):
                assert f"//   {opt} " in head, f"check.mjs does not list {opt}"


def test_what_the_commands_leave_is_not_saved():
    ignored = text(".gitignore").split()
    for p in ["web/node_modules/", "web/dist/", "freshinstall/check/node_modules/", "freshinstall/check/report/"]:
        assert p in ignored


# Pins npm marks deprecated (offline, so listed by hand when a clean install warns).
DEPRECATED = {"@testing-library/jest-dom": {"6.10.0"}}


@pytest.mark.parametrize("rel", ["web/package.json", "freshinstall/check/package.json"])
def test_no_deprecated_npm_pins(rel):
    pkg = json.loads(text(rel))
    for deps in (pkg.get("dependencies", {}), pkg.get("devDependencies", {})):
        for name, bad in DEPRECATED.items():
            assert deps.get(name) not in bad, f"{rel}: {name} {deps.get(name)} is deprecated on npm"
