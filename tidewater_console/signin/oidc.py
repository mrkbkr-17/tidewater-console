"""OpenID Connect pieces for the Entra provider: PKCE, the ID token's signature and claims, the identity provider's
keys. No new dependency: RS256 is checked with `cryptography` (already used for SAML), HTTP is the standard library.
"""

from __future__ import annotations

import hashlib
import http.client
import json
import logging
import secrets
import threading
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from typing import Any, Callable, Mapping

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

from .. import base64url, json_depth

log = logging.getLogger("tidewater_console.signin")

SKEW = timedelta(minutes=2)
MAX_BYTES = 256 * 1024

# fetch(url, form): GET when form is None, else a form POST; answers the JSON body. Tests pass a fake one.
Fetch = Callable[[str, Mapping[str, str] | None], dict[str, Any]]


class OidcRefused(Exception):
    """An answer of the identity provider that cannot be used. reason: a short code; the message is safe to show."""

    def __init__(self, reason: str, message: str) -> None:
        super().__init__(message)
        self.reason = reason


def new_pkce() -> tuple[str, str]:
    """(verifier, S256 challenge)."""
    verifier = secrets.token_urlsafe(48)
    return verifier, base64url.encode(hashlib.sha256(verifier.encode()).digest())


def http_fetch(url: str, form: Mapping[str, str] | None = None) -> dict[str, Any]:
    """HTTPS only, 10 seconds, at most 256 KB, JSON back. An error answer's JSON is returned too (it names the error)."""
    if not url.startswith("https://"):
        raise OidcRefused("not_https", "The identity provider's address must be https.")
    data = None if form is None else urllib.parse.urlencode(dict(form)).encode()
    req = urllib.request.Request(url, data=data, headers={"Accept": "application/json"})
    try:
        try:
            with urllib.request.urlopen(req, timeout=10) as r:  # noqa: S310 (https checked above)
                body = r.read(MAX_BYTES + 1)
        except urllib.error.HTTPError as e:
            body = e.read(MAX_BYTES + 1)
    except (OSError, http.client.HTTPException) as e:  # also an answer that was cut off half way
        raise OidcRefused("unreachable", f"The identity provider did not answer ({type(e).__name__}).") from None
    if len(body) > MAX_BYTES:
        raise OidcRefused("too_big", "The identity provider's answer was too big.")
    try:
        doc = json_depth.loads(body)
    except ValueError:
        raise OidcRefused("not_json", "The identity provider's answer was not JSON.") from None
    if not isinstance(doc, dict):
        raise OidcRefused("not_json", "The identity provider's answer was not a JSON object.")
    return doc


def rsa_key(jwk: Mapping[str, Any]) -> rsa.RSAPublicKey:
    """The public key in one entry of the provider's key list. KeyError or ValueError when it is not one."""
    n = int.from_bytes(base64url.decode(str(jwk["n"])), "big")
    e = int.from_bytes(base64url.decode(str(jwk["e"])), "big")
    return rsa.RSAPublicNumbers(e, n).public_key()


class Keys:
    """The identity provider's signing keys by kid, fetched on first use and again (at most once a minute) when a
    token names a kid not seen yet: that is how a key rotation is picked up. A fetch that brings no key does not count:
    the keys known so far stay, and the next sign-in asks again."""

    def __init__(self, url: str, fetch: Fetch) -> None:
        self.url, self.fetch = url, fetch
        self.lock = threading.Lock()
        self.keys: dict[str, rsa.RSAPublicKey] = {}
        self.fetched: datetime | None = None

    def get(self, kid: str, now: datetime) -> rsa.RSAPublicKey | None:
        """The key with this kid, or None when the provider does not publish it."""
        with self.lock:
            if kid not in self.keys and (self.fetched is None or now - self.fetched > timedelta(minutes=1)):
                doc = self.fetch(self.url, None)
                found = {}
                unread = 0
                for k in doc.get("keys") or []:
                    if isinstance(k, dict) and k.get("kty") == "RSA" and k.get("use", "sig") == "sig" and k.get("kid"):
                        try:
                            found[str(k["kid"])] = rsa_key(k)
                        except (KeyError, ValueError):
                            unread += 1  # the other keys still count; a token signed with this one is refused in words
                if unread:
                    # Said in the log: the person only reads that the
                    # token's key is not known, and the administrator had nothing to go on. A count, never a key.
                    log.warning("%d of the identity provider's signing keys could not be read and are not used", unread)
                if found:
                    self.keys, self.fetched = found, now
            return self.keys.get(kid)


def check_id_token(token: str, keys: Keys, *, issuer: str, audience: str, nonce: str, tenant: str,
                   now: datetime) -> dict[str, Any]:
    """The ID token's claims once every check passes: RS256 only, a known key, the signature, issuer, audience,
    tenant, times with a small skew, and the nonce of the sign-in started here."""
    parts = token.split(".") if isinstance(token, str) else []
    if len(parts) != 3:
        raise OidcRefused("malformed", "The ID token is not a signed token.")
    try:
        header = json_depth.loads(base64url.decode(parts[0]))
        claims = json_depth.loads(base64url.decode(parts[1]))
        sig = base64url.decode(parts[2])
    except (ValueError, json.JSONDecodeError):
        raise OidcRefused("malformed", "The ID token could not be read.") from None
    if not isinstance(header, dict) or not isinstance(claims, dict):
        raise OidcRefused("malformed", "The ID token could not be read.")
    if header.get("alg") != "RS256":
        raise OidcRefused("bad_alg", "The ID token is not signed with RS256.")
    key = keys.get(str(header.get("kid", "")), now)
    if key is None:
        raise OidcRefused("unknown_key", "The ID token is signed with a key the identity provider does not publish.")
    try:
        key.verify(sig, f"{parts[0]}.{parts[1]}".encode(), padding.PKCS1v15(), hashes.SHA256())
    except InvalidSignature:
        raise OidcRefused("bad_signature", "The ID token's signature does not match.") from None
    if claims.get("iss") != issuer:
        raise OidcRefused("wrong_issuer", "The ID token comes from another issuer.")
    if claims.get("aud") != audience:
        raise OidcRefused("wrong_audience", "The ID token is for another application.")
    if claims.get("tid") != tenant:
        raise OidcRefused("wrong_tenant", "The ID token comes from another tenant.")
    t = now.timestamp()
    exp, nbf, iat = claims.get("exp"), claims.get("nbf", claims.get("iat")), claims.get("iat")
    if not isinstance(exp, (int, float)) or exp <= t - SKEW.total_seconds():
        raise OidcRefused("expired", "The ID token is out of date. Sign in again.")
    for v in (nbf, iat):
        if v is not None and (not isinstance(v, (int, float)) or v > t + SKEW.total_seconds()):
            raise OidcRefused("not_yet", "The ID token is not valid yet (check the clock).")
    if not nonce or not isinstance(claims.get("nonce"), str) or not secrets.compare_digest(claims["nonce"], nonce):
        raise OidcRefused("wrong_nonce", "The ID token does not answer the sign-in started here.")
    if not isinstance(claims.get("oid"), str) or not claims["oid"]:
        raise OidcRefused("no_person", "The ID token does not name the person (no oid).")
    return claims
