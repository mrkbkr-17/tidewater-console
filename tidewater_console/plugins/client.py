"""Calling a plug-in: its fixed /v1/ endpoints, with a short-lived signed person header (contract v1, section 5).

Header: X-Tidewater-Person: v1.<payload>.<signature>, where payload is base64url JSON
{sub, name, roles, team, aud, iat, exp} (on GET /v1/user-self-service, its old address /v1/my-access, and the files of somebody with no role, alone also username, groups, groups_complete, and user_self_service_on with
the older my_access_on beside it while the switch is on) and signature is base64url HMAC-SHA256 over "v1.<payload>" with the secret in
the plug-in's token file (only the console and the plug-in hold it; it is never sent anywhere). aud is the
plug-in's id; a header lives two minutes. On /v1/unused alone there may be list_key (list_key.py). To the S3 tool alone there
may be short_name: the start of the person's AWS username, for the names it suggests. roles is ["admin"] and team
true: the console is for admins, and nobody else is sent to a tool, but for the addresses of End user services, whose note has no role.
In a sample with the console's own made-up tools roles are the made-up person's own: those tools look for the console's team role.

Every answer is JSON. A plug-in that does not answer, answers something that is not JSON, or answers too much
becomes a PluginError with a plain message; the plug-in's own refusals (problems per field) are passed on.
"""

from __future__ import annotations

import http.client
import ipaddress
import json
import os
import re
import socket
import ssl
import struct
import sys
import threading
import time
from typing import Any, Callable
from urllib.parse import quote, unquote, urlencode, urlsplit, urlunsplit

from .. import base64url, logs, signed_note
from ..ledger import LEDGER
from ..limits import loads
from ..people import ADMIN, is_admin
from ..secret_file import WORDS, SecretFileError, read_owner_only
from ..session import AwsIdentity
from ..settings import TEAM_ROLE
from .text import own_sentence

PERSON_HEADER = "X-Tidewater-Person"
PERSON_WORD = "v1"  # in front of the note in it (signed_note.py)
DRAWS_HEADER = "X-Tidewater-Draws"  # page kinds this console draws that a tool must not send to an older one
PIECE_SUM_HEADER = "X-Tidewater-Sha256"  # the SHA-256 of one piece of an upload, made in the browser
# A person's own short-lived AWS sign-in (plugins/files_signin.py): for the S3 tool's files page and files calls, and nothing else.
AWS_SIGN_IN_HEADER = "X-Tidewater-Aws-Sign-In"
FILES_TOOL = "s3"  # as the list of tools and the web app name it; its package plugs in as "buckets" (tool_steps/ids.py)
FILES_TOOLS = (FILES_TOOL, "buckets")
UPLOAD_WAITS = ("other-sign-in", "upload-gone", "uploads-full")  # and why an upload cannot carry on now, for the page
AWS_SIGN_IN = "aws-sign-in"  # the tool's one-word reason: that sign-in is missing or has ended
UNUSED_PATH = "/v1/unused"  # what nobody uses, for Costs: never asked for a browser (Caller.unused)
FROM_TOOLS_PATH = "/v1/from-tools"  # where Costs takes what S3 and Redshift worked out (Caller.worked_out), and which addresses of theirs that is
WORKED_OUT = {"s3": ("/v1/grew?days=30", "/v1/grew?days=90"), "redshift": ("/v1/week/savings",)}
OWN_PATHS = (UNUSED_PATH, "/v1/catalog", FROM_TOOLS_PATH, *(a.split("?")[0] for some in WORKED_OUT.values() for a in some))  # the console's own calls alone
# What a tool is asked when it is turned on or connected again, and when it is turned off for now or disconnected (Caller.turned).
TURNS_ON = ("/v1/setup/page/save", "/v1/setup/connect/save", "/v1/setup/connect/resume")
TURNS_OFF = ("/v1/setup/connect/pause", "/v1/setup/connect/disconnect")
COSTS = LEDGER  # the id the costs tool, Ledger, is plugged in under; comments here call it Costs
CATALOG_PATH = "/v1/catalog"  # what a tool looks after, for Catalog: never asked for a browser either (Caller.catalog)
HEADER_SECONDS = signed_note.SHORT  # a longer one would be refused
MIN_TOKEN_CHARS = 32
MAX_ANSWER = 2_000_000  # bytes
END_USER_SERVICES = "/v1/user-self-service"
OLD_SELF_SERVICE = "/v1/my-access"  # its older address: asked only when a tool says 404 to the new one
GROUPS_ROOM = 8_500  # characters of group ids in the header: with the largest sign-in it stays under the 16,384 tools take


TOO_MUCH = "that is more than it takes at once; make it shorter"
# A tool's refusal with no reason of its own, in plain words (the HTTP code goes under Details).
REFUSALS = {400: "it could not use what was sent",
            403: "it does not allow this", 404: "it has no such page", 410: "it is no longer there", 409: "something changed meanwhile; look again and redo it",
            413: TOO_MUCH, 414: TOO_MUCH, 431: TOO_MUCH,
            422: "it could not use what was sent", 429: "it is busy; try again in a minute"}
ON_ITS_SIDE = "something went wrong on its side; try again in a minute"
# A tool's 401 is about the console's signed call (token or clock), never the person's own sign-in: it becomes the
# console's 502, so the browser does not send a signed-in person back to sign in, round and round.
NOT_SIGNED = "it did not accept the console's signed call (its token or clock may not match the console's)"
TOO_SLOW = "it took too long to answer"
DETAILS_MAX = 500
REASON = re.compile(r"[a-z][a-z_-]{0,39}")


def _hidden(headers: dict[str, str]) -> list[str]:
    """What a tool must not be able to quote back to a person: the signed note, and every part of the AWS sign-in."""
    out = [headers.get(PERSON_HEADER, "")]
    aws = headers.get(AWS_SIGN_IN_HEADER, "")
    if aws:
        body = aws.partition(".")[2]
        parts = json.loads(base64url.decode(body))
        out += [aws, body, *(parts[k] for k in ("secret_access_key", "session_token", "access_key_id"))]
    return [v for v in out if v]


class PluginError(Exception):
    """A call that did not work: status (for the console's own answer), a plain message, problems per field."""

    def __init__(self, status: int, plain: str, problems: dict[str, str] | None = None,
                 details: str | None = None, its_side: bool = False, reason: str = "",
                 ways: list[dict[str, Any]] | None = None, links: list[dict[str, str]] | None = None) -> None:
        super().__init__(plain)
        self.status = status
        self.plain = plain
        self.problems = problems or {}
        # The technical part (an HTTP code, the tool's own words on a failure on its side): folded under Details.
        self.details = details
        # A failure on the tool's side (a 5xx, or a code that is no refusal): asked for a change, it may have made part of it.
        self.its_side = its_side
        # A refusal's one-word reason for the console itself, never shown ("gone": docs/tool-steps.md, Turn off for now).
        self.reason = reason
        # The buttons a tool sent with its refusal of a plan (contract section 4, "Back and ways on from a plan").
        self.ways = ways or []
        # The pages a tool names with its refusal of a page (contract section 4, "A list under a row").
        self.links = links or []


WAYS_MAX = 6
WAY_WORDS = ("key", "title", "label", "line", "not_now")


def ways_on(raw: Any, hide: Callable[[str], str], clean: Callable[[str], str]) -> list[dict[str, Any]]:
    """A refusal's buttons. Their words are cleaned as its message is. The answers in them go back to the tool as they came, so there
    only what the console sent in its headers is hidden: anything more would ask for something else than the person did."""
    def whole(v: Any) -> Any:
        if isinstance(v, str):
            return hide(v)
        if isinstance(v, dict):
            return {hide(k): whole(x) for k, x in v.items()}
        return [whole(x) for x in v] if isinstance(v, list) else v
    return [{k: clean(v) if k in WAY_WORDS and isinstance(v, str) else whole(v) for k, v in w.items()}
            for w in (raw[:WAYS_MAX] if isinstance(raw, list) else []) if isinstance(w, dict)]


def links_on(raw: Any, hide: Callable[[str], str], clean: Callable[[str], str]) -> list[dict[str, str]]:
    """A refused page's links to the tool's other pages: words, and an address the web app checks as any other link's."""
    return [{"key": clean(str(link.get("key") or n)), "label": clean(link["label"]), "open": hide(link["open"])}
            for n, link in enumerate(raw[:WAYS_MAX] if isinstance(raw, list) else [])
            if isinstance(link, dict) and all(isinstance(link.get(k), str) and link[k].strip() for k in ("label", "open"))]


def sign_alone(secret: str, audience: str, now: float | None = None) -> str:
    """The console's own header, for Tell me's look while no page is open: it opens GET /v1/needs and nothing else. It names no person,
    role or team, and its first word is part of what is signed, so neither header can be made into the other."""
    now = time.time() if now is None else now
    return signed_note.sign(secret.encode(), "v1-needs", {"sub": "console", "aud": audience, "iat": int(now), "exp": int(now) + HEADER_SECONDS})


def sign_person(secret: str, person_id: str, name: str, roles: list[str], audience: str,
                now: float | None = None, seconds: int = HEADER_SECONDS, team: bool = False,
                aws: AwsIdentity | None = None, user_self_service_on: bool = False,
                list_key: str | None = None, short_name: str = "") -> str:
    """The signed note about one person for one tool (audience), as the top of this file describes it. Not the toolkit's sign_person, which
    knows only the fields its own tests need: team, list_key and the switch are the console's to say. aws: who they are in AWS, for End user
    services alone. list_key: only on the call that carries lists (Caller.unused). short_name: for the S3 tool alone. seconds: how long the note is good for."""
    now = time.time() if now is None else now
    payload = {"sub": person_id, "name": name, "roles": list(roles), "team": team, "aud": audience,
               "iat": int(now), "exp": int(now) + seconds,
               **(aws_fields(aws, user_self_service_on) if aws is not None else {"user_self_service_on": True} if user_self_service_on else {}),
               **({"list_key": list_key} if list_key else {}), **({"short_name": short_name} if short_name else {})}
    return signed_note.sign(secret.encode(), PERSON_WORD, payload)


def aws_fields(aws: AwsIdentity, on: bool = False) -> dict[str, Any]:
    """The header's fields for End user services (docs/console-plugins.md). Groups that do not fit are left out, and that is said.
    on: the owner's switch; user_self_service_on, and its older name my_access_on for older tools, are there only while it is on."""
    groups: list[str] = []
    room = GROUPS_ROOM
    for g in aws.groups:
        room -= len(json.dumps(g)) + 1
        if room < 0:
            break
        groups.append(g)
    return {"username": aws.username or None, "groups": groups,
            "groups_complete": aws.groups_complete and len(groups) == len(aws.groups),
            **({"user_self_service_on": True, "my_access_on": True} if on else {})}


def read_token(path: str) -> str:
    """The shared secret, read afresh for every call (so a token the installer rotates counts from the next call). The
    file must be a regular file readable by its owner only, text, and long enough; nothing is sent when it is not."""
    try:
        token = read_owner_only(path)
    except SecretFileError as e:
        raise PluginError(502, f"its token file {WORDS[e.kind]}") from None
    if len(token) < MIN_TOKEN_CHARS:
        raise PluginError(502, f"its token is too short (at least {MIN_TOKEN_CHARS} characters)")
    return token


# The tool's port on this machine must be held by the console's own user (the package runs the console and its tools
# as one user, tidewater) or by root. Another local user who takes a stopped tool's port (while it restarts or is
# upgraded) would otherwise get every signed call, and the AWS credentials of a setup step. Checked on the connection
# that is then used, never before it is made.
# Root: Docker publishes a tool's port through a program of root's (a tool somebody runs that way), and systemd
# may hold a port for a tool. Refusing root would protect nothing: root can read the console's own files.
PORT_TAKEN = "another program holds this tool's port"
PROC_NET = "/proc/self/net"  # what /proc/net points to; also there when a service sees only its own part of /proc
OWNER_UID: int | None = None  # None: the console's own user (os.geteuid())
ROOT = 0
# Only Linux has these tables. Elsewhere (a source install on macOS or Windows) there is no check, on purpose: the
# packages are for Debian and Ubuntu, and refusing every tool would leave no console (docs/tool-steps.md).
HAS_TABLES = sys.platform.startswith("linux")
LISTENING = "0A"


def account_uid(account: str) -> int:
    """The user a tool's service runs as (`account` in its registration), for a tool with a user of its own. Its port must then be
    held by that user or root, no longer by the console's own. No such user here: refused, as a port nobody may hold."""
    import pwd  # not on Windows, where this is never asked
    try:
        return pwd.getpwnam(account).pw_uid
    except KeyError:
        raise PluginError(502, PORT_TAKEN) from None


def _proc_address(ip: str, port: int) -> str:
    """An address as /proc/net/tcp and tcp6 write it: each 32-bit word of the address in the machine's own byte order."""
    packed = ipaddress.ip_address(ip).packed
    words = struct.unpack("=" + "I" * (len(packed) // 4), packed)
    return "".join(f"{w:08X}" for w in words) + f":{port:04X}"


def _forms(ip: str, port: int) -> set[str]:
    out = {_proc_address(ip, port)}
    a = ipaddress.ip_address(ip)
    if a.version == 4:
        out.add(_proc_address(f"::ffff:{ip}", port))  # a tool listening on :: takes IPv4 calls as mapped addresses
    elif a.ipv4_mapped is not None:
        out.add(_proc_address(str(a.ipv4_mapped), port))
    return out


def _is_loopback(ip: str) -> bool:
    a = ipaddress.ip_address(ip.split("%", 1)[0])
    mapped = getattr(a, "ipv4_mapped", None)
    return a.is_loopback or (mapped is not None and mapped.is_loopback)


def _table(path: str, port: int) -> list[list[str]] | None:
    """The rows of one of the kernel's tables that name this port, split in columns; None when it cannot be read. Only
    those are split: a busy machine has thousands of rows, and this is read for every call. The file is read a line
    at a time and only the rows that name the port are kept: reading it whole would make a list of every row on each
    call, and with several calls at once on a machine with tens of thousands of connections (closed ones linger a minute) those
    lists push the console's memory up in steps that it never gives back."""
    named = f":{port:04X} "
    try:
        with open(path, encoding="ascii") as f:
            next(f, None)  # the column names
            return [cols for cols in (line.split() for line in f if named in line) if len(cols) > 9]
    except (OSError, ValueError):
        return None


def check_port_owner(sock: Any, proc_net: str | None = None, uid: int | None = None) -> None:
    """On a connection just made to this machine: the tool's end of THIS connection (the row whose local address is
    our peer and whose remote address is our own end) must belong to the console's own user, or to root. Anything that
    does not match is refused, and so is a table that cannot be read. A tool on another machine is not checked here.

    A connection the tool has not picked up yet (it is busy, or this is the moment between the two) belongs to no
    program: its row has inode 0, and on older kernels (seen on Debian 12's 6.1) also uid 0, whoever listens. Then whoever listens on the port
    decides. That is safe: such a connection ends with its listener, and the kernel lists the listeners first, so
    nobody can hand the port over in between and keep the connection."""
    if not HAS_TABLES:
        return
    mine, peer = sock.getsockname(), sock.getpeername()
    loopback = _is_loopback(peer[0])
    if not loopback and mine[0] != peer[0]:
        return
    want = (os.geteuid() if OWNER_UID is None else OWNER_UID) if uid is None else uid
    theirs, ours = _forms(peer[0], peer[1]), _forms(mine[0], mine[1])
    at_port = theirs | _forms("0.0.0.0", peer[1]) | _forms("::", peer[1])  # noqa: S104  (compared with, not bound)
    tables = [_table(os.path.join(proc_net or PROC_NET, name), peer[1]) for name in ("tcp", "tcp6")]
    holders: list[str] = []
    for rows in tables:
        for cols in rows or []:
            if cols[1] in theirs and cols[2] in ours:
                if cols[9] != "0":
                    holders.append(cols[7])
                else:  # not picked up yet, or closed already
                    holders += [r[7] for r in rows or [] if r[3] == LISTENING and r[1] in at_port] or ["nobody"]
    if not holders and not loopback and any(rows is not None for rows in tables):
        return  # this machine's own network address, passed on by the kernel (a port Docker publishes): no program here
    if not holders or any(h not in (str(want), str(ROOT)) for h in holders):
        raise PluginError(502, PORT_TAKEN)


def private_connection(sock: Any) -> bool:
    """Whether what is sent on this connection can be read by nobody on a network: it ends on this same machine, or it is https with
    a checked certificate. Told from the connection itself, never from the address in the tool's file: a name can point anywhere."""
    if isinstance(sock, ssl.SSLSocket):
        return sock.context.verify_mode == ssl.CERT_REQUIRED and sock.context.check_hostname
    try:
        return _is_loopback(sock.getpeername()[0])
    except (OSError, ValueError, IndexError, TypeError):
        return False


# One HTTP call: (method, url, headers, body, timeout) -> (status, body bytes). Tests hand in their own.
# `account` is handed over by name, and only for a tool that has one; `way` too, and only for a call that may carry the list key.
Transport = Callable[..., tuple[int, bytes]]


def http_transport(method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float,
                   account: str | None = None, way: Callable[[bool], dict[str, str]] | None = None) -> tuple[int, bytes]:
    """One call to a tool (exchange), of whose answer only the status and the body count."""
    status, _, raw = exchange(method, url, headers, body, timeout, account, way)
    return status, raw


def address_on(base_url: str, path: str, query: str = "") -> str:
    """The address of path on the server at base_url, for a path somebody outside chose. Made from its parts: joined as text, a path without
    its first "/" would become part of the host's name ("http://127.0.0.1:21101" and "@other/x") and lead to another computer."""
    base = urlsplit(base_url)
    return urlunsplit((base.scheme, base.netloc, base.path.rstrip("/") + "/" + path.removeprefix("/"), query, ""))


def exchange(method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float, account: str | None = None,
             way: Callable[[bool], dict[str, str]] | None = None, most: int | None = None) -> tuple[int, list[tuple[str, str]], bytes]:
    """One call: (status, the answer's headers, its body), with a whole-call deadline: timeout is for connecting, sending, the headers and the whole answer
    together, so a tool that trickles its answer a byte at a time is cut off on time (a socket timeout alone
    restarts with every byte). Never follows a redirect (a plug-in answers itself), never uses a proxy from the
    environment, reads at most one byte more than most (MAX_ANSWER). account: the user the tool runs as, when it is not the console's own.
    way: told, once connected and before anything is sent, whether the connection is private (private_connection); it gives the headers to send."""
    most = MAX_ANSWER if most is None else most
    u = urlsplit(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise PluginError(502, "it did not answer")
    cls = http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection
    conn = cls(u.hostname, u.port, timeout=timeout)
    conn.auto_open = 0  # never a second connection by itself: it would not have been checked
    late = threading.Event()
    held: dict[str, Any] = {}

    def cut_off() -> None:
        late.set()
        sock = held.get("sock") or conn.sock
        if sock is not None:
            try:
                sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass  # closed already (the answer came, or the tool hung up): there is nothing left to cut off

    timer = threading.Timer(timeout, cut_off)
    timer.daemon = True
    timer.start()
    try:
        conn.connect()
        held["sock"] = conn.sock  # kept: http.client drops conn.sock once an answer will end with the connection
        # Before anything is sent on it.
        if account and HAS_TABLES:
            check_port_owner(conn.sock, uid=account_uid(account))
        else:
            check_port_owner(conn.sock)
        if way is not None:
            headers = way(private_connection(conn.sock))
        if late.is_set():
            cut_off()
        conn.request(method, (u.path or "/") + (f"?{u.query}" if u.query else ""), body=body, headers=headers)
        r = conn.getresponse()
        status, raw = r.status, r.read(most + 1)
        if r.length and len(raw) <= most:  # it said how long and stopped short: half an answer
            raise http.client.IncompleteRead(raw, r.length)
    except PluginError:
        raise
    except (OSError, http.client.HTTPException, ValueError) as e:
        # The socket's own timeout can fire a moment before the whole-call deadline does: both mean too slow, not
        # "did not answer" (a slow tool read as down now and then).
        slow = late.is_set() or isinstance(e, TimeoutError)
        raise PluginError(502, TOO_SLOW if slow else "it did not answer") from e
    finally:
        timer.cancel()
        conn.close()
    if late.is_set():  # cut off part-way through an answer with no length: what came is not the whole answer
        raise PluginError(502, TOO_SLOW)
    return status, r.getheaders(), raw


class Caller:
    """Makes the calls for every plug-in: the person header, JSON in and out, plain errors."""

    def __init__(self, transport: Transport | None = None, timeout: float | None = None,
                 clock: Callable[[], float] = time.time) -> None:
        self.team_role = TEAM_ROLE  # the default; the console sets its own (TIDEWATER_CONSOLE_TEAM_ROLE, app.py)
        # A person's role for a tool, by its id ("" for none), asked at every call; the console sets it when live (app.py).
        self.tool_role: Callable[[dict[str, Any], str], str] | None = None
        # Told (tool, on) once a tool was turned on or off, so that its lists go on at once (unused.py, changed). Set by app.py.
        self.turned: Callable[[str, bool], None] | None = None
        self.transport = transport or http_transport
        self.timeout = timeout if timeout is not None else float(os.environ.get("TIDEWATER_CONSOLE_PLUGIN_TIMEOUT", "5") or 5)
        self.clock = clock

    def fetch_manifest(self, reg: dict[str, Any]) -> Any:
        """The manifest (an open address: no person needed)."""
        return self._call(reg, "GET", reg["manifest"], None, None)

    def call(self, reg: dict[str, Any], method: str, path: str, person: dict[str, Any] | None,
             body: Any = None, query: dict[str, str] | list[tuple[str, str]] | None = None, timeout: float | None = None,
             headers: dict[str, str] | None = None, end_user: AwsIdentity | None = None) -> Any:
        """path: a /v1/ address the console chose (never one a browser typed). timeout: this call's own (a chat send).
        body: sent as JSON; bytes (one piece of a file) are sent as they are. headers: the console's own extra ones.
        end_user: files in End user services, for somebody who may have no role here: who they are in AWS, for the note, as the tool compares it
        with the AWS sign-in it is handed."""
        if not plain_address(path):
            raise PluginError(400, "not a plug-in address")
        if unquote(path.split("?", 1)[0]).rstrip("/") in OWN_PATHS:
            raise PluginError(404, REFUSALS[404])  # every name a tool knows: for the console itself, below
        if query:
            path += "?" + urlencode(query)
        turns = method == "POST" and self.turned is not None and path in TURNS_ON + TURNS_OFF
        try:
            doc = self._call(reg, method, path, person, body, timeout, headers, aws=end_user, user_self_service_on=end_user is not None)
        except PluginError as e:
            if turns and self.turned and e.status >= 500:  # no refusal: it may have gone through and the answer was lost
                self.turned(reg["id"], path in TURNS_ON)
            raise
        if turns and self.turned:
            self.turned(reg["id"], path in TURNS_ON)
        return doc

    def end_user_services(self, reg: dict[str, Any], person: dict[str, Any], aws: AwsIdentity, again: bool = False,
                  on: bool = False) -> Any:
        """What this person can use, from one tool: the only call that says who they are in AWS. again: Refresh was pressed.
        on: the owner's switch is on; the tool is told so, as the console team is answered while it is off too.
        A tool from before the new name says 404 to the new address, and is then asked at the old one with the same note."""
        if not reg.get("token_file"):
            raise PluginError(502, "it has no token file, so it cannot be told who is asking")
        def ask(path: str) -> Any:
            return self._call(reg, "GET", path + ("?again=1" if again else ""), person, None, aws=aws, user_self_service_on=on)
        try:
            return ask(END_USER_SERVICES)
        except PluginError as e:
            if e.status != 404:
                raise
        return ask(OLD_SELF_SERVICE)

    def unused(self, reg: dict[str, Any], person: dict[str, Any], lists: Any = None, timeout: float | None = None,
               list_key: str | None = None, told: Callable[[bool], None] | None = None) -> Any:
        """GET /v1/unused of a tool; with lists, POST them to the Costs tool. list_key: the key for the lists' fingerprints, in the
        signed note of this call and no other, and only on a private connection; told hears whether it was one. For the console's own timer only
        (plugins/unused.py): no route may use it, and call() refuses the address (tests/test_unused.py holds both)."""
        return self._call(reg, "GET" if lists is None else "POST", UNUSED_PATH, person, lists, timeout, list_key=list_key, told=told)

    def worked_out(self, reg: dict[str, Any], person: dict[str, Any], path: str = FROM_TOOLS_PATH, body: Any = None, timeout: float | None = None) -> Any:
        """GET one of WORKED_OUT of its tool; with a body, POST it to the Costs tool. For the console's own timer only
        (plugins/unused.py), like unused above (tests/test_from_tools.py)."""
        return self._call(reg, "GET" if body is None else "POST", path, person, body, timeout)

    def private(self, reg: dict[str, Any]) -> bool:
        """Whether a connection to this tool is private, by making one: its open manifest is asked for, with no note and no key."""
        seen: list[bool] = []
        self._call(reg, "GET", reg["manifest"], None, None, told=seen.append)
        return seen == [True]

    def catalog(self, reg: dict[str, Any], person: dict[str, Any], after: str | int | None = None, body: Any = None,
                timeout: float | None = None) -> Any:
        """GET /v1/catalog of a tool, one part, the one after `after`; with a body, POST it to the Catalog tool. For the
        console's own timer only (plugins/catalog_lists.py), like unused above (tests/test_catalog_lists.py)."""
        path = CATALOG_PATH + ("" if after is None else "?" + urlencode({"after": after}))
        return self._call(reg, "GET" if body is None else "POST", path, person, body, timeout)

    def needs_alone(self, reg: dict[str, Any]) -> Any:
        """GET /v1/needs for the console itself, with a header that can read that and nothing else (sign_alone). For Tell me's own timer
        only (tell_me.py), and only of a tool whose manifest has needs_you."""
        headers = {PERSON_HEADER: sign_alone(read_token(reg["token_file"]), reg["id"], self.clock())} if reg.get("token_file") else None
        return self._call(reg, "GET", "/v1/needs", None, None, extra=headers)

    def note_for(self, person: dict[str, Any], tool: str, may_have_none: bool = False) -> tuple[list[str], bool]:
        """What the signed note says of this person to this tool: roles and team (contract section 5). may_have_none: for End user services
        alone and only while it is on, the page of somebody with no role; the tool is then told of no role."""
        if is_admin(person, tool, self.team_role, self.tool_role):
            return [ADMIN] if self.tool_role is not None else list(person["roles"]), True
        if may_have_none:
            return [], False
        raise PluginError(403, REFUSALS[403])  # also when it was taken away while the request was under way

    def _call(self, reg: dict[str, Any], method: str, path: str, person: dict[str, Any] | None, body: Any,
              timeout: float | None = None, extra: dict[str, str] | None = None, aws: AwsIdentity | None = None,
              user_self_service_on: bool = False, list_key: str | None = None, told: Callable[[bool], None] | None = None) -> Any:
        keyed: str | None = None  # the note with the list key in it: takes the plain one's place on a private connection only
        headers = {**(extra or {}), "Accept": "application/json", "User-Agent": "tidewater-console"}
        if AWS_SIGN_IN_HEADER in headers and (reg["id"] not in FILES_TOOLS or person is None or not reg.get("token_file")):
            raise PluginError(502, "it may not be given an AWS sign-in")
        if person is not None and reg.get("token_file"):
            roles, team = self.note_for(person, reg["id"], may_have_none=user_self_service_on)
            secret = read_token(reg["token_file"])
            # Told to the one tool that puts it in names, and never as an address: a bucket's name can be seen by others.
            short_name = str(person.get("short_name") or "") if reg["id"] in FILES_TOOLS else ""

            def note(key: str | None) -> str:
                return sign_person(secret, str(person["id"]), person.get("name", ""), roles, reg["id"], self.clock(), team=team,
                                   aws=aws, user_self_service_on=user_self_service_on, list_key=key,
                                   short_name=short_name)
            headers[PERSON_HEADER] = note(None)
            keyed = note(list_key) if list_key else None

        def way(private: bool) -> dict[str, str]:
            if private and keyed:
                headers[PERSON_HEADER] = keyed
            if told is not None:
                told(private)
            return headers
        data = None
        if isinstance(body, bytes):
            data = body
            headers["Content-Type"] = "application/octet-stream"
        elif body is not None:
            # As letters and without spaces: escaped, a body under the console's own 1 MB grew up to six times on its way
            # and a tool with the same cap refused it.
            data = json.dumps(body, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode()
            headers["Content-Type"] = "application/json"
        try:
            own: dict[str, Any] = {"account": reg["account"]} if reg.get("account") else {}
            if keyed or told is not None:
                own["way"] = way
            status, raw = self.transport(method, reg["base_url"] + path, headers, data,
                                         self.timeout if timeout is None else timeout, **own)
        except PluginError:
            raise
        except Exception as e:  # noqa: BLE001
            raise PluginError(502, "it did not answer") from e
        if len(raw) > MAX_ANSWER:
            raise PluginError(502, "it answered with too much")
        ok = 200 <= status < 300
        try:
            doc = loads(raw)
        except ValueError as e:
            if ok:
                raise PluginError(502, "it did not answer with JSON") from e
            # A refusal or failure whose body is not JSON (a proxy's error page, a bare "Not Found"): still said in
            # plain words by its code (contract section 5); the page itself is not shown.
            doc = None
        if not ok:
            # A refusal's sentence is under "message" (contract v1); a tool's setup routes for Connect AWS say it under
            # "error", as the console's own answers do.
            message = (doc.get("message") or doc.get("error")) if isinstance(doc, dict) else None
            problems = doc.get("problems") if isinstance(doc, dict) else None
            # A tool, or a proxy in front of it, that quotes what it was sent (the console's signed header, a token, a
            # password someone typed) does not get it shown to a person: hidden before the words are cut to size.
            hidden = _hidden(headers)

            def hide(text: str) -> str:
                for value in hidden:
                    text = text.replace(value, logs.HIDDEN)
                return text

            def clean(text: str) -> str:
                return logs.scrub(hide(text))

            whole = clean(message.strip()) if isinstance(message, str) and message.strip() else None
            words = whole[:DETAILS_MAX] if whole else None
            ok_problems = ({clean(str(k)): clean(str(v)) for k, v in problems.items()} if isinstance(problems, dict) else None)
            # Its own refusals keep their status and its reason; a failure on its side is the console's 502. When the
            # tool sent a sentence a person can read ("AWS refused this: the tool's role is missing ..."), that is what
            # they read; a traceback or a proxy's error goes under Details and the
            # console says it in its own words. Any code outside 2xx that is not a refusal is such a failure: a redirect
            # (never followed) included, so a save answered with one is never shown as saved.
            if status == 401:
                raise PluginError(502, NOT_SIGNED, ok_problems, "HTTP 401" + (f": {words}" if words else ""))
            if status in REFUSALS:
                why = doc.get("reason") if isinstance(doc, dict) else None
                if AWS_SIGN_IN_HEADER in headers and isinstance(doc, dict) and doc.get("error") in (AWS_SIGN_IN, *UPLOAD_WAITS):
                    why = doc["error"]
                raise PluginError(status, words or REFUSALS[status], ok_problems, None if words else f"HTTP {status}",
                                  reason=why if isinstance(why, str) and REASON.fullmatch(why) else "",
                                  ways=ways_on(doc.get("ways"), hide, clean) if isinstance(doc, dict) else None,
                                  links=links_on(doc.get("links"), hide, clean) if isinstance(doc, dict) else None)
            said = own_sentence(whole, DETAILS_MAX) if status >= 400 else None
            if said:
                raise PluginError(502, said, ok_problems, f"HTTP {status}", its_side=True)
            raise PluginError(502, ON_ITS_SIDE, ok_problems, f"HTTP {status}" + (f": {words}" if words else ""), its_side=True)
        return doc


def plain_address(path: str) -> bool:
    """The last look at an address before it goes to a tool, whoever built it:
    under /v1/, printable ASCII only (a space, a line end or another letter is written as an escape by whoever built
    it), no backslash, no #, and before any ? no empty part, "." or "..": nothing a tool's own server could read as
    another address than the one the console checked."""
    if not isinstance(path, str) or not path.startswith("/v1/") or ".." in path or "\\" in path or "#" in path:
        return False
    if not all(33 <= ord(c) <= 126 for c in path):
        return False
    return all(s not in ("", ".") for s in path.split("?", 1)[0][len("/v1/"):].split("/"))


def odd_part(part: str) -> bool:
    """A part of an address a browser sent that is never passed to a tool: "." and ".." (another address once a
    server tidies it), a backslash (a slash to some servers), a control character (a line end, a NUL)."""
    return part in (".", "..") or "\\" in part or any(ord(c) < 32 or ord(c) == 127 for c in part)


def page_path(key: str) -> str:
    """A page address under /v1/pages/ from a key the browser sent: each part written as an escape where it is not a
    plain letter, so nothing in it is read as a slash, a query or a second address."""
    parts = [p for p in key.split("/") if p]
    if not parts or any(odd_part(p) for p in parts):
        raise PluginError(400, "not a page address")
    return "/v1/pages/" + "/".join(quote(p, safe="") for p in parts)
