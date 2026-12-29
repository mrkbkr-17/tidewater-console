"""What each tool may do and its region question before it is installed (tidewater_console/tool_facts/), and the comparison once it is.

Offline: made-up tools served in process, as in test_tool_page.py. The one test that asks the real packages runs where copies of the
tools' repositories are beside this one, and is skipped elsewhere (CI).
"""

from __future__ import annotations

import copy
import importlib.util
import subprocess
from pathlib import Path
from typing import Any

import pytest

from test_tool_page import PAGE, page_tool
from test_tool_steps import world  # noqa: F401
from tidewater_console.tool_facts import facts as F
from tidewater_console.tool_facts.shipped import TOOLS
from tidewater_console.tool_steps.connect_step import REGIONS

URL = "/api/v1/setup/tool-facts"
OWNER = {"id": "owner", "name": "Owner", "roles": ["tidewater_admin"], "groups": []}
ROOT = Path(__file__).parents[1]
S3 = next(t for t in TOOLS if t["id"] == "s3")
spec = importlib.util.spec_from_file_location("releases_tool_facts", ROOT / "releases" / "tool_facts.py")
assert spec and spec.loader
SCRIPT = importlib.util.module_from_spec(spec)
spec.loader.exec_module(SCRIPT)


def got(w) -> dict[str, dict[str, Any]]:
    r = w.client.get(URL)
    assert r.status_code == 200, r.text
    return {t["id"]: t for t in r.json()["tools"]}


def install_s3(w, **more: Any):
    """S3 as it is once installed: its page says what the console showed, but for what a test changes."""
    tool = page_tool(w, "s3")
    tool.page.update(name=S3["name"], shows=S3["line"], levels=copy.deepcopy(S3["levels"]), region=S3["region"],
                     does={**PAGE["does"], "can": copy.deepcopy(S3["can"]), "cannot": copy.deepcopy(S3["cant"])},
                     **{k: copy.deepcopy(S3[k]) for k in ("never", "aws")}, **more)
    return tool


# ------------------------------------------------------------------ what is shown


def test_every_tool_is_known_with_nothing_installed(world):  # noqa: F811
    world.sign_in()
    said = got(world)
    assert list(said) == [t["id"] for t in TOOLS] == ["s3", "ec2", "redshift", "ledger", "athena", "rds", "lambda", "glue", "cloudtrail", "bedrock"] and said["ledger"]["name"] == "Ledger"
    for t in said.values():
        makes = {"makes"} if t["id"] == "redshift" else set()   # the tick "Also let it make a warehouse"
        assert set(t) | {"aws"} == {"id", "name", "line", "levels", "can", "cant", "region", "never", "aws"} | makes   # Athena says it at each level instead
        assert t["name"] and t["line"] and t["levels"] and t["can"] and t["cant"] and t["region"]["question"]
        assert all(set(x) - {"end", "cost", "asks"} == {"value", "title", "text", "allows", "suggested", "list", "lead"} for x in t["levels"])
        assert [o["value"] for o in t["region"]["options"]] == list(REGIONS)
    assert [(x["title"], x["suggested"], "cost" in x) for x in said["s3"]["levels"]] == [("View", False, True), ("Manage", True, True)]
    assert len(said["ec2"]["levels"]) == 3


def test_only_an_admin_is_told_and_nobody_before_there_is_one(world):  # noqa: F811
    assert world.client.get(URL).status_code == 401
    world.sign_in("someone")
    assert world.client.get(URL).status_code == 403
    world.owner.now = "setup-code"
    assert world.client.get(URL).status_code == 409


def test_s3_is_there_once_when_it_is_installed_under_its_packages_own_id(world):  # noqa: F811
    page_tool(world, "buckets").page.update(name="Its own name")
    world.sign_in()
    said = got(world)
    assert list(said) == [t["id"] for t in TOOLS] and said["s3"]["name"] == "Its own name"


def test_an_installed_tools_own_page_wins(world):  # noqa: F811
    tool = install_s3(world)
    tool.page["levels"][0]["text"] = "The tool's own newer words."
    page_tool(world, "harbor")   # not among the ones this console was made with
    world.sign_in()
    said = got(world)
    assert said["s3"]["levels"][0]["text"] == "The tool's own newer words."
    assert list(said) == [*(t["id"] for t in TOOLS), "harbor"]
    tool.says["page"] = (500, {})   # not answering just now: the shipped text is shown, and compare() lets nothing go on
    assert got(world)["s3"]["levels"] == S3["levels"]


# ------------------------------------------------------------------ the protection


def test_the_same_as_shown_goes_on(world):  # noqa: F811
    facts = F.ToolFacts(world.app.state.tool_steps)
    agreed = F.mark(next(t for t in facts.now(OWNER) if t["id"] == "s3"))   # before it is installed
    assert facts.compare("s3", agreed, OWNER) == F.UNKNOWN
    tool = install_s3(world)
    assert facts.compare("s3", agreed, OWNER) == F.SAME
    tool.page["shows"] = "Another line."   # not what a person agrees to
    tool.page["does"]["rules"] = "other"
    assert facts.compare("s3", agreed, OWNER) == F.SAME


def more_allows(p): p["levels"][0]["allows"] += " It can also open your files."
def more_text(p): p["levels"][0]["text"] += " And more."
def another_level(p): p["levels"].append({"value": "all", "title": "Everything", "text": "All.", "allows": "The role can do everything."})
def more_can(p): p["does"]["can"].append({"title": "Open your files", "text": "All of them."})
def less_cannot(p): p["does"]["cannot"].pop(0)
def other_words(p): p["does"]["cannot"][0]["text"] = "Usually."


@pytest.mark.parametrize("change", [more_allows, more_text, another_level, more_can, less_cannot, other_words])
def test_a_tool_that_says_something_else_than_was_shown_is_confirmed_again(world, change):  # noqa: F811
    facts = F.ToolFacts(world.app.state.tool_steps)
    agreed = F.mark(S3)
    tool = install_s3(world)
    change(tool.page)
    assert facts.compare("s3", agreed, OWNER) == F.CHANGED
    # What is shown now is the tool's own text, and a yes to that one goes on.
    again = next(t for t in facts.now(OWNER) if t["id"] == "s3")
    assert again["levels"] == F.of_page("s3", F.ask_for(facts.flow, facts.flow.registry.get("s3"), OWNER).page())["levels"]
    assert facts.compare("s3", F.mark(again), OWNER) == F.SAME


def test_a_tool_with_lists_says_after_the_installation_what_was_shown_before(world):  # noqa: F811
    shipped = next(t for t in TOOLS if t["id"] == "ec2")
    facts = F.ToolFacts(world.app.state.tool_steps)
    agreed = F.mark(next(t for t in facts.now(OWNER) if t["id"] == "ec2"))   # before it is installed
    tool = page_tool(world, "ec2")
    assert facts.compare("ec2", agreed, OWNER) == F.CHANGED   # the made-up tool has words of its own, and no list
    tool.page.update(levels=copy.deepcopy(shipped["levels"]), never=copy.deepcopy(shipped["never"]), aws=list(shipped["aws"]),
                     does={**PAGE["does"], "can": shipped["can"], "cannot": shipped["cant"]})
    assert F.mark(shipped) == agreed and facts.compare("ec2", agreed, OWNER) == F.SAME
    tool.page["never"].pop()
    assert facts.compare("ec2", agreed, OWNER) == F.CHANGED


@pytest.mark.parametrize("wrong", [{"never": []}, {"never": [{"text": "No name."}]}, {"aws": "words"}, {"aws": [""]}])
def test_a_list_that_breaks_a_rule_is_not_half_drawn(world, wrong):  # noqa: F811
    page_tool(world, "ec2").page.update(wrong)
    facts = F.ToolFacts(world.app.state.tool_steps)
    assert facts.own("ec2", OWNER) is None
    tool = page_tool(world, "ledger")
    tool.page["levels"][0]["list"] = [{"name": "Costs", "text": ""}]
    assert facts.own("ledger", OWNER)["levels"][0]["list"] == [{"name": "Costs", "text": ""}]
    tool.page["levels"][0]["list"] = []
    assert facts.own("ledger", OWNER) is None


@pytest.mark.parametrize("answer", [(500, {}), (200, {"on": False}), (200, "words")])
def test_a_tool_that_cannot_be_read_lets_nothing_go_on(world, answer):  # noqa: F811
    install_s3(world).says["page"] = answer
    assert F.ToolFacts(world.app.state.tool_steps).compare("s3", F.mark(S3), OWNER) == F.UNKNOWN


# ------------------------------------------------------------------ the shipped file


def test_the_file_is_as_the_script_writes_it():
    assert SCRIPT.FILE.read_text(encoding="utf-8") == SCRIPT.text_of(TOOLS)
    for t in TOOLS:
        assert t["made"] and t["version"] and t["package"] == f"tidewater-{t['id']}"


def missing() -> list[str]:
    return [t["id"] for t in TOOLS if SCRIPT.copy_of(t["id"], t["commit"], ROOT.parent) is None]


@pytest.mark.skipif(bool(missing()), reason="no copies of the tools' repositories beside this one: " + ", ".join(missing()))
def test_the_file_says_what_the_packages_say(monkeypatch, capsys):
    assert SCRIPT.main(["--check"]) == 0, capsys.readouterr()
    changed = copy.deepcopy(TOOLS)
    changed[1]["levels"][0]["allows"] = "Something else."
    monkeypatch.setattr("tidewater_console.tool_facts.shipped.TOOLS", changed)
    assert SCRIPT.main(["--check"]) == 1 and "differ: ec2" in capsys.readouterr().out


def repository(at: Path, files: dict[str, str]) -> str:
    """A made-up repository with one commit, and that commit."""
    for name, text in files.items():
        (at / name).parent.mkdir(parents=True, exist_ok=True)
        (at / name).write_text(text, encoding="utf-8")
    git = ["git", "-C", str(at), "-c", "user.name=Sam Rivera", "-c", "user.email=sam@example.com", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"]
    for args in (["init", "-q"], ["add", "."], ["commit", "-qm", "made up"]):
        subprocess.run([*git, *args], check=True)
    return subprocess.run([*git, "rev-parse", "HEAD"], check=True, capture_output=True, text=True).stdout.strip()


def test_a_tool_is_asked_with_the_toolkit_its_own_lock_file_names(tmp_path):
    """The one installed in a copy can be older and still have the same version number: RDS and Lambda lost lines that way."""
    kit = repository(tmp_path / "tidewater-toolkit-right", {"src/tidewater_toolkit/__init__.py": ""})
    repository(tmp_path / "tidewater-toolkit-old", {"src/tidewater_toolkit/__init__.py": "old = True"})
    lock = '[[package]]\nname = "tidewater-toolkit"\nversion = "0.9.4"\nsource = { %s }\n'
    tool = tmp_path / "tidewater-rds"
    commit = repository(tool, {"uv.lock": lock % f'git = "https://example.com/toolkit.git?rev={kit}#{kit}"'})
    assert SCRIPT.toolkit_of("rds", tool, commit, tmp_path) == (tmp_path / "tidewater-toolkit-right", kit)
    with pytest.raises(SCRIPT.Stop, match="no copy of the toolkit"):
        SCRIPT.toolkit_of("rds", tool, commit, tmp_path / "nowhere")
    # A tool inside the toolkit's own repository goes with the toolkit beside it.
    inside = tmp_path / "tidewater-toolkit-with-a-tool"
    commit = repository(inside, {"tools/lamps/uv.lock": lock % 'editable = "../../"'})
    assert SCRIPT.toolkit_of("ledger", inside / "tools/lamps", commit, tmp_path) == (inside, commit)


def test_a_tool_that_cannot_be_asked_is_said(tmp_path, capsys):
    assert SCRIPT.main(["--check", "--projects", str(tmp_path)]) == 2
    assert "no copy of its repository" in capsys.readouterr().err
