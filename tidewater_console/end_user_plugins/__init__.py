"""The plug-ins of End user services: one module for each tool, with what an admin can switch there.

A plug-in here is not a tool's plug-in to the console (plugins/). It belongs to End user services: it says which tool of the console
it asks, what people see of it, and its switches. The admin page draws whatever is in PLUGINS, so a new one is a module and a name in
that list, and no page changes. The settings are kept in own_page.Shown; the tools know nothing of them.

On never gives anybody more than AWS allows: a plug-in and its switches only take away.
"""

from __future__ import annotations

from . import buckets, servers, warehouses
from .shape import OWNERS, EndUserPlugin, Switch

PLUGINS: tuple[EndUserPlugin, ...] = (buckets.PLUGIN, servers.PLUGIN, warehouses.PLUGIN)  # in the order the pages show them
KINDS = tuple(p.id for p in PLUGINS)

__all__ = ["KINDS", "OWNERS", "PLUGINS", "EndUserPlugin", "Switch"]
