"""A damaged settings file does not stop the console.

The file (TIDEWATER_CONSOLE_SETTINGS_FILE) is read once, at the start. When it is empty, half written, holds a value of
the wrong type or a key that is not a setting, or says something the console cannot start with, the console starts on,
in this order:

1. the last good settings: the copy it made at its last good start (settings.last-good.json beside the session key,
   owner-only), as a whole, so old and new settings are never mixed;
2. with no such copy: what is right in the file, without what is wrong;
3. when that cannot run either, or no longer says live or sample: a sample console with nothing real in it. A sample's
   sign-in is made up, so it must never open the real tools because a file lost its mode.

One plain line names the file and the key: in the log, and on every page for the console team. A variable that is wrong
stops the start as before: no file can put that right. The damaged file itself is never changed.
"""

from __future__ import annotations

import json
import logging
import re
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Mapping, MutableMapping

from . import apt
from .firstrun import state
from .json_depth import read_small
from .plugins.text import one_line
from .settings import IN_FILE, Fault, SettingsError, apply, load, parse_file

log = logging.getLogger("tidewater_console")
COPY = "settings.last-good.json"
MAX_COPY = 1_000_000   # bytes; the settings it copies are 64 KB at most (settings.MAX_FILE)
_NAMED = re.compile(r"TIDEWATER_CONSOLE_([A-Z_]+)")


@dataclass(frozen=True)
class Started:
    """How the last start went: the plain line (nothing when the file is good) and what to keep once the console is up."""

    problem: str = ""
    path: str = ""
    good: Mapping[str, str] | None = None
    copy: Path | None = None


started = Started()


def start(env: MutableMapping[str, str]) -> Started:
    """Add the settings file to env, once, before anything reads a setting."""
    global started
    started = _start(env)
    return started


def _start(env: MutableMapping[str, str]) -> Started:
    name = (env.get("TIDEWATER_CONSOLE_SETTINGS_FILE") or "").strip()
    if not name:
        apply({}, env)
        return Started()
    path = Path(name).expanduser()
    copy = Path((env.get("TIDEWATER_CONSOLE_SESSION_KEY_FILE") or "").strip()
                or "~/.config/tidewater-console/session.key").expanduser().with_name(COPY)
    try:
        found, faults = parse_file(path)
    except FileNotFoundError:   # no file is no settings, as ever
        apply({}, env)
        return Started()
    error: SettingsError | None = None
    if not faults:
        error = _try(found, env)
        if error is None:
            return Started("", str(path), found, copy)
        faults = [_fault(error)]
    line = f"Settings file {path}: {faults[0].words.rstrip('.')}{f' (and {len(faults) - 1} more)' if len(faults) > 1 else ''}. "
    until = "until the file is put right and the console restarted."

    last = _last_good(copy, path)
    if last is not None and _try(last, env) is None:
        return Started(f"{line}The console runs on its last good settings {until}")
    rest = _what_works(found, env)
    if rest is not None:
        return Started(f"{line}The console runs without {'it' if len(faults) == 1 and faults[0].key else 'what is wrong'} {until}")
    if not (env.get("TIDEWATER_CONSOLE_MODE") or "").strip():
        bare = dict(env)
        for real in (*apt.REAL, "TIDEWATER_CONSOLE_TAGS_FILE", "TIDEWATER_CONSOLE_NAMING_FILE"):
            bare.pop(real, None)
        if _works({}, bare) is None:
            bare["TIDEWATER_CONSOLE_PLUGINS_DIR"] = tempfile.mkdtemp(prefix="tidewater-console-sample-")
            _become(bare, env)
            return Started(f"{line}It has no last good settings, so the console runs as a sample, with nothing real in it, {until}")
    if error is None:   # the file is damaged and something else is wrong too: both are said
        error = SettingsError(f"{line}{_works(found, env) or ''}".strip())
    raise error


def _works(found: Mapping[str, str], env: Mapping[str, str]) -> SettingsError | None:
    """Why the console cannot start with these settings, or None when it can. Changes nothing."""
    trial = dict(env)
    apply(found, trial)
    try:
        load(trial)
    except SettingsError as e:
        return e
    return None


def _try(found: Mapping[str, str], env: MutableMapping[str, str]) -> SettingsError | None:
    error = _works(found, env)
    if error is None:
        apply(found, env)
    return error


def _become(new: Mapping[str, str], env: MutableMapping[str, str]) -> None:
    for key in [k for k in env if k not in new]:
        del env[key]
    env.update({k: v for k, v in new.items() if env.get(k) != v})


def _what_works(found: dict[str, str], env: MutableMapping[str, str]) -> dict[str, str] | None:
    """The settings left once what is wrong is out, applied; None when they cannot run or do not say live or sample."""
    rest = dict(found)
    while (env.get("TIDEWATER_CONSOLE_MODE") or "").strip() or "mode" in rest:
        error = _try(rest, env)
        if error is None:
            return rest
        key = _fault(error).key
        if key not in rest:
            return None
        del rest[key]
    return None


def _fault(error: SettingsError) -> Fault:
    """What load() refused, with the names as the file writes them (port, not TIDEWATER_CONSOLE_PORT)."""
    names = [n.lower() for n in _NAMED.findall(str(error))]
    words = one_line(_NAMED.sub(lambda m: m.group(1).lower(), str(error)), 300, "…")
    return Fault(words, next((n for n in names if n in IN_FILE), ""))


def _last_good(copy: Path, path: Path) -> dict[str, str] | None:
    """The settings of the last good start with this same file; None without a copy, or when the copy is damaged too."""
    doc = read_small(copy, MAX_COPY)
    kept = doc.get("settings") if isinstance(doc, dict) and doc.get("file") == str(path) else None
    if not isinstance(kept, dict) or not all(isinstance(v, str) and "\0" not in v for v in kept.values()):
        return None
    return {k: v for k, v in kept.items() if k in IN_FILE}   # a setting this version no longer has is left out


def remember(s: Started) -> None:
    """Keep the file's settings as the last good ones: called once the console is up with them, so a file that reads
    well but stops the console later never becomes the copy. Written aside and renamed; a failure is one log line."""
    if s.good is None or s.copy is None:
        return
    text = json.dumps({"file": s.path, "settings": dict(s.good)}, indent=1) + "\n"
    try:
        if s.copy.is_file() and s.copy.read_bytes() == text.encode():
            return
        s.copy.parent.mkdir(parents=True, exist_ok=True)
        state.write_bytes(s.copy, text.encode(), flush=False)
    except OSError as e:
        log.warning("the last good settings could not be kept in %s (%s)", s.copy, e.strerror or e.__class__.__name__)
