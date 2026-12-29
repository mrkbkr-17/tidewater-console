"""Empty the two addresses a console run from its source asks: the list of release sets (update_check.py) and the list of
tools (catalog.json). scripts/deb.sh runs it on its own copy before it builds the Debian package; the repository keeps them.

    python scripts/no_address.py FOLDER      FOLDER is that copy's tidewater_console

Empty means that nothing is asked. A console installed with apt asked neither address before (docs/apt.md, Updates).
Stops with exit 1, and changes nothing, when either is not found exactly once: a renamed line must not ship its address.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

PLACES = (("update_check.py", re.compile(r'^(DEFAULT_URL = ")[^"\n]*(")$', re.M)),
          ("catalog.json", re.compile(r'^(\s*"updates_from": ")[^"\n]*(",?)$', re.M)))


def empty(folder: Path) -> str:
    """Empty both; the name of the first file whose address is not where it should be, or "" when done."""
    new = {}
    for name, line in PLACES:
        text, found = line.subn(r"\1\2", (folder / name).read_text(encoding="utf-8"))
        if found != 1:
            return name
        new[folder / name] = text
    for path, text in new.items():
        path.write_text(text, encoding="utf-8")
    return ""


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print("no_address.py: give one folder", file=sys.stderr)
        return 2
    if missing := empty(Path(argv[0])):
        print(f"no_address.py: the address in {missing} is not where it was; nothing changed", file=sys.stderr)
        return 1
    print("addresses: both are empty in this copy")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
