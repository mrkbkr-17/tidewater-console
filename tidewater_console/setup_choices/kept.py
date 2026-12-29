"""Where the person is in the setup, so that it carries on in any browser: kept beside the choices, in the state folder (setup-place.json).

    left     the page of the tools' part that was left with "Finish later"
    fits     how the person signs in to AWS today: through IAM Identity Center ("have"), or with an email address ("alone")
    page     the page of the sign-in part they were on
    apart    where a separate account is being made
    link     the address of their AWS sign-in page, the access portal
    signin   the address of one account's own sign-in page, when that is what they gave
    way      which account they want Tidewater to manage: one they have, a new one, or they have no AWS yet
    region   the region every tool uses
    main     the number of the account that has IAM Identity Center; the one Tidewater manages is in aws-account.json
    part     AWS sign-in in the first setup: "now" (on its way) or "later" (put off)
    budget   the tool after which the question about a budget was asked

A file of its own: whether setup-tools.json is there says something about the setup itself (firstrun/web.py). Owner-only, written in one step.
Each value is one of a few words or matches a narrow pattern, so no password, code or key fits in. Nothing here decides
what a person may do: it only says which page comes next.
"""

from __future__ import annotations

import logging
import re
import threading
from pathlib import Path
from typing import Any, Callable

from ..aws_link import ACCOUNT, HOST_NAME, IN, is_portal
from ..firstrun import state
from ..tool_steps.progress import NOT_SAVED, ProgressError

log = logging.getLogger("tidewater_console.setup_choices")
FILE = "setup-place.json"
LEFT = re.compile(r"/first-run(?:\?step=[A-Za-z0-9_-]{1,64}/(?:aws-connect|turn-on)(?:#paste)?|#on)")
PAGES = ("how", "main", "turn-on", "user", "add", "maps", "group", "assign", "test")
SIGNIN = re.compile(rf"https://{HOST_NAME}\.signin\.aws\.amazon\.com/console")


def one_of(*words: str) -> Callable[[str], bool]:
    """A test that takes only these words."""
    return lambda v: v in words


def like(pattern: "re.Pattern[str]") -> Callable[[str], bool]:
    """A test that takes only text the whole pattern fits."""
    return lambda v: pattern.fullmatch(v) is not None


FIELDS: dict[str, Callable[[str], bool]] = {
    "left": like(LEFT), "fits": one_of("have", "alone"), "page": one_of(*PAGES), "apart": one_of("tools"),
    "link": is_portal,   # the same three hosts as portalAddress in web/src/pages/sign-in/state.ts, as that builds them
    "signin": like(SIGNIN), "way": one_of("have", "new", "none"), "region": like(re.compile(IN)),
    "main": like(ACCOUNT), "part": one_of("now", "later"), "budget": like(re.compile(r"[A-Za-z0-9_-]{1,64}"))}


def good(k: Any, v: Any) -> bool:
    """Whether this value may be kept under this name."""
    return k in FIELDS and isinstance(v, str) and FIELDS[k](v)


class Kept:
    """The file with the page the person is on, read and written whole."""

    def __init__(self, folder: Path) -> None:
        self.path = Path(folder).expanduser() / FILE
        self.lock = threading.Lock()
        self.on_change: Callable[[], None] = lambda: None   # app.py: the address may be new

    def read(self) -> dict[str, str] | None:
        """None: nothing was ever kept here, so a browser may still have it from an older console. A file that can't be read is as nothing."""
        try:
            doc = state.read(self.path)
        except state.StateError:
            log.warning("setup: the page that was left could not be read")
            return {}
        return None if doc is None else {k: v for k, v in doc.items() if good(k, v)}

    def follow_address(self, address: str) -> None:
        """An admin changed the address of the AWS sign-in page in Settings, or removed it (""). A company's own address is none that the
        buttons can use, so what they had stays."""
        link = next((a for a in (address, address + "/") if good("link", a)), None)    # Settings keeps a regional one without its last /
        if link or not address:
            self.change({"link": link})

    def change(self, body: dict[str, Any]) -> dict[str, str]:
        """Each field sent takes the place of what was kept; null takes it away. ValueError with the field's name: nothing was changed."""
        for k, v in body.items():
            if k not in FIELDS or (v is not None and not good(k, v)):
                raise ValueError(str(k)[:40])
        with self.lock:
            now = {k: v for k, v in {**(self.read() or {}), **body}.items() if v is not None}
            try:
                state.folder(self.path.parent)
                state.write(self.path, {**now, "v": 1})
            except OSError as e:
                log.warning("setup: the page that was left could not be saved (%s)", type(e).__name__)
                raise ProgressError(NOT_SAVED) from e
        self.on_change()
        return now
