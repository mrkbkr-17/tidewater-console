"""The first run and the owner's sign-in, as routes (TIDEWATER_CONSOLE_LOCAL_SIGNIN=on; docs/first-run.md).

Each route answers a form from its own small page, or JSON when the request is JSON (the setup step pages call these;
the same checks either way). Every change passes the console's same-site check first (same_site.py).

    GET  /api/v1/setup                      where setup stands (no secrets): owner made, the code, this browser's pass,
                                            the steps done, the authenticator app, Identity Center
    GET  /signin/setup                      the setup page: the code (after setup, a recovery code), then the owner (goes on
                                            where it stopped)
    POST /signin/setup/code                 {code}: right, a setup pass for this browser (cookie tw_setup)
    POST /signin/setup/owner                {name, password, password_again}: needs the pass; makes the owner (a
                                            recovery code: sets a new password), spends the code, signs the owner in
    GET  /signin/setup/authenticator        the owner: the key to scan or type (JSON: key, grouped, link, qr)
    POST /signin/setup/authenticator        {digits}: turns it on
    POST /signin/setup/authenticator/skip
    GET  /signin/local?next=&owner=1        the sign-in page: Sign in with AWS (when switched on), and the owner's (owner=1: its form open)
    POST /signin/local                      {name, password, next}
    POST /signin/local/digits               {digits}: the second step, when the authenticator app is on
    GET  /signin/external?next=             off to the identity provider
    GET  /signin/identity-center/metadata.xml   the console's SAML metadata, as a file (team role)
    GET  /api/v1/identity-center            where its set-up stands (team role)
    POST /api/v1/identity-center/file       IAM Identity Center's metadata file, as the body or a form's `file`
    POST /api/v1/identity-center/test       {}: one test sign-in through the saved file (JSON: {"go": address}), a fresh one at
                                            AWS; ?what=active: through the sign-in that is on, again, as people meet it
    GET  /signin/identity-center/tested     an address of an earlier build: leads to the app's page about the group
    POST /api/v1/identity-center/group      {id, name, for?}: a group the person made, kept with the saved file; id "": without it.
                                            for: admins (when left out) or users
    POST /api/v1/identity-center/activate   {admins, admins_name?, users?, users_name?}: the two AWS groups; switches Identity Center sign-in on;
                                            the names are for showing only; without users, only admins sign in
    GET  /api/v1/signin-choice              how people sign in: aws, password, or null: not chosen yet (team role)
    POST /api/v1/signin-choice              {choice}: keeps it, and switches Sign in with AWS on or off to match (team role);
                                            with from: "setup" it never switches off one that is on (409)
    GET  /api/v1/setup/aws-account          {number}: the AWS account to manage, twelve digits or null (team role)
    POST /api/v1/setup/aws-account          {number}: keeps it; null takes it away (team role)
"""

from __future__ import annotations

import functools
import html
import logging
import secrets
import threading
import time
import urllib.parse
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from fastapi import APIRouter, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, Response
from starlette.concurrency import run_in_threadpool
from starlette.exceptions import HTTPException

from .. import browser_safety, session
from ..limits import Unreadable, read_json
from ..settings import Settings, group_key
from ..signin.providers import IdentityCenterProvider, Pending, ProviderSlot, SignInRefused, check_test_answer
from ..signin.groups import ADMINS, CONSOLE
from ..signin.saml import NOT_STARTED, SamlRefused, not_aws_id
from ..signin.web import (AWS_ASKED, BACK_FROM_AWS, BROWSER, NOT_IN_GROUP, OWN_DOOR, OWNER_ID, OWNER_NAMED, SIGN_IN_OVER, browser_value,
                          keep_browser, on_own_page, safe_next, set_session_cookie)
from ..signin.words import WORDS
from . import totp
from .account_number import AccountNumber, NumberRefused
from .choice import CHOICES, SignInChoice
from .identity_center import KEPT, NOT_A_GROUP_ID, NOT_A_GROUP_NAME, ONE_GROUP, IdentityCenterSetup, MetadataRefused, account_in, check_base, sp_metadata
from .owner import MAX_NAME, MIN_PASSWORD, Attempt, Owner, OwnerRefused, tidy_name
from .progress import ASKS_TOOLS, SIGNIN_CHOSEN, TOOLS_CHOSEN, TOOLS_FILE, Progress
from .setup_code import CodeStatus, PassEnded, SetupCode
from .state import StateError, folder as state_folder, read as state_read, write as state_write

log = logging.getLogger("tidewater_console.firstrun")
PASS_COOKIE, DIGITS_COOKIE = "tw_setup", "tw_signin_step"
DIGITS_SECONDS = 5 * 60
ASKED_SECONDS = 10 * 60  # as long as a sign-in that was started is waited for (signin/providers.py, Pending)
ADMIN_NAME = "admin"  # filled in on "Create the admin account", and can be changed there
COMMAND = '<span class="mono cmd">sudo tidewater-console setup-code</span>'
TO_OWN = ("Not an admin?", "Go to End user services")  # on the sign-in page, only while that is on (own_door)
FROM_AWS = ("<p role=\"status\"><b>You’re back from AWS.</b> Sign in to Tidewater first. Then go back to the stack’s Outputs tab in "
            "AWS and open FinishInTidewater again.</p>")
SIGN_IN_FIRST = "Sign in with the admin account first."
UPDATED_WORDS = "Tidewater was just updated, and an update signs everyone out. Sign in again."
# The web app's pages for all of this (web/src/pages/sign-in): Settings > Sign-in, and the set-up, one page after another.
SIGN_IN_PAGE, SETUP_START = "/app/settings/sign-in", "/app/first-run"
TEST_PAGE, GROUP_PAGE, FAILED_PAGE = "/app/sign-in/test", "/app/sign-in/admins", "/app/sign-in/test-failed"
BACK = f'<p><a href="{TEST_PAGE}">{html.escape(WORDS["common"]["back"])}</a></p>'
ANOTHER_FILE = "Another file was saved meanwhile. Test that one."
STYLE = """body{font-family:system-ui,sans-serif;max-width:30rem;margin:12vh auto;padding:0 1.5rem;line-height:1.5;color:#1b1f2a}
a{color:#1d5fa8}label{display:block;margin:1rem 0 .25rem;font-weight:500}input{width:100%;box-sizing:border-box;padding:.6rem;
font:inherit;border:1px solid #b8bfcc;border-radius:8px}button{margin-top:1.25rem;padding:.6rem 1.2rem;font:inherit;border-radius:8px;
border:1px solid #3b5bfd;background:#3b5bfd;color:#fff;cursor:pointer}button.plain{background:#fff;color:#1b1f2a;border-color:#b8bfcc}
input[aria-invalid=true]{border:2px solid #b42318}input[type=radio]{width:auto}.err{color:#b42318}label+.rule{margin:0 0 .4rem}.err.at{margin:.35rem 0 0}
.muted{color:#5b6475}small{color:#5b6475}.mono{font-family:ui-monospace,"Cascadia Mono",Menlo,Consolas,"DejaVu Sans Mono",
"Liberation Mono",monospace;word-break:break-all}.cmd{word-break:normal;overflow-wrap:anywhere}.key{font-size:1.15rem;line-height:1.9;user-select:all;-webkit-user-select:all}
.key span{margin-right:.6em;white-space:nowrap}.qr svg{display:block;width:220px;max-width:100%;height:auto}
.card{border:1px solid #dde2ea;border-radius:12px;padding:1.25rem;margin-top:1rem}
details{margin-top:1rem}summary{cursor:pointer;color:#1d5fa8}
.phone{display:none}@media (hover:none) and (pointer:coarse){.phone{display:block}}"""


# These pages run no script (but the one on the install's link, START_SCRIPT) and load nothing; no other site may frame them. Their one <style> is named by its SHA-256 and no
# tag has a style="" (the console's rule: browser_safety.py, which keeps this stricter rule on these pages). No form-action:
# "Sign in with AWS" is a form whose answer goes on to AWS, which some browsers would stop.
def _rule(style: str, more: str = "") -> str:
    return (f"default-src 'none'; style-src 'sha256-{browser_safety.style_hashes(f'<style>{style}</style>')[0]}'; {more}"
            "base-uri 'none'; frame-ancestors 'none'")


CSP = _rule(STYLE)

# The fonts of the first pages: the web app's own files (app.py serves them), under names that stay the same from build to build.
FONTS_AT = "/signin/fonts/"
FONTS = {"geist-sans-400.woff2": "geist-sans-latin-400-normal-*.woff2", "geist-sans-500.woff2": "geist-sans-latin-500-normal-*.woff2",
         "geist-sans-600.woff2": "geist-sans-latin-600-normal-*.woff2", "geist-mono-400.woff2": "geist-mono-latin-400-normal-*.woff2",
         "newsreader.woff2": "newsreader-latin-opsz-normal-*.woff2"}
_FACES = "".join(f'@font-face{{font-family:"{family}";font-weight:{weight};font-display:swap;src:url({FONTS_AT}{name}) format("woff2")}}\n'
                 for family, weight, name in (("Geist Sans", "400", "geist-sans-400.woff2"), ("Geist Sans", "500", "geist-sans-500.woff2"),
                                              ("Geist Sans", "600", "geist-sans-600.woff2"), ("Geist Mono", "400", "geist-mono-400.woff2"),
                                              ("Newsreader", "200 800", "newsreader.woff2")))
# The look of the web app's setup pages (SetupFrame.tsx; the light colours of styles/tokens.css) for "Set up Tidewater", "Create the
# admin account" and the sign-in page. Light only: a theme is kept by the browser for the web app, and these pages run no script.
LOOK = _FACES + """*{box-sizing:border-box}html{-webkit-text-size-adjust:100%;color-scheme:light}
body{margin:0;background:#f6f5f2;color:#16171a;font:.84375rem/1.45 "Geist Sans",system-ui,sans-serif;-webkit-font-smoothing:antialiased;overflow-wrap:break-word}
h1,p{margin:0}a,summary{color:#3b5bfd}a{text-underline-offset:2px}:focus-visible{outline:2px solid #3b5bfd;outline-offset:2px;border-radius:6px}
header{background:#fff;border-bottom:1px solid #e3e1da}.in{max-width:820px;margin:auto;padding:14px 22px;display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px}
.br{min-width:0;overflow-wrap:anywhere;font:400 1.3125rem/1 "Newsreader",Georgia,serif}
.bar{display:flex;gap:4px;flex:1;min-width:120px;max-width:520px}.bar i{height:6px;flex:1;border-radius:3px;background:#e3e1da}.bar .on{background:#3b5bfd}.at{font-size:.8125rem;color:#5c5e66}
main{max-width:820px;margin:auto;padding:28px 22px 70px}main,form.page{display:flex;flex-direction:column;gap:16px}
h1{font:400 2rem/1.15 "Newsreader",Georgia,serif;letter-spacing:-.01em;overflow-wrap:anywhere}.lead{margin-top:8px;max-width:620px;font-size:.9375rem;color:#5c5e66}
.ok{display:inline-block;margin-inline-end:6px;padding:2px 9px;border-radius:99px;background:#e8f6ee;color:#12703f;font-size:.75rem;font-weight:500}
.card{background:#fff;border:1px solid #e3e1da;border-radius:14px;padding:18px;box-shadow:0 1px 2px rgba(20,18,12,.04)}.card>*+*{margin-top:14px}
label{display:block;margin:16px 0 5px;font-weight:500}label:first-of-type{margin-top:0}
input{width:100%;min-height:40px;padding:6px 11px;font:inherit;color:inherit;background:#fff;border:1px solid #d3d0c7;border-radius:9px}
input.code{font-family:"Geist Mono",ui-monospace,monospace}input[aria-invalid=true]{border-color:#d0281c}
.rule,small,.cap{font-size:.75rem;line-height:1.4;color:#5c5e66}.rule{margin:0 0 5px}small{display:block;margin-top:5px}.muted{color:#5c5e66}.err{color:#d0281c}.err.at{margin-top:5px}
button{min-height:34px;padding:6px 14px;font:500 .8125rem/1.3 "Geist Sans",system-ui,sans-serif;border-radius:9px;border:1px solid #3b5bfd;background:#3b5bfd;color:#fff;cursor:pointer}
button.plain{background:#fff;color:#16171a;border-color:#e3e1da}form.page>button{align-self:flex-start}.card form>button.plain{margin-top:16px}
summary{cursor:pointer}details p{margin-top:8px}.mono{font-family:"Geist Mono",ui-monospace,monospace;overflow-wrap:anywhere}
.or{display:flex;align-items:center;gap:12px;color:#5c5e66}.or::before,.or::after{content:"";flex:1;border-top:1px solid #e3e1da}
.warn{background:#fdf3e2;color:#b45309;border-radius:12px;padding:12px 16px}.warn b{display:block;font-weight:600}
.card ol{margin:8px 0 0;padding-inline-start:20px}.card li+li{margin-top:8px}.sent body>*{display:none}
@media (max-width:767px){main{padding:20px 14px 60px}.in{padding:14px}h1{font-size:1.625rem}
button{min-height:44px;width:100%}input{min-height:44px}summary{padding:12px 0}}"""
# As strict as the rule above, and one thing more: a font may come from this console.
LOOK_CSP = _rule(LOOK, "font-src 'self'; ")


# The link the install shows is /start#<setup code>. A browser sends nothing after the # to any server, so only the page can read
# it: this one script, named by its SHA-256 in the page's rule, takes it out of the address bar at once and sends it the way
# the typed code goes, in a form's body. It loads nothing and sends to this console only. A newer link put in the same tab
# changes only what is after the #, which loads no page by itself: hence the reload.
# Form and script come first in the body, before anything there is to draw: with a code on its way the page is marked "sent" and
# LOOK hides all of it, so the box for a code never shows while the server checks. It is sent once the whole page is there (sent
# sooner, the browser drops the rest of it): back to a page the browser kept, it is shown again, whole.
START = "/start"
START_SCRIPT = """(function(){var h=document.documentElement;addEventListener("hashchange",function(){if(location.hash)location.reload()});
addEventListener("pageshow",function(e){if(e.persisted)h.className=""});
var c=location.hash.slice(1);if(!c)return;history.replaceState(null,"",location.pathname);
var f=document.getElementById("from-link");if(f&&/^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/.test(c)){h.className="sent";f.elements.code.value=c;
addEventListener("DOMContentLoaded",function(){f.submit()})}})()"""
START_FORM = ('<form method="post" action="/signin/setup/code" id="from-link" hidden><input type="hidden" name="code">'
              '<input type="hidden" name="link" value="1"></form>')


def start_page(shown: HTMLResponse, takes_code: bool) -> HTMLResponse:
    """A setup page as the link opens it: with the script, and with the form it fills in while a setup code can be entered."""
    text = bytes(shown.body).decode("utf-8")
    more = f"<body>{START_FORM if takes_code else ''}<script>{START_SCRIPT}</script>"
    rule = shown.headers["Content-Security-Policy"] + f"; script-src 'sha256-{browser_safety.script_hashes(more)[0]}'"
    return HTMLResponse(more.join(text.split("<body>", 1)), shown.status_code,
                        {"Cache-Control": "no-store", "Content-Security-Policy": rule})


# Where the first setup is, as the web app's pages show it (SetupFrame.tsx, setup/path.ts): installing and opening the link are over. How many pages
# follow depends on what is chosen next; this is the way with a tool and the admin account only.
AT, OF = 3, 9
STEPS_HEAD = (f'<span class="bar" aria-hidden="true">{"<i class=on></i>" * AT}{"<i></i>" * (OF - AT)}</span>'
              f'<p class="at">Step {AT} of {OF} · Create the admin account</p>')


def _html(title: str, style: str, body: str, status: int, rule: str) -> HTMLResponse:
    return HTMLResponse(f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title)}</title><style>{style}</style></head><body>{body}</body></html>""",
                        status_code=status, headers={"Cache-Control": "no-store", "Content-Security-Policy": rule})


def page(title: str, body: str, status: int = 200) -> HTMLResponse:
    """A plain small page."""
    return _html(title, STYLE, f"<h1>{html.escape(title)}</h1>{body}", status, CSP)


def first_page(brand: str, title: str, lead: str, body: str, status: int = 200, steps: bool = False, above: str = "") -> HTMLResponse:
    """A page with the look of the web app's setup pages: the header, the title, and its cards under it. lead: words, not HTML.
    steps: the header shows how far the setup is. above: said before the title."""
    return _html(title, LOOK, f"""<header><div class="in"><span class="br">{html.escape(brand)}</span>{STEPS_HEAD if steps else ""}</div></header>
<main>{above}<div><h1>{html.escape(title)}</h1>{f'<p class="lead">{html.escape(lead)}</p>' if lead else ""}</div>
{body}</main>""", status, LOOK_CSP)


# End user services' own pages before a sign-in (own_page.py): one card in the middle, without the console's header.
DOOR = LOOK + """
main.door{max-width:452px;min-height:100vh;justify-content:center}.door .card{padding:32px}.brand{font-weight:600}.brand span{font-weight:400;color:#5c5e66}
.okn{background:#e8f6ee;border-radius:12px;padding:12px 16px}.okn b{display:block;font-weight:600}button.wide{width:100%;min-height:44px}
a.wide{display:flex;align-items:center;justify-content:center;min-height:44px;font:500 .8125rem/1.3 "Geist Sans",system-ui,sans-serif;text-decoration:none;border-radius:9px;background:#3b5bfd;color:#fff}
.foot{border-top:1px solid #e3e1da;padding-top:14px}.pick{user-select:all;-webkit-user-select:all}@media (max-width:767px){.door .card{padding:24px 20px}}"""
DOOR_CSP = _rule(DOOR, "font-src 'self'; ")


def door_page(title: str, body: str, status: int = 200) -> HTMLResponse:
    """body: HTML its caller made safe."""
    return _html(title, DOOR, f'<main class="door"><div class="card"><p class="brand">Tidewater <span>End user services</span></p>'
                 f"<h1>{html.escape(title)}</h1>{body}</div></main>", status, DOOR_CSP)


def _e(text: str) -> str:
    return html.escape(str(text))


def _top(error: str) -> str:
    """An error that is about no one field, above the form."""
    return f'<p class="err" role="alert">{_e(error)}</p>' if error else ""


def _box(ident: str, name: str, label: str, attrs: str, *, value: str = "", rule: str = "", hint: str = "",
         error: str = "", bad: bool = False, focus: bool = False) -> str:
    """One field of a form: its rule above the box, its help and what is wrong with it below, all tied to the box for a
    screen reader. value is what was typed before, never a secret."""
    about = [f"{name}-{part}" for part, words in (("rule", rule), ("help", hint), ("err", error)) if words]
    return "".join((
        f'<label for="{ident}">{_e(label)}</label>',
        f'<p class="rule" id="{name}-rule">{_e(rule)}</p>' if rule else "",
        f'<input id="{ident}" name="{name}" {attrs}',
        f' value="{_e(value)}"' if value else "",
        f' aria-describedby="{" ".join(about)}"' if about else "",
        ' aria-invalid="true"' if error or bad else "", " autofocus" if focus else "", ">",
        f'<p class="err at" id="{name}-err" role="alert">{_e(error)}</p>' if error else "",
        f'<small id="{name}-help">{_e(hint)}</small>' if hint else ""))


def _kept_name(f: dict[str, str]) -> str:
    """The name to show again after a refusal: as typed, unless it is the password (typed in the wrong box, say), since
    no password ever goes back into a page."""
    name = f.get("name", "")
    typed = {tidy_name(f.get(k, "")).casefold() for k in ("password", "password_again")}
    return "" if tidy_name(name).casefold() in typed else name


def _minutes(seconds: int) -> str:
    m = max(1, (seconds + 59) // 60)
    if m >= 120:
        return f"{m // 60} hours"
    return "1 minute" if m == 1 else f"{m} minutes"


class FirstRun:
    """The owner, the setup code, setup progress and Identity Center set up from the console, in one state folder."""

    def __init__(self, settings: Settings, sessions: session.Sessions, slot: ProviderSlot,
                 clock: Callable[[], float] = time.time) -> None:
        self.settings, self.sessions, self.slot, self.clock = settings, sessions, slot, clock
        self.folder = state_folder(settings.state_dir)
        self.owner = Owner(self.folder, clock)
        self.codes = SetupCode(self.folder, clock)
        self.progress = Progress(self.folder, clock)
        self.ic = IdentityCenterSetup(self.folder, clock)
        self.choice = SignInChoice(self.folder, clock)
        self.account = AccountNumber(self.folder)
        self.switching = threading.Lock()  # one change of the sign-in at a time
        self.test_pending = Pending()  # test sign-ins started from the Identity Center page
        self.users_on: Callable[[str], None] | None = None  # app.py: End user services on, for this identity provider
        self.aws_groups: Callable[[dict[str, Any]], dict[str, str] | None] | None = None  # app.py: {group: its name in AWS}, or None
        self.windows: Any = None  # app.py: which window goes on after a test (tool_steps/windows.py)
        self.second_step: dict[str, tuple[float, str, str, str]] = {}  # digits still to come: token -> (until, next, name, which password)
        self.lock = threading.Lock()
        self.from_settings = slot.provider is not None  # a provider the settings name is never replaced from a page
        self.in_use: tuple[str, dict[str, Any]] | None = None  # the AWS sign-in switched on from the page, as last read
        self.started = int(clock())
        self.updated = self._note_version()
        self.tools_on: Callable[[dict[str, Any]], bool | None] = lambda person: False  # app.py: a tool is on by its own page; None: not known
        self.own_door: Callable[[], bool] = lambda: False  # app.py: End user services is on, and has a sign-in page of its own
        self.not_working: Callable[[str], Response] = lambda why: page("Sign-in refused", f"<p>{_e(why)}</p>", 403)  # build_router's
        self.switch_identity_center()
        self._note_settled()
        self._note_asks_tools()

    def _note_version(self) -> bool:
        """Whether this start is the first of a new version (an update): sign-ins are kept in memory, so an update signs
        everyone out, and the sign-in page says so. The version run last is kept in the state folder; a console from before
        this file (0.3.0-9 and older) left none, and then an owner already made says an earlier version ran here."""
        from .. import __version__
        path = self.folder / "version.json"
        try:
            was = state_read(path)
            before = was.get("version") if was else None
            if before != __version__:
                state_write(path, {"version": __version__})
            return before != __version__ if before is not None else self.owner.exists()
        except (StateError, OSError, ValueError):
            return False  # the line is a courtesy: a state file that cannot be used leaves it out

    def signed_out_by_update(self, cookie: str | None) -> bool:
        """A sign-in this browser still holds, made before this console started, when this start was an update."""
        if not self.updated:
            return False
        person = session.read(self.sessions.key, cookie)
        return person is not None and person["id"] == OWNER_ID and 0 < int(person.get("iat", 0)) < self.started

    def after_authenticator(self) -> str:
        """On to the tools' own steps (Connect AWS), said here and not left to Home: Home takes a person to them only once
        per browser tab, and a tab that saw an earlier setup would stay on Home. Once setup is over (a recovery), Home.
        #start: a new setup, so an answer this browser kept from an earlier one is forgotten."""
        return "/app/" if self.progress.finished() else "/app/first-run#start"

    def after_choice(self) -> str:
        """Where the choice of sign-in leads. "Finished" is only about the steps in the list, and a tool with a page of its own has
        none there: so while "Which tools do you want?" is to be answered, or its tools turned on, that page comes next all the same."""
        asks = self.progress.done(ASKS_TOOLS) and not self.progress.done(TOOLS_CHOSEN)
        return "/app/first-run#start" if asks else self.after_authenticator()

    def after_owner(self) -> str:
        """Where "Create the admin account" leads: to the web app's setup, which knows its first page: how to sign in (setup/order/)."""
        return SETUP_START

    # ------------------------------------------------------------ the provider in use

    def set_in_file(self) -> bool:
        """The settings name an identity provider of their own (Entra too): no page changes it."""
        return self.from_settings or self.settings.saml.any_set()

    def chosen(self) -> str | None:
        """The choice of sign-in, None when nobody chose. settings.toml wins ("company": it names Entra); a console whose AWS
        sign-in was switched on before the choice was kept has chosen AWS. StateError: the file cannot be read."""
        if self.set_in_file():
            return "company" if self.settings.provider == "entra" else "aws"
        kept = self.choice.kept()
        return "aws" if kept is None and self.ic.active() is not None else kept

    def _in_first_setup(self) -> bool:
        """first_setup, but StateError when a file it rests on cannot be read."""
        from ..tool_steps.progress import Progress as ToolProgress  # here: that module reads this package
        if self.settings.sample or self.set_in_file():
            return False
        if self.progress.done(SIGNIN_CHOSEN) or self.chosen() == "password":
            return False
        if self.slot.provider is not None or self.ic.active() is not None:
            return False
        return not any(step["state"] in ("done", "partly-done") for step in ToolProgress(self.folder, self.clock).read().values())

    def first_setup(self, person: dict[str, Any] | None = None) -> bool:
        """The first setup's AWS sign-in part is still to do or skip, so the app leads an admin there. When in doubt, no: a
        console that is in use must never be sent back into its first setup. person: the tools are asked too, for them, as one
        turned on from its own page left no mark here; it gets the mark now."""
        try:
            if not self._in_first_setup():
                return False
        except StateError:
            return False
        on = self.tools_on(person) if person is not None else False
        if on:
            self._mark_chosen()
        return on is False

    def _mark_chosen(self) -> None:
        """The mark that ends the first setup's AWS sign-in part. Without it the kept choice and the sign-in still say so."""
        try:
            if not self.progress.done(SIGNIN_CHOSEN):
                self.progress.mark(SIGNIN_CHOSEN)
        except (StateError, OSError) as e:
            log.warning("setup: could not note that the sign-in was chosen (%s)", e.__class__.__name__)

    def _note_settled(self) -> None:
        """At the start: a console set up by a version without the mark gets it, so choosing AWS later from Settings, or
        disconnecting its tool, does not send it into the first setup."""
        try:
            settled = not self.settings.sample and not self.set_in_file() and not self._in_first_setup()
        except StateError:
            return
        if settled:
            self._mark_chosen()

    def _note_asks_tools(self) -> None:
        """At the start: a console with no admin account yet will ask which tools are wanted, and keeps that it does. One whose admin
        account was made before there was such a page is over that part, for good. Known by what is kept, never by the version
        number, which can stay the same over an update. Tools chosen already say the page was there."""
        try:
            if self.progress.done(ASKS_TOOLS) or self.progress.done(TOOLS_CHOSEN):
                return
            asks = not self.owner.exists() or (self.folder / TOOLS_FILE).exists()
            self.progress.mark(ASKS_TOOLS if asks else TOOLS_CHOSEN)
        except (StateError, OSError) as e:
            log.warning("setup: could not note whether the tools are still to be chosen (%s)", e.__class__.__name__)

    def setting_up(self) -> bool:
        """The first setup is not through yet: its sign-in or its tools are still open. In doubt, no."""
        try:
            return not self.settings.sample and not self.set_in_file() and self.owner.exists() \
                and not (self.progress.done(SIGNIN_CHOSEN) and self.progress.done(TOOLS_CHOSEN))
        except StateError:
            return False

    def choosing_tools(self) -> bool:
        """The first setup's part for the tools is still to do or skip: the sign-in was chosen here, the tools were not. In doubt, no."""
        try:
            return not self.settings.sample and not self.set_in_file() and self.progress.done(SIGNIN_CHOSEN) \
                and not self.progress.done(TOOLS_CHOSEN)
        except StateError:
            return False

    def choose(self, choice: str, from_setup: bool = False) -> bool:
        """Keep the choice and make it so. A sign-in from before the two groups is not switched on again: its file has to be tested
        anew. One that is on stays on. from_setup: a page of the setup sent it, which may have been
        open since before AWS sign-in was turned on; it never switches that off. False: refused, and nothing changed."""
        with self.switching:
            if from_setup and choice == "password" and self.slot.provider is not None:
                return False
            if choice == "aws" and self.slot.provider is None and self.ic.one_group():
                self.ic.test_anew()
            self.choice.keep(choice)
            self.switch_identity_center()
            if choice == "password" or self.slot.provider is not None:
                self._mark_chosen()
            return True

    def turn_on_aws(self, admins: str, admins_name: str = "", users: str = "", users_name: str = "",
                    aws_names: dict[str, str] | None = None) -> None:
        """The tested file becomes the sign-in with its two groups (users "": admins only), and AWS the choice. The choice is kept
        last: should that fail, a console that chose something else goes on without AWS, as it would after a restart. With a users group
        End user services is switched on too, when the test brought a sign-in name: without one it could show nobody anything."""
        with self.switching:
            draft = self.ic.draft()
            self.ic.activate(admins, admins_name, users, users_name, aws_names)
            try:
                self.choice.keep("aws")
            finally:
                self.switch_identity_center()
            self._mark_chosen()
            if users and draft and (draft[1].get("tested") or {}).get("username") and self.users_on is not None:
                self.users_on(draft[1]["idp_entity_id"])

    def console_address(self, here: str, take: bool = False) -> str:
        """The address AWS sends people back to: the kept one while AWS sign-in is on, else the one the page is open on. take: the
        console's file is being downloaded, so that one is kept."""
        with self.switching:
            if self.slot.provider is not None:
                return self.ic.base(here)
            return self.ic.take_base(here) if take else check_base(here)

    def switch_identity_center(self) -> None:
        """Identity Center from the console's page, while AWS is the choice, unless the settings name a provider of their own.
        Whenever the sign-in changes (its groups too), everyone who came in by the one before is
        signed out; the owner stays."""
        if self.set_in_file():
            return
        try:
            found = self.ic.active() if self.chosen() == "aws" else None
            rule = self.ic.rule(found[1]) if found else None
        except StateError as e:  # when in doubt, off: the owner's password still works
            log.warning("sign-in: %s; Sign in with AWS stays off", e)
            found = rule = None
        if found == self.in_use:
            return
        self.in_use = found
        if found is None:
            self.slot.set(None, None)
            self.sessions.end_others(OWNER_ID)
            return
        base, active = found
        provider = IdentityCenterProvider(None, saml=IdentityCenterSetup.saml(base, active), logout=active["logout_url"])
        self.slot.set(provider, rule)
        self.sessions.end_others(OWNER_ID)

    def still_signed_in(self, person: dict[str, Any]) -> bool:
        """An owner sign-in from before a new password (recovery) no longer counts, nor anyone else's while no identity
        provider is in use."""
        if person["id"] != OWNER_ID:
            return self.slot.provider is not None
        try:
            return int(person.get("iat", 0)) >= self.owner.valid_after() and self.owner.exists()
        except StateError:
            return False

    def overview(self, request: Request, person: dict[str, Any] | None) -> dict[str, Any]:
        """Anyone on the network may ask. The owner's name, and whether the authenticator app is on (None: not said), only
        for someone signed in with a console role. Once people can sign in (an owner, or an identity provider), where setup
        stands is for them and for a browser that entered a good code; a person with no role and a stranger get the same
        short answer, so signing out tells no more."""
        signed_in = person is not None and bool(person["roles"])
        owner_doc = self.owner.doc()
        has_pass = self.codes.pass_ok(request.cookies.get(PASS_COOKIE)) is not None
        if not signed_in and not has_pass and (owner_doc is not None or self.slot.provider is not None):
            return {"owner": owner_doc is not None, "owner_name": "", "pass": False, "authenticator": None}
        st = self.codes.status()
        return {"owner": owner_doc is not None, "owner_name": owner_doc["name"] if owner_doc and signed_in else "",
                "code": {"state": st.state, "kind": st.kind, "tries_left": st.tries_left, "minutes_left": st.minutes_left},
                "pass": has_pass,
                "progress": self.progress.view(), "authenticator": Owner.totp_on(owner_doc) if signed_in else None,
                "identity_center": self.slot.provider is not None}

    def sign_in(self, resp: Response, name: str) -> None:
        """Signs the owner in on this answer, and forgets that the browser left for AWS."""
        set_session_cookie(resp, self.settings, self.sessions, OWNER_ID, name, [self.settings.team_role],
                           self.settings.session_minutes * 60)
        resp.delete_cookie(AWS_ASKED, path="/signin", httponly=True, samesite="lax", secure=self.settings.secure_cookies)


    async def test_answer(self, request: Request, form: dict[str, str]) -> Response | None:
        """The test sign-in's answer: checked like any, signs no one in, keeps the person (their ID too) and the groups."""
        rid = form.get("RelayState", "")
        now = datetime.now(timezone.utc)
        if not rid or not self.test_pending.started(rid):
            if rid and request.cookies.get(BROWSER) and self.slot.provider is None and self.ic.draft() is not None:
                # This browser went to AWS a moment ago, a file waits for its test and nobody can sign in with AWS: the answer to a test
                # from before a restart, which this console no longer knows. Any other browser gets what it always got.
                return self.test_not_here(NOT_STARTED)
            return None
        if not self.test_pending.outstanding(rid, now):
            return self.test_not_here("The sign-in response has expired. Sign in again.")
        if not self.test_pending.asked_by(rid, request.cookies.get(BROWSER, "")):  # the test itself stays open for the one that asked
            return self.test_not_here("This test wasn’t started in this browser, so it doesn’t count here. Test again.")
        draft, browser = self.ic.draft(), request.cookies.get(BROWSER, "")
        if self.test_pending.use(rid) == SIGN_IN_PAGE:  # Settings, "Test it again": the sign-in in use, not a new file
            return self.tested_again(form, rid, now)
        if draft is None:
            return self.test_failed("no_draft", "The saved file is gone. Start again.", browser=browser)
        base, part = draft
        try:
            who_ = check_test_answer(form.get("SAMLResponse", ""), IdentityCenterSetup.saml(base, part), rid, now, self.test_pending)
        except SamlRefused as e:
            if self.ic.draft() != draft:  # it says nothing about the file that is there now
                return self.test_failed("draft_replaced", ANOTHER_FILE, browser=browser)
            self.ic.forget_test(part)
            return self.test_failed(e.reason, str(e), browser=browser)
        if who_.directory_id == OWNER_ID:  # this console's own owner is known by that ID (signin/web.py refuses it too)
            self.ic.forget_test(part)
            return page("The test didn’t work", f"<p>{OWNER_NAMED}</p><p>Nothing has been switched on.</p>{BACK}", 403)
        if not_aws_id(who_.directory_id, who_.name, who_.email, who_.groups):  # never the admin's: it can pass to somebody else
            self.ic.forget_test(part)
            return self.test_failed("not_aws_id", WORDS["failed"]["said"]["not_aws_id"], browser=browser)
        if not self.ic.record_test(part, who_.directory_id, who_.name or who_.username or who_.email or who_.directory_id, who_.groups,
                                   who_.groups_sent, who_.email, who_.username):
            return self.test_failed("draft_replaced", ANOTHER_FILE, browser=browser)
        if not who_.groups:
            return self.test_failed("no_groups", WORDS["failed"]["said"]["no_groups"], browser=browser)
        return self.back_to(GROUP_PAGE, browser)

    def back_to(self, page: str, browser: str) -> Response:
        """After a test: the window it was started from goes on, when it waits in this browser (tool_steps/windows.py)."""
        return RedirectResponse(self.windows.landed("sign-in", page, browser=browser) if self.windows and browser else page, 303)

    def test_failed(self, code: str, said: str, again: bool = False, browser: str = "") -> Response:
        """On to the web app's page that says why, which only an admin can read. The address carries no reason. said: the console's own
        sentence, never anything out of AWS's answer."""
        self.ic.record_failed(code, said, again)
        return self.back_to(FAILED_PAGE, browser)

    def test_not_here(self, said: str) -> Response:
        """The answer to a test that came too late, or in a browser that did not ask for it. That one may be signed in to nothing, so the
        page is the server's own, the same for everyone, and nothing is kept."""
        w = WORDS["failed"]
        why = w["reasons"]["time"]
        steps = "".join(f"<li>{_e(step)}</li>" for step in why["steps"])
        return first_page(self.settings.product_name, w["title"], w["lead"], f"""<div class="warn" role="alert"><b>{_e(why["box"])}</b>{_e(why["why"])}</div>
<div class="card"><b>{_e(w["todo"])}</b><ol>{steps}</ol>
<details><summary>{_e(w["exact"])}</summary><p class="muted">{_e(said)}</p></details></div>
<form method="get" action="{SIGN_IN_PAGE}" class="page"><button>{_e(w["again"])}</button></form>""", 403)

    def tested_again(self, form: dict[str, str], rid: str, now: datetime) -> Response:
        """A test of the sign-in that is on: how it went is kept, and nothing else changes. It signs no one in either. Whoever a real
        sign-in would refuse (signin/web.py) fails here too: with a reason on the web app's page, or else (the user ID "owner") in the
        sign-in's own words on a small page, as none of the page's reasons is true then."""
        active, code, refused, plain = self.ic.active(), "", "", ""
        try:
            rule = self.ic.rule(active[1]) if active else None
        except StateError:  # who may sign in cannot be read: the sign-in is off
            active = None
        if active is None or rule is None:
            return RedirectResponse(SIGN_IN_PAGE, 303)
        from ..people import opened  # here: that module reads this package
        base, part = active
        try:
            who_ = check_test_answer(form.get("SAMLResponse", ""), IdentityCenterSetup.saml(base, part), rid, now, self.test_pending)
            until = who_.session_not_on_or_after
            if who_.directory_id == OWNER_ID:
                plain = OWNER_NAMED
            elif not_aws_id(who_.directory_id, who_.name, who_.email, who_.groups):
                code, refused = "not_aws_id", WORDS["failed"]["said"]["not_aws_id"]
            elif not who_.groups:
                code, refused = "no_groups", WORDS["failed"]["said"]["no_groups"]
            elif CONSOLE not in opened(rule, who_.groups):  # whoever tests here is an admin
                code, refused = "not_in_group", NOT_IN_GROUP
            elif until is not None and int((until - now).total_seconds()) <= 0:
                code, refused = "expired", SIGN_IN_OVER
        except SamlRefused as e:
            code, refused = e.reason, str(e)
        self.ic.record_again(part, not (refused or plain))
        if plain:
            w = WORDS["failed"]
            return page(w["title"], f'<p>{_e(plain)}</p><p>{_e(w["lead"])}</p><p><a href="{SIGN_IN_PAGE}">{_e(w["settings"])}</a></p>', 403)
        if refused:
            return self.test_failed(code, refused, again=True)
        return RedirectResponse(SIGN_IN_PAGE, 303)


def _wants_json(request: Request) -> bool:
    return (request.headers.get("content-type") or "").split(";")[0].strip().lower() == "application/json"


async def _fields(request: Request) -> dict[str, str]:
    if _wants_json(request):
        body = await read_json(request)
        if not isinstance(body, dict):
            raise Unreadable(422, "Send a JSON object.")
        return {k: v for k, v in body.items() if isinstance(v, str)}
    try:
        return {k: v for k, v in (await request.form()).items() if isinstance(v, str)}
    except HTTPException:
        raise Unreadable(400, "The form could not be read.") from None


def readable(route: Callable[[Request], Awaitable[Response]]) -> Callable[[Request], Awaitable[Response]]:
    """A body that cannot be read is refused in words, the same way on every route here."""
    @functools.wraps(route)
    async def run(request: Request) -> Response:
        try:
            return await route(request)
        except Unreadable as e:
            return JSONResponse({"error": e.words}, status_code=e.status)
    return run


def build_router(fr: FirstRun, who: Callable[[Request], "dict[str, Any] | None"]) -> APIRouter:
    """Every address at the top of this file. who: the signed-in person of a request, or None."""
    router = APIRouter()
    s = fr.settings

    def cookie_flags() -> dict[str, Any]:
        return {"httponly": True, "samesite": "strict", "secure": s.secure_cookies, "path": "/"}

    def answer(request: Request, status: int, words: str, html_body: Callable[[], HTMLResponse], **extra: Any) -> Response:
        if _wants_json(request):
            return JSONResponse({"error": words, **extra} if status >= 400 else {"ok": True, **extra},
                                status_code=status)
        return html_body()

    def done(request: Request, go: str, **extra: Any) -> Response:
        return JSONResponse({"ok": True, "next": go, **extra}) if _wants_json(request) else RedirectResponse(go, 303)

    def caller(request: Request) -> str:
        """The address wrong tries are counted under (a proxy's own word for it only where one is set up: cli.py)."""
        return request.client.host if request.client else ""

    # ------------------------------------------------------------ setup: the code and the owner

    def code_box(label: str, typed: str, error: str, hint: str = "") -> str:
        return _box("code", "code", label, 'class="code" autocomplete="off" spellcheck="false" maxlength="12" required',
                    value=typed[:12], error=error, hint=hint, focus=True)

    def code_form(error: str = "", status: int = 200, top: str = "", name: str = "",
                  typed: str = "") -> HTMLResponse:
        """The box for a code, for a browser without a setup pass. A setup code has no page of its own: its box is the first one on
        "Create the admin account". Once there is an owner the code is a recovery code, and the page says where that one is.
        name: typed on the owner's form before its pass ended; it comes back there after the code."""
        if not fr.owner.exists():
            return owner_form("setup", top, status, name=name, code_box=code_box("Setup code", typed, error, "The install shows it under the link. It works for 60 minutes. "
                                                                                "For a new one, run sudo tidewater-console setup-code."))
        kept = f'<input type="hidden" name="name" value="{_e(name)}">' if name else ""
        box = code_box("Recovery code", typed, error)
        return page("Enter your recovery code", f"""<p>It’s in the terminal where you ran {COMMAND}, under “TYPE THIS
RECOVERY CODE”. After it you choose a new password.</p>{_top(top)}
<form method="post" action="/signin/setup/code">{kept}{box}
<button>Continue</button></form>
<p class="muted">Can’t find it? On the computer Tidewater is installed on, run {COMMAND} again. It shows a new code; the
old one stops working. Codes last 60 minutes.</p>""", status)

    def code_problem(state: str) -> str:
        kind = "recovery" if fr.owner.exists() else "setup"
        return {"none": f"No {kind} code is waiting.",
                "expired": f"That {kind} code has run out (they last 60 minutes).",
                "locked": f"That {kind} code is locked after 5 wrong tries."}.get(state, "") + \
            " On the computer you installed Tidewater on, run: sudo tidewater-console setup-code"

    def code_problem_page(state: str, status: int = 200) -> HTMLResponse:
        """No code can be typed now: what is wrong, how to get a new one, and the way to the box for it."""
        owner = fr.owner.exists()
        back = '<p class="muted">Know your password? <a href="/signin/local">Sign in</a></p>' if owner else ""
        return page("Recovery" if owner else "Setup", f"""<p{' class="err"' if status >= 400 else ""}>{_e(code_problem(state))}</p>
<p>It shows a new code. Then <a href="/signin/setup">type the new code here</a>.</p>{back}""", status)

    def owner_form(kind: str, error: str = "", status: int = 200, field: str = "", name: str = "",
                   code_box: str = "", by_link: bool = False) -> HTMLResponse:
        """error is said at its field (OwnerRefused.field), where the cursor is too. The password boxes are always empty.
        code_box: this browser has no setup pass, so the setup code is asked for first. by_link: the code came with the link."""
        title, lead, button = ("Set a new password", "The authenticator app is switched off; you can turn it on "
                               "again afterwards. This also signs the admin account out everywhere.", "Save the new password") \
            if kind == "recovery" else ("Create the admin account", "This account runs the whole console. Use it to set things up, "
                                           "and as your way back in if AWS sign-in ever fails.", "Next: choose how to sign in")
        new = kind != "recovery"
        at = "code" if code_box else field or ("password" if name else "name")

        def said(key: str) -> dict[str, Any]:
            return {"error": error if key == field else "", "focus": key == at}
        secret = f'type="password" autocomplete="new-password" minlength="{MIN_PASSWORD}" required'
        fields = f"""{_box("name", "name", "Admin name" if new else "A name to sign in with", f'autocomplete="username" maxlength="{MAX_NAME}" required', value=name,
      hint="You type it each time you sign in.", **said("name"))}
{_box("pw", "password", "Password", secret,
      rule=f"At least {MIN_PASSWORD} characters. A few unrelated words work well.", **said("password"))}
{_box("pw2", "password_again", "Password again" if new else "The same password again", secret, **said("password_again"))}"""
        top = _top("" if field else error)
        if not new:
            return page(title, f"""<p>{lead}</p>{top}<form method="post" action="/signin/setup/owner">
{fields}
<button>{button}</button></form>""", status)
        accepted = "" if code_box else '<p role="status"><span class="ok">Setup code accepted</span>' + \
            (' <span class="muted">It came with your link.</span>' if by_link else "") + "</p>"
        return first_page(s.product_name, title, lead, f"""{top}<form method="post" action="/signin/setup/owner" class="page">
<div class="card">{accepted}<div>{code_box}{fields}</div></div>
<button>{button}</button></form><p class="cap">An authenticator app is in Settings &gt; Sign-in.</p>""", status, steps=True)

    @router.get("/api/v1/setup")
    def setup_state(request: Request) -> Any:
        return fr.overview(request, who(request))

    @router.get("/signin/setup")
    def setup_page(request: Request) -> HTMLResponse:
        token = request.cookies.get(PASS_COOKIE)
        kind = fr.codes.pass_ok(token)
        if kind is not None:   # recovery: the name may be another one
            return owner_form(kind, name="" if kind == "recovery" else ADMIN_NAME, by_link=fr.codes.by_link(token))
        st = fr.codes.status()
        if st.state == "none" and fr.owner.exists() and fr.setting_up():   # back here from the pages after it: never the empty form again
            return first_page(s.product_name, "The admin account is ready", "", f"""<div class="card"><p>Already created. To change it, get a new setup code.</p></div>
<form method="get" action="{SETUP_START}" class="page"><button>Next: choose how to sign in</button></form>""", steps=True)
        if st.state != "waiting":   # said in words also once there is an owner: the sign-in page links here
            return code_problem_page(st.state)
        return code_form(name="" if fr.owner.exists() else ADMIN_NAME)

    @router.get(START)
    def start(request: Request) -> Response:
        """The link the install shows. Without a code after the # it is the same page as /signin/setup."""
        takes_code = not fr.owner.exists() and fr.codes.pass_ok(request.cookies.get(PASS_COOKIE)) is None \
            and fr.codes.status().state == "waiting"
        return start_page(setup_page(request), takes_code)

    # The addresses the forms post to, opened again from the browser's address bar: back to the page with the form.
    @router.get("/signin/setup/code")
    @router.get("/signin/setup/owner")
    def setup_again() -> Response:
        return RedirectResponse("/signin/setup", 303)

    @router.get("/signin/local/digits")
    def signin_again() -> Response:
        return RedirectResponse("/signin/local", 303)

    def code_refused(request: Request, st: CodeStatus, f: dict[str, str], name: str) -> Response:
        if st.state == "waiting":
            words = f"That code isn’t right. You have {st.tries_left} {'try' if st.tries_left == 1 else 'tries'} left."
            return answer(request, 403, words, lambda: code_form(words, 403, name=name, typed=f.get("code", "")), tries_left=st.tries_left)
        return answer(request, 403, code_problem(st.state), lambda: code_problem_page(st.state, 403), state=st.state)

    @router.post("/signin/setup/code")
    @readable
    async def setup_code(request: Request) -> Response:
        f = await _fields(request)
        token, st = await run_in_threadpool(fr.codes.enter, f.get("code", ""), by_link=f.get("link") == "1")
        if token is None:
            return code_refused(request, st, f, f.get("name", "") or ("" if fr.owner.exists() else ADMIN_NAME))
        name = "" if _wants_json(request) else f.get("name", "")
        resp = owner_form(st.kind, name=name) if name else done(request, "/signin/setup", kind=st.kind)
        resp.set_cookie(PASS_COOKIE, token, max_age=60 * 60, **cookie_flags())
        return resp

    @router.post("/signin/setup/owner")
    @readable
    async def setup_owner(request: Request) -> Response:
        token = request.cookies.get(PASS_COOKIE)
        kind = fr.codes.pass_ok(token)
        f = await _fields(request)
        entered = None   # the pass a code typed on this same form gives; kept by the browser when the rest is refused
        if kind is None and f.get("code") and not fr.owner.exists():
            entered, st = await run_in_threadpool(fr.codes.enter, f["code"])
            if entered is None:
                return code_refused(request, st, f, _kept_name(f))
            token, kind = entered, st.kind

        def change(kind_now: str) -> str:
            make = fr.owner.replace if kind_now == "recovery" else fr.owner.create
            return make(f.get("name", ""), f.get("password", ""), f.get("password_again"), caller(request))
        try:
            name = await run_in_threadpool(fr.codes.finish, token, change)
        except PassEnded:
            words = "Enter the setup code first (this browser’s setup pass has ended or is missing)."
            return answer(request, 403, words, lambda: code_form(status=403, top=words, name=_kept_name(f)))
        except OwnerRefused as e:
            said, field = str(e), e.field
            resp = answer(request, 422, said, lambda: owner_form(kind or "setup", said, 422, field, _kept_name(f), by_link=fr.codes.by_link(token)),
                          **({"field": field} if field else {}))
            if entered:
                resp.set_cookie(PASS_COOKIE, entered, max_age=60 * 60, **cookie_flags())
            return resp
        if kind == "recovery":
            fr.sessions.end(OWNER_ID)  # at once, also a sign-in of this very second (valid_after counts whole seconds)
        # A new console goes on to setup; the authenticator app is offered in Settings > Sign-in. After a recovery code it was
        # just switched off, so its page comes next, as before.
        if kind == "recovery":
            resp = done(request, "/signin/setup/authenticator")
        else:
            fr.progress.mark("authenticator", skipped=True)
            resp = done(request, fr.after_owner())
        resp.delete_cookie(PASS_COOKIE, **cookie_flags())
        fr.sign_in(resp, name)
        return resp

    # ------------------------------------------------------------ the authenticator app

    def the_owner(request: Request) -> dict[str, Any] | None:
        p = who(request)
        return p if p is not None and p["id"] == OWNER_ID else None

    def totp_page(key: str, error: str = "", status: int = 200) -> HTMLResponse:
        link = totp.link(key, fr.owner.name(), s.product_name)
        # No space between the groups, only room: the key is selected and copied without spaces.
        groups = "<wbr>".join(f"<span>{_e(g)}</span>" for g in totp.grouped(key).split())
        box = _box("d", "digits", "The 6 digits your app shows",
                   'inputmode="numeric" maxlength="7" autocomplete="one-time-code" required', error=error, focus=bool(error))
        return page("Protect it with your phone", f"""<p>With this on, someone who learns your password still can’t get
in. We strongly recommend it.</p><div class="card"><p>On your phone, open an authenticator app, such as Google Authenticator or
1Password. Add an account and scan this:</p><div class="qr">{totp.qr_svg(link)}</div>
<p class="phone"><a href="{_e(link)}">On your phone now? Open it in your app</a></p>
<details{" open" if error else ""}><summary>Can’t scan it?</summary><p>In the app, choose to enter a setup key. In Google Authenticator that’s + and then
“Enter a setup key”. Type this key without the spaces, and keep “Time based”:</p>
<p class="mono key">{groups}</p><p class="muted">It has only the letters A to Z and the digits 2 to 7. So a round sign is
always the letter O, and a straight one is the letter I. To copy the key, press it once: all of it is selected.</p></details></div>
<form method="post" action="/signin/setup/authenticator">{box}<button>Turn it on</button></form>
<form method="post" action="/signin/setup/authenticator/skip"><button class="plain">Skip for now</button></form>
<p class="muted">You can turn it on in Settings once setup is finished.</p>""", status)

    def need_owner(request: Request) -> Response:
        return answer(request, 401, SIGN_IN_FIRST,
                      lambda: RedirectResponse("/signin/local?next=/app/", 303))  # type: ignore[arg-type,return-value]

    @router.get("/signin/setup/authenticator")
    def totp_show(request: Request) -> Response:
        if the_owner(request) is None:
            return RedirectResponse("/signin/local?next=/app/", 303)
        try:
            key = fr.owner.totp_start()
        except OwnerRefused:
            return RedirectResponse(fr.after_authenticator(), 303)
        return totp_page(key)

    @router.get("/api/v1/setup/authenticator")
    def totp_key(request: Request) -> Response:
        if the_owner(request) is None:
            return JSONResponse({"error": SIGN_IN_FIRST}, status_code=401)
        try:
            key = fr.owner.totp_start()
        except OwnerRefused as e:
            return JSONResponse({"error": str(e)}, status_code=409)
        link = totp.link(key, fr.owner.name(), s.product_name)
        return JSONResponse({"key": key, "grouped": totp.grouped(key), "link": link, "qr": totp.qr_data_uri(link)},
                            headers={"Cache-Control": "no-store"})

    @router.post("/signin/setup/authenticator")
    @readable
    async def totp_on(request: Request) -> Response:
        if the_owner(request) is None:
            return need_owner(request)
        f = await _fields(request)
        if Owner.totp_on(fr.owner.doc()):  # pressed twice, or turned on in another tab: there is no key left to show again
            return answer(request, 409, "The authenticator app is already on.", lambda: RedirectResponse(fr.after_authenticator(), 303))  # type: ignore[arg-type,return-value]
        if not fr.owner.totp_confirm(f.get("digits", "")):
            words = "Those digits didn’t match. They change every 30 seconds, so use the ones showing now."
            return answer(request, 422, words, lambda: totp_page(fr.owner.totp_start(), words, 422))
        fr.progress.mark("authenticator")
        return done(request, fr.after_authenticator())

    @router.post("/signin/setup/authenticator/skip")
    def totp_skip(request: Request) -> Response:
        if the_owner(request) is None:
            return need_owner(request)
        fr.progress.mark("authenticator", skipped=True)
        return done(request, fr.after_authenticator())

    # ------------------------------------------------------------ the owner's sign-in

    def signin_page(target: str, error: str = "", status: int = 200, locked: bool = False,
                    no_owner: bool = False, name: str = "", at_field: bool = False, updated: bool = False,
                    down: str = "", form_open: bool = False) -> HTMLResponse:
        """at_field: the error is about the name or the password typed, so it is said there. updated: this browser was
        signed in before an update, which signs everyone out. down: why Sign in with AWS did not work; the password is offered at
        once. With AWS on, the password's form is a link away unless form_open, down or an error says otherwise."""
        w, d = WORDS["signin"], WORDS["down"]
        err = _top(error) if not at_field else ""
        # The way back in, on the page where it is needed: the command also clears the lock.
        if locked:
            again = _e("/signin/local?" + urllib.parse.urlencode({"next": target}))
            way_back = (f'<p>When that time is over, <a href="{again}">open the sign-in page again</a>.</p><p class="muted">Can’t '
                        f'wait, or forgot the password? On the computer Tidewater is installed on, run {COMMAND}. It unlocks the '
                        'sign-in at once and shows a recovery code. <a href="/signin/setup">Type the recovery code here</a> to set a '
                        'new password.</p>')
        else:
            way_back = (f'<p class="muted">Forgot your password, or lost your phone? On the computer Tidewater is installed on, run '
                        f'{COMMAND}. Then <a href="/signin/setup">type the recovery code here</a>.</p>')
        if updated and not err:
            err = f'<p class="muted" role="status">{_e(UPDATED_WORDS)}</p>'
        on = fr.slot.provider is not None
        if down and not on:  # switched off meanwhile: the password is the only way in
            err = _top(down)
        warn = f'<div class="warn" role="alert"><b>{_e(d["title"])}</b>{_e(down)}</div>' if down and on else ""
        lead = w["lead"] if on and not down else ""
        aws = ""
        if on:
            aws = (f'{"<p>" + _e(d["owner"]) + "</p>" if down and not no_owner else ""}<form method="get" action="/signin/external">'
                   f'<input type="hidden" name="next" value="{_e(target)}"><button>{_e(d["again"] if down else w["aws"])}</button></form>')
        if no_owner:
            return first_page(s.product_name, w["title"], lead, f'<div class="card">{aws}</div><p class="muted">There is no admin account yet: '
                              '<a href="/signin/setup">set it up</a> with a setup code.</p>', status, above=warn)
        opened = not on or bool(down) or form_open or bool(error)
        halfway = not on and not no_owner and fr.setting_up()
        if halfway and not down:
            lead = "Your choices are saved. You carry on where you stopped."
        words = (w["name"], w["password"], w["button"]) if on else ("Name", "Password", "Sign in as admin" if halfway else "Sign in")
        fields = f"""{_box("n", "name", words[0], 'autocomplete="username" required', value=name, bad=at_field,
                           focus=(bool(error) or form_open) and not name)}
{_box("p", "password", words[1], 'type="password" autocomplete="current-password" required',
      error=error if at_field else "", focus=bool(error and name))}"""
        page_form = ' class="page"'
        form = f'<form method="post" action="/signin/local"{"" if on else page_form}><input type="hidden" name="next" value="{_e(target)}">'
        foot = f'<p class="cap">{_e(d["foot"])}</p>' if down else ""
        if locked:
            body = f'<div class="card">{aws}</div>' if on else ""
        elif not on:
            body = f'{form}<div class="card"><div>{fields}</div></div>\n<button>{_e(words[2])}</button></form>'
        elif opened:
            body = (f'<div class="card">{aws}<div class="or">{_e(w["or"])}</div>\n{form}{fields}\n<button class="plain">{_e(words[2])}</button></form>'
                    f'{foot}</div>')
        else:
            there = _e("/signin/local?" + urllib.parse.urlencode({"next": target, "owner": "1"}))
            body = f'<div class="card">{aws}<p><a href="{there}">{_e(w["instead"])}</a></p></div>'
        if on and not down and fr.own_door():
            body += f'<p class="cap">{_e(TO_OWN[0])} <a href="{OWN_DOOR}">{_e(TO_OWN[1])}</a></p>'
        from_aws = FROM_AWS if target == BACK_FROM_AWS else ""
        return first_page(s.product_name, w["title"] if on or halfway else "Sign in", lead, err + from_aws + body + (way_back if opened or locked else ""),
                          status, above=warn)

    fr.not_working = lambda why: signin_page("/app/", status=403, down=why, no_owner=not fr.owner.exists())

    def wait_words(attempt: Any) -> str:
        return "Wait 1 second, then try again." if attempt.seconds == 1 else f"Wait {attempt.seconds} seconds, then try again."

    def refused(request: Request, target: str, attempt: Any, name: str) -> Response:
        if attempt.result == "locked":
            words = f"Too many wrong tries. This sign-in is locked for {_minutes(attempt.seconds)}."
            if fr.slot.provider is not None:
                words += " Sign in with AWS still works."
            return answer(request, 429, words, lambda: signin_page(target, words, 429, locked=True),
                          seconds=attempt.seconds)
        if attempt.result == "wait":
            words = wait_words(attempt)
            return answer(request, 429, words, lambda: signin_page(target, words, 429, name=name), seconds=attempt.seconds)
        left = fr.owner.tries_left(caller(request))
        words = f"That name or password isn’t right. {left} {'try' if left == 1 else 'tries'} left before the sign-in locks."
        return answer(request, 403, words, lambda: signin_page(target, words, 403, name=name, at_field=True))

    @router.get("/signin/local")
    def local_page(request: Request, next: str = "/app/", owner: str = "") -> Response:
        if owner != "1" and on_own_page(safe_next(next)) and fr.own_door():  # End user services has a sign-in page of its own
            return RedirectResponse(f"{OWN_DOOR}?" + urllib.parse.urlencode({"next": safe_next(next)}), 303)
        # This browser left for AWS a moment ago and is back with no answer from it.
        down = WORDS["down"]["none"] if fr.slot.provider is not None and AWS_ASKED in request.cookies else ""
        if not fr.owner.exists():
            if fr.slot.provider is None:
                return RedirectResponse("/signin/setup", 303)
            # An identity provider and no owner yet (a console set up by hand that switched the owner's sign-in on).
            return signin_page(safe_next(next), no_owner=True, down=down)
        return signin_page(safe_next(next), down=down, form_open=owner == "1", updated=fr.signed_out_by_update(request.cookies.get(session.COOKIE)))

    @router.get("/signin/external")
    def external(request: Request, next: str = "/app/") -> Response:
        provider = fr.slot.provider
        if provider is None:
            return RedirectResponse("/signin/local?" + urllib.parse.urlencode({"next": safe_next(next)}), 303)
        browser = browser_value(request)
        try:
            resp = RedirectResponse(provider.start(safe_next(next), datetime.now(timezone.utc), browser), 303)
        except SignInRefused as e:
            return signin_page(safe_next(next), status=503, down=str(e), no_owner=not fr.owner.exists())
        resp.set_cookie(AWS_ASKED, "1", max_age=ASKED_SECONDS, httponly=True, samesite="lax", secure=s.secure_cookies, path="/signin")
        if provider.own_browser:
            keep_browser(resp, browser)
            # The admin account, at the end of the setup: signed in until AWS's answer is good, and no longer (signin/web.py). AWS posts
            # it from its own site, so the session cookie is not sent with it.
            fr.sessions.leaves(browser, request.cookies.get(session.COOKIE) if the_owner(request) else None)
        return resp

    def digits_page(error: str = "", status: int = 200) -> HTMLResponse:
        box = _box("d", "digits", "The 6 digits your authenticator app shows",
                   'inputmode="numeric" maxlength="7" autocomplete="one-time-code" required', error=error, focus=True)
        return page("The 6 digits from your app", f"""<form method="post" action="/signin/local/digits">{box}
<button>Sign in</button></form><p class="muted">Lost the phone? On the computer Tidewater is installed on, run
{COMMAND}. Then <a href="/signin/setup">type the recovery code here</a>.</p>""", status)

    @router.post("/signin/local")
    @readable
    async def local_signin(request: Request) -> Response:
        f = await _fields(request)
        target = safe_next(f.get("next"))
        if not fr.owner.exists():
            return done(request, "/signin/setup")
        # In a thread, as every check of a password or a code here: it is slow on purpose, and the console answers others meanwhile.
        attempt = await run_in_threadpool(fr.owner.sign_in, f.get("name", ""), f.get("password", ""), caller(request))
        if attempt.result == "ok":
            # Replaced while it was checked: it is a wrong one now. Nothing is awaited from here to the sign-in, so a recovery that comes
            # later finds the sign-in and ends it.
            if attempt.password != fr.owner.which_password():
                return refused(request, target, Attempt("wrong"), _kept_name(f))
            resp = done(request, target)
            fr.sign_in(resp, fr.owner.name())
            return resp
        if attempt.result == "totp":
            token = secrets.token_urlsafe(32)
            with fr.lock:
                now = fr.clock()
                fr.second_step = {k: v for k, v in fr.second_step.items() if v[0] > now}
                fr.second_step[token] = (now + DIGITS_SECONDS, target, _kept_name(f), attempt.password)
            resp = JSONResponse({"ok": True, "digits": True}) if _wants_json(request) else digits_page()
            resp.set_cookie(DIGITS_COOKIE, token, max_age=DIGITS_SECONDS, **cookie_flags())
            return resp
        return refused(request, target, attempt, _kept_name(f))

    @router.post("/signin/local/digits")
    @readable
    async def local_digits(request: Request) -> Response:
        token = request.cookies.get(DIGITS_COOKIE) or ""
        with fr.lock:
            step = fr.second_step.get(token)

        def ended() -> Response:
            words = "Sign in again: that step has ended."
            return answer(request, 403, words, lambda: signin_page(
                step[1] if step else "/app/", words, 403, name=step[2] if step else ""))
        if step is None or step[0] <= fr.clock():
            return ended()
        f = await _fields(request)
        # Waits for a password check under way.
        attempt = await run_in_threadpool(fr.owner.sign_in_digits, f.get("digits", ""), caller(request), step[3])
        if attempt.result != "ok":
            if attempt.result == "wrong":
                words = "Those digits didn’t match. They change every 30 seconds, so use the ones showing now."
                return answer(request, 403, words, lambda: digits_page(words, 403))
            if attempt.result == "wait":  # too soon after a wrong one: the password need not be typed again
                words = wait_words(attempt)
                return answer(request, 429, words, lambda: digits_page(words, 429), seconds=attempt.seconds)
            with fr.lock:
                fr.second_step.pop(token, None)
            return ended() if attempt.result == "ended" else refused(request, step[1], attempt, step[2])
        with fr.lock:
            fr.second_step.pop(token, None)
        if attempt.password != fr.owner.which_password():  # as at the password above
            return ended()
        resp = done(request, step[1])
        resp.delete_cookie(DIGITS_COOKIE, **cookie_flags())
        fr.sign_in(resp, fr.owner.name())
        return resp

    # ------------------------------------------------------------ Identity Center from the console

    def team(request: Request) -> dict[str, Any] | None:   # not guard.py: who is not signed in gets the same words here as who may not
        p = who(request)
        return p if p is not None and s.team_role in p["roles"] else None

    def here(request: Request) -> str:
        return s.url.rstrip("/") if s.url else f"{request.url.scheme}://{request.headers.get('host', '')}"

    def no_team() -> Response:
        return JSONResponse({"error": "Only the console's team can set up sign-in."}, status_code=403)

    set_in_file = fr.set_in_file

    def not_from_here() -> Response:
        return JSONResponse({"error": "This console's sign-in is set in its settings file."}, status_code=409)

    @router.get("/signin/identity-center/metadata.xml")
    def metadata(request: Request) -> Response:
        if team(request) is None:
            return no_team()
        if request.headers.get("sec-fetch-site", "none") not in ("none", "same-origin"):
            # A download settles the console's address and may drop a setup made for another, so a link on another site may not be it.
            return JSONResponse({"error": "Download this file from the console's own page."}, status_code=403)
        if set_in_file():
            return not_from_here()
        try:
            base = fr.console_address(here(request), take=True)
        except MetadataRefused as e:
            return JSONResponse({"error": str(e)}, status_code=409)
        return Response(sp_metadata(base), media_type="application/samlmetadata+xml",
                        headers={"Content-Disposition": 'attachment; filename="tidewater-sign-in.xml"'})

    def account_kept() -> str | None:
        try:
            return fr.account.kept()
        except StateError:
            log.warning("setup: the kept AWS account number could not be read; the pages go on without it")
            return None

    def other_account(issuer: str) -> str | None:
        """The account the file seems to come from, when it is not the one typed. Only a hint for the page."""
        named, kept = account_in(issuer), account_kept()
        return named if named and kept and named != kept else None

    @router.get("/api/v1/setup/aws-account")
    def aws_account(request: Request) -> Response:
        return no_team() if team(request) is None else JSONResponse({"number": account_kept()})

    @router.post("/api/v1/setup/aws-account")
    @readable
    async def aws_account_keep(request: Request) -> Response:
        if team(request) is None:
            return no_team()
        if set_in_file():
            return not_from_here()
        body = await read_json(request)
        try:  # a body without "number" is a mistake, not "none"
            number = fr.account.keep(body.get("number", "") if isinstance(body, dict) else "")
        except NumberRefused as e:
            return JSONResponse({"error": str(e)}, status_code=422)
        return JSONResponse({"number": number})

    @router.get("/api/v1/identity-center")
    def ic_view(request: Request) -> Response:
        if team(request) is None:
            return no_team()
        view = fr.ic.view()
        if set_in_file():
            name = fr.slot.provider.name if fr.slot.provider is not None else s.provider
            return JSONResponse({**view, "from_settings": True, "provider": name, "on": True, "file_saved": False,
                                 "tested": None, "issuer": "", "base": s.url.rstrip("/"), "address": s.url.rstrip("/"),
                                 "group": "", "group_name": "", "groups": [], "problem": "", "own_group": None, "has_admin": True, "admin_group": s.admin_group,
                                 "last_test": None, "failed": None, "other_account": None, "sign_in_account": None})
        try:
            address = fr.console_address(here(request))
        except MetadataRefused:
            address = ""  # plain http: AWS sends people back to https only
        if view["group"] and not view["group_name"]:   # turned on before its name was kept: the one People knows
            view["group_name"] = request.app.state.people.group_names().get(group_key(view["group"]), "")
        return JSONResponse({**view, "from_settings": False, "provider": "identity-center", "address": address,
                             "other_account": other_account(view["issuer"]), "sign_in_account": account_in(view["issuer"])})

    @router.post("/api/v1/identity-center/file")
    async def ic_file(request: Request) -> Response:
        if team(request) is None:
            return no_team()
        if set_in_file():
            return not_from_here()
        kind = (request.headers.get("content-type") or "").split(";")[0].strip().lower()
        try:
            if kind == "multipart/form-data":
                form = await request.form()
                upload = form.get("file")
                raw = await upload.read(256 * 1024 + 1) if upload is not None and not isinstance(upload, str) else b""
            else:
                raw = await request.body()
            found = fr.ic.save_draft(raw, here(request))
        except HTTPException:
            return JSONResponse({"error": "The file could not be read."}, status_code=400)
        except MetadataRefused as e:
            return JSONResponse({"error": str(e)}, status_code=422)
        return JSONResponse({"ok": True, "issuer": found["idp_entity_id"], "other_account": other_account(found["idp_entity_id"])})

    async def aws_names(request: Request) -> dict[str, str] | None:
        """What AWS calls its groups now, through the S3 tool; None without that tool, or when AWS doesn't say."""
        person = team(request)
        return await run_in_threadpool(fr.aws_groups, person) if person is not None and fr.aws_groups is not None else None

    @router.post("/api/v1/identity-center/group")
    @readable
    async def ic_group(request: Request) -> Response:
        if team(request) is None:
            return no_team()
        if set_in_file():
            return not_from_here()
        f = await _fields(request)
        which = f.get("for", ADMINS)
        if "id" not in f or "name" not in f or which not in KEPT:  # a body without them is a mistake, not "none"
            return JSONResponse({"error": NOT_A_GROUP_ID}, status_code=422)
        try:
            return JSONResponse({"ok": True, **fr.ic.keep_group(f["id"], f["name"], which, await aws_names(request) if f["id"].strip() else None)})
        except MetadataRefused as e:
            return JSONResponse({"error": str(e)}, status_code=422 if fr.ic.draft() else 409)

    @router.post("/api/v1/identity-center/test")
    def ic_test(request: Request, what: str = "") -> Response:
        """what=active: the sign-in that is on, tested again from Settings; else the new file."""
        if team(request) is None:
            return no_team()
        if set_in_file():
            return not_from_here()
        draft = fr.ic.active() if what == "active" else fr.ic.draft()
        if draft is None:
            return JSONResponse({"error": "Give the console IAM Identity Center's metadata file first."}, status_code=409)
        base, part = draft
        provider = IdentityCenterProvider(None, fr.test_pending, saml=IdentityCenterSetup.saml(base, part))
        browser = browser_value(request)
        again = what == "active"
        # The new file's test asks AWS for a fresh sign-in: with an older one still open there, AWS sends the groups from before. The one from
        # Settings does not, as it looks at the sign-in as people meet it.
        go = provider.start(SIGN_IN_PAGE if again else GROUP_PAGE, datetime.now(timezone.utc), browser, force=not again)
        resp: Response = JSONResponse({"ok": True, "go": go}) if _wants_json(request) else RedirectResponse(go, 303)
        keep_browser(resp, browser)
        return resp

    @router.get("/signin/identity-center/tested")
    def ic_tested(request: Request) -> Response:
        """An address of an earlier build: the app's page asks which group may sign in. Nothing is switched on by coming here."""
        return RedirectResponse("/signin/start?next=/app/" if team(request) is None else GROUP_PAGE, 303)

    @router.post("/api/v1/identity-center/activate")
    @readable
    async def ic_activate(request: Request) -> Response:
        if team(request) is None:
            return no_team()
        if set_in_file():
            return not_from_here()
        from ..people import group_name_ok  # here: that module reads this package
        f = await _fields(request)
        if set(f) - {"admins", "admins_name", "users", "users_name"}:  # a page of before the two groups: its one group is not the admins
            return JSONResponse({"error": "This page is from an older version. Load it again."}, status_code=422)
        # What the groups are called, where AWS sent only their IDs. The names decide nothing.
        admins_name, users_name = (f.get(k, "").strip() for k in ("admins_name", "users_name"))
        if any(n and not group_name_ok(n) for n in (admins_name, users_name)):
            return JSONResponse({"error": NOT_A_GROUP_NAME}, status_code=422)
        try:
            fr.turn_on_aws(f.get("admins", ""), admins_name, f.get("users", ""), users_name, await aws_names(request) if f.get("users") else None)
        except MetadataRefused as e:
            return JSONResponse({"error": str(e)}, status_code=409)
        # Names AWS gives later take their place.
        request.app.state.people.learn({f[k]: n for k, n in (("admins", admins_name), ("users", users_name)) if n and f.get(k)})
        fr.progress.mark("identity-center")
        return done(request, "/app/")

    # ------------------------------------------------------------ the choice of sign-in

    def choice_view(person: dict[str, Any]) -> dict[str, Any]:
        """chosen null: the page asks. aws_ready: the file, the test and the groups are done. on: people can sign in
        that way now. next: where "add your tools" leads. problem: the kept choice cannot be read, so no sign-in but the owner's is on.
        first_setup: the first setup's AWS sign-in part is still to do or skip. person: while it is on, the name of who did the test
        sign-in, for "Open Tidewater as ..."; "" when AWS sent none."""
        try:
            chosen, problem = fr.chosen(), ""
        except StateError:
            chosen, problem = None, "The console could not read which sign-in was chosen. Choose again."
        try:
            active = fr.ic.active()
            ready = active is not None
            if ready and fr.slot.provider is None and fr.ic.one_group():  # it was on before the two groups: to be tested anew
                ready, problem = False, problem or ONE_GROUP
        except StateError:
            active, ready = None, False
        on = fr.slot.provider is not None
        name = active[1].get("admin_name") if on and active else None
        if not isinstance(name, str) or (active and name == active[1].get("admin_id")):   # a long ID is no name
            name = ""
        return {"choice": chosen, "choices": list(CHOICES), "from_settings": set_in_file(), "aws_ready": ready,
                "on": on, "person": name, "password": True, "problem": problem, "next": fr.after_choice(),
                "first_setup": fr.first_setup(person)}

    @router.get("/api/v1/signin-choice")
    def signin_choice(request: Request) -> Response:
        person = team(request)
        return no_team() if person is None else JSONResponse(choice_view(person))

    @router.post("/api/v1/signin-choice")
    @readable
    async def signin_choose(request: Request) -> Response:
        person = team(request)
        if person is None:
            return no_team()
        if set_in_file():
            return not_from_here()
        f = await _fields(request)
        choice = f.get("choice", "")
        if choice not in CHOICES:
            return JSONResponse({"error": "Choose AWS or password only."}, status_code=422)
        if not fr.choose(choice, from_setup=f.get("from") == "setup"):
            return JSONResponse({"error": "AWS is now your normal sign-in."}, status_code=409)
        log.info("sign-in: the choice is %s", choice)
        return JSONResponse({"ok": True, **await run_in_threadpool(choice_view, person)})

    return router
