"""What the console's package says tools can ask of it (docs/console-plugins.md, section 8b): the number in pyproject.toml, the
line nfpm is given and the document say the same. Offline, with a stand-in for nfpm; no package is built."""

from __future__ import annotations

import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NUMBER = tomllib.loads((ROOT / "pyproject.toml").read_text())["tool"]["tidewater-console"]["tools"]
LINE = f"tidewater-console-tools (= {NUMBER})"


def nfpm(tmp_path: Path, config: str) -> tuple[subprocess.CompletedProcess[str], Path, Path]:
    """The script run with a stand-in nfpm that keeps the arguments it got."""
    given, seen, stand_in = tmp_path / "nfpm.yaml", tmp_path / "seen", tmp_path / "nfpm"
    given.write_text(config)
    stand_in.write_text(f'#!/bin/sh\nprintf "%s\\n" "$@" > "{seen}"\n')
    stand_in.chmod(0o755)
    r = subprocess.run([sys.executable, str(ROOT / "scripts/nfpm_provides.py"), str(stand_in), "package", "--config", str(given),
                        "--packager", "deb"], capture_output=True, text=True, check=False)
    return r, given, seen


def test_the_package_gets_the_line_and_nothing_else_changes(tmp_path):
    r, given, seen = nfpm(tmp_path, 'name: "tidewater-console"\ndeb:\n  compression: xz\n')
    assert r.returncode == 0, r.stderr
    assert given.read_text() == f'name: "tidewater-console"\ndeb:\n  compression: xz\nprovides: {json.dumps([LINE])}\n'
    assert seen.read_text().splitlines() == ["package", "--config", str(given), "--packager", "deb"]


def test_a_try_package_is_lower_than_the_release(tmp_path, monkeypatch):
    monkeypatch.setenv("TIDEWATER_DEB_TRY", "try1")
    r, given, _ = nfpm(tmp_path, 'name: "tidewater-console"\nversion: "0.4.0"\nrelease: "1"\n')
    assert r.returncode == 0, r.stderr
    assert 'version: "0.4.0~try1"\nrelease: "1"\n' in given.read_text()
    for word, config in (("try 1", 'version: "0.4.0"\n'), ("try1", "name: x\n")):
        monkeypatch.setenv("TIDEWATER_DEB_TRY", word)
        r, given, seen = nfpm(tmp_path, config)
        assert r.returncode != 0 and "version" in r.stderr


def test_a_provides_from_the_toolkit_is_not_written_over(tmp_path):
    r, given, seen = nfpm(tmp_path, 'name: x\nprovides: ["y"]\n')
    assert r.returncode != 0 and "Provides" in r.stderr
    assert not seen.exists() and given.read_text() == 'name: x\nprovides: ["y"]\n'


def test_the_build_uses_it():
    text = (ROOT / "scripts/deb.sh").read_text()
    assert "scripts/nfpm_provides.py" in text and '--nfpm "$work/nfpm-provides"' in text


def test_the_document_says_the_same_number():
    text = (ROOT / "docs/console-plugins.md").read_text()
    part = text[text.index("\n## 8b."):text.index("\n### Registration")]
    assert f"`Provides: {LINE}`" in part
    rows = [int(n) for n in re.findall(r"(?m)^ *\| (\d+) \|", part)]
    assert rows == list(range(1, NUMBER + 1))   # a row for every number, the package's own last
