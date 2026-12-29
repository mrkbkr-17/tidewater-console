"""The signing key with a passphrase (releases/signing_key.py) and a build signed with it. Throwaway keys, typed in a made terminal."""

from __future__ import annotations

import os
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

import pytest
from made_terminal import Terminal
from test_apt_repo import A, ROOT, a_set, debs, names_list, throwaway_key  # noqa: F401

import signing_key as K   # test_apt_repo put releases/ on the path

pytestmark = pytest.mark.skipif(not all(map(shutil.which, ("aptly", "gpg", "gpgv", "dpkg-deb"))), reason="needs aptly, gpg, gpgv and dpkg-deb")
WORDS = "throwaway kite words"
KEY, REPO = str(ROOT / "releases/signing_key.py"), str(ROOT / "releases/apt_repo.py")
ASKED = "Passphrase of the signing key: "


@pytest.fixture
def work(tmp_path, monkeypatch):
    """Where the programs keep their temporary folders: empty again when they cleaned up."""
    folder = tmp_path / "work"
    folder.mkdir()
    monkeypatch.setenv("TMPDIR", str(folder))
    return folder


def make(folder, first=WORDS, second=WORDS):
    t = Terminal([sys.executable, KEY, "make", str(folder)])
    t.answer("New passphrase for the signing key: ", f"{first}\n")
    t.answer("The same passphrase again: ", f"{second}\n")
    return t.end(), t.said


@pytest.fixture
def key(tmp_path, work):
    code, said = make(tmp_path / "key")
    assert code == 0, said
    return tmp_path / "key" / K.SECRET_FILE


@pytest.fixture
def ready(debs):   # noqa: F811
    A.make_set(a_set(debs), debs)
    return debs


def build_line(debs, key, out, url="file:/repo"):   # noqa: F811
    return [sys.executable, REPO, "build", "--debs", str(debs), "--key", str(key), "--out", str(out), "--url", url]


def readable(path):
    try:
        return path.read_bytes()
    except OSError:   # it ended, or it hides its environment as gpg-agent does
        return b""


def processes(work):
    """The command line and environment of every process that has to do with the work folder: agents too, by their command line."""
    found = {int(p.name): readable(p / "cmdline") + readable(p / "environ") for p in Path("/proc").glob("[0-9]*")}
    return {pid: text for pid, text in found.items() if str(work).encode() in text and pid != os.getpid()}


def all_gone(work):
    end = time.monotonic() + 10
    while (left := processes(work)) and time.monotonic() < end:
        time.sleep(0.1)
    return not left and not list(work.iterdir())


def test_make_leaves_a_locked_key_and_its_revocation_and_prints_only_the_fingerprint(tmp_path, work, key):
    folder = key.parent
    assert folder.stat().st_mode & 0o777 == 0o700
    assert {p.name: p.stat().st_mode & 0o777 for p in folder.iterdir()} == {K.SECRET_FILE: 0o600, K.REVOKE_FILE: 0o600}
    with K.keyring(tmp_path / "look") as env:
        finger = K.load_key(key, env)
        assert K.is_locked(env)
        shown = subprocess.run(["gpg", "--with-colons", "--list-keys"], env={**os.environ, **env}, capture_output=True, text=True).stdout
    rows = [line.split(":") for line in shown.splitlines()]
    pub, uid = (next(r for r in rows if r[0] == kind) for kind in ("pub", "uid"))
    assert (pub[16], uid[9]) == ("ed25519", "Tidewater") and "e" not in pub[11].lower() and "sub" not in {r[0] for r in rows}
    assert finger in (folder / K.REVOKE_FILE).read_text()
    code, said = make(tmp_path / "second")
    lines = said.replace("\r", "").splitlines()
    assert code == 0 and lines[:2] == ["New passphrase for the signing key: ", "The same passphrase again: "]
    assert len(lines) == 3 and len(lines[2]) == 40 and lines[2] != finger
    assert all_gone(work)


def test_make_refuses(tmp_path, work, key):
    before = {p: p.read_bytes() for p in key.parent.iterdir()}
    done = subprocess.run([sys.executable, KEY, "make", str(key.parent)], capture_output=True, text=True, stdin=subprocess.DEVNULL)
    assert done.returncode == 1 and "is not an empty folder" in done.stderr
    assert before == {p: p.read_bytes() for p in key.parent.iterdir()}
    code, said = make(tmp_path / "other", second="something else")
    assert code == 1 and "the two passphrases are not the same" in said and not (tmp_path / "other").exists()


def test_check_opens_a_copy(tmp_path, work, key):
    copy = tmp_path / "stick.asc"
    copy.write_bytes(key.read_bytes())
    copy.chmod(0o644)   # as a USB stick shows it
    for typed, code, words in ((WORDS, 0, ""), ("something else", 1, "Refused: the passphrase is wrong")):
        t = Terminal([sys.executable, KEY, "check", str(copy)])
        t.answer(ASKED, f"{typed}\n")
        assert t.end() == code and words in t.said and typed not in t.said
    assert all_gone(work)


def test_a_build_asks_once_and_signs(ready, tmp_path, work, key):
    out = tmp_path / "repo"
    t = Terminal(build_line(ready, key, out))
    t.answer(ASKED, f"{WORDS}\n")
    assert t.end() == 0, t.said
    assert t.said.count(ASKED) == 1 and WORDS not in t.said and "built and signed" in t.said
    for suite in ("stable", "edge"):
        subprocess.run(["gpgv", "--keyring", out / A.KEYRING, out / f"dists/{suite}/InRelease"], check=True, capture_output=True)
    assert all_gone(work)


def test_a_wrong_passphrase_is_refused_in_one_sentence(ready, tmp_path, work, key):
    t = Terminal(build_line(ready, key, tmp_path / "repo"))
    t.answer(ASKED, "wrong\n")
    assert t.end() == 1 and t.said.replace("\r", "").splitlines()[1:] == ["Refused: the passphrase is wrong"]
    assert not (tmp_path / "repo").exists() and all_gone(work)


def test_without_a_terminal_it_is_refused_in_one_sentence(ready, tmp_path, work, key):
    done = subprocess.run(build_line(ready, key, tmp_path / "repo"), input=f"{WORDS}\n", capture_output=True, text=True, start_new_session=True)
    assert done.returncode == 1 and done.stdout == ""
    assert done.stderr == "Refused: the key's passphrase can only be typed in a terminal, and there is none here\n"
    assert not (tmp_path / "repo").exists() and all_gone(work)


@pytest.mark.parametrize("how", ["ctrl-c", signal.SIGHUP, signal.SIGTERM])
def test_stopped_while_signing_nothing_is_left_and_the_passphrase_was_nowhere(ready, tmp_path, work, key, how):
    """A stand-in for aptly waits, so the look is taken while the key is open."""
    waiting, aptly = tmp_path / "waiting", tmp_path / "aptly"
    aptly.write_text(f"#!{sys.executable}\nimport time\nopen({str(waiting)!r}, 'w').close()\ntime.sleep(60)\n")
    aptly.chmod(0o755)
    t = Terminal(build_line(ready, key, tmp_path / "repo"), {"APTLY": str(aptly)})
    t.answer(ASKED, f"{WORDS}\n")
    end = time.monotonic() + 30
    while not waiting.exists() and time.monotonic() < end:
        t.read(0.05)
    while len(running := processes(work)) < 3 and time.monotonic() < end:   # a program that is just starting shows nothing yet
        time.sleep(0.05)
    assert any(text.startswith(b"gpg-agent") for text in running.values()) and len(running) >= 3   # the build, the agent and the stand-in
    assert not any(WORDS.encode() in text for text in running.values())
    assert not [p for p in work.rglob("*") if p.is_file() and WORDS.encode() in p.read_bytes()]
    if how == "ctrl-c":
        os.write(t.fd, b"\x03")
    else:
        os.kill(t.pid, how)
    assert t.end() == 130 and "Stopped." in t.said and WORDS not in t.said
    assert not (tmp_path / "repo").exists() and all_gone(work)


def test_ctrl_c_at_the_question(ready, tmp_path, work, key):
    t = Terminal(build_line(ready, key, tmp_path / "repo"))
    t.answer(ASKED, "\x03")
    assert t.end() == 130 and all_gone(work)


def test_the_real_address_takes_no_key_without_a_passphrase(ready, tmp_path, monkeypatch):
    plain = throwaway_key(tmp_path)
    with K.keyring(tmp_path / "look") as env:
        finger = K.load_key(plain, env)
        assert not K.is_locked(env)
    A.build(ready, plain, tmp_path / "elsewhere", url="file:/repo")   # any other address still does, and asks nothing
    monkeypatch.setattr(A.no_test_parts, "REAL_KEY", finger)   # as if this throwaway were the real one
    for url in (A.URL, f"{A.URL}/"):
        with pytest.raises(A.Refused, match="must have a passphrase"):
            A.build(ready, plain, tmp_path / "repo", url=url)
    assert not (tmp_path / "repo").exists()
