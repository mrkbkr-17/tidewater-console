"""Puts the install helper into the console's finished Debian package (docs/install-helper.md) and takes out what the console does not use of
the toolkit: scripts/deb.sh runs it, as the toolkit's tw-deb makes one service per package and no more.

    python3 packaging/installer/into_deb.py PACKAGE.deb ...

It adds the helper, its two units and a few lines at the end of the package's scripts, and lets the console run on during an update. The
changelog in the package says only "First release.".
All of it is root's in the package. The licences of the bundled Python's libraries are put in by the toolkit's tw-deb. Needs dpkg-deb. Exit 1 when a
package is not the console's or has the helper already.
"""

from __future__ import annotations

import base64
import gzip
import hashlib
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable

HERE = Path(__file__).resolve().parent
UNITS = "usr/lib/systemd/system"
SOCKET = "tidewater-installer.socket"
FILES = {"helper.py": "opt/tidewater/console/installer/helper.py", SOCKET: f"{UNITS}/{SOCKET}",
         "tidewater-installer@.service": f"{UNITS}/tidewater-installer@.service"}
SCRIPTS = ("postinst", "prerm", "postrm")

# The parts of the toolkit that the console loads (tests/test_install_helper.py compares). The rest is for tools that call AWS, for building
# packages and for tests: it would be 700 KB that nothing here runs.
KIT_PARTS = frozenset({"__init__", "catalog", "cli", "fields", "files", "hide", "measure", "naming", "needs", "plan", "serve", "settings",
                       "source_lines", "strict_json", "tags", "tags_used", "tool_page", "unused", "windows_access"})
# The licence in the words of the toolkit's own NOTICE (a test compares them); LICENSE stands in the folder licenses beside this note.
KIT_ABOUT = ("The part of the Tidewater toolkit that the console uses: what it shares with the tools.\n\n"
             "This product is under the Functional Source License, Version 1.1, ALv2 Future License (FSL-1.1-ALv2): see LICENSE.\n"
             "Two years after a version comes out, that version may also be used under the Apache License, Version 2.0.\n")

# The toolkit's scripts stop a service before an update changes its files, and start it again at the very end. An update that is cut
# off or fails in between would leave the console off, and with it the page that says what is wrong. So the old console runs on,
# and the end of the update restarts it. Not for a tool like Amazon S3: its stop waits for a change it is making in AWS.
# For each script: the toolkit's line, and ours.
RUNS_ON = {
    "prerm": ("    deb-systemd-invoke stop tidewater-console.service >/dev/null || true\n",
              '    case "$1" in\n'
              "        upgrade|failed-upgrade) ;;   # the console runs on; postinst restarts it with the new files\n"
              "        *) deb-systemd-invoke stop tidewater-console.service >/dev/null || true ;;\n"
              "    esac\n"),
    "postinst": ('            deb-systemd-invoke start "$unit" >/dev/null || true\n',
                 '            deb-systemd-invoke restart "$unit" >/dev/null || true\n'),
}


def folder(path: Path) -> None:
    """The folder and those above it, readable by all whatever this machine's umask."""
    if not path.is_dir():
        folder(path.parent)
        path.mkdir()
        path.chmod(0o755)


def run_on(root: Path) -> None:
    """The console keeps running while an update changes its files (RUNS_ON)."""
    for name, (theirs, ours) in RUNS_ON.items():
        script = root / "DEBIAN" / name
        text = script.read_text(encoding="utf-8")
        if text.count(theirs) != 1:   # the toolkit's script changed: look again, rather than ship a console that stays off
            raise SystemExit(f"into_deb: {name} does not hold the line for the console's service once")
        script.write_text(text.replace(theirs, ours), encoding="utf-8")


def kit_parts(root: Path) -> None:
    """Of the toolkit only KIT_PARTS stay in the unpacked package, and the package's own lists say so."""
    for site in root.glob("opt/tidewater/console/python/lib/python3*/site-packages"):
        info, = site.glob("tidewater_toolkit-*.dist-info")
        kit = site / "tidewater_toolkit"
        inside = [p for top in (kit, site / "tidewater_kit") for p in top.rglob("*") if p.is_file()]
        gone = [p for p in inside if p.parent not in (kit, kit / "__pycache__") or p.name.split(".")[0] not in KIT_PARTS]
        gone += [p for p in [info / "entry_points.txt"] if p.is_file()]   # commands that are not here
        size = sum(p.stat().st_size for p in gone)
        for path in gone:
            path.unlink()
        for path in sorted((p for top in (kit, site / "tidewater_kit") for p in [top, *top.rglob("*")] if p.is_dir()), reverse=True):
            if not any(path.iterdir()):
                path.rmdir()
        # Its details: the fields stay, the toolkit's own README goes, whose links lead nowhere in a package.
        about, record = info / "METADATA", info / "RECORD"
        rewrite(about, about.read_text(encoding="utf-8").split("\n\n", 1)[0] + "\n\n" + KIT_ABOUT)
        data = about.read_bytes()
        mark = base64.urlsafe_b64encode(hashlib.sha256(data).digest()).rstrip(b"=").decode()
        lines = [line for line in record.read_text(encoding="utf-8").splitlines() if (site / line.rsplit(",", 2)[0]).exists()]
        here = about.relative_to(site).as_posix()
        rewrite(record, "".join(f"{here},sha256={mark},{len(data)}\n" if line.startswith(f"{here},") else f"{line}\n" for line in lines))
        left_out(root, gone, [about, record], size)


def rewrite(path: Path, text: str) -> None:
    """As a new file: uv may have linked the old one to its own store, which must not change."""
    path.unlink()
    path.write_text(text, encoding="utf-8")
    path.chmod(0o644)


def left_out(root: Path, gone: list[Path], changed: list[Path], size: int) -> None:
    """The package's checksums and size, after files went and others changed."""
    sums, control = root / "DEBIAN/md5sums", root / "DEBIAN/control"
    drop = {p.relative_to(root).as_posix() for p in [*gone, *changed]}
    lines = [line for line in sums.read_text(encoding="utf-8").splitlines(keepends=True) if line.rstrip("\n").split("  ", 1)[1] not in drop]
    lines += [f"{hashlib.md5(p.read_bytes(), usedforsecurity=False).hexdigest()}  {p.relative_to(root).as_posix()}\n" for p in changed]
    sums.write_text("".join(lines), encoding="utf-8")
    control.write_text(re.sub(r"^Installed-Size: (\d+)$", lambda m: f"Installed-Size: {int(m[1]) - size // 1024}",
                              control.read_text(encoding="utf-8"), flags=re.M), encoding="utf-8")


def add(root: Path) -> None:
    """The helper, into the console's unpacked package, the toolkit's parts that nothing uses out of it, and the console running on during
    an update."""
    run_on(root)
    kit_parts(root)
    add_parts(root, "tidewater-console", HERE, FILES, SCRIPTS)


def add_parts(root: Path, package: str, here: Path, files: dict[str, str], scripts: tuple[str, ...]) -> None:
    """Into an unpacked package: files, by their name in here and their place in the package, and more lines for its scripts."""
    control = root / "DEBIAN/control"
    text = control.read_text(encoding="utf-8")
    if not re.search(rf"^Package: {re.escape(package)}$", text, re.M):
        raise SystemExit(f"into_deb: this is not the package {package}")
    if any((root / place).exists() for place in files.values()):
        raise SystemExit("into_deb: the parts are in this package already")
    sums, size = root / "DEBIAN/md5sums", 0
    lines = sums.read_text(encoding="utf-8")
    for name, place in files.items():
        data = (here / name).read_bytes()
        folder((root / place).parent)
        (root / place).write_bytes(data)
        (root / place).chmod(0o644)
        lines += f"{hashlib.md5(data, usedforsecurity=False).hexdigest()}  {place}\n"
        size += len(data)
    sums.write_text(lines, encoding="utf-8")
    for name in scripts:
        script = root / "DEBIAN" / name
        script.write_text(script.read_text(encoding="utf-8").rstrip("\n") + "\n" + (here / name).read_text(encoding="utf-8"),
                          encoding="utf-8")
        script.chmod(0o755)
    control.write_text(re.sub(r"^Installed-Size: (\d+)$", lambda m: f"Installed-Size: {int(m[1]) + -(-size // 1024)}", text,
                              flags=re.M), encoding="utf-8")


def first_release(root: Path) -> None:
    """The changelogs in the unpacked package say the version, "First release." and the date, and nothing older. The long list stays in the
    repository (CHANGELOG.md). changelog.gz is that list, which the toolkit puts in for a project that has one."""
    debian = list((root / "usr/share/doc").glob("*/changelog.Debian.gz"))
    if len(debian) != 1:   # the toolkit changed: look again, rather than ship the long list
        raise SystemExit("into_deb: the package does not hold one Debian changelog")
    head, *_, signed = gzip.decompress(debian[0].read_bytes()).decode("utf-8").strip().splitlines()
    logs = [path for path in (debian[0], debian[0].with_name("changelog.gz")) if path.is_file()]
    before = sum(path.stat().st_size for path in logs)
    for path in logs:
        path.write_bytes(gzip.compress(f"{head}\n\n  * First release.\n\n{signed}\n".encode(), 9, mtime=0))
    left_out(root, [], logs, before - sum(path.stat().st_size for path in logs))


def main(packages: list[str], add: Callable[[Path], None] = add) -> int:
    for deb in map(Path, packages):
        with tempfile.TemporaryDirectory(prefix="tw-installer-") as tmp:
            root, new = Path(tmp, "root"), Path(tmp, "new.deb")
            subprocess.run(["dpkg-deb", "--raw-extract", deb, root], check=True)
            when = os.environ.get("SOURCE_DATE_EPOCH") or str(int(deb.stat().st_mtime))
            add(root)
            first_release(root)
            root.chmod(0o755)
            for path in [root, *root.rglob("*")]:   # nothing newer than the package's own time
                os.utime(path, (int(when), int(when)), follow_symlinks=False)
            subprocess.run(["dpkg-deb", "--root-owner-group", "-Zxz", "--build", root, new], check=True,
                           stdout=subprocess.DEVNULL, env={**os.environ, "SOURCE_DATE_EPOCH": when})
            deb.write_bytes(new.read_bytes())
    return 0 if packages else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
