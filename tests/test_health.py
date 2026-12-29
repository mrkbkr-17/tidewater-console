"""Console health and plug-in status checks with made-up plug-ins.

Over real HTTP on loopback, with the contract tests' stub tool (tests/test_contract.py): tools that are up, down
(nothing listening, or gone mid-way), slow (in time, and past the deadline), and written for the wrong contract
(another version, none, an odd value), and how each shows to the console team: the registration's state and reasons
(Operate > Services), the Now lines, the agent rows, the plug-in list, and the console's own /healthz. Also: odd
shapes in a tool's status and agent answers never reach the browser, and one slow tool does not hold the others.

Offline: 127.0.0.1 only, made-up tools, names and tokens.
"""

from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from test_console import sample_console
from test_contract import Console, Stub, doc_manifest, free_port, write_token
from tidewater_console.plugins import hooks
from tidewater_console.plugins.client import NOT_SIGNED
from tidewater_console.plugins.registry import Registry, check_manifest

WRONG = "install a version of the tool made for contract v1"


class Tool(Stub):
    """The stub, plus a delay per path (a slow tool) and an agents and status answer of its own."""

    def __init__(self, pid: str, **kw: Any) -> None:
        super().__init__(pid=pid, **kw)
        self.delay: dict[str, float] = {}
        self.status = {"tone": "ok", "line": f"{pid} is fine.", "numbers": [{"label": "Buckets", "value": 3}]}
        self.agents = {"agents": [{"key": "s3-handler", "tone": "ok", "line": "Ran.", "last_run": "2026-12-16T10:00:00Z",
                                   "next_run": "2026-12-17T10:00:00Z", "count": 2}]}

    def answer(self, method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any, dict[str, str]]:
        wait = self.delay.get(path, self.delay.get("*", 0.0))
        if wait:
            time.sleep(wait)
        if (method, path) not in self.scripted:
            who, _ = self.person(headers)
            if who is not None and (method, path) == ("GET", "/v1/status"):
                return 200, self.status, {}
            if who is not None and (method, path) == ("GET", "/v1/agents"):
                return 200, self.agents, {}
        return super().answer(method, path, headers, raw)


@pytest.fixture()
def lab(tmp_path):
    """A console with a folder and a token; tools() makes and registers made-up tools, closed at the end."""
    console = Console(tmp_path / "plugins.d")
    tok = write_token(tmp_path / "tokens" / "tools.token")
    made: list[Tool] = []

    def tools(*ids: str, **kw: Any) -> list[Tool]:
        out = []
        for pid in ids:
            t = Tool(pid, **kw)
            console.register(t, tok)
            made.append(t)
            out.append(t)
        return out

    hooks.register_before_apply(None)
    yield {"console": console, "tok": tok, "tools": tools, "tmp": tmp_path}
    for t in made:
        try:
            t.close()
        except OSError:
            pass


def services(console: Console) -> dict[str, dict[str, Any]]:
    """Operate > Services as the console team reads it: every registration by id."""
    doc = console.ask("GET", "/api/v1/plugins").json()
    return {r["id"]: r for r in doc["registered"]}


def now(console: Console) -> dict[str, dict[str, Any]]:
    return {line["plugin"]: line for line in console.ask("GET", "/api/v1/plugins/now").json()["lines"]}


def agents(console: Console) -> dict[str, dict[str, Any]]:
    return {row["plugin"]: row for row in console.ask("GET", "/api/v1/plugins/agents").json()["rows"]}


# ------------------------------------------------------------ up

def test_a_tool_that_is_up_shows_plugged_in_everywhere(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    s = services(c)["lamps"]
    assert s["state"] == "ok" and s["reasons"] == [] and s["version"] == "1.0.0" and s["tabs"] == 1
    assert s["address"] == t.base and s["checked_at"].endswith("Z")
    [p] = c.ask("GET", "/api/v1/plugins").json()["plugins"]
    assert p["answering"] is True and p["now_checks"] == [{"key": "buckets", "label": "Buckets"}]
    assert now(c)["lamps"] == {"plugin": "lamps", "label": "Buckets", "tone": "ok", "line": "lamps is fine.",
                               "numbers": [{"label": "Buckets", "value": 3}]}
    row = agents(c)["lamps"]
    assert (row["tone"], row["line"], row["last_run"], row["next_run"], row["count"]) == \
        ("ok", "Ran.", "2026-12-16T10:00:00Z", "2026-12-17T10:00:00Z", 2)
    # The manifest is read without a person; Now and agents are signed for the person asking.
    assert t.calls("GET", "/v1/plugin.json") and all("X-Tidewater-Person" not in x["headers"] for x in t.calls("GET", "/v1/plugin.json"))
    assert all("X-Tidewater-Person" in x["headers"] for x in t.calls("GET", "/v1/status"))


@pytest.mark.parametrize("tone", ["ok", "attention", "broken", "idle"])
def test_each_tone_a_tool_reports_is_passed_on(lab, tone):
    [t] = lab["tools"]("lamps")
    t.status = {"tone": tone, "line": "Made up."}
    assert now(lab["console"])["lamps"]["tone"] == tone


def test_many_tools_up_at_once_each_get_their_own_line_in_folder_order(lab):
    lab["tools"]("bells", "clocks", "fans", "kettles", "lamps", "pumps")
    c = lab["console"]
    assert [r["state"] for r in services(c).values()] == ["ok"] * 6
    assert list(now(c)) == ["bells", "clocks", "fans", "kettles", "lamps", "pumps"]
    assert [r["state"] for r in c.ask("GET", "/api/v1/plugins").json()["registered"]] == ["ok"] * 6


def test_only_the_team_sees_states_now_lines_and_agents(lab):
    lab["tools"]("lamps")
    c = lab["console"]
    doc = c.ask("GET", "/api/v1/plugins", who="pat").json()
    assert "registered" not in doc and "folder" not in doc and doc["plugins"] == []
    assert c.ask("GET", "/api/v1/plugins/now", who="pat").json() == {"lines": []}
    assert c.ask("GET", "/api/v1/plugins/agents", who="pat").json() == {"rows": []}
    assert c.ask("GET", "/api/v1/plugins", who=None).status_code == 401
    assert c.ask("GET", "/api/v1/plugins/now", who=None).status_code == 401


# ------------------------------------------------------------ down

def test_nothing_listening_is_down_with_where_it_was_looked_for(lab):
    c = lab["console"]
    port = free_port()
    (c.folder / "ghost.json").write_text(json.dumps({"id": "ghost", "base_url": f"http://127.0.0.1:{port}"}))
    s = services(c)["ghost"]
    assert s["state"] == "down" and s["reasons"] == [f"did not answer at http://127.0.0.1:{port} (it did not answer)"]
    assert s["name"] == "ghost" and s["version"] is None and s["tabs"] == 0
    # Never seen up: nothing of it shows beyond Services (no tab, no Now line, no agent row).
    assert c.ask("GET", "/api/v1/plugins").json()["plugins"] == []
    assert now(c) == {} and agents(c) == {}


def test_a_tool_that_goes_down_keeps_its_menu_entry_and_says_it_did_not_answer(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    assert c.state("lamps").state == "ok"
    t.close()
    p = c.state("lamps")
    assert p.state == "down" and p.usable and p.reasons[0].startswith(f"did not answer at {t.base}")
    [item] = c.ask("GET", "/api/v1/plugins").json()["plugins"]
    assert item["answering"] is False and item["tabs"][0]["key"] == "buckets"   # the menu entry stays
    assert now(c)["lamps"] == {"plugin": "lamps", "label": "Buckets", "tone": "broken",
                               "line": "S3 buckets did not answer.", "numbers": []}
    row = agents(c)["lamps"]
    assert row["tone"] == "broken" and row["line"] == "S3 buckets did not answer."
    needs = c.ask("GET", "/api/v1/plugins/needs").json()
    assert needs["not_answering"] == ["S3 buckets"] and needs["items"] == []
    r = c.ask("GET", "/api/v1/plugins/lamps/pages/buckets")
    assert r.status_code == 502 and r.json()["error"] == "S3 buckets: it did not answer"


def test_a_tool_that_comes_back_is_plugged_in_again(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    port = t.port
    t.close()
    assert c.state("lamps").state == "down"
    back = Tool("lamps", port=port)
    try:
        p = c.state("lamps")
        assert p.state == "ok" and p.reasons == []
        assert now(c)["lamps"]["tone"] == "ok"
    finally:
        back.close()


def test_a_down_tool_at_a_new_address_does_not_keep_the_old_manifest(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    assert c.state("lamps").usable
    (c.folder / "lamps.json").write_text(json.dumps({"id": "lamps", "base_url": f"http://127.0.0.1:{free_port()}",
                                                     "token_file": str(lab["tok"])}))
    p = c.state("lamps")
    assert p.state == "down" and not p.usable and p.manifest is None
    assert c.ask("GET", "/api/v1/plugins").json()["plugins"] == []


def test_a_tool_answering_errors_for_its_manifest_is_down_with_the_reason(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    t.scripted[("GET", "/v1/plugin.json")] = (503, b"<html>Bad gateway</html>", {"Content-Type": "text/html"})
    p = c.state("lamps")
    assert p.state == "down" and p.reasons == [f"did not answer at {t.base} (something went wrong on its side; try again in a minute)"]
    t.scripted[("GET", "/v1/plugin.json")] = (200, b"not json", {"Content-Type": "text/plain"})
    assert c.state("lamps").reasons == [f"did not answer at {t.base} (it did not answer with JSON)"]


def test_one_tool_down_beside_others_up(lab):
    up, gone = lab["tools"]("fans", "lamps")
    c = lab["console"]
    c.registry.plugins(force=True)          # both seen up once
    gone.close()
    c.registry.plugins(force=True)
    s = services(c)
    assert (s["fans"]["state"], s["lamps"]["state"]) == ("ok", "down")
    lines = now(c)
    assert lines["fans"]["tone"] == "ok" and lines["lamps"]["tone"] == "broken"


# ------------------------------------------------------------ slow

def test_a_slow_tool_inside_the_deadline_is_up(lab):
    [t] = lab["tools"]("lamps")
    t.delay["*"] = 0.5
    c = lab["console"]
    assert c.state("lamps").state == "ok"
    assert now(c)["lamps"]["tone"] == "ok" and agents(c)["lamps"]["tone"] == "ok"


def test_a_tool_slower_than_the_deadline_is_down_and_said_to_be_too_slow(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    assert c.state("lamps").state == "ok"
    now(c), agents(c)                        # it has answered these before: not its first moments (test_first_answers.py)
    t.delay["/v1/plugin.json"] = 3          # the console waits 2 seconds
    p = c.state("lamps")
    assert p.state == "down" and p.reasons == [f"did not answer at {t.base} (it took too long to answer)"]
    assert p.usable                          # its last good manifest is kept
    t.delay = {"/v1/status": 3, "/v1/agents": 3}
    t0 = time.monotonic()
    lines, rows = now(c), agents(c)
    assert time.monotonic() - t0 < 6
    assert lines["lamps"]["line"] == "S3 buckets did not answer in time." and lines["lamps"]["tone"] == "broken"
    assert rows["lamps"]["line"] == "S3 buckets did not answer in time."


def test_slow_tools_are_checked_at_once_not_one_after_another(lab):
    """Three tools that hang past the deadline: the folder's check takes one deadline, not three. Before, every
    request waiting on the check (Home, Services, any page) waited for each slow tool in turn."""
    for t in lab["tools"]("bells", "clocks", "fans"):
        t.delay["/v1/plugin.json"] = 3
    lab["tools"]("lamps")
    c = lab["console"]
    t0 = time.monotonic()
    states = {p.id: p.state for p in c.registry.plugins(force=True)}
    took = time.monotonic() - t0
    assert states == {"bells": "down", "clocks": "down", "fans": "down", "lamps": "ok"}
    assert took < 4, took                    # one 2-second deadline (was 6 seconds and more)


def test_a_slow_status_does_not_hold_the_other_tools_now_lines(lab):
    slow, quick = lab["tools"]("bells", "lamps")
    now(lab["console"])                      # past its first moments (test_first_answers.py)
    slow.delay["/v1/status"] = 3
    t0 = time.monotonic()
    lines = now(lab["console"])
    assert time.monotonic() - t0 < 4
    assert lines["lamps"]["tone"] == "ok" and lines["bells"]["line"] == "S3 buckets did not answer in time."


def test_the_folder_is_not_checked_again_on_every_request(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    c.registry.plugins(force=True)
    before = len(t.calls("GET", "/v1/plugin.json"))
    for _ in range(3):
        services(c)
    assert len(t.calls("GET", "/v1/plugin.json")) == before   # within 30 seconds and no file changed


def test_the_folder_is_checked_again_after_thirty_seconds(tmp_path):
    clock = [1000.0]
    seen: list[str] = []
    (tmp_path / "lamps.json").write_text(json.dumps({"id": "lamps", "base_url": "http://127.0.0.1:1"}))
    r = Registry(tmp_path, lambda reg: seen.append(reg["id"]) or doc_manifest("lamps"), clock=lambda: clock[0])
    r.plugins()
    clock[0] += 29
    r.plugins()
    assert seen == ["lamps"]
    clock[0] += 1
    assert r.plugins()[0].state == "ok" and seen == ["lamps", "lamps"]


def test_concurrent_requests_share_one_check(tmp_path):
    """Many browsers at once while the folder is checked: one check, everyone gets the same answer."""
    calls: list[float] = []
    (tmp_path / "lamps.json").write_text(json.dumps({"id": "lamps", "base_url": "http://127.0.0.1:1"}))

    def fetch(reg: dict[str, Any]) -> Any:
        calls.append(time.monotonic())
        time.sleep(0.3)
        return doc_manifest("lamps")

    r = Registry(tmp_path, fetch)
    out: list[str] = []
    threads = [threading.Thread(target=lambda: out.append(r.plugins()[0].state)) for _ in range(8)]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    assert out == ["ok"] * 8 and len(calls) == 1


def test_an_empty_or_missing_folder_has_no_tools(tmp_path):
    assert Registry(tmp_path / "nowhere", lambda r: {}).plugins() == []
    (tmp_path / "empty").mkdir()
    assert Registry(tmp_path / "empty", lambda r: {}).plugins() == []
    assert Registry(None, lambda r: {}).plugins() == []


def test_a_folder_that_empties_unplugs_everything(lab):
    lab["tools"]("fans", "lamps")
    c = lab["console"]
    assert len(c.registry.plugins(force=True)) == 2
    for f in c.folder.glob("*.json"):
        f.unlink()
    assert c.registry.plugins(force=True) == [] and services(c) == {}


# ------------------------------------------------------------ wrong contract

@pytest.mark.parametrize("said,reason", [
    ("v2", f"contract must be 'v1' (it says 'v2'): {WRONG}, or a newer console"),
    ("v0", f"contract must be 'v1' (it says 'v0'): {WRONG}"),
    ("V1", f"contract must be 'v1' (it says 'V1'): {WRONG}"),
    (1, f"contract must be 'v1' (it says something else): {WRONG}"),
    ("v" * 50, f"contract must be 'v1' (it says something else): {WRONG}"),
    (None, "contract is missing (this console speaks 'v1')"),
])
def test_a_tool_for_another_contract_is_refused_for_that_reason_alone(lab, said, reason):
    m = doc_manifest("lamps")
    if said is None:
        m.pop("contract")
    else:
        m["contract"] = said
    m["tabs"][0]["page"]["kind"] = "grid"            # a v2 page kind: not listed as a second reason
    [t] = lab["tools"]("lamps", manifest=m)
    c = lab["console"]
    s = services(c)["lamps"]
    assert s["state"] == "refused" and s["reasons"] == [reason]
    assert c.ask("GET", "/api/v1/plugins").json()["plugins"] == [] and now(c) == {} and agents(c) == {}
    assert c.ask("GET", "/api/v1/plugins/lamps/pages/buckets").status_code == 404
    assert t.calls("GET", "/v1/status") == []        # nothing is asked of a refused tool


def test_a_tool_that_moves_to_another_contract_is_refused_and_its_entry_goes(lab):
    [t] = lab["tools"]("lamps")
    c = lab["console"]
    assert c.state("lamps").state == "ok"
    t.manifest = {**t.manifest, "contract": "v2"}
    p = c.state("lamps")
    assert p.state == "refused" and not p.usable and p.manifest is None
    assert c.ask("GET", "/api/v1/plugins").json()["plugins"] == []
    t.manifest = {**t.manifest, "contract": "v1"}
    assert c.state("lamps").state == "ok"           # back on v1: plugged in again


def test_a_tool_for_the_right_contract_with_other_problems_lists_them_all(lab):
    m = {**doc_manifest("lamps"), "version": "", "menu": []}
    lab["tools"]("lamps", manifest=m)
    reasons = services(lab["console"])["lamps"]["reasons"]
    assert 'version is missing (text, like "1.2.0")' in reasons and any("one menu entry" in r for r in reasons)


def test_check_manifest_reads_the_contract_before_anything_else():
    assert check_manifest({"contract": "v2"}, "lamps") == (None, [f"contract must be 'v1' (it says 'v2'): {WRONG}, or a newer console"])
    assert check_manifest({}, "lamps") == (None, ["contract is missing (this console speaks 'v1')"])
    assert check_manifest([], "lamps") == (None, ["the manifest is not a JSON object"])


def test_the_console_says_which_contract_it_speaks(lab):
    doc = lab["console"].ask("GET", "/v1/console.json", who=None).json()
    assert doc["contract"] == "v1" and doc["plugins_dir"] == str(lab["console"].folder)


# ------------------------------------------------------------ a mix: Services' numbers

def test_up_down_slow_and_wrong_contract_together(lab):
    m = {**doc_manifest("clocks"), "contract": "v2"}
    up, down, slow = lab["tools"]("bells", "fans", "lamps")
    lab["tools"]("clocks", manifest=m)
    down.close()
    slow.delay["/v1/plugin.json"] = 3
    c = lab["console"]
    c.registry.plugins(force=True)
    s = services(c)
    assert {k: v["state"] for k, v in s.items()} == {"bells": "ok", "clocks": "refused", "fans": "down", "lamps": "down"}
    assert "took too long" in s["lamps"]["reasons"][0] and "did not answer" in s["fans"]["reasons"][0]
    # fans and lamps were never up in this console: no menu entries; bells alone shows.
    assert [p["id"] for p in c.ask("GET", "/api/v1/plugins").json()["plugins"]] == ["bells"]


# ------------------------------------------------------------ odd status and agent answers

def test_a_status_with_odd_shapes_only_passes_on_what_can_be_shown(lab):
    [t] = lab["tools"]("lamps")
    t.status = {"tone": "ok", "line": {"nested": "object"},
                "numbers": [{"value": {"x": 1}, "label": "Obj"}, {"label": 3, "value": 1}, {"value": 2},
                            {"label": "Flag", "value": True}, {"label": "  Lamps  ", "value": 4, "extra": "dropped"},
                            {"label": "Long", "value": "x" * 41}, {"label": "Word", "value": "four"}]}
    line = now(lab["console"])["lamps"]
    assert line["line"] == "" and line["numbers"] == [{"label": "Lamps", "value": 4}, {"label": "Word", "value": "four"}]


def test_a_long_or_many_line_status_is_one_line_cut_short(lab):
    [t] = lab["tools"]("lamps")
    t.status = {"tone": "ok", "line": "First\nsecond   third " + "x" * 400}
    line = now(lab["console"])["lamps"]["line"]
    assert line.startswith("First second third x") and len(line) == 300 and line.endswith("…")


def test_a_status_that_is_not_an_object_is_said_plainly(lab):
    [t] = lab["tools"]("lamps")
    t.status = ["ok"]
    t.agents = {"agents": "all fine"}
    lines, rows = now(lab["console"]), agents(lab["console"])
    assert lines["lamps"] == {"plugin": "lamps", "label": "Buckets", "tone": "broken",
                              "line": "S3 buckets sent an answer the console cannot read.", "numbers": []}
    assert rows["lamps"]["tone"] == "broken" and rows["lamps"]["line"] == "S3 buckets sent an answer the console cannot read."


def test_agent_rows_only_pass_on_what_can_be_shown(lab):
    [t] = lab["tools"]("lamps")
    t.agents = {"agents": [{"key": "s3-handler", "tone": "ok", "line": {"x": 1}, "last_run": 1765000000,
                            "next_run": ["tomorrow"], "count": {"n": 2}}]}
    row = agents(lab["console"])["lamps"]
    assert (row["line"], row["last_run"], row["next_run"], row["count"]) == (None, None, None, None)
    t.agents = {"agents": [{"key": "s3-handler", "tone": "ok", "count": True, "line": "  Ran \n twice. "}]}
    row = agents(lab["console"])["lamps"]
    assert row["count"] is None and row["line"] == "Ran twice."


def test_a_tool_that_refuses_the_console_s_signature_says_so_on_its_now_line(lab):
    """A wrong token: the tool is up (its manifest needs no signature) but refuses every signed call. Its Now line and
    agent row say the signed call was refused, not that the tool did not answer."""
    [t] = lab["tools"]("lamps")
    write_token(lab["tok"], "made-up-" + "w" * 48)
    c = lab["console"]
    assert services(c)["lamps"]["state"] == "ok"
    assert now(c)["lamps"]["line"] == f"S3 buckets: {NOT_SIGNED}."
    assert agents(c)["lamps"]["line"] == f"S3 buckets: {NOT_SIGNED}."


def test_a_tool_that_refuses_its_status_says_why(lab):
    [t] = lab["tools"]("lamps")
    t.scripted[("GET", "/v1/status")] = (429, {"message": "Busy counting lamps."}, {})
    t.scripted[("GET", "/v1/agents")] = (500, {"message": "Traceback (most recent call last)"}, {})
    c = lab["console"]
    assert now(c)["lamps"]["line"] == "S3 buckets: Busy counting lamps."
    # A failure on its side: its own words (often a traceback) are not put on the row.
    assert agents(c)["lamps"]["line"] == "S3 buckets: something went wrong on its side; try again in a minute."


def test_a_bad_token_file_says_so_on_the_now_line(lab):
    [t] = lab["tools"]("lamps")
    Path(lab["tok"]).chmod(0o644)
    assert now(lab["console"])["lamps"]["line"].startswith("S3 buckets: its token file can be read by others")


# ------------------------------------------------------------ the console's own health

def test_healthz_answers_without_sign_in_and_says_nothing_private(tmp_path):
    """The container's health check: up, the version and the mode, and nothing else (no tool, folder or address)."""
    client = sample_console(tmp_path)
    r = client.get("/healthz")
    assert r.status_code == 200
    doc = r.json()
    assert set(doc) == {"ok", "version", "mode"} and doc["ok"] is True and doc["mode"] == "sample"


def test_healthz_stays_up_while_every_tool_is_down(tmp_path):
    """A tool being down is shown on Services, never as the console being unhealthy (the container is not restarted
    because a tool stopped)."""
    client = sample_console(tmp_path)
    folder = tmp_path / "plugins.d"
    folder.mkdir(exist_ok=True)
    (folder / "ghost.json").write_text(json.dumps({"id": "ghost", "base_url": f"http://127.0.0.1:{free_port()}"}))
    assert client.get("/healthz").json()["ok"] is True


def test_a_number_no_browser_can_hold_is_not_passed_on(lab):
    # A whole number of 400 digits is good JSON, but a browser reads it as Infinity.
    [t] = lab["tools"]("lamps")
    huge = 10 ** 400
    t.status = {"tone": "ok", "line": "Lit.", "numbers": [{"label": "Watts", "value": huge}, {"label": "Lamps", "value": 1e300}, {"label": "Out", "value": -2}]}
    t.agents = {"agents": [{"key": "s3-handler", "tone": "ok", "count": huge, "line": "Ran."}]}
    assert now(lab["console"])["lamps"]["numbers"] == [{"label": "Lamps", "value": 1e300}, {"label": "Out", "value": -2}]
    assert agents(lab["console"])["lamps"]["count"] is None
