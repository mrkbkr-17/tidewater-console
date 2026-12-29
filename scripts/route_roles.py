"""Who may ask for each address of the console's server: a table, made by asking.

    python scripts/route_roles.py > table.md

Every route is taken from the running app, never from a list kept by hand, and asked by four people on a made-up console with End user
services on: somebody who is not signed in, somebody of the group for users, an admin by AWS, and the admin account. What the server answers
decides the row, so a check that only a page makes shows here as an address that is open. Offline: made-up people, tools and identity
provider, all from tests/.

An address that anybody may ask for has to be in OPEN, with the reason. One that is not makes the script end with an error, so a new route
without a check is noticed (tests/test_route_roles.py runs it).
"""

from __future__ import annotations

import logging
import sys
import tempfile
from pathlib import Path
from typing import Any, Iterable

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]

import conftest  # noqa: E402, F401  (a test browser names the console in Origin, as a real page does)
from test_no_role import BODY, FILLED, OWN_BODY  # noqa: E402
from test_sessions import walk  # noqa: E402
from test_two_groups import ADMINS, USERS, Groups  # noqa: E402
from tidewater_console import end_user_app, session  # noqa: E402
from tidewater_console.firstrun import kdf  # noqa: E402

NOBODY, USER, ADMIN, OWNER = "nobody", "user", "admin", "admin account"
CALLERS = (NOBODY, USER, ADMIN, OWNER)
ASKS_FOR = {NOBODY: "none", USER: "a sign-in", ADMIN: "admin", OWNER: "admin account only", "": "refused to all here"}
LOOK, WAY_IN, ANSWER = "a file of the pages, nothing of anybody's", "the way to a sign-in", "proved by AWS's or Entra's own signature"
SETUP = "proved by the setup code or its pass, five tries"
OPEN = {
    ("GET", "/"): "leads to /app/", ("GET", "/app/{path:path}"): LOOK, ("GET", "/app/theme.css"): LOOK, ("GET", "/app/plain.css"): LOOK,
    ("GET", "/signin/fonts/{name}"): LOOK, ("GET", "/healthz"): "up or not, and the version", ("GET", "/v1/console.json"): "which contract the console speaks",
    ("GET", "/signin/start"): WAY_IN, ("GET", "/signin/external"): WAY_IN, ("GET", "/signin/local"): WAY_IN, ("GET", "/signin/local/digits"): WAY_IN,
    ("GET", "/signin/signed-out"): "a fixed page", ("POST", "/signin/sign-out"): "ends only the asker's own sign-ins",
    ("POST", "/signin/saml/acs"): ANSWER, ("POST", "/signin/oidc/callback"): ANSWER,
    ("POST", "/signin/local"): "the password, with the limit on tries", ("POST", "/signin/local/digits"): "after the password, with the limit on tries",
    ("GET", "/signin/setup"): SETUP, ("GET", "/start"): SETUP, ("GET", "/signin/setup/code"): SETUP, ("GET", "/signin/setup/owner"): SETUP,
    ("POST", "/signin/setup/code"): SETUP, ("POST", "/signin/setup/owner"): SETUP,
    ("GET", "/signin/setup/authenticator"): "leads who is not the admin account to the sign-in",
    ("GET", "/signin/identity-center/tested"): "an old address, leads on",
    ("GET", "/api/v1/setup"): "says only whether there is an admin account",
    ("GET", "/api/v1/setup/windows/{landing}"): "says only whether a page's wait for AWS is over",
    ("GET", "/user-self-service"): "an old address, leads on",
    **{(m, p): "goes on to the app of End user services, which isn't in this release" for m in end_user_app.METHODS if m != "HEAD" for p in (end_user_app.OWN_DOOR, end_user_app.OWN_DOOR + "/{rest:path}")},
}


class Console(Groups):
    """Two made-up tools, an admin account, the two AWS groups, End user services on."""

    def __init__(self, folder: Path) -> None:
        super().__init__(folder)
        self.both()
        self.end_user_services()

    def ask(self, caller: str, method: str, path: str, **kw: Any) -> Any:
        """Every request is a sign-in of its own, as some of the addresses end it."""
        c = self.browser()
        if caller != NOBODY:
            pid, groups = {USER: ("u-uma", (USERS,)), ADMIN: ("u-ana", (ADMINS,)), OWNER: ("owner", ())}[caller]
            c.cookies.set(session.COOKIE, self.app.state.sessions.issue(pid, pid, [], 600, groups, session.AwsIdentity(pid, groups, True)
                                                                         if groups else None))
        return c.request(method, path, **kw)


def let_in(answer: Any) -> bool:
    """Whether the server did more than refuse. A person sent to a sign-in is refused; one sent anywhere else is not."""
    to = answer.headers.get("location", "")
    return answer.status_code not in (401, 403) and not to.startswith(("/signin/local", "/signin/start"))


def routes(app: Any) -> list[tuple[str, str]]:
    return sorted({(m, r.path) for r in walk(app.routes) for m in r.methods - {"HEAD", "OPTIONS"}}, key=lambda x: (x[1], x[0]))


def address(route: str) -> str:
    for name, value in {**FILLED, "{bucket}": "made-up"}.items():
        route = route.replace(name, value)
    return route


def ask_all(console: Console, caller: str, asked: Iterable[tuple[str, str]], found: dict[tuple[str, str], dict[str, Any]]) -> None:
    for method, route in asked:
        body = None if method == "GET" else OWN_BODY.get(route, BODY)
        found.setdefault((method, route), {})[caller] = console.ask(caller, method, address(route), json=body)


def answers(folder: Path) -> dict[tuple[str, str], dict[str, Any]]:
    """{(method, route): {caller: answer}}. Each caller has a console of their own, so nobody finds what another changed."""
    found: dict[tuple[str, str], dict[str, Any]] = {}
    for n, caller in enumerate(CALLERS):
        (own := folder / f"console-{n}").mkdir()
        console = Console(own)
        ask_all(console, caller, routes(console.app), found)
    return found


def rows(found: dict[tuple[str, str], dict[str, Any]], reasons: dict[tuple[str, str], str]) -> list[tuple[str, str, str, str, str]]:
    """(method, address, the role it asks for, what each caller got, why it is open)."""
    out = []
    for (method, route), got in found.items():
        first = NOBODY if (method, route) in reasons else next((c for c in CALLERS if let_in(got[c])), "")
        out.append((method, f"`{route}`", ASKS_FOR[first], " ".join(str(got[c].status_code) for c in CALLERS), reasons.get((method, route), "")))
    return out


def unexplained(found: dict[tuple[str, str], dict[str, Any]], reasons: dict[tuple[str, str], str]) -> list[tuple[str, str]]:
    """Addresses that let in somebody who is not signed in, and that nobody gave a reason for."""
    return [k for k, got in found.items() if let_in(got[NOBODY]) and k not in reasons]


def table(head: tuple[str, ...], lines: Iterable[tuple[str, ...]]) -> str:
    return "\n".join("| " + " | ".join(x) + " |" for x in (head, ("---",) * len(head), *lines))


def main() -> int:
    kdf.N = 2 ** 10  # quick password hashes: made-up people only
    logging.disable(logging.CRITICAL)
    with tempfile.TemporaryDirectory() as folder:
        found = answers(Path(folder))
    head = ("Method", "Address", "Asks for", "Answers", "Why it is open")
    print(f"# Who may ask for each address\n\nMade by `scripts/route_roles.py`. The answers are for: {', '.join(CALLERS)}. "
          "Each was asked of the server directly, with no page in between, so every role here is checked on the server.\n")
    print(f"## The console's server ({len(found)})\n")
    print(table(head, rows(found, OPEN)))
    missing = unexplained(found, OPEN)
    for method, route in missing:
        print(f"open to anybody, with no reason given: {method} {route}", file=sys.stderr)
    return 1 if missing else 0


if __name__ == "__main__":
    raise SystemExit(main())
