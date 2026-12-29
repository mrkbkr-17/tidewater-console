"""Sign-in addresses.

    GET  /signin/start?next=/app/...   live: off to the identity provider (with the owner's sign-in on: to its page,
                                       firstrun/web.py); sample: signed in as the made-up admin
    POST /signin/saml/acs              the identity provider's answer (live, provider identity-center); one nobody here asked for (the
                                       tile on AWS's sign-in page) is thrown away unread, and the browser starts a sign-in of its own; with
                                       the provider in the settings file it signs in
    POST /signin/oidc/callback         the identity provider's answer (live, provider entra; form_post)
    POST /signin/sign-out              ends the session; answers where to go next
    GET  /signin/signed-out            a plain page with Sign in again
"""

from __future__ import annotations

import html
import re
import secrets
import urllib.parse
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException

from .. import errors, session
from ..firstrun.owner import OWNER_ID
from ..settings import Settings
from .groups import CONSOLE, SELF_SERVICE
from .providers import IdentityCenterProvider, Person, Provider, ProviderSlot, SignInRefused
from .saml import NOT_STARTED

# Set when a browser leaves for the identity provider, taken away when its answer comes: a browser that is back on the sign-in page
# and still has it got no answer (firstrun/web.py). It holds nothing.
AWS_ASKED = "tw_aws_asked"

# What a sign-in is refused with after AWS's answer was found good; "Test it again" in Settings says the same (firstrun/web.py).
OWNER_NAMED = "Your company’s sign-in service gave you the user ID “owner”. Tidewater keeps that ID for its admin account. Ask for another user ID."
NOT_IN_GROUP = "You’re not in the AWS group for admins. Only its members can open this console."
SIGN_IN_OVER = "Your sign-in has ended. Sign in again."

# This browser's own value while a sign-in with Entra or AWS is under way: the answer counts only where it was asked for. The identity
# provider posts the answer from its own site, so the cookie must be SameSite=None and Secure (they only send people back to https, or to
# this same computer). __Host-: no other name of the same domain can set it. One value for all tabs, so two sign-ins
# at once both work.
BROWSER, BROWSER_SECONDS = "__Host-tw_aws_browser", 10 * 60


def browser_value(request: Request) -> str:
    """The value this browser holds, or a new one."""
    held = request.cookies.get(BROWSER, "")
    return held if re.fullmatch(r"[A-Za-z0-9_-]{43}", held) else secrets.token_urlsafe(32)


def keep_browser(resp: Response, value: str) -> None:
    """Gives the browser its value for the next ten minutes."""
    resp.set_cookie(BROWSER, value, max_age=BROWSER_SECONDS, httponly=True, samesite="none", secure=True, path="/")


# The tile on AWS's sign-in page posts an answer that nobody asked for. This says the browser was sent to ask once already: should its
# next answer name no request either, it gets a page and not another round.
TILE, TILE_SECONDS = "__Host-tw_aws_tile", 2 * 60

# Where somebody lands whose groups open End user services only. The part after # makes that page say why they are there.
END_USER_PAGE, FROM_CONSOLE = "/app/end-user-services", "#from-console"


# The sign-in page of End user services (own_page.py), on the same address as the console's.
OWN_DOOR = "/end-user-services"
# Its addresses under its older names: a link or a bookmark kept from then leads to the page of today.
OLD_DOOR = "/user-self-service"
OLD_PAGES = re.compile(r"/app/(?:user-self-service|my-access)(?=$|[/?#])")


def on_own_page(target: str) -> bool:
    """End user services itself, or a bucket's files on it."""
    path = re.split("[?#]", target)[0].rstrip("/")
    return path == END_USER_PAGE or path.startswith(END_USER_PAGE + "/")


# Where the tab lands in which somebody signed in again while their page waits in another; it shows nothing of anyone's.
SIGNED_IN = "/app/signed-in"


def own_page(target: str, told: bool = True) -> str:
    """The way to End user services, for somebody who was on the way to target. told: the page says that the console is for admins."""
    return target if on_own_page(target) or target == SIGNED_IN else END_USER_PAGE + (FROM_CONSOLE if told else "")


# Where a sign-in goes on to when AWS's link found nobody signed in (tool_steps/api.py). The sign-in page and the page after
# it say so in words; the value the link carried is not kept.
BACK_FROM_AWS = "/app/first-run#paste-signed-out"


def safe_next(value: str | None) -> str:
    """Only this console's own pages: never another site (no open redirect). An old address of End user services is given as today's."""
    v = (value or "").strip()
    if not v.startswith("/app") or v.startswith("//") or "\\" in v or "://" in v:
        return "/app/"
    # No control characters, and no . or .. step that could leave /app (/app/..//x is //x once the browser reads it, and %2e is a dot to it).
    path = v.split("?", 1)[0].split("#", 1)[0]
    if any(ord(ch) < 32 or ord(ch) == 127 for ch in v) or any(s in (".", "..") for s in re.sub("%2e", ".", path, flags=re.I).split("/")):
        return "/app/"
    if not (path == "/app" or path.startswith("/app/")):
        return "/app/"  # /app@other or /apps: not one of this console's pages
    return OLD_PAGES.sub(END_USER_PAGE, v)


def _page(title: str, body: str, status: int = 200) -> HTMLResponse:
    return errors.plain_page(title, body, status)


def set_session_cookie(resp: Response, settings: Settings, sessions: session.Sessions, person_id: str, name: str,
                       roles: list[str], seconds: int, groups: tuple[str, ...] | list[str] = (),
                       aws: session.AwsIdentity | None = None, through: int | None = None) -> None:
    """Signs the person in: a new session cookie, and the mark of an earlier sign-out goes away."""
    resp.set_cookie(session.COOKIE, sessions.issue(person_id, name, roles, seconds, groups, aws, through), max_age=seconds,
                    httponly=True, samesite="lax", secure=settings.secure_cookies, path="/")
    resp.delete_cookie(session.SIGNED_OUT, path="/", samesite="lax", secure=settings.secure_cookies)


def clear_session_cookie(resp: Response, settings: Settings) -> None:
    """Signed out. Removed with the same settings it was made with, so every browser drops it."""
    resp.delete_cookie(session.COOKIE, path="/", httponly=True, samesite="lax", secure=settings.secure_cookies)
    resp.set_cookie(session.SIGNED_OUT, "1", max_age=settings.session_minutes * 60, path="/", samesite="lax", secure=settings.secure_cookies)


Hook = Callable[[Request, dict[str, str]], Awaitable["Response | None"]]


def build_router(settings: Settings, sessions: session.Sessions, provider: Provider | ProviderSlot | None,
                 made_up: dict[str, Any], answer_hook: Hook | None = None,
                 lands: Callable[[tuple[str, ...]], str] = lambda groups: CONSOLE,
                 not_yet: Callable[[Person], Response] = lambda person: _page(
                     "You can’t use Tidewater yet", "<p>Your AWS sign-in worked, but it doesn’t open Tidewater. You are signed out again.</p>", 403),
                 not_working: Callable[[str], Response] | None = None) -> APIRouter:
    """made_up: who a sample is signed in as. answer_hook: looks at an identity provider's answer first (Identity Center's test sign-in, which signs no
    one in); a response from it is the answer. lands: where someone in these groups goes, "" for nowhere (people.py); not_yet: the
    page for nowhere.
    not_working: the page for an identity provider's answer that was refused, with the reason; on a console with the owner's
    sign-in it offers the password at once (firstrun/web.py)."""
    router = APIRouter()
    slot = provider if isinstance(provider, ProviderSlot) else ProviderSlot(provider)

    def set_cookie(resp: Response, person_id: str, name: str, roles: list[str], seconds: int) -> None:
        set_session_cookie(resp, settings, sessions, person_id, name, roles, seconds)

    @router.get("/signin/start")
    def start(request: Request, next: str = "/app/") -> Response:
        target = safe_next(next)
        if settings.sample:
            p = made_up
            resp = RedirectResponse(target, status_code=303)
            set_cookie(resp, p["id"], p["name"], p["roles"], settings.session_minutes * 60)
            return resp
        if settings.local_signin:
            return RedirectResponse("/signin/local?" + urllib.parse.urlencode({"next": target}), status_code=303)
        provider = slot.provider
        assert provider is not None
        browser = browser_value(request)
        try:
            resp = RedirectResponse(provider.start(target, datetime.now(timezone.utc), browser), status_code=303)
        except SignInRefused as e:
            return _page("Sign-in is not ready", f"<p>{html.escape(str(e))}</p>", 503)
        if provider.own_browser:
            keep_browser(resp, browser)
        return resp

    def refused(why: str) -> Response:
        if not_working is not None:
            return not_working(why)
        return _page("Sign-in refused", f"<p>{html.escape(why)}</p><p><a href=\"/signin/start\">Try again</a></p>", 403)

    async def finish(request: Request) -> Response:
        resp = await read_answer(request)
        if request.cookies.get(TILE):  # this was the one round: a later click on the tile starts anew
            resp.delete_cookie(TILE, path="/", httponly=True, samesite="none", secure=True)
        if settings.local_signin:  # AWS answered, whatever it said: the sign-in page need not say that it didn't
            resp.delete_cookie(AWS_ASKED, path="/signin", httponly=True, samesite="lax", secure=settings.secure_cookies)
        return resp

    async def read_answer(request: Request) -> Response:
        through = sessions.providers  # read before the provider: when that is changed meanwhile, this sign-in is not kept
        provider = slot.provider
        if settings.sample or (provider is None and answer_hook is None):
            return JSONResponse({"error": "Sample mode has no identity provider."}, status_code=404)
        try:
            form = {k: str(v) for k, v in (await request.form()).items()} \
                if answer_hook is not None or (provider is not None and request.url.path == provider.callback) else {}
        except HTTPException:  # thousands of fields, or no form at all: a page, like every other refused sign-in
            return _page("Sign-in refused", '<p>The sign-in response could not be read.</p><p><a href="/signin/start">Try again</a></p>', 400)
        if answer_hook is not None:
            hooked = await answer_hook(request, form)
            if hooked is not None:
                return hooked
        if provider is None:
            return JSONResponse({"error": "No identity provider is switched on."}, status_code=404)
        if request.url.path != provider.callback:
            return JSONResponse({"error": "This console signs in through another provider."}, status_code=404)
        if not provider.takes_unasked and provider.callback == IdentityCenterProvider.callback and not form.get("RelayState", "").startswith("tw_"):
            # Nobody here asked (a request's number is always sent back): not looked at, whatever it says. AWS knows them already, so
            # the sign-in this browser now asks for itself comes back at once.
            if request.cookies.get(TILE):
                return refused(NOT_STARTED)
            resp = RedirectResponse("/signin/external", status_code=303)
            resp.set_cookie(TILE, "1", max_age=TILE_SECONDS, httponly=True, samesite="none", secure=True, path="/")
            return resp
        now = datetime.now(timezone.utc)
        try:
            # Beside the others: Entra is asked over the network here, and nobody else should wait for its answer.
            person, target = await run_in_threadpool(provider.finish, form, now, request.cookies.get(BROWSER, ""))
        except SignInRefused as e:
            return refused(str(e))
        if settings.local_signin and person.id == OWNER_ID:
            # The owner is known by this ID alone: a provider that calls someone so must not make them the owner.
            return _page("Sign-in refused", f"<p>{OWNER_NAMED}</p>", 403)
        if slot.provider is not provider:  # switched off, or to another, while the answer was looked at
            return refused("The sign-in was changed just now. Sign in again.")
        where = lands(person.groups)
        if where not in (CONSOLE, SELF_SERVICE):
            return not_yet(person)
        seconds = settings.session_minutes * 60
        if person.until is not None:
            seconds = min(seconds, int((person.until - datetime.now(timezone.utc)).total_seconds()))
            if seconds <= 0:
                return _page("Sign-in refused", f"<p>{SIGN_IN_OVER}</p>", 403)
        target = safe_next(target)
        # From the tile on AWS's sign-in page nobody asked for the console: it is not mentioned then.
        resp = RedirectResponse(target if where == CONSOLE else own_page(target, not request.cookies.get(TILE)), status_code=303)
        # The groups, not roles: those are worked out from them on every request (app.py who, people.py).
        set_session_cookie(resp, settings, sessions, person.id, person.name, [], seconds, person.groups, person.aws, through)
        if sessions.providers == through:  # else the new one is not kept, and the one before stays
            sessions.came(request.cookies.get(BROWSER, ""))
        return resp

    # One handler, one address per provider kind (each refuses unless it is the configured provider's).
    router.add_api_route("/signin/saml/acs", finish, methods=["POST"])
    router.add_api_route("/signin/oidc/callback", finish, methods=["POST"])

    @router.post("/signin/sign-out")
    def sign_out(request: Request) -> Response:
        who = sessions.check(request.cookies.get(session.COOKIE), sign_out=True)
        provider = slot.provider
        owner = settings.local_signin and who is not None and who["id"] == OWNER_ID
        nxt = "/signin/signed-out" if settings.sample or provider is None or owner else provider.sign_out_url()
        resp = JSONResponse({"signed_out": True, "next": nxt})
        clear_session_cookie(resp, settings)
        return resp

    @router.get("/signin/signed-out")
    def signed_out() -> Response:
        return _page("You are signed out", '<p>Close this tab, or <a href="/signin/start">sign in again</a>.</p>')

    return router
