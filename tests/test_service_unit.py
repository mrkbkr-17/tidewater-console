"""The memory limit of the installed console: the numbers in pyproject.toml, which the toolkit's tw-deb writes into the service
unit when scripts/deb.sh builds the package. Nothing is built or installed here."""

from __future__ import annotations

import re
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SETTLES = 110   # MB, what the console settles at on a long run (the status notes, test build 10)
BUSIEST = 519 + 128   # MB, the most seen, five tools and 50 browsers, with an owner's sign-in on top
WIDEST = 24   # MB between the two numbers; 384 apart, a stand-in stood still for four minutes and was not started again
MEMORY = tomllib.loads((ROOT / "pyproject.toml").read_text())["tool"]["tidewater"]["deb"]["memory"]


def mb(size: str) -> int:
    number, unit = re.fullmatch(r"([1-9][0-9]*)([MG])", size).groups()
    return int(number) * (1024 if unit == "G" else 1)


def test_the_limit_leaves_clear_room_over_normal_use():
    assert set(MEMORY) == {"high", "max"}
    assert mb(MEMORY["high"]) > BUSIEST and mb(MEMORY["high"]) >= 6 * SETTLES


def test_the_two_numbers_are_close_together_so_a_console_that_runs_away_is_started_again():
    assert 0 < mb(MEMORY["max"]) - mb(MEMORY["high"]) <= WIDEST


def test_the_package_build_leaves_the_limit_to_the_toolkit():
    build = (ROOT / "scripts/deb.sh").read_text()
    assert 'uvx --quiet --from "$KIT" tw-deb build' in build and "deb_unit" not in build


def test_the_admin_notes_give_the_same_numbers():
    notes = (ROOT / "docs/apt.md").read_text()
    assert f"{mb(MEMORY['high'])} MB (`MemoryHigh`)" in notes and f"{mb(MEMORY['max'])} MB (`MemoryMax`)" in notes
    assert "sudo systemctl edit tidewater-console" in notes
