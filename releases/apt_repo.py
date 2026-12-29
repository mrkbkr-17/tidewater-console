"""The package of a whole set, and the signed apt repository (docs/apt-repository.md).

    python releases/apt_repo.py set --set releases/sets/2026.12.2.json --debs DIR
    python releases/apt_repo.py build --debs DIR --key FILE --out NEW_FOLDER

`set` adds tidewater_<set>_all.deb to DIR. That package holds the set file, which the console reads, and depends on the
exact package of every part, so apt installs and moves the tested set together. A package that goes with a part
("beside" in parts.json) is suggested, not needed: it is in the repository, and people choose it. Its files must be in DIR: nothing is
fetched. One that is "later" there is not out yet: a set neither suggests it nor waits for it. To release it, change that word to
"released". The set's package is made once, when the set is published, and kept with the release files like the other packages.

The architectures of a release stand in releases/architectures.json, and nowhere else. A new set needs every part for each of them. A
set's package says which ones it was made for, so the sets from before stay in when one is added.

`build` makes the repository from the release files alone, every time: each set package in DIR and the packages it names,
each with its .sha256 file beside it. Suite stable holds the stable sets; suite edge holds every set, so someone on Edge
is never behind Stable. Every set in DIR stays in, so people can go back. aptly lays it out and signs it with the key in
FILE, which is read into a keyring of its own that is deleted afterwards. When the key has a passphrase, `build` asks for it once in the
terminal (signing_key.py); the public address takes no key without one. A tool's own page is a field of its package; its pictures
come from DIR/pages/<package>/<version>/, where the tool's build put them, and go to the same place beside pool/. A package or a finished folder with anything of the
tests in it is refused, always (no_test_parts.py), and so is any key but the real one for the public address.

Nothing here publishes: the result is a folder. Needs dpkg-deb and the console's Python packages (docs/apt-repository.md has the whole command); build also needs gpg and aptly (APTLY=<file> when it is
not on the PATH). Exit 0 = done, 1 = refused, with the reason, 130 = stopped.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
import tomllib
from email.utils import formatdate
from pathlib import Path
from typing import Any, Callable, NamedTuple
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

sys.path.insert(0, str(ROOT / "releases"))
import no_test_parts  # noqa: E402
import signing_key  # noqa: E402
from signing_key import Refused, run  # noqa: E402
from tidewater_console import releases  # noqa: E402
from tidewater_toolkit import tool_page  # noqa: E402

SET = "tidewater"
ARCHES = tuple(json.loads((ROOT / "releases/architectures.json").read_text(encoding="utf-8")))
ARCHES_FIELD = "Tidewater-Architectures"   # in a set's package: the ones it was made for
SET_FILE = "usr/share/tidewater/release-set.json"   # what the console's package reads ([tool.tidewater.deb.environment])
URL = "https://apt.tidewater.tools"
KEYRING = no_test_parts.KEYRING
PAGES_LIMIT = 25 * 1024 * 1024   # Cloudflare Pages refuses a larger file

# The console reads the set file when it starts. apt configures this package after every part, so the restart is here.
POSTINST = """#!/bin/sh
set -e

if [ "$1" = configure ] && [ -d /run/systemd/system ]; then
    deb-systemd-invoke try-restart tidewater-console.service >/dev/null || true
fi
"""
LICENCE = ROOT / "LICENSE"
COPYRIGHT = """Format: https://www.debian.org/doc/packaging-manuals/copyright-format/1.0/
Upstream-Name: tidewater

Files: *
Copyright:
 {owner}
License: FSL-1.1-ALv2
{text}
"""
SOURCES = """Types: deb
URIs: {url}
Suites: {suite}
Components: main
Architectures: {arches}
Signed-By: /usr/share/keyrings/{keyring}
"""


class Names(NamedTuple):
    """What tells one signed repository from another: the origin apt shows, the public key's file and the architectures."""
    origin: str
    keyring: str
    arches: tuple[str, ...]


REAL = Names("Tidewater", KEYRING, ARCHES)   # a test repository brings names of its own


# ------------------------------------------------------------------ the packages in a folder


def fields(deb: Path) -> dict[str, str]:
    """Package, Version, Architecture, Depends, Suggests and a set's architectures of one package; its file name must say the same."""
    text = run(["dpkg-deb", "--field", deb, "Package", "Version", "Architecture", "Depends", "Suggests", ARCHES_FIELD]).decode()
    out = dict(line.split(": ", 1) for line in text.splitlines() if ": " in line)
    if deb.name != f"{out.get('Package')}_{out.get('Version')}_{out.get('Architecture')}.deb":
        raise Refused(f"{deb.name} holds {out.get('Package')} {out.get('Version')} {out.get('Architecture')}")
    return out


def packages(folder: Path) -> dict[tuple[str, str, str], Path]:
    """Every package in the folder, by name, version and architecture."""
    out = {}
    for deb in sorted(folder.glob("*.deb")):
        f = fields(deb)
        out[f["Package"], f["Version"], f["Architecture"]] = deb
    if not out:
        raise Refused(f"no packages in {folder}")
    return out


def check_sum(deb: Path) -> None:
    """The package against the .sha256 file released beside it."""
    try:
        said = Path(f"{deb}.sha256").read_text(encoding="utf-8").split()
    except OSError:
        raise Refused(f"{deb.name} has no .sha256 file beside it") from None
    if said != [hashlib.sha256(deb.read_bytes()).hexdigest(), deb.name]:
        raise Refused(f"{deb.name} does not match its .sha256 file")


# ------------------------------------------------------------------ the package of a set


def pins(doc: dict[str, Any], have: dict[tuple[str, str, str], Path]) -> dict[str, str]:
    """The package version of every part: the newest revision that is there for every architecture. The toolkit has
    no package: it ships inside each tool's."""
    out = {}
    for part, version in sorted(doc["parts"].items()):
        if part == releases.KIT:
            continue
        found = [{int(v.rpartition("-")[2]) for (p, v, a) in have
                  if p == part and a == arch and re.fullmatch(re.escape(version) + r"-[1-9][0-9]*", v)} for arch in ARCHES]
        everywhere = set.intersection(*found)
        if not everywhere:
            raise Refused(f"{part} {version} has no package for {' and '.join(ARCHES)}")
        out[part] = f"{version}-{max(everywhere)}"
    return out


def beside(parts: dict[str, str]) -> dict[str, bool]:
    """The packages that go with one of these parts and are no part themselves: whether each is released."""
    known = json.loads((ROOT / "releases/parts.json").read_text(encoding="utf-8"))
    said = {name: word for part in parts for name, word in known.get(part, {}).get("beside", {}).items()}
    if wrong := sorted(name for name, word in said.items() if word not in ("released", "later")):   # a typing mistake must not leave a tool out unseen
        raise Refused(f"releases/parts.json: {', '.join(wrong)} must be released or later")
    return {name: said[name] == "released" for name in sorted(said)}


def newest(package: str, have: dict[tuple[str, str, str], Path]) -> str:
    """The newest released version of a package that is there for every architecture. It has a version of its own, which no set file names."""
    found = [{v for (p, v, a) in have if p == package and a == arch and re.fullmatch(r"[0-9]+(\.[0-9]+)*-[1-9][0-9]*", v)} for arch in ARCHES]
    everywhere = set.intersection(*found)
    if not everywhere:
        raise Refused(f"{package} has no released package for {' and '.join(ARCHES)}")
    return max(everywhere, key=lambda v: [int(n) for n in re.split(r"[.-]", v)])


def named(packages: dict[str, str]) -> str:
    """Exact versions as a Depends or Suggests line has them."""
    return ", ".join(f"{name} (= {version})" for name, version in packages.items())


def pinned(listed: str) -> dict[str, str]:
    """named(), read back."""
    return dict(re.findall(r"([a-z][a-z0-9-]*) \(= ([^)]+)\)", listed))


def control(doc: dict[str, Any], depends: dict[str, str], suggests: dict[str, str], maintainer: str) -> str:
    """The control file of the package that stands for the whole set."""
    more = f"Suggests: {named(suggests)}\n" if suggests else ""
    return (f"Package: {SET}\nVersion: {doc['set']}\nSection: admin\nPriority: optional\nArchitecture: all\n"
            f"Maintainer: {maintainer}\nDepends: {named(depends)}\n{more}{ARCHES_FIELD}: {' '.join(ARCHES)}\n"
            "Description: Whole set of the Tidewater console and its tools, tested together\n"
            " Installs the exact versions of this release set, and moves them together on an\n"
            " upgrade. Each tool can also be installed alone.\n")


def copyright_file() -> str:
    """The set package's copyright file, with the whole licence in it: Debian has no copy of this one to point to."""
    lines = LICENCE.read_text(encoding="utf-8").splitlines()
    text = "\n".join(f" {line}" if line else " ." for line in lines)   # the format's own way to write an empty line
    owner = next(line for line in lines if line.startswith("Copyright "))   # LICENSE is the one place that names the owner
    return COPYRIGHT.format(owner=owner, text=text)


def make_set(set_file: Path, debs: Path) -> Path:
    """tidewater_<set>_all.deb and its .sha256 in debs."""
    doc = releases.read_set(set_file)
    target = debs / f"{SET}_{doc['set']}_all.deb"
    if target.exists():
        raise Refused(f"{target.name} is already there: a set's package is made once")
    have = packages(debs)
    depends = pins(doc, have)
    suggests = {name: newest(name, have) for name, released in beside(doc["parts"]).items() if released}
    maintainer = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["tool"]["tidewater"]["deb"]["maintainer"]
    when = int(os.environ.get("SOURCE_DATE_EPOCH") or run(["git", "-C", ROOT, "log", "-1", "--format=%ct"]))
    log = (f"{SET} ({doc['set']}) {doc['channel']}; urgency=medium\n\n"
           + "".join(f"  * {part} {version}\n" for part, version in {**depends, **suggests}.items())
           + f"\n -- {maintainer}  {formatdate(when)}\n")
    with tempfile.TemporaryDirectory(prefix="tw-set-") as tmp:
        root = Path(tmp) / "root"
        for name, data in {
            "DEBIAN/control": control(doc, depends, suggests, maintainer).encode(),
            "DEBIAN/postinst": POSTINST.encode(),
            SET_FILE: set_file.read_bytes(),
            f"usr/share/doc/{SET}/copyright": copyright_file().encode(),
            f"usr/share/doc/{SET}/changelog.gz": gzip.compress(log.encode(), 9, mtime=0),
        }.items():
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        for path in [root, *root.rglob("*")]:
            path.chmod(0o755 if path.is_dir() or path.name == "postinst" else 0o644)
            os.utime(path, (when, when))
        run(["dpkg-deb", "--root-owner-group", "-Zxz", "--build", root, target], {"SOURCE_DATE_EPOCH": str(when)})
    Path(f"{target}.sha256").write_text(f"{hashlib.sha256(target.read_bytes()).hexdigest()}  {target.name}\n")
    return target


def read_set_package(deb: Path) -> dict[str, Any]:
    """The set file inside a set's package, checked."""
    with tarfile.open(fileobj=io.BytesIO(run(["dpkg-deb", "--fsys-tarfile", deb]))) as tar:
        member = next((m for m in tar if m.name.removeprefix("./") == SET_FILE and m.isfile()), None)
        if member is None or member.size > 65536:
            raise Refused(f"{deb.name} holds no set file")
        return releases.check_doc(json.loads(tar.extractfile(member).read(), object_pairs_hook=releases.unique))


# ------------------------------------------------------------------ the repository


def choose(have: dict[tuple[str, str, str], Path]) -> dict[str, list[Path]]:
    """The packages of each suite: every set on it and exactly the packages those sets name."""
    suites: dict[str, set[Path]] = {"stable": set(), "edge": set()}
    for (package, version, _), deb in have.items():
        if package != SET:
            continue
        doc = read_set_package(deb)
        if doc["set"] != version:
            raise Refused(f"{deb.name} holds the set {doc['set']}")
        said = fields(deb)
        needs, more = pinned(said.get("Depends", "")), pinned(said.get("Suggests", ""))
        if {p: v.rpartition("-")[0] for p, v in needs.items()} != {
                p: v for p, v in doc["parts"].items() if p != releases.KIT}:
            raise Refused(f"{deb.name} does not depend on the parts of its set")
        # Not compared with what is released today: a set made before a tool came out stays in, and never named that tool.
        if unknown := sorted(set(more) - set(beside(doc["parts"]))):
            raise Refused(f"{deb.name} suggests {', '.join(unknown)}, which releases/parts.json does not have beside its parts")
        made_for = said.get(ARCHES_FIELD, "").split()
        if not made_for:
            raise Refused(f"{deb.name} does not say which architectures it was made for")
        files = {deb}
        for part, pin in {**needs, **more}.items():
            for arch in made_for:
                if (part, pin, arch) not in have:
                    raise Refused(f"{deb.name} needs {part}_{pin}_{arch}.deb, which is not here")
                files.add(have[part, pin, arch])
        suites["edge"] |= files
        if doc["channel"] == "stable":
            suites["stable"] |= files
    if not suites["edge"]:
        raise Refused("no set's package here: make it first (apt_repo.py set)")
    return {suite: sorted(files) for suite, files in suites.items()}


def put_pictures(debs: Path, files: list[Path], public: Path) -> None:
    """The pictures of the tools' own pages (the field Tidewater-Page), from pages/ beside the packages to pages/ beside pool/. Refused
    when a page is wrong, a picture isn't the one its page names, or the finished list doesn't have the page as the package does."""
    listed = "\n".join(p.read_text(encoding="utf-8") for p in public.glob("dists/*/main/binary-*/Packages")).splitlines()
    for deb in files:
        package, version, field = (run(["dpkg-deb", "--field", deb, name]).decode().strip() for name in ("Package", "Version", tool_page.FIELD))
        if not field:
            continue
        page = tool_page.read(field, package, version)
        if page is None:
            raise Refused(f"{deb.name}: its page, the field {tool_page.FIELD}, is not as agreed")
        if f"{tool_page.FIELD}: {field}" not in listed:
            raise Refused(f"{deb.name}: the package list lost its page")
        for shot in page["shots"]:
            try:
                data = (debs / shot["path"]).read_bytes()
            except OSError:
                raise Refused(f"{deb.name}: no picture {shot['path']} beside the packages") from None
            if not tool_page.picture_matches(data, shot):
                raise Refused(f"{deb.name}: {shot['path']} is not the picture its page names")
            (public / shot["path"]).parent.mkdir(parents=True, exist_ok=True)
            (public / shot["path"]).write_bytes(data)


def check_key(names: Names, url: str, finger: str) -> None:
    """The one place that keeps the real repository and any other apart. The real address takes the real names and the real key alone;
    and the real key signs nothing under other names, so a test repository can never pass for the real one."""
    real_key = bool(no_test_parts.REAL_KEY) and finger == no_test_parts.REAL_KEY
    if names != REAL:
        if real_key or f".{urlsplit(url).hostname}".endswith(".tidewater.tools"):
            raise Refused("only the real repository has the real key and stands at Tidewater's own address")
    elif url.rstrip("/") == URL and not real_key:
        raise Refused(f"this is not the real key for {URL} (REAL_KEY in releases/no_test_parts.py says which one is)")


def signed(work: Path, names: Names, url: str, suites: dict[str, list[Path]], key: Callable[[dict[str, str]], str], aptly: str) -> tuple[Path, str]:
    """A signed repository in the folder work: the folder to serve (dists, pool, the public key, a sources file for each suite) and the key's
    fingerprint. Both the real one and the try's are made here, so what is tried is laid out and signed as what is released.

    suites: the packages of each, or a folder of them. key: puts the signing key into the empty keyring it is given and tells its fingerprint;
    the keyring's agent is stopped at the end, also after an error or Ctrl-C, and the keyring goes with work."""
    config = work / "aptly.conf"
    config.write_text(json.dumps({"rootDir": str(work / "aptly"), "architectures": list(names.arches)}))
    tool: list[str | Path] = [aptly, f"-config={config}"]
    public = work / "aptly" / "public"
    with signing_key.keyring(work / "gpg") as env:
        finger = key(env)
        check_key(names, url, finger)
        if signing_key.is_locked(env):   # asked only for the right key; aptly can't ask, so the agent has to know it before
            signing_key.open_key(env, finger, signing_key.ask("Passphrase of the signing key: "))
        elif url.rstrip("/") == URL:
            raise Refused(f"the key for {URL} must have a passphrase")
        for suite, files in suites.items():
            run([*tool, "repo", "create", f"-distribution={suite}", suite], env)
            if files:
                run([*tool, "repo", "add", suite, *files], env)
            run([*tool, "publish", "repo", "-batch", "-acquire-by-hash", "-skip-contents", "-skip-bz2",
                 f"-architectures={','.join(names.arches)}", "-component=main", f"-gpg-key={finger}", f"-origin={names.origin}",
                 f"-label={names.origin}", suite], env)
        run(["gpg", "--batch", "--output", public / names.keyring, "--export", finger], env)
        for suite in suites:   # as apt will: with the public key alone
            run(["gpgv", "--keyring", public / names.keyring, public / "dists" / suite / "InRelease"])
            (public / f"tidewater-{suite}.sources").write_text(
                SOURCES.format(url=url, suite=suite, arches=" ".join(names.arches), keyring=names.keyring))
    return public, finger


def no_tests(path: Path, finger: str = "") -> None:
    """Refused when a package or the finished folder holds anything of the tests. There is no option to leave this out."""
    if found := no_test_parts.look(path, finger):
        raise Refused(f"parts of the tests: {no_test_parts.said(found)}")


def build(debs: Path, key: Path, out: Path, url: str = URL, aptly: str = "aptly") -> dict[str, list[Path]]:
    """The repository in out: dists, pool, the public key and a sources file for each suite."""
    if out.exists() and (not out.is_dir() or any(out.iterdir())):
        raise Refused(f"{out} is not an empty folder")
    have = packages(debs)
    suites = choose(have)
    for deb in suites["edge"]:   # edge holds every file that goes in
        check_sum(deb)
        no_tests(deb)
    with tempfile.TemporaryDirectory(prefix="tw-apt-") as tmp:
        public, finger = signed(Path(tmp), REAL, url, suites, lambda env: signing_key.load_key(key, env), aptly)
        put_pictures(debs, suites["edge"], public)
        no_tests(public, finger)
        out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(public, out, dirs_exist_ok=True)   # copies: aptly's pool may be hard links
    return suites


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="apt_repo.py", description="The package of a set, and the signed apt repository.")
    sub = p.add_subparsers(dest="command", required=True)
    a = sub.add_parser("set", help="make the package of one set")
    a.add_argument("--set", type=Path, required=True, help="the set file")
    a.add_argument("--debs", type=Path, required=True, help="the folder with the parts' packages; the new one goes there")
    a = sub.add_parser("build", help="make the signed repository; publishes nothing")
    a.add_argument("--debs", type=Path, required=True, help="the folder with every package and its .sha256 file")
    a.add_argument("--key", type=Path, required=True, help="the file with the secret signing key, readable by you alone")
    a.add_argument("--out", type=Path, required=True, help="a new or empty folder")
    a.add_argument("--url", default=URL, help=f"the address in the sources files (default {URL})")
    args = p.parse_args(argv)
    try:
        if args.command == "set":
            print(make_set(args.set, args.debs))
            return 0
        signing_key.stop_cleanly()
        suites = build(args.debs, args.key, args.out, args.url, os.environ.get("APTLY") or "aptly")
        for suite, files in suites.items():
            sets = [f.name.split("_")[1] for f in files if f.name.startswith(f"{SET}_")]
            print(f"{suite}: {len(files)} packages, sets {', '.join(sorted(sets, key=releases.set_number)) or 'none yet'}")
        for deb in suites["edge"]:
            if deb.stat().st_size > PAGES_LIMIT:
                print(f"note: {deb.name} is {deb.stat().st_size / 1048576:.0f} MiB; Cloudflare Pages takes files up to 25 MiB")
        print(f"{args.out}: built and signed, not published")
        return 0
    except (Refused, OSError, ValueError) as e:
        print(f"Refused: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("\nStopped.", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())
