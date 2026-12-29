"""Very large addresses, bodies, forms and uploads: refused in plain words on every address, quickly, with nothing sent to a
tool, and the console goes on answering. Made-up people and tools, offline."""

from __future__ import annotations

import http.client
import json
import re
import socket
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

import pytest
import uvicorn
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from test_console import KEY, sample_console
from test_same_site import FORM, changes
from test_sessions import walk
from tidewater_console import errors, limits, logs, naming_rules, server, tag_rules
from tidewater_console.app import create_app
from tidewater_console.plugins import client as tool_client
from tidewater_console.plugins import settings as tool_settings
from tidewater_console.settings import load

LONG = "x" * (limits.MAX_ADDRESS + 1)
NEAR = "x" * (limits.MAX_ADDRESS - 200)
HTML = {"Accept": "text/html,*/*;q=0.8"}


@pytest.fixture()
def console(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    return c


def reads(app, part: str = "lamps") -> list[str]:
    """Every address of the console that is read, its path parts filled in (the sample tools' own left out)."""
    return sorted({re.sub(r"\{[^}]+\}", part, r.path) for r in walk(app.routes)
                   if "GET" in (r.methods or ()) and not r.path.startswith(("/v1/pages", "/v1/forms", "/sample-tool"))})


def plain(r) -> str:
    doc = r.json()
    assert set(doc) <= {"error", "details", "fields"} and "Traceback" not in r.text
    return doc["error"]


# ------------------------------------------------------------------ addresses


def test_a_long_address_is_refused_in_words_everywhere(console):
    every = [("GET", p) for p in reads(console.app)] + changes(console.app)
    assert len(every) > 30
    for method, path in every:
        for address in (f"{path}?q={LONG}", f"{path.rstrip('/')}/{LONG}"):
            r = console.request(method, address)
            assert r.status_code == 414 and plain(r) == errors.words(414), (method, path)
            assert r.headers["x-frame-options"] == "DENY" and r.headers["x-content-type-options"] == "nosniff"
    assert console.get("/api/v1/me").status_code == 200


# These hand out a tool's file or month. "lamps" is a page of the sample tool and neither of those, so the console says that it cannot
# read it (502), whatever the length of the address.
NO_FILE = tuple(f"/api/v1/plugins/lamps/{kind}/lamps" for kind in ("list-file", "month-file", "month-report"))


def test_the_longest_address_taken_never_breaks_a_page(console):
    paths = reads(console.app)
    assert set(NO_FILE) <= set(paths)
    for path in paths:
        r = console.get(f"{path}?q={NEAR}", follow_redirects=False)
        if path in NO_FILE:
            short = console.get(path)
            assert (r.status_code, r.json()["error"]) == (short.status_code, short.json()["error"]) and "cannot read" in r.json()["error"], path
        else:
            assert r.status_code < 500, path
    # A list that does have a file.
    assert console.get("/api/v1/plugins/lamps/list-file/csv/lamps").status_code == 200
    assert console.get(f"/api/v1/plugins/lamps/list-file/csv/lamps?q={NEAR}").status_code == 422
    for path in reads(console.app, NEAR[:3500]):
        assert console.get(path, follow_redirects=False).status_code < 500, path[:60]


def test_the_cap_is_on_path_and_search_together_as_sent(console):
    room = limits.MAX_ADDRESS - len("/healthz") - len("q=")
    assert console.get("/healthz?q=" + "x" * room).status_code == 200
    assert console.get("/healthz?q=" + "x" * (room + 1)).status_code == 414


def test_a_person_who_opens_a_long_address_gets_a_page(console):
    r = console.get("/app/?q=" + LONG, headers=HTML)
    assert r.status_code == 414 and r.headers["content-type"].startswith("text/html")
    assert "That address is too long" in r.text and 'href="/app/"' in r.text and LONG not in r.text


@pytest.mark.parametrize("name", ["a" * 300, "a/" * 2000, "%00", "a%00b", "%ff" * 300])
def test_a_page_name_no_file_can_have_is_the_app_not_a_failure(console, name):
    r = console.get("/app/" + name)
    assert r.status_code == 200 and r.text == console.get("/app/").text
    assert console.get("/app/assets/" + name).status_code == 404


def test_the_log_never_holds_a_whole_long_path():
    line = logs.bare("/app/" + "x" * 60_000 + "?q=1")
    assert len(line) == logs.PATH_MAX + 1 and line.endswith("…")


# ------------------------------------------------------------------ bodies under 1 MB that are awkward


def base(console, path: str) -> str:
    return console.get(path).json()["base"]


def test_thousands_of_tag_values_are_counted_not_compared(console):
    path = "/api/v1/settings/tags"
    doc = {"base": base(console, path), "rules": [{"key": "Owner", "values": [f"v{n}" for n in range(60_000)]}]}
    t = time.monotonic()
    r = console.put(path, json=doc)
    assert time.monotonic() - t < 2  # was 7 seconds, with every other page waiting
    assert r.status_code == 422 and plain(r).endswith(f"At most {tag_rules.MAX_VALUES} allowed values.")


def test_the_same_value_many_times_is_still_one(console):
    path = "/api/v1/settings/tags"
    doc = {"base": base(console, path), "rules": [{"key": "Owner", "values": ["b", " a ", "b", ""] * 500}, {"key": "Project"},
                                                       {"key": "Environment", "values": ["dev"]}]}
    assert console.put(path, json=doc).json()["rules"][0]["values"] == ["b", "a"]


def test_a_refusal_never_sends_back_what_was_sent(console):
    path = "/api/v1/settings/naming"
    for patterns in ({f"k{n}": "x" for n in range(40_000)}, {"k" * 900_000: "x"}):
        r = console.put(path, json={"base": base(console, path), "patterns": patterns})
        assert r.status_code == 422 and len(r.content) < 2_000 and plain(r)
    assert naming_rules.MAX_SENT >= len(naming_rules.SERVICES)
    path = "/api/v1/plugins/lamps/settings"
    section = console.get(path).json()["sections"][0]["key"]
    for values in ({f"k{n}": "x" for n in range(40_000)}, {"k" * 900_000: "x"}):
        r = console.put(path, json={"section": section, "values": values})
        assert r.status_code == 422 and len(r.json()["fields"]) <= tool_settings.PROBLEMS_MAX and len(r.content) < 5_000


AWKWARD = {
    "a long list": b"[" + b",".join([b"1"] * 490_000) + b"]",
    "many keys": b"{" + b",".join(b'"k%d":1' % n for n in range(80_000)) + b"}",
    "one long text": b'{"message":"' + b"{" * 990_000 + b'"}',
    "a long number": b'{"a":' + b"9" * 900_000 + b"}",
    "long answers to everything": json.dumps({k: "a-{" * 28_000 for k in (
        "person_id", "tool", "message", "choice", "own_words", "channel", "section", "base", "rules", "patterns")}).encode(),
}


@pytest.mark.parametrize("name", AWKWARD)
def test_an_awkward_body_under_1_mb_is_answered_quickly_everywhere(console, name):
    for method, path in changes(console.app):
        t = time.monotonic()
        r = console.request(method, path, content=AWKWARD[name], headers={"Content-Type": "application/json"})
        assert r.status_code < 500 and time.monotonic() - t < 3 and len(r.content) < 5_000, (method, path, r.status_code)
        console.get("/signin/start")  # one of them signs out


def test_a_tool_gets_no_more_bytes_than_the_browser_sent():
    seen = {}

    def transport(method, url, headers, body, timeout):
        seen["body"] = body
        return 413, b""
    caller = tool_client.Caller(transport)
    sent = {"note": "é🪔" * 1000, "n": [1, 2]}
    with pytest.raises(tool_client.PluginError) as e:
        caller.call({"id": "lamps", "base_url": "http://tool.test"}, "POST", "/v1/plan", None, sent)
    assert json.loads(seen["body"]) == sent
    assert len(seen["body"]) == len(json.dumps(sent, ensure_ascii=False, separators=(",", ":")).encode())
    # The tool's own cap reads as that, not as "something went wrong on its side".
    assert (e.value.status, e.value.plain, e.value.details) == (413, tool_client.TOO_MUCH, "HTTP 413")


# ------------------------------------------------------------------ forms and uploads


def test_a_large_form_or_upload_lands_on_a_plain_page(console):
    upload = b'--x\r\nContent-Disposition: form-data; name="f"; filename="a.bin"\r\n\r\n' + b"1" * 3_000_000 + b"\r\n--x--\r\n"
    for path in ("/signin/saml/acs", "/signin/oidc/callback", "/signin/sign-out", "/api/v1/plugins/lamps/plan"):
        r = console.post(path, content=upload, headers={**HTML, "Content-Type": "multipart/form-data; boundary=x"})
        assert r.status_code == 413 and "Nothing was changed" in r.text and "at most 1 MB" in r.text
    assert console.get("/api/v1/me").status_code == 200


@pytest.mark.parametrize("kind,body", [
    (FORM, b"a&" * 490_000), (FORM, b"&".join(b"f%d=1" % n for n in range(90_000))),
    ("multipart/form-data; boundary=x", b"".join(b'--x\r\nContent-Disposition: form-data; name="a%d"\r\n\r\n1\r\n' % n
                                                 for n in range(15_000)) + b"--x--\r\n"),
    ("multipart/form-data; boundary=x", b"nonsense" * 1000), ("multipart/form-data", b"x"),
    (FORM, b"SAMLResponse=" + b"A" * 900_000)])
def test_an_odd_sign_in_answer_is_a_refused_sign_in_not_a_failure(tmp_path, kind, body):
    idp = FakeIdP(FakeClock(datetime.now(timezone.utc).replace(microsecond=0)))
    app = create_app(load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), key=KEY, folder=None)
    c = TestClient(app, base_url="https://console.test")
    t = time.monotonic()
    r = c.post("/signin/saml/acs", content=body, headers={"Content-Type": kind})
    assert time.monotonic() - t < 3
    assert r.status_code in (400, 403) and "Sign-in refused" in r.text and "Try again" in r.text and len(r.content) < 2_000
    assert "set-cookie" not in r.headers


# ------------------------------------------------------------------ over a real connection, as the console runs


@pytest.fixture()
def live(tmp_path):
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    (tmp_path / "index.html").write_text("<p>the app</p>")
    app = create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_SAMPLE_TOOL": "off"}), key=KEY, folder=None)
    srv = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", http=server.PlainH11))
    thread = threading.Thread(target=srv.run, daemon=True)
    thread.start()
    for _ in range(300):
        if srv.started:
            break
        time.sleep(0.02)
    assert srv.started
    yield port
    srv.should_exit = True
    thread.join(5)


def healthy(port: int) -> bool:
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    c.request("GET", "/healthz")
    return c.getresponse().status == 200


@pytest.mark.parametrize("connection", ["keep-alive", "close"])  # close: what some proxies send
def test_a_body_of_megabytes_is_read_to_its_end_so_the_reason_arrives(live, connection):
    for size in (1_500_000, 8_000_000, 20_000_000):
        c = http.client.HTTPConnection("127.0.0.1", live, timeout=20)
        # Sends it all before it reads, as a browser does: an early answer broke the connection here.
        c.request("POST", "/signin/sign-out", body=b"x" * size, headers={"Content-Type": "application/json",
                                                                              "Connection": connection})
        r = c.getresponse()
        assert r.status == 413 and json.loads(r.read())["error"] == errors.words(413)
    assert healthy(live)


def test_an_endless_body_is_given_up_on(live):
    s = socket.create_connection(("127.0.0.1", live), timeout=20)
    s.sendall(b"POST /signin/sign-out HTTP/1.1\r\nHost: x\r\nTransfer-Encoding: chunked\r\n\r\n")
    chunk = b"%x\r\n" % 1_000_000 + b"x" * 1_000_000 + b"\r\n"
    sent = 0
    try:
        while sent < 500:
            s.sendall(chunk)
            sent += 1
    except OSError:
        pass
    s.close()
    assert sent < 100 and healthy(live)


def test_a_large_body_that_stalls_holds_nobody_up(live, monkeypatch):
    monkeypatch.setattr(limits, "DRAIN_SECONDS", 0.5)
    s = socket.create_connection(("127.0.0.1", live), timeout=10)
    s.sendall(b"POST /signin/sign-out HTTP/1.1\r\nHost: x\r\nContent-Length: 5000000\r\n\r\nabc")
    assert healthy(live)
    assert s.recv(200).startswith(b"HTTP/1.1 413")
    s.close()


def test_one_that_asks_first_is_answered_at_once(live):
    s = socket.create_connection(("127.0.0.1", live), timeout=5)
    s.sendall(b"POST /signin/sign-out HTTP/1.1\r\nHost: x\r\nContent-Length: 5000000\r\nExpect: 100-continue\r\n\r\n")
    assert s.recv(200).startswith(b"HTTP/1.1 413")  # not "100 Continue"
    s.close()


@pytest.mark.parametrize("head", [b"GET /app/?q=" + b"x" * 200_000 + b" HTTP/1.1\r\nHost: x\r\n\r\n",
                                  b"GET /app/ HTTP/1.1\r\nHost: x\r\nX-Long: " + b"x" * 200_000 + b"\r\n\r\n",
                                  b"nonsense\r\n\r\n"])
def test_what_the_web_server_refuses_itself_is_in_plain_words_too(live, head):
    s = socket.create_connection(("127.0.0.1", live), timeout=5)
    got = b""
    try:
        s.sendall(head)
        while part := s.recv(65_536):
            got += part
    except OSError:
        pass
    assert got.startswith(b"HTTP/1.1 400") and got.endswith(server.WORDS.encode())
    assert healthy(live)


def test_the_page_and_the_server_have_the_same_caps():
    text = (Path(__file__).resolve().parents[1] / "web" / "src" / "lib" / "limits.ts").read_text()
    assert f"MAX_SEND = {limits.MAX_REQUEST:_}" in text and f"MAX_ADDRESS = {limits.MAX_ADDRESS:_}" in text
    assert errors.words(414) in text and f"{limits.MAX_ADDRESS:,} characters" in errors.words(414)
