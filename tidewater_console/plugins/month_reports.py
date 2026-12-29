"""The month report (contract section 4, "A month report"): which page has the card, one month in the console's own shape, and its CSV file.

A page says it itself, with "month_report": {"source"}, and answers that address in the shape clean() keeps. Four tools have a month's answer
already, each in a shape of its own, and their pages do not say so yet: KNOWN names those pages and reads each into the one shape. A page gets its
card only when the tool has the answer, so an older tool's page opens as it always did.

What is not known stays None, never zero. Nothing here asks AWS by itself: a tool may, when the report is opened, and its own words say so.
"""

from __future__ import annotations

import csv
import datetime as dt
import io
import math
import re
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable

from ..amounts import usd
from . import list_files
from ..ledger import LEDGER, LEDGER_NAME
from .text import one_line
from .client import Caller, PluginError, page_path
from .registry import Plugin

Ask = Callable[[str, "dict[str, str]"], Any]   # one GET at the tool: its address, and what is asked
MONTH = re.compile(r"20\d{2}-(0[1-9]|1[0-2])")
MONTHS = 13          # this month and the twelve before it can be picked
ROWS_MAX = 10_000    # of one split; the rest is only counted
CALLS_MAX = 200      # to read one split whole
SAID_MAX = 3         # sentences on what is missing, before "and 4 more"
UTF8 = chr(0xFEFF)   # tells a spreadsheet that the file is UTF-8
NAMES = ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December")
AGAINST = ("month", "same_days", "likely")


# ------------------------------------------------------------ small parts

def _dict(v: Any) -> dict[str, Any]:
    return v if isinstance(v, dict) else {}


def _dicts(v: Any) -> list[dict[str, Any]]:
    return [x for x in v if isinstance(x, dict)] if isinstance(v, list) else []


def _text(v: Any) -> str:
    return one_line(v, 1000)


def _texts(v: Any) -> list[str]:
    return [t for t in map(_text, v if isinstance(v, list) else []) if t][:20]


def _num(v: Any) -> float | None:
    """An amount, sent as a number or as text; None for anything that is none."""
    if isinstance(v, bool) or not isinstance(v, (int, float, str)):
        return None
    try:
        n = float(v)
    except (ValueError, OverflowError):  # no number, or a whole one of hundreds of digits
        return None
    return n if math.isfinite(n) else None


def _month(v: Any) -> str | None:
    return v if isinstance(v, str) and MONTH.fullmatch(v) else None


def name_of(month: str) -> str:
    """The month's name: "December" for "2026-12"."""
    return NAMES[int(month[5:7]) - 1]


def before(month: str) -> str:
    """The month before: "2025-12" for "2026-01"."""
    y, m = int(month[:4]), int(month[5:7])
    return f"{y - 1}-12" if m == 1 else f"{y}-{m - 1:02}"


def back_from(newest: str) -> list[str]:
    """This month and the ones before it, the newest first, MONTHS in all."""
    out = [newest]
    while len(out) < MONTHS:
        out.append(before(out[-1]))
    return out


def _some(said: list[str]) -> list[str]:
    """The first few sentences, each once, and how many more there are."""
    each = list(dict.fromkeys(s for s in said if s))
    return each if len(each) <= SAID_MAX + 1 else [*each[:SAID_MAX], f"And {len(each) - SAID_MAX:,} more like these."]


def _row(name: Any, amount: Any, old: Any, change: Any, *, none: bool = False, at_least: bool = False) -> dict[str, Any]:
    return {"name": name, "amount": amount, "before": old, "change": change, "none": none, "at_least": at_least}


# ------------------------------------------------------------ the one shape

def _split(raw: dict[str, Any]) -> dict[str, Any] | None:
    key, label = _text(raw.get("key")), _text(raw.get("label"))
    if not key or not label:
        return None
    days = raw.get("chart") == "days"
    rows = [{"name": _text(r.get("name")) or "No name", "amount": _num(r.get("amount")), "before": _num(r.get("before")), "change": _num(r.get("change")),
             **({"none": True} if r.get("none") is True else {}), **({"at_least": True} if r.get("at_least") is True else {})}
            for r in _dicts(raw.get("rows"))]
    if not days:
        rows.sort(key=lambda r: (r.get("none", False), r["change"] is None, -(r["change"] or 0.0), -(r["amount"] or 0.0), r["name"]))
    more = raw.get("more")
    left = (more if isinstance(more, int) and not isinstance(more, bool) and more > 0 else 0) + max(0, len(rows) - ROWS_MAX)
    return {"key": key, "label": label, "head": _text(raw.get("head")) or "Name", "rows": rows[:ROWS_MAX], "more": left,
            "words": _text(raw.get("words")), "change_words": _text(raw.get("change_words")), **({"chart": "days"} if days else {})}


def clean(doc: Any) -> dict[str, Any] | None:
    """A month's report as the web app takes it; None when it is none. Parts of a wrong shape are left out."""
    month = _month(_dict(doc).get("month"))
    if month is None:
        return None
    raw_none = _dict(doc.get("none"))
    none = {"title": _text(raw_none.get("title")), "line": _text(raw_none.get("line")), "who": _text(raw_none.get("who")),
            "read": raw_none.get("read") is True} if _text(raw_none.get("title")) else None
    amount = _num(doc.get("amount"))
    if none is None and amount is None:
        return None
    months = {m for m in map(_month, doc["months"] if isinstance(doc.get("months"), list) else []) if m} | {month}
    against = doc.get("against")
    currency = doc.get("currency")
    return {"month": month, "months": sorted(months, reverse=True)[:120], "before_month": before(month), "finished": doc.get("finished") is True,
            "currency": currency if isinstance(currency, str) and re.fullmatch(r"[A-Z]{3}", currency) else "USD",
            "amount": amount, "at_least": doc.get("at_least") is True, "likely": _num(doc.get("likely")), "before": _num(doc.get("before")),
            "change": _num(doc.get("change")), "against": against if against in AGAINST else "month",
            "sentence": _text(doc.get("sentence")), "line": _text(doc.get("line")), "facts": _texts(doc.get("facts")), "missing": _texts(doc.get("missing")),
            "splits": [s for s in map(_split, _dicts(doc.get("splits"))) if s], "not_known": _texts(doc.get("not_known")), "foot": _text(doc.get("foot")),
            "none": none}


# ------------------------------------------------------------ Costs (contract costs-1, "report")

COSTS_SPLITS = (("service", "By service", "Service", ""), ("project", "By project", "Project", "No project tag"), ("owner", "By owner", "Owner", "No owner tag"))


def _costs(ask: Ask, month: str | None, now: str) -> Any:
    asked = {"month": month} if month else {}
    doc = _dict(ask("/v1/pages/report", asked))
    d = _dict(doc.get("data"))
    at = _month(d.get("month"))
    if at is None:
        return None
    # Example data stands still, so its months end where its reading was.
    newest = _month(str(doc.get("read_at"))[:7]) if doc.get("example") is True else None
    newest = newest or now
    base: dict[str, Any] = {"month": at, "months": [m for m in back_from(newest) if m <= newest], "currency": d.get("currency") or doc.get("currency"),
                            "foot": "AWS’s own figures. AWS is not asked again."}
    if d.get("kept") is not True:
        cost, may = _dict(d.get("ask")), _dict(doc.get("may_press")).get("ask") is True
        line = _text(d.get("words"))
        if cost:
            line = (f"A reading brings them. It takes {cost.get('questions')} questions to AWS, about ${cost.get('cost')} and at most "
                    f"${cost.get('at_most_cost')}. {_text(cost.get('words'))}")
        return {**base, "none": {"title": f"{LEDGER_NAME} has no figures for {name_of(at)}{' yet' if cost else ''}", "line": line,
                                 "read": bool(cost) and may and cost.get("may") is True}}
    over, words = at < newest, _text(d.get("words"))
    gaps = over and d.get("finished") is not True
    splits = []
    for key, label, head, bare in COSTS_SPLITS:
        s = _dict(_dict(d.get("by")).get(key))
        if not s:
            continue
        rows, after, calls = _dicts(s.get("rows")), s.get("next"), 0
        while isinstance(after, int) and not isinstance(after, bool) and len(rows) < ROWS_MAX and calls < CALLS_MAX:
            more = _dict(_dict(_dict(_dict(ask("/v1/pages/report", {"month": at, "split": key, "skip": str(after)})).get("data")).get("by")).get(key))
            rows += _dicts(more.get("rows"))
            after, calls = more.get("next"), calls + 1
        count = s.get("count")
        splits.append({"key": key, "label": label, "head": head, "words": s.get("words"), "change_words": s.get("change_words"),
                       "more": count - len(rows) if isinstance(count, int) else 0,
                       "rows": [_row(bare if r.get("none") is True and bare else r.get("name"), r.get("amount"), r.get("before"), r.get("change"),
                                     none=r.get("none") is True) for r in rows]})
    budgets = _dict(d.get("budgets"))
    facts = [_text(b.get("words")) for b in _dicts(budgets.get("lines")) if b.get("state") in ("passed", "likely")]
    if facts:
        facts = [*_some(facts), _text(budgets.get("note"))]
    return {**base, "finished": d.get("finished"), "amount": d.get("amount"), "at_least": gaps, "before": d.get("before"), "change": d.get("change"),
            "against": "month" if over else "same_days",
            # Days without a figure are left out of what is compared: then only the tool's own sentence is right.
            "sentence": d.get("sentence") if d.get("compared") is not None and d.get("compared") != d.get("amount") else "",
            "line": "" if gaps else words, "missing": [words] if gaps else [], "facts": facts, "splits": splits,
            "not_known": ["What has no tag can’t be given to a project or an owner. Tax never has a tag."]}


def _costs_file(ask: Ask, month: str, after: str | None) -> dict[str, Any] | None:
    d = _dict(_dict(ask("/v1/pages/report-csv", {"month": month})).get("data"))
    text = d.get("text")
    if not isinstance(text, str) or not text:
        return None
    return {"text": text, "rows": max(0, sum(1 for _ in csv.reader(io.StringIO(text))) - 1), "after": None, "total": None}


# ------------------------------------------------------------ Amazon EC2 (/v1/month)

EC2_FILE = "/v1/pages/csv/month"
EC2_COLUMNS = ("Kind", "ID", "Name", "Amount (USD)", "Month before (USD)", "Change (USD)", "About the amount")
EC2_KINDS = {"Project": "project", "Owner": "owner", "Server": "server", "Disk": "server", "Public address": "server"}
EC2_LOOSE = {"disk": ", disk", "address": ", public address", "Disk": ", disk", "Public address": ", public address"}


def _ec2_all(ask: Ask, month: str) -> dict[str, list[dict[str, Any]]] | None:
    """Every project, owner and server, from the file: the answer itself has the first 50 of each. None when the file cannot be read so."""
    out: dict[str, list[dict[str, Any]]] = {"project": [], "owner": [], "server": []}
    after: str | None = None
    for _ in range(CALLS_MAX):
        try:
            part = list_files.part(ask(EC2_FILE, {"month": month, **({"after": after} if after else {})}))
        except PluginError:
            return None
        if part is None:
            return None
        rows = csv.DictReader(io.StringIO(part["text"].removeprefix(UTF8)))
        if not set(EC2_COLUMNS) <= set(rows.fieldnames or ()):
            return None
        for r in rows:
            to = EC2_KINDS.get(r["Kind"] or "")
            if to is None or len(out[to]) >= ROWS_MAX:
                continue
            name = (r["Name"] or r["ID"] or "").removeprefix("'")
            bare = name == "(no tag)" and to != "server"
            out[to].append(_row(f"No {to} tag" if bare else name + EC2_LOOSE.get(r["Kind"], ""), r["Amount (USD)"], r["Month before (USD)"], r["Change (USD)"],
                                none=bare, at_least="Without what is not known" in (r["About the amount"] or "")))
        if part["after"] is None:
            return out
        after = part["after"]
    return None


def _ec2(ask: Ask, month: str | None, now: str) -> Any:
    d = _dict(ask("/v1/month", {"month": month} if month else {}))
    at, total, counts = _month(d.get("month")), _dict(d.get("total")), _dict(d.get("counts"))
    if at is None:
        return None
    base: dict[str, Any] = {"month": at, "months": back_from(now), "currency": "USD"}
    errors, items = _dicts(d.get("errors")), _dicts(d.get("items"))
    amount = _num(total.get("amount"))
    if not items and not errors and not amount:
        return {**base, "none": {"title": f"Nothing in EC2 cost money in {name_of(at)}", "line": "No server, disk or public address was found for that month."}}
    if amount is None:
        return {**base, "none": {"title": f"Nothing is known for {name_of(at)}", "line": " ".join(_some([f"{e.get('region')}: {_text(e.get('error'))}." for e in errors]))}}
    lists = {"project": _dicts(d.get("by_project")), "owner": _dicts(d.get("by_owner")), "server": items}
    many = {k: counts.get(c) if isinstance(counts.get(c), int) else len(lists[k]) for k, c in (("project", "by_project"), ("owner", "by_owner"), ("server", "items"))}
    every = _ec2_all(ask, at) if any(many[k] > len(lists[k]) for k in lists) else None
    if every is None:
        every = {k: [_row(f"No {k} tag" if r.get("name") == "(no tag)" else r.get("name"), r.get("amount"), r.get("before"), r.get("change"),
                          none=r.get("name") == "(no tag)", at_least=r.get("partly") is True) for r in lists[k]] for k in ("project", "owner")}
        every["server"] = [_row(f"{r.get('name') or r.get('id')}{EC2_LOOSE.get(str(r.get('kind')), '')}", r.get("amount"), r.get("month_before"), r.get("change"),
                                at_least=r.get("amount") is not None and None in _dict(r.get("parts")).values()) for r in items]
    parts = _dicts(d.get("parts"))
    splits = [{"key": "part", "label": "By part", "head": "Part", "rows": [
        _row(x.get("label"), x.get("amount"), x.get("before"), x.get("change"), at_least=x.get("partly") is True) for x in parts if x.get("part") in ("servers", "disks", "addresses")]}]
    splits += [{"key": k, "label": f"By {k}", "head": k.capitalize(), "rows": every[k], "more": max(0, many[k] - len(every[k]))}
               for k in lists if k != "owner" or d.get("owner_tag")]
    unpriced = _texts(d.get("unpriced"))
    missing = [f"{_text(e.get('region'))}: {_text(e.get('error'))}." for e in errors]
    if unpriced:
        missing.append(f"There is no price for {', '.join(unpriced[:5])}, so that cost is not in the total.")
    if total.get("partly") is True and not missing:
        missing = ["Some amounts are not known, so the total leaves them out."]
    saved, nothing = _dict(d.get("saved")), _dict(d.get("nothing"))
    facts, hours, servers = [], saved.get("hours"), saved.get("servers")
    if (_num(saved.get("amount")) or 0) > 0 and isinstance(hours, int) and isinstance(servers, int):
        facts.append(f"Schedules saved {usd(_num(saved['amount']) or 0)}: {servers:,} {'server was' if servers == 1 else 'servers were'} off for {hours:,} hours.")
    if (_num(nothing.get("per_month")) or 0) > 0:
        facts.append(f"Still paid for and not used: {usd(_num(nothing['per_month']) or 0)} a month at today’s rate.")
    backups = next((_num(x.get("amount")) for x in parts if x.get("part") == "backups"), None)
    price = re.search(r"about (\$\d+\.\d\d) each time", _text(d.get("note")))
    return {**base, "finished": d.get("finished"), "amount": amount, "at_least": total.get("partly") is True, "before": total.get("before"),
            "change": None if total.get("partly") is True or total.get("before_partly") is True else total.get("change"),
            "against": "month" if d.get("finished") is True else "same_days", "missing": _some(missing), "facts": facts, "splits": splits,
            "not_known": ["Data transfer, licences and discounts: only AWS’s bill has them.", "Servers, disks and addresses removed since: AWS no longer lists them.",
                          "Backups: not known, and not in the total." if backups is None else f"Backups: at most {usd(backups)}, not in the total."],
            "foot": "An estimate at today’s list prices, not AWS’s bill." + (f" AWS charges about {price[1]} each time the hours are read." if price else "")}


def _ec2_file(ask: Ask, month: str, after: str | None) -> dict[str, Any] | None:
    return list_files.part(ask(EC2_FILE, {"month": month, **({"after": after} if after else {})}))


# ------------------------------------------------------------ Amazon Redshift (/v1/month-report)

REDSHIFT_PARTS = (("compute", "Compute"), ("storage", "Storage"), ("backups", "Backups"), ("rest", "The rest"))


def _utc(v: Any) -> str:
    """"2026-12-24T02:10:00Z" as "Dec 24, 02:10 UTC"."""
    try:
        at = dt.datetime.fromisoformat(str(v).replace("Z", "+00:00"))
    except ValueError:
        return ""
    at = at.astimezone(dt.timezone.utc) if at.tzinfo else at
    return f"{NAMES[at.month - 1][:3]} {at.day}, {at:%H:%M} UTC"


def _redshift(ask: Ask, month: str | None, now: str) -> Any:
    asked = {"month": month or before(now), "limit": "500"}
    d = _dict(ask("/v1/month-report", asked))
    every, pages = _dicts(d.get("warehouses")), d.get("pages")
    for page in range(2, min(pages if isinstance(pages, int) else 1, CALLS_MAX) + 1):
        if len(every) >= ROWS_MAX:
            break
        every += _dicts(_dict(ask("/v1/month-report", {**asked, "page": str(page)})).get("warehouses"))
    at = _month(d.get("month")) or asked["month"]
    base: dict[str, Any] = {"month": at, "months": back_from(now), "currency": d.get("currency")}
    whole = _dict(d.get("all"))
    total = _dict(whole.get("total"))
    if _num(total.get("amount")) is None:
        notes = _texts(d.get("notes"))
        return {**base, "none": {"title": f"Nothing is known for {name_of(at)}",
                                 "line": notes[0] if d.get("status") == "not-on" and notes else "No reading was kept for that month."}}
    current = d.get("current") is True

    def row(name: Any, f: dict[str, Any]) -> dict[str, Any]:
        """A month under way is compared by its likely end, so that is what stands beside the month before."""
        return _row(name, f.get("month_end") if current else f.get("amount"), f.get("month_before"), f.get("change"), at_least=f.get("state") == "part")

    def id_of(w: dict[str, Any]) -> str:
        return _text(_dict(w.get("warehouse")).get("id")) or "No name"
    missing = []
    for w in every:
        own = _dict(w.get("total"))
        if own.get("state") != "known":
            why = _text(_dict(_dict(w.get("costs")).get("compute")).get("note")) or _text(own.get("note")) or "not all of it is known"
            missing.append(f"{id_of(w)}: {why}. The total leaves that out.")
    facts, saved, hours = [], _dict(whole.get("saved_by_pausing")), _dict(whole.get("hours")).get("paused")
    money = f" {base['currency']}" if base["currency"] not in (None, "USD") else ""
    if (_num(saved.get("amount")) or 0) > 0 and isinstance(hours, int):
        amount = _num(saved["amount"]) or 0
        facts.append(f"Pausing saved {f'{amount:,.2f}{money}' if money else usd(amount)}: {hours:,} hours paused.")
    slow = next(iter(_dicts(_dict(whole.get("slowest_kinds")).get("kinds"))), {})
    seconds = _num(slow.get("typical_seconds"))
    if seconds is not None:
        facts.append(f"Slowest kind of query: {_text(slow.get('kind')).lower()}, usually about {f'{seconds:,.0f}' if seconds >= 10 else f'{seconds:,.1f}'} seconds.")
    backup = _dict(whole.get("last_backup"))
    if len(every) == 1:
        one = _dict(every[0].get("last_backup"))
        if _utc(one.get("at")):
            facts.append(f"Last backup: {_utc(one['at'])}, {_text(one.get('kind'))}.")
    elif _utc(backup.get("oldest_at")):
        facts.append(f"Longest without a new backup: {_text(backup.get('oldest_of'))}, since {_utc(backup['oldest_at'])}.")
    costs = _dict(whole.get("costs"))
    return {**base, "finished": not current, "amount": total.get("amount"), "at_least": total.get("state") == "part",
            "likely": total.get("month_end") if current else None, "before": total.get("month_before"), "change": total.get("change"),
            "against": "likely" if current else "month", "missing": _some(missing), "facts": facts,
            "splits": [{"key": "part", "label": "By part", "head": "Part", "rows": [row(label, _dict(costs.get(k))) for k, label in REDSHIFT_PARTS]},
                       {"key": "warehouse", "label": "By warehouse", "head": "Warehouse", "rows": [row(id_of(w), _dict(w.get("total"))) for w in every]}],
            "not_known": [f"Projects and owners: Redshift does not split its cost by them. {LEDGER_NAME} does.", "Data transfer and taxes are not in it."],
            "foot": "An estimate from the prices in the settings. AWS is not asked."}


# ------------------------------------------------------------ Amazon Bedrock (/v1/report)

def _bedrock(ask: Ask, month: str | None, now: str) -> Any:
    asked = {"month": month or before(now), "limit": "1000"}
    d = _dict(ask("/v1/report", asked))
    at, total, counts = _month(d.get("month")), _dict(d.get("total")), _dict(d.get("counts"))
    if at is None:
        return None
    base: dict[str, Any] = {"month": at, "months": back_from(now), "currency": "USD"}
    lists = {}
    for part in ("models", "profiles"):
        rows, count = _dicts(d.get(part)), counts.get(part)
        for _ in range(CALLS_MAX):
            if not isinstance(count, int) or not len(rows) < min(count, ROWS_MAX):
                break
            more = _dicts(_dict(ask("/v1/report", {**asked, "part": part, "offset": str(len(rows))})).get("rows"))
            if not more:
                break
            rows += more
        lists[part] = (rows, count - len(rows) if isinstance(count, int) else 0)
    if not d.get("last"):
        return {**base, "none": {"title": f"{name_of(at)} has no full day yet", "line": "Only full days are counted."}}
    errors = _dict(d.get("errors"))
    unread = [f"{region} could not be read, so its use is not in the total." for region in errors if region != "cost-explorer"]
    amount = _num(total.get("usd"))
    if not lists["models"][0] and not unread and not amount:
        return {**base, "none": {"title": f"No use found in {name_of(at)}", "line": "No one used a model in that month."}}
    if amount is None:
        return {**base, "none": {"title": f"The cost of {name_of(at)} is not known", "line": " ".join(_some(unread)) or "There is no price for the models that were used."}}
    names = [_text(r.get("name")) for r in lists["profiles"][0]]
    double = {n for n in names if names.count(n) > 1} if len(names) < 1000 else set(names)

    def row(r: dict[str, Any], name: Any) -> dict[str, Any]:
        return _row(name, r.get("usd"), r.get("before_usd"), r.get("change_usd"), at_least=r.get("at_least") is True)
    no_price = _texts(d.get("no_price"))
    if no_price and total.get("at_least") is True:
        unread.append(f"There is no price for {', '.join(no_price[:5])}{f' and {len(no_price) - 5:,} more' if len(no_price) > 5 else ''}, so that cost is not in the total.")
    unused = _dicts(d.get("unused"))
    costs = [_num(u.get("usd")) for u in unused]
    known = sum(c for c in costs if c is not None)
    facts = []
    if unused:
        facts.append(f"Unused capacity you paid for: {len(unused):,} {'purchase' if len(unused) == 1 else 'purchases'}, {'cost not known' if not any(c is not None for c in costs) else ('at least ' if None in costs else '') + usd(known)}.")
    elif not errors:
        facts.append("Unused capacity you paid for: none.")
    aws = total.get("source") == "Cost Explorer"
    return {**base, "finished": d.get("partial") is not True, "amount": amount, "at_least": total.get("at_least") is True, "before": total.get("before_usd"),
            "change": total.get("change_usd"), "against": "same_days" if d.get("partial") is True else "month", "missing": _some(unread), "facts": facts,
            "splits": [{"key": "model", "label": "By model", "head": "Model", "rows": [row(r, r.get("name")) for r in lists["models"][0]], "more": lists["models"][1]},
                       {"key": "profile", "label": "By profile", "head": "Profile", "more": lists["profiles"][1],
                        "rows": [row(r, f"{name}, {r.get('region')}" if name in double else name) for r, name in zip(lists["profiles"][0], names)]},
                       {"key": "day", "label": "By day", "head": "Day", "chart": "days", "rows": [row(r, r.get("day")) for r in _dicts(d.get("days"))]}],
            "not_known": ["Projects and owners: Bedrock splits its cost by model and by application profile instead."],
            "foot": ("The total and the days are AWS’s own figures; the models and profiles are an estimate from tokens and list prices." if aws
                     else "An estimate from tokens and list prices.") + " Full days only."}


# ------------------------------------------------------------ which page, and the calls

@dataclass(frozen=True)
class Known:
    """How one tool's month is read: read makes the console's one shape of its answers, file its CSV file."""

    read: Callable[[Ask, "str | None", str], Any]
    needs: str                                                                       # the address the tool must have
    file: Callable[[Ask, str, "str | None"], "dict[str, Any] | None"] | None = None  # None: the console writes the file
    look: bool = False                                                               # openapi.json does not name it: it is asked for once


KNOWN: dict[tuple[str, str], Known] = {
    (LEDGER, "overview"): Known(_costs, "/v1/pages/report", _costs_file, look=True),   # its openapi.json says /v1/pages/{key}
    ("ec2", "tab/costs"): Known(_ec2, "/v1/month", _ec2_file),
    ("redshift", "costs"): Known(_redshift, "/v1/month-report"),
    ("bedrock", "spend"): Known(_bedrock, "/v1/report"),
}


def this_month() -> str:
    """The month it is now in UTC, as "2026-12"."""
    return f"{dt.datetime.now(dt.timezone.utc):%Y-%m}"


def _own(key: str) -> Known:
    """A report a tool sends in the one shape, from an address of its own pages."""
    return Known(lambda ask, month, now: ask(page_path(key), {"month": month} if month else {}), "")


def _cell(v: Any) -> Any:
    """Never a formula to a spreadsheet: a project can have any name."""
    return f"'{v}" if isinstance(v, str) and v.lstrip("' \t")[:1] in tuple("=+-@") else v


def written(doc: dict[str, Any]) -> dict[str, Any]:
    """The report as one CSV file, for a tool that has none. Add up one split at a time: each is the same money again."""
    out, rows = io.StringIO(), 0
    to = csv.writer(out, lineterminator="\n")
    likely = doc["against"] == "likely"
    alone = {"So far", *(s["head"] for s in doc["splits"] if s.get("chart") == "days")}   # nothing to compare these with
    to.writerow(("Month", "Finished", "Split", "Name", "Likely for the month" if likely else "Amount", "Known", "Month before", "Change", "Currency"))

    def line(split: str, name: str, amount: float | None, r: dict[str, Any]) -> None:
        nonlocal rows
        rows += 1
        known = "No" if amount is None else "In part" if r.get("at_least") else "Yes"
        older = ("", "") if split in alone else tuple("Not known" if r[k] is None else r[k] for k in ("before", "change"))
        to.writerow([doc["month"], "Yes" if doc["finished"] else "No", split, _cell(name), "Not known" if amount is None else amount, known, *older, doc["currency"]])
    if likely:
        line("So far", "Total", doc["amount"], doc)
    line("Total", "Total", doc["likely"] if likely else doc["amount"], doc)
    for s in doc["splits"]:
        for r in s["rows"]:
            line(s["head"], r["name"], r["amount"], r)
    return {"text": UTF8 + out.getvalue(), "rows": rows, "after": None, "total": rows}


class MonthReports:
    """The card, the report and the file of each tool's month, for the routes in api.py."""

    def __init__(self, caller: Caller, files: list_files.ListFiles) -> None:
        self._caller, self._files = caller, files
        self._lock = threading.Lock()
        self._has: dict[tuple[str, str], tuple[float, bool]] = {}

    def mark(self, p: Plugin, key: str, person: dict[str, Any], doc: dict[str, Any]) -> dict[str, Any]:
        """The page with its "month_report", when the tool has one and the page does not say so itself."""
        key = key.strip("/")
        known = KNOWN.get((p.id, key))
        if known is None or "month_report" in doc:
            return doc
        has = self._looked(p, known, person) if known.look else known.needs in self._files.addresses(p, person)
        return {**doc, "month_report": {"source": f"/v1/pages/{key}"}} if has else doc

    def _looked(self, p: Plugin, known: Known, person: dict[str, Any]) -> bool:
        at = (p.id, str((p.manifest or {}).get("version")))
        with self._lock:
            kept = self._has.get(at)
        if kept and time.monotonic() - kept[0] < list_files.KEEP_SECONDS:
            return kept[1]
        try:
            doc = self._caller.call(p.registration, "GET", known.needs, person, timeout=list_files.LOOK_SECONDS)
            has = "kept" in _dict(_dict(doc).get("data"))
        except PluginError as e:
            if e.status != 404:
                return False   # not kept: it may only have been busy
            has = False
        with self._lock:
            self._has = {k: v for k, v in self._has.items() if k[0] != p.id} | {at: (time.monotonic(), has)}
        return has

    def _asks(self, p: Plugin, person: dict[str, Any], timeout: float) -> Ask:
        return lambda path, query: self._caller.call(p.registration, "GET", path, person, query=query or None, timeout=timeout)

    def read(self, p: Plugin, key: str, month: str | None, person: dict[str, Any], timeout: float) -> dict[str, Any] | None:
        """One month's report; without a month the last one that is over. None: the tool sent what is none."""
        known = KNOWN.get((p.id, key)) or _own(key)
        return clean(known.read(self._asks(p, person, timeout), month, this_month()))

    def file(self, p: Plugin, key: str, month: str, after: str | None, person: dict[str, Any], timeout: float) -> dict[str, Any] | None:
        """One part of the same as a CSV file, as list_files.part gives one."""
        known = KNOWN.get((p.id, key)) or _own(key)
        if known.file:
            return known.file(self._asks(p, person, timeout), month, after)
        doc = self.read(p, key, month, person, timeout)
        return written(doc) if doc and not doc["none"] else None
