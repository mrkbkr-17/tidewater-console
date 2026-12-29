"""The page kind "files" and the calls behind its buttons (docs/console-plugins.md section 4, "Files"): the console says it
draws the kind, passes the pieces of an upload on as they came and nothing else, and falls back to the tool's older page while
it cannot sign a person in to AWS. A made-up tool, offline."""

from __future__ import annotations

import base64
import hashlib
import json
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from test_console import sample_console
from test_plugins import PEOPLE, TOKEN, register, token_file
from tidewater_console import errors, limits, sample
from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import DRAWS_HEADER, PERSON_HEADER, Caller, PluginError
from tidewater_console.plugins.registry import Registry

FILES = {"contract": "v1", "kind": "files", "title": "Files in canal-logs", "bucket": "canal-logs", "prefix": "",
         "sign_in": {"state": "example", "line": "Example data."}, "rows": []}
OLD = {"contract": "v1", "kind": "detail", "title": "Files in canal-logs", "facts": []}
PART = "/api/v1/plugins/lamps/files/upload/part"


class Tool:
    """Answers the manifest as the sample tool does, and the files calls as told; keeps what it was sent."""

    def __init__(self) -> None:
        app = FastAPI()
        app.include_router(sample.tool_router(sample.Lamps(), TOKEN, "http://lamps.test"))
        self.lamps = TestClient(app)
        self.state = "example"
        self.answer: tuple[int, object] = (200, {"status": "ok"})
        self.got: list[tuple[str, str, dict[str, str], bytes | None]] = []

    def __call__(self, method, url, headers, body, timeout):
        parts = urlsplit(url)
        if parts.path == "/v1/plugin.json":
            r = self.lamps.get(parts.path)
            return r.status_code, r.content
        self.got.append((method, url, headers, body))
        if parts.path.startswith("/v1/pages/"):
            draws = headers.get(DRAWS_HEADER) == "files"
            return 200, json.dumps({**FILES, "sign_in": {"state": self.state}} if draws else OLD).encode()
        if isinstance(self.answer[1], Exception):
            raise self.answer[1]
        return self.answer[0], json.dumps(self.answer[1]).encode()


@pytest.fixture()
def tool():
    return Tool()


@pytest.fixture()
def console(tmp_path, tool):
    folder = tmp_path / "plugins.d"
    register(folder, token_file(tmp_path))
    caller = Caller(tool)
    registry = Registry(folder, caller.fetch_manifest)
    app = FastAPI()
    app.include_router(build_router(registry, caller, lambda request: PEOPLE.get(request.headers.get("x-test-person", ""))))
    return TestClient(app, headers={"x-test-person": "sam"})


def test_the_console_says_it_draws_files_and_hands_the_page_on(console, tool):
    r = console.get("/api/v1/plugins/lamps/pages/buckets/canal-logs/files?prefix=a/")
    assert r.status_code == 200 and r.json()["kind"] == "files"
    assert len(tool.got) == 1 and tool.got[0][2][DRAWS_HEADER] == "files"


def test_a_page_that_waits_for_an_aws_sign_in_is_asked_for_without_its_buttons(console, tool):
    tool.state = "needed"
    r = console.get("/api/v1/plugins/lamps/pages/buckets/canal-logs/files")
    assert r.json()["kind"] == "detail"
    assert [DRAWS_HEADER in h for _, _, h, _ in tool.got] == [True, False]


@pytest.mark.parametrize("call", ["download", "upload/start", "upload/finish", "upload/stop"])
def test_each_button_calls_its_own_address_signed(console, tool, call):
    r = console.post(f"/api/v1/plugins/lamps/files/{call}", json={"bucket": "canal-logs", "key": "a.txt"})
    assert r.status_code == 200 and r.json() == {"status": "ok"}
    method, url, headers, body = tool.got[0]
    assert (method, urlsplit(url).path) == ("POST", f"/v1/files/{call}") and headers[PERSON_HEADER]
    assert json.loads(body) == {"bucket": "canal-logs", "key": "a.txt"}


def test_no_other_files_address_reaches_the_tool(console, tool):
    for call in ("delete", "upload", "upload/part", "upload/start/x", "..%2fapply"):
        assert console.post(f"/api/v1/plugins/lamps/files/{call}", json={}).status_code in (404, 405), call
    assert tool.got == []


def test_a_piece_goes_on_byte_for_byte_with_its_checksum(console, tool):
    piece = bytes(range(256)) * 5000  # over the 1 MB of every other request
    given = base64.b64encode(hashlib.sha256(piece).digest()).decode()
    tool.answer = (200, {"status": "sent", "part": 2})
    r = console.put(PART, params={"bucket": "canal-logs", "key": "é b.txt", "upload": "u/1+=", "part": "2", "other": "x"},
                    content=piece, headers={"X-Tidewater-Sha256": given, "X-Tidewater-Aws-Sign-In": "v1.made-up"})
    assert r.status_code == 200 and r.json()["status"] == "sent"
    method, url, headers, body = tool.got[0]
    assert method == "PUT" and body == piece and headers["X-Tidewater-Sha256"] == given
    assert headers["Content-Type"] == "application/octet-stream" and "X-Tidewater-Aws-Sign-In" not in headers
    assert parse_qs(urlsplit(url).query) == {"bucket": ["canal-logs"], "key": ["é b.txt"], "upload": ["u/1+="], "part": ["2"]}


def test_an_empty_piece_or_an_odd_checksum_stays_here(console, tool):
    assert console.put(PART, content=b"").status_code == 422
    assert console.put(PART, content=b"x", headers={"X-Tidewater-Sha256": "no"}).status_code == 422
    assert tool.got == []


def test_a_tools_refusal_and_silence_are_said_in_words(console, tool):
    tool.answer = (409, {"status": "error", "message": "Not all of the file arrived."})
    r = console.post("/api/v1/plugins/lamps/files/upload/finish", json={})
    assert r.status_code == 409 and r.json()["error"].endswith("Not all of the file arrived.")
    tool.answer = (0, PluginError(502, "it did not answer"))
    r = console.post("/api/v1/plugins/lamps/files/upload/finish", json={})
    assert r.status_code == 502 and "look at the list of files" in r.json()["error"]
    tool.answer = (200, ["odd"])
    assert console.post("/api/v1/plugins/lamps/files/download", json={}).status_code == 502


def test_only_people_who_see_the_tool_reach_its_files(console, tool):
    r = console.post("/api/v1/plugins/lamps/files/download", json={}, headers={"x-test-person": ""})
    assert r.status_code == 401
    assert console.put(PART, content=b"x", headers={"x-test-person": ""}).status_code == 401
    assert tool.got == []


# ------------------------------------------------------------------ the whole console: how much one piece may be


def test_a_piece_may_be_8_mb_and_nothing_else_may(tmp_path):
    c = sample_console(tmp_path)
    signed_out = c.put(PART, content=b"x" * 2_000_000)
    assert signed_out.status_code == 401 and signed_out.json() == {"error": "Sign in first."}  # as every other address
    c.get("/signin/start")
    # Let in, the piece reaches the sample tool, which has no files and refuses it in its own name; one byte more never does.
    let_in = c.put(PART, content=b"x" * limits.MAX_PIECE)
    assert let_in.json()["error"].startswith("Lamps")
    over = c.put(PART, content=b"x" * (limits.MAX_PIECE + 1))
    assert over.status_code == 413 and over.json()["error"] == errors.words(413)
    assert c.post(PART, content=b"x" * 2_000_000).status_code == 413
    assert c.post("/api/v1/plugins/lamps/files/upload/start", content=b"x" * 2_000_000).status_code == 413


def test_too_many_pieces_at_once_are_told_to_wait(tmp_path, monkeypatch):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    monkeypatch.setattr(limits, "MAX_PIECES", 0)
    r = c.put(PART, content=b"x")
    assert r.status_code == 429 and r.headers["retry-after"]
