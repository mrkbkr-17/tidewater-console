"""The kinds of private details that both checks look for (scripts/private_names.py, KINDS) find everything that either check found when each had a
list of its own. Those two lists are kept here as they were. Every value is made up, and put together from halves so that this file passes too."""

from __future__ import annotations

import importlib.util
import itertools
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))


def load(name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / "scripts" / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


private, precheck = load("private_names"), load("precheck")
AWS_EXAMPLES = "111122223333|123456789012|444455556666"
LET_THROUGH = {"noreply@anthropic.com", "packages@tidewater.tools", "bugs@tidewater.tools"}
SAVED = {      # scripts/precheck.py until 28 December 2026
    "an account number": re.compile(r"(?<![0-9])[0-9]{12}(?![0-9])"),
    "an email address": re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"),
    "an AWS access key ID": re.compile(r"(?<![A-Z0-9])(AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])"),
    "a private network address": re.compile(r"(?<![0-9.])(10\.[0-9]{1,3}|192\.168|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9]{1,3}\.[0-9]{1,3}(?![0-9])")}
PUBLIC = {     # scripts/private_names.py until then
    "a private network address": re.compile(
        r"(?<![\w.])(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\.\d{1,3}\.\d{1,3}(?!\w|\.\d)"
        r"|\w\.ts\.net\b"),
    "an account number": re.compile(rf"(?<![\w.])(?!(?:{AWS_EXAMPLES})\b)[0-9]{{12}}(?!\w|\.\d)"),
    "an email address": re.compile(r"[\w.+-]+@(?!example\.(?:com|org|net)\b|tidewater\.tools\b|github\.com\b|anthropic\.com\b)"
                                   r"[\w-]+(?:\.[\w-]+)*\.(?!(?:test|example|invalid)\b)[a-z]{2,}\b")}
SAMPLES = {
    "an account number": ["98765" "4321098", "00000" "0000001", "1234" "56789013"],
    "an email address": ["ana@" "lamps.shop", "a.b+c%d@" "mail.lamps.co.uk", "ana@" "example.org", "ana@" "lamps.test", "someone@" "tidewater.tools", "Ana_1@" "LAMPS.SHOP",
                         "é@" "lampes.fr", "ana@" "my_lamps.shop", "ana@" "example.com.lamps.shop", "git@" "github.com", "xnoreply@" "anthropic.com", "ana@" "xexample.com"],
    "an AWS access key ID": ["AKIA" "ABCDEFGHIJ234567", "ASIA" "ABCDEFGHIJ234567"],
    "a private network address": ["10." "1.2.3", "192." "168.7.9", "172." "16.0.1", "172." "31.255.255", "100." "64.0.1", "100." "127.9.9", "lamp.tail1.ts" ".net"]}
AROUND = ["", " ", "a", "Z", "_", ".", "-", "/", ":", "=", "'", '"', "<", ">", "7", "%", "+", ".1", "1.", ".a", "\\n", "é"]
FINE = ["account 123456789012", "'111122223333'", "444455556666,", "arn:aws:iam::123456789012:role/lamps", "ana@example.com", "<ana@example.com>.", "ana@example.com-",
        "Co-Authored-By: Lamp <noreply@anthropic.com>", "mailto:bugs@tidewater.tools", "Tidewater <packages@tidewater.tools>", "127.0.0.1", "v1.10.1.2.3", "172.15.0.1",
        "100.63.0.1", "react@18.2.0", "1234567890123"]


def found_before(kind: str, text: str) -> bool:
    by_saved = any(not (kind == "an account number" and m[0] in AWS_EXAMPLES.split("|") or kind == "an email address" and (
        m[0] in LET_THROUGH or m[0].endswith("@example.com"))) for m in SAVED[kind].finditer(text))
    return by_saved or (kind in PUBLIC and PUBLIC[kind].search(text) is not None)


@pytest.mark.parametrize("kind", SAMPLES)
def test_all_that_either_check_found_is_found(kind):
    tried = 0
    for sample, before, after in itertools.product(SAMPLES[kind], AROUND, AROUND):
        text = before + sample + after
        if found_before(kind, text):
            tried += 1
            assert private.KINDS[kind].search(text), (kind, before, after)
            assert (1, kind) in private.details(text), (kind, before, after)
    assert tried > 100


def test_what_may_stand_there_still_may():
    for text in FINE:
        assert not any(found_before(kind, text) for kind in SAMPLES), text
        assert not any(kind.search(text) for kind in private.KINDS.values()), text


def test_a_checksum_and_a_certificate_s_date_are_no_account_number():
    """The lock files and the release sets are full of checksums, and twelve digits in a row come up in one by chance."""
    checksum = "ab98765" "4321098c" + "0f" * 25
    assert private.details(f'"sha256": "{checksum}"') == [] and private.details("sha512-a/98765" "4321098/" + "Ab1" * 24 + "==") == []
    assert private.details("Root CA0\n2608071" "84356Z0D1\n") == [] and private.details("2608071" "84356") == [(1, "an account number")]


def test_the_check_before_a_save_reads_the_same_list(tmp_path):
    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    for n, (kind, samples) in enumerate(SAMPLES.items()):
        (tmp_path / f"{n}.txt").write_text(f"fine\n{samples[0]}\n")
    assert precheck.problems(tmp_path) == [f"{n}.txt:2 holds {kind}" for n, kind in enumerate(SAMPLES)]
