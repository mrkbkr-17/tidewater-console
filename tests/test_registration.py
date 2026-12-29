"""Plug-in registration with made-up tools: registration files in a temp
folder (odd, broken, too large, too many, unreadable), the address rules (loopback without a token, any other
machine with one), manifest addresses and keys, refusals in plain words, token files checked with the manifest,
and a made-up tool answering on loopback. Every tool, address and token here is made up; offline only."""

from __future__ import annotations

import copy
import http.server
import json
import os
import threading
from pathlib import Path
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import sample
from tidewater_console.plugins import registry
from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import Caller
from tidewater_console.plugins.registry import Registry, check_manifest, check_registration

TOKEN = "made-up-kettle-token-" + "k" * 40  # secret-check: made up
PEOPLE = {"pat": {"id": "pat", "name": "Pat Reader", "roles": ["reader"]},
          "sam": {"id": "sam", "name": "Sam Rivera", "roles": ["tidewater_admin"]}}


def manifest(pid: str = "kettles", **extra: Any) -> dict[str, Any]:
    """A made-up tool, Kettles: two tabs, a form, an agent and a Now line."""
    m = {"contract": "v1", "id": pid, "name": "Kettles (made up)", "version": "0.1.0",
         "tabs": [{"key": "overview", "label": "Overview", "page": {"kind": "summary", "source": "/v1/pages/overview"}},
                  {"key": "kettles", "label": "Kettles", "page": {"kind": "list", "source": "/v1/pages/kettles"},
                   "find": True}],
         "request_types": [{"key": "kettle", "label": "New kettle", "form": "/v1/forms/kettle"}],
         "agents": [{"key": "descale", "label": "Descale check", "page": "/v1/pages/agents/descale"}],
         "now_checks": [{"key": "boiling", "label": "Boiling"}]}
    m.update(extra)
    return m


def register(folder: Path, pid: str, base: str = "http://127.0.0.1:21190", **extra: Any) -> Path:
    f = folder / f"{pid}.json"
    f.write_text(json.dumps({"id": pid, "base_url": base, **extra}))
    return f


def fetch_ok(reg: dict[str, Any]) -> dict[str, Any]:
    return manifest(reg["id"])


def states(r: Registry) -> dict[str, tuple[str, list[str]]]:
    return {p.id: (p.state, p.reasons) for p in r.plugins(force=True)}


def good_token(tmp_path: Path, name: str = "kettles.token") -> Path:
    t = tmp_path / name
    t.write_text(TOKEN)
    os.chmod(t, 0o600)
    return t


# ------------------------------------------------------------ registration files

def test_a_file_nested_too_deep_is_refused_and_the_others_still_plug_in(tmp_path):
    register(tmp_path, "kettles")
    (tmp_path / "deep.json").write_text("[" * 30000 + "]" * 30000)  # under the size limit, too deep for Python
    got = states(Registry(tmp_path, fetch_ok))
    assert got["deep"] == ("refused", ["the registration file is not valid JSON"])
    assert got["kettles"] == ("ok", [])


@pytest.mark.parametrize("raw", [b'{"id": "kettles", "base_url": NaN}', b'{"id": "kettles"', b"\xff\xfe{}", b"", b"null"])
def test_files_that_are_not_json_objects_are_refused_in_plain_words(tmp_path, raw):
    (tmp_path / "kettles.json").write_bytes(raw)
    [(state, reasons)] = states(Registry(tmp_path, fetch_ok)).values()
    assert state == "refused" and reasons[0] in ("the registration file is not valid JSON", "the file must hold a JSON object",
                                                 "the registration file is empty (it may still be being written)")


def test_a_file_too_large_is_refused_unread_and_never_fetched(tmp_path):
    (tmp_path / "kettles.json").write_text(json.dumps({"id": "kettles", "base_url": "http://127.0.0.1:21190",
                                                       "pad": "x" * registry.MAX_REGISTRATION}))
    fetched = []
    [p] = Registry(tmp_path, lambda reg: fetched.append(reg) or fetch_ok(reg)).plugins()
    assert (p.state, p.reasons) == ("refused", ["the registration file is too large (at most 64 KB)"])
    assert fetched == []


def test_a_file_written_with_a_bom_is_read(tmp_path):
    (tmp_path / "kettles.json").write_bytes(b"\xef\xbb\xbf" + json.dumps({"id": "kettles", "base_url": "http://127.0.0.1:1"}).encode())
    assert states(Registry(tmp_path, fetch_ok)) == {"kettles": ("ok", [])}


@pytest.mark.skipif(os.geteuid() == 0, reason="root reads any file")
def test_a_file_the_console_cannot_read_says_so(tmp_path):
    f = register(tmp_path, "kettles")
    os.chmod(f, 0)
    try:
        assert states(Registry(tmp_path, fetch_ok)) == {"kettles": ("refused", ["the registration file cannot be read"])}
    finally:
        os.chmod(f, 0o600)


def test_hidden_temporary_and_folder_entries_are_not_registrations(tmp_path):
    register(tmp_path, "kettles")
    (tmp_path / ".kettles.json").write_text("half a fi")          # an installer's temporary name
    (tmp_path / "kettles.json.tmp").write_text("half a fi")
    (tmp_path / "notes.txt").write_text("not a registration")
    (tmp_path / "folder.json").mkdir()
    assert list(states(Registry(tmp_path, fetch_ok))) == ["kettles"]


def test_a_file_renamed_into_place_is_plugged_in_at_once(tmp_path):
    r = Registry(tmp_path, fetch_ok)
    assert r.plugins() == []
    tmp = tmp_path / ".kettles.json.part"
    tmp.write_text(json.dumps({"id": "kettles", "base_url": "http://127.0.0.1:21190"}))
    assert r.plugins() == []
    tmp.rename(tmp_path / "kettles.json")
    assert [p.state for p in r.plugins()] == ["ok"]  # no 30-second wait: the folder changed


def test_past_fifty_tools_the_rest_are_refused_by_name_and_never_fetched(tmp_path):
    for i in range(registry.MAX_PLUGINS + 3):
        register(tmp_path, f"kettle{i:02d}")
    fetched: list[str] = []
    got = states(Registry(tmp_path, lambda reg: fetched.append(reg["id"]) or fetch_ok(reg)))
    assert len(got) == registry.MAX_PLUGINS + 3
    left = [k for k, (s, _) in got.items() if s == "refused"]
    assert left == ["kettle50", "kettle51", "kettle52"]
    assert got["kettle50"][1] == ["more than 50 tools are registered: this one is left out (remove a registration "
                                  "file you no longer use)"]
    assert sorted(set(fetched)) == [f"kettle{i:02d}" for i in range(registry.MAX_PLUGINS)]


def test_one_check_that_breaks_stays_with_its_own_file(tmp_path, monkeypatch):
    register(tmp_path, "kettles")
    register(tmp_path, "toasters")
    real = registry.check_manifest

    def odd(m, pid):
        if pid == "toasters":
            raise KeyError("made-up slip")
        return real(m, pid)
    monkeypatch.setattr(registry, "check_manifest", odd)
    got = states(Registry(tmp_path, fetch_ok))
    assert got["kettles"] == ("ok", [])
    assert got["toasters"] == ("refused", ["the registration could not be checked (KeyError)"])


# ------------------------------------------------------------ the folder

@pytest.mark.skipif(os.geteuid() == 0, reason="root reads any folder")
def test_a_folder_that_cannot_be_read_is_said_not_taken_for_empty(tmp_path):
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    register(folder, "kettles")
    os.chmod(folder, 0)
    try:
        r = Registry(folder, fetch_ok)
        assert r.plugins() == [] and r.problem == f"the plug-ins folder {folder} cannot be read"
    finally:
        os.chmod(folder, 0o700)
    assert [p.id for p in r.plugins(force=True)] == ["kettles"] and r.problem is None


def test_a_file_where_the_folder_should_be_is_said_and_a_missing_folder_is_quiet(tmp_path):
    (tmp_path / "plugins.d").write_text("not a folder")
    r = Registry(tmp_path / "plugins.d", fetch_ok)
    assert r.plugins() == [] and r.problem == f"{tmp_path / 'plugins.d'} is not a folder"
    r = Registry(tmp_path / "not-made-yet", fetch_ok)
    assert r.plugins() == [] and r.problem is None


@pytest.mark.skipif(os.geteuid() == 0, reason="root reads any folder")
def test_services_shows_the_folder_problem_to_the_team_only(tmp_path):
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    os.chmod(folder, 0)
    try:
        caller = Caller(lambda *a: (200, b"{}"))
        app = FastAPI()
        app.include_router(build_router(Registry(folder, caller.fetch_manifest), caller,
                                        lambda r: PEOPLE.get(r.headers.get("x-test-person", ""))))
        c = TestClient(app)
        team = c.get("/api/v1/plugins", headers={"x-test-person": "sam"}).json()
        reader = c.get("/api/v1/plugins", headers={"x-test-person": "pat"}).json()
    finally:
        os.chmod(folder, 0o700)
    assert team["folder_problem"] == f"the plug-ins folder {folder} cannot be read" and team["registered"] == []
    assert reader == {"plugins": [], "waiting": 0}


# ------------------------------------------------------------ addresses: loopback and other machines

@pytest.mark.parametrize("base", ["http://127.0.0.1:21190", "http://localhost:21190", "http://LOCALHOST:21190",
                                  "http://[::1]:21190", "https://127.0.0.1:21190/kettles/", "http://127.0.0.1"])
def test_a_tool_on_this_machine_needs_no_token(base):
    reg, problems = check_registration({"id": "kettles", "base_url": base}, "kettles")
    assert problems == [] and reg["token_file"] is None and not reg["base_url"].endswith("/")


@pytest.mark.parametrize("base", ["http://127.0.0.2:21190", "http://0.0.0.0:21190", "http://203.0.113.9:21190",
                                  "http://localhost.example:21190", "http://127.0.0.1.example:21190",
                                  "http://[::2]:21190", "http://kettles.test"])
def test_any_other_address_needs_a_token_file(base):
    reg, problems = check_registration({"id": "kettles", "base_url": base}, "kettles")
    assert reg is None and problems == ["token_file is needed for a plug-in on another machine"]
    reg, problems = check_registration({"id": "kettles", "base_url": base, "token_file": "/made/up/kettles.token"}, "kettles")
    assert problems == [] and reg["token_file"] == "/made/up/kettles.token"


@pytest.mark.parametrize("base", [
    "http://127.0.0.1:99999", "http://127.0.0.1:abc", "http://[::1", "http://127.0.0.1:21190/a b",
    "http://127.0.0.1:21190/\x00", "http://127.0.0.1:21190\n", "http://127.0.0.1:21190?", "http://127.0.0.1:21190#",
    "http://127.0.0.1:21190/?x=1", "ftp://127.0.0.1:21190", "http:///kettles", "//127.0.0.1:21190",
    "http://u@127.0.0.1:21190", "http://127.0.0.1:21190/" + "k" * 300, "", None, ["http://127.0.0.1"]])
def test_addresses_that_are_not_plain_are_refused_with_one_reason(base):
    reg, problems = check_registration({"id": "kettles", "base_url": base}, "kettles")
    assert reg is None
    assert problems == ["base_url must be a plain http or https address, like http://127.0.0.1:21101"]


@pytest.mark.parametrize("token", ["", "   ", 7, ["a"], "/made/up/\nkettles.token", "/" + "k" * 1001])
def test_a_token_file_must_name_a_file(token):
    _, problems = check_registration({"id": "kettles", "base_url": "http://kettles.test", "token_file": token}, "kettles")
    assert problems == ["token_file must name a file"]


@pytest.mark.parametrize("pid,file_id,problem", [
    ("k" * 41, "k" * 41, "id must be lower case letters, digits and single hyphens, at most 40 characters"),
    ("Kettles", "Kettles", "id must be lower case letters, digits and single hyphens, at most 40 characters"),
    ("kettles--old", "kettles--old", "id must be lower case letters, digits and single hyphens, at most 40 characters"),
    (None, "kettles", "id must be lower case letters, digits and single hyphens, at most 40 characters"),
    ("kettles", "Kettles", "the file is named Kettles.json but its id is kettles"),
])
def test_ids_in_plain_words(pid, file_id, problem):
    _, problems = check_registration({"id": pid, "base_url": "http://127.0.0.1:21190"}, file_id)
    assert problems == [problem]


@pytest.mark.parametrize("address", ["/v1/%2e%2e/apply", "/v1/%2E%2E/apply", "/v1/a%2fb", "/v1/a%5Cb", "/v1/a\\b",
                                     "/v1/plugin .json", "/v1/plugin.json\n", "/v1/" + "k" * 200, "/v1/../apply",
                                     "/admin", "v1/plugin.json", 7])
def test_the_manifest_address_stays_under_v1(address):
    _, problems = check_registration({"id": "kettles", "base_url": "http://127.0.0.1:21190", "manifest": address},
                                     "kettles")
    assert problems == ["manifest must be a /v1/ address (normally /v1/plugin.json)"]


# ------------------------------------------------------------ manifests: addresses, keys, limits, reasons

def refused(m: Any, pid: str = "kettles") -> list[str]:
    got, problems = check_manifest(m, pid)
    assert got is None
    return problems


BAD_PAGES = ["/v1/pages/%2e%2e/apply", "/v1/pages/..%2Fapply", "/v1/pages/a%5cb", "/v1/pages/a\\b",
             "/v1/pages/two words", "/v1/pages/x\t", "/v1/pages/" + "k" * 200, "/v1/apply", 5]


@pytest.mark.parametrize("source", BAD_PAGES)
def test_a_tab_page_must_stay_under_pages(source):
    m = manifest()
    m["tabs"][0]["page"]["source"] = source
    assert refused(m) == ["tab 'overview': page needs a kind (summary, list, detail, form, chat, query) and a /v1/pages/ source"]


@pytest.mark.parametrize("page", BAD_PAGES)
def test_an_agent_page_must_stay_under_pages(page):
    m = manifest()
    m["agents"][0]["page"] = page
    assert refused(m) == ["agent 'descale': page must be a /v1/pages/ address"]


@pytest.mark.parametrize("form", ["/v1/forms/%2e%2e/apply", "/v1/forms/a b", "/v1/pages/kettle", "/v1/forms/" + "k" * 200])
def test_a_form_must_stay_under_forms(form):
    m = manifest()
    m["request_types"][0]["form"] = form
    assert refused(m) == ["request type 'kettle': needs a key, a label and a /v1/forms/ address"]


def test_a_query_in_a_page_address_is_still_allowed():
    m = manifest()
    m["tabs"][1]["page"]["source"] = "/v1/pages/kettles?room=kitchen"
    got, problems = check_manifest(m, "kettles")
    assert problems == [] and got["tabs"][1]["source"] == "/v1/pages/kettles?room=kitchen"


@pytest.mark.parametrize("key,words", [("request_types", "request type"), ("agents", "agent"), ("now_checks", "Now line")])
def test_each_key_once(key, words):
    m = manifest()
    m[key] = m[key] + [dict(m[key][0], label="Again")]
    k = m[key][0]["key"]
    assert refused(m) == [f"{words} {k!r}: the key is used twice"]


@pytest.mark.parametrize("key,words", [("request_types", "request types"), ("agents", "agents"), ("now_checks", "Now lines")])
def test_at_most_fifty_of_each(key, words):
    m = manifest()
    one = m[key][0]
    m[key] = [dict(one, key=f"k{i}", **({"page": f"/v1/pages/k{i}"} if key == "agents" else {}))
              for i in range(registry.MAX_ITEMS + 1)]
    assert refused(m) == [f"at most {registry.MAX_ITEMS} {words}"]
    m[key] = m[key][:registry.MAX_ITEMS]
    got, problems = check_manifest(m, "kettles")
    assert problems == [] and len(got[key]) == registry.MAX_ITEMS


def test_a_tools_own_values_are_quoted_short_in_reasons():
    m = manifest(id="k" * 5000)
    m["agents"] = [{"key": {"made": "up"}, "label": "Odd"}, {"key": "Q" * 500, "label": "Long"}]
    problems = refused(m)
    assert all(len(p) < 160 for p in problems), problems
    assert problems[0].startswith("the manifest's id ('kkkkk") and "…) is not the registered id (kettles)" in problems[0]
    assert "agent a dict: needs a key and a label" in problems


def test_at_most_twenty_reasons_each_said_once():
    m = manifest()
    m["agents"] = [{"key": f"Bad{i}"} for i in range(30)] + [{"key": "Bad0"}] * 10
    problems = refused(m)
    assert len(problems) == registry.MAX_REASONS + 1 and len(set(problems)) == len(problems)
    assert problems[-1] == "and 10 more problems like these"


def test_a_good_manifest_is_kept_whole():
    got, problems = check_manifest(manifest(), "kettles")
    assert problems == []
    assert [t["key"] for t in got["tabs"]] == ["overview", "kettles"] and got["tabs"][1]["find"] is True
    assert got["request_types"] == [{"key": "kettle", "label": "New kettle", "form": "/v1/forms/kettle"}]
    assert got["agents"] == [{"key": "descale", "label": "Descale check", "page": "/v1/pages/agents/descale"}]
    assert got["now_checks"] == [{"key": "boiling", "label": "Boiling"}]


# ------------------------------------------------------------ token files, checked with the manifest

def test_a_tool_with_a_good_token_plugs_in_with_nothing_said(tmp_path):
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    register(folder, "kettles", "http://kettles.test", token_file=str(good_token(tmp_path)))
    assert states(Registry(folder, fetch_ok)) == {"kettles": ("ok", [])}


@pytest.mark.parametrize("make,why", [
    (lambda t: None, "its token file is not there"),
    (lambda t: (t.write_text(TOKEN), os.chmod(t, 0o644)), "its token file can be read by others"),
    (lambda t: (t.write_text("short"), os.chmod(t, 0o600)), "its token is too short"),
    (lambda t: t.mkdir(), "its token file is not a file"),
])
def test_a_token_that_cannot_be_used_is_said_on_services_and_the_tool_stays(tmp_path, make, why):
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    tok = tmp_path / "kettles.token"
    make(tok)
    register(folder, "kettles", "http://kettles.test", token_file=str(tok))
    r = Registry(folder, fetch_ok)
    [p] = r.plugins()
    assert p.state == "ok" and p.usable and len(p.reasons) == 1
    assert p.reasons[0].startswith(why) and p.reasons[0].endswith(": its pages cannot be opened until that is fixed")
    assert TOKEN not in p.reasons[0]
    # Fixed: said no more at the next look (the token file is not watched; the 30-second rescan or a forced one).
    if tok.is_dir():
        tok.rmdir()
    tok.write_text(TOKEN)
    os.chmod(tok, 0o600)
    assert states(r) == {"kettles": ("ok", [])}


def test_a_local_tool_without_a_token_file_reads_no_token(tmp_path):
    register(tmp_path, "kettles", "http://127.0.0.1:21190")
    assert states(Registry(tmp_path, fetch_ok)) == {"kettles": ("ok", [])}


# ------------------------------------------------------------ a made-up tool on loopback

class Kettles(http.server.BaseHTTPRequestHandler):
    """Answers its manifest (or a redirect, or a 404) on 127.0.0.1; set per test through the server."""

    def do_GET(self):  # noqa: N802
        mode = self.server.mode  # type: ignore[attr-defined]
        self.server.seen.append(dict(self.headers))  # type: ignore[attr-defined]
        if mode == "redirect":
            self.send_response(302)
            self.send_header("Location", "http://127.0.0.1:1/v1/plugin.json")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        body = json.dumps(manifest() if mode == "ok" else {"message": "made-up missing page"}).encode()
        self.send_response(200 if mode == "ok" else 404)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):  # quiet
        pass


@pytest.fixture()
def kettles():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Kettles)
    srv.mode, srv.seen = "ok", []
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    yield srv
    srv.shutdown()
    srv.server_close()


def test_a_tool_on_loopback_plugs_in_and_its_manifest_is_read_unsigned(tmp_path, kettles):
    port = kettles.server_address[1]
    register(tmp_path, "kettles", f"http://127.0.0.1:{port}/")
    r = Registry(tmp_path, Caller(timeout=2).fetch_manifest)
    [p] = r.plugins()
    assert (p.state, p.reasons, p.summary()["address"]) == ("ok", [], f"http://127.0.0.1:{port}")
    assert [t["key"] for t in p.manifest["tabs"]] == ["overview", "kettles"]
    assert "X-Tidewater-Person" not in kettles.seen[0]  # the manifest is an open address: nobody is signed in


def test_a_tool_whose_manifest_moves_or_is_gone_is_not_answering_and_keeps_its_tabs(tmp_path, kettles):
    port = kettles.server_address[1]
    register(tmp_path, "kettles", f"http://localhost:{port}")
    r = Registry(tmp_path, Caller(timeout=2).fetch_manifest)
    assert r.plugins()[0].state == "ok"
    kettles.mode = "redirect"
    [p] = r.plugins(force=True)
    assert p.state == "down" and p.usable and len(kettles.seen) == 2  # the redirect is never followed
    assert p.reasons == [f"did not answer at http://localhost:{port} (something went wrong on its side; try again in a minute)"]
    kettles.mode = "gone"
    [p] = r.plugins(force=True)
    assert p.state == "down" and p.usable and p.reasons == [f"did not answer at http://localhost:{port} (made-up missing page)"]


def test_a_registration_on_a_closed_port_is_not_answering(tmp_path, kettles):
    port = kettles.server_address[1]
    kettles.shutdown()
    kettles.server_close()
    register(tmp_path, "kettles", f"http://127.0.0.1:{port}")
    [p] = Registry(tmp_path, Caller(timeout=1).fetch_manifest).plugins()
    assert (p.state, p.manifest) == ("down", None)
    assert p.reasons == [f"did not answer at http://127.0.0.1:{port} (it did not answer)"]


def test_the_sample_tools_manifests_pass_the_rules():
    for tool in (sample.Lamps(),):
        got, problems = check_manifest(copy.deepcopy(tool.manifest("http://127.0.0.1:1")), "lamps")
        assert problems == [], problems


# --- the user a tool runs as ------------------------------------------------------------------------------------------


def test_the_user_a_tool_runs_as_is_kept_and_left_out_when_there_is_none():
    base = {"id": "kettles", "base_url": "http://127.0.0.1:21101"}
    assert check_registration({**base, "account": "tidewater-catalog"}, "kettles")[0]["account"] == "tidewater-catalog"
    for none in (base, {**base, "account": None}):
        assert "account" not in check_registration(none, "kettles")[0]


@pytest.mark.parametrize("bad", ["", "root", "tidewater", "tidewater-", "Tidewater-catalog", "tidewater-Catalog", "tidewater-a b", "tidewater-a\n", "tidewater-" + "a" * 23, 7, ["tidewater-a"]])
def test_any_other_user_is_refused(bad):
    reg, problems = check_registration({"id": "kettles", "base_url": "http://127.0.0.1:21101", "account": bad}, "kettles")
    assert reg is None and len(problems) == 1 and problems[0].startswith("account must be a user whose name starts with tidewater-")


def test_a_tool_on_another_machine_has_no_user_here():
    reg, problems = check_registration({"id": "kettles", "base_url": "https://kettles.test", "token_file": "/made/up/kettles.token",
                                        "account": "tidewater-catalog"}, "kettles")
    assert reg is None and problems == ["account is only for a tool on this machine"]
