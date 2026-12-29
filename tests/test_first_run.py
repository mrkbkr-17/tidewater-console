"""The first run and the owner's sign-in (docs/first-run.md): the setup code, the owner, the authenticator app, wrong
tries and the lock, resuming, recovery, Identity Center set up from the console, the commands the packages call,
the certificate and where the console listens. Offline, made-up values, a fake identity provider."""

from __future__ import annotations

import asyncio
import base64
import io
import os
import re
import ssl
import stat
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from cryptography import x509
from fastapi.testclient import TestClient

from fake_idp import FakeIdP
from tidewater_console import tag_rules
from tidewater_console.app import create_app
from tidewater_console.firstrun import cli, kdf, state, tls, totp
from tidewater_console.firstrun.identity_center import (IdentityCenterSetup, MetadataRefused, parse_idp_metadata,
                                                        sp_metadata)
from tidewater_console.firstrun.owner import Owner, OwnerRefused, check_new
from tidewater_console.firstrun.progress import SIGNIN_CHOSEN, TOOLS_CHOSEN, Progress
from tidewater_console.firstrun.setup_code import SetupCode, tidy
from tidewater_console.firstrun.web import START_SCRIPT
from tidewater_console.settings import SettingsError, load

KEY = b"k" * 40
BASE = "https://console.test"
PASSWORD = "four unrelated words here"


@pytest.fixture(autouse=True)
def same_umask():
    """drop_to_owner sets the process's umask (as the commands do); the other tests' files must not change mode."""
    old = os.umask(0o022)
    os.umask(old)
    yield
    os.umask(old)


@pytest.fixture(autouse=True)
def quick_hashes(monkeypatch):
    """The real cost (2**17) takes a third of a second a hash; the tests use a small one. The parameters are stored with
    each hash, so the checks are the same."""
    monkeypatch.setattr(kdf, "N", 2 ** 10)


class Clock:
    def __init__(self) -> None:
        self.now = float(int(time.time()))

    def __call__(self) -> float:
        return self.now

    def move(self, seconds: float) -> None:
        self.now += seconds


def env_for(folder: Path, **more: str) -> dict[str, str]:
    return {"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on",
            "TIDEWATER_CONSOLE_STATE_DIR": str(folder), "TIDEWATER_CONSOLE_URL": BASE, **more}


@pytest.fixture()
def world(tmp_path):
    clock = Clock()
    folder = tmp_path / "state"
    settings = load({**env_for(folder), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    app = create_app(settings, key=KEY, folder=None, clock=clock)
    return {"app": app, "clock": clock, "folder": folder, "settings": settings,
            "client": TestClient(app, base_url=BASE), "fr": app.state.first_run}


def run_cli(folder: Path, *args: str, euid: int | None = None, pending: str = "", **env: str) -> tuple[int, str, str]:
    out, err = io.StringIO(), io.StringIO()
    code = cli.main(list(args), env=env_for(folder, **env), out=out, err=err,
                    euid=os.geteuid() if euid is None else euid, pending=lambda: pending)
    return code, out.getvalue(), err.getvalue()


def write_lock(folder: Path, **count: float) -> None:
    """Wrong tries already made from the address the tests call from."""
    state.write(folder / "signin-lock.json", {"v": 2, "addresses": {"unknown": {"next": 0, **count}}, "digits": {}, "all": {},
                                              "known": {}})


def a_code(world) -> str:
    return world["fr"].codes.make("setup")


def make_owner(world, name="Sam Rivera", password=PASSWORD):
    c = world["client"]
    assert c.post("/signin/setup/code", data={"code": a_code(world)}, follow_redirects=False).status_code == 303
    r = c.post("/signin/setup/owner", data={"name": name, "password": password, "password_again": password},
               follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/app/first-run"
    return r


def test_a_password_or_a_code_is_checked_beside_the_other_requests(world, monkeypatch):
    """The check is slow on purpose: in the server's own loop it would hold up everybody."""
    from tidewater_console.firstrun import kdf
    checks: list[str] = []

    def beside(real):
        def run(*args, **more):
            with pytest.raises(RuntimeError):  # no loop runs in this thread
                asyncio.get_running_loop()
            checks.append(real.__name__)
            return real(*args, **more)
        return run
    code = a_code(world)
    monkeypatch.setattr(kdf, "check", beside(kdf.check))
    monkeypatch.setattr(kdf, "make", beside(kdf.make))
    c = world["client"]
    c.post("/signin/setup/owner", data={"code": code, "name": "Sam Rivera", "password": PASSWORD, "password_again": PASSWORD})
    assert checks == ["check", "make"] and world["fr"].owner.exists()
    c.post("/signin/setup/code", data={"code": world["fr"].codes.make("recovery")})
    c.post("/signin/local", data={"name": "Sam Rivera", "password": PASSWORD})
    assert checks == ["check", "make", "make", "check", "check"]


# ------------------------------------------------------------------ hashes and authenticator codes


def test_a_hash_is_slow_salted_and_kept_with_its_cost():
    one, two = kdf.make("same words"), kdf.make("same words")
    assert one["salt"] != two["salt"] and one["hash"] != two["hash"] and one["n"] == 2 ** 10 and one["kdf"] == "scrypt"
    assert kdf.check("same words", one) and not kdf.check("other words", one)
    for broken in (None, {}, {**one, "kdf": "md5"}, {**one, "n": 3}, {**one, "salt": "zz"}, "text"):
        assert not kdf.check("same words", broken)
    assert kdf.N == 2 ** 10 and kdf.R == 8  # the real cost is 2**17 (patched here)


def test_authenticator_codes_follow_rfc_6238():
    secret = base64.b32encode(b"12345678901234567890").decode()
    assert totp.code(secret, 59 // 30) == "287082" and totp.code(secret, 1111111109 // 30) == "081804"
    assert totp.match(secret, "287 082", 59) == 1
    assert totp.match(secret, "287082", 59 + 30) == 1  # one step late still counts
    assert totp.match(secret, "287082", 59 + 90) is None
    assert totp.match(secret, "287082", 59, after_step=1) is None  # used once
    assert totp.match(secret, "28708x", 59) is None and totp.match(secret, "１２３４５６", 59) is None
    new = totp.new_secret()
    assert len(new) == 32 and totp.grouped(new).count(" ") == 7
    link = totp.link(new, "Sam Rivera", "Tidewater")
    assert link.startswith("otpauth://totp/Tidewater%3ASam%20Rivera?secret=") and "issuer=Tidewater" in link


# ------------------------------------------------------------------ the setup code


def test_a_setup_code_is_kept_only_as_a_hash_and_works_once(tmp_path):
    clock = Clock()
    codes = SetupCode(tmp_path, clock)
    assert codes.status().state == "none"
    plain = codes.make("setup")
    assert re.fullmatch(r"[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}", plain)
    raw = (tmp_path / "setup-code.json").read_text()
    assert plain.replace("-", "") not in raw and stat.S_IMODE((tmp_path / "setup-code.json").stat().st_mode) == 0o600
    st = codes.status()
    assert (st.state, st.kind, st.tries_left, st.minutes_left) == ("waiting", "setup", 5, 60)
    token, _ = codes.enter(plain.lower().replace("-", " "))
    assert token and codes.pass_ok(token) == "setup" and codes.pass_ok("other") is None and codes.pass_ok(None) is None
    again, st = codes.enter(plain)  # the right code again is no wrong try
    assert again and st.tries_left == 5 and codes.pass_ok(token) is None and codes.pass_ok(again) == "setup"
    assert codes.finish(again, lambda kind: kind) == "setup"
    assert codes.status().state == "none" and codes.enter(plain)[0] is None and codes.pass_ok(again) is None
    assert tidy(" ab-cd ef\tgh ") == "ABCDEFGH"


def test_five_wrong_tries_lock_the_code_until_a_new_one(tmp_path):
    codes = SetupCode(tmp_path, Clock())
    plain = codes.make("setup")
    for left in (4, 3, 2, 1):
        assert codes.enter("WRONG-ONE") == (None, codes.status()) and codes.status().tries_left == left
    token, st = codes.enter("WRONG-ONE")
    assert token is None and st.state == "locked"
    assert codes.enter(plain)[0] is None  # even the right one, once locked
    plain = codes.make("setup")
    assert codes.status().tries_left == 5 and codes.enter(plain)[0]


def test_a_code_runs_out_after_an_hour_and_so_does_its_pass(tmp_path):
    clock = Clock()
    codes = SetupCode(tmp_path, clock)
    plain = codes.make("setup")
    clock.move(59 * 60)
    token, st = codes.enter(plain)
    assert token and st.minutes_left == 1
    clock.move(60)
    assert codes.status().state == "expired" and codes.enter(plain)[0] is None
    assert codes.pass_ok(token) == "setup"  # a pass lasts an hour from the right code
    clock.move(59 * 60)
    assert codes.pass_ok(token) is None


# ------------------------------------------------------------------ the owner


@pytest.mark.parametrize("name, password, again, words", [
    ("", PASSWORD, PASSWORD, "Type a name to sign in with"),
    ("x" * 61, PASSWORD, PASSWORD, "at most 60"),
    ("Sam\x07", PASSWORD, PASSWORD, "no special signs"),
    ("Sam", "13 characters", "13 characters", "too short. Use at least 14"),
    ("Sam", "x" * 1025, "x" * 1025, "too long"),
    ("Fourteen chars", "fourteen CHARS", "fourteen CHARS", "not the name you sign in with"),
    ("Sam", PASSWORD, PASSWORD + "!", "not the same"),
])
def test_what_a_new_owner_may_not_be(name, password, again, words):
    with pytest.raises(OwnerRefused, match=words):
        check_new(name, password, again)


def test_fourteen_characters_are_enough_and_the_name_is_tidied():
    assert check_new("  Sam   Rivera ", "fourteen chars", None) == ("Sam Rivera", "fourteen chars")


def test_one_owner_only_and_the_password_only_as_a_hash(tmp_path):
    owner = Owner(tmp_path, Clock())
    assert not owner.exists() and owner.name() == "" and owner.valid_after() == 0
    assert owner.create("Sam Rivera", PASSWORD, PASSWORD) == "Sam Rivera"
    assert PASSWORD not in (tmp_path / "owner.json").read_text()
    with pytest.raises(OwnerRefused, match="already exists"):
        owner.create("Someone Else", PASSWORD, PASSWORD)
    assert owner.sign_in("sam rivera", PASSWORD).result == "ok"  # the name in any letter case
    assert owner.sign_in("Sam Rivera", PASSWORD + "x").result == "wrong"


def test_wrong_tries_slow_down_then_lock_for_longer_each_time(tmp_path):
    clock = Clock()
    owner = Owner(tmp_path, clock)
    owner.create("Sam", PASSWORD, None)
    waits = []
    for _ in range(4):
        assert owner.sign_in("Sam", "wrong password!!").result == "wrong"
        stop = owner.sign_in("Sam", PASSWORD)  # even the right one waits
        waits.append(stop.seconds)
        assert stop.result == "wait"
        clock.move(stop.seconds)
    assert waits == [2, 3, 5, 9]  # 1, 2, 4, 8 seconds, rounded up
    first = owner.sign_in("Nobody", PASSWORD)  # a wrong name counts the same
    assert (first.result, first.seconds) == ("locked", 15 * 60)
    assert owner.sign_in("Sam", PASSWORD).result == "locked"
    clock.move(15 * 60)
    for _ in range(5):
        attempt = owner.sign_in("Sam", "wrong password!!")
        clock.move(attempt.seconds if attempt.result == "wrong" else 0)
        clock.move(20)
    assert (attempt.result, attempt.seconds) == ("locked", 30 * 60)
    owner.clear_lock()  # what `sudo tidewater-console setup-code` does
    assert owner.sign_in("Sam", PASSWORD).result == "ok" and owner.tries_left() == 5


def test_a_lock_is_at_most_a_day(tmp_path):
    clock = Clock()
    owner = Owner(tmp_path, clock)
    owner.create("Sam", PASSWORD, None)
    write_lock(tmp_path, wrong=4, locks=20, until=0, at=clock())
    assert owner.sign_in("Sam", "wrong password!!").seconds == 24 * 60 * 60


def test_the_authenticator_app_is_asked_after_the_password(tmp_path):
    clock = Clock()
    owner = Owner(tmp_path, clock)
    with pytest.raises(OwnerRefused):
        owner.totp_start()
    owner.create("Sam", PASSWORD, None)
    key = owner.totp_start()
    assert owner.totp_start() == key  # the same picture until it is confirmed
    assert not owner.totp_confirm("000000") or totp.code(key, int(clock() // 30)) == "000000"
    assert owner.totp_confirm(totp.code(key, int(clock() // 30)))
    with pytest.raises(OwnerRefused, match="already on"):
        owner.totp_start()
    assert owner.sign_in("Sam", PASSWORD).result == "totp"
    clock.move(30)
    now_code = totp.code(key, int(clock() // 30))
    assert owner.sign_in_digits(now_code).result == "ok"
    assert owner.sign_in_digits(now_code).result == "wrong"  # each code once


# ------------------------------------------------------------------ setup in the browser


def test_a_clean_console_starts_live_and_sends_people_to_setup(world):
    c = world["client"]
    assert c.get("/healthz").json()["mode"] == "live"
    assert c.get("/api/v1/me").status_code == 401
    r = c.get("/signin/start", params={"next": "/app/services"}, follow_redirects=False)
    assert r.headers["location"] == "/signin/local?next=%2Fapp%2Fservices"
    assert c.get("/signin/local", follow_redirects=False).headers["location"] == "/signin/setup"
    page = c.get("/signin/setup").text
    assert "No setup code is waiting" in page and "sudo tidewater-console setup-code" in page
    view = c.get("/api/v1/setup").json()
    assert view["owner"] is False and view["code"]["state"] == "none" and view["progress"]["steps"] == {}


def test_setup_with_the_code_then_the_owner(world):
    c, clock = world["client"], world["clock"]
    code = a_code(world)
    first = c.get("/signin/setup").text
    assert "<h1>Create the admin account</h1>" in first and "Setup code</label>" in first and "accepted" not in first
    r = c.post("/signin/setup/code", data={"code": "AAAA-AAAA"})
    assert r.status_code == 403 and "You have 4 tries left" in r.text
    assert c.post("/signin/setup/owner", data={"name": "Sam"}).status_code == 403  # no pass yet
    r = c.post("/signin/setup/code", data={"code": code}, follow_redirects=False)
    assert r.headers["location"] == "/signin/setup" and "samesite=strict" in r.headers["set-cookie"].lower()
    assert "Create the admin account" in c.get("/signin/setup").text
    r = c.post("/signin/setup/owner", data={"name": "Sam", "password": "too short", "password_again": "too short"})
    assert r.status_code == 422 and "at least 14 characters" in r.text
    # A refused form keeps the name, says it at the password, and never sends a password back.
    assert 'value="Sam"' in r.text and 'id="password-err"' in r.text and 'value="too short"' not in r.text
    r = c.post("/signin/setup/owner", data={"name": '"><b>Sam', "password": PASSWORD, "password_again": PASSWORD + "x"})
    assert 'value="&quot;&gt;&lt;b&gt;Sam"' in r.text and 'id="password_again-err"' in r.text and PASSWORD not in r.text
    clock.move(10)
    make = c.post("/signin/setup/owner", data={"name": "Sam Rivera", "password": PASSWORD, "password_again": PASSWORD},
                  follow_redirects=False)
    assert make.status_code == 303
    me = c.get("/api/v1/me").json()
    assert me["person"] == {"id": "owner", "name": "Sam Rivera"} and me["roles"] == ["tidewater_admin"]
    assert me["identity"] == "owner"
    view = c.get("/api/v1/setup").json()
    assert view["owner"] and view["code"]["state"] == "none" and view["progress"]["steps"] == {
        "owner": {"skipped": False}, "authenticator": {"skipped": True}}
    # The code is spent: the same code, or a new browser, does nothing now.
    assert c.post("/signin/setup/code", data={"code": code}).status_code == 403
    other = TestClient(world["app"], base_url=BASE)
    ready = other.get("/signin/setup", follow_redirects=False)   # while the setup goes on: never the empty form again
    assert ready.status_code == 200 and "The admin account is ready" in ready.text and "<input" not in ready.text
    for part in (SIGNIN_CHOSEN, TOOLS_CHOSEN):
        world["app"].state.first_run.progress.mark(part)
    said = other.get("/signin/setup", follow_redirects=False)   # the sign-in page links here: said, never sent round in a ring
    assert said.status_code == 200 and "No recovery code is waiting." in said.text and 'href="/signin/local"' in said.text


def test_the_installs_link_brings_the_setup_code(world):
    c = world["client"]
    code = a_code(world)
    r = c.get("/start")
    # The page's one script is named in its rule, and the form it fills in goes to the same check as a typed code.
    assert r.status_code == 200 and r.text.count("<script>") == 1 and START_SCRIPT in r.text and 'id="from-link"' in r.text
    assert "script-src 'sha256-" in r.headers["content-security-policy"] and "unsafe" not in r.headers["content-security-policy"]
    # It runs before anything there is to draw, and the page it marks as sent shows nothing: the box never flashes by.
    assert r.text.index("<body>") < r.text.index('id="from-link"') < r.text.index("<script>") < r.text.index("<header>")
    assert 'className="sent"' in START_SCRIPT and ".sent body>*{display:none}" in r.text and "e.persisted" in START_SCRIPT
    assert 'addEventListener("DOMContentLoaded",function(){f.submit()})' in START_SCRIPT   # sooner, the rest of the page is lost for Back
    assert "Setup code</label>" in r.text and code not in r.text and "<script" not in c.get("/signin/setup").text
    wrong = c.post("/signin/setup/code", data={"code": "AAAA-AAAA", "link": "1"})
    assert wrong.status_code == 403 and "You have 4 tries left" in wrong.text and "<h1>Create the admin account</h1>" in wrong.text
    r = c.post("/signin/setup/code", data={"code": code, "link": "1"}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/signin/setup"
    said = c.get("/signin/setup").text
    assert "Setup code accepted" in said and "It came with your link." in said and 'name="code"' not in said and code not in said
    # The link opened once more: nothing is asked or sent again, and the script still clears the address bar.
    again = c.get("/start").text
    assert "It came with your link." in again and 'id="from-link"' not in again and START_SCRIPT in again
    # It is still said after a refused password; and once the account is there the link does nothing.
    bad = c.post("/signin/setup/owner", data={"name": "Sam", "password": "short", "password_again": "short"})
    assert bad.status_code == 422 and "It came with your link." in bad.text
    c.post("/signin/setup/owner", data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD})
    late = TestClient(world["app"], base_url=BASE)
    assert 'id="from-link"' not in late.get("/start").text
    assert late.post("/signin/setup/code", json={"code": code, "link": "1"}).status_code == 403
    a_recovery = world["fr"].codes.make("recovery")
    assert 'id="from-link"' not in late.get("/start").text and a_recovery not in late.get("/start").text   # an old link costs it no try


def test_the_setup_code_and_the_admin_account_on_one_form(world):
    c = world["client"]
    code = a_code(world)
    form = {"name": "Sam", "password": PASSWORD, "password_again": PASSWORD}
    r = c.post("/signin/setup/owner", data={**form, "code": "AAAA-AAAA"})
    assert r.status_code == 403 and "You have 4 tries left" in r.text and 'value="Sam"' in r.text and PASSWORD not in r.text
    assert world["fr"].owner.exists() is False
    # A right code with a refused password: the code is not asked for again.
    r = c.post("/signin/setup/owner", data={**form, "code": code, "password": "short", "password_again": "short"})
    assert r.status_code == 422 and "Setup code accepted" in r.text and "your link" not in r.text and 'name="code"' not in r.text
    assert c.post("/signin/setup/owner", data=form, follow_redirects=False).status_code == 303
    # Afterwards a code on this form opens nothing: a recovery code has its own page.
    other = TestClient(world["app"], base_url=BASE)
    recovery = world["fr"].codes.make("recovery")
    assert other.post("/signin/setup/owner", json={**form, "code": recovery}).status_code == 403


def test_setup_goes_on_where_it_stopped(world):
    c = world["client"]
    code = a_code(world)
    c.post("/signin/setup/code", data={"code": code})
    # The page was closed: the same browser comes back to the owner step...
    assert "Create the admin account" in TestClient(world["app"], base_url=BASE, cookies=dict(c.cookies)).get("/signin/setup").text
    # ...and another browser types the same code again, which is no wrong try.
    other = TestClient(world["app"], base_url=BASE)
    assert other.post("/signin/setup/code", json={"code": code}).json() == {"ok": True, "next": "/signin/setup",
                                                                            "kind": "setup"}
    assert other.get("/api/v1/setup").json()["pass"] is True and other.get("/api/v1/setup").json()["code"]["tries_left"] == 5
    r = other.post("/signin/setup/owner", json={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD})
    assert r.json() == {"ok": True, "next": "/app/first-run"}
    # The first browser's pass is spent with the code.
    assert c.post("/signin/setup/owner", json={"name": "Other", "password": PASSWORD}).status_code == 403


def test_the_code_locks_after_five_wrong_tries_in_the_browser(world):
    c = world["client"]
    code = a_code(world)
    for left in (4, 3, 2, 1):
        assert c.post("/signin/setup/code", json={"code": "AAAA-AAAA"}).json()["tries_left"] == left
    r = c.post("/signin/setup/code", json={"code": "AAAA-AAAA"})
    assert r.status_code == 403 and r.json()["state"] == "locked"
    assert "locked after 5 wrong tries" in c.post("/signin/setup/code", data={"code": code}).text
    assert "locked after 5" in c.get("/signin/setup").text


def test_the_authenticator_app_is_offered_and_can_be_skipped(world):
    c, clock = world["client"], world["clock"]
    make_owner(world)
    page = c.get("/signin/setup/authenticator").text
    key = c.get("/api/v1/setup/authenticator").json()["key"]
    assert "<wbr>".join(f"<span>{g}</span>" for g in totp.grouped(key).split()) in page  # groups, with no spaces to copy
    assert "otpauth://totp/" in page and "Skip for now" in page
    assert "On your phone now?" in page and "Can’t scan it?" in page and page.count("<svg ") == 1 and "<script" not in page
    link = c.get("/api/v1/setup/authenticator").json()["link"]
    assert totp.qr_svg(link) in page  # the picture is of this very link
    assert c.get("/api/v1/setup/authenticator").json()["qr"].startswith("data:image/svg+xml")
    assert "You can turn it on in Settings once setup is finished." in page
    r = c.post("/signin/setup/authenticator", data={"digits": "12345x"})
    assert r.status_code == 422 and "didn’t match" in r.text
    r = c.post("/signin/setup/authenticator", json={"digits": totp.code(key, int(clock() // 30))})
    assert r.json() == {"ok": True, "next": "/app/first-run#start"}
    view = c.get("/api/v1/setup").json()
    assert view["authenticator"] and view["progress"]["steps"]["authenticator"] == {"skipped": False}
    assert c.get("/api/v1/setup/authenticator").status_code == 409
    assert c.get("/signin/setup/authenticator", follow_redirects=False).headers["location"] == "/app/first-run#start"
    # The same form sent again (pressed twice, another tab) goes on too: it gave a 500.
    again = c.post("/signin/setup/authenticator", data={"digits": "123456"}, follow_redirects=False)
    assert (again.status_code, again.headers["location"]) == (303, "/app/first-run#start")
    assert c.post("/signin/setup/authenticator", json={"digits": "123456"}).status_code == 409
    # Signing in now takes the digits too.
    c.post("/signin/sign-out")
    r = c.post("/signin/local", data={"name": "Sam Rivera", "password": PASSWORD, "next": "/app/tools"})
    assert "The 6 digits from your app" in r.text and c.get("/api/v1/me").status_code == 401
    assert c.post("/signin/local/digits", data={"digits": "000000" if totp.code(key, int(clock() // 30)) != "000000"
                                                else "111111"}).status_code == 403
    clock.move(31)
    r = c.post("/signin/local/digits", data={"digits": totp.code(key, int(clock() // 30))}, follow_redirects=False)
    assert r.headers["location"] == "/app/tools" and c.get("/api/v1/me").json()["person"]["id"] == "owner"
    assert c.post("/signin/local/digits", json={"digits": "123456"}).status_code == 403  # the step is over


def test_skipping_the_authenticator_is_kept(world):
    c = world["client"]
    make_owner(world)
    skip = lambda: c.post("/signin/setup/authenticator/skip", follow_redirects=False).headers["location"]
    assert skip() == "/app/first-run#start"  # straight on to Connect AWS, as when it is turned on
    world["fr"].progress.finish()
    assert skip() == "/app/"  # setup is over (a recovery): Home
    assert c.get("/api/v1/setup").json()["progress"]["steps"]["authenticator"] == {"skipped": True}
    stranger = TestClient(world["app"], base_url=BASE)
    assert stranger.post("/signin/setup/authenticator/skip", json={}).status_code == 401
    assert stranger.get("/api/v1/setup/authenticator").status_code == 401
    assert stranger.get("/signin/setup/authenticator", follow_redirects=False).status_code == 303


def test_the_owner_signs_in_and_out(world):
    c = world["client"]
    make_owner(world)
    c.post("/signin/sign-out").json()["next"] == "/signin/signed-out"
    assert c.get("/api/v1/me").status_code == 401
    page = c.get("/signin/local").text
    assert "Sign in with AWS" not in page and 'name="password"' in page
    r = c.post("/signin/local", data={"name": "Sam Rivera", "password": PASSWORD, "next": "//elsewhere"},
               follow_redirects=False)
    assert r.headers["location"] == "/app/" and "httponly" in r.headers["set-cookie"].lower()
    assert c.post("/signin/sign-out").json()["next"] == "/signin/signed-out"


def test_coming_back_a_day_later_to_connect_aws(tmp_path):
    """Someone with no AWS account yet stops at Connect AWS and comes back a day later (AWS can take 24 hours to switch an account
    on): the setup code and the sign-in have run out, the owner's name and password are enough, and the step is still there."""
    from test_tool_steps import TOKEN, Tool, Transport, step
    from tidewater_console.plugins.client import Caller
    clock, transport, plugins = Clock(), Transport(), tmp_path / "plugins.d"
    plugins.mkdir()
    token = tmp_path / "t.token"
    token.write_text(TOKEN)
    token.chmod(0o600)
    transport.tools["buckets"] = Tool("buckets", [step("aws-connect", kind="aws-connect")])
    (plugins / "buckets.json").write_text('{"id": "buckets", "base_url": "https://buckets:21101", "token_file": "%s"}' % token)
    settings = load({**env_for(tmp_path / "state"), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    app = create_app(settings, key=KEY, folder=plugins, clock=clock, caller=Caller(transport))
    c = TestClient(app, base_url=BASE)
    first = app.state.first_run
    code = first.codes.make("setup")
    unused = c.post("/signin/setup/code", data={"code": code}, follow_redirects=False)
    assert unused.status_code == 303
    c.post("/signin/setup/owner", data={"name": "Sam Rivera", "password": PASSWORD, "password_again": PASSWORD})
    c.post("/signin/setup/authenticator/skip")
    here = {"tool": "buckets", "id": "aws-connect"}
    assert c.get("/api/v1/setup/steps").json()["current"] == here

    clock.move(25 * 3600)
    assert c.get("/api/v1/setup/steps").status_code == 401  # the sign-in ran out
    assert c.post("/signin/setup/code", data={"code": code}, follow_redirects=False).status_code == 403  # so did the code
    assert c.post("/signin/local", data={"name": "Sam Rivera", "password": PASSWORD}, follow_redirects=False).status_code == 303
    now = c.get("/api/v1/setup/steps").json()
    assert now["phase"] == "steps" and now["current"] == here
    assert c.get("/api/v1/setup/steps/buckets/aws-connect").json()["state"]["page"] == "intro"


def test_wrong_passwords_lock_the_sign_in_in_the_browser(world):
    c, clock = world["client"], world["clock"]
    make_owner(world)
    c.post("/signin/sign-out")
    r = c.post("/signin/local", data={"name": "Sam Rivera", "password": "not the password"})
    assert r.status_code == 403 and "4 tries left" in r.text
    r = c.post("/signin/local", json={"name": "Sam Rivera", "password": PASSWORD})
    assert r.status_code == 429 and r.json()["error"].startswith("Wait 2 seconds")
    for _ in range(4):
        clock.move(10)
        r = c.post("/signin/local", data={"name": "Sam Rivera", "password": "not the password"})
    assert r.status_code == 429 and "locked for 15 minutes" in r.text and 'name="password"' not in r.text
    clock.move(15 * 60)
    assert c.post("/signin/local", json={"name": "Sam Rivera", "password": PASSWORD}).json()["ok"] is True


def test_a_locked_code_says_what_is_next_and_its_address_opens_again(world):
    c = world["client"]
    a_code(world)
    for _ in range(5):
        r = c.post("/signin/setup/code", data={"code": "AAAA-AAAA"})
    assert r.status_code == 403 and "That setup code is locked after 5 wrong tries." in r.text
    assert 'It shows a new code. Then <a href="/signin/setup">type the new code here</a>.' in r.text
    # The address in the browser's bar is the form's: opened again it is a page, never a bare 405.
    for form in ("/signin/setup/code", "/signin/setup/owner"):
        again = c.get(form, headers={"accept": "text/html"})
        assert again.status_code == 200 and str(again.url).endswith("/signin/setup") and "is locked after 5" in again.text
    code = a_code(world)
    assert "Setup code</label>" in c.get("/signin/setup/code").text
    assert c.post("/signin/setup/code", json={"code": code}).json()["kind"] == "setup"


def test_the_way_back_in_is_on_the_sign_in_pages(world):
    """A lost password: the sign-in page, the locked one and the digits page each lead to the page for the recovery code."""
    c, clock, folder = world["client"], world["clock"], world["folder"]
    make_owner(world)
    c.post("/signin/sign-out")
    to_code = '<a href="/signin/setup">'
    text = c.get("/signin/local").text
    assert "Forgot your password, or lost your phone?" in text and "sudo tidewater-console setup-code" in text and to_code in text
    for _ in range(5):
        clock.move(10)
        r = c.post("/signin/local", data={"name": "Sam Rivera", "password": "not the password", "next": "/app/tags"})
    assert "locked for 15 minutes" in r.text and "It unlocks the sign-in at once" in r.text and to_code in r.text
    assert 'href="/signin/local?next=%2Fapp%2Ftags"' in r.text and "Forgot your password, or lost" not in r.text
    assert str(c.get("/signin/local/digits").url).endswith("/signin/local")
    _, out, _ = run_cli(folder, "setup-code")
    page = re.search(r"OPEN THIS ADDRESS\s+(\S+)", out).group(1)
    assert page.endswith("/signin/setup")
    text = c.get("/signin/setup").text
    assert "Enter your recovery code" in text and "TYPE THIS\nRECOVERY CODE" in text and "TIDEWATER IS INSTALLED" not in text
    for _ in range(5):
        r = c.post("/signin/setup/code", data={"code": "AAAA-AAAA"})
    assert "That recovery code is locked after 5 wrong tries." in r.text
    assert "That recovery code is locked" in c.get("/signin/setup").text   # not sent to the sign-in page without a word
    # The command cleared the lock: the password works at once.
    assert c.post("/signin/local", json={"name": "Sam Rivera", "password": PASSWORD}).json()["ok"] is True


def test_the_sign_in_page_says_why_after_awss_link(world):
    c = world["client"]
    make_owner(world)
    c.post("/signin/sign-out")
    r = c.get("/setup/aws", params={"key": "x" * 32, "from": "tidewater-connect:1"})
    assert "You’re back from AWS." in r.text and "open FinishInTidewater again" in r.text
    assert "tidewater-connect:1" not in r.text and "tidewater-connect" not in str(r.url)   # the value is not carried along
    r = c.post("/signin/local", data={"name": "Sam Rivera", "password": "no", "next": "/app/first-run#paste-signed-out"})
    assert "You’re back from AWS." in r.text   # still there after a wrong password
    r = c.post("/signin/local", json={"name": "Sam Rivera", "password": PASSWORD, "next": "/app/first-run#paste-signed-out"})
    assert r.status_code == 429 or r.json()["next"] == "/app/first-run#paste-signed-out"
    assert "back from AWS" not in c.get("/signin/local").text


def test_recovery_sets_a_new_password_and_ends_the_old_sign_ins(world):
    c, clock, folder = world["client"], world["clock"], world["folder"]
    make_owner(world)
    key = c.get("/api/v1/setup/authenticator").json()["key"]
    c.post("/signin/setup/authenticator", json={"digits": totp.code(key, int(clock() // 30))})
    old = dict(c.cookies)
    clock.move(5)
    code, out, _ = run_cli(folder, "setup-code")
    assert code == 0 and "A RECOVERY CODE" in out
    plain = re.search(r"TYPE THIS RECOVERY CODE\s+(\S+)", out).group(1)
    other = TestClient(world["app"], base_url=BASE)
    assert other.post("/signin/setup/code", json={"code": plain}).json()["kind"] == "recovery"
    assert "Set a new password" in other.get("/signin/setup").text
    clock.move(5)
    r = other.post("/signin/setup/owner", json={"name": "Sam Rivera", "password": "a brand new password",
                                                 "password_again": "a brand new password"})
    assert r.status_code == 200 and other.get("/api/v1/me").json()["person"]["id"] == "owner"
    assert TestClient(world["app"], base_url=BASE, cookies=old).get("/api/v1/me").status_code == 401
    assert other.get("/api/v1/setup").json()["authenticator"] is False
    fresh = TestClient(world["app"], base_url=BASE)
    assert fresh.post("/signin/local", json={"name": "Sam Rivera", "password": "a brand new password"}).json()["ok"]


def test_forms_that_cannot_be_read(world):
    c = world["client"]
    assert c.post("/signin/setup/code", content=b"[1]", headers={"content-type": "application/json"}).status_code == 422
    assert c.post("/signin/local", content=b"{", headers={"content-type": "application/json"}).status_code in (400, 422)
    assert c.post("/signin/local", json={"name": "a", "password": "b"}).json()["next"] == "/signin/setup"


# ------------------------------------------------------------------ Identity Center from the console


def idp_metadata(idp: FakeIdP, sso="https://idp.test/start", extra="") -> bytes:
    der = x509.load_pem_x509_certificate(idp.cert.encode()).public_bytes(__import__(
        "cryptography.hazmat.primitives.serialization", fromlist=["Encoding"]).Encoding.DER)
    return f"""<?xml version="1.0"?>{extra}<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata"
 xmlns:ds="http://www.w3.org/2000/09/xmldsig#" entityID="https://idp.test/saml"><md:IDPSSODescriptor
 protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:KeyDescriptor use="signing"><ds:KeyInfo>
 <ds:X509Data><ds:X509Certificate>{base64.b64encode(der).decode()}</ds:X509Certificate></ds:X509Data></ds:KeyInfo>
 </md:KeyDescriptor><md:SingleLogoutService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
 Location="https://idp.test/logout"/><md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
 Location="{sso}"/></md:IDPSSODescriptor></md:EntityDescriptor>""".encode()


@pytest.fixture()
def idp():
    from fake_idp import FakeClock
    return FakeIdP(FakeClock(datetime.now(timezone.utc).replace(microsecond=0)))


def test_the_console_offers_its_metadata(world):
    c = world["client"]
    assert c.get("/signin/identity-center/metadata.xml").status_code == 403
    make_owner(world)
    r = c.get("/signin/identity-center/metadata.xml")
    assert r.status_code == 200 and "tidewater-sign-in.xml" in r.headers["content-disposition"]
    assert 'entityID="https://console.test/signin/saml"' in r.text and 'Location="https://console.test/signin/saml/acs"' in r.text
    assert sp_metadata("https://a&b") .count("&amp;") == 2


@pytest.mark.parametrize("raw, words", [
    (b"", "empty or too large"),
    (b"x" * (256 * 1024 + 1), "empty or too large"),
    (b"<not xml", "could not be read"),
    (b'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>', "not an identity"),
    (b'<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="e"/>', "not an identity"),
    (b'<other/>', "not an identity"),
])
def test_a_wrong_metadata_file_is_refused(raw, words):
    with pytest.raises(MetadataRefused, match=words):
        parse_idp_metadata(raw)


def test_metadata_needs_https_and_a_certificate(idp):
    with pytest.raises(MetadataRefused, match="https sign-in"):
        parse_idp_metadata(idp_metadata(idp, sso="http://idp.test/start"))
    no_cert = re.sub(rb"<md:KeyDescriptor.*?</md:KeyDescriptor>", b"", idp_metadata(idp), flags=re.S)
    with pytest.raises(MetadataRefused, match="no signing certificate"):
        parse_idp_metadata(no_cert)
    bad = re.sub(rb"<ds:X509Certificate>.*?</ds:X509Certificate>", b"<ds:X509Certificate>AAAA</ds:X509Certificate>",
                 idp_metadata(idp), flags=re.S)
    with pytest.raises(MetadataRefused, match="could not be read"):
        parse_idp_metadata(bad)
    found = parse_idp_metadata(idp_metadata(idp))
    assert found["idp_sso_url"] == "https://idp.test/start" and found["logout_url"] == "https://idp.test/logout"


def test_identity_center_is_switched_on_only_after_a_test(world, idp):
    c = world["client"]
    make_owner(world)
    assert c.post("/api/v1/identity-center/test", json={}).status_code == 409
    assert c.post("/api/v1/identity-center/file", content=b"<x/>").status_code == 422
    r = c.post("/api/v1/identity-center/file", files={"file": ("aws.xml", idp_metadata(idp))})
    assert r.json() == {"ok": True, "issuer": "https://idp.test/saml", "other_account": None}
    assert c.post("/api/v1/identity-center/activate", json={"admins": "edw-admins"}).status_code == 409
    go = c.post("/api/v1/identity-center/test", json={}).json()["go"]
    assert go.startswith("https://idp.test/start?")
    rid = FakeIdP.request_id(go)
    answer = idp.response(in_response_to=rid, groups=("edw-admins", "readers"),
                          audience="https://console.test/signin/saml")
    r = c.post("/signin/saml/acs", data={"SAMLResponse": answer, "RelayState": rid}, follow_redirects=False)
    assert r.headers["location"] == "/app/sign-in/admins"
    old = c.get("/signin/identity-center/tested", follow_redirects=False)  # an address of an earlier build
    assert old.status_code == 303 and old.headers["location"] == "/app/sign-in/admins"
    assert c.get("/api/v1/identity-center").json()["on"] is False  # coming there switches nothing on
    assert c.get("/api/v1/me").json()["person"]["id"] == "owner"  # the test signed no one in
    assert c.post("/api/v1/identity-center/activate", json={"admins": "not seen"}).status_code == 409
    assert c.post("/api/v1/identity-center/activate", json={"admins": "edw-admins"}).json()["ok"]
    view = c.get("/api/v1/identity-center").json()
    assert view["on"] and view["group"] == "edw-admins" and "idp_cert" not in view
    # Now people may sign in with AWS; the owner's sign-in stays.
    c.post("/signin/sign-out")
    assert "Sign in with AWS" in c.get("/signin/local").text
    go = c.get("/signin/external", params={"next": "/app/x"}, follow_redirects=False).headers["location"]
    rid = FakeIdP.request_id(go)
    answer = idp.response(in_response_to=rid, groups=("edw-admins",), audience="https://console.test/signin/saml")
    r = c.post("/signin/saml/acs", data={"SAMLResponse": answer, "RelayState": rid}, follow_redirects=False)
    assert r.headers["location"] == "/app/x"
    assert c.get("/api/v1/me").json()["roles"] == ["tidewater_admin"]
    assert c.post("/signin/sign-out").json()["next"] == "https://idp.test/logout"
    # A restart keeps it.
    again = TestClient(create_app(world["settings"], key=KEY, folder=None, clock=world["clock"]), base_url=BASE)
    assert "Sign in with AWS" in again.get("/signin/local").text


def test_a_test_sign_in_that_fails_switches_nothing_on(world, idp):
    c = world["client"]
    make_owner(world)
    c.post("/api/v1/identity-center/file", content=idp_metadata(idp))
    rid = FakeIdP.request_id(c.post("/api/v1/identity-center/test", follow_redirects=False).headers["location"])
    bad = idp.response(in_response_to=rid, audience="https://elsewhere")
    r = c.post("/signin/saml/acs", data={"SAMLResponse": bad, "RelayState": rid}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/app/sign-in/test-failed"
    assert c.get("/api/v1/identity-center").json()["on"] is False
    assert c.get("/api/v1/identity-center").json()["tested"] is None
    # No groups sent: the page that says why.
    rid = FakeIdP.request_id(c.post("/api/v1/identity-center/test", json={}).json()["go"])
    r = c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(in_response_to=rid, groups=None,
                                                                      audience="https://console.test/signin/saml"),
                                         "RelayState": rid}, follow_redirects=False)
    assert r.headers["location"] == "/app/sign-in/test-failed" and c.get("/api/v1/identity-center").json()["on"] is False


@pytest.mark.parametrize("failing", [{"audience": "https://elsewhere"}, {"groups": None}, {"user_id": "robin@example.com"}, {"user_id": "owner"}])
def test_a_failed_test_forgets_the_one_before_it(world, idp, failing):
    c = world["client"]
    make_owner(world)
    c.post("/api/v1/identity-center/file", content=idp_metadata(idp))

    def test(**kw):
        rid = FakeIdP.request_id(c.post("/api/v1/identity-center/test", json={}).json()["go"])
        saml = idp.response(in_response_to=rid, **{"audience": "https://console.test/signin/saml", "groups": ("edw-admins",), **kw})
        return c.post("/signin/saml/acs", data={"SAMLResponse": saml, "RelayState": rid}, follow_redirects=False)

    def turn_on():
        return c.post("/api/v1/identity-center/activate", json={"admins": "edw-admins"}).status_code

    assert test().headers["location"] == "/app/sign-in/admins"
    test(**failing)
    view = c.get("/api/v1/identity-center").json()
    assert view["file_saved"] and not (view["tested"] or {}).get("groups")
    assert turn_on() == 409 and c.get("/api/v1/identity-center").json()["on"] is False
    assert test().headers["location"] == "/app/sign-in/admins" and turn_on() == 200   # the same file, tested again


def test_only_the_test_of_the_new_file_asks_aws_for_a_fresh_sign_in(world, idp):
    c, audience = world["client"], "https://console.test/signin/saml"
    make_owner(world)
    c.post("/api/v1/identity-center/file", content=idp_metadata(idp))

    def test(what=""):
        return c.post("/api/v1/identity-center/test" + what, json={}).json()["go"]

    def answer(go, **kw):
        rid = FakeIdP.request_id(go)
        saml = idp.response(in_response_to=rid, audience=audience, **kw)
        return c.post("/signin/saml/acs", data={"SAMLResponse": saml, "RelayState": rid}, follow_redirects=False)

    first = test()
    assert FakeIdP.request_xml(first).count('ForceAuthn="true"') == 1
    assert answer(first, groups=None).headers["location"] == "/app/sign-in/test-failed"
    # Pressed again from "The test didn't work". AWS may use the sign-in that was open all the same: the answer counts as before.
    again = test()
    assert FakeIdP.request_xml(again).count('ForceAuthn="true"') == 1
    hours_ago = idp.clock() - timedelta(hours=7)
    assert answer(again, groups=("edw-admins",), authn_instant=hours_ago).headers["location"] == "/app/sign-in/admins"
    assert c.post("/api/v1/identity-center/activate", json={"admins": "edw-admins"}).json()["ok"]
    # "Test it again" under Settings, also after it failed, and an everyday sign-in: as people meet it.
    active = test("?what=active")
    assert "ForceAuthn" not in FakeIdP.request_xml(active)
    answer(active, groups=None)
    assert "ForceAuthn" not in FakeIdP.request_xml(test("?what=active"))
    everyday = c.get("/signin/external", follow_redirects=False).headers["location"]
    assert "ForceAuthn" not in FakeIdP.request_xml(everyday)
    # Nothing else in the request differs.
    same = lambda go: re.sub(r' (ID|IssueInstant)="[^"]*"', "", FakeIdP.request_xml(go))  # noqa: E731
    assert same(first).replace(' ForceAuthn="true"', "") == same(everyday) == same(active)


def test_identity_center_pages_are_for_the_team_only(world):
    c = world["client"]
    for path in ("/api/v1/identity-center",):
        assert c.get(path).status_code == 403
    for path in ("/api/v1/identity-center/file", "/api/v1/identity-center/test", "/api/v1/identity-center/activate"):
        assert c.post(path, json={}).status_code == 403
    r = c.get("/signin/identity-center/tested", follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/signin/start?next=/app/"
    assert c.get("/signin/external", follow_redirects=False).headers["location"].startswith("/signin/local")
    assert c.post("/signin/saml/acs", data={"SAMLResponse": "x"}).status_code == 404


def test_settings_file_identity_center_is_not_changed_from_a_page(tmp_path, idp):
    settings = load({**env_for(tmp_path / "s"), **idp.env(), "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on",
                     "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "s")})
    app = create_app(settings, key=KEY, folder=None)
    c = TestClient(app, base_url=BASE)
    before = c.get("/signin/local").text  # no owner yet: AWS, and a way to make the owner
    assert "Sign in with AWS" in before and 'href="/signin/setup"' in before and 'name="password"' not in before
    world = {"client": c, "fr": app.state.first_run}
    make_owner(world)
    assert c.post("/api/v1/identity-center/file", content=idp_metadata(idp)).status_code == 409
    assert c.get("/api/v1/identity-center").json()["from_settings"] is True
    assert "Sign in with AWS" in c.get("/signin/local").text


def test_the_address_is_the_last_downloads(tmp_path):
    ic = IdentityCenterSetup(tmp_path)
    assert ic.base("https://a.test:21090") == "https://a.test:21090"
    assert ic.take_base("https://a.test:21090/") == "https://a.test:21090" == ic.base("https://b.test")
    assert ic.take_base("https://b.test") == "https://b.test" == ic.base("https://a.test:21090")
    with pytest.raises(MetadataRefused, match="https"):
        ic.take_base("http://plain.test")
    with pytest.raises(MetadataRefused, match="https"):
        IdentityCenterSetup(tmp_path / "x").base("http://plain.test")


# ------------------------------------------------------------------ the commands the packages call


def test_a_first_install_shows_the_code_once_last(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    assert run_cli(folder, "prepare", "--upgrade-from", "") == (0, "", "")
    # Another Tidewater package is still to be set up in this apt run: it shows the code, not this one.
    assert run_cli(folder, "setup-code", "--show-if-pending", pending="tidewater-s3 unpacked\n")[1] == ""
    code, out, _ = run_cli(folder, "setup-code", "--show-if-pending", pending="tidewater-s3 half-configured\n")
    assert code == 0 and "#   TIDEWATER IS INSTALLED\n" in out and "works for 60 minutes" in out
    plain = re.search(r"/start#(\S+)", out).group(1)
    assert SetupCode(folder).enter(plain)[0]
    assert run_cli(folder, "setup-code", "--show-if-pending")[1] == ""  # once


def test_a_script_that_goes_on_after_apt_shows_the_one_link_itself(tmp_path, monkeypatch):
    folder, mark = tmp_path / "state", tmp_path / "later"
    folder.mkdir()
    monkeypatch.setattr(cli, "SHOWN_LATER", mark)
    run_cli(folder, "prepare")
    mark.touch()
    assert run_cli(folder, "setup-code", "--show-if-pending") == (0, "", "")   # the package's own call: no link, and no code is made
    assert not (folder / "setup-code.json").exists()
    mark.unlink()
    out = run_cli(folder, "setup-code", "--show-if-pending")[1]
    assert "TIDEWATER IS INSTALLED" in out and SetupCode(folder).enter(re.search(r"/start#(\S+)", out).group(1))[0]


def test_the_notice_is_plain_and_narrow_and_never_cuts_an_address(tmp_path, monkeypatch):
    folder = tmp_path / "state"
    folder.mkdir()
    (tmp_path / "other").mkdir()
    long = "a-very-long-computer-name-for-a-build-machine.internal.example.test"
    monkeypatch.setattr(tls, "lan_addresses", lambda: ["192.0.2.10"])
    monkeypatch.setattr(tls, "hostname", lambda: long)
    run_cli(folder, "prepare", TIDEWATER_CONSOLE_LISTEN="lan")
    install = run_cli(folder, "setup-code", "--show-if-pending", TIDEWATER_CONSOLE_LISTEN="lan")[1]
    again = run_cli(folder, "setup-code", TIDEWATER_CONSOLE_LISTEN="lan")[1]
    Owner(folder).create("Sam", PASSWORD, None)
    recovery = run_cli(folder, "setup-code", TIDEWATER_CONSOLE_LISTEN="lan")[1]
    where = run_cli(folder, "address", TIDEWATER_CONSOLE_LISTEN="lan")[1]
    for out in (install, again):   # one link, with the code after the #, and under it the same address and code to type
        assert out.isascii() and len(re.findall(r"^ +https://192\.0\.2\.10:21090/start#[A-Z0-9]{4}-[A-Z0-9]{4}$", out, re.M)) == 1
        assert out.count("https://") == 2 and "TYPE THIS" not in out and max(map(len, out.splitlines())) <= cli.WIDTH
        assert " 1. OPEN THIS LINK" in out and " 2. YOUR BROWSER WARNS YOU THE FIRST TIME" in out and " 3." not in out
        assert "inside the link. It works for 60 minutes." in out
        plain = re.search(r"/start#(\S+)", out).group(1)
        typed = f"If the link doesn't work, open https://192.0.2.10:21090 and type this setup code: {plain}"
        assert typed + " " in " ".join(out.split()) and out.index("60 minutes") < out.index("If the link") < out.index(" 2. ")
    monkeypatch.setattr(tls, "lan_addresses", lambda: [])   # no address known: the link has the computer's name, uncut
    assert re.search(rf"^ +https://{re.escape(long)}:21090/start#\S{{9}}$", run_cli(tmp_path / "other", "setup-code", TIDEWATER_CONSOLE_LISTEN="lan")[1], re.M)
    out = run_cli(tmp_path / "other", "setup-code", TIDEWATER_CONSOLE_LISTEN="lan")[1]
    assert re.search(rf"open\s+https://{re.escape(long)}:21090\s+and type this setup code:\s+[A-Z0-9]{{4}}-[A-Z0-9]{{4}}\n", out)   # nor in the line to type
    for out in (recovery, where):
        assert "If the link" not in out
        page = "/signin/setup" if out is recovery else ""   # the page that takes the recovery code (first hour, F3)
        assert out.isascii() and f"https://{long}:21090{page}\n" in out and f"https://192.0.2.10:21090{page}\n" in out
        assert [x for x in out.splitlines() if len(x) > cli.WIDTH and long not in x] == []
        assert " 1. OPEN THIS ADDRESS" in out and " 2. CHECK THE CERTIFICATE" in out
    assert " 3. TYPE THIS RECOVERY CODE" in recovery and " 3." not in where


def test_an_upgrade_prints_nothing(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    assert run_cli(folder, "prepare", "--upgrade-from", "0.2.0-1") == (0, "", "")
    assert run_cli(folder, "setup-code", "--show-if-pending") == (0, "", "")
    assert not (folder / "setup-code.json").exists()


def test_a_new_install_starts_the_list_of_tags_and_an_update_does_not(tmp_path):
    folder, etc = tmp_path / "state", tmp_path / "etc"
    for d in (folder, etc / "console", etc / "tags"):
        d.mkdir(parents=True)
    (etc / "console/settings.toml").touch()
    tags = etc / "tags/tags.toml"
    env = {"TIDEWATER_TAGS_FILE": str(tags)}
    assert run_cli(folder, "prepare", "--upgrade-from", "0.4.0~try6-14", **env) == (0, "", "") and not tags.exists()
    assert run_cli(folder, "prepare", "--upgrade-from", "", TIDEWATER_CONSOLE_MODE="sample", **env)[0] == 0 and not tags.exists()
    (etc / "s3").mkdir()
    (etc / "s3/settings.toml").touch()   # a tool that was there first keeps its own settings
    assert run_cli(folder, "prepare", "--upgrade-from", "", **env) == (0, "", "") and not tags.exists()
    (etc / "s3/settings.toml").unlink()
    assert run_cli(folder, "prepare", "--upgrade-from", "", **env) == (0, "", "")
    assert [r["key"] for r in tag_rules.read_rules(tags)["rules"]] == ["Owner", "Project", "Environment"]
    tags.unlink()
    assert run_cli(folder, "prepare", "--upgrade-from", "0.4.0~try6-15", **env) == (0, "", "") and not tags.exists()


def test_a_list_of_tags_that_cannot_be_written_costs_no_setup_code(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    (tmp_path / "file").touch()
    code, _, err = run_cli(folder, "prepare", TIDEWATER_TAGS_FILE=str(tmp_path / "file/tags/tags.toml"))
    assert code == 0 and "prepare:" in err
    assert "/start#" in run_cli(folder, "setup-code", "--show-if-pending")[1]


def test_a_reinstall_with_an_owner_prints_nothing(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    Owner(folder).create("Sam", PASSWORD, None)
    run_cli(folder, "prepare")
    assert run_cli(folder, "setup-code", "--show-if-pending") == (0, "", "")


def test_sudo_setup_code_makes_a_new_code_and_clears_the_lock(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    code, out, _ = run_cli(folder, "setup-code")
    assert code == 0 and "#   A NEW SETUP CODE\n" in out and "CERTIFICATE" not in out
    first = re.search(r"/start#(\S+)", out).group(1)
    owner = Owner(folder)
    owner.create("Sam", PASSWORD, None)
    state.write(folder / "signin-lock.json", {"wrong": 0, "locks": 3, "until": 9e12, "next": 0})
    _, out, _ = run_cli(folder, "setup-code")
    assert "RECOVERY" in out and owner.gate() is None and SetupCode(folder).enter(first)[0] is None


def test_the_commands_refuse_plainly(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    code, _, err = run_cli(folder, "setup-code", TIDEWATER_CONSOLE_MODE="sample")
    assert code == 1 and "admin account is off" in err
    assert run_cli(folder, "setup-code", "--show-if-pending", TIDEWATER_CONSOLE_MODE="sample") == (0, "", "")
    code, _, err = run_cli(folder, "setup-code", euid=os.geteuid() + 1)
    assert code == 1 and "Run it with sudo" in err
    code, _, err = run_cli(tmp_path / "missing", "address")
    assert code == 1 and "is not there" in err
    # The package scripts' calls never fail an install.
    assert run_cli(tmp_path / "missing", "prepare")[0] == 0
    code, _, err = run_cli(tmp_path / "missing", "setup-code", "--show-if-pending")
    assert code == 0 and "is not there" in err


def test_a_settings_file_closed_to_this_person_says_run_it_with_sudo(tmp_path):
    folder, file = tmp_path / "state", tmp_path / "settings.toml"
    folder.mkdir()
    file.write_text('mode = "live"\n')
    file.chmod(0)
    if os.access(file, os.R_OK):
        pytest.skip("root reads every file")
    for command in ("address", "setup-code"):
        code, out, err = run_cli(folder, command, TIDEWATER_CONSOLE_SETTINGS_FILE=str(file))
        assert (code, out) == (1, "")
        assert err == f"tidewater-console {command}: Only an administrator of this computer can do this. Run it with sudo.\n"


def test_a_settings_folder_closed_to_this_person_says_run_it_with_sudo(tmp_path):
    folder, closed = tmp_path / "state", tmp_path / "settings"
    folder.mkdir()
    closed.mkdir()
    file = closed / "settings.toml"
    file.write_text('mode = "live"\n')
    closed.chmod(0)
    try:
        if os.access(closed, os.X_OK):
            pytest.skip("root opens every folder")
        for command in ("address", "setup-code"):
            code, out, err = run_cli(folder, command, TIDEWATER_CONSOLE_SETTINGS_FILE=str(file))
            assert (code, out) == (1, "")
            assert err == f"tidewater-console {command}: Only an administrator of this computer can do this. Run it with sudo.\n"
    finally:
        closed.chmod(0o700)   # pytest removes its folder afterwards


def test_prepare_is_safe_on_every_configure(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    run_cli(folder, "prepare", TIDEWATER_CONSOLE_LISTEN="lan")
    crt = (folder / "tls/console.crt").read_bytes()
    assert run_cli(folder, "prepare", "--upgrade-from", "0.3.0-1", TIDEWATER_CONSOLE_LISTEN="lan") == (0, "", "")
    assert (folder / "tls/console.crt").read_bytes() == crt  # kept


def test_the_console_command_runs_the_first_run_commands(tmp_path, monkeypatch):
    from tidewater_console import __main__ as entry
    seen = {}
    monkeypatch.setattr(cli, "main", lambda argv: seen.setdefault("argv", argv) and 0)
    monkeypatch.setattr(entry.sys, "argv", ["tidewater-console", "setup-code", "--show-if-pending"])
    with pytest.raises(SystemExit):
        entry.main()
    assert seen["argv"] == ["setup-code", "--show-if-pending"]


def test_entra_in_the_settings_is_kept_beside_the_owner(tmp_path):
    from tidewater_console.app import provider_named
    s = load(env_for(tmp_path, TIDEWATER_CONSOLE_PROVIDER="entra"))
    assert provider_named(s) is False
    assert provider_named(__import__("dataclasses").replace(s, entra=__import__("dataclasses").replace(s.entra, client_id="x")))


def test_lan_addresses_and_the_certificate_in_the_notice(tmp_path, monkeypatch):
    folder = tmp_path / "state"
    folder.mkdir()
    monkeypatch.setattr(tls, "lan_addresses", lambda: ["192.0.2.10"])
    monkeypatch.setattr(tls, "hostname", lambda: "worker-1")
    code, out, _ = run_cli(folder, "prepare", TIDEWATER_CONSOLE_LISTEN="lan")
    assert code == 0 and (folder / "tls/console.crt").is_file()
    code, out, _ = run_cli(folder, "address", TIDEWATER_CONSOLE_LISTEN="lan")
    assert "https://192.0.2.10:21090" in out and "https://worker-1:21090" in out
    fp = "".join(re.findall(r"^ +((?:[0-9A-F]{2}:?){16})$", out, re.M)).replace(":", "")
    fp = ":".join(re.findall("..", fp))  # printed as two lines of sixteen pairs
    assert fp == tls.fingerprint((folder / "tls/console.crt").read_bytes())
    _, out, _ = run_cli(folder, "certificate", TIDEWATER_CONSOLE_LISTEN="lan")
    assert fp in out
    _, out, _ = run_cli(folder, "certificate", "--new", TIDEWATER_CONSOLE_LISTEN="lan")
    assert fp not in out and "restart" in out
    _, out, _ = run_cli(folder, "address", TIDEWATER_CONSOLE_LISTEN="loopback")
    assert "http://127.0.0.1:21090" in out and "ssh -L 21090:127.0.0.1:21090" in out


def test_others_pending_reads_dpkg():
    assert cli.others_pending(lambda: "tidewater-console half-configured\ntidewater-s3 unpacked\n")
    assert not cli.others_pending(lambda: "tidewater-console half-configured\ntidewater-s3 installed\nbroken\n")
    # `apt install tidewater`: the set's own package waits for its parts and shows no code, so the last part does.
    assert cli.others_pending(lambda: "tidewater unpacked\ntidewater-console half-configured\ntidewater-s3 unpacked\n")
    assert not cli.others_pending(lambda: "tidewater unpacked\ntidewater-console installed\ntidewater-s3 half-configured\n")
    assert isinstance(cli.others_pending(), bool)


def test_service_env_is_read_by_a_command_run_by_hand(tmp_path):
    home = tmp_path / "opt"
    (home / "python").mkdir(parents=True)
    (home / "service.env").write_text('TIDEWATER_CONSOLE_STATE_DIR="/var/lib/x"\nnot a line\nHOME="/var/lib"\n')
    env = {"HOME": "/home/someone"}
    cli.service_env(env, str(home / "python"))
    assert env == {"HOME": "/home/someone", "TIDEWATER_CONSOLE_STATE_DIR": "/var/lib/x"}
    cli.service_env(env, str(tmp_path / "elsewhere/python"))


# ------------------------------------------------------------------ the certificate and where the console listens


def test_address_needs_no_sudo_and_changes_nothing(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    other = {"euid": os.geteuid() + 1, "TIDEWATER_CONSOLE_LISTEN": "lan"}
    code, out, err = run_cli(folder, "address", **other)
    assert (code, err) == (0, "") and "could not be read" in out and list(folder.iterdir()) == []  # made nothing
    run_cli(folder, "prepare", TIDEWATER_CONSOLE_LISTEN="lan")
    _, shown, _ = run_cli(folder, "setup-code", TIDEWATER_CONSOLE_LISTEN="lan")
    plain = re.search(r"/start#(\S+)", shown).group(1)
    before = {p: (p.stat().st_mtime_ns, p.stat().st_mode) for p in folder.rglob("*")}
    code, out, err = run_cli(folder, "address", **other)
    assert (code, err) == (0, "") and tls.shown(folder) in re.sub(r":?\n +(?=[0-9A-F]{2}:)", ":", out) and "https://" in out
    assert plain not in out and "code" not in out.lower()
    assert {p: (p.stat().st_mtime_ns, p.stat().st_mode) for p in folder.rglob("*")} == before
    for private in (["setup-code"], ["certificate", "--new"], ["certificate"]):
        code, out, err = run_cli(folder, *private, **other)
        assert (code, out) == (1, "") and "Run it with sudo" in err


def test_only_the_certificate_is_readable_by_others(tmp_path):
    folder = tmp_path / "state"
    folder.mkdir()
    old = os.umask(0o077)   # as the service and the commands run
    try:
        run_cli(folder, "prepare", TIDEWATER_CONSOLE_LISTEN="lan")
        run_cli(folder, "setup-code", TIDEWATER_CONSOLE_LISTEN="lan")
        Owner(folder).create("Sam", PASSWORD, None)
    finally:
        os.umask(old)

    def modes():
        return {str(p.relative_to(folder)): stat.S_IMODE(p.stat().st_mode) for p in folder.rglob("*")}
    now = modes()
    assert now.pop("tls/console.crt") == 0o644 and now.pop("tls") == 0o711
    assert {"tls/console.key", "owner.json"} <= set(now) and set(now.values()) == {0o600}, now
    # One made before 0.3.0 was owner-only: opened at the next start, the same certificate.
    crt = folder / "tls/console.crt"
    crt.chmod(0o600)
    crt.parent.chmod(0o700)
    pem = crt.read_bytes()
    tls.ensure(folder)
    assert modes()["tls/console.crt"] == 0o644 and modes()["tls"] == 0o711 and crt.read_bytes() == pem
    # A link in its place is not followed.
    crt.rename(tmp_path / "elsewhere.crt")
    crt.symlink_to(tmp_path / "elsewhere.crt")
    assert tls.shown(folder) == ""


def test_a_certificate_somebody_put_there_is_kept_and_not_opened(tmp_path, monkeypatch):
    fp = tls.ensure(tmp_path)
    crt, key = tls.files(tmp_path)
    pem, secret = crt.read_bytes(), key.read_bytes()
    # Certificate and key in one file: others must not get to read it.
    crt.write_bytes(pem + secret)
    crt.chmod(0o600)
    assert tls.ensure(tmp_path) == fp and stat.S_IMODE(crt.stat().st_mode) == 0o600
    # A link: the file it leads to keeps its permissions.
    elsewhere = tmp_path / "elsewhere.crt"
    elsewhere.write_bytes(pem)
    elsewhere.chmod(0o600)
    crt.unlink()
    crt.symlink_to(elsewhere)
    assert tls.ensure(tmp_path) == fp and crt.is_symlink() and stat.S_IMODE(elsewhere.stat().st_mode) == 0o600
    # Another user's file: its permissions cannot be changed, and it is not replaced for that.
    crt.unlink()
    crt.write_bytes(pem)

    def refused(fd, mode):
        raise PermissionError(1, "Operation not permitted")
    monkeypatch.setattr(os, "fchmod", refused)
    assert tls.ensure(tmp_path) == fp and (crt.read_bytes(), key.read_bytes()) == (pem, secret)


def test_a_certificate_whose_key_was_already_replaced_is_made_again(tmp_path):
    """The computer stopped after the new key was written and before its certificate: the server cannot start with such a pair."""
    old = tls.ensure(tmp_path)
    crt, key = tls.files(tmp_path)
    pem = crt.read_bytes()
    tls.make(tmp_path, "worker-1", [])
    crt.write_bytes(pem)
    new = tls.ensure(tmp_path)
    assert new != old and tls.ensure(tmp_path) == new
    ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER).load_cert_chain(crt, key)
    # A key nobody here can read says nothing: the pair is left alone.
    key.write_text("damaged")
    assert tls.ensure(tmp_path) == new and key.read_text() == "damaged"


def test_the_certificate_names_this_machine_and_is_owner_only(tmp_path):
    now = datetime.now(timezone.utc)
    fp = tls.ensure(tmp_path, now, name=lambda: "worker-1", addresses=lambda: ["192.0.2.10"])
    crt, key = tls.files(tmp_path)
    assert stat.S_IMODE(key.stat().st_mode) == 0o600 and re.fullmatch(r"([0-9A-F]{2}:){31}[0-9A-F]{2}", fp)
    cert = x509.load_pem_x509_certificate(crt.read_bytes())
    alt = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    assert set(alt.get_values_for_type(x509.DNSName)) == {"worker-1", "worker-1.local", "localhost"}
    assert {str(a) for a in alt.get_values_for_type(x509.IPAddress)} == {"192.0.2.10", "127.0.0.1", "::1"}
    assert cert.extensions.get_extension_for_class(x509.BasicConstraints).value.ca is False
    assert tls.ensure(tmp_path, now + timedelta(days=300)) == fp  # kept
    assert tls.ensure(tmp_path, now + timedelta(days=370), name=lambda: "w", addresses=lambda: []) != fp  # renewed
    crt.write_text("damaged")
    assert tls.ensure(tmp_path, now, name=lambda: "w", addresses=lambda: [])


def test_lan_addresses_skip_loopback_and_link_local():
    ip = ("2: eth0    inet 192.0.2.10/24 brd 192.0.2.255 scope global eth0\n"
          "3: wlan0    inet 169.254.1.2/16 scope global wlan0\n"
          "4: eth1    inet6 2001:db8::1/64 scope global\n"
          "5: docker0    inet 203.0.113.1/16 scope global docker0\n"
          "6: br-0a1b    inet 203.0.113.2/16 scope global br-0a1b\n")
    assert tls.lan_addresses(lambda: ip, lambda: "198.51.100.7") == ["198.51.100.7", "192.0.2.10"]
    assert tls.lan_addresses(lambda: "", lambda: "127.0.0.1") == []
    assert isinstance(tls.lan_addresses(), list) and tls.hostname()


def test_where_the_console_listens(tmp_path):
    lan = load(env_for(tmp_path / "s", TIDEWATER_CONSOLE_LISTEN="lan", TIDEWATER_CONSOLE_URL=""))
    got = cli.serve_options(lan, {}, ensure=lambda folder: "AA:BB")
    assert got["host"] == "0.0.0.0" and str(got["ssl_certfile"]).endswith("tls/console.crt") and lan.secure_cookies
    assert got["proxy_headers"] is False   # X-Forwarded-For is believed only with an address set: a proxy stands in front
    assert cli.serve_options(load(env_for(tmp_path, TIDEWATER_CONSOLE_LISTEN="loopback")), {}) == {"host": "127.0.0.1", "proxy_headers": True}
    assert cli.serve_options(load({}), {"TIDEWATER_CONSOLE_HOST": "0.0.0.0"}) == {"host": "0.0.0.0", "proxy_headers": False}
    with pytest.raises(SettingsError, match="LISTEN must be lan or loopback"):
        load({"TIDEWATER_CONSOLE_LISTEN": "everywhere"})
    with pytest.raises(SettingsError, match="LOCAL_SIGNIN must be on or off"):
        load({"TIDEWATER_CONSOLE_LOCAL_SIGNIN": "yes"})


def test_live_mode_without_a_provider_needs_the_owner_sign_in(tmp_path):
    with pytest.raises(SettingsError, match="Live mode needs"):
        load({"TIDEWATER_CONSOLE_MODE": "live"})
    assert load(env_for(tmp_path)).local_signin
    assert load(env_for(tmp_path, TIDEWATER_CONSOLE_PROVIDER="entra")).provider == "entra"
    with pytest.raises(SettingsError, match="Entra needs"):
        load(env_for(tmp_path, TIDEWATER_CONSOLE_PROVIDER="entra", TIDEWATER_CONSOLE_ENTRA_CLIENT_ID="x"))


# ------------------------------------------------------------------ the state folder and progress


def test_state_files_are_owner_only_and_never_followed(tmp_path):
    p = tmp_path / "a.json"
    assert state.write(p, {"x": 1}) and state.read(p) == {"x": 1}
    assert not state.write(p, {"x": 2}, exclusive=True) and state.read(p) == {"x": 1}
    os.chmod(p, 0o644)
    with pytest.raises(state.StateError, match="not one of the console's files"):
        state.read(p)
    link = tmp_path / "link.json"
    link.symlink_to(p)
    with pytest.raises(state.StateError, match="cannot be read"):
        state.read(link)
    bad = tmp_path / "bad.json"
    state.write_bytes(bad, b"not json")
    with pytest.raises(state.StateError, match="damaged"):
        state.read(bad)
    state.write_bytes(bad, b"[1]")
    with pytest.raises(state.StateError, match="damaged"):
        state.read(bad)
    state.remove(tmp_path / "none")
    assert sorted(x.name for x in tmp_path.iterdir()) == ["a.json", "bad.json", "link.json"]  # no leftovers


def test_a_command_run_as_root_becomes_the_folders_owner(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(os, "setgroups", lambda g: calls.append(("groups", g)))
    monkeypatch.setattr(os, "setgid", lambda g: calls.append(("gid", g)))
    monkeypatch.setattr(os, "setuid", lambda u: calls.append(("uid", u)))
    monkeypatch.setattr(os, "umask", lambda m: calls.append(("umask", m)))
    st = tmp_path.stat()
    state.drop_to_owner(tmp_path, euid=0)
    assert calls == ([] if st.st_uid == 0 else [("groups", []), ("gid", st.st_gid), ("uid", st.st_uid), ("umask", 0o077)])


def test_a_command_run_as_root_reads_the_settings_file_as_the_consoles_user(tmp_path, monkeypatch):
    """The file's folder is that user's, who could make it a link to a file only root may read."""
    did = []
    monkeypatch.setattr(state, "drop_to_owner", lambda path, euid=None: did.append(("user", path)))
    monkeypatch.setattr(cli, "read_file", lambda env, with_sudo: did.append(("settings", with_sudo)))
    run_cli(tmp_path, "address", euid=0)
    assert did[:2] == [("user", tmp_path), ("settings", True)]
    did.clear()
    run_cli(tmp_path, "address", euid=os.geteuid() + 1)   # somebody else stays who they are
    assert did == [("settings", False)]


def test_somebody_who_used_sudo_is_not_told_to_use_it(tmp_path, monkeypatch):
    """Root's commands read the settings file as the console's user, who may be the one it is closed to."""
    file = tmp_path / "settings.toml"
    file.write_text('mode = "live"\n')
    file.chmod(0)
    if os.access(file, os.R_OK):
        pytest.skip("root reads every file")
    monkeypatch.setattr(state, "drop_to_owner", lambda path, euid=None: None)
    for command in ("address", "setup-code"):
        code, out, err = run_cli(tmp_path, command, euid=0, TIDEWATER_CONSOLE_SETTINGS_FILE=str(file))
        assert (code, out) == (1, "")
        assert err == f"tidewater-console {command}: {file}: it cannot be read as settings (Permission denied)\n"


def test_progress_is_kept_and_resumes(tmp_path):
    p = Progress(tmp_path, Clock())
    assert not p.done("owner") and not p.finished()
    Owner(tmp_path).create("Sam", PASSWORD, None)
    p.mark("authenticator", skipped=True)
    assert p.done("owner") and p.done("authenticator") and not p.done("tool:s3:aws")
    p.mark("tool:s3:aws")
    p.undo("tool:s3:aws")
    p.undo("never")
    assert Progress(tmp_path).view() == {"steps": {"authenticator": {"skipped": True}, "owner": {"skipped": False}},
                                         "finished": False}
    p.finish()
    assert Progress(tmp_path).finished()
    for bad in ("owner", "Upper", "a:b:c:d", ""):
        with pytest.raises(ValueError):
            p.mark(bad)


# ------------------------------------------------------------------ the edges


def test_every_form_that_cannot_be_read_is_refused_in_words(world):
    c = world["client"]
    make_owner(world)
    for path in ("/signin/setup/code", "/signin/setup/authenticator", "/signin/local", "/api/v1/identity-center/activate"):
        r = c.post(path, content=b"{", headers={"content-type": "application/json"})
        assert r.status_code in (400, 422) and r.json()["error"], path
    many = "&".join(f"f{i}=1" for i in range(1100))
    r = c.post("/signin/local", content=many, headers={"content-type": "application/x-www-form-urlencoded"})
    assert r.status_code == 400
    bad_upload = c.post("/api/v1/identity-center/file", content=many,
                        headers={"content-type": "multipart/form-data; boundary=x"})
    assert bad_upload.status_code in (400, 422)


def test_owner_steps_need_the_owner(world):
    c = world["client"]
    for path in ("/signin/setup/authenticator",):
        r = c.post(path, json={"digits": "123456"})
        assert r.status_code == 401
    r = c.post("/signin/setup/authenticator", data={"digits": "123456"}, follow_redirects=False)
    assert r.status_code == 303


def test_the_second_step_after_a_lock(world):
    c, clock, fr = world["client"], world["clock"], world["fr"]
    make_owner(world)
    key = fr.owner.totp_start()
    fr.owner.totp_confirm(totp.code(key, int(clock() // 30)))
    c.post("/signin/sign-out")
    assert c.post("/signin/local", json={"name": "Sam Rivera", "password": PASSWORD}).json() == {"ok": True, "digits": True}
    write_lock(world["folder"], wrong=0, locks=1, until=clock() + 7200, at=clock())
    r = c.post("/signin/local/digits", json={"digits": "123456"})
    assert r.status_code == 429 and "2 hours" in r.json()["error"]


def test_a_damaged_owner_file_ends_owner_sign_ins(world):
    c = world["client"]
    make_owner(world)
    os.chmod(world["folder"] / "owner.json", 0o644)
    assert c.get("/api/v1/me").status_code == 401


def test_a_lock_says_aws_still_works_and_a_test_without_its_file(world, idp):
    c, fr = world["client"], world["fr"]
    make_owner(world)
    c.post("/api/v1/identity-center/file", content=idp_metadata(idp))
    go = c.post("/api/v1/identity-center/test", json={}).json()["go"]
    rid = FakeIdP.request_id(go)
    c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(in_response_to=rid, groups=("g",),
                                                                  audience="https://console.test/signin/saml"),
                                     "RelayState": rid})
    c.post("/api/v1/identity-center/activate", data={"admins": "g"}, follow_redirects=False)
    assert c.post("/api/v1/identity-center/test", json={}).status_code == 409  # the draft became the sign-in
    fr.test_pending.add("tw_gone", "/x", datetime.now(timezone.utc), c.cookies["__Host-tw_aws_browser"])
    r = c.post("/signin/saml/acs", data={"SAMLResponse": "x", "RelayState": "tw_gone"}, follow_redirects=False)
    assert r.headers["location"] == "/app/sign-in/test-failed" and fr.ic.view()["failed"]["reason"] == "file"
    write_lock(world["folder"], wrong=0, locks=1, until=world["clock"]() + 60, at=world["clock"]())
    c.post("/signin/sign-out")
    assert "Sign in with AWS still works" in c.post("/signin/local", data={"name": "x", "password": "y"}).text


def test_a_provider_that_cannot_start_says_so(world):
    class Broken:
        name, callback = "identity-center", "/signin/saml/acs"

        def start(self, next_url, now, browser=""):
            from tidewater_console.signin.providers import SignInRefused
            raise SignInRefused("x", "Not ready yet.")
    world["fr"].slot.set(Broken(), world["settings"])
    r = world["client"].get("/signin/external")
    assert r.status_code == 503 and "Not ready yet." in r.text


def test_metadata_needs_an_https_address(tmp_path):
    settings = load({**env_for(tmp_path / "s"), "TIDEWATER_CONSOLE_URL": ""})
    app = create_app(settings, key=KEY, folder=None)
    c = TestClient(app, base_url="http://console.test")
    make_owner({"client": c, "fr": app.state.first_run})
    assert c.get("/signin/identity-center/metadata.xml").status_code == 409
    assert cli.addresses(settings) == ["http://127.0.0.1:21090"]


def test_minutes_in_words():
    from tidewater_console.firstrun.web import _minutes
    assert (_minutes(30), _minutes(61), _minutes(7200)) == ("1 minute", "2 minutes", "2 hours")


def test_a_wait_is_kept_across_threads(tmp_path):
    owner = Owner(tmp_path, Clock())
    owner.create("Sam", PASSWORD, None)
    owner.sign_in("Sam", "wrong password!!")
    assert owner.sign_in_digits("123456").result == "wait"


def test_without_dpkg_ip_or_a_network(monkeypatch):
    import socket
    import subprocess

    def fails(*a, **k):
        raise OSError("not here")
    monkeypatch.setattr(subprocess, "run", fails)
    assert cli.others_pending() is False and tls._ip_command() == ""

    class NoNet:
        def __init__(self, *a):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def connect(self, where):
            raise OSError("no route")
    monkeypatch.setattr(socket, "socket", NoNet)
    assert tls._route_address() == ""
    assert tls.lan_addresses(lambda: "1: x inet not-an-address/24", lambda: "") == []


def test_a_folder_root_owns_stays_root(tmp_path, monkeypatch):
    class Owned:
        def stat(self):
            return os.stat_result((0o40700, 0, 0, 0, 0, 0, 0, 0, 0, 0))
    monkeypatch.setattr(os, "setuid", lambda u: pytest.fail("no change of user"))
    state.drop_to_owner(Owned(), euid=0)  # type: ignore[arg-type]
