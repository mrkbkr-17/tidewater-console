"""The first run (docs/tool-steps.md): tools' setup steps in their manifests, their order, progress kept on the server,
a tool installed later or removed, skip rules, partly done and Try again, and the gate before the owner exists.

Offline: a made-up tool served in process; the owner sign-in is a stand-in (tool_steps/owner.py).
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from tidewater_console import session
from tidewater_console.app import create_app
from tidewater_console.tool_steps import api as fr_api
from tidewater_console.tool_steps.owner import AlreadySetUp, FirstRunOwner
from tidewater_console.firstrun.progress import Progress as SetupProgress
from tidewater_console.firstrun.state import StateError
from tidewater_console.tool_steps.progress import Detail, Progress, ProgressError
from tidewater_console.plugins.client import Caller, PluginError
from tidewater_console.plugins.registry import check_manifest
from tidewater_console.plugins.setup_steps import check_fields, check_input, check_setup_steps, clean_answer, clean_view
from tidewater_console.settings import load

TOKEN = "made-up-token-" + "z" * 40
KEY = b"k" * 40


def step(sid: str, **more: Any) -> dict[str, Any]:
    return {"id": sid, "title": f"Step {sid}", "description": "A made-up step.", "endpoint": f"/v1/setup/{sid}", **more}


def manifest(pid: str, steps: list[dict[str, Any]] | None) -> dict[str, Any]:
    m: dict[str, Any] = {"contract": "v1", "id": pid, "name": pid.title(), "version": "1.0.0", "tabs": []}
    if steps is not None:
        m["setup_steps"] = steps
    return m


class Tool:
    """A made-up tool: its manifest, and each step's answers in turn (the last one repeats)."""

    def __init__(self, pid: str, steps: list[dict[str, Any]] | None) -> None:
        self.manifest = manifest(pid, steps)
        self.answers: dict[str, list[Any]] = {}
        self.got: list[tuple[str, str, Any, dict[str, str]]] = []
        self.looks: dict[str, Any] = {}

    def __call__(self, method: str, path: str, body: Any, headers: dict[str, str]) -> tuple[int, Any]:
        if path == "/v1/plugin.json":
            return 200, self.manifest
        sid = path.rsplit("/", 1)[1]
        if method == "GET" and sid in self.looks:   # what a look at the step says, apart from the queue
            return 200, self.looks[sid]
        self.got.append((method, path, body, headers))
        queue = self.answers.get(sid) or [{"status": "waiting", "view": {"heading": "Fill this in"}}]
        answer = queue.pop(0) if len(queue) > 1 else queue[0]
        if isinstance(answer, tuple):
            return answer
        return 200, answer


class Transport:
    def __init__(self) -> None:
        self.tools: dict[str, Tool] = {}

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        u = urlsplit(url)
        tool = self.tools.get(u.hostname or "")
        if tool is None:
            raise PluginError(502, "it did not answer")
        status, doc = tool(method, u.path, json.loads(body) if body else None, headers)
        return status, json.dumps(doc).encode()


class Owner:
    def __init__(self, phase: str = "ready") -> None:
        self.now = phase

    def phase(self) -> str:
        return self.now

    def is_owner(self, person: dict[str, Any]) -> bool:
        return person.get("id") == "owner"


@pytest.fixture()
def world(tmp_path):
    transport = Transport()
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    tok = tmp_path / "t.token"
    tok.write_text(TOKEN)
    os.chmod(tok, 0o600)

    def install(pid: str, steps: list[dict[str, Any]] | None) -> Tool:
        tool = transport.tools[pid] = Tool(pid, steps)
        (folder / f"{pid}.json").write_text(json.dumps({"id": pid, "base_url": f"https://{pid}:21101",
                                                        "token_file": str(tok)}))
        return tool

    def remove(pid: str) -> None:
        (folder / f"{pid}.json").unlink()
        transport.tools.pop(pid, None)

    owner = Owner()
    idp = FakeIdP(FakeClock(__import__("datetime").datetime.now(__import__("datetime").timezone.utc).replace(microsecond=0)))
    settings = load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path / "web"),
                     "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "data")})
    (tmp_path / "web").mkdir()
    (tmp_path / "web" / "index.html").write_text("<html>app</html>")
    app = create_app(settings, key=KEY, folder=folder, caller=Caller(transport), owner=owner)
    client = TestClient(app, base_url="https://console.test")

    def sign_in(pid: str = "owner", roles: tuple[str, ...] = ("tidewater_admin",)) -> None:
        client.cookies.set(session.COOKIE, app.state.sessions.issue(pid, pid.title(), [], 600, ["console-admins"] if "tidewater_admin" in roles else []))

    class W:
        pass

    w = W()
    w.__dict__.update(app=app, client=client, install=install, remove=remove, owner=owner, sign_in=sign_in,
                      data=tmp_path / "data", transport=transport)
    return w


def state(w) -> dict[str, Any]:
    r = w.client.get("/api/v1/setup/steps")
    assert r.status_code == 200, r.text
    return r.json()


def ids(doc: dict[str, Any]) -> list[tuple[str, str, str]]:
    return [(s["tool"], s["id"], s["state"]) for s in doc["steps"]]


# ------------------------------------------------------------------ the manifest's setup_steps


def test_good_steps_are_kept_with_their_defaults():
    steps, problems = check_setup_steps([step("aws-signin"), step("bucket", skippable=True, fields=[
        {"key": "delete_after", "label": "Delete files after", "kind": "choice", "default": "never",
         "options": [{"value": "never", "label": "Never"}, {"value": "30d", "label": "30 days", "hint": "S3 does it"}]},
        {"key": "name", "label": "Name", "kind": "text", "help": "Plain words.", "required": True, "default": ""}])])
    assert problems == []
    assert [s["id"] for s in steps] == ["aws-signin", "bucket"]
    assert steps[0]["skippable"] is False and steps[1]["skippable"] is True
    assert steps[1]["fields"][0]["default"] == "never" and steps[1]["fields"][1]["required"] is True


@pytest.mark.parametrize("bad,words", [
    ("nope", "must be a list"),
    ([1], "each step must be an object"),
    ([step("x", colour="red")], "unknown keys 'colour'"),
    ([step("Has-Caps")], "id must be"),
    ([step("a" * 41)], "id must be"),
    ([step("a_b")], "id must be"),
    ([step("a"), step("a")], "used twice"),
    ([step("a", title="t" * 41)], "title must be"),
    ([step("a", description="")], "description must be"),
    ([step("a", description="d" * 301)], "description must be"),
    ([step("a", skippable="yes")], "skippable is true or false"),
    ([step("a", endpoint="/v1/pages/a")], "endpoint must be"),
    ([step("a", endpoint="/v1/setup/../x")], "endpoint must be"),
    ([step("a", endpoint="/v1/setup/a?x=1")], "endpoint must be"),
    ([step(f"s{n}") for n in range(11)], "at most 10 steps"),
    ([step("a", fields="x")], "fields must be a list"),
    ([step("a", fields=[1])], "each field must be an object"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "text", "colour": 1}])], "unknown keys"),
    ([step("a", fields=[{"key": "K!", "label": "K", "kind": "text"}])], "key must be"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "text"}] * 2)], "used twice"),
    ([step("a", fields=[{"key": "k", "label": "", "kind": "text"}])], "label must be"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "slider"}])], "kind must be"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "text", "help": ""}])], "help must be"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "text", "required": "y"}])], "required is true or false"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "choice"}])], "needs 1 to 20 options"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "choice", "options": [{"value": "v", "label": "V", "x": 1}]}])], "an option is"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "choice", "options": [{"value": "v v", "label": "V"}]}])], "needs a value"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "choice", "options": [{"value": "v", "label": "V"}] * 2}])], "given twice"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "choice", "options": [{"value": "v", "label": "V", "hint": ""}]}])], "hint must be"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "text", "options": []}])], "only a choice has options"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "text", "default": 3}])], "default must be plain text"),
    ([step("a", fields=[{"key": "k", "label": "K", "kind": "choice", "default": "w", "options": [{"value": "v", "label": "V"}]}])], "one of its options"),
    ([step("a", fields=[{"key": f"k{n}", "label": "K", "kind": "text"} for n in range(11)])], "at most 10 fields"),
])
def test_bad_steps_are_refused_in_plain_words(bad, words):
    _, problems = check_setup_steps(bad)
    assert any(words in p for p in problems), problems


def test_a_manifest_with_bad_steps_is_refused_and_good_ones_are_kept():
    good, problems = check_manifest(manifest("buckets", [step("a")]), "buckets")
    assert problems == [] and good["setup_steps"][0]["endpoint"] == "/v1/setup/a"
    assert "setup_steps" not in check_manifest(manifest("buckets", None), "buckets")[0]
    assert "setup_steps" not in check_manifest(manifest("buckets", []), "buckets")[0]
    bad, problems = check_manifest(manifest("buckets", [step("a", extra=1)]), "buckets")
    assert bad is None and any("unknown keys" in p for p in problems)


def test_a_tools_answer_is_cleaned_to_fixed_parts():
    fields = [{"key": "k", "label": "K", "kind": "text"}]
    assert clean_answer({"status": "sideways"}, fields) is None
    assert clean_answer("done", fields) is None
    a = clean_answer({"status": "partly-done", "made": ["A role", "", 3, "x" * 500], "view": {
        "heading": "One change did not go through", "lead": "l", "error": "AWS said no.", "secret_extra": "dropped",
        "details": "AccessDenied: line one\nline two\x00", "link": {"url": "https://example.test/device", "label": "Open"},
        "items": [{"label": "A role", "state": "made", "cost": "Free", "text": "t"}, {"label": ""}, "x",
                  {"label": "Logs", "state": "exploded"}], "poll": True, "fields": [{"key": "bad key"}]}}, fields)
    assert a["status"] == "partly-done" and a["made"] == ["A role"]
    v = a["view"]
    assert "secret_extra" not in v and v["details"] == "AccessDenied: line one\nline two"
    assert v["link"]["url"] == "https://example.test/device" and v["poll"] is True
    assert v["items"] == [{"label": "A role", "text": "t", "cost": "Free", "state": "made"}, {"label": "Logs"}]
    assert v["fields"] == fields  # the tool's fields were not good: the manifest's stay
    ends = {"details": "\nThe setup file:\n\n{\n}\n"}     # the page saves the file as the tool made it
    assert clean_view({**ends, "mode": "setup-confirm"}, [])["details"] == "The setup file:\n\n{\n}\n"
    assert clean_view(ends, [])["details"] == "The setup file:\n\n{\n}"
    assert clean_view({"link": {"url": "http://plain.test", "label": "x"}}, [])  == {}
    assert clean_view({"link": {"url": "https://u:p" + "@x.test", "label": "x"}}, []) == {}
    assert clean_view({"link": {"url": "https://[::1", "label": "x"}}, []) == {}
    assert clean_view({"link": {"url": 5, "label": "x"}}, []) == {}
    assert clean_view(None, fields) == {"fields": fields}
    assert clean_view({"fields": [{"key": "n", "label": "N", "kind": "text"}]}, fields)["fields"][0]["key"] == "n"
    assert clean_view({"items": [{"label": ""}]}, []) == {}


def test_what_continue_sends_is_checked():
    assert check_input(None) == ({}, None)
    assert check_input({"name": "x"}) == ({"name": "x"}, None)
    for bad in ("x", {f"k{n}": "" for n in range(21)}, {"Bad Key": "x"}, {"k": 3}, {"k": "x" * 1001}):
        assert check_input(bad)[0] is None
    assert check_fields([], "w") == ([], [])


# ------------------------------------------------------------------ progress on the server


def test_progress_is_kept_in_the_first_runs_one_store_with_the_detail_beside_it(tmp_path):
    p = Progress(tmp_path / "d", clock=lambda: 0)
    assert p.read() == {}
    p.set("buckets", "a", "done")
    p.set("buckets", "b", "partly-done", ["A role"])
    # Done and skipped go in the owner sign-in's store, as tool:<tool>:<step>; the detail file holds only partly done.
    setup = SetupProgress(tmp_path / "d").view()["steps"]
    assert setup == {"tool:buckets:a": {"skipped": False}}
    assert (tmp_path / "d" / "tool-steps.json").stat().st_mode & 0o777 == 0o600
    again = Progress(tmp_path / "d").read()
    assert again["buckets/a"]["state"] == "done" and again["buckets/b"] == {"state": "partly-done", "made": ["A role"],
                                                                            "at": "1970-01-01T00:00:00Z"}
    p.set("buckets", "b", "skipped", ["A role"])  # skipped after part was made: what was made is kept
    assert p.read()["buckets/b"] == {"state": "skipped", "made": ["A role"], "at": "1970-01-01T00:00:00Z"}
    assert SetupProgress(tmp_path / "d").view()["steps"]["tool:buckets:b"] == {"skipped": True}
    p.set("buckets", "a", "pending")
    assert "buckets/a" not in p.read() and "tool:buckets:a" not in SetupProgress(tmp_path / "d").view()["steps"]
    p.keep_only(lambda tool, s: s != "b")
    assert p.read() == {} and SetupProgress(tmp_path / "d").view()["steps"] == {}
    p.finish()
    p.finish()
    assert SetupProgress(tmp_path / "d").finished()
    (tmp_path / "d" / "tool-steps.json").write_text("{not json")
    assert p.read() == {}
    (tmp_path / "d" / "tool-steps.json").write_text(json.dumps({"version": 2, "steps": {}}))
    assert p.read() == {}
    (tmp_path / "d" / "tool-steps.json").write_text(json.dumps({"version": 1, "steps": {
        "x/y": {"state": "odd"}, "x/z": {"state": "partly-done", "made": "no", "at": 5}}}))
    assert p.read() == {"x/z": {"state": "partly-done", "made": [], "at": ""}}
    (tmp_path / "d" / "tool-steps.json").write_bytes(b" " * 1_000_001)
    assert p.read() == {}


def test_a_setup_store_that_is_not_the_consoles_reads_as_nothing_and_is_not_written(tmp_path):
    p = Progress(tmp_path / "d")
    p.set("buckets", "a", "done")
    (tmp_path / "d" / "setup-progress.json").chmod(0o644)  # not one of the console's own files any more
    assert p.read() == {}
    with pytest.raises(ProgressError, match="could not save"):
        p.set("buckets", "a", "skipped")
    p.finish()  # only a mark: never raises
    (tmp_path / "d" / "setup-progress.json").chmod(0o600)

    def refused(step):
        raise StateError("not ours")
    p.setup.undo = refused
    with pytest.raises(ProgressError, match="could not save"):
        p.keep_only(lambda tool, s: False)


def test_a_folder_that_cannot_be_written_is_said(tmp_path):
    (tmp_path / "file").write_text("x")
    p = Progress(tmp_path / "file" / "below")
    with pytest.raises(ProgressError, match="could not save"):
        p.set("a", "b", "done")


def test_a_failed_write_leaves_no_half_file(tmp_path, monkeypatch):
    p = Progress(tmp_path)
    monkeypatch.setattr(os, "replace", lambda *a: (_ for _ in ()).throw(OSError("full")))
    with pytest.raises(ProgressError):
        p.set("a", "b", "done")
    assert list(tmp_path.iterdir()) == []


# ------------------------------------------------------------------ the routes


def test_no_tool_installed_ends_after_the_owner(world):
    world.sign_in()
    doc = state(world)
    assert doc["phase"] == "done" and doc["steps"] == [] and doc["current"] is None and doc["pending"] == 0
    assert [s["id"] for s in doc["console_steps"]] == ["setup-code", "owner"]


def test_steps_come_in_a_stable_order_tools_by_id(world):
    world.install("zeta", [step("one")])
    world.install("buckets", [step("aws-signin"), step("aws-changes"), step("bucket", skippable=True)])
    world.install("plain", None)
    world.sign_in()
    doc = state(world)
    assert ids(doc) == [("buckets", "aws-signin", "pending"), ("buckets", "aws-changes", "pending"),
                        ("buckets", "bucket", "pending"), ("zeta", "one", "pending")]
    assert doc["phase"] == "steps" and doc["current"] == {"tool": "buckets", "id": "aws-signin"} and doc["pending"] == 4
    assert doc["steps"][0]["tool_name"] == "Buckets"


def test_a_step_runs_through_the_tool_signed_and_resumes_after_the_page_closed(world):
    tool = world.install("buckets", [step("aws-signin"), step("bucket")])
    tool.answers["aws-signin"] = [{"status": "working", "view": {"code": "WDJB-MJHT", "poll": True}},
                                  {"status": "done", "view": {"heading": "Connected"}}]
    world.sign_in()
    r = world.client.post("/api/v1/setup/steps/buckets/aws-signin", json={"action": "start", "input": {"portal": "x"}})
    assert r.status_code == 200 and r.json()["answer"]["view"]["code"] == "WDJB-MJHT"
    assert r.json()["step"]["state"] == "pending"
    method, path, body, headers = tool.got[-1]
    assert (method, path, body) == ("POST", "/v1/setup/aws-signin", {"action": "start", "input": {"portal": "x"}, "made": []})
    assert headers["X-Tidewater-Person"].startswith("v1.")
    # The page is closed; a new page asks where things stand and polls the step: the tool says it is done.
    r = world.client.get("/api/v1/setup/steps/buckets/aws-signin")
    assert r.json()["step"]["state"] == "done"
    assert SetupProgress(world.data).view()["steps"]["tool:buckets:aws-signin"] == {"skipped": False}
    assert state(world)["current"] == {"tool": "buckets", "id": "bucket"}
    # Done is done: it is not run again, but its page can still be seen.
    assert world.client.post("/api/v1/setup/steps/buckets/aws-signin", json={}).status_code == 409
    assert world.client.get("/api/v1/setup/steps/buckets/aws-signin").status_code == 200


def test_steps_run_in_order(world):
    world.install("buckets", [step("a"), step("b")])
    world.sign_in()
    for r in (world.client.post("/api/v1/setup/steps/buckets/b", json={}),
              world.client.get("/api/v1/setup/steps/buckets/b")):
        assert r.status_code == 409 and "before this one" in r.json()["error"]


def test_another_tools_waiting_step_keeps_no_step_shut(world):
    # Connect on Redshift while S3 is not connected either: only the tool's own steps before it count.
    world.install("buckets", [step("a")])
    world.install("redshift", [step("turn-on", skippable=True), step("more", skippable=True)])
    world.sign_in()
    c = world.client
    assert c.get("/api/v1/setup/steps/redshift/turn-on").status_code == 200
    for r in (c.get("/api/v1/setup/steps/redshift/more"), c.post("/api/v1/setup/steps/redshift/more", json={}),
              c.post("/api/v1/setup/steps/redshift/more/skip")):
        assert r.status_code == 409 and "before this one" in r.json()["error"]
    world.transport.tools["redshift"].answers["turn-on"] = [{"status": "done"}]
    assert c.post("/api/v1/setup/steps/redshift/turn-on", json={}).json()["step"]["state"] == "done"
    assert c.post("/api/v1/setup/steps/redshift/more/skip").status_code == 200
    doc = state(world)
    assert doc["current"] == {"tool": "buckets", "id": "a"} and doc["phase"] == "steps" and doc["pending"] == 1


def test_partly_done_keeps_what_was_made_and_try_again_carries_on(world):
    tool = world.install("buckets", [step("aws-changes")])
    tool.answers["aws-changes"] = [{"status": "partly-done", "made": ["A limited role", "A sign-in for this computer"],
                                    "view": {"error": "AWS said no to the access log bucket.", "details": "AccessDenied"}},
                                   {"status": "working", "view": {"poll": True}},
                                   {"status": "done"}]
    world.sign_in()
    r = world.client.post("/api/v1/setup/steps/buckets/aws-changes", json={"action": "start"})
    assert r.json()["step"] == {"tool": "buckets", "id": "aws-changes", "state": "partly-done",
                                "made": ["A limited role", "A sign-in for this computer"]}
    doc = state(world)
    assert doc["steps"][0]["state"] == "partly-done" and doc["phase"] == "steps" and doc["pending"] == 1
    r = world.client.post("/api/v1/setup/steps/buckets/aws-changes", json={"action": "retry"})
    assert tool.got[-1][2]["made"] == ["A limited role", "A sign-in for this computer"]
    assert tool.got[-1][2]["action"] == "retry"
    assert r.json()["step"]["state"] == "partly-done"  # still working on it: what was made stays known
    r = world.client.get("/api/v1/setup/steps/buckets/aws-changes")
    assert r.json()["step"]["state"] == "done" and state(world)["phase"] == "done"


def test_skip_rules(world):
    world.install("buckets", [step("a"), step("b", skippable=True), step("c", skippable=True)])
    world.sign_in()
    c = world.client
    assert c.post("/api/v1/setup/steps/buckets/a/skip").json()["error"] == "This step cannot be skipped."
    assert c.post("/api/v1/setup/steps/buckets/c/skip").status_code == 409  # not its turn
    world.transport.tools["buckets"].answers["a"] = [{"status": "done"}]
    c.post("/api/v1/setup/steps/buckets/a", json={})
    r = c.post("/api/v1/setup/steps/buckets/b/skip")
    assert r.status_code == 200 and r.json()["step"]["state"] == "skipped"
    assert c.post("/api/v1/setup/steps/buckets/b/skip").json()["error"] == "This step is already skipped."
    assert state(world)["current"] == {"tool": "buckets", "id": "c"}
    # A skipped step can still be run later: it counts as pending again until the tool says done.
    world.transport.tools["buckets"].answers["b"] = [{"status": "waiting"}]
    assert c.post("/api/v1/setup/steps/buckets/b", json={}).json()["step"]["state"] == "pending"
    assert state(world)["current"] == {"tool": "buckets", "id": "b"}


def test_reading_a_skipped_step_leaves_it_skipped_and_the_next_tools_step_opens(world):
    # EC2 and Redshift beside each other: the web app reads the skipped step once more right after Skip for now.
    for tool in ("ec2", "redshift"):
        world.install(tool, [step("turn-on", skippable=True)])
    world.sign_in()
    c = world.client
    assert c.post("/api/v1/setup/steps/ec2/turn-on/skip").status_code == 200
    for status in ("waiting", "working", "partly-done"):
        world.transport.tools["ec2"].answers["turn-on"] = [{"status": status, "made": ["A role"]} if status == "partly-done" else {"status": status}]
        assert c.get("/api/v1/setup/steps/ec2/turn-on").json()["step"]["state"] == "skipped"
    assert state(world)["current"] == {"tool": "redshift", "id": "turn-on"}
    world.transport.tools["redshift"].answers["turn-on"] = [{"status": "waiting"}]
    assert c.get("/api/v1/setup/steps/redshift/turn-on").status_code == 200
    assert c.post("/api/v1/setup/steps/redshift/turn-on/skip").status_code == 200
    assert state(world)["phase"] == "done"
    # A tool that says it is done after all is done.
    world.transport.tools["ec2"].answers["turn-on"] = [{"status": "done"}]
    assert c.get("/api/v1/setup/steps/ec2/turn-on").json()["step"]["state"] == "done"


def test_a_tool_installed_later_adds_pending_steps_and_a_removed_one_drops_them(world):
    tool = world.install("buckets", [step("a")])
    tool.answers["a"] = [{"status": "done"}]
    world.sign_in()
    world.client.post("/api/v1/setup/steps/buckets/a", json={})
    assert state(world)["phase"] == "done"
    world.install("archive", [step("x"), step("y", skippable=True)])
    doc = state(world)
    assert doc["phase"] == "steps" and ids(doc)[:2] == [("archive", "x", "pending"), ("archive", "y", "pending")]
    assert ids(doc)[2] == ("buckets", "a", "done")
    world.remove("buckets")
    assert ids(state(world)) == [("archive", "x", "pending"), ("archive", "y", "pending")]
    assert "buckets/a" not in json.loads((world.data / "tool-steps.json").read_text())["steps"]
    # Installed again: its steps start over as pending.
    world.install("buckets", [step("a")])
    assert ("buckets", "a", "pending") in ids(state(world))


def test_a_step_the_tool_no_longer_lists_is_dropped(world):
    tool = world.install("buckets", [step("a", skippable=True), step("b")])
    world.sign_in()
    world.client.post("/api/v1/setup/steps/buckets/a/skip")
    tool.manifest = manifest("buckets", [step("b")])
    world.app.state.plugins.plugins(force=True)
    assert ids(state(world)) == [("buckets", "b", "pending")]
    assert json.loads((world.data / "tool-steps.json").read_text())["steps"] == {}


def test_a_tool_that_has_not_started_shows_as_waiting_and_keeps_its_progress(world):
    tool = world.install("buckets", [step("a", skippable=True), step("b")])
    world.sign_in()
    world.client.post("/api/v1/setup/steps/buckets/a/skip")
    world.install("late", [step("x")])
    world.transport.tools.pop("late")  # its service is not up yet
    # Restarted console: buckets is down too, so nothing of either manifest is known.
    world.app.state.plugins._plugins = {}
    world.transport.tools.pop("buckets")
    doc = state(world)
    assert doc["steps"] == [] and {w["tool"]: w["why"] for w in doc["waiting"]} == {"buckets": "waiting", "late": "waiting"}
    assert doc["phase"] == "done"
    world.transport.tools["buckets"] = tool
    world.app.state.plugins.plugins(force=True)
    assert ids(state(world))[0] == ("buckets", "a", "skipped")


def test_a_refused_tool_is_named(world):
    world.install("buckets", [step("a", colour=1)])
    world.sign_in()
    assert state(world)["waiting"] == [{"tool": "buckets", "name": "Tidewater for Amazon S3", "why": "refused"}]


def test_a_tool_that_fails_or_answers_oddly_changes_nothing(world):
    tool = world.install("buckets", [step("a")])
    world.sign_in()
    tool.answers["a"] = [{"status": "maybe"}]
    r = world.client.post("/api/v1/setup/steps/buckets/a", json={})
    assert r.status_code == 502 and "cannot read" in r.json()["error"]
    tool.answers["a"] = [(422, {"message": "That address is not an AWS sign-in address.", "problems": {"portal": "not one"}})]
    r = world.client.post("/api/v1/setup/steps/buckets/a", json={})
    assert r.status_code == 422 and r.json()["fields"] == {"portal": "not one"} and r.json()["error"].startswith("Buckets: ")
    world.transport.tools.pop("buckets")
    r = world.client.get("/api/v1/setup/steps/buckets/a")
    assert r.status_code == 502 and "did not answer" in r.json()["error"]
    assert state(world)["steps"][0]["state"] == "pending"


def test_bad_requests_are_refused(world):
    world.install("buckets", [step("a")])
    world.sign_in()
    c = world.client
    assert c.post("/api/v1/setup/steps/buckets/a", json={"action": "jump"}).status_code == 422
    assert c.post("/api/v1/setup/steps/buckets/a", json={"input": {"Bad Key": 1}}).status_code == 422
    assert c.post("/api/v1/setup/steps/buckets/a", json=[1]).status_code == 422
    assert c.post("/api/v1/setup/steps/buckets/nope", json={}).status_code == 404
    assert c.get("/api/v1/setup/steps/buckets/Bad_Id").status_code == 404
    assert c.post("/api/v1/setup/steps/buckets/nope/skip").status_code == 404


def test_a_progress_file_that_cannot_be_written_is_said(world, monkeypatch):
    tool = world.install("buckets", [step("a", skippable=True)])
    tool.answers["a"] = [{"status": "done"}]
    world.sign_in()
    world.app.state.tool_steps.progress.set("gone", "x", "done")  # a removed tool's record: dropped on the next read

    def no(*a, **k):
        raise ProgressError("Tidewater could not save this on the computer it runs on. Try again.")
    monkeypatch.setattr(Detail, "write", no)
    assert state(world)["steps"]  # reading still works
    assert world.client.post("/api/v1/setup/steps/buckets/a", json={}).status_code == 500
    assert world.client.post("/api/v1/setup/steps/buckets/a/skip").status_code == 500


def test_after_the_owner_exists_only_the_owner_runs_setup(world):
    world.install("buckets", [step("a")])
    c = world.client
    assert c.get("/api/v1/setup/steps").status_code == 401
    world.sign_in("someone", ("tidewater_admin",))
    for r in (c.get("/api/v1/setup/steps"), c.get("/api/v1/setup/steps/buckets/a"),
              c.post("/api/v1/setup/steps/buckets/a", json={}), c.post("/api/v1/setup/steps/buckets/a/skip")):
        assert r.status_code == 403
    world.sign_in()
    assert c.get("/api/v1/setup/steps").status_code == 200


@pytest.mark.parametrize("phase", ["setup-code", "owner"])
def test_before_the_owner_exists_only_setup_answers(world, phase):
    world.owner.now = phase
    world.install("buckets", [step("a")])
    c = world.client
    world.sign_in()  # even a session from before counts for nothing yet
    assert c.get("/api/v1/setup/steps").json() == {"phase": phase, "setup": "/signin/setup"}
    for path in ("/healthz", "/v1/console.json"):
        assert c.get(path, follow_redirects=False).status_code == 200, path
    # The owner sign-in's own pages and routes pass the gate (with it off, as here, they are not there: 404, not 307 or
    # 409); /signin/start and /api/v1/me answer as they always do.
    for path in ("/signin/setup", "/signin/setup/code", "/api/v1/setup", "/api/v1/setup/authenticator", "/app/assets/x.js",
                 "/api/v1/identity-center", "/api/v1/identity-center/file"):
        assert c.get(path, follow_redirects=False).status_code == 404, path
    assert c.get("/signin/start", follow_redirects=False).headers.get("location") != "/signin/setup"
    for path in ("/", "/app/", "/app/services"):
        r = c.get(path, follow_redirects=False)
        assert r.status_code == 307 and r.headers["location"] == "/signin/setup", path
    for r in (c.get("/api/v1/plugins"), c.post("/api/v1/setup/steps/buckets/a", json={}),
              c.get("/api/v1/setup/steps/buckets/a")):
        assert r.status_code == 409 and r.json()["setup"] == "/signin/setup"
    # The routes themselves say so too, when reached some other way.
    tool_steps = world.app.state.tool_steps
    bare = FastAPI()
    bare.include_router(fr_api.build_router(tool_steps, lambda r: {"id": "owner", "roles": []}))
    b = TestClient(bare)
    assert b.post("/api/v1/setup/steps/buckets/a/skip").status_code == 409
    world.owner.now = "ready"
    assert c.get("/api/v1/plugins").status_code == 200


def test_sample_mode_has_no_gate_and_keeps_progress_apart(tmp_path):
    app = create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_SAMPLE_TOOL": "off"}),
                     key=KEY, folder=None, owner=Owner("owner"))
    assert TestClient(app).get("/healthz").status_code == 200
    assert "/var/lib" not in str(app.state.tool_steps.progress.folder)
    folder = tmp_path / "p"
    folder.mkdir()
    app = create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), "TIDEWATER_CONSOLE_SAMPLE_TOOL": "off"}),
                     key=KEY, folder=folder)
    assert app.state.tool_steps.progress.folder == folder / ".tool-steps"


def test_the_stand_in_owner_is_the_console_team():
    o = AlreadySetUp("tidewater_admin")
    assert o.phase() == "ready" and o.is_owner({"roles": ["tidewater_admin"]}) and not o.is_owner({"roles": []})
    assert not o.is_owner({})


def test_the_data_folder_setting():
    assert load({}).state_dir == "~/.config/tidewater-console"
    assert load({"TIDEWATER_CONSOLE_STATE_DIR": "/srv/x"}).state_dir == "/srv/x"


def test_the_example_s3_manifest_in_the_docs_passes():
    text = (Path(__file__).resolve().parents[1] / "docs" / "tool-steps.md").read_text()
    block = text.split("```json first-run-example", 1)[1].split("```", 1)[0]
    m, problems = check_manifest(json.loads(block), "buckets")
    # No first-bucket step: setup ends when AWS is connected, and a bucket is made from the tool's own page.
    assert problems == [] and [(s["id"], s["kind"]) for s in m["setup_steps"]] == [("aws-connect", "aws-connect")]


# ------------------------------------------------------------------ joined with the owner sign-in (firstrun/)


PASSWORD = "four unrelated words here"


@pytest.fixture()
def joined(tmp_path, monkeypatch):
    """The real owner sign-in (TIDEWATER_CONSOLE_LOCAL_SIGNIN=on) in front of the tools' steps: no stand-in owner."""
    from tidewater_console.firstrun import kdf
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    transport = Transport()
    folder = tmp_path / "plugins.d"
    folder.mkdir()
    tok = tmp_path / "t.token"
    tok.write_text(TOKEN)
    os.chmod(tok, 0o600)
    transport.tools["buckets"] = Tool("buckets", [step("a", skippable=True)])
    (folder / "buckets.json").write_text(json.dumps({"id": "buckets", "base_url": "https://buckets:21101",
                                                     "token_file": str(tok)}))
    (tmp_path / "web").mkdir()
    (tmp_path / "web" / "index.html").write_text("<html>app</html>")
    settings = load({"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on",
                     "TIDEWATER_CONSOLE_URL": "https://console.test",
                     "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path / "web")})
    app = create_app(settings, key=KEY, folder=folder, caller=Caller(transport))
    return app, TestClient(app, base_url="https://console.test"), transport.tools["buckets"], tmp_path / "state"


def test_joined_the_owner_sign_in_comes_first_then_the_tools_steps(joined):
    app, c, tool, state_dir = joined
    assert isinstance(app.state.tool_steps.owner, FirstRunOwner)
    # Before the owner: the owner sign-in's own page and state answer; everything else waits for it.
    assert c.get("/app/", follow_redirects=False).headers["location"] == "/signin/setup"
    assert c.get("/signin/setup").status_code == 200 and c.get("/api/v1/setup").json()["owner"] is False
    assert c.get("/api/v1/setup/steps").json() == {"phase": "setup-code", "setup": "/signin/setup"}
    assert c.get("/api/v1/me").status_code == 401 and c.get("/api/v1/plugins").status_code == 409
    assert c.post("/api/v1/setup/help", json={"topic": "code"}).status_code == 200  # help at the setup code too
    # The setup code and the owner (the owner sign-in's routes), then the authenticator skipped.
    code = app.state.first_run.codes.make("setup")
    assert c.post("/signin/setup/code", data={"code": code}, follow_redirects=False).status_code == 303
    assert c.post("/signin/setup/owner", data={"name": "Sam Rivera", "password": PASSWORD, "password_again": PASSWORD},
                  follow_redirects=False).status_code == 303
    assert c.post("/signin/setup/authenticator/skip", follow_redirects=False).status_code == 303
    assert c.get("/api/v1/me").json()["identity"] == "owner"
    # Then the tool's steps, as the owner; done and skipped land in the one setup store as tool:<tool>:<step>.
    doc = c.get("/api/v1/setup/steps").json()
    assert doc["phase"] == "steps" and doc["current"] == {"tool": "buckets", "id": "a"}
    assert c.get("/api/v1/setup").json()["progress"]["finished"] is False
    assert c.post("/api/v1/setup/steps/buckets/a/skip").status_code == 200
    view = c.get("/api/v1/setup").json()["progress"]
    assert view["steps"]["tool:buckets:a"] == {"skipped": True} and view["steps"]["authenticator"] == {"skipped": True}
    assert c.get("/api/v1/setup/steps").json()["phase"] == "done"
    assert c.get("/api/v1/setup").json()["progress"]["finished"] is True
    # Signed out: help and the steps want a sign-in again.
    c.cookies.clear()
    assert c.post("/api/v1/setup/help", json={"topic": "code"}).status_code == 401
    assert c.get("/api/v1/setup/steps").status_code == 401


def test_joined_only_the_owner_runs_the_steps_and_an_unreadable_owner_file_is_not_set_up(joined, tmp_path):
    app, c, tool, state_dir = joined
    o = app.state.tool_steps.owner
    assert not o.is_owner({"id": "someone", "roles": ["tidewater_admin"]}) and o.is_owner({"id": "owner", "roles": []})
    state_dir.mkdir(exist_ok=True)
    (state_dir / "owner.json").write_text("{}")
    (state_dir / "owner.json").chmod(0o644)  # not one of the console's files: never counts as set up
    assert o.phase() == "setup-code"
    app.state.first_run.slot.provider = object()  # an identity provider in use: the team can sign in before the owner
    assert o.phase() == "ready"


def test_an_admin_who_does_not_run_setup_is_told_so_and_the_owner_and_others_hear_nothing(world):
    # The pages then don't ask /api/v1/setup/steps, which is refused.
    me = lambda: world.client.get("/api/v1/me").json()
    world.sign_in("someone")
    assert me()["runs_setup"] is False and world.client.get("/api/v1/setup/steps").status_code == 403
    world.sign_in()
    assert "runs_setup" not in me() and world.client.get("/api/v1/setup/steps").status_code == 200
    world.sign_in("reader", ("reader",))
    assert "runs_setup" not in me()


def test_a_progress_that_cannot_be_tidied_still_lists_the_steps(world, monkeypatch):
    world.install("buckets", [step("a")])
    world.sign_in()

    def no(*a, **k):
        raise ProgressError("Tidewater could not save this on the computer it runs on. Try again.")
    monkeypatch.setattr(Progress, "keep_only", no)
    assert ids(state(world)) == [("buckets", "a", "pending")]
