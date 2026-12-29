"""Signing in to AWS from the console: IAM Identity Center's device code, no SDK.

A person signs in with their own login; the console gets short-lived role credentials for the account and role
they pick, keeps them in memory, and drops them at the end. Nothing is written to disk or
logged. The calls are AWS's public, unsigned sign-in endpoints:

    POST https://oidc.<region>.amazonaws.com/client/register          a short-lived public client for this sign-in
    POST https://oidc.<region>.amazonaws.com/device_authorization     the code the admin confirms in their browser
    POST https://oidc.<region>.amazonaws.com/token                    polled until confirmed
    GET  https://portal.sso.<region>.amazonaws.com/assignment/roles, /federation/credentials

Settings (live mode): TIDEWATER_CONSOLE_INSTALL_AWS_START_URL (the access portal address, https) and
TIDEWATER_CONSOLE_INSTALL_AWS_REGION (where Identity Center runs, default us-east-1).
"""

from __future__ import annotations

import http.client
import json
import re
import time
import urllib.error
import urllib.request
from typing import Any, Callable
from urllib.parse import urlencode

from . import channel, json_depth
from .stamp import utc

# How AWS writes a region and an account's number: every part of the console takes these from here, also inside a longer pattern.
A_REGION = r"[a-z]{2}(?:-[a-z]+)+-[0-9]"
AN_ACCOUNT = r"[0-9]{12}"
REGION, ACCOUNT = re.compile(A_REGION), re.compile(AN_ACCOUNT)
ROLE = re.compile(r"[\w+=,.@-]{1,64}")
DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code"

# One call: (method, url, headers, body) -> (status, parsed JSON). The body is JSON to write, bytes already written (a signed
# call: aws_org.py) or None. Tests hand in their own.
Http = Callable[[str, str, dict[str, str], "dict[str, Any] | bytes | None"], "tuple[int, Any]"]


class SignInError(Exception):
    """The sign-in to AWS did not go on. plain: words for the page, with nothing secret in them."""

    def __init__(self, plain: str, status: int = 0) -> None:
        super().__init__(plain)
        self.plain, self.status = plain, status  # status: AWS's own answer to a question about accounts, 0 for none


def https_json(method: str, url: str, headers: dict[str, str], body: dict[str, Any] | bytes | None) -> tuple[int, Any]:
    """One call over https, without a proxy and without following a redirect: (status, the JSON of the answer, {} for a refusal that has
    none). SignInError when nothing usable came back."""
    if not url.startswith("https://"):
        raise SignInError("AWS sign-in addresses are https only")
    data = body if isinstance(body, bytes) or body is None else json.dumps(body).encode()
    h = {"Accept": "application/json", "User-Agent": "tidewater-console", **headers}
    if data is not None and data is not body:
        h["Content-Type"] = "application/json"
    try:
        # No redirect is followed: the headers may hold the person's sign-in, or a signature made with it, which are for this address only.
        try:
            with channel.opener().open(urllib.request.Request(url, data=data, method=method, headers=h), timeout=20) as r:
                return r.status, json_depth.loads(r.read(1_000_000) or b"{}")
        except urllib.error.HTTPError as e:
            said = e.read(100_000)  # may be cut off half way too: then it is no answer, as below
            try:
                return e.code, json_depth.loads(said or b"{}")
            except ValueError:
                return e.code, {}
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError):
        raise SignInError("AWS sign-in did not answer") from None


def check_settings(start_url: str, region: str) -> None:
    """SignInError, naming the setting, unless both could be AWS's."""
    if not start_url.startswith("https://") or len(start_url) > 300:
        raise SignInError("TIDEWATER_CONSOLE_INSTALL_AWS_START_URL must be your AWS access portal's https address")
    if not REGION.fullmatch(region):
        raise SignInError("TIDEWATER_CONSOLE_INSTALL_AWS_REGION must be an AWS region, like us-east-1")


class DeviceSignIn:
    """One admin's sign-in for one install. Everything stays in this object; drop() forgets it."""

    def __init__(self, start_url: str, region: str, http: Http = https_json,
                 clock: Callable[[], float] = time.time, name: str = "tidewater-console-install") -> None:
        check_settings(start_url, region)
        self.name = name  # AWS's own page names the app that asks by it
        self.start_url, self.region, self.http, self.clock = start_url, region, http, clock
        self.oidc = f"https://oidc.{region}.amazonaws.com"
        self.portal = f"https://portal.sso.{region}.amazonaws.com"
        self._client: dict[str, str] | None = None
        self._device: dict[str, Any] | None = None
        self._token: str | None = None
        self._next_poll = 0.0
        self.expires = 0.0

    @property
    def signed_in(self) -> bool:
        """Whether AWS has confirmed the person; it may have ended at AWS since."""
        return self._token is not None

    def start(self) -> dict[str, Any]:
        """Ask for a device code: the admin opens the link (code filled in) and confirms it."""
        st, c = self.http("POST", f"{self.oidc}/client/register", {},
                          {"clientName": self.name, "clientType": "public"})
        if st != 200 or not isinstance(c, dict) or not c.get("clientId") or not c.get("clientSecret"):
            raise SignInError("AWS sign-in refused to start (client registration)")
        self._client = {"clientId": c["clientId"], "clientSecret": c["clientSecret"]}
        st, d = self.http("POST", f"{self.oidc}/device_authorization", {}, {**self._client, "startUrl": self.start_url})
        if st != 200 or not isinstance(d, dict) or not d.get("deviceCode") or not d.get("userCode"):
            raise SignInError("AWS sign-in refused to start (check the access portal address)")
        link = d.get("verificationUriComplete") or d.get("verificationUri")
        if not isinstance(link, str) or not link.startswith("https://"):
            raise SignInError("AWS sign-in gave no https link")
        self._device = {"deviceCode": d["deviceCode"], "interval": max(1, int(d.get("interval") or 5))}
        self.expires = self.clock() + int(d.get("expiresIn") or 600)
        self._next_poll = self.clock()
        return {"user_code": str(d["userCode"])[:20], "link": link, "expires_in": int(d.get("expiresIn") or 600)}

    def poll(self) -> str:
        """pending, done, expired or denied. Asks AWS at most once per the interval it gave."""
        if self._token:
            return "done"
        if not self._device or not self._client:
            return "expired"
        if self.clock() > self.expires:
            self.drop()
            return "expired"
        if self.clock() < self._next_poll:
            return "pending"
        st, t = self.http("POST", f"{self.oidc}/token", {}, {**self._client, "grantType": DEVICE_GRANT,
                                                             "deviceCode": self._device["deviceCode"]})
        err = t.get("error") if isinstance(t, dict) else None
        if st == 200 and isinstance(t, dict) and isinstance(t.get("accessToken"), str):
            self._token = t["accessToken"]
            self._device = None
            return "done"
        if err == "slow_down":
            self._device["interval"] += 5
        if err in ("authorization_pending", "slow_down"):
            self._next_poll = self.clock() + self._device["interval"]
            return "pending"
        self.drop()
        return "denied" if err == "access_denied" else "expired"

    def _portal(self, path: str, query: dict[str, str]) -> Any:
        if not self._token:
            raise SignInError("sign in to AWS first")
        st, doc = self.http("GET", f"{self.portal}{path}?{urlencode(query)}", {"x-amz-sso_bearer_token": self._token}, None)
        if st == 401:
            self.drop()
            raise SignInError("the AWS sign-in ended: sign in again")
        if st != 200 or not isinstance(doc, dict):
            raise SignInError("AWS did not answer the account question", st)
        return doc

    def roles_in(self, account_id: str) -> list[str]:
        """The roles AWS gives this person in one account; none when it has nothing for them there."""
        out: list[str] = []
        query = {"account_id": account_id, "max_result": "100"}
        for _ in range(10):
            try:
                doc = self._portal("/assignment/roles", query)
            except SignInError as e:
                if e.status in (400, 403, 404):
                    return []
                raise
            found = doc.get("roleList") if isinstance(doc.get("roleList"), list) else []
            out += [r["roleName"] for r in found if isinstance(r, dict) and isinstance(r.get("roleName"), str)
                    and ROLE.fullmatch(r["roleName"])]
            if not isinstance(doc.get("nextToken"), str) or not doc["nextToken"]:
                break
            query["next_token"] = doc["nextToken"]
        return list(dict.fromkeys(out))

    def credentials(self, account_id: str, role: str) -> dict[str, str]:
        """Short-lived role credentials for the setup runs (held by the caller in memory only)."""
        if not ACCOUNT.fullmatch(account_id or "") or not ROLE.fullmatch(role or ""):
            raise SignInError("pick an account and a role")
        doc = self._portal("/federation/credentials", {"account_id": account_id, "role_name": role})
        rc = doc.get("roleCredentials") if isinstance(doc.get("roleCredentials"), dict) else {}
        keys = ("accessKeyId", "secretAccessKey", "sessionToken")
        if not all(isinstance(rc.get(k), str) and rc[k] for k in keys):
            raise SignInError("AWS gave no credentials for that role")
        # region is the sign-in region (where IAM Identity Center runs), named again as signin_region: it is not where
        # a tool's buckets go, which is a setting of its own (the first run's bucket_region).
        out = {"access_key_id": rc["accessKeyId"], "secret_access_key": rc["secretAccessKey"],
               "session_token": rc["sessionToken"], "region": self.region, "signin_region": self.region,
               "account_id": account_id}
        ends = rc.get("expiration")     # AWS gives milliseconds since 1970
        if isinstance(ends, int) and not isinstance(ends, bool) and 0 < ends < 10**14:
            out["expires_at"] = utc(ends // 1000)
        return out

    def drop(self) -> None:
        """Forgets the code and the sign-in. AWS is not told: they run out there by themselves."""
        self._client = self._device = None
        self._token = None
