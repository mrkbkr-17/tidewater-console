"""A console that is started when someone opens it and stops itself when nobody uses it (the sample copy:
packaging/sample/README.md).

Started on demand: systemd listens on the port (a .socket unit) and starts the console at the first connection, handing
it the open socket as file 3 (LISTEN_FDS and LISTEN_PID say so). The console then serves on that socket and opens none
of its own.

Stops when idle: TIDEWATER_CONSOLE_IDLE_STOP_MINUTES, a number above 0 (it may have a fraction). When no request has
been at work for that long, the console stops as it would for a stop from systemd, with status 0. The socket stays
with systemd, so the next person starts it again. Only a sample console takes this setting: a real one keeps
sign-ins and work in its memory and must not go away by itself.
"""

from __future__ import annotations

import asyncio
import math
import os
import time
from typing import Any, Callable, Mapping

from .settings import Settings, SettingsError

FIRST_FD = 3  # where systemd puts the first socket it hands over
SETTING = "TIDEWATER_CONSOLE_IDLE_STOP_MINUTES"
stop: Callable[[], None] | None = None  # set by __main__ before the app is made: how to stop the server


def listen_fd(env: Mapping[str, str], pid: int | None = None) -> int | None:
    """The socket systemd handed this very process, or None when it handed none. More than one is refused: the
    console serves one address."""
    try:
        meant_for, count = int(env.get("LISTEN_PID") or 0), int(env.get("LISTEN_FDS") or 0)
    except ValueError:
        return None
    if count < 1 or meant_for != (os.getpid() if pid is None else pid):
        return None
    if count > 1:
        raise SettingsError(f"The console was handed {count} sockets to listen on and serves one: name one ListenStream.")
    return FIRST_FD


def idle_seconds(env: Mapping[str, str], settings: Settings) -> float:
    """After how many idle seconds the console stops itself; 0 for never."""
    raw = (env.get(SETTING) or "").strip()
    if not raw:
        return 0.0
    try:
        minutes = float(raw)
    except ValueError:
        minutes = math.nan
    if not 0 < minutes <= 24 * 60:   # nan too: it is neither
        raise SettingsError(f"{SETTING} must be a number of minutes above 0, at most 1440 (it says {raw[:20]})")
    if not settings.sample:
        raise SettingsError(f"{SETTING} is for a sample console only: a real one never stops by itself.")
    return minutes * 60


class Idle:
    """Around the whole app: counts the requests at work and, when none has been for `seconds`, calls `stop` once."""

    def __init__(self, app: Any, seconds: float, stop: Callable[[], None],
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.app, self.seconds, self.stop, self.clock = app, seconds, stop, clock
        self.at_work = 0
        self.last = clock()
        self.watcher: asyncio.Task[None] | None = None
        self.stopped = False

    def due(self) -> float:
        """Seconds until the stop; 0 or less: now. While a request is at work, a whole wait again."""
        if self.at_work:
            return self.seconds
        return self.last + self.seconds - self.clock()

    def check(self) -> bool:
        """Stops the console when it is time. True once it has."""
        if not self.stopped and self.due() <= 0:
            self.stopped = True
            self.stop()
        return self.stopped

    async def watch(self) -> None:
        """Looks again whenever a stop could be due, until it stopped the console."""
        while not self.check():
            await asyncio.sleep(min(max(self.due(), 0.05), 30.0))

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if self.watcher is None:   # at the server's start (its lifespan call), so it also stops when nobody ever asks
            self.watcher = asyncio.get_running_loop().create_task(self.watch())
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        self.at_work += 1
        try:
            await self.app(scope, receive, send)
        finally:
            self.at_work -= 1
            self.last = self.clock()
