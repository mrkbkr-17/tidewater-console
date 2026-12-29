"""The month report: four tools' own answers read into one shape, which pages get the card, the two routes, the file, and the sample's months.
Offline, made-up data."""

from __future__ import annotations

import csv
import io
from types import SimpleNamespace
from typing import Any

import pytest

from test_sample_mode import signed_in
from tidewater_console import sample_months
from tidewater_console.plugins import list_files
from tidewater_console.plugins import month_reports as m
from tidewater_console.plugins.client import PluginError

COSTS, LAMPS = "/api/v1/plugins/ledger", "/api/v1/plugins/lamps"


def table(text: str) -> list[dict[str, str]]:
    return list(csv.DictReader(io.StringIO(text.removeprefix(m.UTF8))))


def test_an_amount_too_large_to_count_with_is_not_known():
    assert m._num(10 ** 400) is None and m._num("1e999") is None and m._num("12.5") == 12.5


# ------------------------------------------------------------ the sample, through the routes

def test_costs_has_its_card_and_every_split_adds_up(tmp_path):
    c = signed_in(tmp_path)
    source = c.get(f"{COSTS}/pages/overview").json()["month_report"]["source"]
    assert source == "/v1/pages/overview" and "month_report" not in c.get(f"{COSTS}/pages/idle").json()
    doc = c.get(f"{COSTS}/month-report/overview").json()
    assert (doc["month"], doc["amount"], doc["before"], doc["change"], doc["against"]) == ("2026-11", 568.74, 547.8, 20.94, "month")
    assert doc["facts"][0] == "Project reports cost $146.33 in November, $16.33 over the budget of $130.00."
    assert [s["label"] for s in doc["splits"]] == ["By service", "By project", "By owner"]
    for month in ("2026-12", "2026-11", "2026-10", "2026-09"):
        doc = c.get(f"{COSTS}/month-report/overview", params={"month": month}).json()
        for s in doc["splits"]:
            assert round(sum(r["amount"] for r in s["rows"]), 2) == doc["amount"]
    first, last = doc["splits"][1]["rows"][0], doc["splits"][1]["rows"][-1]
    assert last["name"] == "No project tag" and last["none"] and first["change"] is None and doc["change"] is None   # September: nothing before it


def test_a_month_so_far_and_one_without_figures(tmp_path):
    c = signed_in(tmp_path)
    doc = c.get(f"{COSTS}/month-report/overview", params={"month": "2026-12"}).json()
    assert doc["against"] == "same_days" and not doc["finished"] and "counted up to Dec 22" in doc["line"] and not doc["missing"]
    none = c.get(f"{COSTS}/month-report/overview", params={"month": "2026-08"}).json()["none"]
    assert none["title"] == "Ledger has no figures for August yet" and none["read"] and none["line"].startswith("A reading brings them. It takes ")
    assert c.get(f"{COSTS}/month-file/overview", params={"month": "2026-08"}).status_code == 502


def test_the_file_of_a_tool_that_has_one_and_of_one_that_has_none(tmp_path):
    c = signed_in(tmp_path)
    made = c.get(f"{COSTS}/month-file/overview", params={"month": "2026-11"}).json()
    assert made["after"] is None and made["rows"] == len(table(made["text"])) and made["text"].startswith("month,finished,split")
    made = c.get(f"{LAMPS}/month-file/energy/month", params={"month": "2026-10"}).json()
    rows = table(made["text"])
    assert made["rows"] == len(rows) == 1 + 6 + sample_months.LAMPS + 31
    assert (rows[0]["Name"], rows[0]["Amount"], rows[0]["Known"], rows[0]["Month before"]) == ("Total", "22.0", "In part", "Not known")
    assert next(r for r in rows if r["Name"] == "Cellar")["Amount"] == "Not known"


def test_energy_sends_the_one_shape_itself(tmp_path):
    c = signed_in(tmp_path)
    assert c.get(f"{LAMPS}/pages/energy").json()["month_report"] == {"source": sample_months.SOURCE}
    at = f"{LAMPS}/month-report/energy/month"
    doc = c.get(at).json()
    assert doc["month"] == "2026-11" and [len(s["rows"]) for s in doc["splits"]] == [6, sample_months.LAMPS, 30] and doc["splits"][2]["chart"] == "days"
    assert c.get(at, params={"month": "2026-10"}).json()["at_least"] and c.get(at, params={"month": "2026-09"}).json()["none"]
    first, again = c.get(at, params={"month": "2026-08"}), c.get(at, params={"month": "2026-08"})
    assert first.status_code >= 500 and "could not be read" in first.json()["error"] and again.status_code == 200


def test_what_the_routes_refuse(tmp_path):
    c = signed_in(tmp_path)
    for month in ("nov", "2026-13", "2026-11-01", ""):
        assert c.get(f"{COSTS}/month-report/overview", params={"month": month}).status_code == 422
    assert c.get(f"{COSTS}/month-report/nothing").status_code == 404
    odd = c.get(f"{LAMPS}/month-report/lamps")   # a page, no month
    assert odd.status_code == 502 and "a month the console cannot read" in odd.json()["error"]


# ------------------------------------------------------------ which page has the card

class Tool:
    """Answers from a table of addresses; an address it does not have is a 404."""

    def __init__(self, answers: dict[str, Any]) -> None:
        self.answers, self.asked = answers, []

    def call(self, reg: Any, method: str, path: str, person: Any, query: Any = None, timeout: float = 0) -> Any:
        self.asked.append((path, dict(query or {})))
        got = self.answers.get(path, PluginError(404, "no"))
        got = got(query or {}) if callable(got) else got
        if isinstance(got, Exception):
            raise got
        return got

    def ask(self, path: str, query: dict[str, str]) -> Any:
        return self.call(None, "GET", path, None, query)


def reports(tool: Tool) -> m.MonthReports:
    return m.MonthReports(tool, list_files.ListFiles(tool))


def plugin(pid: str, version: str = "1") -> Any:
    return SimpleNamespace(id=pid, registration={}, manifest={"version": version})


@pytest.mark.parametrize("pid,key,needs", [("ec2", "tab/costs", "/v1/month"), ("redshift", "costs", "/v1/month-report"), ("bedrock", "spend", "/v1/report")])
def test_a_tool_has_its_card_only_when_it_has_the_answer(pid, key, needs):
    page = {"kind": "summary"}
    assert reports(Tool({"/v1/openapi.json": {"paths": {needs: {}}}})).mark(plugin(pid), key, {}, page)["month_report"] == {"source": f"/v1/pages/{key}"}
    for doc in ({"paths": {}}, None, PluginError(502, "slow")):
        assert reports(Tool({"/v1/openapi.json": doc})).mark(plugin(pid), key, {}, page) is page
    other = Tool({})
    assert reports(other).mark(plugin(pid), "other", {}, page) is page and not other.asked
    own = {"kind": "summary", "month_report": {"source": "/v1/pages/own"}}
    assert reports(other).mark(plugin(pid), key, {}, own) is own


def test_an_older_costs_is_asked_once_and_a_busy_one_again():
    page = {"contract": "costs-1"}
    old = Tool({})
    at = reports(old)
    assert at.mark(plugin("ledger"), "overview", {}, page) is page and at.mark(plugin("ledger"), "overview", {}, page) is page and len(old.asked) == 1
    assert at.mark(plugin("ledger", "2"), "overview", {}, page) is page and len(old.asked) == 2   # updated: looked at again
    busy = Tool({"/v1/pages/report": PluginError(504, "slow")})
    at = reports(busy)
    assert at.mark(plugin("ledger"), "overview", {}, page) is page
    busy.answers["/v1/pages/report"] = {"data": {"month": "2026-11", "kept": False}}
    assert at.mark(plugin("ledger"), "overview", {}, page)["month_report"]


# ------------------------------------------------------------ each tool's own answer

def test_costs_reads_every_part_of_a_long_split_and_says_a_missing_day():
    def row(n: int) -> dict[str, Any]:
        return {"name": f"p{n}", "none": False, "amount": "1.00", "before": "0.50", "change": "0.50"}

    def answer(q: dict[str, str]) -> dict[str, Any]:
        skip = int(q.get("skip", 0))
        return {"example": True, "read_at": "2026-12-24T11:10:00+00:00", "currency": "USD", "data": {
            "month": "2026-11", "kept": True, "finished": False, "amount": "250.00", "compared": "240.00", "before": "125.00", "change": "115.00",
            "sentence": "On the days compared, everything cost $115.00 more.", "words": "There is no figure for Nov 29 and 30.",
            "by": {"project": {"count": 250, "next": skip + 100 if skip < 200 else None, "rows": [row(n) for n in range(skip, min(250, skip + 100))]}}}}
    doc = m.clean(m._costs(Tool({"/v1/pages/report": answer}).ask, "2026-11", "2027-03"))
    assert [len(s["rows"]) for s in doc["splits"]] == [250] and doc["splits"][0]["more"] == 0
    assert doc["at_least"] and doc["missing"] == ["There is no figure for Nov 29 and 30."] and not doc["line"] and doc["sentence"].startswith("On the days compared")
    assert doc["months"][0] == "2026-12" and len(doc["months"]) == 13   # example data stands still


def test_costs_without_figures_and_no_way_to_read_them():
    doc = {"may_press": {"ask": False}, "data": {"month": "2026-11", "kept": False, "words": "x", "ask": {"questions": 7, "cost": "0.07", "at_most_cost": "0.21", "may": True, "words": ""}}}
    none = m.clean(m._costs(Tool({"/v1/pages/report": doc}).ask, None, "2026-12"))["none"]
    assert not none["read"] and none["who"] == ""
    assert none["line"] == "A reading brings them. It takes 7 questions to AWS, about $0.07 and at most $0.21."


def ec2_doc(**more: Any) -> dict[str, Any]:
    sums = {"amount": 10.0, "before": 8.0, "change": 2.0, "partly": False, "before_partly": False}
    return {"month": "2026-11", "finished": True, "total": sums, "owner_tag": "Owner",
            "parts": [{"part": "servers", "label": "Servers", **sums}, {"part": "backups", "label": "Backups", "amount": 4.34}, {"part": "rest", "label": "The rest", "amount": None}],
            "by_project": [{"name": "(no tag)", **sums}], "by_owner": [], "items": [{"kind": "disk", "id": "vol-1", "name": "", "amount": 1.0, "month_before": None, "change": None, "parts": {"disks": 1.0}}],
            "counts": {"by_project": 1, "by_owner": 0, "items": 1}, "saved": {"amount": 51.71, "hours": 1138, "servers": 3}, "nothing": {"per_month": 19.33},
            "errors": [], "unpriced": [], "note": "AWS charges for reading the hours: about $0.01 each time.", **more}


def test_ec2_in_the_one_shape():
    doc = m.clean(m._ec2(Tool({"/v1/month": ec2_doc()}).ask, None, "2026-12"))
    assert [s["key"] for s in doc["splits"]] == ["part", "project", "owner", "server"] and [r["name"] for r in doc["splits"][0]["rows"]] == ["Servers"]
    assert doc["splits"][1]["rows"][0]["name"] == "No project tag" and doc["splits"][3]["rows"][0]["name"] == "vol-1, disk"
    assert doc["facts"] == ["Schedules saved $51.71: 3 servers were off for 1,138 hours.", "Still paid for and not used: $19.33 a month at today’s rate."]
    assert "Backups: at most $4.34, not in the total." in doc["not_known"] and doc["foot"].endswith("AWS charges about $0.01 each time the hours are read.")


def test_ec2_with_a_region_that_could_not_be_read_and_with_nothing():
    part = ec2_doc(total={"amount": 10.0, "before": 8.0, "change": 2.0, "partly": True}, errors=[{"region": "us-west-2", "error": "could not list disks (Denied)"}], unpriced=["x9.big"])
    doc = m.clean(m._ec2(Tool({"/v1/month": part}).ask, None, "2026-12"))
    assert doc["at_least"] and doc["change"] is None
    assert doc["missing"] == ["us-west-2: could not list disks (Denied).", "There is no price for x9.big, so that cost is not in the total."]
    empty = ec2_doc(total={"amount": 0.0, "before": 0.0, "change": 0.0}, items=[], counts={})
    assert m.clean(m._ec2(Tool({"/v1/month": empty}).ask, None, "2026-12"))["none"]["title"] == "Nothing in EC2 cost money in November"


def test_ec2_with_more_than_fifty_servers_reads_them_from_its_file():
    head = ",".join(m.EC2_COLUMNS)

    def part(q: dict[str, str]) -> dict[str, Any]:
        start = int(q.get("after", 0))
        lines = [f"Server,i-{n},s{n},{n}.00,1.00,{n - 1}.00," for n in range(start, start + 60)] + ["Project,,(no tag),5.00,Not known,Not known,Without what is not known"] * (start == 0)
        return {"kind": "csv", "text": m.UTF8 + "\n".join([head, *lines]) + "\n", "rows": len(lines), "after": "60" if start == 0 else None}
    long = ec2_doc(counts={"by_project": 1, "by_owner": 0, "items": 120})
    tool = Tool({"/v1/month": long, m.EC2_FILE: part})
    splits = {s["key"]: s for s in m.clean(m._ec2(tool.ask, None, "2026-12"))["splits"]}
    assert len(splits["server"]["rows"]) == 120 and splits["server"]["rows"][0]["name"] == "s119" and splits["server"]["more"] == 0
    assert splits["project"]["rows"] == [{"name": "No project tag", "amount": 5.0, "before": None, "change": None, "none": True, "at_least": True}]
    tool.answers[m.EC2_FILE] = PluginError(503, "busy")   # then what the answer had, and how many are left out
    server = m.clean(m._ec2(tool.ask, None, "2026-12"))["splits"][3]
    assert len(server["rows"]) == 1 and server["more"] == 119


def redshift_doc(current: bool = False, state: str = "known") -> dict[str, Any]:
    f = {"amount": 50.0, "month_end": 80.0 if current else None, "state": state, "note": "", "month_before": 60.0, "change": None if state == "part" else 20.0 if current else -10.0}
    costs = {k: f for k, _ in m.REDSHIFT_PARTS}
    one = {"warehouse": {"id": "lab"}, "total": f, "costs": {**costs, "compute": {**f, "note": "240 of 720 hours were not read"}}, "last_backup": {"at": "2026-12-24T02:10:00Z", "kind": "automatic"}}
    return {"status": "ok", "month": "2026-12" if current else "2026-11", "current": current, "currency": "USD", "pages": 1, "warehouses": [one], "notes": [],
            "all": {"costs": costs, "total": f, "hours": {"paused": 210}, "saved_by_pausing": {"amount": 455.7}, "slowest_kinds": {"kinds": [{"kind": "Loads", "typical_seconds": 30.2}]}}}


def test_redshift_in_the_one_shape():
    tool = Tool({"/v1/month-report": redshift_doc(state="part")})
    doc = m.clean(m._redshift(tool.ask, None, "2026-12"))
    assert tool.asked[0][1]["month"] == "2026-11"   # the tool's own default is this month
    assert doc["at_least"] and doc["missing"] == ["lab: 240 of 720 hours were not read. The total leaves that out."]
    assert doc["facts"] == ["Pausing saved $455.70: 210 hours paused.", "Slowest kind of query: loads, usually about 30 seconds.", "Last backup: Dec 24, 02:10 UTC, automatic."]
    now = m.clean(m._redshift(Tool({"/v1/month-report": redshift_doc(current=True)}).ask, "2026-12", "2026-12"))
    assert (now["against"], now["amount"], now["likely"], now["splits"][1]["rows"][0]["amount"]) == ("likely", 50.0, 80.0, 80.0)
    rows = table(m.written(now)["text"])
    assert [(r["Split"], r["Likely for the month"]) for r in rows[:2]] == [("So far", "50.0"), ("Total", "80.0")]
    off = {"status": "not-on", "month": None, "all": None, "warehouses": [], "notes": ["Redshift is not on here."]}
    assert m.clean(m._redshift(Tool({"/v1/month-report": off}).ask, "2026-11", "2026-12"))["none"]["line"] == "Redshift is not on here."


def test_redshift_reads_every_page_of_warehouses():
    def answer(q: dict[str, str]) -> dict[str, Any]:
        doc = redshift_doc()
        return {**doc, "pages": 3, "warehouses": [{**doc["warehouses"][0], "warehouse": {"id": f"w{q.get('page', '1')}-{n}"}} for n in range(500)]}
    assert len(m.clean(m._redshift(Tool({"/v1/month-report": answer}).ask, "2026-11", "2026-12"))["splits"][1]["rows"]) == 1500


def bedrock_doc(**more: Any) -> dict[str, Any]:
    row = {"usd": 10.0, "at_least": False, "before_usd": 5.0, "change_usd": 5.0}
    return {"kind": "report", "month": "2026-11", "partial": False, "last": "2026-11-30", "total": {**row, "source": "estimate"}, "models": [{"name": "A", **row}],
            "profiles": [{"name": "p", "region": r, **row} for r in ("us-east-1", "us-west-2")], "days": [{"day": "2026-11-01", "usd": 10.0}], "unused": [],
            "no_price": [], "errors": {}, "counts": {"models": 1, "profiles": 2, "days": 1, "unused": 0}, **more}


def test_bedrock_in_the_one_shape():
    doc = m.clean(m._bedrock(Tool({"/v1/report": bedrock_doc()}).ask, None, "2026-12"))
    assert [s["key"] for s in doc["splits"]] == ["model", "profile", "day"] and doc["facts"] == ["Unused capacity you paid for: none."]
    assert {r["name"] for r in doc["splits"][1]["rows"]} == {"p, us-east-1", "p, us-west-2"}   # one name in two regions
    part = bedrock_doc(total={"usd": 10.0, "at_least": True, "before_usd": 5.0, "change_usd": None}, no_price=["Nova"], errors={"eu-west-1": "no", "cost-explorer": "no"}, unused=[{"usd": None}, {"usd": 3}])
    doc = m.clean(m._bedrock(Tool({"/v1/report": part}).ask, None, "2026-12"))
    assert doc["missing"] == ["eu-west-1 could not be read, so its use is not in the total.", "There is no price for Nova, so that cost is not in the total."]
    assert doc["facts"] == ["Unused capacity you paid for: 2 purchases, at least $3.00."]
    empty = bedrock_doc(models=[], profiles=[], counts={}, total={"usd": 0.0})
    assert m.clean(m._bedrock(Tool({"/v1/report": empty}).ask, None, "2026-12"))["none"]["title"] == "No use found in November"
    assert m.clean(m._bedrock(Tool({"/v1/report": bedrock_doc(last=None)}).ask, None, "2026-12"))["none"]["title"] == "November has no full day yet"


def test_a_bedrock_profile_whose_name_is_no_text_does_not_stop_the_report():
    rows = [{"name": name, "region": "us-east-1", "usd": 1.0} for name in ({"x": 1}, ["y"], 7, None, "p")]
    doc = m.clean(m._bedrock(Tool({"/v1/report": bedrock_doc(profiles=rows, counts={})}).ask, None, "2026-12"))
    assert doc["amount"] is not None and "p" in {r["name"] for r in doc["splits"][1]["rows"]}


# ------------------------------------------------------------ the one shape

@pytest.mark.parametrize("doc", [None, [], {}, {"month": "nov"}, {"month": "2026-13", "amount": 1}, {"month": "2026-11"}, {"month": "2026-11", "amount": "x"}, {"month": "2026-11", "amount": True}])
def test_what_is_no_month(doc):
    assert m.clean(doc) is None


def test_odd_parts_are_left_out_and_nothing_known_is_never_zero():
    doc = m.clean({"month": "2026-01", "amount": "1.50", "months": ["2026-02", 3, "x"], "currency": "<b>", "against": "never", "facts": "no", "before": float("nan"),
                   "splits": [None, {"key": "a"}, {"key": "a", "label": "By a", "rows": [{"name": None, "amount": {}}, 4], "more": -3}], "none": {"line": "no title"}})
    assert doc["months"] == ["2026-02", "2026-01"] and doc["before_month"] == "2025-12" and doc["currency"] == "USD" and doc["against"] == "month"
    assert doc["facts"] == [] and doc["before"] is None and doc["none"] is None
    assert doc["splits"][0]["rows"] == [{"name": "No name", "amount": None, "before": None, "change": None}] and doc["splits"][0]["more"] == 0


def test_the_biggest_increase_is_first_and_what_has_no_tag_last():
    rows = [{"name": n, "amount": 9, "change": c, "none": b} for n, c, b in (("down", -5, False), ("bare", 99, True), ("up", 5, False), ("odd", None, False))]
    doc = m.clean({"month": "2026-11", "amount": 1, "splits": [{"key": "a", "label": "By a", "rows": rows}]})
    assert [r["name"] for r in doc["splits"][0]["rows"]] == ["up", "down", "odd", "bare"]


def test_a_name_that_is_a_formula_is_no_formula_in_the_file():
    doc = m.clean({"month": "2026-11", "amount": 1, "splits": [{"key": "a", "label": "By a", "head": "A", "rows": [{"name": "=1+1", "amount": 1}]}]})
    assert table(m.written(doc)["text"])[1]["Name"] == "'=1+1"
