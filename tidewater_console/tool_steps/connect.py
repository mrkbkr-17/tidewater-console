"""What the console needs from a tool to connect AWS in one visit, and a stand-in for it.

The S3 tool gives the template, this computer's
certificate, AWS's address for the setup file, the connection value and its reading, the three tests, and the save. The step
(connect_step.py) uses only the calls of `Connect` below. The tool runs as its own service and holds this
computer's key, so the console never loads its code: `OverCaller` asks the tool's routes under
/v1/setup/connect/ through the console's usual caller, for the owner whose request it is.
`StandIn` answers with made-up values and never reaches AWS: sample mode and the tests use it.

    tidewater-connect:1:<account>:<region>:<trust anchor id>:<profile id>
    tidewater-connect:2:<account>:<region>:<trust anchor id>:<profile id>:<stack name>

Version 2 says the stack's own name (tidewater-s3, or what the person typed); version 1 is from an older tool, whose
stack was named tidewater. The person downloads the setup file from the console (`setup_file`) and uploads it on AWS's own page
(`upload_address`).

Only `test` reaches AWS in the real thing, and it changes nothing there.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from typing import Any, Protocol

from ..aws_link import STACK_NAME, create_stack
from ..aws_signin import A_REGION, ACCOUNT, AN_ACCOUNT, REGION
from ..plugins.client import PluginError

START = "tidewater-connect:"
NOT_THE_VALUE = "That isn’t the value from AWS. It starts with tidewater-connect. Copy it again from the Outputs tab."
ID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
STACK = "tidewater-s3"      # a new connection's stack, as the tool names it
OLD_STACK = "tidewater"    # the stack of a computer connected before: what a tool that says no name means
_CORE = rf"({AN_ACCOUNT}):({A_REGION}):({ID}):({ID})"
VALUE = re.compile(rf"tidewater-connect:1:{_CORE}")
VALUE_2 = re.compile(rf"tidewater-connect:2:{_CORE}:({STACK_NAME})")
FILE_NAME = "tidewater-s3-setup.yaml"
MAX_FILE = 200_000   # the setup file is a few thousand characters


def stack_in(value: str) -> str:
    """The stack's name a connection value carries (version 2), or the old one."""
    parts = value.split(":")
    if len(parts) == 7 and parts[1] == "2" and re.fullmatch(STACK_NAME, parts[6]):
        return parts[6]
    return OLD_STACK


def upload_page(region: str, stack: str = STACK) -> str:
    """AWS's page for making a stack from an uploaded file, with the stack's name filled in."""
    return create_stack(region, stack)


class ConnectError(Exception):
    """Plain words for the person: a value that cannot be read, or a part of the tool that failed."""

    def __init__(self, plain: str, missing: bool = False, reason: str = "") -> None:
        super().__init__(plain)
        self.plain, self.missing = plain, missing   # missing: a tool from before this call
        self.reason = reason                        # the tool's own word for why; only budget sends one


@dataclass(frozen=True)
class Connection:
    """What a connection value says: the account, the region, the ids of the trust anchor and the profile, and the stack's name."""

    account: str
    region: str
    anchor: str
    profile: str
    stack: str = OLD_STACK


@dataclass(frozen=True)
class Check:
    """One of the three tests: yes or no (None: it could not be tried yet), one sentence, AWS's exact answer when it
    said no, and the tool's own heading for it ("It could open a file"; "" from a tool that sends none)."""

    ok: bool | None
    words: str
    aws: str = ""
    title: str = ""


@dataclass(frozen=True)
class Budget:
    """The budget tidewater-budget as AWS has it now, read by the tool. The addresses are never in its repr."""

    amount: float
    spent: float | None      # None: AWS has not worked it out yet, as right after the budget was made
    points: list[float]
    emails: list[str] = field(repr=False)
    read_at: str


class Connect(Protocol):
    """The calls the step makes of a tool. OverCaller asks the real tool, StandIn makes the answers up."""

    def certificate(self) -> str: ...                      # this computer's CA certificate (PEM); the key stays put
    # key: the step's return key, written into the stack so that its link back can be told from anyone else's
    def upload_address(self, region: str, address: str, certificate: str, key: str) -> str: ...   # AWS's page for the upload; "": none
    # the YAML with the answers in it. account: the one it is for, so that AWS refuses it in any other; None: not known
    def setup_file(self, region: str, address: str, key: str, account: str | None = None, level: str = "") -> str: ...
    def parse(self, value: str) -> Any: ...                # a connection with .account, .region and .stack, or ConnectError
    def test(self, connection: Any) -> list[Any]: ...      # three checks with .ok (None: not tried), .words and .aws
    def save(self, connection: Any) -> None: ...


ROUTES = "/v1/setup/connect/"
TEST_SECONDS = 30.0   # the test signs in to AWS and asks it three things: longer than the caller's usual wait
UNREADABLE = "it answered in a way the console cannot read"
NO_BUDGETS = "{name} can’t read your budget yet. Update it, then try again. Your budget in AWS works without this."
MOST = ("full", "manage")     # the level a setup file has when none is asked for
OTHER_LEVEL = "{name} has no setup file for what you chose. Update it, then try again. Nothing has changed in AWS."
NOBODY = "The console could not ask the tool: no one is signed in for this request."


@dataclass(frozen=True)
class Asked:
    """What the tool read from a connection value. The value itself goes back to the tool for the test and the save."""

    account: str
    region: str
    value: str = field(repr=False, default="")
    stack: str = OLD_STACK


class OverCaller:
    """The calls of Connect, asked of the tool's own service: POST /v1/setup/connect/<call>, JSON in and out, through the
    console's caller, so each call carries the signed header of the owner whose request it is (the same checks as the
    tool's other setup routes). `asked_by` gives the one to use for a request; without it nothing is asked.

    A refusal in the tool's own words (4xx) is passed on as it is; a tool that is down, slow or unreadable is said with
    its name. Nothing sent or answered is logged here, and the value is never put into an error."""

    def __init__(self, caller: Any, registration: dict[str, Any] | None = None, person: dict[str, Any] | None = None,
                 name: str = "The tool") -> None:
        self.caller, self.registration, self.person, self.name = caller, registration, person, name

    def asked_by(self, registration: dict[str, Any] | None, person: dict[str, Any] | None, name: str) -> OverCaller:
        """The same calls, for this tool and this signed-in person."""
        return OverCaller(self.caller, registration, person, name or "The tool")

    def _ask(self, call: str, body: dict[str, Any], timeout: float | None = None) -> dict[str, Any]:
        if self.registration is None or self.person is None:
            raise ConnectError(NOBODY)
        try:
            doc = self.caller.call(self.registration, "POST", ROUTES + call, self.person, body, timeout=timeout)
        except PluginError as e:
            own = 400 <= e.status < 500 and e.details is None   # its own sentence, not the console's words for a code
            missing = e.status == 404 or (e.details or "").startswith("HTTP 405")
            raise ConnectError(e.plain if own else f"{self.name}: {e.plain}", missing, e.reason if own else "") from None
        if not isinstance(doc, dict):
            raise ConnectError(f"{self.name}: {UNREADABLE}")
        return doc

    def _text(self, doc: dict[str, Any], key: str, empty: bool = False) -> str:
        v = doc.get(key, "" if empty else None)
        if not isinstance(v, str) or not (v or empty):
            raise ConnectError(f"{self.name}: {UNREADABLE}")
        return v

    def certificate(self) -> str:
        """This computer's CA certificate, from the tool."""
        return self._text(self._ask("certificate", {}), "certificate")

    def upload_address(self, region: str, address: str, certificate: str, key: str) -> str:
        """AWS's page for the upload, refused when it is any other address; "" from a tool that has none."""
        doc = self._ask("link", {"region": region, "address": address, "certificate": certificate, "return_key": key})
        upload = self._text(doc, "upload", empty=True)   # "": a tool from before the upload
        # It goes into a button: only AWS's own page for this region.
        if upload and not re.fullmatch(re.escape(upload_page(region)[:-len(STACK)]) + STACK_NAME, upload):
            raise ConnectError(f"{self.name}: {UNREADABLE}")
        return upload

    def setup_file(self, region: str, address: str, key: str, account: str | None = None, level: str = "") -> str:
        """The setup file. A tool that does not know the level asked for is refused, as its file would allow more."""
        body: dict[str, Any] = {"region": region, "address": address, "return_key": key, **({"level": level} if level else {})}
        if account is not None:
            body["account"] = account
        doc = self._ask("file", body)
        if level not in ("", *MOST) and doc.get("level") != level:   # a tool that does not know the level gives its widest file
            raise ConnectError(OTHER_LEVEL.format(name=self.name))
        text = self._text(doc, "text")
        if len(text) > MAX_FILE:
            raise ConnectError(f"{self.name}: {UNREADABLE}")
        return text

    def parse(self, value: str) -> Asked:
        """What a connection value says, as the tool reads it."""
        doc = self._ask("parse", {"value": value})
        account, region = doc.get("account"), doc.get("region")
        if not (isinstance(account, str) and ACCOUNT.fullmatch(account) and isinstance(region, str) and REGION.fullmatch(region)):
            raise ConnectError(f"{self.name}: {UNREADABLE}")
        stack = doc.get("stack", stack_in(value))   # the tool's reading; else the name the value itself carries
        if not (isinstance(stack, str) and re.fullmatch(STACK_NAME, stack)):
            raise ConnectError(f"{self.name}: {UNREADABLE}")
        return Asked(account, region, value, stack)

    @staticmethod
    def _of(connection: Any) -> dict[str, Any]:
        return {"value": connection.value}

    def test(self, connection: Any) -> list[Check]:
        """The tool's three tests. This reaches AWS, and changes nothing there."""
        checks = self._ask("test", self._of(connection), TEST_SECONDS).get("checks")
        if not (isinstance(checks, list) and len(checks) == 3 and all(
                isinstance(c, dict) and (c.get("ok") is None or isinstance(c.get("ok"), bool))
                and isinstance(c.get("sentence"), str) and isinstance(c.get("exact", ""), (str, type(None)))
                and isinstance(c.get("title", ""), (str, type(None))) for c in checks)):
            raise ConnectError(f"{self.name}: {UNREADABLE}")
        return [Check(c["ok"], c["sentence"], c.get("exact") or "", c.get("title") or "") for c in checks]

    def save(self, connection: Any) -> None:
        """The tool keeps the connection. Without its clear yes it counts as failed."""
        if self._ask("save", self._of(connection)).get("saved") is not True:
            raise ConnectError(f"{self.name}: {UNREADABLE}")

    def budget(self, fresh: bool = True) -> Budget | None:
        """The budget as AWS has it now, None when there is none. A tool from before this call is said in plain words."""
        try:
            doc = self._ask("budget", {"fresh": fresh})   # fresh: not the answer the tool keeps for some minutes
        except ConnectError as e:
            if e.missing:
                raise ConnectError(NO_BUDGETS.format(name=self.name), missing=True) from None
            raise
        b = doc.get("budget", "missing")
        if b is None:
            return None
        number = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0  # noqa: E731
        if not (isinstance(b, dict) and number(b.get("amount")) and isinstance(b.get("read_at"), str)
                and "spent" in b and (b["spent"] is None or number(b["spent"]))
                and isinstance(b.get("points"), list) and all(number(p) for p in b["points"])
                and isinstance(b.get("emails"), list) and all(isinstance(e, str) for e in b["emails"])):
            raise ConnectError(f"{self.name}: {UNREADABLE}")
        return Budget(b["amount"], b["spent"], b["points"], b["emails"], b["read_at"])


class StandIn:
    """Made-up answers, nothing in AWS. `refuse` makes the tests say no, the way AWS does to a computer it does not know."""

    CERTIFICATE = "-----BEGIN CERTIFICATE-----\nMIIBExampleOnly\n-----END CERTIFICATE-----\n"
    EXACT = "AccessDeniedException: Untrusted certificate. Insufficient certificate"

    def __init__(self, refuse: bool = False) -> None:
        self.refuse = refuse
        self.saved: list[Connection] = []
        self.tested: list[Connection] = []

    def certificate(self) -> str:
        return self.CERTIFICATE

    def upload_address(self, region: str, address: str, certificate: str, key: str) -> str:
        return upload_page(region)

    def setup_file(self, region: str, address: str, key: str, account: str | None = None, level: str = "") -> str:
        values = {"BucketRegion": region, "TidewaterAddress": address, "ComputerCertificate": self.CERTIFICATE, "ReturnKey": key}
        return ("Description: A stand-in for the Tidewater setup file. It makes nothing.\nParameters:\n"
                + "".join(f"  {k}:\n    Type: String\n    Default: {json.dumps(v)}\n" for k, v in values.items())
                + (f"# For account {account} only.\n" if account else "") + (f"# Level {level}.\n" if level else ""))

    def parse(self, value: str) -> Connection:
        found = VALUE.fullmatch(value) or VALUE_2.fullmatch(value)
        if found is None:
            raise ConnectError(NOT_THE_VALUE)
        return Connection(*found.groups())

    def test(self, connection: Connection) -> list[Check]:
        self.tested.append(connection)
        if self.refuse:
            return [Check(False, "AWS answered, but it didn’t accept this computer.", self.EXACT),
                    Check(False, "Not tried, because this computer couldn’t sign in."),
                    Check(False, "Not tried, because this computer couldn’t sign in.")]
        return [Check(True, "Without your password, and without you."), Check(True, "There are none yet."),
                Check(True, "That’s the proof that your files stay yours.")]

    def save(self, connection: Connection) -> None:
        self.saved.append(connection)
