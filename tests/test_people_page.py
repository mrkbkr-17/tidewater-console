"""Settings > People: the two groups and who the page lists (people.py, people_page.py). Changing the groups: tests/test_people_groups.py. Offline: made-up
tools (one stands in for S3) and people, a made-up identity provider."""

from __future__ import annotations

import json
from urllib.parse import parse_qs, urlsplit

import pytest

from test_first_run import idp_metadata
from test_people import Tools, token
from test_no_role import BASE
from test_signin_rule import World as Signed
from tidewater_console.firstrun import kdf

LIST = "/api/v1/people/list"
CREW = {"u-ana": "Ana Ruiz", "u-bo": "Bo Okafor", "u-erin": "Erin Walsh"}


class WithS3(Tools):
    """The made-up tools, and an s3 that says who is in a group, as the S3 tool does."""

    def __init__(self) -> None:
        super().__init__()
        self.groups = {"crew": ("Tidewater users", CREW), "data": ("Data team", {"u-bo": "Bo Okafor"})}
        self.no: tuple[int, str] | None = None
        self.complete = True
        self.every = {"crew": "Tidewater users", "data": "Data team", "9067-long-id": "Finance"}  # every group in AWS

    def __call__(self, method, url, headers, body, timeout):
        u = urlsplit(url)
        if u.path not in ("/v1/group-people", "/v1/groups"):
            return super().__call__(method, url, headers, body, timeout)
        assert u.hostname == "s3.test"
        super().__call__(method, url, headers, body, timeout)
        assert self.last()["roles"] == ["admin"] and self.last()["team"] is True
        if self.no:
            return self.no[0], json.dumps({"message": self.no[1]}).encode()
        if u.path == "/v1/groups":
            return 200, json.dumps({"groups": [{"id": i, "name": n} for i, n in self.every.items()], "complete": self.complete}).encode()
        found = self.groups.get(parse_qs(u.query)["group"][0])
        if not found:
            return 404, json.dumps({"message": "Identity Center has no group with that name"}).encode()
        return 200, json.dumps({"group": found[0], "complete": self.complete,
                                "people": [{"name": n, "user_name": u} for u, n in found[1].items()]}).encode()


class World(Signed):
    def __init__(self, tmp_path) -> None:
        super().__init__(tmp_path)
        self.tool = WithS3()
        t = tmp_path / "s3.token"
        t.write_text(token("s3-" * 8))
        t.chmod(0o600)
        (self.plugins / "s3.json").write_text(json.dumps({"id": "s3", "base_url": "http://s3.test", "token_file": str(t)}))
        self.again()

    def again(self) -> None:
        self.restart()
        self.owner = self.password()

    def list(self, c=None):
        r = (c or self.owner).get(LIST)
        assert r.status_code == 200, r.text
        return r.json()

    def row(self, pid, c=None):
        return next((p for p in self.list(c)["people"] if p["id"] == pid), None)


@pytest.fixture()
def w(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    return World(tmp_path)


# --- the list -------------------------------------------------------------------------------------------------------

@pytest.mark.end_user_services
def test_the_list_says_who_is_in_the_group(w):
    w.on()
    w.person("u-ana", "crew", name="Robin")
    doc = w.list()
    assert doc["mode"] == "aws" and doc["read"] == {"state": "read", "why": ""} and doc["cut"] is False and doc["minutes"] == 60
    assert doc["groups"] == [{"id": "admins", "name": "Tidewater users", "people": 3}]
    assert [p["name"] for p in doc["people"]] == ["Bo Okafor", "Erin Walsh", "Robin"]  # the admin account has a card of its own
    assert w.row("u-bo") == {"id": "u-bo", "name": "Bo Okafor", "last": None, "me": False, "signed_in": False, "in": ["admins"], "gone": False}
    assert w.row("u-ana")["signed_in"] is True and w.row("u-ana")["in"] == ["admins"]
    assert doc["end_user_services"] == {"on": False, "address": BASE + "/end-user-services"} and "crew" not in str(doc)


@pytest.mark.end_user_services
def test_both_groups_and_somebody_in_both(w):
    w.tool.groups[LONG] = w.tool.groups["data"]
    assert w.tested(groups=("crew",)).status_code == 303
    assert w.owner.post("/api/v1/identity-center/activate", json={"admins": "crew", "users": LONG}).status_code == 200
    w.person("u-ana", "crew")
    doc = w.list()
    assert [(g["id"], g["name"], g["people"]) for g in doc["groups"]] == [("admins", "Tidewater users", 3), ("users", "Data team", 1)]
    assert w.row("u-bo")["in"] == ["admins", "users"] and w.row("u-erin")["in"] == ["admins"]
    w.tool.groups["crew"] = ("Tidewater users", {})
    assert w.list()["groups"][0]["people"] == 0  # nobody is left: the page says so


def test_when_aws_says_no_the_list_is_who_signed_in_and_says_what_it_does_not_know(w):
    w.on()
    w.person("u-kai", "crew", "data")
    w.tool.no = (502, "Could not read who is in this group. The tool's role has no permission for it.")
    doc = w.list()
    assert doc["read"]["state"] == "refused" and [p["id"] for p in doc["people"]] == ["u-kai"]
    assert doc["groups"][0]["people"] is None and w.row("u-kai")["in"] == ["admins"]  # signed in: their groups are known
    w.again()  # nobody is signed in any more
    assert w.row("u-kai")["in"] is None
    w.tool.no = (500, "")
    assert w.list()["read"]["state"] == "failed"
    (w.plugins / "s3.json").unlink()
    w.again()
    assert w.list()["read"]["state"] == "none"


def test_user_names_that_are_not_the_sign_ins_ids_are_only_shown_and_never_matched_by_name(w):
    w.on()
    w.person("u-kai", "crew", name="Kai Moss")
    w.tool.groups["crew"] = ("Tidewater users", {"kai@example.com": "Kai Moss", "erin@example.com": "Erin Walsh"})
    rows = {p["id"]: p for p in w.list()["people"]}
    assert "kai@example.com" not in rows and not rows["u-kai"]["gone"]
    assert rows["erin@example.com"]["name"] == "Erin Walsh" and rows["erin@example.com"]["in"] == ["admins"]
    w.again()
    assert w.row("u-kai")["in"] is None  # not signed in now, and AWS's own name for them is not known


def test_taken_out_in_aws_stays_on_the_list_only_while_signed_in(w):
    w.on()
    w.person("u-ana", "crew")  # so AWS's user names are known to be the sign-in's IDs
    c = w.person("u-kai", "crew")
    assert w.row("u-kai")["gone"] is True and w.row("u-kai")["signed_in"] is True
    assert w.owner.post("/api/v1/people/sign-out", json={"person": "u-kai"}).status_code == 200
    assert c.get("/api/v1/me").status_code == 401 and w.row("u-kai") is None
    w.person("u-kai", "crew")
    w.tool.complete = False  # a list that is not whole says nothing of who is missing from it
    assert w.row("u-kai")["gone"] is False and w.list()["cut"] is True and w.list()["groups"][0]["people"] is None


def test_password_only_lists_nobody(w):
    w.on()
    w.person("u-kai", "crew")
    assert w.owner.post("/api/v1/signin-choice", json={"choice": "password"}).status_code == 200
    doc = w.list()
    assert doc["mode"] == "password" and doc["people"] == doc["groups"] == [] and doc["read"] is None


# --- who may see it ------------------------------------------------------------------------------------------------

def test_a_damaged_file_is_said_and_shows_nobody(w):
    w.on()
    (w.file.parent / "people.json").write_text("{half")
    assert w.owner.get(LIST).status_code == 500 and w.browser().get(LIST).status_code == 401


# --- what a group is called ----------------------------------------------------------------------------------------

NAMES = "/api/v1/people/group-names"
LONG = "1234567890-0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d"


def test_the_groups_long_id_is_never_the_name_on_the_page(w):
    w.tool.every = {LONG: "Tidewater admins"}
    assert w.tested(groups=(LONG,)).status_code == 303
    assert w.owner.post("/api/v1/identity-center/activate", json={"admins": LONG}).status_code == 200
    w.tool.no = (502, "no permission")
    assert w.list()["groups"][0]["name"] == "Group with an ID ending in 5c6d" and LONG not in str(w.list())
    w.tool.no = None
    assert w.owner.get(NAMES, params={"group": [LONG, "crew"]}).json() == {"names": {LONG: "Tidewater admins"}, "aws": [LONG]}
    w.tool.no = (502, "no permission")
    w.again()
    assert w.list()["groups"][0]["name"] == "Tidewater admins"  # kept from the sign-in pages' question
    kept = w.file.parent / "group-names.json"
    assert "Data team" not in kept.read_text()  # and no other group's
    kept.write_text("{half")
    w.again()
    assert w.list()["groups"][0]["name"] == "Group with an ID ending in 5c6d"


def test_the_group_typed_in_the_setup_is_for_showing_only(w):
    w.tool.no = (502, "no permission")
    group, ic = "/api/v1/identity-center/group", "/api/v1/identity-center"
    own = {"id": LONG, "name": "Harbor crew"}
    assert w.owner.post(group, json=own).status_code == 409  # no file yet, so nothing to keep it with
    assert w.tested(groups=("crew",)).status_code == 303
    for bad in ({"id": "crew", "name": "Harbor crew"}, {"id": LONG + "0", "name": "Harbor crew"}, {"id": LONG, "name": LONG}, {"id": LONG, "name": " "},
                {"id": LONG, "name": "a\nb"}, {"id": LONG, "name": "x" * 257}, {"id": 5, "name": "Harbor crew"}, {"name": "Harbor crew"}, {}):
        assert w.owner.post(group, json=bad).status_code == 422, bad
    assert w.owner.get(ic).json()["own_group"] is None
    assert w.owner.post(group, json={"id": f"  {LONG.upper()} ", "name": " Harbor crew "}).status_code == 200
    kept = w.file.parent / "group-names.json"
    w.again()  # it survives a restart, and another file
    assert w.owner.post(ic + "/file", content=idp_metadata(w.idp)).status_code == 200
    assert w.owner.get(ic).json()["own_group"] == own
    # The last test did not name it: typed or not, it can't be the one that may sign in.
    assert w.tested(groups=("crew",)).status_code == 303
    on = {"admins": LONG, "admins_name": "Harbor crew"}
    assert w.owner.post(ic + "/activate", json=on).status_code == 409
    assert w.owner.get(ic).json()["on"] is False and not kept.exists()
    assert w.tested(groups=("crew", LONG)).status_code == 303
    assert w.owner.post(ic + "/activate", json={**on, "name": LONG}).status_code == 422 and w.owner.get(ic).json()["on"] is False
    assert w.owner.post(ic + "/activate", json=on).status_code == 200
    assert w.list()["groups"][0]["name"] == "Harbor crew" and json.loads(kept.read_text())["names"] == {LONG: "Harbor crew"}
    assert w.owner.get(ic).json()["group"] == LONG and w.owner.get(ic).json()["group_name"] == "Harbor crew"   # shown in the setup, by its name
    w.again()
    assert w.list()["groups"][0]["name"] == "Harbor crew"
    w.tool.no, w.tool.every = None, {LONG: "Finance"}  # AWS gives a name later: that one
    w.owner.get(NAMES, params={"group": LONG})
    assert w.list()["groups"][0]["name"] == "Finance" and w.owner.get(NAMES, params={"group": LONG}).json() == {"names": {LONG: "Finance"}, "aws": [LONG]}


def test_only_the_teams_people_keep_a_group_and_the_test_keeps_the_address(w):
    assert w.browser().post("/api/v1/identity-center/group", json={"id": LONG, "name": "x"}).status_code == 403
    assert w.tested(groups=("crew",)).status_code == 303
    assert w.owner.get("/api/v1/identity-center").json()["tested"]["email"] == "robin@example.com"


def test_only_the_consoles_admins_ask_for_names_and_aws_only_for_long_ids(w):
    w.on()
    assert w.browser().get(NAMES).status_code == 401
    before = len(w.tool.notes)
    assert w.owner.get(NAMES, params={"group": "crew"}).json()["names"] == {} and len(w.tool.notes) == before
