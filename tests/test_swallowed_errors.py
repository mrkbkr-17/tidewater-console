"""Errors that used to be caught and dropped with no word.

Each place now either says it (to the person, or one line in the log with the kind of failure and never its message), or
keeps its silence with a comment at the place and a test here that shows why silence is right. Offline: made-up tools,
names and keys.
"""

from __future__ import annotations

import json
import logging

import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from test_catalog import S3, published
from test_health import lab  # noqa: F401  (lab is a fixture)
from test_live_parts import close_at_once  # noqa: F401  (close_at_once is a fixture)
from test_many_tools import PAGE, lines, together

from tidewater_console import base64url, catalog, sample, update_prefs
from tidewater_console.plugins import api, client
from tidewater_console.plugins.registry import Registry
from tidewater_console.signin import oidc
from datetime import datetime, timezone

SECRET_WORDS = "the made-up value 4417 that must never reach a log"


# ------------------------------------------------------------ said in the log now

def test_a_fault_in_the_consoles_own_read_of_one_tool_is_one_log_line(lab, monkeypatch, caplog):
    """Needs you goes on without that tool, as before; the log now names the tool and the kind of failure."""
    lab["tools"]("lamps")
    real = client.Caller.call

    def call(self, reg, method, path, *a, **kw):
        if path == "/v1/needs":
            raise RuntimeError(SECRET_WORDS)
        return real(self, reg, method, path, *a, **kw)
    monkeypatch.setattr(client.Caller, "call", call)
    with caplog.at_level(logging.ERROR, logger="tidewater_console.plugins"):
        r = lab["console"].ask("GET", "/api/v1/plugins/needs")
    assert r.status_code == 200 and SECRET_WORDS not in r.text
    assert "reading lamps failed (RuntimeError)" in caplog.text and SECRET_WORDS not in caplog.text


def test_a_page_read_together_that_breaks_is_one_log_line_and_no_answer_line(lab, monkeypatch, caplog):
    """The browser asks for the missing page on its own (web/src/lib/together.ts), so no line is right; the log says it."""
    for t in lab["tools"]("yard-01", "yard-02"):
        t.scripted[("GET", PAGE)] = (200, {"contract": "v1", "kind": "list", "title": t.pid, "rows": []}, {})
    real = api.unquote

    def unquote(text, *a, **kw):
        if text == "yard-02":
            raise RuntimeError(SECRET_WORDS)
        return real(text, *a, **kw)
    monkeypatch.setattr(api, "unquote", unquote)
    with caplog.at_level(logging.ERROR, logger="tidewater_console.plugins"):
        got = lines(together(lab["console"], "yard-01/pages/buckets", "yard-02/pages/buckets"))
    assert list(got) == [0] and got[0]["status"] == 200
    assert "a page read together failed (RuntimeError)" in caplog.text and SECRET_WORDS not in caplog.text


def test_a_tool_list_that_cannot_be_kept_is_used_and_said(tmp_path, caplog):
    (tmp_path / "a-file").write_text("not a folder")
    c = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=tmp_path / "a-file" / "plugins.json",
                        fetch=lambda url: published([S3]))
    with caplog.at_level(logging.WARNING, logger="tidewater_console.catalog"):
        assert c.refresh() is True
    assert c.source == "published" and [t["id"] for t in c.tools] == ["s3"]
    assert "tool list not kept" in caplog.text and "fetched again after a restart" in caplog.text


def test_the_tool_list_check_goes_on_after_a_pass_that_breaks(monkeypatch, caplog):
    class Stop(BaseException):
        pass

    class Now:  # the loop, run here and not in a thread
        def __init__(self, target, **kw):
            self.target = target

        def start(self):
            self.target()
    naps = []

    def nap(seconds):
        naps.append(seconds)
        if len(naps) == 2:
            raise Stop

    def broken(url):
        raise RuntimeError(SECRET_WORDS)
    c = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=None, fetch=broken)
    monkeypatch.setattr(c, "refresh", lambda force=False: broken(""))
    monkeypatch.setattr(catalog.threading, "Thread", Now)
    monkeypatch.setattr(catalog.time, "sleep", nap)
    with caplog.at_level(logging.WARNING, logger="tidewater_console.catalog"), pytest.raises(Stop):
        c.start()
    assert len(naps) == 2   # the second pass came: the first did not end the loop
    assert caplog.text.count("tool list check failed (RuntimeError)") == 2 and SECRET_WORDS not in caplog.text


def _jwk(kid: str) -> dict[str, str]:
    numbers = rsa.generate_private_key(public_exponent=65537, key_size=2048).public_key().public_numbers()
    return {"kty": "RSA", "kid": kid, "n": base64url.encode(numbers.n.to_bytes(256, "big")), "e": base64url.encode(numbers.e.to_bytes(3, "big"))}


def test_a_signing_key_that_cannot_be_read_is_counted_in_the_log_and_the_others_work(caplog):
    doc = {"keys": [_jwk("good"), {"kty": "RSA", "kid": "no-numbers"}, {"kty": "RSA", "kid": "junk", "n": "!", "e": "AQAB"}]}
    keys = oidc.Keys("https://login.example.org/keys", lambda url, body: doc)
    now = datetime(2026, 12, 22, tzinfo=timezone.utc)
    with caplog.at_level(logging.WARNING, logger="tidewater_console.signin"):
        assert keys.get("good", now) is not None
    assert keys.get("no-numbers", now) is None and keys.get("junk", now) is None
    assert "2 of the identity provider's signing keys could not be read" in caplog.text
    caplog.clear()
    whole = oidc.Keys("https://login.example.org/keys", lambda url, body: {"keys": doc["keys"][:1]})
    with caplog.at_level(logging.WARNING, logger="tidewater_console.signin"):
        assert whole.get("good", now) is not None
    assert caplog.text == ""




# ------------------------------------------------------------ silence is right, and why

def test_cutting_off_a_call_that_has_ended_already_is_nothing(monkeypatch):
    """The deadline's timer can fire as the call ends: the socket is closed by then, and there is nothing to cut off."""
    import http.server
    import threading

    class Answer(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            body = b'{"ok": true}'
            self.send_response(200)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass
    server = http.server.HTTPServer(("127.0.0.1", 0), Answer)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    kept = []

    class Timer:
        def __init__(self, seconds, fn):
            kept.append(fn)

        def start(self):
            pass

        def cancel(self):
            pass
    monkeypatch.setattr(client.threading, "Timer", Timer)
    try:
        assert client.http_transport("GET", f"http://127.0.0.1:{server.server_address[1]}/v1/ok", {}, None, 2) == (200, b'{"ok": true}')
    finally:
        server.shutdown()
        server.server_close()
    [cut_off] = kept
    cut_off()   # the socket is closed: no error comes out, and the answer above was already given whole


def test_a_registration_file_gone_between_listing_and_looking_is_left_out_of_the_stamp(tmp_path):
    """So the stamp differs from the one before and the scan that follows says what is there now."""
    (tmp_path / "lamps.json").write_text("{}")
    reg = Registry(tmp_path, lambda r: {})
    here, gone = tmp_path / "lamps.json", tmp_path / "unplugged.json"
    stamp = reg._stamp_now([gone, here])
    assert [s[0] for s in stamp] == ["lamps.json"] and stamp == reg._stamp_now([here])
    gone.write_text("{}")
    assert reg._stamp_now([gone, here]) != stamp


def test_sample_leftovers_with_nothing_of_the_samples_to_take_out(tmp_path):
    """No file, a file that is not JSON, a file that is somebody else's: nothing is removed and nothing is wrong."""
    folder = tmp_path / "leftovers"
    folder.mkdir()
    assert sample.unplug_leftovers(folder) == []
    (folder / f"{sample.TOOL_ID}.json").write_text("{not json")
    (folder / "garden.json").write_text(json.dumps({"id": "garden", "base_url": "https://tools.example.org"}))
    assert sample.unplug_leftovers(folder) == []
    assert sorted(p.name for p in folder.iterdir()) == ["garden.json", f"{sample.TOOL_ID}.json"]


def test_update_choices_are_saved_even_when_their_copy_cannot_be(tmp_path, monkeypatch):
    """The copy is only what a damaged file falls back on; the choices themselves are in the file and read back."""
    path = tmp_path / "updates.json"
    real = update_prefs._put

    def put(p, choices):
        if p != path:
            raise PermissionError(13, "Permission denied")
        real(p, choices)
    monkeypatch.setattr(update_prefs, "_put", put)
    update_prefs.write(path, {"check": "off", "channel": "stable"})
    assert update_prefs.read(path) == ({"check": "off", "channel": "stable"}, "")
    assert not update_prefs._copy(path).exists()
