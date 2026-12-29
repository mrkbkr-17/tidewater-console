"""Settings > Naming shows only the services whose tool is plugged in (seen once: a console with the S3
tool alone listed Redshift schemas). Offline: made-up tools served in process, a made-up naming file."""

from __future__ import annotations

import json
import os
import tomllib
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from tidewater_console import naming_rules as NR
from tidewater_console import session
from tidewater_console.app import create_app
from tidewater_console.plugins.client import Caller
from tidewater_console.settings import load

from test_console import sample_console
from test_tool_steps import KEY, TOKEN, Owner, Tool, Transport

PATH = "/api/v1/settings/naming"
S3 = "{scope}-{environment}-{region_short}-{code}"


@pytest.fixture()
def console(tmp_path):
    """A live console (not sample mode) with no tool; plug(id) plugs a made-up one in, unplug(id) takes it out."""
    transport, folder = Transport(), tmp_path / "plugins.d"
    folder.mkdir()
    tok = tmp_path / "t.token"
    tok.write_text(TOKEN)
    os.chmod(tok, 0o600)
    idp = FakeIdP(FakeClock(datetime.now(timezone.utc).replace(microsecond=0)))
    (tmp_path / "web").mkdir()
    file = tmp_path / "cfg" / "naming.toml"
    settings = load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path / "web"), "TIDEWATER_CONSOLE_NAMING_FILE": str(file),
                     "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "data")})
    app = create_app(settings, key=KEY, folder=folder, caller=Caller(transport), owner=Owner())
    c = TestClient(app, base_url="https://console.test")
    c.cookies.set(session.COOKIE, app.state.sessions.issue("owner", "Owner", [], 600, ["console-admins"]))

    def plug(pid: str) -> None:
        transport.tools[pid] = Tool(pid, None)
        (folder / f"{pid}.json").write_text(json.dumps({"id": pid, "base_url": f"https://{pid}:21101", "token_file": str(tok)}))
        app.state.plugins.plugins(force=True)

    def unplug(pid: str) -> None:
        (folder / f"{pid}.json").unlink()
        transport.tools.pop(pid, None)
        app.state.plugins.plugins(force=True)

    c.plug, c.unplug, c.file, c.transport = plug, unplug, file, transport   # type: ignore[attr-defined]
    return c


def shown(c) -> list[str]:
    r = c.get(PATH)
    assert r.status_code == 200
    return [s["service"] for s in r.json()["services"]]


def test_with_the_s3_tool_alone_only_s3_is_listed(console):
    console.plug("buckets")
    assert shown(console) == ["s3"]
    assert "edshift" not in console.get(PATH).text


def test_with_s3_and_redshift_both_are_listed(console):
    console.plug("buckets")
    console.plug("redshift")
    assert shown(console) == ["s3", "redshift_schema"]


POINTS = "{project}-{environment}-{point}"
WORDS = "The project and environment come from the bucket. Access points you already have keep their names."


def points(c, said=None, pid="buckets"):
    """The access point rows once the made-up S3 tool says this of its naming (None: nothing, as an older S3)."""
    c.plug(pid)
    if said is not None:
        c.transport.tools[pid].manifest["naming"] = said
        c.app.state.plugins.plugins(force=True)
    return c.get(PATH).json()["shown_only"]


def test_the_s3_row_covers_table_buckets_and_keeps_its_name_for_sentences(console):
    console.plug("buckets")
    s3 = console.get(PATH).json()["services"][0]
    assert s3["title"] == "S3 buckets and table buckets" and s3["label"] == "S3 bucket"
    assert s3["line"] == "New buckets and new table buckets start with this name. People can edit it."


def test_an_s3_that_does_not_say_how_it_names_access_points_has_no_row_for_them(console):
    assert points(console) == []
    assert points(console, {}) == [] and points(console, "odd") == []


def test_no_row_for_access_points_without_s3(console):
    assert points(console, {"access_point": POINTS}, pid="redshift") == []


def test_access_points_show_the_pattern_s3_says_and_no_save_can_change_it(console):
    row = {"service": "s3_access_point", "title": "S3 access points", "pattern": POINTS, "line": WORDS,
           "examples": {"project": "crm-dev-loader", "personal": "ana-ruiz-dev-loader"}}
    assert points(console, {"access_point": POINTS}) == [row]
    r = console.put(PATH, json={"base": "none", "patterns": {"s3": S3}})
    assert r.status_code == 200 and r.json()["shown_only"] == [row]
    r = console.put(PATH, json={"base": r.json()["base"], "patterns": {"s3_access_point": POINTS}})
    assert r.status_code == 422 and "access" not in console.file.read_text()


@pytest.mark.parametrize("said, pattern, examples, whole", [
    ("{owner}-{point}", "{owner}-{point}", {"project": "ana-ruiz-loader", "personal": "ana-ruiz-loader"}, False),   # a person's own
    ("{bucket}-{point}", "{bucket}-{point}", None, False),     # the bucket's name is not known here
    ("{project}-{environment}", None, None, True), ("{team}-{point}", None, None, True), (7, None, None, True), ("x" * 200, None, None, True),
])
def test_a_pattern_of_another_kind_never_shows_a_wrong_example(console, said, pattern, examples, whole):
    row = points(console, {"access_point": said})[0]
    assert (row["pattern"], row["examples"]) == (pattern, examples)
    assert row["line"] == (WORDS if whole else "Access points you already have keep their names.")


def test_with_no_tool_no_service_is_listed(console):
    doc = console.get(PATH).json()
    assert doc["services"] == [] and doc["problem"] is None and doc["exists"] is False


def test_the_s3_tool_is_known_by_either_of_its_ids(console):
    console.plug("s3")
    assert shown(console) == ["s3"]


def test_a_tool_that_stopped_answering_keeps_its_row_as_it_keeps_its_pages(console):
    console.plug("buckets")
    console.plug("redshift")
    assert shown(console) == ["s3", "redshift_schema"]
    console.transport.tools.pop("redshift")       # still registered, not answering: its pages stay in the menu
    console.app.state.plugins.plugins(force=True)
    assert shown(console) == ["s3", "redshift_schema"]
    console.unplug("redshift")                    # taken out: gone
    assert shown(console) == ["s3"]


def test_a_saved_redshift_pattern_is_hidden_kept_at_a_save_and_comes_back(console):
    """The file is the tools' own: a row that is not shown is not a pattern thrown away."""
    console.file.parent.mkdir(parents=True)
    console.file.write_text(NR.naming_text({"s3": S3, "redshift_schema": "{project}_{environment}"}), encoding="utf-8")
    before = console.file.read_text(encoding="utf-8")
    console.plug("buckets")
    doc = console.get(PATH).json()
    assert [s["service"] for s in doc["services"]] == ["s3"]
    assert console.file.read_text(encoding="utf-8") == before           # looking changes nothing
    r = console.put(PATH, json={"base": doc["base"], "patterns": {"s3": "{scope}-{code}"}})   # as the page sends it
    assert r.status_code == 200 and [s["service"] for s in r.json()["services"]] == ["s3"]
    assert tomllib.loads(console.file.read_text(encoding="utf-8")) == {
        "version": 1, "s3": {"pattern": "{scope}-{code}"}, "redshift_schema": {"pattern": "{project}_{environment}"}}
    # Handing S3 back to the tool's own setting keeps Redshift's too.
    r = console.put(PATH, json={"base": r.json()["base"], "patterns": {"s3": ""}})
    assert r.status_code == 200
    assert tomllib.loads(console.file.read_text(encoding="utf-8")) == {
        "version": 1, "redshift_schema": {"pattern": "{project}_{environment}"}}
    console.plug("redshift")
    back = {s["service"]: s for s in console.get(PATH).json()["services"]}
    assert back["redshift_schema"]["pattern"] == "{project}_{environment}" and back["redshift_schema"]["source"] == "file"


def test_a_pattern_for_a_service_not_shown_is_refused_and_nothing_is_written(console):
    console.plug("buckets")
    r = console.put(PATH, json={"base": "none", "patterns": {"s3": S3, "redshift_schema": "{scope}_{environment}"}})
    assert r.status_code == 422
    assert "no tool plugged in here" in r.json()["fields"]["patterns.redshift_schema"]
    assert not console.file.exists()
    r = console.put(PATH, json={"base": "none", "patterns": {"glue": "x"}})
    assert r.status_code == 422 and "edshift" not in r.text and "(s3)" in r.json()["fields"]["patterns.glue"]


def test_services_of_reads_the_tool_lists_ids():
    assert NR.services_of(set()) == set()
    assert NR.services_of({"buckets"}) == {"s3"} and NR.services_of({"redshift"}) == {"redshift_schema"}
    assert NR.services_of({"lamps", "glue"}) == set()
    # A tool list may know the Redshift tool by another id too.
    lists = [{"id": "redshift", "ids": ["redshift", "warehouses"]}, {"id": "ec2", "ids": ["ec2"]}]
    assert NR.services_of({"warehouses"}, lists) == {"redshift_schema"}
    assert NR.services_of({"ec2"}, lists) == set()


def test_example_data_mode_is_left_as_it_was(tmp_path):
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_NAMING_FILE=str(tmp_path / "cfg" / "naming.toml"))
    c.get("/signin/start", params={"next": "/app/"}, follow_redirects=False)
    assert [s["service"] for s in c.get(PATH).json()["services"]] == ["s3", "redshift_schema"]
