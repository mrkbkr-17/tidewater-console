"""End user services' own sign-in page, where a sign-in from it goes, and what each person keeps on their page (own_page.py).
Offline: made-up tools, people and identity provider."""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from fake_idp import IDP_ENTITY
from test_two_groups import ADMINS, USERS, Groups, w  # noqa: F401 (the fixture)
from tidewater_console import own_page
from tidewater_console.end_user_plugins import PLUGINS, EndUserPlugin
from tidewater_console.signin.web import TILE

pytestmark = pytest.mark.end_user_services

DOOR, PLACE, KEPT = "/end-user-services", "/app/end-user-services", own_page.API
NOTHING = {"pins": [], "folders": []}


@pytest.fixture()
def on(w: Groups):  # noqa: F811
    w.both()
    w.end_user_services()
    return w


def test_the_page_asks_for_the_aws_sign_in_names_nobody_and_runs_no_script(on):
    r = on.browser().get(DOOR)
    assert r.status_code == 200 and "See and use what you have in AWS" in r.text and "Are you a Tidewater admin?" in r.text
    assert 'action="/signin/external"' in r.text and f'value="{PLACE}"' in r.text and 'type="password"' not in r.text
    assert "Sam" not in r.text and "Ana" not in r.text and "signed out" not in r.text
    assert "script" not in r.text and "default-src 'none'" in r.headers["content-security-policy"]
    assert "You are signed out of Tidewater." in on.browser().get(DOOR + "?out=1").text


@pytest.mark.parametrize("asked, to", [
    (PLACE + "/files/made-up?prefix=a/", PLACE + "/files/made-up?prefix=a/"), ("/app/signed-in", "/app/signed-in"), ("/app/settings", PLACE), ("https://evil.test/", PLACE),
    ("//evil.test", PLACE), (PLACE + "/../settings", PLACE), ("/app/end-user-servicess", PLACE), ("", PLACE)])
def test_it_leads_to_its_own_pages_only(on, asked, to):
    c = on.browser()
    assert f'name="next" value="{to}"' in c.get(DOOR, params={"next": asked}).text
    r = on.answer(c, c.get("/signin/external", params={"next": to}).headers["location"], "u-ben", (USERS,))
    assert r.headers["location"] == to
    assert c.get(DOOR, params={"next": asked}).headers["location"] == to  # signed in: straight on


def test_a_page_of_it_that_was_left_opens_its_own_sign_in_page_and_the_console_keeps_its_own(on):
    c = on.browser()
    assert c.get("/signin/start", params={"next": PLACE}).headers["location"].startswith("/signin/local?")
    assert c.get("/signin/local", params={"next": PLACE + "/files/made-up"}).headers["location"] == f"{DOOR}?next=%2Fapp%2Fend-user-services%2Ffiles%2Fmade-up"
    assert c.get("/signin/local", params={"next": PLACE, "owner": "1"}).status_code == 200
    page = c.get("/signin/local").text
    assert "This is the console, for Tidewater admins." in page and f'<a href="{DOOR}">Go to End user services</a>' in page
    on.end_user_services(False)
    assert c.get(DOOR).headers["location"] == PLACE and c.get("/signin/local", params={"next": PLACE}).status_code == 200
    assert "Go to End user services" not in c.get("/signin/local").text


def test_the_admin_account_is_told_and_stays_signed_in(on):
    r = on.owner.get(DOOR)
    assert "This page needs your AWS sign-in." in r.text and '<a href="/app/">Back to the console</a>' in r.text
    assert on.owner.get("/api/v1/me").json()["person"]["id"] == "owner"


def test_from_the_tile_the_console_is_not_mentioned(on):
    for groups, to in (((USERS,), PLACE), ((ADMINS,), "/app/")):
        c = on.browser()
        c.post("/signin/saml/acs", data={"SAMLResponse": "x"})
        assert TILE in c.cookies
        r = on.answer(c, c.get("/signin/external").headers["location"], "u-ben", groups)
        assert r.headers["location"] == to


def test_in_no_group_the_way_back_is_this_page(on):
    _, r = on.come("u-kai", "guests")
    assert r.status_code == 403 and f'<a href="{DOOR}">Back to sign in</a>' in r.text and "Tidewater users" in r.text


# --- what a person keeps --------------------------------------------------------------------------------------------

def test_pins_and_folders_are_the_persons_own_and_outlive_the_sign_in(on):
    ben, ada = on.person("u-ben", USERS), on.person("u-ada", USERS)
    assert ben.get(KEPT).json() == NOTHING
    for pin in ("bucket/a", "server/i-1", "bucket/a"):
        assert ben.post(KEPT + "/pin", json={"pin": pin, "on": True}).status_code == 200
    for prefix in ("", "a/", "b/", "a/", "c/"):
        got = ben.post(KEPT + "/folder", json={"bucket": "made-up", "prefix": prefix}).json()
    want = {"pins": ["bucket/a", "server/i-1"], "folders": [{"bucket": "made-up", "prefix": p} for p in ("c/", "a/", "b/")]}
    assert got == want and ada.get(KEPT).json() == NOTHING
    assert on.person("u-ben", USERS).get(KEPT).json() == want
    assert ben.post(KEPT + "/clear", json={}).json() == {**want, "folders": []}
    assert ben.post(KEPT + "/pin", json={"pin": "bucket/a", "on": False}).json()["pins"] == ["server/i-1"]
    files = list((on.kept.parent / own_page.FOLDER).glob("*"))
    assert len(files) == 1 and files[0].stat().st_mode & 0o077 == 0 and "u-ben" not in files[0].name


@pytest.mark.parametrize("what, body", [
    ("pin", {"pin": "table/a", "on": True}), ("pin", {"pin": "bucket/" + "a" * 301, "on": True}), ("pin", {"pin": "bucket/a\n", "on": True}),
    ("pin", {"pin": "bucket/a", "on": 1}), ("pin", {"pin": "bucket/a", "on": True, "person": "u-ada"}), ("pin", []),
    ("folder", {"bucket": "../x", "prefix": ""}), ("folder", {"bucket": "made-up", "prefix": "a"}), ("folder", {"bucket": "made-up"}),
    ("folder", {"bucket": "made-up", "prefix": "a" * 1024 + "/"}), ("clear", {"all": True})])
def test_nothing_else_is_kept(on, what, body):
    c = on.person("u-ben", USERS)
    assert c.post(f"{KEPT}/{what}", json=body).status_code == 422 and c.get(KEPT).json() == NOTHING


def test_no_more_than_fifty_pins(on):
    c = on.person("u-ben", USERS)
    said = [c.post(KEPT + "/pin", json={"pin": f"bucket/b{i}", "on": True}).status_code for i in range(51)]
    assert said == [200] * 50 + [409] and len(c.get(KEPT).json()["pins"]) == 50


def test_the_longest_names_are_all_kept(on):
    """In letters that take six signs each in the file, it grew past what was read back, and every pin was gone."""
    c = on.person("u-ben", USERS)
    for i in range(50):
        assert c.post(KEPT + "/pin", json={"pin": "bucket/" + chr(0x4E00 + i) * 300, "on": True}).status_code == 200
    for i in range(3):
        c.post(KEPT + "/folder", json={"bucket": f"made-up-{i}", "prefix": chr(0x4E00) * 1023 + "/"})
    kept = c.get(KEPT).json()
    assert len(kept["pins"]) == 50 and len(kept["folders"]) == 3


def test_only_for_who_is_signed_in_with_aws_while_it_is_on(on):
    assert on.browser().get(KEPT).status_code == 401 and on.owner.get(KEPT).status_code == 403
    kai = on.person("u-kai", ADMINS)
    assert kai.get(KEPT).status_code == 200
    on.end_user_services(False)
    assert kai.get(KEPT).status_code == 403 and kai.post(KEPT + "/clear", json={}).status_code == 403


def test_another_identity_provider_forgets_everyone_and_a_damaged_file_is_empty(on):
    c = on.person("u-ben", USERS)
    c.post(KEPT + "/pin", json={"pin": "bucket/a", "on": True})
    [f] = (on.kept.parent / own_page.FOLDER).glob("*.json")
    f.write_text("{half")
    assert c.get(KEPT).json() == NOTHING
    c.post(KEPT + "/pin", json={"pin": "bucket/a", "on": True})
    on.app.state.provider.set(None, None)
    assert not f.exists()


# --- what an admin chooses for everyone's page ----------------------------------------------------------------------

SWITCH = "/api/v1/settings/end-user-services"
PAGE = SWITCH + "/page"
PLUGIN = SWITCH + "/plugin"
SHOWN = {"help": "", "message": ""}
FILES = "/api/v1/plugins/s3/"


def plugins(w) -> dict:
    return {p["id"]: p for p in w.owner.get(SWITCH).json()["plugins"]}


def connect(w, monkeypatch, *tools: str) -> None:
    """These tools are plugged in, as far as the plug-ins ask."""
    real = w.app.state.plugins.get
    monkeypatch.setattr(w.app.state.plugins, "get", lambda i: SimpleNamespace(usable=True) if i in tools else real(i))


def test_the_help_name_and_message_are_plain_text_and_outlive_a_restart(on):
    r = on.owner.post(PAGE, json={"help": " The <b>data</b> team ", "message": "Off on <i>Sunday</i>"})
    assert r.status_code == 200 and r.json()["page"] == {"help": "The <b>data</b> team", "message": "Off on <i>Sunday</i>"}
    assert "Can’t sign in? Ask The &lt;b&gt;data&lt;/b&gt; team." in on.browser().get(DOOR).text
    assert "Ask The &lt;b&gt;data&lt;/b&gt; team to add you" in on.come("u-kai", "guests")[1].text
    assert on.person("u-ben", USERS).get("/api/v1/me").json()["end_user_page"] == {
        "help": "The <b>data</b> team", "message": "Off on <i>Sunday</i>", "files": True, "download": True, "upload": True}
    on.restart()
    assert on.password().get(SWITCH).json()["page"]["help"] == "The <b>data</b> team"
    on.end_user_services(False)
    assert "end_user_page" not in on.password().get("/api/v1/me").json()


@pytest.mark.parametrize("change", [{"off": []}, {"help": "a" * 81}, {"help": "a\nb"},
                                    {"message": "a" * 201}, {"message": 7}, {"more": 1}])
def test_nothing_else_is_saved(on, change):
    assert on.owner.post(PAGE, json={**SHOWN, **change}).status_code == 422
    assert on.owner.get(SWITCH).json()["page"] == SHOWN


def test_only_an_admin_changes_it(on):
    assert on.person("u-ben", USERS).post(PAGE, json=SHOWN).status_code == 403 and on.browser().post(PAGE, json=SHOWN).status_code == 401


def test_only_an_admin_changes_a_plugin_and_only_what_it_has(on):
    good = {"id": "bucket", "switches": {"upload": False}}
    assert on.person("u-ben", USERS).post(PLUGIN, json=good).status_code == 403 and on.browser().post(PLUGIN, json=good).status_code == 401
    for bad in ({"id": "table", "on": True}, {"id": "bucket"}, {"id": "bucket", "on": 1}, {"id": "server", "switches": {"upload": False}},
                {"id": "bucket", "switches": {"upload": "no"}}, {"id": "bucket", "switches": []}, {**good, "more": 1}, {"id": ["bucket"], "on": True}, []):
        assert on.owner.post(PLUGIN, json=bad).status_code == 422, bad
    assert all(s["on"] for p in plugins(on).values() for s in p["switches"])


def test_a_plugin_that_is_off_is_not_sent_and_its_files_and_folders_are_refused(on, monkeypatch):
    connect(on, monkeypatch, "s3", "ec2")
    ben, folder = on.person("u-ben", USERS), {"bucket": "made-up", "prefix": "a/"}
    page = FILES + "pages/buckets/made-up/files"
    assert ben.get(page).json().get("error") != own_page.SWITCHED_OFF and ben.post(KEPT + "/folder", json=folder).status_code == 200
    r = on.owner.post(PLUGIN, json={"id": "bucket", "on": False})
    assert r.status_code == 200 and plugins(on)["bucket"]["state"] == "off"
    for got in (ben.get(page), ben.post(FILES + "files/download", json={}), ben.post(FILES + "files/upload/stop", json={}), ben.post(KEPT + "/folder", json=folder)):
        assert got.status_code == 403 and got.json()["error"] == own_page.SWITCHED_OFF
    shown = on.app.state.own_shown
    rows = [{"kind": "bucket", "key": "a"}, {"kind": "server", "key": "b"}]
    assert shown.of({"rows": rows, "kinds": ["bucket", "server"]}) == {"rows": rows[1:], "kinds": ["server"]}
    assert shown.of({"rows": rows[:1], "kinds": ["bucket"]}) is None and shown.of({"rows": rows}) == {"rows": rows[1:]}


def test_a_switch_that_is_off_shuts_its_own_addresses_only(on):
    ben = on.person("u-ben", USERS)
    calls = {"download": [("POST", "files/download")], "upload": [("POST", "files/upload/start"), ("PUT", "files/upload/part"), ("POST", "files/upload/finish")]}

    def shut() -> set:
        asked = [*calls["download"], *calls["upload"], ("POST", "files/upload/stop"), ("GET", "pages/buckets/made-up/files")]
        return {(m, a) for m, a in asked if ben.request(m, FILES + a, **({"json": {}} if m == "POST" else {})).json().get("error") == own_page.SWITCHED_OFF}

    assert shut() == set()
    for switch, closed in calls.items():
        assert on.owner.post(PLUGIN, json={"id": "bucket", "switches": {switch: False}}).status_code == 200
        assert shut() == set(closed) and ben.get("/api/v1/me").json()["end_user_page"][switch] is False
        on.owner.post(PLUGIN, json={"id": "bucket", "switches": {switch: True}})


def test_owners_are_left_out_where_they_are_not_shown(on):
    assert on.owner.post(PLUGIN, json={"id": "server", "switches": {"owners": False}}).status_code == 200
    rows = [{"kind": k, "key": "a", "owner": {"name": "Ana"}} for k in ("bucket", "server")]
    assert on.app.state.own_shown.of({"rows": rows})["rows"] == [rows[0], {"kind": "server", "key": "a"}]


def test_one_plugin_whose_tool_is_here_stays_on(on, monkeypatch):
    connect(on, monkeypatch, "buckets", "ec2")  # Amazon S3's package plugs in as "buckets"
    assert {i: p["connected"] for i, p in plugins(on).items()} == {"bucket": True, "server": True, "warehouse": False}
    assert on.owner.post(PLUGIN, json={"id": "server", "on": False}).status_code == 200
    r = on.owner.post(PLUGIN, json={"id": "bucket", "on": False})  # Warehouses is on, but shows people nothing
    assert (r.status_code, r.json()["error"]) == (409, own_page.KEEP_ONE) and plugins(on)["bucket"]["state"] == "on"
    on.app.state.own_shown.off |= {"warehouse"}
    r = on.owner.post(PLUGIN, json={"id": "warehouse", "on": True})
    assert (r.status_code, r.json()["error"]) == (409, own_page.NOT_CONNECTED)


def test_the_kinds_switched_off_before_there_were_plugins_are_plugins_that_are_off(on):
    path = on.app.state.own_shown.path
    path.write_text(json.dumps({"v": 1, "off": ["server"], "help": "the Data team", "message": ""}))
    path.chmod(0o600)
    on.restart()
    on.owner = on.password()
    now = on.owner.get(SWITCH).json()
    assert {p["id"]: p["state"] for p in now["plugins"]} == {"bucket": "on", "server": "off", "warehouse": "on"} and now["page"]["help"] == "the Data team"
    on.owner.post(PLUGIN, json={"id": "bucket", "switches": {"upload": False}})
    saved = json.loads(path.read_text())
    assert saved["off"] == ["server"] and saved["help"] == "the Data team"  # an older console still reads it
    assert not own_page.Shown(path.parent).allows("bucket", "upload")


def test_the_switch_the_pins_and_the_settings_are_kept_under_the_names_from_before(on):
    """The files keep the names a console from before 2026-12-27 gave them, so an update, and going back, loses nothing."""
    assert on.person("u-ben", USERS).post(KEPT + "/pin", json={"pin": "bucket/lake", "on": True}).status_code == 200
    assert on.owner.post(PAGE, json={"help": "the Data team", "message": ""}).status_code == 200
    folder = on.app.state.own_shown.path.parent
    switch = folder / "my-access.json"
    switch.write_text(json.dumps({"v": 1, "on": True, "tested": IDP_ENTITY, "at": 1766700000}))
    switch.chmod(0o600)
    assert on.app.state.end_user_services.path == switch and (folder / "own-page-settings.json").is_file() and len(list((folder / "own-pages").iterdir())) == 1
    assert not [p.name for p in folder.iterdir() if "end-user" in p.name]
    on.restart()
    assert on.app.state.end_user_services.on() and on.password().get(SWITCH).json()["page"]["help"] == "the Data team"
    assert on.person("u-ben", USERS).get(KEPT).json()["pins"] == ["bucket/lake"]


def test_a_later_plugin_waits_until_an_admin_adds_it(tmp_path):
    later = EndUserPlugin("table", "Find data", "Search.", "catalog", "Data catalog", ())
    shown = own_page.Shown(tmp_path, (*PLUGINS, later))
    assert not shown.on("table") and shown.view(lambda p: True)[-1]["state"] == "new"
    assert shown.change("table", True, {}, lambda p: True) == "" and own_page.Shown(tmp_path, (*PLUGINS, later)).on("table")
    shown.change("table", False, {}, lambda p: True)
    assert shown.view(lambda p: True)[-1]["state"] == "off" and not own_page.Shown(tmp_path).on("table")


def test_the_checks_name_the_group_and_the_address_and_hold_turning_on_back(on):
    now = on.owner.get(SWITCH).json()
    assert now["users"] == {"done": True, "name": "Tidewater users"} and now["aws_address"] is False and now["on"] is True  # it stays on
    on.app.state.team_aws.save("https://made-up.awsapps.com/start", "us-east-1", "", "Sam")
    assert on.owner.get(SWITCH).json()["aws_address"] is True
    on.both("")
    on.end_user_services()
    assert on.owner.get(SWITCH).json()["users"] == {"done": False, "name": ""}
