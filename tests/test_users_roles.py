"""Console users and roles: the console keeps no accounts; people sign in
through the identity provider and their directory groups become console roles at that moment. These tests cover the
console team (admin), a viewer (a mapped role), a person with no role, a person removed from a group (or the
directory) and a console that would be left with no admin at all. Made-up people and groups only; offline."""

from __future__ import annotations

from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

import os

from fake_entra import ADMINS, READERS, SECRET, FakeEntra
from fake_idp import FakeClock, FakeIdP
from test_console import become, sample_console
from tidewater_console import sample, session
from tidewater_console.app import create_app
from tidewater_console.signin.providers import EntraProvider
from tidewater_console.settings import Settings, SettingsError, load, read_file

KEY = b"u" * 40
SAM, JORDAN = "sam-rivera", "jordan-lee"  # the made-up admin, and somebody who is none (test_console.py, become)


# --- groups to roles -------------------------------------------------------------------------------------------

def test_the_admin_group_gives_the_team_role_and_nothing_else():
    s = Settings(admin_group="console-admins")
    assert s.roles_for(["console-admins"]) == ["tidewater_admin"]
    assert s.roles_for(["console-admins", "console-admins"]) == ["tidewater_admin"]
    assert s.roles_for(["strangers"]) == [] and s.roles_for([]) == [] and s.roles_for(()) == []


def test_admin_and_mapped_groups_add_up_once_each():
    s = load({"TIDEWATER_CONSOLE_ADMIN_GROUP": "console-admins",
              "TIDEWATER_CONSOLE_GROUP_ROLES": "readers=reader,console-admins=reader,ops=tidewater_admin,ops=reader"})
    assert s.roles_for(["console-admins"]) == ["tidewater_admin"] == s.roles_for(["ops", "console-admins"])
    assert s.roles_for(["readers"]) == [] and s.unknown_roles() == ["reader"]


def test_no_admin_group_set_makes_no_one_admin_even_a_group_with_no_name():
    s = Settings(admin_group="")
    assert s.roles_for(["", "console-admins"]) == []


def test_a_mapping_to_the_team_role_is_a_second_way_onto_the_team():
    s = load({"TIDEWATER_CONSOLE_ADMIN_GROUP": "console-admins", "TIDEWATER_CONSOLE_GROUP_ROLES": "ops=edw_admin"})
    assert s.roles_for(["ops"]) == ["tidewater_admin"]


def test_a_renamed_team_role_leaves_the_old_name_without_a_meaning():
    s = load({"TIDEWATER_CONSOLE_TEAM_ROLE": "house_admin", "TIDEWATER_CONSOLE_ADMIN_GROUP": "console-admins",
              "TIDEWATER_CONSOLE_GROUP_ROLES": "old=edw_admin"})
    assert s.roles_for(["console-admins"]) == ["house_admin"]
    assert s.roles_for(["old"]) == [] and s.unknown_roles() == ["edw_admin"]


# What saved settings say, and who was on the console team by them before the default had its new name. The same people are now.
SAVED = {
    "no team role named, a group by the old name": ({"GROUP_ROLES": "ops=edw_admin,ops=reader,readers=reader"}, {"console-admins", "ops"}),
    "the old name written out": ({"TEAM_ROLE": "edw_admin", "GROUP_ROLES": "ops=edw_admin,readers=tidewater_admin"}, {"console-admins", "ops"}),
    "a name of their own": ({"TEAM_ROLE": "house_admin", "GROUP_ROLES": "ops=edw_admin,readers=tidewater_admin,crew=house_admin"}, {"console-admins", "crew"}),
    "the new name written out": ({"TEAM_ROLE": "tidewater_admin", "GROUP_ROLES": "ops=edw_admin,crew=tidewater_admin"}, {"console-admins", "crew"}),
    "an unknown name": ({"GROUP_ROLES": "ops=admin,crew=edw_admins,readers=reader"}, {"console-admins"}),
}


@pytest.mark.parametrize("said", SAVED)
def test_the_new_name_of_the_team_role_gives_nobody_a_right_and_takes_none(said):
    says, team = SAVED[said]
    s = load({"TIDEWATER_CONSOLE_ADMIN_GROUP": "console-admins", **{f"TIDEWATER_CONSOLE_{k}": v for k, v in says.items()}})
    assert {g for g in ("console-admins", "ops", "readers", "crew", "strangers") if s.team_role in s.roles_for([g])} == team
    assert s.team_role == says.get("TEAM_ROLE", "tidewater_admin")


def test_the_old_name_in_a_settings_file_is_understood_too(tmp_path):
    f = tmp_path / "settings.toml"
    f.write_text('admin_group = "console-admins"\ngroup_roles = "ops=edw_admin,readers=reader"\n')
    env = {"TIDEWATER_CONSOLE_SETTINGS_FILE": str(f)}
    read_file(env)
    s = load(env)
    assert s.roles_for(["ops"]) == [s.team_role] == ["tidewater_admin"] and s.roles_for(["readers"]) == []


def test_a_group_already_mapped_to_the_new_name_is_on_the_team_as_the_changelog_says():
    s = load({"TIDEWATER_CONSOLE_GROUP_ROLES": "crew=tidewater_admin"})
    assert s.roles_for(["crew"]) == [s.team_role]


@pytest.mark.parametrize("raw", ["readers=", "=reader", "readers=Reader", "readers=read-only", "readers", "readers=r"])
def test_a_mapping_that_cannot_work_stops_the_console(raw):
    with pytest.raises(SettingsError, match="group=role"):
        load({"TIDEWATER_CONSOLE_GROUP_ROLES": raw})



def test_a_group_name_with_an_equals_sign_maps_on_its_last_one():
    assert load({"TIDEWATER_CONSOLE_GROUP_ROLES": "a=b=reader"}).group_roles == {"a=b": ["reader"]}


# --- no admin left: the console will not start without a way onto the team ---------------------------------------

def saml_env() -> dict[str, str]:
    env = FakeIdP(FakeClock()).env()
    env.pop("TIDEWATER_CONSOLE_GROUP_ROLES")
    return env


@pytest.mark.parametrize("value", [None, "", "   "])
def test_live_sign_in_with_no_admin_group_is_refused(value):
    env = saml_env()
    env.pop("TIDEWATER_CONSOLE_ADMIN_GROUP")
    if value is not None:
        env["TIDEWATER_CONSOLE_ADMIN_GROUP"] = value
    with pytest.raises(SettingsError, match="TIDEWATER_CONSOLE_ADMIN_GROUP"):
        load(env)


def test_live_entra_with_no_admin_group_is_refused(tmp_path):
    env = FakeEntra().env(str(tmp_path / "secret"))
    env["TIDEWATER_CONSOLE_ADMIN_GROUP"] = " "
    with pytest.raises(SettingsError, match="TIDEWATER_CONSOLE_ADMIN_GROUP"):
        load(env)


def test_a_mapping_onto_the_team_does_not_stand_in_for_the_admin_group():
    env = saml_env()
    env.pop("TIDEWATER_CONSOLE_ADMIN_GROUP")
    env["TIDEWATER_CONSOLE_GROUP_ROLES"] = "ops=edw_admin"
    with pytest.raises(SettingsError, match="TIDEWATER_CONSOLE_ADMIN_GROUP"):
        load(env)


@pytest.mark.parametrize("value", ["console-admins,ops", "console-admins, ops", "console-admins;ops"])
def test_an_admin_group_written_as_a_list_is_refused_not_left_matching_no_one(value):
    # It matched no group, so no one at all was on the console team.
    env = {**saml_env(), "TIDEWATER_CONSOLE_ADMIN_GROUP": value}
    with pytest.raises(SettingsError) as e:
        load(env)
    assert "one group" in str(e.value) and "TIDEWATER_CONSOLE_GROUP_ROLES" in str(e.value)
    with pytest.raises(SettingsError, match="one group"):
        load({"TIDEWATER_CONSOLE_ADMIN_GROUP": value})  # sample mode too: the same setting goes live later


def test_spaces_around_the_admin_group_are_not_part_of_it():
    s = load({**saml_env(), "TIDEWATER_CONSOLE_ADMIN_GROUP": "  console-admins  "})
    assert s.roles_for(["console-admins"]) == ["tidewater_admin"]


def test_entra_group_ids_match_whatever_their_letter_case():
    # Entra writes object IDs in small letters; one pasted in capitals matched no one.
    up_admins, up_readers = ADMINS.upper(), READERS.upper()
    s = load({"TIDEWATER_CONSOLE_ADMIN_GROUP": up_admins, "TIDEWATER_CONSOLE_GROUP_ROLES": f"{up_readers}=tidewater_admin"})
    assert s.roles_for([ADMINS]) == ["tidewater_admin"]
    assert s.roles_for([READERS]) == ["tidewater_admin"]
    assert s.roles_for([ADMINS.upper(), READERS]) == ["tidewater_admin"]
    assert Settings(admin_group=up_admins, group_roles={up_readers: ["tidewater_admin"]}).roles_for([READERS]) == ["tidewater_admin"]


def test_group_names_that_are_not_ids_keep_their_letter_case():
    s = load({"TIDEWATER_CONSOLE_ADMIN_GROUP": "Console-Admins", "TIDEWATER_CONSOLE_GROUP_ROLES": "Readers=tidewater_admin"})
    assert s.roles_for(["console-admins", "readers"]) == []
    assert s.roles_for(["Console-Admins"]) == s.roles_for(["Readers"]) == ["tidewater_admin"]


# --- admin and viewer through the console (sample mode: made-up people and tools) -------------------------------

def as_person(c: TestClient, pid: str) -> TestClient:
    become(c, pid)
    return c


@pytest.fixture()
def console(tmp_path):
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_TAGS_FILE=str(tmp_path / "cfg" / "tags.toml"),
                       TIDEWATER_CONSOLE_NAMING_FILE=str(tmp_path / "cfg" / "naming.toml"))
    c.get("/signin/start")
    return c


TEAM_ONLY = [("PUT", "/api/v1/settings/tags", {"rules": [], "base": "none"}, "tag rules"),
             ("PUT", "/api/v1/settings/naming", {"patterns": {}, "base": "none"}, "naming rule")]


@pytest.mark.parametrize("pid", [JORDAN])
@pytest.mark.parametrize("method,path,body,words", TEAM_ONLY)
def test_a_viewer_is_refused_every_team_change_in_plain_words(console, pid, method, path, body, words):
    as_person(console, pid)
    r = console.request(method, path, json=body)
    assert r.status_code == 403
    msg = r.json()["error"]
    assert msg.startswith("Only the console team") and words in msg


@pytest.mark.parametrize("method,body", [("GET", None), ("PUT", {"section": "house", "values": {}})])
def test_a_tools_settings_are_not_there_for_who_is_no_admin(console, method, body):
    as_person(console, JORDAN)
    assert console.request(method, "/api/v1/plugins/lamps/settings", json=body).status_code == 404


def test_the_admin_is_let_through_where_viewers_are_refused(console):
    as_person(console, SAM)
    for method, path, body, _ in TEAM_ONLY:
        assert console.request(method, path, json=body).status_code != 403, path


def test_a_viewer_sees_no_now_agent_rows_or_tool_list(console):
    as_person(console, JORDAN)
    assert console.get("/api/v1/plugins/now").json() == {"lines": []}
    assert console.get("/api/v1/plugins/agents").json() == {"rows": []}
    assert console.get("/api/v1/catalog").json()["tools"] == []
    as_person(console, SAM)
    assert console.get("/api/v1/catalog").json()["tools"]
    assert console.get("/api/v1/plugins/now").json()["lines"]


def test_the_shared_rules_are_the_teams_to_read_and_save(console):
    as_person(console, JORDAN)
    for path in ("/api/v1/settings/tags", "/api/v1/settings/naming"):
        r = console.get(path)
        assert r.status_code == 403 and r.json()["error"].startswith("Only the console team")
    as_person(console, SAM)
    assert console.get("/api/v1/settings/tags").status_code == 200


def test_each_person_sees_only_the_tabs_for_their_roles(console):
    def tabs(pid: str) -> dict[str, list[str]]:
        as_person(console, pid)
        return {p["id"]: [t["key"] for t in p["tabs"]] for p in console.get("/api/v1/plugins").json()["plugins"]}
    team, seen = tabs(SAM), tabs(JORDAN)
    assert "lamps-overview" in team["lamps"] and "chat" in team["lamps"]
    assert "lamps-overview" not in seen.get("lamps", []) and "chat" not in seen.get("lamps", [])
    assert set(seen.get("lamps", [])) <= set(team["lamps"])
    me = console.get("/api/v1/me").json()
    assert me["roles"] == ["reader"] and me["team_role"] == ""  # the team role's name is told to who holds it, only


def test_a_viewer_cannot_open_a_team_page_by_its_address(console):
    as_person(console, JORDAN)
    assert console.get("/api/v1/plugins/lamps/pages/lamps-overview").status_code in (403, 404)
    assert console.post("/api/v1/plugins/lamps/chat/chat", json={"text": "hello"}).status_code in (403, 404)


def test_switching_away_from_the_only_admin_does_not_lock_the_sample_out(console):
    as_person(console, JORDAN)
    assert console.put("/api/v1/settings/tags", json={"rules": [], "base": "none"}).status_code == 403
    as_person(console, SAM)
    assert "tidewater_admin" in console.get("/api/v1/me").json()["roles"]


@pytest.mark.parametrize("team", ["reader", "data_owner", "house_admin"])
def test_in_sample_mode_the_made_up_admin_is_on_the_team_whatever_it_is_called(team):
    assert sample.person(team) == {"id": SAM, "name": "Sam Rivera", "roles": [team]}


# --- removed people (live sign-in through a fake identity provider; nothing real) --------------------------------

@pytest.fixture()
def live(tmp_path):
    clock = FakeClock(datetime.now(timezone.utc).replace(microsecond=0))
    idp = FakeIdP(clock)
    settings = load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path),
                     "TIDEWATER_CONSOLE_TAGS_FILE": str(tmp_path / "cfg" / "tags.toml")})
    app = create_app(settings, key=KEY, folder=None)
    return idp, TestClient(app, base_url="https://console.test")


def sign_in(idp: FakeIdP, c: TestClient, groups: tuple[str, ...] | None, user: str = "u-kai", name: str = "Kai", let_in: bool = True) -> dict:
    """let_in=False: they are refused at the sign-in, and no session is kept."""
    r = c.get("/signin/start", follow_redirects=False)
    rid = FakeIdP.request_id(r.headers["location"])
    r = c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(user_id=user, name=name, in_response_to=rid,
                                                                      groups=groups), "RelayState": rid},
               follow_redirects=False)
    if not let_in:
        assert r.status_code == 403 and "only for admins" in r.text and c.get("/api/v1/me").status_code == 401
        return {}
    assert r.status_code == 303
    return c.get("/api/v1/me").json()


def can_save_tags(c: TestClient) -> bool:
    return c.put("/api/v1/settings/tags", json={"rules": [], "base": "none"}).status_code not in (401, 403)


def test_an_admin_taken_off_the_team_is_refused_at_their_next_sign_in(live):
    idp, c = live
    assert sign_in(idp, c, ("console-admins",))["roles"] == ["tidewater_admin"] and can_save_tags(c)
    c.post("/signin/sign-out")
    assert c.get("/api/v1/me").status_code == 401
    sign_in(idp, c, ("readers",), let_in=False)
    assert not can_save_tags(c)


@pytest.mark.parametrize("groups", [("strangers",), ("readers",), (), None])
def test_a_person_who_is_in_no_admin_group_is_refused_and_sees_nothing(live, groups):
    idp, c = live
    sign_in(idp, c, groups, let_in=False)
    assert {c.get(f"/api/v1/{path}").status_code for path in ("plugins", "plugins/now", "catalog", "people")} == {401}
    assert not can_save_tags(c)


def test_a_sign_in_kept_from_before_opens_nothing_for_who_is_no_admin(live):
    _, c = live  # an older console kept one for anybody the directory let in
    c.cookies.set(session.COOKIE, c.app.state.sessions.issue("u-kai", "Kai", [], 600, ["readers"]))
    assert c.get("/api/v1/me").status_code == 401 and not can_save_tags(c)


def test_roles_held_in_a_sign_in_last_until_it_ends_then_the_directory_decides(tmp_path):
    # The directory's groups are asked at sign-in only (docs/sign-in.md): a person taken out of the admin group keeps the team role until
    # their sign-in ends (TIDEWATER_CONSOLE_SESSION_MINUTES at most), then needs the directory's word again.
    now = [1_900_000_000.0]
    clock = FakeClock(datetime.fromtimestamp(now[0], timezone.utc))
    idp = FakeIdP(clock)
    settings = load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_SESSION_MINUTES": "5",
                     "TIDEWATER_CONSOLE_TAGS_FILE": str(tmp_path / "cfg" / "tags.toml")})
    app = create_app(settings, key=KEY, folder=None, clock=lambda: now[0])
    c = TestClient(app, base_url="https://console.test")
    cookie = app.state.sessions.issue("u-kai", "Kai", [], 300, ["console-admins"])
    c.cookies.set(session.COOKIE, cookie)
    assert c.get("/api/v1/me").json()["roles"] == ["tidewater_admin"]
    now[0] += 299
    assert c.get("/api/v1/me").status_code == 200
    now[0] += 1
    assert c.get("/api/v1/me").status_code == 401
    assert c.put("/api/v1/settings/tags", json={"rules": [], "base": "none"}).status_code == 401


def test_two_people_at_once_are_told_apart(live):
    idp, admin = live
    second, viewer = (TestClient(admin.app, base_url="https://console.test") for _ in range(2))
    assert sign_in(idp, admin, ("console-admins",), "u-ana", "Ana")["roles"] == ["tidewater_admin"]
    assert sign_in(idp, second, ("console-admins",), "u-cy", "Cy")["person"]["name"] == "Cy"
    sign_in(idp, viewer, ("readers",), "u-bo", "Bo", let_in=False)
    assert admin.get("/api/v1/me").json()["person"]["name"] == "Ana" and can_save_tags(admin)
    assert second.get("/api/v1/me").json()["person"]["name"] == "Cy" and not can_save_tags(viewer)


def test_a_cookie_with_roles_written_in_by_hand_is_not_believed(live):
    idp, c = live
    sign_in(idp, c, ("console-admins",))
    real = c.cookies.get(session.COOKIE)
    forged = session.make(b"x" * 40, "u-kai", "Kai", ["tidewater_admin"], 3600)
    c.cookies.set(session.COOKIE, forged)
    assert c.get("/api/v1/me").status_code == 401
    head, body, sig = real.split(".")
    other = session.make(KEY, "u-kai", "Kai", ["tidewater_admin"], 3600).split(".")[1]
    c.cookies.set(session.COOKIE, f"{head}.{other}.{sig}")
    assert c.get("/api/v1/me").status_code == 401


def test_entra_admins_by_an_id_written_in_capitals_sign_in_and_nobody_else(tmp_path):
    secret = tmp_path / "entra.secret"
    secret.write_text(SECRET + "\n")
    os.chmod(secret, 0o600)
    entra = FakeEntra()
    env = {**entra.env(str(secret)), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path),
           "TIDEWATER_CONSOLE_ADMIN_GROUP": ADMINS.upper(), "TIDEWATER_CONSOLE_GROUP_ROLES": f"{READERS.upper()}=reader"}
    settings = load(env)
    app = create_app(settings, key=KEY, folder=None, provider=EntraProvider(settings, fetch=entra.fetch))

    def roles(groups: list[str]) -> list[str] | None:
        c = TestClient(app, base_url="https://console.test")
        url = c.get("/signin/start", follow_redirects=False).headers["location"]
        r = c.post("/signin/oidc/callback", data=entra.sign_in(url, groups=groups), follow_redirects=False,
                   headers={"Origin": "https://login.microsoftonline.com"})
        me = c.get("/api/v1/me")
        assert (r.status_code, me.status_code) in ((303, 200), (403, 401))
        return me.json()["roles"] if r.status_code == 303 else None

    assert roles([ADMINS]) == ["tidewater_admin"]
    assert roles([READERS]) is None and roles([]) is None
