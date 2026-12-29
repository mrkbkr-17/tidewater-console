"""Sample mode's Costs, two parts more: the early warning of the monthly budget with its card, and the page "by-itself" with the new yes to a
raised limit. Made up: worked out from the sample's own numbers (sample_costs.json) with the real tool's words (contract costs-1), so that what
somebody saves here shows at once."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from .amounts import usd
from .ledger import LEDGER_NAME

WARNS = ("likely", "spent")
TITLES = {"passed": "You are over your budget", "likely": "This month will likely go over your budget", "spent": "80% of your budget is spent"}
ONE_READING, ENOUGH = Decimal("0.05"), Decimal("0.07")
SEEN = "Hidden until next month. The first box still shows it."
LIMIT_CHANGED = "The monthly limit was changed after this card was opened. Open it again to see the amount."


def dec(day: str | None) -> str:
    """A day of the made-up month as "Dec 22"; "" for none."""
    return f"Dec {int(day[8:])}" if day else ""


class Budget:
    """December against the budget in the settings."""

    def __init__(self, overview: dict[str, Any], values: dict[str, Any]) -> None:
        self.limit = Decimal(values["budget"] or 0)
        self.warn = values["early_warning"]
        self.spent, self.likely = Decimal(overview["so_far"]["amount"]), Decimal(overview["likely"]["amount"])
        self.line = self._line(overview)
        self.state = "none" if not self.limit else "passed" if self.spent > self.limit else "likely" if self.likely > self.limit else "ok"
        key = {"passed": "spent", "likely": "guess"}.get(self.state)
        self.passes = next((p["day"] for p in self.line if key and p[key] and Decimal(p[key]) > self.limit), None)

    def _line(self, overview: dict[str, Any]) -> list[dict[str, Any]]:
        by_day = {d["day"]: d["amount"] for d in overview["days"]}
        first, last = int(overview["likely"]["guess_from"][8:]), int(overview["likely"]["guess_to"][8:])
        out, added = [], Decimal(0)
        for n in range(1, last + 1):
            day = f"2026-12-{n:02d}"
            amount = by_day.get(day)
            added += Decimal(amount or 0)
            guess = self.spent + (self.likely - self.spent) * (n - first + 1) / (last - first + 1) if n >= first else None
            out.append({"day": day, "spent": f"{added:.2f}" if amount else None, "guess": None if guess is None else f"{guess:.2f}"})
        return out

    def _plain(self, value: Decimal) -> str:
        """Whole dollars; with cents when the budget has some or the difference is small."""
        near = self.spent if self.state == "passed" else self.likely
        return usd(value, bool(self.limit % 1) or abs(near - self.limit) < 20)

    def kinds(self) -> list[str]:
        """The warnings that are true now, the most pressing first."""
        if self.state == "passed":
            return ["passed"]
        out = ["likely"] if self.state == "likely" and "likely" in self.warn else []
        return out + (["spent"] if self.limit and "spent" in self.warn and self.spent * 100 >= self.limit * 80 else [])

    def box(self, seen: set[str]) -> dict[str, Any] | None:
        """The most pressing early warning that nobody has pressed away, or None. seen: the kinds pressed away."""
        kind = next((k for k in self.kinds() if k not in seen), None)
        if kind is None:
            return None
        budget, likely = self._plain(self.limit), self._plain(self.likely)
        words = {
            "passed": f"You passed {budget} on {dec(self.passes)}. Now it is {usd(self.spent)}, and AWS's guess for the month is {likely}. Nothing was stopped.",
            "likely": f"AWS's guess is {likely}, {self._plain(self.likely - self.limit)} more than your {budget}. At this pace you pass it around {dec(self.passes)}.",
            "spent": f"You have spent {usd(self.spent)} of {budget}. AWS's guess for the month is {likely}.",
        }[kind]
        return {"id": f"budget-2026-12-{kind}-sample", "kind": kind, "title": TITLES[kind], "words": words}

    def early(self, seen: set[str]) -> dict[str, Any]:
        """What the overview and Home show of the budget."""
        budget, guess = self._plain(self.limit), f"AWS's guess is {self._plain(self.likely)} of your {self._plain(self.limit)}."
        value, line, tone = {
            "none": ("None", f"Set one in {LEDGER_NAME} to get an early warning.", "idle"),
            "passed": (f"Over by {self._plain(self.spent - self.limit)}", f"Of your {budget}. Nothing was stopped.", "attention"),
            "likely": (f"Likely over by {self._plain(self.likely - self.limit)}", guess, "attention"),
            "ok": ("Likely to stay under", guess, "ok"),
        }[self.state]
        return {"state": self.state, "passes": self.passes, "box": self.box(seen), "stopped": "",
                "home": {"label": "Budget", "value": value, "line": line, "tone": tone},
                "month_over": {"expected": self._plain(self.likely), "budget": budget, "by": "aws"} if self.state in ("passed", "likely") else None}

    def card(self) -> dict[str, Any]:
        """The budget's card: how the month adds up, day by day."""
        over = f"The month will likely end {usd(self.likely - self.limit)} over."
        title, words = {
            "none": ("No budget yet.", f"AWS's guess for December is {usd(self.likely)}. A round number a little above it is a good start."),
            "passed": (f"Passed on {dec(self.passes)}.", over),
            "likely": (f"Likely passed around {dec(self.passes)}.", over),
            "ok": ("Likely to stay under.", f"AWS's guess leaves {usd(self.limit - self.likely)} to spare."),
        }[self.state]
        rows = [("So far, Dec 1 to 22", f"{self.spent:.2f}", ""), ("Dec 23", None, "AWS has not counted this day yet, so it is in neither number."),
                ("AWS's guess for Dec 24 to 31", f"{self.likely - self.spent:.2f}", ""), ("Likely for December", f"{self.likely:.2f}", "")]
        return {"state": self.state, "budget": f"{self.limit:.2f}" if self.limit else None, "warn": list(self.warn), "title": title, "words": words,
                "spent": f"{self.spent:.2f}", "likely": f"{self.likely:.2f}", "by": "aws", "passes": self.passes, "stopped": "", "line": self.line,
                "adds_up": [{"label": label, "amount": amount, "words": more} for label, amount, more in rows]}


class Itself:
    """Reading by itself. most: the dollars a month the last yes named."""

    def __init__(self, head: dict[str, Any], values: dict[str, Any], most: Decimal) -> None:
        self.head, self.read, self.limit, self.most = head, values["read"], Decimal(values["limit"]), most
        self.paid, self.stop = Decimal(head["paid"]["cost"]), min(self.limit, most)
        self.raised = self.read != "hand" and self.limit > most
        self.too_low = self.limit < ENOUGH
        self.full = not self.too_low and self.paid + ONE_READING > (self.limit if self.read == "hand" else self.stop)

    def _raised_words(self) -> str:
        return f"The limit is now {usd(self.limit)} a month. Reading by itself still stops at {usd(self.most)} until an admin says yes to the new amount."

    def on_head(self) -> dict[str, Any]:
        """The parts of every answer that go by the settings."""
        daily = dict(self.head["daily"])
        if self.read == "hand":
            daily.update(next=None, words="Costs are read only when someone asks.")
        elif self.full or self.too_low:
            daily.update(next="2027-01-01T06:00:00+00:00", words="Next reading: Jan 1 06:00 UTC.")
        if self.raised:
            words = self._raised_words()
            daily.update(words=f"{daily['words']} {words}", new_yes={"read": self.read, "from": f"{self.most:.2f}", "to": f"{self.limit:.2f}", "words": words})
        out = {**self.head, "paid": {**self.head["paid"], "limit": f"{self.limit:.2f}"}, "daily": {**daily, "most": f"{self.most:.2f}"}}
        if self.full or self.too_low:
            out.update(state="limit", words="The monthly limit for paid cost questions is reached. The last figures stay until next month, or until the limit is raised.")
        return out

    def page(self) -> dict[str, Any]:
        """The page about reading by itself: how it stands, what was paid, and the choices."""
        daily = self.on_head()["daily"]
        line = daily["words"].removesuffix(f" {self._raised_words()}") if self.raised else daily["words"]
        return {"line": line, "box": self._box(), "meter": self._meter(), "card": self._card()}

    def _box(self) -> dict[str, Any] | None:
        def box(kind: str, tone: str, title: str, text: str, label: str, opens: str) -> dict[str, Any]:
            return {"kind": kind, "tone": tone, "title": title, "text": text, "button": {"label": label, "opens": opens}}
        if self.too_low:
            return box("too_low", "warning", "The monthly limit is too low for a reading",
                       f"A reading costs up to 7 cents, and the limit is {usd(self.limit)} a month.", "Raise the limit", "settings")
        if self.raised:
            return box("new_yes", "info", "The higher limit needs your yes", f"You raised the limit to {usd(self.limit)} a month. "
                       f"Reading by itself still stops at {usd(self.most)}, the amount you said yes to.", "See the new amount", "daily")
        if self.full:
            return box("stopped", "warning", f"Reading stopped at {usd(self.stop)} for this month",
                       f"AWS was asked {self.head['paid']['questions']} paid questions. The last numbers stay, and it starts again on Jan 1.", "Raise the limit", "settings")
        return None

    def _meter(self) -> dict[str, Any]:
        price = {"day": "5 cents each morning.", "week": "5 cents each week.", "hand": "5 cents each time."}[self.read]
        stop = self.limit if self.read == "hand" else self.stop
        text = ("This is too low for a reading, so nothing is asked." if self.too_low else "The stop is reached. Nothing more is asked before Jan 1." if self.full
                else f"{price} At {usd(stop)} it stops{', until the new yes' if self.raised else ' until next month'}.")
        return {"title": "Paid to AWS for reading, this month", "paid": f"{self.paid:.2f}", "limit": f"{self.limit:.2f}", "stops_at": f"{stop:.2f}",
                "share": min(100, round(self.paid * 100 / self.limit)) if self.limit else 100, "full": self.full or self.too_low, "text": text}

    def line_for(self, read: str) -> str:
        """What a yes to this means."""
        often, about = ("every morning", "$1.55") if read == "day" else ("once a week", "$0.25")
        return (f"Tidewater will read the costs {often} at 06:00 by its computer's clock. That is about {about} a month and at most {usd(self.limit)}, "
                "with what is read by hand counted in. There it stops until the next month.")

    def _card(self) -> dict[str, Any]:
        def choice(key: str, label: str, text: str, button: str) -> dict[str, Any]:
            return {"key": key, "label": label, "text": text, "suggested": key == "day", "chosen": key == self.read, "says_title": "What you say yes to",
                    "says": self.line_for(key), "button": f"Yes, at most {usd(self.limit)}" if self.raised else button,
                    "plan": {"action": "daily", "read": key, "most": f"{self.limit:.2f}"}}
        new = {"words": "You raised the limit. The yes until now was for less, so the new amount needs its own.", "figures": [
            {"amount": f"{self.most:.2f}", "label": "at most until now"}, {"amount": f"{self.limit:.2f}", "label": "at most from now on"},
            {"amount": f"{self.paid:.2f}", "label": "paid so far in December"}]}
        return {"title": "Read the costs by itself?", "new_amount": new if self.raised else None, "choices": [
            choice("day", "Every morning", "About $1.55 a month. AWS has new numbers about once a day.", "Yes, every morning"),
            choice("week", "Once a week", "About 25 cents a month.", "Yes, once a week"),
            {"key": "hand", "label": "Only when I press Read again", "text": "About 5 cents each time.", "suggested": False, "chosen": self.read == "hand",
             "says_title": "What happens", "says": "Nothing is read by itself. Each time you press Read again, you see the price first.", "button": "Only when I press",
             "plan": {"action": "settings", "values": {"read": "hand"}}}],
            "note": f"Not now changes nothing: it goes on as before and stops at {usd(self.most)}." if self.raised else "You can change this in Settings at any time.",
            "cancel": "Not now"}


def good_warns(value: Any) -> bool:
    """Whether these are early warnings that can be set: known ones, each once."""
    return isinstance(value, list) and all(isinstance(v, str) and v in WARNS for v in value) and len(set(value)) == len(value)
