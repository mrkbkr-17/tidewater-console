"""Ledger, the tool that shows what AWS costs, for the console's own sentences about it: its id, and its name, which stands in catalog.json
alone (the web app takes it from there too, when it is built: web/vite.config.ts). Comments and file names here still call it Costs, as
its contract does (costs-1). Nothing here can send anything."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Callable

LEDGER = "ledger"
LEDGER_NAME: str = next(t["name"] for t in json.loads(Path(__file__).with_name("catalog.json").read_text(encoding="utf-8"))["tools"] if t["id"] == LEDGER)
# What an early try of the same tool was called. Its data on this computer is left alone and never read: that it is there is all that is looked at.
OLD_ID, OLD_STACK, OLD_DATA = "costs", "tidewater-costs", Path("/var/lib/tidewater/costs")


def old_stack(tool: str, plugged: Callable[[str], Any]) -> dict[str, str]:
    """{"old_stack": its name} for Ledger, on a computer where the early try was installed and is no longer: the page that says Ledger is
    connected then says, once, to delete that stack. Whether AWS still has it, nobody here can know."""
    try:
        return {"old_stack": OLD_STACK} if tool == LEDGER and plugged(OLD_ID) is None and OLD_DATA.is_dir() else {}
    except OSError:
        return {}
