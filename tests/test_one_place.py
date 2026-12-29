"""What the console and the tools share is the toolkit's own code. These hold what the console wrote, signed and said before it used
that code: the shared files stay the same letter for letter, so an older tool still reads them, and a signed note stays the same."""

import datetime
import subprocess
import sys
import tomllib
from pathlib import Path

import pytest

from tidewater_console import naming_rules as NR, signed_note, tag_rules as TR, tags_used as TU
from tidewater_console.plugins import client
from tidewater_console.session import AwsIdentity

SECRET = "t" * 40


def test_a_signed_note_is_the_same_as_before():
    assert client.sign_alone(SECRET, "harbor", 1_000_000.7) == (
        "v1-needs.eyJhdWQiOiJoYXJib3IiLCJleHAiOjEwMDAxMjAsImlhdCI6MTA"
        "wMDAwMCwic3ViIjoiY29uc29sZSJ9.HlMYn7CGBIBwDDCTpLljamyimuHnFkxqgA14BTMd4pA")
    assert client.sign_person(SECRET, "7", "Zoë", ["admin"], "harbor", now=1_000_000.7, team=True, list_key="k1") == (
        "v1.eyJhdWQiOiJoYXJib3IiLCJleHAiOjEwMDAxMjAsImlhdCI6MTAwMDAwMCwibGlzdF9rZXkiOiJrMSIsIm5hbWUiOiJab1x1M"
        "DBlYiIsInJvbGVzIjpbImFkbWluIl0sInN1YiI6IjciLCJ0ZWFtIjp0cnVlfQ.SQuklxLXpEDwgVMKciDl9KUpQii8HXpFHoqdIp"
        "PTnFY")
    assert client.sign_person(SECRET, "7", "Ana", [], "harbor", now=1_000_000, seconds=30, aws=AwsIdentity("ana", ("g-1",), True),
                              user_self_service_on=True) == (
        "v1.eyJhdWQiOiJoYXJib3IiLCJleHAiOjEwMDAwMzAsImdyb3VwcyI6WyJnLTEiXSwiZ3JvdXBzX2NvbXBsZXRlIjp0cnVlLCJpYXQiOjEwMDA"
        "wMDAsIm15X2FjY2Vzc19vbiI6dHJ1ZSwibmFtZSI6IkFuYSIsInJvbGVzIjpbXSwic3ViIjoiNyIsInRlYW0iOmZhbHNlLCJ1c2VyX3NlbGZfc"
        "2VydmljZV9vbiI6dHJ1ZSwidXNlcm5hbWUiOiJhbmEifQ._HwdttEfvXeNltEGojhU3jCXk5zJHehdMP8Fcjl98xI")
    assert signed_note.sign(SECRET.encode(), "v1-app", {"b": 1, "a": "ü"}) == (
        "v1-app.eyJhIjoiXHUwMGZjIiwiYiI6MX0.xGopEL6d6AIj-C9xXUwgIqgCK68sxMnOk6RJWGbvq6U")


NAMING = r'''# Naming patterns for every Tidewater tool on this machine (the console's Settings > Naming page
# edits this file). Parts: {scope} (project, or a person's short name), {environment},
# {region_short}, {code}; each service's adapter checks its own limits.
version = 1

[s3]
pattern = "{scope}-{code}"

[redshift_schema]
pattern = "{scope}_x"

[ec2_server]
pattern = "{scope}-{code}"

["o'x"]
"a b" = [1, 2.5, true, {z = "q\u007f\n"}]
d = 2026-01-02
'''


def test_the_naming_file_is_the_same_as_before():
    others = {"ec2_server": {"pattern": "{scope}-{code}"},
              "o'x": {"a b": [1, 2.5, True, {"z": "q\x7f\n"}], "d": datetime.date(2026, 1, 2)}}
    text = NR.naming_text({"redshift_schema": "{scope}_x", "s3": "{scope}-{code}"}, others)
    assert text == NAMING
    assert tomllib.loads(text)["o'x"] == others["o'x"]


def test_the_tags_file_is_the_same_as_before():
    rules = TR.check_rules([{"key": "Owner", "values": [], "help": 'Who "owns" it \\ é'},
                            {"key": "team", "rule": "suggested", "values": ["data", "web"], "new_values": True}])
    top = ("# Tag rules for every Tidewater tool on this machine (the console's Settings > Tags page\n"
           "# edits this file). rule: required or suggested; values: the values to pick from, empty for any;\n"
           "# new_values = true: people may also type a new value; other_tags = true: people may also type their own tags.\n"
           "version = 1\n")
    rows = ('\n[[tag]]\nkey = "Owner"\nrule = "required"\nvalues = []\nhelp = "Who \\"owns\\" it \\\\ é"\n'
            '\n[[tag]]\nkey = "team"\nrule = "suggested"\nvalues = ["data", "web"]\nnew_values = true\nhelp = ""\n')
    assert TR.rules_text(rules) == top + rows
    assert TR.rules_text(rules, True) == top + "other_tags = true\n" + rows


ONLY = "Between the parts {} pattern may hold only lowercase letters, digits and {}; not {}."


@pytest.mark.parametrize("service, pattern, words", [
    ("s3", " ", "Give the S3 bucket pattern, like {scope}-{environment}-{region_short}-{code}."),
    ("s3", "x" * 121, "A pattern is at most 120 characters."),
    ("s3", "{scope", "Write each part as {name}, like {scope}."),
    ("s3", "{scope}-{zone}", "An S3 bucket pattern may use only {account}, {code}, {environment}, {owner}, {project}, {purpose}, "
                             "{region}, {region_short}, {scope}; not {zone}."),
    ("s3", "{code}x", "A pattern needs {owner} or {project} or {scope}, so it says who it is for."),
    ("s3", "{scope}", "A pattern needs {account} or {code}, so names stay apart."),
    ("s3", "{scope}–{code}", ONLY.format("an S3 bucket", "single hyphens", "“–” (en dash)")),
    ("redshift_schema", "{scope}-{code}-A", ONLY.format("a Redshift schema", "underscores, starting with a letter", "“-”")),
    ("redshift_schema", "{scope}", None)])
def test_a_pattern_is_refused_in_the_same_words(service, pattern, words):
    assert NR.pattern_problem(NR.BY_KEY[service], pattern) == words


def test_the_tools_own_lists_are_added_as_before():
    now = TR.check_rules([{"key": "Owner", "values": ["ana"], "rule": "suggested"}])
    lists = {"s3": TR.check_rules([{"key": "Environment", "values": ["test"], "rule": "suggested"}, {"key": "owner"},
                                   {"key": "Owner", "values": ["ben"]}, {"key": "team", "values": ["web"], "new_values": True}])}
    rules, added = TU.bring_in(now, lists)
    assert rules == [
        {"key": "Owner", "rule": "suggested", "values": ["ana", "ben"], "help": ""},
        {"key": "Environment", "rule": "required", "values": ["test"], "help": "Where it is used"},
        {"key": "team", "rule": "required", "values": ["web"], "help": "", "new_values": True},
        {"key": "Project", "rule": "required", "values": [], "help": "What it is for"}]
    assert added == [{"tool": "s3", "key": "Environment", "values": ["test"]}, {"tool": "s3", "key": "Owner", "values": ["ben"]},
                     {"tool": "s3", "key": "team", "values": ["web"]}]
