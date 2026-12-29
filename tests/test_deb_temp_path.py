"""scripts/deb.sh under a long TMPDIR: Python's package build puts a socket below the temp folder, and
Linux allows 107 letters for its name. The real script runs on this repository's last commit with stand-ins for npm, uvx and uv; the
stand-in for the package builder opens a socket where Python would, and makes a small package for the install helper's part to go
into. Offline, and nothing is built for real."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
# The names Python's multiprocessing gives its folder and its socket: 32 letters below the temp folder.
UVX = """#!{python}
import gzip, os, pathlib, socket, subprocess, sys, tempfile
folder = pathlib.Path(tempfile.mkdtemp(prefix="pymp-"))
socket.socket(socket.AF_UNIX).bind(str(folder / "listener-abcdefgh"))
with open({seen!r}, "a") as seen:
    print(os.path.realpath(tempfile.gettempdir()), *sys.argv, file=seen)
out = pathlib.Path(sys.argv[sys.argv.index("--out") + 1])
# What packaging/installer/into_deb.py looks for in the console's scripts.
SERVICE_LINES = {{"prerm": "    deb-systemd-invoke stop tidewater-console.service >/dev/null || true\\n",
                 "postinst": '            deb-systemd-invoke start "$unit" >/dev/null || true\\n'}}
name, package = "made-up", "tidewater-console"
control = folder / "root" / "DEBIAN"
control.mkdir(parents=True)
control.chmod(0o755)
(control / "control").write_text(f"Package: {{package}}\\nVersion: 1\\nArchitecture: amd64\\nMaintainer: Made Up <made-up@example.com>\\n"
                                 "Installed-Size: 1\\nDescription: made up\\n")
(control / "md5sums").write_text("")
docs = folder / "root/usr/share/doc" / package
docs.mkdir(parents=True)
(docs / "changelog.Debian.gz").write_bytes(gzip.compress(f"{{package}} (1) stable; urgency=medium\\n\\n  * New release.\\n\\n -- Made Up\\n".encode()))
for script in ("postinst", "prerm", "postrm"):
    (control / script).write_text("#!/bin/sh\\n" + SERVICE_LINES.get(script, ""))
    (control / script).chmod(0o755)
out.mkdir()
subprocess.run(["dpkg-deb", "--root-owner-group", "--build", str(folder / "root"), str(out / f"{{name}}_1_amd64.deb")], check=True, capture_output=True)
"""


@pytest.mark.skipif(not Path("/proc/self/cwd").exists() or not shutil.which("dpkg-deb"), reason="Linux with dpkg-deb only")
def test_a_long_temp_path_builds_and_nothing_is_left_there(tmp_path):
    tools, out, seen = tmp_path / "tools", tmp_path / "out", tmp_path / "seen"
    tools.mkdir()
    long = tmp_path / ("t" * max(1, 90 - len(str(tmp_path))))
    long.mkdir()
    assert len(str(long)) >= 76
    stand_ins = {"npm": "#!/bin/sh\nmkdir -p dist \"$TMPDIR/node-compile-cache\"\n", "node": "#!/bin/sh\n", "uv": "#!/bin/sh\n",
                 "uvx": UVX.format(python=sys.executable, seen=str(seen))}
    for name, text in stand_ins.items():
        (tools / name).write_text(text)
        (tools / name).chmod(0o755)
    r = subprocess.run([str(ROOT / "scripts/deb.sh"), "--arch", "amd64", "--out", str(out)], capture_output=True, text=True, timeout=60,
                       check=False, env={**os.environ, "PATH": f"{tools}:{os.environ['PATH']}", "TMPDIR": str(long)})
    assert r.returncode == 0, r.stdout + r.stderr
    assert sorted(p.name for p in out.iterdir()) == ["made-up_1_amd64.deb"]
    assert list(long.iterdir()) == []
    builds = seen.read_text().splitlines()
    assert len(builds) == 1   # the console
    for said in map(str.split, builds):
        assert said[0].startswith(f"{long}/")   # still the folder the person chose, only under a short name
        assert said.count("--revision") == 1 and int(said[said.index("--revision") + 1]) >= 1   # 0.4.0~try1 is higher than every 0.3.0
