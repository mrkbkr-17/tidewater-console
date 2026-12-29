"""One name for a tool. The list of tools, the installer and the setup's choices say "s3"; Amazon S3's package plugs in as "buckets".

    listed     the name in the list of tools, for what is chosen, shown and confirmed
    plugged    the id under which that tool is plugged in here, for asking the tool itself
"""

from __future__ import annotations

from typing import Any

PACKAGE = {"s3": "buckets"}   # in the list -> as its package plugs in, where the two differ
LIST = {v: k for k, v in PACKAGE.items()}


def listed(tool: str) -> str:
    """The tool's name in the list of tools, for the id it plugs in with; any other name stays as it is."""
    return LIST.get(tool, tool)


def plugged(registry: Any, tool: str) -> str:
    """The same name when it is not plugged in."""
    return next((t for t in (tool, PACKAGE.get(tool)) if t and registry.get(t) is not None), tool)
