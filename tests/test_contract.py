"""Contract tests for the plug-in API (docs/console-plugins.md sections 3, 5 and 8b): the console, unchanged and over real HTTP on loopback, against a stub plug-in written from the contract text
alone. The stub checks the signed person header its own way (not with the console's code), records every request,
and answers each fixed endpoint as a tool would; tests script its answers to walk each clause of the contract.

Offline: the stub and the console talk on 127.0.0.1 only; made-up names and tokens; no cloud, no Docker.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console.plugins import hooks
from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import Caller
from tidewater_console.plugins.registry import Registry

TOKEN = "made-up-" + "q" * 48
PEOPLE = {"pat": {"id": "pat", "name": "Pat Reader", "roles": ["reader"]},   # no admin
          "kim": {"id": "kim", "name": "Kim Lane", "roles": ["tidewater_admin"]},
          "sam": {"id": "sam", "name": "Sam Rivera", "roles": ["tidewater_admin", "data_owner"]}}


# ------------------------------------------------------------ the manifest, as the contract's section 3 shows it

def doc_manifest(pid: str = "stub") -> dict[str, Any]:
    """Section 3's example manifest (YAML there), as JSON, under the stub's id."""
    return {
        "contract": "v1", "id": pid, "name": "S3 buckets", "version": "1.0.0",
        "base_url": "http://tidewater-s3-buckets:8080",
        "section": {"label": "S3"},
        "tabs": [{"key": "buckets", "label": "Buckets", "who": ["everyone"],
                  "page": {"kind": "list", "source": "/v1/pages/buckets"}, "find": True}],
        "request_types": [{"key": "s3_bucket", "label": "New bucket", "form": "/v1/forms/s3_bucket"}],
        "agents": [{"key": "s3-handler", "label": "S3 handler"}],
        "now_checks": [{"key": "buckets", "label": "Buckets"}],
        "settings": {"sections": [
            {"key": "naming", "label": "Naming", "fields": [
                {"key": "name_template", "label": "Name template", "kind": "text",
                 "default": "{environment}-{owner}-{purpose}"}]},
            # One field of every kind (section 5, "Settings"), so each value rule is walked.
            {"key": "setup", "label": "Setup", "line": "How the tool runs.", "fields": [
                {"key": "region", "label": "Home region", "kind": "choice", "choices": ["eu-west-1", "us-east-1"],
                 "default": "eu-west-1", "needs_aws": True},
                {"key": "dry_run", "label": "Dry run", "kind": "toggle", "default": False},
                {"key": "owners", "label": "Owners", "kind": "list"},
                {"key": "keep_days", "label": "Keep for", "kind": "number", "min": 1, "max": 365, "unit": "days",
                 "default": 30},
                {"key": "note", "label": "Note", "kind": "text", "max_length": 10}]}]},
    }


# ------------------------------------------------------------ the stub plug-in

def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def check_person(header: str | None, token: str, pid: str, now: float) -> tuple[dict[str, Any] | None, str]:
    """Section 5 and client.py's note, read as a tool would: v1.<payload>.<signature>, HMAC-SHA256 over
    'v1.<payload>' with the shared token, base64url without padding, payload {sub, name, roles, aud, iat, exp}."""
    if not header:
        return None, "no person header"
    parts = header.split(".")
    if len(parts) != 3 or parts[0] != "v1":
        return None, "not a v1 header"
    want = base64.urlsafe_b64encode(hmac.new(token.encode(), f"v1.{parts[1]}".encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(want.rstrip(b"=").decode(), parts[2]):
        return None, "bad signature"
    if "=" in parts[1] or "=" in parts[2]:
        return None, "padding in the header"
    p = json.loads(_unb64(parts[1]))
    if set(p) != {"sub", "name", "roles", "team", "aud", "iat", "exp"}:
        return None, f"payload fields {sorted(p)}"
    if p["aud"] != pid:
        return None, "meant for another tool"
    if not (p["iat"] - 5 <= now < p["exp"]) or p["exp"] - p["iat"] > 120:
        return None, "expired or too long-lived"
    return p, ""


class Stub:
    """A plug-in on 127.0.0.1: manifest, health, settings GET/PUT; scripted answers override any path."""

    def __init__(self, pid: str = "stub", token: str | None = TOKEN, manifest: dict[str, Any] | None = None,
                 port: int = 0) -> None:
        self.pid, self.token = pid, token
        self.manifest = manifest if manifest is not None else doc_manifest(pid)
        self.values: dict[str, Any] = {"name_template": "{owner}-{purpose}", "region": "eu-west-1"}
        self.rev = 1
        self.scripted: dict[tuple[str, str], tuple[int, Any, dict[str, str]]] = {}
        self.seen: list[dict[str, Any]] = []
        self.clock = time.time
        stub = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *a: Any) -> None:
                pass

            def _go(self) -> None:
                n = int(self.headers.get("Content-Length") or 0)
                raw = self.rfile.read(n) if n else b""
                path, _, query = self.path.partition("?")
                stub.seen.append({"method": self.command, "path": path, "query": query, "headers": dict(self.headers),
                                  "body": raw})
                status, doc, extra = stub.answer(self.command, path, dict(self.headers), raw)
                data = doc if isinstance(doc, bytes) else json.dumps(doc).encode()
                self.send_response(status)
                self.send_header("Content-Type", extra.pop("Content-Type", "application/json"))
                for k, v in extra.items():
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            do_GET = do_PUT = do_POST = _go

        self.server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self.port = self.server.server_address[1]
        self.base = f"http://127.0.0.1:{self.port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    def person(self, headers: dict[str, str]) -> tuple[dict[str, Any] | None, str]:
        if self.token is None:
            return {"sub": "anyone"}, ""
        return check_person(headers.get("X-Tidewater-Person"), self.token, self.pid, self.clock())

    def settings_doc(self) -> dict[str, Any]:
        return {"values": dict(self.values), "base": f"rev-{self.rev}"}

    def answer(self, method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any, dict[str, str]]:
        if (method, path) in self.scripted:
            status, doc, extra = self.scripted[(method, path)]
            return status, doc, dict(extra)
        if (method, path) == ("GET", "/v1/plugin.json"):
            return 200, self.manifest, {}
        if (method, path) == ("GET", "/v1/health"):
            return 200, {"ok": True}, {}
        who, why = self.person(headers)
        if who is None:
            return 401, {"message": f"not signed: {why}"}, {}
        if (method, path) == ("GET", "/v1/settings"):
            return 200, self.settings_doc(), {}
        if (method, path) == ("PUT", "/v1/settings"):
            body = json.loads(raw)
            if body.get("base") not in (None, f"rev-{self.rev}"):
                return 409, {"message": "Someone else saved since you read them."}, {}
            self.values.update(body["values"])
            self.rev += 1
            return 200, {**self.settings_doc(), "message": "Saved."}, {}
        return 404, {"message": "no such thing here"}, {}

    def calls(self, method: str, path: str) -> list[dict[str, Any]]:
        return [c for c in self.seen if c["method"] == method and c["path"] == path]


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def write_token(path: Path, token: str = TOKEN, mode: int = 0o600) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(token + "\n")
    os.chmod(path, mode)
    return path


class Console:
    """The console's plug-in side, unchanged: registry over a folder, the real HTTP caller, the routes."""

    def __init__(self, folder: Path, clock: Any = time.time, kept: Path | None = None) -> None:
        self.folder = folder
        folder.mkdir(parents=True, exist_ok=True)
        self.caller = Caller(timeout=2, clock=clock)
        self.registry = Registry(folder, self.caller.fetch_manifest, kept=kept)
        app = FastAPI()
        app.include_router(build_router(self.registry, self.caller,
                                        lambda r: PEOPLE.get(r.headers.get("x-test-person", ""))))
        self.client = TestClient(app)

    def register(self, stub: Stub, token_file: Path | None, **extra: Any) -> Path:
        reg = {"id": stub.pid, "base_url": stub.base, "manifest": "/v1/plugin.json", **extra}
        if token_file is not None:
            reg["token_file"] = str(token_file)
        f = self.folder / f"{stub.pid}.json"
        tmp = self.folder / f".{stub.pid}.json.tmp"  # section 8b: temporary name, then rename
        tmp.write_text(json.dumps(reg))
        tmp.replace(f)
        return f

    def ask(self, method: str, path: str, who: str | None = "sam", **kw: Any) -> Any:
        return self.client.request(method, path, headers={"x-test-person": who} if who else {}, **kw)

    def state(self, pid: str) -> Any:
        return next((p for p in self.registry.plugins(force=True) if p.id == pid), None)


@pytest.fixture()
def world(tmp_path):
    stub = Stub()
    console = Console(tmp_path / "plugins.d")
    tok = write_token(tmp_path / "tokens" / "stub.token")
    console.register(stub, tok)
    hooks.register_before_apply(None)
    yield {"stub": stub, "console": console, "tok": tok, "tmp": tmp_path}
    hooks.register_before_apply(None)
    stub.close()


# ------------------------------------------------------------ section 3: the manifest

def test_console_json_tells_an_installer_the_contract_and_folder(world):
    r = world["console"].client.get("/v1/console.json")
    assert r.status_code == 200
    doc = r.json()
    assert doc["contract"] == "v1" and doc["plugins_dir"] == str(world["console"].folder) and doc["version"]


def test_the_documented_manifest_plugs_in_as_one_menu_entry(world):
    p = world["console"].state("stub")
    assert p.state == "ok" and p.reasons == []
    got = world["console"].ask("GET", "/api/v1/plugins").json()["plugins"]
    assert len(got) == 1
    item = got[0]
    assert item["section"] == {"label": "S3"} and item["name"] == "S3 buckets" and item["version"] == "1.0.0"
    assert item["tabs"] == [{"key": "buckets", "label": "Buckets", "kind": "list", "source": "/v1/pages/buckets",
                             "find": True}]
    assert item["request_types"] == [{"key": "s3_bucket", "label": "New bucket", "form": "/v1/forms/s3_bucket"}]
    assert item["agents"] == [{"key": "s3-handler", "label": "S3 handler"}]
    assert item["now_checks"] == [{"key": "buckets", "label": "Buckets"}] and item["settings"] is True
    # The manifest is an open address: fetched without a person header.
    fetch = world["stub"].calls("GET", "/v1/plugin.json")
    assert fetch and all("X-Tidewater-Person" not in c["headers"] for c in fetch)
    assert all(c["headers"].get("Accept") == "application/json" for c in fetch)


def test_somebody_who_is_no_admin_is_sent_no_tool(world):
    assert world["console"].ask("GET", "/api/v1/plugins", who="pat").json()["plugins"] == []


def test_unknown_fields_are_ignored_so_v1_can_grow(world):
    m = doc_manifest()
    m["future"] = {"anything": [1, 2]}
    m["tabs"][0]["section"] = "Old place"  # a tab's old section field (before 2026-12-15)
    m["tabs"][0]["page"]["future"] = True
    m["settings"]["sections"][0]["fields"][0]["future"] = "x"
    world["stub"].manifest = m
    p = world["console"].state("stub")
    assert p.state == "ok", p.reasons
    assert "future" not in p.manifest and "section" not in p.manifest["tabs"][0]


@pytest.mark.parametrize("extra", [{"sections": [{"label": "A"}, {"label": "B"}]}, {"menu": [{"label": "A"}]}])
def test_more_than_one_menu_entry_is_refused_in_plain_words(world, extra):
    world["stub"].manifest = {**doc_manifest(), **extra}
    p = world["console"].state("stub")
    assert p.state == "refused" and any("one menu entry" in r for r in p.reasons)
    team = world["console"].ask("GET", "/api/v1/plugins").json()
    assert team["plugins"] == []
    assert [x["state"] for x in team["registered"]] == ["refused"] and team["registered"][0]["reasons"] == p.reasons


@pytest.mark.parametrize("change, words", [
    ({"contract": "v2"}, "contract must be 'v1'"),
    ({"id": "someone-else"}, "is not the registered id"),
    ({"name": ""}, "name is missing"),
    ({"version": None}, "version is missing"),
])
def test_a_manifest_that_breaks_a_rule_is_refused_with_its_reason(world, change, words):
    world["stub"].manifest = {**doc_manifest(), **change}
    p = world["console"].state("stub")
    assert p.state == "refused" and any(words in r for r in p.reasons), p.reasons


def test_a_manifest_that_is_not_json_or_not_answering_keeps_the_last_good_one(world):
    assert world["console"].state("stub").state == "ok"
    world["stub"].scripted[("GET", "/v1/plugin.json")] = (200, b"<html>hello</html>", {"Content-Type": "text/html"})
    p = world["console"].state("stub")
    assert p.state == "down" and "did not answer with JSON" in p.reasons[0] and p.usable
    world["stub"].close()
    p = world["console"].state("stub")
    assert p.state == "down" and "did not answer" in p.reasons[0] and p.manifest["name"] == "S3 buckets"


def test_same_id_again_replaces_and_a_removed_file_unplugs(world, tmp_path):
    console = world["console"]
    other = Stub(manifest={**doc_manifest(), "version": "2.0.0"})
    try:
        console.register(other, world["tok"])
        assert console.state("stub").manifest["version"] == "2.0.0"
        (console.folder / "stub.json").unlink()
        assert console.state("stub") is None
        assert console.ask("GET", "/api/v1/plugins").json()["plugins"] == []
    finally:
        other.close()


def test_a_half_written_temporary_file_is_never_read(world):
    console = world["console"]
    (console.folder / ".half.json.tmp").write_text('{"id": "half", "base_')
    (console.folder / ".hidden.json").write_text('{"id": "hidden"}')
    assert [p.id for p in console.registry.plugins(force=True)] == ["stub"]


# ------------------------------------------------------------ section 5 and 8b: signed calls

def test_every_call_is_signed_for_this_tool_and_the_stub_accepts_it(world):
    r = world["console"].ask("GET", "/api/v1/plugins/stub/settings")
    assert r.status_code == 200 and r.json()["answering"] is True
    call = world["stub"].calls("GET", "/v1/settings")[-1]
    who, why = check_person(call["headers"]["X-Tidewater-Person"], TOKEN, "stub", time.time())
    assert why == "" and who["sub"] == "sam" and who["name"] == "Sam Rivera"
    assert who["roles"] == ["tidewater_admin", "data_owner"] and who["aud"] == "stub" and who["exp"] - who["iat"] == 120


def test_the_shared_token_is_never_sent_to_the_tool(world):
    world["console"].ask("GET", "/api/v1/plugins/stub/settings")
    world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "naming", "values": {"name_template": "x"}})
    assert world["stub"].seen
    for c in world["stub"].seen:
        assert TOKEN not in json.dumps(c["headers"]) + c["path"] + c["query"] + c["body"].decode()


def test_a_header_signed_for_one_tool_does_not_work_at_another(world, tmp_path):
    # Two tools with their own tokens: each header carries its own aud and is signed with that tool's token.
    second_token = "made-up-second-token-" + "w" * 40
    second = Stub(pid="second", token=second_token)
    try:
        world["console"].register(second, write_token(tmp_path / "tokens" / "second.token", second_token))
        assert world["console"].ask("GET", "/api/v1/plugins/second/settings").json()["answering"] is True
        header = second.calls("GET", "/v1/settings")[-1]["headers"]["X-Tidewater-Person"]
        assert check_person(header, TOKEN, "stub", time.time())[1] == "bad signature"
        assert check_person(header, second_token, "stub", time.time())[1] == "meant for another tool"
    finally:
        second.close()


def test_a_stale_clock_header_is_refused_by_the_tool_and_the_person_reads_plain_words(world, tmp_path):
    console = Console(tmp_path / "late.d", clock=lambda: time.time() - 600)
    console.register(world["stub"], world["tok"])
    r = console.ask("GET", "/api/v1/plugins/stub/settings")
    doc = r.json()
    assert doc["answering"] is False
    # A 401 is the console's signed call refused (note 2026-12-17): plain words, not the tool's.
    assert doc["problem"].startswith("S3 buckets: it did not accept the console's signed call")


def test_a_token_file_others_can_read_is_refused_and_nothing_is_sent(world):
    os.chmod(world["tok"], 0o640)
    before = len(world["stub"].seen)
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "naming", "values": {"name_template": "x"}})
    assert r.status_code == 502 and "readable by its owner only" in r.json()["error"]
    assert [c["path"] for c in world["stub"].seen[before:]] == ["/v1/plugin.json"] or world["stub"].seen[before:] == []


def test_a_tool_on_this_machine_without_a_token_gets_no_person_header(world, tmp_path):
    open_stub = Stub(pid="open", token=None)
    try:
        world["console"].register(open_stub, None)
        r = world["console"].ask("GET", "/api/v1/plugins/open/settings")
        assert r.json()["answering"] is True
        assert "X-Tidewater-Person" not in open_stub.calls("GET", "/v1/settings")[-1]["headers"]
    finally:
        open_stub.close()


def test_a_tool_that_redirects_is_not_followed(world, tmp_path):
    elsewhere = Stub(pid="stub")
    try:
        world["stub"].scripted[("GET", "/v1/settings")] = (302, b"", {"Location": elsewhere.base + "/v1/settings"})
        doc = world["console"].ask("GET", "/api/v1/plugins/stub/settings").json()
        assert doc["answering"] is False and elsewhere.calls("GET", "/v1/settings") == []
    finally:
        elsewhere.close()


def test_a_save_answered_with_a_redirect_is_not_shown_as_saved(world):
    world["stub"].scripted[("PUT", "/v1/settings")] = (303, b"", {"Location": "/v1/settings"})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "naming", "values": {"name_template": "x"}})
    assert r.status_code == 502 and r.json()["details"] == "HTTP 303"
    assert "saved" not in r.json()


# ------------------------------------------------------------ section 5: refusals and failures

@pytest.mark.parametrize("status", [400, 403, 404, 409, 422, 429])
def test_a_refusal_keeps_its_code_and_the_tools_reason(world, status):
    world["stub"].scripted[("PUT", "/v1/settings")] = (status, {"message": "Not today.", "problems": {"note": "too odd"}}, {})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "setup", "values": {"note": "hi"}})
    assert r.status_code == status
    assert r.json() == {"error": "S3 buckets: Not today.", "fields": {"note": "too odd"}}


def test_a_401_is_the_console_s_signed_call_refused_never_the_person_s_sign_in(world):
    # Section 5 note 2026-12-17: passed on as 401, the browser would send a signed-in person to sign in again.
    world["stub"].scripted[("PUT", "/v1/settings")] = (401, {"message": "Not today.", "problems": {"note": "too odd"}}, {})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "setup", "values": {"note": "hi"}})
    assert r.status_code == 502
    assert r.json()["error"].startswith("S3 buckets: it did not accept the console's signed call")
    assert r.json()["details"] == "HTTP 401: Not today."


def test_a_save_refused_in_a_200_answer_is_never_shown_as_saved(world):
    # It read "Saved." with a green tick.
    world["stub"].scripted[("PUT", "/v1/settings")] = (200, {"status": "refused", "message": "The tank is locked."}, {})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "setup", "values": {"note": "hi"}})
    assert r.status_code == 422 and r.json() == {"error": "S3 buckets: The tank is locked."}


def test_a_refusal_with_no_message_is_said_in_plain_words_with_the_code_under_details(world):
    world["stub"].scripted[("PUT", "/v1/settings")] = (403, {}, {})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "setup", "values": {"note": "hi"}})
    assert r.status_code == 403
    assert r.json() == {"error": "S3 buckets: it does not allow this", "details": "HTTP 403"}


@pytest.mark.parametrize("status", [500, 502, 503, 405, 418])
def test_anything_else_is_a_failure_on_its_side_with_its_words_under_details(world, status):
    world["stub"].scripted[("PUT", "/v1/settings")] = (status, {"message": "Traceback (most recent call last): ..."}, {})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "setup", "values": {"note": "hi"}})
    assert r.status_code == 502
    doc = r.json()
    assert doc["error"] == "S3 buckets: something went wrong on its side"  # a save: no "try again in a minute"
    assert doc["details"] == f"HTTP {status}: Traceback (most recent call last): ..."


@pytest.mark.parametrize("status", [500, 502, 504])
def test_a_proxys_error_page_on_a_5xx_is_a_failure_on_its_side(world, status):
    # Section 5: a tool's words on a 5xx are "often a traceback or a proxy's error"; a proxy answers HTML.
    page = b"<html><body><h1>502 Bad Gateway</h1><hr>nginx</body></html>"
    world["stub"].scripted[("PUT", "/v1/settings")] = (status, page, {"Content-Type": "text/html"})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "setup", "values": {"note": "hi"}})
    assert r.status_code == 502
    doc = r.json()
    assert doc["error"] == "S3 buckets: something went wrong on its side"  # a save: no "try again in a minute"
    assert doc["details"].startswith(f"HTTP {status}")


@pytest.mark.parametrize("status", [502, 503, 504])
def test_a_tool_that_answers_502_503_or_504_with_no_words_is_marked_as_the_consoles_answer_about_a_tool(world, status):
    # Details are then "HTTP 502", what the page writes itself for an answer with no
    # words from something in front of the console; the mark says the console is there and it is the tool that failed.
    world["stub"].scripted[("GET", "/v1/pages/buckets")] = (status, b"", {})
    world["stub"].scripted[("PUT", "/v1/settings")] = (status, {}, {})
    world["stub"].scripted[("POST", "/v1/plan")] = (status, b"<html></html>", {"Content-Type": "text/html"})
    for method, path, body in [("GET", "/api/v1/plugins/stub/pages/buckets", None),
                               ("PUT", "/api/v1/plugins/stub/settings", {"section": "setup", "values": {"note": "hi"}}),
                               ("POST", "/api/v1/plugins/stub/plan", {"type": "bucket", "values": {}})]:
        r = world["console"].ask(method, path, json=body)
        doc = r.json()
        assert r.status_code == 502 and doc["about"] == "tool", (method, doc)
        assert doc["details"].startswith(f"HTTP {status}") and doc["error"].startswith("S3 buckets: something went wrong on its side")
    assert world["console"].ask("GET", "/api/v1/plugins/stub/pages/buckets").json()["details"] == f"HTTP {status}"


def test_only_a_failure_answer_about_a_tool_has_the_mark(world):
    # A tool's refusal keeps the tool's own code, and the console's own refusals are not about a tool: neither is marked.
    world["stub"].scripted[("GET", "/v1/pages/buckets")] = (404, {}, {})
    r = world["console"].ask("GET", "/api/v1/plugins/stub/pages/buckets")
    assert r.status_code == 404 and "about" not in r.json()
    for path in ["/api/v1/plugins/nobody/pages/x", "/api/v1/nope"]:
        r = world["console"].ask("GET", path)
        assert r.status_code == 404 and "about" not in r.json()
    world["stub"].scripted[("GET", "/v1/pages/buckets")] = (500, {"message": "boom"}, {})
    assert world["console"].ask("GET", "/api/v1/plugins/stub/pages/buckets").json()["about"] == "tool"


def test_a_refusal_whose_body_is_not_json_is_still_said_in_plain_words(world):
    world["stub"].scripted[("PUT", "/v1/settings")] = (404, b"Not Found", {"Content-Type": "text/plain"})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "setup", "values": {"note": "hi"}})
    assert r.status_code == 404
    assert r.json() == {"error": "S3 buckets: it has no such page", "details": "HTTP 404"}


def test_a_long_message_on_a_failure_is_cut_to_500_characters(world):
    world["stub"].scripted[("PUT", "/v1/settings")] = (500, {"message": "x" * 2000}, {})
    r = world["console"].ask("PUT", "/api/v1/plugins/stub/settings", json={"section": "setup", "values": {"note": "hi"}})
    assert r.json()["details"] == "HTTP 500: " + "x" * 500


# ------------------------------------------------------------ section 5: settings GET

def test_settings_read_fills_defaults_and_passes_the_fingerprint(world):
    doc = world["console"].ask("GET", "/api/v1/plugins/stub/settings").json()
    assert doc["values"] == {"name_template": "{owner}-{purpose}", "region": "eu-west-1", "dry_run": False,
                             "owners": [], "keep_days": 30, "note": ""}
    assert doc["base"] == "rev-1" and doc["problem"] is None and doc["waiting"] == {} and doc["status"] == []
    assert [s["key"] for s in doc["sections"]] == ["naming", "setup"]
    region = doc["sections"][1]["fields"][0]
    assert region["needs_aws"] is True and region["choices"][0] == {"value": "eu-west-1", "label": "eu-west-1"}


def test_settings_read_shows_a_value_that_does_not_fit_as_its_default_with_a_warning(world):
    world["stub"].values.update({"keep_days": 9999, "region": "mars-1", "owners": ["a", "a"], "note": "far too long"})
    doc = world["console"].ask("GET", "/api/v1/plugins/stub/settings").json()
    assert doc["values"]["keep_days"] == 30 and doc["values"]["region"] == "eu-west-1"
    assert doc["values"]["owners"] == [] and doc["values"]["note"] == ""
    assert "do not fit" in doc["problem"] and "Keep for" in doc["problem"] and "Home region" in doc["problem"]


def test_settings_read_keeps_waiting_lines_for_known_keys_and_eight_status_lines(world):
    world["stub"].scripted[("GET", "/v1/settings")] = (200, {
        "values": {"region": "us-east-1"}, "base": "b1",
        "waiting": {"region": "Waits for your yes in Needs you.", "nope": "dropped", "dry_run": ""},
        "status": [{"label": f"Line {i}", "tone": "ok", "line": "fine"} for i in range(10)]}, {})
    doc = world["console"].ask("GET", "/api/v1/plugins/stub/settings").json()
    assert doc["waiting"] == {"region": "Waits for your yes in Needs you."}
    assert len(doc["status"]) == 8 and doc["status"][0] == {"label": "Line 0", "tone": "ok", "line": "fine"}


def test_settings_when_the_tool_does_not_answer_shows_defaults_and_cannot_save(world):
    world["stub"].scripted[("GET", "/v1/settings")] = (503, {"message": "warming up"}, {})
    doc = world["console"].ask("GET", "/api/v1/plugins/stub/settings").json()
    assert doc["answering"] is False and doc["values"]["keep_days"] == 30
    assert "cannot be read or changed now" in doc["problem"]


def test_settings_are_for_the_console_team_only_and_only_for_a_tool_with_settings(world, tmp_path):
    assert world["console"].ask("GET", "/api/v1/plugins/stub/settings", who="pat").status_code == 404
    assert world["console"].ask("GET", "/api/v1/plugins/stub/settings", who=None).status_code == 401
    m = doc_manifest("plain")
    del m["settings"]
    plain = Stub(pid="plain", manifest=m)
    try:
        world["console"].register(plain, write_token(tmp_path / "tokens" / "plain.token"))
        r = world["console"].ask("GET", "/api/v1/plugins/plain/settings")
        assert r.status_code == 404 and r.json()["error"] == "S3 buckets has no settings."
        assert plain.calls("GET", "/v1/settings") == []
    finally:
        plain.close()


# ------------------------------------------------------------ section 5: settings PUT

def put(world, body, who="sam"):
    return world["console"].ask("PUT", "/api/v1/plugins/stub/settings", who=who, json=body)


def test_a_save_sends_one_section_with_only_its_fields_and_the_base(world):
    r = put(world, {"section": "setup", "values": {"dry_run": True, "owners": ["ana", "bo"], "keep_days": 7},
                    "base": "rev-1"})
    assert r.status_code == 200
    doc = r.json()
    assert doc["saved"] is True and doc["message"] == "Saved." and doc["base"] == "rev-2"
    assert doc["values"]["dry_run"] is True and doc["values"]["owners"] == ["ana", "bo"]
    sent = [json.loads(c["body"]) for c in world["stub"].calls("PUT", "/v1/settings")]
    assert sent == [{"section": "setup", "values": {"dry_run": True, "owners": ["ana", "bo"], "keep_days": 7},
                     "base": "rev-1"}]
    assert world["stub"].calls("PUT", "/v1/settings")[0]["headers"]["Content-Type"] == "application/json"


@pytest.mark.parametrize("body, field", [
    ({"section": "setup", "values": {"keep_days": 0}}, "keep_days"),
    ({"section": "setup", "values": {"keep_days": 366}}, "keep_days"),
    ({"section": "setup", "values": {"keep_days": True}}, "keep_days"),
    ({"section": "setup", "values": {"region": "mars-1"}}, "region"),
    ({"section": "setup", "values": {"dry_run": "yes"}}, "dry_run"),
    ({"section": "setup", "values": {"owners": ["a", "a"]}}, "owners"),
    ({"section": "setup", "values": {"owners": ["x" * 201]}}, "owners"),
    ({"section": "setup", "values": {"owners": ["a"] * 101}}, "owners"),
    ({"section": "setup", "values": {"note": "eleven char"}}, "note"),
    ({"section": "setup", "values": {"name_template": "from another section"}}, "name_template"),
])
def test_the_console_refuses_a_value_that_does_not_fit_before_it_reaches_the_tool(world, body, field):
    r = put(world, body)
    assert r.status_code == 422 and field in r.json()["fields"]
    assert world["stub"].calls("PUT", "/v1/settings") == []


@pytest.mark.parametrize("body", [
    {"section": "nope", "values": {"x": 1}},
    {"section": "setup", "values": {}},
    {"section": "setup", "values": {"note": "a"}, "extra": 1},
    {"section": "setup", "values": {"note": "a"}, "base": 5},
    {"values": {"note": "a"}},
])
def test_a_save_that_is_not_one_section_is_refused_before_the_tool(world, body):
    assert put(world, body).status_code == 422
    assert world["stub"].calls("PUT", "/v1/settings") == []


def test_choice_may_be_empty_and_text_keeps_new_lines(world):
    assert put(world, {"section": "setup", "values": {"region": "", "note": "a\nb"}}).status_code == 200


def test_someone_else_saved_since_base_is_a_409_the_person_reads(world):
    world["stub"].rev = 5
    r = put(world, {"section": "naming", "values": {"name_template": "x"}, "base": "rev-1"})
    assert r.status_code == 409 and r.json()["error"] == "S3 buckets: Someone else saved since you read them."


def test_the_tools_own_problems_show_on_its_fields(world):
    world["stub"].scripted[("PUT", "/v1/settings")] = (422, {"message": "Check the owners.",
                                                              "problems": {"owners": "no such person: bo"}}, {})
    r = put(world, {"section": "setup", "values": {"owners": ["bo"]}})
    assert r.status_code == 422 and r.json() == {"error": "S3 buckets: Check the owners.",
                                                 "fields": {"owners": "no such person: bo"}}


def test_a_save_is_never_retried(world):
    world["stub"].scripted[("PUT", "/v1/settings")] = (503, {"message": "busy"}, {})
    put(world, {"section": "naming", "values": {"name_template": "x"}})
    assert len(world["stub"].calls("PUT", "/v1/settings")) == 1


def test_a_reader_cannot_save(world):
    assert put(world, {"section": "naming", "values": {"name_template": "x"}}, who="pat").status_code == 404
    assert world["stub"].calls("PUT", "/v1/settings") == []


# ------------------------------------------------------------ section 5: the settings description's limits

def _with_settings(settings: Any) -> dict[str, Any]:
    return {**doc_manifest(), "settings": settings}


def _section(key: str, n: int, start: int = 0) -> dict[str, Any]:
    return {"key": key, "label": key.title(), "fields": [{"key": f"f{start + i}", "label": "F", "kind": "toggle"}
                                                         for i in range(n)]}


@pytest.mark.parametrize("settings, ok, words", [
    ({"sections": [_section(f"s{i}", 1, i) for i in range(12)]}, True, ""),
    ({"sections": [_section(f"s{i}", 1, i) for i in range(13)]}, False, "at most 12 sections"),
    ({"sections": [_section("a", 40)]}, True, ""),
    ({"sections": [_section("a", 41)]}, False, "fields must be a list of 1 to 40"),
    ({"sections": [_section("a", 40), _section("b", 40, 40), _section("c", 40, 80)]}, True, ""),
    ({"sections": [_section("a", 40), _section("b", 40, 40), _section("c", 40, 80), _section("d", 1, 120)]},
     False, "at most 120 fields in all"),
    ({"sections": [_section("a", 1), _section("b", 1)]}, False, "used twice"),
    ({"sections": [{"key": "a", "label": "A", "fields": [{"key": "c", "label": "C", "kind": "choice"}]}]},
     False, "choices must be a list"),
    ({"sections": [{"key": "a", "label": "A", "fields": [{"key": "n", "label": "N", "kind": "number", "min": 5,
                                                          "default": 1}]}]}, False, "its default does not fit"),
    ({"sections": [{"key": "a", "label": "A", "fields": [{"key": "d", "label": "D", "kind": 5}]}]},
     False, "kind must be one of"),
])
def test_a_settings_description_is_checked_at_plug_in(world, settings, ok, words):
    world["stub"].manifest = _with_settings(settings)
    p = world["console"].state("stub")
    assert (p.state == "ok") is ok, p.reasons
    if not ok:
        assert any(words in r for r in p.reasons), p.reasons
