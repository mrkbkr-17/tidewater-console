"""A change is carried out once, also when the browser sends it twice.

When the line is cut after a change was sent and before its answer came (a laptop that slept, a network that changed, a
restarted proxy), a browser may send the same request again by itself; Chromium does, up to six times, and tells the
page nothing. The page names each press in X-Tidewater-Once. The first request with a name goes to its route; another
one waits for that and gets the same answer. Requests without the header (the command line, other tools) pass as they are.

Names and answers are kept in memory for a short while only, and an answer is given only to the same session, page address
and method. This is about one press, not about who may do what.
"""

from __future__ import annotations

import asyncio
import hashlib
import re
import time
from collections.abc import Callable

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import errors

HEADER = b"x-tidewater-once"
NAME = re.compile(rb"[A-Za-z0-9-]{16,64}")
# A download link changes nothing, and it carries a part of the person's AWS sign-in: never kept, and asked for anew.
# At a tool's own address, and on End user services.
DOWNLOAD = re.compile(r"/api/v1/plugins/[^/]+/files/download|/end-user-services/files/download")
# A query page's check and Stop: the first changes nothing, the second may come twice, and what they answer (a query, rows) is never kept.
QUERY = re.compile(r"/api/v1/plugins/[^/]+/query/(check|runs/[^/]+/stop)")
KEEP_SECONDS = 120.0  # after the answer; a browser sends again within moments
KEEP_MOST = 200  # answers kept
KEEP_BYTES = 250_000  # of one answer
LOST = ("This change was received once and not made a second time, but its answer is gone. It may have gone through: "
        "look again before you redo it.")


class _First:
    def __init__(self) -> None:
        self.over = asyncio.Event()
        self.until: float | None = None  # None while its route is at work
        self.answer: list[Message] | None = []


class Once:
    """ASGI middleware, outside the routes and the plain words for a failed one, inside the body limit."""

    def __init__(self, app: ASGIApp, clock: Callable[[], float] = time.monotonic) -> None:
        self.app = app
        self.clock = clock
        self.kept: dict[bytes, _First] = {}

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        key = _key(scope)
        if key is None:
            await self.app(scope, receive, send)
            return
        self._forget()
        first = self.kept.get(key)
        if first is not None:
            await first.over.wait()
            if first.answer is None:
                await JSONResponse({"error": LOST, "details": "HTTP 504"}, 504, dict(errors.HEADERS))(scope, receive, send)
                return
            for message in first.answer:
                await send(message)
            return
        first = self.kept[key] = _First()
        size, whole = 0, False

        async def keep(message: Message) -> None:
            nonlocal size, whole
            size += len(message.get("body", b""))
            if size > KEEP_BYTES:
                first.answer = None
            elif first.answer is not None:
                first.answer.append(message)
            whole = whole or (message["type"] == "http.response.body" and not message.get("more_body"))
            await send(message)

        try:
            await self.app(scope, receive, keep)
        finally:
            if not whole:
                first.answer = None
            first.until = self.clock() + KEEP_SECONDS
            first.over.set()

    def _forget(self) -> None:
        now = self.clock()
        over = [k for k, f in self.kept.items() if f.until is not None]
        for i, k in enumerate(over):
            if self.kept[k].until <= now or len(over) - i > KEEP_MOST:  # type: ignore[operator]
                del self.kept[k]


def _key(scope: Scope) -> bytes | None:
    if scope["type"] != "http" or scope["method"] in ("GET", "HEAD", "OPTIONS"):
        return None
    headers = scope.get("headers") or []
    names = [v for k, v in headers if k == HEADER]
    if len(names) != 1 or not NAME.fullmatch(names[0]) or DOWNLOAD.fullmatch(scope.get("path", "")) \
            or QUERY.fullmatch(scope.get("path", "")):
        return None
    same = [v for k, v in headers if k in (b"cookie", b"origin", b"host")]
    parts = [names[0], scope["method"].encode(), scope.get("path", "").encode("utf-8", "replace"), scope.get("query_string") or b"", *same]
    return hashlib.sha256(b"\0".join(parts)).digest()
