"""Where a button sends a person to work in an AWS account. The one place that builds these addresses, in the setup and in Settings.

    POST /api/v1/setup/aws-link  {page, region, stack, account}     (the route is in setup_choices/api.py, for an admin only; it changes nothing)
        {v, kind, open, page, portal}

page is one of the pages of AWS this console knows (PAGES, PLAIN), or "tool" with the address a tool sent for one of its steps (`to`), which
must be a page of AWS's own console (CONSOLE) and nothing else. account is the number of the connection the page
is about: a tool that is on, or what the person gave. Without one it is left out. The address of the person's AWS sign-in page is the kept
one (setup_choices/kept.py), looked at again here.

    kind     both      the sign-in page and the number: `open` leads through the sign-in page into that account, and on to the page
             portal    the sign-in page, and no way straight on: it is opened first (`portal`), then AWS's page
             number, none     no sign-in page: `open` is AWS's page itself
    page     AWS's page itself, for whoever signs in another way

The way straight on is in AWS's guide ("shortcut links") for NAME.awsapps.com/start and ssoins-ID.portal.REGION.app.aws. The older
ssoins-ID.REGION.portal.amazonaws.com is not in it, so that one counts as "portal". Nothing here asks AWS anything.
"""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import quote

from .aws_signin import ACCOUNT, REGION

PAGES = ("create-stack", "stacks")
STACK_NAME = r"[A-Za-z][A-Za-z0-9-]{0,127}"   # what AWS takes as a stack's name: a letter, then letters, digits and hyphens
STACK = re.compile(STACK_NAME)
HOST_NAME = r"(?!xn--)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
IN = r"(?!cn-)[a-z]{2}-[a-z]{2,12}-[0-9]"   # narrower than aws_signin.REGION: only what a sign-in page's address or the setup's own list holds
STRAIGHT = re.compile(rf"https://(?:{HOST_NAME}\.awsapps\.com/start|ssoins-[0-9a-z]{{8,32}}\.portal\.{IN}\.app\.aws/)")
OLDER = re.compile(rf"https://ssoins-[0-9a-z]{{8,32}}\.{IN}\.portal\.amazonaws\.com/")
# The only address of the budgets in AWS's guide; Budgets is in the menu there.
BUDGETS = "https://console.aws.amazon.com/cost-management/"
# Pages without a region or a stack in them. "tags" is not in AWS's guide.
# web/src/pages/setup/aws/way.ts has the same list, for who may not ask here.
PLAIN = {
    "budgets": BUDGETS,
    "tags": "https://us-east-1.console.aws.amazon.com/billing/home#/tags",
    "costs": "https://console.aws.amazon.com/costmanagement/",
    "compute-optimizer": "https://console.aws.amazon.com/compute-optimizer/",
    "identity-center": "https://console.aws.amazon.com/singlesignon/",
}
# A tool's own address: https, AWS's console or one of its regions, no name or port in it, only plain visible letters and no backslash.
CONSOLE = re.compile(r"https://(?:[a-z0-9-]+\.)*console\.aws\.amazon\.com(?:[/?#][\x21-\x5b\x5d-\x7e]*)?")
LONGEST = 2000


def is_portal(address: str) -> bool:
    """Whether it is the address of an AWS sign-in page (the access portal), as AWS writes them and with nothing after it."""
    return STRAIGHT.fullmatch(address) is not None or OLDER.fullmatch(address) is not None


def _stacks(region: str) -> str:
    return f"https://{region}.console.aws.amazon.com/cloudformation/home?region={region}#/stacks"


def create_stack(region: str, stack: str) -> str:
    """AWS's page for making a stack from an uploaded file, with the stack's name filled in."""
    return f"{_stacks(region)}/create/template?stackName={stack}"


def stack_list(region: str, stack: str) -> str:
    """AWS's list of stacks with this one in it."""
    return f"{_stacks(region)}?filteringText={stack}"


def page_of(page: str, region: str = "", stack: str = "", to: str = "") -> str:
    """The address of a page. ValueError, with the part's name, when a part is not what AWS writes."""
    if page == "tool":
        if len(to) > LONGEST or not CONSOLE.fullmatch(to):
            raise ValueError("to")
        return to
    if page in PLAIN:
        return PLAIN[page]
    if page not in PAGES:
        raise ValueError("page")
    if not REGION.fullmatch(region):
        raise ValueError("region")
    if not STACK.fullmatch(stack):
        raise ValueError("stack")
    return create_stack(region, stack) if page == "create-stack" else stack_list(region, stack)


def link(page: str, region: str = "", stack: str = "", account: str = "", portal: str = "", to: str = "") -> dict[str, Any]:
    """The answer of the route, without v. account and portal may be ""; a portal that is not one of AWS's counts as none."""
    if account and not ACCOUNT.fullmatch(account):
        raise ValueError("account")
    to = page_of(page, region, stack, to)
    straight = STRAIGHT.fullmatch(portal) is not None
    if not straight and not OLDER.fullmatch(portal):
        return {"kind": "number" if account else "none", "open": to, "page": to, "portal": ""}
    if not (straight and account):
        return {"kind": "portal", "open": to, "page": to, "portal": portal}
    way = f"{portal.rstrip('/')}/#/console?account_id={account}&destination={quote(to, safe='')}"
    return {"kind": "both", "open": way, "page": to, "portal": portal}
