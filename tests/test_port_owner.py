"""A tool's port must be held by the console's own user, checked on the connection that is then used (security review
S1): another local user who takes a stopped tool's port never gets a signed call or a setup step's AWS credentials."""

from __future__ import annotations

import http.client
import http.server
import os
import socket
import threading

import pytest

from tidewater_console.plugins import client
from tidewater_console.plugins.client import PORT_TAKEN, Caller, PluginError, check_port_owner, http_transport


class Answer(http.server.BaseHTTPRequestHandler):
    seen: list[str] = []

    def do_GET(self) -> None:  # noqa: N802
        Answer.seen.append(self.path)
        body = b'{"ok": true}'
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a: object) -> None:
        pass


@pytest.fixture()
def tool():
    Answer.seen = []
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Answer)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    yield f"http://127.0.0.1:{server.server_address[1]}"
    server.shutdown()
    server.server_close()


def test_a_tool_of_the_consoles_own_user_answers(tool):
    assert http_transport("GET", tool + "/v1/x", {}, None, 5) == (200, b'{"ok": true}')
    reg = {"id": "buckets", "base_url": tool, "manifest": "/v1/plugin.json"}
    assert Caller().call(reg, "GET", "/v1/x", None) == {"ok": True}


def test_a_port_held_by_another_user_is_refused_before_anything_is_sent(tool, monkeypatch):
    monkeypatch.setattr(client, "OWNER_UID", os.geteuid() + 1)
    with pytest.raises(PluginError) as e:
        http_transport("GET", tool + "/v1/secret", {}, None, 5)
    assert e.value.status == 502 and e.value.plain == PORT_TAKEN
    assert Answer.seen == []  # the request was never sent on that connection
    reg = {"id": "buckets", "base_url": tool, "manifest": "/v1/plugin.json"}
    with pytest.raises(PluginError, match="another program holds this tool's port"):
        Caller().call(reg, "POST", "/v1/setup/aws-changes", {"id": "owner", "name": "O", "roles": []}, {"x": 1})


def test_a_port_owner_that_cannot_be_read_is_refused(tool, monkeypatch, tmp_path):
    monkeypatch.setattr(client, "PROC_NET", str(tmp_path))  # no tcp, no tcp6
    with pytest.raises(PluginError) as e:
        http_transport("GET", tool + "/v1/x", {}, None, 5)
    assert e.value.plain == PORT_TAKEN and Answer.seen == []


class FakeSock:
    def __init__(self, mine: tuple, peer: tuple) -> None:
        self.mine, self.peer = mine, peer

    def getsockname(self) -> tuple:
        return self.mine

    def getpeername(self) -> tuple:
        return self.peer


def table(rows: list[tuple[str, ...]]) -> str:
    """Rows as the kernel writes them: (local, remote, uid) and, when given, the state and the inode."""
    head = "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n"
    return head + "".join(f"   0: {a} {b} {more[0] if more else '01'} 00000000:00000000 00:00000000 00000000  {u}        0 "
                          f"{more[1] if more else '77'} 1\n" for a, b, u, *more in rows)


def test_the_row_of_this_connection_decides(tmp_path):
    sock = FakeSock(("127.0.0.1", 40000), ("127.0.0.1", 21101))
    here, there = client._proc_address("127.0.0.1", 40000), client._proc_address("127.0.0.1", 21101)
    (tmp_path / "tcp").write_text(table([(here, there, "1000"), (there, here, "1000")]))
    check_port_owner(sock, str(tmp_path), uid=1000)
    with pytest.raises(PluginError):
        check_port_owner(sock, str(tmp_path), uid=999)
    (tmp_path / "tcp").write_text(table([(there, here, "x")]))  # a uid that is not a number
    with pytest.raises(PluginError):
        check_port_owner(sock, str(tmp_path), uid=1000)
    (tmp_path / "tcp").write_text(table([(there, client._proc_address("127.0.0.1", 40001), "1000")]))  # another call's
    with pytest.raises(PluginError):
        check_port_owner(sock, str(tmp_path), uid=1000)


def test_a_tool_listening_on_both_families_is_found_by_its_mapped_address(tmp_path):
    sock = FakeSock(("127.0.0.1", 40000), ("127.0.0.1", 21101))
    there = client._proc_address("::ffff:127.0.0.1", 21101)
    here = client._proc_address("::ffff:127.0.0.1", 40000)
    (tmp_path / "tcp6").write_text(table([(there, here, "1000")]))
    check_port_owner(sock, str(tmp_path), uid=1000)
    six = FakeSock(("::ffff:127.0.0.1", 40000, 0, 0), ("::ffff:127.0.0.1", 21101, 0, 0))
    (tmp_path / "tcp6").write_text("")
    (tmp_path / "tcp").write_text(table([(client._proc_address("127.0.0.1", 21101),
                                          client._proc_address("127.0.0.1", 40000), "1000")]))
    check_port_owner(six, str(tmp_path), uid=1000)
    v6 = FakeSock(("::1", 40000, 0, 0), ("::1", 21101, 0, 0))
    (tmp_path / "tcp6").write_text(table([(client._proc_address("::1", 21101), client._proc_address("::1", 40000), "7")]))
    check_port_owner(v6, str(tmp_path), uid=7)


def test_a_tool_on_another_machine_is_not_checked_here(tmp_path):
    check_port_owner(FakeSock(("192.0.2.10", 40000), ("192.0.2.20", 21101)), str(tmp_path), uid=1)


@pytest.mark.skipif(not socket.has_ipv6, reason="no IPv6")
def test_the_real_table_has_this_connection_over_ipv6():
    class Six(http.server.ThreadingHTTPServer):
        address_family = socket.AF_INET6
    try:
        server = Six(("::1", 0), Answer)
    except OSError:
        pytest.skip("no ::1 here")
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        assert http_transport("GET", f"http://[::1]:{server.server_address[1]}/v1/x", {}, None, 5)[0] == 200
    finally:
        server.shutdown()
        server.server_close()


# ------------------------------------------------------------------ the second review

HERE, THERE = client._proc_address("127.0.0.1", 40000), client._proc_address("127.0.0.1", 21101)
NOWHERE = "00000000:0000"
SOCK = FakeSock(("127.0.0.1", 40000), ("127.0.0.1", 21101))


def allowed(folder, rows, sock=SOCK, name="tcp", uid=1000) -> bool:
    (folder / name).write_text(table(rows))
    try:
        check_port_owner(sock, str(folder), uid=uid)
    except PluginError as e:
        assert e.plain == PORT_TAKEN
        return False
    return True


def test_a_connection_not_picked_up_yet_belongs_to_whoever_listens(tmp_path):
    """On older kernels (seen on Debian 12's 6.1) its row says uid 0 and inode 0, whoever listens."""
    waiting = (THERE, HERE, "0", "01", "0")
    assert allowed(tmp_path, [(THERE, NOWHERE, "1000", "0A", "5"), waiting])
    assert not allowed(tmp_path, [(THERE, NOWHERE, "1001", "0A", "5"), waiting])
    assert not allowed(tmp_path, [waiting])  # nobody listens
    # Another port's listener, or a row that is not a listener's, says nothing.
    other = client._proc_address("127.0.0.1", 21102)
    assert not allowed(tmp_path, [(other, NOWHERE, "1000", "0A", "5"), waiting])
    assert not allowed(tmp_path, [(THERE, client._proc_address("127.0.0.1", 40001), "1000", "01", "5"), waiting])
    # Every listener on the port counts.
    assert not allowed(tmp_path, [(THERE, NOWHERE, "1000", "0A", "5"), (THERE, NOWHERE, "1001", "0A", "6"), waiting])


def test_a_console_run_by_root_is_not_fooled_by_uid_0_of_a_connection_not_picked_up(tmp_path):
    assert not allowed(tmp_path, [(THERE, NOWHERE, "1001", "0A", "5"), (THERE, HERE, "0", "01", "0")], uid=0)


def test_a_listener_on_every_address_counts_for_a_connection_not_picked_up(tmp_path):
    every = client._proc_address("0.0.0.0", 21101)
    assert allowed(tmp_path, [(every, NOWHERE, "1000", "0A", "5"), (THERE, HERE, "0", "01", "0")])
    (tmp_path / "tcp").write_text("")
    six, there, here = (client._proc_address(a, p) for a, p in (("::", 21101), ("::ffff:127.0.0.1", 21101),
                                                                ("::ffff:127.0.0.1", 40000)))
    assert allowed(tmp_path, [(six, NOWHERE, "1000", "0A", "5"), (there, here, "0", "01", "0")], name="tcp6")
    assert not allowed(tmp_path, [(six, NOWHERE, "1001", "0A", "5"), (there, here, "0", "01", "0")], name="tcp6")


def test_a_port_held_by_root_is_taken_as_the_tools(tmp_path):
    """Docker publishes a tool's port through a program of root's: every tool the install helper adds."""
    assert allowed(tmp_path, [(THERE, HERE, "0")])
    assert not allowed(tmp_path, [(THERE, HERE, "0"), (THERE, HERE, "1001")])


def test_a_listener_on_the_other_loopback_address_says_nothing(tmp_path):
    """Someone on ::1 while the tool is on 127.0.0.1, and the other way round."""
    v6 = client._proc_address("::1", 21101)
    (tmp_path / "tcp6").write_text(table([(v6, NOWHERE, "1001", "0A", "5")]))
    assert allowed(tmp_path, [(THERE, HERE, "1000")])
    assert allowed(tmp_path, [(THERE, NOWHERE, "1000", "0A", "5"), (THERE, HERE, "0", "01", "0")])
    six = FakeSock(("::1", 40000, 0, 0), ("::1", 21101, 0, 0))
    assert not allowed(tmp_path, [(THERE, NOWHERE, "1000", "0A", "5")], sock=six)


def test_this_machines_own_network_address_is_checked_too(tmp_path):
    own = FakeSock(("192.0.2.10", 40000), ("192.0.2.10", 21101))
    here, there = client._proc_address("192.0.2.10", 40000), client._proc_address("192.0.2.10", 21101)
    assert allowed(tmp_path, [(there, here, "1000")], sock=own)
    assert not allowed(tmp_path, [(there, here, "1001")], sock=own)
    assert allowed(tmp_path, [], sock=own)  # passed on by the kernel to a container: no program here holds it
    (tmp_path / "tcp").unlink()
    with pytest.raises(PluginError):  # nothing can be read
        check_port_owner(own, str(tmp_path), uid=1000)


def test_a_table_that_is_not_text_is_refused(tmp_path):
    (tmp_path / "tcp").write_bytes(b"head\n\xff\xfe\n")
    with pytest.raises(PluginError):
        check_port_owner(SOCK, str(tmp_path), uid=1000)


def test_where_there_are_no_tables_the_check_is_left_out(tool, monkeypatch, tmp_path):
    """macOS and Windows (a source install): said in docs/tool-steps.md."""
    monkeypatch.setattr(client, "HAS_TABLES", False)
    monkeypatch.setattr(client, "PROC_NET", str(tmp_path))
    monkeypatch.delattr(client.os, "geteuid")  # Windows has none
    assert http_transport("GET", tool + "/v1/x", {}, None, 5)[0] == 200


def test_a_busy_tool_that_has_not_picked_up_the_call_is_still_the_tool(monkeypatch):
    """The real table: connected, not accepted. Ours is taken; the same as another user is refused, nothing sent."""
    with socket.create_server(("127.0.0.1", 0)) as s:
        with socket.create_connection(s.getsockname()) as c:
            check_port_owner(c)
            monkeypatch.setattr(client, "OWNER_UID", os.geteuid() + 1)
            with pytest.raises(PluginError):
                check_port_owner(c)


def test_every_call_is_a_connection_of_its_own_checked_before_it_is_used(tool, monkeypatch):
    checked: list[int] = []
    real = client.check_port_owner

    def count(sock):
        assert len(Answer.seen) == len(checked)  # nothing of this call was sent yet
        checked.append(sock.getsockname()[1])
        real(sock)
    monkeypatch.setattr(client, "check_port_owner", count)
    for _ in range(3):
        http_transport("GET", tool + "/v1/x", {}, None, 5)
    assert len(checked) == 3 and len(Answer.seen) == 3


def test_a_checked_connection_that_is_lost_is_not_opened_again_unchecked(tool, monkeypatch):
    conns: list[http.client.HTTPConnection] = []

    class Kept(http.client.HTTPConnection):
        def connect(self) -> None:
            super().connect()
            conns.append(self)
    monkeypatch.setattr(client.http.client, "HTTPConnection", Kept)
    monkeypatch.setattr(client, "check_port_owner", lambda sock: conns[-1].close())
    with pytest.raises(PluginError) as e:
        http_transport("GET", tool + "/v1/x", {}, None, 5)
    assert e.value.plain == "it did not answer" and len(conns) == 1 and Answer.seen == []


# --- a tool that runs as a user of its own (`account` in its registration, tidewater-console-tools 4) ---------------


def test_a_tool_with_a_user_of_its_own_is_held_to_that_user(tool, monkeypatch):
    import pwd
    me, asked = pwd.getpwuid(os.geteuid()), []
    monkeypatch.setattr(pwd, "getpwnam", lambda name: asked.append(name) or me)
    monkeypatch.setattr(client, "OWNER_UID", os.geteuid() + 1)  # the console is somebody else
    reg = {"id": "catalog", "base_url": tool, "manifest": "/v1/plugin.json", "account": "tidewater-catalog"}
    assert Caller().call(reg, "GET", "/v1/x", None) == {"ok": True} and asked == ["tidewater-catalog"]
    with pytest.raises(PluginError, match=PORT_TAKEN):  # the same tool without the field: as before
        Caller().call({**reg, "account": None}, "GET", "/v1/x", None)


def test_the_consoles_own_user_does_not_pass_for_the_tools(tool, monkeypatch):
    import pwd

    class Other:
        pw_uid = os.geteuid() + 1
    monkeypatch.setattr(pwd, "getpwnam", lambda name: Other)
    reg = {"id": "catalog", "base_url": tool, "manifest": "/v1/plugin.json", "account": "tidewater-catalog"}
    with pytest.raises(PluginError, match=PORT_TAKEN):
        Caller().call(reg, "GET", "/v1/x", None)
    assert Answer.seen == []


def test_an_account_that_is_not_on_this_machine_is_refused(tool):
    reg = {"id": "catalog", "base_url": tool, "manifest": "/v1/plugin.json", "account": "tidewater-made-up-nobody"}
    with pytest.raises(PluginError, match=PORT_TAKEN):
        Caller().call(reg, "GET", "/v1/x", None)
    assert Answer.seen == []


def test_only_a_tool_with_an_account_hands_one_to_the_transport():
    got = []

    def transport(*args, **kw):
        got.append((len(args), kw))
        return 200, b"{}"
    reg = {"id": "buckets", "base_url": "http://127.0.0.1:1", "manifest": "/v1/plugin.json"}
    Caller(transport, timeout=1).call(reg, "GET", "/v1/x", None)
    Caller(transport, timeout=1).call({**reg, "account": "tidewater-catalog"}, "GET", "/v1/x", None)
    assert got == [(5, {}), (5, {"account": "tidewater-catalog"})]
