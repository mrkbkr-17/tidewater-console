"""SAML 2.0 for the identity-center sign-in provider (docs/sign-in.md).

The console is a customer managed SAML 2.0 application. It sends people to the identity
provider with an AuthnRequest (HTTP-Redirect binding) and checks the signed response that comes
back (HTTP-POST binding). Standard SAML only: any SAML identity provider works the same way.

Checks, in order (a failure names the reason, never the assertion):

- the XML parses safely (no entities, no network) and has exactly one assertion, not encrypted;
- the signature verifies against the identity provider's certificate set in the settings, and
  only the signed part is read from then on (signature wrapping cannot add claims);
- issuer, audience (this console), recipient (this console's sign-in address), bearer method;
- NotBefore / NotOnOrAfter on the conditions and the subject confirmation, with a small skew;
- InResponseTo names an outstanding sign-in request (or none, from the access portal tile);
- the assertion ID has not been seen before (replay).

Library: signxml (Apache 2.0) on lxml (BSD) and cryptography (Apache 2.0 or BSD).
"""

from __future__ import annotations

import base64
import re
import secrets
import zlib
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Callable
from urllib.parse import urlencode

from lxml import etree

NS = {"samlp": "urn:oasis:names:tc:SAML:2.0:protocol", "saml": "urn:oasis:names:tc:SAML:2.0:assertion",
      "ds": "http://www.w3.org/2000/09/xmldsig#"}
SUCCESS = "urn:oasis:names:tc:SAML:2.0:status:Success"
BEARER = "urn:oasis:names:tc:SAML:2.0:cm:bearer"
MAX_RESPONSE = 256 * 1024
MAX_GROUPS = 500  # kept of one sign-in's groups
MAX_NAME = 256  # of a person's ID and of a group, as people.py keeps them; a longer ID is refused, a longer group left out

NOT_STARTED = "This sign-in wasn’t started here. Sign in again."  # an answer to no request this console knows, wherever it is found out

ALREADY_USED = "This sign-in response was already used. Sign in again."


class SamlRefused(Exception):
    """The response is refused. `reason` is a short code for the logs; the message is safe to show."""

    def __init__(self, reason: str, message: str) -> None:
        super().__init__(message)
        self.reason = reason


@dataclass(frozen=True)
class SamlSettings:
    """Both ends of the SAML sign-in, and the names under which the person's details may arrive."""

    sp_entity_id: str
    acs_url: str
    idp_entity_id: str
    idp_sso_url: str
    idp_cert: str                   # PEM text
    clock_skew_seconds: int = 120
    allow_idp_initiated: bool = True
    attr_directory_id: str = ""     # empty: the subject's NameID is the fixed user ID
    attr_email: tuple[str, ...] = ("email", "Email", "mail",
                                   "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress")
    attr_name: tuple[str, ...] = ("name", "displayName", "Name",
                                  "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name")
    attr_groups: tuple[str, ...] = ("groups", "Groups", "memberOf",
                                    "http://schemas.xmlsoap.org/claims/Group")
    attr_username: tuple[str, ...] = ("username",)  # the sign-in name; only for End user services (docs/console-plugins.md)


@dataclass(frozen=True)
class SamlIdentity:
    """What a checked answer says of the person, and what is needed to take it only once."""

    directory_id: str
    email: str
    name: str
    groups: tuple[str, ...]
    groups_sent: bool               # False: the assertion carried no group attribute at all
    session_not_on_or_after: datetime | None
    in_response_to: str | None
    assertion_id: str
    not_on_or_after: datetime
    username: str = ""              # empty: AWS did not send one that can be used


# What a sign-in name may hold: what AWS takes in a role session's name, which is what the rules match it with. Any other
# (a * or a :, a space, too long) counts as not sent: cut or changed, it could be another person's.
USERNAME = re.compile(r"[A-Za-z0-9_+=,.@-]{1,128}")


def new_request_id() -> str:
    """A new ID for a sign-in request, which nobody can guess."""
    # SAML IDs must not start with a digit.
    return "tw_" + secrets.token_hex(20)


def authn_request_url(s: SamlSettings, request_id: str, relay_state: str, now: datetime,
                      force: bool = False) -> str:
    """The identity provider's sign-in address with a deflated AuthnRequest (HTTP-Redirect)."""
    # Not stamp.utc, which takes seconds: this module works with datetimes throughout and loads nothing else of the console.
    issue = now.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    force_attr = ' ForceAuthn="true"' if force else ""
    req = (
        f'<samlp:AuthnRequest xmlns:samlp="{NS["samlp"]}" xmlns:saml="{NS["saml"]}" ID="{request_id}" '
        f'Version="2.0" IssueInstant="{issue}" Destination="{_xml(s.idp_sso_url)}" '
        f'AssertionConsumerServiceURL="{_xml(s.acs_url)}" '
        f'ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"{force_attr}>'
        f"<saml:Issuer>{_xml(s.sp_entity_id)}</saml:Issuer></samlp:AuthnRequest>"
    )
    co = zlib.compressobj(9, zlib.DEFLATED, -15)
    deflated = co.compress(req.encode()) + co.flush()
    sep = "&" if "?" in s.idp_sso_url else "?"
    return s.idp_sso_url + sep + urlencode({"SAMLRequest": base64.b64encode(deflated).decode(),
                                            "RelayState": relay_state})


def _xml(text: str) -> str:
    return (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;"))


def _time(text: str | None, what: str) -> datetime | None:
    if not text:
        return None
    t = text.strip()
    try:
        if t.endswith("Z"):
            t = t[:-1] + "+00:00"
        value = datetime.fromisoformat(t)
    except ValueError:
        raise SamlRefused("bad_time", f"The sign-in response has an unreadable {what} time.") from None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _parse(raw: bytes) -> etree._Element:
    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False, huge_tree=False,
                             remove_comments=True)
    try:
        root = etree.fromstring(raw, parser)
    except etree.XMLSyntaxError:
        raise SamlRefused("bad_xml", "The sign-in response could not be read.") from None
    if root.getroottree().docinfo.doctype:
        raise SamlRefused("bad_xml", "The sign-in response could not be read.")
    return root


def check_response(saml_response_b64: str, s: SamlSettings, now: datetime,
                   outstanding: Callable[[str], bool], seen_before: Callable[[str], bool]) -> SamlIdentity:
    """Check a SAMLResponse form value. `outstanding(id)` says whether InResponseTo names a live
    sign-in request; `seen_before(id)` whether an assertion ID was already accepted.

    Raises SamlRefused. Neither the response nor any value from it is ever logged."""
    if not saml_response_b64 or len(saml_response_b64) > MAX_RESPONSE:
        raise SamlRefused("missing", "There was no sign-in response.")
    try:
        raw = base64.b64decode(saml_response_b64, validate=False)
    except (ValueError, TypeError):
        raise SamlRefused("bad_xml", "The sign-in response could not be read.") from None
    root = _parse(raw)
    if root.tag != f"{{{NS['samlp']}}}Response":
        raise SamlRefused("bad_xml", "The sign-in response is not a SAML response.")
    if root.find("saml:EncryptedAssertion", NS) is not None:
        raise SamlRefused("encrypted", "Encrypted assertions are not offered yet: switch encryption off for this application.")
    status = root.find("samlp:Status/samlp:StatusCode", NS)
    if status is None or status.get("Value") != SUCCESS:
        raise SamlRefused("not_success", "The identity provider did not sign you in.")
    if len(root.findall(".//saml:Assertion", NS)) != 1 or root.find("saml:Assertion", NS) is None:
        raise SamlRefused("bad_xml", "The sign-in response must hold exactly one assertion.")

    assertion = _verified_assertion(raw, root, s)
    skew = timedelta(seconds=s.clock_skew_seconds)

    issuer = (assertion.findtext("saml:Issuer", namespaces=NS) or "").strip()
    if issuer != s.idp_entity_id:
        raise SamlRefused("wrong_issuer", "The sign-in response came from an identity provider this console does not trust.")
    assertion_id = assertion.get("ID") or ""
    if not assertion_id:
        raise SamlRefused("bad_xml", "The assertion has no ID.")

    cond = assertion.find("saml:Conditions", NS)
    if cond is None:
        raise SamlRefused("bad_xml", "The assertion has no conditions.")
    nb = _time(cond.get("NotBefore"), "start")
    noa = _time(cond.get("NotOnOrAfter"), "end")
    if noa is None:
        raise SamlRefused("bad_xml", "The assertion has no end time.")
    if nb is not None and now + skew < nb:
        raise SamlRefused("not_yet_valid", "The sign-in response is not valid yet. Check the clock and try again.")
    if now - skew >= noa:
        raise SamlRefused("expired", "The sign-in response has expired. Sign in again.")
    audiences = [a.text.strip() for a in cond.findall("saml:AudienceRestriction/saml:Audience", NS) if a.text]
    if s.sp_entity_id not in audiences:
        raise SamlRefused("wrong_audience", "The sign-in response was meant for another application.")

    subject = assertion.find("saml:Subject", NS)
    name_id = subject.find("saml:NameID", NS) if subject is not None else None
    confirmations = subject.findall("saml:SubjectConfirmation", NS) if subject is not None else []
    in_response_to: str | None = None
    ok = False
    for sc in confirmations:
        if sc.get("Method") != BEARER:
            continue
        data = sc.find("saml:SubjectConfirmationData", NS)
        if data is None:
            continue
        if data.get("Recipient") != s.acs_url:
            raise SamlRefused("wrong_recipient", "The sign-in response was sent to another address.")
        sc_noa = _time(data.get("NotOnOrAfter"), "confirmation end")
        if sc_noa is None or now - skew >= sc_noa:
            raise SamlRefused("expired", "The sign-in response has expired. Sign in again.")
        in_response_to = data.get("InResponseTo") or None
        noa = min(noa, sc_noa)
        ok = True
        break
    if not ok:
        raise SamlRefused("bad_xml", "The assertion has no bearer confirmation.")
    if in_response_to is None:
        if not s.allow_idp_initiated:
            raise SamlRefused("unsolicited", "Start sign-in from the console's address.")
    elif not outstanding(in_response_to):
        raise SamlRefused("unknown_request", NOT_STARTED)
    if seen_before(assertion_id):
        raise SamlRefused("replayed", ALREADY_USED)

    authn = assertion.find("saml:AuthnStatement", NS)
    if authn is None:
        raise SamlRefused("bad_xml", "The assertion has no sign-in statement.")
    if _time(authn.get("AuthnInstant"), "sign-in") is None:
        raise SamlRefused("bad_xml", "The assertion has no sign-in time.")
    session_end = _time(authn.get("SessionNotOnOrAfter"), "session end")

    attrs = _attributes(assertion)
    directory_id = (attrs.get(s.attr_directory_id, [""])[0] if s.attr_directory_id
                    else (name_id.text.strip() if name_id is not None and name_id.text else ""))
    if not directory_id or len(directory_id) > MAX_NAME:  # never cut: two long IDs that begin alike would be one person
        raise SamlRefused("no_user_id", "The sign-in response does not name the person.")
    email = _first(attrs, s.attr_email)
    if not email and name_id is not None and "emailAddress" in (name_id.get("Format") or ""):
        email = (name_id.text or "").strip()
    name = _first(attrs, s.attr_name) or (email.split("@")[0] if email else "")
    usernames = {v for a in s.attr_username for v in attrs.get(a, [])}  # two different names: neither is used
    username = usernames.pop() if len(usernames) == 1 else ""
    groups_sent = any(a in attrs for a in s.attr_groups)
    groups: list[str] = []
    for a in s.attr_groups:
        groups += attrs.get(a, [])

    return SamlIdentity(directory_id=directory_id, email=email[:254], name=name[:120],
                        groups=tuple(dict.fromkeys(g for g in groups if g and len(g) <= MAX_NAME))[:MAX_GROUPS], groups_sent=groups_sent,
                        session_not_on_or_after=session_end,
                        in_response_to=in_response_to, assertion_id=assertion_id[:200], not_on_or_after=noa,
                        username=username if USERNAME.fullmatch(username) else "")


# The one sentence for a person ID that is not AWS's own (the test sign-in, and switching the sign-in on).
NOT_AWS_ID = ("AWS sent an email address or a name instead of its own ID for you: in AWS, change the first attribute mapping, "
              "Subject, to ${user:subject}, then test again.")


# Why a test of the sign-in failed, as the page "The test didn't work" tells it (page-words.json, "failed"). It follows from the code of
# the refusal alone, never from anything in the answer. A code that is not named here is "other".
WHY_FAILED = {"wrong_audience": "address", "wrong_recipient": "address", "not_aws_id": "subject", "no_user_id": "subject",
              "no_groups": "groups", "wrong_issuer": "file", "bad_signature": "file", "unsigned": "file", "no_cert": "file",
              "no_draft": "file", "draft_replaced": "file", "expired": "time", "not_yet_valid": "time", "unknown_request": "time",
              "replayed": "time", "unsolicited": "time", "not_in_group": "not_in_group"}
REASONS = ("address", "subject", "groups", "file", "time", "other", "not_in_group")  # the last only from "Test it again": the group is picked after the first test


def not_aws_id(person_id: str, name: str = "", email: str = "", groups: tuple[str, ...] | list[str] = ()) -> bool:
    """Clearly not what ${user:subject} sends: an email address or a user name (it can pass to somebody else later), or one of the
    other mappings' values. AWS does not promise what its own ID looks like, so nothing else is refused."""
    pid = person_id.strip().casefold()
    others = {v.strip().casefold() for v in (name, email, email.split("@")[0], *groups)} - {""}
    return "@" in pid or "\\" in pid or any(ch.isspace() for ch in pid) or pid in others


def _first(attrs: dict[str, list[str]], names: tuple[str, ...]) -> str:
    for n in names:
        if attrs.get(n):
            return attrs[n][0]
    return ""


def _attributes(assertion: etree._Element) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for a in assertion.findall("saml:AttributeStatement/saml:Attribute", NS):
        name = a.get("Name") or ""
        vals = [(v.text or "").strip() for v in a.findall("saml:AttributeValue", NS)]
        out.setdefault(name, []).extend(v for v in vals if v)
    return out


def _verified_assertion(raw: bytes, root: etree._Element, s: SamlSettings) -> etree._Element:
    """Verify the signature (on the response or on the assertion) and return the signed assertion."""
    from signxml import XMLVerifier  # loaded only here

    cert = s.idp_cert
    if not cert:
        raise SamlRefused("no_cert", "Sign-in is not set up: the identity provider's certificate is missing.")
    response_sig = root.find("ds:Signature", NS)
    assertion = root.find("saml:Assertion", NS)
    assertion_sig = assertion.find("ds:Signature", NS)
    target = root if response_sig is not None else assertion if assertion_sig is not None else None
    if target is None:
        raise SamlRefused("unsigned", "The sign-in response is not signed.")
    try:
        result = XMLVerifier().verify(target, x509_cert=cert, expect_references=1)
    except Exception:  # noqa: BLE001  (whatever a made-up signature trips over in the library, it is refused, in words)
        raise SamlRefused("bad_signature", "The sign-in response’s signature does not check out.") from None
    signed = result.signed_xml
    if signed is None:
        raise SamlRefused("bad_signature", "The sign-in response’s signature does not check out.")
    if signed.tag == f"{{{NS['saml']}}}Assertion":
        return signed
    if signed.tag == f"{{{NS['samlp']}}}Response":
        found = signed.findall("saml:Assertion", NS)
        if len(found) != 1:
            raise SamlRefused("bad_xml", "The sign-in response must hold exactly one assertion.")
        return found[0]
    raise SamlRefused("bad_signature", "The signature does not cover the assertion.")
