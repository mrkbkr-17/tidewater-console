"""Who a person is in AWS, asked with their own short-lived credentials (plugins/files_signin.py). No SDK: signed by hand.

One call, to AWS's own address for the sign-in region: https://sts.<region>.amazonaws.com, GetCallerIdentity. It only reads. The
credentials are held in memory by the caller. Nothing here is written to disk or logged.
"""

from __future__ import annotations

import hashlib
import hmac
import time
from typing import Any, Callable

from .aws_signin import REGION, Http, SignInError


class AwsRefused(SignInError):
    """AWS answered with an error. `code` is AWS's own short name for it."""

    def __init__(self, code: str, plain: str) -> None:
        super().__init__(plain)
        self.code = code


class NoAnswer(SignInError):
    """No answer, or AWS's own fault: a change may or may not have happened."""


def _hmac(key: bytes, text: str) -> bytes:
    return hmac.new(key, text.encode(), hashlib.sha256).digest()


def sign(creds: dict[str, str], service: str, region: str, host: str, headers: dict[str, str], body: bytes, now: float) -> dict[str, str]:
    """AWS Signature Version 4 for a POST to / with no query (AWS's public signing steps)."""
    stamp = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(now))
    day = stamp[:8]
    h = {"host": host, "x-amz-date": stamp, "x-amz-security-token": creds["session_token"],
         **{k.lower(): v for k, v in headers.items()}}
    names = ";".join(sorted(h))
    request = "\n".join(["POST", "/", "", *(f"{k}:{h[k].strip()}" for k in sorted(h)), "", names, hashlib.sha256(body).hexdigest()])
    scope = f"{day}/{region}/{service}/aws4_request"
    text = "\n".join(["AWS4-HMAC-SHA256", stamp, scope, hashlib.sha256(request.encode()).hexdigest()])
    key = _hmac(_hmac(_hmac(_hmac(("AWS4" + creds["secret_access_key"]).encode(), day), region), service), "aws4_request")
    mark = hmac.new(key, text.encode(), hashlib.sha256).hexdigest()
    return {**headers, "X-Amz-Date": stamp, "X-Amz-Security-Token": creds["session_token"],
            "Authorization": f"AWS4-HMAC-SHA256 Credential={creds['access_key_id']}/{scope}, SignedHeaders={names}, Signature={mark}"}


class Aws:
    """Calls with one set of credentials."""

    def __init__(self, creds: dict[str, str], region: str, http: Http, clock: Callable[[], float] = time.time) -> None:
        if not REGION.fullmatch(region):
            raise SignInError("not an AWS region")
        self.creds, self.region, self.http, self.clock = creds, region, http, clock

    def _send(self, service: str, headers: dict[str, str], body: bytes) -> Any:
        host = f"{service}.{self.region}.amazonaws.com"
        try:
            st, doc = self.http("POST", f"https://{host}/", sign(self.creds, service, self.region, host, headers, body, self.clock()), body)
        except SignInError:
            raise NoAnswer("AWS did not answer") from None
        doc = doc if isinstance(doc, dict) else {}
        if st == 200:
            return doc
        inner = doc.get("Error") if isinstance(doc.get("Error"), dict) else {}
        code = str(doc.get("__type") or inner.get("Code") or "").rsplit("#", 1)[-1].split(":", 1)[0][:80]
        if st >= 500:
            raise NoAnswer("AWS had a problem of its own")
        raise AwsRefused(code, f"AWS refused ({code or st})")

    def user_name(self) -> str:
        """The person's name in IAM Identity Center: AWS names the session after it."""
        doc = self._send("sts", {"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"},
                         b"Action=GetCallerIdentity&Version=2011-06-15")
        try:
            arn = doc["GetCallerIdentityResponse"]["GetCallerIdentityResult"]["Arn"]
        except (KeyError, TypeError):
            arn = ""
        parts = str(arn).split("/")
        return parts[2] if len(parts) == 3 and parts[1].startswith("AWSReservedSSO_") else ""
