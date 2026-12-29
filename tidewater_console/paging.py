"""A long list cut into pages, on the side that has the whole list: the page sends only the rows that are shown.

Two ways to ask for a part: by the number of the page (cut), or by how many rows to leave out first (cut_after), as the Costs pages do. What the
address says comes from outside, so a page that is not there is never an error: it is the first page or the last one.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Generic, TypeVar

Row = TypeVar("Row")


def _is_number(sent: str) -> bool:
    """Plain digits only (other scripts have digits too), and few enough that no address makes a huge number."""
    return sent.isascii() and sent.isdigit() and len(sent) < 7


def page_number(sent: str | None) -> int:
    """The page an address asks for; 1 for anything that is not a number."""
    return int(sent) if sent and _is_number(sent) else 1


@dataclass(frozen=True)
class Cut(Generic[Row]):
    """One page of a list, and where it stands in it."""
    rows: Sequence[Row]
    page: int
    pages: int
    start: int      # how many rows come before this page
    total: int

    @property
    def first(self) -> int:
        """The number of the first row shown, counted from 1; 0 when there is none."""
        return self.start + 1 if self.rows else 0

    @property
    def last(self) -> int:
        """The number of the last row shown."""
        return self.start + len(self.rows)

    def pager(self) -> dict[str, Any]:
        """What a page needs to draw "11 to 20" and the buttons Previous and Next."""
        return {"page": self.page, "pages": self.pages, "from": self.first, "to": self.last, "previous": self.page > 1, "next": self.page < self.pages}


def cut(rows: Sequence[Row], page: int, size: int) -> Cut[Row]:
    """One page of these rows. A page past the end is the last one, and an empty list has one empty page."""
    pages = max(1, -(-len(rows) // size))
    page = min(max(1, page), pages)
    start = (page - 1) * size
    return Cut(rows[start:start + size], page, pages, start, len(rows))


def cut_after(rows: Sequence[Any], skip: str, size: int) -> dict[str, Any] | None:
    """The rows after the first `skip`; from the start when there are not so many. None: `skip` is no number."""
    if not _is_number(skip):
        return None
    at = int(skip) if int(skip) < len(rows) else 0
    return {"rows": rows[at:at + size], "count": len(rows), "size": size, "skip": at, "previous": max(0, at - size) if at else None,
            "next": at + size if at + size < len(rows) else None}
