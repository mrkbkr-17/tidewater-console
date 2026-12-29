"""An optional monthly budget for the AWS account: the file for AWS, and what the console keeps of it.

The console makes no budget and can change none. It writes a small file, tidewater-budget.yaml, with one budget named
tidewater-budget; the person uploads it with their own AWS sign-in, as a stack of its own (tidewater-budget), so a budget
that AWS refuses can't undo a connection. It is changed in AWS (Budgets, Edit) and turned off by deleting that stack.

There are two ways, and never both at once:

- The console's own (Settings, Budget), for every admin, with or without a tool. Nothing is asked of AWS: that the budget is there is
  known from the link in the stack's Outputs, which carries this file's own key, or from the person, who says so.
- Ledger's, while Ledger is on with budget warnings. The amount and the addresses are chosen with Ledger, and Ledger reads the budget.

    GET  /api/v1/setup/budget         where it stands (below)
    POST /api/v1/setup/budget         {action, input}. The console's own: save {amount, emails}, made (it is in AWS, the person says),
                                      amount {amount} (it was changed in AWS), gone (its stack was deleted). With Ledger: check (asks
                                      AWS now) or read (the tool's answer of the last minutes will do)
    GET  /api/v1/setup/budget/file    the file, as a download, never cached
    GET  /setup/budget?key=<key>      where the link in the stack's Outputs comes back to. The key proves that this very file was used.
                                      With Ledger the link has none, and the console asks Ledger whether the budget is there

All for the owner or an admin only. The answer:

    {offered, tool, ledger, own_file, account, account_name, state, amount, currency, emails, points, stack, upload, look, looked_at,
     look_problem, look_reason, budget?, field_errors?}

offered: false only in the sample, which has no setup. ledger, tool: it is Ledger's. account: the AWS account it is for, null while that is
not known. account_name: the account's name when it is the one made for Tidewater (new_account.py), else "". state: off (nothing chosen),
chosen (saved here), on (it is in AWS), deleted (only with Ledger: seen before, not there now). upload: AWS's page for uploading the file.

Only with Ledger: look is what the last look in AWS gave (the link back, or check): null (never looked), found, not_found, or no_answer (AWS
refused or did not answer, or the tool is down or too old). looked_at: when, in UTC, or null. look_problem: why there was no answer, one
plain sentence, or "". look_reason: the tool's word for it, one of REASONS (AWS did not answer, AWS refused, or the budget was changed in
AWS to a kind the tool can't show), or "" from a tool that sends none and for trouble with the tool itself. No answer leaves the state as it
was. budget (after a check or read with an answer only): what AWS says now, {amount, spent, points, emails, read_at}, or null; it is not
kept. spent is null while AWS has not worked it out.

The step stands beside the tools' steps, not among them: GET /api/v1/setup/steps says nothing of it, so setup counts as
finished with or without it. Warnings go by what was really spent, at 50, 80 and 100 percent: that is fixed.

Kept in aws-budget.json in the state folder (owner-only). The console's own record belongs to no tool, so it outlives every disconnect, as the
budget in AWS does. An address and the link's key are never logged and never put into an error.
"""

from __future__ import annotations

import hmac
import json
import logging
import re
import time
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any, Callable
from urllib.parse import quote

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from starlette.concurrency import run_in_threadpool

from ..aws_signin import ACCOUNT, REGION
from ..ledger import LEDGER
from ..errors import error
from ..limits import json_object
from ..stamp import utc
from .connect import ConnectError, OverCaller, upload_page
from .connect_step import RETURN_KEY, Refused, new_return_key
from .kept import Kept
from .progress import ProgressError, key
from .windows import BUDGET, on_to
from .tool_page import Refused as PageRefused

log = logging.getLogger("tidewater_console.tool_steps")

FILE = "aws-budget.json"
NAME = "tidewater-budget"          # the budget's name in AWS, and its stack's
FILE_NAME = "tidewater-budget.yaml"
BACK = "BackToTidewater"          # the row in the stack's Outputs, as the pages name it
RETURN_ADDRESS = "/setup/budget"
SETTINGS = "/app/settings/budget"
OWN_PAGES = "/app/setup/budget/"    # the web app's; its page "back" looks once, for someone who had to sign in first
POINTS = (50, 80, 100)           # percent of the amount, of what was really spent
CURRENCY = "USD"
MAX_EMAILS = 10                  # AWS's own limit for one warning
LEDGER_STEP = "budget"            # not a step: where Ledger's budget is kept in the same file, beside the console's own
OWN = "setup/budget"              # the console's own budget. It belongs to no tool
WARNS = ("budget", "both")       # Ledger's levels with budget warnings
STATES = ("off", "chosen", "on", "deleted")
OWN_ACTIONS = ("save", "made", "amount", "gone")
LEDGER_ACTIONS = ("check", "read")
FIRST_REGION = "us-east-1"       # for the stack, while no tool is connected
LOOKS = ("found", "not_found", "no_answer")
REASONS = ("no_answer", "refused", "other_kind")   # why a budget can't be read, as the tool says it
MAX_PROBLEM = 500
AMOUNT = re.compile(r"([0-9]{1,9}|[0-9]{1,3}(?:,[0-9]{3}){1,2})(?:\.([0-9]{1,2}))?")
# Plain addresses only. No braces: AWS reads {{...}} in a file as something to look up.
EMAIL = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`|~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}")
MAX_EMAIL = 254

# The words.
AMOUNT_NEEDED = "Type an amount above zero, such as 50."
EMAIL_NEEDED = "Type at least one email address."
TOO_MANY = "AWS takes up to 10 email addresses."
NOT_EMAIL = "Address {n} doesn’t look like an email address. Check it."
IN_CHOICES = "Ledger has this budget. Change it in Ledger, Budgets."
NOTHING_SAVED = "Save an amount and an email address first."
IS_ON = "Your budget is already in AWS. Change it there: open Budgets, pick tidewater-budget, then the Edit button."
FILE_ABOUT = "A monthly budget for this AWS account. AWS sends an email at 50, 80 and 100 percent of the amount."
FILE_LINK_ABOUT = "Open this link to go back to Tidewater."

NO_LOOK: dict[str, Any] = {"look": None, "looked_at": None, "look_problem": "", "look_reason": ""}
EMPTY: dict[str, Any] = {"state": "off", "amount": "", "emails": [], **NO_LOOK}
MAX_OWN = 20_000                 # the whole file of what is kept has to stay readable (progress.MAX_BYTES)


def read_own(raw: Any) -> dict[str, str] | None:
    """A budget file of its own, as Ledger may send it beside its setup file: {text, stack, file}. None: there is none, or it is no such file."""
    if not isinstance(raw, dict) or not all(isinstance(raw.get(k), str) and raw[k] for k in ("text", "stack", "file")):
        return None
    good = len(raw["text"]) <= MAX_OWN and re.fullmatch(r"tidewater-[a-z0-9-]{1,60}", raw["stack"]) and re.fullmatch(r"tidewater-[a-z0-9-]{1,60}\.(?:json|yaml)", raw["file"])
    return {k: raw[k] for k in ("text", "stack", "file")} if good else None


def read_amount(raw: Any) -> str | None:
    """The amount as AWS takes it ("50", "49.50"), or None. "$1,200" is read too."""
    if isinstance(raw, bool) or not isinstance(raw, (str, int, float)):
        return None
    found = AMOUNT.fullmatch(str(raw).strip().removeprefix("$").strip())
    if found is None:
        return None
    whole, cents = int(found[1].replace(",", "")), (found[2] or "").ljust(2, "0")
    if whole == 0 and cents == "00":
        return None
    return str(whole) if cents == "00" else f"{whole}.{cents}"


def read_emails(raw: Any) -> tuple[list[str], str]:
    """(the addresses, each once; what is wrong with them). The words say which one by its place, never the address."""
    if not isinstance(raw, list):
        return [], EMAIL_NEEDED
    out: list[str] = []
    for n, item in enumerate(raw, 1):
        text = item.strip() if isinstance(item, str) else None
        if text == "":
            continue
        if text is None or len(text) > MAX_EMAIL or not EMAIL.fullmatch(text):
            return [], NOT_EMAIL.format(n=n)
        if text.lower() not in (e.lower() for e in out):
            out.append(text)
        if len(out) > MAX_EMAILS:
            return [], TOO_MANY
    return out, "" if out else EMAIL_NEEDED


def budget_file(amount: str, emails: list[str], back: str) -> str:
    """The file for AWS. Every text is written as JSON writes it, which YAML reads as that text and nothing else; the
    amount is digits only. No role is in it, so AWS asks for no extra tick."""
    q = json.dumps
    lines = ['AWSTemplateFormatVersion: "2010-09-09"', f"Description: {q(FILE_ABOUT)}",
             "Resources:", "  MonthlyBudget:", "    Type: AWS::Budgets::Budget", "    Properties:", "      Budget:",
             f"        BudgetName: {q(NAME)}", "        BudgetType: COST", "        TimeUnit: MONTHLY", "        BudgetLimit:",
             f"          Amount: {amount}", f"          Unit: {CURRENCY}", "      NotificationsWithSubscribers:"]
    for point in POINTS:
        lines += ["        - Notification:", "            NotificationType: ACTUAL", "            ComparisonOperator: GREATER_THAN",
                  f"            Threshold: {point}", "            ThresholdType: PERCENTAGE", "          Subscribers:"]
        for e in emails:
            lines += ["            - SubscriptionType: EMAIL", f"              Address: {q(e)}"]
    lines += ["Outputs:", f"  {BACK}:", f"    Description: {q(FILE_LINK_ABOUT)}", f"    Value: {q(back)}"]
    return "\n".join(lines) + "\n"


def clean(raw: Any) -> dict[str, Any]:
    """A kept record made whole; one that is not as this file writes it counts as nothing chosen."""
    if not isinstance(raw, dict) or raw.get("state") not in STATES:
        return dict(EMPTY)
    amount = read_amount(raw.get("amount")) or ""
    emails = read_emails(raw.get("emails"))[0]
    if raw["state"] == "chosen" and not (amount and emails):
        return dict(EMPTY)
    look, at, problem = raw.get("look"), raw.get("looked_at"), raw.get("look_problem")
    reason = raw.get("look_reason")
    looked = dict(NO_LOOK)   # also for a record from before looks were kept
    if look in LOOKS and isinstance(at, str):
        no = look == "no_answer"
        looked = {"look": look, "looked_at": at, "look_problem": problem if no and isinstance(problem, str) else "",
                  "look_reason": reason if no and reason in REASONS else ""}
    own = read_own(raw.get("own"))
    kept = {k: v for k, shape in (("account", ACCOUNT), ("region", REGION), ("key", RETURN_KEY)) if isinstance(v := raw.get(k), str) and shape.fullmatch(v)}
    return {"state": raw["state"], "amount": amount, "emails": emails, **looked, **kept, **({"own": own} if own else {})}


class BudgetStep(Kept):
    """What was chosen: the console's own record (OWN), and Ledger's. account: the AWS account Tidewater manages now, "" when not known."""

    file_name, what = FILE, "the budget"

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        super().__init__(folder)
        self.clock = clock

    def clean(self, raw: Any) -> dict[str, Any]:
        """As the function clean above."""
        return clean(raw)

    def keep_only(self, wanted: Callable[[str, str], bool]) -> None:
        """The console's own stays whichever tool is removed: the budget is still in AWS."""
        super().keep_only(lambda tool, step: key(tool, step) == OWN or wanted(tool, step))

    def mine(self, account: str) -> dict[str, Any]:
        """The console's own record. One of another account than the one managed now counts as none."""
        s = self.state(OWN)
        return dict(EMPTY) if account and s.get("account", account) != account else s

    def save(self, values: dict[str, Any], account: str) -> dict[str, str]:
        """Keep the amount and the addresses. Returns what is wrong, by field; nothing is kept then. The same answers again change nothing,
        so the link in a file that was already used in AWS still leads back."""
        with self.lock:
            s = self.mine(account)
            if s["state"] == "on":
                raise Refused(409, IS_ON)
            amount = read_amount(values.get("amount"))
            emails, problem = read_emails(values.get("emails"))
            wrong = {**({} if amount else {"amount": AMOUNT_NEEDED}), **({"emails": problem} if problem else {})}
            if not wrong and not (s.get("key") and (s["amount"], s["emails"]) == (amount, emails)):
                self._keep(OWN, {**EMPTY, "state": "chosen", "amount": amount, "emails": emails, "key": new_return_key()})
            return wrong

    def file(self, address: str, account: str, region: str) -> str:
        """The budget's file from what was saved. address: this console's, for the link back. The account and the region it is for are kept
        with the first file: they say later where the stack is. Refused: nothing saved, or it is in AWS already."""
        with self.lock:
            s = self.mine(account)
            if s["state"] == "on":
                raise Refused(409, IS_ON)
            if s["state"] != "chosen":
                raise Refused(409, NOTHING_SAVED)
            now = {"key": new_return_key(), "account": account, "region": region, **s}
            if now != s:
                self._keep(OWN, now)
            return budget_file(s["amount"], s["emails"], f"{address}{RETURN_ADDRESS}?key={now['key']}")

    def made(self, account: str) -> None:
        """The person made it in AWS, and AWS's link did not bring them back."""
        with self.lock:
            s = self.mine(account)
            if s["state"] == "off":
                raise Refused(409, NOTHING_SAVED)
            if s["state"] != "on":
                self._keep(OWN, {**s, "state": "on"})

    def came_back(self, return_key: str, account: str) -> bool:
        """AWS's link: whether it is this budget's own. Only then the budget counts as made; a second time changes nothing."""
        with self.lock:
            kept = self.mine(account).get("key", "")
            if not (kept and return_key and hmac.compare_digest(return_key.encode(), kept.encode())):
                return False
            self.made(account)
            return True

    def _while_on(self, account: str) -> dict[str, Any]:
        s = self.mine(account)
        if s["state"] != "on":
            raise Refused(409, NOTHING_SAVED)
        return s

    def new_amount(self, values: dict[str, Any], account: str) -> dict[str, str]:
        """The amount was changed in AWS, which nobody here can see. Returns what is wrong, by field."""
        with self.lock:
            s, amount = self._while_on(account), read_amount(values.get("amount"))
            if not amount:
                return {"amount": AMOUNT_NEEDED}
            self._keep(OWN, {**s, "amount": amount})
            return {}

    def gone(self, account: str) -> None:
        """The person deleted the stack: the amount and the addresses go too."""
        with self.lock:
            self._while_on(account)
            self.start_again(OWN)

    def looked(self, k: str, look: str, problem: str = "", reason: str = "") -> None:
        """Keep what a look in AWS gave: one of LOOKS. Only a real answer changes the state; no answer never does."""
        with self.lock:
            s = self.state(k)
            now = {"found": "on", "not_found": "deleted" if s["state"] == "on" else s["state"]}.get(look, s["state"])
            at = utc(self.clock())
            self._keep(k, {**s, "state": now, "look": look, "looked_at": at, "look_problem": problem[:MAX_PROBLEM],
                           "look_reason": reason if reason in REASONS else ""})

    def keep_own(self, k: str, own: dict[str, str] | None) -> None:
        """Ledger's answer said whether the budget needs a file and a stack of its own: a second visit to AWS then."""
        with self.lock:
            s = self.state(k)
            if s.get("own") != own:
                self._keep(k, {**{x: v for x, v in s.items() if x != "own"}, **({"own": own} if own else {})})


@dataclass(frozen=True)
class Reader:
    """Ledger, which the budget is read with."""

    plugin: Any
    key: str
    account: str = ""
    region: str = ""


def of_ledger(flow: Any, person: dict[str, Any]) -> Reader | None:
    """Ledger, when it is on with budget warnings. One that can't be asked just now counts while its budget was seen before."""
    from .tool_page_api import ask_for, has_page   # that file reads this one's neighbours
    p, k = flow.registry.get(LEDGER), key(LEDGER, LEDGER_STEP)
    if p is None or not has_page(p):
        return None
    try:
        page = ask_for(flow, p, person).page()
    except PageRefused:
        return Reader(p, k) if flow.budget.state(k)["state"] in ("on", "deleted") else None
    return Reader(p, k, page.get("account", ""), page.get("region_now", "")) if page["on"] and page.get("level") in WARNS else None


def add_routes(router: APIRouter, flow: Any, who: Callable[[Request], Any], person_or_error: Callable[[Request], Any]) -> None:
    """flow: the tools' steps (api.ToolSteps). person_or_error: the owner or an admin, or the refusal to answer with."""

    def made_name(account: str) -> str:
        """The name of the account made for Tidewater, when that is the one: AWS shows it at the top right there."""
        made = flow.new_account.state(OWN) if account else None
        return made["name"] if made and made["account"] == account else ""

    def answer(ledger: Reader | None, person: dict[str, Any], **extra: Any) -> dict[str, Any]:
        if ledger:
            s, account, region = flow.budget.state(ledger.key), ledger.account, ledger.region
            if not s["amount"] and (typed := flow.budget_of(LEDGER)):   # what was chosen, for a budget that can't be read yet
                s.update(typed)
        else:
            managed, at = flow.managed(person)
            s = flow.budget.mine(managed)
            # A budget that is on is for the account it was made in. Where that was not known, no other number is said in its place.
            account, region = s.get("account") or ("" if s["state"] == "on" else managed), s.get("region") or at or FIRST_REGION
        own = s.get("own")
        shown = {k: s[k] for k in EMPTY}   # not the link's key
        stack = own["stack"] if own else NAME
        return {"offered": not flow.sample, "tool": ledger.plugin.name if ledger else "", "ledger": ledger is not None,
                "own_file": own["file"] if own else "", "account": account or None, "account_name": made_name(account), **shown,
                "currency": CURRENCY, "points": list(POINTS), "stack": stack, "upload": upload_page(region, stack) if region else "", **extra}

    def look(ledger: Reader, person: dict[str, Any], fresh: bool = True) -> dict[str, Any]:
        """Ask Ledger whether the budget is in AWS, and keep only how that went. Returns {budget}, or {} with no answer."""
        p, k = ledger.plugin, ledger.key
        try:
            there = OverCaller(flow.caller).asked_by(p.registration, person, p.name).budget(fresh)
        except ConnectError as e:   # refused, down, slow, or a tool from before this call
            log.warning("first run: the budget could not be read")
            flow.budget.looked(k, "no_answer", e.plain, e.reason)
            return {}
        flow.budget.looked(k, "found" if there else "not_found")
        return {"budget": asdict(there) if there else None}

    def own_action(action: str, values: dict[str, Any], account: str) -> dict[str, Any]:
        """One action of the console's own budget. Returns what goes with the answer."""
        wrong: dict[str, str] = {}
        if action == "save":
            wrong = flow.budget.save(values, account)
        elif action == "amount":
            wrong = flow.budget.new_amount(values, account)
        elif action == "made":
            flow.budget.made(account)
        else:
            flow.budget.gone(account)
        return {"field_errors": wrong} if wrong else {}

    def view_now(request: Request) -> Any:
        person = person_or_error(request)
        return person if isinstance(person, JSONResponse) else answer(of_ledger(flow, person), person)

    def run_now(request: Request, body: Any) -> Any:
        person = person_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        if isinstance(body, JSONResponse):
            return body
        action, values = body.get("action"), body.get("input", {})
        ledger = of_ledger(flow, person)
        may = LEDGER_ACTIONS if ledger else OWN_ACTIONS
        if ledger and action in OWN_ACTIONS:   # its amount and addresses are kept with the choices (setup_choices/store.py)
            return error(409, IN_CHOICES)
        if action not in may:
            return error(422, "action must be one of: " + ", ".join(may), {"action": "not one of this step's"})
        if not isinstance(values, dict):
            return error(422, "input must be an object", {"input": "an object"})
        try:
            extra = look(ledger, person, fresh=action == "check") if ledger else own_action(action, values, flow.managed(person)[0])
        except Refused as e:
            return error(e.status, e.plain)
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("first run: budget %s", action)   # the action's name only, never what was sent
        return answer(ledger, person, **extra)

    def file_now(request: Request) -> Any:
        person = person_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        ledger = of_ledger(flow, person)
        own = flow.budget.state(ledger.key).get("own") if ledger else None
        if ledger and own is None:   # it is in Ledger's own setup file
            return error(409, NOTHING_SAVED)
        try:
            if own:
                text = own["text"]
            else:
                account, region = flow.managed(person)
                text = flow.budget.file(str(request.base_url).rstrip("/"), account, region or FIRST_REGION)
        except Refused as e:
            return error(e.status, e.plain)
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("first run: budget file handed out")
        name = own["file"] if own else FILE_NAME
        return Response(text, media_type="application/json" if name.endswith(".json") else "application/yaml", headers={
            "Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"})

    def proved(return_key: str, person: dict[str, Any]) -> bool:
        """Whether the link carries the console's own key; the budget then counts as made."""
        try:
            return flow.budget.came_back(return_key, flow.managed(person)[0])
        except ProgressError as e:
            log.warning("first run: %s", e)
            return False

    def back_now(request: Request) -> Response:
        """The link in the stack's Outputs."""
        person, sent = who(request), request.query_params.get("key", "")
        return_key = sent if RETURN_KEY.fullmatch(sent) else ""
        if person is None:
            return back_signed_out(return_key)
        if not flow.owner.is_owner(person):
            return RedirectResponse("/app/", status_code=303)
        ledger = of_ledger(flow, person)
        if ledger:
            return on_to(flow.windows, BUDGET, back_with(ledger, person), person)
        if not proved(return_key, person):   # a link from anywhere, or an old file's: no window that waits is moved on
            return RedirectResponse(SETTINGS, status_code=303)
        return on_to(flow.windows, BUDGET, RedirectResponse(OWN_PAGES + "confirm", status_code=303), person)

    def back_signed_out(return_key: str) -> Response:
        """Nobody is signed in where AWS came back. An admin's window that waits goes on: with this file's own key at once, without a key by
        looking itself. Else the sign-in comes first, and the key goes along, to the page that opens this link once more."""
        waits = flow.windows.waiter(BUDGET)
        if waits is not None and flow.owner.is_owner(waits):
            if not return_key:
                return RedirectResponse(flow.windows.landed(BUDGET, OWN_PAGES + "back"), status_code=303)
            if of_ledger(flow, waits) is None and proved(return_key, waits):
                return RedirectResponse(flow.windows.landed(BUDGET, OWN_PAGES + "confirm"), status_code=303)
        to = OWN_PAGES + "back" + (f"?key={return_key}" if return_key else "")
        return RedirectResponse("/signin/start?next=" + quote(to, safe=""), status_code=303)

    def back_with(ledger: Reader, person: dict[str, Any]) -> Response:
        there: Any = None
        try:
            there = look(ledger, person).get("budget")
        except ProgressError:   # nothing could be kept: the page shows the look before it
            log.warning("first run: back from AWS, the look for the budget could not be kept")
        return RedirectResponse(OWN_PAGES + ("confirm" if there else "missing"), status_code=303)

    @router.get("/api/v1/setup/budget")
    async def budget_view(request: Request) -> Any:
        return await run_in_threadpool(view_now, request)

    @router.post("/api/v1/setup/budget")
    async def budget_run(request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(run_now, request, body)

    @router.get("/api/v1/setup/budget/file")
    async def budget_download(request: Request) -> Any:
        return await run_in_threadpool(file_now, request)

    @router.get(RETURN_ADDRESS)
    async def budget_back(request: Request) -> Response:
        return await run_in_threadpool(back_now, request)
