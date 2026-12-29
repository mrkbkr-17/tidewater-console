"""The console's list key goes only to this same machine or over https with a checked certificate, told from the connection itself and
not from the address; anybody else's list goes without it, and Costs' page Not in use says so. Offline: this machine and made-up tools."""

from __future__ import annotations

import base64
import datetime
import http.server
import json
import socket
import ssl
import threading

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec

from test_list_key import Asks, brought, claims, keyed, world  # noqa: F401  (keyed and world are fixtures)
from test_no_role import ask
from tidewater_console.plugins import client
from tidewater_console.plugins.client import PERSON_HEADER, Caller, PluginError

KEY = "made-up-list-key-" + "k" * 26
CONSOLE = {"id": "console", "name": "Tidewater console", "roles": ["tidewater_admin"]}


# ------------------------------------------------------------ real connections, all on this machine

@pytest.fixture()
def serve(tmp_path):
    """serve(tls=False, to=None) -> (port, the notes it was sent). to: answers every call with a redirect to there."""
    servers = []

    def start(tls=False, to=None):
        notes = []

        class Tool(http.server.BaseHTTPRequestHandler):
            def do_GET(self):  # noqa: N802
                notes.append(claims({PERSON_HEADER: self.headers[PERSON_HEADER]}) if self.headers[PERSON_HEADER] else {})
                self.send_response(307 if to else 200)
                if to:
                    self.send_header("Location", to)
                self.send_header("Content-Length", "2")
                self.end_headers()
                self.wfile.write(b"{}")

            def log_message(self, *a):
                pass

        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Tool)
        if tls:
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(certificate(tmp_path))
            server.socket = context.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        servers.append(server)
        return server.server_address[1], notes
    yield start
    for server in servers:
        server.shutdown()
        server.server_close()


def certificate(folder):
    """A made-up certificate for harbor.test, with its key, in one file."""
    key, name = ec.generate_private_key(ec.SECP256R1()), x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "harbor.test")])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(1)
            .not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=1))
            .add_extension(x509.SubjectAlternativeName([x509.DNSName("harbor.test")]), critical=False)
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True).sign(key, hashes.SHA256()))
    path = folder / "harbor.pem"
    path.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
                     + cert.public_bytes(serialization.Encoding.PEM))
    return str(path)


@pytest.fixture()
def names(monkeypatch):
    """harbor.test leads to this machine."""
    real = socket.getaddrinfo
    monkeypatch.setattr(socket, "getaddrinfo", lambda host, *a, **k: real("127.0.0.1" if host == "harbor.test" else host, *a, **k))


@pytest.fixture()
def elsewhere(monkeypatch):
    """Every connection looks as if it ended on another machine."""
    monkeypatch.setattr(client, "_is_loopback", lambda ip: False)


def bring(tmp_path, address):
    token = tmp_path / "harbor.token"
    token.write_text("made-up-token-" + "h" * 40)
    token.chmod(0o600)
    told = []
    Caller(timeout=5).unused({"id": "harbor", "base_url": address, "token_file": str(token)}, CONSOLE, list_key=KEY, told=told.append)
    return told


def test_this_machine_gets_it_whatever_name_leads_there(serve, names, tmp_path):
    port, notes = serve()
    assert bring(tmp_path, f"http://127.0.0.1:{port}") == [True] and bring(tmp_path, f"http://harbor.test:{port}") == [True]
    assert [n["list_key"] for n in notes] == [KEY, KEY]


def test_a_local_name_that_leads_elsewhere_gets_none(serve, elsewhere, tmp_path):
    port, notes = serve()
    assert bring(tmp_path, f"http://localhost:{port}") == [False] and bring(tmp_path, f"http://127.0.0.1:{port}") == [False]
    assert len(notes) == 2 and all(n["sub"] == "console" and "list_key" not in n for n in notes)


def test_https_elsewhere_gets_it_with_a_checked_certificate_only(serve, names, elsewhere, tmp_path, monkeypatch):
    port, notes = serve(tls=True)
    with pytest.raises(PluginError):
        bring(tmp_path, f"https://harbor.test:{port}")  # nobody here trusts it
    assert notes == []
    monkeypatch.setenv("SSL_CERT_FILE", str(tmp_path / "harbor.pem"))
    assert bring(tmp_path, f"https://harbor.test:{port}") == [True] and notes[0]["list_key"] == KEY
    with pytest.raises(PluginError):
        bring(tmp_path, f"https://localhost:{port}")  # another name than the certificate's
    assert len(notes) == 1


def test_https_with_the_check_switched_off_gets_none(serve, names, elsewhere, tmp_path, monkeypatch):
    port, notes = serve(tls=True)
    monkeypatch.setattr(ssl, "_create_default_https_context", ssl._create_unverified_context)
    assert bring(tmp_path, f"https://harbor.test:{port}") == [False] and "list_key" not in notes[0]


def test_a_redirect_is_not_followed_so_it_carries_the_key_nowhere(serve, tmp_path):
    there, reached = serve()
    port, notes = serve(to=f"http://127.0.0.1:{there}/v1/unused")
    with pytest.raises(PluginError):
        bring(tmp_path, f"http://127.0.0.1:{port}")
    assert len(notes) == 1 and reached == []


def test_a_connection_that_cannot_be_told_counts_as_not_private():
    class Gone:
        def getpeername(self):
            raise OSError
    assert client.private_connection(Gone()) is False


# ------------------------------------------------------------ whole rounds, and what the page says

HARBOR = "Harbor is on another machine without https, so its list came without the key that protects account numbers."
BOTH = "Harbor and Orchard are on other machines without https, so their lists came without the key that protects account numbers."
COSTS = "Ledger is on another machine without https, so the tools' lists came without the key that protects account numbers."


def page(app, tools, role="tidewater_admin", key="idle", sent=None):
    """What the browser gets in without_key on one of Costs' pages."""
    transport = app.state.unused.caller.transport

    def costs(method, url, headers, body, timeout, **more):
        if "/v1/pages/" in url:
            return 200, json.dumps({"contract": "costs-1", "screen": key, "data": None, **(sent or {})}).encode()
        doc = transport(method, url, headers, body, timeout, **more)
        if url == "http://ledger.test/v1/plugin.json":
            return 200, json.dumps({**json.loads(doc[1]), "tabs": [
                {"key": f"costs-{k}", "label": k, "page": {"kind": "list", "source": f"/v1/pages/{k}"}} for k in ("idle", "overview")]}).encode()
        return doc
    app.state.unused.caller.transport = costs
    try:
        app.state.plugins.plugins()
        r = ask(app, [role], "GET", f"/api/v1/plugins/ledger/pages/{key}")
        assert r.status_code == 200, r.text
        return r.json().get("without_key")
    finally:
        app.state.unused.caller.transport = transport


@pytest.mark.parametrize("away, without, said", [
    ((), set(), ""),
    (("harbor",), {"harbor"}, HARBOR),
    (("harbor", "orchard"), {"harbor", "orchard"}, BOTH),
    (("quarry",), {"quarry"}, ""),  # it has no list, so nothing came without the key
    (("ledger",), {"ledger", "harbor", "orchard", "quarry"}, COSTS),
    (("ledger", "harbor"), {"ledger", "harbor", "orchard", "quarry"}, COSTS)])
def test_a_round_with_a_mix(keyed, away, without, said):  # noqa: F811
    app, tools, path = keyed
    app.state.unused.caller.transport = Asks(tools, elsewhere=away)
    assert app.state.unused.round() is True
    got = brought(tools)
    assert {tool for (tool, _), key in got.items() if key is None} == without and len(got) == 4
    assert path.exists() == ("ledger" not in away)
    assert sorted(x["tool"] for x in tools.bodies()[0]["lists"]) == ["harbor", "orchard"]  # every list goes on all the same
    assert app.state.unused.words(lambda _: True) == said


def test_costs_that_moves_away_within_a_round_gets_none(keyed):  # noqa: F811
    app, tools, _ = keyed
    away = Asks(tools)

    def moves(method, url, headers, body, timeout, way=None):
        away.elsewhere = ("ledger",) if method == "POST" else ()
        return away(method, url, headers, body, timeout, way)
    app.state.unused.caller.transport = moves
    app.state.unused.round()
    assert brought(tools)[("ledger", "POST")] is None and app.state.unused.words(lambda _: True) == COSTS


def test_costs_that_does_not_answer_first_means_no_tool_is_asked(keyed):  # noqa: F811
    app, tools, _ = keyed
    asks = app.state.unused.caller.transport
    app.state.plugins.plugins()

    def silent(method, url, headers, body, timeout, way=None):
        if way is not None and "ledger" in url:
            raise PluginError(502, "it did not answer")
        return asks(method, url, headers, body, timeout, way)
    app.state.unused.caller.transport = silent
    assert app.state.unused.round() is False and tools.unused() == []


def test_the_page_says_it_on_not_in_use_only_and_no_longer_than_it_is_so(keyed):  # noqa: F811
    app, tools, _ = keyed
    app.state.unused.caller.transport = Asks(tools, elsewhere=("harbor",))
    app.state.unused.round()
    assert page(app, tools) == HARBOR and page(app, tools, key="overview") is None
    app.state.unused.caller.transport = Asks(tools)
    app.state.unused.round()
    assert page(app, tools) is None
    assert page(app, tools, sent={"without_key": "words of the tool's own"}) is None
