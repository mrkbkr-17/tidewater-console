"""Plug-in tokens and the helper's token: missing, unreadable, too open, not a token, and rotated (2026-12-17). Every token here is made up and lives in a temporary folder; no test prints one:
each failure is checked to leave the token out of the answer, the error and the log."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import socket
import threading
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import sample, secret_file
from tidewater_console.plugins import hooks
from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import NOT_SIGNED, Caller, PluginError, read_token
from tidewater_console.plugins.registry import Registry
from tidewater_console.secret_file import SecretFileError, read_owner_only
from tidewater_console.settings import SettingsError, read_secret_file, session_key

OLD = "made-up-old-token-" + "o" * 40
NEW = "made-up-new-token-" + "n" * 40
BASE = "http://lamps.test"
PEOPLE = {"sam": {"id": "sam", "name": "Sam Rivera", "roles": ["tidewater_admin"]}}
ROOT = hasattr(os, "geteuid") and os.geteuid() == 0


def put(path: Path, text: str | bytes, mode: int = 0o600) -> Path:
    """Write a made-up token file (in place) and set its mode."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_file() and not os.access(path, os.W_OK):  # a read-only token: made anew; else written in place
        path.unlink()
    if isinstance(text, bytes):
        path.write_bytes(text)
    else:
        path.write_text(text)
    os.chmod(path, mode)
    return path


def swap(path: Path, text: str) -> None:
    """Rotate as an installer should: a new owner-only file under a temporary name, renamed over the old one."""
    tmp = path.with_name(f".{path.name}.tmp")
    put(tmp, text + "\n")
    tmp.replace(path)


def signed_with(header: str, secret: str) -> bool:
    """Whether a person header carries a good signature with this secret (the tool's own check, short form)."""
    v, body, sig = header.split(".")
    want = base64.urlsafe_b64encode(hmac.new(secret.encode(), f"{v}.{body}".encode(), hashlib.sha256).digest())
    return hmac.compare_digest(want.rstrip(b"=").decode(), sig)


class Tool:
    """A made-up tool that checks the console's signature with the token it holds now; 401 when it does not match."""

    def __init__(self, secret: str) -> None:
        self.secret = secret
        self.calls: list[dict[str, Any]] = []
        self.manifest = sample.Lamps().manifest(BASE)

    def __call__(self, method, url, headers, body, timeout):
        path = urlsplit(url).path
        self.calls.append({"method": method, "path": path, "headers": dict(headers)})
        if path == "/v1/plugin.json":
            return 200, json.dumps(self.manifest).encode()
        h = headers.get("X-Tidewater-Person")
        if not h or not signed_with(h, self.secret):
            return 401, json.dumps({"message": "not signed"}).encode()
        return 200, json.dumps({"kind": "summary", "title": "Lamps", "blocks": [], "ok": True}).encode()

    def signed(self) -> list[dict[str, Any]]:
        return [c for c in self.calls if c["path"] != "/v1/plugin.json"]


@pytest.fixture()
def lab(tmp_path):
    tok = put(tmp_path / "tokens" / "lamps.token", OLD + "\n")
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    (folder / "lamps.json").write_text(json.dumps({"id": "lamps", "base_url": BASE, "token_file": str(tok)}))
    tool = Tool(OLD)
    caller = Caller(tool, timeout=1)
    reg = Registry(folder, caller.fetch_manifest)
    app = FastAPI()
    app.include_router(build_router(reg, caller, lambda r: PEOPLE.get(r.headers.get("x-test-person", ""))))
    hooks.register_before_apply(None)
    yield {"tool": tool, "caller": caller, "tok": tok, "client": TestClient(app), "tmp": tmp_path,
           "reg": {"id": "lamps", "base_url": BASE, "manifest": "/v1/plugin.json", "token_file": str(tok)}}
    hooks.register_before_apply(None)


def call(lab) -> Any:
    return lab["caller"].call(lab["reg"], "GET", "/v1/status", PEOPLE["sam"])


def page(lab) -> Any:
    return lab["client"].get("/api/v1/plugins/lamps/pages/lamps", headers={"x-test-person": "sam"})


def never_shown(*texts: str) -> None:
    for t in texts:
        assert OLD not in t and NEW not in t


# ------------------------------------------------------------ the one reader: what it accepts and refuses

def test_an_owner_only_token_is_read_and_its_ends_trimmed(tmp_path):
    for mode in (0o600, 0o400, 0o700):
        assert read_owner_only(put(tmp_path / "t", "  " + OLD + "\r\n", mode)) == OLD


def test_a_symbolic_link_to_an_owner_only_file_is_followed(tmp_path):
    real = put(tmp_path / "real.token", OLD)
    (tmp_path / "link.token").symlink_to(real)
    assert read_owner_only(tmp_path / "link.token") == OLD


@pytest.mark.parametrize("make, kind", [
    (lambda d: d / "nothing.token", "missing"),
    (lambda d: (d / "dangling.token").symlink_to(d / "gone") or d / "dangling.token", "missing"),
    (lambda d: (d / "folder.token").mkdir() or d / "folder.token", "not_file"),
    (lambda d: Path("/dev/null"), "not_file"),
    (lambda d: os.mkfifo(d / "pipe.token", 0o600) or d / "pipe.token", "not_file"),
    (lambda d: (d / "a").symlink_to(d / "b") or (d / "b").symlink_to(d / "a") or d / "a", "unreadable"),
    (lambda d: put(d / "big.token", "x" * (secret_file.MAX_BYTES + 1)), "too_large"),
    (lambda d: put(d / "bin.token", b"\xff\xfe" + b"z" * 40), "not_text"),
])
def test_what_is_not_a_token_file_is_refused_by_kind(tmp_path, make, kind):
    with pytest.raises(SecretFileError) as e:
        read_owner_only(make(tmp_path))
    assert e.value.kind == kind and kind in secret_file.WORDS


def test_a_pipe_is_refused_at_once_not_waited_on(tmp_path):
    """Old code: stat said 600, then read_text waited for a writer that never came, holding the request for ever."""
    os.mkfifo(tmp_path / "pipe.token", 0o600)
    out: dict[str, Any] = {}
    t = threading.Thread(target=lambda: out.setdefault("e", pytest.raises(PluginError, read_token,
                                                                          str(tmp_path / "pipe.token"))), daemon=True)
    t.start()
    t.join(3)
    assert not t.is_alive() and out["e"].value.plain == "its token file is not a file"


@pytest.mark.parametrize("mode", [0o640, 0o620, 0o610, 0o604, 0o602, 0o601, 0o660, 0o644, 0o666, 0o700 | 0o070])
def test_any_bit_for_group_or_others_is_too_open(tmp_path, mode):
    with pytest.raises(SecretFileError) as e:
        read_owner_only(put(tmp_path / "t", OLD, mode))
    assert e.value.kind == "too_open"


@pytest.mark.skipif(ROOT, reason="root reads any file")
def test_a_file_the_owner_cannot_read_or_reach_is_unreadable(tmp_path):
    with pytest.raises(SecretFileError) as e:
        read_owner_only(put(tmp_path / "t", OLD, 0o000))
    assert e.value.kind == "unreadable"
    shut = tmp_path / "shut"
    put(shut / "t", OLD)
    os.chmod(shut, 0o000)
    try:
        with pytest.raises(SecretFileError) as e:
            read_owner_only(shut / "t")
        assert e.value.kind == "unreadable"
    finally:
        os.chmod(shut, 0o700)


def test_a_read_that_fails_part_way_is_unreadable(tmp_path, monkeypatch):
    p = put(tmp_path / "t", OLD)

    def broken(fd, n):
        raise OSError(5, "I/O error")
    monkeypatch.setattr(secret_file.os, "read", broken)
    with pytest.raises(SecretFileError) as e:
        read_owner_only(p)
    assert e.value.kind == "unreadable"


def test_a_file_that_grows_after_it_is_opened_is_still_too_large(tmp_path, monkeypatch):
    p = put(tmp_path / "t", OLD)
    monkeypatch.setattr(secret_file.os, "read", lambda fd, n: b"x" * n)
    with pytest.raises(SecretFileError) as e:
        read_owner_only(p)
    assert e.value.kind == "too_large"


# ------------------------------------------------------------ a plug-in's token: refused before anything is sent

@pytest.mark.parametrize("make, words", [
    (lambda t: t.unlink(), "its token file is not there"),
    (lambda t: t.unlink() or t.mkdir(), "its token file is not a file"),
    (lambda t: t.unlink() or os.mkfifo(t, 0o600), "its token file is not a file"),
    (lambda t: os.chmod(t, 0o640), "its token file can be read by others (it must be readable by its owner only"),
    (lambda t: os.chmod(t, 0o604), "its token file can be read by others"),
    (lambda t: put(t, b"\xc3\x28" * 30), "its token file does not hold text"),
    (lambda t: put(t, OLD * 200), "its token file is too large to hold a token"),
    (lambda t: put(t, ""), "its token is too short (at least 32 characters)"),
    (lambda t: put(t, "   \n\n"), "its token is too short"),
    (lambda t: put(t, "z" * 31), "its token is too short"),
])
def test_a_bad_token_file_stops_the_call_in_plain_words_and_nothing_is_sent(lab, caplog, make, words):
    make(lab["tok"])
    with caplog.at_level(logging.DEBUG):
        with pytest.raises(PluginError) as e:
            call(lab)
        r = page(lab)
    assert e.value.status == 502 and e.value.plain.startswith(words) and e.value.__cause__ is None
    assert r.status_code == 502 and r.json()["error"].startswith("Lamps (sample): " + words)
    assert lab["tool"].signed() == []
    never_shown(str(e.value), r.text, caplog.text)


@pytest.mark.skipif(ROOT, reason="root reads any file")
def test_a_token_file_the_console_cannot_read_says_so(lab):
    os.chmod(lab["tok"], 0o000)
    r = page(lab)
    assert r.status_code == 502 and r.json()["error"] == "Lamps (sample): its token file cannot be read"
    assert lab["tool"].signed() == []


def test_thirty_two_characters_is_enough(lab):
    put(lab["tok"], "z" * 32)
    lab["tool"].secret = "z" * 32
    assert call(lab)["ok"] is True


def test_the_manifest_needs_no_token_so_a_bad_token_file_leaves_the_tool_plugged_in(lab):
    lab["tok"].unlink()
    r = lab["client"].get("/api/v1/plugins", headers={"x-test-person": "sam"})
    assert r.status_code == 200 and [p["id"] for p in r.json()["plugins"]] == ["lamps"]
    assert page(lab).status_code == 502


# ------------------------------------------------------------ a plug-in's token rotated

def test_a_token_rotated_by_rename_counts_from_the_next_call(lab):
    assert call(lab)["ok"] is True and signed_with(lab["tool"].signed()[-1]["headers"]["X-Tidewater-Person"], OLD)
    swap(lab["tok"], NEW)
    lab["tool"].secret = NEW
    assert call(lab)["ok"] is True
    last = lab["tool"].signed()[-1]["headers"]["X-Tidewater-Person"]
    assert signed_with(last, NEW) and not signed_with(last, OLD)


def test_a_token_rewritten_in_place_counts_from_the_next_call(lab):
    assert call(lab)["ok"] is True
    put(lab["tok"], NEW + "\n")
    lab["tool"].secret = NEW
    assert page(lab).status_code == 200


def test_when_only_one_side_has_rotated_the_tool_refuses_in_plain_words_not_sign_in_again(lab, caplog):
    lab["tool"].secret = NEW  # the tool has the new token; the console's file still holds the old one
    with caplog.at_level(logging.DEBUG):
        r = page(lab)
    assert r.status_code == 502 and r.json()["error"] == f"Lamps (sample): {NOT_SIGNED}"
    swap(lab["tok"], NEW)
    assert page(lab).status_code == 200
    never_shown(r.text, caplog.text)


def test_mid_rotation_an_empty_or_missing_file_refuses_then_the_new_token_works(lab):
    put(lab["tok"], "")  # an installer that writes in place, caught half-way
    assert "too short" in page(lab).json()["error"]
    lab["tok"].unlink()  # or one that removes before it writes
    assert "is not there" in page(lab).json()["error"]
    assert lab["tool"].signed() == []
    swap(lab["tok"], NEW)
    lab["tool"].secret = NEW
    assert page(lab).status_code == 200


def test_a_rotated_token_that_is_too_open_is_refused_not_used(lab):
    tmp = put(lab["tok"].with_name("loose"), NEW, 0o644)
    tmp.replace(lab["tok"])
    lab["tool"].secret = NEW
    r = page(lab)
    assert r.status_code == 502 and "can be read by others" in r.json()["error"] and lab["tool"].signed() == []


# ------------------------------------------------------------ the console's own secrets use the same reader

@pytest.mark.parametrize("make, words", [
    (lambda p: p.mkdir(), "is not a file"),
    (lambda p: os.mkfifo(p, 0o600), "is not a file"),
    (lambda p: put(p, b"\xff" * 64), "does not hold text"),
    (lambda p: put(p, "k" * 64, 0o640), "can be read by others"),
    (lambda p: put(p, "k" * 10), "is too short"),
])
def test_the_session_key_file_in_plain_words(tmp_path, make, words):
    p = tmp_path / "session.key"
    make(p)
    with pytest.raises(SettingsError, match=words) as e:
        session_key(str(p))
    assert "k" * 10 not in str(e.value)


def test_a_client_secret_that_is_not_text_or_too_large(tmp_path):
    with pytest.raises(SettingsError, match="does not hold text"):
        read_secret_file(str(put(tmp_path / "s", b"\xff" * 40)), "The client secret")
    with pytest.raises(SettingsError, match="too large"):
        read_secret_file(str(put(tmp_path / "s", "s" * 5000)), "The client secret")


def test_no_socket_is_opened_by_a_refused_plugin_call(lab, monkeypatch):
    """Belt and braces: with the token refused, not even a connection is tried."""
    lab["tok"].unlink()

    def no(*a, **k):
        raise AssertionError("a connection was tried")
    monkeypatch.setattr(socket, "create_connection", no)
    with pytest.raises(PluginError):
        Caller(timeout=1).call(lab["reg"], "GET", "/v1/status", PEOPLE["sam"])
