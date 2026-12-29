"""Amounts and counts in the words people read. One place, so that every page and every made-up tool writes them the same way."""

from __future__ import annotations

from decimal import Decimal


def usd(value: float | Decimal, cents: bool = True) -> str:
    """An amount in dollars: "$1,234.50", or "$1,235" without cents. A minus goes before the dollar sign."""
    return f"{'-' if value < 0 else ''}${abs(value):,.{2 if cents else 0}f}"


def many(n: int, word: str) -> str:
    """A count with its word, with an s for any number but one: "1 lamp", "1,200 lamps"."""
    return f"{n:,} {word}{'' if n == 1 else 's'}"
