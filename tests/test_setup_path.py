"""The first setup's path, the server's side: when the app leads an admin into the AWS sign-in pages (first_setup), the AWS
account number, and the hint that a file comes from another account. Offline: made-up tool, people and identity provider."""

from __future__ import annotations

import base64
import json
import logging

import pytest

from fake_idp import FakeClock, FakeIdP
from test_first_run import idp_metadata
from test_signin_choice import CHOICE, World
from test_tool_page import PageTool
from tidewater_console.firstrun import kdf
from tidewater_console.firstrun.identity_center import account_in
from tidewater_console.tool_steps.progress import Progress as ToolProgress

ACCOUNT = "/api/v1/setup/aws-account"
IC = "/api/v1/identity-center"
MINE, OTHER = "444455556666", "111122223333"
REFUSED = "Type all twelve digits, or continue without the number."
ARABIC_ONE = chr(0x661)  # a digit to Python, not to AWS


@pytest.fixture()
def world(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    return World(tmp_path)


def first_setup(c) -> bool:
    return c.get(CHOICE).json()["first_setup"]


def marked(w: World) -> bool:
    path = w.folder / "setup-progress.json"
    return path.exists() and "signin-chosen" in json.loads(path.read_text())["steps"]


def unmark(w: World) -> None:
    """As a version without the mark left the state folder."""
    path = w.folder / "setup-progress.json"
    doc = json.loads(path.read_text())
    doc["steps"].pop("signin-chosen", None)
    path.write_text(json.dumps(doc))


def issuer(text: bytes, region: str = "eu-west-1") -> str:
    return f"https://portal.sso.{region}.amazonaws.com/saml/metadata/{base64.b64encode(text).decode()}"


def aws_file(w: World, address: str) -> bytes:
    return idp_metadata(w.idp).replace(b'entityID="https://idp.test/saml"', f'entityID="{address}"'.encode())


# ------------------------------------------------------------------ first_setup


def test_a_new_console_is_in_its_first_setup_until_the_choice_is_done(world):
    c = world.make_owner()
    assert first_setup(c) is True
    c.post(CHOICE, json={"choice": "aws"})  # picked, not turned on yet
    assert first_setup(c) is True
    assert c.post(IC + "/file", content=idp_metadata(world.idp)).status_code == 200
    world.start()  # half done, over a restart
    assert first_setup(world.by_password()) is True and not marked(world)


def test_a_skip_ends_it_for_good_and_keeps_the_file(world):
    c = world.make_owner()
    c.post(IC + "/file", content=idp_metadata(world.idp))
    got = c.post(CHOICE, json={"choice": "password"}).json()
    assert got["first_setup"] is False and got["on"] is False and marked(world)
    assert c.get(IC).json()["file_saved"] is True
    # AWS started later from Settings: still not the first setup, nor after a restart.
    assert c.post(CHOICE, json={"choice": "aws"}).json()["first_setup"] is False
    world.start()
    assert first_setup(world.by_password()) is False


def test_turning_aws_on_ends_it_for_good(world):
    c = world.make_owner()
    world.turn_on_aws(c)
    assert first_setup(c) is False and marked(world)
    (world.folder / "identity-center.json").unlink()
    (world.folder / "signin-choice.json").unlink()
    world.start()  # the mark alone holds
    assert first_setup(world.by_password()) is False


@pytest.mark.parametrize("choice", ["aws", "password"])
def test_aws_on_or_ready_without_the_mark(world, choice):
    c = world.make_owner()
    world.turn_on_aws(c)
    c.post(CHOICE, json={"choice": choice})
    if choice == "password":  # switched off, and the choice then lost: the sign-in is ready all the same
        (world.folder / "signin-choice.json").unlink()
    unmark(world)
    assert first_setup(c) is False


def test_a_password_kept_by_a_version_without_the_mark(world):
    c = world.make_owner()
    c.post(CHOICE, json={"choice": "password"})
    unmark(world)
    assert first_setup(c) is False
    world.start()  # the update: it gets the mark, so AWS picked later in Settings does not send it into the path
    assert marked(world)
    assert world.by_password().post(CHOICE, json={"choice": "aws"}).json()["first_setup"] is False


@pytest.mark.parametrize("state,expected", [("done", False), ("partly-done", False), ("skipped", True), ("pending", True)])
def test_a_tool_step_done_or_partly_done(world, state, expected):
    c = world.make_owner()
    ToolProgress(world.folder).set("buckets", "a", state, ["A made-up role"] if state == "partly-done" else None)
    assert first_setup(c) is expected
    world.start()
    ToolProgress(world.folder).set("buckets", "a", "pending")  # disconnected later
    assert first_setup(world.by_password()) is expected


@pytest.mark.parametrize("says,expected,mark", [(True, False, True), (False, True, False), (None, False, False)], ids=["on", "off", "no answer"])
def test_a_tool_turned_on_from_its_own_page(world, says, expected, mark):
    """A console in use where nobody ever chose: its tool keeps no step here, so the tool itself is asked. Not known is no."""
    c = world.make_owner()
    tool = PageTool(world.tool)
    world.transport.tools["buckets"] = tool
    tool.page.update(on=says is True, **({"level": "look", "account": MINE, "region_now": "eu-west-1"} if says else {}))
    if says is None:
        tool.says["page"] = (500, {"error": "A made-up failure."})
    world.start()
    c = world.by_password()
    assert first_setup(c) is expected and marked(world) is mark
    if says:   # for good: also once the tool is disconnected
        tool.page["on"] = False
        world.start()
        assert first_setup(world.by_password()) is False


def test_a_sign_in_named_in_the_settings_file(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    env = {k: v for k, v in FakeIdP(FakeClock()).env().items() if "SAML" in k or "ADMIN" in k}
    w = World(tmp_path, **env)
    c = w.make_owner()
    assert first_setup(c) is False and not marked(w)
    assert c.get(IC).json()["other_account"] is None
    assert c.post(ACCOUNT, json={"number": MINE}).status_code == 409 and c.get(ACCOUNT).json() == {"number": None}


def test_a_sample_has_no_such_route(tmp_path):
    w = World(tmp_path, TIDEWATER_CONSOLE_MODE="sample")
    r = w.browser().get(CHOICE)
    assert w.app.state.first_run is None and r.status_code == 404  # the app takes that as false


@pytest.mark.parametrize("name", ["signin-choice.json", "setup-progress.json", "identity-center.json"])
def test_a_file_that_cannot_be_read_lets_people_through(world, name):
    c = world.make_owner()
    assert first_setup(c) is True
    path = world.folder / name
    path.write_text("not json")
    path.chmod(0o600)
    assert world.app.state.first_run.first_setup() is False
    if name == "signin-choice.json":
        got = c.get(CHOICE).json()
        assert got["first_setup"] is False and "Choose again" in got["problem"]


def test_a_mark_that_cannot_be_written_does_not_stop_the_choice(world, monkeypatch):
    c = world.make_owner()

    def full(*a, **k):
        raise OSError("no space")
    monkeypatch.setattr(world.app.state.first_run.progress, "mark", full)
    assert c.post(CHOICE, json={"choice": "password"}).json()["first_setup"] is False


# ------------------------------------------------------------------ the account number


@pytest.mark.parametrize("typed", [MINE, "4444 5555 6666", "4444-5555-6666", "  444455556666 "])
def test_the_number_is_kept_over_a_restart(world, typed, caplog):
    c = world.make_owner()
    assert c.get(ACCOUNT).json() == {"number": None}
    with caplog.at_level(logging.DEBUG):
        r = c.post(ACCOUNT, json={"number": typed})
    assert r.status_code == 200 and r.json() == {"number": MINE}
    assert MINE not in caplog.text and "5555" not in caplog.text
    assert (world.folder / "aws-account.json").stat().st_mode & 0o077 == 0
    world.start()
    c = world.by_password()
    assert c.get(ACCOUNT).json() == {"number": MINE}
    assert c.post(ACCOUNT, json={"number": None}).json() == {"number": None}
    assert c.get(ACCOUNT).json() == {"number": None} and not (world.folder / "aws-account.json").exists()


@pytest.mark.parametrize("body", [{"number": MINE[:11]}, {"number": MINE + "7"}, {"number": ""}, {"number": MINE[:11] + "a"},
                                  {"number": ARABIC_ONE * 12}, {"number": int(MINE)}, {"number": [MINE]},
                                  {"number": MINE + " " * 100}, {"number": False}, {}, [], None, MINE])
def test_a_bad_number_changes_nothing(world, body):
    c = world.make_owner()
    c.post(ACCOUNT, json={"number": MINE})
    r = c.post(ACCOUNT, json=body)
    assert r.status_code == 422 and r.json() == {"error": REFUSED}
    assert c.get(ACCOUNT).json() == {"number": MINE}


@pytest.mark.parametrize("text", ["not json", "{}", '{"number": 5}', '{"number": "12"}'])
def test_a_number_that_cannot_be_read_counts_as_none(world, text):
    c = world.make_owner()
    path = world.folder / "aws-account.json"
    path.write_text(text)
    path.chmod(0o600)
    assert c.get(ACCOUNT).json() == {"number": None}
    assert c.post(IC + "/file", content=aws_file(world, issuer(b"111122223333_ins-ab12"))).json()["other_account"] is None
    assert c.post(ACCOUNT, json={"number": MINE}).json() == {"number": MINE}


def test_only_an_admin_gets_the_number_the_hint_or_the_state(world):
    owner = world.make_owner()
    world.turn_on_aws(owner)
    owner.post(ACCOUNT, json={"number": MINE})
    assert owner.post(IC + "/file", content=aws_file(world, issuer(b"111122223333_ins-ab12"))).json()["other_account"] == OTHER
    for c in (world.browser(),):  # somebody with the users group only: tests/test_two_groups.py
        answers = [c.get(ACCOUNT), c.post(ACCOUNT, json={"number": OTHER}), c.post(ACCOUNT, json={"number": None}), c.get(IC),
                   c.post(IC + "/file", content=idp_metadata(world.idp)), c.get(CHOICE)]
        assert [r.status_code for r in answers] == [403] * len(answers)
        for r in [*answers, c.get("/api/v1/setup")]:
            assert MINE not in r.text and OTHER not in r.text and "first_setup" not in r.text and "signin-chosen" not in r.text
    assert world.by_aws("u-ana", "crew").get(ACCOUNT).json() == {"number": MINE}  # an admin who came by AWS


def test_another_site_cannot_change_the_number(world):
    c = world.make_owner()
    r = c.post(ACCOUNT, json={"number": MINE}, headers={"origin": "https://elsewhere.test", "sec-fetch-site": "cross-site"})
    assert r.status_code == 403 and c.get(ACCOUNT).json() == {"number": None}


# ------------------------------------------------------------------ the hint from the file


def test_the_hint_follows_the_number(world):
    c = world.make_owner()
    file = aws_file(world, issuer(b"111122223333_ins-0123456789abcdef"))
    assert c.post(IC + "/file", content=file).json()["other_account"] is None  # no number typed: nothing to differ from
    c.post(ACCOUNT, json={"number": MINE})
    assert c.get(IC).json()["other_account"] == OTHER
    c.post(ACCOUNT, json={"number": OTHER})
    assert c.get(IC).json()["other_account"] is None


def test_a_file_from_another_account_is_not_refused(world):
    c = world.make_owner()
    c.post(ACCOUNT, json={"number": MINE})
    address = issuer(b"111122223333_ins-ab12")
    assert c.post(IC + "/file", content=aws_file(world, address)).json() == {"ok": True, "issuer": address, "other_account": OTHER}
    assert c.post(IC + "/test", json={}).json()["ok"] is True


GOOD = issuer(b"111122223333_ins-ab12")


@pytest.mark.parametrize("address", [
    "https://idp.test/saml",
    issuer(b"111122223333-ins-ab12cd34"), issuer(b"11112222333_ins-ab12cd34"), issuer(b"x111122223333_ins-ab12"),
    issuer(b"1111222233334_ins-ab12"), issuer(ARABIC_ONE.encode() * 12 + b"_ins-ab12"), issuer(bytes([255, 254]) * 12),
    issuer(b"111122223333_ins-" + b"a" * 600),
    GOOD.replace("https:", "http:"), GOOD.replace("amazonaws.com", "amazonaws.com.elsewhere.test"),
    GOOD.replace("portal.sso", "elsewhere.test/portal.sso"), GOOD.replace("/metadata/", "/assertion/"),
    GOOD + "?x=1", GOOD + "/more!", GOOD[:GOOD.rindex("/") + 1],
    GOOD[:GOOD.rindex("/") + 1] + "MTExMTIyMjIzMzMzX"])  # the last: not whole base64
def test_an_unexpected_address_gives_no_hint_and_the_file_is_kept(world, address):
    assert account_in(address) is None
    c = world.make_owner()
    c.post(ACCOUNT, json={"number": MINE})
    r = c.post(IC + "/file", content=aws_file(world, address))
    assert r.status_code == 200 and r.json()["other_account"] is None
    assert c.get(IC).json()["file_saved"] is True and c.get(IC).json()["issuer"] == address


def test_the_address_is_read_with_and_without_padding():
    whole = issuer(b"111122223333_ins-ab12c")
    assert whole.endswith("=") and account_in(whole) == account_in(whole.rstrip("=")) == OTHER
