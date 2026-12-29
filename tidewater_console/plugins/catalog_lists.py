"""Brings each tool's list of what it looks after to the Catalog tool.

    GET  /v1/catalog, then /v1/catalog?after=NEXT until next is null: asked of every plugged-in tool but Catalog; 404 says
         the tool has no such list, 409 that it read again in between, so its list starts over
    POST /v1/catalog to Catalog, one part a call: {"plugged": [every id that has a list], "tool", "name", "round", "last", "part"}

A list goes on part by part, as it comes: Catalog replaces a tool's old list only when the part with last true is in, so
one that stops halfway changes nothing there. round is another word each time a tool's list starts from the beginning. When
a round brings no part at all, Catalog gets {"plugged": [...]} alone, so it still learns that a tool was unplugged.

When and how is as in unused.py: the console's own timer and a tool turned on or off, never a page and never a browser. A list holds the names of
tables and of people: the log says which tool and what went wrong, never a word or a number out of a list, nor a tool's
own sentence about one.
"""

from __future__ import annotations

import logging
import secrets
from typing import Any

from .client import PluginError
from .registry import ID, MAX_PLUGINS, Plugin
from .unused import CALL_SECONDS, Bringer, _bytes

log = logging.getLogger("tidewater_console.plugins")

CATALOG = "catalog"       # the id the Catalog tool is plugged in under
MAX_PART = 1_000_000      # bytes of one part
MAX_PARTS = 1_000         # of one tool's list: a tool that never says it is done is stopped here
MAX_NEXT = 1_000          # characters of the word for the next part
STARTS_OVER = 2           # times a round, for one tool
TOOL_SECONDS = 600.0      # for one tool's whole list, so a slow one does not hold up the others for hours


class _Stop(Exception):
    """This tool's list ends here for this round: the words for the log, and whether soon again may help."""

    def __init__(self, words: str, again: bool) -> None:
        super().__init__(words)
        self.words, self.again = words, again


class _Changed(Exception):
    """The tool read again in between: its list starts over."""


class _CatalogAway(Exception):
    """Catalog itself does not take lists now: no other tool's would arrive either."""

    def __init__(self, status: int) -> None:
        super().__init__(status)
        self.status = status


class CatalogBringer(Bringer):
    """Bringer's timer and rounds (unused.py), for the Catalog tool: a list of any length, brought part by part."""

    what, thread = "the tools' lists to Catalog", "catalog-lists"
    to = CATALOG

    def _get(self, p: Plugin) -> Any:
        return self._part(p, None)

    def _part(self, p: Plugin, after: str | int | None) -> Any:
        return self.caller.catalog(p.registration or {}, self.person, after, timeout=CALL_SECONDS)

    def round(self) -> bool:
        """Every list, asked for and brought. False when something did not answer, so it is worth trying again soon."""
        tools = self.registry.plugins()
        catalog = next((p for p in tools if p.id == CATALOG), None)
        if catalog is None or catalog.state == "refused":
            return True
        if catalog.state != "ok":
            return False
        others = [p for p in tools if p.id != CATALOG and ID.fullmatch(p.id)][:MAX_PLUGINS]
        # The first part of each, all at once: who has a list must be known before anything is sent.
        firsts = self._ask([p for p in others if p.state == "ok"])
        none = {p.id for p, _, e in firsts if e is not None and e.status == 404}
        plugged = [p.id for p in others if p.id not in none]
        good = not any(p.state in ("down", "starting") for p in others)
        self._sent = False
        try:
            for p, doc, e in firsts:
                if p.id in none:
                    self._say(p.id, "")
                    continue
                try:
                    self._bring_one(catalog, plugged, p, doc, e)
                    self._say(p.id, "")
                except _Stop as stop:
                    self._say(p.id, stop.words)
                    good = good and not stop.again
            if not self._sent:
                self._give(catalog, {"plugged": plugged})
        except _CatalogAway as away:
            self._say(CATALOG, "this Catalog tool does not take lists yet: a newer one does" if away.status == 404
                      else f"Catalog did not take the tools' lists (HTTP {away.status})")
            return away.status == 404  # an older Catalog: soon again would not help
        self._say(CATALOG, "")
        return good

    def _bring_one(self, catalog: Plugin, plugged: list[str], p: Plugin, doc: Any, error: PluginError | None) -> None:
        """One tool's whole list. doc or error: what it said when asked for the first part."""
        until = self.clock() + TOOL_SECONDS
        for start in range(STARTS_OVER + 1):
            try:
                if start:
                    doc, error = self._next_part(p, None)
                self._walk(catalog, plugged, p, doc, error, until)
                return
            except _Changed:
                continue
        raise _Stop(f"{p.id}'s list for Catalog changed each time while it was read; Catalog keeps its last one", again=True)

    def _next_part(self, p: Plugin, after: str | int | None) -> tuple[Any, PluginError | None]:
        try:
            return self._part(p, after), None
        except PluginError as e:
            return None, e
        except Exception:  # noqa: BLE001 - one tool never stops the others
            return None, PluginError(502, "it failed")

    def _walk(self, catalog: Plugin, plugged: list[str], p: Plugin, doc: Any, error: PluginError | None, until: float) -> None:
        name, read_at, seen = secrets.token_hex(8), None, set()
        for n in range(MAX_PARTS):
            if error is not None:
                if error.status == 409:
                    raise _Changed
                raise _Stop(f"{p.id} did not give its list for Catalog (HTTP {error.status})", again=True)
            after = doc.get("next") if isinstance(doc, dict) else False
            if not (after is None or type(after) is int or (isinstance(after, str) and 0 < len(after) <= MAX_NEXT)) or after in seen:
                raise _Stop(f"{p.id}'s list for Catalog is not in the agreed form; Catalog keeps its last one", again=False)
            if n and doc.get("read_at") != read_at:  # it read again and did not say so: two lists, never mixed
                raise _Changed
            read_at = doc.get("read_at")
            try:
                fits = _bytes(doc) <= MAX_PART
            except ValueError:  # half a letter, which cannot be sent
                fits = False
            if not fits:
                raise _Stop(f"a part of {p.id}'s list cannot be sent to Catalog: it is too large or holds letters that cannot be "
                            "sent; Catalog keeps its last one", again=False)
            self._give(catalog, {"plugged": plugged, "tool": p.id, "name": p.name, "round": name, "last": after is None, "part": doc})
            if after is None:
                return
            seen.add(after)
            if self.clock() > until:
                raise _Stop(f"{p.id}'s list for Catalog took too long; Catalog keeps its last one", again=True)
            doc, error = self._next_part(p, after)
        raise _Stop(f"{p.id}'s list for Catalog has too many parts; Catalog keeps its last one", again=False)

    def _give(self, catalog: Plugin, body: dict[str, Any]) -> None:
        try:
            self.caller.catalog(catalog.registration or {}, self.person, body=body, timeout=CALL_SECONDS)
        except PluginError as e:
            if e.status == 404 or e.its_side or e.status >= 500 or "tool" not in body:
                raise _CatalogAway(e.status) from None
            # Its reason is not repeated: it may hold a word or a number out of the list.
            raise _Stop(f"Catalog did not take {body['tool']}'s list (HTTP {e.status})", again=False) from None
        self._sent = True
