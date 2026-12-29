"""What a plug-in of End user services says about itself."""

from __future__ import annotations

from dataclasses import dataclass

OWNERS = "owners"  # the switch every plug-in with owners has under this key: off, the names are left out of the lists


@dataclass(frozen=True)
class Switch:
    """One thing an admin can switch off. closes: the tool's addresses (method, path) that are refused while it is off."""

    key: str
    name: str
    line: str
    closes: frozenset[tuple[str, str]] = frozenset()


@dataclass(frozen=True)
class EndUserPlugin:
    """id: the kind of row a tool lists for it (contract section 5), which is also what settings and pins are kept under.
    tool: the tool it asks, as the list of tools names it. from_start: on without anybody turning it on. Only the three from before
    there were plug-ins are; a later one waits until an admin adds it."""

    id: str
    name: str
    line: str
    tool: str
    tool_name: str
    switches: tuple[Switch, ...]
    from_start: bool = False


def owners(name: str) -> Switch:
    """The switch for the owners' names, worded for this kind of thing. It closes no address: the names are taken out of the answers
    (own_page.Shown)."""
    return Switch(OWNERS, name, "People see whom to ask about it.")
