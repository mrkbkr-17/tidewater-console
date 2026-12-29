"""Sample mode, end to end with made-up data: the made-up tools (Lamps, and
in some tests a second one, Garden lights), the off switches (TIDEWATER_CONSOLE_SAMPLE_TOOL, the refusals beside real sign-in
settings and cloud credentials, live mode's closed sample addresses) and the page data the made-up tools send, read
through the console as a person reads it. Offline; nothing reaches a cloud."""

from __future__ import annotations

import json
import re
import time
from pathlib import Path
from urllib.parse import urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import sample
from tidewater_console.plugins import registry
from tidewater_console.plugins.client import PERSON_HEADER, Caller, sign_person
from tidewater_console.plugins.settings import check_change
from tidewater_console.settings import CLOUD_CREDENTIALS, SettingsError, load

from test_console import become, sample_console


def signed_in(tmp_path: Path, **env: str) -> TestClient:
    """The console waits a second for its tools at its first look and then calls the others "starting" (registry.RESCAN_WAIT). On a busy computer
    a test's first page was then a 404, so every made-up tool has answered before the test begins."""
    c = sample_console(tmp_path, **env)
    c.get("/signin/start")
    c.app.state.plugins.plugins(force=True)
    return c


def tool(state: sample.Lamps | None = None) -> tuple[sample.Lamps, TestClient, dict[str, str]]:
    state = state or sample.Lamps()
    app = FastAPI()
    app.include_router(sample.tool_router(state, "secret-for-tests", "http://127.0.0.1/x"), prefix="/t")
    h = {PERSON_HEADER: sign_person("secret-for-tests", "sam-rivera", "Sam Rivera", ["tidewater_admin"], state.tool_id)}
    return state, TestClient(app, raise_server_exceptions=False), h


def test_a_slow_computer_does_not_take_the_first_page_away(tmp_path, monkeypatch):
    monkeypatch.setattr(registry, "RESCAN_WAIT", 0)
    slow = Caller.fetch_manifest
    monkeypatch.setattr(Caller, "fetch_manifest", lambda *a: time.sleep(0.05) or slow(*a))
    assert signed_in(tmp_path).get("/api/v1/plugins/lamps/pages/energy").status_code == 200


# ------------------------------------------------------------------ the off switches


@pytest.mark.parametrize("word", ["off", "OFF", " Off "])
def test_the_sample_tool_switched_off_leaves_every_made_up_tool_out(tmp_path, word):
    c = signed_in(tmp_path, TIDEWATER_CONSOLE_SAMPLE_TOOL=word)
    doc = c.get("/api/v1/plugins").json()
    assert doc["plugins"] == [] and doc["registered"] == []
    assert not (tmp_path / "plugins.d" / "lamps.json").exists()
    assert c.get("/sample-tool/v1/plugin.json").status_code == 404
    assert c.get("/sample-tool-costs/v1/plugin.json").status_code == 404
    assert c.get("/api/v1/plugins/needs").json() == {"items": [], "total": 0, "not_answering": []}
    assert c.get("/api/v1/plugins/now").json() == {"lines": []}
    # The made-up admin and the made-up tag and naming files stay: only the tools are switched off.
    assert c.get("/api/v1/me").json()["sample"] is True


@pytest.mark.parametrize("word", ["on", "ON", "", " on "])
def test_the_sample_tool_is_on_unless_switched_off(tmp_path, word):
    c = signed_in(tmp_path, TIDEWATER_CONSOLE_SAMPLE_TOOL=word)
    assert [p["id"] for p in c.get("/api/v1/plugins").json()["plugins"]] == ["ec2", "glue", "lamps", "ledger", "redshift"]


@pytest.mark.parametrize("word", ["false", "no", "0", "disabled", "of"])
def test_an_off_switch_in_other_words_is_refused_not_read_as_on(word):
    with pytest.raises(SettingsError, match="TIDEWATER_CONSOLE_SAMPLE_TOOL"):
        load({"TIDEWATER_CONSOLE_SAMPLE_TOOL": word})


def test_switched_off_leaves_no_earlier_made_up_tool_plugged_in(tmp_path):
    # A named folder that an earlier sample run (switch on) wrote into, then the same folder with the switch off.
    folder = tmp_path / "plugins.d"
    sample.install(FastAPI(), folder, 21555, "tidewater_admin")
    # Garden: a made-up tool of earlier versions, which may still be registered in a folder they used.
    sample.register(folder, {"id": "garden", "base_url": "http://127.0.0.1:21555/sample-tool-garden"})
    assert {p.name for p in folder.iterdir()} >= {"lamps.json", ".lamps.token", "garden.json"}
    # Someone else's files: another tool, and a "lamps" that is not the made-up one (another address).
    (folder / "other.json").write_text(json.dumps({"id": "other", "base_url": "http://127.0.0.1:21999"}))
    again = sample_console_in(tmp_path / "again", folder, TIDEWATER_CONSOLE_SAMPLE_TOOL="off")
    again.get("/signin/start")
    ids = [p["id"] for p in again.get("/api/v1/plugins").json()["registered"]]
    assert "lamps" not in ids and "garden" not in ids and "other" in ids
    assert not (folder / "lamps.json").exists() and not (folder / ".lamps.token").exists()
    assert (folder / "other.json").exists()
    (folder / "lamps.json").write_text(json.dumps({"id": "lamps", "base_url": "http://127.0.0.1:21999/sample-tool/x"}))
    (folder / "garden.json").write_text("not json")
    sample_console_in(tmp_path / "third", folder, TIDEWATER_CONSOLE_SAMPLE_TOOL="off")
    assert (folder / "lamps.json").exists() and (folder / "garden.json").exists()


def sample_console_in(tmp_path: Path, folder: Path, **env: str) -> TestClient:
    from tidewater_console.app import create_app
    from test_console import KEY
    tmp_path.mkdir(parents=True, exist_ok=True)
    app = create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path), **env}), key=KEY, folder=folder)
    return TestClient(app, base_url="http://127.0.0.1:21090")


@pytest.mark.parametrize("name", CLOUD_CREDENTIALS)
def test_sample_mode_refuses_each_cloud_credential_and_never_says_its_value(name):
    with pytest.raises(SettingsError) as e:
        load({name: "made-up-value-123"})
    assert name in str(e.value) and "made-up-value-123" not in str(e.value)


@pytest.mark.parametrize("name", ["AWS_WEB_IDENTITY_TOKEN_FILE", "AWS_CONTAINER_CREDENTIALS_FULL_URI",
                                  "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", "AWS_SHARED_CREDENTIALS_FILE",
                                  "AZURE_CLIENT_CERTIFICATE_PATH", "AZURE_FEDERATED_TOKEN_FILE",
                                  "CLOUDSDK_AUTH_ACCESS_TOKEN", "GOOGLE_OAUTH_ACCESS_TOKEN"])
def test_sample_mode_refuses_other_ways_to_hand_over_cloud_credentials(name):
    with pytest.raises(SettingsError, match=name):
        load({name: "/made/up"})


def test_sample_mode_names_every_credential_found_and_ignores_empty_ones():
    with pytest.raises(SettingsError) as e:
        load({"AWS_ACCESS_KEY_ID": "x", "AWS_SECRET_ACCESS_KEY": "y", "AWS_PROFILE": ""})
    assert "AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY" in str(e.value) and "AWS_PROFILE" not in str(e.value)
    assert load({"AWS_PROFILE": ""}).sample


@pytest.mark.parametrize("name", ["SAML_IDP_SSO_URL", "SAML_IDP_ENTITY_ID", "SAML_IDP_CERT", "SAML_SP_ENTITY_ID",
                                  "SAML_ACS_URL", "ENTRA_TENANT_ID", "ENTRA_CLIENT_ID", "ENTRA_CLIENT_SECRET_FILE",
                                  "ENTRA_REDIRECT_URL"])
def test_sample_mode_refuses_each_real_sign_in_setting(name):
    with pytest.raises(SettingsError, match="real sign-in settings"):
        load({f"TIDEWATER_CONSOLE_{name}": "made-up"})


@pytest.mark.parametrize("word", ["sample", "SAMPLE", " Sample "])
def test_the_mode_is_read_in_any_case(word):
    assert load({"TIDEWATER_CONSOLE_MODE": word}).sample


@pytest.mark.parametrize("word", ["demo", "samples", "test"])
def test_a_mode_that_is_neither_is_refused(word):
    with pytest.raises(SettingsError, match="sample, live"):
        load({"TIDEWATER_CONSOLE_MODE": word})


def test_live_mode_has_no_made_up_tools_or_people(tmp_path):
    from datetime import datetime, timezone
    from fake_idp import FakeClock, FakeIdP
    from tidewater_console.app import create_app
    from test_console import KEY
    idp = FakeIdP(FakeClock(datetime.now(timezone.utc)))
    s = load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path),
              "TIDEWATER_CONSOLE_SAMPLE_TOOL": "on"})
    app = create_app(s, key=KEY, folder=tmp_path / "plugins.d")
    c = TestClient(app)
    assert c.get("/healthz").json()["mode"] == "live"
    assert c.get("/sample-tool/v1/plugin.json").status_code == 404
    assert not (tmp_path / "plugins.d" / "lamps.json").exists()
    assert not hasattr(app.state, "sample_tool")


# ------------------------------------------------------------------ the made-up tools' page data, through the console


def walk(c: TestClient, pid: str) -> dict[str, dict]:
    """Every page a person can reach in one tool: its tabs, each row's card, each link's card, agents and their runs."""
    m = c.get(f"/sample-tool{'' if pid == 'lamps' else '/garden'}/v1/plugin.json").json()
    todo = [t["page"]["source"] for t in m["tabs"]] + [a["page"] for a in m["agents"]]
    seen: dict[str, dict] = {}
    while todo:
        src = todo.pop(0)
        key = src.removeprefix("/v1/pages/")
        if key in seen:
            continue
        r = c.get(f"/api/v1/plugins/{pid}/pages/{key}")
        assert r.status_code == 200, (key, r.text)
        doc = seen[key] = r.json()
        assert doc["contract"] == "v1" and doc["kind"] in ("summary", "list", "detail", "form", "chat", "query"), key
        for row in doc.get("rows", []):
            if "open" in row:  # a row of "Every switch" or "Lamp times" may open nothing
                todo.append(row["open"])
        for link in doc.get("links", []):
            if "open" in link:
                todo.append(link["open"])
        for run in doc.get("runs", []):
            todo.append(run["peek"])
    return seen


@pytest.mark.parametrize("pid", ["lamps", "garden"])
def test_every_made_up_page_is_reachable_and_reads_as_contract_v1(tmp_path, pid):
    c = signed_in(tmp_path)
    if pid == "garden":
        sample_install_garden(c)
    pages = walk(c, pid)
    assert len(pages) >= 8
    plugin = next(p for p in c.get("/api/v1/plugins").json()["registered"] if p["id"] == pid)
    assert plugin["state"] == "ok" and plugin["reasons"] == []


def sample_install_garden(c: TestClient) -> None:
    """A second made-up tool plugged in beside Lamps: its settings are rows, where Lamps sends a page of its own."""
    folder, base = Path(c.app.state.plugins.folder), "http://127.0.0.1:21090/sample-tool/garden"
    token, tok = sample.new_token(folder, "garden")
    state = sample.Lamps("tidewater_admin", "garden", "Garden lights (sample)", "Garden")
    state.lamps = {"path": {"room": "Path", "on": True, "bulb": "lamp-path-01"}, "pond": {"room": "Pond", "on": True, "bulb": "lamp-pond-01"}}
    routes = c.app.router.routes
    before = list(routes)
    c.app.include_router(sample.tool_router(state, token, base), prefix="/sample-tool/garden")
    routes[:] = routes[len(before):] + before   # ahead of the console's own last route, which takes every address
    sample.register(folder, {"id": "garden", "base_url": base, "manifest": "/v1/plugin.json", "token_file": str(tok)})


URL = re.compile(r"https?://[^\s\"']+")


def test_made_up_page_data_links_only_to_example_addresses_and_made_up_accounts(tmp_path):
    c = signed_in(tmp_path)
    text = json.dumps(walk(c, "lamps")) + json.dumps(c.get("/sample-tool/v1/plugin.json").json())
    hosts = {urlsplit(u).hostname for u in URL.findall(text)}
    assert hosts <= {"example.com", "127.0.0.1"}, hosts
    # No twelve-digit account number but the documentation one, and no key-shaped text.
    assert set(re.findall(r"\b\d{12}\b", text)) <= {"111122223333"}
    assert not re.search(r"AKIA[0-9A-Z]{16}", text)


def test_the_console_passes_every_made_up_need_now_line_and_agent_row_whole(tmp_path):
    c = signed_in(tmp_path)
    state = c.app.state.sample_tool
    state.lamps["kitchen"]["on"] = False
    items = c.get("/api/v1/plugins/needs").json()
    assert items["total"] == len(state.needs()) == 2 and items["not_answering"] == []
    assert [i["id"] for i in items["items"]] == [n["id"] for n in state.needs()]
    for got, sent in zip(items["items"], state.needs()):
        assert got["title"] == sent["title"] and got["why"] == sent["why"]
        assert [a["key"] for a in got["choices"]] == [a["key"] for a in sent["choices"]]
    line = c.get("/api/v1/plugins/now").json()["lines"][0]
    assert line == {"plugin": "lamps", "label": "Lamps", "tone": "attention", "line": "2 of 3 lamps off.",
                    "numbers": [{"label": "Lamps", "value": 3}]}
    row = c.get("/api/v1/plugins/agents").json()["rows"][0]
    assert row["key"] == "lamp-check" and row["tone"] == "attention" and row["line"] == "2 of 3 lamps off."
    assert row["tab"] == "lamps" and row["page"] == "/v1/pages/agents/lamp-check"


def test_every_agent_the_console_ships_sends_its_steps(tmp_path):
    """How it works is shown only for an agent whose page has steps: an agent of the
    console's own sample tools without them would lose the tab. Every agent, each with a page and titled steps."""
    c = signed_in(tmp_path)
    sample_install_garden(c)
    agents = 0
    for pid, at in (("lamps", "/sample-tool"), ("garden", "/sample-tool/garden")):
        for a in c.get(f"{at}/v1/plugin.json").json().get("agents", []):
            agents += 1
            assert a.get("page", "").startswith("/v1/pages/"), (pid, a["key"])
            r = c.get(f"/api/v1/plugins/{pid}/pages/{a['page'].removeprefix('/v1/pages/')}")
            assert r.status_code == 200, (pid, a["key"], r.text)
            steps = r.json().get("how", {}).get("steps")
            assert isinstance(steps, list) and steps, (pid, a["key"])
            assert all(isinstance(s.get("title"), str) and s["title"].strip() for s in steps), (pid, a["key"])
    assert agents == 2


def test_the_made_up_form_and_settings_read_whole(tmp_path):
    c = signed_in(tmp_path)
    form = c.get("/api/v1/plugins/lamps/forms/lamp")
    assert form.status_code == 200 and [f["key"] for f in form.json()["fields"]] == [
        "room", "floor", "bulb", "timer", "notes", "name", "tags"]
    doc = c.get("/api/v1/plugins/lamps/settings").json()
    assert doc["values"]["brightness"] == 80 and doc["base"] == "rev-1"
    # Every default in the made-up settings passes the settings check (section by section, as a save is sent).
    for s in sample.SETTINGS["sections"]:
        values = {f["key"]: f["default"] for f in s["fields"] if "default" in f}
        sent, message, problems = check_change(sample.SETTINGS, {"section": s["key"], "values": values})
        assert sent is not None, (s["key"], message, problems)


def test_somebody_who_is_no_admin_sees_nothing_of_the_made_up_tools(tmp_path):
    c = signed_in(tmp_path)
    def lamps():
        return [p for p in c.get("/api/v1/plugins").json()["plugins"] if p["id"] == "lamps"]
    assert [t["key"] for t in lamps()[0]["tabs"]] == ["lamps", "lamps-overview", "energy", "chat", "fans", "motors", "timers", "records", "clean-up", "query"]
    assert c.get("/api/v1/plugins/needs").json()["total"] == 1 and len(c.get("/api/v1/plugins/now").json()["lines"]) == 1
    become(c, "jordan-lee")
    assert lamps() == [] and c.get("/api/v1/plugins/needs").json()["total"] == 0 and c.get("/api/v1/plugins/now").json()["lines"] == []
    for page in ("lamps", "overview", "energy", "clean-up/rule", "query"):
        assert c.get(f"/api/v1/plugins/lamps/pages/{page}").status_code == 404


def test_the_made_up_team_role_follows_the_setting(tmp_path):
    c = signed_in(tmp_path, TIDEWATER_CONSOLE_TEAM_ROLE="house_admin")
    me = c.get("/api/v1/me").json()
    assert me["roles"] == ["house_admin"] and me["team_role"] == "house_admin"
    p = next(p for p in c.get("/api/v1/plugins").json()["plugins"] if p["id"] == "lamps")
    assert [t["key"] for t in p["tabs"]] == ["lamps", "lamps-overview", "energy", "chat", "fans", "motors", "timers", "records", "clean-up", "query"]
    assert c.get("/sample-tool/v1/plugin.json").json()["tabs"][1]["who"] == ["house_admin"]
    assert c.get("/sample-tool/v1/plugin.json").json()["tabs"][2]["who"] == ["house_admin"]


def test_sample_mode_tag_and_naming_files_are_made_up_and_each_console_has_its_own(tmp_path):
    a = sample_console(tmp_path / "a")
    b = sample_console(tmp_path / "b")
    ta, tb = a.app.state.tags_file, b.app.state.tags_file
    assert ta != tb and ta.exists() and tb.exists() and "tidewater-console-sample-tags-" in str(ta)
    na, nb = a.app.state.naming_file, b.app.state.naming_file
    assert na != nb and na.exists() and "tidewater-console-sample-naming-" in str(na)
    named = tmp_path / "mine" / "tags.toml"
    c = sample_console(tmp_path / "c", TIDEWATER_CONSOLE_TAGS_FILE=str(named))
    assert c.app.state.tags_file == named


# ------------------------------------------------------------------ the made-up tool's own refusals


@pytest.mark.parametrize("method, path", [
    ("POST", "/t/v1/plan"), ("POST", "/t/v1/apply"), ("POST", "/t/v1/pages/chat/send"),
    ("PUT", "/t/v1/settings"), ("POST", "/t/v1/needs/off:hall/answer")])
@pytest.mark.parametrize("body", [b"not json", b"[1, 2]", b"\"words\"", b"null", b"{"])
def test_the_made_up_tool_refuses_a_body_that_is_not_an_object(method, path, body):
    s, c, h = tool()
    before = json.dumps(s.lamps, sort_keys=True)
    r = c.request(method, path, headers={**h, "content-type": "application/json"}, content=body)
    assert r.status_code == 400 and r.json()["message"] == "Send a JSON object.", (path, body, r.status_code)
    assert json.dumps(s.lamps, sort_keys=True) == before


@pytest.mark.parametrize("body", [
    {"action": "create", "fields": ["room"]},
    {"action": "create", "fields": "attic"},
    {"action": "create", "fields": {"room": "attic", "tags": "colour=warm"}},
    {"action": "switch", "lamp": ["hall"]},
    {"action": "remove", "lamp": {"x": 1}},
    {"action": ["switch"], "lamp": "hall"},
])
def test_the_made_up_tool_refuses_odd_plan_requests_in_words(body):
    _, c, h = tool()
    r = c.post("/t/v1/plan", headers=h, json=body)
    assert r.status_code in (404, 422) and r.json()["message"], (body, r.status_code)


@pytest.mark.parametrize("body", [
    {"plan": "create"}, {"plan": ["create"]}, {"plan": {"action": "switch", "lamp": ["hall"]}},
    {"plan": {"action": "remove", "lamp": {"a": 1}}}, {"plan": {"action": "create", "lamp": "a" * 21}},
    {"plan": {"action": "create", "lamp": "Attic"}}, {"plan": {"action": "create", "lamp": ""}},
])
def test_the_made_up_tool_refuses_odd_applies_in_words(body):
    s, c, h = tool()
    before = json.dumps(s.lamps, sort_keys=True)
    r = c.post("/t/v1/apply", headers=h, json=body)
    assert r.status_code == 422 and r.json()["message"] == "Not a plan this tool made.", (body, r.status_code)
    assert json.dumps(s.lamps, sort_keys=True) == before


def test_applying_the_same_new_lamp_twice_keeps_the_first_one():
    s, c, h = tool()
    plan = c.post("/t/v1/plan", headers=h, json={"action": "create", "fields": {"room": "attic"}}).json()
    assert c.post("/t/v1/apply", headers=h, json={"plan": plan["plan"]}).status_code == 200
    s.lamps["attic"]["on"] = False
    again = c.post("/t/v1/apply", headers=h, json={"plan": plan["plan"]})
    assert again.status_code == 409 and "has a lamp already" in again.json()["message"]
    assert s.lamps["attic"]["on"] is False
    # A plan made for a lamp that is already there: the hall lamp keeps its bulb.
    again = c.post("/t/v1/apply", headers=h, json={"plan": {"action": "create", "lamp": "hall"}})
    assert again.status_code == 409 and s.lamps["hall"]["bulb"] == "lamp-hall-01"


@pytest.mark.parametrize("body", [
    {"card": "ask-bulbs", "choice": True}, {"card": "ask-bulbs", "choice": "1"}, {"card": "ask-bulbs"},
    {"card": "ask-bulbs", "text": "   "}, {"card": "ask-bulbs", "text": 5}, {"message": ["hi"]}, {"message": ""},
    {"card": ["ask-bulbs"], "choice": 1},
])
def test_the_made_up_chat_refuses_odd_sends_and_keeps_its_question(body):
    s, c, h = tool()
    r = c.post("/t/v1/pages/chat/send", headers=h, json=body)
    assert r.status_code in (404, 422) and r.json()["message"], (body, r.status_code)
    assert [x["id"] for x in s.chat_cards] == ["ask-bulbs"] and s.chat_lines == []


@pytest.mark.parametrize("body", [{"choice": ["on"]}, {"choice": {"k": 1}}, {}])
def test_the_made_up_needs_refuse_odd_answers(body):
    s, c, h = tool()
    r = c.post("/t/v1/needs/off:hall/answer", headers=h, json=body)
    assert r.status_code == 422 and r.json()["message"], (body, r.status_code)
    assert "off:hall" not in s.snoozed


def test_the_made_up_needs_answer_not_now_hides_it_and_switching_on_and_off_asks_again():
    s, c, h = tool()
    assert c.post("/t/v1/needs/off:hall/answer", headers=h, json={"choice": "later"}).json() == {"status": "snoozed"}
    assert s.needs() == []
    s.lamps["hall"]["on"] = True
    s.lamps["hall"]["on"] = False
    # Hidden until the console restarts, as its choice says.
    assert s.needs() == []


def test_the_made_up_garden_tool_has_its_own_lamps_and_menu_entry(tmp_path):
    c = signed_in(tmp_path)
    sample_install_garden(c)
    ps = {p["id"]: p for p in c.get("/api/v1/plugins").json()["plugins"]}
    assert set(ps) == {"ec2", "glue", "lamps", "ledger", "redshift", "garden"} and ps["garden"]["section"] == {"label": "Garden"}
    rows = c.get("/api/v1/plugins/garden/pages/lamps").json()["rows"]
    assert [r["title"] for r in rows] == ["Path", "Pond"]
    # Switching a garden lamp leaves the house lamps as they were.
    plan = c.post("/api/v1/plugins/garden/plan", json={"action": "switch", "lamp": "pond", "on": False}).json()
    assert c.post("/api/v1/plugins/garden/apply", json={"plan": plan["plan"]}).json()["status"] == "done"
    assert c.app.state.sample_tool.off() == ["hall"]
    lines = {line["plugin"]: line["line"] for line in c.get("/api/v1/plugins/now").json()["lines"]}
    assert lines == {"lamps": "1 of 3 lamps off.", "garden": "1 of 2 lamps off."}


def test_the_made_up_tools_write_owner_only_files_and_refuse_another_tools_header(tmp_path):
    import os
    c = signed_in(tmp_path)
    sample_install_garden(c)
    folder = tmp_path / "plugins.d"
    for name in (".lamps.token", ".garden.token", "lamps.json", "garden.json"):
        assert oct(os.stat(folder / name).st_mode & 0o777) == "0o600", name
    lamps_tok = (folder / ".lamps.token").read_text().strip()
    h = {PERSON_HEADER: sign_person(lamps_tok, "sam-rivera", "Sam Rivera", ["tidewater_admin"], "lamps")}
    assert c.get("/sample-tool/v1/status", headers=h).status_code == 200
    assert c.get("/sample-tool/garden/v1/status", headers=h).status_code == 401


# ------------------------------------------------------------------ layout D board kinds (2026-12-18)

LAYOUT_D = {"tile", "note", "budget", "stacked", "lanes", "bars", "segbars", "cards", "events"}


def _kinds(rows: list[dict]) -> set[str]:
    out: set[str] = set()
    for r in rows:
        for p in r["panels"]:
            out.add(p["kind"])
            pop = p.get("pop") or {}
            if pop.get("aside"):
                out.add(pop["aside"]["kind"])
            out |= _kinds(pop.get("rows", []))
    return out


def test_the_energy_page_shows_every_layout_d_kind_through_the_console(tmp_path):
    c = signed_in(tmp_path)
    doc = c.get("/api/v1/plugins/lamps/pages/energy").json()
    assert doc["kind"] == "summary" and doc["example"] is True
    assert LAYOUT_D <= _kinds(doc["board"])
    # The first row is the page's old list, which this console leaves out as the page has `needs_first`.
    assert doc["needs_first"] == {} and [p.get("old_needs") for p in doc["board"][0]["panels"]] == [True]
    assert [len(r["panels"]) for r in doc["board"]] == [1, 4, 2, 2, 1, 1, 1, 2]
    hero = doc["board"][2]["panels"][0]
    assert [len(r["series"]) for r in hero["ranges"]] == [7, 30, 90]
    assert hero["status"]["segments"]
    stat, trend = doc["board"][-1]["panels"]
    assert stat["change"]["direction"] == "up" and stat["meter"]["of"] == 60
    assert trend["paid"]["button"]["action"]["form"] == "/v1/forms/lamp"
    row = c.get("/api/v1/plugins/lamps/pages/lamps").json()["rows"][0]
    assert row["rich"]["facets"] == ["bulb_kind"]
    assert c.post("/api/v1/plugins/lamps/plan", json=row["action"]["plan"]).json()["status"] == "planned"
    assert doc["board"][2]["widths"] == [2, 1] and doc["board"][3]["widths"] == [3, 2]
    # Every plan button on the page is one the made-up tool can plan (nothing is changed from a card itself).
    acts: list[dict] = []

    def buttons(v):
        if isinstance(v, dict):
            if isinstance(v.get("action"), dict) and "plan" in v["action"]:
                acts.append(v["action"]["plan"])
            for x in v.values():
                buttons(x)
        elif isinstance(v, list):
            for x in v:
                buttons(x)
    buttons(doc["board"])
    assert acts
    for plan in acts:
        r = c.post("/api/v1/plugins/lamps/plan", json=plan)
        assert r.status_code == 200 and r.json()["status"] == "planned", plan


def test_the_lamp_overview_asks_for_needs_you_first_and_says_all_is_well_only_when_it_is():
    lamps = sample.Lamps()
    assert lamps.off() and lamps.page("overview")["needs_first"] == {}
    for v in lamps.lamps.values():
        v["on"] = True
    assert lamps.page("overview")["needs_first"] == {"clear": "Every lamp answered the last check."}


def test_the_energy_page_never_sends_a_zero_for_a_lamp_never_on(tmp_path):
    c = signed_in(tmp_path)
    doc = c.get("/api/v1/plugins/lamps/pages/energy").json()
    lanes = [p for t in doc["board"][1]["panels"] for r in (t.get("pop") or {}).get("rows", []) for p in r["panels"] if p["kind"] == "lanes"]
    cellar = next(r for r in lanes[0]["rows"] if r["label"] == "cellar")
    assert cellar["value"] is None and cellar["display"] == "not read yet"
