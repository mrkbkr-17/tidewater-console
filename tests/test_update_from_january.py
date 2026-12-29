"""An update from the January console (0.3.0-18), whose Sign in with AWS has one group. That console had people set four attribute mappings
in AWS: no sign-in name (username) comes, which only End user services uses. The files below are what that console's own code wrote (made-up
people; the certificate is the made-up identity provider's). Offline."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from test_signin_rule import IC, World, roles
from tidewater_console import __version__
from tidewater_console.firstrun import kdf
from tidewater_console.tool_steps import help as ai_help

AT = 1798137012


def january(cert: str) -> dict[str, dict]:
    """The state folder after setup, one role given in People, and three people signed in."""
    return {
        "identity-center.json": {
            "active": {"admin_id": "u-ana", "admin_name": "Ana", "group": "crew", "idp_cert": cert, "idp_entity_id": "https://idp.test/saml",
                       "idp_sso_url": "https://idp.test/start", "logout_url": "https://idp.test/logout", "since": AT, "starting_role": "none"},
            "base": "https://console.test", "draft": None, "last_test": {"at": AT, "worked": True}, "v": 1},
        "people.json": {"people": [{"id": "owner", "last": AT, "name": "Sam"}, {"id": "u-ana", "last": AT, "name": "Ana"},
                                   {"id": "u-kai", "last": AT, "name": "Kai"}, {"id": "u-lee", "last": AT, "name": "Lee"}], "v": 1},
        "setup-progress.json": {"finished_at": None, "steps": {"authenticator": {"at": AT, "skipped": True},
                                                               "identity-center": {"at": AT, "skipped": False}}, "v": 1},
        "signin-choice.json": {"at": AT, "choice": "aws", "v": 1},
        "tool-roles.json": {"tools": {"harbor": {"groups": {}, "people": {"u-kai": "viewer"}}}, "v": 1},
        "version.json": {"version": "0.3.0"}}


@pytest.fixture()
def w(tmp_path, monkeypatch):
    """This console, started over January's files. AWS sends four mappings: fake_idp.py names no username unless told to."""
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    w = World(tmp_path)  # makes the owner, whose file is the same in both
    folder = w.kept.parent
    for f in folder.glob("*.json"):
        if f.name != "owner.json":
            f.unlink()
    for name, doc in january(w.idp.cert).items():
        (folder / name).write_text(json.dumps(doc))
        (folder / name).chmod(0o600)
    w.restart()
    return w


def test_with_one_group_aws_stays_off_the_owner_gets_in_and_sets_it_up_again(w):
    """Until there are pages that switch a console with one group to two (only test builds ever had one)."""
    assert w.app.state.first_run.updated and json.loads((w.kept.parent / "version.json").read_text()) == {"version": __version__}
    assert "Sign in with AWS" not in w.browser().get("/signin/local").text
    owner = w.owner = w.password()
    assert roles(owner) == ["tidewater_admin"] and set(w.seen_by(owner)) == {"harbor", "garden"}
    assert owner.get(IC).json()["problem"] == "one_group"
    for name, doc in january(w.idp.cert).items():
        if name in ("identity-center.json", "tool-roles.json", "signin-choice.json"):
            assert json.loads((w.kept.parent / name).read_text()) == doc, name  # left as it was
    w.on()
    assert roles(w.person("u-kai", "crew")) == ["tidewater_admin"]


def test_the_sign_in_setup_asks_for_five():
    words = (Path(__file__).resolve().parents[1] / "web/src/pages/sign-in/setup-words.ts").read_text(encoding="utf-8")
    maps = words.split("  maps: {", 1)[1].split("\n  },", 1)[0]
    # Subject is there already in AWS and is filled in; the other four are added (username is for End user services). Each with its value, and no sixth.
    assert re.findall(r'subject: \["In the row Subject, paste this value", "[^"]*", "(\$\{user:[^"]+\})"\]', maps) == ["${user:subject}"]
    assert re.findall(r'\["([^"]+)", "(\$\{user:[^"]+\})"\]', maps) == [
        ("name", "${user:name}"), ("email", "${user:email}"), ("groups", "${user:groups}"), ("username", "${user:preferredUsername}")]
    assert maps.count("${user:") == 5 and "Add these four" in maps
    help_text = ai_help.text("link")
    assert "these five" in help_text and "${user:groups}" in help_text
    assert all("${user:preferredUsername}" in t for t in (maps, help_text))
