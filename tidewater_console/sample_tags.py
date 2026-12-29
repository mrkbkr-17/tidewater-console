"""The sample tool's tags (contract section 4, "Tags from the one list"): what its made-up fans have, and the form that changes one's tags.
Nothing is tagged. A real tool takes the counting and the checks from the toolkit (tags_used, check_tags)."""

from __future__ import annotations

from collections import Counter
from typing import Any

from .tag_rules import BUILT_IN

ACTION = "tags-change"
READ_AT = "2026-12-26T06:00:00Z"


def _things() -> dict[str, dict[str, str]]:
    """18 fans, tagged unevenly on purpose: some lack cost-center, some have another spelling or a value that left the list."""
    out: dict[str, dict[str, str]] = {}
    for i, code in enumerate("k7f3 m2x9 p4b8 r6t1 w3c5 z8n2 h5j7 q9d4 v1g6 s7y3 t2k8 b6m4 c9r5 f3w1 n8p7 x4h2 g1q6 j5v9".split()):
        t = {"Owner": ("ana", "house-team", "sam")[i % 3], "Project": ("crm", "finance", "web-shop")[i % 3], "Environment": ("dev", "qa", "prod")[(i >> 1) % 3]}
        out[f"{t['Project']}-{t['Environment']}-fan-{code}"] = t
        if i % 4:
            t["cost-center"] = ("4200", "4310", "5100")[i % 3] if i != 5 else "3900"
        elif i:
            t["env"] = t["Environment"]
        if i % 3 == 1:
            t["team"] = ("data", "web", "data-science")[i % 5 % 3]
        if i in (2, 7, 11):
            t["CostCenter"] = ("4200", "4310", "5100")[i % 3]
        if i in (0, 5, 9, 12):
            t["backup-plan"] = "daily" if i % 2 else "weekly"
        if i in (3, 10):
            t["customer"] = "northwind"
    return out


THINGS = _things()


def used() -> dict[str, Any]:
    """Every tag and value the fans have, counted, as Settings > Tags asks each tool for them."""
    counts: dict[str, Counter[str]] = {}
    for tags in THINGS.values():
        for k, v in tags.items():
            counts.setdefault(k, Counter())[v] += 1
    return {"read_at": READ_AT, "total": len(THINGS),
            "tags": [{"key": k, "values": [{"value": v, "count": n} for v, n in c.most_common()]} for k, c in sorted(counts.items())],
            "things": [{"id": k, "name": k, "tags": dict(t)} for k, t in THINGS.items()]}


def form(thing: str | None) -> dict[str, Any] | None:
    """The form that changes one fan's tags, or None. The built-in ones are not in it."""
    tags = THINGS.get(thing or "")
    if tags is None:
        return None
    return {"contract": "v1", "kind": "form", "title": "Change tags", "line": thing,
            "fields": [{"key": "thing", "label": "Fan", "kind": "hidden", "default": thing},
                       {"key": "tags", "label": "Tags", "kind": "list", "pairs": True, "source": "tags", "was": tags,
                        "rows": [{"key": k, "value": v} for k, v in tags.items() if k not in BUILT_IN]}],
            "submit": {"label": "Continue", "plan": {"action": ACTION}}}


def plan(body: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    """Which tags would be added, changed and removed."""
    f = body.get("fields") if isinstance(body.get("fields"), dict) else {}
    was = THINGS.get(str(f.get("thing")))
    rows = f.get("tags")
    if was is None or not isinstance(rows, list):
        return 404, {"message": "No such fan."}
    now = {str(r.get("key")): str(r.get("value") or "") for r in rows if isinstance(r, dict) and r.get("key")}
    own = {k: v for k, v in was.items() if k not in BUILT_IN}
    steps = [f"Add {k} = {v}" if k not in own else f"Change {k} from {own[k]} to {v}" for k, v in now.items() if own.get(k) != v]
    steps += [f"Remove {k} ({v})" for k, v in own.items() if k not in now]
    if not steps:
        return 200, {"status": "nothing to do"}
    return 200, {"status": "planned", "plan": {"action": ACTION}, "title": "Change tags", "summary": steps, "confirm_label": "Change tags", "confirm_name": None}


def apply() -> tuple[int, dict[str, Any]]:
    """The yes, which changes nothing here."""
    return 200, {"status": "done", "message": "This is a sample: no tag was changed.", "next": "Nothing was changed."}
