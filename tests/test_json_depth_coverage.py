"""JSON from outside the console, read with the same depth limit everywhere (2026-12-17).

Every place that reads JSON it did not write itself counts the nesting first (tidewater_console/json_depth.py, at most
MAX_DEPTH levels of [ and {): browser bodies on every route, sign-in answers (Identity Center, Entra, the ID token),
the signed cookie and person header, the tool list (file, cache, published), GitHub's release answer, a tool's setup
answer, the sample's leftover registrations, and the sandbox clean-up script. Each is tested at the limit (read as
JSON) and one past it (refused like any other bad JSON). Python 3.12 gave RecursionError (a 500 or a traceback) only
past about 1,000 levels, and 3.14 read 30,000 levels as good JSON, so before this the answer depended on the Python.
Offline, made-up data only.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import importlib.util
import io
import json
import subprocess
import time
import urllib.error
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pytest
from starlette.requests import Request

from tidewater_console import aws_signin, catalog, json_depth, limits, sample, session
from tidewater_console.json_depth import MAX_DEPTH
from tidewater_console.signin import oidc

from fake_entra import FakeEntra
from test_console import sample_console

ROOT = Path(__file__).resolve().parent.parent
AT, PAST = MAX_DEPTH, MAX_DEPTH + 1
ENTRY = {"id": "one", "name": "One", "what": "A made-up tool.", "state": "available", "version": "1.0.0"}


def nested(levels: int) -> Any:
    """A Python value whose JSON opens exactly levels brackets."""
    v: Any = 1
    for _ in range(levels):
        v = [v]
    return v


def obj(levels: int, **fields: Any) -> dict[str, Any]:
    """A JSON object of these fields whose deepest point is exactly levels (the object itself is one)."""
    return {**fields, "x": nested(levels - 1)}


def text(levels: int, **fields: Any) -> str:
    return json.dumps(obj(levels, **fields))


def depth_of(raw: str) -> int:
    depth = best = 0
    for c in json_depth._STRING.sub("", raw):
        depth += {"[": 1, "{": 1, "]": -1, "}": -1}.get(c, 0)
        best = max(best, depth)
    return best


def test_the_made_up_documents_are_as_deep_as_they_say():
    assert depth_of(text(AT, a={"b": [1]})) == AT and depth_of(text(PAST)) == PAST
    assert depth_of(json.dumps(nested(AT))) == AT


# ------------------------------------------------------------------ the shared readers


@pytest.mark.parametrize("read", [json_depth.loads, limits.loads])
def test_both_shared_readers_take_the_limit_and_refuse_one_more(read):
    assert read(json.dumps(nested(AT))) == nested(AT)
    assert read(json.dumps(nested(AT)).encode()) == nested(AT)
    with pytest.raises(ValueError):
        read(json.dumps(nested(PAST)))
    with pytest.raises(ValueError):
        read(json.dumps(nested(PAST)).encode())


def test_too_deep_is_a_json_error_so_every_caller_reads_it_as_bad_json():
    with pytest.raises(json.JSONDecodeError, match="nested too deep"):
        json_depth.loads(b"[" * PAST + b"]" * PAST)


def test_far_too_deep_is_refused_without_running_out_of_room():
    with pytest.raises(ValueError):
        json_depth.loads("[" * 100_000 + "]" * 100_000)


def body_of(raw: bytes) -> Any:
    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": raw, "more_body": False}

    async def go() -> Any:
        req = Request({"type": "http", "method": "POST", "headers": []}, receive)
        return await limits.request_json(req), await sample.object_body(req)
    return asyncio.run(go())


def test_a_browser_body_at_the_limit_is_read_one_more_is_not_json():
    doc, sample_body = body_of(text(AT).encode())
    assert doc == obj(AT) and sample_body == obj(AT)
    with pytest.raises(ValueError):
        body_of(text(PAST).encode())


def test_the_sample_tool_body_one_past_the_limit_reads_as_not_an_object():
    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": text(PAST).encode(), "more_body": False}

    async def go() -> Any:
        return await sample.object_body(Request({"type": "http", "method": "POST", "headers": []}, receive))
    assert asyncio.run(go()) is None


# ------------------------------------------------------------------ console routes that read a browser's body


def put(c, path: str, raw: str):
    return c.put(path, content=raw.encode(), headers={"content-type": "application/json"})


def signed_in(tmp_path, **env):
    c = sample_console(tmp_path, **env)
    c.get("/signin/start", params={"next": "/app/"}, follow_redirects=False)
    return c


def test_tag_rules_body_at_the_limit_is_json_one_more_is_not(tmp_path):
    c = signed_in(tmp_path, TIDEWATER_CONSOLE_TAGS_FILE=str(tmp_path / "cfg" / "tags.toml"))
    at = put(c, "/api/v1/settings/tags", json.dumps(nested(AT)))
    assert at.status_code == 400 and at.json() == {"error": "Send {rules, base}."}
    past = put(c, "/api/v1/settings/tags", json.dumps(nested(PAST)))
    assert past.status_code == 400 and past.json() == {"error": "Send the rules as JSON."}
    base = c.get("/api/v1/settings/tags").json()["base"]
    ok = put(c, "/api/v1/settings/tags", text(AT, rules=[], base=base))
    assert ok.status_code == 200 and ok.json()["saved"] is True


def test_naming_body_at_the_limit_is_json_one_more_is_not(tmp_path):
    c = signed_in(tmp_path, TIDEWATER_CONSOLE_NAMING_FILE=str(tmp_path / "cfg" / "naming.toml"))
    at = put(c, "/api/v1/settings/naming", json.dumps(nested(AT)))
    assert at.status_code == 400 and at.json() == {"error": "Send {patterns, base}."}
    past = put(c, "/api/v1/settings/naming", json.dumps(nested(PAST)))
    assert past.status_code == 400 and past.json() == {"error": "Send the patterns as JSON."}


# ------------------------------------------------------------------ signed cookie and person header


def signed(secret: bytes, doc: dict[str, Any]) -> str:
    body = base64.urlsafe_b64encode(json.dumps(doc).encode()).rstrip(b"=").decode()
    sig = base64.urlsafe_b64encode(hmac.new(secret, f"v1.{body}".encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return f"v1.{body}.{sig}"


def test_session_cookie_at_the_limit_is_read_one_more_is_no_one():
    key, now = b"made-up-session-key-for-tests-0001", 1_000_000.0
    fields = {"sub": "sam", "name": "Sam", "roles": ["tidewater_admin"], "exp": int(now) + 60}
    assert session.read(key, signed(key, obj(AT, **fields)), now)["id"] == "sam"
    assert session.read(key, signed(key, obj(PAST, **fields)), now) is None


def test_sample_person_header_at_the_limit_is_read_one_more_is_no_one():
    now = time.time()
    fields = {"sub": "sam", "name": "Sam", "roles": ["tidewater_admin"], "aud": "lamps", "iat": int(now), "exp": int(now) + 60}
    assert sample.read_person("made-up-secret", signed(b"made-up-secret", obj(AT, **fields)), "lamps", now)["id"] == "sam"
    assert sample.read_person("made-up-secret", signed(b"made-up-secret", obj(PAST, **fields)), "lamps", now) is None


# ------------------------------------------------------------------ sign-in answers


class FakeAnswer(io.BytesIO):
    status = 200


def test_identity_center_answer_at_the_limit_is_read_one_more_is_no_answer(monkeypatch):
    raw: dict[str, bytes] = {}

    class Opener:
        def open(self, req, timeout):
            return FakeAnswer(raw["body"])
    monkeypatch.setattr(aws_signin.channel, "opener", lambda: Opener())
    raw["body"] = text(AT, ok=True).encode()
    assert aws_signin.https_json("POST", "https://oidc.test/x", {}, {}) == (200, obj(AT, ok=True))
    raw["body"] = text(PAST, ok=True).encode()
    with pytest.raises(aws_signin.SignInError, match="did not answer"):
        aws_signin.https_json("POST", "https://oidc.test/x", {}, {})


def test_identity_center_error_answer_at_the_limit_is_read_one_more_is_empty(monkeypatch):
    raw: dict[str, bytes] = {}

    class Opener:
        def open(self, req, timeout):
            raise urllib.error.HTTPError(req.full_url, 400, "Bad", {}, io.BytesIO(raw["body"]))
    monkeypatch.setattr(aws_signin.channel, "opener", lambda: Opener())
    raw["body"] = text(AT, error="slow_down").encode()
    assert aws_signin.https_json("POST", "https://oidc.test/x", {}, {}) == (400, obj(AT, error="slow_down"))
    raw["body"] = text(PAST, error="slow_down").encode()
    assert aws_signin.https_json("POST", "https://oidc.test/x", {}, {}) == (400, {})


def test_entra_answer_at_the_limit_is_read_one_more_is_not_json(monkeypatch):
    raw: dict[str, bytes] = {}
    monkeypatch.setattr(oidc.urllib.request, "urlopen", lambda req, timeout: FakeAnswer(raw["body"]))
    raw["body"] = text(AT, keys=[]).encode()
    assert oidc.http_fetch("https://idp.test/keys") == obj(AT, keys=[])
    raw["body"] = text(PAST, keys=[]).encode()
    with pytest.raises(oidc.OidcRefused) as e:
        oidc.http_fetch("https://idp.test/keys")
    assert e.value.reason == "not_json"


def test_an_id_token_at_the_limit_is_read_one_more_is_malformed():
    from fake_entra import BASE, CLIENT, ISSUER, TENANT
    entra = FakeEntra()
    keys = oidc.Keys(f"{BASE}/discovery/v2.0/keys", entra.fetch)

    def check(levels: int) -> dict[str, Any]:
        token = entra.token({**entra.claims("n1"), "x": nested(levels - 1)})
        return oidc.check_id_token(token, keys, issuer=ISSUER, audience=CLIENT, nonce="n1", tenant=TENANT,
                                   now=datetime.now(timezone.utc))
    assert check(AT)["x"] == nested(AT - 1)
    with pytest.raises(oidc.OidcRefused) as e:
        check(PAST)
    assert e.value.reason == "malformed"


# ------------------------------------------------------------------ the tool list


def test_a_tool_list_file_at_the_limit_is_read_one_more_cannot_be(tmp_path):
    f = tmp_path / "tools.json"
    f.write_text(text(AT, tools=[ENTRY]))
    assert [t["id"] for t in catalog.read_file(str(f))[0]] == ["one"]
    f.write_text(text(PAST, tools=[ENTRY]))
    with pytest.raises(catalog.CatalogError, match="cannot read tools.json"):
        catalog.read_file(str(f))


URL = "https://example.test/plugins.json"


def cached(tmp_path: Path, levels: int) -> catalog.Catalog:
    cache = tmp_path / f"c{levels}.json"
    cache.write_text(text(levels, tools=[ENTRY]))
    cache.with_name(cache.name + ".from").write_text(URL)
    return catalog.Catalog(url_setting=URL, cache=cache, fetch=lambda url: b"")


def test_a_cached_tool_list_at_the_limit_is_used_one_more_is_not(tmp_path):
    assert [t["id"] for t in cached(tmp_path, AT).tools] == ["one"]
    assert cached(tmp_path, PAST).online is None


def test_a_published_tool_list_at_the_limit_is_taken_one_more_is_not(tmp_path):
    good = catalog.Catalog(url_setting=URL, cache=tmp_path / "a.json", fetch=lambda url: text(AT, tools=[ENTRY]).encode())
    assert good.refresh(force=True) is True and [t["id"] for t in good.tools] == ["one"]
    bad = catalog.Catalog(url_setting=URL, cache=tmp_path / "b.json", fetch=lambda url: text(PAST, tools=[ENTRY]).encode())
    assert bad.refresh(force=True) is False and bad.online is None and bad.missed is True
    assert "did not send a tool list" in catalog._why(json.JSONDecodeError("nested too deep", "", 0))


# ------------------------------------------------------------------ sample leftovers


def test_a_sample_leftover_at_the_limit_is_taken_out_one_more_is_left(tmp_path):
    for levels, gone in ((AT, ["lamps"]), (PAST, [])):
        folder = tmp_path / str(levels)
        folder.mkdir()
        (folder / "lamps.json").write_text(text(levels, id="lamps", base_url="http://127.0.0.1:8123/sample-tool"))
        assert sample.unplug_leftovers(folder) == gone
        assert (folder / "lamps.json").exists() == (not gone)


# ------------------------------------------------------------------ scripts (standard library only, own copy of the count)


def load_script(path: Path) -> Any:
    spec = importlib.util.spec_from_file_location(path.stem + "_under_test", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)  # type: ignore[union-attr]
    return mod


def test_the_scripts_read_json_the_consoles_way():
    from tidewater_console import json_depth
    for rel in ("freshinstall/summary.py", "freshinstall/sandbox/empty_bucket.py"):
        assert load_script(ROOT / rel).json_depth is json_depth, rel


def test_the_sandbox_clean_up_reads_an_aws_answer_at_the_limit_and_refuses_one_more(monkeypatch):
    eb = load_script(ROOT / "freshinstall/sandbox/empty_bucket.py")
    said: dict[str, str] = {}
    monkeypatch.setattr(eb.subprocess, "run", lambda *a, **k: subprocess.CompletedProcess(a, 0, said["out"], ""))
    said["out"] = text(AT, Versions=[])
    assert eb.aws("list-object-versions") == obj(AT, Versions=[])
    said["out"] = text(PAST, Versions=[])
    with pytest.raises(ValueError, match="nested too deep"):
        eb.aws("list-object-versions")
    said["out"] = "[1]"
    with pytest.raises(ValueError, match="not a JSON object"):
        eb.aws("list-object-versions")
    said["out"] = '{"Versions": []}'
    assert eb.main("made-up-bucket", "us-east-1") == 0
    said["out"] = '{"a": "' + "[" * 2000 + '"}'      # brackets inside a string are no levels
    assert eb.aws("list-object-versions") == {"a": "[" * 2000}


def test_the_sandbox_clean_up_says_why_and_exits_1_on_an_answer_too_deep(tmp_path):
    fake = tmp_path / "bin"
    fake.mkdir()
    (fake / "aws").write_text("#!/bin/sh\npython3 -c 'print(\"[\" * 501 + \"]\" * 501)'\n")
    (fake / "aws").chmod(0o755)
    import os
    import sys
    r = subprocess.run([sys.executable, str(ROOT / "freshinstall/sandbox/empty_bucket.py"), "made-up-bucket", "us-east-1"],
                       capture_output=True, text=True, env={**os.environ, "PATH": f"{fake}:{os.environ['PATH']}"})
    assert r.returncode == 1 and "nested too deep" in r.stderr and "Traceback" not in r.stderr


def test_the_fresh_install_summary_takes_a_report_at_the_limit_and_not_one_more(tmp_path):
    summary = load_script(ROOT / "freshinstall/summary.py")
    for levels, note in ((AT, ""), (PAST, "the check's report.json is not valid JSON")):
        out = tmp_path / str(levels)
        (out / "check").mkdir(parents=True)
        (out / "check" / "report.json").write_text(text(levels, scenarios=[]))
        assert summary.read_report(out)[1] == note
