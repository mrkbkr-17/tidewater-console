"""Settings > Naming: the shared naming patterns file, read and saved by the console team (offline, made-up names)."""

from __future__ import annotations

import asyncio
import os
import stat
import tomllib

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import naming_rules as NR

from test_console import become, sample_console


def signed_in(tmp_path, who=None, **env):
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_NAMING_FILE=str(tmp_path / "cfg" / "naming.toml"), **env)
    c.get("/signin/start", params={"next": "/app/"}, follow_redirects=False)
    if who and not who({"id": "sam-rivera", "roles": ["tidewater_admin"]}):
        become(c, "jordan-lee")
    return c


def by_service(doc):
    return {s["service"]: s for s in doc["services"]}


def test_nothing_without_sign_in_and_only_the_team(tmp_path):
    (tmp_path / "a").mkdir()
    c = sample_console(tmp_path / "a", TIDEWATER_CONSOLE_NAMING_FILE=str(tmp_path / "n.toml"))
    assert c.get("/api/v1/settings/naming").status_code == 401
    c = signed_in(tmp_path, who=lambda p: "tidewater_admin" not in p.get("roles", []))
    r = c.get("/api/v1/settings/naming")
    assert r.status_code == 403 and "console team" in r.json()["error"]
    assert c.put("/api/v1/settings/naming", json={"patterns": {}, "base": "none"}).status_code == 403


def test_no_file_yet_shows_the_defaults_with_examples(tmp_path):
    doc = signed_in(tmp_path).get("/api/v1/settings/naming").json()
    assert doc["exists"] is False and doc["base"] == "none" and doc["problem"] is None
    s = by_service(doc)
    assert s["s3"]["pattern"] == "{scope}-{environment}-{region_short}-{code}" and s["s3"]["source"] == "tool"
    assert s["s3"]["examples"] == {"project": "crm-dev-use1-a7f3", "personal": "ana-ruiz-dev-use1-a7f3"}
    assert s["redshift_schema"]["examples"] == {"project": "crm_dev", "personal": "ana_ruiz_dev"}
    assert s["redshift_schema"]["max"] == 127


def test_saved_as_the_tools_read_it(tmp_path):
    c = signed_in(tmp_path)
    r = c.put("/api/v1/settings/naming", json={"base": "none", "patterns": {
        "s3": "{scope}-{environment}-{region_short}-{code}", "redshift_schema": "{scope}_{environment}"}})
    assert r.status_code == 200 and r.json()["saved"] is True
    p = tmp_path / "cfg" / "naming.toml"
    data = tomllib.loads(p.read_text(encoding="utf-8"))
    assert data == {"version": 1, "s3": {"pattern": "{scope}-{environment}-{region_short}-{code}"},
                    "redshift_schema": {"pattern": "{scope}_{environment}"}}
    assert stat.S_IMODE(os.stat(p).st_mode) == 0o644
    assert by_service(r.json())["redshift_schema"]["source"] == "file"
    assert [f.name for f in p.parent.iterdir()] == ["naming.toml"]


def test_an_empty_pattern_hands_the_service_back_to_the_tool(tmp_path):
    c = signed_in(tmp_path)
    base = c.put("/api/v1/settings/naming", json={"base": "none", "patterns": {"s3": "{scope}-{code}",
                                                                               "redshift_schema": "{scope}_{environment}"}}).json()["base"]
    doc = c.put("/api/v1/settings/naming", json={"base": base, "patterns": {"s3": "", "redshift_schema": "{scope}_{environment}"}}).json()
    assert by_service(doc)["s3"]["source"] == "tool" and by_service(doc)["redshift_schema"]["source"] == "file"


def test_refusals_name_the_service(tmp_path):
    c = signed_in(tmp_path)
    r = c.put("/api/v1/settings/naming", json={"base": "none", "patterns": {
        "s3": "{scope}-{environment}", "redshift_schema": "{scope}-{environment}", "glue": "x"}})
    assert r.status_code == 422
    f = r.json()["fields"]
    assert "names stay apart" in f["patterns.s3"]
    assert "underscores" in f["patterns.redshift_schema"]
    assert "not a service" in f["patterns.glue"]
    assert not (tmp_path / "cfg" / "naming.toml").exists()


def test_someone_elses_save_is_not_overwritten(tmp_path):
    c = signed_in(tmp_path)
    c.put("/api/v1/settings/naming", json={"base": "none", "patterns": {"s3": "{scope}-{code}"}})
    r = c.put("/api/v1/settings/naming", json={"base": "none", "patterns": {"s3": "{scope}-{environment}-{code}"}})
    assert r.status_code == 409 and "Someone saved" in r.json()["error"]


def test_a_save_runs_beside_the_servers_own_loop(tmp_path, monkeypatch):
    """A slow disk holds up the one who saves, not everybody."""
    c, seen, write = signed_in(tmp_path), [], NR.write_naming

    def watched(*a, **kw):
        try:
            asyncio.get_running_loop()
            seen.append("in the loop")
        except RuntimeError:
            seen.append("beside it")
        return write(*a, **kw)
    monkeypatch.setattr(NR, "write_naming", watched)
    assert c.put("/api/v1/settings/naming", json={"base": "none", "patterns": {"s3": "{scope}-{code}"}}).json()["saved"]
    assert seen == ["beside it"] and not NR.SAVING.locked()


def test_a_broken_file_is_said_plainly(tmp_path):
    c = signed_in(tmp_path)
    p = tmp_path / "cfg" / "naming.toml"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text('[s3]\npattern = "{scope}"\n', encoding="utf-8")
    doc = c.get("/api/v1/settings/naming").json()
    assert "broken" in doc["problem"] and "names stay apart" in doc["problem"]


def test_checks_match_the_toolkit_adapters():
    """The same refusals the toolkit's adapters give (tidewater_toolkit.naming)."""
    s3, rs = NR.BY_KEY["s3"], NR.BY_KEY["redshift_schema"]
    assert NR.pattern_problem(s3, "{scope}-{environment}-{region_short}-{code}") is None
    assert NR.pattern_problem(s3, "{environment}-{owner}-{purpose}-{account}-{region}") is None
    assert "who it is for" in NR.pattern_problem(rs, "{environment}_x")
    assert "may use only" in NR.pattern_problem(rs, "{scope}_{region}")
    assert NR.example(rs, "{scope}_{environment}", "Sales Ops") == "sales_ops_dev"


def test_refusals_say_a_or_an_by_sound():
    """Found by the browser tests: "A S3 bucket pattern"."""
    s3, rs = NR.BY_KEY["s3"], NR.BY_KEY["redshift_schema"]
    assert NR.pattern_problem(s3, "{nope}").startswith(f"An {s3.label} pattern may use only")
    assert NR.pattern_problem(rs, "{scope}_{region}").startswith(f"A {rs.label} pattern may use only")


def test_sample_mode_gets_a_made_up_file(tmp_path):
    path = NR.file_for("", sample=True)
    assert path.exists() and "tidewater-console-sample-naming" in str(path)


# Another tool's table: the same cases as the toolkit's (tests/test_naming.py there).
OTHERS = r'''
[made_up_service]   # a tool on a newer toolkit
pattern = "{scope}-{team}-\"\u007f\\é\t"
many = """
[s3]
two lines"""
on = true
size = 1_000
share = [0.5, 1e100, -inf]
"odd key" = {a = [], "b c" = {}, d = [{e = 1979-05-27T07:32:00.5Z}, 1979-05-27, 07:32:00]}

[made_up_service.inner]
off = false

["other table"]
'''
URL = "/api/v1/settings/naming"


def with_file(tmp_path, text):
    c = signed_in(tmp_path)
    p = tmp_path / "cfg" / "naming.toml"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(text, encoding="utf-8")
    return c, p


def test_another_tools_table_is_no_mistake_and_is_named(tmp_path):
    c, _ = with_file(tmp_path, 'version = 1\n[s3]\npattern = "{scope}-{code}"\n' + OTHERS)
    doc = c.get(URL).json()
    assert doc["problem"] is None and doc["others"] == ["made_up_service", "other table"]
    assert by_service(doc)["s3"]["pattern"] == "{scope}-{code}" and by_service(doc)["s3"]["source"] == "file"
    assert list(by_service(doc)) == ["s3", "redshift_schema"]


def test_another_tools_table_is_kept_through_save_reset_and_a_refused_save(tmp_path):
    c, p = with_file(tmp_path, 'version = 1\n[s3]\npattern = "{scope}-{code}"\n' + OTHERS)
    before = tomllib.loads(OTHERS)
    base = c.get(URL).json()["base"]
    for pattern in ("{scope}-{environment}-{code}", "{project}-{code}", ""):   # saved, saved again, back to the tool's own
        r = c.put(URL, json={"base": base, "patterns": {"s3": pattern}})
        assert r.status_code == 200 and r.json()["problem"] is None
        base = r.json()["base"]
        after = tomllib.loads(p.read_text(encoding="utf-8"))
        assert after.pop("version") == 1 and after.pop("s3", None) == ({"pattern": pattern} if pattern else None)
        assert after == before and list(after) == list(before)
    text = p.read_text(encoding="utf-8")
    assert c.put(URL, json={"base": base, "patterns": {"s3": "{scope}"}}).status_code == 422
    assert p.read_text(encoding="utf-8") == text


def test_a_save_that_cannot_be_written_leaves_the_file_as_it_was(tmp_path, monkeypatch):
    c, p = with_file(tmp_path, OTHERS)
    base = c.get(URL).json()["base"]

    def full(*_a):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr(os, "replace", full)
    assert c.put(URL, json={"base": base, "patterns": {"s3": "{scope}-{code}"}}).status_code == 500
    assert p.read_text(encoding="utf-8") == OTHERS


@pytest.mark.parametrize("text, words", [
    ("version = 2\n", "version 1"),
    ('glue = "x"\n', "one setting"),
    ('[[glue]]\npattern = "x"\n', "one setting"),
    ('[s3]\npatern = "{scope}-{code}"\n', "one setting"),
    ('[s3]\npattern = "{scope}"\n', "names stay apart"),
])
def test_a_mistake_beside_another_tools_table_is_said_and_a_save_mends_only_that(tmp_path, text, words):
    c, p = with_file(tmp_path, text + OTHERS)
    doc = c.get(URL).json()
    assert words in doc["problem"] and "Saving here writes a good file." in doc["problem"]
    r = c.put(URL, json={"base": doc["base"], "patterns": {"s3": "{scope}-{code}"}})
    assert r.status_code == 200 and r.json()["problem"] is None
    assert tomllib.loads(p.read_text(encoding="utf-8")) == {
        "version": 1, "s3": {"pattern": "{scope}-{code}"}, **tomllib.loads(OTHERS)}


@pytest.mark.parametrize("text", ["[s3\n" + OTHERS, "[ec2_server]\n" + ".".join("a" * 5000) + " = 1\n"])
def test_a_file_that_cannot_be_kept_is_not_saved_over(tmp_path, text):
    """Not TOML, or a table nested too deep to write again."""
    c, p = with_file(tmp_path, text)
    r = c.put(URL, json={"base": c.get(URL).json()["base"], "patterns": {"s3": "{scope}-{code}"}})
    assert r.status_code == 422 and NR.HELD in r.json()["error"]
    assert p.read_text(encoding="utf-8") == text
    p.unlink()   # moved away, as the words say
    assert c.put(URL, json={"base": "none", "patterns": {"s3": "{scope}-{code}"}}).status_code == 200


GOOD_REDSHIFT = '[redshift_schema]\npattern = "{scope}_{environment}_x"\n'


@pytest.mark.parametrize("wrong", [
    '[s3]\npattern = "{scope}"\n',
    '[s3]\npattern = 5\n',
    '[s3]\npatern = "{scope}-{code}"\n',
    's3 = "x"\n',
    'glue = "x"\n',
])
def test_a_mistake_in_one_table_keeps_the_other_tables_pattern(tmp_path, wrong):
    c, p = with_file(tmp_path, wrong + GOOD_REDSHIFT + OTHERS)
    doc = c.get(URL).json()
    assert "Saving here writes a good file." in doc["problem"]
    rows = by_service(doc)
    assert rows["redshift_schema"]["pattern"] == "{scope}_{environment}_x" and rows["redshift_schema"]["source"] == "file"
    assert rows["s3"]["source"] == "tool"
    # What the page sends: every row that comes from the file, and the one being edited.
    sent = {k: s["pattern"] for k, s in rows.items() if s["source"] == "file"} | {"s3": "{scope}-{code}"}
    r = c.put(URL, json={"base": doc["base"], "patterns": sent})
    assert r.status_code == 200 and r.json()["problem"] is None
    assert tomllib.loads(p.read_text(encoding="utf-8")) == {
        "version": 1, "s3": {"pattern": "{scope}-{code}"}, "redshift_schema": {"pattern": "{scope}_{environment}_x"},
        **tomllib.loads(OTHERS)}


def test_a_mistake_in_the_row_shown_keeps_the_pattern_of_a_tool_not_plugged_in(tmp_path):
    p = tmp_path / "naming.toml"
    p.write_text('[s3]\npattern = "{scope}"\n' + GOOD_REDSHIFT, encoding="utf-8")
    app = FastAPI()
    app.include_router(NR.build_router(p, lambda _r: {"roles": ["team"]}, "team", lambda: {"s3"}))
    c = TestClient(app)
    doc = c.get(URL).json()
    assert doc["problem"] and list(by_service(doc)) == ["s3"]
    assert c.put(URL, json={"base": doc["base"], "patterns": {"s3": "{scope}-{code}"}}).status_code == 200
    assert tomllib.loads(p.read_text(encoding="utf-8")) == {
        "version": 1, "s3": {"pattern": "{scope}-{code}"}, "redshift_schema": {"pattern": "{scope}_{environment}_x"}}


def test_two_mistakes_are_both_said(tmp_path):
    c, _ = with_file(tmp_path, 'glue = "x"\n[s3]\npattern = "{scope}"\n')
    problem = c.get(URL).json()["problem"]
    assert "[glue] holds one setting" in problem and "names stay apart" in problem
