"""nfpm, with the console's own line added: "Provides: tidewater-console-tools (= <number>)".

    python3 scripts/nfpm_provides.py <nfpm program> package --config <file> ...

A tool's package asks for that name and number in its Depends, so it is installed only beside a console that has the parts it
needs, whatever the console's own version (docs/console-plugins.md, section 8b). The number is [tool.tidewater-console]
tools in pyproject.toml. The toolkit's tw-deb has no setting for Provides, so scripts/deb.sh hands it this in nfpm's place.
With TIDEWATER_DEB_TRY=try1 the version 0.4.0 becomes 0.4.0~try1, which apt takes as lower than 0.4.0 (deb.sh, TRY).
"""

from __future__ import annotations

import json
import os
import re
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NAME = "tidewater-console-tools"


def provides() -> str:
    """The Provides line, with the number from pyproject.toml."""
    number = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["tool"]["tidewater-console"]["tools"]
    if type(number) is not int or number < 1:
        raise SystemExit("pyproject.toml: [tool.tidewater-console] tools must be a whole number from 1")
    return f"{NAME} (= {number})"


def main(args: list[str]) -> None:
    """Add the line to nfpm's settings file, then become nfpm."""
    nfpm, rest = args[0], args[1:]
    config = Path(rest[rest.index("--config") + 1])
    text = config.read_text(encoding="utf-8")
    if re.search(r"(?m)^provides:", text):
        raise SystemExit("the toolkit writes a Provides of its own now: use that, and drop scripts/nfpm_provides.py")
    word = os.environ.get("TIDEWATER_DEB_TRY", "")
    if word:
        text, n = re.subn(r'(?m)^(version: "[0-9.]+)"$', rf'\1~{word}"', text) if re.fullmatch(r"[a-z]+[0-9]+", word) else (text, 0)
        if n != 1:
            raise SystemExit("the try package's version could not be set")
    config.write_text(f"{text.rstrip()}\nprovides: {json.dumps([provides()])}\n", encoding="utf-8")
    try:
        os.execvp(nfpm, [nfpm, *rest])
    except FileNotFoundError:
        raise SystemExit(f"{nfpm} is not installed here") from None


if __name__ == "__main__":
    main(sys.argv[1:])
