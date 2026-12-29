"""Coverage of the sign-in code's refusals and edge cases: SAML checks, OIDC tokens and fetches, the providers, the
sign-in addresses, the AWS device-code sign-in and the session cookie. Everything is made up and offline: the
identity providers are fakes, and the HTTP helpers are given stand-in openers (nothing reaches the network)."""

from __future__ import annotations

import base64
import dataclasses
import http.client
import io
import json
import secrets
import ssl
import threading
import urllib.error
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from lxml import etree

from fake_entra import FakeEntra, b64 as jb64, jwk, new_key
from fake_idp import ACS, IDP_ENTITY, IDP_SSO, SP_ENTITY, FakeClock, FakeIdP, make_key_and_cert
from tidewater_console import aws_signin, base64url, session
from tidewater_console.firstrun import tls
from tidewater_console.signin import oidc, saml
from tidewater_console.signin.providers import (EntraPending, EntraProvider, IdentityCenterProvider, Pending, Person,
                                                SignInRefused, make_provider, read_cert)
from tidewater_console.signin.saml import SamlRefused, SamlSettings, check_response
from tidewater_console.signin.web import build_router
from tidewater_console.settings import load

KEY = b"k" * 40
NOW = datetime(2026, 12, 16, 12, 0, 0, tzinfo=timezone.utc)
SA = "urn:oasis:names:tc:SAML:2.0:assertion"
SP = "urn:oasis:names:tc:SAML:2.0:protocol"
BEARER = "urn:oasis:names:tc:SAML:2.0:cm:bearer"


# ------------------------------------------------------------------ SAML: a hand-built signed response


def _t(d: datetime) -> str:
    return d.strftime("%Y-%m-%dT%H:%M:%SZ")


@pytest.fixture(scope="module")
def idp_key():
    return make_key_and_cert()


def _signer():
    from signxml import XMLSigner, methods
    return XMLSigner(method=methods.enveloped, signature_algorithm="rsa-sha256", digest_algorithm="sha256",
                     c14n_algorithm="http://www.w3.org/2001/10/xml-exc-c14n#")


def assertion_xml(aid: str = "_a1", issuer: str = IDP_ENTITY, conditions: str | None = None,
                  subject: str | None = None, authn: str | None = None, attrs: str = "",
                  name_id: str = '<saml:NameID>u-robin</saml:NameID>', confirmation: str | None = None) -> str:
    if conditions is None:
        conditions = (f'<saml:Conditions NotBefore="{_t(NOW - timedelta(minutes=1))}" '
                      f'NotOnOrAfter="{_t(NOW + timedelta(minutes=5))}"><saml:AudienceRestriction>'
                      f'<saml:Audience>{SP_ENTITY}</saml:Audience></saml:AudienceRestriction></saml:Conditions>')
    if confirmation is None:
        confirmation = (f'<saml:SubjectConfirmation Method="{BEARER}"><saml:SubjectConfirmationData Recipient="{ACS}" '
                        f'NotOnOrAfter="{_t(NOW + timedelta(minutes=5))}"/></saml:SubjectConfirmation>')
    if subject is None:
        subject = f"<saml:Subject>{name_id}{confirmation}</saml:Subject>"
    if authn is None:
        authn = (f'<saml:AuthnStatement AuthnInstant="{_t(NOW)}"><saml:AuthnContext><saml:AuthnContextClassRef>'
                 'urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport'
                 '</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>')
    id_attr = f' ID="{aid}"' if aid else ""
    return (f'<saml:Assertion xmlns:saml="{SA}"{id_attr} Version="2.0" IssueInstant="{_t(NOW)}">'
            f"<saml:Issuer>{issuer}</saml:Issuer>{subject}{conditions}{authn}"
            f"<saml:AttributeStatement>{attrs}</saml:AttributeStatement></saml:Assertion>")


def response_b64(key_cert, assertion: str | None = None, sign: str = "assertion", aid: str = "_a1",
                 extra: str = "", status: str = "urn:oasis:names:tc:SAML:2.0:status:Success") -> str:
    key, cert = key_cert
    assertion = assertion if assertion is not None else assertion_xml(aid=aid)
    a_el = etree.fromstring(assertion.encode())
    if sign == "assertion":
        a_el = _signer().sign(a_el, key=key, cert=cert, reference_uri=aid)
    resp = (f'<samlp:Response xmlns:samlp="{SP}" xmlns:saml="{SA}" ID="_r1" Version="2.0" IssueInstant="{_t(NOW)}">'
            f'<saml:Issuer>{IDP_ENTITY}</saml:Issuer><samlp:Status><samlp:StatusCode Value="{status}"/></samlp:Status>'
            f"{etree.tostring(a_el).decode()}{extra}</samlp:Response>")
    r_el = etree.fromstring(resp.encode())
    if sign == "response":
        r_el = _signer().sign(r_el, key=key, cert=cert, reference_uri="_r1")
    return base64.b64encode(etree.tostring(r_el)).decode()


def settings_for(key_cert, **kw: Any) -> SamlSettings:
    return SamlSettings(sp_entity_id=SP_ENTITY, acs_url=ACS, idp_entity_id=IDP_ENTITY, idp_sso_url=IDP_SSO,
                        idp_cert=key_cert[1], **kw)


def check(value: str, s: SamlSettings, outstanding=lambda rid: True, seen=lambda aid: False, now: datetime = NOW):
    return check_response(value, s, now, outstanding, seen)


def refused(value: str, s: SamlSettings, **kw: Any) -> str:
    with pytest.raises(SamlRefused) as e:
        check(value, s, **kw)
    return e.value.reason


def test_a_well_formed_signed_assertion_names_the_person(idp_key):
    who = check(response_b64(idp_key), settings_for(idp_key))
    assert who.directory_id == "u-robin" and who.assertion_id == "_a1" and who.in_response_to is None
    assert who.email == "" and who.name == "" and who.groups == () and who.groups_sent is False


def test_a_signed_response_is_read_through_its_one_signed_assertion(idp_key):
    who = check(response_b64(idp_key, sign="response"), settings_for(idp_key))
    assert who.directory_id == "u-robin"


def test_unreadable_or_empty_answers_are_refused(idp_key):
    s = settings_for(idp_key)
    assert refused("", s) == "missing"
    assert refused("A" * (saml.MAX_RESPONSE + 1), s) == "missing"
    assert refused("abc", s) == "bad_xml"                                     # bad base64 padding
    assert refused(base64.b64encode(b"<not xml").decode(), s) == "bad_xml"
    doctype = b'<!DOCTYPE r><samlp:Response xmlns:samlp="' + SP.encode() + b'"/>'
    assert refused(base64.b64encode(doctype).decode(), s) == "bad_xml"
    other_root = base64.b64encode(f'<saml:Assertion xmlns:saml="{SA}"/>'.encode()).decode()
    with pytest.raises(SamlRefused, match="not a SAML response"):
        check(other_root, s)


def test_encrypted_failed_and_doubled_assertions_are_refused(idp_key):
    s = settings_for(idp_key)
    enc = response_b64(idp_key, extra="<saml:EncryptedAssertion/>")
    assert refused(enc, s) == "encrypted"
    assert refused(response_b64(idp_key, status="urn:oasis:names:tc:SAML:2.0:status:Responder"), s) == "not_success"
    two = response_b64(idp_key, extra=assertion_xml(aid="_a2"))
    with pytest.raises(SamlRefused, match="exactly one assertion"):
        check(two, s)


def test_no_certificate_or_no_signature_is_refused(idp_key):
    assert refused(response_b64(idp_key), dataclasses.replace(settings_for(idp_key), idp_cert="")) == "no_cert"
    assert refused(response_b64(idp_key, sign="none"), settings_for(idp_key)) == "unsigned"


def test_a_signature_over_something_other_than_the_assertion_is_refused(idp_key):
    key, cert = idp_key
    resp = (f'<samlp:Response xmlns:samlp="{SP}" xmlns:saml="{SA}" ID="_r1" Version="2.0" IssueInstant="{_t(NOW)}">'
            f'<saml:Issuer>{IDP_ENTITY}</saml:Issuer><samlp:Status ID="_st"><samlp:StatusCode '
            f'Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>{assertion_xml()}</samlp:Response>')
    r_el = _signer().sign(etree.fromstring(resp.encode()), key=key, cert=cert, reference_uri="_st")
    value = base64.b64encode(etree.tostring(r_el)).decode()
    with pytest.raises(SamlRefused, match="does not cover the assertion"):
        check(value, settings_for(idp_key))


def test_a_signed_response_with_two_assertions_is_refused_after_the_signature(idp_key):
    # check_response refuses this earlier; the signature step holds the same line on its own.
    key, cert = idp_key
    resp = (f'<samlp:Response xmlns:samlp="{SP}" xmlns:saml="{SA}" ID="_r1" Version="2.0">'
            f"{assertion_xml(aid='_a1')}{assertion_xml(aid='_a2')}</samlp:Response>")
    r_el = _signer().sign(etree.fromstring(resp.encode()), key=key, cert=cert, reference_uri="_r1")
    root = etree.fromstring(etree.tostring(r_el))
    with pytest.raises(SamlRefused, match="exactly one assertion"):
        saml._verified_assertion(etree.tostring(r_el), root, settings_for(idp_key))


def test_a_verifier_that_names_no_signed_part_is_refused(idp_key, monkeypatch):
    import signxml

    class Result:
        signed_xml = None

    monkeypatch.setattr(signxml.XMLVerifier, "verify", lambda self, *a, **k: Result())
    with pytest.raises(SamlRefused) as e:
        check(response_b64(idp_key), settings_for(idp_key))
    assert e.value.reason == "bad_signature"


def test_issuer_id_and_conditions_are_checked(idp_key):
    s = settings_for(idp_key)
    assert refused(response_b64(idp_key, assertion_xml(issuer="https://other.test")), s) == "wrong_issuer"
    no_id = response_b64(idp_key, assertion_xml(aid=""), sign="response")
    with pytest.raises(SamlRefused, match="no ID"):
        check(no_id, s)
    no_cond = response_b64(idp_key, assertion_xml(conditions=""))
    with pytest.raises(SamlRefused, match="no conditions"):
        check(no_cond, s)
    no_end = response_b64(idp_key, assertion_xml(conditions="<saml:Conditions/>"))
    with pytest.raises(SamlRefused, match="no end time"):
        check(no_end, s)
    bad_time = response_b64(idp_key, assertion_xml(
        conditions=f'<saml:Conditions NotBefore="yesterday" NotOnOrAfter="{_t(NOW + timedelta(minutes=5))}"/>'))
    assert refused(bad_time, s) == "bad_time"
    wrong_aud = response_b64(idp_key, assertion_xml(
        conditions=f'<saml:Conditions NotOnOrAfter="{_t(NOW + timedelta(minutes=5))}"><saml:AudienceRestriction>'
                   '<saml:Audience>https://someone-else.test</saml:Audience></saml:AudienceRestriction></saml:Conditions>'))
    assert refused(wrong_aud, s) == "wrong_audience"


def test_times_outside_the_window_are_refused_with_the_skew(idp_key):
    s = settings_for(idp_key)
    good = response_b64(idp_key)
    assert refused(good, s, now=NOW - timedelta(minutes=4)) == "not_yet_valid"   # NotBefore NOW-1m, skew 2m
    assert check(good, s, now=NOW - timedelta(minutes=2, seconds=59)).directory_id == "u-robin"
    assert refused(good, s, now=NOW + timedelta(minutes=7)) == "expired"           # NotOnOrAfter NOW+5m, skew 2m
    naive = response_b64(idp_key, assertion_xml(
        conditions=f'<saml:Conditions NotOnOrAfter="{(NOW + timedelta(minutes=5)).strftime("%Y-%m-%dT%H:%M:%S")}">'
                   f'<saml:AudienceRestriction><saml:Audience>{SP_ENTITY}</saml:Audience></saml:AudienceRestriction>'
                   '</saml:Conditions>'))
    assert check(naive, s).not_on_or_after == NOW + timedelta(minutes=5)              # no zone: read as UTC


def test_the_bearer_confirmation_is_checked(idp_key):
    s = settings_for(idp_key)
    holder = f'<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:holder-of-key"/>'
    no_data = f'<saml:SubjectConfirmation Method="{BEARER}"/>'
    assert refused(response_b64(idp_key, assertion_xml(confirmation=holder + no_data)), s) == "bad_xml"
    assert refused(response_b64(idp_key, assertion_xml(subject="")), s) == "bad_xml"
    wrong = (f'<saml:SubjectConfirmation Method="{BEARER}"><saml:SubjectConfirmationData Recipient="https://x.test/acs" '
             f'NotOnOrAfter="{_t(NOW + timedelta(minutes=5))}"/></saml:SubjectConfirmation>')
    assert refused(response_b64(idp_key, assertion_xml(confirmation=wrong)), s) == "wrong_recipient"
    no_end = (f'<saml:SubjectConfirmation Method="{BEARER}"><saml:SubjectConfirmationData Recipient="{ACS}"/>'
              "</saml:SubjectConfirmation>")
    assert refused(response_b64(idp_key, assertion_xml(confirmation=no_end)), s) == "expired"
    short = (f'<saml:SubjectConfirmation Method="{BEARER}"><saml:SubjectConfirmationData Recipient="{ACS}" '
             f'NotOnOrAfter="{_t(NOW - timedelta(minutes=3))}"/></saml:SubjectConfirmation>')
    assert refused(response_b64(idp_key, assertion_xml(confirmation=short)), s) == "expired"
    sooner = (f'<saml:SubjectConfirmation Method="{BEARER}"><saml:SubjectConfirmationData Recipient="{ACS}" '
              f'NotOnOrAfter="{_t(NOW + timedelta(minutes=1))}"/></saml:SubjectConfirmation>')
    assert check(response_b64(idp_key, assertion_xml(confirmation=sooner)), s).not_on_or_after == NOW + timedelta(minutes=1)


def test_unsolicited_unknown_and_replayed_answers_are_refused(idp_key):
    s = settings_for(idp_key)
    assert refused(response_b64(idp_key), dataclasses.replace(s, allow_idp_initiated=False)) == "unsolicited"
    answer = (f'<saml:SubjectConfirmation Method="{BEARER}"><saml:SubjectConfirmationData Recipient="{ACS}" '
              f'NotOnOrAfter="{_t(NOW + timedelta(minutes=5))}" InResponseTo="tw_1"/></saml:SubjectConfirmation>')
    value = response_b64(idp_key, assertion_xml(confirmation=answer))
    assert refused(value, s, outstanding=lambda rid: False) == "unknown_request"
    assert check(value, s, outstanding=lambda rid: rid == "tw_1").in_response_to == "tw_1"
    assert refused(response_b64(idp_key), s, seen=lambda aid: aid == "_a1") == "replayed"


def test_the_sign_in_statement_and_the_person_must_be_there(idp_key):
    s = settings_for(idp_key)
    with pytest.raises(SamlRefused, match="no sign-in statement"):
        check(response_b64(idp_key, assertion_xml(authn="")), s)
    with pytest.raises(SamlRefused, match="no sign-in time"):
        check(response_b64(idp_key, assertion_xml(authn="<saml:AuthnStatement/>")), s)
    assert refused(response_b64(idp_key, assertion_xml(name_id="<saml:NameID/>")), s) == "no_user_id"
    by_attr = dataclasses.replace(s, attr_directory_id="objectId")
    assert refused(response_b64(idp_key), by_attr) == "no_user_id"
    attrs = '<saml:Attribute Name="objectId"><saml:AttributeValue>dir-42</saml:AttributeValue></saml:Attribute>'
    assert check(response_b64(idp_key, assertion_xml(attrs=attrs)), by_attr).directory_id == "dir-42"


def test_the_email_falls_back_to_an_email_name_id_and_names_to_the_email(idp_key):
    s = settings_for(idp_key)
    nid = ('<saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">'
           "pat@example.com</saml:NameID>")
    authn = (f'<saml:AuthnStatement AuthnInstant="{_t(NOW)}" SessionNotOnOrAfter="{_t(NOW + timedelta(hours=1))}"/>')
    who = check(response_b64(idp_key, assertion_xml(name_id=nid, authn=authn)), s)
    assert who.email == "pat@example.com" and who.name == "pat" and who.directory_id == "pat@example.com"
    assert who.session_not_on_or_after == NOW + timedelta(hours=1)


def test_groups_are_gathered_once_and_empty_values_dropped(idp_key):
    attrs = ('<saml:Attribute Name="groups"><saml:AttributeValue>a</saml:AttributeValue>'
             '<saml:AttributeValue> </saml:AttributeValue><saml:AttributeValue>b</saml:AttributeValue></saml:Attribute>'
             '<saml:Attribute Name="memberOf"><saml:AttributeValue>a</saml:AttributeValue></saml:Attribute>')
    who = check(response_b64(idp_key, assertion_xml(attrs=attrs)), settings_for(idp_key))
    assert who.groups == ("a", "b") and who.groups_sent is True


def test_the_authn_request_escapes_settings_and_keeps_a_query(idp_key):
    s = dataclasses.replace(settings_for(idp_key), idp_sso_url="https://idp.test/start?tenant=1",
                            sp_entity_id='urn:x&"<y>')
    url = saml.authn_request_url(s, "tw_1", "tw_1", NOW, force=True)
    assert url.startswith("https://idp.test/start?tenant=1&SAMLRequest=")
    from urllib.parse import parse_qs, urlsplit
    import zlib
    raw = base64.b64decode(parse_qs(urlsplit(url).query)["SAMLRequest"][0])
    xml = zlib.decompress(raw, -15).decode()
    assert 'ForceAuthn="true"' in xml and "urn:x&amp;&quot;&lt;y&gt;" in xml
    assert saml.new_request_id().startswith("tw_")


# ------------------------------------------------------------------ OIDC: fetches, keys and ID tokens


class FakeAnswer:
    def __init__(self, body: bytes) -> None:
        self.body = body

    def read(self, n: int) -> bytes:
        return self.body[:n]

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def test_oidc_fetch_is_https_only_and_reads_json(monkeypatch):
    with pytest.raises(oidc.OidcRefused) as e:
        oidc.http_fetch("http://idp.test/keys")
    assert e.value.reason == "not_https"
    seen = []

    def urlopen(req, timeout):
        seen.append((req.full_url, req.data, req.get_method(), timeout))
        return FakeAnswer(b'{"keys": []}')

    monkeypatch.setattr(oidc.urllib.request, "urlopen", urlopen)
    assert oidc.http_fetch("https://idp.test/keys") == {"keys": []}
    assert oidc.http_fetch("https://idp.test/token", {"code": "c 1"}) == {"keys": []}
    assert seen[0] == ("https://idp.test/keys", None, "GET", 10)
    assert seen[1][1] == b"code=c+1" and seen[1][2] == "POST"


@pytest.mark.parametrize("answer, reason", [
    (b"x" * (oidc.MAX_BYTES + 1), "too_big"),
    (b"not json", "not_json"),
    (b"[1, 2]", "not_json"),
])
def test_oidc_fetch_refuses_big_or_odd_answers(monkeypatch, answer, reason):
    monkeypatch.setattr(oidc.urllib.request, "urlopen", lambda req, timeout: FakeAnswer(answer))
    with pytest.raises(oidc.OidcRefused) as e:
        oidc.http_fetch("https://idp.test/keys")
    assert e.value.reason == reason


def test_oidc_fetch_returns_an_error_answers_json_and_names_no_answer(monkeypatch):
    def refuse(req, timeout):
        raise urllib.error.HTTPError(req.full_url, 400, "Bad Request", {}, io.BytesIO(b'{"error": "invalid_grant"}'))

    monkeypatch.setattr(oidc.urllib.request, "urlopen", refuse)
    assert oidc.http_fetch("https://idp.test/token", {}) == {"error": "invalid_grant"}

    def down(req, timeout):
        raise ConnectionRefusedError()

    monkeypatch.setattr(oidc.urllib.request, "urlopen", down)
    with pytest.raises(oidc.OidcRefused, match="ConnectionRefusedError") as e:
        oidc.http_fetch("https://idp.test/keys")
    assert e.value.reason == "unreachable"


def test_keys_skip_unusable_entries_and_refetch_at_most_once_a_minute():
    key = new_key()
    fetches = []

    def fetch(url, form):
        fetches.append(url)
        return {"keys": [{"kty": "RSA", "kid": "no-n", "e": "AQAB"}, "not a key", {"kty": "EC", "kid": "ec"},
                         {**jwk(key, "enc"), "use": "enc"}, jwk(key, "good")]}

    keys = oidc.Keys("https://idp.test/keys", fetch)
    assert keys.get("good", NOW) is not None
    assert keys.get("no-n", NOW + timedelta(seconds=30)) is None and len(fetches) == 1
    assert keys.get("ec", NOW + timedelta(seconds=61)) is None and len(fetches) == 2
    assert set(keys.keys) == {"good"}


def test_a_failed_look_at_the_keys_loses_none_and_is_made_again_at_once():
    key, answers = new_key(), []

    def fetch(url, form):
        answer = answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer

    keys = oidc.Keys("https://idp.test/keys", fetch)
    answers += [oidc.OidcRefused("unreachable", "no answer"), {"keys": [jwk(key, "good")]}]
    with pytest.raises(oidc.OidcRefused):
        keys.get("good", NOW)
    assert keys.get("good", NOW + timedelta(seconds=1)) is not None
    answers += [{"error": "temporarily_unavailable"}]
    assert keys.get("new", NOW + timedelta(seconds=90)) is None
    assert keys.get("good", NOW + timedelta(seconds=91)) is not None and not answers


@pytest.mark.parametrize("cut_off", [http.client.IncompleteRead(b"{"), ConnectionResetError()])
@pytest.mark.parametrize("refused", [False, True])
def test_an_answer_cut_off_half_way_is_refused_in_words(monkeypatch, cut_off, refused):
    class Half(io.BytesIO):
        def read(self, *a):
            raise cut_off

    def urlopen(req, timeout):
        if refused:
            raise urllib.error.HTTPError(req.full_url, 500, "no", {}, Half())
        return Half()
    monkeypatch.setattr(oidc.urllib.request, "urlopen", urlopen)
    with pytest.raises(oidc.OidcRefused) as e:
        oidc.http_fetch("https://idp.test/keys")
    assert e.value.reason == "unreachable"


def token_check(token: str, entra: FakeEntra, nonce: str = "n1"):
    from fake_entra import BASE, CLIENT, ISSUER, TENANT
    keys = oidc.Keys(f"{BASE}/discovery/v2.0/keys", entra.fetch)
    return oidc.check_id_token(token, keys, issuer=ISSUER, audience=CLIENT, nonce=nonce, tenant=TENANT,
                               now=datetime.now(timezone.utc))


def test_unreadable_id_tokens_are_refused():
    entra = FakeEntra()
    good = entra.token(entra.claims("n1"))
    head, body, sig = good.split(".")
    for bad in ["only.two", None, "!!!.!!!.!!!", f"{jb64(b'not json')}.{body}.{sig}",
                f"{jb64(b'[1]')}.{body}.{sig}"]:
        with pytest.raises(oidc.OidcRefused) as e:
            token_check(bad, entra)
        assert e.value.reason == "malformed"
    assert token_check(good, entra)["oid"] == "oid-robin"


def test_a_token_without_a_person_or_with_odd_times_is_refused():
    entra = FakeEntra()
    with pytest.raises(oidc.OidcRefused) as e:
        token_check(entra.token(entra.claims("n1", oid="")), entra)
    assert e.value.reason == "no_person"
    with pytest.raises(oidc.OidcRefused) as e:
        token_check(entra.token(entra.claims("n1", nbf="soon")), entra)
    assert e.value.reason == "not_yet"
    with pytest.raises(oidc.OidcRefused) as e:
        token_check(entra.token(entra.claims("n1")), entra, nonce="")
    assert e.value.reason == "wrong_nonce"


# ------------------------------------------------------------------ providers


def test_the_certificate_setting_takes_pem_text_a_file_or_nothing(tmp_path):
    _, pem = make_key_and_cert()
    assert read_cert("") == ""
    assert read_cert(pem.replace("\n", "\\n")) == pem
    f = tmp_path / "idp.pem"
    f.write_text(pem)
    assert read_cert(str(f)) == pem
    assert read_cert(str(tmp_path / "missing.pem")) == ""


def test_pending_remembers_an_assertion_once_until_its_time():
    p = Pending()
    assert p.remember("_a", NOW + timedelta(minutes=5), NOW) is True
    assert p.remember("_a", NOW + timedelta(minutes=5), NOW) is False
    assert p.remember("_a", NOW + timedelta(minutes=20), NOW + timedelta(minutes=6)) is True  # the old one has lapsed


@pytest.fixture()
def saml_world(tmp_path):
    clock = FakeClock(datetime.now(timezone.utc).replace(microsecond=0))
    idp = FakeIdP(clock)
    settings = load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    return idp, settings, clock


def test_a_replay_that_slips_past_the_first_check_is_still_refused(saml_world):
    idp, settings, clock = saml_world

    class Forgetful(Pending):
        def seen_before(self, assertion_id: str) -> bool:
            return False

    p = IdentityCenterProvider(settings, Forgetful())
    value = idp.response(assertion_id="_once")
    person, nxt = p.finish({"SAMLResponse": value}, clock())
    assert person.id == "u-robin" and nxt == "/app/"
    with pytest.raises(SignInRefused) as e:
        p.finish({"SAMLResponse": value}, clock())
    assert e.value.reason == "replayed"


def test_a_request_used_up_between_the_checks_is_refused(saml_world):
    idp, settings, clock = saml_world

    class Leaky(Pending):
        def outstanding(self, rid: str, now: datetime) -> bool:
            return True

        def asked_by(self, rid: str, browser: str) -> bool:
            return True

    p = IdentityCenterProvider(settings, Leaky())
    rid = FakeIdP.request_id(p.start("/app/x", clock()))
    assert p.finish({"SAMLResponse": idp.response(in_response_to=rid)}, clock())[1] == "/app/x"
    with pytest.raises(SignInRefused) as e:
        p.finish({"SAMLResponse": idp.response(in_response_to=rid)}, clock())
    assert e.value.reason == "unknown_request"
    assert p.sign_out_url() == "https://idp.test/logout"
    assert IdentityCenterProvider(dataclasses.replace(settings, saml=dataclasses.replace(settings.saml, logout_url=""))
                                  ).sign_out_url() == "/signin/signed-out"


def test_entra_answer_without_a_code_is_refused(tmp_path):
    entra = FakeEntra()
    settings = load({**entra.env(str(tmp_path / "unused.secret")), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    p = EntraProvider(settings, fetch=entra.fetch, secret="made-up")
    form = entra.sign_in(p.start("/app/", NOW, "this-browser"))
    with pytest.raises(SignInRefused) as e:
        p.finish({"state": form["state"]}, NOW + timedelta(minutes=1), "this-browser")
    assert e.value.reason == "no_code"
    assert EntraPending().use("never", NOW) is None


def test_an_unknown_provider_is_not_offered():
    with pytest.raises(SignInRefused) as e:
        make_provider(dataclasses.replace(load({}), provider="google"))
    assert e.value.reason == "not_offered"


# ------------------------------------------------------------------ sign-in addresses (web.py)


class StubProvider:
    name, callback, own_browser, takes_unasked = "stub", "/signin/saml/acs", False, True

    def __init__(self, until: datetime | None = None, refuse_start: bool = False) -> None:
        self.until, self.refuse_start = until, refuse_start

    def start(self, next_url: str, now: datetime, browser: str = "") -> str:
        if self.refuse_start:
            raise SignInRefused("no_cert", "Sign-in is not set up <yet>.")
        return "https://idp.test/start"

    def finish(self, form, now, browser=""):
        return Person(id="u-1", name="Pat", groups=("readers",), until=self.until), "/app/next"

    def sign_out_url(self) -> str:
        return "https://idp.test/logout"


def router_client(settings, provider, clock=lambda: NOW.timestamp()) -> TestClient:
    app = FastAPI()
    app.include_router(build_router(settings, session.Sessions(KEY, clock), provider, {"id": "p1", "name": "P One", "roles": ["admin"]}))
    return TestClient(app, base_url="https://console.test")


def live_settings(tmp_path):
    return load({**FakeIdP(FakeClock()).env(), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})


def test_a_provider_that_cannot_start_shows_a_plain_page(tmp_path):
    c = router_client(live_settings(tmp_path), StubProvider(refuse_start=True))
    r = c.get("/signin/start", follow_redirects=False)
    assert r.status_code == 503 and "Sign-in is not ready" in r.text and "&lt;yet&gt;" in r.text


def test_the_identity_providers_session_end_shortens_the_cookie(tmp_path):
    soon = datetime.now(timezone.utc) + timedelta(minutes=10)
    c = router_client(live_settings(tmp_path), StubProvider(until=soon), clock=lambda: datetime.now(timezone.utc).timestamp())
    r = c.post("/signin/saml/acs", data={}, follow_redirects=False)
    assert r.status_code == 303 and r.headers["location"] == "/app/next"
    max_age = int(r.headers["set-cookie"].lower().split("max-age=")[1].split(";")[0])
    assert 590 <= max_age <= 600
    c2 = router_client(live_settings(tmp_path), StubProvider(until=datetime.now(timezone.utc)))
    r2 = c2.post("/signin/saml/acs", data={}, follow_redirects=False)
    assert r2.status_code == 403 and "set-cookie" not in r2.headers
    short = router_client(live_settings(tmp_path), StubProvider(until=datetime.now(timezone.utc) + timedelta(seconds=30)))
    reply = short.post("/signin/saml/acs", data={}, follow_redirects=False)
    assert 0 < int(reply.headers["set-cookie"].lower().split("max-age=")[1].split(";")[0]) <= 30
    assert c2.post("/signin/oidc/callback", data={}).status_code == 404       # not this provider's address


def test_sample_mode_has_no_identity_provider_answer(tmp_path):
    c = router_client(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), None)
    assert c.post("/signin/saml/acs", data={}).status_code == 404
    assert c.post("/signin/sign-out").json()["next"] == "/signin/signed-out"


# ------------------------------------------------------------------ AWS device-code sign-in


class FakeOpener:
    def __init__(self, outcome) -> None:
        self.outcome, self.requests = outcome, []

    def open(self, req, timeout):
        self.requests.append(req)
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return self.outcome


class Answer(FakeAnswer):
    status = 200


def with_opener(monkeypatch, outcome) -> FakeOpener:
    opener = FakeOpener(outcome)
    monkeypatch.setattr(aws_signin.channel, "opener", lambda: opener)
    return opener


def test_aws_calls_are_https_only():
    with pytest.raises(aws_signin.SignInError, match="https only"):
        aws_signin.https_json("GET", "http://portal.test/x", {}, None)


def test_aws_calls_send_json_and_read_json(monkeypatch):
    opener = with_opener(monkeypatch, Answer(b'{"ok": true}'))
    assert aws_signin.https_json("POST", "https://oidc.test/token", {"X-A": "1"}, {"a": 1}) == (200, {"ok": True})
    req = opener.requests[0]
    assert req.data == b'{"a": 1}' and req.get_header("Content-type") == "application/json"
    assert req.get_header("X-a") == "1" and req.get_method() == "POST"
    with_opener(monkeypatch, Answer(b""))
    assert aws_signin.https_json("GET", "https://portal.test/x", {}, None) == (200, {})


def test_an_aws_sign_in_is_never_taken_to_another_address(monkeypatch, tmp_path):
    """A redirect was followed, with the header that holds the person's AWS sign-in, to any address, also one without https."""
    got: list[str | None] = []

    class Elsewhere(BaseHTTPRequestHandler):
        def do_GET(self):
            got.append(self.headers.get("x-amz-sso_bearer_token"))
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"{}")

        def log_message(self, *_):
            pass

    class Aws(Elsewhere):
        def do_GET(self):
            self.send_response(302)
            self.send_header("Location", f"http://127.0.0.1:{elsewhere.server_port}/")
            self.end_headers()

    elsewhere, stand_in = ThreadingHTTPServer(("127.0.0.1", 0), Elsewhere), ThreadingHTTPServer(("127.0.0.1", 0), Aws)
    tls.make(tmp_path, "made-up", [])
    crt, key = tls.files(tmp_path)
    secure = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    secure.load_cert_chain(crt, key)
    stand_in.socket = secure.wrap_socket(stand_in.socket, server_side=True)
    monkeypatch.setenv("SSL_CERT_FILE", str(crt))
    for server in (elsewhere, stand_in):
        threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        status, doc = aws_signin.https_json("GET", f"https://localhost:{stand_in.server_port}/", {"x-amz-sso_bearer_token": "made-up"}, None)
        assert (status, doc, got) == (302, {}, [])
    finally:
        for server in (elsewhere, stand_in):
            server.shutdown()
            server.server_close()


def test_aws_error_answers_keep_their_code(monkeypatch):
    err = urllib.error.HTTPError("https://oidc.test/token", 400, "Bad", {}, io.BytesIO(b'{"error": "slow_down"}'))
    with_opener(monkeypatch, err)
    assert aws_signin.https_json("POST", "https://oidc.test/token", {}, {}) == (400, {"error": "slow_down"})
    odd = urllib.error.HTTPError("https://oidc.test/token", 502, "Bad", {}, io.BytesIO(b"<html>"))
    with_opener(monkeypatch, odd)
    assert aws_signin.https_json("POST", "https://oidc.test/token", {}, {}) == (502, {})
    with_opener(monkeypatch, urllib.error.URLError("no route"))
    with pytest.raises(aws_signin.SignInError, match="did not answer"):
        aws_signin.https_json("GET", "https://portal.test/x", {}, None)


def test_an_aws_answer_cut_off_on_its_way_is_no_answer(monkeypatch):
    with_opener(monkeypatch, http.client.IncompleteRead(b"{"))
    with pytest.raises(aws_signin.SignInError, match="did not answer"):
        aws_signin.https_json("GET", "https://portal.test/x", {}, None)


@pytest.mark.parametrize("cut_off", [http.client.IncompleteRead(b"{"), TimeoutError()])
def test_an_aws_refusal_cut_off_on_its_way_is_no_answer(monkeypatch, cut_off):
    """The words of a refusal are read after its code came: that read can fail too, and gave a server error."""
    class Half(io.BytesIO):
        def read(self, *a):
            raise cut_off
    with_opener(monkeypatch, urllib.error.HTTPError("https://portal.test/x", 400, "Bad", {}, Half()))
    with pytest.raises(aws_signin.SignInError, match="did not answer"):
        aws_signin.https_json("GET", "https://portal.test/x", {}, None)


def test_a_redirect_never_takes_the_sign_in_elsewhere(monkeypatch):
    """Python's own opener sends the headers, the person's sign-in to AWS among them, on to whatever address a redirect names."""
    used, plain = [], aws_signin.channel.opener
    monkeypatch.setattr(aws_signin.channel, "opener", lambda: used.append(plain()) or FakeOpener(Answer(b"{}")))
    aws_signin.https_json("GET", "https://portal.test/x", {"x-amz-sso_bearer_token": "made-up"}, None)
    [asks] = used
    assert not [h for h in asks.handlers if isinstance(h, aws_signin.urllib.request.HTTPRedirectHandler)]


def aws(answers: dict[str, Any]):
    def http(method, url, headers, body):
        for tail, answer in answers.items():
            if tail in url:
                return answer
        return 404, {}
    return http


REG = {"/client/register": (200, {"clientId": "c", "clientSecret": "made-up"})}
DEV = {"/device_authorization": (200, {"deviceCode": "d", "userCode": "U", "verificationUri": "https://device.test/"})}
TOK = {"/token": (200, {"accessToken": "made-up-token"})}


def signed_in(**more):
    s = aws_signin.DeviceSignIn("https://made-up.awsapps.com/start", "us-east-1", aws({**REG, **DEV, **TOK, **more}),
                                clock=lambda: 1000.0)
    s.start()
    assert s.poll() == "done" and s.poll() == "done"     # a second poll answers from memory
    return s


def test_aws_sign_in_refuses_a_bad_start():
    start = "https://made-up.awsapps.com/start"
    with pytest.raises(aws_signin.SignInError, match="client registration"):
        aws_signin.DeviceSignIn(start, "us-east-1", aws({"/client/register": (400, {})})).start()
    with pytest.raises(aws_signin.SignInError, match="access portal address"):
        aws_signin.DeviceSignIn(start, "us-east-1", aws({**REG, "/device_authorization": (200, {"deviceCode": "d"})})).start()
    no_link = {"/device_authorization": (200, {"deviceCode": "d", "userCode": "U", "verificationUri": "http://x.test"})}
    with pytest.raises(aws_signin.SignInError, match="no https link"):
        aws_signin.DeviceSignIn(start, "us-east-1", aws({**REG, **no_link})).start()
    v = aws_signin.DeviceSignIn(start, "us-east-1", aws({**REG, **DEV})).start()
    assert v["link"] == "https://device.test/" and v["expires_in"] == 600
    assert aws_signin.DeviceSignIn(start, "us-east-1", aws({})).poll() == "expired"   # never started


def test_aws_portal_answers_are_checked():
    s = signed_in(**{"/assignment/roles": (200, {"roleList": [{"roleName": "Admin"}, {"roleName": "no spaces!"}, {}]}),
                     "/federation/credentials": (200, {"roleCredentials": {"accessKeyId": "made-up"}})})
    assert s.roles_in("111122223333") == ["Admin"]
    with pytest.raises(aws_signin.SignInError, match="no credentials"):
        s.credentials("111122223333", "Admin")
    odd = signed_in(**{"/assignment/roles": (500, {})})
    with pytest.raises(aws_signin.SignInError, match="account question"):
        odd.roles_in("111122223333")
    ended = signed_in(**{"/assignment/roles": (401, {})})
    with pytest.raises(aws_signin.SignInError, match="sign in again"):
        ended.roles_in("111122223333")
    assert ended.poll() == "expired"                       # the 401 forgot the sign-in


# ------------------------------------------------------------------ the session cookie


def test_a_session_cookie_must_be_whole_signed_and_complete():
    good = session.make(KEY, "u-1", "", ["b", "a", "a"], 60, now=1000.0)
    assert session.read(KEY, good, now=1001.0) == {"id": "u-1", "name": "u-1", "roles": ["a", "b"], "exp": 1060, "iat": 1000}
    assert session.read(KEY, good, now=1060.0) is None
    assert session.read(KEY, "v2." + good[3:], now=1001.0) is None
    assert session.read(KEY, "v1.only-two", now=1001.0) is None
    assert session.read(b"x" * 40, good, now=1001.0) is None

    def signed(payload: bytes) -> str:
        import hashlib
        import hmac
        body = base64url.encode(payload)
        return f"v1.{body}.{base64url.encode(hmac.new(KEY, f'v1.{body}'.encode(), hashlib.sha256).digest())}"

    assert session.read(KEY, signed(b"not json"), now=1001.0) is None
    assert session.read(KEY, signed(b"[1]"), now=1001.0) is None
    assert session.read(KEY, signed(json.dumps({"exp": 2000, "roles": []}).encode()), now=1001.0) is None
    assert session.read(KEY, signed(json.dumps({"exp": 2000, "sub": "u", "roles": "admin"}).encode()), now=1001.0) is None
