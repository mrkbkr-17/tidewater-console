"""Where the console's own setup stands: the setup code (a) and the owner sign-in (b).

Both belong to the owner sign-in (`tidewater_console/firstrun/`). The tools' steps need only this much of them:

    phase()            "setup-code" until the owner's sign-in exists or an identity provider is in use, then "ready"
    is_owner(person)   whether a signed-in person (the console's session: id, name, roles) may run setup
"""

from __future__ import annotations

from typing import Any, Protocol

from fastapi.responses import JSONResponse

SETUP_PAGE = "/signin/setup"
NOT_SET_UP = "The console is not set up yet. Finish setup first."
ONLY_ADMIN = "Only an admin can set up tools."


def not_set_up(headers: dict[str, str] | None = None) -> JSONResponse:
    """The answer while the console has no owner: 409, with where setup is. headers: the gate in front of every route adds Location."""
    return JSONResponse({"error": NOT_SET_UP, "setup": SETUP_PAGE}, status_code=409, headers=headers)


class OwnerSetup(Protocol):
    """What the tools' steps ask of the owner sign-in: phase() and is_owner(person), as described on top."""

    def phase(self) -> str: ...

    def is_owner(self, person: dict[str, Any]) -> bool: ...


class AlreadySetUp:
    """With the owner sign-in off (a sample, or sign-in only through Identity Center or Entra): the console counts as
    set up, as every console did before, and the console team (TIDEWATER_CONSOLE_TEAM_ROLE) runs the tools' steps."""

    def __init__(self, team_role: str) -> None:
        self.team_role = team_role

    def phase(self) -> str:
        """Always "ready": there is no setup to wait for."""
        return "ready"

    def is_owner(self, person: dict[str, Any]) -> bool:
        """Whether the person has the console team's role."""
        return self.team_role in (person.get("roles") or [])


class FirstRunOwner:
    """The owner sign-in's own answer (firstrun/web.py FirstRun): set up once its owner exists, or while an identity
    provider is in use (the team can then sign in before there is an owner, as the owner sign-in allows). The owner
    (person id "owner", shown by /api/v1/me as identity "owner") runs the tools' steps, and so does an admin: someone the
    identity provider in use signed in and who holds the console's team role (people.py, console_roles). With no provider in
    use, only the owner."""

    def __init__(self, first_run: Any) -> None:
        self.first_run = first_run

    def phase(self) -> str:
        """"ready" once the owner exists or an identity provider is in use, else "setup-code"."""
        try:
            if self.first_run.slot.provider is not None or self.first_run.owner.exists():
                return "ready"
            return "setup-code"
        except Exception:  # a state file that cannot be read: not set up, never open
            return "setup-code"

    def is_owner(self, person: dict[str, Any]) -> bool:
        """Whether this is the owner, or an admin whom the identity provider in use signed in."""
        from ..firstrun.owner import OWNER_ID
        if person.get("id") == OWNER_ID:
            return True
        return self.first_run.slot.provider is not None and self.first_run.settings.team_role in (person.get("roles") or [])
