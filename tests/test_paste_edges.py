"""Text pasted into Settings > Tags and Naming that slips past the page: refused in words that name the character.
The page's own tidying: web/src/lib/paste.test.tsx, web/e2e/tests/paste-edges.spec.ts."""

import re

import pytest

from tidewater_console import naming_rules as NR
from tidewater_console import tag_rules as TR
from tidewater_console.plugins.text import odd_letter

ODD = [("\N{EN DASH}", "“\N{EN DASH}” (en dash)"), ("*", "“*”"), ("\n", "a line break"), ("\N{LINE SEPARATOR}", "a line break"),
       ("\t", "a tab"), ("\N{ZERO WIDTH SPACE}", "a character that cannot be seen (zero width space)"),
       ("\x07", "a character that cannot be seen"), ("\N{NO-BREAK SPACE}", "a character that cannot be seen (no-break space)"),
       ("\N{COMBINING ACUTE ACCENT}", "an accent written apart from its letter (combining acute accent)")]


@pytest.mark.parametrize("letter, words", ODD)
def test_a_refusal_names_the_character(letter, words):
    with pytest.raises(TR.RulesError) as e:
        TR.check_rules([{"key": f"cost{letter}center", "values": [f"a{letter}b"]}])
    assert e.value.fields["rules.0.key"].endswith(f"; not {words}.")
    assert e.value.fields["rules.0.values"].endswith(f"; not {words}.")
    with pytest.raises(NR.NamingError) as n:
        NR.check_patterns({"s3": "{scope}" + letter + "{code}"})
    assert n.value.fields["patterns.s3"].endswith(f"; not {words}.")


def test_spaces_and_line_breaks_at_the_ends_are_trimmed():
    rule = TR.check_rules([{"key": "\N{NO-BREAK SPACE} Owner\r\n", "values": ["\tdev ", "dev"], "help": " Who \n"}])[0]
    assert (rule["key"], rule["values"], rule["help"]) == ("Owner", ["dev"], "Who")
    assert NR.check_patterns({"s3": "\n{scope}-{code}\t"}) == {"s3": "{scope}-{code}"}


def test_nothing_odd_has_no_words():
    assert odd_letter("plain", re.compile("[a-z]")) == ""
