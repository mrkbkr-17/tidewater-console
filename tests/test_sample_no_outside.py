"""A sample console never leaves the machine (the sample copy plan, lock 2: "no code path leaves the machine").

The whole server side is walked as a signed-in made-up person: every address that takes no name, every page of every
plugged-in tool, the tools list, the update check and its settings, a plan and an
apply, Disconnect from AWS, the setup steps. Every outgoing connection is recorded, not only refused: a name looked
up, a socket connected, an address opened with urllib, and each address the console asks a tool at. One that is not
this machine fails the test and is named. Offline, made-up data. The pages in a browser are a later job's walk.
"""

from __future__ import annotations

import ipaddress
import socket
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from fastapi.testclient import TestClient

from tidewater_console.app import create_app
from tidewater_console.plugins.client import Caller
from tidewater_console.settings import load

KEY = b"k" * 40
HERE = "http://127.0.0.1:21090"


def this_machine(host: str) -> bool:
    """A loopback address or its name: nothing else counts as this machine."""
    host = host.strip("[]")
    if host == "localhost":
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


@pytest.fixture
def asked(monkeypatch):
    """Every outgoing call, as (how, host). The call is then refused, so a test never waits on a network."""
    seen: list[tuple[str, str]] = []

    def host_of(address) -> str:
        return str(address[0]) if isinstance(address, tuple) else str(address)

    def connect(self, address, *a, **k):
        seen.append(("socket", host_of(address)))
        raise OSError("no network in this test")

    def create_connection(address, *a, **k):
        seen.append(("socket", host_of(address)))
        raise OSError("no network in this test")

    def getaddrinfo(host, *a, **k):
        seen.append(("name", str(host)))
        raise socket.gaierror("no network in this test")

    def opener_open(self, req, *a, **k):
        url = req if isinstance(req, str) else req.full_url
        seen.append(("urllib", urlsplit(url).hostname or url))
        raise OSError("no network in this test")

    monkeypatch.setattr(socket.socket, "connect", connect)
    monkeypatch.setattr(socket.socket, "connect_ex", connect)
    monkeypatch.setattr(socket, "create_connection", create_connection)
    monkeypatch.setattr(socket, "getaddrinfo", getaddrinfo)
    monkeypatch.setattr(urllib.request.OpenerDirector, "open", opener_open)
    return seen


def console(tmp_path: Path, asked: list, **env: str) -> TestClient:
    """A sample console whose calls to its tools are answered in process, each address recorded first."""
    holder: dict[str, TestClient] = {}

    def transport(method, url, headers, body, timeout):
        parts = urlsplit(url)
        asked.append(("tool", parts.hostname or url))
        target = parts.path + (f"?{parts.query}" if parts.query else "")
        r = holder["c"].request(method, target, headers=headers, content=body)
        return r.status_code, r.content

    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>console</title>")
    settings = load({"TIDEWATER_CONSOLE_WEB_DIR": str(dist), **env})
    assert settings.sample
    app = create_app(settings, key=KEY, caller=Caller(transport, timeout=1), folder=tmp_path / "plugins.d")
    holder["c"] = TestClient(app, base_url=HERE)
    return holder["c"]


def plain_gets(c: TestClient) -> list[str]:
    """Every address of the console that is read and takes no name, from the console's own list of them."""
    paths = c.app.openapi()["paths"]
    return sorted(p for p, how in paths.items() if "get" in how and "{" not in p)


def outside(asked: list) -> list[tuple[str, str]]:
    return [(how, host) for how, host in asked if not this_machine(host)]


def walk(c: TestClient) -> int:
    """Reads and presses everything a made-up person can; the number of requests made."""
    n = 0
    log: list[tuple[int, str, str]] = []

    def get(path: str, **kw):
        nonlocal n
        n += 1
        r = c.get(path, follow_redirects=False, **kw)
        log.append((r.status_code, "GET", path))
        assert r.status_code < 500, f"{path}: {r.status_code}"
        return r

    def send(method: str, path: str, body=None, also: tuple[int, ...] = ()):
        nonlocal n
        n += 1
        r = c.request(method, path, json=body, follow_redirects=False)
        log.append((r.status_code, method, path))
        assert r.status_code < 500 or r.status_code in also, f"{method} {path}: {r.status_code}"
        return r

    get("/signin/start")
    for path in plain_gets(c):
        if path != "/signin/start":
            get(path)
    def pages() -> list[dict]:
        """Every page, form and agent page of every plugged-in tool, and its settings: each must be there (200)."""
        plugged = get("/api/v1/plugins").json()["plugins"]
        for p in plugged:
            sources = [tab["source"] for tab in p.get("tabs", [])] + [a["page"] for a in p.get("agents", [])]
            for source in sources:
                r = get(f"/api/v1/plugins/{p['id']}/pages/{source.removeprefix('/v1/pages/')}")
                assert r.status_code == 200, f"{p['id']} {source}: {r.status_code}"
            for t in p.get("request_types", []):
                assert get(f"/api/v1/plugins/{p['id']}/forms/{t['form'].removeprefix('/v1/forms/')}").status_code == 200
            if p.get("settings"):   # described by the tool, or a page of its own in one of the shapes
                own = ("settings-page", "settings-rows/page") if p.get("settings_page") else ()
                assert 200 in [get(f"/api/v1/plugins/{p['id']}/{at}").status_code for at in ("settings", *own)], p["id"]
                assert not own or 200 in [get(f"/api/v1/plugins/{p['id']}/{at}").status_code for at in own], p["id"]
        return plugged

    plugged = pages()
    # Needs you: every waiting item answered (before the plan below, which clears the made-up one).
    for item in get("/api/v1/plugins/needs").json().get("items", []):
        r = send("POST", f"/api/v1/plugins/{item['plugin']}/needs/{item['id']}/answer", {"choice": item["choices"][-1]["key"]})
        assert r.status_code == 200, f"needs {item['id']}: {r.status_code}"
    # Updates: the check itself, both channels, the check switched off and on again.
    send("POST", "/api/v1/updates/check")
    for prefs in ({"channel": "edge"}, {"channel": "stable"}, {"check": "off"}, {"check": "daily"}):
        send("PUT", "/api/v1/settings/updates", prefs)
        send("POST", "/api/v1/updates/check")
    # A plan and an apply through a plugged-in tool.
    for p in plugged:
        plan = send("POST", f"/api/v1/plugins/{p['id']}/plan", {"action": "switch", "lamp": "hall", "on": True})
        if plan.status_code == 200:
            send("POST", f"/api/v1/plugins/{p['id']}/apply", {"plan": plan.json()["plan"]})
    # Settings: tags and naming saved as they are, Disconnect from AWS (a stand-in), the setup helper.
    for area in ("tags", "naming"):
        doc = get(f"/api/v1/settings/{area}").json()
        send("PUT", f"/api/v1/settings/{area}", doc)
    send("POST", "/api/v1/settings/aws/tools/buckets/disconnect", {})
    send("POST", "/api/v1/setup/help", {})
    get("/api/v1/me")
    get("/api/v1/plugins")
    send("POST", "/signin/sign-out")
    get("/signin/signed-out")
    return n


def test_the_recorder_itself_sees_a_call_out(asked):
    """The test of the test: each way out is recorded and named as outside; this machine is not."""
    with pytest.raises(OSError):
        socket.create_connection(("sts.amazonaws.com", 443), timeout=1)
    with pytest.raises(OSError):
        socket.socket().connect(("169.254.169.254", 80))
    with pytest.raises(OSError):
        socket.getaddrinfo("s3.eu-west-2.amazonaws.com", 443)
    with pytest.raises(OSError):
        urllib.request.urlopen("https://releases.example/sets.json", timeout=1)
    with pytest.raises(OSError):
        socket.create_connection(("127.0.0.1", 9), timeout=1)
    asked.append(("tool", "localhost"))
    assert outside(asked) == [("socket", "sts.amazonaws.com"), ("socket", "169.254.169.254"),
                              ("name", "s3.eu-west-2.amazonaws.com"), ("urllib", "releases.example")]
    assert [this_machine(h) for h in ("127.0.0.1", "::1", "[::1]", "localhost", "203.0.113.9", "198.51.100.7",
                                      "169.254.169.254", "localhost.example", "")] == [True] * 4 + [False] * 5


def test_a_sample_console_walked_end_to_end_reaches_nothing_but_this_machine(tmp_path, asked):
    c = console(tmp_path, asked)
    n = walk(c)
    assert n > 90, "the walk shrank: it must read every plain address and press every button"
    assert outside(asked) == []
    # The walk did go through the tools (so "nothing outside" is not "nothing at all"), all of them on this machine.
    tools = [host for how, host in asked if how == "tool"]
    assert len(tools) > 25 and set(tools) == {"127.0.0.1"}
    # Nothing but those in-process tool calls was tried at all: no socket, no name looked up, no urllib.
    assert [(how, host) for how, host in asked if how != "tool"] == []


def test_with_the_stand_in_tools_off_as_the_sample_copy_runs_it_nothing_is_asked_at_all(tmp_path, asked):
    c = console(tmp_path, asked, TIDEWATER_CONSOLE_SAMPLE_TOOL="off")
    c.get("/signin/start")
    assert c.get("/api/v1/plugins").json()["plugins"] == []
    n = walk(c)
    assert n > 40
    assert asked == []


def test_addresses_set_for_the_tools_list_and_the_updates_are_not_asked_in_a_sample(tmp_path, asked):
    """A sample console given real-looking addresses still asks none of them."""
    c = console(tmp_path, asked, TIDEWATER_CONSOLE_CATALOG_URL="https://lists.example/tools.json",
                TIDEWATER_CONSOLE_UPDATE_URL="https://releases.example/sets.json")
    walk(c)
    assert outside(asked) == []
    assert [x for x in asked if x[0] != "tool"] == []
