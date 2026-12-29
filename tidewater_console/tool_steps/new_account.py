"""A new AWS account for Tidewater, made by the person: the file for AWS, the link back, and what is kept.

The console makes no account and asks AWS nothing. It writes a small file, tidewater-new-account.yaml, with one thing in
it, the account; the person uploads it in their main AWS account with their own sign-in, as a stack of its own
(tidewater-new-account, in us-east-1). Nothing for Tidewater is in it: no role, no key. The account stays if the stack is
deleted. The setup file (Connect AWS) is uploaded later, in the new account.

    GET  /api/v1/setup/new-account         where it stands (below)
    POST /api/v1/setup/new-account         {action, input}: save {name, email}, not_made, or have {account}
    GET  /api/v1/setup/new-account/file    the file, as a download, never cached
    GET  /setup/new-account?key=<return key>&account=<number>    where the link in the stack's Outputs comes back to

All for the owner or an admin only. The answer:

    {offered, state, name, email, account, role, stack, upload, field_errors?}

offered: no tool here is connected to AWS yet. The account is chosen before any tool is there, so one record serves the whole setup. state: off, named (name and email saved), started (the file was handed out, so AWS may
have made the account), made (its number is known). role: what AWS puts in the new account for the main one to open it
with. upload: AWS's page for uploading the file.

**The account is never offered twice.** Once the file was handed out, name and email are fixed and the same file is given
again: AWS takes an email address for one account only, so it can't make a second. Only "not_made", the person's word that
AWS made none, opens them again. Once the number is known there is no file any more; "have" is "I have the account", and
corrects a number typed wrong.

The link back has its own return key, not Connect AWS's: a number that comes without it is not kept, as any web page can
send the browser here. The window the person started from goes on with it when it still waits (windows.py).

Kept in aws-new-account.json in the state folder (owner-only): the name, the number, the link's key, and until the number is
known the email. A disconnect leaves it, as the account is still there. The number, the email and the key are never logged.

Connect AWS reads the number (connect_step.py): on its way "new" it then uses the same setup file as for an account one
already has, and takes a connection value from the new account only.
"""

from __future__ import annotations

import hmac
import json
import logging
from typing import Any, Callable
from urllib.parse import quote

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, RedirectResponse, Response
from starlette.concurrency import run_in_threadpool

from ..errors import error
from ..limits import json_object
from .budget import EMAIL
from .connect import ACCOUNT, upload_page
from .connect_step import RETURN_KEY, Refused, new_return_key
from .connect_step import STEP as CONNECT_STEP
from .kept import Kept
from .progress import ProgressError
from .windows import NEW_ACCOUNT, on_to

log = logging.getLogger("tidewater_console.tool_steps")

FILE = "aws-new-account.json"
STACK = "tidewater-new-account"
FILE_NAME = "tidewater-new-account.yaml"
REGION = "us-east-1"
ROLE = "OrganizationAccountAccessRole"   # AWS's own name for it, when the file names none
RETURN_ADDRESS = "/setup/new-account"
LANDING = "/app/sign-in/new-account"   # goes on to where the person was: the sign-in pages, or the tools
ACCOUNT_NAME = "Tidewater files"
MAX_NAME, MAX_EMAIL = 50, 64   # AWS's own limits for an account's name and email address
STATES = ("off", "named", "started", "made")
ACTIONS = ("save", "not_made", "have")
WHOLE = "setup/new-account"   # the one record, whatever tool asks for it

# The words.
NOT_OFFERED = "A new account can only be added while Connect AWS is not finished."
EMAIL_NEEDED = "AWS needs an email address here, and one that no other AWS account uses."
NAME_WRONG = "Use up to 50 characters, without accents."
NOTHING_SAVED = "Save a name and an email address for the account first."
MAYBE_MADE = "AWS may have created the account already. Check in AWS first. If it’s there, use it."
IS_MADE = "You already have the new account. Go on with it."
NUMBER_NEEDED = "Type the new account’s number. It has 12 digits."
FILE_ABOUT = "A new AWS account under this one. Nothing else is made, and the account stays if you delete this stack."
FILE_LINK_ABOUT = "Open this link to go back to Tidewater."

EMPTY: dict[str, Any] = {"state": "off", "name": "", "email": "", "account": "", "key": ""}


def read_name(raw: Any) -> str | None:
    """The account's name as AWS takes it, or None. Nothing typed is the usual name. No {{: AWS looks such a text up."""
    text = raw.strip() if isinstance(raw, str) else None if raw is not None else ""
    if text is None or len(text) > MAX_NAME or "{{" in text or not all(" " <= ch <= "~" for ch in text):
        return None
    return text or ACCOUNT_NAME


def read_email(raw: Any) -> str:
    """The address, or "" for one AWS would not take."""
    text = raw.strip() if isinstance(raw, str) else ""
    return text if len(text) <= MAX_EMAIL and EMAIL.fullmatch(text) else ""


def read_number(raw: Any) -> str:
    """The account's number, also as AWS's pages write it (4444-5555-6666), or ""."""
    text = raw.strip().replace("-", "").replace(" ", "") if isinstance(raw, str) else ""
    return text if text.isascii() and ACCOUNT.fullmatch(text) else ""


def account_file(name: str, email: str, back: str) -> str:
    """The file for AWS. Every text is written as JSON writes it, which YAML reads as that text and nothing else. back: the
    link's address up to the number, which AWS adds."""
    q = json.dumps
    return "\n".join([
        'AWSTemplateFormatVersion: "2010-09-09"', f"Description: {q(FILE_ABOUT)}",
        "Resources:", "  NewAccount:", "    Type: AWS::Organizations::Account", "    DeletionPolicy: Retain",
        "    Properties:", f"      AccountName: {q(name)}", f"      Email: {q(email)}",
        "Outputs:", "  BackToTidewater:", f"    Description: {q(FILE_LINK_ABOUT)}", "    Value:", "      Fn::Join:",
        '        - ""', f"        - - {q(back)}", "          - Ref: NewAccount"]) + "\n"


def clean(raw: Any) -> dict[str, Any]:
    """A kept record made whole; one that is not as this file writes it counts as nothing chosen."""
    if not isinstance(raw, dict) or raw.get("state") not in STATES[1:]:
        return dict(EMPTY)
    name = read_name(raw.get("name")) or ACCOUNT_NAME
    if raw["state"] == "made":
        number = read_number(raw.get("account"))
        # The key stays: AWS's own link may still put right a number typed wrong.
        return {**EMPTY, "state": "made", "name": name, "account": number, "key": _key(raw)} if number else dict(EMPTY)
    email = read_email(raw.get("email"))
    if not email or (raw["state"] == "started" and not _key(raw)):
        return dict(EMPTY)
    return {**EMPTY, "state": raw["state"], "name": name, "email": email, "key": _key(raw)}


def _key(raw: dict[str, Any]) -> str:
    k = raw.get("key")
    return k if isinstance(k, str) and RETURN_KEY.fullmatch(k) else ""


class NewAccount(Kept):
    """The one record of the new account, whatever step asks for it."""

    file_name, what = FILE, "the new account"

    def clean(self, raw: Any) -> dict[str, Any]:
        """As the function clean above."""
        return clean(raw)

    def state(self, k: str = WHOLE) -> dict[str, Any]:
        """The record, the same one for every step."""
        return super().state(WHOLE)

    def keep_only(self, wanted: Callable[[str, str], bool]) -> None:
        """It belongs to no tool: the account stays when one is removed."""

    def number(self, k: str) -> str:
        """The new account's number, or "" while it is not known."""
        return self.state(k)["account"]

    def save(self, k: str, values: dict[str, Any]) -> dict[str, str]:
        """Keep the name and the email. Returns what is wrong, by field; nothing is kept then."""
        with self.lock:
            now = self.state(k)["state"]
            if now in ("started", "made"):
                raise Refused(409, IS_MADE if now == "made" else MAYBE_MADE)
            name, email = read_name(values.get("name")), read_email(values.get("email"))
            wrong = {**({} if name else {"name": NAME_WRONG}), **({} if email else {"email": EMAIL_NEEDED})}
            if not wrong:
                self._keep(k, {**EMPTY, "state": "named", "name": name, "email": email})
            return wrong

    def file(self, k: str, address: str) -> str:
        """The file; from now on AWS may have made the account."""
        with self.lock:
            s = self.state(k)
            if s["state"] == "made":
                raise Refused(409, IS_MADE)
            if s["state"] == "off":
                raise Refused(409, NOTHING_SAVED)
            if s["state"] == "named":
                s.update(state="started", key=new_return_key())
                self._keep(k, s)
            return account_file(s["name"], s["email"], f"{address}{RETURN_ADDRESS}?key={s['key']}&account=")

    def not_made(self, k: str) -> None:
        """AWS made no account (the email was used already, say): the answers may be changed, and the next file has a new key."""
        with self.lock:
            s = self.state(k)
            if s["state"] == "made":
                raise Refused(409, IS_MADE)
            if s["state"] == "started":
                self._keep(k, {**s, "state": "named", "key": ""})

    def have(self, k: str, values: dict[str, Any]) -> dict[str, str]:
        """ "I have the account": its number, typed."""
        with self.lock:
            number = read_number(values.get("account"))
            if not number:
                return {"account": NUMBER_NEEDED}
            s = self.state(k)
            self._keep(k, {**s, "state": "made", "name": s["name"] or ACCOUNT_NAME, "email": "", "account": number})
            return {}

    def carries_key(self, k: str, return_key: str) -> bool:
        """Whether a link has the key of the file that was handed out."""
        kept = self.state(k)["key"]
        return bool(kept and return_key) and hmac.compare_digest(return_key.encode(), kept.encode())

    def came_back(self, k: str, return_key: str, number: str) -> str:
        """AWS's link: "kept", "old" (a key that is not this file's) or "unusable". Only "kept" changes anything."""
        with self.lock:
            s, found = self.state(k), read_number(number)
            if not return_key or not found:
                return "unusable"
            if not self.carries_key(k, return_key):
                return "old"
            self._keep(k, {**s, "state": "made", "email": "", "account": found})
            return "kept"


def add_routes(router: APIRouter, flow: Any, who: Callable[[Request], Any], person_or_error: Callable[[Request], Any]) -> None:
    """flow: the tools' steps (api.ToolSteps). person_or_error: the owner or an admin, or the refusal to answer with."""

    def open_step() -> str:
        """The record's key while no tool, or not every tool, is connected to AWS; else ""."""
        steps, _ = flow.lists(every=True)
        tools = [p.id for p, s in steps if s["id"] == CONNECT_STEP]
        found = [f for t in tools if (f := flow.find(t, CONNECT_STEP))]
        return WHOLE if not found or any(f.record["state"] != "done" for f in found) else ""

    def answer(k: str, **extra: Any) -> dict[str, Any]:
        s = flow.new_account.state(k) if k else EMPTY
        return {"offered": bool(k), **{f: s[f] for f in ("state", "name", "email", "account")}, "role": ROLE, "stack": STACK,
                "upload": upload_page(REGION, STACK) if s["state"] in ("named", "started") else "", **extra}

    def view_now(request: Request) -> Any:
        person = person_or_error(request)
        return person if isinstance(person, JSONResponse) else answer(open_step())

    def run_now(request: Request, body: Any) -> Any:
        person = person_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        if isinstance(body, JSONResponse):
            return body
        action, values = body.get("action"), body.get("input", {})
        if action not in ACTIONS:
            return error(422, "action must be one of: " + ", ".join(ACTIONS), {"action": "not one of this step's"})
        if not isinstance(values, dict):
            return error(422, "input must be an object", {"input": "an object"})
        k, wrong = open_step(), None
        if not k:
            return error(409, NOT_OFFERED)
        try:
            if action == "save":
                wrong = flow.new_account.save(k, values)
            elif action == "have":
                wrong = flow.new_account.have(k, values)
            else:
                flow.new_account.not_made(k)
        except Refused as e:
            return error(e.status, e.plain)
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("first run: new account %s", action)   # the action's name only, never what was sent
        return answer(k, **({"field_errors": wrong} if wrong else {}))

    def file_now(request: Request) -> Any:
        person = person_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        k = open_step()
        if not k:
            return error(409, NOT_OFFERED)
        try:
            text = flow.new_account.file(k, str(request.base_url).rstrip("/"))
        except Refused as e:
            return error(e.status, e.plain)
        except ProgressError as e:
            return error(500, e.args[0])
        log.info("first run: new account file handed out")
        return Response(text, media_type="application/yaml", headers={
            "Content-Disposition": f'attachment; filename="{FILE_NAME}"', "Cache-Control": "no-store"})

    def back_now(request: Request) -> Response:
        """AWS's link, and which window goes on with it (windows.py). Nobody signed in where AWS came back: only a link with this file's own
        key, while an admin's window waits for it, is looked at, as that admin's; else the sign-in comes first."""
        person, k = who(request), open_step()
        if person is None and k and flow.new_account.carries_key(k, request.query_params.get("key", "")):
            waits = flow.windows.waiter(NEW_ACCOUNT)
            if waits is not None and flow.owner.is_owner(waits):
                return on_to(flow.windows, NEW_ACCOUNT, back_with(request, k), None)
        if person is None:   # the number is not carried through the sign-in: the link is opened once more
            return RedirectResponse("/signin/start?next=" + quote(LANDING + "#signed-out", safe=""), status_code=303)
        if not flow.owner.is_owner(person):
            return RedirectResponse("/app/", status_code=303)
        return on_to(flow.windows, NEW_ACCOUNT, back_with(request, k) if k else RedirectResponse(LANDING, status_code=303), person)

    def back_with(request: Request, k: str) -> Response:
        """The number is kept only with this file's own key; the end of the address says why it was not."""
        try:
            came = flow.new_account.came_back(k, request.query_params.get("key", ""), request.query_params.get("account", ""))
        except ProgressError as e:
            log.warning("first run: %s", e)
            came = "unusable"
        log.info("first run: back from AWS, the new account's number %s", "kept" if came == "kept" else "not kept")
        return RedirectResponse(LANDING + ("" if came == "kept" else f"#{came}"), status_code=303)

    @router.get("/api/v1/setup/new-account")
    async def new_account_view(request: Request) -> Any:
        return await run_in_threadpool(view_now, request)

    @router.post("/api/v1/setup/new-account")
    async def new_account_run(request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(run_now, request, body)

    @router.get("/api/v1/setup/new-account/file")
    async def new_account_download(request: Request) -> Any:
        return await run_in_threadpool(file_now, request)

    @router.get(RETURN_ADDRESS)
    async def new_account_back(request: Request) -> Response:
        return await run_in_threadpool(back_now, request)
