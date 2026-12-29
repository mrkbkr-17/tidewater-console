"""What a console installed with apt shows of itself and of the tools to add: apt's
command, apt's version, no label nobody set, version 0.3.0, and no name of an unreleased product in anything that ships."""

from __future__ import annotations

import importlib.util
import json
import re
import sys
import tomllib
from pathlib import Path

import pytest

from tidewater_console import __version__, apt, catalog, settings as S
from tests.test_console import sample_console

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("shipped_names", ROOT / "scripts/shipped_names.py")
names = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(names)
_spec = importlib.util.spec_from_file_location("packaged_readme", ROOT / "scripts/packaged_readme.py")
packaged_readme = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(packaged_readme)


@pytest.fixture
def by_apt(tmp_path, monkeypatch):
    home = tmp_path / "opt/tidewater/console"
    (home / "python").mkdir(parents=True)
    (home / "service.env").write_text("")
    monkeypatch.setattr(sys, "prefix", str(home / "python"))


def s3_row(c):
    c.get("/signin/start", follow_redirects=False)
    return next(t for t in c.get("/api/v1/catalog").json()["tools"] if t["id"] == "s3")


# ------------------------------------------------------------------ How to add


def test_how_to_add_is_apts_command_and_version_with_the_package(tmp_path, by_apt, monkeypatch):
    asked = []
    monkeypatch.setattr(apt, "version", lambda package: asked.append(package) or "0.8.0")
    c = sample_console(tmp_path)
    row = s3_row(c)
    assert [s["command"] for s in row["steps"]] == ["sudo apt install tidewater-s3"] and row["version"] == "0.8.0"
    s3_row(c)
    assert asked == [e["apt"] for e in catalog.load() if e["apt"] and e["state"] == "available"]   # each once, not again on every read of the page


def test_how_to_add_from_source_keeps_its_own_steps(tmp_path):
    row = s3_row(sample_console(tmp_path))
    assert [s["command"] for s in row["steps"]] == ["uv tool install .", "tw-s3 install --apply"]
    assert row["version"] == "0.8.0" and row["apt"] == "tidewater-s3"   # the install line of the tool's own page


def test_for_apt_keeps_what_apt_does_not_know():
    entry = {"id": "s3", "name": "S3", "what": "Buckets.", "state": "available", "version": "0.7.0",
             "steps": [{"say": "Install it:", "command": "uv tool install ."}]}   # a list from before the apt key
    own = {"id": "kites", "name": "Kites", "what": "Kites.", "state": "available", "steps": [{"say": "Ask Ana."}]}
    old, kites = catalog.for_apt(catalog.parse({"tools": [entry, own]}), lambda p: "")
    assert old["steps"][0]["command"] == "sudo apt install tidewater-s3" and old["version"] == "0.7.0"
    assert kites["steps"] == [{"say": "Ask Ana.", "command": ""}]


@pytest.mark.parametrize("dpkg, cache, want", [
    ("installed 0.7.0-1", "Version: 0.8.0-1\n", "0.7.0"),
    ("config-files 0.6.0-1", "Package: tidewater-s3\nVersion: 0.8.0-2\n", "0.8.0"),
    ("", "Version: 1:0.8.0~rc1-1\n", "0.8.0~rc1"),
    ("", "", ""),
    ("", "Version: $(reboot)-1\n", ""),
])
def test_apts_version_as_people_write_it(dpkg, cache, want):
    assert apt.version("tidewater-s3", lambda *a: {"dpkg-query": dpkg, "apt-cache": cache}[a[0]]) == want


# ------------------------------------------------------------------ the label and the version


def test_a_fresh_package_has_no_label_until_someone_sets_one(tmp_path):
    env = {"TIDEWATER_CONSOLE_SETTINGS_FILE": str(ROOT / "packaging/settings.toml")}
    S.read_file(env)
    assert S.load(env).environment == ""
    own = tmp_path / "settings.toml"
    own.write_text('environment = "dev"\n')
    env = {"TIDEWATER_CONSOLE_SETTINGS_FILE": str(own)}
    S.read_file(env)
    assert S.load(env).environment == "dev"


@pytest.mark.parametrize("given, want", [
    ({}, None), ({"TIDEWATER_CONSOLE_ENVIRONMENT": "dev"}, {"name": "dev", "is_prod": False}), ({"TIDEWATER_CONSOLE_ENVIRONMENT": "Prod"}, {"name": "Prod", "is_prod": True})])
def test_the_pages_get_the_label_only_when_it_is_set(tmp_path, given, want):
    c = sample_console(tmp_path, **given)
    c.get("/signin/start", follow_redirects=False)
    assert c.get("/api/v1/me").json()["environment"] == want


def test_the_version_is_the_same_everywhere():
    project = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["version"]
    lock = {p["name"]: p["version"] for p in tomllib.loads((ROOT / "uv.lock").read_text())["package"]}
    assert project == __version__ == lock["tidewater-console"] and tuple(map(int, project.split("."))) >= (0, 3, 0)


# ------------------------------------------------------------------ names


def test_nothing_that_ships_names_an_unreleased_product():
    files = names.shipped()
    assert {"README.md", "CHANGELOG.md", "catalog.json", "first-run.md", "index.html"} <= {p.name for p in files}
    assert names.hits(files) == []


def test_the_names_check_finds_one_in_any_case_and_skips_a_signed_note(tmp_path, capsys):
    name = "In" + "let"
    (tmp_path / "a.js").write_text(f'x="Tidewater {name.upper()}"')
    (tmp_path / "b.md").write_text("fine\nset L" + "LQ_HOME first\n")
    (tmp_path / "ok.svg").write_text(f"<svg><c2pa:manifest>AB{name}CD</c2pa:manifest></svg>")
    (tmp_path / "ok.json").write_text(json.dumps({"integrity": "sha512-0xl" + "Lq"}))
    (tmp_path / "ok.png").write_bytes(b"\x89PNG\xff" + name.encode())
    (tmp_path / f"{name}.txt").write_text("")
    assert names.main([str(tmp_path)]) == 1
    out = capsys.readouterr().out.replace(str(tmp_path) + "/", "")
    assert sorted(line.split(": ", 1)[1] for line in out.splitlines()) == [f"{name}.txt: the file's name", "a.js:1", "b.md:2"]
    (tmp_path / "none").mkdir()
    assert names.main([str(tmp_path / "none")]) == 1   # an empty folder is a mistake, not a pass


def test_the_tools_list_shows_the_version_the_plugged_in_tool_reports(tmp_path, by_apt, monkeypatch):
    monkeypatch.setattr(apt, "version", lambda package: "0.9.0")   # apt has a newer one than the tool that runs
    c = sample_console(tmp_path)
    c.get("/signin/start", follow_redirects=False)
    [own] = [p for p in c.get("/api/v1/plugins").json()["plugins"] if p["id"] == "lamps"]
    c.app.state.catalog.local = catalog.parse({"tools": [
        {"id": own["id"], "name": "Lamps", "what": "Lamps.", "state": "available", "version": "0.0.1 preview", "apt": "tidewater-lamps"}]})
    [row] = c.get("/api/v1/catalog").json()["tools"]
    assert (row["state"], row["version"]) == ("installed", own["version"])


# ------------------------------------------------------------------ Private names


def test_nothing_that_ships_holds_a_private_name():
    files = names.packaged()
    assert len(files) > 100 and any(p.name == "catalog.json" for p in files) and any(p.suffix == ".tsx" for p in files)
    assert names.private_hits(files) == []


def test_neither_the_private_names_nor_their_checksums_are_in_the_repository():
    text = (ROOT / "scripts/shipped_names.py").read_text()
    assert set(re.findall(r"\b[0-9a-f]{64}\b", text)) == names.OURS   # our account, which update_check.py spells out anyway
    assert not hasattr(names, "PRIVATE")


def test_the_private_check_would_catch_one(tmp_path, monkeypatch, capsys):
    """With made-up names: one word, two words, a name_with_underscores, a file's name, and the list kept outside."""
    monkeypatch.delenv("TIDEWATER_PRIVATE_NAMES", raising=False)
    made_up = names.guarded(["zzyzx", "kite ledger", "lamp_gateway"])
    for n, text in enumerate(["# idea from Zzyzx's page", "the job home-zzyzx", "import zzyzx_look", "The Kite  Ledger adds",
                              "the kite-ledger's word", "from lamp_gateway import x"]):
        (tmp_path / f"a{n}.py").write_text(f"fine\n{text}\n")
    (tmp_path / "zzyzx.css").write_text("fine\n")
    (tmp_path / "fine.py").write_text("kites and ledgers, a lamp gateway\n")
    files = sorted(tmp_path.iterdir())
    found = names.private_hits(files, made_up)
    assert found == [*(f"{tmp_path / f'a{n}.py'}:2" for n in range(6)), f"{tmp_path / 'zzyzx.css'}: the file's name"]
    assert names.private_hits(files) == []   # none of them is on the real list

    outside = tmp_path.parent / "names-kept-outside.txt"
    outside.write_text("Kite Ledger\n\n")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(outside))
    assert names.private_hits(files) == [f"{tmp_path / 'a3.py'}:2", f"{tmp_path / 'a4.py'}:2"]
    assert names.main([str(tmp_path)]) == 1
    said = capsys.readouterr().out
    assert "a private name: " in said and "kite" not in said.lower().replace(str(tmp_path).lower(), "")


def test_a_name_of_more_words_is_found_whatever_stands_between_them(tmp_path):
    private = names.guarded(["Kite Ledger", "lamp post keeper", "=Zorn Vale"])
    bad = ["as the kite\nledger does", "# as the Kite\r\n# Ledger does", "// kite\n// ledger", " * kite\n * ledger", "<!-- kite\n     ledger -->",
           'X = ("the kite "\n     "ledger")', "X = ('kite' +\n     f'ledger')", '"kite" "ledger"', r'"kite\nledger"', "<b>kite</b> ledger",
           '<b>kite</b><a\n href="x">ledger</a>', "kite&nbsp;ledger", "a KiteLedger", "KITE_LEDGER = 1",
           "# a lamp\n# post\n# keeper", "LampPostKeeper", "mykiteledger", "a lamp lamp post keeper", "# Zorn\n# Vale's"]
    fine = ["kites\nledger", "the kite and\nthe ledger", "ledger\nkite", "a lamp\npost", "a lamp post\nkeepers", "zorn\nvale", "ZornVale"]
    file = tmp_path / "a.txt"
    for text in bad + fine:
        file.write_text("fine\n" + text + "\nfine\n", newline="")
        assert names.private_hits([file], private) == ([f"{file}:2"] if text in bad else []), text   # the line where the name starts
    file.write_text("<p\n class='x'>one</p>\nkite\nledger, kite ledger\n")
    assert names.private_hits([file], private) == [f"{file}:3", f"{file}:4"]   # a tag over two lines moves no number
    named = tmp_path / "KiteLedger.txt"
    named.write_text("fine\n")
    assert names.private_hits([named], private) == [f"{named}: the file's name"]


def test_a_name_that_is_also_an_everyday_word_is_matched_only_as_written(tmp_path, monkeypatch):
    """The list kept outside (second names clean-up): a "=" line is found as written, as a whole word, and nowhere else;
    the list in the home folder is read when TIDEWATER_PRIVATE_NAMES is not set, and not when it is set to nothing."""
    texts = ["# Zorn, 2026-12-15: the reason", "# Zorn's build 10 test", "zorn the page as read", "a bookzorn, a Zornish word",
             "ZORN_AS_READ = 1", "# as Kite  Ledger asked"]
    for n, text in enumerate(texts):
        (tmp_path / f"b{n}.py").write_text(f"fine\n{text}\n")
    files = sorted(tmp_path.iterdir())
    outside = tmp_path.parent / "names-kept-outside-2.txt"
    outside.write_text("=Zorn\n=\n\n kite   ledger \n")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(outside))
    assert names.private_hits(files) == [f"{tmp_path / f'b{n}.py'}:2" for n in (0, 1, 5)]
    # Not set: the list in the home folder, when this machine has one.
    monkeypatch.delenv("TIDEWATER_PRIVATE_NAMES")
    monkeypatch.setattr(names, "OUTSIDE", outside)
    assert names.private_hits(files) == [f"{tmp_path / f'b{n}.py'}:2" for n in (0, 1, 5)]
    monkeypatch.setattr(names, "OUTSIDE", tmp_path / "not-there.txt")
    assert names.private_names() == frozenset() and names.names_file() is None
    # Set to nothing: no list from outside, also when the home folder has one.
    monkeypatch.setattr(names, "OUTSIDE", outside)
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", "")
    assert names.private_names() == frozenset() and names.private_hits(files) == []


# ------------------------------------------------------------------ the README that goes into the package

# pyproject's readme becomes the package's own description (METADATA), read where there is no repository around it. So it
# has no link to a file beside it and no github.com address of a repository people outside cannot open. Only the README
# is read here: the update addresses in the code are not its business. PUBLIC_REPOS: "owner/name", in small letters, of a
# repository anyone can open; none today.
PUBLIC_REPOS: frozenset[str] = frozenset()
_FENCE = re.compile(r"^(```|~~~).*?^\1", re.M | re.S)
_LINK = re.compile(r"!?\[[^\]]*\]\(\s*<?([^)\s>]+)")
_REF = re.compile(r"^\s*\[[^\]]+\]:\s*(\S+)", re.M)
_TAG = re.compile(r"<(?:img|a)\b[^>]*\b(?:src|href)=[\"']([^\"']+)", re.I)
_ELSEWHERE = re.compile(r"^(?:[a-z][a-z0-9+.-]*:|//)", re.I)
_REPO = re.compile(r"github\.com[/:]([\w.-]+/[\w.-]+)", re.I)


def _slug(heading: str) -> str:
    text = re.sub(r"`|\*|_(?=\w)|(?<=\w)_", "", heading.strip().lower())
    return re.sub(r"[^\w\- ]", "", text).replace(" ", "-")


def packaged_readme_problems(text: str, public: frozenset[str] = PUBLIC_REPOS) -> list[str]:
    """Links in the prose (a fenced block or inline code only shows link syntax); repository addresses anywhere."""
    no_fences = _FENCE.sub("", text)
    prose = re.sub(r"`[^`\n]+`", "", no_fences)
    parts = set()
    for line in no_fences.splitlines():
        if m := re.match(r"#{1,6}\s+(.*?)\s*#*\s*$", line):
            parts.add(_slug(m.group(1)))
    out = []
    for target in _LINK.findall(prose) + _REF.findall(prose) + _TAG.findall(prose):
        if target.startswith("#"):
            if target[1:].lower() not in parts:
                out.append(f"a link to a part that is not there: {target}")
        elif not _ELSEWHERE.match(target):
            out.append(f"a relative link: {target}")
    for repo in _REPO.findall(text):
        if repo.lower().removesuffix(".git").rstrip(".") not in public:
            out.append(f"a repository people outside cannot open: {repo}")
    return out


def test_the_packaged_readme_has_no_relative_link_and_no_private_repository():
    readme = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["readme"]
    assert readme == "README.md"
    text = packaged_readme.without_pictures((ROOT / readme).read_text(encoding="utf-8"))
    assert packaged_readme_problems(text) == []


def test_a_picture_of_the_repository_leaves_the_packaged_readme_with_its_caption():
    text = "Before.\n\n![Home](docs/images/a.png)\n\n*Home, with made-up data.*\n\n**After.** *Stays.*\n"
    assert packaged_readme.without_pictures(text) == "Before.\n\n**After.** *Stays.*\n"
    elsewhere = "![Home](https://example.com/a.png)\n\n*Stays.*\n"
    assert packaged_readme.without_pictures(elsewhere) == elsewhere
    assert 'scripts/packaged_readme.py" "$work/README.md"' in (ROOT / "scripts/deb.sh").read_text()


def test_the_packaged_readme_check_would_catch_each_kind():
    bad = ("# One part\n\n[guide](docs/guide.md) ![picture](docs/images/a.png) [up](../README.md#one-part) [gone](#no-such-part)\n"
           "[fine](#one-part) [web](https://example.com/docs/guide.md) `[syntax](docs/only-shown.md)`\n"
           "[later]: scripts/check.sh\n<img src=\"docs/b.png\">\n"
           "```\ngit clone https://github.com/someone/closed-thing.git\n[in a block](docs/c.md)\n```\n"
           "Releases: https://github.com/someone/open-thing/releases\n")
    assert packaged_readme_problems(bad, frozenset({"someone/open-thing"})) == [
        "a relative link: docs/guide.md", "a relative link: docs/images/a.png", "a relative link: ../README.md#one-part",
        "a link to a part that is not there: #no-such-part", "a relative link: scripts/check.sh", "a relative link: docs/b.png",
        "a repository people outside cannot open: someone/closed-thing.git"]
    assert len(packaged_readme_problems(bad)) == 8
