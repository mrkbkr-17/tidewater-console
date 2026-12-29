"""A signed note: <word>.<payload>.<signature>, made and checked in this one place.

The session cookie, the note to a tool about a person, the one for Tell me's look and the End user services app's note are all written like
this: the payload is base64url JSON, the signature base64url HMAC-SHA256 over "<word>.<payload>". They are not kept in step by hand any more,
as a check that is stricter in one copy than in another is a way in.

A note for one use must never pass for another. Two things see to that: the word in front, which is signed too, and whom the payload says it
is for. check() looks at both, and at the times: a caller has to say whom it takes notes for and what time it is, so none can forget to. The session cookie and the note to a tool have the same word ("v1", kept so that
nobody is signed out and no tool is refused by an update); they have different keys, and only the note to a tool says who it is for ("aud").

The toolkit's own signing (serve.sign_claims) takes a secret in letters only, and the session key is bytes, so the signature is worked out here;
tests/test_one_place.py holds that a tool gets the same note, letter for letter.

The app of End user services signs its note with its own few lines (end-user-services/, console.py): it is a package without the console's code.
"""

from __future__ import annotations

import hashlib
import hmac
import json
from typing import Any

from . import base64url, json_depth

LONGEST = 16_384  # characters; a note is a few hundred, the largest one a sign-in makes under 8 KB
SHORT = 120  # seconds a note to somebody lives at most
AHEAD = 5  # seconds such a note may come from later than this clock, when the caller says no other number


def _signature(key: bytes, signed: str) -> str:
    return base64url.encode(hmac.new(key, signed.encode(), hashlib.sha256).digest())


def sign(key: bytes, word: str, payload: dict[str, Any]) -> str:
    """The note that says this, for the use the word names."""
    signed = f"{word}.{base64url.encode(json.dumps(payload, sort_keys=True, separators=(',', ':')).encode())}"
    return f"{signed}.{_signature(key, signed)}"


def check(key: bytes, word: str, note: str | None, *, to: str | None, now: float, ahead: int = AHEAD, longest: int = LONGEST) -> dict[str, Any] | None:
    """What a note with this word says, when it was signed with this key, not changed since, is for `to` and is not over; else None, and never
    a failure. Who it is about is the caller's to look at.

    to: whom it has to be for ("aud"); such a note also says when it was made and lives two minutes at most. None: a session cookie, which
    is for nobody else and says so by naming nobody; how long it lives is chosen at the sign-in."""
    if not note or len(note) > longest or not note.isascii():
        return None  # with other letters the signatures could not be compared: that would be a failure, not a refusal
    parts = note.split(".")
    if len(parts) != 3 or parts[0] != word:
        return None
    if not hmac.compare_digest(_signature(key, f"{word}.{parts[1]}"), parts[2]):  # in the same time, however much of it is right
        return None
    try:
        said = json_depth.loads(base64url.decode(parts[1]))
    except ValueError:
        return None
    return said if isinstance(said, dict) and _is_for(said, to) and _in_time(said, now, None if to is None else ahead) else None


def _is_for(said: dict[str, Any], to: str | None) -> bool:
    return "aud" not in said if to is None else said.get("aud") == to


def _in_time(said: dict[str, Any], now: float, ahead: int | None) -> bool:
    """ahead: None for a cookie, of which only the end counts."""
    made, over = said.get("iat"), said.get("exp")
    if type(over) is not int or over <= now:  # type(), as True is an int too
        return False
    return ahead is None or (type(made) is int and made - ahead <= now and over - made <= SHORT)
