"""The tick "Also let it make a warehouse" (docs/console-plugins.md, "The tool's page and its setup in seven steps").

A choice beside the level, for a tool whose setup page says `makes: true` (Amazon Redshift), and off until somebody
ticks it. It is handed to the tool's setup file as `make`; the tool alone decides which permissions that adds, and says them back in the
value from AWS. An older Redshift passes `make` over without a word: its file is not handed out for a choice it does not hold.
"""

from __future__ import annotations

IN_FILE = ":make"   # in the value from AWS, in a file that has the choice
TOO_OLD = "This version of {name} can’t be allowed to make a warehouse yet. Update it, or go back and take that tick away."


def held(text: str) -> bool:
    """Whether the setup file has the choice in it."""
    return IN_FILE in text
