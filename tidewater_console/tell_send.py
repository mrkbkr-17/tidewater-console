"""Sending one short message of Tell me: by mail, or to one Slack or Teams channel. Nothing else in the console sends any.

Where a message may go is looked up once, at sending, checked, and that same address is connected to: a name that points
somewhere else a moment later changes nothing. No proxy, no redirect followed, a whole-send deadline.

- Slack and Teams: https only, only to the hosts those services give out, and never to a private or local address.
- Mail: always encrypted (465, or STARTTLS on 587) with a checked certificate. A mail server on the home network only when an
  admin said so (home), and without encryption only when an admin said so after the warning (plain). Never to this computer itself.

What went wrong is one word (NotSent.why) and a number, never the other side's own words: those can repeat an address or a
password. maybe: the words had gone out and no answer came, so it may have arrived and is not sent again.
"""

from __future__ import annotations

import http.client
import ipaddress
import json
import re
import smtplib
import socket
import ssl
import threading
from email.message import EmailMessage
from email.utils import format_datetime, make_msgid
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlsplit

STEP_SECONDS = 10.0    # one connect, one answer
WHOLE_SECONDS = 30.0   # the whole send, after the name is looked up
MAX_ADDRESS = 2000     # characters of a channel's address
PORTS = ("587", "465")
SLACK_HOSTS = ("hooks.slack.com",)
TEAMS_ENDS = (".logic.azure.com", ".api.powerplatform.com")   # where Teams' Workflows gives its addresses
HOST = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?")
MAIL = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?")
# 10/8, 172.16/12, 192.168/16 and 100.64/10, as numbers: the check for private details takes a whole one for somebody's own.
HOME = (*(ipaddress.ip_network((a << 24 | b << 16, bits)) for a, b, bits in ((10, 0, 8), (172, 16, 12), (192, 168, 16), (100, 64, 10))),
        ipaddress.ip_network("fc00::/7"))
NAT64 = ipaddress.ip_network("64:ff9b::/96")
OPEN6 = ipaddress.ip_network("2000::/3")   # all of IPv6 that is the internet; the rest is old or special (fec0::/10 is a home network's)
# Trying again by itself can't help, or could lock somebody out: an admin has to look.
STOPS = {"password", "address", "refused", "plain", "certificate", "home", "inside"}


class NotSent(Exception):
    """A message did not go out. why: one of a few fixed words (tell_me.WHY); code: the other side's number; maybe: it may have arrived."""

    def __init__(self, why: str, code: str = "", maybe: bool = False) -> None:
        super().__init__(why)
        self.why, self.code, self.maybe = why, code, maybe


def where_is(ip: str) -> str:
    """open (the internet), home (a private network) or never (this computer, a link's own addresses, anything special)."""
    try:
        a: Any = ipaddress.ip_address(ip)
    except ValueError:
        return "never"
    if a.version == 6:
        inner = a.ipv4_mapped or a.sixtofour or (ipaddress.ip_address(int(a) & 0xFFFFFFFF) if a in NAT64 else None)
        if inner is not None:
            return where_is(str(inner))
        if a.teredo is not None:
            return "never"
    if a.is_loopback or a.is_link_local or a.is_multicast or a.is_unspecified or a.is_reserved:
        return "never"
    if any(a.version == n.version and a in n for n in HOME):
        return "home"
    return "open" if a.is_global and (a.version == 4 or a in OPEN6) else "never"


def resolve(host: str, port: int, home: bool | None) -> list[str]:
    """The addresses behind a name, looked up once. One that is not allowed refuses them all. home: whether the home network is
    allowed; None where it never can be (Slack, Teams)."""
    try:
        found = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (OSError, UnicodeError):
        raise NotSent("silent", "name not found") from None
    ips = list(dict.fromkeys(str(f[4][0]) for f in found))
    places = {where_is(ip) for ip in ips}
    if not ips:
        raise NotSent("silent", "name not found")
    if "never" in places or ("home" in places and home is None):
        raise NotSent("inside")
    if "home" in places and not home:
        raise NotSent("home")
    return ips


def dial(ips: list[str], port: int, deadline: _Deadline) -> socket.socket:
    """A connection to one of the very addresses that were checked, which the deadline can cut off from here on."""
    for ip in ips[:3]:
        try:
            sock = socket.create_connection((ip, port), timeout=STEP_SECONDS)
        except OSError:
            continue
        deadline.on(sock)
        return sock
    raise NotSent("silent", "no connection")


def tls() -> ssl.SSLContext:
    """Encryption with the certificate and the name checked, as Python does it by default."""
    return ssl.create_default_context()


class _Deadline:
    """Cuts the connection off when the whole send takes too long, however slowly the other side answers. It holds a second handle of
    the connection, so it also reaches one that is just being encrypted: a side that sends a letter now and then held the look for hours."""

    def __init__(self) -> None:
        self.wire: socket.socket | None = None
        self.late, self.timer = False, threading.Timer(WHOLE_SECONDS, self.cut)
        self.timer.daemon = True

    def on(self, sock: socket.socket) -> None:
        """The connection to cut off; one that was made too late is cut at once."""
        self.wire = sock.dup()
        if self.late:
            self.cut()

    def cut(self) -> None:
        """End the connection, whatever is waiting on it."""
        self.late = True
        if self.wire is not None:
            try:
                self.wire.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass  # closed already

    def __enter__(self) -> _Deadline:
        self.timer.start()
        return self

    def __exit__(self, *_: Any) -> None:
        self.timer.cancel()
        if self.wire is not None:
            self.wire.close()


class _Mail(smtplib.SMTP):
    """smtplib, on the addresses that were checked. The name is only for the certificate. It says hello without this computer's name."""

    def __init__(self, ips: list[str], host: str, port: int, deadline: _Deadline) -> None:
        self.ips, self.whole, self.deadline = ips, port == 465, deadline
        super().__init__(host, port, local_hostname="[127.0.0.1]", timeout=STEP_SECONDS)

    def _get_socket(self, host: str, port: int, timeout: Any) -> Any:  # smtplib's own place for this (SMTP_SSL does the same)
        sock = dial(self.ips, port, self.deadline)
        return tls().wrap_socket(sock, server_hostname=host) if self.whole else sock


def mail(where: dict[str, Any], password: str, subject: str, body: str) -> None:
    """where: {to, from, server, port, user, home, plain}. Returns once the mail server took it."""
    host, port = where["server"], int(where["port"])
    ips = resolve(host, port, bool(where.get("home")))
    # The yes to no encryption was for a server on the home network: should its name lead to the internet later, it does not count there.
    plain = where.get("plain") and not (where.get("home") and any(where_is(ip) == "open" for ip in ips))
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = where["from"], where["to"], subject
    msg["Date"] = format_datetime(datetime.now(timezone.utc))
    msg["Message-ID"] = make_msgid(domain=where["from"].rpartition("@")[2])
    msg["Auto-Submitted"] = "auto-generated"
    msg.set_content(body, cte="quoted-printable")   # letters of ASCII only, whatever a tool's name holds
    data = msg.as_string()
    out = False   # whether the words themselves were on their way
    try:
        with _Deadline() as deadline:
            s = _Mail(ips, host, port, deadline)
            try:
                s.ehlo_or_helo_if_needed()
                if not s.whole:
                    if s.has_extn("starttls"):
                        code = s.starttls(context=tls())[0]
                        if code != 220:
                            raise NotSent("plain", str(code))
                        s.ehlo()
                    elif not plain:
                        raise NotSent("plain")
                s.login(where["user"], password)
                _took(s.mail(where["from"])[0])
                _took(s.rcpt(where["to"])[0])
                out = True
                _took(s.data(data)[0])
                out = False
                try:
                    s.quit()
                except (OSError, smtplib.SMTPException):
                    pass  # it was taken; how the goodbye went changes nothing
            finally:
                s.close()
    except NotSent:
        raise
    except smtplib.SMTPAuthenticationError as e:
        raise NotSent("password" if e.smtp_code >= 500 else "busy", str(e.smtp_code)) from None
    except smtplib.SMTPNotSupportedError:
        raise NotSent("password", "no sign-in offered") from None
    except smtplib.SMTPResponseException as e:   # an answer, so nothing was taken
        raise NotSent("busy" if 400 <= e.smtp_code < 500 else "refused", str(e.smtp_code)) from None
    except ssl.SSLCertVerificationError:
        raise NotSent("certificate") from None
    except UnicodeError:
        raise NotSent("password") from None
    except (OSError, smtplib.SMTPException, ValueError):
        raise NotSent("silent", "no answer", maybe=out) from None


def _took(code: int) -> None:
    if not 200 <= code < 300:
        raise NotSent("busy" if 400 <= code < 500 else "refused", str(code))


def channel_problem(place: str, address: str) -> str:
    """Why this is not an address Slack or Teams gave out; "" when it is one. Never repeats it."""
    name = "Slack" if place == "slack" else "Teams"
    no = f"This is not the address of a {name} channel. Copy the whole address from {name}."
    if not address.isascii() or not address.isprintable() or " " in address or "\\" in address or len(address) > MAX_ADDRESS:
        return no
    try:
        u = urlsplit(address)
        port, host = u.port, (u.hostname or "")
    except ValueError:
        return no
    known = host in SLACK_HOSTS if place == "slack" else host.endswith(TEAMS_ENDS) and HOST.fullmatch(host) is not None
    if u.scheme != "https" or not known or port not in (None, 443) or u.username is not None or u.password is not None or u.fragment \
            or len(u.path) < 2:
        return no
    return ""


class _Https(http.client.HTTPSConnection):
    def __init__(self, ips: list[str], host: str, deadline: _Deadline) -> None:
        super().__init__(host, 443, timeout=STEP_SECONDS)
        self.ips, self.auto_open, self.deadline = ips, 0, deadline

    def connect(self) -> None:
        """As http.client does it, but only to an address that was checked."""
        self.sock = tls().wrap_socket(dial(self.ips, 443, self.deadline), server_hostname=self.host)


def _slack(body: str) -> dict[str, Any]:
    safe = body.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")   # so no words of a tool become a link or call people
    return {"text": safe, "mrkdwn": False, "unfurl_links": False, "unfurl_media": False}


def _teams(body: str) -> dict[str, Any]:
    lines = [re.sub(r"([\\`*_\[\]()#])", r"\\\1", x) for x in body.split("\n") if x]
    card = {"$schema": "http://adaptivecards.io/schemas/adaptive-card.json", "type": "AdaptiveCard", "version": "1.2",
            "body": [{"type": "TextBlock", "text": x, "wrap": True} for x in lines]}
    return {"type": "message", "attachments": [{"contentType": "application/vnd.microsoft.card.adaptive", "contentUrl": None, "content": card}]}


def channel(place: str, address: str, body: str) -> None:
    """Returns once Slack or Teams took it."""
    if channel_problem(place, address):
        raise NotSent("address")
    u = urlsplit(address)
    host = u.hostname or ""
    deadline = _Deadline()
    conn = _Https(resolve(host, 443, None), host, deadline)
    out = False
    try:
        with deadline:
            conn.connect()
            out = True
            conn.request("POST", u.path + (f"?{u.query}" if u.query else ""), json.dumps(_slack(body) if place == "slack" else _teams(body)).encode(),
                         {"Content-Type": "application/json", "User-Agent": "tidewater-console"})
            status = conn.getresponse().status   # its words are not read: they are not needed, and could be long
    except NotSent:
        raise
    except ssl.SSLCertVerificationError:
        raise NotSent("certificate") from None
    except (OSError, http.client.HTTPException, ValueError):
        raise NotSent("silent", "no answer", maybe=out) from None
    finally:
        conn.close()
    if not 200 <= status < 300:   # a redirect too: it is never followed
        raise NotSent("busy" if status in (408, 429) or status >= 500 else "address", str(status))
