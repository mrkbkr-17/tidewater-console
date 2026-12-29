"""The words of the sign-in pages, all in page-words.json beside this file: the web app's pages take them from the same file."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

WORDS: dict[str, Any] = json.loads((Path(__file__).parent / "page-words.json").read_text(encoding="utf-8"))
