"""A fake SAML identity provider for the sign-in tests: it signs test assertions with a test key. Nothing reaches
a real identity provider."""

from __future__ import annotations

import base64
import secrets
import zlib
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import parse_qs, urlsplit

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from lxml import etree

SP_ENTITY = "https://console.test/signin/saml"
ACS = "https://console.test/signin/saml/acs"
IDP_ENTITY = "https://idp.test/saml"
IDP_SSO = "https://idp.test/start"
IDP_LOGOUT = "https://idp.test/logout"


class FakeClock:
    """Stands still until a test moves it. It starts when it is made, not when the test run starts: a sign-in lasts 5 minutes, and
    a console with a real clock refused those of a run that reached it later."""

    def __init__(self, now: datetime | None = None) -> None:
        self.now = now or datetime.now(timezone.utc).replace(microsecond=0)

    def __call__(self) -> datetime:
        return self.now

    def move(self, **kw: Any) -> None:
        self.now += timedelta(**kw)


def make_key_and_cert(name: str = "Fake IdP") -> tuple[Any, str]:
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(datetime(2026, 1, 1, tzinfo=timezone.utc))
            .not_valid_after(datetime(2036, 1, 1, tzinfo=timezone.utc)).sign(key, hashes.SHA256()))
    return key, cert.public_bytes(serialization.Encoding.PEM).decode()


def _t(d: datetime) -> str:
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class FakeIdP:
    def __init__(self, clock: FakeClock) -> None:
        self.clock = clock
        self.key, self.cert = make_key_and_cert()
        self.other_key, self.other_cert = make_key_and_cert("Someone else")

    def env(self) -> dict[str, str]:
        return {"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_SAML_SP_ENTITY_ID": SP_ENTITY,
                "TIDEWATER_CONSOLE_SAML_ACS_URL": ACS, "TIDEWATER_CONSOLE_SAML_IDP_ENTITY_ID": IDP_ENTITY,
                "TIDEWATER_CONSOLE_SAML_IDP_SSO_URL": IDP_SSO, "TIDEWATER_CONSOLE_SAML_LOGOUT_URL": IDP_LOGOUT,
                "TIDEWATER_CONSOLE_SAML_IDP_CERT": self.cert, "TIDEWATER_CONSOLE_ADMIN_GROUP": "console-admins",
                "TIDEWATER_CONSOLE_GROUP_ROLES": "readers=reader", "TIDEWATER_CONSOLE_URL": "https://console.test"}

    def response(self, user_id: str = "u-robin", name: str = "Robin", email: str = "robin@example.com",
                 groups: tuple[str, ...] | None = ("edw-admins",), in_response_to: str | None = None,
                 audience: str = SP_ENTITY, recipient: str = ACS, issuer: str = IDP_ENTITY,
                 lifetime: timedelta = timedelta(minutes=5), not_before: datetime | None = None,
                 authn_class: str = "urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport",
                 mfa: str | None = None, sign: str = "assertion", key: Any = None, cert: str | None = None,
                 assertion_id: str | None = None, authn_instant: datetime | None = None,
                 usernames: tuple[str, ...] = (), tamper: str | None = None, status: str = "urn:oasis:names:tc:SAML:2.0:status:Success",
                 session_end: datetime | None = None,
                 name_format: str = "urn:oasis:names:tc:SAML:2.0:nameid-format:persistent") -> str:
        now = self.clock()
        aid = assertion_id or "_a" + secrets.token_hex(16)
        ends = f' SessionNotOnOrAfter="{_t(session_end)}"' if session_end else ""
        irt = f' InResponseTo="{in_response_to}"' if in_response_to else ""
        attrs = f'<saml:Attribute Name="email"><saml:AttributeValue>{email}</saml:AttributeValue></saml:Attribute>' \
                f'<saml:Attribute Name="name"><saml:AttributeValue>{name}</saml:AttributeValue></saml:Attribute>'
        if groups is not None:
            attrs += '<saml:Attribute Name="groups">' + "".join(
                f"<saml:AttributeValue>{g}</saml:AttributeValue>" for g in groups) + "</saml:Attribute>"
        if usernames:
            attrs += '<saml:Attribute Name="username">' + "".join(
                f"<saml:AttributeValue>{u}</saml:AttributeValue>" for u in usernames) + "</saml:Attribute>"
        if mfa is not None:
            attrs += f'<saml:Attribute Name="amr"><saml:AttributeValue>{mfa}</saml:AttributeValue></saml:Attribute>'
        nb = not_before or (now - timedelta(seconds=30))
        assertion = (
            f'<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="{aid}" Version="2.0" '
            f'IssueInstant="{_t(now)}"><saml:Issuer>{issuer}</saml:Issuer>'
            f'<saml:Subject><saml:NameID Format="{name_format}">{user_id}</saml:NameID>'
            f'<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer">'
            f'<saml:SubjectConfirmationData Recipient="{recipient}" NotOnOrAfter="{_t(now + lifetime)}"{irt}/>'
            f'</saml:SubjectConfirmation></saml:Subject>'
            f'<saml:Conditions NotBefore="{_t(nb)}" NotOnOrAfter="{_t(now + lifetime)}">'
            f'<saml:AudienceRestriction><saml:Audience>{audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions>'
            f'<saml:AuthnStatement AuthnInstant="{_t(authn_instant or now)}" SessionIndex="s1"{ends}>'
            f'<saml:AuthnContext><saml:AuthnContextClassRef>{authn_class}</saml:AuthnContextClassRef></saml:AuthnContext>'
            f'</saml:AuthnStatement><saml:AttributeStatement>{attrs}</saml:AttributeStatement></saml:Assertion>'
        )
        from signxml import XMLSigner, methods
        signer = XMLSigner(method=methods.enveloped, signature_algorithm="rsa-sha256", digest_algorithm="sha256",
                           c14n_algorithm="http://www.w3.org/2001/10/xml-exc-c14n#")
        k, c = key or self.key, cert or self.cert
        a_el = etree.fromstring(assertion.encode())
        if sign == "assertion":
            a_el = signer.sign(a_el, key=k, cert=c, reference_uri=aid)
        if tamper == "email":
            # Changed after signing: the signature no longer checks out.
            for v in a_el.iter("{urn:oasis:names:tc:SAML:2.0:assertion}AttributeValue"):
                if v.text == email:
                    v.text = "evil@example.com"
        a_xml = etree.tostring(a_el).decode()
        rid = "_r" + secrets.token_hex(16)
        resp = (f'<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" '
                f'xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="{rid}" Version="2.0" '
                f'IssueInstant="{_t(now)}" Destination="{recipient}"{irt}><saml:Issuer>{issuer}</saml:Issuer>'
                f'<samlp:Status><samlp:StatusCode Value="{status}"/></samlp:Status>{a_xml}</samlp:Response>')
        r_el = etree.fromstring(resp.encode())
        if sign == "response":
            r_el = signer.sign(r_el, key=k, cert=c, reference_uri=rid)
        if tamper == "wrap":
            # Signature wrapping: a second, unsigned assertion with another person in front.
            evil = etree.fromstring(assertion.replace(user_id, "u-evil").replace(aid, "_evil").encode())
            r_el.insert(2, evil)
        return base64.b64encode(etree.tostring(r_el)).decode()

    @staticmethod
    def request_id(redirect_url: str) -> str:
        q = parse_qs(urlsplit(redirect_url).query)
        return q["RelayState"][0]

    @staticmethod
    def request_xml(redirect_url: str) -> str:
        """The AuthnRequest in the address, as the identity provider reads it."""
        q = parse_qs(urlsplit(redirect_url).query)
        return zlib.decompress(base64.b64decode(q["SAMLRequest"][0]), -15).decode()
