"""The console as it is released: End user services is not in it (end_user_services.OFFERED). None of its addresses is there, somebody of a
group for users gets no page, and Settings > People knows the group for admins only. Its own tests carry the mark end_user_services."""

from __future__ import annotations

import json

import pytest

from tidewater_console import end_user_services, session
from tidewater_console.firstrun import kdf

from test_console import sample_console
from test_people_page import LIST
from test_people_page import World as People
from test_two_groups import USERS, Groups

GONE = ("/end-user-services", "/end-user-services/files/a-bucket", "/api/v1/end-user-services", "/api/v1/end-user-services/kept",
        "/api/v1/settings/end-user-services", "/api/v1/settings/end-user-services/numbers", "/api/end-user/v1/me", "/my-access", "/user-self-service")


def test_the_release_does_not_offer_it():
    assert end_user_services.OFFERED is False


def test_no_address_of_it_is_served(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    served = {getattr(r, "path", "") for r in c.app.routes}
    assert not [p for p in served if "end-user" in p or "my-access" in p or p.startswith("/api/v1/people/") and "users" in p]
    for path in GONE:
        assert c.get(path, follow_redirects=False).status_code == 404, path
    assert "end_user_services" not in c.get("/api/v1/me").json()


@pytest.fixture(autouse=True)
def quick(monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes


def test_somebody_of_a_group_for_users_is_told_it_is_only_for_admins(tmp_path):
    w = Groups(tmp_path)
    w.both()   # as a console from before could have kept it
    c, r = w.come("u-ben", USERS)
    assert r.status_code == 403 and "only for admins" in r.text and "Tidewater users" not in r.text and session.COOKIE not in c.cookies
    assert "End user services" not in w.browser().get("/signin/local").text
    doc = w.owner.get(LIST).json()
    assert [g["id"] for g in doc["groups"]] == ["admins"] and "end_user_services" not in doc
    for path in GONE:
        assert w.owner.get(path, follow_redirects=False).status_code == 404, path


def test_the_names_from_aws_come_also_from_the_installed_s3_which_is_called_buckets(tmp_path):
    w = People(tmp_path)
    old = w.plugins / "s3.json"
    (w.plugins / "buckets.json").write_text(json.dumps({**json.loads(old.read_text()), "id": "buckets"}))
    old.unlink()
    answer = w.tool.__call__

    def named(method, url, *rest):
        """Its manifest names it as its registration does."""
        status, body = answer(method, url, *rest)
        return status, body.replace(b'"id": "s3"', b'"id": "buckets"') if url.endswith("/v1/plugin.json") else body
    w.tool = named
    w.again()
    w.on()
    doc = w.list()
    assert doc["read"]["state"] == "read" and doc["groups"] == [{"id": "admins", "name": "Tidewater users", "people": 3}]
