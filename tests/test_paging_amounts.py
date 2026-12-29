"""The two small shared modules: a list cut into pages (paging.py), and dollars and counts in words (amounts.py)."""

from decimal import Decimal

import pytest

from tidewater_console.amounts import many, usd
from tidewater_console.paging import cut, cut_after, page_number


@pytest.mark.parametrize("sent, page", [(None, 1), ("", 1), ("x", 1), ("-1", 1), ("1.5", 1), ("٣", 1), ("1234567", 1), ("0", 0), ("3", 3), ("999999", 999999)])
def test_what_an_address_asks_for_is_a_number_or_the_first_page(sent, page):
    assert page_number(sent) == page


def test_a_page_that_is_not_there_is_the_first_or_the_last():
    rows = list(range(1, 24))
    assert [list(cut(rows, n, 10).rows) for n in (0, 1, 3, 99)] == [rows[:10], rows[:10], rows[20:], rows[20:]]
    assert cut(rows, 2, 10).pager() == {"page": 2, "pages": 3, "from": 11, "to": 20, "previous": True, "next": True}
    assert cut([], 5, 10).pager() == {"page": 1, "pages": 1, "from": 0, "to": 0, "previous": False, "next": False}


def test_rows_left_out_first():
    rows = list(range(25))
    assert cut_after(rows, "10", 10) == {"rows": rows[10:20], "count": 25, "size": 10, "skip": 10, "previous": 0, "next": 20}
    assert cut_after(rows, "99", 10)["skip"] == 0 and cut_after(rows, "20", 10)["next"] is None and cut_after(rows, "0", 10)["previous"] is None
    assert cut_after(rows, "-1", 10) is None and cut_after(rows, "x", 10) is None


def test_dollars_and_counts():
    assert [usd(1234.5), usd(Decimal("-3.1")), usd(0), usd(1234.5678, cents=False)] == ["$1,234.50", "-$3.10", "$0.00", "$1,235"]
    assert [many(0, "lamp"), many(1, "lamp"), many(1200, "lamp")] == ["0 lamps", "1 lamp", "1,200 lamps"]
