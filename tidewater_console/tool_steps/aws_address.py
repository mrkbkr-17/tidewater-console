"""The AWS sign-in address a person types (the AWS access portal URL), checked before any sign-in starts.

    check(raw, unsure_before="") -> Checked(address, problem, cleared, unsure, region)

- https only; anything after /start is cut off (an awsapps.com address ends in /start).
- An access key pasted in by mistake is cleared, never kept: AKIA or ASIA and 16 more letters or digits, or a
  40-character secret-like string.
- The newer addresses hold their region (<id>.<region>.portal.amazonaws.com, <id>.portal.<region>.app.aws): it is read
  from there. An awsapps.com address does not, so the person picks the region of their sign-in page.
- An address of no known shape is warned about once; pressing again with the same address accepts it.

Any domain can therefore be accepted. That is safe only because the address is never called: the sign-in calls only AWS's
own endpoints, built from the region (aws_signin.DeviceSignIn: oidc.<region>.amazonaws.com and
portal.sso.<region>.amazonaws.com); the address is sent to AWS as a value, nothing more.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlsplit

from ..aws_signin import A_REGION, REGION
from .connect_step import REGIONS

# The regions offered for the sign-in page (IAM Identity Center), with the words shown beside them.
SIGNIN_REGIONS = {r: REGIONS[r] for r in (
    "us-east-1", "us-east-2", "us-west-1", "us-west-2", "ca-central-1", "sa-east-1", "eu-west-1", "eu-west-2", "eu-west-3",
    "eu-central-1", "eu-north-1", "ap-south-1", "ap-southeast-1", "ap-southeast-2", "ap-northeast-1", "ap-northeast-2")}

ACCESS_KEY = re.compile(r"(AKIA|ASIA)[A-Z0-9]{16}")
SECRET_LIKE = re.compile(r"[A-Za-z0-9/+=]{40}")
IN_OLD = re.compile(rf"\.({A_REGION})\.portal\.amazonaws\.com$", re.IGNORECASE)
IN_NEW = re.compile(rf"\.portal\.({A_REGION})\.app\.aws$", re.IGNORECASE)
MAX = 300

# The words the pages show for each problem.
FIRST = "Paste your AWS sign-in address first."
KEY = ("That looks like an access key, so we cleared it. Tidewater never needs one. Paste the address of your sign-in "
       "page instead.")
EMAIL = "That’s an email address. We need the web address of the page where you sign in to AWS."
PLAIN_HTTP = "The address has to start with https://. Copy it again from your browser."
NOT_ADDRESS = "That isn’t a web address. It should look like https://example.awsapps.com/start."
ONE_ACCOUNT = ("That’s the sign-in page for a single AWS account. Tidewater needs your IAM Identity Center address, "
               "which is a different page.")
CONSOLE = "That’s the AWS console, which has the same address for everyone. We need the page you sign in on before you get there."
ISSUER = "That’s the Issuer URL. On the same AWS page, copy the line called AWS access portal URL instead."
AMAZON = "That’s one of Amazon’s public pages. We need your company’s own AWS sign-in page."
UNKNOWN = ("We don’t recognize this address. If your company has its own address for AWS sign-in, that’s fine: press "
           "Get a sign-in code again. If not, use the help below.")
PICK_REGION = "Pick the region of your sign-in page."


@dataclass(frozen=True)
class Checked:
    """What check found out about an address."""

    address: str           # what the field shows now (cleaned when good; "" when a key was cleared)
    problem: str = ""      # plain words; empty when the address can be used
    cleared: bool = False  # a key was pasted and taken out
    unsure: bool = False   # an address of no known shape, warned about once
    region: str = ""       # the region the address holds, when it holds one

    @property
    def ok(self) -> bool:
        """Whether the address can be used."""
        return not self.problem


def region_in(host: str) -> str:
    """The region in the name of one of the newer addresses, "" when it holds none."""
    m = IN_OLD.search(host) or IN_NEW.search(host)
    return m.group(1).lower() if m else ""


def looks_like_key(text: str) -> bool:
    """Whether the text has an AWS access key in it, or is as a whole shaped like a secret one."""
    return bool(ACCESS_KEY.search(text)) or bool(SECRET_LIKE.fullmatch(text))


def check(raw: str, unsure_before: str = "") -> Checked:
    """raw: what was typed. unsure_before: the address warned about on the last press (accepted when the same)."""
    a = (raw or "").strip()[:MAX]
    if not a:
        return Checked("", FIRST)
    if looks_like_key(a):
        return Checked("", KEY, cleared=True)
    if re.fullmatch(r"[^/\s]+@[^/\s]+", a):
        return Checked(a, EMAIL)
    if re.match(r"http://", a, re.IGNORECASE):
        return Checked(a, PLAIN_HTTP)
    if not re.match(r"https://", a, re.IGNORECASE):
        a = "https://" + a
    try:
        u = urlsplit(a)
        host = (u.hostname or "").lower()
        u.port  # noqa: B018  (a port that is not one)
    except ValueError:
        return Checked(raw.strip()[:MAX], NOT_ADDRESS)
    # A browser ends the host at a backslash, so "https://a.example\.awsapps.com" would open a.example.
    if "." not in host or re.search(r"[^\w.-]", host) or u.username or u.password or any(c.isspace() for c in a):
        return Checked(raw.strip()[:MAX], NOT_ADDRESS)
    if re.search(r"(^|\.)signin\.(aws\.amazon\.com|aws)$", host):
        return Checked(a, ONE_ACCOUNT)
    if re.search(r"(^|\.)console\.aws\.amazon\.com$", host):
        return Checked(a, CONSOLE)
    if host == "identitycenter.amazonaws.com":
        return Checked(a, ISSUER)
    if re.search(r"(^|\.)(aws\.)?amazon\.com$", host):
        return Checked(a, AMAZON)
    if host.endswith(".awsapps.com"):
        return Checked(f"https://{host}/start")
    region = region_in(host)
    if region:
        return Checked(f"https://{host}", region=region)
    cut = a.split("/start", 1)[0] + "/start" if "/start" in a else a
    if cut == unsure_before:
        return Checked(cut)
    return Checked(cut, UNKNOWN, unsure=True)


def signin_region(checked: Checked, picked: str) -> tuple[str, str]:
    """(the sign-in region, a problem): the address's own region wins; else the one picked, which must be a region."""
    if checked.region:
        return checked.region, ""
    picked = (picked or "").strip()
    if not REGION.fullmatch(picked):
        return "", PICK_REGION
    return picked, ""
