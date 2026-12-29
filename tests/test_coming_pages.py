"""The pages the console brings for tools that aren't out yet (tidewater_console/coming_pages, made by scripts/coming_pages.py).
Offline: the real files, with apt's package list written here."""

from __future__ import annotations

import json
import tomllib

import pytest

from test_tool_pages import SHA, Computer, field, png
from test_tool_ready import LISTED
from tidewater_console import apt, catalog, tool_pages, tool_ready
from tidewater_toolkit.tool_page import picture_matches

NINE = ("ec2", "redshift", "ledger", "athena", "rds", "lambda", "glue", "cloudtrail", "bedrock")


@pytest.fixture()
def release(tmp_path, monkeypatch):
    """The first release: its package list was read and has S3 alone."""
    computer = Computer(tmp_path, monkeypatch)
    computer.update(s3=("0.8.0-1", field("0.8.0-1", "tidewater-s3")))
    monkeypatch.setattr(tool_ready, "missing", lambda packages: set(packages) - set(computer.fields))
    computer.pages = tool_pages.ToolPages(catalog.load, True, computer.folder, computer.places, computer.get)
    return computer


def test_the_folder_has_these_nine():
    assert {p.name for p in tool_pages.COMING_PAGES.iterdir()} == set(NINE)


@pytest.mark.parametrize("tool", NINE)
def test_a_coming_tool_has_its_page_and_three_pictures_and_nothing_is_fetched(release, tool):
    got = release.pages.view(tool)
    assert got["state"] == "ready" and got["page"]["name"].startswith("Tidewater ")
    folder = tool_pages.COMING_PAGES / tool
    shots = json.loads((folder / "page.json").read_text())["shots"]
    assert len(shots) == 3 == len(got["page"]["shots"]) and len(list(folder.glob("*.png"))) == 3
    for shot, shown in zip(shots, got["page"]["shots"], strict=True):
        assert shown["src"] == f"/api/v1/tool-pages/{tool}/{shot['sha256']}.png"
        assert picture_matches(release.pages.picture(tool, shot["sha256"]), shot)
    assert release.pages.picture(tool, "0" * 64) is None
    assert release.got == [] and not list(release.folder.rglob("*.png"))


def test_a_page_in_the_package_list_wins(release):
    release.update(s3=("0.8.0-1", ""), ec2=("1.0-1", field("1.0-1", "tidewater-ec2")))
    release.files["https://apt.example.test/pages/tidewater-ec2/1.0-1/kite-0.png"] = png()
    assert release.pages.view("ec2")["page"]["title"] == "Fly them all" and release.pages.picture("ec2", SHA) == png()


def test_a_tool_that_is_out_without_a_page_does_not_get_the_old_one(release):
    release.update(s3=("0.8.0-1", ""), ec2=("1.0-1", ""))
    assert release.pages.view("ec2") == {"state": "none"}


def test_a_list_that_was_never_read_still_says_so(release, monkeypatch):
    monkeypatch.setattr(tool_ready, "missing", lambda packages: set())
    release.update()
    assert release.pages.view("ec2") == {"state": "unread"}


def test_a_coming_tool_has_no_version(monkeypatch):
    monkeypatch.setattr(apt, "ask", lambda *a: LISTED)
    versions = {e["id"]: e["version"] for e in tool_ready.Ready(catalog.load, True).tools()}
    assert versions["s3"] and not any(versions[t] for t in NINE)


def test_the_pages_go_into_the_package():
    root = tool_pages.COMING_PAGES.parent.parent
    assert "coming_pages/**/*" in tomllib.loads((root / "pyproject.toml").read_text())["tool"]["setuptools"]["package-data"]["tidewater_console"]
