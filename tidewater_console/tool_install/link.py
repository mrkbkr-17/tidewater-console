"""One question to the install helper: a line of JSON over a file socket, one line back at once.

    {"v":1,"action":"install"|"remove"|"check","tools":["s3"]}    at most 400 bytes; check has an empty list
    {"v":1,"ok":true}  or  {"v":1,"ok":false,"why":"busy"|"off"|"refused"|"too_often"|"bad_request"}

The answer is data: anything but exactly one of these two lines, within 3 seconds in all, counts as no helper.
"""

from __future__ import annotations

import json
import socket
import time
from typing import Any

from .. import json_depth

VERSION = 1
ACTIONS = ("install", "remove", "check")
WHY = ("busy", "off", "refused", "too_often", "bad_request")
MAX_LINE = 400      # bytes, each way
PATIENCE = 3.0      # seconds for the whole exchange


class NoHelper(Exception):
    """The helper is missing, off, silent or answers nonsense: which, in a few fixed words for the log."""


def is_one(v: Any) -> bool:
    """The number 1 itself: in Python true and 1.0 equal it too."""
    return type(v) is int and v == VERSION


def request(action: str, tools: list[str]) -> bytes:
    """The line for the helper. ValueError when it would not take it: an unknown action, or too many names."""
    line = json.dumps({"v": VERSION, "action": action, "tools": tools}, separators=(",", ":")).encode() + b"\n"
    if action not in ACTIONS or len(line) > MAX_LINE:
        raise ValueError("not a request the helper takes")
    return line


def read_answer(line: bytes) -> str:
    """"" for yes, else why not. NoHelper for anything that is not the contract's answer."""
    try:
        doc = json_depth.loads(line.decode("utf-8"))
    except ValueError:
        doc = None
    if isinstance(doc, dict) and is_one(doc.get("v")):
        if doc.get("ok") is True and set(doc) == {"v", "ok"}:
            return ""
        why = doc.get("why")
        if doc.get("ok") is False and set(doc) == {"v", "ok", "why"} and isinstance(why, str) and why in WHY:
            return why
    raise NoHelper("its answer could not be read")


def ask(path: str, action: str, tools: list[str], patience: float = PATIENCE) -> str:
    """The helper's answer to one question: "" for yes, else one of WHY."""
    line, until = request(action, tools), time.monotonic() + patience
    got = b""

    def left() -> float:
        rest = until - time.monotonic()
        if rest <= 0:
            raise TimeoutError
        return rest

    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as s:
            s.settimeout(left())
            s.connect(path)
            s.sendall(line)
            while b"\n" not in got:
                s.settimeout(left())   # for the whole answer, not for each piece of it
                piece = s.recv(MAX_LINE + 1)
                got += piece
                if not piece or len(got) > MAX_LINE:
                    break
    except TimeoutError:
        raise NoHelper("it did not answer in time") from None
    except FileNotFoundError:
        raise NoHelper("there is none on this computer") from None
    except (OSError, ValueError) as e:   # ValueError: a path no socket can have
        raise NoHelper(f"it could not be asked ({e.__class__.__name__})") from None
    head, end, rest = got.partition(b"\n")
    if not end or rest or len(got) > MAX_LINE:
        raise NoHelper("its answer could not be read")
    return read_answer(head)
