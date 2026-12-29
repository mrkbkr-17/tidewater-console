"""A tool's own words as the console shows them: names, labels, versions, help (contract v1, section 3).

Plain words only: a label of zero-width spaces draws a blank menu entry, a right-to-left override turns a name around
("Kettles" drawn as "selttek"), a line separator or a C1 control breaks a line, and a half letter (a lone surrogate) cannot
be sent to the browser at all.
"""

from __future__ import annotations

import re
import unicodedata
from http import HTTPStatus
from typing import Any

# Letters that turn the text around: right-to-left and left-to-right marks, embeddings, overrides and isolates.
TURNING = frozenset("\u061c\u200e\u200f\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069")
# Letters that draw nothing although Unicode files them as letters or signs (Hangul fillers, the blank braille cell).
BLANK = frozenset("\u115f\u1160\u3164\uffa0\u2800")
# Controls (C0, DEL, C1), half letters, line and paragraph separators.
NEVER = ("Cc", "Cs", "Zl", "Zp")
# Accents and marks on one letter. No written language needs more; thirty of them on one letter drew a smear over the lines
# above and below it.
MARKS_MAX = 6
# Stands for a letter that cannot be shown.
LOST = "\N{REPLACEMENT CHARACTER}"


def plain_text(v: Any, limit: int) -> str | None:
    """v with its ends trimmed when it is plain words of 1 to limit characters, else None. Plain: no controls, half
    letters, line breaks or text-turning marks, at most MARKS_MAX marks on one letter, and at least one letter, digit or
    sign one can see. Accents, other scripts (right-to-left ones too) and emoji, joined ones included, are plain words."""
    if not isinstance(v, str):
        return None
    v = v.strip()
    if not 0 < len(v) <= limit:
        return None
    seen, marks = False, 0
    for c in v:
        cat = unicodedata.category(c)
        marks = marks + 1 if cat in ("Mn", "Me") else 0
        if cat in NEVER or c in TURNING or marks > MARKS_MAX:
            return None
        seen = seen or (cat[0] in "LNPS" and c not in BLANK)
    return v if seen else None


def one_line(v: Any, limit: int, mark: str = "") -> str:
    """Somebody's words on one line, cut to at most limit characters; "" for anything that is not text. mark: what ends a line that was
    cut ("…"), counted in the limit, where the person should see that there was more. (own_sentence below also
    judges the words; tell_me._line also takes out signs that cannot be seen.)"""
    words = " ".join(v.split()) if isinstance(v, str) else ""
    return words if len(words) <= limit else words[:limit - len(mark)] + mark


SHOWN_MAX = 40  # characters of a tool's own value quoted in a reason


def shown(v: Any) -> str:
    """A tool's own value quoted in a reason, cut short (a manifest can put anything in a key or an id)."""
    text = repr(v) if isinstance(v, (str, int, float, bool, type(None))) else f"a {type(v).__name__}"
    return text if len(text) <= SHOWN_MAX else text[:SHOWN_MAX - 1] + "…"


# What a failure's "message" often is when it is no sentence: a stack trace, a library's or a proxy's own error, a whole web page
# or a JSON text. Such words are for whoever looks after the tool (Details), never for the person at the page.
_MACHINE = re.compile(r"Traceback|\bFile \"|\b\w+(?:Error|Exception|Failure)\b|\[Errno|\bat 0x|\bat [\w.$]+\(|An error occurred \(|"
                      r"upstream|before headers|<!doctype|<\?xml|</?(?:html|head|body|title|h1|hr|center|pre)\b|^\s*[{\[]", re.I)
_CODE_ONLY = frozenset(s.phrase.lower() for s in HTTPStatus)


def own_sentence(v: Any, limit: int) -> str | None:
    """A tool's own sentence on a failure, when it sent one a person can read: plain words on one
    line, two words at least, and no stack trace, library error, web page, JSON or bare HTTP phrase ("502 Bad Gateway").
    Else None, and the console says it in its own words. The page draws it as letters, never as markup."""
    if not isinstance(v, str):
        return None
    v = v.strip()
    if _MACHINE.search(v):
        return None
    t = plain_text(v if len(v) <= limit else v[:limit - 1].rstrip() + "…", limit)
    if t is None or len(t.split()) < 2 or re.sub(r"^(?:HTTP\s*)?\d{3}[\s:.-]*", "", t, flags=re.I).rstrip(".").lower() in _CODE_ONLY:
        return None
    return t


def file_words(name: str) -> str:
    """A file's name as it can be shown, whatever its bytes: what cannot be seen, breaks the line or turns the text around
    becomes the replacement sign, so no row is blank and none reads as another name."""
    name = name.encode("utf-8", "surrogateescape").decode("utf-8", "replace")
    out = "".join(LOST if unicodedata.category(c) in (*NEVER, "Cf") or c in BLANK else c for c in name)
    return out if out.strip() else LOST * max(len(out), 1)


def odd_letter(text: str, allowed: re.Pattern[str]) -> str:
    """The first character of text that allowed does not take, as words: '“–” (en dash)', 'a line break', or its name alone when
    it cannot be seen (a pasted dash or zero-width space looks right, so the words say which one it is). Empty when every character is allowed."""
    for c in text:
        if allowed.fullmatch(c):
            continue
        if c in "\r\n\v\f\x85" or unicodedata.category(c) in ("Zl", "Zp"):
            return "a line break"
        if c == "\t":
            return "a tab"
        name = unicodedata.name(c, "").lower()
        if unicodedata.category(c)[0] in "CZ" or c in BLANK:
            return "a character that cannot be seen" + (f" ({name})" if name else "")
        # An accent written apart is drawn on whatever stands before it, so only its name is given.
        if unicodedata.combining(c):
            return f"an accent written apart from its letter ({name})"
        return f"“{c}”" + (f" ({name})" if name and ord(c) > 126 else "")
    return ""
