"""A fake Microsoft Entra ID for the sign-in tests: it signs test ID tokens with a test key and answers the token
and keys addresses through an injected fetch. Nothing reaches a real identity provider; every ID here is made up."""

from __future__ import annotations

import base64
import hashlib
import json
import time
from typing import Any, Mapping
from urllib.parse import parse_qs, urlsplit

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa

TENANT = "00000000-1111-2222-3333-4444aaaa4444"
CLIENT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
AUTH = "https://login.microsoftonline.com"
BASE = f"{AUTH}/{TENANT}"
ISSUER = f"{BASE}/v2.0"
SECRET = "made-up-client-secret"  # secret-check: made up
ADMINS = "11111111-0000-0000-0000-00000000000a"
READERS = "11111111-0000-0000-0000-00000000000b"


def b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def new_key() -> Any:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def jwk(key: Any, kid: str) -> dict[str, str]:
    n = key.public_key().public_numbers()
    return {"kty": "RSA", "use": "sig", "kid": kid, "n": b64(n.n.to_bytes((n.n.bit_length() + 7) // 8, "big")),
            "e": b64(n.e.to_bytes(3, "big"))}


class FakeEntra:
    def __init__(self) -> None:
        self.key, self.kid = new_key(), "kid-1"
        self.published = {self.kid: self.key}
        self.codes: dict[str, dict[str, Any]] = {}
        self.key_fetches = 0
        self.token_posts: list[dict[str, str]] = []

    def env(self, secret_file: str) -> dict[str, str]:
        return {"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_PROVIDER": "entra",
                "TIDEWATER_CONSOLE_ENTRA_TENANT_ID": TENANT, "TIDEWATER_CONSOLE_ENTRA_CLIENT_ID": CLIENT,
                "TIDEWATER_CONSOLE_ENTRA_CLIENT_SECRET_FILE": secret_file,
                "TIDEWATER_CONSOLE_ADMIN_GROUP": ADMINS, "TIDEWATER_CONSOLE_GROUP_ROLES": f"{READERS}=reader",
                "TIDEWATER_CONSOLE_URL": "https://console.test"}

    def token(self, claims: Mapping[str, Any], key: Any = None, kid: str | None = None, alg: str = "RS256") -> str:
        head = b64(json.dumps({"alg": alg, "typ": "JWT", "kid": kid or self.kid}).encode())
        body = b64(json.dumps(dict(claims)).encode())
        sig = (key or self.key).sign(f"{head}.{body}".encode(), padding.PKCS1v15(), hashes.SHA256())
        return f"{head}.{body}.{b64(sig)}"

    def claims(self, nonce: str, **over: Any) -> dict[str, Any]:
        now = int(time.time())
        c = {"iss": ISSUER, "aud": CLIENT, "tid": TENANT, "oid": "oid-robin", "name": "Robin",
             "preferred_username": "robin@example.com", "groups": [ADMINS], "nonce": nonce, "iat": now, "nbf": now,
             "exp": now + 3600, "ver": "2.0"}
        c.update(over)
        return {k: v for k, v in c.items() if v is not None}

    def sign_in(self, authorize_url: str, token: str | None = None, **over: Any) -> dict[str, str]:
        """What Entra posts back after the person signs in: the code (the ID token waits behind it) and the state."""
        q = {k: v[0] for k, v in parse_qs(urlsplit(authorize_url).query).items()}
        assert authorize_url.startswith(f"{BASE}/oauth2/v2.0/authorize?")
        assert q["client_id"] == CLIENT and q["response_mode"] == "form_post" and q["code_challenge_method"] == "S256"
        code = f"code-{len(self.codes)}"
        self.codes[code] = {"challenge": q["code_challenge"], "redirect": q["redirect_uri"],
                            "id_token": token or self.token(self.claims(q["nonce"], **over))}
        return {"code": code, "state": q["state"]}

    @staticmethod
    def nonce(authorize_url: str) -> str:
        return parse_qs(urlsplit(authorize_url).query)["nonce"][0]

    def fetch(self, url: str, form: Mapping[str, str] | None) -> dict[str, Any]:
        if url == f"{BASE}/discovery/v2.0/keys" and form is None:
            self.key_fetches += 1
            return {"keys": [jwk(k, kid) for kid, k in self.published.items()]}
        if url == f"{BASE}/oauth2/v2.0/token" and form is not None:
            self.token_posts.append(dict(form))
            got = self.codes.pop(form.get("code", ""), None)
            if got is None or form.get("client_secret") != SECRET or form.get("client_id") != CLIENT:
                return {"error": "invalid_grant"}
            challenge = b64(hashlib.sha256(form.get("code_verifier", "").encode()).digest())
            if challenge != got["challenge"] or form.get("redirect_uri") != got["redirect"]:
                return {"error": "invalid_grant"}
            return {"token_type": "Bearer", "id_token": got["id_token"]}
        raise AssertionError(f"unexpected fetch {url}")
