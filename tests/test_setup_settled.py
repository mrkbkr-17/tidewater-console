"""An update never sends a console that is set up into the first setup, also when the version number stays the same (0.4.0 between
two try folders, 0.3.0 between January's packages); a new console gets all of it, also over a restart or an update half-way.
The state folders are as the older consoles leave them. Offline: a made-up tool with a page of its own."""

from __future__ import annotations

import json

import pytest

from test_signin_choice import CHOICE, World
from test_tool_page import PageTool
from tidewater_console import __version__
from tidewater_console.firstrun import kdf

TOOLS = "/api/v1/setup/tools"
AT = 1798137012
STEP = {"at": AT, "skipped": False}
SKIPPED = {"at": AT, "skipped": True}
PASSWORD = {"at": AT, "choice": "password", "v": 1}
AWS = {"at": AT, "choice": "aws", "v": 1}


@pytest.fixture()
def world(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    w = World(tmp_path)
    w.tool = w.transport.tools["buckets"] = PageTool(w.tool)
    return w


def older(w: World, version: str, choice: dict | None, **steps: dict) -> None:
    """The state folder of an older console whose admin account is made; owner.json is the same in all of them."""
    w.make_owner()
    for f in w.folder.glob("*.json"):
        if f.name != "owner.json":
            f.unlink()
    docs = {"version.json": {"version": version},
            "setup-progress.json": {"v": 1, "finished_at": None, "steps": {"authenticator": SKIPPED, **steps}},
            **({"signin-choice.json": choice} if choice else {})}
    for name, doc in docs.items():
        (w.folder / name).write_text(json.dumps(doc))
        (w.folder / name).chmod(0o600)


def led(w: World) -> tuple[bool, bool]:
    """Whether an admin who signs in is led to the AWS sign-in part, and to the tools."""
    c = w.by_password()
    return c.get(CHOICE).json()["first_setup"], c.get(TOOLS).json()["first_setup"]


def steps(w: World) -> dict:
    return json.loads((w.folder / "setup-progress.json").read_text())["steps"]


@pytest.mark.parametrize("version", [__version__, "0.3.0", "9.9.9"])
@pytest.mark.parametrize("on", [False, True], ids=["no tool on", "a tool on"])
@pytest.mark.parametrize("kept", [{}, {"signin-chosen": STEP}], ids=["as folder 12", "as setup-try-3"])
def test_a_console_that_is_set_up_opens_home(world, version, on, kept):
    older(world, version, PASSWORD, **kept)
    world.tool.page["on"] = on
    world.start()
    assert led(world) == (False, False)
    world.tool.page["on"] = False   # disconnected later
    world.start()
    assert led(world) == (False, False) and "tools-chosen" in steps(world)
    world.by_password().post(CHOICE, json={"choice": "aws"})   # AWS sign-in begun later, from Settings
    world.start()
    assert led(world) == (False, False)


def test_a_new_console_is_led_through_both_parts_over_restarts_and_updates(world):
    def again(version: str) -> None:
        (world.folder / "version.json").write_text(json.dumps({"version": version}))
        world.start()
    again(__version__)      # installed, nobody came yet
    c = world.make_owner()
    assert "asks-tools" not in c.get("/api/v1/setup").json()["progress"]["steps"]   # the console's own note
    for version in (__version__, "0.0.1-old"):
        again(version)
        assert led(world)[0] is True
    world.by_password().post(CHOICE, json={"choice": "password"})
    for version in (__version__, "0.0.1-old"):
        again(version)
        assert led(world) == (False, True)
    assert world.by_password().post(TOOLS, json={"picked": ["buckets"]}).json()["first_setup"] is True
    again("0.0.1-old")
    assert led(world) == (False, True)
    world.by_password().post(TOOLS, json={"picked": []})   # "Skip for now"
    again("0.0.1-old")
    assert led(world) == (False, False)


def test_an_older_console_with_no_admin_account_yet_gets_the_whole_setup(world):
    for f in world.folder.glob("*.json"):
        f.unlink()
    (world.folder / "version.json").write_text(json.dumps({"version": __version__}))
    (world.folder / "version.json").chmod(0o600)
    world.start()
    c = world.make_owner()
    assert led(world)[0] is True
    c.post(CHOICE, json={"choice": "password"})
    assert led(world) == (False, True)


@pytest.mark.parametrize("choice", [None, AWS], ids=["not asked", "AWS begun"])
def test_an_older_console_half_way_goes_on_with_the_sign_in_and_is_over_the_tools(world, choice):
    """The question of how to sign in was there before; the one for the tools was not."""
    older(world, __version__, choice)
    world.start()
    assert led(world)[0] is True
    world.by_password().post(CHOICE, json={"choice": "password"})
    assert led(world) == (False, False)


def test_tools_chosen_by_a_console_without_the_note_are_gone_on_with(world):
    """Folder 14 has the page for the tools and not the note."""
    older(world, __version__, PASSWORD, **{"signin-chosen": STEP})
    (world.folder / "setup-tools.json").write_text(json.dumps({"v": 1, "picked": ["buckets"]}))
    (world.folder / "setup-tools.json").chmod(0o600)
    world.start()
    assert led(world) == (False, True)


def test_a_note_that_cannot_be_written_stops_nothing(world, monkeypatch):
    from tidewater_console.firstrun.progress import Progress
    older(world, __version__, PASSWORD, **{"signin-chosen": STEP})

    def full(*a, **k):
        raise OSError("no space")
    monkeypatch.setattr(Progress, "mark", full)
    world.start()
    assert world.by_password().get("/api/v1/me").status_code == 200


def test_the_steps_asked_for_early_do_not_skip_the_tools_question(world):
    """Somebody who types the address of their AWS sign-in page has the steps read while the sign-in part is still open. Every tool
    here has a page of its own, so none is in that list; "only the admin account" leads to the tools all the same."""
    world.start()
    c = world.make_owner()
    assert c.get(CHOICE).json()["first_setup"] is True
    assert c.get("/api/v1/setup/steps").json()["phase"] == "done"
    kept = c.post(CHOICE, json={"choice": "password", "from": "setup"}).json()
    assert kept["next"] == "/app/first-run#start"
    world.tool.page["on"] = True   # turned on: the part is over, and Home comes next
    assert c.get(TOOLS).json()["first_setup"] is False
    assert c.get(CHOICE).json()["next"] == "/app/"
