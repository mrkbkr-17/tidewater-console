"""The Debian package holds no address of ours: scripts/no_address.py empties the two in the
copy it is built from, scripts/shipped_names.py looks for any other in the finished package, and a console with both empty
asks nothing and shows the same. Offline, with made-up accounts."""

from __future__ import annotations

import gzip
import importlib.util
import json
import py_compile
import shutil
import subprocess
from pathlib import Path

import pytest

from tidewater_console import apt, catalog, update_check as U
from tests.test_apt_catalog import PUBLISHED, by_apt, calls, console  # noqa: F401 - two of them are fixtures

ROOT = Path(__file__).resolve().parent.parent
FILES = ("update_check.py", "catalog.json")
ADDRESS = "https://git" + "hub.com/lamp-maker/kites"   # a made-up account


def script(name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / f"scripts/{name}.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


names, no_address = script("shipped_names"), script("no_address")


@pytest.fixture
def ours(monkeypatch):
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", "")
    monkeypatch.setattr(names, "OURS", frozenset({names.digest("lamp-maker")}))


@pytest.fixture
def copy(tmp_path):
    folder = tmp_path / "copy"
    folder.mkdir()
    for name in FILES:
        shutil.copy(ROOT / "tidewater_console" / name, folder)
    return folder


# ------------------------------------------------------------------ emptying


def test_both_addresses_are_emptied_and_nothing_else_changes(copy, capsys):
    before = {n: (copy / n).read_text().splitlines() for n in FILES}
    assert len(names.address_hits(sorted(copy.iterdir()))) == 2   # the repository keeps them: an install from source asks
    assert no_address.main([str(copy)]) == 0
    assert names.address_hits(sorted(copy.iterdir())) == []
    for n in FILES:
        after = (copy / n).read_text().splitlines()
        changed = [new.strip() for old, new in zip(before[n], after, strict=True) if old != new]
        assert changed == [{"update_check.py": 'DEFAULT_URL = ""', "catalog.json": '"updates_from": "",'}[n]]
    assert catalog.parse(json.loads((copy / "catalog.json").read_text())) == catalog.load()
    assert "github" not in capsys.readouterr().out


def test_a_renamed_address_stops_the_build_and_changes_nothing(copy, capsys):
    f = copy / "catalog.json"
    f.write_text(f.read_text().replace('"updates_from"', '"fetched_from"'))
    before = [(copy / n).read_text() for n in FILES]
    assert no_address.main([str(copy)]) == 1 and "catalog.json" in capsys.readouterr().err
    assert [(copy / n).read_text() for n in FILES] == before
    assert no_address.main([]) == 2


# ------------------------------------------------------------------ a console with both empty


@pytest.fixture
def emptied(copy, monkeypatch):
    def do():
        assert no_address.main([str(copy)]) == 0
        monkeypatch.setattr(U, "DEFAULT_URL", "")
        monkeypatch.setattr(catalog, "DEFAULT", copy / "catalog.json")
    return do


def test_empty_means_no_request_even_where_apt_is_not_seen(tmp_path, calls, emptied):  # noqa: F811
    emptied()
    assert not apt.installed()
    state = console(tmp_path, start=False).state
    assert state.catalog.url == "" and state.updates.url == ""
    assert state.catalog.refresh(force=True) is False and state.updates.refresh(force=True) is False
    assert calls == [] and state.catalog.source == "built-in"


def test_an_apt_install_shows_the_same_as_with_the_addresses(tmp_path, by_apt, calls, emptied, monkeypatch):  # noqa: F811
    def shown():
        state = console(tmp_path, start=False).state
        state.updates.ask, state.updates.clock = (lambda *a: ""), (lambda: 1_800_000_000.0)
        return state.updates.view(), state.catalog.tools, state.catalog.source, state.catalog.checked_at
    assert PUBLISHED
    before = shown()
    emptied()
    assert shown() == before and before[0]["by_apt"] and before[1] and calls == []


# ------------------------------------------------------------------ the check of a package


@pytest.mark.parametrize("text", [
    ADDRESS, ADDRESS.upper(), "git@git" + "hub.com:lamp-maker/kites.git", "https://api.git" + "hub.com/repos/lamp-maker/kites",
    "https://raw.git" + "hubusercontent.com/lamp-maker/kites/main/a", "https://lamp-maker.git" + "hub.io/kites",
    "https:\\/\\/git" + "hub.com\\/lamp-maker\\/kites", "x=https%3A%2F%2Fgit" + "hub.com%2Flamp-maker%2Fkites",
    "git" + "hub.com/lamp-makerr"])   # the last as in a compiled file, where the next byte can be a letter
def test_every_way_to_write_the_address_is_found(ours, text):
    assert names.has_our_address(b"\x00\xff" + text.encode() + b"\x00")
    assert names.has_our_address(gzip.compress(text.encode()))


def test_other_accounts_are_not_ours(ours):
    for text in ("https://git" + "hub.com/someone/lamp-maker", "https://git" + "hub.com/lamp", "lamp-maker", "https://api.git" + "hub.com"):
        assert not names.has_our_address(text.encode())


@pytest.mark.skipif(shutil.which("dpkg-deb") is None, reason="needs dpkg-deb")
def test_a_package_is_read_to_the_last_file_and_the_address_is_not_printed(tmp_path, ours, capsys):
    root = tmp_path / "root"
    lib = root / "opt/kites"
    for folder in (root / "DEBIAN", lib / "kites.dist-info"):
        folder.mkdir(parents=True)
    control = "Package: kites\nVersion: 1\nArchitecture: all\nMaintainer: Kites <kites@" + "example.com>\nDescription: kites\n"
    (root / "DEBIAN/control").write_text(control)
    (lib / "fine.py").write_text("A = 1\n")

    def check(name: str) -> tuple[int, str]:
        deb = tmp_path / f"{name}.deb"
        subprocess.run(["dpkg-deb", "--root-owner-group", "--build", str(root), str(deb)], check=True, capture_output=True)
        return names.main([str(deb)]), capsys.readouterr().out

    code, out = check("clean")
    assert code == 0 and "none of ours (2 files in 1 package)" in out

    (root / "DEBIAN/control").write_text(control.replace("Description", f"Homepage: {ADDRESS}\nDescription"))
    source = tmp_path / "a.py"
    source.write_text(f'URL = "{ADDRESS}"\n')
    py_compile.compile(str(source), cfile=str(lib / "a.cpython-313.pyc"), dfile="a.py")   # not this machine's own folder in it
    (lib / "kites.dist-info/METADATA").write_text(f"Home-page: {ADDRESS}\n")
    (lib / "changelog.gz").write_bytes(gzip.compress(ADDRESS.encode()))
    (lib / "to").symlink_to(ADDRESS)
    code, out = check("bad")
    assert code == 1 and "lamp-maker" not in out and "hub.com" not in out
    assert sorted(line.split(": ", 2)[2] for line in out.splitlines()) == [
        "./control (package details)", "./opt/kites/a.cpython-313.pyc (compiled file)", "./opt/kites/changelog.gz (compressed file)",
        "./opt/kites/kites.dist-info/METADATA (details of a Python package)", "./opt/kites/to (link)"]


@pytest.mark.skipif(shutil.which("dpkg-deb") is None, reason="needs dpkg-deb")
def test_a_name_in_our_own_files_is_found_and_not_printed_and_other_peoples_files_are_left(tmp_path, monkeypatch, capsys):
    root, listed = tmp_path / "root", tmp_path / "names.txt"
    listed.write_text("kite ledger\n=Zorn\n")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(listed))
    site = root / "opt/tidewater/console/python/lib/python3.13/site-packages"
    mine = site / "tidewater_console"
    for folder in (root / "DEBIAN", mine, site / "tidewater_console-1.dist-info", site / "others", root / "usr/share/doc/kites"):
        folder.mkdir(parents=True)
    (root / "DEBIAN/control").write_text("Package: kites\nVersion: 1\nArchitecture: all\nMaintainer: Kites <kites@" + "example.com>\n"
                                         "Description: kites\n")
    (mine / "fine.py").write_text("ZORN = 'zorn'\n")
    (site / "others/a.py").write_text("# by Zorn\n")

    def check(name: str) -> tuple[int, str]:
        deb = tmp_path / f"{name}.deb"
        subprocess.run(["dpkg-deb", "--root-owner-group", "--build", str(root), str(deb)], check=True, capture_output=True)
        return names.main([str(deb)]), capsys.readouterr().out

    code, out = check("clean")
    assert code == 0 and "names: none in Tidewater's own files (2 files)" in out

    source = tmp_path / "a.py"
    source.write_text('def f():\n    return ("x", ("as Zorn asked",))\n')
    py_compile.compile(str(source), cfile=str(mine / "a.pyc"), dfile="a.py")
    (mine / "old.pyc").write_bytes(b"\0" * 20)
    (site / "tidewater_console-1.dist-info/METADATA").write_text("The Kite Ledger\n")
    (root / "usr/share/doc/kites/changelog.gz").write_bytes(gzip.compress(b"for the " + b"in" + b"let\n"))
    (mine / "to").symlink_to("Zorn")
    (mine / "kite-ledger.css").write_text("")
    code, out = check("bad")
    at = "./opt/tidewater/console/python/lib/python3.13/site-packages/tidewater_console"
    assert code == 1 and "zorn" not in out.lower() and "ledger" not in out.lower()
    found = [line.split(": ", 2)[2].split(", not readable")[0] for line in out.splitlines()]
    assert sorted(found) == sorted([
        f"{at}/a.pyc (compiled file)", f"{at}/old.pyc (compiled file", f"{at}/to (link)", "a file's name",
        f"{at}-1.dist-info/METADATA (details of a Python package)", "./usr/share/doc/kites/changelog.gz (compressed file)"])

    # No list on the machine: a package is not passed.
    monkeypatch.delenv("TIDEWATER_PRIVATE_NAMES")
    monkeypatch.setattr(names, "OUTSIDE", tmp_path / "not-there.txt")
    code, out = check("no-list")
    assert code == 1 and "no list of private names" in out


def test_the_build_empties_first_and_checks_before_a_package_is_handed_over():
    text = (ROOT / "scripts/deb.sh").read_text()
    order = [text.index(s) for s in ("scripts/no_address.py", '/shipped_names.py" "$work/tidewater_console"', " tw-deb build --nfpm",
                                     '/shipped_names.py" "$work"/built/*.deb', 'mv "$deb"')]
    assert order == sorted(order)
