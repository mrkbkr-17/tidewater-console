"""scripts/sample-console.sh: the sample console the scripts start gets nothing of this computer's cloud sign-ins. Offline."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KEPT_OUT = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE", "AZURE_CLIENT_SECRET", "GOOGLE_APPLICATION_CREDENTIALS",
            "TIDEWATER_CONSOLE_TAGS_FILE", "TIDEWATER_TAGS_FILE", "TIDEWATER_CONSOLE_NAMING_FILE", "TIDEWATER_NAMING_FILE")


def test_a_console_starts_without_cloud_sign_ins_and_with_its_own_folder(tmp_path):
    stand_in = tmp_path / "uv"      # in place of uv: writes down what it was given
    stand_in.write_text("#!/bin/sh\nenv\necho \"asked: $*\"\n")
    stand_in.chmod(0o755)
    done = subprocess.run(["bash", "-euc", f'source scripts/sample-console.sh; port="$(free_port)"; sample_console "{tmp_path}/a b" "$port" "{tmp_path}/log" MORE=1; '
                           'wait $!; echo "$port"'], cwd=ROOT, capture_output=True, text=True, check=True,
                          env={**os.environ, **dict.fromkeys(KEPT_OUT, "made-up"), "PATH": f"{tmp_path}:{os.environ['PATH']}"})
    log = (tmp_path / "log").read_text()
    given = dict(line.split("=", 1) for line in log.splitlines() if "=" in line)
    assert not set(KEPT_OUT) & set(given)
    assert given["TIDEWATER_CONSOLE_MODE"] == "sample" and given["MORE"] == "1" and 1024 <= int(given["TIDEWATER_CONSOLE_PORT"]) == int(done.stdout)
    assert given["TIDEWATER_CONSOLE_PLUGINS_DIR"] == f"{tmp_path}/a b/plugins" and "python -m tidewater_console" in log


def test_no_script_has_a_copy_of_it():
    for script in (ROOT / "scripts").glob("*.sh"):
        if script.name != "sample-console.sh":
            text = script.read_text(encoding="utf-8")
            assert "free_port()" not in text and "-m tidewater_console" not in text, script.name
