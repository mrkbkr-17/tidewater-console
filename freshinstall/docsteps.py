#!/usr/bin/env python3
"""Pull the install steps out of the READMEs, so the fresh-install test runs exactly what the docs say.

A step is a fenced code block (``` or an indented block) right after a marker line:

    <!-- fresh-install: NAME -->
    <!-- fresh-install: NAME mode=sample -->        only in sample runs (mode=live: only in live runs)
    <!-- fresh-install: NAME background wait=PORT -->   a server: started in the background; the next step
                                                    waits until 127.0.0.1:PORT answers (fi_wait, from run.sh)

    python3 freshinstall/docsteps.py docs/from-source.md ../tidewater-s3/docs/from-source.md ../tidewater-s3/README.md --mode sample > steps.sh

prints one shell script with every step in the order of the files given, each under a comment naming the file,
line and step. Comment-only and blank lines inside a block are kept; text after `#` on a command line is the
docs' own explanation and stays too (the shell ignores it). Standard library only.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path

MARKER = re.compile(r"^\s*<!--\s*fresh-install:\s*([a-z0-9][a-z0-9-]*)((?:\s+[a-z]+(?:=[a-z0-9]+)?)*)\s*-->\s*$")
MODES = ("sample", "live")


@dataclass(frozen=True)
class Step:
    """One marked code block of a README, and where it stands."""

    source: str
    line: int
    name: str
    mode: str          # "" = every run
    background: bool
    body: str
    wait: int = 0      # background steps: the local port to wait for before the next step


class DocError(Exception):
    """A marker that can't be used, with its file and line."""

    pass


def steps(path: Path, label: str | None = None) -> list[Step]:
    """Every marked step of one file, in order. label: how the file is named in the script, "REPO/README.md"; a step runs in that REPO's folder."""
    lines = path.read_text(encoding="utf-8").splitlines()
    found: list[Step] = []
    i = 0
    while i < len(lines):
        m = MARKER.match(lines[i])
        if not m:
            i += 1
            continue
        name, flags = m.group(1), m.group(2).split()
        mode, background, wait = "", False, 0
        for flag in flags:
            if flag == "background":
                background = True
            elif flag.startswith("wait=") and flag[5:].isdigit() and 0 < int(flag[5:]) < 65536:
                wait = int(flag[5:])
            elif flag.startswith("mode=") and flag[5:] in MODES:
                mode = flag[5:]
            else:
                raise DocError(f"{path}:{i + 1}: unknown marker word {flag!r}")
        j = i + 1
        while j < len(lines) and not lines[j].strip():
            j += 1
        if j >= len(lines):
            raise DocError(f"{path}:{i + 1}: marker {name!r} has no code block after it")
        if lines[j].lstrip().startswith("```"):
            fence = lines[j].lstrip()[:3]
            k = j + 1
            while k < len(lines) and not lines[k].lstrip().startswith(fence):
                k += 1
            if k >= len(lines):
                raise DocError(f"{path}:{j + 1}: code block for {name!r} never ends")
            body = "\n".join(lines[j + 1:k])
            end = k
        elif lines[j].startswith("    "):
            k = j
            block = []
            while k < len(lines) and (lines[k].startswith("    ") or not lines[k].strip()):
                block.append(lines[k][4:])
                k += 1
            body = "\n".join(block).rstrip()
            end = k - 1
        else:
            raise DocError(f"{path}:{i + 1}: marker {name!r} is not followed by a code block")
        found.append(Step(label or str(path), i + 1, name, mode, background, body, wait))
        i = end + 1
    return found


def script(all_steps: list[Step], mode: str) -> str:
    """One shell script of the steps that belong to this mode."""
    out = ["set -euo pipefail"]
    for s in all_steps:
        if s.mode and s.mode != mode:
            continue
        out.append(f"\n# --- step {s.name}: {s.source} line {s.line}{' (background)' if s.background else ''}")
        out.append(f"echo '== doc step {s.name} ({s.source} line {s.line})'")
        repo = s.source.split("/")[0] if "/" in s.source else ""
        if repo:
            out.append(f'cd "$FI_SRC/{repo}"')
        if s.background:
            for cmd in [c for c in s.body.splitlines() if c.strip() and not c.lstrip().startswith("#")]:
                out.append(f"( {cmd} ) > \"$FI_LOGS/{s.name}.log\" 2>&1 &")
            if s.wait:
                out.append(f"fi_wait {s.wait} {s.name}")
        else:
            out.append(s.body)
    return "\n".join(out) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("files", nargs="+", help="README files, in the order their steps run (path or path=label)")
    ap.add_argument("--mode", choices=MODES, default="sample")
    ap.add_argument("--list", action="store_true", help="list the steps instead of printing the script")
    a = ap.parse_args(argv)
    try:
        found: list[Step] = []
        for f in a.files:
            path, _, label = f.partition("=")
            found += steps(Path(path), label or None)
    except (DocError, OSError) as e:
        print(f"docsteps: {e}", file=sys.stderr)
        return 2
    if not found:
        print("docsteps: no fresh-install markers in those files", file=sys.stderr)
        return 2
    if a.list:
        for s in found:
            print(f"{s.source}:{s.line}\t{s.name}\t{s.mode or 'any'}\t{'background' if s.background else ''}")
    else:
        sys.stdout.write(script(found, a.mode))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
