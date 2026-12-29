"""Settings > Tell me in a real console: off until a test went out, what is new once, quiet hours, limits, tries, and nothing secret anywhere.

Every mail server, Slack and Teams here is a stand-in on this machine; no name is looked up and no other address is connected to."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import socket
import socketserver
import ssl
import threading
import time
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from test_people import World, manifest, token
from tidewater_console import logs, tell_me, tell_send
from tidewater_console.plugins import client, registry
from tidewater_console.plugins.client import PERSON_HEADER
from tidewater_console.tell_send import NotSent

AT = "/api/v1/settings/tell-me"
NOON = datetime(2026, 12, 25, 12, 0, tzinfo=timezone.utc).timestamp()
PASSWORD = "made-up-pass-93"
HOOK = "https://hooks.slack.com/services/T00/B00/made-up-hook-word"
FLOW = "https://prod-1.westus.logic.azure.com:443/workflows/abc/triggers/manual/paths/invoke?sig=made-up-sig"
TYPED = {"to": "me@example.com", "from": "tidewater@example.com", "server": "mail.example.com", "port": "587", "user": "me@example.com", "pass": PASSWORD}
KIND = {"key": "budget-likely", "name": "Likely over budget", "one": "likely over budget", "many": "likely over budget"}
RISKY = {"key": "risky-change", "name": "A risky change was made", "one": "risky change", "many": "risky changes"}


# ------------------------------------------------------------ the sending itself, against stand-ins on this machine

@pytest.fixture(scope="module")
def certs(tmp_path_factory):
    folder, key = tmp_path_factory.mktemp("certs"), ec.generate_private_key(ec.SECP256R1())
    name, now = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "made up")]), datetime.now(timezone.utc)
    names = [x509.DNSName(n) for n in ("mail.example.com", "hooks.slack.com", "prod-1.westus.logic.azure.com")]
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(7)
            .not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=1))
            .add_extension(x509.SubjectAlternativeName(names), False).add_extension(x509.BasicConstraints(True, None), True).sign(key, hashes.SHA256()))
    (folder / "cert.pem").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    (folder / "key.pem").write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
    return folder


class Net:
    """The stand-in network: names as told, every connection to the one stand-in, and which addresses were connected to."""

    def __init__(self, monkeypatch, certs):
        self.names, self.asked, self.dialled, self.port = {}, [], [], 0
        self.server_tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.server_tls.load_cert_chain(certs / "cert.pem", certs / "key.pem")
        def look_up(host, port, *a, **k):
            self.asked.append(host)
            if host not in self.names:
                raise socket.gaierror("made up")
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in self.names[host]]

        def connect(address, timeout=None, *a, **k):
            self.dialled.append(address)
            sock = socket.socket()
            sock.settimeout(timeout)
            sock.connect(("127.0.0.1", self.port))
            return sock
        monkeypatch.setattr(tell_send.socket, "getaddrinfo", look_up)
        monkeypatch.setattr(tell_send.socket, "create_connection", connect)
        monkeypatch.setattr(tell_send, "tls", lambda: ssl.create_default_context(cafile=str(certs / "cert.pem")))
        self.servers = []

    def serve(self, handler):
        s = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
        s.daemon_threads = True
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.servers.append(s)
        self.port = s.server_address[1]


@pytest.fixture()
def net(monkeypatch, certs):
    n = Net(monkeypatch, certs)
    n.names = {"mail.example.com": ["93.184.215.14"], "hooks.slack.com": ["93.184.215.15"], "prod-1.westus.logic.azure.com": ["93.184.215.16"]}
    yield n
    for s in n.servers:
        s.shutdown()
        s.server_close()


def mail_server(net, *, starttls=True, whole=False, auth="235 ok", taken="250 ok", drop=False):
    said: list[str] = []

    class Mail(socketserver.StreamRequestHandler):
        def handle(self):
            sock, safe = self.request, whole
            if whole:
                sock = net.server_tls.wrap_socket(sock, server_side=True)
            f = sock.makefile("rwb", buffering=0)

            def say(x):
                f.write(x.encode() + b"\r\n")
            say("220 stand-in")
            while line := f.readline():
                text = line.decode().strip()
                said.append(("safe " if safe else "open ") + text)
                word = text.split(" ")[0].upper()
                if word == "EHLO":
                    say("250-stand-in")
                    if starttls and not safe:
                        say("250-STARTTLS")
                    say("250 AUTH PLAIN")
                elif word == "STARTTLS":
                    say("220 go")
                    sock = net.server_tls.wrap_socket(sock, server_side=True)
                    f, safe = sock.makefile("rwb", buffering=0), True
                elif word == "AUTH":
                    say(auth)
                elif word == "DATA":
                    say("354 go")
                    while (part := f.readline()) != b".\r\n":
                        said.append(part.decode().rstrip())
                    if drop:
                        sock.shutdown(socket.SHUT_RDWR)
                        return
                    say(taken)
                elif word == "QUIT":
                    say("221 bye")
                    return
                else:
                    say("250 ok")
    net.serve(Mail)
    return said


def place(**more):
    return {**{k: v for k, v in TYPED.items() if k != "pass"}, "home": False, "plain": False, **more}


@pytest.mark.parametrize("port", ["587", "465"])
def test_mail_goes_encrypted_to_the_address_that_was_looked_up_once(net, port):
    said = mail_server(net, whole=port == "465")
    tell_send.mail(place(port=port), PASSWORD, *tell_me.TEST)
    assert net.asked == ["mail.example.com"] and net.dialled == [("93.184.215.14", int(port))]
    assert any(x.startswith("safe AUTH PLAIN") for x in said) and not any(x.startswith("open AUTH") for x in said)
    assert "Subject: Tidewater: a test" in said and "This is a test from Tidewater." in said
    assert "ehlo [127.0.0.1]" in said[0].lower() and not any(socket.gethostname() in x for x in said if len(socket.gethostname()) > 4)


def test_without_encryption_only_after_a_yes(net):
    said = mail_server(net, starttls=False)
    with pytest.raises(NotSent) as e:
        tell_send.mail(place(), PASSWORD, "s", "b")
    assert e.value.why == "plain" and not any("AUTH" in x for x in said)
    tell_send.mail(place(plain=True), PASSWORD, "s", "b")
    assert any(x.startswith("open AUTH") for x in said)


def test_letters_of_any_language_arrive(net):
    said = mail_server(net)
    tell_send.mail(place(), PASSWORD, "Tidewater: Café", "Café: 1 thing")
    assert "Caf=C3=A9: 1 thing" in said and all(x.isascii() for x in said)


def test_a_yes_to_no_encryption_still_encrypts_where_it_can(net):
    said = mail_server(net)
    tell_send.mail(place(plain=True), PASSWORD, "s", "b")
    assert not any(x.startswith("open AUTH") for x in said)


@pytest.mark.parametrize("how, why, maybe", [({"auth": "535 no " + PASSWORD}, "password", False), ({"auth": "454 later"}, "busy", False),
                                            ({"taken": "550 no"}, "refused", False), ({"taken": "451 later"}, "busy", False), ({"drop": True}, "silent", True)])
def test_what_goes_wrong_is_one_word_and_never_the_servers_own(net, how, why, maybe):
    mail_server(net, **how)
    with pytest.raises(NotSent) as e:
        tell_send.mail(place(), PASSWORD, "s", "b")
    assert (e.value.why, e.value.maybe) == (why, maybe) and PASSWORD not in repr(vars(e.value)) and (e.value.__context__ is None or e.value.__suppress_context__)


def test_a_certificate_of_another_name_is_refused(net):
    net.names["other.example.com"] = ["93.184.215.14"]
    said = mail_server(net)
    with pytest.raises(NotSent) as e:
        tell_send.mail(place(server="other.example.com"), PASSWORD, "s", "b")
    assert e.value.why == "certificate" and not any("AUTH" in x for x in said)


@pytest.mark.parametrize("ip, is_", [
    ("93.184.215.14", "open"), ("2606:2800:21f::1", "open"), ("192.168.1.5", "home"), ("10.1.2.3", "home"), ("172.16.9.9", "home"), ("100.64.0.9", "home"),   # secret-check: made up
    ("fd00::5", "home"), ("::ffff:192.168.1.5", "home"), ("64:ff9b::c0a8:105", "home"), ("127.0.0.1", "never"), ("::1", "never"), ("::ffff:127.0.0.1", "never"),   # secret-check: made up
    ("169.254.169.254", "never"), ("64:ff9b::a9fe:a9fe", "never"), ("fe80::1", "never"), ("0.0.0.0", "never"), ("224.0.0.1", "never"), ("nonsense", "never"),
    ("fec0::5", "never"), ("5f00::1", "never"), ("::7f00:1", "never"), ("2002:7f00:1::", "never"), ("ff02::1", "never")])
def test_where_an_address_is(ip, is_):
    assert tell_send.where_is(ip) == is_


def test_the_home_network_only_on_purpose_and_never_for_a_channel(net):
    net.names["mail.example.com"] = net.names["hooks.slack.com"] = ["192.168.1.5"]   # secret-check: made up
    mail_server(net)
    with pytest.raises(NotSent) as e:
        tell_send.mail(place(), PASSWORD, "s", "b")
    assert e.value.why == "home" and not net.dialled
    tell_send.mail(place(home=True), PASSWORD, "s", "b")
    with pytest.raises(NotSent) as e:
        tell_send.channel("slack", HOOK, "b")
    assert e.value.why == "inside" and net.dialled == [("192.168.1.5", 587)]   # secret-check: made up
    net.names["mail.example.com"] = ["93.184.215.14", "127.0.0.1"]   # one that is not allowed refuses them all
    with pytest.raises(NotSent) as e:
        tell_send.mail(place(home=True), PASSWORD, "s", "b")
    assert e.value.why == "inside" and len(net.dialled) == 1


def test_a_yes_to_no_encryption_at_home_does_not_follow_the_name_to_the_internet(net):
    said = mail_server(net, starttls=False)
    net.names["mail.example.com"] = ["192.168.1.5"]   # secret-check: made up
    tell_send.mail(place(home=True, plain=True), PASSWORD, "s", "b")
    said.clear()
    net.names["mail.example.com"] = ["93.184.215.14"]
    with pytest.raises(NotSent) as e:
        tell_send.mail(place(home=True, plain=True), PASSWORD, "s", "b")
    assert e.value.why == "plain" and not any("AUTH" in x for x in said)


@pytest.mark.parametrize("form", ["127.1", "2130706433", "0x7f000001", "0177.0.0.1", "localhost"])
def test_odd_forms_of_this_computers_address_are_refused(form):
    with pytest.raises(NotSent) as e:   # the real look-up: these are read on this machine, no name server is asked
        tell_send.resolve(form, 587, True)
    assert e.value.why == "inside"


@pytest.mark.parametrize("which", ["465", "587", "slack"])
def test_a_side_that_only_dribbles_is_cut_off_while_it_is_being_encrypted(net, monkeypatch, which):
    monkeypatch.setattr(tell_send, "WHOLE_SECONDS", 0.5)

    class Drip(socketserver.StreamRequestHandler):
        def handle(self):
            try:
                if which == "587":
                    for answer in (b"220 x\r\n", b"250-x\r\n250 STARTTLS\r\n", b"220 go\r\n"):
                        self.wfile.write(answer)
                        self.rfile.readline()
                self.wfile.write(bytes([22, 3, 3, 64, 0]))   # the start of a long answer in TLS
                for _ in range(60):   # 6 seconds
                    self.wfile.write(bytes(1))
                    time.sleep(0.1)
            except OSError:
                pass
    net.serve(Drip)
    began = time.monotonic()
    with pytest.raises(NotSent) as e:
        if which == "slack":
            tell_send.channel("slack", HOOK, "b")
        else:
            tell_send.mail(place(port=which), PASSWORD, "s", "b")
    assert e.value.why == "silent" and time.monotonic() - began < 3


def web_server(net, status=200, more=b"", drop=False):
    got: list[tuple[str, dict]] = []

    class Web(socketserver.StreamRequestHandler):
        def handle(self):
            sock = net.server_tls.wrap_socket(self.request, server_side=True)
            f = sock.makefile("rwb", buffering=0)
            first, size = f.readline().decode().strip(), 0
            while (line := f.readline().strip()):
                if line.lower().startswith(b"content-length:"):
                    size = int(line.split(b":")[1])
            got.append((first, json.loads(f.read(size))))
            if drop:
                return
            f.write(b"HTTP/1.1 %d x\r\n" % status + more + b"Content-Length: 0\r\n\r\n")
    net.serve(Web)
    return got


def test_slack_and_teams_get_plain_words(net):
    got = web_server(net)
    tell_send.channel("slack", HOOK, "Lamps: 1 <!channel> & more")
    tell_send.channel("teams", FLOW, "One [link](https://example.com)\n\nTwo")
    assert got[0][0] == "POST /services/T00/B00/made-up-hook-word HTTP/1.1" and got[0][1]["text"] == "Lamps: 1 &lt;!channel&gt; &amp; more"
    blocks = got[1][1]["attachments"][0]["content"]["body"]
    assert "sig=made-up-sig" in got[1][0] and [b["text"] for b in blocks] == ["One \\[link\\]\\(https://example.com\\)", "Two"]
    assert net.dialled == [("93.184.215.15", 443), ("93.184.215.16", 443)]


@pytest.mark.parametrize("status, why", [(302, "address"), (404, "address"), (429, "busy"), (503, "busy")])
def test_a_channel_that_does_not_take_it(net, status, why):
    got = web_server(net, status, b"Location: https://hooks.slack.com/services/other\r\n")
    with pytest.raises(NotSent) as e:
        tell_send.channel("slack", HOOK, "b")
    assert (e.value.why, e.value.code) == (why, str(status)) and len(got) == 1   # no redirect is followed


def test_no_answer_from_a_channel_may_have_arrived(net):
    web_server(net, drop=True)
    with pytest.raises(NotSent) as e:
        tell_send.channel("slack", HOOK, "b")
    assert e.value.maybe


@pytest.mark.parametrize("which, address", [
    ("slack", HOOK.replace("https", "http")), ("slack", "https://example.com/services/x"), ("slack", HOOK.replace(".com", ".com.example.com")),
    ("slack", HOOK.replace("hooks", "me:x@hooks")), ("slack", HOOK.replace(".com/", ".com:8443/")), ("slack", "https://hooks.slack.com"), ("slack", HOOK + "#x"),
    ("slack", HOOK + "\r\nX: y"), ("slack", FLOW), ("teams", HOOK), ("teams", "https://logic.azure.com/x"), ("teams", "https://127.0.0.1/x"), ("teams", "https://[::1/x")])
def test_only_addresses_slack_and_teams_give_out(which, address):
    problem = tell_send.channel_problem(which, address)
    assert problem and address not in problem
    with pytest.raises(NotSent):
        tell_send.channel(which, address, "b")


# ------------------------------------------------------------ the console: setup, looking, telling

class Wire:
    """Takes the messages in place of a mail server or a channel."""

    def __init__(self, monkeypatch):
        self.got, self.fail = [], None
        monkeypatch.setattr(tell_send, "mail", lambda where, secret, subject, body: self._take("email", where["to"], secret, body))
        monkeypatch.setattr(tell_send, "channel", lambda which, secret, body: self._take(which, "", secret, body))

    def _take(self, which, to, secret, body):
        if self.fail is not None:
            raise self.fail
        self.got.append((which, to, secret, body))

    @property
    def last(self):
        return self.got[-1][3]


class Looks(World):
    """A console with two made-up tools, harbor (it knows Tell me) and garden (it doesn't), and a clock of its own."""

    def __init__(self, tmp_path, monkeypatch):
        super().__init__(tmp_path)
        self.items, self.asked_aws, self.asks, self.down = {}, False, [], False
        self.says = {"asks_aws": False, "kinds": [KIND, RISKY]}
        self.now = NOON
        self.tell = self.app.state.tell_me
        self.tell.clock = lambda: self.now
        plain = self.tool.__call__

        def answer(method, url, headers, body, timeout):
            u = urlsplit(url)
            pid = u.hostname.split(".")[0]
            if pid == "harbor" and u.path == "/v1/plugin.json":
                return 200, json.dumps({**manifest(pid), "needs_you": self.says}).encode()
            if u.path == "/v1/needs" and headers.get(PERSON_HEADER, "").startswith("v1-needs."):
                self.asks.append((method, pid, url, headers))
                if self.down:
                    raise client.PluginError(502, "it did not answer")
                return 200, json.dumps({"items": [{"id": i, "title": f"{i} is odd", "why": "By Sam, $5, account 1234-5678-9012", **({"kind": k} if k else {})}
                                                  for i, k in self.items.items()], "asked_aws": self.asked_aws, "read_at": None}).encode()
            return plain(method, url, headers, body, timeout)
        self.app.state.tell_me.caller.transport = answer
        self.app.state.plugins.plugins(force=True)
        self.wire = Wire(monkeypatch)
        self.admin = self.person("u-pat", "console-admins")

    def set_up(self, **choices):
        said = self.admin.post(AT + "/test", json={"place": "email", "typed": TYPED}).json()
        r = self.admin.put(AT, json={"on": True, "use": said["use"], "choices": {"place": "email", "kinds": ["harbor.budget-likely"], "quiet": False, **choices}})
        assert r.status_code == 200, r.text
        self.look(0)
        self.wire.got.clear()
        return r.json()

    def look(self, minutes=5):
        self.now += minutes * 60
        self.tell.look()
        return len(self.wire.got)


@pytest.fixture()
def w(tmp_path, monkeypatch):
    return Looks(tmp_path, monkeypatch)


def files(w):
    return sorted(p.name for p in w.tell.folder.iterdir() if p.name.startswith("tell-me"))


def test_only_the_team(w):
    reader = w.person("u-kim", "readers", let_in=False)   # refused at the sign-in, so not signed in here
    assert reader.get(AT).status_code == 401 and reader.post(AT + "/test", json={}).status_code == 401
    assert reader.put(AT, json={"on": True}).status_code == 401 and reader.get(AT + "/sent").status_code == 401


def test_off_until_a_test_went_out(w):
    doc = w.admin.get(AT).json()
    assert (doc["example"], doc["set"], doc["on"], doc["where"]) == (False, False, False, None)
    w.items = {"a": "budget-likely"}
    w.look()
    assert not w.asks and not w.wire.got and not files(w)   # nothing is asked, sent or kept
    for body in ({"on": True}, {"on": True, "use": "made-up"}, {"on": True, "choices": {"place": "slack"}}):
        assert w.admin.put(AT, json=body).json()["error"] == "Send a test first."
    said = w.admin.post(AT + "/test", json={"place": "email", "typed": TYPED}).json()
    assert w.person("u-lee", "console-admins").put(AT, json={"on": True, "use": said["use"]}).status_code == 422   # somebody else's test
    assert "tell-me-place.json" not in files(w) and not w.admin.get(AT).json()["on"]
    assert w.wire.got[0][3] == tell_me.TEST[1]


def test_a_test_that_fails_turns_nothing_on(w):
    w.wire.fail = NotSent("password", "535")
    said = w.admin.post(AT + "/test", json={"place": "email", "typed": TYPED}).json()
    assert said == {"took": False, "why": "Your mail server did not accept the password.", "why_key": "password", "code": "535"}
    assert w.admin.get(AT + "/sent").json()["total"] == 0


@pytest.mark.parametrize("bad", [{"to": "me"}, {"to": "a@example.com\r\nBcc: b@example.com"}, {"to": "a@example.com, b@example.com"}, {"from": ""}, {"server": "a b"},
                                 {"server": "mail.example.com:25"}, {"port": "25"}, {"user": ""}, {"pass": ""}, {"pass": "a\nb"}])
def test_what_is_typed_wrong_is_refused_without_being_repeated(w, bad):
    r = w.admin.post(AT + "/test", json={"place": "email", "typed": {**TYPED, **bad}})
    assert r.status_code == 422 and not w.wire.got
    assert all(not v or len(v) < 3 or v not in r.json()["error"] for v in bad.values())


def test_the_password_and_the_channel_are_nowhere_but_in_their_file(w, caplog):
    caplog.set_level(logging.DEBUG)
    w.set_up()
    answers = [w.admin.get(AT + p).text for p in ("", "/kinds", "/sent")]
    said = w.admin.post(AT + "/test", json={"place": "slack", "typed": {"slack": HOOK}})
    answers += [said.text, w.admin.put(AT, json={"choices": {"place": "slack"}, "use": said.json()["use"]}).text]
    w.wire.fail = NotSent("address", "404")
    w.items = {"a": "budget-likely"}
    w.look()
    answers += [w.admin.get(AT).text, w.admin.get(AT + "/sent").text, w.admin.post(AT + "/test", json={}).text]
    for secret in (PASSWORD, "made-up-hook-word"):
        assert not any(secret in a for a in answers) and secret not in caplog.text
        assert secret not in (w.tell.path.read_text() + w.tell.sent_path.read_text())
    assert "me@example.com" not in caplog.text and "u-pat" not in caplog.text and "Tell me: on" in caplog.text
    assert all((w.tell.folder / f).stat().st_mode & 0o777 == 0o600 for f in files(w))
    assert HOOK in w.tell.place_path.read_text() and PASSWORD not in w.tell.place_path.read_text()   # the one before is gone
    assert w.admin.get(AT).json()["changed"]["by"]


def test_only_what_is_new_is_told_and_only_once(w, tmp_path):
    w.items = {"old": "budget-likely"}
    w.set_up()
    assert w.look() == 0                                      # there already when it was turned on
    w.items = {"old": "budget-likely", "new": "budget-likely", "else": "risky-change", "bare": None}
    assert w.look() == 1
    assert w.wire.last == "1 thing needs you.\n\nHarbor: 1 likely over budget\n\nOpen Tidewater on your computer to see more."
    assert w.look(65) == 1 and w.look(65) == 1                # not again and again
    again = tell_me.TellMe(w.tell.folder, w.tell.registry, w.tell.caller, w.tell.clock)   # a restart, or a second console
    again.look()
    assert len(w.wire.got) == 1
    assert w.admin.put(AT + "/kinds/harbor.risky-change", json={"on": True}).json()["choices"]["kinds"] == ["harbor.budget-likely", "harbor.risky-change"]
    assert w.look(65) == 1                                    # picked later: what was there already is not told
    w.items = {"old": "budget-likely"}
    w.look()
    w.items["new"] = "budget-likely"
    assert w.look(65) == 1                                    # away for a moment is not new


def test_the_header_opens_one_address_and_names_nobody(w):
    w.set_up()
    w.items = {}
    w.look()
    method, pid, url, headers = w.asks[-1]
    assert (method, url) == ("GET", "http://harbor.test/v1/needs") and {p for _, p, _, _ in w.asks} == {"harbor"}   # garden doesn't know it
    form, body, sig = headers[PERSON_HEADER].split(".")
    assert form == "v1-needs"
    payload = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    assert set(payload) == {"aud", "exp", "iat", "sub"} and (payload["sub"], payload["aud"], payload["exp"] - payload["iat"]) == ("console", "harbor", 120)
    want = hmac.new(token("harbor").encode(), f"v1-needs.{body}".encode(), hashlib.sha256).digest()
    assert base64.urlsafe_b64encode(want).rstrip(b"=").decode() == sig


def test_a_tool_that_would_ask_aws_is_asked_no_more_often_than_it_reads(w):
    w.set_up()
    w.asked_aws, before = True, len(w.asks)
    w.look()
    w.look(60)
    assert len(w.asks) == before + 1
    w.look(24 * 60)
    assert len(w.asks) == before + 2


def test_the_page_is_told_which_tools_read_aws_and_how_often(w):
    assert w.admin.get(AT).json()["reads"] == []                 # harbor answers from what it has, garden doesn't know Tell me
    for minutes in (60, 1440):
        w.says = {"asks_aws": True, "every_minutes": minutes, "kinds": [KIND]}
        w.app.state.plugins.plugins(force=True)
        assert w.admin.get(AT).json()["reads"] == [{"id": "harbor", "tool": "Harbor", "every_minutes": minutes}]
    w.says = {"asks_aws": True, "every_minutes": 5, "kinds": [KIND]}   # not a rhythm the console takes: it is not asked, so not named
    w.app.state.plugins.plugins(force=True)
    assert w.admin.get(AT).json()["reads"] == []


def test_what_a_tool_says_for_it_is_checked():
    assert registry.needs_you({"asks_aws": True, "kinds": []}) is None and registry.needs_you({"asks_aws": True, "kinds": [], "every_minutes": 5}) is None
    assert registry.needs_you({"asks_aws": True, "kinds": [], "every_minutes": 60})["every_minutes"] == 60
    assert registry.needs_you({"asks_aws": False, "kinds": [{"key": "a.b", "name": "x"}, {"key": "ok", "name": "Fine"}, 7]})["kinds"] == [
        {"key": "ok", "name": "Fine", "one": "Fine", "many": "Fine"}]


def test_names_and_amounts_only_when_picked_and_never_an_account_number(w):
    w.set_up(things=True)
    w.items = {"garden": "budget-likely"}
    w.look()
    assert "Harbor: 1 likely over budget (garden is odd)" in w.wire.last and "Sam" not in w.wire.last
    w.admin.put(AT, json={"choices": {"people": True, "money": True}})
    w.items["maps"] = "budget-likely"
    w.look(65)
    assert "(maps is odd: By Sam, $5, account (number removed))" in w.wire.last
    assert w.admin.get(AT + "/sent").json()["rows"][0]["parts"][0]["words"] in w.wire.last   # the list says it word for word


@pytest.mark.parametrize("bad", ["https://evil.example/a?b", "HTTP://evil.example", "www.evil.example", "evil.example/login", "evil.example:8443/x", "mailto:a@example.com",
                                 "slack://open", "javascript://x"])
def test_a_tools_words_bring_no_link(bad):
    item = {"tool_name": f"Lamps {bad}", "kind": "k", "one": f"see {bad}", "many": "", "title": f"Open {bad} now", "why": bad}
    parts = tell_me.parts_of([item], {"things": True, "people": True, "money": True})
    assert parts == [{"tool": "Lamps (link removed)", "n": 1, "words": "see (link removed) (Open (link removed) now: (link removed))"}]


@pytest.mark.parametrize("why, words", [("By Sam.", "see it (Lamp is off: By Sam.)"), ("", "see it (Lamp is off)")])
def test_an_item_without_a_second_line_leaves_no_colon(why, words):
    item = {"tool_name": "Lamps", "kind": "k", "one": "see it", "many": "", "title": "Lamp is off", "why": tell_me._line(why or None, 240)}
    assert tell_me.parts_of([item], {"things": True, "people": True, "money": True})[0]["words"] == words


def test_names_that_are_no_link_stay():
    for name in ("s3://sales-data/2026/12/", "sales.orders", "v1.2/3", "arn:aws:s3:::sales/x", "and/or", "logs.2026"):
        assert tell_me._no_link(name) == name


def test_a_tools_words_bring_no_line_of_their_own():
    line = tell_me._line("a\r\nBcc: x@example.com\n\n" + chr(0x2028) + "b" + chr(0x202e) + "c" + chr(0) + "d", 160)
    assert line == "a Bcc: x@example.com b c d"


def test_a_tool_with_new_names_at_every_look_neither_fills_the_file_nor_floods(w, monkeypatch):
    monkeypatch.setattr(tell_me, "MAX_SEEN", 300)
    w.set_up(often="each")
    for n in range(6):
        w.items = {f"{n}-{i}": "budget-likely" for i in range(250)}
        w.look()
    d = w.tell.read()
    assert len(d["tools"]["harbor"]["seen"]) == 300 and len(d["pending"]) <= tell_me.MAX_ITEMS and len(w.wire.got) == 11
    seen = d["tools"]["harbor"]["seen"]
    assert all(hashlib.sha256(f"5-{i}".encode()).hexdigest()[:20] in seen for i in range(tell_me.MAX_ITEMS))   # what is there now is kept


def test_a_list_of_messages_that_grows_too_big_drops_its_oldest(w, monkeypatch):
    monkeypatch.setattr(tell_me, "MAX_SENT", 4000)
    for i in range(1, 60):
        w.tell._put_row({"id": i, "at": w.now, "test": True, "parts": [], "result": "sent", "why": ""})
        assert w.tell.rows()[-1]["id"] == i
    assert len(w.tell.rows()) > 10


def test_what_was_tried_is_forgotten_with_the_rest_or_after_half_an_hour(w):
    w.set_up()
    said = w.admin.post(AT + "/test", json={"place": "email", "typed": TYPED}).json()
    w.admin.put(AT, json={"forget": True})
    assert not w.tell._tried
    assert w.admin.put(AT, json={"on": True, "use": said["use"]}).json()["error"] == "Send a test first."
    w.admin.post(AT + "/test", json={"place": "email", "typed": TYPED})
    assert w.tell._tried
    w.look(31)
    assert not w.tell._tried


def test_the_consoles_own_header_is_hidden_in_a_log_line():
    head = client.sign_alone(token("harbor"), "harbor", NOON)
    assert head not in logs.scrub(f"sent {head} to it") and "[hidden]" in logs.scrub(f"sent {head} to it")


def test_an_hour_a_day_and_each(w):
    w.set_up()
    w.items = {"a": "budget-likely"}
    assert w.look() == 1
    w.items["b"] = w.items["c"] = "budget-likely"
    assert w.look() == 1 and w.look(56) == 2 and "2 things need you" in w.wire.last
    w.admin.put(AT, json={"choices": {"often": "each"}})
    w.look(61)
    w.items.update({f"n{i}": "budget-likely" for i in range(14)})
    assert w.look() == 2 + 11 and "4 things need you" in w.wire.last   # ten, then the rest together
    w.items["late"] = "budget-likely"
    assert w.look() == 13 and w.look(56) == 14
    w.admin.put(AT, json={"choices": {"often": "day", "at": 8}})
    w.items["d"] = "budget-likely"
    w.now = NOON + 86400 - 5 * 3600 - 300                              # the next day, 06:55
    assert w.look() == 14 and w.look(60) == 15 and w.look(30) == 15
    w.items["e"] = "budget-likely"
    assert w.look() == 15


def test_quiet_hours_and_what_comes_through(w):
    w.set_up(kinds=["harbor.budget-likely", "harbor.risky-change"], often="each", quiet=True, quiet_from=22, quiet_until=7, through=True)
    w.now = NOON + 11 * 3600
    w.look()
    w.items = {"a": "budget-likely", "b": "budget-likely", "r": "risky-change"}
    assert w.look() == 1 and "risky change" in w.wire.last
    for _ in range(3):
        w.look()
    assert len(w.wire.got) == 1
    w.now = NOON + 19 * 3600
    assert w.look() == 2 and "2 things need you" in w.wire.last        # what waited comes in one message


def test_done_meanwhile_is_not_told(w):
    w.set_up(quiet=True, quiet_from=11, quiet_until=14)
    w.items = {"a": "budget-likely", "b": "budget-likely"}
    w.look()
    del w.items["a"]
    assert w.look(125) == 1 and "1 thing needs you" in w.wire.last


def test_off_stops_at_once_and_on_starts_afresh(w):
    w.set_up()
    w.admin.put(AT, json={"on": False})
    before = len(w.asks)
    w.items = {"a": "budget-likely"}
    assert w.look() == 0 and len(w.asks) == before
    w.admin.put(AT, json={"on": True})
    assert w.look() == 0 and w.look(65) == 0
    w.items["b"] = "budget-likely"
    assert w.look() == 1


def test_off_while_the_tools_answer_sends_nothing(w):
    w.set_up()
    w.items = {"a": "budget-likely"}
    real = w.tell.caller.needs_alone

    def slow(reg):
        w.admin.put(AT, json={"on": False})
        return real(reg)
    w.tell.caller.needs_alone = slow
    assert w.look() == 0


def test_a_message_that_fails_is_tried_a_few_times_then_said(w):
    w.set_up()
    w.items, w.wire.fail = {"a": "budget-likely"}, NotSent("silent")
    w.look()
    assert w.admin.get(AT).json()["not_sent"] == 0 and w.admin.get(AT + "/sent").json()["rows"][0]["state"] == "trying"
    w.look()
    w.look()
    doc = w.admin.get(AT).json()
    assert (doc["not_sent"], doc["stopped"], doc["why"], doc["shows"]) == (1, False, "Your mail server did not answer.", "wrong")
    assert w.admin.get(AT + "/sent?show=bad").json()["total"] == 1
    w.items["b"], w.wire.fail = "budget-likely", None
    assert w.look() == 0 and w.look(56) == 1 and "2 things need you" in w.wire.last   # one an hour, then one message with what still needs somebody
    assert w.admin.get(AT).json()["not_sent"] == 0 and w.admin.get(AT + "/sent?show=bad").json()["total"] == 0


def test_a_refused_password_is_not_tried_again_until_somebody_looks(w):
    w.set_up()
    w.items, w.wire.fail = {"a": "budget-likely"}, NotSent("password", "535")
    w.look()
    assert w.admin.get(AT).json()["stopped"] is True
    w.wire.fail = None
    assert w.look(300) == 0
    said = w.admin.post(AT + "/test", json={"place": "email", "typed": TYPED}).json()
    w.admin.put(AT, json={"choices": {"place": "email"}, "use": said["use"]})
    assert w.look() == 2 and "likely over budget" in w.wire.last


def test_what_may_have_arrived_is_not_sent_again(w):
    w.set_up()
    w.items, w.wire.fail = {"a": "budget-likely"}, NotSent("silent", maybe=True)
    w.look()
    w.wire.fail = None
    assert w.look(65) == 0 and w.admin.get(AT + "/sent").json()["rows"][0]["state"] == "maybe"


def test_a_console_that_stops_while_sending_does_not_send_twice(w):
    w.set_up()
    w.items = {"a": "budget-likely"}
    real, w.tell._finish = w.tell._finish, lambda *a: None   # it stopped right after the message went out
    assert w.look() == 1
    w.tell._finish = real
    assert w.look(1) == 1 and w.look(65) == 1
    assert w.admin.get(AT + "/sent").json()["rows"][0]["state"] == "maybe" and w.tell.read()["out"] is None


def test_two_consoles_at_the_same_moment_send_one_message(w):
    w.set_up()
    w.items = {"a": "budget-likely"}
    w.now += 300
    two = [w.tell, *(tell_me.TellMe(w.tell.folder, w.tell.registry, w.tell.caller, w.tell.clock) for _ in range(3))]
    threads = [threading.Thread(target=t.look) for t in two]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(w.wire.got) == 1


def test_a_tool_that_stops_answering(w):
    w.set_up(kinds=["silent"])
    w.down = True
    assert w.look() == 0 and w.look() == 1 and "Tidewater: 1 tool stopped answering" in w.wire.last
    assert w.look(65) == 1
    listed = w.admin.get(AT + "/kinds").json()
    assert listed["silent_tool"] == "Harbor" and listed["silent_on"]


def test_the_list_holds_what_the_tools_here_say(w):
    rows = w.admin.get(AT + "/kinds").json()["rows"]
    assert [(r["id"], r["tool"], r["suggested"]) for r in rows] == [("harbor.budget-likely", "Harbor", True), ("harbor.risky-change", "Harbor", True),
                                                                    ("silent", "Tidewater", False), ("other", "Any tool", False)]
    assert w.admin.put(AT + "/kinds/silent", json={"on": True}).json()["error"] == "Set up Tell me first."
    assert w.admin.put(AT + "/kinds/nope", json={"on": True}).json()["error"] == "Tidewater doesn’t know that kind of message."
    w.set_up(kinds=["other"])
    w.items = {"bare": None, "odd": "newer-kind"}
    w.look()
    assert "Harbor: 2 other things" in w.wire.last


def test_forget_takes_the_place_away_and_keeps_the_messages(w):
    w.set_up()
    doc = w.admin.put(AT, json={"forget": True}).json()
    assert (doc["set"], doc["on"], doc["where"]) == (False, False, None) and "tell-me-place.json" not in files(w)
    assert "mail.example.com" not in w.tell.path.read_text() and w.admin.get(AT + "/sent?show=test").json()["total"] == 1


@pytest.mark.parametrize("damage", ["{", "[]", "{}", '{"v": 2}'])
def test_a_damaged_file_is_off_and_says_so_until_it_is_set_up_again(w, damage):
    assert w.admin.get(AT).json()["went_off"] is False   # no file yet is not a damaged one
    w.set_up()
    w.items = {"a": "budget-likely"}
    w.look()
    w.tell.path.write_text(damage)
    doc = w.admin.get(AT).json()
    assert (doc["on"], doc["set"], doc["went_off"]) == (False, False, True)
    w.items["b"] = "budget-likely"
    assert w.look() == 1
    assert w.admin.put(AT, json={"on": True}).json()["error"] == "Send a test first."
    said = w.admin.post(AT + "/test", json={"place": "email", "typed": TYPED}).json()
    assert w.admin.get(AT).json()["went_off"] is True   # a test alone mends nothing
    assert w.admin.get(AT + "/sent").json()["counts"]["all"] == 3   # and takes no other message's number
    doc = w.admin.put(AT, json={"on": True, "use": said["use"], "choices": {"place": "email"}}).json()
    assert (doc["on"], doc["went_off"]) == (True, False)


def test_a_damaged_file_and_left_off_deletes_where_to_send(w):
    w.set_up()
    w.tell.path.write_text("{")
    doc = w.admin.put(AT, json={"forget": True}).json()
    assert (doc["on"], doc["went_off"]) == (False, False) and "tell-me-place.json" not in files(w)


def test_names_and_amounts_that_were_not_picked_are_not_kept(w):
    def kept():
        return "".join((w.tell.folder / f).read_text() for f in files(w) if f != "tell-me-place.json")
    w.set_up()
    w.items, w.wire.fail = {"attic": "budget-likely", "maps": "risky-change"}, NotSent("silent")
    w.look()   # not sent, so it waits in the file
    assert len(w.tell.read()["pending"]) == 1 and not any(x in kept() for x in ("attic", "maps", "Sam", "$5"))
    w.admin.put(AT, json={"choices": {"things": True}})
    w.items["lamps"] = "budget-likely"
    w.look()
    assert "lamps is odd" in kept() and not any(x in kept() for x in ("attic", "maps", "Sam", "$5"))
    w.wire.fail = None
    w.look()
    assert "Harbor: 2 likely over budget (lamps is odd; and 1 more)" in w.wire.last


def test_names_that_are_no_longer_picked_leave_what_waits(w):
    w.set_up(things=True, people=True, money=True, often="day", at=23)
    w.items = {"attic": "budget-likely"}
    w.look()
    assert "attic is odd" in w.tell.path.read_text() and "Sam" in w.tell.path.read_text()
    w.admin.put(AT, json={"choices": {"people": False, "money": False}})
    assert "attic is odd" in w.tell.path.read_text() and "Sam" not in w.tell.path.read_text()
    w.admin.put(AT, json={"choices": {"things": False}})
    assert "attic" not in w.tell.path.read_text()


def test_many_tests_have_to_wait(w):
    for _ in range(10):
        assert w.admin.post(AT + "/test", json={"place": "email", "typed": TYPED}).json()["took"]
    assert w.admin.post(AT + "/test", json={"place": "email", "typed": TYPED}).json()["error"] == "Too many tests. Wait ten minutes."


def test_a_file_that_cannot_be_read_does_not_stop_every_later_test(w, monkeypatch):
    reads = iter([{"where": {"to": "me@example.com"}}])

    def read():
        try:
            return next(reads)
        except StopIteration:
            raise OSError("made up") from None
    monkeypatch.setattr(w.tell, "read", read)
    with pytest.raises(OSError):
        w.tell.test({}, {"id": "sam"})
    assert w.tell._one_test.acquire(blocking=False)
