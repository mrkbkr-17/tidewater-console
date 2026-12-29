"""Download as CSV on a list (contract section 4, "A list as a file"): which lists have a file, and one part of it.

A list page says it itself, with `file`. Some tools hand out the file already and their page does not say so yet: KNOWN names those
lists. One gets its button only when the tool's own openapi.json has the address, so an older tool's list opens as it always did.
A tool that sends `file` itself needs no line in KNOWN.
"""

from __future__ import annotations

import threading
import time
from typing import Any
from urllib.parse import parse_qs, urlsplit

from .client import Caller, PluginError
from .registry import Plugin

LOOK_SECONDS = 5.0     # the look at a tool's openapi.json may hold its page up this long, no longer
KEEP_SECONDS = 600.0   # and is good for this long; a tool that was updated is looked at again at once
AGAIN_SECONDS = 30.0   # a look the tool did not answer counts this long only: it may just have been busy

# (tool, its list page) -> what the page would say in "file". filters: the page's filter -> the file's word for it.
KNOWN: dict[tuple[str, str], dict[str, Any]] = {
    ("ec2", "tab/servers"): {"source": "/v1/pages/csv/servers", "name": "ec2-servers", "filters": {
        **{k: k for k in ("state", "tags", "region", "owner", "idle", "open")},
        "show": {"key": "show", "values": {"Servers": "servers", "Groups that grow and shrink (Auto Scaling groups)": "groups", "Other accounts": "accounts"}}}},
    ("ec2", "hidden"): {"source": "/v1/pages/csv/hidden", "name": "ec2-hidden-costs", "filters": {}},
    ("redshift", "all-warehouses"): {"source": "/v1/pages/csv/warehouses", "name": "redshift-warehouses",
                                     "filters": {k: k for k in ("kind", "region", "owner", "tags")}},
    ("redshift", "backups"): {"source": "/v1/pages/csv/backups", "name": "redshift-backups", "filters": {k: k for k in ("kind", "by", "age", "status")}},
    ("cloudtrail", "activity"): {"source": "/v1/pages/csv/changes", "name": "cloudtrail-changes", "filters": {}, "slow": {
        "over": 10_000, "line": "Above 10,000 changes AWS is read again for each part, so this can take several minutes."}},
    # The same list since CloudTrail's four tabs, cut into pages by the tool: its file takes the tab's own questions.
    ("cloudtrail", "changes"): {"source": "/v1/pages/csv/changes", "name": "cloudtrail-changes", "filters": {k: k for k in ("person", "kind", "day", "show")}, "slow": {
        "over": 10_000, "line": "Above 10,000 changes AWS is read again for each part, so this can take several minutes."}},
    ("cloudtrail", "risky"): {"source": "/v1/pages/csv/risky", "name": "cloudtrail-risky-changes", "filters": {"show": "show"}},
}

# (tool, its list page) -> the words under the button by what is picked, for a `file` that sends none: a pick named here says which rows the list is about
# (days, or a side of it), so it is not "only what you filtered".
CAPTIONS: dict[tuple[str, str], dict[str, dict[str, str]]] = {
    ("cloudtrail", "changes"): {"day": {"24": "All {rows} of the last 24 hours", "168": "All {rows} of the last 7 days"}},
    ("cloudtrail", "risky"): {"show": {"look": "The {rows} still to look at", "expected": "The {rows} marked as expected"}},
    ("glue", "work/runs"): {"days": {"1": "All {rows} of today", "7": "All {rows} of the last 7 days", "30": "All {rows} of the last 30 days"}},
}

# (tool, its page) -> a list of the tool that gets a card of its own under that page, once the tool hands out its file (contract section 4, "A list on a
# card of its own"). instead_of: the rows of the page the card has now.
OWN_LISTS: dict[tuple[str, str], dict[str, Any]] = {
    ("ec2", "tab/costs"): {"source": "/v1/pages/hidden", "file": "/v1/pages/csv/hidden", "instead_of": {"filter": "show", "value": "Hidden costs"}},
}
# What such a list lacks when it was made to be read among others: what one row is called.
NOUNS: dict[tuple[str, str], dict[str, str]] = {("ec2", "hidden"): {"one": "hidden cost", "many": "hidden costs"}}


class ListFiles:
    """Puts the button Download as CSV on the lists in KNOWN, and remembers for a while which addresses each tool has."""

    def __init__(self, caller: Caller) -> None:
        self._caller = caller
        self._lock = threading.Lock()
        self._seen: dict[tuple[str, str], tuple[float, frozenset[str]]] = {}  # (tool, version) -> until when it counts, its addresses

    def mark(self, p: Plugin, key: str, person: dict[str, Any], doc: dict[str, Any]) -> dict[str, Any]:
        """The list page with its `file`, when the tool hands one out and the page does not say so itself; the words for its picks; and
        the list that gets a card of its own under it."""
        at = (p.id, key.strip("/"))
        if doc.get("kind") != "list":
            return doc
        about, own = KNOWN.get(at), OWN_LISTS.get(at)
        if about is not None and "file" not in doc and about["source"] in self.addresses(p, person):
            doc = {**doc, "file": about, **({"noun": NOUNS[at]} if at in NOUNS and "noun" not in doc else {})}
        if at in CAPTIONS and isinstance(doc.get("file"), dict) and "captions" not in doc["file"]:
            doc = {**doc, "file": {**doc["file"], "captions": CAPTIONS[at]}}
        if own is not None and "own_lists" not in doc and own["file"] in self.addresses(p, person):
            doc = {**doc, "own_lists": [{k: own[k] for k in ("source", "instead_of")}]}
        return doc

    def addresses(self, p: Plugin, person: dict[str, Any]) -> frozenset[str]:
        """The addresses in the tool's own openapi.json; none when it has no such file or does not answer. Kept for KEEP_SECONDS, or for
        AGAIN_SECONDS when the tool failed to answer."""
        at = (p.id, str((p.manifest or {}).get("version")))
        with self._lock:
            kept = self._seen.get(at)
        if kept and time.monotonic() < kept[0]:
            return kept[1]
        good_for = KEEP_SECONDS
        try:
            doc = self._caller.call(p.registration, "GET", "/v1/openapi.json", person, timeout=LOOK_SECONDS)
            paths = doc.get("paths") if isinstance(doc, dict) else None
            found = frozenset(k for k in paths if isinstance(k, str)) if isinstance(paths, dict) else frozenset()
        except PluginError as e:
            found = frozenset()   # no button, and the page itself is untouched
            if e.status != 404:
                good_for = AGAIN_SECONDS
        with self._lock:
            self._seen = {k: v for k, v in self._seen.items() if k[0] != p.id} | {at: (time.monotonic() + good_for, found)}
        return found


def _count(v: Any) -> int | None:
    return v if isinstance(v, int) and not isinstance(v, bool) and v >= 0 else None


def part(doc: Any) -> dict[str, Any] | None:
    """One part of a file as the web app takes it, whichever way the tool writes it (`after`, or `next` as an address; plain, or under
    `data` as in the Catalog's own contract); None when it is none."""
    if isinstance(doc, dict) and "text" not in doc and isinstance(doc.get("data"), dict):
        doc = {"read_at": doc.get("read_at") or doc.get("now"), **doc["data"]}
    if not isinstance(doc, dict) or not (doc.get("kind") == "csv" or doc.get("type") == "text/csv"):
        return None
    text, rows, after = doc.get("text"), _count(doc.get("rows")), doc.get("after")
    if after is None and isinstance(doc.get("next"), str):
        after = (parse_qs(urlsplit(doc["next"]).query).get("after") or [""])[-1]
        if not after:
            return None   # there is more, and no way to ask for it: never a file that ends early and does not say so
    if not isinstance(text, str) or rows is None or not (after is None or isinstance(after, str) and after):
        return None
    said = {k: doc[k].strip() for k in ("read_at", "unread", "since") if isinstance(doc.get(k), str) and doc[k].strip()}
    return {"text": text, "rows": rows, "after": after, "total": _count(doc.get("total")), **said}
