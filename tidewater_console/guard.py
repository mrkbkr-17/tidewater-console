"""Who may ask: "Sign in first." and "are you an admin", asked in one place for every address of the console.

    person = guard.allowed(request, who, guard.has(team_role), "Only an admin can do this.")
    if isinstance(person, JSONResponse):
        return person

Not asked here, as they answer in another way: AWS's links back (tool_steps: budget, new_account, api), which lead to a sign-in instead of
refusing, and the pages of the first sign-in (firstrun/web.py), which want the admin account or say one sentence to everybody else.

Always in this order: is the console set up (owner, only for the addresses of the setup), is somebody signed in, may this person. So nobody
who is not signed in learns what a role would open. The words of the last one are each page's own. tests/test_guard_answers.py holds what every
address answers.
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import Request
from fastapi.responses import JSONResponse

from . import errors
from .tool_steps.owner import OwnerSetup, not_set_up

Who = Callable[[Request], "dict[str, Any] | None"]   # the person signed in, as app.py's who() gives them
May = Callable[[dict[str, Any]], bool]


def has(role: str) -> May:
    """Whether a person holds this role, for allowed."""
    return lambda person: role in person["roles"]


def signed_in(request: Request, who: Who, owner: OwnerSetup | None = None) -> dict[str, Any] | JSONResponse:
    """The person who asks, or the refusal. owner: given where the address waits for the console's own setup (409 before it)."""
    if owner is not None and owner.phase() != "ready":
        return not_set_up()
    person = who(request)
    return person if person is not None else errors.error(401, errors.words(401))


def allowed(request: Request, who: Who, may: May, words: str, owner: OwnerSetup | None = None) -> dict[str, Any] | JSONResponse:
    """The person who asks when they may, or the refusal, which says words to somebody who is signed in but may not."""
    person = signed_in(request, who, owner)
    return person if isinstance(person, JSONResponse) or may(person) else errors.error(403, words)


def refusal(request: Request, who: Who, may: May, words: str) -> JSONResponse | None:
    """The refusal of allowed, or None when the person may: for an answer that does not depend on who it is."""
    got = allowed(request, who, may, words)
    return got if isinstance(got, JSONResponse) else None
