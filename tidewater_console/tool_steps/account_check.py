"""Is this the AWS account the person wants? The check before a tool is connected (page "This is a different AWS account").

In the first setup an admin may enter the number of the account Tidewater is to manage (firstrun/account_number.py). When there
is one, all twelve digits are compared here, on the server, before anything of a connection is kept: nothing more is asked of AWS.
With no number entered, AWS's link shows its account and the person says yes to it, and a pasted value needs the number typed
beside it (connect_step.py). That is asked for the first tool only: the account a tool was connected in after it is kept
(aws-confirmed.json, owner-only), and AWS's link from the same account asks nothing for the next tool. Any other account is asked
about, and a pasted value always needs its number.

What was refused, or left with "No, use another account", is remembered in memory only, for the pages, as

    other_account: {"entered": "444455556666", "connected": "111122223333"}    entered only when there is one, connected as below
    other_stack: that stack's page in AWS, when known                          beside other_account
    left_stack: {"region", "stack", "link", "account"}                         the stack that is not wanted, until setup is over

A pasted value carries no key, so anybody could have made it: its account number is in no answer, neither as `connected` nor as
`account`, and "Use ... instead" is not there for it.

One Tidewater manages one AWS account. Once a tool is connected, its account is the one for every later tool,
whatever number was entered (`held`, asked of the tools themselves: known.py, in_use). A stack in another account is not connected,
nothing of it is kept, and its setup file's return key no longer leads here. other_account then says `fixed`. The account is free
again when no tool is connected. This is about the tools only: the AWS sign-in may be in another account.

`use` is "Use 1111 2222 3333 instead": it replaces the entered number, and only by the account that was refused last for that
tool. It connects nothing: the connection has to come back from AWS once more. No number is ever logged.
"""

from __future__ import annotations

import hmac
import re
import threading
from pathlib import Path
from typing import Any, Protocol

from ..aws_link import stack_list
from ..aws_signin import AN_ACCOUNT
from ..firstrun import state
from ..firstrun.state import StateError
from .connect import ACCOUNT, OLD_STACK, REGION, STACK_NAME

UNREADABLE = "The console could not read the account number you entered, so nothing was connected. Enter the number again."
CHANGED = "This page is out of date, so the number was not changed. Reload the page."
BETWEEN = re.compile(r"(?<=:)" + AN_ACCOUNT + r"(?=:|\s|$)")   # the account in a line from AWS: an ARN, or a tool's connection value


class OtherAccount(Exception):
    """AWS's answer names another account than the one entered. The text holds no number: it may end up in a log.

    entered: what it was compared with, "" after "No, use another account". typed: that was typed beside a pasted value, and is
    kept nowhere. pasted: the account must not be shown. fixed: `entered` is the account another tool is connected in, which every
    tool uses, so there is no "Use ... instead"."""

    def __init__(self, account: str, region: str = "", stack: str = "", entered: str = "", *, typed: bool = False,
                 pasted: bool = False, fixed: bool = False) -> None:
        super().__init__("another AWS account than the one entered")
        self.account, self.entered, self.typed, self.pasted, self.fixed = account, entered, typed, pasted, fixed
        self.region = region if REGION.fullmatch(region) else ""
        self.stack = stack if re.fullmatch(STACK_NAME, stack) else OLD_STACK


class CannotTell(Exception):
    """There is a number, but it cannot be read: when in doubt nothing is connected."""

    plain = UNREADABLE

    def __init__(self) -> None:
        super().__init__(UNREADABLE)


class Number(Protocol):
    """Where the entered account number is kept: kept() reads it, keep() replaces it (firstrun/account_number.AccountNumber)."""

    def kept(self) -> str | None: ...

    def keep(self, typed: Any) -> str | None: ...


def same(one: Any, two: Any) -> bool:
    """Whether both are the same account number, all twelve digits, in constant time."""
    return isinstance(one, str) and isinstance(two, str) and bool(ACCOUNT.fullmatch(one) and ACCOUNT.fullmatch(two)) \
        and hmac.compare_digest(one.encode(), two.encode())


def stack_page(region: str, stack: str) -> str:
    """AWS's list of stacks with this one in it; "" when either is not what AWS writes."""
    if not REGION.fullmatch(region) or not re.fullmatch(STACK_NAME, stack):
        return ""
    return stack_list(region, stack)


class InNew(Protocol):
    """What this needs of Connect AWS: in_new() is the new account's number while the setup goes on there, leave_new() leaves that way."""

    def in_new(self) -> str: ...

    def leave_new(self) -> None: ...


class AccountCheck:
    """Compares the account AWS names with the one that counts, and remembers what was refused, by tool, for the pages."""

    def __init__(self, number: Number | None = None, confirmed: Path | None = None) -> None:
        """confirmed: the file that keeps the account a tool was connected in, after the person said yes to it."""
        self.number, self.path = number, confirmed
        self.new: InNew | None = None   # the new account the person made for Tidewater, when the setup goes on there (connect_step.py)
        self.lock = threading.Lock()
        self.refused: dict[str, OtherAccount] = {}   # by tool: what the page "This is a different AWS account" shows
        self.left: dict[str, OtherAccount] = {}      # by tool: the last stack made in an account that is not wanted

    def entered(self) -> str | None:
        """The number to hold a connection to: the new account's while the setup goes on there, as the one entered may be the main
        account's; else the number entered, None when there is none. CannotTell when it cannot be read."""
        if self.new is not None and (made := self.new.in_new()):
            return made
        try:
            return self.number.kept() if self.number is not None else None
        except (StateError, OSError):
            raise CannotTell from None

    def _confirmed(self, account: str) -> bool:
        """The person said yes to this account before, and a tool was connected in it. A file that cannot be read says no: it is asked again."""
        try:
            doc = state.read(self.path) if self.path is not None else None
        except (StateError, OSError):
            return False
        return doc is not None and same(account, doc.get("number"))

    def confirmed(self) -> str:
        """That account, or "": what counts while a connected tool can't be asked where it is."""
        try:
            number = (state.read(self.path) or {}).get("number") if self.path is not None else None
        except (StateError, OSError):
            return ""
        return number if isinstance(number, str) and ACCOUNT.fullmatch(number) else ""

    def confirm(self, account: str) -> None:
        """A tool was connected in this account, which had matched. Not saved: the next tool asks once more, no harm done."""
        if self.path is None or not ACCOUNT.fullmatch(account):
            return
        try:
            state.write(self.path, {"v": 1, "number": account})
        except (StateError, OSError):
            pass

    def unconfirm(self) -> None:
        """A tool was disconnected: the account is asked about again."""
        try:
            if self.path is not None:
                state.remove(self.path)
        except (StateError, OSError):
            pass

    def right(self, account: str, region: str = "", stack: str = "", pasted: bool = False, held: str = "") -> bool:
        """True: this is the account entered; with none entered, the one confirmed for an earlier tool, for a value from AWS's link.
        False: the person is asked. Else OtherAccount. held: the account another tool is connected in: then only that one counts."""
        if held:
            if not same(account, held):
                raise OtherAccount(account, region, stack, held, pasted=pasted, fixed=True)
            return True
        entered = self.entered()
        if entered is None:
            return not pasted and self._confirmed(account)
        if not same(account, entered):
            raise OtherAccount(account, region, stack, entered, pasted=pasted)
        return True

    def known(self, account: str) -> bool:
        """Whether the account is the one entered, or confirmed before, for the page: nothing is asked then. Never raises."""
        try:
            entered = self.entered()
            return self._confirmed(account) if entered is None else same(account, entered)
        except CannotTell:
            return False

    def lines(self, values: dict[str, str]) -> None:
        """What is about to be sent to a tool: a line from AWS that names another account stops here (OtherAccount)."""
        for text in values.values():
            for account in BETWEEN.findall(text):
                self.right(account)

    def refuse(self, tool: str, other: OtherAccount) -> None:
        """Remember the refused account, for the page "This is a different AWS account"."""
        with self.lock:
            self.refused[tool] = self.left[tool] = other

    def clear(self, tool: str) -> None:
        """The next press: the refusal is over. The stack that was left is still spoken of (forget drops that too)."""
        with self.lock:
            self.refused.pop(tool, None)

    def forget(self, tool: str) -> None:
        """Setup starts again: the stack that was left is not spoken of any more either."""
        with self.lock:
            self.refused.pop(tool, None)
            self.left.pop(tool, None)

    def shown(self, tool: str, connected: str = "") -> dict[str, Any]:
        """What goes beside a tool's answer; {} when there is nothing to say. connected: the account that matched, if one did."""
        with self.lock:
            other, left = self.refused.get(tool), self.left.get(tool)
        out: dict[str, Any] = {}
        if other is not None and self._still(other):
            out["other_account"] = {**({"entered": other.entered} if other.entered else {}),
                                    **({} if other.pasted else {"connected": other.account}), **({"fixed": True} if other.fixed else {})}
            if link := stack_page(other.region, other.stack):
                out["other_stack"] = link
        if left is not None and left.region and not same(left.account, connected):
            out["left_stack"] = {"region": left.region, "stack": left.stack, "link": stack_page(left.region, left.stack),
                                 **({} if left.pasted else {"account": left.account})}
        return out

    def _still(self, other: OtherAccount) -> bool:
        """The number is as it was when this was refused. Changed or taken away since, the page has nothing to say."""
        if other.fixed:
            return True
        try:
            return self.entered() == (None if other.typed or not other.entered else other.entered)
        except CannotTell:
            return False

    def use(self, tool: str, account: Any) -> str | None:
        """The refused account becomes the entered one. None: that is not what the server refused last for this tool (a page left
        open, another tab, a pasted value), and nothing is changed. StateError or OSError: it could not be saved."""
        with self.lock:
            other = self.refused.get(tool)
            if other is None or self.number is None or other.pasted or other.fixed or not other.entered or not same(account, other.account):
                return None
        # Saved without the lock: leave_new takes Connect AWS's own lock, and an action there holds that one while it asks for this one.
        kept = self.number.keep(account)
        if self.new is not None:   # picked over the new account: that one is no longer what the tools are held to
            self.new.leave_new()
        with self.lock:
            for shown in (self.refused, self.left):   # wanted after all; another refusal that came meanwhile stays
                if shown.get(tool) is other:
                    del shown[tool]
        return kept
