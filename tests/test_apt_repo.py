"""The set's package and what goes into the apt repository (releases/apt_repo.py).
Made-up packages. The real repository, signed and read by apt, is freshinstall/apt-repo.sh."""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from tidewater_console import apt, channel

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("apt_repo", ROOT / "releases" / "apt_repo.py")
A = importlib.util.module_from_spec(spec)
spec.loader.exec_module(A)

pytestmark = pytest.mark.skipif(not shutil.which("dpkg-deb"), reason="needs dpkg-deb")


def summed(deb):
    Path(f"{deb}.sha256").write_text(f"{hashlib.sha256(deb.read_bytes()).hexdigest()}  {deb.name}\n")


def package(folder, name, version, arch, more=""):
    root = folder.parent / "root"
    (root / "DEBIAN").mkdir(parents=True)
    (root / "DEBIAN/control").write_text(f"Package: {name}\nVersion: {version}\nArchitecture: {arch}\n{more}"
                                         "Maintainer: Example <packages@example.com>\nDescription: made up\n")
    deb = folder / f"{name}_{version}_{arch}.deb"
    subprocess.run(["dpkg-deb", "--root-owner-group", "--build", root, deb], check=True, capture_output=True)
    shutil.rmtree(root)
    summed(deb)
    return deb


def a_set(folder, name="2026.12.1", channel="stable", console="0.1.0", s3="0.7.0"):
    parts = {"tidewater-console": console, "tidewater-toolkit": "0.6.1", "tidewater-s3": s3}
    path = folder.parent / f"{name}.json"
    path.write_text(json.dumps({
        "set": name, "channel": channel, "contract": "v1", "min_upgrade_from": None, "parts": parts,
        "requires": {"tidewater-console": {"contracts": ["v1"]}, "tidewater-s3": {"contract": "v1", "toolkit": ">=0.6,<0.7"}},
        "sha256": dict.fromkeys(parts, "a" * 64)}))
    return path


TOOLS = ("tidewater-athena", "tidewater-ec2", "tidewater-ledger", "tidewater-redshift")   # known beside the set, released later


def released(monkeypatch, tmp_path, **words):
    """parts.json with other words for some of the packages beside the console."""
    doc = json.loads((ROOT / "releases/parts.json").read_text())
    doc["tidewater-console"]["beside"] |= {f"tidewater-{name}": word for name, word in words.items()}
    (tmp_path / "other/releases").mkdir(parents=True, exist_ok=True)
    (tmp_path / "other/releases/parts.json").write_text(json.dumps(doc))
    shutil.copy(ROOT / "pyproject.toml", tmp_path / "other")
    monkeypatch.setattr(A, "ROOT", tmp_path / "other")
    monkeypatch.setenv("SOURCE_DATE_EPOCH", "1767225600")   # that folder is no Git repository to read the date from


@pytest.fixture(autouse=True)
def names_list(tmp_path, monkeypatch):
    """A made-up list of private names, with the home network's web address: without one no build passes."""
    listed = tmp_path / "kept-outside.txt"
    listed.write_text("Kite Ledger\nlamp-7.cloud\n")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(listed))
    return listed


@pytest.fixture
def two(monkeypatch):
    """A release for two architectures, whatever releases/architectures.json says now. Ask for it before debs."""
    monkeypatch.setattr(A, "ARCHES", ("amd64", "arm64"))


@pytest.fixture
def debs(tmp_path):
    folder = tmp_path / "debs"
    folder.mkdir()
    for arch in A.ARCHES:
        package(folder, "tidewater-console", "0.1.0-1", arch)
        package(folder, "tidewater-s3", "0.7.0-1", arch)
    return folder


def test_the_sets_package(debs):
    set_file = a_set(debs)
    deb = A.make_set(set_file, debs)
    assert deb.name == "tidewater_2026.12.1_all.deb"
    assert A.fields(deb)["Depends"] == "tidewater-console (= 0.1.0-1), tidewater-s3 (= 0.7.0-1)"   # no toolkit
    assert A.read_set_package(deb) == json.loads(set_file.read_text())
    listed = subprocess.run(["dpkg-deb", "--contents", deb], capture_output=True, text=True, check=True).stdout
    assert "./usr/share/tidewater/release-set.json" in listed and "root/root" in listed
    A.check_sum(deb)
    with pytest.raises(A.Refused, match="made once"):
        A.make_set(set_file, debs)


def test_the_console_reads_the_file_where_the_package_puts_it():
    assert f'TIDEWATER_CONSOLE_RELEASE_SET_FILE = "/{A.SET_FILE}"' in (ROOT / "pyproject.toml").read_text()


def test_the_newest_revision_there_for_every_architecture(two, debs):
    for version, arches in (("0.7.0-2", A.ARCHES), ("0.7.0-10", A.ARCHES), ("0.7.0-11", A.ARCHES[:1])):
        for arch in arches:
            package(debs, "tidewater-s3", version, arch)
    assert "tidewater-s3 (= 0.7.0-10)" in A.fields(A.make_set(a_set(debs), debs))["Depends"]


def test_a_release_is_for_the_architectures_of_the_one_file(debs):
    assert list(A.ARCHES) == json.loads((ROOT / "releases/architectures.json").read_text()) and A.REAL.arches == A.ARCHES
    assert A.fields(A.make_set(a_set(debs), debs))[A.ARCHES_FIELD] == " ".join(A.ARCHES)


def test_a_set_from_before_an_architecture_was_added_stays(debs, monkeypatch):
    monkeypatch.setattr(A, "ARCHES", ("amd64",))
    A.make_set(a_set(debs), debs)
    monkeypatch.setattr(A, "ARCHES", ("amd64", "arm64"))
    for arch in A.ARCHES:
        package(debs, "tidewater-s3", "0.8.0-1", arch)
    with pytest.raises(A.Refused, match="tidewater-console 0.1.0 has no package for amd64 and arm64"):
        A.make_set(a_set(debs, "2026.12.2", s3="0.8.0"), debs)
    package(debs, "tidewater-console", "0.1.0-1", "arm64")
    A.make_set(a_set(debs, "2026.12.2", s3="0.8.0"), debs)
    names = {f.name for f in A.choose(A.packages(debs))["stable"]}
    assert {"tidewater_2026.12.1_all.deb", "tidewater-s3_0.7.0-1_amd64.deb", "tidewater-s3_0.8.0-1_arm64.deb"} <= names


def test_a_set_whose_part_has_no_package_is_refused(two, debs, capsys):
    (debs / "tidewater-s3_0.7.0-1_arm64.deb").unlink()
    assert A.main(["set", "--set", str(a_set(debs)), "--debs", str(debs)]) == 1
    assert "tidewater-s3 0.7.0 has no package for amd64 and arm64" in capsys.readouterr().err


def test_stable_holds_stable_sets_and_edge_holds_every_set(debs):
    A.make_set(a_set(debs), debs)
    for arch in A.ARCHES:
        package(debs, "tidewater-s3", "0.8.0-1", arch)
        package(debs, "tidewater-s3", "0.9.0-1", arch)   # in no set: left out
    A.make_set(a_set(debs, "2026.12.2", "edge", s3="0.8.0"), debs)
    suites = {suite: {f.name for f in files} for suite, files in A.choose(A.packages(debs)).items()}
    assert len(suites["stable"]) == 1 + 2 * len(A.ARCHES) and len(suites["edge"]) == 2 + 3 * len(A.ARCHES)
    assert suites["edge"] - suites["stable"] == {"tidewater_2026.12.2_all.deb", *(f"tidewater-s3_0.8.0-1_{arch}.deb" for arch in A.ARCHES)}


def test_a_released_tool_beside_the_console_is_in_the_repository_and_only_suggested(debs, tmp_path, monkeypatch):
    released(monkeypatch, tmp_path, ec2="released")
    for version in ("0.1.0-9", "0.1.0-10", "0.1.0~try6-30"):
        for arch in A.ARCHES:
            package(debs, "tidewater-ec2", version, arch)
    said = A.fields(A.make_set(a_set(debs), debs))
    assert said["Suggests"] == "tidewater-ec2 (= 0.1.0-10)" and "ec2" not in said["Depends"]
    names = {f.name for f in A.choose(A.packages(debs))["stable"]}
    assert {n for n in names if "ec2" in n} == {f"tidewater-ec2_0.1.0-10_{arch}.deb" for arch in A.ARCHES}


def test_a_set_neither_suggests_nor_waits_for_a_tool_that_comes_later(debs):
    assert A.beside({"tidewater-console": "0.1.0"}) == dict.fromkeys(TOOLS, False)
    for arch in A.ARCHES:
        package(debs, "tidewater-ec2", "0.1.0-1", arch)   # there by chance: still left out
    assert "Suggests" not in A.fields(A.make_set(a_set(debs), debs))
    assert not [f.name for f in A.choose(A.packages(debs))["edge"] if "ec2" in f.name]


def test_one_word_releases_a_tool_and_the_sets_from_before_stay(debs, tmp_path, monkeypatch):
    A.make_set(a_set(debs), debs)
    released(monkeypatch, tmp_path, ec2="released")
    with pytest.raises(A.Refused, match="tidewater-ec2 has no released package"):
        A.make_set(a_set(debs, "2026.12.2"), debs)
    for arch in A.ARCHES:
        package(debs, "tidewater-ec2", "0.1.0-1", arch)
    said = A.fields(A.make_set(a_set(debs, "2026.12.2"), debs))
    assert said["Suggests"] == "tidewater-ec2 (= 0.1.0-1)" and "ec2" not in said["Depends"]
    names = {f.name for f in A.choose(A.packages(debs))["stable"]}
    assert {"tidewater_2026.12.1_all.deb", "tidewater_2026.12.2_all.deb", *(f"tidewater-ec2_0.1.0-1_{arch}.deb" for arch in A.ARCHES)} <= names


def test_a_word_that_is_not_known_is_refused(debs, tmp_path, monkeypatch):
    released(monkeypatch, tmp_path, ec2="relaesed")
    with pytest.raises(A.Refused, match="tidewater-ec2 must be released or later"):
        A.make_set(a_set(debs), debs)


def test_a_set_that_suggests_an_unknown_package_is_refused(debs, tmp_path, monkeypatch):
    released(monkeypatch, tmp_path, kite="released")
    for arch in A.ARCHES:
        package(debs, "tidewater-kite", "0.1.0-1", arch)
    A.make_set(a_set(debs), debs)
    monkeypatch.setattr(A, "ROOT", ROOT)
    with pytest.raises(A.Refused, match="suggests tidewater-kite, which"):
        A.choose(A.packages(debs))


def test_every_tool_beside_the_console_has_the_name_the_console_asks_apt_for():
    offered = {tool.get("apt") for tool in json.loads((ROOT / "tidewater_console/catalog.json").read_text())["tools"]}
    assert offered >= set(A.beside({"tidewater-console": "0.1.0"}))


def test_a_set_without_a_released_tool_s_package_is_refused(two, debs, tmp_path, monkeypatch, capsys):
    released(monkeypatch, tmp_path, ec2="released")
    package(debs, "tidewater-ec2", "0.1.0-1", "amd64")
    assert A.main(["set", "--set", str(a_set(debs)), "--debs", str(debs)]) == 1
    assert "tidewater-ec2 has no released package for amd64 and arm64" in capsys.readouterr().err


def refused(debs, tmp_path, words, key=None, out=None, aptly="no-such-aptly"):
    with pytest.raises(A.Refused, match=words):
        A.build(debs, key or tmp_path / "no.key", out or tmp_path / "repo", url="file:/repo", aptly=aptly)
    assert not (tmp_path / "repo").exists()


def test_what_stops_the_build(debs, tmp_path):
    refused(debs, tmp_path, "no set's package here")
    deb = A.make_set(a_set(debs), debs)
    refused(debs, tmp_path, "key file cannot be read")
    key = tmp_path / "open.key"
    key.write_text("made up")
    key.chmod(0o644)
    refused(debs, tmp_path, "read by others", key=key)
    refused(debs, tmp_path, "not an empty folder", out=debs)
    part = debs / "tidewater-s3_0.7.0-1_amd64.deb"
    Path(f"{part}.sha256").write_text(f"{'b' * 64}  {part.name}\n")
    refused(debs, tmp_path, "does not match its .sha256")
    Path(f"{part}.sha256").unlink()
    refused(debs, tmp_path, "has no .sha256 file")
    part.unlink()
    refused(debs, tmp_path, "needs tidewater-s3_0.7.0-1_amd64.deb, which is not here")
    deb.rename(debs / "tidewater_2026.12.2_all.deb")
    refused(debs, tmp_path, "holds tidewater 2026.12.1 all")


def test_an_empty_folder(tmp_path):
    refused(tmp_path, tmp_path, "no packages")


def throwaway_key(tmp_path):
    home = tmp_path / "gnupg"
    home.mkdir(mode=0o700)
    env = {"GNUPGHOME": str(home)}
    run = lambda *cmd: subprocess.run(cmd, check=True, capture_output=True, env={**os.environ, **env})
    run("gpg", "--batch", "--passphrase", "", "--quick-generate-key", "Throwaway <packages@example.com>", "ed25519", "sign", "never")
    key = tmp_path / "throwaway.key"
    key.write_bytes(run("gpg", "--batch", "--armor", "--export-secret-keys").stdout)
    key.chmod(0o600)
    run("gpgconf", "--kill", "gpg-agent")
    return key


signs = pytest.mark.skipif(not all(map(shutil.which, ("aptly", "gpg", "gpgv"))), reason="needs aptly, gpg and gpgv")


@signs
def test_the_tools_own_pages_stay_in_the_list_and_their_pictures_stand_beside_pool(debs, tmp_path):
    from test_tool_pages import field, png
    for arch in A.ARCHES:
        package(debs, "tidewater-s3", "0.7.0-1", arch, f"Tidewater-Page: {field('0.7.0-1', 'tidewater-s3')}\n")
    A.make_set(a_set(debs), debs)
    key, name = throwaway_key(tmp_path), "pages/tidewater-s3/0.7.0-1/kite-0.png"
    refused(debs, tmp_path, "no picture pages/tidewater-s3", key=key, aptly="aptly")
    picture = debs / name
    picture.parent.mkdir(parents=True)
    picture.write_bytes(png(5))
    refused(debs, tmp_path, "is not the picture its page names", key=key, aptly="aptly")
    picture.write_bytes(png())
    out = tmp_path / "repo"
    A.build(debs, key, out, url="file:/repo")
    assert (out / name).read_bytes() == png() and (out / "pool").is_dir()
    for arch in A.ARCHES:
        assert f"Tidewater-Page: {field('0.7.0-1', 'tidewater-s3')}\n" in (out / f"dists/stable/main/binary-{arch}/Packages").read_text()


@signs
def test_a_page_that_is_not_as_agreed_stops_the_build(debs, tmp_path):
    for arch in A.ARCHES:
        package(debs, "tidewater-s3", "0.7.0-1", arch, 'Tidewater-Page: {"v": 1}\n')
    A.make_set(a_set(debs), debs)
    refused(debs, tmp_path, "is not as agreed", key=throwaway_key(tmp_path), aptly="aptly")


@pytest.mark.parametrize("suite", ["stable", "edge"])
def test_the_console_reads_the_sources_file_the_release_script_writes(tmp_path, suite):
    """Settings, Updates and the channel command refuse a file written any other way, so the script's own text is read here."""
    text = A.SOURCES.format(url=A.URL, suite=suite, arches=" ".join(A.REAL.arches), keyring=A.REAL.keyring)
    assert channel.parse(text.encode())[:3] == ("https://apt.tidewater.tools", "apt.tidewater.tools", suite)
    places = apt.Places.under(tmp_path)
    places.sources.parent.mkdir(parents=True)
    places.sources.write_text(text)
    assert apt.channel(places) == suite


@signs
def test_each_suites_release_file_names_tidewater_and_its_suite(debs, tmp_path):
    """apt stops and asks again when Origin, Label, Suite or Codename change, and unattended upgrades go by Origin:
    they are fixed from the first published repository on. A throwaway key; nothing leaves the test."""
    A.make_set(a_set(debs), debs)
    key, out = throwaway_key(tmp_path), tmp_path / "repo"
    A.build(debs, key, out, url="file:/repo")   # the public address takes the real key alone
    for suite in ("stable", "edge"):
        release = dict(line.split(": ", 1) for line in (out / "dists" / suite / "Release").read_text().splitlines()
                       if ": " in line and not line.startswith(" "))
        assert {k: release.get(k) for k in ("Origin", "Label", "Suite", "Codename")} == {
            "Origin": "Tidewater", "Label": "Tidewater", "Suite": suite, "Codename": suite}
