"""The README as the package carries it: without the pictures that are files of this repository.

    python3 scripts/packaged_readme.py README.md      # rewrites the file; scripts/deb.sh does it in its own copy

The README becomes the package's description, read where there is no repository around it, so such a picture would be a
broken link there. Its caption, the line in italics below it, goes with it. A picture with a full web address stays.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

_PICTURE = re.compile(r"^!\[[^\]\n]*\]\((?![a-z][a-z0-9+.-]*:|//)[^)\n]+\)\n+(?:\*[^*\n]+\*\n+)?", re.M | re.I)


def without_pictures(text: str) -> str:
    """The text without the repository's own pictures and their captions."""
    return _PICTURE.sub("", text)


if __name__ == "__main__":
    readme = Path(sys.argv[1])
    readme.write_text(without_pictures(readme.read_text(encoding="utf-8")), encoding="utf-8")
