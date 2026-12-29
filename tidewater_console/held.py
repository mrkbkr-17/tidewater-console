"""How many requests the console holds at once.

Each request is capped (limits.py: 1 MB, 8,000 characters); their number was not. A hundred tabs, a script in a loop or a
proxy gone wrong could each send a body the console keeps until its route is done, or wait on a slow tool, until the
memory or the connections ran out and nobody got an answer. Now at most MAX_HELD requests are at work at the same time,
and at most MAX_SENDING of them carry a body (so at most MAX_SENDING MB of bodies are kept, and as many thrown away).
One more is answered at once with 429, Retry-After and plain words, before a byte of its body is read and before any
route or tool sees it: nothing was changed, so the page may say "try again". /healthz is always answered (asked as it is meant, without
a body), so whatever watches the console does not take busy for down.

The connections themselves are capped in server.py, a body that arrives too slowly in limits.py.
"""

from __future__ import annotations

import logging
import time

from starlette.types import ASGIApp, Receive, Scope, Send

from . import limits

MAX_HELD = 100  # requests at work at once
MAX_SENDING = 20  # of them, with a body (each at most limits.MAX_REQUEST)
RETRY_SECONDS = 5  # Retry-After
ALWAYS = ("/healthz",)
# Asked by End user services' app for a request that is counted already. Exactly the addresses end_user_api.py guards, where a call without
# the app's key is refused before its body is read: any other address here would let everybody past the count.
FOR_APP = "/api/end-user/v1/"
LOG_EVERY = 60.0  # seconds: one line for all the refusals in between, never one each

log = logging.getLogger(__name__)


def sends(scope: Scope) -> bool:
    """The request says it carries a body (a length that is not 0, or chunks)."""
    for name, value in scope.get("headers") or ():
        if name == b"transfer-encoding" or (name == b"content-length" and value.strip() not in (b"", b"0")):
            return True
    return False


def always(scope: Scope, for_app: bool = True) -> bool:
    """Whether the request goes through uncounted: the health check without a body, and the app's calls for a request that is counted
    already. for_app: those calls are guarded here."""
    if scope.get("path") in ALWAYS:
        return scope.get("method") in ("GET", "HEAD") and not sends(scope)
    return for_app and scope.get("path", "").startswith(FOR_APP)


class Refusals:
    """The log line for busy answers: the first at once, then a count at most every LOG_EVERY seconds."""

    def __init__(self) -> None:
        self.since = 0
        self.said = float("-inf")

    def one(self, why: str) -> None:
        """Counts one refusal, and writes the line when it is time."""
        self.since += 1
        now = time.monotonic()
        if now - self.said >= LOG_EVERY:
            log.warning("busy: %d request(s) answered 'busy' (%s)", self.since, why)
            self.since, self.said = 0, now


refusals = Refusals()


async def busy(scope: Scope, receive: Receive, send: Send, why: str, close: bool = False) -> None:
    """The busy answer. A body on its way is not read: the connection ends with the answer (close: it ends anyway)."""
    refusals.one(why)
    await limits.refuse(scope, receive, send, 429, close=close or sends(scope), headers={"Retry-After": str(RETRY_SECONDS)})


class Held:
    """ASGI middleware, outside the body limit: counts the requests at work and refuses one over the cap."""

    def __init__(self, app: ASGIApp, most: int | None = None, sending: int | None = None, for_app: bool = True) -> None:
        """for_app: False where nothing guards the calls of End user services' app (the sample), so they are counted like any other."""
        self.app, self.for_app = app, for_app
        self.most = most  # None: the module's number, read at each request
        self.most_sending = sending
        self.held = 0
        self.sending = 0

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or always(scope, self.for_app):
            await self.app(scope, receive, send)
            return
        most = MAX_HELD if self.most is None else self.most
        most_sending = MAX_SENDING if self.most_sending is None else self.most_sending
        body = sends(scope)
        if self.held >= most or (body and self.sending >= most_sending):
            await busy(scope, receive, send, f"{self.held} at work, {self.sending} with a body")
            return
        self.held += 1
        self.sending += body
        try:
            await self.app(scope, receive, send)
        finally:
            self.held -= 1
            self.sending -= body
