"""Settings > Tags: the shared tag rules file, read and saved by the console team (offline, made-up rules)."""

from __future__ import annotations

import os
import stat
import tomllib

import pytest

from tidewater_console import tag_rules as TR

from test_console import become, sample_console

ONE = [{"key": "Owner", "rule": "required", "values": [], "help": "Who is responsible for it"},
       {"key": "Environment", "rule": "required", "values": ["dev", "prod"], "help": ""}]


def signed_in(tmp_path, who=None, **env):
    c = sample_console(tmp_path, TIDEWATER_CONSOLE_TAGS_FILE=str(tmp_path / "cfg" / "tags.toml"), **env)
    c.get("/signin/start", params={"next": "/app/"}, follow_redirects=False)
    if who and not who({"id": "sam-rivera", "roles": ["tidewater_admin"]}):
        become(c, "jordan-lee")
    return c


def test_nothing_without_sign_in_and_only_the_team(tmp_path):
    (tmp_path / "a").mkdir()
    c = sample_console(tmp_path / "a", TIDEWATER_CONSOLE_TAGS_FILE=str(tmp_path / "t.toml"))
    assert c.get("/api/v1/settings/tags").status_code == 401
    c = signed_in(tmp_path, who=lambda p: "tidewater_admin" not in p.get("roles", []))
    r = c.get("/api/v1/settings/tags")
    assert r.status_code == 403 and "console team" in r.json()["error"]
    assert c.put("/api/v1/settings/tags", json={"rules": ONE, "base": "none"}).status_code == 403


def test_no_file_yet_then_saved_as_the_tools_read_it(tmp_path):
    c = signed_in(tmp_path)
    doc = c.get("/api/v1/settings/tags").json()
    assert doc["exists"] is False and doc["rules"] == [] and doc["base"] == "none" and doc["problem"] is None
    r = c.put("/api/v1/settings/tags", json={"rules": ONE, "base": doc["base"]})
    assert r.status_code == 200 and r.json()["saved"] is True and r.json()["rules"] == ONE
    path = tmp_path / "cfg" / "tags.toml"
    data = tomllib.loads(path.read_text())
    assert data["version"] == 1 and data["tag"][1] == ONE[1]
    assert stat.S_IMODE(os.stat(path).st_mode) == 0o644
    assert not [p for p in path.parent.iterdir() if p.name.startswith(".")]


def test_a_first_list_is_written_once_and_never_over_anything(tmp_path):
    path = tmp_path / "tags" / "tags.toml"
    assert TR.start_list(path) is True
    assert TR.read_rules(path)["rules"] == TR.SEED and tomllib.loads(path.read_text())["version"] == 1
    assert stat.S_IMODE(os.stat(path).st_mode) == 0o644 and [p.name for p in path.parent.iterdir()] == ["tags.toml"]
    path.write_text("")   # emptied by hand: it stays so
    assert TR.start_list(path) is False and path.read_text() == ""
    path.unlink()
    path.symlink_to(tmp_path / "elsewhere.toml")
    assert TR.start_list(path) is False and not (tmp_path / "elsewhere.toml").exists()
    path.unlink()
    (path.parent / "tags.brought-in.json").write_text("{}")   # there was a list once, and somebody took it away
    assert TR.start_list(path) is False and not path.exists()


def test_a_list_saved_at_the_same_moment_wins(tmp_path, monkeypatch):
    path = tmp_path / "tags.toml"
    monkeypatch.setattr(TR.os.path, "lexists", lambda p: False)
    path.write_text("version = 1\n")
    assert TR.start_list(path) is False and path.read_text() == "version = 1\n"
    assert [p.name for p in tmp_path.iterdir()] == ["tags.toml"]


def test_someone_elses_save_is_never_overwritten(tmp_path):
    c = signed_in(tmp_path)
    base = c.get("/api/v1/settings/tags").json()["base"]
    assert c.put("/api/v1/settings/tags", json={"rules": ONE, "base": base}).status_code == 200
    r = c.put("/api/v1/settings/tags", json={"rules": ONE[:1], "base": base})
    assert r.status_code == 409 and "Someone saved" in r.json()["error"]
    assert len(c.get("/api/v1/settings/tags").json()["rules"]) == 2


def test_problems_are_named_per_rule_and_field(tmp_path):
    c = signed_in(tmp_path)
    base = c.get("/api/v1/settings/tags").json()["base"]
    bad = [{"key": "aws:x", "rule": "required"}, {"key": "Owner", "rule": "must", "values": ["a;b"]},
           {"key": "Owner", "help": "x" * 300}]
    r = c.put("/api/v1/settings/tags", json={"rules": bad, "base": base})
    assert r.status_code == 422
    f = r.json()["fields"]
    assert "kept by AWS" in f["rules.0.key"] and f["rules.1.rule"] == "Pick required or suggested."
    assert "a;b" in f["rules.1.values"] and "twice" in f["rules.2.key"] and "200" in f["rules.2.help"]
    assert not (tmp_path / "cfg" / "tags.toml").exists()


def test_a_broken_file_is_shown_plainly_and_a_save_mends_it(tmp_path):
    path = tmp_path / "cfg" / "tags.toml"
    path.parent.mkdir()
    path.write_text("[[tag]]\nkey = 'aws:x'\n")
    c = signed_in(tmp_path)
    doc = c.get("/api/v1/settings/tags").json()
    assert doc["exists"] and "broken" in doc["problem"] and "refuse new resources" in doc["problem"]
    assert c.put("/api/v1/settings/tags", json={"rules": ONE, "base": doc["base"]}).status_code == 200
    assert c.get("/api/v1/settings/tags").json()["problem"] is None


@pytest.mark.parametrize("raw, words", [(b'[[tag]\nkey = "Owner"\n', "is broken"), (b'key = "\xff"\n', "is not plain text")])
def test_a_file_that_cannot_be_read_is_never_saved_over(tmp_path, raw, words):
    c = signed_in(tmp_path)
    path = tmp_path / "cfg" / "tags.toml"
    path.parent.mkdir()
    path.write_bytes(raw)
    doc = c.get("/api/v1/settings/tags").json()
    assert words in doc["problem"] and str(path) in doc["problem"] and TR.HELD in doc["problem"]
    r = c.put("/api/v1/settings/tags", json={"rules": ONE, "base": doc["base"]})
    assert r.status_code == 422 and r.json() == {"error": doc["problem"], "fields": {}}
    assert path.read_bytes() == raw and [p.name for p in path.parent.iterdir()] == ["tags.toml"]
    path.unlink()   # moved away, as the words say
    assert c.put("/api/v1/settings/tags", json={"rules": ONE, "base": "none"}).status_code == 200


def test_a_file_that_may_not_be_read_is_never_saved_over(tmp_path, monkeypatch):
    c = signed_in(tmp_path)
    path = tmp_path / "cfg" / "tags.toml"
    path.parent.mkdir()
    path.write_text("version = 1\n")
    read = type(path).read_text

    def refused(self, *a, **k):
        if self == path:
            raise PermissionError(13, "Permission denied")
        return read(self, *a, **k)
    with monkeypatch.context() as m:
        m.setattr(type(path), "read_text", refused)
        doc = c.get("/api/v1/settings/tags").json()
        assert "could not be read (Permission denied)" in doc["problem"] and TR.HELD in doc["problem"]
        r = c.put("/api/v1/settings/tags", json={"rules": ONE, "base": doc["base"]})
        assert r.status_code == 422 and r.json()["error"] == doc["problem"]
    assert path.read_text() == "version = 1\n"


def test_values_as_text_and_quotes_round_trip(tmp_path):
    rules = TR.check_rules([{"key": "cost center", "rule": "suggested", "values": "a, b\nb", "help": 'say "hi" \\ ok'}])
    assert rules == [{"key": "cost center", "rule": "suggested", "values": ["a", "b"], "help": 'say "hi" \\ ok'}]
    path = tmp_path / "x.toml"
    TR.write_rules(path, rules)
    assert TR.read_rules(path)["rules"] == rules


def test_sample_mode_has_made_up_rules_and_a_setting_wins(tmp_path, monkeypatch):
    monkeypatch.delenv("TIDEWATER_TAGS_FILE", raising=False)
    path = TR.file_for("", sample=True)
    assert [r["key"] for r in TR.read_rules(path)["rules"]] == ["Owner", "Project", "Environment", "cost-center", "team", "source-system"]
    assert TR.file_for(str(tmp_path / "t.toml"), sample=False) == tmp_path / "t.toml"
    assert str(TR.file_for("", sample=False)).endswith(".config/tidewater/tags/tags.toml")
