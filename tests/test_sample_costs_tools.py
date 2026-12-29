"""Sample mode's Costs with what S3 and Redshift worked out: the buckets on What changed and the warehouses on Savings. Offline, made-up data."""

from __future__ import annotations

from decimal import Decimal

from test_sample_costs import PAGES, be, change
from test_sample_costs_savings import c, data  # noqa: F401 - c is the fixture


def test_the_buckets_are_behind_a_row_of_the_list_searched_narrowed_and_paged(c):  # noqa: F811
    be(c, "sam-rivera")
    changed = data(c, "changed")
    row = next(r for r in changed["rows"] if r["key"] == changed["buckets"]["key"])
    assert row["name"] == "Amazon S3"
    first = data(c, changed["buckets"]["button"]["open"].removeprefix("/v1/pages/"))
    assert (first["count"], len(first["rows"]), first["next"], first["words"]) == (38, 25, 25, changed["buckets"]["words"])
    both = [*first["rows"], *data(c, "buckets?days=30&skip=25")["rows"]]
    assert len({r["id"] for r in both}) == 38 and str(sum(Decimal(r["amount"]) for r in both)) == changed["buckets"]["amount"]
    for f in first["filters"]:
        assert data(c, f"buckets?days=30&show={f['key']}")["count"] == f["count"] > 0
    assert all(abs(sum(b["share"] for b in r["bar"]) - 100) < 0.2 for r in both if r["bar"])
    assert data(c, "buckets?days=90")["days"] == 90 and data(c, "buckets?q=zebra")["empty"]["title"] == "Nothing matches this search."
    for odd in ("buckets?days=7", "buckets?show=moon", "buckets?skip=x"):
        assert c.get(PAGES + odd).status_code == 404, odd


def test_a_warehouse_that_could_pause_counts_its_lower_amount_and_leads_into_redshift(c):  # noqa: F811
    be(c, "sam-rivera")
    one = next(r for r in data(c, "savings")["rows"] if r["name"] == "reporting")
    assert (one["amount"], one["amount_words"], one["link"]) == ("38.20", "$38.20 to $56.40", None)
    card = data(c, one["open"].removeprefix("/v1/pages/"))
    assert card["go"] == one["go"] == {"label": "Pick pause times", "tool": "redshift", "open": "/v1/week"} and "Why there are two amounts" in [p["title"] for p in card["parts"]]
    assert c.get("/api/v1/plugins/redshift/week").json()["warehouse"]["name"] == "reporting"  # the button leads somewhere
    change(c, {"action": "put-off", "id": one["id"], "for": "month"})
    off = next(r for r in data(c, "savings?show=off")["rows"] if r["name"] == "reporting")
    assert off["go"] is None and off["more"] is None
