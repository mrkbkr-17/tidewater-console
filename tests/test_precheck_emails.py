"""The check before each save (scripts/precheck.py): only the addresses meant to be public pass, and what git add took is read too."""

import importlib.util
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("precheck", ROOT / "scripts" / "precheck.py")
precheck = importlib.util.module_from_spec(spec)
spec.loader.exec_module(precheck)


def _repo(tmp_path, text):
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    (tmp_path / "pyproject.toml").write_text(text)
    return tmp_path


def test_the_two_public_addresses_are_let_through(tmp_path):
    repo = _repo(tmp_path, 'maintainer = "Tidewater <packages@tidewater.tools>"\nbugs = "bugs@tidewater.tools"\n')
    assert precheck.problems(repo) == []


def test_any_other_address_is_still_found(tmp_path):
    other = "someone" + "@" + "tidewater.tools"   # built here so this file passes the check itself
    repo = _repo(tmp_path, f'maintainer = "Someone <{other}>"\n')
    assert any("email" in p for p in precheck.problems(repo))


TOKEN = "ghp" + "_" + "a1B2" * 9   # built here so this file passes the check itself


def test_a_secret_git_add_took_is_found_though_the_file_was_corrected_since(tmp_path):
    repo = _repo(tmp_path, f"x = 1\n{TOKEN}\n")
    subprocess.run(["git", "add", "."], cwd=repo, check=True)
    (repo / "pyproject.toml").write_text("x = 1\n")
    assert precheck.problems(repo) == ["pyproject.toml:2 holds a GitHub token, in the version marked for saving (git add)"]
    subprocess.run(["git", "add", "."], cwd=repo, check=True)
    assert precheck.problems(repo) == []


def test_a_text_too_large_to_search_does_not_pass_and_a_picture_does(tmp_path):
    repo = _repo(tmp_path, "x = 1\n")
    (repo / "picture.png").write_bytes(b"\0" + b"x" * precheck.MAX_BYTES)
    assert precheck.problems(repo) == []
    (repo / "big.txt").write_bytes(b"x" * (precheck.MAX_BYTES + 1))
    assert precheck.problems(repo) == ["big.txt is too large to search (over 2,000,000 bytes)"]


def test_an_aws_secret_key_is_found(tmp_path):
    repo = _repo(tmp_path, "aws_secret_access_key = " + "wJalrXUtnFEMI/K7MDENG/bPxRfiCY" + "EXAMPLEKEY\n")
    assert precheck.problems(repo) == ["pyproject.toml:1 holds an AWS secret access key"]
