"""The person's choices of the first setup in one place: which tools, how to sign in, and what each tool may do and where.

    store.py    what is kept, what a tool or the sign-in says itself, and what was confirmed
    kept.py     the page the person is on, so that the setup carries on in any browser
    api.py      GET and PATCH /api/v1/setup/choices, POST /api/v1/setup/choices/confirm, GET and PATCH /api/v1/setup/place

Nothing here installs, connects or switches anything on.
"""

from .api import build_router
from .store import Choices

__all__ = ["Choices", "build_router"]
