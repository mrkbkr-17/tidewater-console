"""The sign-in pages, the server's part: the sign-in page with AWS first, the one for when AWS did not work, a test of the sign-in
that is on, and that their words come from one file. Offline, a fake identity provider."""

from __future__ import annotations

import json
import re

from fastapi.testclient import TestClient

from fake_idp import FakeIdP
from test_first_run import idp_metadata
from test_signin_choice import CHOICE, PASSWORD, World, world  # noqa: F401
from tidewater_console import session
from tidewater_console.firstrun import kdf, state
from tidewater_console.firstrun.web import STEPS_HEAD
from tidewater_console.signin.words import WORDS
from tidewater_console.signin.web import AWS_ASKED

IC = "/api/v1/identity-center"
W, D = WORDS["signin"], WORDS["down"]


def answer(w: World, c, rid: str, **how):
    return c.post("/signin/saml/acs", data={"SAMLResponse": w.idp.response(in_response_to=rid, **how), "RelayState": rid})


def test_aws_comes_first_and_the_password_is_one_press_away(world):  # noqa: F811
    plain = world.browser()
    world.make_owner()
    page = plain.get("/signin/local").text
    assert W["aws"] not in page and W["instead"] not in page and 'name="password"' in page   # password only
    assert "You carry on where you stopped." in page   # the setup is not through yet
    world.turn_on_aws(world.by_password())
    c = world.browser()
    page = c.get("/signin/local", params={"next": "/app/x"}).text
    assert W["title"] in page and W["aws"] in page and W["instead"] in page and 'name="password"' not in page
    page = c.get("/signin/local", params={"next": "/app/x", "owner": "1"}).text
    assert W["name"] in page and W["button"] in page and "sudo tidewater-console setup-code" in page
    # A wrong password keeps the form open, with what is wrong said at it.
    page = c.post("/signin/local", data={"name": "Sam", "password": "wrong", "next": "/app/x"}).text
    assert "isn’t right" in page and W["button"] in page
    r = c.post("/signin/local", data={"name": "Sam", "password": PASSWORD, "next": "/app/x"})
    assert r.status_code in (303, 429)  # 429: too soon after the wrong one


def test_the_setup_pages_show_the_three_steps_and_create_the_admin_account(world):  # noqa: F811
    c = world.browser()
    code = world.app.state.first_run.codes.make("setup")
    page = c.get("/signin/setup").text
    assert STEPS_HEAD in page and "Step 3 of 9 · Create the admin account" in page and "<h1>Create the admin account</h1>" in page
    assert 'action="/signin/setup/owner"' in page and 'type="hidden"' not in page
    assert re.findall(r'<input [^>]*name="(\w+)"', page) == ["code", "name", "password", "password_again"]
    assert c.post("/signin/setup/code", data={"code": code}).status_code == 303
    page = c.get("/signin/setup").text
    assert STEPS_HEAD in page and "<h1>Create the admin account</h1>" in page and "This account runs the whole console." in page
    assert "Admin name" in page and 'value="admin"' in page and 'action="/signin/setup/owner"' in page
    assert re.findall(r'<input [^>]*name="(\w+)"', page) == ["name", "password", "password_again"]
    # An error is said at its field, and the name typed is kept, not "admin" again; one left empty stays empty.
    page = c.post("/signin/setup/owner", data={"name": "Kim", "password": "short", "password_again": "short"}).text
    assert 'id="password-err"' in page and 'value="Kim"' in page and 'value="admin"' not in page and STEPS_HEAD in page
    page = c.post("/signin/setup/owner", data={"name": "", "password": PASSWORD, "password_again": PASSWORD}).text
    assert 'id="name-err"' in page and 'value="admin"' not in page
    assert c.post("/signin/setup/owner", data={"name": "admin", "password": PASSWORD, "password_again": PASSWORD}).status_code == 303
    assert c.get("/api/v1/me").json()["person"] == {"id": "owner", "name": "admin"}


def test_the_first_pages_show_the_four_steps_and_ask_no_tool(world):  # noqa: F811
    """The budget has no step of its own any more, so no tool is asked anything before the admin account is there."""
    from test_tool_steps import step
    tool = world.transport.tools["buckets"]
    tool.manifest["setup_steps"] = [step("aws-connect")]
    world.app.state.first_run.codes.make("setup")
    page = world.browser().get("/signin/setup").text
    assert STEPS_HEAD in page and "Monthly budget" not in page and tool.got == []


def test_the_first_pages_have_the_web_apps_look_and_load_only_its_fonts(world):  # noqa: F811
    c = world.browser()
    world.app.state.first_run.codes.make("setup")
    first = c.get("/signin/setup")
    world.make_owner()
    signin = world.browser().get("/signin/local")
    for r in (first, signin):
        page, rule = r.text, r.headers["content-security-policy"]
        assert '<span class="br">Tidewater</span>' in page and "<h1>" in page.split('<main>')[1].split('class="card"')[0]
        assert "default-src 'none'" in rule and "font-src 'self';" in rule and "script" not in rule and "unsafe" not in rule
        asked = re.findall(r"url\(([^)]*)\)", page)
        assert len(asked) == 5 and all(a.startswith("/signin/fonts/") for a in asked) and "http" not in page
    assert STEPS_HEAD in first.text and STEPS_HEAD not in signin.text
    # The button stands under the card, not in it.
    assert re.search(r"</div>\s*<button>Sign in as admin</button></form>", signin.text)


def test_the_fonts_of_the_first_pages_are_the_web_apps_own_and_nothing_else(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    assets = tmp_path / "dist" / "assets"
    assets.mkdir(parents=True)
    (assets / "geist-sans-latin-400-normal-AbC1.woff2").write_bytes(b"wOF2 made up")
    (assets / "index-1.js").write_text("secret()")
    c = World(tmp_path, TIDEWATER_CONSOLE_WEB_DIR=str(tmp_path / "dist")).browser()
    r = c.get("/signin/fonts/geist-sans-400.woff2")  # before anyone signed in
    assert r.status_code == 200 and r.content == b"wOF2 made up" and r.headers["content-type"] == "font/woff2"
    for name in ("newsreader.woff2", "index-1.js", "*", "..%2Fassets%2Findex-1.js", "geist-sans-latin-400-normal-AbC1.woff2"):
        assert c.get("/signin/fonts/" + name).status_code == 404, name


def test_recovery_shows_no_steps_and_fills_in_nothing(world):  # noqa: F811
    world.make_owner()
    c = world.browser()
    code = world.app.state.first_run.codes.make("recovery")
    assert STEPS_HEAD not in c.get("/signin/setup").text
    c.post("/signin/setup/code", data={"code": code})
    page = c.get("/signin/setup").text
    assert "<h1>Set a new password</h1>" in page and "This also signs the admin account out everywhere." in page
    assert STEPS_HEAD not in page and "value=" not in page


def test_an_admin_account_made_by_an_earlier_build_still_signs_in(world):  # noqa: F811
    """owner.json as the January build of 2026-12-24 wrote it, with a name that is not "admin"."""
    folder = world.app.state.first_run.folder
    state.write(folder / "owner.json", {
        "v": 1, "name": "Sam O’Neill", "made": 1766500000, "valid_after": 1766500000, "totp": None,
        "password": {"kdf": "scrypt", "n": 131072, "r": 8, "p": 1, "salt": "64d15f4113430e3e54e861e92387d06f",
                     "hash": "6444d9ef78b670361ecb42ede1b55ee69ebe55c62aa3236e808769c3d97cac36"}})
    before = (folder / "owner.json").read_bytes()
    c = world.browser()
    assert c.post("/signin/local", json={"name": "sam o’neill", "password": "harbour lantern quiet gravel"}).json()["ok"]
    assert c.get("/api/v1/me").json()["person"] == {"id": "owner", "name": "Sam O’Neill"}
    assert (folder / "owner.json").read_bytes() == before


def test_no_answer_from_aws_offers_the_password_at_once(world):  # noqa: F811
    world.turn_on_aws(world.make_owner())
    c = world.browser()
    go = c.get("/signin/external").headers["location"]
    page = c.get("/signin/local").text  # back without an answer
    assert D["title"] in page and D["none"] in page and D["again"] in page and W["button"] in page and D["foot"] in page
    # The answer comes after all: the browser forgets it, and the next sign-in page is the usual one.
    assert answer(world, c, FakeIdP.request_id(go), user_id="u-ana", groups=("crew",)).status_code == 303
    assert AWS_ASKED not in c.cookies
    c.post("/signin/sign-out")
    assert D["title"] not in c.get("/signin/local").text
    # So does the owner's password.
    c.get("/signin/external")
    assert c.post("/signin/local", json={"name": "Sam", "password": PASSWORD}).json()["ok"] and AWS_ASKED not in c.cookies


def test_a_refused_answer_says_why_and_offers_the_password(world):  # noqa: F811
    world.turn_on_aws(world.make_owner())
    c = world.browser()
    rid = FakeIdP.request_id(c.get("/signin/external").headers["location"])
    r = answer(world, c, rid, user_id="u-ana", groups=("crew",), audience="https://elsewhere")
    assert r.status_code == 403 and D["title"] in r.text and "meant for another application" in r.text and W["button"] in r.text
    assert session.COOKIE not in c.cookies and D["none"] not in c.get("/signin/local").text
    # Outside the group: that page stays its own, with no word of AWS not working.
    rid = FakeIdP.request_id(c.get("/signin/external").headers["location"])
    r = answer(world, c, rid, user_id="u-x", groups=("others",))
    assert r.status_code == 403 and "You can’t use Tidewater yet" in r.text and D["title"] not in r.text


def test_the_sign_in_that_is_on_is_tested_again_and_nothing_else_changes(world):  # noqa: F811
    owner = world.make_owner()
    assert owner.post(IC + "/test", params={"what": "active"}, json={}).status_code == 409  # none is on
    world.turn_on_aws(owner)
    ana = world.by_aws("u-ana", "crew")
    first = owner.get(IC).json()
    assert first["last_test"]["worked"] is True

    def test_again(**how):
        rid = FakeIdP.request_id(owner.post(IC + "/test", params={"what": "active"}, json={}).json()["go"])
        return answer(world, owner, rid, **how)
    r = test_again(user_id="u-kai", groups=("crew",))
    assert r.status_code == 303 and r.headers["location"] == "/app/settings/sign-in"
    assert owner.get("/api/v1/me").json()["person"]["id"] == "owner"  # it signed no one in
    bad = test_again(audience="https://elsewhere")
    assert bad.status_code == 303 and bad.headers["location"] == "/app/sign-in/test-failed"
    now = owner.get(IC).json()
    assert now["last_test"]["worked"] is False and {**now, "last_test": 0, "failed": None} == {**first, "last_test": 0}
    owner.post(CHOICE, json={"choice": "aws"})
    assert ana.get("/api/v1/me").json()["roles"] == ["tidewater_admin"]  # still in
    r = test_again(user_id="u-kai", groups=("guests",))  # not in the group for admins
    assert r.headers["location"] == "/app/sign-in/test-failed" and owner.get(IC).json()["failed"]["reason"] == "not_in_group"
    assert world.browser().post(IC + "/test", params={"what": "active"}, json={}).status_code == 403  # admins only


def test_a_test_of_a_new_file_does_not_count_for_the_one_that_is_on(world):  # noqa: F811
    owner = world.make_owner()
    world.turn_on_aws(owner)
    before = owner.get(IC).json()["last_test"]
    owner.post(IC + "/file", content=idp_metadata(world.idp))
    rid = FakeIdP.request_id(owner.post(IC + "/test", json={}).json()["go"])
    assert answer(world, owner, rid, user_id="u-ana", groups=("crew",)).headers["location"] == "/app/sign-in/admins"
    assert owner.get(IC).json()["last_test"] == before


def test_a_new_download_takes_the_address_of_now_only_while_aws_sign_in_is_not_on(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    world = World(tmp_path, TIDEWATER_CONSOLE_URL="")  # no proxy: the address is the one in the browser
    FILE, there = "/signin/identity-center/metadata.xml", "https://moved.test"
    c = world.make_owner()
    fr = world.app.state.first_run
    elsewhere = TestClient(world.app, base_url=there, follow_redirects=False)
    assert elsewhere.post("/signin/local", json={"name": "Sam", "password": PASSWORD}).json()["ok"]
    ours = c.get(IC).json()["address"]
    # Never switched on: the address follows the page, and a draft made for the old one goes.
    assert ours in c.get(FILE).text
    c.post(IC + "/file", content=idp_metadata(world.idp))
    assert c.get(FILE).status_code == 200 and c.get(IC).json()["file_saved"] is True  # the same address: kept
    view = elsewhere.get(IC).json()
    assert view["address"] == there and view["file_saved"] is True  # looking changes nothing
    assert f"{there}/signin/saml/acs" in elsewhere.get(FILE).text
    view = c.get(IC).json()
    assert view["base"] == there and view["file_saved"] is False and view["address"] == ours
    # On: the address stays, also in the file.
    assert c.get(FILE).status_code == 200
    world.turn_on_aws(c)
    on = c.get(IC).json()
    assert elsewhere.get(IC).json()["address"] == ours and there not in elsewhere.get(FILE).text
    assert c.get(IC).json() == on and fr.slot.provider is not None
    # Switched off: turned on again while the address is the same, set up anew after a download at another.
    assert c.post(CHOICE, json={"choice": "password"}).json()["aws_ready"] is True
    c.get(FILE)
    assert c.get(CHOICE).json()["aws_ready"] is True
    elsewhere.get(FILE)
    assert c.get(CHOICE).json()["aws_ready"] is False and c.get(IC).json()["on"] is False
    assert c.post(CHOICE, json={"choice": "aws"}).json()["on"] is False


def test_where_the_tools_are_comes_with_the_choice(world):  # noqa: F811
    c = world.make_owner()
    assert c.get(CHOICE).json()["next"] == "/app/first-run#start"
    world.app.state.first_run.progress.finish()
    assert c.get(CHOICE).json()["next"] == "/app/first-run#start"   # the list of steps is through, the tools question is still open
    world.app.state.first_run.progress.mark("tools-chosen")
    assert c.post(CHOICE, json={"choice": "password"}).json()["next"] == "/app/"


def test_the_words_offer_no_company_sign_in():
    assert "Entra" not in json.dumps({k: v for k, v in WORDS.items() if k != "beyond"})
