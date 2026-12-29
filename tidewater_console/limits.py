"""How much a browser may send the console in one request, and reading it as JSON.

An address (path and search words together) is capped at MAX_ADDRESS characters, refused with 414 in plain words before
any route or tool sees it.

Every request body is capped at MAX_REQUEST bytes (the console's own forms send a few kilobytes; a SAML answer
tens), refused with 413 before any route reads it: by its Content-Length when it gives one, else as it streams in.
The rest of a body that is too large is read and thrown away first, up to DRAIN_BYTES and DRAIN_SECONDS: an answer sent
on a connection that then closes is lost while the browser is still sending, and the person read "could not reach the
console" instead.

A body under the cap has BODY_SECONDS to arrive whole: one that trickles in
held its place among the requests at work for as long as it liked. After that it is answered 408 in plain words and its
connection ends; no route saw any of it, so nothing was changed.

One address takes more: a piece of a file on its way to a tool (PIECE_PATH), up to MAX_PIECE bytes, only from someone who is
signed in, and only MAX_PIECES of them at once (one more is told the console is busy; the page waits and sends it again).
"""

from __future__ import annotations

import json
import re
from typing import Any, Callable

import anyio
from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import errors, json_depth, same_site
from .json_depth import too_deep

MAX_REQUEST = 1_000_000  # bytes
MAX_ADDRESS = 8_000  # characters, as sent (an accented letter counts as 6)
DRAIN_BYTES = 25_000_000
DRAIN_SECONDS = 10.0
BODY_SECONDS = 60.0  # for a whole body to arrive (a form is a few kilobytes)
MAX_PIECE = 8 * 1024 * 1024  # bytes of one piece of an upload (docs/console-plugins.md, "Files")
MAX_PIECES = 4  # pieces held in memory at once
PIECE_SECONDS = 300.0  # for one piece to arrive over a slow line
PIECE_PATH = re.compile(r"(?:/api/v1/plugins/[^/]+|/end-user-services)/files/upload/part")  # the second is passed on to an app (end_user_app.py)


class BodyLimit:
    """ASGI middleware: an address over MAX_ADDRESS is answered 414, a body over max_bytes 413; neither reaches a route. The body (at most max_bytes)
    is read first and then handed to the route as it came, so no route ever sees part of one that is too large."""

    def __init__(self, app: ASGIApp, max_bytes: int = MAX_REQUEST,
                 signed_in: Callable[[Request], bool] | None = None) -> None:
        self.app = app
        self.max_bytes = max_bytes
        self.signed_in = signed_in  # None: nobody may send a piece of a file
        self.pieces = 0

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = dict(scope.get("headers") or [])
        path = scope.get("raw_path") or scope.get("path", "").encode("utf-8", "replace")
        if len(path) + len(scope.get("query_string") or b"") > MAX_ADDRESS:
            await refuse(scope, receive, send, 414)
            return
        if self.signed_in is not None and scope["method"] == "PUT" and PIECE_PATH.fullmatch(scope.get("path", "")):
            if not self.signed_in(Request(scope)):
                await refuse(scope, receive, send, 401, close=not await drain(receive, 0))
                return
            # A piece the app of End user services hands back was counted when it was passed on to it: counted twice, a few would wait for each other.
            if scope.get(same_site.FROM_APP):
                await self._take(scope, receive, send, headers, MAX_PIECE, PIECE_SECONDS)
                return
            if self.pieces >= MAX_PIECES:
                await refuse(scope, receive, send, 429, close=not await drain(receive, 0), headers={"Retry-After": "5"})
                return
            self.pieces += 1
            try:
                await self._take(scope, receive, send, headers, MAX_PIECE, PIECE_SECONDS)
            finally:
                self.pieces -= 1
            return
        await self._take(scope, receive, send, headers, self.max_bytes, BODY_SECONDS)

    async def _take(self, scope: Scope, receive: Receive, send: Send, headers: dict[bytes, bytes], max_bytes: int,
                    seconds: float) -> None:
        length = headers.get(b"content-length")
        if length is not None and (not length.isdigit() or len(length) > 18 or int(length) > max_bytes):
            # One that asks first ("Expect: 100-continue") has sent nothing yet.
            whole = b"expect" not in headers and await drain(receive, 0)
            await refuse(scope, receive, send, 413, close=not whole)
            return
        held: list[Message] = []
        seen = 0
        more = False
        with anyio.move_on_after(seconds) as slow:
            while True:
                message = await receive()
                held.append(message)
                if message["type"] != "http.request":
                    break  # gone before the end: the route sees the same
                seen += len(message.get("body", b""))
                more = bool(message.get("more_body"))
                if seen > max_bytes or not more:
                    break
        if slow.cancelled_caught:
            held.clear()
            await refuse(scope, receive, send, 408, close=True)
            return
        if seen > max_bytes:
            held.clear()
            whole = not more or await drain(receive, seen)
            await refuse(scope, receive, send, 413, close=not whole)
            return

        async def replay() -> Message:
            return held.pop(0) if held else await receive()

        await self.app(scope, replay, send)


async def drain(receive: Receive, seen: int) -> bool:
    """Read on to the end of a body nobody will use, keeping none of it; False when it gave up (DRAIN_BYTES, DRAIN_SECONDS)."""
    with anyio.move_on_after(DRAIN_SECONDS):
        while seen <= DRAIN_BYTES:
            message = await receive()
            seen += len(message.get("body", b""))
            if message["type"] != "http.request" or not message.get("more_body"):
                return True
    return False


async def refuse(scope: Scope, receive: Receive, send: Send, status: int, close: bool = False,
                 headers: dict[str, str] | None = None) -> None:
    """The refusal in plain words: a small page for a person whose browser opened the address or posted a form, else JSON.
    close: the rest of the body is still coming, so the connection ends with the answer instead of reading on for ever."""
    request = Request(scope)
    resp: Response = errors.answer(request, status)
    if request.method == "POST" and "text/html" in (request.headers.get("accept") or ""):
        resp = errors.page("Nothing was changed", errors.words(status), status)
    for name, value in {**errors.HEADERS, **(headers or {})}.items():
        resp.headers[name] = value
    if close:
        resp.headers["Connection"] = "close"
    await resp(scope, receive, send)


class Unreadable(ValueError):
    """A request body the console will not read: status (413, 415 or 422) and plain words."""

    def __init__(self, status: int, words: str) -> None:
        super().__init__(words)
        self.status = status
        self.words = words


AS_JSON = "Send the request as JSON (Content-Type: application/json)."


def says_json(content_type: str | None) -> bool:
    """application/json or a +json type, any parameters (charset) after a ;."""
    kind = (content_type or "").split(";")[0].strip().lower()
    return kind == "application/json" or (kind.startswith("application/") and kind.endswith("+json"))


async def read_json(request: Any, max_bytes: int = MAX_REQUEST) -> Any:
    """A browser's JSON body, read the one way every console route reads one: marked as JSON when anything is sent (415 otherwise: a form or text/plain body is what a page on
    another site can send without asking, and none of the console's own pages sends one), at most max_bytes (413),
    strict JSON (422): no NaN or Infinity, nothing nested too deep, no half letters, UTF-8 only."""
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > max_bytes:
            raise Unreadable(413, errors.words(413))
    if raw and not says_json(request.headers.get("content-type")):  # nothing sent is read as null, marked or not
        raise Unreadable(415, AS_JSON)
    try:
        return loads(bytes(raw))
    except ValueError as e:  # UnicodeDecodeError is one
        raise Unreadable(422, AS_JSON) from e


async def json_object(request: Any, max_bytes: int = MAX_REQUEST) -> dict[str, Any] | JSONResponse:
    """The browser's JSON object, or the refusal to answer with: read_json for the routes that take nothing but an object. A request that
    breaks a rule never reaches a tool."""
    try:
        body = await read_json(request, max_bytes)
    except Unreadable as e:
        return errors.error(e.status, e.words)
    return body if isinstance(body, dict) else errors.error(422, "Send a JSON object.")


def _no_constant(name: str) -> Any:
    raise ValueError(f"{name} is not JSON")


def _finite(text: str) -> float:
    f = float(text)
    if f in (float("inf"), float("-inf")):
        raise ValueError("number out of range")
    return f


# An escape in the range D800 to DFFF: half of a letter, fine in a pair, not on its own.
HALF = re.compile(r"\\u[dD][89a-fA-F]")


def loads(raw: bytes | str) -> Any:
    """Strict JSON, from a browser or a tool: NaN and Infinity refused (they cannot be sent on), nesting too deep for
    Python refused like any other bad JSON. Raises ValueError."""
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8")
    if too_deep(raw):  # counted first, the same on every Python (json_depth.py)
        raise ValueError("nested too deep")
    doc = json.loads(raw or "null", parse_constant=_no_constant, parse_float=_finite)
    # Half a letter (a lone surrogate escape) is refused too: it could not be sent on to the browser, so every page that lists a
    # tool with one in its name would answer 500.
    if HALF.search(raw):
        try:
            json.dumps(doc, ensure_ascii=False).encode("utf-8")
        except UnicodeEncodeError as e:
            raise ValueError("half a letter") from e
    return doc


async def request_json(request: Request) -> Any:
    """A browser's body as JSON, nesting counted like every other read (Request.json() has no limit: 3.12 gave a 500
    past about 1,000 levels, 3.14 took 30,000). Raises ValueError for anything that is not JSON."""
    return json_depth.loads(await request.body())
