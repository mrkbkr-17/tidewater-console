"""Every address that changes something takes a change from the console's own pages only:
a wrong, missing, "null" or doubled Origin, a form posted from another site and a
used-up sign-in are refused in plain words, with nothing changed. Made-up people and tools; nothing leaves the test."""

from __future__ import annotations

import re
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from fake_entra import SECRET, FakeEntra
from fake_idp import FakeClock, FakeIdP
from test_console import KEY, sample_console
from test_sessions import walk
from tidewater_console import same_site, session
from tidewater_console.app import create_app
from tidewater_console.plugins.client import PERSON_HEADER
from tidewater_console.settings import load
from tidewater_console.signin.providers import EntraProvider

OWN = "http://127.0.0.1:21090"
FORM = "application/x-www-form-urlencoded"

# What a browser (or something that is not one) may send with a change: headers, and the words of the refusal.
REFUSED = {
    "another site": ([("origin", "https://elsewhere.example")], same_site.OTHER_SITE),
    "another port on this machine": ([("origin", "http://127.0.0.1:9")], same_site.OTHER_SITE),
    "another name of this machine": ([("origin", "http://localhost:21090")], same_site.OTHER_SITE),
    "our address as a first part": ([("origin", OWN + ".elsewhere.example")], same_site.OTHER_SITE),
    "our address as a user name": ([("origin", OWN + "@" + "elsewhere.example")], same_site.OTHER_SITE),
    "another kind of address": ([("origin", "ftp://127.0.0.1:21090")], same_site.OTHER_SITE),
    "our address with a path": ([("origin", OWN + "/app/")], same_site.OTHER_SITE),
    "no scheme": ([("origin", "127.0.0.1:21090")], same_site.OTHER_SITE),
    "a sandboxed page": ([("origin", "null")], same_site.OTHER_SITE),
    "two, ours first": ([("origin", OWN), ("origin", "https://elsewhere.example")], same_site.OTHER_SITE),
    "two, ours last": ([("origin", "https://elsewhere.example"), ("origin", OWN)], same_site.OTHER_SITE),
    "none": ([], same_site.NO_ORIGIN),
    "an empty one": ([("origin", "")], same_site.NO_ORIGIN),
    "none, only a referer": ([("referer", OWN + "/app/")], same_site.NO_ORIGIN),
    "ours, but the browser says another site": ([("origin", OWN), ("sec-fetch-site", "cross-site")], same_site.OTHER_SITE),
    "ours, but the browser says a sister site": ([("origin", OWN), ("sec-fetch-site", "same-site")], same_site.OTHER_SITE),
    "ours, but the browser says typed in": ([("origin", OWN), ("sec-fetch-site", "none")], same_site.OTHER_SITE),
}


def bare(c: TestClient) -> TestClient:
    """The client without the Origin every test client sends (conftest.py)."""
    c.headers.pop("origin", None)
    return c


def changes(app) -> list[tuple[str, str]]:
    """Every address of the console that takes something other than a read, path parts filled in."""
    found = []
    for r in walk(app.routes):
        # /v1/...: the sample tools' own addresses (listed without their /sample-tool prefix), tested apart below.
        if r.path.startswith(("/v1/", "/sample-tool")) or r.path in same_site.IDP_ANSWERS:
            continue
        path = re.sub(r"\{[^}]+\}", "lamps", r.path)
        found += [(m, path) for m in sorted(r.methods - set(same_site.READS))]
    return found


@pytest.fixture()
def console(tmp_path):
    c = bare(sample_console(tmp_path))
    c.get("/signin/start")
    return c


def test_the_list_of_changes_is_the_whole_console(console):
    got = changes(console.app)
    assert len(got) == len(set(got)) >= 14
    for one in (("POST", "/signin/sign-out"), ("PUT", "/api/v1/settings/tags"),
                ("POST", "/api/v1/plugins/lamps/apply"), ("POST", "/api/v1/updates/check")):
        assert one in got


@pytest.mark.parametrize("name", REFUSED)
def test_every_change_is_refused_unless_it_comes_from_the_consoles_own_page(console, name):
    headers, words = REFUSED[name]
    for method, path in changes(console.app):
        r = console.request(method, path, headers=headers, json={})
        assert r.status_code == 403 and r.json() == {"error": words, "details": "HTTP 403"}, (method, path)
        assert "set-cookie" not in r.headers and r.headers["x-frame-options"] == "DENY"
        assert r.headers["x-content-type-options"] == "nosniff"
    assert console.get("/api/v1/me").status_code == 200  # still signed in: no sign-out went through


@pytest.mark.parametrize("headers", [{"Origin": OWN}, {"Origin": OWN, "Sec-Fetch-Site": "same-origin"},
                                     {"Origin": "HTTP://127.0.0.1:21090"}])
def test_the_consoles_own_page_is_let_in_everywhere(console, headers):
    for method, path in changes(console.app):
        assert console.request(method, path, headers=headers, json={}).status_code != 403, (method, path)
        console.get("/signin/start")


def test_any_other_method_is_refused_too_and_reads_need_no_origin(console):
    for method in ("DELETE", "PATCH", "PUT", "PROPFIND"):
        assert console.request(method, "/api/v1/me").status_code == 403
    for path in ("/api/v1/me", "/healthz", "/app/", "/v1/console.json"):
        assert console.get(path, headers={"Origin": "https://elsewhere.example"}).status_code == 200


def test_https_behind_a_proxy_that_keeps_the_host(tmp_path):
    # The proxy speaks http to the console; the browser's Origin is https with the same host.
    app = create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_SAMPLE_TOOL": "off"}), key=KEY, folder=None)
    c = bare(TestClient(app, base_url="http://console.test"))
    assert c.post("/signin/sign-out", headers={"Origin": "https://console.test"}).status_code == 200
    assert c.post("/signin/sign-out", headers={"Origin": "https://console.test.elsewhere.example"}).status_code == 403
    # http on the same host, as the browser tells an https console.
    assert c.post("/signin/sign-out", headers={"Origin": "http://console.test", "Sec-Fetch-Site": "cross-site"}).status_code == 403


# ------------------------------------------------------------------ forms on another site


@pytest.mark.parametrize("kind,body", [(FORM, "action=switch&lamp=hall&on=true"),
                                       ("text/plain", '{"action": "switch", "lamp": "hall", "on": true}'),
                                       ("multipart/form-data; boundary=x", '--x\r\nContent-Disposition: form-data; name="a"\r\n\r\n1\r\n--x--\r\n')])
def test_a_form_on_another_site_changes_nothing_and_lands_on_a_plain_page(console, kind, body):
    for path in ("/api/v1/plugins/lamps/plan", "/api/v1/plugins/lamps/apply", "/api/v1/updates/check", "/signin/sign-out"):
        r = console.post(path, content=body, headers={"Content-Type": kind, "Origin": "https://elsewhere.example",
                                                      "Accept": "text/html,*/*;q=0.8", "Sec-Fetch-Site": "cross-site"})
        assert r.status_code == 403 and r.headers["content-type"].startswith("text/html")
        assert "Nothing was changed" in r.text and "another site" in r.text and 'href="/app/"' in r.text
    assert console.get("/api/v1/me").json()["person"]["name"] == "Sam Rivera"
    assert [p["id"] for p in console.get("/api/v1/plugins").json()["plugins"]] == ["ec2", "glue", "lamps", "ledger", "redshift"]
    # Even with the right Origin a form's kind of body is not read as a change.
    r = console.post("/api/v1/plugins/lamps/plan", content=body, headers={"Content-Type": kind, "Origin": OWN})
    assert r.status_code == 415


# ------------------------------------------------------------------ used-up sign-ins


def test_a_cookie_kept_from_before_sign_out_changes_nothing(console):
    old = console.cookies.get(session.COOKIE)
    assert console.post("/signin/sign-out", headers={"Origin": OWN}).status_code == 200
    for method, path in changes(console.app):
        if path.startswith("/api/"):
            r = console.request(method, path, json={}, headers={"Origin": OWN, "Cookie": f"{session.COOKIE}={old}"})
            assert r.status_code == 401 and r.json()["error"] == "Sign in first.", (method, path)


@pytest.mark.parametrize("tool", ["/sample-tool", "/sample-tool-costs"])
def test_the_sample_tools_need_the_signed_person_not_an_origin(console, tool):
    cookie = console.cookies.get(session.COOKIE)
    for headers in ({}, {"Origin": OWN}, {"Origin": OWN, PERSON_HEADER: cookie}):  # the cookie is no person header
        assert console.post(tool + "/v1/apply", json={"plan": {}}, headers=headers).status_code == 401


def test_a_saml_answer_posted_twice_signs_in_once(tmp_path):
    idp = FakeIdP(FakeClock(datetime.now(timezone.utc).replace(microsecond=0)))
    app = create_app(load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), key=KEY, folder=None)
    c = bare(TestClient(app, base_url="https://console.test"))
    rid = FakeIdP.request_id(c.get("/signin/start", follow_redirects=False).headers["location"])
    form = {"SAMLResponse": idp.response(in_response_to=rid, groups=("console-admins",)), "RelayState": rid}
    far = {"Origin": "https://idp.test", "Sec-Fetch-Site": "cross-site"}
    assert c.post("/signin/saml/acs", data=form, headers=far, follow_redirects=False).status_code == 303
    other = bare(TestClient(app, base_url="https://console.test"))
    again = other.post("/signin/saml/acs", data=form, headers=far, follow_redirects=False)
    assert again.status_code == 403 and "Sign-in refused" in again.text and "set-cookie" not in again.headers
    # The answer addresses take the answer only: a made-up form is refused, another method needs the Origin.
    assert other.post("/signin/saml/acs", data={"SAMLResponse": "made-up"}, headers=far).status_code == 403
    assert other.put("/signin/saml/acs", headers=far).json()["error"] == same_site.OTHER_SITE


def test_an_entra_answer_posted_twice_signs_in_once(tmp_path):
    secret = tmp_path / "entra.secret"
    secret.write_text(SECRET + "\n")
    secret.chmod(0o600)
    entra = FakeEntra()
    settings = load({**entra.env(str(secret)), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    app = create_app(settings, key=KEY, folder=None, provider=EntraProvider(settings, fetch=entra.fetch))
    c = bare(TestClient(app, base_url="https://console.test"))
    form = entra.sign_in(c.get("/signin/start", follow_redirects=False).headers["location"])
    far = {"Origin": "https://login.microsoftonline.com", "Sec-Fetch-Site": "cross-site"}
    assert c.post("/signin/oidc/callback", data=form, headers=far, follow_redirects=False).status_code == 303
    other = bare(TestClient(app, base_url="https://console.test"))
    again = other.post("/signin/oidc/callback", data=form, headers=far, follow_redirects=False)
    assert again.status_code == 403 and "already used" in again.text and "set-cookie" not in again.headers
