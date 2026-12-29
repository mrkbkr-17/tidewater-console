"""Every answer of the console carries the browser safety headers, and every cookie its settings:
each address the console has is asked, with each method, signed out and signed
in, in sample mode and with a pretend identity provider, and one answer without them fails the test. Made-up people
and tools; nothing leaves the test."""

from __future__ import annotations

import base64
import hashlib
import os
import re
from html.parser import HTMLParser
from http.cookies import SimpleCookie
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.responses import HTMLResponse, Response
from fastapi.testclient import TestClient

from test_console import sample_console
from test_sessions import live_sign_in, live_world, walk
from tidewater_console import browser_safety, errors, session
from tidewater_console.browser_safety import BUILD_FILES, OTHER_FILES, Safety, StartPage, script_hashes, sources, style_hashes
from tidewater_console.signin.web import BROWSER, BROWSER_SECONDS

ROOT = Path(__file__).resolve().parents[1]
START_PAGE = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
TOOLS = ("/sample-tool", "/sample-tool-costs")
METHODS = ("GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE")
# The web app's own files in the made-up build below: the only answers a browser may keep.
FILES = {"/app/assets/app.js": BUILD_FILES, "/app/brand/logo.svg": OTHER_FILES}
# Addresses no route has, a file of an older build, the start page by its file name, and a page's address with a query.
EXTRA = ("/nowhere", "/api/v1/nowhere", "/app/assets/gone.js", "/app/index.html", "/app/settings/tags?x=1", "/signin/nowhere",
         *FILES)
# Never called for real: the pretend identity provider's console looks nowhere outside the test.
QUIET = {"TIDEWATER_CONSOLE_UPDATE_URL": "off", "TIDEWATER_CONSOLE_UPDATE_CHECK": "off",
         "TIDEWATER_CONSOLE_CATALOG_URL": "off"}


class Written(HTMLParser):
    """What a page has written into it: its scripts and styles, and anything a tag would run or style by itself."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.scripts: list[str] = []
        self.styles: list[str] = []
        self.runs: list[str] = []
        self.inside = False
        self.styling = False

    def handle_starttag(self, tag, attrs):
        names = dict(attrs)
        self.runs += [f"{tag} {k}" for k, v in attrs
                      if k.startswith("on") or k == "style" or (v or "").strip().lower().startswith("javascript:")]
        if tag == "style":
            self.styling = True
            self.styles.append("")
        if tag in ("iframe", "object", "embed", "base"):
            self.runs.append(tag)
        if tag == "script" and "src" not in names:
            self.inside = True
            self.scripts.append("")

    def handle_endtag(self, tag):
        if tag == "style":
            self.styling = False
        if tag == "script":
            self.inside = False

    def handle_data(self, data):
        if self.inside:
            self.scripts[-1] += data
        if self.styling:
            self.styles[-1] += data


def written(page: str) -> Written:
    w = Written()
    w.feed(page)
    return w


def sha(script: str) -> str:
    return "'sha256-" + base64.b64encode(hashlib.sha256(script.encode()).digest()).decode() + "'"


def rules(r) -> dict[str, list[str]]:
    """The content security policy of an answer: what each kind of thing may come from."""
    values = r.headers.get_list("content-security-policy")
    assert len(values) == 1, "one policy, not none and not two"
    parts = [p.split() for p in values[0].split(";")]
    assert len({p[0] for p in parts}) == len(parts)
    return {p[0]: p[1:] for p in parts}


def check(r, method: str, path: str, https: bool) -> None:
    """One answer: the headers, what a browser may keep, the cookies it sets and, for a page, what is written into it."""
    where = f"{method} {path} ({r.status_code})"
    for name, value in errors.HEADERS.items():
        assert r.headers.get_list(name) == [value], f"{where}: {name}"
    assert r.headers["x-frame-options"] == "DENY" and r.headers["x-content-type-options"] == "nosniff", where
    assert r.headers["referrer-policy"] in ("same-origin", "no-referrer"), where

    csp = rules(r)
    own = csp.get("default-src") == ["'none'"]  # a first-run sign-in page's own, stricter rule (browser_safety.stricter)
    if own:
        assert browser_safety.stricter(r.headers["content-security-policy"]), where
        scripts, styles = csp.get("script-src", []), csp.get("style-src", [])
    else:
        for kind in ("default-src", "connect-src", "base-uri", "form-action"):
            assert csp[kind] == ["'self'"], f"{where}: {kind}"
        assert csp["frame-ancestors"] == ["'none'"] and csp["object-src"] == ["'none'"], where
        scripts = csp["script-src"]
        assert scripts[0] == "'self'" and all(re.fullmatch(r"'sha256-[A-Za-z0-9+/]{43}='", s) for s in scripts[1:]), where
        styles = csp["style-src"]
        assert styles[0] == "'self'" and all(re.fullmatch(r"'sha256-[A-Za-z0-9+/]{43}='", s) for s in styles[1:]), where
    for kind, sources in csp.items():
        loose = {"*", "http:", "https:", "'unsafe-eval'", "'unsafe-inline'", "'unsafe-hashes'", "blob:", "filesystem:"} & set(sources)
        assert not loose, f"{where}: {kind} {loose}"
        assert "data:" not in sources or kind in ("img-src", "font-src"), f"{where}: {kind}"

    keep = [w.strip() for v in r.headers.get_list("cache-control") for w in v.split(",")]
    file = path if r.status_code == 200 and method in ("GET", "HEAD") else None
    if file in FILES:
        assert r.headers["cache-control"] == FILES[file], where
    else:
        assert "no-store" in keep and "public" not in keep, f"{where}: a browser may keep it ({keep})"

    for line in r.headers.get_list("set-cookie"):
        jar = SimpleCookie(line)
        if list(jar) == [BROWSER]:  # which browser asked AWS: AWS's page posts the answer back from its own site, so it is not "lax"
            c = jar[BROWSER]
            assert c["samesite"].lower() == "none" and c["secure"] and c["httponly"] and c["path"] == "/" and not c["domain"], where
            assert 0 < int(c["max-age"]) <= BROWSER_SECONDS, where
            continue
        assert list(jar) in ([session.COOKIE], [session.SIGNED_OUT]), f"{where}: a cookie nobody knows"
        for name, c in jar.items():
            assert c["path"] == "/" and c["samesite"].lower() == "lax" and not c["domain"], f"{where}: {name}"
            assert bool(c["secure"]) is https, f"{where}: {name} secure"
            if name == session.COOKIE:  # the sign-in itself: never for a script to read (the signed-out mark is)
                assert c["httponly"], f"{where}: {name}"
                assert c["max-age"] != "" and int(c["max-age"]) <= 24 * 3600, f"{where}: {name}"

    if "text/html" in r.headers.get("content-type", "") and method != "HEAD":
        w = written(r.text)
        assert not w.runs, f"{where}: {w.runs}"
        assert all(sha(s) in scripts for s in w.scripts), f"{where}: a script the policy does not name"
        assert all(sha(s) in styles for s in w.styles), f"{where}: a style the policy does not name"
        assert not own or 'style="' not in r.text, f"{where}: a style in a tag"


def addresses(app) -> list[tuple[str, str]]:
    """Every address of the console with every method, path parts filled in; a sample tool's also under its own start."""
    paths: list[str] = []
    for r in walk(app.routes):
        path = re.sub(r"\{[^}]+\}", "lamps", r.path)
        paths.append(path)
        if path.startswith("/v1/") and path != "/v1/console.json":
            paths += [t + path for t in TOOLS]
    paths = list(dict.fromkeys([*paths, *EXTRA]))
    return [(m, p) for p in paths for m in METHODS]


def a_build(folder: Path) -> None:
    """The web app as built, small: the real start page, a file named by the build and a logo."""
    for name, text in (("index.html", START_PAGE), ("assets/app.js", "console.log(1)"), ("brand/logo.svg", "<svg/>")):
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text(text, encoding="utf-8")


def sample_world(tmp_path: Path, https: bool) -> TestClient:
    first = sample_console(tmp_path, **({"TIDEWATER_CONSOLE_URL": "https://console.test"} if https else {}))
    a_build(tmp_path / "dist")
    return TestClient(first.app, base_url="https://console.test" if https else "http://127.0.0.1:21090",
                      raise_server_exceptions=False)


def ask_everything(c: TestClient, https: bool, sign_in=None) -> int:
    asked = 0
    for method, path in addresses(c.app):
        if sign_in is not None and c.cookies.get(session.COOKIE) is None:
            sign_in()
            assert c.get("/api/v1/me").status_code == 200
        body = {} if method in ("POST", "PUT", "PATCH") else None
        check(c.request(method, path, json=body, follow_redirects=False), method, path, https)
        asked += 1
    return asked


# ------------------------------------------------------------------ every address


def test_the_walk_is_the_whole_console(tmp_path):
    got = addresses(sample_world(tmp_path, False).app)
    assert len(got) == len(set(got)) >= 80 * len(METHODS)
    for one in (("GET", "/"), ("GET", "/healthz"), ("GET", "/app/lamps"), ("GET", "/app/theme.css"), ("GET", "/app/plain.css"), ("GET", "/api/v1/me"),
                ("POST", "/signin/sign-out"), ("GET", "/signin/start"), ("POST", "/signin/saml/acs"),
                ("GET", "/api/v1/plugins/pages"), ("PUT", "/api/v1/plugins/lamps/settings"),
                ("POST", "/api/v1/updates/check"), ("GET", "/v1/console.json"), ("GET", "/sample-tool/v1/plugin.json"),
                ("POST", "/sample-tool-costs/v1/apply"), ("DELETE", "/api/v1/me"), ("GET", "/app/assets/app.js")):
        assert one in got


@pytest.mark.parametrize("https", [False, True])
def test_every_address_signed_out(tmp_path, https):
    c = sample_world(tmp_path, https)
    c.headers.pop("origin")  # a browser opening an address: also every refusal of a change from nowhere
    assert ask_everything(c, https) >= 560
    c.headers["accept"] = "text/html"  # the small plain pages
    ask_everything(c, https)


@pytest.mark.parametrize("https", [False, True])
def test_every_address_signed_in(tmp_path, https):
    c = sample_world(tmp_path, https)
    ask_everything(c, https, sign_in=lambda: c.get("/signin/start", follow_redirects=False))
    assert c.get("/api/v1/plugins").status_code == 200  # the walk was a signed-in one to its end


def test_every_address_with_an_identity_provider(tmp_path):
    a_build(tmp_path)
    idp, c = live_world(tmp_path, **QUIET)
    ask_everything(c, True)
    ask_everything(c, True, sign_in=lambda: live_sign_in(idp, c, groups=("console-admins",)))
    r = live_sign_in(idp, c, groups=("console-admins",))
    assert r.status_code == 303 and session.COOKIE in r.headers["set-cookie"]
    check(r, "POST", "/signin/saml/acs", True)
    check(c.post("/signin/saml/acs", data={"SAMLResponse": "no", "RelayState": "no"}), "POST", "/signin/saml/acs", True)
    out = c.post("/signin/sign-out")
    assert len(out.headers.get_list("set-cookie")) == 2
    check(out, "POST", "/signin/sign-out", True)


def test_the_files_of_the_web_app_may_be_kept_and_nothing_else(tmp_path):
    c = sample_world(tmp_path, False)
    c.get("/signin/start")
    for path, keep in FILES.items():
        assert c.get(path).headers["cache-control"] == keep
    for path in ("/app/", "/app/index.html", "/app/settings/tags", "/app/theme.css", "/app/plain.css", "/api/v1/me", "/api/v1/plugins",
                 "/app/assets/gone.js", "/healthz", "/", "/signin/signed-out", "/sample-tool/v1/health"):
        assert c.get(path, follow_redirects=False).headers["cache-control"] == "no-store", path
    assert c.get("/app/index.html").text == START_PAGE


# ------------------------------------------------------------------ answers no route makes


def test_refusals_and_failures_from_outside_the_routes(tmp_path):
    c = sample_world(tmp_path, False)

    def boom() -> Response:
        raise RuntimeError("made up")

    def weak() -> Response:  # a route that says the opposite is not listened to
        return HTMLResponse("<p>hello</p>", headers={"X-Frame-Options": "ALLOWALL", "Content-Security-Policy": "default-src *",
                                                     "X-Content-Type-Options": "sniff", "Referrer-Policy": "unsafe-url"})

    c.app.get("/api/v1/boom")(boom)
    c.app.get("/api/v1/weak")(weak)
    c.get("/signin/start")
    long = "/api/v1/me?x=" + "a" * 9000
    for method, path, kw, status in (
            ("GET", "/api/v1/boom", {}, 500), ("GET", "/api/v1/weak", {}, 200), ("GET", long, {}, 414),
            ("GET", long, {"headers": {"accept": "text/html"}}, 414),
            ("PUT", "/api/v1/settings/tags", {"content": b"x" * 1_000_001}, 413),
            ("PUT", "/api/v1/settings/tags", {"json": {}, "headers": {"origin": "https://elsewhere.example"}}, 403),
            ("POST", "/signin/sign-out", {"headers": {"origin": "https://elsewhere.example", "accept": "text/html"}}, 403)):
        r = c.request(method, path, **kw)
        assert r.status_code == status, (method, path[:40])
        check(r, method, path[:40], False)


def test_an_answer_without_them_fails_the_check():
    """The check itself: a console with a route outside the safety layer, or one a browser may keep, is caught."""
    bare = FastAPI()
    bare.get("/api/v1/me")(lambda: {"person": "Sam"})
    with pytest.raises(AssertionError, match="X-Content-Type-Options"):
        check(TestClient(bare).get("/api/v1/me"), "GET", "/api/v1/me", False)

    def ask(headers: dict[str, str], body: str = "{}", kind: str = "application/json"):
        app = FastAPI()
        app.get("/api/v1/me")(lambda: Response(body, media_type=kind, headers=headers))
        app.add_middleware(Safety)
        return TestClient(app).get("/api/v1/me")

    check(ask({}), "GET", "/api/v1/me", False)
    for headers, words in (({"Cache-Control": "public, max-age=60"}, "may keep it"),
                           ({"Cache-Control": "max-age=60"}, "may keep it"),
                           ({"Set-Cookie": "other=1; Path=/; SameSite=Lax"}, "nobody knows"),
                           ({"Set-Cookie": f"{session.COOKIE}=x; Path=/; SameSite=Lax; Max-Age=60"}, session.COOKIE),
                           ({"Set-Cookie": f"{session.COOKIE}=x; Path=/; HttpOnly; Max-Age=60"}, session.COOKIE),
                           ({"Set-Cookie": f"{session.COOKIE}=x; Path=/app; SameSite=Lax; HttpOnly; Max-Age=60"}, session.COOKIE),
                           ({"Set-Cookie": f"{session.COOKIE}=x; Path=/; SameSite=Lax; HttpOnly; Secure; Max-Age=60"}, "secure"),
                           ({"Set-Cookie": f"{session.COOKIE}=x; Path=/; SameSite=Lax; HttpOnly"}, session.COOKIE)):
        with pytest.raises(AssertionError, match=words):
            check(ask(headers), "GET", "/api/v1/me", False)
    for page, words in (("<script>alert(1)</script>", "does not name"), ('<button onclick="go()">x</button>', "button onclick"),
                        ('<a href="javascript:go()">x</a>', "a href"), ('<iframe src="/app/"></iframe>', "iframe"),
                        ("<style>p{color:red}</style>", "a style the policy"), ('<p style="color:red">x</p>', "p style")):
        with pytest.raises(AssertionError, match=words):
            check(ask({}, page, "text/html"), "GET", "/api/v1/me", False)


@pytest.mark.anyio
async def test_only_answers_to_a_browser_are_touched():
    seen = []

    async def inner(scope, receive, send):
        seen.append(scope["type"])
        await send({"type": "http.response.start", "status": 204})

    sent = []

    async def send(message):
        sent.append(message)

    await Safety(inner)({"type": "lifespan"}, None, send)
    assert seen == ["lifespan"] and sent == [{"type": "http.response.start", "status": 204}]
    await Safety(inner)({"type": "http"}, None, send)  # an answer that came with no headers at all
    names = {k for k, _ in sent[1]["headers"]}
    assert {b"content-security-policy", b"cache-control", b"x-frame-options"} <= names


@pytest.fixture()
def anyio_backend():
    return "asyncio"


# ------------------------------------------------------------------ the start page's own script


def test_the_start_page_runs_its_own_script_and_no_other(tmp_path):
    w = written(START_PAGE)
    assert len(w.scripts) == 1 and "starting-again" in w.scripts[0] and not w.runs
    assert script_hashes(START_PAGE) == (sha(w.scripts[0])[8:-1],)
    c = sample_world(tmp_path, False)
    for path in ("/app/", "/api/v1/me", "/nowhere"):  # one policy on every answer
        assert rules(c.get(path))["script-src"] == ["'self'", sha(w.scripts[0])]


def test_the_policy_follows_the_start_page_on_disk(tmp_path):
    c = sample_world(tmp_path, False)
    index = tmp_path / "dist" / "index.html"
    old = rules(c.get("/app/"))["script-src"]
    index.write_text("<!doctype html><script>var updated = 1;</script><script src='/app/assets/app.js'></script>")
    os.utime(index, ns=(1, 1))
    new = rules(c.get("/app/"))["script-src"]
    assert new == ["'self'", sha("var updated = 1;")] and new != old
    index.write_bytes(b"\xff\xfe<script>x</script>")  # not text
    assert rules(c.get("/app/"))["script-src"] == ["'self'"]
    index.unlink()  # not built
    r = c.get("/app/")
    assert r.status_code == 503 and rules(r)["script-src"] == ["'self'"] and rules(r)["style-src"] == ["'self'"]
    check(r, "GET", "/app/", False)


def test_scripts_are_counted_as_a_browser_counts_them():
    assert script_hashes("<p>none</p>") == () and script_hashes("<script src=x></script><script>  </script>") == ()
    assert script_hashes("<SCRIPT type='module'>a\r\nb</SCRIPT >") == (sha("a\nb")[8:-1],)
    assert script_hashes("<script>a</script><script>b</script><script>a</script>") == (sha("a")[8:-1], sha("b")[8:-1])
    assert sources() == sources(()) and "'sha256-abc'" in sources(("abc",))
    page = StartPage(Path("/nowhere/index.html"))
    assert page.written() == ((), ()) and browser_safety.NO_STORE == "no-store"


# ------------------------------------------------------------------ styles: none written into a page, but the start page's own


def test_the_start_page_keeps_its_own_style_and_no_other_applies(tmp_path):
    w = written(START_PAGE)
    assert len(w.styles) == 1 and "#starting" in w.styles[0] and not w.runs
    assert style_hashes(START_PAGE) == (sha(w.styles[0])[8:-1],)
    c = sample_world(tmp_path, False)
    for path in ("/app/", "/api/v1/me", "/nowhere", "/app/plain.css"):  # one policy on every answer
        assert rules(c.get(path))["style-src"] == ["'self'", sha(w.styles[0])]
    index = tmp_path / "dist" / "index.html"
    index.write_text("<!doctype html><style>p { margin: 0 }</style><STYLE media=print>\r\nb</STYLE ><style> </style><style>p { margin: 0 }</style>")
    os.utime(index, ns=(1, 1))
    assert rules(c.get("/app/"))["style-src"] == ["'self'", sha("p { margin: 0 }"), sha("\nb")]
    assert style_hashes("<p>none</p>") == () and "'sha256-abc'" in sources((), ("abc",)) and "unsafe-inline" not in sources(("a",), ("b",))


def test_the_small_plain_pages_ask_for_their_style_as_a_file(tmp_path):
    c = sample_world(tmp_path, False)
    sheet = c.get(errors.PLAIN_SHEET)
    assert sheet.status_code == 200 and sheet.headers["content-type"].startswith("text/css") and sheet.text == errors.PLAIN_STYLES
    assert "font-family" in sheet.text and "<" not in sheet.text
    (tmp_path / "dist" / "index.html").unlink()  # with no web app built too
    assert c.get(errors.PLAIN_SHEET).text == errors.PLAIN_STYLES
    pages = [c.get("/nowhere", headers={"accept": "text/html"}), c.get("/signin/signed-out"),
             c.post("/signin/sign-out", headers={"origin": "https://elsewhere.example", "accept": "text/html"})]
    assert [p.status_code for p in pages] == [404, 200, 403]
    for p in pages:
        w = written(p.text)
        assert not w.styles and not w.runs and f'<link rel="stylesheet" href="{errors.PLAIN_SHEET}">' in p.text


def test_a_page_that_may_load_a_picture_names_an_icon_that_is_there(tmp_path):
    """Else a browser asks for /favicon.ico, which the console does not have: a 404 on "You are signed out". The first run's pages load no
    picture at all (their own rule), so a browser asks for none there."""
    c = sample_world(tmp_path, False)
    (tmp_path / "dist" / "brand" / "favicon.svg").write_bytes((ROOT / "web/public/brand/favicon.svg").read_bytes())
    pages = [c.get("/signin/signed-out"), c.get("/nowhere", headers={"accept": "text/html"}), c.get("/app/")]
    for page in pages:
        icon = re.search(r'<link rel="icon" type="image/svg\+xml" href="([^"]+)"', page.text)
        assert icon and "'self'" in rules(page)["img-src"]
        got = c.get(icon[1])
        assert got.status_code == 200 and got.headers["content-type"].startswith("image/svg+xml")


def test_only_a_stricter_rule_of_a_page_is_kept():
    named = "'sha256-" + "A" * 43 + "='"
    assert browser_safety.stricter(f"default-src 'none'; style-src {named}; base-uri 'none'; frame-ancestors 'none'")
    assert browser_safety.stricter("default-src 'none'; frame-ancestors 'none'")
    assert browser_safety.stricter(f"default-src 'none'; style-src {named}; font-src 'self'; base-uri 'none'; frame-ancestors 'none'")
    assert browser_safety.stricter(f"default-src 'none'; script-src {named}; frame-ancestors 'none'")   # the install's link
    for loose in ("default-src 'self'; frame-ancestors 'none'", "default-src 'none'",
                  "default-src 'none'; script-src 'self'; frame-ancestors 'none'",
                  f"default-src 'none'; script-src {named} 'unsafe-inline'; frame-ancestors 'none'",
                  "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
                  "default-src 'none'; img-src *; frame-ancestors 'none'",
                  "default-src 'none'; font-src *; frame-ancestors 'none'",
                  "default-src 'none'; font-src 'self' https://elsewhere.test; frame-ancestors 'none'",
                  "default-src 'none'; base-uri 'self'; frame-ancestors 'none'", ""):
        assert not browser_safety.stricter(loose), loose
