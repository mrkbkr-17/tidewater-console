"""What the console writes to its log: what happened and to which ids, never values.

- A request line keeps its method, path and status. The query string (search words, a form's starting answers, a
  next address) is left out: what a person typed is a value, and the path already names the tool and the page.
- An unexpected failure in a route is one line (method, path, the kind of failure), never a stack trace: an
  exception's message can carry a value (a setting, an answer, a credential). The browser reads plain words.

- No line holds a session cookie, a token, a key, a password or a sign-in code, whoever writes it (the console,
  the web server under it or a library) and at whatever level the logging is set.
  keep_secrets_out() makes every log record of the process pass scrub(): the secrets
  this process holds (hold()) and anything with a secret's shape or under a secret's name become "[hidden]". A stack
  trace from another part keeps where it failed and the kind of failure, never the failure's own words. The web
  server's lowest level ("trace") writes every request's headers and search part; those lines are not written.
- The same scrub() goes over a tool's own words on a failure before a person sees them.

This is the console's own operations log, not a record of who decided what: the console keeps none.
"""

from __future__ import annotations

import logging
import re
import threading
import traceback
from typing import Any

from starlette.types import ASGIApp, Message, Receive, Scope, Send
from tidewater_toolkit import hide

log = logging.getLogger("tidewater_console")
HIDDEN = "[hidden]"
PATH_MAX = 300  # an address can be 64 KB; no line of the log is
FAILED = b'{"error": "Something went wrong in the console. Try again. If it keeps happening, the console\'s log says why."}'


HELD_MIN, HELD_MAX = 16, 500  # a shorter value is no secret (a word in a file by mistake would be hidden everywhere); the oldest are dropped past the newest 500
_held: dict[str, None] = {}
_held_lock = threading.Lock()


def hold(*values: Any) -> None:
    """Secrets this process holds (a tool's token, a client secret; every secret file read, secret_file.py):
    from now on no log line and no words passed through scrub() carry them."""
    with _held_lock:
        for v in values:
            if isinstance(v, str) and len(v.strip()) >= HELD_MIN:
                _held.pop(v.strip(), None)
                _held[v.strip()] = None
        while len(_held) > HELD_MAX:
            del _held[next(iter(_held))]


# A name a secret goes under, as a setting, a form field, a search part, a JSON key or a header.
# Each word is looked at once, from its start, and never given back (++): a long word from outside ("tokentokentoken...") otherwise
# took time that grew with the cube of its length, minutes for 8,000 letters, and nobody else got an answer meanwhile.
_NAME = (r"(?:(?<![\w.-])(?=[\w.-]*?(?:password|passwd|passphrase|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|session[_-]?key|"
         r"credential|authorization|cookie|samlresponse|code[_-]verifier|assertion))[\w.-]++"
         r"|(?<![\w.-])(?:(?:user|device|auth|authorization)[_-])?code(?![\w.-]))")
# The console's own shapes; the toolkit's list goes over the text after them.
_SHAPES: tuple[tuple[re.Pattern[str], str], ...] = (
    # A private key, whole.
    (re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S), HIDDEN),
    # A header as it is sent: the rest of its line.
    (re.compile(r"(?im)\b((?:proxy-)?authorization|(?:set-)?cookie|x-tidewater-person|x-api-key|x-amz-security-token)"
                r"(\s*:\s*)[^\r\n]+"), r"\1\2" + HIDDEN),
    # "name": "value", 'name': b'value' and (b'name', b'value'): a JSON text, a Python dict, a list of headers.
    (re.compile(r"(?i)(b?(['\"])" + _NAME + r"\2\s*[:,]\s*b?)(['\"])(?:(?!\3).)*\3", re.S), r"\1\3" + HIDDEN + r"\3"),
    # name=value: a search part, a form, a setting.
    (re.compile(r"(?i)(" + _NAME + r"=)(?:\"[^\"]*\"|'[^']*'|[^\s&;,'\")\]}<]+)"), r"\1" + HIDDEN),
    # user:password@ in an address.
    (re.compile(r"(://)[^/\s:@]+:[^/\s@]+@"), r"\1" + HIDDEN + "@"),
    # Bearer and a token (with a digit in it: not the words "Bearer authentication").
    (re.compile(r"(?i)\b(Bearer\s+)(?=[^\s,;'\"]*\d)[A-Za-z0-9._~+/=-]{16,}"), r"\1" + HIDDEN),
    # The console's own signed values (the session cookie, the person header) and web tokens (an ID token).
    (re.compile(r"(?<![A-Za-z0-9_-])v1(?:-needs)?\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}"), HIDDEN),
    (re.compile(r"(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?"), HIDDEN),
    # An AWS access key ID, a GitHub token.
    (re.compile(r"(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])"), HIDDEN),
    (re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})"), HIDDEN),
)


def scrub(text: Any) -> str:
    """The text with every secret this process holds, and everything with a secret's shape or name, as "[hidden]"."""
    out = text if isinstance(text, str) else str(text)
    with _held_lock:
        held = sorted(_held, key=len, reverse=True)
    for value in held:
        if value in out:
            out = out.replace(value, HIDDEN)
    for pattern, put in _SHAPES:
        out = pattern.sub(put, out)
    # The toolkit's list passes over what is hidden already, by its own word for it, so it gets the text with that word.
    return hide.mask_text(out.replace(HIDDEN, hide.HIDDEN)).replace(hide.HIDDEN, HIDDEN)


def where(exc_info: Any) -> str:
    """A stack trace without the failure's own words: the frames (file, line, the code there) and the kind."""
    kind, _, tb = exc_info
    frames = "".join(traceback.format_tb(tb))
    return scrub(("Traceback (most recent call last):\n" + frames if frames else "") + getattr(kind, "__name__", "Error"))


class Record(logging.LogRecord):
    """Every log record of the process: its message scrubbed, its stack trace without the failure's words."""

    def getMessage(self) -> str:
        """The message as every handler writes it."""
        return scrub(super().getMessage())

    @property
    def exc_text(self) -> str | None:  # what a formatter writes under the message
        info = self.exc_info
        if isinstance(info, tuple) and info[0] is not None:
            return where(info)
        return self.__dict__.get("_exc_text")

    @exc_text.setter
    def exc_text(self, value: str | None) -> None:
        self.__dict__["_exc_text"] = None if value is None else scrub(value)


class Nothing(logging.Filter):
    """On uvicorn's "trace" logger: each line is a whole request as the server holds it (every header, the cookie,
    the search part), so none is written."""

    def filter(self, record: logging.LogRecord) -> bool:
        """No line of that logger passes."""
        return False


def keep_secrets_out() -> None:
    """For the whole process, once: every record is a Record, and uvicorn's request dumps are off."""
    if logging.getLogRecordFactory() is not Record:
        logging.setLogRecordFactory(Record)
    lg = logging.getLogger("uvicorn.asgi")
    if not any(isinstance(f, Nothing) for f in lg.filters):
        lg.addFilter(Nothing())


def bare(target: Any) -> str:
    """A request target without its query string or fragment ("-" for none), cut at PATH_MAX characters."""
    text = target if isinstance(target, str) else ""
    path = text.split("?", 1)[0].split("#", 1)[0] or "-"
    return path if len(path) <= PATH_MAX else path[:PATH_MAX] + "…"


class NoQuery(logging.Filter):
    """On uvicorn's access logger: its line is (client, method, path with query, HTTP version, status); the
    query string is cut from the path, and a part of the path with a secret's shape is hidden here too (uvicorn's own
    formatter writes these parts itself, not the record's message). Any other record passes as it is."""

    def filter(self, record: logging.LogRecord) -> bool:
        """Changes the line, never drops it."""
        a = record.args
        if isinstance(a, tuple) and len(a) == 5 and isinstance(a[2], str):
            record.args = (a[0], a[1], scrub(bare(a[2])), a[3], a[4])
        return True


def quiet_access_log() -> None:
    """Put NoQuery on uvicorn's access logger (once, however many apps are made)."""
    lg = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, NoQuery) for f in lg.filters):
        lg.addFilter(NoQuery())
    keep_secrets_out()


class PlainFailure:
    """ASGI middleware: an exception from a route is one log line and a 500 in plain words, never a stack trace in
    the log. When the answer had already started, the connection is just closed."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def watch(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, watch)
        except Exception as e:  # noqa: BLE001 - one line with the kind of failure, never its message or a stack trace
            log.error("%s %s failed (%s)", scope.get("method", "-"), bare(scope.get("path")), e.__class__.__name__)
            if started:
                return
            await send({"type": "http.response.start", "status": 500,
                        "headers": [(b"content-type", b"application/json"), (b"content-length", str(len(FAILED)).encode())]})
            await send({"type": "http.response.body", "body": FAILED})
