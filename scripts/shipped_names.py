"""Names that stay out of what people get: the package, the built pages and the guides: a product that is not
released yet is not named.

    python scripts/shipped_names.py [FOLDER or PACKAGE.deb ...]

With no folder: the guides, the package's own files and the sources of the pages in this repository, and web/dist when it
is built. Prints each place, exit 1 when there is one. scripts/check.sh and scripts/deb.sh run it on the built pages.
Not looked at: notes about the work itself (docs/plans, docs/handoff, the status and the decisions), tests, tools for
making releases, and what is inside pictures.

Private names are looked for as well, in what goes into the package and the built pages (not in the
guides under docs/ and releases/). Neither the names nor their checksums are in this repository: the list is a file
outside it, one name per line. TIDEWATER_PRIVATE_NAMES names the file;
when it is not set, ~/.config/tidewater/private-names.txt is read (set it to nothing to read none). Without a list the
sources are checked for the other names only, and it says so; a PACKAGE.deb does not pass, unless it is set to nothing.
A line there that starts with "=" is a name that is also an everyday word: it is matched only as written, capitals
and all, as a whole word ("=Zorn" finds "Zorn's test", not "zorn", "ZORN" or "Zornish").
The search is the one of scripts/private_names.py, so a name of more words is found over the end of a line too, in a package as well.

Our own GitHub addresses are looked for in a FOLDER and in a PACKAGE.deb,
not in the repository itself, where they belong. One may be there: the list of bugs that "Report a bug" links to
(scripts/private_names.py, bug_list). In a package every file is read, compiled and compressed ones, links and
the package's own details too. The names are looked for there in Tidewater's own files only: the bundled Python and its
libraries are other people's, and hold some of them as everyday words. A compiled file is read by the Python version that
made it; with another version the check fails and says so. Each find is printed as the file and its kind, never the name.

Private details are looked for in Tidewater's own files of a package as well: job remarks, home folders, private network
addresses, account numbers, email addresses, links to private notes, and this computer's user and name (scripts/private_names.py).
"""

from __future__ import annotations

import bz2
import hashlib
import importlib.util
import io
import lzma
import marshal
import os
import re
import subprocess
import sys
import tarfile
import zipfile
import zlib
from pathlib import Path
from types import CodeType
from typing import Callable, Iterator

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from private_names import bug_list, details as private_details, guarded, name_finder, name_hits, own_words, without_owner_line  # noqa: E402
# The second only at the start of a word: three letters turn up inside made-up file names and checksums.
NAMES = re.compile("in" + "let|(?<![A-Za-z0-9])l" + "lq", re.I)
# A picture's signed origin note is base64: letters by chance, not words.
SIGNED = re.compile(r"<c2pa:manifest>[A-Za-z0-9+/=\s]*</c2pa:manifest>")
NOTES = {"docs/status.md", "docs/decisions.md"}
SHIPS = ["README.md", "CHANGELOG.md", "SECURITY.md", "NOTICE", "pyproject.toml", "docs/*.md",
         "releases/**/*.md", "packaging/**/*", "tidewater_console/**/*", "web/index.html", "web/public/**/*", "web/src/**/*",
         "web/dist/**/*"]


# Other people's licence texts, with their names and addresses: the pages' packages, as the build writes them (web/licence-texts.ts), and the
# libraries in the bundled Python, as the toolkit keeps them.
OTHERS = ("/web/licences.txt", "/dist/licences.txt", "/tidewater_toolkit/deb/python-library-licences.txt")
GUIDES = ("docs", "releases")  # the private names are not looked for here: notes and guides are read by hand
# A file's checksum in a Python package's own list of files (RECORD): random letters, which spell a short name by chance. The file's name beside it is read.
CHECKSUM = re.compile(r"(?<=,sha256=)[A-Za-z0-9_-]{43}(?=,\d*$)", re.M)
# The same in a Debian package's own list of files (md5sums): among so many digits twelve in a row turn up by chance, as if an account number.
MD5SUM = re.compile(r"^[0-9a-f]{32}(?=  \S)", re.M)
OUTSIDE = Path.home() / ".config" / "tidewater" / "private-names.txt"   # read when TIDEWATER_PRIVATE_NAMES is not set
# Our GitHub accounts, as digest(account), and every way an address names an account.
OURS = frozenset({"f971ab37033156ed79ced85f40d928fbe8fa4b7892119a4d237bb9a4f8349e7e"})
ACCOUNT = re.compile(rb"(?:github\.com(?::[0-9]+)?|githubusercontent\.com|ghcr\.io)(?:[/:\\]|%2f|%3a)+(?:(?:repos|users|orgs)(?:[/\\]|%2f)+)?"
                     rb"([a-z0-9-]{1,60})|([a-z0-9-]{1,60})\.github\.io", re.I)


def digest(name: str) -> str:
    """The checksum of a name, whatever its capitals."""
    return hashlib.sha256(b"tidewater-names:" + name.lower().encode()).hexdigest()


def exact(name: str) -> str:
    """The checksum of a name that is matched only as written (a "=" line of the list kept outside)."""
    return hashlib.sha256(b"tidewater-names:exact:" + name.encode()).hexdigest()


def names_file() -> str | None:
    """The list kept outside the repository; "" when it is set to nothing, None when this machine has none."""
    more = os.environ.get("TIDEWATER_PRIVATE_NAMES")
    return str(OUTSIDE) if more is None and OUTSIDE.is_file() else more


def private_names() -> frozenset[str]:
    """The names to look for, as checksums made here (private_names.py, guarded)."""
    more = names_file()
    return guarded(Path(more).read_text(encoding="utf-8").splitlines() if more else [])


def private_hits(files: list[Path], private: frozenset[str] | None = None) -> list[str]:
    """Each place a private name stands, as file:line of its first word. The name itself is never printed."""
    return name_hits(files, private_names() if private is None else private)


def packaged(root: Path = ROOT) -> list[Path]:
    """What ships, without the guides: the package's files, its README and changelog, and the pages."""
    return [p for p in shipped(root) if p.relative_to(root).parts[0] not in GUIDES]


def shipped(root: Path = ROOT) -> list[Path]:
    """Every file that people get, the guides too."""
    found = {p for pattern in SHIPS for p in root.glob(pattern) if p.is_file()}
    return sorted(p for p in found if p.relative_to(root).as_posix() not in NOTES and "__pycache__" not in p.parts
                  and ".test." not in p.name and "testkit" not in p.name and not p.as_posix().endswith(OTHERS))


def hits(files: list[Path]) -> list[str]:
    """Each place that names a product that is not released yet."""
    out = []
    for p in files:
        if NAMES.search(p.name):
            out.append(f"{p}: the file's name")
        try:
            text = SIGNED.sub(lambda m: "\n" * m.group(0).count("\n"), p.read_text(encoding="utf-8"))
        except UnicodeDecodeError:
            continue
        out += [f"{p}:{n}" for n, line in enumerate(text.splitlines(), 1) if NAMES.search(line)]
    return out


def unpacked(data: bytes, depth: int = 3) -> Iterator[bytes]:
    """The bytes, and what is inside them when they are compressed (a changelog.gz, a wheel)."""
    yield data
    inside: list[bytes] = []
    try:
        if data[:2] == b"\x1f\x8b":
            inside = [zlib.decompressobj(31).decompress(data)]
        elif data[:3] == b"BZh":
            inside = [bz2.decompress(data)]
        elif data[:6] == b"\xfd7zXZ\x00":
            inside = [lzma.decompress(data)]
        elif data[:4] == b"PK\x03\x04":
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                inside = [z.read(n) for n in z.namelist()]
    except (OSError, EOFError, ValueError, RuntimeError, NotImplementedError, zlib.error, lzma.LZMAError, zipfile.BadZipFile):
        pass   # it only looked compressed: its own bytes were given
    for more in inside if depth else []:
        yield from unpacked(more, depth - 1)


def has_our_address(data: bytes) -> bool:
    """In a compiled file the byte after a text can be a letter, so every beginning of the account's name is tried (in name.github.io, where
    it can be the byte before, every end)."""
    let_by = bug_list().encode()
    for part in unpacked(data):
        if let_by:
            part = part.replace(let_by, b"")
        for after, before in {(m[1], m[2]) for m in ACCOUNT.finditer(part)}:
            name = (after or before).decode()
            tries = {name[:n + 1] for n in range(len(name))} if after else {name[n:] for n in range(len(name))}
            if any(digest(one) in OURS for one in tries):
                return True
    return False


def kind(name: str) -> str:
    """What sort of file this is, for the line about a find."""
    if name.endswith((".pyc", ".pyo", ".so")) or ".so." in name:
        return "compiled file"
    if ".dist-info/" in name:
        return "details of a Python package"
    return "compressed file" if name.endswith((".gz", ".xz", ".bz2", ".zip", ".whl")) else "file"


def address_hits(files: list[Path]) -> list[str]:
    """The files that hold one of our GitHub addresses."""
    return [f"{p} ({kind(p.as_posix())})" for p in files if has_our_address(p.read_bytes())]


def package_hits(deb: Path) -> tuple[list[str], int]:
    """Each place in a Debian package that holds one of our addresses, and how many files were read."""
    out, read = [], 0
    for part, details in (("--ctrl-tarfile", True), ("--fsys-tarfile", False)):
        tar = subprocess.run(["dpkg-deb", part, str(deb)], stdout=subprocess.PIPE, check=True).stdout
        with tarfile.open(fileobj=io.BytesIO(tar)) as t:
            for m in t:
                if has_our_address(m.name.encode()):
                    out.append(f"{deb.name}: a file's name")   # not printed: it is the address
                elif has_our_address(m.linkname.encode()):
                    out.append(f"{deb.name}: {m.name} (link)")
                elif m.isfile():
                    read += 1
                    if has_our_address(t.extractfile(m).read()):  # type: ignore[union-attr]
                        out.append(f"{deb.name}: {m.name} ({'package details' if details else kind(m.name)})")
    return out, read


def own(name: str) -> bool:
    """A file of Tidewater's own in a package: everything but the bundled Python and its libraries, and the texts in OTHERS."""
    if name.endswith(OTHERS):
        return False
    return "/python/" not in name or bool(re.search(r"/site-packages/tidewater[^/]*/", name))


def compiled_texts(data: bytes) -> list[str]:
    """Every text in a compiled file. ValueError when another Python version made it."""
    if data[:4] != importlib.util.MAGIC_NUMBER:
        raise ValueError("made by another Python version")
    out, todo = [], [marshal.loads(data[16:])]
    while todo:
        one = todo.pop()
        if isinstance(one, str):
            out.append(one)
        elif isinstance(one, (tuple, frozenset)):
            todo += one
        elif isinstance(one, CodeType):
            todo += [one.co_filename, one.co_name, *one.co_names, *one.co_varnames, *one.co_freevars, *one.co_cellvars, *one.co_consts]
    return out


def package_names(deb: Path) -> tuple[list[str], int]:
    """Each of Tidewater's own files in a Debian package that holds a name or a private detail, and how many were read."""
    private = private_names()
    holds, own_word, out, read = name_finder(private), own_words() if private else (None, None), [], 0
    for part, details in (("--ctrl-tarfile", True), ("--fsys-tarfile", False)):
        tar = subprocess.run(["dpkg-deb", part, str(deb)], stdout=subprocess.PIPE, check=True).stdout
        with tarfile.open(fileobj=io.BytesIO(tar)) as t:
            for m in t:
                if not own(m.name):
                    continue
                if NAMES.search(m.name) or holds(m.name):
                    out.append(f"{deb.name}: a file's name")   # not printed: it is the name
                    continue
                texts = [m.linkname]
                if m.isfile():
                    read += 1
                    data = t.extractfile(m).read()  # type: ignore[union-attr]
                    if m.name.endswith((".pyc", ".pyo")):
                        try:
                            texts = compiled_texts(data)
                        except (ValueError, EOFError, TypeError):
                            out.append(f"{deb.name}: {m.name} (compiled file, not readable with Python {sys.version_info[0]}.{sys.version_info[1]})")
                            continue
                    else:
                        for piece in unpacked(data):
                            try:
                                text = without_owner_line(m.name, SIGNED.sub("", piece.decode("utf-8")))
                                texts.append(CHECKSUM.sub("", text) if m.name.endswith(".dist-info/RECORD") else
                                             MD5SUM.sub("", text) if details and m.name == "./md5sums" else text)
                            except UnicodeDecodeError:
                                pass   # a picture or a font
                if any(NAMES.search(text) or holds(text) for text in texts):
                    out.append(f"{deb.name}: {m.name} ({'link' if not m.isfile() else 'package details' if details else kind(m.name)})")
                # An address with our account in it is package_hits's business, and is said there.
                for what in sorted({what for text in texts for _, what in private_details(text, own_word, address=True)}):
                    out.append(f"{deb.name}: {m.name} ({what})")
    return out, read


def main(argv: list[str]) -> int:
    debs = [Path(a) for a in argv if a.endswith(".deb")]
    folders = [a for a in argv if not a.endswith(".deb")]
    files = [p for a in folders for p in sorted(Path(a).rglob("*")) if p.is_file() and not p.as_posix().endswith(OTHERS)] if argv else shipped()
    if not files and (folders or not debs):
        print("names: nothing to look at")
        return 1
    ours, in_packages = address_hits(files) if argv else [], 0
    for deb in debs:
        more, read = package_hits(deb)
        if not read:
            print(f"names: nothing to look at in {deb.name}")
            return 1
        ours, in_packages = ours + more, in_packages + read
    for line in ours:
        print(f"one of our GitHub addresses: {line}")
    found = ours + hits(files)
    if debs:
        if names_file() is None:
            print("names: no list of private names on this machine, so a package can't be passed (see the top of scripts/shipped_names.py)")
            return 1
        named, looked_at = [], 0
        for deb in debs:
            more, read = package_names(deb)
            named, looked_at = named + more, looked_at + read
        for line in named:
            print(f"a name that must not ship: {line}")
        if not ours and not named:
            print(f"addresses: none of ours ({in_packages} files in {len(debs)} package{'s' if len(debs) > 1 else ''})")
            print(f"names: none in Tidewater's own files ({looked_at} files)")
        if not folders:
            return 1 if ours or named else 0
        found += named
    for line in hits(files):
        print(f"a name that is not released yet: {line}")
    private = private_hits(files if argv else packaged())
    for line in private:
        print(f"a private name: {line}")
    found += private
    if not found:
        print(f"names: clean ({len(files)} files)" + ("" if names_file() else "; private names not looked for: no list on this machine"))
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
