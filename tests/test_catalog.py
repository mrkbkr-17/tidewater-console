"""The tool list an empty console shows: checked entries, states from the registered tools, a buyer's own file."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from tidewater_console import catalog


def test_default_list_loads_and_names_the_tidewater_tools():
    tools = catalog.load()
    ids = [t["id"] for t in tools]
    assert ids == ["s3", "ec2", "redshift", "ledger", "athena", "rds", "lambda", "glue", "cloudtrail", "bedrock", "catalog"]
    assert [t["name"] for t in tools] == [   # the services' own names, as AWS writes them
        "Tidewater for Amazon S3", "Tidewater for Amazon EC2", "Tidewater for Amazon Redshift", "Ledger", "Tidewater for Amazon Athena",
        "Tidewater for Amazon RDS", "Tidewater for AWS Lambda", "Tidewater for AWS Glue", "Tidewater for AWS CloudTrail", "Tidewater for Amazon Bedrock", "Tidewater Catalog"]
    assert not any("Not included here" in t["what"] for t in tools)   # only what this console can have plugged in
    s3 = tools[0]
    assert s3["state"] == "available" and s3["steps"][0]["command"]


def entry(tools, tid):
    return next(e for e in tools if e["id"] == tid)


def test_the_name_of_costs_is_in_the_list_alone():
    costs = entry(catalog.load(), "ledger")
    assert costs["name"] == costs["page"]["name"] == catalog.called("ledger", "Its own name")   # whatever the tool says
    assert catalog.called("s3", "Its own name") == "Its own name"


def test_nothing_a_reader_sees_speaks_of_selling():
    """The tools list and the pages people read name no sale and no price, as nothing here is sold. The contract's own page is
    left out: its `trend.paid` is a field name, for what AWS bills."""
    sales = re.compile(r"\bpaid\b|\bpric(?:e|es|ing)\b|professional services|\badd-?on\b", re.I)
    root = Path(__file__).resolve().parents[1]
    pages = [catalog.DEFAULT, root / "README.md", root / "CONTRIBUTING.md", root / "SECURITY.md", root / "docs/apt.md",
             root / "docs/sign-in.md"]
    # CONTRIBUTING says in the owner's agreed words that a change may go into paid products too, and that nobody is paid for one.
    agreed = {"CONTRIBUTING.md": ["paid", "paid"]}
    assert {p.name: sales.findall(p.read_text(encoding="utf-8")) for p in pages} == {p.name: agreed.get(p.name, []) for p in pages}


def test_an_older_list_that_still_says_paid_reads_and_the_mark_goes_nowhere():
    tools = catalog.parse({"tools": [{"id": "boats", "name": "Boats", "what": "Boats.", "paid": True},
                                     {"id": "oars", "name": "Oars", "what": "Oars."}]})
    shown = catalog.with_states(tools, {})
    assert [t["id"] for t in shown] == ["boats", "oars"]      # the list's own order
    assert all("paid" not in t for t in [*tools, *shown])


def test_states_follow_the_registered_tools():
    tools = catalog.load()
    out = catalog.with_states(tools, {"buckets": "ok"})
    assert out[0]["id"] == "s3" and out[0]["state"] == "installed"
    down = catalog.with_states(tools, {"s3": "down"})
    assert next(t for t in down if t["id"] == "s3")["state"] == "not_answering"
    assert catalog.with_states(tools, {})[0]["state"] == "available"


def test_off_and_own_file(tmp_path):
    assert catalog.load("off") == []
    f = tmp_path / "tools.json"
    f.write_text(json.dumps({"tools": [{"id": "lamps", "name": "Lamps", "what": "Lights.", "state": "coming"}]}))
    assert [t["id"] for t in catalog.load(str(f))] == ["lamps"]


@pytest.mark.parametrize("entry", [
    {"id": "Bad Id", "name": "x", "what": "y"},
    {"id": "a", "name": "", "what": "y"},
    {"id": "a", "name": "x", "what": "y", "state": "installed"},
    {"id": "a", "name": "x", "what": "y", "steps": [{"say": 1}]},
    {"id": "a", "name": "x", "what": "y", "apt": "tidewater-a; reboot"},
    {"id": "a", "name": "x", "what": "y", "apt": 1},
])
def test_bad_entries_are_refused(tmp_path, entry):
    f = tmp_path / "tools.json"
    f.write_text(json.dumps({"tools": [entry]}))
    with pytest.raises(catalog.CatalogError):
        catalog.load(str(f))


def test_catalog_route(tmp_path):
    from test_console import sample_console
    c = sample_console(tmp_path)
    assert c.get("/api/v1/catalog").status_code == 401
    c.get("/signin/start", follow_redirects=False)
    tools = c.get("/api/v1/catalog").json()["tools"]
    assert {t["id"] for t in tools} >= {"s3", "redshift", "ec2", "ledger", "athena", "catalog"}
    # The sample's own stand-ins (the lamps) are not in the list; four of its made-up tools have a real one's id.
    made_up = {"ec2", "glue", "ledger", "redshift"}
    assert {t["id"] for t in tools if t["state"] == "installed"} == made_up
    assert all(t["state"] in ("available", "coming") for t in tools if t["id"] not in made_up)


def published(tools):
    return json.dumps({"tools": tools}).encode()


S3 = {"id": "s3", "name": "Tidewater for Amazon S3", "what": "Buckets.", "state": "available", "version": "1.0.0",
      "steps": [{"say": "Plug it in:", "command": "tw-s3 install --apply"}]}


def test_published_list_wins_and_is_cached(tmp_path):
    cache = tmp_path / "plugins.json"
    now = [1000.0]
    c = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=cache,
                        fetch=lambda url: published([S3, {"id": "new", "name": "New", "what": "A new tool."}]),
                        clock=lambda: now[0])
    assert c.source == "built-in" and len(c.tools) == 11
    assert c.refresh() is True and c.source == "published" and [t["id"] for t in c.tools] == ["s3", "new"]
    assert c.tools[0]["version"] == "1.0.0" and cache.is_file()
    assert c.refresh() is False                     # once a day
    now[0] += catalog.DAY + 1
    assert c.refresh() is True
    again = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=cache,
                            fetch=lambda url: b"", clock=lambda: now[0])
    assert again.source == "published"               # restarted offline: the cached copy


def test_offline_or_bad_list_keeps_the_last_good_one(tmp_path):
    def down(url):
        raise OSError("offline")
    c = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=tmp_path / "c.json", fetch=down)
    assert c.refresh() is False and c.source == "built-in, not reached" and len(c.tools) == 11
    bad = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=tmp_path / "d.json",
                          fetch=lambda url: published([{"id": "Bad Id", "name": "x", "what": "y"}]))
    assert bad.refresh() is False and bad.source == "built-in, not reached"


def test_off_and_https_only():
    assert catalog.Catalog(url_setting="off").url == ""
    assert catalog.Catalog().url.startswith("https://")         # the built-in list says where updates come from
    with pytest.raises(catalog.CatalogError):
        catalog.Catalog(url_setting="http://example.org/plugins.json")
    assert catalog.Catalog(file_setting="off").tools == []


# ------------------------------------------------------------------ which version shows

OLD_S3 = S3 | {"version": "0.5.0 preview", "steps": [{"say": "The old way:", "command": "buckets install"}]}


def test_s3_is_0_8_0_in_the_built_in_list_and_nothing_is_called_a_preview():
    tools = catalog.load()
    assert entry(tools, "s3")["version"] == "0.8.0"
    assert not any("preview" in t["version"].lower() for t in tools)


def test_an_older_published_list_does_not_hide_a_newer_built_in_entry(tmp_path):
    lists = [published([OLD_S3, {"id": "new", "name": "New", "what": "A new tool."}])]
    c = catalog.Catalog(cache=tmp_path / "plugins.json", fetch=lambda url: lists[-1])
    assert c.refresh() is True and c.source == "published" and [t["id"] for t in c.tools] == ["s3", "new"]
    assert c.tools[0] == entry(catalog.load(), "s3")   # the whole entry: its steps go with its version
    lists.append(published([S3]))
    assert c.refresh(force=True) is True and c.tools[0]["version"] == "1.0.0"   # a newer published one wins


def test_a_list_from_an_address_somebody_set_is_used_as_it_is(tmp_path):
    c = catalog.Catalog(url_setting="https://example.org/plugins.json", cache=tmp_path / "c.json",
                        fetch=lambda url: published([OLD_S3]))
    assert c.refresh() is True and c.tools[0]["version"] == "0.5.0 preview"


@pytest.mark.parametrize("theirs, ours, want", [
    ("0.8.0 preview", "0.8.0", "0.8.0"), ("0.9.0", "0.10.0", "0.10.0"), ("0.8.1", "0.8.0", "0.8.1"), ("", "0.8.0", "0.8.0"),
    ("0.8.0", "", "0.8.0"), ("0.8.0", "0.8.0 preview", "0.8.0"), ("next", "later", "next")])
def test_the_newer_version_is_by_number(theirs, ours, want):
    a, b = (catalog.parse({"tools": [S3 | {"version": v}]}) for v in (theirs, ours))
    assert catalog.newest(a, b)[0]["version"] == want


def test_a_built_in_entry_that_clashes_with_the_published_list_is_not_mixed_in():
    theirs = catalog.parse({"tools": [OLD_S3, {"id": "buckets", "name": "Buckets", "what": "Another tool."}]})
    assert catalog.newest(theirs, catalog.load()) == theirs   # the built-in S3 also goes by "buckets"


def test_a_plugged_in_tools_own_version_is_shown_before_the_lists():
    entries = catalog.parse({"tools": [S3 | {"ids": ["s3", "buckets"]}, {"id": "kites", "name": "Kites", "what": "Kites."}]})
    shown = {t["id"]: t["version"] for t in catalog.with_states(entries, {"buckets": "ok"}, {"buckets": "0.8.0"})}
    assert shown == {"s3": "0.8.0", "kites": ""}
    assert catalog.with_states(entries, {"buckets": "refused"}, {})[0]["version"] == "1.0.0"   # nothing heard: the list's


def test_the_program_is_named_from_the_list_by_any_of_the_tools_ids():
    assert catalog.program("s3", "S3 buckets") == catalog.program("buckets", "S3 buckets") == "Tidewater for Amazon S3"
    assert catalog.program("ledger", "Costs") == "Ledger"      # Tidewater's own name, not an AWS service
    assert catalog.program("fans", "Fans") == "Fans"           # not in the list: its own name
