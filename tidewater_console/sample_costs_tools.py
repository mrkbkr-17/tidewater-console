"""Sample mode's Costs: what S3 and Redshift worked out, made-up data.

Part of the made-up Costs tool (sample_costs.py), in the real one's contract (costs-1, "What S3 and Redshift worked out"): the buckets behind the row of Amazon S3
on What changed (`buckets`), and the warehouses on Savings that could cost less. Always the same; it searches, narrows and pages as the real tool does.
The sample has no S3 tool, so the console leaves See why out unless one is plugged in. Only sample mode calls this.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any
from urllib.parse import quote

from .paging import cut_after

SCREEN, ROW, SIZE = "buckets", "changec", 25     # ROW: Amazon S3 for research, in sample_costs_lists.json
KINDS = {"new": "New files", "bigger": "Bigger files", "old": "Earlier versions", "uploads": "Unfinished uploads", "class": "Storage class", "unknown": "Not known"}
LEGEND = {"files": "Files in use", "old": "Earlier versions", "uploads": "Unfinished uploads", "class": "Dearer storage class"}
TOPICS, THINGS = ("harbor", "garden", "museum", "trail", "weather", "recipe", "bird"), ("photos", "maps", "logs", "backups", "scans", "videos")
OWNERS, REGIONS = ("Alex M.", "Lena K.", "Data team", "Sam O.", None), ("us-east-1", "us-west-2", "eu-west-1")
PRICE = Decimal("0.023")                         # dollars for a GB a month


def _bucket(i: int, days: int) -> dict[str, Any]:
    kind = tuple(KINDS)[(i * 5 + i // 6) % 6]
    amount = max(Decimal("0.01"), (Decimal("0.52") * Decimal("0.9") ** i * (1 if days == 30 else Decimal("1.7"))).quantize(Decimal("0.01")))
    main = amount if kind in ("new", "bigger") or amount < Decimal("0.03") else (amount * Decimal("0.77")).quantize(Decimal("0.01"))
    of = "all of it" if main == amount else f"${main} of ${amount}"
    why = {"new": f"Mostly new files: {of}.", "bigger": f"Mostly bigger files, about as many as before: {of}.", "old": f"Mostly earlier versions, kept 90 days: {of}.",
           "uploads": f"Mostly uploads that were never finished: {of}.", "class": f"Mostly files moved to a storage class that costs more: {of}.", "unknown": "The reason is not known yet."}[kind]
    parts = {"new": "files", "bigger": "files", "unknown": ""}.get(kind, kind)
    share = round(float(main / amount * 100), 1)
    bar = [] if not parts else [(parts, share), *([("files", round(100 - share, 1))] if share < 100 else [])]
    name, owner = f"{TOPICS[i % 7]}-{THINGS[i % 6]}-{i + 1:04d}", OWNERS[i % 5]
    return {"id": f"s3:{name}", "name": name, "small": " · ".join(w for w in (owner, REGIONS[i % 3]) if w), "amount": str(amount), "amount_words": f"+${amount}",
            "under": f"a month · +{int(amount / PRICE)} GB", "estimate": True, "kind": kind, "why": why, "main": main, "pill": None,
            "bar": [{"kind": k, "label": LEGEND[k], "share": s} for k, s in bar],
            "button": {"label": "See why", "tool": "s3", "open": f"/v1/pages/grew/{quote(name, safe='')}?days={days}"}}


GREW = {days: sorted((_bucket(i, days) for i in range(38)), key=lambda b: -Decimal(b["amount"])) for days in (30, 90)}


def _words(days: int) -> str:
    rows = GREW[days]
    waste = sum(b["main"] for b in rows if b["kind"] in ("old", "uploads"))
    return (f"{len(rows)} buckets cost ${sum(Decimal(b['amount']) for b in rows)} a month more than {days} days ago. The others cost the same or less, so the whole bill may have grown by less. "
            f"${waste} of it is probably not needed: earlier versions and unfinished uploads. These are estimates at list prices, not a bill.")


def on_changed() -> dict[str, Any]:
    """`buckets` of What changed: the row it belongs to, and the button on it."""
    return {"key": ROW, "name": "Amazon S3", "words": _words(30), "amount": str(sum(Decimal(b["amount"]) for b in GREW[30])), "estimate": True, "count": len(GREW[30]),
            "button": {"label": "See the buckets", "open": "/v1/pages/buckets?days=30"}}


def buckets(query: dict[str, str]) -> dict[str, Any] | None:
    """The part inside that row. None: the question is none."""
    days, show, q, skip = query.get("days") or "30", query.get("show") or "all", query.get("q", "").strip(), query.get("skip") or "0"
    if days not in ("30", "90") or show not in ("all", *KINDS):
        return None
    every = GREW[int(days)]
    found = [b for b in every if show in ("all", b["kind"]) and q.casefold() in f"{b['name']} {b['small']}".casefold()]
    part = cut_after(found, skip, SIZE)
    return part and {"title": "The buckets behind it", "words": _words(int(days)), "box": None, "days": int(days), "q": q, "show": show, "search": "Search by bucket, owner or region",
            "periods_label": "In the last", "periods": [{"key": n, "label": f"{n} days", "open": f"/v1/pages/buckets?days={n}"} for n in (30, 90)],
            "filters": [{"key": "all", "label": "All", "count": len(every)}, *({"key": k, "label": label, "count": sum(b["kind"] == k for b in every)} for k, label in KINDS.items())],
            "legend": [{"kind": k, "label": label} for k, label in LEGEND.items()], "heads": {"name": "Bucket", "amount": "Costs more by", "why": "What is behind it"},
            **part, "rows": [{k: v for k, v in b.items() if k != "main"} for b in part["rows"]], "empty": None if found else {"title": "Nothing matches this search.", "text": ""},
            "hide": "Hide the buckets", "line": ""}


# ---------------------------------------------------------------- Savings: a warehouse that could cost less

def _warehouse(name: str, saving: str, why: str, amount: str, words: str | None, label: str, open: str) -> dict[str, Any]:
    return {"id": f"redshift:us-east-1/{name}#{saving}", "name": name, "kind": "Warehouse", "from": "redshift", "from_name": "Amazon Redshift", "why": why, "amount": amount,
            "amount_words": words, "project": None, "owner": None, "saving": saving, "go": {"label": label, "tool": "redshift", "open": open},
            "more": {"label": "See its busy and empty hours", "tool": "redshift", "open": "/v1/pages/queries"}}


# The two warehouses of the sample's Redshift whose week can be seen there (sample_redshift_week.py).
WAREHOUSES = [_warehouse("reporting", "pause", "No one uses it in 102 of the 168 hours of a week. Let it pause by itself.", "38.20", "$38.20 to $56.40", "Pick pause times", "/v1/week"),
              _warehouse("try-out", "nights", "Something small wakes it every hour at night. Find it and move it to the day.", "6.30", None, "See those hours", "/v1/week/hours?show=night")]
FIX = {"pause": "Pick its pause times in Redshift. You see the plan there, and nothing changes before your yes.", "nights": "Find what wakes it at night, and move it to the day."}
TWO_AMOUNTS = ("Why there are two amounts", ["The first amount is with the loads at night as they are, the second when they are moved. The sums on this page count the first. Both are estimates."])
