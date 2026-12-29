"""The fresh-install check presses each plan's own confirm button (freshinstall/check/lib.mjs, confirmLabel).

A tool that names its button ("Create bucket", "Turn off network-only access") gets that pressed; a tool that names
nothing gets the console's own "Make these changes", the words the console draws for it (web/src/lib/plugins.ts).
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
LIB = ROOT / "freshinstall" / "check" / "lib.mjs"
NODE = shutil.which("node")


def labels(answers: list[object]) -> list[str]:
    script = (f"import {{ confirmLabel }} from {json.dumps(LIB.as_uri())};\n"
              f"console.log(JSON.stringify({json.dumps(answers)}.map(confirmLabel)));")
    out = subprocess.run([NODE, "--input-type=module", "-e", script], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


@pytest.mark.skipif(not NODE, reason="needs node")
def test_the_plan_answer_names_the_button():
    assert labels([{"confirm_label": "Create bucket"}, {"confirm_label": " Turn off network-only access "},
                   {"confirm_label": "Delete bucket"}]) == ["Create bucket", "Turn off network-only access", "Delete bucket"]


@pytest.mark.skipif(not NODE, reason="needs node")
def test_a_tool_that_names_nothing_gets_the_consoles_words():
    assert labels([{}, {"confirm_label": ""}, {"confirm_label": "   "}, {"confirm_label": 7}, None]) == \
        ["Make these changes"] * 5


def test_the_console_draws_the_same_fallback():
    assert '"Make these changes"' in (ROOT / "web" / "src" / "components" / "blocks" / "plugin-kit.tsx").read_text()


def test_no_step_presses_fixed_confirm_words():
    for f in (ROOT / "freshinstall" / "check").rglob("*.mjs"):
        if "node_modules" in f.parts:
            continue
        text = f.read_text()
        assert "name: 'Make these changes'" not in text and 'name: "Make these changes"' not in text, f
