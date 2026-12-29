"""Made-up secrets through every route, then the logs and the error answers are searched.

The console's own log and its error answers and pages never hold a session cookie, a token, a key, a password or a
sign-in code. Every address the console has (read from the app itself, so a new one is swept too) is called with made-up
secrets in its address, its search part, its headers and its body: as it normally runs, in debug mode (every logger
at its lowest level, uvicorn at "trace"), with every route failing on an error whose words quote the secrets, and with
a tool behind it that answers like a broken proxy quoting what it was sent. The live sign-ins (a fake Entra, a fake
SAML provider) and the install helper's own server get the same.

What is searched: every line any logger writes, formatted as a log handler writes it (stack traces too), what reached
stdout and stderr, and every answer with a status of 400 or more. A secret in the search part, a header or a body is
never written. A secret typed as part of the address itself is hidden when it has a known shape (a signed cookie, a web
token, an access key ID); the address is otherwise the one thing a log line names.

Offline: 127.0.0.1 only; every person, tool, value and secret is made up.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pytest
import uvicorn
from fastapi.testclient import TestClient

from fake_entra import SECRET as ENTRA_SECRET
from fake_entra import FakeEntra
from fake_idp import FakeClock, FakeIdP
from test_console import KEY
from test_contract import free_port
from tidewater_console import logs, session
from tidewater_console.app import create_app
from tidewater_console.plugins.client import PERSON_HEADER, Caller, http_transport
from tidewater_console.settings import load
from tidewater_console.signin.providers import EntraProvider

# Every made-up secret holds one of these markers, by where it is sent, so a leak says which way it came.
IN_HEADER, IN_QUERY, IN_BODY, IN_PATH, IN_ERROR, IN_SEARCH = "Zq7Hd", "Zq7Qy", "Zq7Bd", "Zq7Pa", "Zq7Er", "Zq7Se"
MARKS = (IN_HEADER, IN_QUERY, IN_BODY, IN_PATH, IN_ERROR, IN_SEARCH)


def made_up(mark: str) -> dict[str, str]:
    """One of each kind, all made up, put together here so no line of this file reads as a real one."""
    return {
        "password": f"pw-{mark}-horse-41-staple",
        "token": f"tok{mark}" + "t" * 30 + "41",
        "api_key": f"key{mark}" + "k" * 30 + "41",
        "access_key_id": "AKIA" + mark.upper() + "MADEUP00041",
        "secret_access_key": mark + "s" * 33 + "41",
        "session_token": f"sess{mark}" + "n" * 60 + "41",
        "client_secret": f"cs{mark}" + "c" * 30 + "41",
        "code": f"0.A{mark}" + "d" * 40 + "41",
        "id_token": f"eyJ{mark}" + "h" * 20 + f".eyJ{mark}" + "p" * 40 + "." + "g" * 43,
        "session": f"v1.eyJ{mark}" + "u" * 60 + "." + "f" * 43,
        "SAMLResponse": f"PHNhbWxwOl{mark}" + "A" * 80,
    }


H_, Q_, B_, P_, E_, S_ = (made_up(m) for m in MARKS)


def headers_with_secrets() -> dict[str, str]:
    return {"Authorization": f"Bearer {H_['token']}", "X-Api-Key": H_["api_key"], "X-Amz-Security-Token": H_["session_token"],
            "Proxy-Authorization": f"Basic {H_['password']}", "X-Password": H_["password"]}


def query_with_secrets() -> str:
    """Each secret under its own name, and (IN_SEARCH) a password and a token under names that say nothing."""
    return urllib.parse.urlencode({**Q_, "q": S_["password"], "next": "/app/" + S_["token"], "room": S_["password"]})


def body_with_secrets() -> dict[str, Any]:
    """A body every route can read, with the names the routes take and a made-up secret under each."""
    return {**B_, "fields": {"room": B_["password"], **B_}, "values": dict(B_), "section": "bulbs", "form": "lamp",
            "plan": {"action": "create", "lamp": B_["token"], **B_}, "confirm": B_["password"], "choice": B_["password"],
            "own_words": B_["password"], "text": B_["password"], "tool": B_["token"], "person_id": B_["password"],
            "next": B_["password"], "rules": [{"key": B_["token"], "required": True}], "patterns": {B_["token"]: B_["password"]},
            "base": B_["password"], "cloud": {**{k: B_[k] for k in ("access_key_id", "secret_access_key", "session_token")}, "region": "eu-west-2"},
            "channel": B_["password"], "to": B_["token"], "check": B_["password"]}


class Catch(logging.Handler):
    """Every line as a log handler writes it: the message, then a stack trace when the record carries one."""

    def __init__(self) -> None:
        super().__init__(logging.NOTSET)
        self.setFormatter(logging.Formatter("%(name)s %(levelname)s %(message)s"))
        self.lines: list[str] = []

    def attach(self) -> None:
        for n in NAMES:
            lg = logging.getLogger(n)
            if self not in lg.handlers:
                lg.addHandler(self)

    def emit(self, record: logging.LogRecord) -> None:
        self.lines.append(self.format(record))


# The root, and uvicorn's loggers that do not pass their lines up to it.
NAMES = ("", "uvicorn", "uvicorn.access")
LEVELS = ("", "uvicorn", "uvicorn.access", "uvicorn.error", "uvicorn.asgi", "tidewater_console")


@pytest.fixture()
def caught():
    c = Catch()
    saved = {n: logging.getLogger(n).level for n in LEVELS}
    c.attach()
    yield c
    for n in NAMES:
        logging.getLogger(n).removeHandler(c)
    for n, level in saved.items():
        logging.getLogger(n).setLevel(level)


def debug_mode() -> None:
    """Every logger at its lowest level, as someone looking for a fault would set it."""
    for n in LEVELS:
        logging.getLogger(n).setLevel(1)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a: Any, **kw: Any) -> None:
        return None


class BrokenProxy:
    """A tool's side that answers every call like a proxy or a crashed tool quoting what it was sent: the console's
    signed person header, the request's headers and body, and secrets of its own, as JSON words or as an HTML page."""

    def __init__(self) -> None:
        self.calls = 0
        self.person_headers: list[str] = []

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float) -> tuple[int, bytes]:
        if url.endswith("/v1/manifest.json") or url.endswith("/manifest") or PERSON_HEADER not in headers:
            return http_transport(method, url, headers, body, timeout)  # the tool still plugs in
        self.calls += 1
        self.person_headers.append(headers[PERSON_HEADER])
        quoted = (f"upstream failed for {method} {url}\n" + "".join(f"{k}: {v}\n" for k, v in headers.items())
                  + f"Authorization: Bearer {E_['token']}\nCookie: {session.COOKIE}={E_['session']}\n"
                  + f"password={E_['password']}&client_secret={E_['client_secret']} id_token {E_['id_token']} "
                  + f"key {E_['access_key_id']} " + json.dumps({"secret_access_key": E_["secret_access_key"], "code": E_["code"]}))
        status = (500, 502, 401, 403, 422, 404, 409, 504, 429, 302)[self.calls % 10]
        if self.calls % 3 == 0:
            return status, f"<html><body><h1>{status} Bad Gateway</h1><pre>{quoted}</pre></body></html>".encode()
        return status, json.dumps({"message": quoted, "problems": {"room": quoted, "token": headers[PERSON_HEADER]},
                                   "error": quoted, "detail": quoted}).encode()


class Live:
    """The console in sample mode (with its stand-in tool) under uvicorn, as python -m tidewater_console runs it:
    uvicorn sets up its logging first and makes the app after, in debug mode at uvicorn's own lowest level."""

    def __init__(self, tmp: Path, caught: Catch, debug: bool = False, transport: Any = None) -> None:
        self.port = free_port()
        dist = tmp / "dist"
        (dist / "assets").mkdir(parents=True)
        (dist / "index.html").write_text("<!doctype html><title>console</title>")
        settings = load({"TIDEWATER_CONSOLE_WEB_DIR": str(dist), "TIDEWATER_CONSOLE_PORT": str(self.port)})
        made: dict[str, Any] = {}

        def factory() -> Any:
            made["app"] = create_app(settings, key=KEY, caller=Caller(transport or http_transport, timeout=3),
                                     folder=tmp / "plugins.d")
            return made["app"]

        config = uvicorn.Config(factory, factory=True, host="127.0.0.1", port=self.port, proxy_headers=True,
                                log_level="trace" if debug else "info")
        if debug:
            debug_mode()
        caught.attach()  # uvicorn's log setup (made with its Config) replaces its loggers' handlers
        self.server = uvicorn.Server(config)
        self.thread = threading.Thread(target=self.server.run, daemon=True)
        self.thread.start()
        for _ in range(300):
            if self.server.started:
                break
            time.sleep(0.02)
        assert self.server.started
        self.app = made["app"]
        self.cookie = ""
        self.errors: list[tuple[str, str, int, str]] = []
        self.statuses: list[int] = []

    def ask(self, method: str, path: str, body: Any = None, headers: dict[str, str] | None = None, form: bool = False) -> int:
        data = None
        h = {"Origin": f"http://127.0.0.1:{self.port}", **(headers or {})}
        if body is not None:
            data = urllib.parse.urlencode(body).encode() if form else json.dumps(body).encode()
            h["Content-Type"] = "application/x-www-form-urlencoded" if form else "application/json"
        cookies = [c for c in (self.cookie, f"other={H_['session']}", f"token={H_['token']}") if c]
        h["Cookie"] = "; ".join(cookies)
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data, method=method, headers=h)
        try:
            with urllib.request.build_opener(NoRedirect).open(req, timeout=10) as r:
                status, raw, got = r.status, r.read(), r.headers
        except urllib.error.HTTPError as e:
            status, raw, got = e.code, e.read(), e.headers
        for value in got.get_all("set-cookie") or []:
            first = value.split(";")[0]
            if first.startswith(session.COOKIE + "=") and len(first) > len(session.COOKIE) + 20:
                self.cookie = first
        self.statuses.append(status)
        if status >= 400:
            self.errors.append((method, path, status, str(got) + raw.decode("utf-8", "replace")))
        return status

    def sign_in(self) -> None:
        assert self.ask("GET", "/signin/start") == 303 and self.cookie

    def close(self) -> None:
        self.server.should_exit = True
        self.thread.join(5)


FILL = {"pid": "lamps", "tab": "chat", "item": "off:hall", "path": "services", "iid": "none"}
KEYS = {"keypages": "lamps", "keyforms": "lamp"}  # a page and a form the stand-in tool has
PARAM = re.compile(r"\{(\w+)(?::\w+)?\}")
LAST = ("/signin/sign-out",)  # the session ends there


def addresses(app: Any) -> list[tuple[str, str, str]]:
    """(method, the route as the app names it, an address of it) for every route the app has."""
    out = []

    def walk(routes: Any, prefix: str) -> None:
        for route in routes:
            inner = getattr(route, "original_router", None)
            if inner is not None:  # a group of routes put in under a prefix
                walk(inner.routes, prefix + (route.include_context.prefix or ""))
                continue
            assert getattr(route, "path", None) and getattr(route, "methods", None), route  # a new kind: sweep it here too
            template = prefix + route.path
            path = PARAM.sub(lambda m: KEYS.get(m.group(1) + template.rsplit("/", 2)[1], FILL.get(m.group(1), "x")), template)
            out.extend((m, template, path) for m in sorted(route.methods) if m not in ("HEAD", "OPTIONS"))

    walk(app.routes, "")
    return sorted(out, key=lambda a: a[1] in LAST)


def sweep(live: Live) -> list[tuple[str, str]]:
    """Every route, each way: as a signed-in person with secrets everywhere, the same as a form, with shaped secrets as
    parts of the address, and addresses and methods the console does not have (JSON and a browser's page)."""
    swept = []
    live.sign_in()
    for method, template, path in addresses(live.app):
        if live.ask("GET", "/api/v1/me") == 401:
            live.sign_in()
        sends = method in ("POST", "PUT", "PATCH", "DELETE")
        live.ask(method, f"{path}?{query_with_secrets()}", body_with_secrets() if sends else None, headers_with_secrets())
        if sends:
            live.ask(method, f"{path}?{query_with_secrets()}", {**B_, "state": B_["token"], "RelayState": B_["token"]},
                     headers_with_secrets(), form=True)
        if "{" in template:
            shaped = iter([P_["session"], P_["id_token"], P_["access_key_id"]] * 3)
            typed = PARAM.sub(lambda m: next(shaped) if m.group(1) != "pid" else "lamps", template)
            live.ask(method, f"{typed}?{query_with_secrets()}", body_with_secrets() if sends else None, headers_with_secrets())
        swept.append((method, template))
    for method, path, accept in (("GET", "/nowhere", "application/json"), ("GET", "/nowhere", "text/html"),
                                 ("DELETE", "/api/v1/me", "application/json"), ("GET", "/api/v1/nowhere", "text/html"),
                                 ("POST", "/app/", "text/html"), ("GET", "/app/assets/gone.js", "*/*")):
        live.ask(method, f"{path}?{query_with_secrets()}", None, {**headers_with_secrets(), "Accept": accept})
    return swept


def leaks(text: str, *live_secrets: str) -> list[str]:
    """Which made-up secrets (by their marker) and which of the run's own secrets a text holds."""
    found = [m for m in MARKS if m in text]
    return found + [f"live secret {i}" for i, s in enumerate(live_secrets) if s and s in text]


def assert_clean(live: Live, caught: Catch, capfd: Any, *more: str,
                 answers: tuple[str, ...] = (IN_HEADER, IN_QUERY, IN_SEARCH)) -> None:
    """No log line and nothing on stdout or stderr holds any of them. answers: the markers no answer of 400 or more
    may hold (a refusal may say back what a person put in a body or the address: "no such tool ...")."""
    token = (live.app.state.plugins.folder / ".lamps.token").read_text().strip()
    cookie = live.cookie.split("=", 1)[1]
    out = capfd.readouterr()
    bad = [(leaks(line, token, cookie, *more), line[:400]) for line in [*caught.lines, out.out, out.err]
           if leaks(line, token, cookie, *more)]
    kinds = {(tuple(found), line[:70]): line[:300] for found, line in bad}
    assert not bad, (len(bad), list(kinds.items())[:12])
    bad_answers = [(m, p.split("?")[0][:80], s, found) for m, p, s, text in live.errors
                   if (found := [x for x in leaks(text, token, cookie, *more) if not x.startswith("Zq7") or x in answers])]
    assert not bad_answers, bad_answers[:8]


# ------------------------------------------------------------ the console, every route

@pytest.mark.parametrize("debug", [False, True], ids=["as it runs", "debug mode"])
def test_every_route_with_secrets_everywhere_leaves_none_in_the_log_or_an_error_answer(tmp_path, caught, capfd, debug):
    live = Live(tmp_path, caught, debug=debug)
    swept = sweep(live)
    live.close()
    assert {(m, t) for m, t in swept} == {(m, t) for m, t, _ in addresses(live.app)} and len(swept) >= 25
    assert sum(s < 400 for s in live.statuses) >= 20 and live.errors  # real work and refusals, not only one of them
    assert any(line.startswith("uvicorn.access ") for line in caught.lines)
    assert_clean(live, caught, capfd)


def test_every_route_failing_on_an_error_that_quotes_the_secrets(tmp_path, caught, capfd, monkeypatch):
    live = Live(tmp_path, caught, debug=True)
    live.sign_in()
    good = live.cookie

    def broken(value: Any = None, **kw: Any) -> Any:
        raise RuntimeError(f"cookie {value} password={E_['password']} {E_['password']} token {E_['token']} "
                           f"Authorization: Bearer {E_['token']} code {E_['code']}")

    monkeypatch.setattr(live.app.state.sessions, "check", broken)
    monkeypatch.setattr(live.app.state.plugins, "plugins", broken)
    sweep_failing = [live.ask(m, f"{p}?{query_with_secrets()}", body_with_secrets() if m != "GET" else None,
                              headers_with_secrets()) for m, _, p in addresses(live.app)]
    live.close()
    live.cookie = good
    assert sweep_failing.count(500) >= 20
    assert sum(" failed (RuntimeError)" in line for line in caught.lines) >= 20
    assert_clean(live, caught, capfd, answers=MARKS)


def test_a_tool_that_answers_like_a_broken_proxy_quoting_what_it_was_sent(tmp_path, caught, capfd):
    proxy = BrokenProxy()
    live = Live(tmp_path, caught, debug=True, transport=proxy)
    sweep(live)
    live.close()
    assert proxy.calls >= 10 and len(live.errors) >= 10
    assert any("lamps" in text.lower() or "Lamps" in text for _, _, _, text in live.errors)
    # Not IN_SEARCH: a password typed as search words has no shape or name to know it by once a tool says it back.
    assert_clean(live, caught, capfd, *set(proxy.person_headers), answers=(IN_HEADER, IN_QUERY, IN_ERROR))


# ------------------------------------------------------------ the live sign-ins

def quiet_test_client() -> None:
    """The test's own stand-in for a browser writes each address it calls to the log; that is not the console."""
    for n in ("httpx", "httpcore"):
        logging.getLogger(n).setLevel(logging.WARNING)


def pages_clean(answers: list[Any], caught: Catch, capfd: Any, *secrets: str) -> None:
    out = capfd.readouterr()
    bad = [(leaks(line, *secrets), line[:300]) for line in [*caught.lines, out.out, out.err] if leaks(line, *secrets)]
    assert not bad, bad[:5]
    bad_pages = [(r.status_code, leaks(r.text + str(r.headers), *secrets)) for r in answers
                 if r.status_code >= 400 and leaks(r.text + str(r.headers), *secrets)]
    assert not bad_pages, bad_pages


def test_live_sign_in_through_entra_good_refused_and_failing(tmp_path, caught, capfd):
    debug_mode()
    quiet_test_client()
    secret_file = tmp_path / "entra.secret"
    secret_file.write_text(ENTRA_SECRET + "\n")
    os.chmod(secret_file, 0o600)
    entra = FakeEntra()
    how = {"mode": "good"}

    def fetch(url: str, form: Any) -> dict[str, Any]:
        if form is not None and how["mode"] == "fails":  # a failure whose words quote all that was sent
            raise RuntimeError(f"POST {url} failed: " + urllib.parse.urlencode(form))
        if form is not None and how["mode"] == "quotes":
            return {"error": f"invalid_client {form['client_secret']} {form['code']} {E_['id_token']}",
                    "error_description": urllib.parse.urlencode(form)}
        return entra.fetch(url, form)

    settings = load({**entra.env(str(secret_file)), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    app = create_app(settings, key=KEY, folder=None, provider=EntraProvider(settings, fetch=fetch))
    c = TestClient(app, base_url="https://console.test")
    used: list[str] = [ENTRA_SECRET]

    def answer_from_entra(**over: Any) -> dict[str, str]:
        url = c.get("/signin/start", follow_redirects=False).headers["location"]
        form = entra.sign_in(url, **over)
        code = f"0.A{IN_ERROR}{len(used)}" + "e" * 40  # a made-up code the size of a real one
        entra.codes[code] = entra.codes.pop(form["code"])
        used.extend([code, entra.codes[code]["id_token"]])
        return {"code": code, "state": form["state"], "session_state": B_["token"], "password": B_["password"]}

    def back(form: dict[str, str]) -> Any:
        return c.post("/signin/oidc/callback", data=form, follow_redirects=False,
                      headers={"Origin": "https://login.microsoftonline.com", **headers_with_secrets()})

    good = answer_from_entra()
    answers = [back(good)]
    assert answers[0].status_code == 303
    used.append(c.cookies[session.COOKIE])
    assert c.get("/api/v1/me").status_code == 200
    answers.append(back(good))                                              # the same answer again
    answers.append(back({**answer_from_entra(), "code": E_["code"]}))       # a code Entra does not know
    answers.append(back({"state": answer_from_entra()["state"]}))           # no code
    answers.append(back(answer_from_entra(token=E_["id_token"])))           # an ID token that is none
    answers.append(back({**B_, "error": E_["id_token"], "error_description": f"password={E_['password']} {E_['session']}",
                         "state": answer_from_entra()["state"]}))
    how["mode"] = "quotes"
    answers.append(back(answer_from_entra()))
    how["mode"] = "fails"
    answers.append(back(answer_from_entra()))
    assert [r.status_code for r in answers] == [303, 403, 403, 403, 403, 403, 403, 500]
    assert "tidewater_console ERROR POST /signin/oidc/callback failed (RuntimeError)" in caught.lines
    pages_clean(answers, caught, capfd, *used)


def test_live_sign_in_through_saml_good_replayed_and_unreadable(tmp_path, caught, capfd):
    debug_mode()
    quiet_test_client()
    idp = FakeIdP(FakeClock(datetime.now(timezone.utc).replace(microsecond=0)))
    app = create_app(load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), key=KEY, folder=None)
    c = TestClient(app, base_url="https://console.test")

    def start() -> str:
        return FakeIdP.request_id(c.get("/signin/start", follow_redirects=False).headers["location"])

    def back(form: dict[str, str]) -> Any:
        return c.post("/signin/saml/acs", data=form, follow_redirects=False, headers=headers_with_secrets())

    rid = start()
    response = idp.response(in_response_to=rid, groups=("console-admins",))
    answers = [back({"SAMLResponse": response, "RelayState": rid, "password": B_["password"]})]
    assert answers[0].status_code == 303
    cookie = c.cookies[session.COOKIE]
    answers.append(back({"SAMLResponse": response, "RelayState": rid}))                # the same answer again
    answers.append(back({"SAMLResponse": B_["SAMLResponse"], "RelayState": B_["token"]}))  # not a sign-in answer
    answers.append(back({**B_, "SAMLResponse": response[:-40], "RelayState": start()}))  # cut short
    answers.append(back({"RelayState": E_["session"], "code": E_["code"]}))            # none at all
    assert [r.status_code for r in answers] == [303, 403, 403, 403, 403]
    pages_clean(answers, caught, capfd, cookie, response, response[:80], response[-80:])


# ------------------------------------------------------------ what scrub, hold and the record do

@pytest.mark.parametrize("text", [
    f"password={E_['password']}", f"?q=1&client_secret={E_['client_secret']}&x=2", f"TIDEWATER_API_KEY='{E_['api_key']}'",
    f"code={E_['code']}&state=abc", f"device_code={E_['code']}", f'{{"secret_access_key": "{E_["secret_access_key"]}"}}',
    f"{{'session_token': '{E_['session_token']}', 'ok': True}}", f"(b'x-api-key', b'{E_['api_key']}')",
    f"'query_string': b'token={E_['token']}&password={E_['password']}'",
    f"Authorization: Bearer {E_['token']}", f"authorization: Basic {E_['password']}", f"Set-Cookie: sid={E_['password']}; Path=/",
    f"cookie: {session.COOKIE}={E_['session']}; theme={E_['password']}", f"{PERSON_HEADER}: {E_['session']}",
    f"sent Bearer {E_['token']} to it", f"the cookie {E_['session']} was refused", f"token {E_['id_token']} is out of date",
    f"key {E_['access_key_id']} is not known", f"cloning https://reader:{E_['password']}@example.com/tools.git",
    "token " + "ghp_" + IN_ERROR + "g" * 36, "github_pat_" + IN_ERROR + "_" + "g" * 40,
    "-----BEGIN RSA PRIVATE KEY-----\n" + IN_ERROR + "MIIEow\n-----END RSA PRIVATE KEY-----",  # secret-check: made up
    "-----BEGIN PRIVATE KEY-----\n" + IN_ERROR + "MIIEow cut off",  # secret-check: made up
    f"SAMLResponse={E_['SAMLResponse']}", f'"password": "{E_["password"]} with spaces {IN_ERROR}"',
])
def test_scrub_hides_a_secret_by_its_name_or_its_shape(text):
    out = logs.scrub(text)
    assert IN_ERROR not in out and logs.HIDDEN in out, out


@pytest.mark.parametrize("text", [
    '127.0.0.1:5 - "GET /api/v1/plugins/lamps/pages/lamps HTTP/1.1" 200', "POST /v1/plan 404", "GET /x failed (RuntimeError)",
    "update to 2026.12.3 started by the console team", "installed lamps and registered it", "listening on 127.0.0.1:21090",
    "The password must be longer.", "It needs Bearer authentication.", "its token is too short (at least 32 characters)",
    "status_code=404", "the address answered HTTP 404 (a private repository answers 404 to a console without a token)",
    "the room hall v1.2 is taken", "key owner is required", "http://127.0.0.1:8080/v1/pages/lamps", "",
])
def test_scrub_leaves_plain_lines_as_they_are(text):
    assert logs.scrub(text) == text


@pytest.mark.parametrize("word", ["token", "a", "a.", "eyJ", "code_", "cookie-"])
def test_a_long_word_from_outside_takes_no_time(word):
    """A tool's answer or a sign-in form may hold one: 8,000 letters of "token" took over a minute."""
    began = time.process_time()
    assert logs.scrub(word * 40_000) == word * 40_000
    assert logs.HIDDEN in logs.scrub(word * 1_000 + "token=" + E_["password"])
    assert time.process_time() - began < 5


def test_scrub_takes_what_is_not_text():
    assert logs.scrub(None) == "None" and logs.scrub(404) == "404"
    assert logs.scrub(ValueError(f"token={E_['token']}")) == "token=" + logs.HIDDEN


def test_a_held_secret_is_hidden_wherever_it_turns_up(monkeypatch):
    monkeypatch.setattr(logs, "_held", {})
    plain = f"plainheld{IN_ERROR}word"  # no shape and no name: only holding it hides it
    assert logs.scrub(f"it said {plain}") == f"it said {plain}"
    logs.hold(plain, f"  {plain}longer \n", "short", None, 41, b"bytes are not held")
    assert logs.scrub(f"it said {plain}, and {plain}longer!") == f"it said {logs.HIDDEN}, and {logs.HIDDEN}!"
    assert logs.scrub("short stays") == "short stays" and list(logs._held) == [plain, f"{plain}longer"]
    logs.hold(*(f"held-secret-number-{i:04}" for i in range(logs.HELD_MAX)))
    assert len(logs._held) == logs.HELD_MAX and plain not in logs._held  # the oldest go first
    logs.hold("held-secret-number-0000")
    assert list(logs._held)[-1] == "held-secret-number-0000"  # held again: the newest

def test_a_secret_read_from_its_file_is_held(tmp_path, monkeypatch):
    from tidewater_console.secret_file import read_owner_only
    monkeypatch.setattr(logs, "_held", {})
    f = tmp_path / "tool.token"
    f.write_text(f"filetoken{IN_ERROR}" + "x" * 30 + "\n")
    os.chmod(f, 0o600)
    assert logs.scrub(f"sent {read_owner_only(f)} on") == f"sent {logs.HIDDEN} on"


def test_every_record_is_scrubbed_and_a_stack_trace_loses_the_failures_words(caught):
    logs.keep_secrets_out()
    logs.keep_secrets_out()
    assert logging.getLogRecordFactory() is logs.Record
    assert sum(isinstance(f, logs.Nothing) for f in logging.getLogger("uvicorn.asgi").filters) == 1
    other = logging.getLogger("some.library")
    other.warning("calling with %s and password=%s", {"Authorization": f"Bearer {E_['token']}"}, E_["password"])
    try:
        raise RuntimeError(f"the setting was {E_['password']}")
    except RuntimeError:
        other.exception("it broke with %s", E_["session"])
    other.error("nothing was raised", exc_info=(None, None, None))
    assert not any(leaks(line) for line in caught.lines), caught.lines
    assert caught.lines[0] == "some.library WARNING calling with {'Authorization': '[hidden]'} and password=[hidden]"
    trace = caught.lines[1]
    assert trace.startswith("some.library ERROR it broke with [hidden]\nTraceback (most recent call last):\n")
    assert "test_log_secrets.py" in trace and trace.endswith("\nRuntimeError")
    assert caught.lines[2].startswith("some.library ERROR nothing was raised")  # no failure: as Python writes it
    r = logging.makeLogRecord({"msg": "by hand"})
    assert not isinstance(r, logs.Record) or r.exc_text is None
    made = logs.Record("x", logging.INFO, "", 0, "m", None, None)
    made.exc_text = f"Traceback\nKeyError: token={E_['token']}"
    assert made.exc_text == "Traceback\nKeyError: token=[hidden]"
    made.exc_text = None
    assert made.exc_text is None
    assert logs.where((ValueError, ValueError("x"), None)) == "ValueError" and logs.where((None, None, None)) == "Error"


def test_uvicorns_request_dumps_are_never_written(caught):
    logs.keep_secrets_out()
    lg = logging.getLogger("uvicorn.asgi")
    lg.setLevel(1)
    lg.log(5, "ASGI [1] Started scope=%s", {"headers": [(b"x-note", IN_ERROR.encode())], "query_string": IN_SEARCH.encode()})
    assert not caught.lines


def test_the_access_line_hides_a_secret_typed_as_part_of_the_address():
    r = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d',
                          ("127.0.0.1:5", "GET", f"/app/{E_['session']}/x?q=1", "1.1", 200), None)
    assert logs.NoQuery().filter(r) and r.args[2] == "/app/[hidden]/x"


def test_a_tools_refusal_that_quotes_the_consoles_signed_header_reads_hidden(tmp_path):
    from tidewater_console.plugins.client import PluginError
    token = tmp_path / "t.token"
    token.write_text("t" * 40)
    os.chmod(token, 0o600)
    sent: dict[str, str] = {}

    def transport(method: str, url: str, headers: dict[str, str], body: Any, timeout: float) -> tuple[int, bytes]:
        sent.update(headers)
        said = f"room refused; got {headers[PERSON_HEADER]} and password={E_['password']} " + "x" * 600
        return 422, json.dumps({"message": said, "problems": {"room": f"not {headers[PERSON_HEADER]}", "x": 1}}).encode()

    reg = {"id": "lamps", "base_url": "http://tool.test", "token_file": str(token)}
    with pytest.raises(PluginError) as e:
        Caller(transport).call(reg, "POST", "/v1/plan", {"id": "sam", "name": "Sam", "roles": ["tidewater_admin"]}, {"fields": {}})
    assert e.value.plain.startswith("room refused; got [hidden] and password=[hidden] xxx") and len(e.value.plain) == 500
    assert e.value.problems == {"room": "not [hidden]", "x": "1"} and sent[PERSON_HEADER] not in str(vars(e.value))
