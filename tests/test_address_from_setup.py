"""The team's AWS sign-in address, filled in from what the first setup already knows (app.py, address_from_setup). Offline, made-up data."""

from __future__ import annotations

import json
import logging

import pytest

import test_signin_choice
from test_first_run import idp_metadata
from test_signin_choice import World
from tidewater_console import team_aws
from tidewater_console.firstrun import kdf
from tidewater_console.firstrun.identity_center import region_of

PLACE = "/api/v1/setup/place"
ADDRESS = "/api/v1/settings/aws/address"
OLD = "https://example.awsapps.com/start"
NEW = "https://ssoins-1234567890abcdef.portal.eu-west-2.app.aws/"
SSO = "https://portal.sso.eu-west-1.amazonaws.com/saml/assertion/made-up"


@pytest.fixture()
def w(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    monkeypatch.setattr(test_signin_choice, "idp_metadata", from_aws)
    return World(tmp_path)


def from_aws(idp, sso: str = SSO):
    """The made-up sign-in file, with the sign-in address in AWS's own shape."""
    raw = idp_metadata(idp)
    text = raw.decode() if isinstance(raw, bytes) else raw
    head, tail = text.split("<md:SingleSignOnService", 1)
    before, rest = tail.split('Location="', 1)
    return (head + "<md:SingleSignOnService" + before + f'Location="{sso}"' + rest.split('"', 1)[1]).encode()


def now(w):
    return w.app.state.team_aws.now()


def test_the_address_waits_for_the_region_in_awss_file(w, caplog):
    caplog.set_level(logging.DEBUG)
    c = w.make_owner()
    assert c.patch(PLACE, json={"link": OLD}).status_code == 200
    assert now(w) is None and c.get(ADDRESS).json()["from"] == ""     # its region is not known yet
    w.turn_on_aws(c)
    got = c.get(ADDRESS).json()
    assert (got["from"], got["address"], got["region"]) == ("setup", OLD, "eu-west-1") and "tool" not in got
    assert set(json.loads((w.folder / team_aws.FILE).read_text())) == {"v", "address", "region", "at", "from"}
    assert "awsapps" not in caplog.text


def test_an_address_that_holds_its_region_needs_no_file_and_a_corrected_one_follows(w):
    c = w.make_owner()
    c.patch(PLACE, json={"link": NEW})
    assert now(w) == (NEW.rstrip("/"), "eu-west-2")
    c.patch(PLACE, json={"link": NEW.replace("eu-west-2", "us-east-1")})
    assert now(w)[1] == "us-east-1"
    c.patch(PLACE, json={"link": None})
    assert now(w)[1] == "us-east-1"


def test_a_console_set_up_before_gets_it_at_the_next_start(w):
    c = w.make_owner()
    c.patch(PLACE, json={"link": OLD})
    w.turn_on_aws(c)
    (w.folder / team_aws.FILE).unlink()
    w.start()
    assert now(w) == (OLD, "eu-west-1")


def test_an_admins_and_a_tools_own_stay(w):
    c = w.make_owner()
    team = w.app.state.team_aws
    team._write("https://tool.awsapps.com/start", "us-west-2", **{"from": "setup", "tool": "buckets", "name": "S3"})   # kept by an earlier version
    c.patch(PLACE, json={"link": NEW})
    assert now(w) == ("https://tool.awsapps.com/start", "us-west-2")
    assert c.put(ADDRESS, json={"address": "https://mine.awsapps.com/start", "region": "us-east-2", "sure": ""}).json()["from"] == "admin"
    c.patch(PLACE, json={"link": OLD})
    w.turn_on_aws(c)
    w.start()
    assert now(w) == ("https://mine.awsapps.com/start", "us-east-2")


def test_the_address_told_after_the_sign_in_is_on_counts_too_and_none_is_guessed(w):
    c = w.make_owner()
    w.turn_on_aws(c)
    assert now(w) is None                      # the file does not hold the address
    c.patch(PLACE, json={"link": OLD})
    assert now(w) == (OLD, "eu-west-1")


def test_a_file_that_names_no_region_leaves_it_empty(w, monkeypatch):
    monkeypatch.setattr(test_signin_choice, "idp_metadata", idp_metadata)
    c = w.make_owner()
    c.patch(PLACE, json={"link": OLD})
    w.turn_on_aws(c)
    assert now(w) is None and c.get(ADDRESS).json()["from"] == ""


def test_an_admins_change_and_removal_reach_the_setups_copy_and_a_restart_keeps_it_removed(w):
    c = w.make_owner()
    c.patch(PLACE, json={"link": OLD})
    w.turn_on_aws(c)
    link = lambda: c.get(PLACE).json()["kept"].get("link")  # noqa: E731
    c.put(ADDRESS, json={"address": NEW, "region": "", "sure": ""})
    assert link() == NEW
    c.put(ADDRESS, json={"address": "https://sign.example/start", "region": "eu-west-1", "sure": "https://sign.example/start"})
    assert link() == NEW        # a company's own address: the buttons can't use it
    got = c.post(f"{ADDRESS}/remove", json={}).json()
    assert (got["from"], got["address"], got["known_region"]) == ("", "", "eu-west-1") and link() is None
    w.start()
    assert now(w) is None


@pytest.mark.parametrize("sso, issuer, region", [
    (SSO.replace("eu-west-1", "eu-nowhere-9"), "", ""),
    (SSO, "", "eu-west-1"), ("", SSO.replace("assertion", "metadata"), "eu-west-1"), (SSO, SSO.replace("eu-west-1", "us-east-1"), ""),
    ("https://idp.test/sso", "https://idp.test", ""), ("https://portal.sso.eu-west-1.amazonaws.com.example/saml/x", "", ""), ("", "", "")])
def test_the_region_is_only_read_from_awss_own_addresses(sso, issuer, region):
    assert region_of({"idp_sso_url": sso, "idp_entity_id": issuer}) == region
