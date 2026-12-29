"""A moment as every answer and every kept file of the console writes it."""

from __future__ import annotations

import time


def utc(seconds: float) -> str:
    """"2026-12-28T15:00:00Z", from seconds since 1970."""
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(seconds))
