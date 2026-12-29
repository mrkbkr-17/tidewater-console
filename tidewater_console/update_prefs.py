"""The choices on Settings > Updates, in their file (updates.json): read, saved, and kept when the file is damaged.

Every good version is copied beside it
(updates.json.last-good); from a damaged file each choice that is lost comes from that copy, so a check that somebody
switched off is not on again because a file was cut short."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from . import json_depth
from .firstrun import state

CHOICES = {"check": ("daily", "off"), "channel": ("stable", "edge")}


def _read(path: Path) -> tuple[dict[str, str], list[str]]:
    """The good choices in a file and what is wrong with it. FileNotFoundError when there is none. (json_depth.read_small says neither.)"""
    try:
        text = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        raise
    except OSError as e:
        return {}, [f"it could not be read ({e.strerror or e.__class__.__name__})"]
    except ValueError:
        return {}, ["it is not plain text"]
    if not text.strip():
        return {}, ["it is empty"]
    try:
        doc = json_depth.loads(text)
    except ValueError:
        return {}, ["it is broken or half written"]
    if not isinstance(doc, dict):
        return {}, ["it does not hold check and channel"]
    good: dict[str, str] = {}
    wrong = []
    for key, value in doc.items():
        if key not in CHOICES:
            wrong.append(f"{''.join(c if c.isprintable() else '?' for c in key[:40])} is not a setting")
        elif value not in CHOICES[key]:
            wrong.append(f"{key} must be {' or '.join(CHOICES[key])}")
        else:
            good[key] = value
    return good, wrong


def _copy(path: Path) -> Path:
    return path.with_name(path.name + ".last-good")


def read(path: Path) -> tuple[dict[str, str], str]:
    """The saved choices (only those somebody made) and one plain line when the file is damaged."""
    try:
        good, wrong = _read(path)
    except FileNotFoundError:
        return {}, ""   # none saved yet
    if not wrong:
        return good, ""
    try:
        kept = _read(_copy(path))[0]
    except FileNotFoundError:
        kept = {}
    more = f" (and {len(wrong) - 1} more)" if len(wrong) > 1 else ""
    used = "The last good choices are used" if kept else "The usual choices are used for what is lost"
    return {**kept, **good}, f"Settings file {path}: {wrong[0]}{more}. {used}; picking one below writes a good file."


def write(path: Path, choices: dict[str, Any]) -> None:
    """Save the choices, each file written aside and renamed (0644: no secret is in them)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    _put(path, choices)
    keep(path)


def keep(path: Path) -> None:
    """Copy a good file beside itself. No copy is no reason to fail: the choices themselves are saved."""
    try:
        good, wrong = _read(path)
        if not wrong and not (_copy(path).exists() and _read(_copy(path)) == (good, [])):
            _put(_copy(path), good)
    except OSError:
        pass  # silence is right here (the docstring): the choices are saved, and a damaged file later says so itself


def _put(path: Path, choices: dict[str, Any]) -> None:
    state.write_bytes(path, (json.dumps(choices, indent=1) + "\n").encode(), mode=state.SHARED)
