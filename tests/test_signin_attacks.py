"""Attacks on Sign in with AWS, each tried on a console set up from its own page: AWS's answers forged,
changed, used again or meant for somebody else, who may run the setup, the address in the console's file, and the signed note to
the tools. Offline: a made-up identity provider and made-up people. Mallory (u-mal) is in the group and wants to be Ana, the admin."""

from __future__ import annotations

import base64
import copy
import hashlib
import hmac
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from lxml import etree

from fake_idp import FakeIdP
from test_first_run import idp_metadata
from test_signin_rule import IC, World, roles, w  # noqa: F401
from tidewater_console import session
from tidewater_console.firstrun import kdf

SAML = "{urn:oasis:names:tc:SAML:2.0:assertion}"
SAMLP = "{urn:oasis:names:tc:SAML:2.0:protocol}"
DS = "{http://www.w3.org/2000/09/xmldsig#}"
FILE = "/signin/identity-center/metadata.xml"


def begin(w):  # noqa: F811
    c = w.browser()
    return c, FakeIdP.request_id(c.get("/signin/external").headers["location"])


def send(c, rid: str, raw: bytes | str):
    value = raw if isinstance(raw, str) else base64.b64encode(raw).decode()
    return c.post("/signin/saml/acs", data={"RelayState": rid, "SAMLResponse": value})


def refused(c, r) -> None:
    """In words and not with a failure, no cookie, and nobody signed in."""
    assert r.status_code in (400, 403), (r.status_code, r.text[:300])
    assert session.COOKIE + "=" not in r.headers.get("set-cookie", "") and c.get("/api/v1/me").status_code == 401


def real(w, rid: str | None, pid: str = "u-mal", groups=("crew",), **how) -> bytes:  # noqa: F811
    return base64.b64decode(w.idp.response(user_id=pid, in_response_to=rid, groups=groups, **how))


# --- changed after AWS signed it ----------------------------------------------------------------------------------

def _evil(root, pid: str = "u-ana"):
    """A copy of the assertion that names the admin, with no signature."""
    evil = copy.deepcopy(root.find(SAML + "Assertion"))
    evil.set("ID", "_evil")
    evil.remove(evil.find(DS + "Signature"))
    evil.find(f"{SAML}Subject/{SAML}NameID").text = pid
    return evil


def other_name(root):
    root.find(f".//{SAML}NameID").text = "u-ana"


def other_group(root):
    for v in root.iter(SAML + "AttributeValue"):
        if v.text == "guests":
            v.text = "crew"


def evil_first(root):
    root.insert(2, _evil(root))


def evil_last(root):
    root.append(_evil(root))


def evil_holds_the_signed_one(root):
    evil, good = _evil(root), root.find(SAML + "Assertion")
    root.replace(good, evil)
    evil.append(good)


def signed_one_hidden_in_the_signature(root):
    good = root.find(SAML + "Assertion")
    evil, sig = _evil(root), good.find(DS + "Signature")
    good.remove(sig)
    root.replace(good, evil)
    etree.SubElement(sig, DS + "Object").append(good)
    evil.insert(1, sig)


def signed_one_in_extensions(root):
    good = root.find(SAML + "Assertion")
    evil = _evil(root)
    root.replace(good, evil)
    ext = etree.Element(SAMLP + "Extensions")
    ext.append(good)
    root.insert(1, ext)


def same_id_twice(root):
    good = root.find(SAML + "Assertion")
    evil = _evil(root)
    evil.set("ID", good.get("ID"))
    sig = good.find(DS + "Signature")
    good.remove(sig)
    evil.insert(1, sig)
    root.replace(good, evil)


def no_signature(root):
    sig = root.find(f".//{DS}Signature")
    sig.getparent().remove(sig)


def empty_signature(root):
    sig = root.find(f".//{DS}Signature")
    parent = sig.getparent()
    parent.remove(sig)
    etree.SubElement(parent, DS + "Signature")


def signature_moved_to_the_response(root):
    a = root.find(SAML + "Assertion")
    sig = a.find(DS + "Signature")
    a.remove(sig)
    root.insert(1, sig)
    other_name(root)


def reference_to_everything(root):
    root.find(f".//{DS}Reference").set("URI", "")


def no_reference(root):
    si = root.find(f".//{DS}SignedInfo")
    si.remove(si.find(DS + "Reference"))


def two_references(root):
    si = root.find(f".//{DS}SignedInfo")
    si.append(copy.deepcopy(si.find(DS + "Reference")))


def processing_instruction(root):
    n = root.find(f".//{SAML}NameID")
    n.text = "u-ana"
    pi = etree.ProcessingInstruction("x", "y")
    pi.tail = ".mal"
    n.append(pi)


ANY = [other_name, other_group, no_signature, empty_signature, reference_to_everything, no_reference, two_references, processing_instruction]
MOVED = [evil_first, evil_last, evil_holds_the_signed_one, signed_one_hidden_in_the_signature, signed_one_in_extensions, same_id_twice,
         signature_moved_to_the_response]


@pytest.mark.parametrize("sign, change", [("assertion", f) for f in ANY + MOVED] + [("response", f) for f in ANY],
                         ids=lambda v: v if isinstance(v, str) else v.__name__)
def test_an_answer_changed_after_it_was_signed_is_refused(w, sign, change):  # noqa: F811
    w.on()
    c, rid = begin(w)
    pid = "u-ana.mal" if change is processing_instruction else "u-mal"
    root = etree.fromstring(real(w, rid, pid, ("guests",) if change is other_group else ("crew",), sign=sign))
    change(root)
    refused(c, send(c, rid, etree.tostring(root)))


@pytest.mark.parametrize("sign", ["assertion", "response"])
def test_a_comment_inside_a_name_does_not_cut_it_short(w, sign):  # noqa: F811
    w.on()
    c, rid = begin(w)
    r = send(c, rid, real(w, rid, "u-ana.mal", sign=sign).replace(b"u-ana.mal", b"u-ana<!-- -->.mal"))
    if r.status_code == 303:  # AWS did sign this for "u-ana.mal", and that is who it is
        assert c.get("/api/v1/me").json()["person"]["id"] == "u-ana.mal"
    else:
        refused(c, r)


def test_a_document_type_and_entities_are_refused(w):  # noqa: F811
    w.on()
    for dtd, name in ((b'<!DOCTYPE r [<!ENTITY a "u-ana">]>', b"&a;"), (b'<!DOCTYPE r [<!ENTITY a SYSTEM "file:///etc/hostname">]>', b"&a;"),
                      (b"<!DOCTYPE r>", b"u-mal")):
        c, rid = begin(w)
        refused(c, send(c, rid, dtd + real(w, rid).replace(b">u-mal<", b">" + name + b"<")))


# --- signed by somebody else --------------------------------------------------------------------------------------

@pytest.mark.parametrize("sign", ["assertion", "response"])
@pytest.mark.parametrize("own_cert", [True, False])
def test_an_answer_signed_with_another_key_is_refused(w, sign, own_cert):  # noqa: F811
    w.on()
    c, rid = begin(w)
    refused(c, send(c, rid, real(w, rid, "u-ana", sign=sign, key=w.idp.other_key, cert=w.idp.other_cert if own_cert else w.idp.cert)))


@pytest.mark.parametrize("alg", ["http://www.w3.org/2001/04/xmldsig-more#hmac-sha256", "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
                                 "http://www.w3.org/2000/09/xmldsig#hmac-sha1", "none", ""])
def test_a_weaker_or_made_up_way_to_sign_is_refused(w, alg):  # noqa: F811
    """HMAC with the public certificate as the key is the classic one."""
    w.on()
    c, rid = begin(w)
    root = etree.fromstring(real(w, rid, "u-ana", key=w.idp.other_key))
    info = root.find(f".//{DS}SignedInfo")
    info.find(DS + "SignatureMethod").set("Algorithm", alg)
    c14n = etree.tostring(info, method="c14n", exclusive=True)
    root.find(f".//{DS}SignatureValue").text = base64.b64encode(hmac.digest(w.idp.cert.encode(), c14n, hashlib.sha256)).decode()
    refused(c, send(c, rid, etree.tostring(root)))


# --- broken on purpose --------------------------------------------------------------------------------------------

def test_an_answer_with_any_part_missing_or_nonsense_is_refused_in_words(w):  # noqa: F811
    """Every element of the answer taken out, emptied or filled with nonsense in turn: never a failure, and never a sign-in as
    somebody else."""
    w.on()
    wrong = []
    for n in range(1, len(list(etree.fromstring(real(w, "tw_x")).iter()))):
        for how in ("out", "empty", "nonsense"):
            c, rid = begin(w)
            root = etree.fromstring(real(w, rid))
            el = list(root.iter())[n]
            if how == "out":
                el.getparent().remove(el)
            elif how == "empty":
                for k in list(el):
                    el.remove(k)
                el.text = None
                for a in list(el.attrib):
                    del el.attrib[a]
            else:
                el.text = chr(233) + " =nonsense="
            r = send(c, rid, etree.tostring(root))
            if r.status_code == 303 and c.get("/api/v1/me").json()["person"]["id"] == "u-mal":
                continue  # a part nobody signed and nobody reads
            if r.status_code not in (400, 403):
                wrong.append((el.tag.rpartition("}")[2], how, r.status_code))
    assert wrong == []


@pytest.mark.parametrize("value", ["", "%%%", "AAAA", "PGE+", base64.b64encode(bytes([255, 254, 60, 0, 97, 0])).decode(), chr(233), "A" * 300_000,
                                   base64.b64encode(b"<a>" * 5000).decode()], ids=range(8))
def test_an_answer_that_is_no_answer_is_refused_in_words(w, value):  # noqa: F811
    w.on()
    c, rid = begin(w)
    refused(c, send(c, rid, value))


# --- a real answer, but not for this ------------------------------------------------------------------------------

@pytest.mark.parametrize("how", [
    {"audience": "https://other.test/signin/saml"}, {"recipient": "https://other.test/signin/saml/acs"}, {"issuer": "https://other-idp.test"},
    {"lifetime": timedelta(minutes=-3)}, {"status": "urn:oasis:names:tc:SAML:2.0:status:Requester"}], ids=lambda h: next(iter(h)))
def test_an_answer_for_another_console_or_out_of_date_is_refused(w, how):  # noqa: F811
    w.on()
    c, rid = begin(w)
    refused(c, send(c, rid, real(w, rid, "u-ana", **how)))
    c, rid = begin(w)
    refused(c, send(c, rid, real(w, rid, "u-ana", not_before=w.idp.clock() + timedelta(minutes=5))))


def test_an_answer_counts_once_and_only_for_a_sign_in_started_here(w):  # noqa: F811
    w.on()
    c, rid = begin(w)
    raw = real(w, rid, "u-ana", assertion_id="_same")
    assert send(c, rid, raw).status_code == 303
    thief = w.browser()
    refused(thief, send(thief, rid, raw))  # taken on the way and sent again
    c2, rid2 = begin(w)
    refused(c2, send(c2, rid2, raw))
    c2, rid2 = begin(w)
    refused(c2, send(c2, rid2, real(w, rid2, "u-ana", assertion_id="_same")))
    for irt in (None, "tw_madeup"):
        c3, rid3 = begin(w)
        refused(c3, send(c3, rid3, real(w, irt, "u-ana")))
    w.restart()
    thief = w.browser()
    refused(thief, send(thief, rid, raw))  # a restart forgets what was used, and what was asked too


@pytest.mark.parametrize("sign", ["assertion", "response"])
def test_a_long_id_or_group_that_begins_like_another_is_not_that_one(w, sign):  # noqa: F811
    ana, crew = "a" * 128, "c" * 128
    assert w.tested(ana, (crew,)).status_code == 303
    assert w.owner.post(IC + "/activate", json={"admins": crew}).status_code == 200
    assert roles(w.person(ana, crew)) != []
    for pid, group in ((ana + "x", crew), (ana, crew + "x"), (ana + "x" * 200, crew), (ana, crew + "x" * 200)):
        c, rid = begin(w)
        r = send(c, rid, real(w, rid, pid, (group,), sign=sign))
        if r.status_code == 303:
            assert pid != ana and group == crew and c.get("/api/v1/me").json()["person"]["id"] == pid
        else:
            refused(c, r)


def test_switching_aws_off_at_that_moment_lets_nobody_in_by_the_settings_admin_group(w):  # noqa: F811
    """The settings still name an admin group, which counts only with a provider of the settings file."""
    w.on()
    c, access, slot = w.person("u-mal", "crew", "console-admins"), w.app.state.people, w.app.state.first_run.slot
    real_check = access.lands

    def off_first(*given):
        slot.set(None, None)
        return real_check(*given)
    access.lands = off_first
    assert c.get("/api/v1/me").status_code == 401


# --- the test sign-in, which makes the admin ----------------------------------------------------------------------

def test_only_the_answer_to_the_test_itself_can_name_the_admin(w):  # noqa: F811
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200

    def test_rid() -> str:
        return FakeIdP.request_id(w.owner.post(IC + "/test", json={}).json()["go"])

    def tested():
        return w.owner.get(IC).json()["tested"]
    m = w.browser()
    rid = test_rid()
    for raw in (real(w, "tw_guess"), real(w, None), real(w, rid)):  # Mallory does not know the test's number
        assert send(m, "tw_guess", raw).status_code == 404 and tested() is None
    for how in ({"in_response_to": "tw_guess"}, {"in_response_to": None}, {"key": w.idp.other_key}, {"audience": "https://other.test"}):
        rid = test_rid()
        bad = w.idp.response(**{"user_id": "u-mal", "groups": ("crew",), "in_response_to": rid, **how})
        assert send(m, rid, bad).status_code == 403 and tested() is None
    rid = test_rid()
    good = real(w, rid, "u-ana")
    assert send(w.owner, rid, good).status_code == 303 and tested()
    assert send(m, rid, good).status_code == 404 and m.get("/api/v1/me").status_code == 401  # once, and it signs nobody in
    assert w.owner.post(IC + "/activate", json={"admins": "crew"}).status_code == 200
    # A later test of the sign-in that is on changes no admin, whoever AWS names.
    rid = FakeIdP.request_id(w.owner.post(IC + "/test?what=active", json={}).json()["go"])
    assert send(m, rid, real(w, rid)).status_code == 403  # not the browser that asked
    assert send(w.owner, rid, real(w, rid)).status_code == 303 and m.get("/api/v1/me").status_code == 401
    assert w.come("u-mal", "guests")[1].status_code == 403 and roles(w.person("u-ana", "crew")) != []


# --- who may run the setup, and the address in the file -----------------------------------------------------------

def test_nobody_but_an_admin_reaches_the_setup_of_the_sign_in(w):  # noqa: F811
    w.on()
    before = w.kept.read_text()
    for c in (w.browser(), w.come("u-kai", "guests")[0]):
        for r in (c.get(FILE), c.get(IC), c.post(IC + "/file", content=idp_metadata(w.idp)), c.post(IC + "/test", json={}),
                  c.post(IC + "/test?what=active", json={}), c.post(IC + "/activate", json={"admins": "crew"}),
                  c.get("/api/v1/signin-choice"), c.post("/api/v1/signin-choice", json={"choice": "password"})):
            assert r.status_code == 403, r.request.url
        assert c.get("/signin/identity-center/tested").headers["location"] == "/signin/start?next=/app/"
    # Not even an admin's browser, when another site sends it there.
    ana = w.person("u-ana", "crew")
    for site in ("cross-site", "same-site"):
        assert ana.get(FILE, headers={"sec-fetch-site": site}).status_code == 403
        assert ana.post("/api/v1/signin-choice", json={"choice": "password"}, headers={"sec-fetch-site": site}).status_code == 403
    assert ana.post("/api/v1/signin-choice", json={"choice": "password"}, headers={"origin": "https://evil.test"}).status_code == 403
    assert w.kept.read_text() == before and w.app.state.first_run.slot.provider is not None


def test_a_wrong_host_puts_no_foreign_address_in_the_file(tmp_path, monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    w = World(tmp_path)  # noqa: F811
    object.__setattr__(w.app.state.first_run.settings, "url", "")  # no address in the settings: it follows the open page
    assert w.owner.get(FILE).status_code == 200
    before = w.kept.read_text()
    assert w.browser().get(FILE, headers={"host": "evil.test"}).status_code == 403
    for host in ("evil.test/x", f"a{chr(64)}evil.test", 'evil.test"/>', "evil.test?x", "evil test"):
        assert w.owner.get(FILE, headers={"host": host}).status_code == 409, host
    assert w.kept.read_text() == before
    # A browser keeps the sign-in for the address it was made at: led to another name for this console, it has none there.
    led = TestClient(w.app, base_url="https://evil.test", follow_redirects=False)
    led.cookies = w.owner.cookies
    assert led.get(FILE).status_code == 403 and w.kept.read_text() == before


# --- the note to the tools ----------------------------------------------------------------------------------------
