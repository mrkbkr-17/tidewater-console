"""The two AWS groups of Sign in with AWS, as they are kept: the shape, its writer and its one strict reader.

In identity-center.json, inside `active`, written in one go with the sign-in (firstrun/identity_center.py, activate):

    "access": {"v": 1, "groups": [
      {"id": "admins", "aws_group": "<Group ID>", "name": "Tidewater admins",
       "opens": [{"what": "console", "tools": "all", "may": "all", "things": "all"}]},
      {"id": "users", "aws_group": "<Group ID>", "name": "Tidewater users", "opens": [{"what": "self-service"}]}]}

id never changes. aws_group is what AWS sends at sign-in, and the only thing compared (group_key). name is only shown; "" when nobody
said it. The users row may be missing, the admins row may not. Whatever this console would not write itself (another v, a row, a
field or a value it does not know, one AWS group twice) makes the whole sign-in count as damaged, so only the admin account gets in:
an older console must never give more than a newer file meant. A third group later is a row in OPENS and, for new values, people.py.

What a group opens is asked of people.py alone (opens, may), never of these rows.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from ..settings import group_key

V = 1
ADMINS, USERS = "admins", "users"
CONSOLE, SELF_SERVICE = "console", "self-service"
OPENS: dict[str, list[dict[str, str]]] = {
    ADMINS: [{"what": CONSOLE, "tools": "all", "may": "all", "things": "all"}],
    USERS: [{"what": SELF_SERVICE}],
}
MAX_NAME = 256


class BadGroups(ValueError):
    """The kept groups are not ones this console writes."""


@dataclass(frozen=True)
class Group:
    """One of the two AWS groups, as read from the kept file."""

    id: str                  # admins or users
    aws_group: str           # as AWS sends it at sign-in
    name: str                # only to be shown; "" when it is not known
    opens: tuple[str, ...]   # console, self-service


def _text(v: Any) -> bool:
    return isinstance(v, str) and len(v) <= MAX_NAME and v == v.strip() and (v == "" or v.isprintable())


def read(doc: Any) -> tuple[Group, ...]:
    """The groups in `access`, or BadGroups: never only the good rows."""
    if not isinstance(doc, dict) or set(doc) != {"v", "groups"} or type(doc["v"]) is not int or doc["v"] != V \
            or not isinstance(doc["groups"], list):
        raise BadGroups("not the shape this console writes")
    out: list[Group] = []
    for row in doc["groups"]:
        if not isinstance(row, dict) or set(row) != {"id", "aws_group", "name", "opens"} or not isinstance(row["id"], str):
            raise BadGroups("a group with an odd part")
        if row["id"] not in OPENS or row["opens"] != OPENS[row["id"]]:
            raise BadGroups("a group that opens something this console does not know")
        if not _text(row["aws_group"]) or not row["aws_group"] or not _text(row["name"]):
            raise BadGroups("a group without its ID or with an odd name")
        out.append(Group(row["id"], row["aws_group"], row["name"], tuple(o["what"] for o in row["opens"])))
    if ADMINS not in {g.id for g in out}:
        raise BadGroups("no group for admins")
    if len({g.id for g in out}) != len(out) or len({group_key(g.aws_group) for g in out}) != len(out):
        raise BadGroups("the same group twice")
    return tuple(out)


def written(admins: str, admins_name: str = "", users: str = "", users_name: str = "") -> dict[str, Any]:
    """`access` for these AWS groups; users "" for admins only. Checked by the reader, so nothing is written that it would refuse."""
    rows = [(ADMINS, admins, admins_name)] + ([(USERS, users, users_name)] if users else [])
    doc = {"v": V, "groups": [{"id": i, "aws_group": g, "name": n, "opens": [dict(o) for o in OPENS[i]]} for i, g, n in rows]}
    read(doc)
    return doc
