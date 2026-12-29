"""tidewater-console channel stable|edge: the command against made-up sources files in
the test's own stand-in folder. Never the real /etc/apt, never real root (the command is told it is root and that the
stand-in's owner is the right one), and no network: the one read of dists/edge/InRelease is a stand-in here."""

from __future__ import annotations

import http.client
import os
import stat
import sys
import threading

import pytest

from tidewater_console import __main__ as entry, apt, channel as C, update_check as U

OURS = """Types: deb
URIs: https://apt.example.test
Suites: {suite}
Components: main
Architectures: amd64 arm64
Signed-By: /usr/share/keyrings/tidewater-archive-keyring.gpg
"""
ME = os.geteuid()


class Edge:
    """Stands in for the one network call: answers as told, and keeps every address it was asked."""

    def __init__(self, there=True):
        self.there, self.asked = there, []

    def __call__(self, address):
        self.asked.append(address)
        return self.there


def never(address):   # a test that must not reach the network call
    raise AssertionError("the network was asked: " + address)


@pytest.fixture
def box(tmp_path):
    """A stand-in for /etc/apt/sources.list.d, with our file as the guide writes it (Stable)."""
    folder = tmp_path / "etc" / "apt" / "sources.list.d"
    folder.mkdir(parents=True)
    folder.chmod(0o755)
    f = folder / C.NAME
    f.write_text(OURS.format(suite="stable"))
    f.chmod(0o644)
    assert str(tmp_path) in str(f) and not str(f).startswith("/etc/")
    return C.Place(str(folder), ME), f


def run(place, *words, euid=0, offered=never):
    said = []
    code = C.main(["channel", *words], place, euid, offered, said.append)
    return code, "\n".join(said)


# ------------------------------------------------------------------ the real places, and what the command may be given


def test_the_real_places_are_fixed_and_no_word_or_setting_moves_them():
    assert (C.Place().path, C.Place().owner) == ("/etc/apt/sources.list.d/tidewater.sources", 0)
    assert C.Place().path == str(apt.Places().sources)
    assert C.KEY == "/usr/share/keyrings/tidewater-archive-keyring.gpg"
    assert C.UPDATE == apt.UPDATE
    # Nothing but the standard library is loaded by the module, and it reads nothing from the environment.
    source = open(C.__file__, encoding="utf-8").read()
    assert "os.environ" not in source and "getenv" not in source and "subprocess" not in source and "os.system" not in source
    assert "from ." not in source and "import tidewater" not in source


@pytest.mark.parametrize("words", [["nightly"], ["Edge"], ["edge", "now"], ["--file", "/etc/passwd"], ["/etc/passwd"],
                                   ["edge", "--force"], [""], ["stable\n"], ["-h"]])
def test_any_word_but_the_two_is_refused_before_anything_is_read(box, words):
    place, f = box
    before = f.read_bytes()
    code, said = run(place, *words)
    assert code == 2 and said == C.USAGE
    assert f.read_bytes() == before and os.listdir(place.folder) == [C.NAME]


# ------------------------------------------------------------------ saying which one


def test_alone_it_says_which_one_and_needs_no_root(box):
    place, f = box
    assert run(place, euid=1000) == (0, "This computer gets Stable versions of Tidewater.")
    f.write_text(OURS.format(suite="edge"))
    assert run(place, euid=1000) == (0, "This computer gets Edge versions of Tidewater.")


# ------------------------------------------------------------------ switching


def test_to_edge_changes_only_the_suites_word_and_keeps_owner_and_mode(box):
    place, f = box
    f.chmod(0o640)
    was = f.stat()
    edge = Edge()
    code, said = run(place, "edge", offered=edge)
    assert code == 0 and edge.asked == ["https://apt.example.test"]
    assert f.read_text() == OURS.format(suite="edge")
    now = f.stat()
    assert (now.st_uid, now.st_gid, stat.S_IMODE(now.st_mode)) == (was.st_uid, was.st_gid, 0o640)
    assert os.listdir(place.folder) == [C.NAME]           # nothing left beside it
    assert said.splitlines() == [
        "This computer now gets Edge versions of Tidewater.",
        f'Changed: one line of {f}, from "Suites: stable" to "Suites: edge". Nothing was installed.',
        "To bring them, run:", "  " + apt.UPDATE]


def test_it_writes_aside_and_renames_never_into_the_file(box, monkeypatch):
    place, f = box
    renamed = []
    real = os.rename

    def rename(src, dst, **kw):
        renamed.append((src, dst, os.listdir(place.folder), f.read_text()))
        return real(src, dst, **kw)
    monkeypatch.setattr(C.os, "rename", rename)
    assert run(place, "edge", offered=Edge())[0] == 0
    # At the rename the old file was still whole and the new text was complete beside it.
    assert [(r[0], r[1], sorted(r[2]), r[3]) for r in renamed] == [(C.ASIDE, C.NAME, [C.ASIDE, C.NAME], OURS.format(suite="stable"))]


def test_back_to_stable_asks_the_network_nothing(box):
    place, f = box
    f.write_text(OURS.format(suite="edge"))
    code, said = run(place, "stable")
    assert code == 0 and f.read_text() == OURS.format(suite="stable")
    assert "You keep the version you have until Stable catches up with it." in said and apt.UPDATE in said


def test_already_on_it_says_so_and_changes_nothing(box):
    place, f = box
    was = f.stat()
    assert run(place, "stable") == (0, "This computer already gets Stable versions of Tidewater. Nothing was changed.")
    f2 = f.stat()
    assert (f2.st_ino, f2.st_mtime_ns) == (was.st_ino, was.st_mtime_ns)
    f.write_text(OURS.format(suite="edge"))
    assert run(place, "edge") == (0, "This computer already gets Edge versions of Tidewater. Nothing was changed.")


def test_the_file_without_the_architectures_line_and_another_address_is_ours_too(box):
    place, f = box
    f.write_text("Types: deb\nURIs: http://repo.home.test:8080/tidewater/\nSuites: stable\nComponents: main\n"
                 "Signed-By: /usr/share/keyrings/tidewater-archive-keyring.gpg\n")
    edge = Edge()
    assert run(place, "edge", offered=edge)[0] == 0
    assert edge.asked == ["http://repo.home.test:8080/tidewater"]
    assert "Suites: edge\n" in f.read_text() and f.read_text().count("stable") == 0


def test_without_root_it_refuses_and_reads_nothing(box):
    place, f = box
    before = f.read_bytes()
    assert run(place, "edge", euid=1000) == (1, "Changing this needs root. Run: sudo tidewater-console channel edge")
    assert f.read_bytes() == before
    if ME != 0:   # and with the real answer of this test's own user, who is not root
        assert C.main(["channel", "edge"], place, None, never, lambda s: None) == 1


@pytest.mark.parametrize("there, words", [
    (False, "Edge isn't offered from where this computer gets Tidewater. Nothing was changed."),
    (None, "Could not reach apt.example.test to see whether Edge is offered there. Nothing was changed.")])
def test_edge_that_is_not_offered_or_cannot_be_asked_changes_nothing(box, there, words):
    place, f = box
    was = f.stat()
    assert run(place, "edge", offered=Edge(there)) == (1, words)
    assert f.read_text() == OURS.format(suite="stable") and f.stat().st_ino == was.st_ino
    assert os.listdir(place.folder) == [C.NAME]


# ------------------------------------------------------------------ files that are not ours to change

S = OURS.format(suite="stable")
EDITED = {
    "two Suites lines": S + "Suites: edge\n",
    "two words after Suites": OURS.format(suite="stable edge"),
    "another channel": OURS.format(suite="nightly"),
    "a comment": "# mine\n" + S,
    "a second block": S + "\n" + OURS.format(suite="edge"),
    "a blank line at the end": S + "\n",
    "no newline at the end": S.rstrip("\n"),
    "a line carried on": S.replace("Components: main", "Components: main\n contrib"),
    "another component": S.replace("main", "main contrib"),
    "another key file": S.replace("tidewater-archive-keyring", "other"),
    "no key file": S.split("Signed-By")[0],
    "an option of their own": S + "Trusted: yes\n",
    "another type": S.replace("Types: deb", "Types: deb deb-src"),
    "another architecture": S.replace("arm64", "i386"),
    "two addresses": S.replace("https://apt.example.test", "https://apt.example.test https://b.example.test"),
    "a file address": S.replace("https://apt.example.test", "file:/repo"),
    "a name and password in the address": S.replace("https://", "https://me:pw@"),
    "a question in the address": S.replace(".test", ".test/?x=1"),
    "dots in the address": S.replace(".test", ".test/a/../b"),
    "the old one-line format": "deb https://apt.example.test stable main\n",
    "Windows line ends": S.replace("\n", "\r\n"),
    "a space after the word": S.replace("Suites: stable", "Suites: stable "),
    "two spaces": S.replace("Suites: stable", "Suites:  stable"),
    "other letters": S.replace("main", "ma" + chr(239) + "n"),
    "empty": "",
    "far too long": S + "X-Note: " + "x" * 5000 + "\n",
}


@pytest.mark.parametrize("what", sorted(EDITED))
@pytest.mark.parametrize("to", ["edge", "stable"])
def test_a_file_that_is_not_as_the_guide_writes_it_is_refused_and_left_alone(box, what, to):
    place, f = box
    f.write_bytes(EDITED[what].encode("utf-8"))
    was = f.stat()
    code, said = run(place, to)
    assert code == 1 and "\n" not in said
    assert "not written the way the install guide writes it" in said and str(f) in said
    assert f.read_bytes() == EDITED[what].encode("utf-8")
    assert (f.stat().st_ino, f.stat().st_mtime_ns) == (was.st_ino, was.st_mtime_ns)
    assert os.listdir(place.folder) == [C.NAME]
    assert run(place, euid=1000)[0] == 1     # and it is not said to be Stable or Edge
    assert apt.channel(apt.Places(sources=f)) is None


def test_a_missing_file_or_folder(box, tmp_path):
    place, f = box
    f.unlink()
    for words in ([], ["edge"], ["stable"]):
        assert run(place, *words) == (1, f"This computer does not get Tidewater with apt: there is no file {f}.")
    assert os.listdir(place.folder) == []    # and none was made
    gone = C.Place(str(tmp_path / "nothing"), ME)
    assert run(gone, "edge")[0] == 1 and not (tmp_path / "nothing").exists()


def test_a_link_is_never_followed_or_replaced(box, tmp_path):
    place, f = box
    real = tmp_path / "elsewhere.sources"
    real.write_text(S)
    f.unlink()
    f.symlink_to(real)
    for words in (["edge"], ["stable"], []):
        code, said = run(place, *words)
        assert code == 1 and said == f"The file {f} is a link or cannot be read, so it was left as it is."
    assert f.is_symlink() and real.read_text() == S
    assert apt.channel(apt.Places(sources=f)) is None


def test_a_second_name_for_the_file_is_refused(box, tmp_path):
    place, f = box
    os.link(f, tmp_path / "second-name")
    code, said = run(place, "edge")
    assert code == 1 and "not a plain file that only root can change" in said
    assert (tmp_path / "second-name").read_text() == S


def test_a_folder_a_pipe_or_a_file_others_can_change_is_refused(box):
    place, f = box
    for mode in (0o664, 0o646, 0o4644):
        f.chmod(mode)
        code, said = run(place, "edge")
        assert code == 1 and "not a plain file that only root can change" in said
    f.unlink()
    os.mkfifo(f)                             # must not hang waiting for a writer
    assert run(place, "edge")[0] == 1
    f.unlink()
    f.mkdir()
    assert run(place, "edge")[0] == 1 and f.is_dir()


def test_a_file_or_folder_of_another_owner_is_refused(box):
    place, f = box
    other = C.Place(place.folder, ME + 1)    # the stand-in is then "someone else's"
    code, said = run(other, "edge")
    assert code == 1 and "can be changed by others than root" in said
    assert f.read_text() == S


def test_a_folder_others_can_write_to_or_a_link_to_a_folder_is_refused(box, tmp_path):
    place, f = box
    os.chmod(place.folder, 0o777)
    code, said = run(place, "edge")
    assert code == 1 and "can be changed by others than root" in said
    os.chmod(place.folder, 0o755)
    link = tmp_path / "link"
    link.symlink_to(place.folder)
    assert run(C.Place(str(link), ME), "edge")[0] == 1
    assert f.read_text() == S


def test_a_file_that_changes_while_edge_is_asked_about_is_left_alone(box):
    place, f = box

    def meddle(address):
        f.write_text(S + "Trusted: yes\n")
        return True
    code, said = run(place, "edge", offered=meddle)
    assert code == 1 and "changed while this ran" in said
    assert f.read_text().endswith("Trusted: yes\n") and os.listdir(place.folder) == [C.NAME]


def test_what_a_cut_short_run_left_aside_is_replaced_never_followed(box, tmp_path):
    place, f = box
    victim = tmp_path / "victim"
    victim.write_text("keep me")
    os.symlink(victim, os.path.join(place.folder, C.ASIDE))
    assert run(place, "edge", offered=Edge())[0] == 0
    assert victim.read_text() == "keep me" and f.read_text() == OURS.format(suite="edge")
    assert os.listdir(place.folder) == [C.NAME]


def test_a_write_that_fails_leaves_the_file_and_nothing_beside_it(box, monkeypatch):
    place, f = box

    def full(fd, data):
        raise OSError(28, "No space left on device")
    monkeypatch.setattr(C.os, "write", full)
    code, said = run(place, "edge", offered=Edge())
    assert (code, said) == (1, f"The file {f} could not be written, so it is as it was.")
    assert f.read_text() == S and os.listdir(place.folder) == [C.NAME]


# ------------------------------------------------------------------ the one network call (no network here)


class Answer:
    def __init__(self, status, body):
        self.status, self.body, self.asked = status, body, None

    def read(self, n):
        self.asked = n
        return self.body[:n]

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def opener(monkeypatch, result):
    """urllib's opener, replaced: what it was built with and asked, and no socket."""
    seen = {"handlers": [], "requests": []}

    class Fake:
        def add_handler(self, h):
            seen["handlers"].append(type(h).__name__)

        def open(self, request, timeout=None):
            seen["requests"].append((request.full_url, request.get_method(), dict(request.header_items()), timeout))
            if isinstance(result, BaseException):
                raise result
            return result
    monkeypatch.setattr(C.urllib.request, "OpenerDirector", Fake)
    return seen


def test_the_one_call_is_a_get_of_edges_inrelease_with_no_proxy_and_no_redirect(monkeypatch):
    answer = Answer(200, C.SIGNED + b"\nOrigin: made up\n")
    seen = opener(monkeypatch, answer)
    assert C.offered("https://apt.example.test") is True
    assert seen["requests"] == [("https://apt.example.test/dists/edge/InRelease", "GET", {"User-agent": "tidewater-console"}, C.WAIT)]
    # No proxy handler, no redirect handler, no file or ftp handler.
    assert sorted(seen["handlers"]) == ["HTTPDefaultErrorHandler", "HTTPErrorProcessor", "HTTPHandler", "HTTPSHandler"]
    assert answer.asked == C.ANSWER


def test_what_is_not_a_signed_list_or_not_there_is_not_edge(monkeypatch):
    import urllib.error
    opener(monkeypatch, Answer(200, b"<html>Not here</html>"))
    assert C.offered("https://apt.example.test") is False
    opener(monkeypatch, Answer(204, b""))
    assert C.offered("https://apt.example.test") is False
    for code in (404, 403, 302, 500):
        opener(monkeypatch, urllib.error.HTTPError("https://apt.example.test", code, "x", None, None))
        assert C.offered("https://apt.example.test") is False
    for error in (urllib.error.URLError("no route"), TimeoutError(), ConnectionResetError(), ValueError("odd"), http.client.BadStatusLine("odd")):
        opener(monkeypatch, error)
        assert C.offered("https://apt.example.test") is None


# ------------------------------------------------------------------ the entry point, and the page's reading


def test_the_console_command_reaches_it(monkeypatch, capsys):
    monkeypatch.setattr(sys, "argv", ["tidewater-console", "channel", "nightly"])   # refused before any file is read
    with pytest.raises(SystemExit) as stop:
        entry.main()
    assert stop.value.code == 2 and capsys.readouterr().out.strip() == C.USAGE


def test_the_page_reads_the_channel_as_strictly_and_at_every_look(box, tmp_path):
    place, f = box
    places = apt.Places(sources=f, stamp=tmp_path / "stamp", lists=tmp_path / "lists", dpkg=tmp_path / "dpkg")
    assert apt.channel(places) == "stable"
    u = U.Updates.__new__(U.Updates)   # only what apt_view reads
    u.lock, u.clock, u.places, u.sample = threading.RLock(), (lambda: 1_800_000_000.0), places, False
    u.apt_facts, u.apt_at, u.packages_at = {"state": "current", "channel": "stable"}, 1_800_000_000.0, None
    assert u.apt_view()["channel"] == "stable"
    assert run(place, "edge", offered=Edge())[0] == 0
    assert u.apt_view()["channel"] == "edge"          # at once, not after the ten minutes
    f.write_text(f.read_text() + "Trusted: yes\n")
    assert u.apt_view()["channel"] is None            # the page then shows no line
    assert u.apt_facts["channel"] == "stable"         # what was kept is not written into
