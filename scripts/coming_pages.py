"""Makes tidewater_console/coming_pages: the page of each tool that isn't out yet, as the tool's own repository has it.

    uv run --no-project --with-requirements requirements-dev.txt python scripts/coming_pages.py

A tool's page normally comes with its package, in the package list (tidewater_console/tool_pages.py). A tool without a package
there has none, so the console brings these. Each folder has page.json, the field Tidewater-Page made and checked by the toolkit's
own code, and the pictures beside it. Nothing in them is changed by hand: change the page in the tool's repository, put its new
commit in TOOLS and run this again. A tool that is out can go from TOOLS; its page in the package list is used in any case.

Needs a git that can read the repositories at the address in pyproject.toml; with an SSH key in place of a password, set git's own
url.<base>.insteadOf. It only reads them, in a folder of its own that it removes.
These tools' repositories aren't public yet, and Ledger's folder isn't in the public toolkit, so only who builds the tools can run this.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from tidewater_console.tool_pages import COMING, COMING_PAGES  # noqa: E402
from tidewater_toolkit.tool_page import from_folder  # noqa: E402

# Every tool's repository is beside the toolkit's, which pyproject.toml names.
TOOLKIT = tomllib.loads((ROOT / "pyproject.toml").read_text(encoding="utf-8"))["tool"]["uv"]["sources"]["tidewater-toolkit"]["git"]
# The tool, its repository, the commit, and the folder there that has page/.
TOOLS = (
    ("ec2", "ec2", "ced1f3c495c91e7648ca64457750f4c78d0da644", "."),
    ("redshift", "redshift", "14885925e07ff2fd6c7dc073e06e1c66e52b61bc", "."),
    ("ledger", "toolkit", "fa0fd89ce21fd0b9a3e2c72ce242e7de7bfc4796", "tools/costs"),
    ("athena", "athena", "e47d74334315f94b44e79b74336dfd63008ec084", "."),
    ("rds", "rds", "ffc14cf6c3bd9259ca542b2baa43b74bedf4f027", "."),
    ("lambda", "lambda", "d5f8685c83f179e68ef671daaafe5c3b87d707a7", "."),
    ("glue", "glue", "b9697faa4042aea5f51c3d9827b3a77035cda8e8", "."),
    ("cloudtrail", "cloudtrail", "4639460c6644773f6e33ae5b75ff24e9dda9a2cc", "."),
    ("bedrock", "bedrock", "271f4f3ea71cf645d62e05debb5b5db5c2129b7b", "."),
)


def checkout(repository: str, commit: str, into: Path) -> Path:
    """That one commit of a tool's repository."""
    into.mkdir()
    address = TOOLKIT.replace("tidewater-toolkit", f"tidewater-{repository}")
    for command in (["init", "--quiet"], ["fetch", "--quiet", "--depth", "1", address, commit], ["checkout", "--quiet", "FETCH_HEAD"]):
        subprocess.run(["git", *command], cwd=into, check=True)
    return into


def files_of(tool: str, folder: Path) -> dict[str, bytes]:
    """The field and the pictures, each by its place in coming_pages."""
    line, pictures = from_folder(folder, f"tidewater-{tool}", COMING)
    if not line:
        raise SystemExit(f"coming_pages.py: {tool} has no page at that commit")
    return {f"{tool}/page.json": line.encode() + b"\n"} | {f"{tool}/{Path(path).name}": data for path, data in pictures.items()}


def main() -> None:
    files: dict[str, bytes] = {}
    with tempfile.TemporaryDirectory() as scratch:
        for tool, repository, commit, folder in TOOLS:
            files |= files_of(tool, checkout(repository, commit, Path(scratch) / tool) / folder)
    # Only now, with every page read and checked, do the old ones go.
    shutil.rmtree(COMING_PAGES, ignore_errors=True)
    for name, data in files.items():
        path = COMING_PAGES / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    print(f"{len(TOOLS)} pages, {len(files)} files, {sum(map(len, files.values())) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
