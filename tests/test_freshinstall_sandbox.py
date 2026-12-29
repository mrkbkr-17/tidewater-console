"""Naming the sandbox account (freshinstall/sandbox/name.sh). cleanup.sh deletes every bucket of the account with that name, so no other
account may get it. A stand-in for the AWS CLI; nothing is sent."""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[1] / "freshinstall" / "sandbox" / "name.sh"
ACCOUNT, OTHER = "111122223333", "444455556666"


@pytest.mark.parametrize("called, number, named", [
    ("tidewater-sandbox", "", True),    # the Organization says so
    ("something-else", "", False),
    ("", "", False),                    # it does not answer, and no number was given
    ("", OTHER, False),
    ("", ACCOUNT, True),
])
def test_only_an_account_known_to_be_the_sandbox_gets_the_name(tmp_path, called, number, named):
    calls = tmp_path / "calls"
    aws = tmp_path / "aws"
    aws.write_text(f"""#!/bin/sh
echo "$*" >>{calls}
case "$*" in
  *get-caller-identity*) echo {ACCOUNT} ;;
  *list-account-aliases*) echo None ;;
  *describe-account*) [ -n "{called}" ] || exit 254; echo "{called}" ;;
esac
""")
    aws.chmod(0o755)
    done = subprocess.run(["bash", str(SCRIPT), "--apply"], capture_output=True, text=True, timeout=60, check=False,
                          env={"PATH": f"{tmp_path}:{os.environ['PATH']}", "TW_FI_SANDBOX_PROFILE": "made-up", "TW_FI_SANDBOX_ACCOUNT": number})
    assert done.returncode == (0 if named else 3), done.stderr
    assert ("create-account-alias" in calls.read_text()) is named
