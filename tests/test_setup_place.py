"""Where the person is in the setup, kept on the server for any browser (setup_choices/kept.py). Offline, made-up data."""

from __future__ import annotations

import json

import pytest

from test_known_user import WHERE, stands  # noqa: F401
from test_tool_steps import world  # noqa: F401

URL = "/api/v1/setup/place"
LINK = "https://example.awsapps.com/start"


@pytest.fixture()
def w(world):  # noqa: F811
    world.data.mkdir(exist_ok=True)
    world.sign_in()
    return world


def test_it_is_kept_in_one_owner_only_file_and_says_nothing_about_the_choices(w):
    assert w.client.get(URL).json() == {"v": 1, "kept": None}
    before = w.client.get("/api/v1/setup/choices").json()
    left = "/first-run?step=ec2/turn-on#paste"
    assert w.client.patch(URL, json={"left": left, "fits": "have", "link": LINK, "budget": "s3"}).status_code == 200
    assert w.client.patch(URL, json={"part": "later"}).json()["kept"]["part"] == "later" and w.client.patch(URL, json={"part": "soon"}).status_code >= 400
    w.client.patch(URL, json={"part": None})
    assert w.client.patch(URL, json={"fits": None, "page": "test"}).json()["kept"] == {"left": left, "page": "test", "link": LINK, "budget": "s3"}
    f = w.data / "setup-place.json"
    assert f.stat().st_mode & 0o077 == 0 and w.client.get(URL).json()["kept"]["link"] == LINK
    assert w.client.get("/api/v1/setup/choices").json() == before and not (w.data / "setup-tools.json").exists()


@pytest.mark.parametrize("body", [
    {"password": "x"}, {"left": "https://example.com"}, {"left": "/settings"}, {"left": "/first-run?step=s3/aws-connect#x"}, {"fits": "other"}, {"page": 5}, {"apart": ["tools"]},
    {"link": "https://example.awsapps.com/start?code=1"}, {"link": "https://example.com/start"}, {"link": LINK + "\n"}, {"link": "https://444455556666.signin.aws.amazon.com/console"},
    {"budget": "a b"}, {"fits": "have", "link": "x"}])
def test_anything_else_is_refused_and_changes_nothing(w, body):
    w.client.patch(URL, json={"fits": "have"})
    assert w.client.patch(URL, json=body).status_code == 422
    assert w.client.get(URL).json()["kept"] == {"fits": "have"}


def test_the_addresses_the_pages_make_are_taken_and_a_damaged_file_is_as_nothing(w):
    for link in ("https://ssoins-1234567890abcdef.portal.us-east-1.app.aws/", "https://ssoins-1234567890abcdef.eu-west-1.portal.amazonaws.com/", LINK):
        assert w.client.patch(URL, json={"link": link}).status_code == 200
    f = w.data / "setup-place.json"
    f.write_text(json.dumps({"link": "https://example.com", "page": "maps", "v": 7, "more": 1}))
    assert w.client.get(URL).json()["kept"] == {"page": "maps"}
    f.write_text("{")
    assert w.client.get(URL).json()["kept"] == {}


def test_only_for_who_runs_the_setup(w):
    w.client.cookies.clear()
    assert w.client.get(URL).status_code == 401 and w.client.patch(URL, json={"fits": "have"}).status_code in (401, 403)
    assert not (w.data / "setup-place.json").exists()
