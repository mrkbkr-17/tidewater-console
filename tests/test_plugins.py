"""The plug-in loader (console plug-ins contract v1): registration files, manifest checks, the signed person
header, pages, plan and apply with the before_apply seam, Needs you, Now lines and agent rows.

Offline: the made-up tool is the console's own sample tool (tidewater_console/sample.py), served in process with
no sockets, so the console's signed header is checked the way every tool checks it.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console.plugins import hooks
from tidewater_console.plugins.api import build_router
from tidewater_console.plugins.client import Caller, PluginError, page_path, read_token, sign_person
from tidewater_console.plugins.registry import Registry, check_manifest, check_registration

from tidewater_console import sample

TOKEN = "made-up-token-" + "y" * 40


def tool_app(state: sample.Lamps) -> TestClient:
    app = FastAPI()
    app.include_router(sample.tool_router(state, TOKEN, "http://lamps.test"))
    return TestClient(app)


class InProcess:
    """A transport that hands each call to an in-process tool by its address, without sockets."""

    def __init__(self) -> None:
        self.services: dict[str, TestClient] = {}
        self.calls: list[tuple[str, str, dict[str, str]]] = []
        self.down: set[str] = set()

    def __call__(self, method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float):
        parts = urlsplit(url)
        self.calls.append((method, url, headers))
        if parts.netloc in self.down or parts.netloc not in self.services:
            raise PluginError(502, "it did not answer")
        target = parts.path + (f"?{parts.query}" if parts.query else "")
        r = self.services[parts.netloc].request(method, target, headers=headers, content=body)
        return r.status_code, r.content


def token_file(tmp_path: Path, mode: int = 0o600) -> Path:
    p = tmp_path / "lamps.token"
    p.write_text(TOKEN + "\n")
    os.chmod(p, mode)
    return p


def register(folder: Path, tok: Path, pid: str = "lamps", base: str = "http://lamps.test", **extra: Any) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    f = folder / f"{pid}.json"
    f.write_text(json.dumps({"id": pid, "base_url": base, "manifest": "/v1/plugin.json", "token_file": str(tok), **extra}))
    return f


PEOPLE = {"pat": {"id": "pat", "name": "Pat Reader", "roles": ["reader"]},   # no admin
          "kim": {"id": "kim", "name": "Kim Lane", "roles": ["tidewater_admin"]},
          "sam": {"id": "sam", "name": "Sam Rivera", "roles": ["tidewater_admin"]}}


@pytest.fixture()
def world(tmp_path):
    state = sample.Lamps()
    transport = InProcess()
    transport.services["lamps.test"] = tool_app(state)
    tok = token_file(tmp_path)
    folder = tmp_path / "plugins.d"
    register(folder, tok)
    caller = Caller(transport, timeout=1)
    registry = Registry(folder, caller.fetch_manifest)
    app = FastAPI()
    app.include_router(build_router(registry, caller, lambda r: PEOPLE.get(r.headers.get("x-test-person", ""))))
    client = TestClient(app)
    hooks.register_before_apply(None)
    yield {"tool": state, "transport": transport, "client": client, "registry": registry, "folder": folder, "tok": tok}
    hooks.register_before_apply(None)


def get(w, path, who="sam", **kw):
    return w["client"].get(path, headers={"x-test-person": who}, **kw)


def post(w, path, body, who="sam"):
    return w["client"].post(path, json=body, headers={"x-test-person": who})


# ------------------------------------------------------------ registration and manifest checks

def test_registration_rules_in_plain_words():
    ok, problems = check_registration({"id": "buckets", "base_url": "http://127.0.0.1:21101", "token_file": "/x"}, "buckets")
    assert problems == [] and ok["manifest"] == "/v1/plugin.json"
    _, p = check_registration({"id": "buckets", "base_url": "http://127.0.0.1:1", "token_file": "/x"}, "other")
    assert "named other.json" in p[0]
    _, p = check_registration({"id": "Bad_Id", "base_url": "ftp://x", "token_file": "/x"}, "Bad_Id")
    assert any("lower case" in x for x in p) and any("http or https" in x for x in p)
    _, p = check_registration({"id": "x1", "base_url": "http://user:pw@host:1", "token_file": "/x"}, "x1")
    assert any("plain http" in x for x in p)
    # Without a token only on this machine (a tool's lab-only open mode).
    assert check_registration({"id": "x1", "base_url": "http://127.0.0.1:9"}, "x1")[1] == []
    assert "token_file is needed" in check_registration({"id": "x1", "base_url": "http://198.51.100.5:9"}, "x1")[1][0]
    assert check_registration([1], "x")[1] == ["the file must hold a JSON object"]


def test_manifest_gets_its_own_menu_entry():
    m = {**sample.Lamps().manifest("http://lamps.test"), "future_field": {"ignored": True}}
    good, problems = check_manifest(m, "lamps")
    assert problems == [] and [t["key"] for t in good["tabs"]] == ["lamps", "lamps-overview", "energy", "chat", "fans", "motors", "timers", "records", "clean-up", "query"]
    assert good["tabs"][3]["kind"] == "chat"
    assert "future_field" not in good  # unknown fields are ignored, not refused
    assert good["section"] == {"label": "Lamps"}            # its own menu entry, named after the tool by default
    own, problems = check_manifest({**m, "section": {"label": "Lights"}, "tabs": [{**m["tabs"][0], "section": "data"}],
                                    "home": {}, "agents": [{"key": "lamp-check", "label": "Lamp check"}]}, "lamps")
    assert problems == [] and own["section"] == {"label": "Lights"}   # an old tab "section" is read, not used
    _, problems = check_manifest({**m, "menu": [{"label": "Lamps"}]}, "lamps")
    assert any("one menu entry of its own" in p for p in problems)
    _, problems = check_manifest({**m, "contract": "v2"}, "lamps")
    assert problems == ["contract must be 'v1' (it says 'v2'): install a version of the tool made for contract v1, or a newer console"]
    _, problems = check_manifest({**m, "id": "other"}, "lamps")
    assert "not the registered id" in problems[0]
    tab = {**m["tabs"][0], "page": {"kind": "chart", "source": "/elsewhere"}}
    _, problems = check_manifest({**m, "tabs": [tab, tab]}, "lamps")
    assert any("used twice" in p for p in problems) and any("page needs a kind" in p for p in problems)


# ------------------------------------------------------------ the signed person header

def test_the_header_is_what_a_tool_accepts():
    value = sign_person(TOKEN, "7", "Pat Reader", ["reader"], "lamps", now=1_000_000)
    assert sample.read_person(TOKEN, value, "lamps", now=1_000_010) == {"id": "7", "name": "Pat Reader", "roles": ["reader"]}
    assert sample.read_person(TOKEN, value, "another-tool", now=1_000_010) is None
    assert sample.read_person(TOKEN, value, "lamps", now=1_000_000 + 200) is None  # two minutes, then gone
    assert sample.read_person("another-token-" + "z" * 40, value, "lamps", now=1_000_010) is None


def test_a_token_file_others_can_read_is_refused(tmp_path):
    assert read_token(str(token_file(tmp_path))) == TOKEN
    loose = token_file(tmp_path, 0o644)
    with pytest.raises(PluginError, match="readable by its owner only"):
        read_token(str(loose))


def test_page_addresses_stay_under_pages():
    assert page_path("buckets/my bucket") == "/v1/pages/buckets/my%20bucket"
    for bad in ("../plan", "a/../../apply", "", "/"):
        with pytest.raises(PluginError):
            page_path(bad)


# ------------------------------------------------------------ the registry

def test_files_come_and_go_and_a_down_tool_keeps_its_tabs(world):
    reg, folder = world["registry"], world["folder"]
    [p] = reg.plugins()
    assert p.state == "ok" and p.name == "Lamps (sample)"
    world["transport"].down.add("lamps.test")
    [p] = reg.plugins(force=True)
    assert p.state == "down" and p.usable and "did not answer" in p.reasons[0]
    (folder / "broken.json").write_text("{not json")
    states = {x.id: x.state for x in reg.plugins()}
    assert states == {"broken": "refused", "lamps": "down"}  # a changed folder is read again at once
    (folder / "lamps.json").unlink()
    assert [x.id for x in reg.plugins()] == ["broken"]


def test_no_folder_means_no_plug_ins(tmp_path):
    assert Registry(None, lambda r: {}).plugins() == []
    assert Registry(tmp_path / "missing", lambda r: {}).plugins() == []


# ------------------------------------------------------------ what each person sees

def test_an_admin_sees_every_tab_and_every_registration(world):
    pat = get(world, "/api/v1/plugins", "pat").json()
    assert pat["plugins"] == [] and "registered" not in pat
    sam = get(world, "/api/v1/plugins").json()
    assert [t["key"] for t in sam["plugins"][0]["tabs"]] == ["lamps", "lamps-overview", "energy", "chat", "fans", "motors", "timers", "records", "clean-up", "query"]
    assert sam["registered"][0]["state"] == "ok" and sam["plugins"][0]["agents"][0]["label"] == "Lamp check"
    assert world["client"].get("/api/v1/plugins").status_code == 401


def test_the_team_role_is_a_setting(tmp_path):
    state = sample.Lamps("operators")
    transport = InProcess()
    transport.services["lamps.test"] = tool_app(state)
    register(tmp_path / "p", token_file(tmp_path))
    caller = Caller(transport, timeout=1)
    app = FastAPI()
    app.include_router(build_router(Registry(tmp_path / "p", caller.fetch_manifest), caller,
                                    lambda r: {"id": "o", "name": "Op", "roles": ["operators"]}, team_role="operators"))
    doc = TestClient(app).get("/api/v1/plugins").json()
    assert "registered" in doc and [t["key"] for t in doc["plugins"][0]["tabs"]] == ["lamps", "lamps-overview", "energy", "chat", "fans", "motors", "timers", "records", "clean-up", "query"]


def test_a_refused_plug_in_shows_only_on_services(world, monkeypatch):
    real = world["tool"].manifest
    monkeypatch.setattr(world["tool"], "manifest", lambda base: {**real(base), "sections": [{"label": "Lamp land"}]})
    world["registry"].plugins(force=True)
    sam = get(world, "/api/v1/plugins").json()
    assert sam["plugins"] == []
    assert sam["registered"][0]["state"] == "refused"
    assert "one menu entry of its own" in sam["registered"][0]["reasons"][0]


def test_pages_pass_through_with_the_person(world):
    r = get(world, "/api/v1/plugins/lamps/pages/lamps", "kim")
    assert r.status_code == 200 and r.json()["kind"] == "list"
    d = get(world, "/api/v1/plugins/lamps/pages/lamps/hall", "kim").json()
    assert d["kind"] == "detail" and {"label": "Room", "value": "Hall"} in d["facts"]
    sent = world["transport"].calls[-1][2]["X-Tidewater-Person"]
    assert sample.read_person(TOKEN, sent, "lamps")["name"] == "Kim Lane"
    assert get(world, "/api/v1/plugins/lamps/pages/nothing").json()["error"] == "Lamps (sample): no such page"
    assert get(world, "/api/v1/plugins/nobody/pages/lamps").status_code == 404
    # A browser's ".." never reaches a tool: normalised to another console address, or refused when encoded.
    assert get(world, "/api/v1/plugins/lamps/pages/../plan").status_code == 405
    assert get(world, "/api/v1/plugins/lamps/pages/%2e%2e/plan").status_code == 400
    assert not [c for c in world["transport"].calls if "plan" in c[1]]



def test_links_and_copy_boxes_pass_through(world):
    """Contract v1 grows by page links[] and fact copy: true (2026-12-15); the console passes them on unchanged."""
    d = get(world, "/api/v1/plugins/lamps/pages/lamps/hall", "kim").json()
    url, card = d["links"]
    assert url["url"].startswith("https://") and url["new_window"] is True
    assert card["open"] == "/v1/pages/lamps/hall/reach" and "url" not in card
    r = get(world, "/api/v1/plugins/lamps/pages/lamps/hall/reach", "kim").json()
    assert r["kind"] == "detail" and r["example"] is True
    copies = [f for f in r["facts"] if f.get("copy")]
    assert [f["label"] for f in copies] == ["Address", "Commands"] and "\n" in copies[1]["value"]
    assert get(world, "/api/v1/plugins/lamps/pages/lamps/nobody/reach", "kim").json()["error"] == "Lamps (sample): no such page"

def test_plan_confirm_apply(world):
    form = get(world, "/api/v1/plugins/lamps/forms/lamp", "kim").json()
    assert form["kind"] == "form" and form["submit"]["plan"] == {"action": "create"}
    refused = post(world, "/api/v1/plugins/lamps/plan", {"action": "create", "fields": {"room": "two words"}}, "kim")
    assert refused.status_code == 422 and refused.json()["fields"] == {"room": "one word, letters only"}
    planned = post(world, "/api/v1/plugins/lamps/plan", {"action": "create", "fields": {"room": "attic"}}, "kim").json()
    assert planned["plan"] == {"action": "create", "lamp": "attic"} and "attic" not in world["tool"].lamps
    done = post(world, "/api/v1/plugins/lamps/apply", {"plan": planned["plan"], "extra": "dropped"}, "kim").json()
    assert done["status"] == "done" and world["tool"].lamps["attic"]["on"] is True
    assert post(world, "/api/v1/plugins/lamps/apply", {}, "kim").status_code == 422
    # A removal needs the name typed back; the tool checks it too.
    gone = post(world, "/api/v1/plugins/lamps/plan", {"action": "remove", "lamp": "attic"}).json()
    assert gone["confirm_name"] == "attic"
    assert post(world, "/api/v1/plugins/lamps/apply", {"plan": gone["plan"]}).status_code == 422
    assert post(world, "/api/v1/plugins/lamps/apply", {"plan": gone["plan"], "confirm": "attic"}).json()["status"] == "done"
    assert "attic" not in world["tool"].lamps


def test_before_apply_seam_can_hold_an_apply(world):
    seen = []

    def hold(plugin, body, person):
        seen.append((plugin, body, person["name"]))
        return {"status": "held", "message": "Waiting for another step."}
    hooks.register_before_apply(hold)
    plan = {"action": "switch", "lamp": "hall", "on": True}
    r = post(world, "/api/v1/plugins/lamps/apply", {"plan": plan, "confirm": "hall"}, "kim")
    assert r.json() == {"status": "held", "message": "Waiting for another step."}
    assert world["tool"].lamps["hall"]["on"] is False and seen == [("lamps", {"plan": plan, "confirm": "hall"}, "Kim Lane")]
    assert hooks.installed()
    hooks.register_before_apply(lambda *a: None)
    assert post(world, "/api/v1/plugins/lamps/apply", {"plan": plan}, "kim").json()["status"] == "done"
    assert world["tool"].lamps["hall"]["on"] is True


def test_needs_you_items_and_answers(world):
    n = get(world, "/api/v1/plugins/needs", "kim").json()
    assert n["total"] == 1 and n["items"][0]["plugin"] == "lamps" and n["items"][0]["choices"][0]["suggested"] is True
    assert ("GET", "http://lamps.test/v1/needs?user=kim") == world["transport"].calls[-1][:2]
    a = post(world, "/api/v1/plugins/lamps/needs/off:hall/answer", {"choice": "on"}, "kim").json()
    assert a["status"] == "plan" and a["plan"] == {"action": "switch", "lamp": "hall", "on": True}
    assert post(world, "/api/v1/plugins/lamps/needs/off:hall/answer", {"choice": "later"}, "kim").json() == {"status": "snoozed"}
    assert get(world, "/api/v1/plugins/needs", "kim").json()["total"] == 0
    assert post(world, "/api/v1/plugins/lamps/needs/off:hall/answer", {"choice": "x", "own_words": "y"}, "kim").status_code == 422
    world["transport"].down.add("lamps.test")
    assert get(world, "/api/v1/plugins/needs", "kim").json() == {"items": [], "total": 0, "not_answering": ["Lamps (sample)"]}


def test_now_lines_and_agent_rows_are_for_the_team(world):
    assert get(world, "/api/v1/plugins/now", "pat").json() == {"lines": []}
    assert get(world, "/api/v1/plugins/agents", "pat").json() == {"rows": []}
    [line] = get(world, "/api/v1/plugins/now").json()["lines"]
    assert line["label"] == "Lamps" and line["tone"] == "attention" and line["numbers"] == [{"label": "Lamps", "value": 3}]
    [row] = get(world, "/api/v1/plugins/agents").json()["rows"]
    assert row["label"] == "Lamp check" and row["tone"] == "attention" and row["tab"] == "lamps"
    world["transport"].down.add("lamps.test")
    assert get(world, "/api/v1/plugins/now").json()["lines"][0]["tone"] == "broken"
    assert get(world, "/api/v1/plugins/agents").json()["rows"][0]["line"] == "Lamps (sample) did not answer."


def test_console_json_for_installers(world):
    doc = world["client"].get("/v1/console.json").json()
    assert doc["contract"] == "v1" and doc["plugins_dir"].endswith("plugins.d")


def test_sample_overview_is_a_dashboard():
    """The stand-in tool's overview carries the dashboard parts (contract section 4): charts, checks, activity."""
    from tidewater_console.sample import Lamps
    doc = Lamps(team_role="team").page("overview")
    assert doc["kind"] == "summary" and doc["example"] is True
    assert {c["key"] for c in doc["charts"]} == {"power", "hours"}
    assert all(len(s["points"]) == 14 for c in doc["charts"] for s in c["series"])
    assert doc["checks"] and doc["activity"]


# ------------------------------------------------------------ the chat page kind and its signed send

def test_chat_page_and_signed_send(world):
    page = get(world, "/api/v1/plugins/lamps/pages/chat").json()
    assert page["kind"] == "chat" and page["cards"][0]["pick"] == 1 and page["updates"]
    sent = post(world, "/api/v1/plugins/lamps/chat/chat", {"message": "What needs me?"}).json()
    assert sent["reply"].startswith("This is the sample house") and sent["updates"]
    method, url, headers = world["transport"].calls[-1]
    assert method == "POST" and url == "http://lamps.test/v1/pages/chat/send"
    assert sample.read_person(TOKEN, headers["X-Tidewater-Person"], "lamps")["name"] == "Sam Rivera"
    page = get(world, "/api/v1/plugins/lamps/pages/chat").json()
    owner, reply = page["lines"]
    assert owner == {**owner, "who": "owner", "text": "What needs me?"}
    assert reply["who"] == "coordinator" and reply["status"] == page["status"] and not page["updates"]
    # A tap sends the card and the one-based choice only.
    done = post(world, "/api/v1/plugins/lamps/chat/chat", {"card": "ask-bulbs", "choice": 2}).json()
    assert done["cards"] == [] and "Daylight" in done["reply"]


def test_chat_send_is_checked_before_it_reaches_the_tool(world):
    calls = world["transport"].calls
    before = len(calls)
    bad = [{}, {"message": ""}, {"message": "  "}, {"message": "x" * 8001}, {"message": "hi", "card": "ask-bulbs"},
           {"card": "ask-bulbs"}, {"card": "ask-bulbs", "choice": 0}, {"card": "ask-bulbs", "choice": True},
           {"card": "ask-bulbs", "choice": 1, "text": "and words"}, {"card": "ask-bulbs", "text": "x" * 301},
           {"card": "", "choice": 1}, {"message": "hi", "plan": {}}, {"card": 5, "choice": 1}]
    for body in bad:
        assert post(world, "/api/v1/plugins/lamps/chat/chat", body).status_code == 422, body
    assert world["client"].post("/api/v1/plugins/lamps/chat/chat", content=b"[1]",
                                headers={"x-test-person": "sam", "content-type": "application/json"}).status_code == 422
    # Only a chat tab, only for those it is for, only when signed in.
    assert post(world, "/api/v1/plugins/lamps/chat/lamps", {"message": "hi"}).status_code == 404
    assert post(world, "/api/v1/plugins/lamps/chat/nothing", {"message": "hi"}).status_code == 404
    assert post(world, "/api/v1/plugins/lamps/chat/chat", {"message": "hi"}, "pat").status_code == 404
    assert world["client"].post("/api/v1/plugins/lamps/chat/chat", json={"message": "hi"}).status_code == 401
    assert len(calls) == before or all("/send" not in c[1] for c in calls[before:])
    # The tool's own refusal passes on in plain words, without a retry.
    r = post(world, "/api/v1/plugins/lamps/chat/chat", {"card": "gone", "choice": 1})
    assert r.status_code == 404 and r.json()["error"] == "Lamps (sample): That question was answered already."
    assert sum("/send" in c[1] for c in calls[before:]) == 1


def test_chat_send_waits_longer_than_other_calls(world, monkeypatch):
    seen = []
    real = world["transport"]

    def timed(method, url, headers, body, timeout):
        seen.append((url.rsplit("/", 1)[-1], timeout))
        return real(method, url, headers, body, timeout)
    world["registry"].plugins()  # manifest read first, with the usual wait
    world["registry"].fetch_manifest.__self__.transport = timed
    monkeypatch.setenv("TIDEWATER_CONSOLE_CHAT_TIMEOUT", "90")
    monkeypatch.setenv("TIDEWATER_CONSOLE_WORK_TIMEOUT", "30")
    post(world, "/api/v1/plugins/lamps/chat/chat", {"message": "hi"})
    get(world, "/api/v1/plugins/lamps/pages/chat")
    assert seen == [("send", 90.0), ("chat", 30.0)]  # a page waits TIDEWATER_CONSOLE_WORK_TIMEOUT


def test_a_tab_of_a_kind_from_a_newer_tool_is_kept_and_said_and_a_bad_kind_is_refused():
    m = sample.Lamps().manifest("http://lamps.test")
    _, problems = check_manifest({**m, "tabs": [{**m["tabs"][2], "page": {"kind": "Talk!", "source": "/v1/pages/chat"}}]}, "lamps")
    assert any("chat" in p for p in problems)
    m = {k: v for k, v in m.items() if k not in ("agents", "home")}
    got, problems = check_manifest({**m, "tabs": [{**m["tabs"][2], "page": {"kind": "talk", "source": "/v1/pages/chat"}}]}, "lamps")
    assert problems == [] and got["tabs"][0]["kind"] == "talk" and "'talk'" in got["newer"][0]


# ------------------------------------------------------------ Home's lead card and the agent page template

def test_home_lead_and_agent_pages_in_the_manifest():
    m = sample.Lamps().manifest("http://lamps.test")
    good, problems = check_manifest(m, "lamps")
    assert problems == [] and good["home"] == {"lead": "lamps-overview"}
    assert good["agents"] == [{"key": "lamp-check", "label": "Lamp check", "page": "/v1/pages/agents/lamp-check", "tabs": ["lamps"]}]
    for bad in ({"lead": "lamps"}, {"lead": "nope"}):   # a list tab, an unknown tab
        _, problems = check_manifest({**m, "home": bad}, "lamps")
        assert problems == ["home lead must name one of this tool's summary tabs"]
    passed_over, problems = check_manifest({**m, "home": "lamps-overview"}, "lamps")   # not an object: no lead, tool kept
    assert problems == [] and passed_over["home"] == {}
    no_claim, problems = check_manifest({**m, "home": {}}, "lamps")
    assert problems == [] and no_claim["home"] == {}
    agent = m["agents"][0]
    _, problems = check_manifest({**m, "agents": [{**agent, "page": "/elsewhere"}]}, "lamps")
    assert problems == ["agent 'lamp-check': page must be a /v1/pages/ address"]
    _, problems = check_manifest({**m, "agents": [{**agent, "tabs": ["not-a-tab"]}]}, "lamps")
    assert problems == ["agent 'lamp-check': tabs must name this tool's own tabs"]


def test_lead_claim_and_agent_page_reach_the_console(world):
    [tool] = get(world, "/api/v1/plugins").json()["plugins"]
    assert tool["home"] == {"lead": "lamps-overview"}
    [row] = get(world, "/api/v1/plugins/agents").json()["rows"]
    assert row["page"] == "/v1/pages/agents/lamp-check" and row["tabs"] == ["lamps"]
    page = get(world, "/api/v1/plugins/lamps/pages/agents/lamp-check").json()
    assert page["kind"] == "summary" and len(page["how"]["steps"]) == 4 and page["how"]["never"]
    running = next(r for r in page["runs"] if r.get("running"))
    peek = get(world, "/api/v1/plugins/lamps/pages/" + running["peek"][len("/v1/pages/"):]).json()
    assert peek["kind"] == "detail" and peek["running"] is True and peek["log"][0]["text"].startswith("Woke up")
    overview = get(world, "/api/v1/plugins/lamps/pages/overview").json()
    assert overview["hero"]["value"] == 2 and overview["hero"]["of"] == 3 and len(overview["hero"]["series"]) == 14
    lanes = overview["timeline"]["lanes"]
    assert [lane["key"] for lane in lanes] == ["hall", "kitchen", "check"] and all(s["from"] < s["to"] for lane in lanes for s in lane["spans"])


# ------------------------------------------------------------ Ctrl K finds a list tab's rows (bucket-search)

def test_a_list_tab_may_be_marked_find_and_nothing_else_may():
    m = sample.Lamps().manifest("http://lamps.test")
    good, problems = check_manifest(m, "lamps")
    assert problems == [] and good["tabs"][0]["find"] is True and "find" not in good["tabs"][1]
    for bad in ({**m["tabs"][0], "find": "yes"}, {**m["tabs"][1], "find": True}):   # not a boolean; not a list tab
        _, problems = check_manifest({**m, "tabs": [bad, *m["tabs"][2:]]}, "lamps")
        assert any("find is true or false, and only on a list tab" in p for p in problems)
    off, problems = check_manifest({**m, "tabs": [{**m["tabs"][0], "find": False}, *m["tabs"][1:]]}, "lamps")
    assert problems == [] and "find" not in off["tabs"][0]
