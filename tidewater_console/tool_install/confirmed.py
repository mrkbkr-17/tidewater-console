"""In the first setup only what was confirmed on "Check your choices" is installed.

The choices are kept by the part setup-choices (tidewater_console/setup_choices/). It puts its store in app.state.setup_choices;
all this needs of it is

    confirmed_tools() -> a set or list of tool ids   those of the confirmed choice; empty while nothing is confirmed

No store, or one that fails: nothing counts as confirmed.
"""

from __future__ import annotations

import logging
from typing import Any

from ..firstrun.state import StateError

log = logging.getLogger("tidewater_console")


def in_first_setup(first_run: Any) -> bool:
    """Whether the first setup is still going on: its sign-in part is open, or its steps were never all through. None: this
    console has no first setup (a sample, or a sign-in only from the settings). A state file that cannot be read: yes, as
    this only decides whether a confirmation is asked for."""
    if first_run is None or first_run.set_in_file():
        return False
    try:
        return bool(first_run.first_setup() or not first_run.progress.finished())
    except StateError:
        return True


def not_confirmed(choices: Any, ids: list[str]) -> bool:
    """Whether one of these tools is not in the confirmed choice. In doubt: yes, so it is not installed."""
    if choices is None:
        return True
    try:
        return not set(ids) <= set(choices.confirmed_tools())
    except Exception as e:  # noqa: BLE001 - a store that cannot be read has confirmed nothing
        log.warning("tool install: the confirmed choices could not be read (%s)", e.__class__.__name__)
        return True
