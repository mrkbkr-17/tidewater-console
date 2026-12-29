"""The tags in AWS as the tools see them, and the copy of the lists they kept (offline, made-up answers)."""

from __future__ import annotations

import json
import tomllib

import pytest

from tidewater_console import tag_rules as TR
from tidewater_console import tags_used as TU
from tidewater_console.plugins.client import PluginError

from test_tag_rules import signed_in

THING = {"id": "crm-dev", "name": "crm-dev", "tags": {"env": "dev"}}
GOOD = {"read_at": "2026-12-26T06:00:00Z", "total": 1, "tags": [{"key": "env", "values": [{"value": "dev", "count": 1}]}], "things": [THING]}


@pytest.mark.parametrize("change", [{"total": 0}, {"read_at": "today"}, {"things": [{**THING, "id": "arn:aws:s3:::x"}]}, {"tags": [{"key": "a"}]},
                                    {"things": None}, {"own_list": [{"key": "aws:x"}]}])
def test_an_answer_that_is_not_the_contracts_is_left_out(change):
    assert TU.readable(GOOD) == GOOD
    assert TU.readable({**GOOD, **change}) is None


def test_only_tools_that_answered_are_named_and_only_an_admin_is_answered(tmp_path):
    for name in ("team", "person"):
        (tmp_path / name).mkdir()
    c = signed_in(tmp_path / "team")
    doc = c.get("/api/v1/settings/tags/used").json()
    assert [t["id"] for t in doc["tools"]] == ["lamps"] and doc["to_copy"] == [] and doc["tools"][0]["total"] == 18
    assert c.get("/api/v1/tags").json()["listed"] is False and "values" in c.get("/api/v1/tags/used").json()
    c = signed_in(tmp_path / "person", who=lambda p: "tidewater_admin" not in p.get("roles", []))
    assert c.get("/api/v1/settings/tags/used").status_code == 403 and c.post("/api/v1/settings/tags/copy", json={}).status_code == 403
    assert c.get("/api/v1/tags/used").status_code == 403 and c.get("/api/v1/tags").status_code == 403


def test_a_tools_own_list_is_copied_once(tmp_path, monkeypatch):
    c = signed_in(tmp_path)
    own = [{"key": "Environment", "rule": "required", "values": ["dev", "test"]}, {"key": "team", "rule": "suggested"}, {"key": "Managed-By"}]

    def call(reg, method, path, person, *a, **k):
        if reg["id"] == "lamps" and path == "/v1/tags":
            return {**GOOD, "own_list": own}
        raise PluginError(404, "no")
    monkeypatch.setattr("tidewater_console.plugins.client.Caller.call", lambda self, *a, **k: call(*a, **k))
    assert len(c.get("/api/v1/settings/tags/used").json()["to_copy"]) == 1
    added = c.post("/api/v1/settings/tags/copy", json={}).json()["added"]
    assert [a["key"] for a in added] == ["Environment", "team"]
    path = tmp_path / "cfg" / "tags.toml"
    assert {t["key"]: t["values"] for t in tomllib.loads(path.read_text())["tag"]} == {"Owner": [], "Project": [], "Environment": ["dev", "test"], "team": []}
    assert list(json.loads((path.parent / "tags.brought-in.json").read_text())) == ["lamps"]
    # Taken off by an admin, it stays off.
    now = c.get("/api/v1/settings/tags").json()
    assert c.put("/api/v1/settings/tags", json={"rules": [r for r in now["rules"] if r["key"] != "team"], "base": now["base"]}).status_code == 200
    assert c.post("/api/v1/settings/tags/copy", json={}).json() == {"added": []}
    (path.parent / "tags.brought-in.json").write_text("[")
    assert c.post("/api/v1/settings/tags/copy", json={}).status_code == 409


def test_the_list_says_the_same_as_the_toolkit(tmp_path):
    c = signed_in(tmp_path)
    seed = [dict(r) for r in TR.SEED]

    def put(rules, **more):
        return c.put("/api/v1/settings/tags", json={"rules": rules, "base": c.get("/api/v1/settings/tags").json()["base"], **more})
    more = {"key": "team", "rule": "suggested", "values": ["data"], "help": "", "new_values": True}
    saved = put([*seed, more], other_tags=True).json()
    assert saved["other_tags"] is True and saved["rules"][-1] == more
    text = (tmp_path / "cfg" / "tags.toml").read_text()
    assert "other_tags = true" in text and text.count("new_values = true\n") == 1
    for rules, words in (([*seed, more, {"key": "env"}], 'Environment is already on the list. AWS would see "env" as another tag.'),
                         ([*seed, more, {"key": "managed by"}], "Tidewater adds managed by by itself. Use another name."),
                         ([*seed[1:], more], "Owner can't be removed from the list. Every form has it."),
                         ([*seed[:2], {**seed[2], "values": []}, more], "Keep at least one value for Environment."),
                         ([{**seed[0], "rule": "suggested"}, *seed[1:], more], "Owner is always required.")):
        r = put(rules)
        assert r.status_code == 422 and words in r.json()["error"], words
    assert put([*seed, more]).json()["other_tags"] is True   # a page from before the switch leaves it on
