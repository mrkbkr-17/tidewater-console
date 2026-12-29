"""Sign-in sessions with made-up people: how long a sign-in lasts and when it
ends, every kind of bad session cookie on every console address, sign-out (in this tab and in others), and why there is
no lockout (cloud identity only: no passwords to guess). Offline: sample mode, or the fake identity provider in
fake_idp.py; the clock is a stand-in, so nothing waits."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import stat
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from fake_idp import IDP_LOGOUT, FakeClock, FakeIdP
from test_console import become
from tidewater_console import session
from tidewater_console.app import create_app
from tidewater_console.settings import SettingsError, load, session_key
from tidewater_console.signin.web import safe_next

KEY = b"k" * 40
T0 = 1_800_000_000.0  # a made-up moment


class Clock:
    def __init__(self, now: float = T0) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


def sample_app(tmp_path: Path, clock: Clock, key: bytes = KEY, **env: str):
    base = {"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_SAMPLE_TOOL": "off"}
    return create_app(load({**base, **env}), key=key, folder=None, clock=clock)


@pytest.fixture()
def world(tmp_path):
    clock = Clock()
    app = sample_app(tmp_path, clock)
    return {"app": app, "clock": clock, "client": TestClient(app, raise_server_exceptions=False)}


def sign_in(c: TestClient) -> str:
    r = c.get("/signin/start", follow_redirects=False)
    assert r.status_code == 303
    return c.cookies.get(session.COOKIE)


def set_cookies(resp) -> dict[str, SimpleCookie]:
    out: dict[str, Any] = {}
    for line in resp.headers.get_list("set-cookie"):
        jar = SimpleCookie()
        jar.load(line)
        for name, morsel in jar.items():
            out[name] = morsel
    return out


def walk(routes):
    for r in routes:
        if hasattr(r, "methods") and hasattr(r, "path"):
            yield r
        sub = getattr(r, "original_router", None)
        if sub is not None:
            yield from walk(sub.routes)


# The page AWS sends a browser back to asks this before anybody is signed in there; it says only whether that wait is over.
OPEN = {("GET", "/api/v1/setup/windows/{landing}")}


def api_routes(app) -> list[tuple[str, str]]:
    """Every /api address of the console that needs a sign-in, path parts filled with a made-up word."""
    seen: list[tuple[str, str]] = []
    for r in walk(app.routes):
        if not r.path.startswith("/api/"):
            continue
        for m in sorted(r.methods - {"HEAD"}):
            if (m, r.path) in OPEN:
                continue
            item = (m, re.sub(r"\{[^}]+\}", "lamps", r.path))
            if item not in seen:
                seen.append(item)
    return seen


def call(c: TestClient, method: str, path: str, cookie: str | None = None):
    headers = {} if cookie is None else {"cookie": f"{session.COOKIE}={cookie}"}
    return c.request(method, path, headers=headers, json=None if method == "GET" else {})


def signed(payload: Any, key: bytes = KEY) -> str:
    raw = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
    body = base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    sig = base64.urlsafe_b64encode(hmac.new(key, f"v1.{body}".encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return f"v1.{body}.{sig}"


# ------------------------------------------------------------------ every address asks for a sign-in


def test_an_empty_session_length_is_the_default_hour():
    assert load({"TIDEWATER_CONSOLE_SESSION_MINUTES": ""}).session_minutes == 60


def test_the_console_has_many_api_addresses_and_none_is_left_open(world):
    routes = api_routes(world["app"])
    assert len(routes) >= 25 and ("GET", "/api/v1/me") in routes and ("PUT", "/api/v1/settings/tags") in routes
    c = world["client"]
    for method, path in routes:
        r = call(c, method, path)
        assert r.status_code == 401, (method, path, r.status_code)
        assert r.json() == {"error": "Sign in first."}


# ------------------------------------------------------------------ how long a sign-in lasts


@pytest.mark.parametrize("minutes", ["5", "60", "1440"])
def test_a_sign_in_lasts_the_set_minutes_to_the_second(tmp_path, minutes):
    clock = Clock()
    c = TestClient(sample_app(tmp_path, clock, TIDEWATER_CONSOLE_SESSION_MINUTES=minutes))
    r = c.get("/signin/start", follow_redirects=False)
    cookie = set_cookies(r)[session.COOKIE]
    seconds = int(minutes) * 60
    assert int(cookie["max-age"]) == seconds and cookie["httponly"] and cookie["samesite"].lower() == "lax"
    assert session.read(KEY, cookie.value, clock())["exp"] == int(T0) + seconds
    clock.now = T0 + seconds - 1
    assert c.get("/api/v1/me").status_code == 200
    clock.now = T0 + seconds
    assert c.get("/api/v1/me").status_code == 401


@pytest.mark.parametrize("minutes", ["4", "1441", "0", "-60", "sixty", "1.5"])
def test_a_session_length_out_of_range_stops_the_console_from_starting(minutes):
    with pytest.raises(SettingsError):
        load({"TIDEWATER_CONSOLE_SESSION_MINUTES": minutes})


def test_an_ended_sign_in_is_refused_on_every_address(world):
    c, clock = world["client"], world["clock"]
    cookie = sign_in(c)
    clock.now = T0 + 3600
    for method, path in api_routes(world["app"]):
        assert call(c, method, path, cookie).status_code == 401, (method, path)


def test_a_sign_in_is_not_made_longer_by_using_the_console(world):
    c, clock = world["client"], world["clock"]
    sign_in(c)
    for minute in range(0, 60, 10):
        clock.now = T0 + minute * 60
        r = c.get("/api/v1/me")
        assert r.status_code == 200 and "set-cookie" not in r.headers  # no sliding renewal
    clock.now = T0 + 3600
    assert c.get("/api/v1/me").status_code == 401


def test_signing_in_again_starts_a_fresh_sign_in(world):
    c, clock = world["client"], world["clock"]
    sign_in(c)
    clock.now = T0 + 3000
    sign_in(c)
    assert session.read(KEY, c.cookies.get(session.COOKIE), clock())["exp"] == int(T0) + 3000 + 3600
    clock.now = T0 + 3700
    assert c.get("/api/v1/me").status_code == 200


@pytest.mark.parametrize("offset, status", [(-86400, 401), (-121, 401), (-120, 200), (3599, 200), (3600, 401)])
def test_clock_skew_at_issue_and_expiry(world, offset, status):
    c, clock = world["client"], world["clock"]
    sign_in(c)
    clock.now = T0 + offset
    assert c.get("/api/v1/me").status_code == status
    clock.now = T0 + 3600
    assert c.get("/api/v1/me").status_code == 401


def test_a_new_session_key_ends_every_sign_in(tmp_path):
    clock = Clock()
    c = TestClient(sample_app(tmp_path, clock))
    cookie = sign_in(c)
    other = TestClient(sample_app(tmp_path, clock, key=b"n" * 40))
    assert call(other, "GET", "/api/v1/me", cookie).status_code == 401


# ------------------------------------------------------------------ bad session cookies


def good_payload(**over: Any) -> dict[str, Any]:
    return {"sub": "sam-rivera", "name": "Sam Rivera", "roles": ["tidewater_admin"], "exp": int(T0) + 600, **over}


def bad_cookies() -> list[tuple[str, str]]:
    good = signed(good_payload())
    v, body, sig = good.split(".")
    altered = base64.urlsafe_b64encode(json.dumps(good_payload(roles=["tidewater_admin", "owner"])).encode()).rstrip(b"=")
    return [
        ("empty", ""),
        ("one word", "hello"),
        ("only dots", ".."),
        ("two parts", f"v1.{body}"),
        ("four parts", f"{good}.x"),
        ("another version", f"v2.{body}.{sig}"),
        ("no version", f".{body}.{sig}"),
        ("no signature", f"v1.{body}."),
        ("signature cut short", f"v1.{body}.{sig[:-1]}"),
        ("signature of another key", signed(good_payload(), key=b"x" * 40)),
        ("roles changed, old signature", f"v1.{altered.decode()}.{sig}"),
        ("signature from another cookie", f"v1.{body}.{signed(good_payload(sub='kai')).split('.')[2]}"),
        ("not base64 but signed", signed(b"\xff\xfe")),
        ("base64 of not JSON", signed(b"not json")),
        ("JSON null", signed(b"null")),
        ("JSON list", signed([1, 2])),
        ("JSON text", signed("sam")),
        ("no end time", signed({k: v for k, v in good_payload().items() if k != "exp"})),
        ("end time as text", signed(good_payload(exp=str(int(T0) + 600)))),
        ("end time as a fraction", signed(good_payload(exp=T0 + 600.5))),
        ("end time true", signed(good_payload(exp=True))),
        ("end time already past", signed(good_payload(exp=int(T0) - 1))),
        ("end time exactly now", signed(good_payload(exp=int(T0)))),
        ("end time negative", signed(good_payload(exp=-1))),
        ("no person", signed({k: v for k, v in good_payload().items() if k != "sub"})),
        ("person as a number", signed(good_payload(sub=7))),
        ("roles as one word", signed(good_payload(roles="tidewater_admin"))),
        ("roles missing", signed({k: v for k, v in good_payload().items() if k != "roles"})),
        ("an accented letter in the signature", f"v1.{body}.{sig[:-1]}" + chr(233)),
        ("an accented letter in the body", f"v1.{body}" + chr(233) + f".{sig}"),
        ("an accented letter in the version", "v" + chr(185) + f".{body}.{sig}"),
        ("five thousand letters", "v1." + "a" * 5000 + ".b"),
        ("spaces", f"v1. {body} .{sig}"),
    ]


@pytest.mark.parametrize("what,cookie", bad_cookies(), ids=[w for w, _ in bad_cookies()])
def test_a_bad_session_cookie_is_never_a_sign_in_and_never_a_500(world, what, cookie):
    c = world["client"]
    assert session.read(KEY, cookie, T0) is None
    for method, path in api_routes(world["app"]):
        r = c.request(method, path, headers={"cookie": f"{session.COOKIE}={cookie}".encode("latin-1")},
                      json=None if method == "GET" else {})
        assert r.status_code == 401, (what, method, path, r.status_code)


def test_a_valid_signature_alone_does_not_register_a_sign_in(world):
    c = world["client"]
    good = signed(good_payload(roles=["tidewater_admin", "tidewater_admin", 7], name=""))
    assert call(c, "GET", "/api/v1/me", good).status_code == 401
    me = session.read(KEY, good, T0)
    assert me["id"] == me["name"] == "sam-rivera" and me["roles"] == ["tidewater_admin", "tidewater_admin", "7"]


def test_a_cookie_header_that_cannot_be_read_is_no_sign_in(world):
    c = world["client"]
    for header in [b"tw_console", b"=", b";;;", b"tw_console=;tw_console=", b"a=b; tw_console", b"tw_console=\xe9\xff",
                   b"tw_console=" + b"x" * 8000]:
        assert c.get("/api/v1/me", headers={"cookie": header}).status_code == 401, header


def test_a_bad_cookie_beside_a_good_one_does_not_break_the_page(world):
    c = world["client"]
    good = sign_in(c)
    r = c.get("/api/v1/me", headers={"cookie": f"tw_console=v1.x.y; tw_console={good}; other=1"})
    assert r.status_code in (200, 401)  # whichever the browser sent last: never a 500
    # A cookie in double quotes is the same cookie (the quotes are the cookie format's, not part of the value).
    assert c.get("/api/v1/me", headers={"cookie": f'tw_console="{good}"'}).status_code == 200


def test_the_cookie_is_only_sent_over_https_when_the_console_is_https(tmp_path):
    clock = Clock()
    https = TestClient(sample_app(tmp_path, clock, TIDEWATER_CONSOLE_URL="https://console.test"),
                       base_url="https://console.test")
    cookie = set_cookies(https.get("/signin/start", follow_redirects=False))[session.COOKIE]
    assert cookie["secure"] and cookie["path"] == "/"
    plain = TestClient(sample_app(tmp_path, clock))
    assert not set_cookies(plain.get("/signin/start", follow_redirects=False))[session.COOKIE]["secure"]


# ------------------------------------------------------------------ sign-out


def test_sign_out_removes_the_cookie_with_the_settings_it_was_made_with(tmp_path):
    clock = Clock()
    c = TestClient(sample_app(tmp_path, clock, TIDEWATER_CONSOLE_URL="https://console.test"), base_url="https://console.test")
    sign_in(c)
    r = c.post("/signin/sign-out")
    assert r.status_code == 200 and r.json() == {"signed_out": True, "next": "/signin/signed-out"}
    jar = set_cookies(r)
    gone = jar[session.COOKIE]
    assert gone.value == "" and gone["max-age"] == "0" and gone["path"] == "/"
    assert gone["httponly"] and gone["secure"] and gone["samesite"].lower() == "lax"
    marker = jar[session.SIGNED_OUT]
    assert marker.value == "1" and int(marker["max-age"]) == 3600 and not marker["httponly"] and marker["secure"]
    assert c.get("/api/v1/me").status_code == 401


def test_after_sign_out_every_address_asks_for_a_sign_in_again(world):
    c = world["client"]
    sign_in(c)
    c.post("/signin/sign-out")
    assert c.cookies.get(session.COOKIE) is None and c.cookies.get(session.SIGNED_OUT) == "1"
    for method, path in api_routes(world["app"]):
        assert call(c, method, path).status_code == 401, (method, path)
    page = c.get("/signin/signed-out")
    assert page.status_code == 200 and "You are signed out" in page.text and 'href="/signin/start"' in page.text


def test_signing_in_again_clears_the_signed_out_mark(world):
    c = world["client"]
    sign_in(c)
    c.post("/signin/sign-out")
    r = c.get("/signin/start", follow_redirects=False)
    assert set_cookies(r)[session.SIGNED_OUT]["max-age"] == "0"
    assert c.cookies.get(session.SIGNED_OUT) is None and c.get("/api/v1/me").status_code == 200


def test_sign_out_without_a_sign_in_or_with_an_ended_one_still_answers(world):
    c, clock = world["client"], world["clock"]
    assert c.post("/signin/sign-out").json()["signed_out"] is True
    sign_in(c)
    clock.now = T0 + 7200
    assert c.post("/signin/sign-out").status_code == 200
    assert call(c, "POST", "/signin/sign-out", "v1.bad.cookie").status_code == 200


def test_another_site_cannot_sign_a_person_out(world):
    c = world["client"]
    sign_in(c)
    r = c.post("/signin/sign-out", headers={"origin": "https://other.test"})
    assert r.status_code == 403 and "set-cookie" not in r.headers
    assert c.get("/api/v1/me").status_code == 200
    assert c.get("/signin/sign-out").status_code == 405  # a link or a picture cannot sign anyone out


def test_sign_out_ends_every_browser_and_copy_for_only_that_person(world):
    first, clock = world["client"], world["clock"]
    second = TestClient(world["app"])
    other = TestClient(world["app"])
    stolen = sign_in(first)
    clock.now += 1
    sign_in(second)
    become(other, "jordan-lee")
    assert second.get("/api/v1/me").status_code == 200
    assert first.post("/signin/sign-out").status_code == 200
    assert second.get("/api/v1/me").status_code == 401
    assert other.get("/api/v1/me").status_code == 200
    for method, path in api_routes(world["app"]):
        assert call(second, method, path, stolen).status_code == 401


def test_same_second_new_sign_in_survives_replayed_sign_out(world):
    c = world["client"]
    old = sign_in(c)
    c.post("/signin/sign-out")
    sign_in(c)
    assert call(c, "GET", "/api/v1/me", old).status_code == 401
    call(TestClient(world["app"]), "POST", "/signin/sign-out", old)
    assert c.get("/api/v1/me").status_code == 200


def test_expiry_cannot_be_undone_by_clock_rollback(world):
    c, clock = world["client"], world["clock"]
    sign_in(c)
    clock.now += 3600
    assert c.get("/api/v1/me").status_code == 401
    clock.now -= 1
    assert c.get("/api/v1/me").status_code == 401


def test_restart_cannot_restore_a_signed_out_cookie(world, tmp_path):
    c = world["client"]
    old = sign_in(c)
    c.post("/signin/sign-out")
    restarted = TestClient(sample_app(tmp_path, world["clock"]))
    assert call(restarted, "GET", "/api/v1/me", old).status_code == 401


def live_world(tmp_path, **env: str):
    clock = FakeClock(datetime.now(timezone.utc).replace(microsecond=0))
    idp = FakeIdP(clock)
    app = create_app(load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), **env}), key=KEY, folder=None)
    return idp, TestClient(app, base_url="https://console.test", raise_server_exceptions=False)


def live_sign_in(idp: FakeIdP, c: TestClient, **kw: Any):
    r = c.get("/signin/start", follow_redirects=False)
    rid = FakeIdP.request_id(r.headers["location"])
    return c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(in_response_to=rid, **kw), "RelayState": rid},
                  follow_redirects=False)


def test_live_sign_out_goes_on_to_the_identity_providers_sign_out(tmp_path):
    idp, c = live_world(tmp_path)
    assert live_sign_in(idp, c, groups=("console-admins",)).status_code == 303
    copied = c.cookies.get(session.COOKIE)
    r = c.post("/signin/sign-out")
    assert call(c, "GET", "/api/v1/me", copied).status_code == 401
    assert r.json()["next"] == IDP_LOGOUT and c.get("/api/v1/me").status_code == 401
    assert c.cookies.get(session.SIGNED_OUT) == "1"
    assert live_sign_in(idp, c, groups=("console-admins",)).status_code == 303 and c.cookies.get(session.SIGNED_OUT) is None
    idp2, c2 = live_world(tmp_path, TIDEWATER_CONSOLE_SAML_LOGOUT_URL="")
    assert c2.post("/signin/sign-out").json()["next"] == "/signin/signed-out"


# ------------------------------------------------------------------ lockout: there is nothing to lock


def test_there_is_no_password_to_guess(world):
    c = world["client"]
    paths = {r.path for r in walk(world["app"].routes)}
    assert not any(re.search(r"pass|login|token|reset", p) for p in paths if p.startswith(("/signin", "/api")))
    assert c.post("/signin/password", data={"user": "sam", "password": "x"}).status_code in (404, 405)


def test_refused_answers_do_not_lock_the_real_person_out(tmp_path):
    idp, c = live_world(tmp_path)
    for _ in range(25):  # someone else's forged answers, one after another
        r = c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(key=idp.other_key, cert=idp.other_cert)})
        assert r.status_code == 403
    assert live_sign_in(idp, c, groups=("console-admins",)).status_code == 303
    assert c.get("/api/v1/me").json()["person"]["id"] == "u-robin"


def test_a_person_who_is_no_admin_is_refused_at_the_sign_in_and_gets_no_session(tmp_path):
    idp, c = live_world(tmp_path)
    for groups in (("strangers",), None):  # no groups at all: the same
        r = live_sign_in(idp, c, groups=groups)
        assert r.status_code == 403 and "only for admins" in r.text and "AWS" not in r.text and session.COOKIE not in c.cookies
    assert c.get("/api/v1/me").status_code == c.put("/api/v1/settings/tags", json={}).status_code == 401


def test_the_session_key_file_is_made_owner_only_and_a_bad_one_stops_the_console(tmp_path):
    p = tmp_path / "keys" / "session.key"
    key = session_key(str(p))
    assert len(key) >= 32 and stat.S_IMODE(p.stat().st_mode) == 0o600 and session_key(str(p)) == key
    short = tmp_path / "short.key"
    short.write_text("abc\n")
    os.chmod(short, 0o600)
    with pytest.raises(SettingsError, match="too short"):
        session_key(str(short))
    os.chmod(p, 0o644)
    with pytest.raises(SettingsError, match="readable by its owner only"):
        session_key(str(p))
    assert key.decode() not in str(pytest.raises(SettingsError, session_key, str(p)).value)


# ------------------------------------------------------------------ where a sign-in comes back to


@pytest.mark.parametrize("value,want", [
    ("/app/settings/tags?x=1#top", "/app/settings/tags?x=1#top"),
    ("/app", "/app"),
    ("  /app/ok  ", "/app/ok"),
    ("/app/a/b.c/d", "/app/a/b.c/d"),
    ("/app/..//other.test", "/app/"),
    ("/app/../signin/sign-out", "/app/"),
    ("/app/%2e%2e/signin/sign-out", "/app/"),
    ("/app/.%2E//other.test", "/app/"),
    ("/app/p/lamps/a%2eb", "/app/p/lamps/a%2eb"),
    ("/app/./x", "/app/"),
    ("/app/x/..", "/app/"),
    ("/app/%2e%2e/signin/local", "/app/"),
    ("/app/.%2E//other.test", "/app/"),
    ("/app/%2e/x", "/app/"),
    ("/app@example.com", "/app/"),
    ("/apps", "/app/"),
    ("/app/\r\nSet-Cookie: a=1", "/app/"),
    ("/app/\tx", "/app/"),
    ("/app/" + chr(127), "/app/"),
    ("//other.test/app", "/app/"),
    ("https://other.test/app", "/app/"),
    ("/app\\other", "/app/"),
    ("", "/app/"),
    (None, "/app/"),
])
def test_a_sign_in_only_comes_back_to_this_consoles_own_pages(value, want):
    assert safe_next(value) == want


def test_the_next_page_survives_the_round_trip(world):
    c = world["client"]
    r = c.get("/signin/start", params={"next": "/app/p/lamps/rooms?q=attic"}, follow_redirects=False)
    assert r.headers["location"] == "/app/p/lamps/rooms?q=attic"
    r = c.get("/signin/start", params={"next": "/app/../x"}, follow_redirects=False)
    assert r.headers["location"] == "/app/"


def test_elapsed_time_caps_a_session_even_when_wall_time_stalls(world, monkeypatch):
    elapsed = Clock()
    monkeypatch.setattr(session, "time", SimpleNamespace(monotonic=elapsed))
    c = world["client"]
    sign_in(c)
    elapsed.now += 3599
    assert c.get("/api/v1/me").status_code == 200
    elapsed.now += 1
    assert c.get("/api/v1/me").status_code == 401


def test_sign_out_during_clock_correction_still_revokes_the_copy(world):
    c, clock = world["client"], world["clock"]
    old = sign_in(c)
    clock.now -= 121
    assert c.post("/signin/sign-out").status_code == 200
    clock.now += 121
    assert call(c, "GET", "/api/v1/me", old).status_code == 401
