"""IAM Identity Center set up from the console (beside the owner's own sign-in, which stays).

1. The console offers its SAML metadata as a file (sp_metadata): its entity ID and sign-in answer address, both built
   from the console's address at that moment, which is then kept: AWS can only send people back to that address. While
   the sign-in is not on, a new download takes the address of that moment again (take_base).
2. The person uploads IAM Identity Center's metadata file. It is read safely (parse_idp_metadata): at most 256 KB, no
   DTD, no entities, nothing fetched; the issuer, the sign-in address (https), the sign-out address and the signing
   certificate are taken from it. Stored as a draft; nothing changes for anyone yet.
3. "Save and test" signs in once through the draft. The answer is checked as every sign-in is (signin/saml.py) but
   signs no one in: the person (their AWS person ID too) and the groups it names are kept and shown.
4. The person says which of those groups is for admins and, if they like, which AWS group is for users. Only then the
   draft becomes the active sign-in, and people can choose "Sign in with AWS". The groups are written in one go with it,
   as `access` (signin/groups.py): the sign-in never stands beside the groups of an earlier one.

A file from an older console has one group and no `access`. Sign in with AWS then stays off and the owner sets it up again:
nobody becomes an admin by an update. An older console finds no group in a file of today and keeps it off too.

identity-center.json in the state folder holds it (owner-only). Settings in settings.toml (TIDEWATER_CONSOLE_SAML_*)
win over it: a console set up by hand is not changed from the page.
"""

from __future__ import annotations

import base64
import json
import re
import threading
import time
from pathlib import Path
from typing import Any, Callable

from cryptography import x509
from cryptography.hazmat.primitives import serialization
from lxml import etree

from ..settings import group_key
from ..signin import groups as two_groups
from ..signin.providers import SignInRule
from ..signin.saml import NOT_AWS_ID, NS as SAML_NS, REASONS, WHY_FAILED, SamlSettings, _xml, not_aws_id
from ..aws_signin import A_REGION, AN_ACCOUNT
from ..tool_steps.connect_step import REGIONS
from . import state

FILE = "identity-center.json"
MAX_METADATA = 256 * 1024
TOO_LARGE = "That file is empty or too large to be Identity Center's metadata file."
MD = "urn:oasis:names:tc:SAML:2.0:metadata"
NS = {"md": MD, "ds": SAML_NS["ds"]}
REDIRECT = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
POST = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST"
BASE = re.compile(r"https://[A-Za-z0-9.\-\[\]:]{1,253}")
AWS_ISSUER = re.compile(r"https://portal\.sso\.[a-z]{2}[a-z0-9-]{2,30}\.amazonaws\.com/saml/metadata/([A-Za-z0-9+/_-]{16,400})={0,2}")
NOT_A_GROUP_ID = ("That isn’t a Group ID. It has parts with dashes between them, like 1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809. "
                  "Copy it again from the group’s page in AWS.")
NOT_A_GROUP_NAME = "Type the group’s name, not its ID."
ONE_GROUP = "Sign in with AWS is off. Set it up again."
SAME_GROUP = "This is the group for admins. Paste the ID of the group for other people."
SAME_USERS = "This is the group for other people. Paste the ID of the group for admins."
KEPT = {two_groups.ADMINS: "own_group", two_groups.USERS: "users_group"}  # where the draft has what was typed for each
REGION_IN = re.compile(rf"https://portal\.sso\.({A_REGION})\.amazonaws\.com/saml/\S+")
ACCOUNT_IN = re.compile(f"({AN_ACCOUNT})_ins-".encode())


class MetadataRefused(Exception):
    """What is wrong with an uploaded file, or a step taken out of order, in words the page shows."""


def sp_ids(base: str) -> tuple[str, str]:
    """The console's entity ID and its sign-in answer address (ACS) at this address."""
    return f"{base}/signin/saml", f"{base}/signin/saml/acs"


def sp_metadata(base: str) -> str:
    """The file to upload at AWS, which tells IAM Identity Center where to send its answers."""
    entity, acs = sp_ids(base)
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<md:EntityDescriptor xmlns:md="{MD}" entityID="{_xml(entity)}">'
            f'<md:SPSSODescriptor AuthnRequestsSigned="false" WantAssertionsSigned="true" '
            f'protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol">'
            f"<md:NameIDFormat>urn:oasis:names:tc:SAML:2.0:nameid-format:persistent</md:NameIDFormat>"
            f'<md:AssertionConsumerService Binding="{POST}" Location="{_xml(acs)}" index="0" isDefault="true"/>'
            f"</md:SPSSODescriptor></md:EntityDescriptor>\n")


def check_base(base: str) -> str:
    """The console's address without a slash at the end, or MetadataRefused: AWS sends people back over https only."""
    base = base.rstrip("/")
    if not BASE.fullmatch(base):
        raise MetadataRefused("Identity Center needs the console on an https address.")
    return base


def _https(value: str | None) -> str:
    v = (value or "").strip()
    return v if v.startswith("https://") and len(v) <= 2000 and not any(ch.isspace() for ch in v) else ""


def account_in(issuer: str) -> str | None:
    """The AWS account an IAM Identity Center file seems to come from. The last part of its issuer address, decoded (base64),
    often starts with the account number and "_ins-". AWS does not document this, so it is a hint to show and never a reason
    to refuse or allow anything; whatever looks different gives None."""
    found = AWS_ISSUER.fullmatch(issuer)
    if found is None:
        return None
    text = found[1].replace("-", "+").replace("_", "/")
    try:
        plain = base64.b64decode(text + "=" * (-len(text) % 4), validate=True)
    except ValueError:
        return None
    start = ACCOUNT_IN.match(plain)
    return start[1].decode() if start else None


def region_of(part: dict[str, Any]) -> str:
    """The region IAM Identity Center is in, as its file says: in the sign-in address and in the issuer. "" when neither names one or
    they name two, or one that is not a region of AWS. It says nothing about the address of the page people sign in on, which is in no part of the file."""
    found = {m[1] for k in ("idp_sso_url", "idp_entity_id") if (m := REGION_IN.fullmatch(str(part.get(k) or "")))}
    return found.pop() if len(found) == 1 and found <= REGIONS.keys() else ""


def parse_idp_metadata(raw: bytes) -> dict[str, str]:
    """The identity provider's issuer, sign-in and sign-out addresses and signing certificate (PEM)."""
    if not raw or len(raw) > MAX_METADATA:
        raise MetadataRefused(TOO_LARGE)
    parser = etree.XMLParser(resolve_entities=False, no_network=True, load_dtd=False, huge_tree=False,
                             remove_comments=True, remove_pis=True)
    try:
        root = etree.fromstring(raw, parser)
    except (etree.XMLSyntaxError, ValueError):
        raise MetadataRefused("That file could not be read as a metadata file (XML).") from None
    if root.getroottree().docinfo.doctype or root.tag != f"{{{MD}}}EntityDescriptor":
        raise MetadataRefused("That file is not an identity provider's metadata file.")
    idp = root.find("md:IDPSSODescriptor", NS)
    entity = (root.get("entityID") or "").strip()
    if idp is None or not entity or len(entity) > 1000:
        raise MetadataRefused("That file is not an identity provider's metadata file: download the IAM Identity "
                              "Center SAML metadata file.")
    sso = next((_https(s.get("Location")) for s in idp.findall("md:SingleSignOnService", NS)
                if s.get("Binding") == REDIRECT), "")
    if not sso:
        raise MetadataRefused("The file names no https sign-in address.")
    logout = next((_https(s.get("Location")) for s in idp.findall("md:SingleLogoutService", NS)
                   if s.get("Binding") == REDIRECT), "")
    certs = [c.text for k in idp.findall("md:KeyDescriptor", NS) if k.get("use") in (None, "signing")
             for c in k.findall("ds:KeyInfo/ds:X509Data/ds:X509Certificate", NS) if c.text]
    if not certs:
        raise MetadataRefused("The file has no signing certificate.")
    try:
        cert = x509.load_der_x509_certificate(base64.b64decode("".join(certs[0].split()), validate=True))
    except ValueError:
        raise MetadataRefused("The file's signing certificate could not be read.") from None
    return {"idp_entity_id": entity, "idp_sso_url": sso, "logout_url": logout,
            "idp_cert": cert.public_bytes(serialization.Encoding.PEM).decode()}


class IdentityCenterSetup:
    """The set-up kept in identity-center.json: the draft, its test, and the sign-in that is on."""

    def __init__(self, folder: Path, clock: Callable[[], float] = time.time) -> None:
        self.path = folder / FILE
        self.clock = clock
        self.lock = threading.Lock()

    def doc(self) -> dict[str, Any]:
        """The whole file, with every key there. StateError when it cannot be read."""
        d = state.read(self.path) or {}
        return {"v": 1, "base": d.get("base", ""), "draft": d.get("draft"), "active": d.get("active"), "last_test": d.get("last_test"),
                "failed": d.get("failed")}

    def _write(self, d: dict[str, Any]) -> None:
        """Never a file too large to be read back: that would take the sign-in away from everyone, also the one that is on."""
        if len(json.dumps(d)) > state.MAX_BYTES:
            raise MetadataRefused(TOO_LARGE)
        state.write(self.path, d)

    def base(self, offered: str) -> str:
        """The address the sign-in in use, or being set up, was made for; else the one offered."""
        return self.doc()["base"] or check_base(offered)

    def take_base(self, offered: str) -> str:
        """For a download while the sign-in is not on: the address offered is the one from now on. If it is another one than before,
        what was set up for that one (the draft and the sign-in switched off) is dropped, as AWS needs the new file."""
        base = check_base(offered)
        with self.lock:
            d = self.doc()
            if d["base"] != base:
                d.update(base=base, draft=None, active=None, last_test=None, failed=None)
                self._write(d)
        return base

    def save_draft(self, raw: bytes, base: str) -> dict[str, str]:
        """Reads an uploaded file and keeps it, still to be tested. The groups typed for the file before stay."""
        found = parse_idp_metadata(raw)
        with self.lock:
            d = self.doc()
            d["base"] = d["base"] or check_base(base)
            typed = {k: own for k in KEPT.values() if (own := self._own_group(d["draft"], k))}  # another file, the same groups
            d["draft"] = {**found, "saved_at": int(self.clock()), "tested": None, **typed}
            d["failed"] = None
            self._write(d)
        return found

    @staticmethod
    def saml(base: str, part: dict[str, Any]) -> SamlSettings:
        """What an answer of this identity provider is checked against. One nobody asked for is never taken."""
        entity, acs = sp_ids(base)
        return SamlSettings(sp_entity_id=entity, acs_url=acs, idp_entity_id=part["idp_entity_id"],
                            idp_sso_url=part["idp_sso_url"], idp_cert=part["idp_cert"], allow_idp_initiated=False)

    def draft(self) -> tuple[str, dict[str, Any]] | None:
        """(the console's address, the saved file still to be switched on), None when there is none."""
        d = self.doc()
        return (d["base"], d["draft"]) if d["base"] and isinstance(d["draft"], dict) else None

    @staticmethod
    def _own_group(draft: Any, key: str = "own_group") -> dict[str, str] | None:
        """{id, name} of a group the person made, as they typed it. id "": they went on without it; for users, "Not now"."""
        own = draft.get(key) if isinstance(draft, dict) else None
        ok = isinstance(own, dict) and isinstance(own.get("id"), str) and isinstance(own.get("name"), str)
        return {"id": own["id"], "name": own["name"]} if ok else None

    @staticmethod
    def _is_other(group_id: str, other: dict[str, str] | None, aws_names: dict[str, str] | None) -> bool:
        """Whether this ID is the other group's: the same ID, or AWS says it has the name typed for the other one (the two IDs were
        swapped, which a test by somebody in both groups can't notice). aws_names: {group_key: name} as AWS gives them now, or None."""
        if not group_id or not other:
            return False
        if other["id"] and group_key(group_id) == group_key(other["id"]):
            return True
        called = (aws_names or {}).get(group_key(group_id), "")
        return bool(called) and called.strip().casefold() == other["name"].strip().casefold()

    def keep_group(self, group_id: str, name: str, which: str = two_groups.ADMINS, aws_names: dict[str, str] | None = None) -> dict[str, str]:
        """A group the person made, beside the draft: for showing and picking only. The group for admins is still one that the
        test sign-in named (activate). which: admins or users."""
        from ..people import LONG_ID, group_name_ok  # here: that module reads this package
        own = {"id": group_id.strip().lower(), "name": name.strip()}
        if own["id"] and not LONG_ID.fullmatch(own["id"]):
            raise MetadataRefused(NOT_A_GROUP_ID)
        if not group_name_ok(own["name"]):
            raise MetadataRefused(NOT_A_GROUP_NAME)
        with self.lock:
            d = self.doc()
            if not isinstance(d["draft"], dict):
                raise MetadataRefused("Give the console IAM Identity Center's metadata file first.")
            users = which == two_groups.USERS
            if self._is_other(own["id"], self._own_group(d["draft"], KEPT[two_groups.ADMINS if users else two_groups.USERS]), aws_names):
                raise MetadataRefused(SAME_GROUP if users else SAME_USERS)
            d["draft"][KEPT[which]] = own
            self._write(d)
        return own

    @staticmethod
    def _same_file(draft: Any, part: dict[str, Any]) -> bool:
        return isinstance(draft, dict) and all(draft.get(k) == part.get(k) for k in ("idp_entity_id", "idp_sso_url", "idp_cert", "saved_at"))

    def forget_test(self, part: dict[str, Any]) -> None:
        """A new test of this file failed: the one before it no longer lets anybody turn the sign-in on. Another file's stays."""
        with self.lock:
            d = self.doc()
            if self._same_file(d["draft"], part) and d["draft"].get("tested") is not None:
                d["draft"]["tested"] = None
                self._write(d)

    def record_test(self, part: dict[str, Any], person_id: str, name: str, groups: tuple[str, ...], groups_sent: bool,
                    email: str = "", username: str = "") -> bool:
        """username: the sign-in name, which End user services needs; "" when AWS sent none. part: the draft the test went through. False when another file took its place meanwhile: that one was not tested."""
        with self.lock:
            d = self.doc()
            if not self._same_file(d["draft"], part):
                return False
            d["draft"]["tested"] = {"id": person_id, "name": name[:120], "email": email[:254], "groups": list(groups)[:200],
                                    "username": username, "groups_sent": groups_sent, "at": int(self.clock())}
            d["failed"] = None
            self._write(d)
            return True

    def record_again(self, part: dict[str, Any], worked: bool) -> bool:
        """Settings, "Test it again": how a test of the sign-in in use went. It changes nothing else, so nobody is signed out (it is
        kept beside the sign-in, not in it). False when the sign-in was changed meanwhile."""
        with self.lock:
            d = self.doc()
            if d["active"] != part:
                return False
            d["last_test"] = {"at": int(self.clock()), "worked": worked}
            d["failed"] = None
            self._write(d)
            return True

    def record_failed(self, code: str, said: str, again: bool) -> None:
        """Why the last test failed, for the page that says so: one of the fixed reasons, and the console's own sentence. again: it was
        a test of the sign-in in use. It stays until a test works or another file is saved."""
        with self.lock:
            d = self.doc()
            d["failed"] = {"reason": WHY_FAILED.get(code, "other"), "said": said, "again": again}
            self._write(d)

    @staticmethod
    def _tested(draft: dict[str, Any] | None) -> dict[str, Any] | None:
        """The draft's test, when it names the person's ID (one from an older console does not: test again)."""
        tested = (draft or {}).get("tested")
        return tested if isinstance(tested, dict) and tested.get("id") else None

    def activate(self, admins: str, admins_name: str = "", users: str = "", users_name: str = "",
                 aws_names: dict[str, str] | None = None) -> None:
        """The two groups, in one write with the sign-in itself: all or nothing. admins: one of the groups the test sign-in named, so
        whoever sets this up is in it. users: "" for admins only; the tester need not be in it. The names are for showing only; with
        none given, the one typed with that group's ID. aws_names: as in _is_other."""
        from ..people import LONG_ID, group_name_ok  # here: that module reads this package
        users = users.strip()
        users = users.lower() if LONG_ID.fullmatch(users) else users  # as AWS sends an ID
        with self.lock:
            d = self.doc()
            draft = d["draft"] if isinstance(d["draft"], dict) else None
            tested = self._tested(draft)
            if not draft or not tested:
                raise MetadataRefused("Save and test first: the sign-in is switched on only after a test worked.")
            if not_aws_id(tested["id"], tested.get("name", ""), groups=tested.get("groups", [])):  # tested before this was looked at
                raise MetadataRefused(NOT_AWS_ID)
            if not admins or admins not in tested.get("groups", []):
                raise MetadataRefused("Pick the group for admins from the ones the test sign-in named.")
            if users and group_key(users) == group_key(admins):
                raise MetadataRefused(SAME_GROUP)
            if users and users not in tested["groups"] and not LONG_ID.fullmatch(users):
                raise MetadataRefused(NOT_A_GROUP_ID)
            if any(n and not group_name_ok(n) for n in (admins_name, users_name)):
                raise MetadataRefused(NOT_A_GROUP_NAME)
            own, typed = self._own_group(draft), self._own_group(draft, "users_group")
            if typed and typed["id"] and group_key(typed["id"]) == group_key(admins):  # given as the group for users: never for admins
                raise MetadataRefused(SAME_USERS)
            if own and self._is_other(users, {"id": "", "name": own["name"]}, aws_names):
                raise MetadataRefused(SAME_GROUP)
            if not users_name and typed and typed["id"] and typed["id"] == users.lower():
                users_name = typed["name"]
            called = admins_name or (own["name"] if own and own["id"] and own["id"] == admins.lower() else "")
            try:
                access = two_groups.written(admins, called, users, users_name)
            except two_groups.BadGroups:
                raise MetadataRefused("Pick the group for admins from the ones the test sign-in named.") from None
            d["active"] = {k: draft[k] for k in ("idp_entity_id", "idp_sso_url", "logout_url", "idp_cert")}
            d["active"].update(access=access, admin_name=tested["name"], since=int(self.clock()))
            d["draft"] = None
            d["last_test"], d["failed"] = {"at": tested.get("at", int(self.clock())), "worked": True}, None
            self._write(d)

    def one_group(self) -> bool:
        """The sign-in that is set up is from before the two groups: it stays off until it is set up again."""
        found = self.active()
        return found is not None and "access" not in found[1]

    def test_anew(self) -> None:
        """The sign-in that was set up becomes a saved file still to be tested (a file saved since stays instead)."""
        with self.lock:
            d = self.doc()
            if not isinstance(d["active"], dict):
                return
            if not isinstance(d["draft"], dict):
                d["draft"] = {**{k: d["active"][k] for k in ("idp_entity_id", "idp_sso_url", "logout_url", "idp_cert")},
                              "saved_at": int(self.clock()), "tested": None}
            d["active"] = d["last_test"] = d["failed"] = None
            self._write(d)

    def active(self) -> tuple[str, dict[str, Any]] | None:
        """(the console's address, the sign-in as it was switched on), None when there is none. Whether it may be used is rule's to say."""
        d = self.doc()
        return (d["base"], d["active"]) if d["base"] and isinstance(d["active"], dict) else None

    @staticmethod
    def rule(active: dict[str, Any]) -> SignInRule:
        """The groups kept with the sign-in. StateError when one part cannot be right: the sign-in then stays off, whole."""
        if "access" not in active:
            raise state.StateError(f"{FILE} is from before the two groups, set Sign in with AWS up again")
        if {"group", "starting_role", "admin_id", "admin_group"} & set(active):  # two answers to one question
            raise state.StateError(f"{FILE} names an old group beside the two groups")
        try:
            found = two_groups.read(active["access"])
        except two_groups.BadGroups as e:
            raise state.StateError(f"{FILE} does not say who may sign in ({e})") from None
        name = active.get("admin_name")
        return SignInRule(found, name if isinstance(name, str) else "")

    def view(self) -> dict[str, Any]:
        """What the setup page shows: never the certificate, only where things stand."""
        d = self.doc()
        draft = d["draft"] if isinstance(d["draft"], dict) else None
        active = d["active"] if isinstance(d["active"], dict) else None
        tested = self._tested(draft)
        try:
            rule = self.rule(active) if active else None
        except state.StateError:
            rule = None
        admins = rule.group(two_groups.ADMINS) if rule else None
        failed = d["failed"] if isinstance(d["failed"], dict) and d["failed"].get("reason") in REASONS else None
        if failed and failed.get("again") and not active:
            failed = None
        entity, acs = sp_ids(d["base"])  # the two addresses every answer is checked against
        return {"base": d["base"], "file_saved": draft is not None,
                "issuer": (draft or active or {}).get("idp_entity_id", ""),
                "tested": {k: v for k, v in tested.items() if k != "id"} if tested else None, "on": rule is not None,
                # Why a sign-in that is set up is off: from before the two groups, or not readable. "" else.
                "problem": "" if rule or not active else "one_group" if "access" not in active else "damaged",
                "groups": [{"id": g.id, "aws_group": g.aws_group, "name": g.name, "opens": list(g.opens)} for g in rule.groups] if rule else [],
                "own_group": self._own_group(draft), "users_group": self._own_group(draft, "users_group"),
                # The admins group once more, for the pages of the one group until they are changed.
                "group": admins.aws_group if admins else "", "group_name": admins.name if admins else "",
                "has_admin": rule is not None,
                "last_test": d["last_test"] if active and isinstance(d["last_test"], dict) else None,
                "failed": {"reason": failed["reason"], "said": str(failed.get("said", "")), "again": bool(failed.get("again")),
                           "acs": acs, "audience": entity} if failed else None}
