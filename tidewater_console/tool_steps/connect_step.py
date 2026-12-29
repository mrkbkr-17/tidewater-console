"""The setup step "aws-connect": Connect AWS in one visit.

The pages, in order: intro > which (have | new | none) > signup (none only) > details > aws > confirm > done,
with paste as the way round from aws when the stack's link could not bring the person back. No page moves on by itself.

The step's state, as the pages get it:

    {page, pages, path, region, upload,
     returned: null | {region, stack, account?}, pasted, checks: null | [{ok, words, title?}], aws_answer?, other}

The account: nothing is tested before the account has matched, all twelve digits,
compared here in constant time.

- A number was entered in the first setup (account_check.py): AWS's value is compared with it, from the link and from the paste
  box. Another account drops the value before it is kept.
- None was, and AWS's link brought the value (with this step's return key): the page shows the account and asks. Only the
  person's yes, `test {account}` with the number the page showed, is a match.
- None was, and the value was pasted: it carries no key, so the number is typed beside it, `returned {value, account}`.

`returned.account` is there for a value from the link, and for a pasted one only once it matched: a pasted value that doesn't
match never has its account number in an answer. In an account made for Tidewater (path `new`, new_account.py)
AWS's value is compared with that one's number. `pasted` says the value came from the paste box.

The person downloads the setup file here and uploads it on AWS's page, whose address is `upload`. `returned.stack` is the
stack's name as AWS's value gives it (tidewater when it gives none: an older tool's).

A check's `ok` is true, false, or null for one that could not be tried yet (no bucket to try to open a file in): that
one is neither shown as passed nor in the way of connecting. A check that said no carries the tool's own heading as
`title`, when the tool sent one: the page shows that heading and `words`, so the reason is the tool's.

The actions (POST {action, input}):

    go(page)        open a page that has been reached (the browser's Back and Forward, "I understand, continue", the
                    way to paste)
    back()          one page back
    choose(path)    which account; on to signup or details. new: only once that account is there
    details(region, level?)   on to aws; level: what the tool may do, as its setup file has it
    link()          AWS's page for uploading the setup file, to open (`open`)
    returned(value, account?)   the connection value from the paste box, with the account number when none was entered in the
                    first setup; on to confirm, nothing is tested
    other()         use another account: the value and the return key are dropped, so the setup file is downloaded again; back
                    to the details, the other answers kept
    test(account?)  the three tests; on to done. account: the person's yes to the account the page showed. Once it has
                    matched, the test may be run again without
    finish()        every test said yes: the tool saves the connection and the step is done

Saved progress: `aws-connect.json` in the state folder (owner-only, written aside and renamed), so setup carries on after
the page is closed or the console restarts. It holds the page, the answers and the connection value, which is not a
sign-in: it says where the role is. Something that looks like an access key is refused before it is kept or logged.
"""

from __future__ import annotations

import hmac
import re
import secrets
import threading
from pathlib import Path
from typing import Any, Callable

from ..firstrun.account_number import NumberRefused, tidy
from .account_check import AccountCheck, CannotTell, OtherAccount, same
from .connect import NOT_THE_VALUE, OLD_STACK, REGION, STACK_NAME, START, Connect, ConnectError, stack_in
from .kept import Kept

STEP = "aws-connect"
FILE = "aws-connect.json"
PATHS = ("have", "new", "none")
ALL_PAGES = ("intro", "which", "signup", "details", "aws", "confirm", "paste", "done")
# The regions the details page offers: every one in AWS's standard part that has both S3 and IAM Roles Anywhere, which the setup
# file needs in the same region. The United States first, then by name. Read on 2026-12-24 from AWS's public documentation:
#   https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html (the names)
#   https://docs.aws.amazon.com/general/latest/gr/s3.html and .../gr/rolesanywhere.html (where each service is)
# The page has the same list (web/src/pages/first-run/connect-words.ts); tests/test_connect_regions.py holds them together.
REGIONS = {
    "us-east-1": "US East (N. Virginia)", "us-east-2": "US East (Ohio)", "us-west-1": "US West (N. California)",
    "us-west-2": "US West (Oregon)", "af-south-1": "Africa (Cape Town)", "ap-east-1": "Asia Pacific (Hong Kong)",
    "ap-south-2": "Asia Pacific (Hyderabad)", "ap-southeast-3": "Asia Pacific (Jakarta)",
    "ap-southeast-5": "Asia Pacific (Malaysia)", "ap-southeast-4": "Asia Pacific (Melbourne)",
    "ap-south-1": "Asia Pacific (Mumbai)", "ap-southeast-6": "Asia Pacific (New Zealand)",
    "ap-northeast-3": "Asia Pacific (Osaka)", "ap-northeast-2": "Asia Pacific (Seoul)",
    "ap-southeast-1": "Asia Pacific (Singapore)", "ap-southeast-2": "Asia Pacific (Sydney)",
    "ap-east-2": "Asia Pacific (Taipei)", "ap-southeast-7": "Asia Pacific (Thailand)", "ap-northeast-1": "Asia Pacific (Tokyo)",
    "ca-central-1": "Canada (Central)", "ca-west-1": "Canada West (Calgary)", "eu-central-1": "Europe (Frankfurt)",
    "eu-west-1": "Europe (Ireland)", "eu-west-2": "Europe (London)", "eu-south-1": "Europe (Milan)",
    "eu-west-3": "Europe (Paris)", "eu-south-2": "Europe (Spain)", "eu-north-1": "Europe (Stockholm)",
    "eu-central-2": "Europe (Zurich)", "il-central-1": "Israel (Tel Aviv)", "mx-central-1": "Mexico (Central)",
    "me-south-1": "Middle East (Bahrain)", "me-central-1": "Middle East (UAE)", "sa-east-1": "South America (São Paulo)",
}
# China, GovCloud and AWS's isolated regions have other addresses and accounts of their own: never offered here.
APART = re.compile(r"cn-|us-gov-|[a-z]{2}-iso[a-z]?-")
ACCESS_KEY = re.compile(r"(AKIA|ASIA)")
MAX_VALUE = 400    # the connection value is about 120 characters
MAX_ANSWER = 2000
MAX_TITLE = 100    # a test's heading is a few words

# The words the pages show.
NOTHING_PASTED = "Paste the value from AWS first."
LOOKS_LIKE_A_KEY = "That looks like an access key, so we cleared it. Tidewater never needs one."
REGION_NEEDED = "Pick where your buckets should go."
FILE_USED = "The setup file was already used in AWS, so this can’t be changed now."
NOT_YET = "Finish the page before this one first."
NOT_AVAILABLE = "Connecting to AWS this way is not available on this console yet."
LEVEL = re.compile(r"[a-z]{0,20}")     # a level by the tool's own word for it, such as look or full; "": none was chosen
NO_SUCH_LEVEL = "Choose what this tool may do again."
NO_VALUE = "There is no value from AWS yet. Go to AWS first, or paste the value."
# The new account is known (new_account.py), and the setup file was used in another one.
WRONG_ACCOUNT = ("This setup was done in another AWS account, probably your main one, not in your new account. Open the new "
                 "account on AWS, then upload the setup file there.")
NOT_TESTED = "Test the connection first. It has to pass before the console connects."
TWELVE = "Type all twelve digits."
NOT_SEEN = "This page is out of date, so nothing was tested. Reload the page."
# The new account is made on its own pages first (new_account.py).
NEW_NOT_READY = ("Not ready yet in this version. For now, make the account at AWS yourself, then come back and choose "
                 "“An account I already have”.")
RETURN_KEY = re.compile(r"[A-Za-z0-9_-]{20,64}")


def new_return_key() -> str:
    """A new secret for the link back from AWS."""
    return secrets.token_urlsafe(24)


START_STATE: dict[str, Any] = {"page": "intro", "path": "have", "chosen": False, "region": "us-east-1",
                               "detailed": False, "began": False,
                               "returned": "", "account": "", "checks": None, "other": False,
                               # AWS's page for the upload, asked of the tool once the details are in.
                               "offered": False, "upload": "", "stack": OLD_STACK,
                               # Written into the stack (its link back carries it): a value that comes back without it
                               # was not sent by this step's stack. Never in what the pages get, never logged.
                               "return_key": "",
                               # Whether the account matched for this value, and whether the value was pasted.
                               "matched": False, "pasted": False,
                               # What the tool may do, as chosen before this step; "": it was never asked, and the tool's own file is used.
                               "level": ""}
# No value from AWS is kept: what goes with one goes too.
NO_VALUE_KEPT: dict[str, Any] = {"returned": "", "account": "", "checks": None, "matched": False, "pasted": False}
NOT_OFFERED: dict[str, Any] = {"offered": False, "upload": ""}


def standard(region: Any) -> bool:
    """A region of AWS's standard part by its name, also one AWS added after the list above was read."""
    return isinstance(region, str) and bool(REGION.fullmatch(region)) and not APART.match(region)


class Refused(Exception):
    """An action that is not carried out: the HTTP status and plain words. Nothing was changed."""

    def __init__(self, status: int, plain: str) -> None:
        super().__init__(plain)
        self.status, self.plain = status, plain


def pages(state: dict[str, Any]) -> list[str]:
    """The path's pages in order; paste stands where confirm does while it is open."""
    return ["intro", "which", *(["signup"] if state["path"] == "none" else []), "details", "aws",
            "paste" if state["page"] == "paste" else "confirm", "done"]


def reached(state: dict[str, Any], page: str) -> bool:
    """Whether the answers so far allow this page: nobody lands on a page whose questions before it are open."""
    if page in ("intro", "which"):
        return True
    if page == "signup":
        return state["chosen"] and state["path"] == "none"
    if page == "details":
        return state["chosen"]
    if page in ("aws", "paste"):
        return state["detailed"]
    if page == "confirm":
        return state["detailed"] and (state["began"] or bool(state["returned"]))
    return page == "done" and state["checks"] is not None and bool(state["returned"]) and state["matched"]


def clean(raw: Any) -> dict[str, Any]:
    """A saved state made whole: anything missing or of the wrong kind is as at the start, and the page is one the
    answers allow (a file changed by hand never opens a later page)."""
    s = dict(START_STATE)
    if isinstance(raw, dict):
        for k, start in START_STATE.items():
            v = raw.get(k)
            if k == "checks":
                if isinstance(v, list) and all(isinstance(c, dict) and isinstance(c.get("ok"), (bool, type(None))) and isinstance(
                        c.get("words"), str) and isinstance(c.get("aws", ""), str) and isinstance(c.get("title", ""), str) for c in v):
                    s[k] = [{"ok": c["ok"], "words": c["words"], "aws": c.get("aws", ""), "title": c.get("title", "")} for c in v]
            elif type(v) is type(start):
                s[k] = v
    if s["path"] not in PATHS or s["page"] not in ALL_PAGES:
        return dict(START_STATE)
    if not re.fullmatch(STACK_NAME, s["stack"]):
        s["stack"] = OLD_STACK
    if ACCESS_KEY.match(s["returned"]):
        s.update(NO_VALUE_KEPT)
    if not s["returned"]:
        s.update(NO_VALUE_KEPT)
    if not s["matched"]:   # nothing is tested before the account matched
        s["checks"] = None
    if not RETURN_KEY.fullmatch(s["return_key"]):
        s["return_key"] = ""
    while not reached(s, s["page"]):
        s["page"] = back_from(s)
    return s


def back_from(state: dict[str, Any]) -> str:
    """The page one back from where the step is."""
    if state["page"] == "paste":
        return "aws"
    if state["page"] == "confirm" and state["pasted"] and state["returned"]:   # back to the paste box, where it came from
        return "paste"
    order = pages(state)
    if state["page"] not in order:   # the sign-up page of a path that has none
        return "which"
    return order[max(0, order.index(state["page"]) - 1)]


def shown(state: dict[str, Any]) -> dict[str, Any]:
    """The state as the pages get it."""
    out: dict[str, Any] = {k: state[k] for k in ("page", "path", "region", "upload", "other")}
    out["pages"] = pages(state)
    if state["level"]:
        out["level"] = state["level"]
    # A pasted value could be anybody's: its account number is not given to the browser before it matched.
    back: dict[str, Any] | None = {"region": state["region"], "stack": state["stack"]} if state["returned"] else None
    if back is not None and (state["matched"] or not state["pasted"]):
        back["account"] = state["account"]
    out.update(returned=back, pasted=bool(state["returned"]) and state["pasted"])
    checks = state["checks"]
    out["checks"] = None if checks is None else [
        {"ok": c["ok"], "words": c["words"], **({"title": c["title"]} if c["ok"] is False and c.get("title") else {})} for c in checks]
    exact = next((c["aws"] for c in checks or [] if c["aws"]), "")
    if exact:
        out["aws_answer"] = exact
    return out


class Saved(Kept):
    """Every aws-connect step's state, by tool/step (aws-connect.json)."""

    file_name, what = FILE, "where setup stands"
    read, write = Kept._read, Kept._write


class ConnectStep:
    """Connect AWS for every tool that has the step: the kept state, the actions, and the way back from AWS. One action at a time."""

    def __init__(self, folder: Path, connect: Connect | None = None, check: AccountCheck | None = None,
                 new_account: Callable[[str], str] = lambda key: "") -> None:
        self.saved, self.connect, self.check = Saved(folder), connect, check or AccountCheck()
        self.new_account = new_account   # the number of the account the person made for Tidewater, by step, or ""
        self.lock = threading.RLock()
        self._asked: Connect | None = None
        self.held: Callable[[dict[str, Any], str], str] = lambda person, but: ""   # api.py: the AWS account the other tools use, "" for the first one
        self._who: tuple[Any, str] | None = None   # the person whose request it is, and this tool
        self._regions: dict[str, str] = {}   # the region a step not begun yet starts with: the one the other tools use

    def state(self, key: str) -> dict[str, Any]:
        """The step's state, made whole. new_account is in it only when that account's number is known."""
        with self.lock:
            raw = self.saved.read().get(key)
            s = clean(raw)
            if raw is None:
                s["region"] = self._regions.get(key, s["region"])
            if number := self.new_account(key):
                s["new_account"] = number   # kept in its own file (new_account.py), never in this one
            elif s["path"] == "new":   # kept by an earlier version, where the setup file could make the account: the question again
                s = {**START_STATE, "region": s["region"]}
            return s

    def begun(self, key: str) -> bool:
        """Whether anything of this step is kept yet."""
        with self.lock:
            return key in self.saved.read()

    def start_in(self, key: str, region: str) -> None:
        """The region filled in on the details page of a step nobody has begun; "" or one outside AWS's
        standard part: the usual one. One the list does not have yet is offered too. The person can pick another."""
        with self.lock:
            if standard(region):
                self._regions[key] = region
            else:
                self._regions.pop(key, None)

    def _keep(self, key: str, state: dict[str, Any]) -> None:
        steps = self.saved.read()
        steps[key] = {k: v for k, v in state.items() if k != "new_account"}
        self.saved.write(steps)

    def in_new(self) -> str:
        """The number of the new account while the setup goes on in it (the way "new", and its number is known), or "". Without the
        lock: the account check asks this from inside an action."""
        return next((n for k, s in self.saved.read().items() if clean(s)["path"] == "new" and (n := self.new_account(k))), "")

    def leave_new(self) -> None:
        """The person picked an account they already have over the new one. What is connected stays."""
        with self.lock:
            steps = self.saved.read()
            self.saved.write({k: {**s, "path": "have"} if isinstance(s, dict) and s.get("path") == "new" else s for k, s in steps.items()})

    def keep_only(self, wanted: Any) -> None:
        """Drop the state of a tool that was removed, or of a step a tool no longer has."""
        with self.lock:
            self.saved.keep_only(wanted)

    def start_again(self, key: str) -> None:
        """Nothing of the last time is kept: its return key, its value and its account no longer lead here."""
        with self.lock:
            self.saved.start_again(key)
            self.check.forget(key.split("/", 1)[0])

    def _refuse(self, key: str, s: dict[str, Any], other: OtherAccount) -> None:
        """Another account than the one entered: nothing AWS sent stays, and the person is back at the AWS page. The return key
        stays, so the link of the stack that is there still leads here once the person says to use that account."""
        s.update(NO_VALUE_KEPT, page="aws")
        if other.fixed:   # the other tools' account is the only one: the file used elsewhere no longer leads here
            s.update({**NOT_OFFERED}, return_key="", began=False)
        self.check.refuse(key.split("/", 1)[0], other)

    def _right(self, s: dict[str, Any], connection: Any, stack: str, pasted: bool) -> bool:
        """True: AWS's answer names the account entered, or the new one. False: none was entered, so the person is asked. Else OtherAccount."""
        return self.check.right(str(connection.account), str(connection.region), stack, pasted, self._others())

    def _tool(self) -> Connect:
        if self.connect is None:
            raise Refused(503, NOT_AVAILABLE)
        return self._asked or self.connect

    def _others(self) -> str:
        """The account of the tool that was connected before this one: the only one this tool can be connected in."""
        return self.held(*self._who) if self._who is not None else ""

    def _for(self, by: tuple[Any, Any, str] | None, key: str = "") -> None:
        """Whose request this is (the tool's registration, the person, the tool's name), for a tool's part that asks
        the tool's own service; held only while the lock is."""
        self._who = (by[1], key.split("/", 1)[0]) if by is not None else None
        bind = getattr(self.connect, "asked_by", None)
        self._asked = bind(*by) if bind is not None and by is not None else None

    def act(self, key: str, action: str, values: dict[str, Any], address: str = "",
            by: tuple[Any, Any, str] | None = None) -> dict[str, Any]:
        """Carry out one action. Returns what goes beside the state in the answer: `field_errors` (nothing was changed
        but an access key cleared), `open` (link), `connection` (finish: what the tool saved)."""
        with self.lock:
            self._for(by, key)
            try:
                s = self.state(key)
                matched = s["matched"]
                self.check.clear(key.split("/", 1)[0])
                try:
                    extra = getattr(self, "_" + action)(s, values, address)
                except OtherAccount as e:
                    self._refuse(key, s, e)
                    extra = {}
                except CannotTell as e:
                    raise Refused(409, e.plain) from None
                except Refused:
                    if s["matched"] and not matched:   # the account matched and the tool could not test: not asked again
                        self._keep(key, s)
                    raise
                left = extra.pop("left", None)
                if left is not None:   # "No, use another account": the page says what happens next, and how to remove that stack
                    self.check.refuse(key.split("/", 1)[0], left)
                self._ask_page(s, address)
                if "connection" not in extra:
                    self._keep(key, s)
                return extra
            finally:
                self._asked = None

    @staticmethod
    def _elsewhere(s: dict[str, Any], connection: Any) -> bool:
        """The value is from another account than the new one."""
        return s["path"] == "new" and bool(s.get("new_account")) and str(connection.account) != s["new_account"]

    @staticmethod
    def _return_key(s: dict[str, Any]) -> str:
        """The step's return key, made the first time a stack's answers are written."""
        if not s["return_key"]:
            s["return_key"] = new_return_key()
        return s["return_key"]

    def _offer(self, s: dict[str, Any], address: str) -> None:
        """Ask the tool for AWS's page, for the answers as they stand."""
        tool = self._tool()
        s.update(upload=str(tool.upload_address(s["region"], address, tool.certificate(), self._return_key(s))), offered=True)

    def _ask_page(self, s: dict[str, Any], address: str) -> None:
        """The AWS page needs its address on AWS, so it is asked for when that page opens. A tool that cannot say now is asked again at
        the next look, and its button says why."""
        if s["page"] == "aws" and s["detailed"] and not s["offered"] and self.connect is not None:
            try:
                self._offer(s, address)
            except ConnectError:
                pass

    def look(self, key: str, address: str, by: tuple[Any, Any, str] | None = None) -> None:
        """Before the state is read for a page: AWS's address, when the AWS page is open and it is not known yet."""
        with self.lock:
            s = self.state(key)
            if s["page"] != "aws" or s["offered"] or self.connect is None:
                return
            self._for(by, key)
            try:
                self._ask_page(s, address)
                if s["offered"]:
                    self._keep(key, s)
            finally:
                self._asked = None

    def setup_file(self, key: str, address: str, by: tuple[Any, Any, str] | None = None) -> str:
        """The setup file, with the answers so far written into it, and the account's number when one is
        kept: AWS then refuses the file in any other account."""
        with self.lock:
            s = self.state(key)
            if not s["detailed"]:
                raise Refused(409, NOT_YET)
            self._for(by, key)
            try:
                account = self._others() or self.check.entered()
                key_before = s["return_key"]
                text = self._tool().setup_file(s["region"], address, self._return_key(s), account,
                                               **({"level": s["level"]} if s["level"] else {}))
                if s["return_key"] != key_before:
                    self._keep(key, s)
                return text
            except CannotTell as e:
                raise Refused(409, e.plain) from e
            except ConnectError as e:
                raise Refused(502, e.plain) from e
            finally:
                self._asked = None

    def came_back(self, key: str, value: str, by: tuple[Any, Any, str] | None = None, return_key: str = "") -> str:
        """The return address: the value AWS's link carried. Kept only when the link carries this step's return key
        (the stack made from its setup file), the value reads as a connection value and the step has reached
        its AWS page; then the confirm page is next. Anything else changes nothing: a link any web page can send the
        browser to must not choose the account. "kept"; "other" when it names another account than the one entered (nothing
        is kept); "other-account" when the setup was done in another account than the new one; "old" when the link carries a
        key that is not this step's (a stack made from an earlier setup file); "unusable" for anything else."""
        with self.lock:
            s = self.state(key)
            if not s["detailed"] or not isinstance(return_key, str) or not return_key:
                return "unusable"
            if not s["return_key"] or not hmac.compare_digest(return_key.encode(), s["return_key"].encode()):
                return "old"
            if s["page"] == "paste":
                s["page"] = "aws"
            self._for(by, key)
            try:
                wrong = self._returned(s, {"value": value}, "", pasted=False).get("field_errors")
                if wrong:
                    return "other-account" if wrong.get("value") == WRONG_ACCOUNT else "unusable"
                self.check.clear(key.split("/", 1)[0])
            except OtherAccount as e:
                self._refuse(key, s, e)
                self._keep(key, s)
                return "other"
            except (Refused, CannotTell):
                return "unusable"
            finally:
                self._asked = None
            self._keep(key, s)
            return "kept"

    def finished(self, key: str) -> None:
        """The step is marked done: the answers the done page does not show are dropped."""
        with self.lock:
            s = self.state(key)
            s.update(NOT_OFFERED)
            self._keep(key, s)

    # ------------------------------------------------------------------ the actions

    def _go(self, s: dict[str, Any], values: dict[str, Any], address: str) -> dict[str, Any]:
        page = values.get("page")
        if page not in ALL_PAGES:
            raise Refused(422, "There is no such page.")
        if not reached(s, page):
            raise Refused(409, NOT_YET)
        s["page"] = page
        return {}

    def _back(self, s: dict[str, Any], values: dict[str, Any], address: str) -> dict[str, Any]:
        s["page"] = back_from(s)
        return {}

    def _choose(self, s: dict[str, Any], values: dict[str, Any], address: str) -> dict[str, Any]:
        path = values.get("path")
        if path not in PATHS:
            raise Refused(422, "Pick one of the three.")
        if path == "new" and not s.get("new_account"):
            raise Refused(409, NEW_NOT_READY)
        if path != s["path"]:   # another kind of account: what AWS made for the first choice is not this one's
            s.update({**NOT_OFFERED, **NO_VALUE_KEPT}, began=False, other=False, return_key="")
        s.update(path=path, chosen=True, page="signup" if path == "none" else "details")
        return {}

    def _details(self, s: dict[str, Any], values: dict[str, Any], address: str) -> dict[str, Any]:
        problems: dict[str, str] = {}
        region = values.get("region")
        if region not in REGIONS and not (region == s["region"] and standard(region)):   # the one in use is always taken
            problems["region"] = REGION_NEEDED
        level = values.get("level", s["level"])
        if not (isinstance(level, str) and LEVEL.fullmatch(level)):
            raise Refused(422, NO_SUCH_LEVEL)
        if region != s["region"] and s["returned"]:   # its stack is in that region; "No, use another account" starts afresh
            problems["region"] = FILE_USED
        if problems:
            return {"field_errors": problems}
        if (region, level) != (s["region"], s["level"]):
            # The setup file is made from these: a file or a value made with the old ones no longer fits.
            s.update({**NOT_OFFERED, **NO_VALUE_KEPT}, began=False, return_key="")
        s.update(region=region, level=level, detailed=True, page="aws")
        return {}

    def _link(self, s: dict[str, Any], values: dict[str, Any], address: str) -> dict[str, Any]:
        if not s["detailed"]:
            raise Refused(409, NOT_YET)
        try:
            self._offer(s, address)   # asked again each time: the console's address may have changed
        except ConnectError as e:
            raise Refused(502, e.plain) from e
        if not s["upload"]:
            raise Refused(409, NOT_AVAILABLE)
        s["began"] = True
        return {"open": s["upload"]}

    def _returned(self, s: dict[str, Any], values: dict[str, Any], address: str, pasted: bool = True) -> dict[str, Any]:
        """pasted: the action is the paste box's, whichever page the saved state names (another tab may have moved it on). Only
        the return address (came_back), which has looked at the return key, says otherwise."""
        if not s["detailed"]:
            raise Refused(409, NOT_YET)
        raw = values.get("value", "")
        value = raw.strip() if isinstance(raw, str) else ""
        if not value:
            return {"field_errors": {"value": NOTHING_PASTED}}
        if ACCESS_KEY.match(value):   # never kept, never logged; what was there before goes too, as the page says
            s.update(NO_VALUE_KEPT)
            return {"field_errors": {"value": LOOKS_LIKE_A_KEY}}
        if len(value) > MAX_VALUE or not value.startswith(START):
            return {"field_errors": {"value": NOT_THE_VALUE}}
        try:
            connection = self._tool().parse(value)
        except ConnectError as e:
            return {"field_errors": {"value": e.plain}}
        if self._elsewhere(s, connection):
            return {"field_errors": {"value": WRONG_ACCOUNT}, "in_main": True}   # the pages have a page of their own for it
        # AWS's answer says where the stack is: that region is the one the buckets go in.
        stack = str(getattr(connection, "stack", "") or stack_in(value))
        account, matched = str(connection.account), False
        if not self._right(s, connection, stack, pasted) and pasted:   # before anything of it is kept
            # No number to compare with, and no key that says whose value this is: the person types the account beside it.
            try:
                typed = tidy(values.get("account"))
            except NumberRefused:
                return {"field_errors": {"account": TWELVE}}
            if not same(typed, account):
                raise OtherAccount(account, str(connection.region), stack, typed, typed=True, pasted=True)
            matched = True
        # Nothing is tested here, whichever way the value came.
        s.update(returned=value, account=account, region=str(connection.region), checks=None,
                 stack=stack if re.fullmatch(STACK_NAME, stack) else OLD_STACK, matched=matched, pasted=pasted, page="confirm")
        return {}

    def _other(self, s: dict[str, Any], values: dict[str, Any], address: str) -> dict[str, Any]:
        if not s["detailed"]:
            raise Refused(409, NOT_YET)
        left = OtherAccount(s["account"], s["region"], s["stack"], pasted=s["pasted"] and not s["matched"]) if s["returned"] else None
        # A new key: the first account's stack, its setup file and its link back no longer lead here.
        s.update({**NOT_OFFERED, **NO_VALUE_KEPT}, other=True, page="details", return_key="", began=False)
        return {"left": left}

    def _connection(self, s: dict[str, Any]) -> Any:
        if not s["returned"]:
            raise Refused(409, NO_VALUE)
        try:
            connection = self._tool().parse(s["returned"])
        except ConnectError as e:
            raise Refused(409, e.plain) from e
        if self._elsewhere(s, connection):   # a value from before the new account's number was known, or changed
            raise Refused(409, WRONG_ACCOUNT)
        return connection

    def _test(self, s: dict[str, Any], values: dict[str, Any], address: str) -> dict[str, Any]:
        connection = self._connection(s)
        if self._right(s, connection, s["stack"], s["pasted"]):
            s["matched"] = True   # the account is the one entered: nothing is asked
        if not s["matched"]:
            if s["pasted"]:   # the number it would have been compared with is gone: it is pasted again, with the number beside it
                s.update(NO_VALUE_KEPT, page="paste")
                return {"field_errors": {"account": TWELVE}}
            if not same(values.get("account"), str(connection.account)):   # the yes is to the account the page showed
                raise Refused(409, NOT_SEEN)
            s["matched"] = True
        try:
            checks = self._tool().test(connection)
        except ConnectError as e:
            raise Refused(502, e.plain) from e
        s["checks"] = [{"ok": None if c.ok is None else bool(c.ok), "words": str(c.words)[:300], "aws": str(c.aws or "")[:MAX_ANSWER],
                        "title": str(getattr(c, "title", "") or "")[:MAX_TITLE]} for c in checks]
        s["page"] = "done"
        return {}

    def _finish(self, s: dict[str, Any], values: dict[str, Any], address: str) -> dict[str, Any]:
        connection = self._connection(s)
        # Every test that could be tried said yes, the sign-in among them; one that could not be tried yet is not a no.
        if not s["matched"] or not s["checks"] or s["checks"][0]["ok"] is not True or any(c["ok"] is False for c in s["checks"]):
            raise Refused(409, NOT_TESTED)
        self._right(s, connection, s["stack"], s["pasted"])   # the number may have changed since the test
        try:
            self._tool().save(connection)
        except ConnectError as e:
            raise Refused(502, e.plain) from e
        self.check.confirm(str(connection.account))   # the next tool in this account asks nothing
        return {"connection": connection}


ACTIONS = ("go", "back", "choose", "details", "link", "returned", "other", "test", "finish")
