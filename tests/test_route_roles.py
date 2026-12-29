"""Every address of the console is asked as four people (scripts/route_roles.py): none is open without a reason,
and somebody of the group for users gets their own page's addresses and nothing else."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.end_user_services

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import route_roles as table  # noqa: E402
from tidewater_console import end_user_api  # noqa: E402
from tidewater_console.firstrun import kdf  # noqa: E402

THEIR_OWN = {("GET", "/api/v1/me"), ("GET", "/api/v1/end-user-services"), ("GET", "/api/v1/end-user-services/kept"),
             ("POST", "/api/v1/end-user-services/kept/{what}")}


@pytest.fixture(autouse=True)
def quick_hashes(monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)


def test_no_address_of_the_console_is_open_without_a_reason(tmp_path):
    found = table.answers(tmp_path)
    assert len(found) > 150 and table.unexplained(found, table.OPEN) == []
    assert set(table.OPEN) <= set(found), "a reason for an address that is gone"
    assert {k for k, got in found.items() if k not in table.OPEN and table.let_in(got[table.USER])} == THEIR_OWN
    some = next(iter(THEIR_OWN))
    assert table.unexplained({some: {table.NOBODY: found[some][table.USER]}}, table.OPEN) == [some]  # it would be noticed


@pytest.mark.parametrize("caller", table.CALLERS)
def test_a_browser_cannot_use_the_apps_own_door(tmp_path, caller):
    console = table.Console(tmp_path)
    for method, call in end_user_api.CALLS:
        r = console.ask(caller, method, end_user_api.BASE + table.address(call), json=None if method == "GET" else {})
        assert (r.status_code, r.json()["reason"]) == (401, "app-key"), call
