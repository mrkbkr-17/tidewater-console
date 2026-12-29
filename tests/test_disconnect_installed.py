"""Settings, AWS connection, on an installed package (scripts/installed-disconnect.sh): the .deb in a throwaway container with no
network, a stand-in tool service, a real browser that opens Settings and presses Disconnect. Sample mode has a stand-in of its
own in the console, and that is how a page that never reached the tool passed every test.

Builds a package, so it runs in the pre-release run only (scripts/check.sh sets TIDEWATER_CONSOLE_LONG_RUN=1), and only where
Docker and the package builder are: a machine without them skips it."""

from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


def missing() -> str:
    lacks = [t for t in ("docker", "dpkg", "uvx", os.environ.get("NFPM", "nfpm")) if shutil.which(t) is None]
    if not lacks and subprocess.run(["docker", "info"], capture_output=True, check=False).returncode != 0:
        lacks = ["a running Docker"]
    return ", ".join(lacks)


@pytest.mark.skipif(os.environ.get("TIDEWATER_CONSOLE_LONG_RUN") != "1", reason="the pre-release run only (builds a package)")
def test_disconnect_is_pressed_in_a_browser_on_an_installed_package():
    if lacks := missing():
        pytest.skip(f"not on this machine: {lacks}")
    r = subprocess.run([str(ROOT / "scripts" / "installed-disconnect.sh")], capture_output=True, text=True, timeout=1200, check=False)
    assert r.returncode == 0, (r.stdout + r.stderr)[-4000:]
    assert "passed on the installed package" in r.stdout
