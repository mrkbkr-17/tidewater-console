"""Sample mode's Costs, two pages more: Savings (`savings`, `saving`) and Budgets (`budgets`), made-up data.

Part of the made-up Costs tool (sample_costs.py), in the real one's contract (costs-1) and with its words. The finds are the sample's own things that
nobody uses, and three of Glue's; the projects are the sample's own. What somebody puts off or sets is kept in memory only. Only sample mode calls this.
"""

from __future__ import annotations

from decimal import ROUND_CEILING, Decimal, InvalidOperation
from typing import Any
from urllib.parse import quote

from . import sample_costs_tools as worked_out
from .paging import cut_after
from .sample_costs_budget import usd

SCREENS = ("savings", "saving", "budgets")
ACTIONS = ("put-off", "not-for-us", "bring-back", "savings-undo", "budget", "budget-seen")
SAVINGS_SIZE, BUDGETS_SIZE = 25, 10
Doc = dict[str, Any]

SHORT = {"ec2": "EC2", "s3": "S3", "redshift": "Redshift", "glue": "Glue", "aws": "AWS"}
PLACES = {"ec2": "ec2-costs", "redshift": "redshift-costs", "glue": "glue-costs", "s3": "s3-costs"}
SURE = {"sure": ("ok", "Sure", "Nothing uses it, and its price is known."),
        "likely": ("neutral", "Likely", "It fits what was seen so far. A busy week could change it."),
        "look": ("warn", "Look first", "Quiet does not always mean useless. Ask the owner first.")}
STATES = {"todo": ("To look at", "Why"), "off": ("Put off", "Why"), "no": ("Not for us", "Reason"), "saved": ("Saved", "What was done")}
REASONS = {"need": "We need it", "spare": "A spare, on purpose", "wrong": "The finding is wrong", "small": "Too small to bother"}
UNTIL = {"month": "Jan 24", "quarter": "Mar 24"}
EMPTY = {"todo": ("Nothing to look at", "Everything that was found is put off or not for you. New finds appear here by themselves."),
         "off": ("Nothing is put off", "What you put off waits here until its day."),
         "no": ("Nothing is \"Not for us\"", "What is not for you stands here with its reason."),
         "saved": ("Nothing saved yet", "When a tool looks again and no longer finds a thing, it counts as saved.")}
NOTHING_FITS = ("Nothing fits", "Nothing fits this search and these filters. Try a shorter word.")
FOR_EVERYONE = "This is for everyone who sees it, with your name beside it. Nothing changes in AWS."
FIX = {"disk": "Back it up, then remove it.", "address": "Give it back.", "server": "Stop it, or give it a smaller size.", "bucket": "Move it to cheaper storage, or empty it.",
       "crawler": "Let it look less often.", "job": "Fix the job, or switch its schedule off."}


def _thing(id: str, name: str, kind: str, why: str, amount: str | None, project: str | None, owner: str | None, **more: Any) -> Doc:
    tool = id.split(":")[0]
    names = {"ec2": "Amazon EC2", "s3": "Amazon S3", "glue": "AWS Glue"}
    return {"id": id, "name": name, "kind": kind, "from": tool, "from_name": names[tool], "why": why, "amount": amount, "project": project, "owner": owner, **more}


MORE = [_thing("glue:sales-crawler", "sales-crawler", "Crawler", "Found nothing new in 30 crawls in 30 days", "4.40", None, None),
        _thing("glue:nightly-merge", "nightly-merge", "Job", "All 9 runs in 30 days failed", None, None, None),
        _thing("ec2:map-tiles", "map-tiles", "Disk", "Attached to nothing", "8.00", "garden", "Alex M."),
        _thing("ec2:standby-web", "standby-web", "Server", "Less than 5% busy for 20 days", "8.00", "crm", "Sam O.")]
SAVED = [_thing("s3:web-logs", "web-logs", "Bucket, 270 GB", "Nothing read it for 120 days", "6.25", "shop", "Data team", day="Dec 18"),
         _thing("ec2:recipe-search", "recipe-search", "Server", "Ran at night with nothing to do", "10.64", "garden", "Alex M.", day="Dec 14"),
         _thing("ec2:old-mail", "old-mail", "Server", "Stopped, but its disk was still paid for", "12.00", None, "Sam O.", day="Dec 9")]
WAYS = {"ec2:forecast-lab": ["Off every night and weekend would save $49.22 instead.", "A smaller size would save $35.04 instead."]}


def _sum(rows: list[Doc]) -> str:
    return f"{sum((Decimal(r['amount']) for r in rows if r['amount']), Decimal(0)):.2f}"


def _to_look_at(rows: list[Doc]) -> str:
    n, unknown = len(rows), sum(r["amount"] is None for r in rows)
    more = f" {unknown} {'has' if unknown == 1 else 'have'} no amount yet and {'is' if unknown == 1 else 'are'} not counted." if unknown else ""
    return f"{n or 'Nothing'}{'' if not n else ' thing' if n == 1 else ' things'} to look at.{more}"


def _kind(row: Doc) -> str:
    return str(row["kind"]).split(",")[0].rpartition(" ")[2].casefold()


def _how_sure(row: Doc) -> str:
    kind = _kind(row)
    if "saving" in row:
        return "likely"
    return "sure" if kind in ("disk", "address", "job") else "likely" if kind == "crawler" else "look"


class Savings:
    """What the tools found, and what somebody said of it."""

    def __init__(self, idle: list[Doc]) -> None:
        self.things = [*idle, *MORE, *worked_out.WAREHOUSES]
        self.notes: dict[str, Doc] = {"ec2:map-tiles": {"at": "off", "until": "Jan 24", "by": "Alex M."}, "ec2:standby-web": {"at": "no", "reason": "spare", "by": "Sam O."}}
        self.undo: dict[str, Doc | None] = {}

    def at(self, row: Doc) -> str:
        """Which of the four lists a thing is in: todo, off (put off), no (not for us) or saved."""
        return "saved" if "day" in row else self.notes.get(row["id"], {}).get("at", "todo")

    def _go(self, row: Doc) -> Doc:
        """A warehouse that could cost less leads into Redshift itself, in place of the link of every other row."""
        there = "saving" in row and self.at(row) == "todo"
        return {"go": row["go"] if there else None, "more": row["more"] if there else None}

    def _link(self, row: Doc) -> Doc | None:
        if "saving" in row:
            return None
        if row["from"] == "aws":
            page = "rds/home?region=us-east-1#databases:" if _kind(row) == "database" else "vpcconsole/home?region=us-east-1#NatGateways:"
            return {"label": "Open it in AWS", "url": f"https://us-east-1.console.aws.amazon.com/{page}", "new_tab": True}
        return {"label": f"Open it in {SHORT[row['from']]}", "url": f"/app/p/{row['from']}/{PLACES[row['from']]}", "new_tab": False}

    def _bring(self, row: Doc) -> Doc | None:
        return {"label": "Bring it back", "plan": {"action": "bring-back", "id": row["id"]}} if self.at(row) in ("off", "no") else None

    def _row(self, row: Doc) -> Doc:
        at, note = self.at(row), self.notes.get(row["id"], {})
        tone, label, _ = SURE[_how_sure(row)]
        pill = {"todo": (tone, label), "off": ("neutral", f"Until {note.get('until')}"), "no": ("neutral", "Not for us"), "saved": ("ok", "Saved")}[at]
        why = REASONS[note["reason"]] if at == "no" else f"{row['day']}: {SHORT[row['from']]} no longer finds it" if at == "saved" else row["why"]
        small = {"off": f"Put off by {note.get('by')}", "no": f"Said by {note.get('by')}"}.get(at, "")
        return {"id": row["id"], "name": row["name"], "what": f"{row['kind']} · {SHORT[row['from']]}", "why": why, "small": small, "pill": {"tone": pill[0], "label": pill[1]},
                "amount": row["amount"], "amount_words": row.get("amount_words"), **self._go(row), "open": f"/v1/pages/saving?id={quote(row['id'], safe='')}", "link": self._link(row) if at == "todo" else None, "bring": self._bring(row)}

    def page(self, query: dict[str, str], aws: bool) -> Doc | None:
        """The tab Savings: one list, searched, narrowed and cut into pages, under the three tiles. None: the question is none."""
        show, words, only = query.get("show", "todo"), query.get("q", "").strip(), query.get("tool", "")
        if show not in STATES:
            return None
        every = [r for r in (*self.things, *SAVED) if aws or r["from"] != "aws"]
        of = {key: [r for r in every if self.at(r) == key] for key in STATES}
        found = [r for r in of[show] if only in ("", r["from"])
                 and words.casefold() in " ".join(str(r[k] or "") for k in ("name", "kind", "project", "owner", "why")).casefold()]
        if show != "saved":
            found.sort(key=lambda r: -Decimal(r["amount"] or -1))
        cut = cut_after(found, query.get("skip", "0"), SAVINGS_SIZE)
        if cut is None:
            return None
        narrowed = bool(words or only) and bool(of[show])
        title, text = NOTHING_FITS if narrowed else EMPTY[show]
        tiles = [("todo", "You can save about", of["todo"], _to_look_at(of["todo"])),
                 ("sure", "Of that, sure", [r for r in of["todo"] if _how_sure(r) == "sure"], "Nothing uses these, and the price is known."),
                 ("saved", "Saved so far", of["saved"], f"{len(of['saved'])} things done since Dec 1. An estimate.")]
        names = sorted({(r["from"], r["from_name"]) for r in every}, key=lambda one: one[1])
        return {**cut, "title": "Savings", "under": "What your tools found that would lower your bill. Amounts are estimates for a month at list prices, not your bill. Nothing here happens by itself.",
                "box": None, "left_out": [], "tiles": [{"key": k, "label": label, "amount": _sum(rows), "unit": "a month", "text": words_} for k, label, rows, words_ in tiles],
                "q": words, "show": show, "tool": only, "search": "Search by name, project or owner", "tools": [{"key": "", "label": "All tools"}, *({"key": k, "label": v} for k, v in names)],
                "filters": [{"key": k, "label": STATES[k][0], "count": len(of[k])} for k in STATES],
                "heads": {"what": "What", "why": STATES[show][1], "pill": "How sure" if show == "todo" else "", "amount": "A month"}, "rows": [self._row(r) for r in cut["rows"]],
                "empty": None if found else {"title": title, "text": text, "button": {"label": "Show everything", "does": "clear"} if narrowed else None},
                "amount": _sum(found), "may": True,
                "notes": ["AWS was asked about us-east-1 only. What is in other regions is not in its list." if aws else "AWS is not asked what is not in use. Switch it on in Settings; it is free.",
                          "Not here yet: cheaper storage and AWS's own advice on server sizes."]}

    def on_overview(self, aws: bool, hidden: set[str]) -> Doc:
        """Overview's box Not in use, as the real tool sends it: the sum and the words of the first tile here, the four largest, and the tab it leads to."""
        rows = sorted((r for r in self.things if self.at(r) == "todo" and r["id"] not in hidden and (aws or r["from"] != "aws")), key=lambda r: -Decimal(r["amount"] or -1))
        title, text = EMPTY["todo"]
        return {"amount": _sum(rows), "count": len(rows), "not_known": sum(r["amount"] is None for r in rows), "text": _to_look_at(rows), "first": rows[:4], "not_shown": "",
                "box": None, "empty": None if rows else {"title": title, "text": text, "button": None}, "tab": "costs-savings"}

    def card(self, id: str | None, aws: bool) -> Doc | None:
        """The card of one thing: why it was found, what it could save, and the choices to put it off or say it is not for us."""
        row = next((r for r in (*self.things, *SAVED) if r["id"] == id and (aws or r["from"] != "aws")), None)
        if row is None:
            return None
        at, note, sure = self.at(row), self.notes.get(row["id"], {}), _how_sure(row)
        price = f"{row.get('amount_words') or usd(Decimal(row['amount']))} a month" if row["amount"] else "Not known"
        means = "Every run failed, so it brings nothing." if _kind(row) == "job" else SURE[sure][2]
        parts = [("Why", [f"{row['why'].rstrip('.')}."])]
        if row["amount"] is None:
            parts.append(("Why there is no amount", [f"{SHORT[row['from']]} does not say what it costs."]))
        if at == "saved":
            parts.append(("What was done", [f"{row['day']}: {SHORT[row['from']]} no longer finds it."]))
        else:
            parts.append(("What you can do", [worked_out.FIX[row["saving"]] if "saving" in row else "Stop it or delete it in AWS, if nothing needs it." if row["from"] == "aws" else FIX.get(_kind(row), "Ask the owner, then remove it, if nothing needs it.")]))
            parts += [("Other ways, not added up", WAYS[row["id"]])] if row["id"] in WAYS else [worked_out.TWO_AMOUNTS] if row.get("amount_words") else []
            parts.append((f"How sure: {SURE[sure][1]}", [means]))
        if at == "off":
            parts.append(("Put off", [f"Until {note['until']}, by {note['by']}."]))
        if at == "no":
            parts.append(("Not for us", [f"{REASONS[note['reason']]}, said by {note['by']}."]))

        def choice(key: str, label: str, title: str, button: str, chosen: str | None, options: list[tuple[str, str, str, Doc]]) -> Doc:
            return {"key": key, "label": label, "title": title, "chosen": chosen, "button": button, "note": FOR_EVERYONE, "options": [
                {"key": k, "label": name, "text": text, "suggested": k == chosen, "plan": {"action": key, "id": row["id"], **plan}} for k, name, text, plan in options]}
        choices = [] if at != "todo" else [
            choice("put-off", "Put off", f"Put off {row['name']}?", "Put it off", "month",
                   [(k, name, f"It comes back on {UNTIL[k]}.", {"for": k}) for k, name in (("month", "One month"), ("quarter", "Three months"))]),
            choice("not-for-us", "Not for us", f"{row['name']} is not for us?", "Not for us", None,
                   [(k, name, "For example, it is used in a way the tool can't see." if k == "wrong" else "", {"reason": k}) for k, name in REASONS.items()])]
        return {"id": row["id"], "at": at, "title": row["name"], "small": f"{row['kind']} · {row['from_name']}", "amount": row["amount"],
                "facts": [{"label": "Saves" if at == "saved" else "Could save", "text": price}, {"label": "Project", "text": row["project"] or "No project tag"},
                          {"label": "Owner", "text": row["owner"] or "No owner tag"}],
                "parts": [{"title": t, "lines": lines} for t, lines in parts], "help": "", "choices": choices,
                "bring": self._bring(row), "link": self._link(row) if at == "todo" else None, **self._go(row)}

    def plan(self, body: Doc) -> tuple[int, Doc]:
        """What a choice would do, checked against where the thing is now; 422 with the field when it cannot be done."""
        action, id = body["action"], body.get("id")
        row = next((r for r in self.things if r["id"] == id), None)
        fits = {"put-off": ("todo",), "not-for-us": ("todo",), "bring-back": ("off", "no"), "savings-undo": tuple(STATES)}[action]
        if row is None or self.at(row) not in fits:
            return _no("id", "this is not in the list any more")
        name, plan = row["name"], {"action": action, "id": id}
        if action == "put-off":
            if body.get("for") not in ("month", "quarter"):
                return _no("for", "choose month or quarter")
            return _yes(f"{name} will be put off until {UNTIL[body['for']]}, for everyone. Nothing changes in AWS.", {**plan, "for": body["for"]})
        if action == "not-for-us":
            if not isinstance(body.get("reason"), str) or body["reason"] not in REASONS:
                return _no("reason", f"choose {', '.join(REASONS)}")
            return _yes(f"{name} will be under \"Not for us\", for everyone. Nothing changes in AWS.", {**plan, "reason": body["reason"]})
        if action == "savings-undo":
            return _yes(f"{name} will be as it was before. Nothing changes in AWS.", plan) if id in self.undo else _no("undo", "only who changed it can undo it, on the same day")
        return _yes(f"{name} will be back in the list, for everyone. Nothing changes in AWS.", plan)

    def apply(self, plan: Doc, by: str) -> Doc:
        """Carries out a plan and remembers what was there before, for one Undo."""
        action, id = plan["action"], plan["id"]
        name, was = next(r["name"] for r in self.things if r["id"] == id), self.notes.pop(id, None)
        if action == "savings-undo":
            before = self.undo.pop(id)
            if before:
                self.notes[id] = before
            return {"status": "done", "message": f"{name} is as it was before.", "undo": None}
        self.undo[id] = was
        if action == "put-off":
            self.notes[id], said = {"at": "off", "until": UNTIL[plan["for"]], "by": by}, f"{name} is put off until {UNTIL[plan['for']]}."
        elif action == "not-for-us":
            self.notes[id], said = {"at": "no", "reason": plan["reason"], "by": by}, f"{name} is under \"Not for us\"."
        else:
            said = f"{name} is back in the list."
        return {"status": "done", "message": said, "undo": {"action": "savings-undo", "id": id}}


def _no(field: str, why: str) -> tuple[int, Doc]:
    return 422, {"message": "This can’t be done.", "problems": {field: why}}


def _yes(line: str, plan: Doc) -> tuple[int, Doc]:
    return 200, {"status": "ready", "line": line, "plan": plan}


# ---------------------------------------------------------------- Budgets

# Each project's cost so far, what the month will likely come to, and the whole month before.
PROJECTS = {"shop": ("166.90", "234.98", "226.81"), "reports": ("139.10", "195.84", "146.33"), "research": ("78.60", "110.66", "77.58"),
            "crm": ("31.70", "44.63", "42.93"), "website": ("15.70", "22.10", "21.26")}
LABELS = {"passed": "Passed", "likely": "Likely over", "ok": "Within it", "none": "No budget"}
RANK = ("passed", "likely", "ok", "none")
WRONG_AMOUNT = "Type an amount in dollars, more than 0."


def _round(value: Decimal) -> str:
    step = Decimal(10 if value >= 100 else 5 if value >= 10 else 1)
    return f"{(value / step).to_integral_value(ROUND_CEILING) * step:.2f}"


class Budgets:
    """One budget for each project, and the early warnings."""

    def __init__(self) -> None:
        self.limits = {"reports": "130.00", "shop": "220.00", "research": "120.00", "crm": "80.00"}
        self.seen: set[str] = set()

    def state(self, name: str, limit: str | None) -> str:
        """passed (spent more than the limit), likely (will go over it), ok, or none without a budget."""
        spent, likely, _ = map(Decimal, PROJECTS[name])
        return "none" if limit is None else "passed" if spent > Decimal(limit) else "likely" if likely > Decimal(limit) else "ok"

    def row(self, name: str) -> Doc:
        """One project as its row and its form need it, with up to two suggested amounts."""
        (spent, likely, before), limit = PROJECTS[name], self.limits.get(name)
        state, picks = self.state(name, limit), {}
        for value, words in ((likely, "a little over likely"), (before, "about November")):
            picks.setdefault(_round(Decimal(value)), words)
        return {"name": name, "state": state, "label": LABELS[state], "budget": limit, "spent": spent, "likely": likely, "words": f"{usd(Decimal(spent))} so far, likely {usd(Decimal(likely))}",
                "last_month": before, "suggest": [{"amount": a, "words": w} for a, w in picks.items()],
                "help": f"It counts what has the project tag {name}. It only warns: nothing is stopped in AWS."}

    def warnings(self) -> list[Doc]:
        """The early warnings nobody has put away yet, passed budgets first."""
        out = []
        for name in PROJECTS:
            r = self.row(name)
            if r["state"] not in ("passed", "likely") or f"{r['state']}-{name}" in self.seen:
                continue
            spent, likely, limit, passed = Decimal(r["spent"]), Decimal(r["likely"]), Decimal(r["budget"]), r["state"] == "passed"
            title = f"The monthly budget for project {name} is passed" if passed else f"Early warning: project {name} will likely go over its budget"
            words = (f"Project {name} cost {usd(spent)} so far this month, {usd(spent - limit)} over its budget of {usd(limit)}. The whole month will likely cost {usd(likely)}." if passed
                     else f"Project {name} will likely cost {usd(likely)} this month, {usd(likely - limit)} over its budget of {usd(limit)}. So far it is {usd(spent)}.")
            out.append({"id": f"{r['state']}-{name}", "kind": r["state"], "title": title, "words": words, "row": r})
        return sorted(out, key=lambda w: w["kind"] != "passed")

    def page(self, query: dict[str, str], so_far: str, likely: str, whole: str | None) -> Doc | None:
        """The tab Budgets: the tiles, the first two warnings and one page of projects. None: the question is none."""
        show, words = query.get("show", "all"), query.get("q", "").strip()
        every = sorted((self.row(n) for n in PROJECTS), key=lambda r: (RANK.index(r["state"]), -Decimal(r["spent"])))
        of = {"all": every, "over": [r for r in every if r["state"] in ("passed", "likely")], "with": [r for r in every if r["budget"]], "none": [r for r in every if not r["budget"]]}
        if show not in of:
            return None
        cut = cut_after([r for r in of[show] if words.casefold() in r["name"]], query.get("skip", "0"), BUDGETS_SIZE)
        if cut is None:
            return None
        none = {"all": ("No projects yet", "No cost this month has a project tag."), "over": ("No project is over", "No project is over its budget, or will likely be."),
                "with": ("No project has a budget yet", "Start with the project that costs most."), "none": ("Every project has a budget", "A new project appears here with its first cost.")}
        title, text = NOTHING_FITS if words else none[show]
        left = self.warnings()
        more, first = max(0, len(left) - 2), max(every, key=lambda r: Decimal(r["spent"]))
        under = Decimal(whole or 0) - Decimal(likely)
        whole_words = "No budget is set for it." if whole is None else f"{usd(abs(under))} {'over' if under < 0 else 'under'}."
        together = sum((Decimal(v) for v in self.limits.values()), Decimal(0))
        return {**cut, "title": "", "words": "", "missing": [], "q": words, "show": show, "last_month": "November", "old": None, "warnings": left[:2], "more_warnings": more,
                "more_words": "" if not more else f"{more} more early warning{'' if more == 1 else 's'}",
                "tiles": {"whole": {"label": "Whole account, likely", "likely": likely, "budget": whole, "words": f"{whole_words} So far {usd(Decimal(so_far))}."},
                          "with": {"label": "Projects with a budget", "count": len(self.limits), "of": len(every),
                                   "words": f"Together {usd(together)} a month." if self.limits else "Set the first one below."},
                          "over": {"label": "Over, or likely over", "count": len(of["over"]), "words": "Each one gives an admin one early warning a month."}},
                "empty": None if self.limits else {"title": "No project has a budget yet", "words": "Start with the project that costs most. An admin gets an early warning when it will likely go over.",
                                                   "button": f"Set a budget for {first['name']}", "row": first},
                "filters": [{"key": k, "label": label, "count": len(of[k])} for k, label in (("all", "All"), ("over", "Over or likely over"), ("with", "With a budget"), ("none", "No budget"))],
                "column": "This month, counted to Dec 22", "nothing": None if cut["rows"] else {"title": title, "words": text}, "all": len(every),
                "untagged": "$42.10 has no project tag, so no project's budget counts it.", "not_here": "", "readers": "",
                "note": "A budget only warns. It stops nothing in AWS."}

    def plan(self, body: Doc) -> tuple[int, Doc]:
        """What setting or removing a budget, or putting a warning away, would do; 422 with the field when it cannot be done."""
        if body["action"] == "budget-seen":
            id, back = body.get("id"), body.get("back") is True
            if not isinstance(id, str) or not (id in self.seen if back else id in [w["id"] for w in self.warnings()]):
                return _no("id", "this early warning is not there any more")
            return _yes(f"This early warning {'comes back' if back else 'goes away until next month'}, for every admin. Nothing changes in AWS.", {"action": "budget-seen", "id": id, "back": back})
        name, amount = body.get("name"), body.get("amount")
        if not isinstance(name, str) or name not in PROJECTS:
            return _no("name", "name one project, as its tag has it")
        if amount is not None:
            try:
                dollars = Decimal(str(amount).replace("$", "").replace(",", "").strip())
            except InvalidOperation:
                return _no("amount", WRONG_AMOUNT)
            if not dollars.is_finite() or not Decimal("0.01") <= dollars < 10_000_000:
                return _no("amount", WRONG_AMOUNT)
            amount = f"{dollars:.2f}"
        if amount == self.limits.get(name):
            return _no("amount", "this is the budget already")
        return _yes(f"Project {name} will have no budget any more. Nothing changes in AWS." if amount is None else f"The budget for project {name} will be {usd(Decimal(amount))} a month.",
                    {"action": "budget", "name": name, "amount": amount})

    def apply(self, plan: Doc) -> Doc:
        """Carries out a plan and answers with the change that undoes it."""
        if plan["action"] == "budget-seen":
            (self.seen.discard if plan["back"] else self.seen.add)(plan["id"])
            return {"status": "done", "message": "The early warning is back." if plan["back"] else "Put away for this month.",
                    "undo": None if plan["back"] else {"action": "budget-seen", "id": plan["id"], "back": True}}
        name, was = plan["name"], self.limits.pop(plan["name"], None)
        if plan["amount"] is not None:
            self.limits[name] = plan["amount"]
        said = f"Project {name} has no budget any more." if plan["amount"] is None else f"The budget for project {name} is {usd(Decimal(plan['amount']))} a month."
        return {"status": "done", "message": said, "undo": {"action": "budget", "name": name, "amount": was}}
