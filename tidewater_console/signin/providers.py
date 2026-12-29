"""Sign-in providers, chosen by TIDEWATER_CONSOLE_PROVIDER. Each answers one question: who is this, and which
directory groups are they in. A new provider (Google, say) is a new class here, a name in settings.PROVIDERS and a
line in make_provider; the routes, roles and sessions stay as they are.

    identity-center   IAM Identity Center (or any SAML 2.0 identity provider)
    entra             Microsoft Entra ID over OpenID Connect (authorization code with PKCE, one tenant)
"""

from __future__ import annotations

import hmac
import secrets
import threading
import urllib.parse
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Callable, Mapping, Protocol

from .. import logs
from ..settings import Settings, read_secret_file
from .oidc import Fetch, Keys, OidcRefused, check_id_token, http_fetch, new_pkce
from ..session import AwsIdentity
from .groups import Group
from .saml import (ALREADY_USED, MAX_GROUPS, NOT_STARTED, SamlIdentity, SamlRefused, SamlSettings, authn_request_url, check_response,
                   new_request_id)


class SignInRefused(Exception):
    """A sign-in that does not count. reason: a short code; the message is safe to show."""

    def __init__(self, reason: str, message: str) -> None:
        super().__init__(message)
        self.reason = reason


@dataclass(frozen=True)
class Person:
    """Who signed in, as the identity provider says."""

    id: str
    name: str
    groups: tuple[str, ...]
    until: datetime | None = None   # the identity provider's own session end, when it says
    aws: AwsIdentity | None = None  # who they are in IAM Identity Center; None from any other provider


class Provider(Protocol):
    """start: where to send the browser. finish: the identity provider's answer (posted to `callback`) to the person
    and where to go next, or SignInRefused. sign_out_url: where to go after the console's own sign-out."""
    name: str
    callback: str
    own_browser: bool   # an answer counts only in the browser that asked: start and finish are told which one (signin/web.py)
    takes_unasked: bool # an answer that no browser asked for counts too (the tile on AWS's sign-in page)

    def start(self, next_url: str, now: datetime, browser: str = "") -> str:
        """Where to send the browser to sign in; it comes back to next_url."""

    def finish(self, form: Mapping[str, str], now: datetime, browser: str = "") -> tuple[Person, str]:
        """The person in the posted answer and where they go next, or SignInRefused."""

    def sign_out_url(self) -> str:
        """Where the browser goes after the console's own sign-out."""


def read_cert(value: str) -> str:
    """The identity provider's certificate: PEM text, or a path to a PEM file."""
    if not value:
        return ""
    if "BEGIN CERTIFICATE" in value:
        return value.replace("\\n", "\n")
    p = Path(value).expanduser()
    return p.read_text() if p.is_file() else ""


# An answer is remembered as used for this much longer than it is good for: the clocks may differ by a little (SamlSettings.clock_skew_seconds).
USED_LONGER = timedelta(minutes=5)

OTHER_BROWSER = "This sign-in wasn’t started in this browser, so it doesn’t count here. Sign in again."


class Begun:
    """Sign-ins started here and not answered yet, for ten minutes, in memory (one console process).
    A restart forgets them: a sign-in in flight then starts again.
    At most MOST are kept, the newest: anyone on the network may start one."""
    MOST = 5000

    def __init__(self) -> None:
        self.lock = threading.Lock()
        # Next address, when, the browser's own value, and what else the provider needs again when the answer comes.
        self.requests: dict[str, tuple[str, datetime, str, tuple[str, ...]]] = {}

    def keep(self, rid: str, next_url: str, now: datetime, browser: str, more: tuple[str, ...] = ()) -> None:
        """Remembers a sign-in that starts now, and forgets the ones past their time or past MOST."""
        with self.lock:
            while self.requests:  # in the order they were started
                first = next(iter(self.requests))
                if self.requests[first][1] > now - timedelta(minutes=10) and len(self.requests) < self.MOST:
                    break
                del self.requests[first]
            self.requests[rid] = (next_url, now, browser, more)

    def outstanding(self, rid: str, now: datetime) -> bool:
        """Whether it was started here, is not answered yet and is still in its ten minutes."""
        with self.lock:
            v = self.requests.get(rid)
            return v is not None and v[1] > now - timedelta(minutes=10)

    def started(self, rid: str) -> bool:
        """Whether it was started here and not answered, also when its ten minutes are over (until the next one starts)."""
        with self.lock:
            return rid in self.requests

    def asked_by(self, rid: str, browser: str) -> bool:
        """Whether this browser started it. False when either side names none."""
        with self.lock:
            v = self.requests.get(rid)
        return v is not None and bool(v[2]) and hmac.compare_digest(v[2].encode(), browser.encode())


class Pending(Begun):
    """Sign-ins at IAM Identity Center started here, and assertions already used (one that a restart forgets is past its time anyway)."""

    def __init__(self) -> None:
        super().__init__()
        self.seen: dict[str, datetime] = {}

    def add(self, rid: str, next_url: str, now: datetime, browser: str = "") -> None:
        """Remembers a sign-in request that goes out now."""
        self.keep(rid, next_url, now, browser)

    def use(self, rid: str) -> str | None:
        """The next address of a request, which is answered with this. None when it is not known or was used."""
        with self.lock:
            v = self.requests.pop(rid, None)
            return v[0] if v else None

    def seen_before(self, assertion_id: str) -> bool:
        """Whether this assertion signed somebody in already."""
        with self.lock:
            return assertion_id in self.seen

    def remember(self, assertion_id: str, until: datetime, now: datetime) -> bool:
        """Marks an assertion as used until it is out of date. False when it was used already, so only one of two at once gets in."""
        with self.lock:
            self.seen = {k: v for k, v in self.seen.items() if v > now}
            if assertion_id in self.seen:
                return False
            self.seen[assertion_id] = until
            return True


def check_test_answer(answer: str, s: SamlSettings, rid: str, now: datetime, pending: Pending) -> SamlIdentity:
    """The person in AWS's answer to a test sign-in, which signs nobody in. For every test there is: of a new file, "Test it again", End user
    services and a new group for admins. Raises SamlRefused; what the page then says is the caller's own.

    rid: the test this browser started, which the caller has checked and used up (Pending). The answer has to be to that one, or name none where the
    settings take that (AWS's own tile). It counts once: it is remembered as used for as long as a real sign-in's is,
    so it is no good for a second test either.
    pending: where used answers are kept. Where the settings take an answer that names no request, that has to be the real sign-in's own."""
    who = check_response(answer, s, now, outstanding=lambda asked: asked == rid, seen_before=pending.seen_before)
    if not pending.remember(who.assertion_id, who.not_on_or_after + USED_LONGER, now):  # of two at once, one gets here first
        raise SamlRefused("replayed", ALREADY_USED)
    return who


class IdentityCenterProvider:
    """IAM Identity Center (or any SAML 2.0 identity provider) as a customer managed application."""
    name = "identity-center"
    callback = "/signin/saml/acs"
    own_browser = True

    def __init__(self, settings: Settings | None, pending: Pending | None = None, *, saml: SamlSettings | None = None,
                 logout: str = "") -> None:
        """From the settings, or (Identity Center set up from the console, firstrun/identity_center.py) from saml."""
        self.pending = pending or Pending()
        # From the settings file the AWS access portal's tile signs people in at once: no browser asked for that answer. Set up from the
        # page, the console asks for itself after a click on the tile (signin/web.py).
        self.takes_unasked = saml is None
        if saml is not None:
            self.saml, self.logout = saml, logout
            return
        assert settings is not None
        s = settings.saml
        self.logout = s.logout_url
        self.saml = SamlSettings(sp_entity_id=s.sp_entity_id, acs_url=s.acs_url, idp_entity_id=s.idp_entity_id,
                                 idp_sso_url=s.idp_sso_url, idp_cert=read_cert(s.idp_cert))

    def start(self, next_url: str, now: datetime, browser: str = "", *, force: bool = False) -> str:
        """force: ask for a fresh sign-in, also from somebody who has one open there. It is only asked: the answer is checked the same
        either way, as AWS does not say whether it does so."""
        rid = new_request_id()
        self.pending.add(rid, next_url, now, browser)
        # RelayState is only the request ID: where to go next stays on the server (no open redirect).
        return authn_request_url(self.saml, rid, rid, now, force)

    def finish(self, form: Mapping[str, str], now: datetime, browser: str = "") -> tuple[Person, str]:
        """The person in a signed SAML answer and where they go next. Each answer counts once, in the browser that asked."""
        try:
            who = check_response(form.get("SAMLResponse", ""), self.saml, now,
                                 outstanding=lambda rid: self.pending.outstanding(rid, now),
                                 seen_before=self.pending.seen_before)
        except SamlRefused as e:
            raise SignInRefused(e.reason, str(e)) from None
        unasked = not who.in_response_to and self.takes_unasked
        if not unasked and not self.pending.asked_by(who.in_response_to or "", browser):
            raise SignInRefused("other_browser", OTHER_BROWSER)
        if not self.pending.remember(who.assertion_id, who.not_on_or_after + USED_LONGER, now):
            raise SignInRefused("replayed", ALREADY_USED)
        next_url = "/app/"
        if who.in_response_to:
            got = self.pending.use(who.in_response_to)
            if got is None:
                raise SignInRefused("unknown_request", NOT_STARTED)
            next_url = got
        return Person(id=who.directory_id, name=who.name or who.username or who.email or who.directory_id, groups=tuple(who.groups),
                      until=who.session_not_on_or_after,
                      aws=AwsIdentity(who.username, tuple(who.groups), who.groups_sent and len(who.groups) < MAX_GROUPS)), next_url

    def sign_out_url(self) -> str:
        """The provider's own sign-out address when one is set, else the console's page."""
        return self.logout or "/signin/signed-out"


class EntraPending(Begun):
    """Entra sign-ins started here, by state, each used once."""

    def add(self, state: str, next_url: str, nonce: str, verifier: str, now: datetime, browser: str = "") -> None:
        """Remembers a sign-in that goes out now, with what its answer is checked against."""
        self.keep(state, next_url, now, browser, (nonce, verifier))

    def use(self, state: str, now: datetime) -> tuple[str, str, str] | None:
        """The next address, the nonce and the PKCE verifier."""
        with self.lock:
            v = self.requests.pop(state, None)
        if v is None or v[1] <= now - timedelta(minutes=10):
            return None
        return v[0], v[3][0], v[3][1]


class EntraProvider:
    """Microsoft Entra ID over OpenID Connect: authorization code with PKCE, the answer posted back (form_post), the
    code swapped for an ID token with the client secret, the ID token checked (oidc.check_id_token). The person is
    the token's oid; their groups are its groups claim (group object IDs) or, by setting, its roles claim."""
    name = "entra"
    callback = "/signin/oidc/callback"
    own_browser = True
    takes_unasked = False

    def __init__(self, settings: Settings, fetch: Fetch | None = None, pending: EntraPending | None = None,
                 secret: str | None = None) -> None:
        e = settings.entra
        self.e = e
        self.fetch = fetch or http_fetch
        self.pending = pending or EntraPending()
        self.secret = secret if secret is not None else read_secret_file(e.client_secret_file,
                                                                          "TIDEWATER_CONSOLE_ENTRA_CLIENT_SECRET_FILE")
        logs.hold(self.secret)
        self.keys = Keys(f"{e.base}/discovery/v2.0/keys", self.fetch)
        back = f"{settings.url.rstrip('/')}/signin/signed-out" if settings.url else ""
        self.logout = f"{e.base}/oauth2/v2.0/logout" + (
            "?" + urllib.parse.urlencode({"post_logout_redirect_uri": back}) if back else "")

    def start(self, next_url: str, now: datetime, browser: str = "") -> str:
        """The address at Entra that this browser is sent to."""
        state, nonce = secrets.token_urlsafe(24), secrets.token_urlsafe(24)
        verifier, challenge = new_pkce()
        # state is only a key: where to go next, the nonce and the PKCE verifier stay on the server.
        self.pending.add(state, next_url, nonce, verifier, now, browser)
        q = {"client_id": self.e.client_id, "response_type": "code", "redirect_uri": self.e.redirect_url,
             "response_mode": "form_post", "scope": "openid profile", "state": state, "nonce": nonce,
             "code_challenge": challenge, "code_challenge_method": "S256"}
        return f"{self.e.base}/oauth2/v2.0/authorize?" + urllib.parse.urlencode(q)

    def finish(self, form: Mapping[str, str], now: datetime, browser: str = "") -> tuple[Person, str]:
        """Swaps the code Entra sent back for an ID token and checks it. It asks Entra over the network, so it can take seconds."""
        state = form.get("state", "")
        # Before it is used: the browser that asked can still finish it.
        if self.pending.started(state) and not self.pending.asked_by(state, browser):
            raise SignInRefused("other_browser", OTHER_BROWSER)
        got = self.pending.use(state, now)
        if form.get("error"):
            # Only Entra's short error code is shown: its description can carry trace and correlation IDs.
            code = "".join(ch for ch in logs.scrub(form["error"]) if ch.isalnum() or ch == "_")[:60]
            raise SignInRefused("idp_error", f"Microsoft Entra ID did not sign you in ({code}).")
        if got is None:
            raise SignInRefused("unknown_request", "This sign-in answer does not answer a sign-in started here, or "
                                "was already used. Sign in again.")
        next_url, nonce, verifier = got
        code = form.get("code", "")
        if not code:
            raise SignInRefused("no_code", "Microsoft Entra ID's answer has no code. Sign in again.")
        try:
            tok = self.fetch(f"{self.e.base}/oauth2/v2.0/token", {
                "grant_type": "authorization_code", "client_id": self.e.client_id, "client_secret": self.secret,
                "code": code, "redirect_uri": self.e.redirect_url, "code_verifier": verifier,
                "scope": "openid profile"})
            if not isinstance(tok.get("id_token"), str):
                # Its short error code; a code or verifier it says back is not shown (nor the client secret: held).
                said = str(tok.get("error", "no ID token")).replace(code, logs.HIDDEN).replace(verifier, logs.HIDDEN)
                err = "".join(ch for ch in logs.scrub(said) if ch.isalnum() or ch in "_ ")[:60]
                raise OidcRefused("token_refused", f"Microsoft Entra ID did not give an ID token ({err}).")
            claims = check_id_token(tok["id_token"], self.keys, issuer=self.e.issuer, audience=self.e.client_id,
                                    nonce=nonce, tenant=self.e.tenant_id, now=now)
        except OidcRefused as e:
            raise SignInRefused(e.reason, str(e)) from None
        return Person(id=claims["oid"], name=str(claims.get("name") or claims.get("preferred_username") or claims["oid"]),
                      groups=self.groups(claims)), next_url

    def groups(self, claims: Mapping[str, object]) -> tuple[str, ...]:
        """The person's groups, or app roles by setting. Refused when there are too many for Entra to name them."""
        which = self.e.groups_claim
        value = claims.get(which)
        if value is None and which == "groups" and "groups" in (claims.get("_claim_names") or {}):
            # Group overage: past about 200 groups Entra sends a pointer to Microsoft Graph instead of the list.
            raise SignInRefused("too_many_groups", "You are in too many groups for Microsoft Entra ID to list them. "
                                "Ask the person who runs this console to send only groups assigned to the application.")
        if value is None:
            return ()
        if not isinstance(value, list) or not all(isinstance(g, str) for g in value):
            raise SignInRefused("bad_groups", f"The ID token's {which} claim is not a list of names.")
        return tuple(value)

    def sign_out_url(self) -> str:
        """Entra's own sign-out address, which leads back here when the console knows its address."""
        return self.logout


def _which(provider: Provider | None) -> tuple[str, str] | None:
    """Which identity provider this is: its kind, and for Identity Center its own name (a new certificate is no other one)."""
    if provider is None:
        return None
    return getattr(provider, "name", ""), provider.saml.idp_entity_id if isinstance(provider, IdentityCenterProvider) else ""


@dataclass(frozen=True)
class SignInRule:
    """The groups Sign in with AWS was switched on with from the console, kept with it (firstrun/identity_center.py, groups.py).
    people.py alone says what they open."""
    groups: tuple[Group, ...]   # the admins, and the users if there is such a group
    admin_name: str = ""        # who did the test sign-in: whom to ask, only to be shown. It gives them nothing

    def group(self, which: str) -> Group | None:
        """The group with this id (admins or users), or None."""
        return next((g for g in self.groups if g.id == which), None)


class ProviderSlot:
    """The identity provider in use, which Identity Center set up from the console can switch on without a restart, and the
    rule for its people (None: the provider is the settings file's, and so is its admin group)."""

    def __init__(self, provider: Provider | None) -> None:
        self.provider = provider
        self.rule: SignInRule | None = None
        self.on_change: list[Callable[[], None]] = []  # called when another identity provider takes the place of this one

    def set(self, provider: Provider | None, rule: SignInRule | None) -> None:
        """Puts another provider and its rule in place; None switches it off. on_change is told only when it is really another one."""
        before = _which(self.provider)
        self.provider = None  # in between, nobody comes in by one provider under the other's rule
        self.rule = rule
        self.provider = provider
        if _which(provider) != before:
            for tell in self.on_change:
                tell()


def make_provider(settings: Settings) -> Provider:
    """The provider the settings name."""
    if settings.provider == "identity-center":
        return IdentityCenterProvider(settings)
    if settings.provider == "entra":
        return EntraProvider(settings)
    raise SignInRefused("not_offered", f"Sign-in provider {settings.provider} is not offered.")
