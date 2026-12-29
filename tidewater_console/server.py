"""The web server under the console (uvicorn), with its refusals of its own in plain words.

An address or headers past 64 KB, or bytes that are no web request, are refused by uvicorn before the console's own code
runs (limits.py never sees them), with "Invalid HTTP request received.".

Open connections are capped here (the requests at work are capped in held.py):
- from MAX_CONNECTIONS open, a new connection is still read, and whatever it asks is answered "the console is busy" (429)
  and closed. /healthz is still answered;
- from MOST_CONNECTIONS open, a new connection is closed at once, so the console never runs out of them;
- a connection that has not sent a whole request head HEAD_SECONDS after it opened, or after the head's first bytes came,
  is closed. Without this a connection that sends nothing, or one byte a minute, was kept for ever (the web server's own
  time-out is only for the wait between two requests).

On a stop, an HTTPS connection that is closing gets GOODBYE_SECONDS for the browser's answer to the goodbye, not asyncio's 30:
a browser with an open page answers only when it next looks at its idle connections, and the console was gone for that long.
"""

from __future__ import annotations

import asyncio
from typing import Any

import h11
from uvicorn.protocols.http.h11_impl import H11Protocol

from . import held

WORDS = "The console could not read that request. Its address or headers may be too long: go back and use fewer or shorter words."
MAX_CONNECTIONS = 200  # open at once; one more is told the console is busy
MOST_CONNECTIONS = 400  # one more is closed unanswered
HEAD_SECONDS = 20.0
# On a stop signal the console takes nothing new and lets what is at work finish (a change someone confirmed), for at most
# this long; then it ends. More than a change may take (api.work_timeout, 30 s unless set), and less than systemd waits
# before it kills a service (90 s: its default, and TimeoutStopSec in packaging/sample).
STOP_SECONDS = 75
GOODBYE_SECONDS = 1.0  # on a stop: how long a closing HTTPS connection, with everything sent, waits for the browser's goodbye
GOODBYE_LOOK = 0.1     # how often it looks


def socket_under_tls(transport: Any) -> Any:
    """The plain connection under an HTTPS one, or None (plain HTTP waits for no goodbye). asyncio has no public way to it; if
    its inside changes, this is None and a stop waits asyncio's own time again."""
    return getattr(getattr(transport, "_ssl_protocol", None), "_transport", None)


class PlainH11(H11Protocol):
    """One connection of uvicorn, with the caps and the clock described above."""

    head_timer: asyncio.TimerHandle | None = None
    goodbye_timer: asyncio.TimerHandle | None = None

    def connection_made(self, transport: asyncio.Transport) -> None:  # type: ignore[override]
        """Counts the new connection: served, told that the console is busy, or closed at once."""
        if len(self.connections) >= MOST_CONNECTIONS:
            self.transport = transport
            held.refusals.one(f"{len(self.connections)} connections open; one closed unanswered")
            transport.close()
            return
        crowded = len(self.connections) >= MAX_CONNECTIONS
        super().connection_made(transport)
        if crowded:
            app, open_now = self.app, len(self.connections)

            async def busy(scope: Any, receive: Any, send: Any) -> None:
                if scope["type"] != "http" or held.always(scope):
                    await app(scope, receive, send)
                else:
                    await held.busy(scope, receive, send, f"{open_now} connections open", close=True)  # its place is given back

            self.app = busy
        self.head_timer = self.loop.call_later(HEAD_SECONDS, self.no_head)

    def connection_lost(self, exc: Exception | None) -> None:
        """Takes the clocks away with the connection."""
        self.head_due(False)
        if self.goodbye_timer is not None:
            self.goodbye_timer.cancel()
            self.goodbye_timer = None
        super().connection_lost(exc)

    def data_received(self, data: bytes) -> None:
        """Reads on, and starts or stops the clock for the next request head."""
        super().data_received(data)
        # A head on its way (some of it came, not all): it has HEAD_SECONDS from its first bytes. A whole one: no clock.
        self.head_due(self.conn.their_state is h11.IDLE and not self.transport.is_closing())

    def head_due(self, due: bool) -> None:
        """Starts the clock for a request head that is on its way (due), or stops it."""
        if not due and self.head_timer is not None:
            self.head_timer.cancel()
            self.head_timer = None
        elif due and self.head_timer is None:
            self.head_timer = self.loop.call_later(HEAD_SECONDS, self.no_head)

    def no_head(self) -> None:
        """The time is over: closes a connection that still has not sent a whole head."""
        self.head_timer = None
        if self.conn.their_state is h11.IDLE and not self.transport.is_closing():
            self.transport.close()

    def shutdown(self) -> None:
        """The console stops: an idle connection closes now, one with a request at work after its answer."""
        under = socket_under_tls(self.transport)  # read first: a closed transport may forget it
        if not self.transport.is_closing():
            super().shutdown()
        if under is not None:
            self.goodbye(under, GOODBYE_SECONDS)

    def goodbye(self, under: Any, left: float) -> None:
        """Ends the connection once it has been closing for `left` seconds with nothing more to send. A request at work, and an
        answer that is still on its way to a slow reader, are never cut here."""
        if self.transport.is_closing() and not under.get_write_buffer_size():
            if left <= 0:
                under.abort()
                return
            left -= GOODBYE_LOOK
        self.goodbye_timer = self.loop.call_later(GOODBYE_LOOK, self.goodbye, under, left)

    def send_400_response(self, msg: str) -> None:
        """The refusal of what could not be read, in plain words instead of uvicorn's own."""
        super().send_400_response(WORDS)
