"""The README's Upgrading section and SECURITY.md stay true: apt's one line, links lead somewhere, and no personal
address is given as the way to report. Offline: reads files."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from tidewater_console import apt

ROOT = Path(__file__).resolve().parents[1]


def text(rel: str) -> str:
    return (ROOT / rel).read_text(encoding="utf-8")


def upgrading(rel: str = "README.md") -> str:
    return text(rel).split("\n## Upgrading\n", 1)[1].split("\n## ", 1)[0]


def anchors(file: Path) -> set[str]:
    heads = re.findall(r"^#+ (.+)$", file.read_text(encoding="utf-8"), re.M)
    return {re.sub(r"[^\w\- ]", "", h.lower()).replace(" ", "-") for h in heads}


def test_the_readme_upgrades_with_apts_one_line():
    body = upgrading()
    assert apt.UPDATE in body and "tidewater-console update" not in body and "Docker" not in body


@pytest.mark.parametrize("rel,body", [("SECURITY.md", text("SECURITY.md"))])
def test_links_lead_somewhere(rel, body):
    links = re.findall(r"\]\(([^)]+)\)", body)
    assert links
    for link in links:
        path, _, anchor = link.partition("#")
        file = (ROOT / rel).parent / path   # a link is read from the folder of the file it is in
        assert file.is_file(), f"{rel} links to {path}, which is not there"
        assert not anchor or anchor in anchors(file), f"{rel} links to {link}: no such heading"


def test_security_says_how_to_report_and_gives_no_address():
    body = text("SECURITY.md")
    assert "Report a vulnerability" in body and "## What we promise" in body
    assert not re.search(r"[\w.+-]+@[\w-]+\.\w+", body)
