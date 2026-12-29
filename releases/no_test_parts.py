"""Nothing made for a test computer goes into a real release: no test script, no home address, no test key.

    python3 releases/no_test_parts.py FOLDER_OR_FILE ...      exit 1 when something is refused, with each file and the kind

The tests of a build use a repository of their own, with scripts that wipe a computer and a key that anybody could have made
(releases/try/). look() is the one check that keeps all of it out. It is called, with no way to switch it off, by:

    releases/apt_repo.py build        each package, then the finished folder before it is copied to its place
    releases/candidate.py publish     the files of a set
    scripts/fresh_start.py check      the public copy of the source (finds(), file by file)
    by hand                           the finished folder, right before it is uploaded (docs/apt-repository.md)

A find is said as the file and its kind, never as what stands there. Tidewater's own files are held to more than other people's:
Python's library may give a private address as an example, but no file at all may hold the scripts, the test names or a home address in use.
Loopback is allowed everywhere. Not looked at: what is drawn in pictures. Needs dpkg-deb for packages and gpg for key files.
"""

from __future__ import annotations

import io
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import zipfile
import zlib
from pathlib import Path
from typing import Iterator

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from private_names import DETAILS, MADE_UP  # noqa: E402
from shipped_names import names_file, own, unpacked  # noqa: E402

ITSELF = "releases/no_test_parts.py"   # in a copy of the source this file names what it looks for
# The fingerprint of the real signing key: 40 capitals and digits, public (made 2026-12-29). Any other key is a test
# key: nothing signed with it can be built for, or passed for, the public address.
REAL_KEY = "B5D2C6B8196693DAFAB6E2E097206994752289B6"
KEYRING = "tidewater-archive-keyring.gpg"   # the only key file a release holds

SCRIPT, NAME, KEY = "a script of the test build", "a name of the test repository", "a signing key that is not the real one"
HOME, PRIVATE = "a home address", "a private network address"
# By the file's name, whoever's file it is.
SCRIPTS = re.compile(r"(?:^|/)(?:fresh\.sh|update\.sh|(?:install|fresh|update)-line\.txt)$|(?:^|/)releases/try/")
KEY_FILE = re.compile(r"\.(?:gpg|pgp|asc|kbx)$")
# In any file. Every file of releases/try names its folder, and still does once it is filled in and served.
ANYWHERE = {
    SCRIPT: re.compile(rb"\breleases/try/|Tidewater's TRY\b"),
    NAME: re.compile(rb"tidewater-(?:install-)?try\b|try-repository\.json|Tidewater try, not for real use|/dists/try/"
                     rb"|^(?:Suites?|Codename): try$", re.M),
    # The ports a test repository was served at (21070, 21107 to 21119), at any computer but this one.
    HOME: re.compile(rb"http://(?!127\.|localhost\b|\[::1\])[\w.\[\]:-]+:(?:2107\d|2110[7-9]|2111\d)\b"),
}
# In Tidewater's own files.
OURS = {
    SCRIPT: re.compile(rb"(?<![\w-])fresh\.sh\b"),
    PRIVATE: re.compile(DETAILS[PRIVATE].pattern.encode()),
    KEY: re.compile(rb"-----BEGIN PGP (?:PRIVATE|PUBLIC) KEY BLOCK-----"),
}
# The home network's own web address is a line of the list of private names kept outside the repository (shipped_names.names_file).
# Neither it nor a checksum of it is written here: a short name is soon guessed from its checksum.
WEB_ADDRESS = re.compile(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", re.I)
NO_HOME = "the home network's web address is not on the list of private names on this machine, so it was not looked for"
SIGNATURE = b"-----BEGIN PGP SIGNATURE-----"   # Release.gpg is no key


def home_addresses() -> set[bytes]:
    """The web addresses on the list, in small letters; empty without the list, and then nothing may pass."""
    listed = names_file()
    lines = Path(listed).read_text(encoding="utf-8").splitlines() if listed and Path(listed).is_file() else []
    return {name.lower().encode() for line in lines if WEB_ADDRESS.fullmatch(name := line.strip().lstrip("=").strip())}


def has_home_name(data: bytes) -> bool:
    """Looked for inside longer words too: in a compiled file the byte before a text can be a letter."""
    small = data.lower()
    return any(address in small for address in home_addresses())


def key_is(data: bytes, wanted: str) -> bool:
    """Whether a key file holds the wanted public key and no other."""
    with tempfile.TemporaryDirectory(prefix="tw-key-") as home:   # gpg makes files of its own beside its settings
        shown = subprocess.run(["gpg", "--homedir", home, "--batch", "--with-colons", "--show-keys"], input=data, capture_output=True, check=False)
    lines = [line.split(":") for line in shown.stdout.decode(errors="replace").splitlines()]
    main = [after[9] for line, after in zip(lines, lines[1:]) if line[0] in ("pub", "sec")]
    return bool(wanted) and main == [wanted] and not any(line[0] == "sec" for line in lines)


def finds(name: str, data: bytes, ours: bool = True, key: str = "", source: bool = False) -> list[str]:
    """The kinds of what one file may not hold; nothing when it is clean. key: the only signing key it may be. source: a file of the
    repository, where a line with a made-up address for a test says so."""
    kinds = [SCRIPT] if SCRIPTS.search(name) else []
    if ours and KEY_FILE.search(name) and not data.startswith(SIGNATURE) and not (Path(name).name == KEYRING and key_is(data, key)):
        kinds.append(KEY)
    looked_for = [*ANYWHERE.items(), *(OURS.items() if ours else ())]
    for text in (name.encode(errors="replace"), *unpacked(data)):
        if source:
            text = b"\n".join(line for line in text.split(b"\n") if MADE_UP.encode() not in line)
        kinds += [kind for kind, found in looked_for if found.search(text)]
        kinds += [HOME] if has_home_name(text) else []
    return sorted(set(kinds))


# ------------------------------------------------------------------ every file, also inside packages and images


def in_tar(tar: tarfile.TarFile, image: bool) -> Iterator[tuple[str, bytes, bool]]:
    """Each file and link as (name, bytes, whether it is Tidewater's own). An image also holds a whole system, and its layers are tars."""
    for m in tar:
        ours = own(m.name) and (not image or "tidewater" in m.name or m.name.startswith("app/"))
        if not m.isfile():
            yield m.name, m.linkname.encode(), ours
            continue
        data = tar.extractfile(m).read()  # type: ignore[union-attr]
        layer = open_tar(data) if image else None
        if layer:
            with layer:
                yield from in_tar(layer, image)
        else:
            yield m.name, data, ours


def open_tar(data: bytes) -> tarfile.TarFile | None:
    """The bytes as a tar, packed with gzip or not; None when they are something else."""
    if data[:2] == b"\x1f\x8b" and zlib.decompressobj(31).decompress(data, 512)[257:262] != b"ustar" or \
            data[:2] != b"\x1f\x8b" and data[257:262] != b"ustar":
        return None
    return tarfile.open(fileobj=io.BytesIO(data))


def inside(path: Path) -> Iterator[tuple[str, bytes, bool]]:
    """The files in one file: a Debian package, an image or a Python package. Anything else is itself."""
    if path.is_symlink():
        yield "", os.readlink(path).encode(), True
        return
    if path.suffix == ".deb":
        for part in ("--ctrl-tarfile", "--fsys-tarfile"):
            packed = subprocess.run(["dpkg-deb", part, str(path)], stdout=subprocess.PIPE, check=True).stdout
            with tarfile.open(fileobj=io.BytesIO(packed)) as tar:
                yield from in_tar(tar, image=False)
        return
    data = path.read_bytes()
    tar = open_tar(data)
    if tar:
        with tar:
            yield from in_tar(tar, image=True)
    elif data[:4] == b"PK\x03\x04":
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            yield from ((n, z.read(n), True) for n in z.namelist())
    else:
        yield "", data, True


def look(path: Path, key: str = "") -> list[str]:
    """What may not go out in a folder, a package, an image or any other file, as "file: kind". key: the fingerprint of the only
    signing key that may be in it."""
    if not path.exists():
        return [f"{path}: not there"]
    folder = path.is_dir()
    files = sorted(p for p in path.rglob("*") if p.is_symlink() or p.is_file()) if folder else [path]
    out = [] if files else [f"{path}: nothing in it"]
    if not home_addresses():
        out.append(f"{path.name}: {NO_HOME}")
    if folder and (path / "dists").exists() and not (path / KEYRING).is_file():
        out.append(f"{KEYRING}: not there, so the key can't be looked at")
    for p in files:
        rel = p.relative_to(path).as_posix() if folder else p.name
        # The file's own name too: what is inside is looked at under the names it has there.
        out += [f"{rel}: {kind}" for kind in ([SCRIPT] if SCRIPTS.search(rel) else [])]
        for name, data, ours in inside(p):
            for kind in finds(name or rel, data, ours, key):
                shown = "(name not shown)" if finds(name or "x", b"", ours, key) and kind in (HOME, PRIVATE) else name
                out.append(f"{rel}{': ' if name else ''}{shown if name else ''}: {kind}")
    return list(dict.fromkeys(out))


def said(found: list[str], most: int = 10) -> str:
    """The finds as one text for a refusal."""
    return "; ".join(found[:most]) + (f"; and {len(found) - most} more" if len(found) > most else "")


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__)
        return 2
    found = [line for a in argv for line in look(Path(a), REAL_KEY)]
    for line in found:
        print(f"REFUSED: {line}")
    if not found:
        print("test parts: none")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
