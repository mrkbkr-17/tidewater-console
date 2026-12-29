"""Home's line for a tool that became ready to add (tidewater_console/tool_install/new_tools.py). Offline: apt's answers are written here,
the helper is a stand-in."""

from __future__ import annotations

import json

import pytest

from test_signin_choice import CHOICE
from test_tool_install import AT, until, world  # noqa: F401 - the console with the stand-in helper
from test_tool_ready import LISTED, NO_LIST
from tidewater_console import apt

SOURCE = "        500 https://apt.example.test stable/main amd64 Packages\n"


def ready(*tools: str) -> str:
    """apt's answer when these tools can be installed."""
    head = LISTED.split("tidewater-s3:")[0]
    return head + "".join(f"tidewater-{t}:\n  Installed: (none)\n  Candidate: 1.0-1\n  Version table:\n     1.0-1 500\n{SOURCE}" for t in tools)


class Home:
    """An admin's Home, on a console from apt whose first setup is over unless a test says otherwise."""

    def __init__(self, world, monkeypatch) -> None:  # noqa: F811
        self.world, self.answer = world, ready("s3")
        monkeypatch.setattr(apt, "installed", lambda *a: True)
        monkeypatch.setattr(apt, "version", lambda package: "")
        monkeypatch.setattr(apt, "ask", lambda *a: self.answer)
        self.file = world.folder / "new-tools.json"
        world.start()
        self.browser = world.make_owner()

    def finish_setup(self) -> None:
        assert self.browser.post(CHOICE, json={"choice": "password"}).status_code == 200
        self.world.app.state.first_run.progress.finish()

    def lists(self, answer: str) -> None:
        """apt says this from now on, after a restart, as the console asks once a minute."""
        self.answer = answer
        self.world.start()
        self.browser = self.world.by_password()

    def new(self) -> list[str]:
        return self.browser.get("/api/v1/catalog").json().get("new", [])

    def dismiss(self, tool):
        return self.browser.post(f"{AT}/dismiss", json={"tool": tool})

    def known(self) -> list[str]:
        return json.loads(self.file.read_text())["tools"]


@pytest.fixture()
def home(world, monkeypatch):  # noqa: F811
    return Home(world, monkeypatch)


def test_what_is_ready_before_the_setup_is_finished_is_no_news(home):
    assert home.new() == [] and home.known() == ["s3"]
    home.lists(ready("s3", "ec2"))
    assert home.new() == [] and home.known() == ["ec2", "s3"]
    home.finish_setup()
    assert home.new() == []


def test_a_console_without_a_list_starts_it_without_a_line(home):
    home.finish_setup()
    home.lists(ready("s3", "ec2"))
    assert not home.file.exists() and home.new() == [] and home.known() == ["ec2", "s3"]
    assert home.file.stat().st_mode & 0o077 == 0


def test_two_new_tools_have_a_line_each_and_dismiss_lasts_for_one(home):
    home.finish_setup()
    home.new()
    home.lists(ready("s3", "ec2", "ledger"))
    assert home.new() == ["ec2", "ledger"]
    assert home.dismiss("ec2").status_code == 200 and home.new() == ["ledger"]
    home.lists(home.answer)
    assert home.new() == ["ledger"]


def test_an_installed_tool_has_no_line_also_after_it_is_removed(home):
    home.finish_setup()
    home.new()
    home.lists(ready("s3", "ec2"))
    assert home.new() == ["ec2"]
    for action, body in (("", {"tools": ["ec2"]}), ("/remove", {"tool": "ec2"})):
        assert home.browser.post(AT + action, json=body).status_code == 202
        until(lambda: not home.browser.get(AT).json()["running"])
        assert home.new() == []


@pytest.mark.parametrize("answer", [NO_LIST, ""])
def test_without_the_package_list_nothing_is_said_or_written(home, answer):
    home.finish_setup()
    home.lists(answer)
    assert home.new() == [] and not home.file.exists()
    assert home.dismiss("ec2").status_code == 200 and not home.file.exists()


def test_a_damaged_list_says_nothing_and_is_left_alone(home):
    home.finish_setup()
    home.new()
    home.file.write_text("{")
    home.lists(ready("s3", "ec2"))
    assert home.new() == [] and home.file.read_text() == "{"
    assert home.dismiss("ec2").status_code == 500


def test_only_an_admin_dismisses_and_only_a_tool_of_the_list(home):
    home.finish_setup()
    home.new()
    home.lists(ready("s3", "ec2"))
    for odd in ("athena", "nothing", "", 5, None, ["ec2"]):
        assert home.dismiss(odd).status_code == 422
    assert home.browser.post(f"{AT}/dismiss", json={"tool": "ec2", "more": 1}).status_code == 422
    assert home.world.browser().post(f"{AT}/dismiss", json={"tool": "ec2"}).status_code == 401
    away = home.browser.post(f"{AT}/dismiss", json={"tool": "ec2"}, headers={"Origin": "https://elsewhere.example.test"})
    assert away.status_code == 403 and home.new() == ["ec2"]
