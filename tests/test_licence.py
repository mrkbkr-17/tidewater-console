"""The licence is the same everywhere, word for word the published one, and no real package goes out before it names its owner."""

from __future__ import annotations

import hashlib
import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "releases"))
import apt_repo  # noqa: E402

ID = "FSL-1.1-ALv2"
# The template of https://fsl.software as fetched on 2026-12-28.
TEMPLATE = "36b6082235c0a2105174927fc57cc6ae9c41f45a08af2bdcaee18a8dace56177"
OWNER = "${licensor name}"


def text(rel):
    return (ROOT / rel).read_text(encoding="utf-8")


def test_only_the_year_and_the_owner_differ_from_the_published_text():
    published = re.sub(r"^Copyright 2026 .+$", "Copyright ${year} ${licensor name}", text("LICENSE"), count=1, flags=re.M)
    assert hashlib.sha256(published.encode()).hexdigest() == TEMPLATE


def test_the_python_package_says_it():
    assert tomllib.loads(text("pyproject.toml"))["project"]["license"] == ID


@pytest.mark.parametrize("folder", ["web", "web/e2e", "freshinstall/check"])
def test_the_npm_packages_and_their_lock_files_say_it(folder):
    assert json.loads(text(f"{folder}/package.json"))["license"] == ID
    assert json.loads(text(f"{folder}/package-lock.json"))["packages"][""]["license"] == ID


def test_the_image_says_it():
    assert f'org.opencontainers.image.licenses="{ID}"' in text("Dockerfile")


def test_the_sets_package_carries_the_whole_text():
    said = apt_repo.copyright_file()
    body = said.split(f"License: {ID}\n", 1)[1].splitlines()
    assert all(line.startswith(" ") for line in body)   # an empty line would end the licence there
    assert ["" if line == " ." else line[1:] for line in body] == text("LICENSE").splitlines()


def test_the_owner_is_named_with_the_same_line_everywhere():
    line = re.search(r"^Copyright 2026 .+$", text("LICENSE"), re.M)[0]   # never written here: a test is searched for names too
    assert text("NOTICE").splitlines()[1] == line and OWNER not in line
    assert f"\nCopyright:\n {line}\nLicense: {ID}\n" in apt_repo.copyright_file()


@pytest.mark.parametrize(("owner", "code"), [(OWNER, 1), ("Made Up Ltd", 0)])
def test_a_licence_without_an_owner_is_refused(tmp_path, owner, code):
    licence = tmp_path / "LICENSE"
    licence.write_text(f"Copyright 2026 {owner}\n", encoding="utf-8")
    done = subprocess.run([sys.executable, str(ROOT / "scripts/licence_owner.py"), str(licence)], capture_output=True, text=True, check=False)
    assert done.returncode == code and (OWNER in done.stderr) == bool(code)


def test_only_a_try_is_built_without_that_check():
    assert 'if [ -z "$TRY" ]; then python3 "$work/scripts/licence_owner.py" "$work/LICENSE"; fi' in text("scripts/deb.sh")
    assert "python3 scripts/licence_owner.py LICENSE\n" in text(".github/workflows/image-release.yml")
