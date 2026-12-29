"""How deep JSON may nest, the same on every Python.

3.12 and 3.13 refused deep JSON near 1,000 levels (RecursionError); 3.14 read 30,000 levels as good JSON. The console
now counts levels itself, so the answer is the same on every Python the CI runs.
"""

from __future__ import annotations

import json
import time

import pytest

from tidewater_console.json_depth import MAX_DEPTH, too_deep
from tidewater_console.limits import loads
from tidewater_console.plugins.registry import read_registration


def nest(n: int, inner: str = "1") -> str:
    return "[" * n + inner + "]" * n


def test_up_to_the_limit_is_fine_one_more_is_too_deep():
    assert not too_deep(nest(MAX_DEPTH))
    assert too_deep(nest(MAX_DEPTH + 1))
    assert too_deep('{"a": ' * (MAX_DEPTH + 1) + "1" + "}" * (MAX_DEPTH + 1))


def test_many_brackets_side_by_side_are_not_deep():
    assert not too_deep("[" + ",".join(["[]"] * 5000) + "]")


def test_brackets_inside_strings_do_not_count():
    text = json.dumps({"words": "[" * 5000, "more": ['say \\"[[[[\\" here' * 300]})
    assert not too_deep(text)
    assert json.loads(text)["words"] == "[" * 5000


def test_bytes_and_broken_letters_are_read_too():
    assert too_deep(nest(MAX_DEPTH + 1).encode())
    assert not too_deep(b"[\xff]")
    assert not too_deep("")


def test_a_string_that_never_ends_is_read_once():
    """It took time that grew with the square of the length: minutes for one request."""
    began = time.process_time()
    for end in ("", "\\"):
        with pytest.raises(ValueError):
            loads("[" * (MAX_DEPTH + 1) + '"' + '\\"' * 400_000 + end)
    assert time.process_time() - began < 5


@pytest.mark.parametrize("n", [MAX_DEPTH + 1, 30_000, 100_000])
def test_loads_refuses_deep_json_on_every_python(n):
    with pytest.raises(ValueError):
        loads(nest(n))
    assert loads(nest(MAX_DEPTH)) is not None


def test_a_deep_registration_is_not_valid_json(tmp_path):
    p = tmp_path / "deep.json"
    p.write_text(nest(30_000))
    assert read_registration(p) == (None, "the registration file is not valid JSON")
