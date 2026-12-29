"""What releases/put_online.sh does before and around the upload. The aws program is a stand-in that writes down each call; nothing is sent."""

from __future__ import annotations

import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
ACCOUNT = "0123456789abcdef0123456789abcdef"
KEY_ID, SECRET = "ab" * 16, "cd" * 32
AWS = """#!/bin/sh
echo "$AWS_ACCESS_KEY_ID ${AWS_PROFILE:-none} $*" >>"$CALLS"
[ -z "$FAILS" ] || { echo "Could not connect to $2 as $AWS_ACCESS_KEY_ID" >&2; exit 1; }
case "$*" in *" ls "*) cat "$LISTED" ;; esac
"""


@pytest.fixture
def upload(tmp_path):
    """Runs a copy of the script on a made-up folder, with the look at the folder answered by a stand-in."""
    folder, tools, scripts = tmp_path / "folder", tmp_path / "bin", tmp_path / "releases"
    for name in ("dists/stable/InRelease", "dists/edge/InRelease", "pool/a.deb", "tidewater-stable.sources"):
        (folder / name).parent.mkdir(parents=True, exist_ok=True)
        (folder / name).write_text("four")
    tools.mkdir()
    scripts.mkdir()
    (tools / "aws").write_text(AWS)
    (tools / "aws").chmod(0o755)
    shutil.copy(ROOT / "releases/put_online.sh", scripts)

    def run(clean: bool = True, account: str = ACCOUNT, online: tuple[str, ...] | None = None, key_file: bytes | None = None,
            fails: str = "") -> tuple[subprocess.CompletedProcess[str], str]:
        (scripts / "no_test_parts.py").write_text(f"raise SystemExit({0 if clean else 1})\n")
        files = [str(p.relative_to(folder)) for p in folder.rglob("*") if p.is_file()] if online is None else online
        (tmp_path / "listed").write_text("".join(f"2026-12-29 10:00:00 4 {name}\n" for name in files))
        calls = tmp_path / "calls"
        calls.write_text("")
        key = tmp_path / "key.txt"
        if key_file is not None:
            key.write_bytes(key_file)
        args = [folder] if key_file is None else [folder, key]
        done = subprocess.run(["bash", scripts / "put_online.sh", *args], input=f"{account}\nthe-id\nthe-secret\n" if key_file is None else "", text=True, capture_output=True,
                              env={"PATH": f"{tools}:/usr/bin:/bin", "CALLS": str(calls), "LISTED": str(tmp_path / "listed"), "AWS_PROFILE": "mine", "FAILS": fails})
        return done, calls.read_text()
    return run


def test_packages_go_first_and_the_signed_lists_last(upload):
    done, calls = upload()
    assert done.returncode == 0 and "Online: 4 files." in done.stdout
    lines = calls.splitlines()
    assert "/pool" in lines[0] and "s3://tidewater-apt/dists/stable/InRelease" in lines[-2] and " ls " in lines[-1]
    assert all(line.startswith("the-id none ") and f"https://{ACCOUNT}.r2.cloudflarestorage.com" in line for line in lines)   # never the computer's own sign-in
    assert "the-secret" not in calls + done.stdout + done.stderr


def test_nothing_is_sent_when_the_look_finds_something(upload):
    done, calls = upload(clean=False)
    assert done.returncode == 1 and not calls


def test_nothing_is_sent_to_a_mistyped_account(upload):
    done, calls = upload(account="evil.example/")
    assert done.returncode == 1 and not calls


def test_a_missing_file_is_said(upload):
    done, _ = upload(online=("pool/a.deb",))
    assert done.returncode == 1 and "dists/stable/InRelease" in done.stderr and "Online:" not in done.stdout


@pytest.mark.parametrize("text", [
    f"{ACCOUNT}\n{KEY_ID}\n{SECRET}",
    f"\ufeff  {ACCOUNT.upper()} \r\n\r\nAccess Key ID: {KEY_ID}\t\r\n Secret Access Key:  {SECRET[:20]} {SECRET[20:]} \r\n\r\n",
])
def test_the_key_can_come_from_a_file_typed_by_hand(upload, text):
    done, calls = upload(key_file=text.encode())
    assert done.returncode == 0 and "Note:" not in done.stdout and "Online: 4 files." in done.stdout
    assert all(line.startswith(f"{KEY_ID} none ") and f"https://{ACCOUNT}.r2" in line for line in calls.splitlines())
    assert SECRET not in calls


@pytest.mark.parametrize("lines", [[ACCOUNT, KEY_ID], [ACCOUNT[:-1], KEY_ID, SECRET], [KEY_ID + "x", ACCOUNT, SECRET, "more"]])
def test_a_wrong_key_file_sends_nothing_and_shows_no_value(upload, lines):
    done, calls = upload(key_file="\n".join(lines).encode())
    assert done.returncode == 1 and not calls and "Stopped:" in done.stderr
    assert not any(line in done.stdout + done.stderr for line in lines)


def test_an_error_while_sending_stops_and_shows_no_value(upload):
    done, calls = upload(key_file=f"{ACCOUNT}\n{KEY_ID}\n{SECRET}\n".encode(), fails="yes")
    assert done.returncode == 1 and len(calls.splitlines()) == 1 and "Could not connect" in done.stderr
    assert not any(value in done.stdout + done.stderr for value in (ACCOUNT, KEY_ID, SECRET))
