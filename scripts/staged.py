"""The version of a file that git add took, where the file was changed or deleted since. A commit saves that version, so a check
that reads only the files on disk can miss what is saved.

The same as staged.py in Tidewater's toolkit: the checks here run with Python alone, so they can't load the toolkit's."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path


def staged_versions(folder: Path, into: Path) -> list[Path]:
    """Write each staged file of the folder that differs from the one on disk below into, by its path in the folder; return
    what was written. A staged version git cannot give raises, as it can't be checked."""
    def git(*words: str) -> bytes:
        return subprocess.run(["git", *words], cwd=folder, capture_output=True, check=True, timeout=60).stdout

    listed = git("diff", "--name-only", "-z", "--relative", "--no-ext-diff", "--ignore-submodules=all",
                 "--diff-filter=u", "--", ".")   # u: not the files of an unfinished merge, which git can't commit
    written = []
    for name in sorted(os.fsdecode(one) for one in listed.split(b"\0") if one):
        path = into / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(git("cat-file", "blob", f":./{name}"))
        written.append(path)
    return written
