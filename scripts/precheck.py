"""The check before each save: private details and secrets in the files git would save.

    python scripts/precheck.py [FOLDER]

Reports account IDs, email addresses, access key IDs and private network addresses, and keys, tokens and
passwords. Where a file was changed after git add, the version git add took is read too, as a commit saves that one. A text
too large to search is reported, as it can't be called clean. Prints where, never the value. Exit 0 when clean, 1 when something was found.
"""

from __future__ import annotations

import re
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from private_names import KINDS as PRIVATE, MADE_UP  # noqa: E402
from staged import staged_versions  # noqa: E402

SKIP = {"LICENSE", "NOTICE", "package-lock.json", "uv.lock"}   # other people's texts: searched for secrets only
SECRETS = {
    "a private key": re.compile("-----BEGIN [A-Z ]*" + "PRIVATE KEY-----"),
    "an AWS secret access key": re.compile(r"(?i)aws_?secret_?access_?key[\"'\s:=]+[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])"),
    "an AWS session token": re.compile(r"(?i)aws_?session_?token[\"'\s:=]+[A-Za-z0-9/+=]{100,}"),
    "a Slack token": re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}"),
    "a GitHub token": re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})"),
    "an API key": re.compile(r"\bsk-(ant-|proj-)?[A-Za-z0-9_-]{24,}"),
    "a password or token in the text": re.compile(
        r"(?i)\b(password|passwd|secret|token|api_?key)\b[\"']?\s*[:=]\s*[\"'][^\"'\s]{16,}[\"']"),
}
MAX_BYTES = 2_000_000


def listed(folder: Path) -> list[Path]:
    """Every file git would save."""
    out = subprocess.run(["git", "ls-files", "-co", "--exclude-standard", "-z"], cwd=folder, capture_output=True,
                         check=True).stdout.decode()
    return [folder / name for name in out.split("\0") if name]


def text_of(path: Path) -> str | None:
    """The file's text; None when it is not text (an image, a font), or listed by git and deleted here."""
    try:
        data = path.read_bytes()
        return None if b"\0" in data else data.decode("utf-8")
    except (OSError, UnicodeDecodeError):
        return None


def problems(folder: Path) -> list[str]:
    """What stands in the files on disk, then what stands only in the versions git add took."""
    found = searched(folder, listed(folder))
    with tempfile.TemporaryDirectory() as tmp:
        staged = searched(Path(tmp), staged_versions(folder, Path(tmp)))
    return found + [f"{line}, in the version marked for saving (git add)" for line in staged if line not in found]


def searched(folder: Path, paths: list[Path]) -> list[str]:
    """Each place in these files that holds a private detail or a secret, as file:line and kind."""
    out = []
    for p in paths:
        text = text_of(p)
        if text is None:
            continue
        if p.stat().st_size > MAX_BYTES:
            out.append(f"{p.relative_to(folder)} is too large to search (over {MAX_BYTES:,} bytes)")
            continue
        checks = dict(SECRETS) if p.name in SKIP else {**PRIVATE, **SECRETS}
        for what, pattern in checks.items():
            for m in pattern.finditer(text):
                line_start = text.rfind("\n", 0, m.start()) + 1
                line_end = text.find("\n", m.end())
                if MADE_UP in text[line_start:line_end if line_end >= 0 else None]:
                    continue
                out.append(f"{p.relative_to(folder)}:{text.count(chr(10), 0, m.start()) + 1} holds {what}")
    return out


if __name__ == "__main__":
    root = Path(sys.argv[1] if len(sys.argv) > 1 else ".").resolve()
    found = problems(root)
    print("\n".join(found) if found else "No private details or secrets found.")
    sys.exit(1 if found else 0)
