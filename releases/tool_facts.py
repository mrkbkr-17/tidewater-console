"""Writes tidewater_console/tool_facts/shipped.py: what each tool may do and its region question, asked of the tool's own package.

    python releases/tool_facts.py --tool s3=COMMIT --tool ec2=COMMIT --tool redshift=COMMIT --tool ledger=COMMIT    write the file
    python releases/tool_facts.py --check                      does the file say what the packages it names say?
    python releases/tool_facts.py --check --tool s3=COMMIT     does it say what this newer package says?

Only the tools named are asked, and the others stay as the file has them; with none named, and with --check, all are. Run it with the console's own Python packages (uv run --no-project --with-requirements
requirements-dev.txt python ...), and --check with the commits that go into a build.

Each tool's code is taken from a copy of its repository beside this one (--projects: another folder; tidewater-<tool>*, with its .venv) by git
archive, into a folder of its own that is removed again; nothing is changed in the copy. The toolkit it runs with is the one its own uv.lock
names, taken the same way: the one installed in a copy can be older, and leaves lines out. Its page is made there by the package itself, with
the settings its Debian package starts with, in a process that cannot open a connection. Then it is read as the console reads an
installed tool's page (tool_page.clean_page), so the two can be compared word for word.

Exit 0 = done or the same, 1 = the file and a package differ, 2 = it could not be asked.
"""

from __future__ import annotations

import argparse
import json
import os
import pprint
import re
import subprocess
import sys
import tempfile
import tomllib
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from tidewater_console.tool_facts.facts import of_page  # noqa: E402
from tidewater_console.tool_steps.connect_step import REGIONS  # noqa: E402
from tidewater_console.tool_steps.tool_page import clean_page  # noqa: E402

FILE = ROOT / "tidewater_console" / "tool_facts" / "shipped.py"
HEAD = '''"""Made by releases/tool_facts.py from each tool's own package. Do not edit: run it again. For showing only (facts.py)."""

TOOLS = '''

# In the tool's own Python. page: what its GET /v1/setup/page answers while it is off. takes: raises for a region it refuses.
BEFORE = """
import json, socket, sys
from types import SimpleNamespace
def closed(*a, **k): raise OSError("no connections here")
socket.socket.connect = socket.socket.connect_ex = socket.create_connection = socket.getaddrinfo = closed
"""
ASK = {
    "s3": """
from tidewater_s3.settings import load_settings
from tidewater_s3.connect import page as P, quick as Q
code, s = P, load_settings()
page = P.look(SimpleNamespace(s=s, ready=lambda: False))
takes = Q.region_checked
""",
    "ec2": """
from tidewater_ec2.settings import load_settings
from tidewater_ec2.state import State
from tidewater_ec2.turn_on import page as P, quick as Q
code, s = P, load_settings()
page = P.Page(SimpleNamespace(s=s, state=State(s.state_dir))).show()
takes = Q._region
""",
    "redshift": """
from tidewater_redshift.settings import known_regions, load_settings
from tidewater_redshift.turn_on import page as P
code, s = P, load_settings()
page = P.Page(s).words()
def takes(region):
    if region not in known_regions(): raise ValueError(region)
""",
    "ledger": """
from tidewater_toolkit import costs
from tidewater_costs import build, setup_page as P
from tidewater_costs.access import offered
from tidewater_costs.by_itself import A_MONTH
from tidewater_costs.store import DEFAULTS
code = P
page = {"on": False, **P.words(DEFAULTS["limit"], build.money(A_MONTH["day"] * costs.REQUEST_COST), offered())}
def takes(region):
    if not P._REGION.fullmatch(region): raise ValueError(region)
"""}
# The tools on the shared setup (tidewater_toolkit.setup) are all asked in one way: only where their facts are, and their name, differ.
SHARED = """
from pathlib import Path
from tidewater_toolkit.setup import Page
{where}
code = sys.modules[{module!r}]
page = Page(facts, SimpleNamespace(state_dir=Path.home(), role_arn="")).words()
def takes(region): pass   # the shared setup takes every region the console offers
"""
FACTS = {"athena": ("tidewater_athena.turn_on", "facts()"), "rds": ("tidewater_rds.turn_on", "FACTS"), "lambda": ("tidewater_lambda.setup_facts", "FACTS"),
         "glue": ("tidewater_glue.turn_on", "facts()"), "cloudtrail": ("tidewater_cloudtrail.setup_facts", "FACTS"),
         "bedrock": ("tidewater_bedrock.setup_facts", "FACTS")}
ASK |= {tool: SHARED.format(where=f"import {module} as M\nfacts = M.{name}", module=module) for tool, (module, name) in FACTS.items()}
# A tool that lives in another repository: that one's name, and the tool's folder in it. Ledger isn't in the public toolkit yet; without
# its folder it counts as a tool there is no copy of (copy_of).
INSIDE = {"ledger": ("toolkit", "tools/costs")}
AFTER = """
refused = []
for region in json.loads(sys.argv[1]):
    try: takes(region)
    except Exception: refused.append(region)
print(json.dumps({"page": page, "refused": refused, "code": code.__file__}))
"""


class Stop(Exception):
    """Why a tool could not be asked, in plain words."""


def has(repo: Path, commit: str) -> bool:
    """Whether this copy of the repository has the commit."""
    return subprocess.run(["git", "-C", str(repo), "cat-file", "-e", f"{commit}^{{commit}}"], capture_output=True).returncode == 0


def copy_of(tool: str, commit: str, projects: Path) -> Path | None:
    """A copy of the tool's repository that has this commit, and Python packages to run it with."""
    repo, folder = INSIDE.get(tool, (tool, "."))
    for top in sorted(projects.glob(f"tidewater-{repo}*")):
        at = top / folder
        if (at / ".venv" / "bin" / "python").exists() and has(at, commit):
            return at
    return None


def unpack(repo: Path, commit: str, names: list[str], to: Path) -> None:
    """These files and folders of a repository at a commit, into a folder of our own."""
    to.mkdir()
    packed = subprocess.run(["git", "-C", str(repo), "archive", commit, *names], capture_output=True, check=True)
    subprocess.run(["tar", "-x", "-C", str(to)], input=packed.stdout, check=True)


def toolkit_of(tool: str, repo: Path, commit: str, projects: Path) -> tuple[Path, str]:
    """A copy of the toolkit's repository, and the commit of it that the tool's uv.lock names at this commit."""
    lock = tomllib.loads(subprocess.run(["git", "-C", str(repo), "show", f"{commit}:./uv.lock"], capture_output=True, text=True, check=True).stdout)
    source = next(p["source"] for p in lock["package"] if p["name"] == "tidewater-toolkit")
    if "editable" in source:   # the tool lives in the toolkit's repository: the toolkit beside it, at the same commit
        return (repo / source["editable"]).resolve(), commit
    named = re.search(r"#([0-9a-f]{40})$", source.get("git", ""))
    if named is None:
        raise Stop(f"{tool}: its uv.lock names no commit of the toolkit.")
    for top in sorted(projects.glob("tidewater-toolkit*")):
        if has(top, named[1]):
            return top, named[1]
    raise Stop(f"{tool}: no copy of the toolkit's repository with {named[1]} in {projects}.")


def asked(tool: str, commit: str, projects: Path) -> dict[str, Any]:
    """One tool's entry in the file, from its package at that commit."""
    if tool not in ASK:
        raise Stop(f"{tool}: this script does not know how to ask it (ASK).")
    repo = copy_of(tool, commit, projects)
    if repo is None:
        raise Stop(f"{tool}: no copy of its repository with {commit} and a .venv in {projects}.")
    with tempfile.TemporaryDirectory(prefix="tool-facts-") as made:
        top = Path(made).resolve()
        src, kit, home = top / "code", top / "toolkit", top / "home"
        home.mkdir()
        unpack(repo, commit, ["src", "packaging", "pyproject.toml"], src)
        unpack(*toolkit_of(tool, repo, commit, projects), ["src"], kit)
        about = tomllib.loads((src / "pyproject.toml").read_text(encoding="utf-8"))
        name = f"TW_{tool.upper()}"
        env = {"PATH": os.environ.get("PATH", ""), "HOME": str(home), "PYTHONPATH": f"{src / 'src'}{os.pathsep}{kit / 'src'}", "PYTHONDONTWRITEBYTECODE": "1",
               f"{name}_SETTINGS": str(src / about["tool"]["tidewater"]["deb"]["settings"]), f"{name}_STATE_DIR": str(home / "state")}
        ran = subprocess.run([str(repo / ".venv" / "bin" / "python"), "-c", BEFORE + ASK[tool] + AFTER, json.dumps(list(REGIONS))],
                             capture_output=True, text=True, env=env, cwd=home, timeout=60)
        if ran.returncode != 0:
            raise Stop(f"{tool}: its package did not give its page.\n{ran.stderr[-1500:]}")
        said = json.loads(ran.stdout)
        if not Path(said["code"]).resolve().is_relative_to(src):
            raise Stop(f"{tool}: another copy of its code answered, not the one at {commit}.")
        if said["refused"]:
            raise Stop(f"{tool}: it refuses regions the console offers: {', '.join(said['refused'])}.")
        page = clean_page(said["page"])
        if page is None or page["on"]:
            raise Stop(f"{tool}: its page breaks a rule of docs/console-plugins.md, or says it is on.")
        return {**of_page(tool, page), "made": page["does"]["made"], "package": about["project"]["name"], "version": about["project"]["version"],
                "commit": commit}


def text_of(tools: list[dict[str, Any]]) -> str:
    """The Python file the console ships, from the facts."""
    return HEAD + pprint.pformat(tools, width=140, sort_dicts=False) + "\n"


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="What each tool may do, from its own package.")
    ap.add_argument("--tool", action="append", default=[], metavar="ID=COMMIT")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--projects", type=Path, default=ROOT.parent)
    a = ap.parse_args(argv)
    try:
        from tidewater_console.tool_facts.shipped import TOOLS
    except ImportError:
        TOOLS = []
    named = dict(x.split("=", 1) for x in a.tool)
    commits = {t["id"]: t["commit"] for t in TOOLS} | named
    kept = {} if a.check or not named else {t["id"]: t for t in TOOLS if t["id"] not in named}
    try:
        made = [kept.get(t) or asked(t, commits[t], a.projects) for t in sorted(commits, key=lambda t: list(ASK).index(t) if t in ASK else len(ASK))]
    except Stop as e:
        print(e, file=sys.stderr)
        return 2
    if not a.check:
        FILE.write_text(text_of(made), encoding="utf-8")
        print(f"{len(made)} tools written: " + ", ".join(f"{t['package']} {t['version']} ({t['commit']})" for t in made))
        return 0
    old = {t["id"]: t for t in TOOLS}
    wrong = [t["id"] for t in made if {k: v for k, v in t.items() if k != "commit"} != {k: v for k, v in old.get(t["id"], {}).items() if k != "commit"}]
    print("The file and these packages differ: " + ", ".join(wrong) if wrong else f"The file says what {len(made)} packages say.")
    return 1 if wrong else 0


if __name__ == "__main__":
    raise SystemExit(main())
