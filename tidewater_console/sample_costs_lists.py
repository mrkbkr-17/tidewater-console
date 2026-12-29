"""Sample mode's two long lists of Costs: Project and owner (`pair`) and What changed (`changed`, `why`), made-up data.

Part of the made-up Costs tool (sample_costs.py), in the real one's contract (costs-1). The rows are sample_costs_lists.json, kept the
same as the web app's own tests by web/src/test/sample-costs-lists.test.ts; this searches, narrows and cuts them into pages, as the real
tool does. "Ask AWS for 1 cent" asks nobody: the made-up answer is in the file. Only sample mode calls any of this.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import sample_costs_tools as worked_out
from .amounts import usd
from .paging import cut_after

DATA = Path(__file__).with_name("sample_costs_lists.json")
SCREENS = ("pair", "changed", "why", worked_out.SCREEN)
SIZE = 25
PAID = 7  # cents this month, before anything is asked here
ON_THE_CARD = "AWS was asked this already. The answer is on the card."
NOT_THERE = "This change is not in the list any more."


def _cash(rows: list[dict[str, Any]], key: str) -> float:
    return round(sum(float(r[key]) for r in rows), 2)


class Lists:
    """The rows, and which changes "AWS was asked" about; in memory only."""

    def __init__(self) -> None:
        self.doc: dict[str, Any] = json.loads(DATA.read_text(encoding="utf-8"))
        self.asked: set[str] = set()

    def page(self, screen: str, query: dict[str, str], limit: str) -> dict[str, Any] | None:
        """One page of a list, or one card. None: there is no such page."""
        if screen == "why":
            return self.why(query.get("key", ""), limit)
        if screen == worked_out.SCREEN:
            return worked_out.buckets(query)
        q, show, skip = query.get("q", "").strip().lower(), query.get("show") or "all", query.get("skip") or "0"
        if show not in (("all", "noowner", "up") if screen == "pair" else ("all", "up", "down", "on")):
            return None
        base = self.doc[screen]
        found = [r for r in base["rows"] if self.fits(screen, r, q, show)]
        part = cut_after(found, skip, SIZE)
        if part is None:
            return None
        more = part["next"] is not None
        page = {**base, "q": q, "show": show, "title": "", "words": "", "old": None, "all": len(base["rows"]), **part}
        if screen == "pair":
            return {**page, "amount": f"{_cash(found, 'amount'):.2f}", "words": "" if found else "No project or owner fits this search."}
        smaller = base["smaller"] if not q and show == "all" else None
        change = _cash(found, "change") + (float(smaller["change"]) if smaller else 0)
        return {**page, "change": f"{change:.2f}", "buckets": worked_out.on_changed(), "smaller": None if more else smaller, "words": "" if found else "No change fits this."}

    @staticmethod
    def fits(screen: str, row: dict[str, Any], q: str, show: str) -> bool:
        """Whether a row belongs in the list for these search words and this choice under Show."""
        names = [row["name"], *(w["name"] for w in row["owners"])] if screen == "pair" else [f"{row['name']} {row['project'] or 'no project tag'}"]
        if not any(q in n.lower() for n in names):
            return False
        if show == "noowner":
            return any(w["none"] for w in row["owners"])
        if show == "on":
            return row["kind"] == "on"
        change = float(row["change"])
        return show == "all" or (change < 0 if show == "down" else change >= (1 if screen == "pair" else 0))

    def why(self, key: str, limit: str) -> dict[str, Any] | None:
        """The card behind one change: its paid question, whether the monthly limit still allows it, or the answer once it was asked."""
        one = self.doc["why"].get(key)
        if one is None:
            return None
        if key in self.asked or one["ask"] is None:
            return {**one, "ask": None, "answer": one["answer"] if key in self.asked else None}
        paid = PAID + len(self.asked)
        stopped = "" if paid + 1 <= round(float(limit) * 100) else (
            f"This would go over your limit of {usd(float(limit))} a month. Raise it in Settings, or wait until next month.")
        words = f"{one['ask']['words']} {stopped or f'This month you paid {usd(paid / 100)} of {usd(float(limit))}.'}"
        return {**one, "ask": {**one["ask"], "may": not stopped, "stopped": stopped, "words": words}, "answer": None}

    def plan(self, key: Any, limit: str) -> tuple[int, dict[str, Any]]:
        """The paid question, planned: its line is the sentence with the price that stands on the card."""
        card = self.why(key, limit) if isinstance(key, str) else None
        if card is None or card["ask"] is None:
            why = NOT_THERE if card is None else ON_THE_CARD if key in self.asked else "There is no question to ask about this change."
            return 422, {"message": why, "problems": {"key": why}}
        if not card["ask"]["may"]:
            return 422, {"message": card["ask"]["stopped"], "problems": {"ask": card["ask"]["stopped"]}}
        return 200, {"status": "ready", "line": card["ask"]["words"], "plan": {"action": "why", "key": key}}

    def answer(self, key: str) -> dict[str, Any]:
        """The yes to the paid question: remembers it as asked, so that the card shows the made-up answer from now on."""
        self.asked.add(key)
        return {"status": "done", "state": "ok", "message": self.doc["why"][key]["answer"]["words"], "questions": 1, "cost": "0.01"}
