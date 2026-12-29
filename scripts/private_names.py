#!/usr/bin/env python3
"""Private names and details stay out of every file a public copy of this repository would hold.

    python3 scripts/private_names.py [FILE or FOLDER ...]

With nothing named: every file a public copy would hold (all that git keeps but LEFT_OUT below). Prints each place as file:line
and its kind, never what stands there; exit 1 when there is one. scripts/check.sh runs it, the quick check too, and
scripts/shipped_names.py asks the same search and details() of each of Tidewater's own files in a built package.

Two things are looked for: the names on the list kept outside the repository (scripts/shipped_names.py says where), and the
kinds in DETAILS, which need no list. Where the list is, this computer's user and name and the owner in this repository's
address count as private too: they are read here, not written here. Without the list this says that names were not checked.
A name of more words is found across the end of a line too, behind a comment's sign, in quotes, in strings that are joined, with a
"\\n" or a web tag between its words, and with nothing between them ("Kite Ledger" finds "KiteLedger"; a "=" name does not).
The line where it starts is the one printed.
A name is found inside a longer word too: one of four letters or more anywhere ("--runkiteledger2"). A shorter one stands inside many
everyday words ("ana" in "banana"), so there it counts only where capitals set it apart ("myAnaLamp", "anaLamp"). A "=" name is an
everyday word itself, so it is looked for as a whole word only.
Not looked at: LEFT_OUT, and what is inside pictures. Not found: a name with a word cut in two by a hyphen at the end of a line, and
a name listed with an underscore ("lamp_gateway") when its words stand apart ("a lamp gateway", on one line or two).
"""

from __future__ import annotations

import re
import socket
import subprocess
import sys
from pathlib import Path
from typing import Callable, Iterable

ROOT = Path(__file__).resolve().parent.parent
# What a public copy would leave out: notes about the work itself, lists of weak points, rules for sessions, and the set-up of the owner's own test computer.
LEFT_OUT = ("docs/handoff/", "docs/plans/", "docs/images/", "docs/memory-review/", "docs/review/", "docs/security/", "docs/status.md", "docs/decisions.md",
            "CLAUDE.md", "AGENTS.md", "GEMINI.md", ".claude/", "freshinstall/netboot/", "tests/test_freshinstall_netboot.py")
README_PICTURES = "docs/images/readme/"   # inside a folder of LEFT_OUT, but README.md shows them, so a public copy holds them
# These say where the parts are fetched from, so they hold the owner's name on GitHub until the parts have a public address.
ADDRESSES = {"pyproject.toml", "requirements-dev.txt", "freshinstall/run.sh", "tests/test_freshinstall_run.py", "uv.lock",
             "tidewater_console/catalog.json", "tidewater_console/update_check.py"}
# The one line that names the owner, as LICENSE has it. It may stand in files of these names, whole, and nowhere else.
OWNER_FILES = ("LICENSE", "NOTICE", "copyright")
OWNER_LINE = re.compile(r"^Copyright [0-9]{4} \S.*$", re.M)
# These name the folders of notes as a rule (what CI skips, what a public copy leaves out), not as a place to read.
NOTE_RULES = {".github/workflows/ci.yml", "scripts/fresh_start.py", "scripts/private_names.py", "scripts/shipped_names.py", "tests/test_ci_workflows.py"}
NOTE = "a link to a private note"
MADE_UP = "secret-check: made up"   # a line with a made-up value for a test says so; scripts/precheck.py reads it here too
PEOPLE = "console|pat|you|me|user|someone|x|i"   # the image's own user, and made-up ones
EXAMPLES = "111122223333|123456789012|444455556666"   # AWS's own example accounts
# The addresses that may stand anywhere: the one of a co-author line, the product's own two (the one apt shows for its packages, and the one
# "Report a bug" writes to), and any made-up one at example.com.
OPEN_ADDRESSES = (r"(?:noreply@anthropic\.com|(?:packages|bugs)@tidewater\.tools|[\w.%+-]+@example\.com)"
                  r"(?![A-Za-z0-9]|-*[\w-]*(?:\.[\w-]+)*\.[A-Za-z]{2,})")
# The private details that count in every file: scripts/precheck.py looks for them before each save, notes included, and details() below in what
# a public copy or a package would hold. One list, so that neither check misses what the other knows (tests/test_private_kinds.py).
KINDS = {
    "an account number": re.compile(rf"(?<![0-9])(?!(?:{EXAMPLES})(?![0-9]))[0-9]{{12}}(?![0-9])"),
    "an email address": re.compile(rf"(?<![\w.%+-])(?!{OPEN_ADDRESSES})[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{{2,}}"),
    "an AWS access key ID": re.compile(r"(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])"),
    "a private network address": re.compile(
        r"(?<![0-9.])(?:10\.[0-9]{1,3}|192\.168|172\.(?:1[6-9]|2[0-9]|3[01])|100\.(?:6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7]))\.[0-9]{1,3}\.[0-9]{1,3}(?![0-9])"
        r"|\w\.ts\.net\b"),
}
# Where twelve digits in a row are no account number: in a checksum (a lock file, a release set), and a certificate's date in a picture's signed note.
NO_ACCOUNT = re.compile(r"(?<![0-9A-Za-z])(?:[0-9a-f]{40,}(?![0-9A-Za-z])|sha(?:256|384|512)-[0-9A-Za-z+/=]{43,}"
                        r"|[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])(?:[01][0-9]|2[0-3])[0-5][0-9][0-5][0-9]Z)")
# From here to the end of in_picture(), word for word the same in this script of tidewater-console, tidewater-s3 and
# tidewater-toolkit: each runs before anything is installed, so they can't share one copy. Change all three together.
_PLAIN = "0000|01234567|12345678|1234abcd|0a1b2c3d|0f1e2d3c|0f9e8d7c|0f0e0d0c|11112222|98765432"   # how the made-up ones start
AWS_IDS = {
    # A server, network, disk and so on, the sign-in service and its address: AWS gives each one letters that nobody else has.
    "an id from AWS": re.compile(
        r"(?<![\w-])(?:(?:i|vpc|vpce|subnet|sg|eni|vol|snap|ami|rtb|igw|nat|eipalloc|acl|lt|fs)-(?!" + _PLAIN + r")(?:[0-9a-f]{17}|[0-9a-f]{8})"
        r"|(?:ssoins|ps)-(?!" + _PLAIN + r")[0-9a-f]{16}|d-(?!" + _PLAIN + r")[0-9a-f]{10}"
        r"|(?!1234567890-)[0-9a-f]{10}-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})(?![\w-])"),
    "an account number with dashes": re.compile(r"(?<![\w-])(?!1111-2222-3333|4444-5555-666[67]|1234-5678-9012)[0-9]{4}-[0-9]{4}-[0-9]{4}(?![\w-])"),
}
DRAWN = {"IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "sBIT", "bKGD", "pHYs"}   # the parts of a PNG that make the picture
SIGNED_NOTE = "caBX"   # a signed note of which program gave the file; its words are searched


def in_picture(data: bytes) -> tuple[bool, str]:
    """Whether a picture carries details that do not show (who made it, when, where, with what), and the words of its signed note.
    Only a PNG can be looked into: any other picture, a broken one and one with something behind its end count as carrying some."""
    parts, words, at = list[str](), list[str](), 8
    while data[:8] == b"\x89PNG\r\n\x1a\n" and at + 12 <= len(data) and parts[-1:] != ["IEND"]:
        size, name = int.from_bytes(data[at:at + 4], "big"), data[at + 4:at + 8].decode("latin-1")
        parts.append(name)
        if name == SIGNED_NOTE:
            words += re.findall(r"[ -~]{6,}", data[at + 8:at + 8 + size].decode("latin-1"))
        at += 12 + size
    whole = parts[-1:] == ["IEND"] and at == len(data)
    return not whole or not DRAWN.issuperset(set(parts) - {SIGNED_NOTE}), "\n".join(words)


DETAILS = {
    **AWS_IDS,
    **KINDS,
    "a job remark": re.compile(r"(?i)\bjobs?\s+(?:(?:tidewater|console|redshift|s3|ec2|costs|catalog|toolkit)-[a-z0-9]|[a-z0-9]+(?:-[a-z0-9]+){2})"
                               r"|\(jobs?(?:\s+[a-z0-9]+-|\s*$)|\brelease job r\d"),
    "a home folder": re.compile(rf"(?<![\w.])/(?:home|Users)/(?!(?:{PEOPLE})\b)\w|/srv/(?:projects)\b"),
    # Folders of notes about the work, and a plan named by its file alone ("plan releases.md").
    NOTE: re.compile(r"\bdocs/(?:plans|handoff|design|decisions|review|security)\b|\bhandoff/\d|\bhandover/\w|(?i:\bplan:?\s+[\w-]+\.md\b)"),
}


WORD, JOINED, CASED = re.compile(r"[a-z0-9]+"), re.compile(r"[a-z0-9]+(?:_[a-z0-9]+)+"), re.compile(r"[A-Za-z0-9]+")
# What may stand between two words of a name and is read as a word itself: a written line break, the letters before a quote, a web tag.
BETWEEN = re.compile(r"""\\+[nrt]|(?<![A-Za-z0-9_])(?:[bfru]|[bf]r|r[bf])(?=["'])|</?[a-z][^<>]{0,300}>|&nbsp;""", re.IGNORECASE)


SHORT = 3   # a name of so many letters or fewer is not looked for in the middle of a word


class Guarded(frozenset[str]):
    """The checksums guarded() makes, with the search for the same names inside longer words."""
    inside: re.Pattern[str] | None = None


def inside_words(names: Iterable[str]) -> re.Pattern[str] | None:
    """Finds each name inside longer words: a long one anywhere, a short one only as a word of its own or set apart by capitals."""
    ways = list[str]()
    for name in sorted(set(names), key=lambda n: (-len(n), n)):
        any_case = re.escape(name)
        if len(name) > SHORT:
            ways.append(f"(?i:{any_case})")
        elif len(name) == SHORT:
            capital, small = re.escape(name.capitalize()), re.escape(name.lower())
            ways += [f"(?i:(?<![a-z0-9]){any_case}(?![a-z0-9]))", f"(?<![A-Z0-9]){capital}(?![a-z0-9])", f"(?<![A-Za-z0-9]){small}(?=[A-Z])"]
    return re.compile("|".join(ways)) if ways else None


def guarded(lines: Iterable[str]) -> Guarded:
    """What name_hits() looks for, from the lines of the list: a checksum of each name, of a name of more words also written as one, and of
    how it starts ("kite " for "kite ledger"), so that a name of any length is followed word by word."""
    from shipped_names import digest, exact
    out, written_as_one = set[str](), set[str]()
    for line in lines:
        how, words = (exact, line.strip()[1:].split()) if line.strip().startswith("=") else (digest, line.split())
        if words:
            out |= {how(" ".join(words)), *(how(" ".join(words[:n]) + " ") for n in range(1, len(words)))}
            if how is digest:
                out.add(how("".join(words)))
                written_as_one.add("".join(words))
    found = Guarded(out)
    found.inside = inside_words(written_as_one)
    return found


def listed() -> Guarded:
    """The names of the list outside the repository, as guarded() makes them; none without a list."""
    from shipped_names import names_file
    kept = names_file()
    return guarded(Path(kept).read_text(encoding="utf-8").splitlines() if kept else [])


def name_finder(private: frozenset[str]) -> Callable[[str], set[int]]:
    """Says of a whole text on which lines a name starts; private is what guarded() made of the list."""
    from shipped_names import digest, exact
    known, inside = dict[tuple[Callable[[str], str], str], bool](), getattr(private, "inside", None)

    def named(text: str, how: Callable[[str], str]) -> bool:
        if (how, text) not in known:
            known[how, text] = how(text) in private
        return known[how, text]

    def starts(text: str, word: re.Pattern[str], how: Callable[[str], str]) -> set[int]:
        """The line of each name in a text, read as one row of words whatever stands between them."""
        words, lines = list(word.finditer(text)), set[int]()
        for i, first in enumerate(words):
            name, after = first[0], i + 1
            while not named(name, how) and after < len(words) and named(name + " ", how):
                name, after = f"{name} {words[after][0]}", after + 1
            if named(name, how):
                lines.add(len(text[:first.end()].splitlines()))
        return lines

    def places(text: str) -> set[int]:
        if not private:
            return set()
        # Read as it stands, and once more without what BETWEEN names (spaces instead, the line ends kept).
        plain = BETWEEN.sub(lambda m: "".join(c if c.isspace() else " " for c in m[0]), text)
        longer = {len(text[:m.end()].splitlines()) for m in inside.finditer(text)} if inside else set[int]()
        return longer | {n for one in {text, plain} for n in (*starts(one.lower(), WORD, digest), *starts(one.lower(), JOINED, digest),
                                                              *starts(one, CASED, exact))}   # as written, for the "=" names
    return places


def without_owner_line(name: str, text: str) -> str:
    """The text without the owner's line, where a file of this name may have it: an empty line stands there instead. The same line with one
    word more or less stays, and is searched."""
    licence = ROOT / "LICENSE"
    owner = OWNER_LINE.search(licence.read_text(encoding="utf-8")) if Path(name).name in OWNER_FILES and licence.is_file() else None
    return "\n".join("" if line.strip() == owner[0] else line for line in text.split("\n")) if owner else text


def name_hits(files: list[Path], private: frozenset[str] | None = None) -> list[str]:
    """Each place that holds a name of the list, as file:line of its first word; never the name."""
    from shipped_names import SIGNED
    private = listed() if private is None else private
    places, out = name_finder(private), list[str]()
    for p in files if private else []:
        if places(p.name):
            out.append(f"{p}: the file's name")
        try:
            text = SIGNED.sub(lambda m: "\n" * m.group(0).count("\n"), p.read_bytes().decode("utf-8"))
        except UnicodeDecodeError:
            continue
        out += [f"{p}:{n}" for n in sorted(places(without_owner_line(p.name, text)))]
    return out


def github_owner(root: Path = ROOT) -> str:
    """The account in this repository's address; "" when there is none."""
    try:
        origin = subprocess.run(["git", "remote", "get-url", "origin"], cwd=root, check=False, capture_output=True, text=True).stdout
    except OSError:
        return ""
    found = re.search(r"[:/]([\w.-]+)/[\w.-]+\s*$", origin)
    return found[1] if found else ""


def bug_list(root: Path = ROOT) -> str:
    """The one address of ours that ships: the console's list of bugs on GitHub, which "Report a bug" links to. Only a person's press opens it.
    It is read where the pages have it, so nothing but that very address is let through; "" when it is not there."""
    try:
        found = re.search(r'^const ISSUES = "(https://github\.com/[\w.-]+/[\w.-]+/issues)";$', (root / "web/src/lib/bug-report.ts").read_text(encoding="utf-8"), re.M)
    except OSError:
        return ""
    return found[1] if found else ""


def own_words(root: Path = ROOT) -> tuple[re.Pattern[str] | None, re.Pattern[str] | None]:
    """This computer's user and name; and the owner on GitHub."""
    words = {Path.home().name, socket.gethostname().split(".")[0]} - {"root", "localhost", "user", "ubuntu", "console", "runner"}
    return inside_words(words), inside_words({github_owner(root)})


def details(text: str, own: tuple[re.Pattern[str] | None, re.Pattern[str] | None] = (None, None), address: bool = False) -> list[tuple[int, str]]:
    """Each line that holds a private detail, with its kind; never what stands there. address: the owner on GitHub may stand in it."""
    out = []
    computer, owner = own
    if known := bug_list():
        text = text.replace(known, "")
    for n, line in enumerate(text.splitlines(), 1):
        if MADE_UP in line:
            continue
        plain = NO_ACCOUNT.sub("", line)
        out += [(n, kind) for kind, found in DETAILS.items() if found.search(plain)]
        if owner and not address and owner.search(line):
            out.append((n, "the owner on GitHub"))
        if computer and computer.search(owner.sub("", line) if owner else line):
            out.append((n, "this computer or its user"))
    return out


def left_out(name: str) -> bool:
    """Whether a public copy leaves this file out."""
    return name.startswith(LEFT_OUT) and not name.startswith(README_PICTURES)


def public(root: Path = ROOT) -> list[Path]:
    """What git keeps, and new files it would, without what is left out."""
    listed = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "-z"], cwd=root, check=True, capture_output=True, text=True)
    return sorted(root / name for name in set(listed.stdout.split("\0")) if name and not left_out(name) and (root / name).is_file())


def main(argv: list[str]) -> int:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import shipped_names as shipped   # the list, and how a name is looked for
    files = sorted(p for a in argv for p in ([Path(a)] if Path(a).is_file() else Path(a).rglob("*")) if p.is_file()) if argv else public()
    files = [p for p in files if not p.resolve().as_posix().endswith(shipped.OTHERS)]
    if not files:
        print("private details: nothing to look at")
        return 1
    known = bool(shipped.private_names())
    own = own_words() if known else (None, None)
    found = [f"a private name: {line}" for line in name_hits(files)]
    # The work queue's name is looked for by shipped_names.py, which has to spell it in two halves.
    found += [f"a name that is not released yet: {line}" for line in shipped.hits(files)]
    for p in files:
        try:
            text = shipped.SIGNED.sub(lambda m: "\n" * m.group(0).count("\n"), p.read_text(encoding="utf-8"))
        except UnicodeDecodeError:
            continue
        rel = p.resolve().relative_to(ROOT).as_posix() if p.resolve().is_relative_to(ROOT) else ""
        found += [f"{kind}: {p}:{n}" for n, kind in details(without_owner_line(p.name, text), own, rel in ADDRESSES) if kind != NOTE or rel not in NOTE_RULES]
    for line in found:
        print(line)
    if not known:
        print("private names: not checked, the list kept outside the repository is not on this machine; other private details were")
    elif not found:
        print(f"private details: none ({len(files)} files)")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
