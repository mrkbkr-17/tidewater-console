"""The console's own refusals in plain words: an address it does not have, a method an address does not take, a
request it cannot read. FastAPI's defaults answer {"detail": ...}, which the web app cannot read (it showed
"Something went wrong."); every answer of the console's own is {"error": "<plain words>"} with the technical part
under "details". A person who types an address that is not the console's into the browser gets a small page in
plain words with a link home, not raw JSON.
"""

from __future__ import annotations

import html
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import HTMLResponse, JSONResponse, Response
from starlette.exceptions import HTTPException

WORDS = {
    400: "The console could not read that request.",
    401: "Sign in first.",
    404: "The console has no such address.",
    405: "That address does not take this kind of request.",
    406: "The console answers in JSON only.",
    408: "That took too long to arrive, so nothing was changed. Try again.",
    413: "That is too much to send at once (at most 1 MB).",
    414: "That address is too long (at most 8,000 characters). Use fewer or shorter search words or filters.",
    415: "Send the request as JSON (Content-Type: application/json).",
    422: "The console could not use what was sent.",
    429: "The console is busy. Try again in a minute.",
}
OTHER = "The console could not do that."
# On every answer of the console's: not sniffed, not framed, its address not passed on to other sites. Not framed is said
# again in the content security rule, which browser_safety.py puts on every answer.
HEADERS = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY"}
# Addresses whose answers are for the web app or a tool, never a page for a person.
MACHINE = ("/api/", "/v1/", "/sample-tool/")


def words(status: int) -> str:
    """The plain sentence for a status."""
    return WORDS.get(status, OTHER)


# The look of the small plain pages (a refusal, a sign-in that did not work, signed out). A file of its own, asked for by
# the page, never written into it: the console lets no style written into a page apply (browser_safety.py). app.py serves it.
PLAIN_SHEET = "/app/plain.css"
PLAIN_STYLES = """body{font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;line-height:1.5}
a{color:#1d5fa8}
"""


# The picture in the browser's tab. A page that names none is asked for /favicon.ico, which the console does not have (a 404).
ICON = '<link rel="icon" type="image/svg+xml" href="/app/brand/favicon.svg">'


def plain_page(title: str, body: str, status: int = 200) -> HTMLResponse:
    """A small plain page. The title is escaped here; the body is HTML its caller made safe."""
    return HTMLResponse(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)}</title>{ICON}<link rel="stylesheet" href="{PLAIN_SHEET}"></head><body><h1>{html.escape(title)}</h1>{body}</body></html>""",
                        status_code=status)


def page(title: str, text: str, status: int) -> HTMLResponse:
    """A small page with one sentence and the way to the console. The text is escaped here."""
    return plain_page(title, f"""<p>{html.escape(text)}</p>
<p><a href="/app/">Go to the console</a></p>""", status)


def wants_page(request: Request) -> bool:
    """A browser opening an address itself (it asks for HTML), not the web app or a tool asking for JSON."""
    path = request.url.path
    if request.method != "GET" or any(path.startswith(m) for m in MACHINE) or path.startswith("/app/assets/"):
        return False
    return "text/html" in (request.headers.get("accept") or "")


def answer(request: Request, status: int, headers: dict[str, str] | None = None) -> Response:
    """The refusal as whoever asked can read it: a small page for a person at a browser's address bar, else JSON."""
    if wants_page(request):
        title = {404: "Not here", 429: "The console is busy"}.get(status, "The console could not do that")
        return page(title, words(status), status)
    # "Sign in first." is the whole answer, the same from here as from every route: no details.
    details = {} if status == 401 else {"details": f"HTTP {status}"}
    return JSONResponse({"error": words(status), **details}, status_code=status, headers=headers)


def error(status: int, message: str, fields: dict[str, str] | None = None, details: str | None = None,
          next_step: str | None = None, ways: list[dict[str, Any]] | None = None, links: list[dict[str, str]] | None = None,
          about: str | None = None, why: str | None = None) -> JSONResponse:
    """The one answer for a refusal or a failure, as every page of the console reads it: the sentence under "error", and only what is given of
    the rest. next_step: what the person can try. fields: a problem per field. ways and links: buttons and pages the tool sent with its refusal.
    about: "tool" when only the tool failed, so a page does not take it for the console being away. why: a word for the page, never shown."""
    given = {"about": about, "ways": ways, "links": links, "next": next_step, "fields": fields, "details": details, "why": why}
    return JSONResponse({"error": message, **{k: v for k, v in given.items() if v}}, status_code=status)


def install(app: FastAPI) -> None:
    """Puts these words in place of FastAPI's own answers."""
    async def http_refusal(request: Request, exc: Any) -> Response:
        status = exc.status_code if isinstance(getattr(exc, "status_code", None), int) else 500
        # Allow stays on a 405 (which methods the address takes); nothing else of the exception is passed on.
        allow = (getattr(exc, "headers", None) or {}).get("Allow") if status == 405 else None
        return answer(request, status, {"Allow": allow} if allow else None)

    async def unreadable(request: Request, exc: Any) -> Response:
        return answer(request, 422)

    app.add_exception_handler(HTTPException, http_refusal)
    app.add_exception_handler(RequestValidationError, unreadable)
