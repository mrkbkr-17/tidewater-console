"""What every answer of the console tells the browser about keeping it safe.

One place, outside every route and every other middleware, so an answer cannot be sent without them: a page, an API
answer, a file of the web app, a redirect, a refusal, a failure.

- Content-Security-Policy: scripts, styles, fonts, pictures and calls come from this console only. No script written
  into a page runs and no style written into one applies (a <style>, a style="" in a tag), except the start page's own
  (web/index.html, what shows while the web app loads), each named by its SHA-256 as the file on disk has it. The start
  page keeps its few lines of style in the page because they must be there before any file is: a style sheet asked for
  in the head keeps the page blank while it is slow. The small plain pages ask for a file (errors.PLAIN_SHEET). The web
  app's charts and parts set an element's style from the app's own script, which the rule lets by.
  Nothing may put a page of the console in a frame, send one of its forms elsewhere or change its base address.
  One exception, stricter: the first run's sign-in pages keep their own rule (stricter()), which allows no script (the page
  behind the install's link has one, named by its SHA-256) and nothing from anywhere, only their one <style> (and this console's own fonts, on the ones with the web app's look), and no form-action, as "Sign in with AWS" posts on to AWS.
- X-Frame-Options, X-Content-Type-Options, Referrer-Policy: errors.HEADERS (no frame for older browsers, no guessing
  of a file's kind, the console's addresses are not passed on to other sites).
- Cache-Control: no-store on everything, so a signed-in page or answer is never kept by the browser or by anything
  between (a shared computer, the Back button after Sign out). Only a route that says otherwise is left alone: the
  web app's own files (app.py), which hold nothing of the person's.

Cookies are made in signin/web.py; tests/test_browser_safety.py asks every address and checks both.
"""

from __future__ import annotations

import base64
import hashlib
import re
from pathlib import Path
from typing import Callable

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import errors

NO_STORE = "no-store"
# The web app's own files. Those under assets/ are named by the build after what is in them, so a name never changes
# what it holds; the logo files keep their names, so they are asked for again after an hour.
BUILD_FILES = "public, max-age=31536000, immutable"
OTHER_FILES = "public, max-age=3600"

SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script\s*>", re.IGNORECASE | re.DOTALL)
HAS_SRC = re.compile(r"\bsrc\s*=", re.IGNORECASE)
STYLE = re.compile(r"<style\b[^>]*>(.*?)</style\s*>", re.IGNORECASE | re.DOTALL)


def _sha(text: str) -> str:
    return base64.b64encode(hashlib.sha256(text.encode("utf-8")).digest()).decode("ascii")


def _lines(page: str) -> str:
    return page.replace("\r\n", "\n").replace("\r", "\n")


def script_hashes(page: str) -> tuple[str, ...]:
    """The SHA-256 (base64) of each script written into a page, as a browser counts it."""
    found = []
    for attrs, text in SCRIPT.findall(_lines(page)):
        if not HAS_SRC.search(attrs) and text.strip():
            found.append(_sha(text))
    return tuple(dict.fromkeys(found))


def style_hashes(page: str) -> tuple[str, ...]:
    """The SHA-256 (base64) of each <style> written into a page, as a browser counts it."""
    return tuple(dict.fromkeys(_sha(text) for text in STYLE.findall(_lines(page)) if text.strip()))


def sources(scripts: tuple[str, ...] = (), styles: tuple[str, ...] = ()) -> str:
    """The Content-Security-Policy header: where each kind of thing may come from."""
    own = " ".join(["'self'", *(f"'sha256-{h}'" for h in scripts)])
    look = " ".join(["'self'", *(f"'sha256-{h}'" for h in styles)])
    return "; ".join(["default-src 'self'", f"script-src {own}", f"style-src {look}", "img-src 'self' data:",
                      "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'self'",
                      "form-action 'self'", "frame-ancestors 'none'"])


def stricter(rule: str) -> bool:
    """A page's own rule that allows less than the console's: nothing at all unless named, no script and no style but ones
    named by SHA-256, no font but this console's own, never in a frame (the first run's sign-in pages, firstrun/web.py). Any other rule is replaced."""
    parts = {p.split()[0]: p.split()[1:] for p in rule.split(";") if p.strip()}
    if parts.get("default-src") != ["'none'"] or parts.get("frame-ancestors") != ["'none'"]:
        return False
    named = re.compile(r"'sha256-[A-Za-z0-9+/]{43}='")
    return set(parts) <= {"default-src", "script-src", "style-src", "font-src", "base-uri", "frame-ancestors"} and all(
        named.fullmatch(s) for part in ("script-src", "style-src") for s in parts.get(part, [])) and all(
        parts.get(part, only) == only for part, only in (("base-uri", ["'none'"]), ("font-src", ["'self'"])))


class StartPage:
    """The scripts and styles written into the web app's start page, read again when the file changes (an update)."""

    def __init__(self, index: Path) -> None:
        self.index = index
        self.mark: tuple[int, int] | None = None
        self.found: tuple[tuple[str, ...], tuple[str, ...]] = ((), ())

    def written(self) -> tuple[tuple[str, ...], tuple[str, ...]]:
        """(scripts, styles): the SHA-256 of each."""
        try:
            st = self.index.stat()
            mark = (st.st_mtime_ns, st.st_size)
            if mark != self.mark:
                page = self.index.read_text(encoding="utf-8")
                self.found, self.mark = (script_hashes(page), style_hashes(page)), mark
        except (OSError, ValueError):  # not built, or not text: no script of a page runs, no style of one applies
            self.found, self.mark = ((), ()), None
        return self.found


class Safety:
    """ASGI middleware, outermost: the headers above on every answer, whatever made it."""

    def __init__(self, app: ASGIApp, written: Callable[[], tuple[tuple[str, ...], tuple[str, ...]]] = lambda: ((), ())) -> None:
        self.app = app
        self.written = written

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def safe(message: Message) -> None:
            if message["type"] == "http.response.start":
                message.setdefault("headers", [])
                headers = MutableHeaders(scope=message)
                own = headers.get("Content-Security-Policy", "")
                for name, value in errors.HEADERS.items():
                    headers[name] = value
                headers["Content-Security-Policy"] = own if stricter(own) else sources(*self.written())
                if "cache-control" not in headers:
                    headers["Cache-Control"] = NO_STORE
            await send(message)

        await self.app(scope, receive, safe)
