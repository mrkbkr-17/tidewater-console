"""Coverage of the plug-in side of the console: signed calls and their failures, the registry's refusals in plain
words, the console's routes when a person, a plug-in or a body is missing or wrong, tool settings checks, and the
tool list (catalog). Offline: made-up tools answer through a scripted transport; the only sockets are on loopback."""

from __future__ import annotations

import copy
import http.server
import json
import os
import stat
import threading
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import catalog, sample
from tidewater_console.plugins import api, client, hooks, registry
from tidewater_console.plugins.api import NOT_PLUGGED_IN, build_router, chat_body, chat_timeout, work_timeout
from tidewater_console.plugins.client import Caller, PluginError, read_token
from tidewater_console.plugins.registry import Registry, check_manifest, check_registration, plugins_dir
from tidewater_console.plugins.settings import check_change, check_schema, check_value, read_back

TOKEN = "made-up-token-" + "z" * 40
BASE = "http://lamps.test"
PEOPLE = {"pat": {"id": "pat", "name": "Pat Reader", "roles": ["reader"]},
          "sam": {"id": "sam", "name": "Sam Rivera", "roles": ["tidewater_admin"]}}


def lamps_manifest() -> dict[str, Any]:
    return copy.deepcopy(sample.Lamps().manifest(BASE))


# ------------------------------------------------------------ a scripted tool

class Scripted:
    """A transport whose answers are set per path: (status, JSON or raw bytes), or an exception to raise."""

    def __init__(self) -> None:
        self.answers: dict[tuple[str, str], Any] = {("GET", "/v1/plugin.json"): (200, lamps_manifest())}
        self.calls: list[dict[str, Any]] = []

    def __call__(self, method, url, headers, body, timeout):
        parts = urlsplit(url)
        self.calls.append({"method": method, "path": parts.path, "query": parts.query, "headers": headers,
                           "body": json.loads(body) if body else None, "timeout": timeout})
        got = self.answers.get((method, parts.path), (404, {"message": "not here"}))
        if isinstance(got, BaseException):
            raise got
        status, doc = got
        return status, doc if isinstance(doc, bytes) else json.dumps(doc).encode()


@pytest.fixture()
def tool(tmp_path):
    tok = tmp_path / "lamps.token"
    tok.write_text(TOKEN)
    os.chmod(tok, 0o600)
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    (folder / "lamps.json").write_text(json.dumps({"id": "lamps", "base_url": BASE, "token_file": str(tok)}))
    t = Scripted()
    caller = Caller(t, timeout=1)
    reg = Registry(folder, caller.fetch_manifest)
    app = FastAPI()
    app.include_router(build_router(reg, caller, lambda r: PEOPLE.get(r.headers.get("x-test-person", ""))))
    hooks.register_before_apply(None)
    yield {"t": t, "client": TestClient(app), "registry": reg, "folder": folder, "tok": tok}
    hooks.register_before_apply(None)


def ask(w, method, path, who="sam", **kw):
    headers = {"x-test-person": who} if who else {}
    return w["client"].request(method, path, headers=headers, **kw)


# ------------------------------------------------------------ client: the token file and signed calls

def test_a_missing_token_file_cannot_be_read(tmp_path):
    with pytest.raises(PluginError) as e:
        read_token(str(tmp_path / "nothing.token"))
    assert e.value.status == 502 and e.value.plain == "its token file is not there"


def test_a_token_folder_cannot_be_read_as_a_file(tmp_path):
    d = tmp_path / "tokdir"
    d.mkdir()
    os.chmod(d, 0o700)
    with pytest.raises(PluginError) as e:
        read_token(str(d))
    assert e.value.plain == "its token file is not a file"


def test_a_short_token_is_refused(tmp_path):
    p = tmp_path / "short.token"
    p.write_text("too-short\n")
    os.chmod(p, 0o600)
    with pytest.raises(PluginError) as e:
        read_token(str(p))
    assert "too short (at least 32 characters)" in e.value.plain
    assert stat.S_IMODE(p.stat().st_mode) == 0o600


def test_only_v1_addresses_are_called():
    t = Scripted()
    c = Caller(t, timeout=1)
    reg = {"id": "lamps", "base_url": BASE, "manifest": "/v1/plugin.json", "token_file": None}
    for bad in ("/admin", "/v1/../admin", "v1/pages/x"):
        with pytest.raises(PluginError) as e:
            c.call(reg, "GET", bad, None)
        assert e.value.status == 400 and e.value.plain == "not a plug-in address"
    assert t.calls == []


def test_without_a_token_file_no_person_header_is_sent():
    t = Scripted()
    t.answers[("GET", "/v1/status")] = (200, {"ok": True})
    reg = {"id": "lamps", "base_url": BASE, "manifest": "/v1/plugin.json", "token_file": None}
    assert Caller(t, timeout=1).call(reg, "GET", "/v1/status", PEOPLE["sam"]) == {"ok": True}
    assert client.PERSON_HEADER not in t.calls[0]["headers"]


def test_the_default_wait_is_a_setting(monkeypatch):
    monkeypatch.setenv("TIDEWATER_CONSOLE_PLUGIN_TIMEOUT", "7.5")
    assert Caller(lambda *a: (200, b"{}")).timeout == 7.5
    monkeypatch.setenv("TIDEWATER_CONSOLE_PLUGIN_TIMEOUT", "")
    assert Caller(lambda *a: (200, b"{}")).timeout == 5.0


REG = {"id": "lamps", "base_url": BASE, "manifest": "/v1/plugin.json", "token_file": None}


def test_a_transport_that_breaks_becomes_did_not_answer():
    def broken(*a):
        raise RuntimeError("socket gone")
    with pytest.raises(PluginError) as e:
        Caller(broken, timeout=1).call(REG, "GET", "/v1/status", None)
    assert e.value.status == 502 and e.value.plain == "it did not answer"


@pytest.mark.parametrize("raw,plain", [
    (b"x" * (client.MAX_ANSWER + 1), "it answered with too much"),
    (b"<html>not json</html>", "it did not answer with JSON"),
    (b"\xff\xfe", "it did not answer with JSON"),
])
def test_answers_that_are_too_big_or_not_json_are_refused(raw, plain):
    with pytest.raises(PluginError) as e:
        Caller(lambda *a: (200, raw), timeout=1).call(REG, "GET", "/v1/status", None)
    assert e.value.status == 502 and e.value.plain == plain


def test_an_empty_answer_is_null():
    assert Caller(lambda *a: (200, b""), timeout=1).call(REG, "GET", "/v1/status", None) is None


def test_the_tools_refusals_keep_their_status_and_its_failures_become_502():
    def answer(status, doc):
        return Caller(lambda *a: (status, json.dumps(doc).encode()), timeout=1)
    with pytest.raises(PluginError) as e:
        answer(422, {"message": "Fix the name.", "problems": {"name": 5}}).call(REG, "POST", "/v1/plan", None, {})
    assert (e.value.status, e.value.plain, e.value.problems) == (422, "Fix the name.", {"name": "5"})
    with pytest.raises(PluginError) as e:
        answer(500, {"message": ""}).call(REG, "GET", "/v1/status", None)
    assert (e.value.status, e.value.plain, e.value.problems, e.value.details) == (
        502, "something went wrong on its side; try again in a minute", {}, "HTTP 500")
    with pytest.raises(PluginError) as e:
        answer(403, ["not", "an", "object"]).call(REG, "GET", "/v1/status", None)
    assert (e.value.status, e.value.plain, e.value.details) == (403, "it does not allow this", "HTTP 403")


def test_a_failure_on_the_tools_side_never_shows_its_raw_words():
    """Found by the browser tests: a traceback or a proxy's error went straight onto the page."""
    trace = "Traceback (most recent call last): KeyError: 'valve'"
    caller = Caller(lambda *a: (500, json.dumps({"message": trace + " " + "x" * 900}).encode()), timeout=1)
    with pytest.raises(PluginError) as e:
        caller.call(REG, "POST", "/v1/plan", None, {})
    assert e.value.plain == "something went wrong on its side; try again in a minute"
    assert e.value.details.startswith("HTTP 500: " + trace) and len(e.value.details) <= len("HTTP 500: ") + 500
    for status, plain in ((404, "it has no such page"), (429, "it is busy; try again in a minute"),
                          (409, "something changed meanwhile; look again and redo it")):
        with pytest.raises(PluginError) as e:
            Caller(lambda *a, s=status: (s, b"{}"), timeout=1).call(REG, "GET", "/v1/status", None)
        assert (e.value.status, e.value.plain, e.value.details) == (status, plain, f"HTTP {status}")


class _Loopback(http.server.BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        if self.path == "/v1/ok":
            code, body, extra = 200, b'{"ok": true}', {}
        elif self.path == "/v1/away":
            code, body, extra = 302, b'{"moved": true}', {"Location": "http://127.0.0.1:1/v1/ok"}
        else:
            code, body, extra = 404, b'{"message": "No such page."}', {}
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        for k, v in extra.items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):  # quiet
        pass


@pytest.fixture()
def loopback():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Loopback)
    th = threading.Thread(target=server.serve_forever, daemon=True)
    th.start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()
    server.server_close()


def test_the_http_transport_on_loopback(loopback):
    h = {"Accept": "application/json"}
    assert client.http_transport("GET", loopback + "/v1/ok", h, None, 2) == (200, b'{"ok": true}')
    assert client.http_transport("GET", loopback + "/v1/nope", h, None, 2) == (404, b'{"message": "No such page."}')
    status, raw = client.http_transport("GET", loopback + "/v1/away", h, None, 2)
    assert status == 302 and json.loads(raw) == {"moved": True}   # answered itself, not followed
    with pytest.raises(PluginError) as e:
        Caller(timeout=2).call({**REG, "base_url": loopback}, "GET", "/v1/nope", None)
    assert (e.value.status, e.value.plain) == (404, "No such page.")


def test_the_http_transport_when_nothing_listens():
    import socket
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    with pytest.raises(PluginError) as e:
        client.http_transport("GET", f"http://127.0.0.1:{port}/v1/ok", {}, None, 1)
    assert e.value.plain == "it did not answer"


# ------------------------------------------------------------ registry: settings and refusals

def test_the_plugins_folder_setting():
    assert plugins_dir({}) == Path(registry.DEFAULT_DIR).expanduser()
    assert plugins_dir({"TIDEWATER_CONSOLE_PLUGINS_DIR": "  "}) is None
    assert plugins_dir({"TIDEWATER_CONSOLE_PLUGINS_DIR": "/srv/x/plugins.d "}) == Path("/srv/x/plugins.d")


def test_plugins_folder_reads_the_environment_by_default(monkeypatch):
    monkeypatch.setenv("TIDEWATER_CONSOLE_PLUGINS_DIR", "")
    assert plugins_dir() is None


@pytest.mark.parametrize("doc,problem", [
    ([1, 2], "the file must hold a JSON object"),
    ({"id": "lamps", "base_url": BASE, "manifest": "/admin"}, "manifest must be a /v1/ address"),
    ({"id": "lamps", "base_url": BASE, "manifest": "/v1/../x"}, "manifest must be a /v1/ address"),
    ({"id": "lamps", "base_url": BASE, "token_file": "  "}, "token_file must name a file"),
    ({"id": "lamps", "base_url": BASE, "token_file": 7}, "token_file must name a file"),
    ({"id": "lamps", "base_url": "http://u:p@127.0.0.1:1"}, "base_url must be a plain http or https address"),
    ({"id": "lamps", "base_url": 5}, "base_url must be a plain http or https address"),
    ({"id": "lamps", "base_url": "http://lamps.test"}, "token_file is needed for a plug-in on another machine"),
])
def test_registration_refusals_in_plain_words(doc, problem):
    reg, problems = check_registration(doc, "lamps")
    assert reg is None and any(p.startswith(problem) for p in problems), problems


def test_a_local_registration_needs_no_token_and_loses_its_trailing_slash():
    reg, problems = check_registration({"id": "lamps", "base_url": "http://127.0.0.1:21101/"}, "lamps")
    assert problems == [] and reg == {"id": "lamps", "base_url": "http://127.0.0.1:21101",
                                      "manifest": "/v1/plugin.json", "token_file": None}


def refused(m: Any) -> list[str]:
    got, problems = check_manifest(m, "lamps")
    assert got is None
    return problems


def test_a_manifest_must_be_an_object():
    assert refused(["lamps"]) == ["the manifest is not a JSON object"]


def test_name_version_and_section_are_checked():
    m = lamps_manifest()
    m["name"], m["version"], m["section"] = 42, "", {"label": "x" * 41}
    problems = refused(m)
    assert "name must be plain words, at most 40 characters" in problems
    assert 'version is missing (text, like "1.2.0")' in problems
    assert "section label: plain words, at most 40 characters" in problems
    m = lamps_manifest()
    m["section"] = "Lamps"
    assert refused(m) == ['section must be an object, for example {"label": "S3"}']


def test_a_name_with_control_characters_is_not_plain_words():
    m = lamps_manifest()
    m["name"] = "Lamps\x07"
    assert "name must be plain words, at most 40 characters" in refused(m)


def test_lists_must_be_lists():
    m = lamps_manifest()
    m["tabs"], m["agents"] = {"lamps": {}}, "lamp-check"
    problems = refused(m)
    assert "tabs must be a list" in problems and "agents must be a list" in problems


def test_tab_refusals_in_plain_words():
    m = lamps_manifest()
    good = m["tabs"][0]
    m["tabs"] = [
        "not a tab",
        {**good, "key": "Bad Key"},
        {**good, "label": ""},
        {**good, "key": "who-bad", "who": ["Readers!"]},          # ignored, whatever it says
    ]
    problems = refused(m)
    assert "tab None: key must be lower case letters, digits, - or _" in problems
    assert "tab 'Bad Key': key must be lower case letters, digits, - or _" in problems
    assert "tab 'lamps': label is missing (plain words, at most 40 characters)" in problems
    assert not any("who" in p for p in problems)


def test_at_most_twenty_tabs():
    m = lamps_manifest()
    m["tabs"] = [{**m["tabs"][0], "key": f"t{i}"} for i in range(registry.MAX_TABS + 1)]
    for t in m["tabs"]:
        t.pop("find", None)
    assert refused(m)[0] == f"at most {registry.MAX_TABS} tabs"


def test_request_types_agents_and_now_lines_need_keys_and_labels():
    m = lamps_manifest()
    m["request_types"] = [{"key": "lamp", "label": "New lamp", "form": "/v1/pages/lamp"}, 3]
    m["agents"] = [{"key": "lamp-check"}, "x"]
    m["now_checks"] = [{"key": "lamps", "label": ""}]
    problems = refused(m)
    assert "request type 'lamp': needs a key, a label and a /v1/forms/ address" in problems
    assert "request type None: needs a key, a label and a /v1/forms/ address" in problems
    assert "agent 'lamp-check': needs a key and a label" in problems and "agent None: needs a key and a label" in problems
    assert "Now line 'lamps': needs a key and a label" in problems


def test_bad_settings_in_a_manifest_refuse_it():
    m = lamps_manifest()
    m["settings"] = {"sections": []}
    assert refused(m) == ["settings must hold a list of sections"]


def test_a_registration_file_that_breaks_a_rule_is_refused_with_reasons(tmp_path):
    (tmp_path / "lamps.json").write_text(json.dumps({"id": "other", "base_url": "http://127.0.0.1:1"}))
    [p] = Registry(tmp_path, lambda r: lamps_manifest()).plugins()
    assert p.state == "refused" and not p.usable
    assert p.reasons == ["the file is named lamps.json but its id is other"]
    assert p.summary()["address"] is None and p.summary()["checked_at"].endswith("Z")


def test_a_refused_manifest_keeps_its_reasons_and_is_not_usable(tmp_path):
    (tmp_path / "lamps.json").write_text(json.dumps({"id": "lamps", "base_url": "http://127.0.0.1:1"}))
    [p] = Registry(tmp_path, lambda r: {"contract": "v0"}).plugins()
    assert p.state == "refused" and not p.usable and p.name == "lamps"
    assert p.reasons == ["contract must be 'v1' (it says 'v0'): install a version of the tool made for contract v1"]


def test_a_tool_that_stops_answering_with_a_new_address_loses_its_old_manifest(tmp_path):
    f = tmp_path / "lamps.json"
    f.write_text(json.dumps({"id": "lamps", "base_url": "http://127.0.0.1:1"}))
    up = [True]

    def fetch(reg):
        if not up[0]:
            raise ValueError("boom")
        return lamps_manifest()
    r = Registry(tmp_path, fetch)
    assert r.plugins()[0].state == "ok"
    up[0] = False
    f.write_text(json.dumps({"id": "lamps", "base_url": "http://127.0.0.1:2"}))
    [p] = r.plugins()
    assert p.state == "down" and p.manifest is None and not p.usable
    assert p.reasons == ["did not answer at http://127.0.0.1:2 (ValueError)"]


def test_the_registry_rescans_after_thirty_seconds(tmp_path):
    (tmp_path / "lamps.json").write_text(json.dumps({"id": "lamps", "base_url": "http://127.0.0.1:1"}))
    now, fetched = [1000.0], []
    r = Registry(tmp_path, lambda reg: fetched.append(1) or lamps_manifest(), clock=lambda: now[0])
    r.plugins()
    r.plugins()
    assert len(fetched) == 1
    now[0] += registry.RESCAN_SECONDS
    assert r.get("lamps").state == "ok" and len(fetched) == 2
    assert r.get("nobody") is None


def test_a_file_gone_between_listing_and_reading_is_skipped(tmp_path):
    here = tmp_path / "here.json"
    here.write_text("{}")
    stamp = Registry(tmp_path, lambda r: {})._stamp_now([tmp_path / "gone.json", here])
    assert [s[0] for s in stamp] == ["here.json"]


# ------------------------------------------------------------ the console's routes: refusals and odd answers

ROUTES = [("GET", "/api/v1/plugins/needs"), ("GET", "/api/v1/plugins/now"), ("GET", "/api/v1/plugins/agents"),
          ("GET", "/api/v1/plugins/lamps/pages/lamps"), ("GET", "/api/v1/plugins/lamps/forms/lamp"),
          ("POST", "/api/v1/plugins/lamps/plan"), ("POST", "/api/v1/plugins/lamps/apply"),
          ("POST", "/api/v1/plugins/lamps/needs/n1/answer"), ("POST", "/api/v1/plugins/lamps/chat/chat"),
          ("GET", "/api/v1/plugins/lamps/settings"), ("PUT", "/api/v1/plugins/lamps/settings")]


@pytest.mark.parametrize("method,path", ROUTES)
def test_every_route_asks_for_a_sign_in_first(tool, method, path):
    r = ask(tool, method, path, who=None, json={})
    assert r.status_code == 401 and r.json() == {"error": "Sign in first."}
    assert tool["t"].calls == []  # nothing reached the tool, not even its manifest


@pytest.mark.parametrize("method,path", [r for r in ROUTES if "/lamps/" in r[1] and "settings" not in r[1]])
def test_an_unknown_plug_in_is_404_everywhere(tool, method, path):
    r = ask(tool, method, path.replace("/lamps/", "/ghost/"), json={"plan": {}})
    assert r.status_code == 404 and r.json() == {"error": NOT_PLUGGED_IN}


@pytest.mark.parametrize("method,path", [r for r in ROUTES if r[0] != "GET"])
def test_a_body_that_is_not_json_or_not_an_object_is_refused(tool, method, path):
    r = tool["client"].request(method, path, content=b"{not json",
                               headers={"Content-Type": "application/json", "x-test-person": "sam"})
    assert r.status_code == 422 and r.json()["error"].startswith("Send the request as JSON")
    r = ask(tool, method, path, json=["a", "list"])
    assert r.status_code == 422 and r.json() == {"error": "Send a JSON object."}
    assert all(c["path"] == "/v1/plugin.json" for c in tool["t"].calls)


def test_a_reader_cannot_reach_a_chat_tab_meant_for_the_team(tool):
    r = ask(tool, "POST", "/api/v1/plugins/lamps/chat/chat", who="pat", json={"message": "hi"})
    assert r.status_code == 404 and r.json() == {"error": NOT_PLUGGED_IN}
    r = ask(tool, "POST", "/api/v1/plugins/lamps/chat/lamps", json={"message": "hi"})  # a list tab, not a chat
    assert r.status_code == 404


def test_a_chat_send_refused_by_the_tool_is_passed_on(tool):
    tool["t"].answers[("POST", "/v1/pages/chat/send")] = (409, {"message": "That card was already answered."})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/chat/chat", json={"card": "c1", "choice": 1})
    assert r.status_code == 409 and r.json() == {"error": "Lamps (sample): That card was already answered."}
    assert tool["t"].calls[-1]["body"] == {"card": "c1", "choice": 1}


def test_an_answer_refused_by_the_tool_is_passed_on(tool):
    tool["t"].answers[("POST", "/v1/needs/a%2Fb/answer")] = (422, {"message": "Not a choice.", "problems": {"choice": "no"}})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/needs/a%2Fb/answer", json={"choice": "maybe"})
    assert r.status_code in (404, 422)  # a slash in an item id must not reach another address
    r = ask(tool, "POST", "/api/v1/plugins/lamps/needs/n 1/answer", json={"choice": "maybe"})
    # The tool's 404 for an item: the question is gone (answered or expired), said so, as 410.
    assert r.status_code == 410 and tool["t"].calls[-1]["path"] == "/v1/needs/n%201/answer"
    assert r.json()["error"] == "Lamps (sample): not here"   # its own words when it gave some
    tool["t"].answers[("POST", "/v1/needs/n%201/answer")] = (422, {"message": "Not a choice.", "problems": {"choice": "no"}})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/needs/n 1/answer", json={"choice": "maybe"})
    assert r.status_code == 422 and r.json() == {"error": "Lamps (sample): Not a choice.", "fields": {"choice": "no"}}


def test_forms_by_key_only_and_their_refusals(tool):
    r = ask(tool, "GET", "/api/v1/plugins/lamps/forms/Not_A_Key!")
    assert r.status_code == 404 and r.json() == {"error": "No such form."}
    tool["t"].answers[("GET", "/v1/forms/lamp")] = (200, {"fields": []})
    r = ask(tool, "GET", "/api/v1/plugins/lamps/forms/lamp?room=hall")
    assert r.json() == {"fields": []} and tool["t"].calls[-1]["query"] == "room=hall"
    tool["t"].answers[("GET", "/v1/forms/lamp")] = TimeoutError()
    r = ask(tool, "GET", "/api/v1/plugins/lamps/forms/lamp")
    assert r.status_code == 502 and r.json()["error"] == "Lamps (sample): it did not answer"


def test_a_page_the_tool_does_not_have_is_its_404(tool):
    r = ask(tool, "GET", "/api/v1/plugins/lamps/pages/nothing")
    assert r.status_code == 404 and r.json() == {"error": "Lamps (sample): not here"}
    assert ask(tool, "GET", "/api/v1/plugins/lamps/pages/a/../b").status_code in (400, 404)


def test_a_plan_the_tool_refuses_is_passed_on_with_its_fields(tool):
    tool["t"].answers[("POST", "/v1/plan")] = (422, {"message": "Some fields need a change.", "problems": {"room": "unknown"}})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/plan", json={"type": "lamp", "values": {}})
    assert r.status_code == 422 and r.json()["fields"] == {"room": "unknown"}
    assert tool["t"].calls[-1]["headers"][client.PERSON_HEADER].startswith("v1.")


def test_apply_needs_the_plan_and_passes_only_plan_and_confirm(tool):
    r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"confirm": "yes"})
    assert r.status_code == 422 and r.json() == {"error": "Send the plan exactly as it was shown.", "fields": {"plan": "missing"}}
    tool["t"].answers[("POST", "/v1/apply")] = (500, {"message": "disk full"})
    r = ask(tool, "POST", "/api/v1/plugins/lamps/apply", json={"plan": {"a": 1}, "confirm": 3, "extra": "x"})
    assert r.status_code == 502 and r.json() == {"error": "Lamps (sample): disk full. The change may still go through: look again before you redo it.",
                                                 "about": "tool", "details": "HTTP 500"}
    assert tool["t"].calls[-1]["body"] == {"plan": {"a": 1}}


def test_needs_from_a_tool_that_breaks_or_answers_oddly_are_quiet(tool):
    tool["t"].answers[("GET", "/v1/needs")] = (200, {"items": "none"})
    doc = ask(tool, "GET", "/api/v1/plugins/needs").json()
    assert doc == {"items": [], "total": 0, "not_answering": ["Lamps (sample)"]}
    ok = {"id": "n1", "title": "Yes?", "own_words": True}
    tool["t"].answers[("GET", "/v1/needs")] = (200, {"items": [ok, {"id": 2}, "x", {"id": "n2", "title": "No way to answer"}]})
    doc = ask(tool, "GET", "/api/v1/plugins/needs").json()
    from tidewater_console.plugins.api import need_seen
    want = {"id": "n1", "title": "Yes?", "why": "", "own_words": True, "plugin": "lamps", "plugin_name": "Lamps (sample)"}
    assert doc["items"] == [{**want, "seen": need_seen(want)}]      # seen: the mark of what it asks (see need_seen)
    assert tool["t"].calls[-1]["query"] == "user=sam"


def test_a_caller_that_fails_in_an_unexpected_way_counts_as_not_answering(tool):
    class Failing(Caller):
        def call(self, *a, **kw):
            raise RuntimeError("unexpected")
    caller = Failing(tool["t"], timeout=1)
    app = FastAPI()
    app.include_router(build_router(tool["registry"], caller, lambda r: PEOPLE["sam"]))
    c = TestClient(app)
    assert c.get("/api/v1/plugins/needs").json()["not_answering"] == ["Lamps (sample)"]
    [line] = c.get("/api/v1/plugins/now").json()["lines"]
    assert line["tone"] == "broken" and line["line"] == "Lamps (sample) did not answer."
    [row] = c.get("/api/v1/plugins/agents").json()["rows"]
    assert row["tone"] == "broken" and row["line"] == "Lamps (sample) did not answer."


def test_now_lines_keep_only_known_tones_and_number_rows(tool):
    tool["t"].answers[("GET", "/v1/status")] = (200, {"tone": "purple", "line": None,
                                                      "numbers": [{"label": "A", "value": 1}, "x", {"n": 2},
                                                                  {"label": "B", "value": "two"}, {"label": "C", "value": 3},
                                                                  {"label": "D", "value": 4}, {"label": "E", "value": 5}]})
    [line] = ask(tool, "GET", "/api/v1/plugins/now").json()["lines"]
    # Only {label, value} rows reach the browser (a row without a label stopped the Now box drawing), four at most.
    assert line["tone"] == "attention" and line["line"] == "" and [n["label"] for n in line["numbers"]] == ["A", "B", "C", "D"]
    assert ask(tool, "GET", "/api/v1/plugins/now", who="pat").json() == {"lines": []}


def test_now_lines_survive_numbers_that_are_not_a_list(tool):
    tool["t"].answers[("GET", "/v1/status")] = (200, {"tone": "ok", "line": "Fine.", "numbers": 5})
    r = ask(tool, "GET", "/api/v1/plugins/now")
    assert r.status_code == 200 and r.json()["lines"][0]["numbers"] == []


def test_agent_rows_from_an_odd_answer(tool):
    tool["t"].answers[("GET", "/v1/agents")] = (200, {"agents": [{"key": "lamp-check", "tone": "weird", "line": "Ran."}, 4]})
    [row] = ask(tool, "GET", "/api/v1/plugins/agents").json()["rows"]
    assert row["tone"] == "attention" and row["line"] == "Ran." and row["tab"] == "lamps"
    assert row["page"] == "/v1/pages/agents/lamp-check" and row["tabs"] == ["lamps"]
    tool["t"].answers[("GET", "/v1/agents")] = (200, {"agents": []})
    [row] = ask(tool, "GET", "/api/v1/plugins/agents").json()["rows"]
    assert row["tone"] == "broken" and row["line"] == "Not reported."
    assert ask(tool, "GET", "/api/v1/plugins/agents", who="pat").json() == {"rows": []}


def test_agent_rows_survive_agents_that_are_not_a_list(tool):
    tool["t"].answers[("GET", "/v1/agents")] = (200, {"agents": 5})
    r = ask(tool, "GET", "/api/v1/plugins/agents")
    # An answer that is not a list of agents names the tool, as its Now line does.
    assert r.status_code == 200 and r.json()["rows"][0]["line"] == "Lamps (sample) sent an answer the console cannot read."


def test_settings_values_that_do_not_fit_are_flagged(tool):
    tool["t"].answers[("GET", "/v1/settings")] = (200, {"values": {"brightness": 500, "night_mode": "yes"}})
    doc = ask(tool, "GET", "/api/v1/plugins/lamps/settings").json()
    assert doc["answering"] is True and doc["odd"] == ["Brightness", "Night mode"]
    assert doc["problem"] == ("Lamps (sample) sent values that do not fit for: Brightness, Night mode. "
                              "Their defaults are shown; saving sets them.")
    assert doc["values"]["brightness"] == 80 and doc["plugin"]["label"] == "Lamps"


def test_settings_of_an_unknown_tool_and_a_readers_save(tool):
    r = ask(tool, "GET", "/api/v1/plugins/ghost/settings")
    assert r.status_code == 404 and r.json() == {"error": NOT_PLUGGED_IN}
    r = ask(tool, "PUT", "/api/v1/plugins/lamps/settings", who="pat", json={"section": "house", "values": {"brightness": 5}})
    assert r.status_code == 404
    assert not any(c["method"] == "PUT" for c in tool["t"].calls)


def test_console_json_without_a_folder():
    app = FastAPI()
    app.include_router(build_router(Registry(None, lambda r: {}), Caller(lambda *a: (200, b"{}")), lambda r: None))
    assert TestClient(app).get("/v1/console.json").json() == {"contract": "v1", "version": api.VERSION, "plugins_dir": None}


def test_the_chat_wait_setting_is_kept_in_bounds(monkeypatch):
    monkeypatch.setenv("TIDEWATER_CONSOLE_CHAT_TIMEOUT", "soon")
    assert chat_timeout() == 120.0
    monkeypatch.setenv("TIDEWATER_CONSOLE_CHAT_TIMEOUT", "1")
    assert chat_timeout() == 5.0
    monkeypatch.setenv("TIDEWATER_CONSOLE_CHAT_TIMEOUT", "9999")
    assert chat_timeout() == 600.0


@pytest.mark.parametrize("body,fields", [
    ({"card": "c1", "text": "   "}, {"text": "empty"}),
    ({"card": "c1", "text": 5}, {"text": "empty"}),
    ({"card": "c1", "text": "x" * (api.CHAT_TEXT_MAX + 1)}, {"text": "too long"}),
    ({"card": "c1", "choice": True}, {"choice": "a number from 1"}),
    ({"message": "x" * (api.CHAT_MESSAGE_MAX + 1)}, {"message": "too long"}),
])
def test_chat_card_words_are_checked(body, fields):
    r = chat_body(body)
    assert r.status_code == 422 and json.loads(r.body)["fields"] == fields


def test_chat_card_answers_that_pass():
    assert chat_body({"card": "c1", "text": " my words "}) == {"card": "c1", "text": " my words "}
    assert json.loads(chat_body({"card": "c\x01"}).body)["error"].startswith("Send a message")


# ------------------------------------------------------------ tool settings: the description and values

def schema_problems(raw: Any) -> list[str]:
    got, problems = check_schema(raw)
    assert got is None
    return problems


def section(**kw: Any) -> dict[str, Any]:
    return {"key": "house", "label": "House", "fields": [{"key": "rooms", "label": "Rooms", "kind": "list"}], **kw}


def test_a_settings_description_has_limits():
    many = [section(key=f"s{i}", fields=[{"key": f"f{i}", "label": "F", "kind": "toggle"}]) for i in range(13)]
    assert "settings: at most 12 sections" in schema_problems({"sections": many})
    fields = lambda s: [{"key": f"f{s}x{i}", "label": "F", "kind": "toggle"} for i in range(40)]  # noqa: E731
    too_many = [section(key=f"s{s}", fields=fields(s)) for s in range(4)]
    assert schema_problems({"sections": too_many}) == ["settings: at most 120 fields in all"]


def test_bad_sections_are_refused_in_plain_words():
    problems = schema_problems({"sections": [
        "x", section(), section(), section(key="b", label=""), section(key="c", line="\x00"),
        section(key="d", fields=[]), {**section(key="e"), "fields": "rooms"}]})
    assert "settings section None: key must be lower case letters, digits, - or _, used once" in problems
    assert "settings section 'house': key must be lower case letters, digits, - or _, used once" in problems
    assert "settings section 'b': label is missing (plain words, at most 40 characters)" in problems
    assert "settings section 'c': line must be plain words, at most 200 characters" in problems
    assert "settings section 'd': fields must be a list of 1 to 40" in problems
    assert "settings section 'e': fields must be a list of 1 to 40" in problems


def test_the_settings_line_is_plain_words():
    assert schema_problems({"sections": [section()], "line": 3}) == ["settings line must be plain words, at most 200 characters"]


def field_problems(*fields: Any) -> list[str]:
    return schema_problems({"sections": [section(fields=list(fields))]})


def test_bad_fields_are_refused_in_plain_words():
    problems = field_problems(
        {"key": "Bad", "label": "x", "kind": "text"},
        {"key": "a", "label": "", "kind": "text"},
        {"key": "b", "label": "B", "kind": "text", "help": ""},
        {"key": "c", "label": "C", "kind": "number", "min": "low", "step": 0, "max": float("inf")},
        {"key": "d", "label": "D", "kind": "number", "min": 10, "max": 1},
        {"key": "e", "label": "E", "kind": "text", "max_length": 0},
        {"key": "f", "label": "F", "kind": "text", "max_length": True},
        {"key": "g", "label": "G", "kind": "choice", "choices": [{"value": 1, "label": "One"}, {"value": "1", "label": "Again"}]},
        {"key": "h", "label": "H", "kind": "choice", "choices": [None]},
        "not a field")
    assert "setting 'Bad': key must be lower case letters, digits, - or _" in problems
    assert "setting 'a': label is missing or too long (plain words, at most 120 characters)" in problems
    assert "setting 'b': help must be plain words, at most 300 characters" in problems
    assert "setting 'c': min must be a number" in problems and "setting 'c': step must be a number" in problems
    assert "setting 'c': max must be a number" in problems
    assert "setting 'd': min is above max" in problems
    assert "setting 'e': max_length must be a whole number from 1 to 2000" in problems
    assert "setting 'f': max_length must be a whole number from 1 to 2000" in problems
    assert "setting 'g': each choice needs a value and a label (plain words), each value once" in problems
    assert "setting 'h': each choice needs a value and a label (plain words), each value once" in problems
    assert "setting None: key must be lower case letters, digits, - or _" in problems


def test_a_good_description_keeps_numbers_text_limits_and_choice_values_as_text():
    got, problems = check_schema({"sections": [section(fields=[
        {"key": "n", "label": "N", "kind": "number", "min": 0, "max": 9.5, "step": 0.5, "default": 2},
        {"key": "t", "label": "T", "kind": "text", "max_length": 10, "default": "hello"},
        {"key": "c", "label": "C", "kind": "choice", "choices": [{"value": 1, "label": "One"}, "two"]}])]})
    assert problems == []
    n, t, c = got["sections"][0]["fields"]
    assert n == {"key": "n", "label": "N", "kind": "number", "min": 0, "max": 9.5, "step": 0.5, "default": 2}
    assert t["max_length"] == 10
    assert c["choices"] == [{"value": "1", "label": "One"}, {"value": "two", "label": "two"}]


@pytest.mark.parametrize("field,value,why", [
    ({"kind": "number", "min": 1.5}, 1, "at least 1.5"),
    ({"kind": "number", "max": 10}, 11, "at most 10"),
    ({"kind": "number"}, float("nan"), "a number"),
    ({"kind": "choice", "choices": [{"value": "a", "label": "A"}]}, 1, "one of the choices"),
    ({"kind": "choice", "choices": [{"value": "a", "label": "A"}]}, "b", "one of the choices"),
    ({"kind": "list"}, "hall", "a list of at most 100"),
    ({"kind": "list"}, ["x"] * 101, "a list of at most 100"),
    ({"kind": "list"}, ["ok", " "], "each item plain words, at most 200 characters"),
    ({"kind": "list"}, ["a\x01"], "each item plain words, at most 200 characters"),
    ({"kind": "list", "choices": [{"value": "a", "label": "A"}]}, ["b"], "b is not one of the choices"),
    ({"kind": "list"}, ["a", "a"], "each item once"),
    ({"kind": "text"}, "bell\x07", "plain words"),
    ({"kind": "text"}, 5, "plain words"),
    ({"kind": "text", "max_length": 3}, "four", "at most 3 characters"),
])
def test_values_that_do_not_fit_say_why(field, value, why):
    assert check_value(field, value) == (None, why)


def test_values_that_fit():
    assert check_value({"kind": "text"}, "two\nlines\tok") == ("two\nlines\tok", None)
    assert check_value({"kind": "choice", "choices": []}, "") == ("", None)
    assert check_value({"kind": "number", "min": 0, "max": 1}, 0.5) == (0.5, None)


SCHEMA = check_schema({"sections": [section(fields=[{"key": "rooms", "label": "Rooms", "kind": "list"},
                                                      {"key": "on", "label": "On", "kind": "toggle"}])]})[0]


def test_a_change_needs_values_and_a_base_as_read():
    assert check_change(SCHEMA, {"section": "house"}) == (None, "Send the section's values.", {})
    assert check_change(SCHEMA, {"section": "house", "values": {}}) == (None, "Send the section's values.", {})
    assert check_change(SCHEMA, {"section": 3, "values": {"on": True}}) == (None, "No such settings section.", {})
    assert check_change(SCHEMA, {"section": "house", "values": {"on": True}, "base": "x" * 201}) == \
        (None, "Send the settings exactly as they were read.", {})
    assert check_change(SCHEMA, {"section": "house", "values": {"on": True}, "base": 5})[0] is None
    assert check_change(SCHEMA, {"section": "house", "values": {"on": True}, "base": "abc"}) == \
        ({"section": "house", "values": {"on": True}, "base": "abc"}, "", {})


def test_a_save_with_a_bad_base_never_reaches_the_tool(tool):
    r = ask(tool, "PUT", "/api/v1/plugins/lamps/settings", json={"section": "house", "values": {"brightness": 10}, "base": 7})
    assert r.status_code == 422 and r.json() == {"error": "Send the settings exactly as they were read."}
    assert not any(c["method"] == "PUT" for c in tool["t"].calls)


def test_read_back_trims_waiting_status_base_and_message():
    doc = read_back(SCHEMA, {
        "values": {"rooms": ["hall"], "on": True, "unknown": 1},
        "waiting": {"on": "Waiting for a yes.", "rooms": "  ", "other": "x"},
        "status": [{"label": "Backup", "tone": "ok", "line": "Done.", "details": "d" * 2000},
                   {"label": "Odd", "tone": "pink", "line": "Hm."}, {"label": "", "line": "x"}, "x"],
        "base": "b" * 201, "message": "  Saved.  "})
    assert doc["values"] == {"rooms": ["hall"], "on": True}
    assert doc["waiting"] == {"on": "Waiting for a yes."}
    assert doc["status"][0]["details"] == "d" * 1000 and doc["status"][1]["tone"] == "attention" and len(doc["status"]) == 2
    assert doc["base"] is None and doc["message"] == "Saved." and "odd" not in doc
    empty = read_back(SCHEMA, "not a dict")
    assert empty == {"values": {"rooms": [], "on": False}, "waiting": {}, "status": [], "base": None}


# ------------------------------------------------------------ catalog: the tool list

ENTRY = {"id": "lamps", "name": "Lamps", "what": "Lights.", "state": "available"}
def test_an_install_part_in_an_older_list_is_passed_over():
    """Installing tools with Docker is gone (2026-12-28): a list that still has its part reads, and the part goes nowhere."""
    [e] = catalog.parse({"tools": [{**ENTRY, "install": {"repo": "owner/lamps", "port": "not even a number"}}]})
    assert "install" not in e and "install" not in catalog.with_states([e], {})[0]


@pytest.mark.parametrize("doc,message", [
    ({"tools": ["lamps"]}, "each catalog entry must be an object"),
    ({"tools": {"lamps": ENTRY}}, "the catalog must be"),
    ([ENTRY], "the catalog must be"),
    ({"tools": [ENTRY] * 51}, "the catalog must be"),
    ({"tools": [ENTRY, {**ENTRY, "id": "lights", "ids": ["lights", "lamps"]}]}, 'catalog: "lights" is listed twice'),
    ({"tools": [{**ENTRY, "ids": "lamps"}]}, "ids must be lower-case names"),
])
def test_bad_lists_are_refused_in_plain_words(doc, message):
    with pytest.raises(catalog.CatalogError, match=message):
        catalog.parse(doc)


def test_an_unreadable_own_file_is_an_error_at_start(tmp_path):
    with pytest.raises(catalog.CatalogError, match=r"cannot read missing.json \(FileNotFoundError\)"):
        catalog.load(str(tmp_path / "missing.json"))
    bad = tmp_path / "bad.json"
    bad.write_text("{nope")
    with pytest.raises(catalog.CatalogError, match=r"cannot read bad.json \(JSONDecodeError\)"):
        catalog.load(str(bad))


def test_an_own_file_without_https_updates_has_none(tmp_path):
    f = tmp_path / "tools.json"
    f.write_text(json.dumps({"updates_from": "http://example.org/x.json", "tools": [ENTRY]}))
    assert catalog.read_file(str(f))[1] == ""
    assert [(e["id"], e["name"]) for e in catalog.load(str(f))] == [("lamps", "Lamps")]


def test_a_switched_off_list_says_off_and_never_fetches(monkeypatch):
    c = catalog.Catalog(file_setting="off", fetch=lambda url: pytest.fail("fetched"))
    assert c.source == "off" and c.refresh(force=True) is False
    started = []
    monkeypatch.setattr(catalog.threading, "Thread", lambda **kw: started.append(kw))
    c.start()
    assert started == []


def test_a_broken_cache_is_ignored(tmp_path):
    cache = tmp_path / "plugins.json"
    cache.write_text("{broken")
    c = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=cache, fetch=lambda url: b"")
    assert c.online is None and c.source == "built-in"


def test_a_cache_that_cannot_be_written_still_takes_the_list(tmp_path):
    blocker = tmp_path / "file"
    blocker.write_text("x")
    c = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=blocker / "sub" / "plugins.json",
                        fetch=lambda url: json.dumps({"tools": [ENTRY]}).encode())
    assert c.refresh() is True and c.source == "published" and [t["id"] for t in c.tools] == ["lamps"]


def test_the_background_refresh_runs_then_sleeps_an_hour(monkeypatch):
    c = catalog.Catalog(url_setting="https://example.org/plugins.json", fetch=lambda url: json.dumps({"tools": [ENTRY]}).encode())
    started, slept = [], []

    class FakeThread:
        def __init__(self, target, name, daemon):
            started.append((name, daemon))
            self.target = target

        def start(self):
            self.target()

    class Stop(Exception):
        pass

    def sleep(seconds):
        slept.append(seconds)
        raise Stop

    monkeypatch.setattr(catalog.threading, "Thread", FakeThread)
    monkeypatch.setattr(catalog.time, "sleep", sleep)
    with pytest.raises(Stop):
        c.start()
    assert started == [("tool-list", True)] and slept == [3600] and c.source == "published"


class _FakeResponse:
    def __init__(self, data: bytes) -> None:
        self.data = data

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def read(self, n):
        return self.data[:n]


def fake_opener(monkeypatch, data: bytes) -> list[Any]:
    seen: list[Any] = []

    class Opener:
        def open(self, req, timeout):
            seen.append((req.full_url, req.get_header("User-agent"), timeout))
            return _FakeResponse(data)

    def build(*handlers):
        seen.extend(handlers)
        return Opener()
    monkeypatch.setattr(catalog.urllib.request, "build_opener", build)
    return seen


def test_fetch_https_reads_at_most_512_kb(monkeypatch):
    seen = fake_opener(monkeypatch, b'{"tools": []}')
    assert catalog.fetch_https("https://example.org/plugins.json", timeout=3) == b'{"tools": []}'
    assert seen[1] == ("https://example.org/plugins.json", "tidewater-console", 3)
    fake_opener(monkeypatch, b"x" * (catalog.MAX_BYTES + 1))
    with pytest.raises(catalog.CatalogError, match="too large"):
        catalog.fetch_https("https://example.org/plugins.json")


def test_fetch_https_never_follows_a_redirect_to_plain_http(monkeypatch):
    import urllib.request
    seen = fake_opener(monkeypatch, b"{}")
    catalog.fetch_https("https://example.org/plugins.json")
    only_https = seen[0]
    req = urllib.request.Request("https://example.org/plugins.json")
    with pytest.raises(catalog.CatalogError, match="redirected away from https"):
        only_https.redirect_request(req, None, 302, "Found", {}, "http://example.org/plugins.json")
    moved = only_https.redirect_request(req, None, 302, "Found", {}, "https://files.example.org/plugins.json")
    assert moved.full_url == "https://files.example.org/plugins.json"
    with pytest.raises(catalog.CatalogError, match="must be https"):
        catalog.fetch_https("http://example.org/plugins.json")


def test_installed_tools_come_first():
    entries = catalog.parse({"tools": [{**ENTRY, "id": "fans", "state": "coming"},
                                       ENTRY,
                                       {**ENTRY, "id": "pumps"}]})
    out = catalog.with_states(entries, {"lamps": "ok", "pumps": "refused"})
    assert [(e["id"], e["state"]) for e in out] == [("lamps", "installed"), ("pumps", "refused"), ("fans", "coming")]


def test_the_work_wait_setting_is_kept_in_bounds(monkeypatch):
    monkeypatch.delenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", raising=False)
    assert work_timeout() == 30.0
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "soon")
    assert work_timeout() == 30.0
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "0.1")
    assert work_timeout() == 1.0
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "9999")
    assert work_timeout() == 300.0


def test_a_page_form_plan_and_apply_get_the_longer_wait_and_the_round_ups_keep_the_short_one(tool, monkeypatch):
    """2026-12-18: a warehouse's query activity took about 9 seconds and the 5-second wait read it as 'did not answer'."""
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "40")
    t = tool["t"]
    t.answers[("GET", "/v1/pages/lamps")] = (200, {"kind": "summary", "items": []})
    t.answers[("GET", "/v1/forms/lamp")] = (200, {"fields": []})
    t.answers[("GET", "/v1/status")] = (200, {"ok": True})
    ask(tool, "GET", "/api/v1/plugins/lamps/pages/lamps")
    ask(tool, "GET", "/api/v1/plugins/lamps/forms/lamp")
    ask(tool, "POST", "/api/v1/plugins/lamps/plan", json={"type": "lamp", "values": {}})
    ask(tool, "GET", "/api/v1/status")
    waits = {c["path"]: c["timeout"] for c in t.calls}
    assert waits["/v1/pages/lamps"] == waits["/v1/forms/lamp"] == waits["/v1/plan"] == 40.0
    assert waits.get("/v1/status", 1) == 1
