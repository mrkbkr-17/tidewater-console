"""The month report in sample mode: made-up months of the sample's Costs (in that tool's own shape) and of Lamps' Energy tab (in the shape the
console asks of any tool, contract section 4, "A month report").

Costs: December so far, November, October, September with nothing to compare with, and no figures before it. Energy: November, October with a part
missing, September empty; August cannot be read the first time after a start, so that "Try again" can be seen.
"""

from __future__ import annotations

import csv
import io
from typing import Any

from .ledger import LEDGER_NAME

SOURCE = "/v1/pages/energy/month"
KEY = "energy/month"
NAMES = {"2026-12": "December", "2026-11": "November", "2026-10": "October", "2026-09": "September", "2026-08": "August"}
BEFORE = {"2026-12": "2026-11", "2026-11": "2026-10", "2026-10": "2026-09", "2026-09": "2026-08"}

# In cents: the month and the one before. November is written down; the others are scaled from it, so that every split adds up.
TOTAL: dict[str, tuple[int, int | None]] = {"2026-12": (47410, 41200), "2026-11": (56874, 54780), "2026-10": (54780, 53120), "2026-09": (53120, None)}
NOVEMBER: dict[str, list[tuple[str | None, int, int]]] = {
    "service": [("Amazon Elastic Compute Cloud - Compute", 30922, 28540), ("Amazon Relational Database Service", 4293, 3663),
                ("Amazon Simple Storage Service", 6723, 6332), ("AWS Key Management Service", 414, 347), ("Tax", 1325, 1294), ("AWS Cost Explorer", 152, 127),
                ("AmazonCloudWatch", 718, 739), ("Amazon Redshift", 12327, 13738)],
    "project": [("shop", 22681, 19285), ("crm", 4293, 3663), ("website", 2126, 1814), ("research", 7758, 9082), ("reports", 14633, 16072), (None, 5383, 4864)],
    "owner": [("Sam O.", 14274, 12155), ("Priya N.", 12700, 10792), ("Alex M.", 663, 578), ("Lena K.", 11596, 12363), ("Data team", 12507, 14247),
              (None, 5134, 4645)]}
BUDGET = 13000   # of the project reports


def _money(cents: int | None) -> str | None:
    return None if cents is None else f"{cents / 100:.2f}"


def _rows(month: str, by: str) -> list[tuple[str | None, int, int | None]]:
    now, old = TOTAL[month]
    was, was_old = TOTAL["2026-11"]
    rows = [[name, round(a * now / was), None if old is None else round(b * old / (was_old or 1))] for name, a, b in NOVEMBER[by]]
    rows[0][1] += now - sum(r[1] for r in rows)
    if old is not None:
        rows[0][2] += old - sum(r[2] for r in rows)
    return [(r[0], r[1], r[2]) for r in rows]


def costs(month: str | None, again: dict[str, Any]) -> dict[str, Any]:
    """The data of the Costs tool's "report" for one month."""
    month = month or "2026-11"
    if month not in TOTAL:
        words = f"{LEDGER_NAME} has no figures for {NAMES.get(month, month)}."
        ask = {k: again[k] for k in ("questions", "cost", "at_most", "at_most_cost") if k in again}
        return {"month": month, "kept": False, "words": words, "ask": {**ask, "may": True, "words": ""}}
    (now, old), name, prev = TOTAL[month], NAMES[month], NAMES[BEFORE[month]]
    so_far = month == "2026-12"
    words = ("December is not finished: AWS has counted up to Dec 22. There is no figure for Dec 23, so it and the same day of the other month are left out."
             if so_far else f"There is no change to show: {LEDGER_NAME} has no figures for {prev}." if old is None else "")
    by = {}
    for split in NOVEMBER:
        rows = [{"name": n, "none": n is None, "amount": _money(a), "compared": None if b is None else _money(a), "before": _money(b),
                 "change": None if b is None else _money(a - b)} for n, a, b in _rows(month, split)]
        by[split] = {"words": "", "change_words": "" if old is not None else f"{LEDGER_NAME} has no figures for {prev}.", "count": len(rows), "skip": 0, "next": None, "rows": rows}
    spent = next(a for n, a, _ in _rows(month, "project") if n == "reports")
    lines = [{"by": "project", "name": "reports", "state": "passed", "budget": _money(BUDGET), "spent": _money(spent), "over": _money(spent - BUDGET),
              "words": f"Project reports cost ${_money(spent)} in {name}, ${_money(spent - BUDGET)} over the budget of ${_money(BUDGET)}."}] if spent > BUDGET else []
    return {"month": month, "kept": True, "finished": not so_far, "currency": "USD", "start": f"{month}-01", "sentence": "", "words": words,
            "amount": _money(now), "compared": None if old is None else _money(now), "before": _money(old), "change": None if old is None else _money(now - old),
            "by": by, "budgets": {"lines": lines, "words": "", "note": "The budgets are the ones set now."}}


def costs_file(month: str | None) -> dict[str, Any] | None:
    """The data of "report-csv"; None for a month without figures."""
    month = month or "2026-11"
    if month not in TOTAL:
        return None
    out = io.StringIO()
    to = csv.writer(out, lineterminator="\n")
    to.writerow(("month", "finished", "split", "name", "currency", "amount", "before", "change"))
    now, old = TOTAL[month]
    done = "no" if month == "2026-12" else "yes"

    def line(split: str, name: str, a: int, b: int | None) -> None:
        to.writerow((month, done, split, name, "USD", _money(a), _money(b) or "", "" if b is None else _money(a - b)))
    line("total", "", now, old)
    for split in NOVEMBER:
        for n, a, b in _rows(month, split):
            line(split, n or "(no tag)", a, b)
    return {"name": f"costs-{month}.csv", "type": "text/csv", "text": out.getvalue()}


# ------------------------------------------------------------ Lamps, Energy

ROOMS = (("Hall", 980, 860), ("Kitchen", 640, 655), ("Study", 360, 300), ("Garden", 290, 290), ("Attic", 170, 95), ("Cellar", 140, 165))
LAMPS = 1240


def energy(state: Any, month: str | None) -> tuple[int, dict[str, Any]]:
    """GET /v1/pages/energy/month: (HTTP status, answer), in the console's one shape."""
    month = month or "2026-11"
    doc: dict[str, Any] = {"contract": "v1", "kind": "month", "month": month, "months": ["2026-11", "2026-10", "2026-09", "2026-08"], "finished": True, "currency": "USD"}
    if month == "2026-08" and not getattr(state, "energy_month_asked", False):
        state.energy_month_asked = True
        return 503, {"message": "The meter readings could not be read just now."}
    if month not in ("2026-11", "2026-10"):
        name = NAMES.get(month, month)
        return 200, {**doc, "none": {"title": f"No lamp was on in {name}", "line": "The house was empty, so there is nothing to add up."}}
    part = month == "2026-10"
    rooms = [{"name": n, "amount": (b if part else a) / 100, "before": None if part else b / 100, "change": None if part else (a - b) / 100}
             for n, a, b in ROOMS if not (part and n == "Cellar")]
    if part:
        rooms.append({"name": "Cellar", "amount": None, "before": None, "change": None})
    cents = sum(b for n, _, b in ROOMS if n != "Cellar") if part else sum(a for _, a, _ in ROOMS)
    lamps = [{"name": f"{ROOMS[n % 6][0]} lamp {n + 1}", "amount": (cents + LAMPS - 1 - n) // LAMPS / 100, "before": None if part else 0.02,
              "change": None if part else (cents + LAMPS - 1 - n) // LAMPS / 100 - 0.02} for n in range(LAMPS)]
    count = 31 if part else 30
    weights = [6 + (d * 5) % 7 + (4 if d % 7 in (0, 1) else 0) for d in range(count)]   # brighter at weekends
    spent = [cents * w // sum(weights) for w in weights]
    spent[-1] += cents - sum(spent)
    days = [{"name": f"{month}-{d:02}", "amount": c / 100} for d, c in enumerate(spent, 1)]
    return 200, {
        **doc, "amount": cents / 100, "at_least": part, "before": None if part else sum(b for _, _, b in ROOMS) / 100,
        "change": None if part else (cents - sum(b for _, _, b in ROOMS)) / 100,
        "missing": ["The cellar's meter could not be read, so its lamps are not in the total."] if part else [],
        "facts": [] if part else ["The evening timer saved $4.10: 5 lamps were off for 212 hours."],
        "splits": [{"key": "room", "label": "By room", "head": "Room", "rows": rooms}, {"key": "lamp", "label": "By lamp", "head": "Lamp", "rows": lamps},
                   {"key": "day", "label": "By day", "head": "Day", "chart": "days", "rows": days}],
        "not_known": ["Lamps on a battery: they have no meter."], "foot": "Made up. No meter is read."}
