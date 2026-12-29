"""What every address of the console answers to somebody who is not signed in, somebody of the group for users, an admin by AWS, the
admin account, and somebody signed in without a role, held word for word in guard-answers.json. "Sign in first." and "are you an admin" are asked in one place (guard.py), so a
change there reaches every address at once: this shows which.

Of an answer that lets somebody in only the status is held, of a refusal the words too. When an answer is meant to change:

    python tests/test_guard_answers.py > tests/guard-answers.json
"""

from __future__ import annotations

import json
import sys
import tempfile
from pathlib import Path
from typing import Any

import pytest

pytestmark = pytest.mark.end_user_services

sys.path[:0] = [str(Path(__file__).resolve().parents[1] / "scripts")]
import route_roles as table  # noqa: E402
from tidewater_console import end_user_services  # noqa: E402
from tidewater_console.firstrun import kdf  # noqa: E402

HELD = Path(__file__).with_name("guard-answers.json")
NO_ROLE = "no role"


class Open(table.Console):
    """The same console with End user services off and its door held open for somebody without a role. With it on, they are stopped
    before any address is reached (app.py, one_page_only), and what each address says by itself would not show."""

    def end_user_services(self, *args: Any, **kw: Any) -> None:
        """Left off."""

    def __init__(self, folder: Path) -> None:
        super().__init__(folder)
        self.app.state.people.lands = lambda groups, on: "console"


def said(answer: Any) -> list[Any]:
    """The status, and the body of a refusal in JSON. A small page in HTML has a key of its own in it, so it is not held."""
    if answer.status_code < 400 or "json" not in answer.headers.get("content-type", ""):
        return [answer.status_code]
    return [answer.status_code, answer.json()]


def now(folder: Path) -> dict[str, dict[str, list[Any]]]:
    """{"GET /address": {caller: what it got}}, for every address of the running console."""
    found = table.answers(folder)
    (own := folder / "open").mkdir()
    console = Open(own)
    without: dict[tuple[str, str], dict[str, Any]] = {}
    table.ask_all(console, table.USER, table.routes(console.app), without)
    for k, got in without.items():
        found.setdefault(k, {})[NO_ROLE] = got[table.USER]
    return {f"{method} {route}": {caller: said(a) for caller, a in got.items()} for (method, route), got in sorted(found.items())}


def test_every_address_answers_each_caller_as_before(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes: made-up people only
    held, got = json.loads(HELD.read_text(encoding="utf-8")), now(tmp_path)
    assert set(got) == set(held), "a new address, or one that is gone: make the file again (on top of this one)"
    assert {k: v for k, v in got.items() if v != held[k]} == {}


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as made, pytest.MonkeyPatch.context() as patch:
        patch.setattr(kdf, "N", 2 ** 10)
        patch.setattr(end_user_services, "OFFERED", True)  # as the mark does in a test
        print(json.dumps(now(Path(made)), indent=1, ensure_ascii=False))
