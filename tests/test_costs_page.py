"""The Costs tool's answers (2026-12-24) name a contract of their own in place of a page kind: the console passes them on."""

from __future__ import annotations

import pytest

from tidewater_console.plugins.api import page_readable


def test_an_answer_of_the_costs_contract_is_a_page():
    assert page_readable({"contract": "costs-1", "screen": "overview", "state": "ok", "data": None})


def test_an_answer_of_the_catalog_contract_is_a_page():
    assert page_readable({"contract": "catalog-1", "screen": "list", "data": None})


@pytest.mark.parametrize("doc", [{"contract": "costs-2"}, {"contract": "catalog-2"}, {"contract": "v1"}, {"contract": ["costs-1"]}, {"contract": "costs-1", "kind": "moons"}, {}, None])
def test_nothing_else_without_a_kind_is(doc):
    assert not page_readable(doc)
