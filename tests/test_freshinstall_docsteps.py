"""The fresh-install test's step reader: only marked blocks, in order, with their mode and background flags."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

SPEC = importlib.util.spec_from_file_location("docsteps", Path(__file__).resolve().parents[1] / "freshinstall" / "docsteps.py")
docsteps = importlib.util.module_from_spec(SPEC)
sys.modules["docsteps"] = docsteps
SPEC.loader.exec_module(docsteps)

DOC = """# A tool

Some words.

<!-- fresh-install: install -->
```
uv tool install .   # from a working copy
tool --version
```

```
not-marked --ever
```

<!-- fresh-install: serve background mode=sample wait=8080 -->

    tool serve --sample

<!-- fresh-install: setup mode=live -->
```bash
tool setup --apply
```
"""


def test_reads_only_marked_blocks_in_order(tmp_path):
    f = tmp_path / "README.md"
    f.write_text(DOC)
    got = docsteps.steps(f, "tool/README.md")
    assert [(s.name, s.mode, s.background) for s in got] == [("install", "", False), ("serve", "sample", True), ("setup", "live", False)]
    assert got[0].body == "uv tool install .   # from a working copy\ntool --version"
    assert got[1].body == "tool serve --sample"
    assert got[0].source == "tool/README.md" and got[0].line == 5


def test_script_keeps_the_mode_and_backgrounds_servers(tmp_path):
    f = tmp_path / "README.md"
    f.write_text(DOC)
    sample = docsteps.script(docsteps.steps(f), "sample")
    live = docsteps.script(docsteps.steps(f), "live")
    assert "not-marked" not in sample
    assert '( tool serve --sample ) > "$FI_LOGS/serve.log" 2>&1 &\nfi_wait 8080 serve' in sample and "tool setup" not in sample
    assert "tool setup --apply" in live and "serve --sample" not in live


@pytest.mark.parametrize("bad", [
    "<!-- fresh-install: x -->\nplain words\n",
    "<!-- fresh-install: x -->\n```\nnever ends\n",
    "<!-- fresh-install: x loudly -->\n```\na\n```\n",
    "<!-- fresh-install: x -->\n",
])
def test_broken_markers_are_refused(tmp_path, bad):
    f = tmp_path / "README.md"
    f.write_text(bad)
    with pytest.raises(docsteps.DocError):
        docsteps.steps(f)


def test_the_repos_own_readme_has_its_steps():
    # The steps from the source are in docs/from-source.md: the README is the package's own and has none.
    readme = Path(__file__).resolve().parents[1] / "docs" / "from-source.md"
    names = [s.name for s in docsteps.steps(readme)]
    assert "console-sample" in names
