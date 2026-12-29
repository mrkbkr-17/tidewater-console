"""No private name or detail in what a public copy of this repository would hold, or in a package (scripts/private_names.py,
scripts/shipped_names.py). Every value here is made up, and put together from halves so that this file passes the check itself."""

from __future__ import annotations

import importlib.util
import io
import re
import subprocess
import sys
import tarfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
_spec = importlib.util.spec_from_file_location("private_names", ROOT / "scripts/private_names.py")
private = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(private)
import shipped_names as shipped  # noqa: E402

KINDS = {
    "a job remark": ["one line (jo" "b tidewater-lamp-fix)", "# it ran over the line (jo" "b", "since jo" "b lamp-shade-colour it is so"],
    "a home folder": ["see /ho" "me/ana/notes", "in /srv/pro" "jects/lamps"],
    "a private network address": ["http://192." "168.7.9:80/", "at 10." "1.2.3", "lamp.tail1.ts" ".net"],
    "an account number": ["account 98765" "4321098 it is"],
    "an id from AWS": ["on i-0c5" "d9e8f7a6b43210", "vpc-9ab" "87c6d", "ssoins-72" "23f0a1b2c3d4e5", "at d-90" "1a2b3c4d", "906" "1f2a3b4-0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d"],
    "an account number with dashes": ["account 9876-" "5432-1098"],
    "an email address": ["write to ana@" "lamps.shop"],
    "a link to a private note": ["see docs/hand" "off/2026-01-02-lamps.md"],
}
FINE = ["the install job is done", "a jobs list", "/home/console/.config", "https://console.aws.amazon.com/organizations/v2/home/accounts",
        "127.0.0.1 and 0.0.0.0", "account 123456789012", "ana@example.com", "v1.10.1.2.3", "a handoff to the next step",
        "i-00000000000000001 in vpc-0a1b2c3d4e5f60718", "d-1234567890.awsapps.com", "4444-5555-6666", "0a1b2c3d-1111-2222-3333-abcdefabcdef"]


@pytest.mark.parametrize("kind", KINDS)
def test_each_kind_is_found_and_only_its_kind_is_said(kind):
    for line in KINDS[kind]:
        assert private.details(f"fine\n{line}\n") == [(2, kind)], kind


def test_everyday_text_passes():
    assert private.details("\n".join(FINE)) == []


def test_a_made_up_value_may_say_so():
    assert private.details(KINDS["an account number"][0] + "  # " + private.MADE_UP) == []


def test_this_computer_and_the_owner():
    own = (private.inside_words({"ana"}), private.inside_words({"ana-7"}))
    assert private.details("made on Ana's\nana-7/lamps\nbanana", own) == [(1, "this computer or its user"), (2, "the owner on GitHub")]
    assert private.details("ana-7/lamps", own, address=True) == []           # where the parts are fetched from
    assert private.details("ana at ana-7/lamps", own, address=True) == [(1, "this computer or its user")]


def test_the_bug_list_is_the_one_address_of_ours_that_ships(monkeypatch):
    import shipped_names as shipped
    known = private.bug_list()
    owner = known.split("/")[3]
    monkeypatch.setattr(shipped, "OURS", frozenset({shipped.digest(owner)}))
    own = (None, private.inside_words({owner}))
    for text, found in ((f"{known}/new?title=x", False), (known.replace("/issues", "/releases"), True), (f"{known} https://github.com/{owner}/other", True)):
        assert shipped.has_our_address(text.encode()) is found
        assert bool(private.details(text, own)) is found


def test_every_file_a_public_copy_would_hold_is_clean(monkeypatch, capsys):
    held = {p.relative_to(ROOT).as_posix() for p in private.public()}
    assert {"README.md", "scripts/deb.sh", "tests/test_private_names.py", "docs/apt.md", ".github/workflows/ci.yml", "web/src/App.tsx"} <= held
    assert not any(private.left_out(name) or name.startswith(("docs/rev" "iew/", "docs/secu" "rity/")) for name in held)
    assert {name for name in held if name.startswith("docs/images/")} == {"docs/images/readme/home.png"}   # the one README.md shows
    assert private.main([]) == 0, capsys.readouterr().out


def test_without_the_list_it_says_so_and_the_other_kinds_still_count(tmp_path, monkeypatch, capsys):
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", "")
    file = tmp_path / "a.md"
    file.write_text("fine\n")
    assert private.main([str(tmp_path)]) == 0 and "not checked" in capsys.readouterr().out
    file.write_text(KINDS["an email address"][0])
    assert private.main([str(tmp_path)]) == 1
    said = capsys.readouterr().out
    assert f"an email address: {file}:1" in said and "lamps" not in said


def _deb(folder: Path, files: dict[str, bytes], monkeypatch, own: dict[str, bytes] | None = None) -> Path:
    """A package as dpkg-deb would give it: only its two lists of files are asked for."""
    def tar(entries):
        out = io.BytesIO()
        with tarfile.open(fileobj=out, mode="w") as t:
            for name, data in entries.items():
                info = tarfile.TarInfo(name)
                info.size = len(data)
                t.addfile(info, io.BytesIO(data))
        return out.getvalue()
    parts = {"--ctrl-tarfile": tar({"./control": b"Package: lamps\n", **(own or {})}), "--fsys-tarfile": tar(files)}
    monkeypatch.setattr(shipped.subprocess, "run", lambda cmd, **kw: subprocess.CompletedProcess(cmd, 0, stdout=parts.get(cmd[1], b"")))
    return folder / "lamps.deb"


def test_a_package_with_a_private_detail_is_stopped_also_a_compiled_one(tmp_path, monkeypatch):
    import marshal
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", "")
    remark = KINDS["a job remark"][0]
    compiled = importlib.util.MAGIC_NUMBER + b"\0" * 12 + marshal.dumps(compile(f'"""{remark}"""', "lamps.py", "exec"))
    site = "./opt/python/lib/python3.13/site-packages/"
    deb = _deb(tmp_path, {site + "tidewater_lamps/a.py": f"# {remark}\n".encode(), site + "tidewater_lamps/a.pyc": compiled,
                          site + "tidewater_lamps/b.py": b"fine\n", site + "other/c.py": f"# {remark}\n".encode()}, monkeypatch)
    found, read = shipped.package_names(deb)
    assert [re.sub(r".*/", "", line) for line in found] == ["a.py (a job remark)", "a.pyc (a job remark)"] and read == 4


def test_the_licence_texts_of_the_pages_packages_are_other_people_s_words(tmp_path, monkeypatch):
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", "")
    site, words = "./opt/python/lib/python3.13/site-packages/tidewater_lamps/", KINDS["an email address"][0].encode()
    deb = _deb(tmp_path, {site + "web/licences.txt": words, site + "web/other.txt": words}, monkeypatch)
    assert [re.sub(r".*/", "", line) for line in shipped.package_names(deb)[0]] == ["other.txt (an email address)"]


def test_a_checksum_that_spells_a_name_by_chance_is_no_find_but_a_file_name_is(tmp_path, monkeypatch):
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", "")
    word = "l" + "lq"
    record = "./opt/python/lib/python3.13/site-packages/tidewater_lamps-1.0.dist-info/RECORD"
    chance = f"tidewater_lamps/a.py,sha256={'A' * 39}+{word},12\n".replace("+", "-")
    assert shipped.package_names(_deb(tmp_path, {record: chance.encode()}, monkeypatch))[0] == []
    named = f"tidewater_lamps/{word}.py,sha256={'A' * 43},12\n"
    assert len(shipped.package_names(_deb(tmp_path, {record: named.encode()}, monkeypatch))[0]) == 1
    number = KINDS["an account number"][0].split()[1]   # twelve digits in a row also stand in a checksum of the package's own list
    for line, finds in ((f"{'a' * 10}{number}{'b' * 10}  opt/a.py\n", 0), (f"{'a' * 32}  opt/{number}.py\n", 1), (f"{number}\n", 1)):
        assert len(shipped.package_names(_deb(tmp_path, {}, monkeypatch, {"./md5sums": line.encode()}))[0]) == finds


def test_a_package_with_a_name_over_two_lines_is_stopped_and_the_name_is_not_printed(tmp_path, monkeypatch, capsys):
    import gzip
    import marshal
    kept = tmp_path / "kept-outside.txt"
    kept.write_text("Kite Ledger\n")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(kept))
    monkeypatch.setattr(shipped, "own_words", lambda: (None, None))   # it asks git, which the stand-in below answers for dpkg-deb
    split = "fine\n# as the kite\n# ledger does\n"
    compiled = importlib.util.MAGIC_NUMBER + b"\0" * 12 + marshal.dumps(compile('"""As the kite\nledger does."""', "lamps.py", "exec"))
    site = "./opt/python/lib/python3.13/site-packages/"
    deb = _deb(tmp_path, {site + "tidewater_lamps/a.py": split.encode(), site + "tidewater_lamps/a.pyc": compiled,
                          "./usr/share/doc/lamps/changelog.gz": gzip.compress(split.encode()), site + "tidewater_lamps/b.py": b"a kite\nand a ledger\n",
                          site + "other/c.py": split.encode()}, monkeypatch)
    found, read = shipped.package_names(deb)
    assert [re.sub(r".*/", "", line) for line in found] == ["a.py (file)", "a.pyc (compiled file)", "changelog.gz (compressed file)"] and read == 5
    assert shipped.main([str(deb)]) == 1
    assert "kite" not in capsys.readouterr().out.lower()
    pages = tmp_path / "pages"
    pages.mkdir()
    (pages / "a.md").write_text(split)
    assert shipped.private_hits([pages / "a.md"]) == [f"{pages / 'a.md'}:2"]


def test_a_name_of_more_words_is_found_whatever_stands_between_them(tmp_path):
    names = private.guarded(["Kite Ledger", "lamp post keeper", "=Zorn Vale", "lamp_gateway", "zzyzx"])
    bad = ["as the kite\nledger does", "# as the Kite\r\n# Ledger does", "// kite\n// ledger", " * kite\n * ledger", "<!-- kite\n     ledger -->",
           'X = ("the kite "\n     "ledger")', "X = ('kite' +\n     f'ledger')", 'X = "kite" rb"ledger"', '["kite",\n\n "ledger"]',
           r'"kite\nledger"', "<b>kite</b> ledger", '<b>kite</b><a\n href="x">ledger</a>', "kite&nbsp;ledger", "the kite-ledger's word",
           "a KiteLedger", "kiteledger.example", "KITE_LEDGER = 1", "# a lamp\n# post\n# keeper", "a lamp lamp post keeper",
           "# Zorn\n# Vale's", "Zorn Vale", "from lamp_gateway import x", "import zzyzx_look", "run --mykiteledger2", "zzyzxes", "my_lamp_gateway_2"]
    fine = ["kites\nledger", "the kite and\nthe ledger", "ledger\nkite", "a lamp\npost", "a lamp post\nkeepers", "zorn\nvale", "ZornVale",
            "a lamp gateway", "kite", "MyZornValeLamp"]
    page = tmp_path / "a.txt"
    for text, found in [*((text, [f"{page}:2"]) for text in bad), *((text, []) for text in fine)]:
        page.write_text("fine\n" + text + "\nfine\n", newline="")
        assert private.name_hits([page], names) == found, text      # the line where the name starts
    page.write_text("<p\n class='x'>one</p>\nkite\nledger, kite ledger\n")
    assert private.name_hits([page], names) == [f"{page}:3", f"{page}:4"]   # a tag over two lines moves no number
    named = tmp_path / "KiteLedger.txt"
    named.write_text("fine\n")
    assert private.name_hits([named], names) == [f"{named}: the file's name"]


def test_a_short_name_inside_a_word_counts_only_where_capitals_set_it_apart(tmp_path):
    page, names = tmp_path / "a.txt", private.guarded(["Ana"])
    for text in ("ana's", "ANA", "myAnaLamp", "anaLamp", "ana_lamp"):
        page.write_text(text)
        assert private.name_hits([page], names) == [f"{page}:1"], text
    for text in ("banana", "analog", "Banana", "BANANAS", "Analog", "x9ana"):
        page.write_text(text)
        assert private.name_hits([page], names) == [], text


def test_the_check_stops_a_name_over_two_lines_and_never_prints_it(tmp_path, monkeypatch, capsys):
    kept, folder = tmp_path / "kept-outside.txt", tmp_path / "public"
    kept.write_text("Kite Ledger\n\n=\n")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(kept))
    folder.mkdir()
    (folder / "a.md").write_text("fine\nas the kite\nledger does\n")
    assert private.main([str(folder)]) == 1
    said = capsys.readouterr().out
    assert f"a private name: {folder / 'a.md'}:2" in said and "kite" not in said.lower()
    (folder / "a.md").write_text("fine\n")
    assert private.main([str(folder)]) == 0


def test_a_name_over_two_lines_is_found_in_a_package_but_not_put_together_from_two_pieces(tmp_path, monkeypatch):
    import marshal
    listed = tmp_path / "names.txt"
    listed.write_text("Kite Ledger\n")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(listed))
    monkeypatch.setattr(shipped, "own_words", lambda: (None, None))   # it asks git, which _deb() stands in for

    def compiled(*texts):
        return importlib.util.MAGIC_NUMBER + b"\0" * 12 + marshal.dumps(compile("X = 1", "lamps.py", "exec").replace(co_consts=texts))
    site = "./opt/python/lib/python3.13/site-packages/tidewater_lamps/"
    deb = _deb(tmp_path, {site + "a.py": b"# For the Kite\n# Ledger.\n", site + "b.pyc": compiled("For the Kite\n    Ledger."),
                          site + "c.pyc": compiled("ledger", "a kite", "ledger"), site + "d.py": b"a kite\n"}, monkeypatch)
    found, _ = shipped.package_names(deb)
    assert [re.sub(r".*/", "", line) for line in found] == ["a.py (file)", "b.pyc (compiled file)"]


@pytest.fixture
def owner_line(tmp_path, monkeypatch):
    """The owner's line, with every name in it on the list. Read from LICENSE, never written here: a test is searched too."""
    line = private.OWNER_LINE.search((ROOT / "LICENSE").read_text(encoding="utf-8"))[0]
    name, account = re.fullmatch(r"Copyright [0-9]{4} (.+) \((.+)\)", line).groups()
    (tmp_path / "list.txt").write_text(f"{name}\n{account}\n", encoding="utf-8")
    monkeypatch.setenv("TIDEWATER_PRIVATE_NAMES", str(tmp_path / "list.txt"))
    return line


def wrong_lines(line: str) -> list[str]:
    """One word more, one less, or something before it."""
    return [f"{line} too", f"The {line}", f"Copyright: {line}", line.replace("Copyright ", ""), line.split(" (")[0]]


def test_the_owner_s_line_passes_whole_and_only_where_it_belongs(tmp_path, owner_line):
    def found(name: str, text: str) -> list[str]:
        (tmp_path / name).write_text(text, encoding="utf-8")
        return [place.rsplit("/", 1)[1] for place in private.name_hits([tmp_path / name])]

    for name in private.OWNER_FILES:
        assert found(name, f"Made up\n{owner_line}\n") == found(name, f"Copyright:\n {owner_line}\n") == [], name
        for wrong in wrong_lines(owner_line):
            assert found(name, f"{owner_line}\n{wrong}\n") == [f"{name}:2"], name
    assert found("README.md", f"{owner_line}\n") == ["README.md:1"]


def test_the_owner_s_line_passes_in_a_package_too_and_nothing_wider(tmp_path, monkeypatch, owner_line):
    where, own = "./usr/share/doc/lamps/", private.own_words()
    monkeypatch.setattr(shipped, "own_words", lambda: own)   # asked of git before the stand-in answers for dpkg-deb
    assert shipped.package_names(_deb(tmp_path, {where + "copyright": f"Copyright:\n {owner_line}\n".encode()}, monkeypatch))[0] == []
    for file, line in [("README", owner_line), *(("copyright", wrong) for wrong in wrong_lines(owner_line))]:
        found = shipped.package_names(_deb(tmp_path, {where + file: f"{line}\n".encode()}, monkeypatch))[0]
        assert found and all(f"{where}{file} (" in one for one in found)


def test_both_checks_run_it():
    text = (ROOT / "scripts/check.sh").read_text()
    quick, full = text.split("  exit 0\nfi\n", 1)
    assert "python3 scripts/private_names.py" in quick and "python3 scripts/private_names.py" in full
