"""Stops a real package while LICENSE does not name the owner yet.

    python3 scripts/licence_owner.py LICENSE

scripts/deb.sh runs it for every package that is not a try, and the release workflow before it builds the image. LICENSE is the only
place that names the owner, so it is the only one to fill in. Exit 1 while the licence's own placeholder still stands there.
"""

from __future__ import annotations

import sys
from pathlib import Path

PLACEHOLDER = "${licensor name}"


def owner_is_named(licence: str) -> bool:
    """Whether the text of LICENSE has a name where the licence asks for the owner's."""
    return PLACEHOLDER not in licence


if __name__ == "__main__":
    if not owner_is_named(Path(sys.argv[1]).read_text(encoding="utf-8")):
        sys.exit(f"licence_owner: LICENSE still says {PLACEHOLDER}. Write the owner's name there first; only a try can be built without it.")
