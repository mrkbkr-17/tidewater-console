"""The fresh-install runner (freshinstall/run.sh) and its summary writer (freshinstall/summary.py), offline.

run.sh runs for real under bash, with stand-in docker, git and aws on a PATH that holds only what a test allows,
and made-up install logs, doc gaps and check reports. Nothing reaches GitHub, Docker or AWS.
"""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
RUN = ROOT / "freshinstall" / "run.sh"
SPEC = importlib.util.spec_from_file_location("fi_summary", ROOT / "freshinstall" / "summary.py")
summary = importlib.util.module_from_spec(SPEC)
sys.modules["fi_summary"] = summary
SPEC.loader.exec_module(summary)

BASH = shutil.which("bash")
pytestmark = pytest.mark.skipif(not BASH, reason="needs bash")

# The real tools run.sh and the stand-ins use; docker, git, aws and python3 are added (or not) per test.
REAL = ["bash", "sh", "env", "sed", "tee", "date", "mktemp", "mkdir", "chmod", "cat", "rm", "cp", "head", "tail",
        "realpath", "stat", "ls", "seq", "grep", "dirname", "basename", "sleep", "printf", "tr"]

FAKE_DOCKER = r"""#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAKE_DIR/docker.calls"
case "$1" in
  run)
    shift; mounts=(); net=""; detach=no
    while [[ $# -gt 0 ]]; do
      case "$1" in
        -v) mounts+=("$2"); shift 2 ;;
        --network) net=$2; shift 2 ;;
        -d) detach=yes; shift ;;
        --rm) shift ;;
        --name|--label|--memory|-e|--env-file|-w) shift 2 ;;
        *) break ;;
      esac
    done
    if [[ $detach == yes ]]; then
      [[ -n ${FAKE_DOCKER_RUN_FAIL:-} ]] && { echo "Cannot connect to the Docker daemon" >&2; exit 125; }
      for m in "${mounts[@]}"; do
        [[ $m == *:/fi/logs ]] && logs=${m%%:*}
        [[ $m == *:/fi/secrets:ro ]] && sec=${m%%:*}
        [[ $m == *:/fi/src ]] && src=${m%%:*}
      done
      [[ -f $src/prepare.sh ]] && cp "$src/prepare.sh" "$FAKE_DIR/prepare.sh"
      [[ -f $FAKE_DIR/gaps.txt ]] && cp "$FAKE_DIR/gaps.txt" "$logs/gaps.txt"
      echo "console started" > "$logs/console.log"
      if [[ -f $sec/aws.env ]]; then cp "$sec/aws.env" "$FAKE_DIR/seen-aws.env"; stat -c %a "$sec/aws.env" > "$FAKE_DIR/seen-aws.mode"; fi
      echo 0123456789ab
    elif [[ -n $net ]]; then
      for m in "${mounts[@]}"; do [[ $m == *:/fi/out ]] && out=${m%%:*}; done
      [[ -f $FAKE_DIR/report.json ]] && cp "$FAKE_DIR/report.json" "$out/check/report.json"
      echo "check ran"
      exit "${FAKE_CHECK_RC:-0}"
    fi
    ;;
  logs) cat "$FAKE_DIR/install.log" 2>/dev/null ;;
  inspect) echo "${FAKE_RUNNING:-false}" ;;
esac
exit 0
"""

FAKE_GIT = r"""#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAKE_DIR/git.calls"
while [[ ${1:-} == -c ]]; do shift 2; done
case "${1:-}" in
  clone)
    shift; url=""; dest=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        -q|--mirror) shift ;;
        --depth|--branch) shift 2 ;;
        *) if [[ -z $url ]]; then url=$1; else dest=$1; fi; shift ;;
      esac
    done
    repo=$(basename "$url" .git); proto=${url%%:*}
    for f in ${FAKE_GIT_FAIL:-}; do
      [[ $f == "$repo" || $f == "$proto:$repo" ]] && { echo "fatal: could not read from remote" >&2; exit 128; }
    done
    mkdir -p "$dest"
    [[ -f $FAKE_DIR/$repo.md ]] && cp "$FAKE_DIR/$repo.md" "$dest/README.md"
    ;;
  -C) echo abc1234 ;;
esac
exit 0
"""

FAKE_AWS = r"""#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAKE_DIR/aws.calls"
[[ -n ${FAKE_AWS_FAIL:-} ]] && { echo "The SSO session has expired" >&2; exit 255; }
printf 'AWS_ACCESS_KEY_ID=made-up-key-id\nAWS_SECRET_ACCESS_KEY=made-up-secret-value\n'
"""

FENCE = "\x60" * 3
CONSOLE_MD = f"""# Console

<!-- fresh-install: install -->
{FENCE}
uv tool install .
{FENCE}

<!-- fresh-install: serve background wait=8080 -->
{FENCE}
tidewater-console serve
{FENCE}
"""
S3_MD = f"""# S3

<!-- fresh-install: plug-in -->
{FENCE}
uv tool install .
{FENCE}
"""
READY_LOG = "== prepare\n== doc steps\n== doc step install (tidewater-console/README.md line 3)\n== doc step serve (x)\nFI READY\n"
REPORT_PASS = {"passed": 2, "failed": 0, "scenarios": [{"id": "workspace", "result": "pass"}, {"id": "backups", "result": "pass"}]}
TOKEN = "made-up-read-token-0000"   # secret-check: made up


class Rig:
    """One run.sh run: a home, a temp folder, stand-ins and their call logs."""

    def __init__(self, tmp: Path, tools=("docker", "git", "aws", "python3")):
        self.tmp = tmp
        self.fake = tmp / "fake"
        self.bin = tmp / "bin"
        self.home = tmp / "home"
        self.work_tmp = tmp / "tmp"
        for d in (self.fake, self.bin, self.home, self.work_tmp):
            d.mkdir()
        for name in REAL:
            real = shutil.which(name)
            if real:
                (self.bin / name).symlink_to(real)
        for name, body in (("docker", FAKE_DOCKER), ("git", FAKE_GIT), ("aws", FAKE_AWS)):
            if name in tools:
                p = self.bin / name
                p.write_text(body)
                p.chmod(0o755)
        if "python3" in tools:
            (self.bin / "python3").symlink_to(sys.executable)
        (self.fake / "tidewater-console.md").write_text(CONSOLE_MD)
        (self.fake / "tidewater-s3.md").write_text(S3_MD)
        self.install_log(READY_LOG)
        self.report(REPORT_PASS)
        self.out = tmp / "report"
        self.env = {"PATH": str(self.bin), "HOME": str(self.home), "TMPDIR": str(self.work_tmp),
                    "FAKE_DIR": str(self.fake), "LANG": "C.UTF-8"}

    def install_log(self, text: str):
        (self.fake / "install.log").write_text(text)

    def report(self, rep):
        p = self.fake / "report.json"
        if rep is None:
            p.unlink(missing_ok=True)
        else:
            p.write_text(rep if isinstance(rep, str) else json.dumps(rep))

    def gaps(self, text: str):
        (self.fake / "gaps.txt").write_text(text)

    def run(self, *args, out=True, cwd=None, **env):
        argv = [BASH, str(RUN), *(["--out", str(self.out)] if out else []), *args]
        p = subprocess.run(argv, env={**self.env, **env}, capture_output=True, text=True, timeout=60, cwd=cwd)
        self.stdout, self.stderr = p.stdout, p.stderr
        return p.returncode

    def calls(self, tool: str) -> str:
        p = self.fake / f"{tool}.calls"
        return p.read_text() if p.exists() else ""

    def summary(self) -> dict:
        return json.loads((self.out / "summary.json").read_text())

    def md(self) -> str:
        return (self.out / "summary.md").read_text()

    def left_behind(self) -> list[str]:
        return os.listdir(self.work_tmp)


@pytest.fixture
def rig(tmp_path):
    return Rig(tmp_path)


def owner_only_file(path: Path, text: str = "X=1\n", mode: int = 0o600) -> Path:
    path.write_text(text)
    path.chmod(mode)
    return path


def live_env(tmp: Path, **over) -> dict:
    secrets = tmp / "secrets"
    secrets.mkdir(exist_ok=True)
    secrets.chmod(0o700)
    env = {"TW_FI_AWS_PROFILE": "sandbox-admin",
           "TW_FI_CONSOLE_ENV": str(owner_only_file(tmp / "console.env")),
           "TW_FI_CHECK_ENV": str(owner_only_file(tmp / "check.env")),
           "TW_FI_SECRETS_DIR": str(secrets)}
    env.update(over)
    return {k: v for k, v in env.items() if v is not None}


# --- whole runs -------------------------------------------------------------------------------------------------

def test_sample_run_that_passes_writes_every_part_of_the_report_and_cleans_up(rig):
    rig.gaps("GAP: curl, git and CA certificates are not listed as needs\n\nGAP: uv's install is linked\n")
    assert rig.run() == 0, rig.stdout + rig.stderr
    s = rig.summary()
    assert s["passed"] is True and s["install"] == "ok" and s["check"] == "passed" and s["mode"] == "sample"
    assert [x["id"] for x in s["scenarios"]] == ["workspace", "backups"]
    assert s["doc_gaps"] == ["curl, git and CA certificates are not listed as needs", "uv's install is linked"]
    md = rig.md()
    assert md.startswith(f"# Fresh install {s['run']}: passed") and "- PASS workspace" in md
    for f in ("steps.sh", "steps.txt", "install.log", "check.log", "run.log", "console.log", "doc-gaps.txt"):
        assert (rig.out / f).exists(), f
    assert "tidewater-console serve" in (rig.out / "steps.sh").read_text()
    assert "plug-in" in (rig.out / "steps.txt").read_text()
    assert rig.left_behind() == []                      # the temporary folder is gone
    assert "rm -f tw-freshinstall-" in rig.calls("docker")   # and the clean machine


def test_keep_leaves_the_clean_machine(rig):
    assert rig.run("--keep") == 0
    assert "rm -f tw-freshinstall-" not in rig.calls("docker")


def test_a_failed_scenario_exits_1_with_its_reason_on_one_line(rig):
    rig.report({"scenarios": [{"id": "workspace", "result": "pass"},
                              {"id": "data-lake", "result": "fail", "why": "archive tiers\nare not on"}]})
    assert rig.run(FAKE_CHECK_RC="1") == 1
    assert "- FAIL data-lake: archive tiers are not on" in rig.md()
    assert rig.summary()["passed"] is False


def test_a_check_that_could_not_start_says_why(rig):
    rig.report({"scenarios": [], "start_failed": "the console does not list the plug-in s3"})
    assert rig.run(FAKE_CHECK_RC="2") == 1
    assert rig.summary()["check"] == "could-not-start"
    assert "The check could not start: the console does not list the plug-in s3" in rig.md()


def test_a_check_container_that_never_ran_points_at_its_log(rig):
    rig.report(None)
    assert rig.run(FAKE_CHECK_RC="125") == 1
    assert "The check could not start (see check.log)." in rig.md()


def test_a_check_that_exits_0_but_reports_a_failure_is_not_a_pass(rig):
    rig.report({"scenarios": [{"id": "workspace", "result": "fail", "why": "no"}]})
    assert rig.run(FAKE_CHECK_RC="0") == 1
    assert rig.summary()["passed"] is False and "FAILED" in rig.md().splitlines()[0]


def test_a_broken_check_report_still_leaves_a_summary(rig):
    rig.report("{not json")
    assert rig.run(FAKE_CHECK_RC="0") == 1
    assert "Note: the check's report.json is not valid JSON" in rig.md()


def test_an_install_that_stops_names_the_last_doc_step_and_skips_the_check(rig):
    rig.install_log("== prepare\n== doc steps\n== doc step install (a)\n== doc step serve (b)\nerror: port in use\n")
    assert rig.run(FAKE_RUNNING="false") == 2
    s = rig.summary()
    assert s["install"] == "failed" and s["check"] == "skipped" and s["stopped_at_step"] == "serve"
    assert "The install stopped in doc step serve (see install.log)." in rig.md()
    assert "--network" not in rig.calls("docker")
    assert rig.left_behind() == []


def test_an_install_that_hangs_stops_at_the_timeout(rig):
    rig.install_log("== prepare\n")
    assert rig.run(FAKE_RUNNING="true", TW_FI_INSTALL_TIMEOUT="1") == 2
    assert rig.summary()["why"] == "the install did not finish in 1 seconds"
    assert "--network" not in rig.calls("docker")


def test_a_repo_that_cannot_be_copied_ends_with_a_summary_not_a_git_error(rig):
    assert rig.run(FAKE_GIT_FAIL="tidewater-s3") == 2
    s = rig.summary()
    assert s["install"] == "failed" and "could not copy tidewater-s3 at main" in s["why"]
    assert "run -d" not in rig.calls("docker")
    assert rig.left_behind() == []


def test_https_refused_falls_back_to_ssh(rig):
    assert rig.run(FAKE_GIT_FAIL="https:tidewater-console") == 0
    calls = rig.calls("git")
    assert "https://github.com/mrkbkr-17/tidewater-console.git" in calls
    assert "ssh://git" + "@github.com/mrkbkr-17/tidewater-console.git" in calls


def test_a_mirror_that_cannot_be_made_ends_with_a_summary(rig):
    assert rig.run(FAKE_GIT_FAIL="tidewater-toolkit") == 2
    assert "could not mirror tidewater-toolkit" in rig.summary()["why"]


GIT = shutil.which("git")


@pytest.mark.skipif(not GIT, reason="needs git")
@pytest.mark.parametrize("address", [
    "https://github.com/mrkbkr-17/tidewater-toolkit.git", "https://github.com/mrkbkr-17/tidewater-toolkit",
    "ssh://git" + "@github.com/mrkbkr-17/tidewater-toolkit.git", "ssh://git" + "@github.com/mrkbkr-17/tidewater-toolkit"])
def test_prepare_maps_every_toolkit_address_to_the_local_mirror(rig, tmp_path, address):
    """The clean machine's git reads the mirror for the toolkit over HTTPS or SSH, with or without .git (real git,
    offline: a made-up mirror on disk, a git config of its own)."""
    assert rig.run() == 0, rig.stdout + rig.stderr
    prepare = (rig.fake / "prepare.sh").read_text()
    loop = prepare[prepare.index("SSH_GITHUB="):]
    mirror = tmp_path / "mirror"
    seed = tmp_path / "seed"
    git_env = {"PATH": os.environ.get("PATH", ""), "HOME": str(tmp_path / "gh"),
               "GIT_CONFIG_GLOBAL": str(tmp_path / "gitconfig"), "GIT_CONFIG_NOSYSTEM": "1",
               "GIT_TERMINAL_PROMPT": "0", "GIT_SSH_COMMAND": "false", "LANG": "C"}
    (tmp_path / "gh").mkdir()
    (tmp_path / "logs").mkdir()
    run = lambda *a, **k: subprocess.run(a, env=git_env, capture_output=True, text=True, timeout=30, **k)  # noqa: E731
    run(GIT, "init", "-q", "-b", "main", str(seed))
    run(GIT, "-C", str(seed), "-c", "user.name=t", "-c", "user.email=t" + "@example.invalid", "commit", "-q",
        "--allow-empty", "-m", "made up")
    (mirror).mkdir()
    assert run(GIT, "clone", "-q", "--mirror", str(seed), str(mirror / "tidewater-toolkit.git")).returncode == 0
    script = "set -euo pipefail\nfi_gap() { echo \"GAP: $*\" >> \"$FI_LOGS_DIR/gaps.txt\"; }\n" + loop.replace(
        "/fi/src/mirror", str(mirror))
    p = subprocess.run([BASH, "-c", script], env={**git_env, "FI_LOGS_DIR": str(tmp_path / "logs")},
                       capture_output=True, text=True, timeout=30)
    assert p.returncode == 0, p.stderr
    got = run(GIT, "ls-remote", address, "refs/heads/main")
    assert got.returncode == 0 and "refs/heads/main" in got.stdout, got.stderr
    gap = (tmp_path / "logs" / "gaps.txt").read_text()
    assert gap == ("GAP: tidewater-s3 fetches tidewater-toolkit from a private repo; a machine without GitHub access "
                   "to it cannot (the test reads a local mirror)\n")


def test_docs_without_steps_end_with_a_summary(rig):
    (rig.fake / "tidewater-console.md").write_text("# Console\n\nNo markers here.\n")
    (rig.fake / "tidewater-s3.md").write_text("# S3\n")
    assert rig.run() == 2
    assert "the docs' install steps could not be read: docsteps: no fresh-install markers" in rig.summary()["why"]
    assert "run -d" not in rig.calls("docker")


def test_a_bad_marker_is_named_in_the_summary(rig):
    (rig.fake / "tidewater-s3.md").write_text(f"<!-- fresh-install: plug-in sometimes -->\n{FENCE}\nx\n{FENCE}\n")
    assert rig.run() == 2
    assert "unknown marker word 'sometimes'" in rig.summary()["why"]


def test_docker_that_cannot_start_the_machine_ends_with_a_summary(rig):
    assert rig.run(FAKE_DOCKER_RUN_FAIL="1") == 2
    assert "docker could not start the clean machine: Cannot connect to the Docker daemon" in rig.summary()["why"]
    assert rig.left_behind() == []


def test_ref_picks_the_branch_to_copy(rig):
    assert rig.run("--ref", "tidewater-s3=feature-x") == 0
    assert "--branch feature-x https://github.com/mrkbkr-17/tidewater-s3.git" in rig.calls("git")


def test_the_read_token_never_leaves_its_file(rig):
    owner_only_file(rig.tmp / "token", TOKEN + "\n")
    assert rig.run(TW_FI_GITHUB_TOKEN_FILE=str(rig.tmp / "token")) == 0
    assert "credential.helper=!f()" in rig.calls("git")          # the helper reads the file ...
    seen = rig.stdout + rig.stderr + rig.calls("git") + rig.calls("docker")
    seen += "".join(p.read_text(errors="replace") for p in rig.out.rglob("*") if p.is_file())
    assert TOKEN not in seen                                      # ... the value is nowhere


def test_relative_out_becomes_a_full_path_for_docker(rig):
    assert rig.run("--out", "rel/report", out=False, cwd=rig.tmp) == 0
    assert f"{rig.tmp}/rel/report:/fi/out" in rig.calls("docker")
    assert (rig.tmp / "rel" / "report" / "summary.md").exists()


def test_default_out_is_under_home(rig):
    assert rig.run(out=False) == 0
    runs = list((rig.home / ".local/share/tidewater-console/freshinstall").iterdir())
    assert len(runs) == 1 and runs[0].name.startswith("fi-") and (runs[0] / "summary.md").exists()


# --- extra settings -----------------------------------------------------------------------------------------------

def test_env_is_passed_in_and_listed_as_a_doc_gap_without_its_value(rig):
    assert rig.run("--env", "TW_S3_PLUGIN_ID=s3-sample") == 0
    assert "-e TW_S3_PLUGIN_ID=s3-sample" in rig.calls("docker")
    assert rig.summary()["doc_gaps"] == ["TW_S3_PLUGIN_ID set by --env (not in the docs)"]
    assert "s3-sample" not in (rig.out / "doc-gaps.txt").read_text()


def test_env_is_listed_even_when_the_run_stops_early(rig):
    assert rig.run("--env", "A=1", FAKE_DOCKER_RUN_FAIL="1") == 2
    assert "A set by --env (not in the docs)" in rig.summary()["doc_gaps"]


@pytest.mark.parametrize("args, says", [
    (["--bogus"], "unknown option --bogus"),
    (["--mode"], "--mode needs a value"),
    (["--out"], "--out needs a value"),
    (["--mode", "staging"], "--mode is sample or live"),
    (["--env", "HOME"], "--env is NAME=VALUE"),          # a bare name would copy this machine's value in
    (["--env", "=x"], "--env is NAME=VALUE"),
    (["--ref", "tidewater-s3"], "--ref is REPO=REF"),
    (["--ref", "tidewater-s3="], "--ref is REPO=REF"),
    (["--ref", "other-repo=main"], "--ref is REPO=REF"),
])
def test_wrong_options_exit_2_before_anything_runs(rig, args, says):
    assert rig.run(*args, out=False) == 2
    assert says in rig.stderr
    assert rig.calls("git") == "" and rig.calls("docker") == ""
    assert not (rig.home / ".local").exists()


def test_bad_install_timeout_is_refused(rig):
    assert rig.run(TW_FI_INSTALL_TIMEOUT="soon") == 2
    assert "TW_FI_INSTALL_TIMEOUT is a number of seconds" in rig.stderr


def test_out_that_already_holds_a_report_is_refused_and_left_alone(rig):
    rig.out.mkdir()
    (rig.out / "summary.md").write_text("an older run\n")
    assert rig.run() == 2
    assert "not an empty folder" in rig.stderr
    assert (rig.out / "summary.md").read_text() == "an older run\n"
    assert rig.calls("git") == ""


def test_an_empty_out_folder_is_fine(rig):
    rig.out.mkdir()
    assert rig.run() == 0


def test_help_prints_the_header_only(rig):
    assert rig.run("--help", out=False) == 0
    assert "freshinstall/run.sh --mode live" in rig.stdout and "TW_FI_INSTALL_TIMEOUT" in rig.stdout
    assert "set -euo" not in rig.stdout and not rig.stdout.startswith("#!")


# --- missing tools --------------------------------------------------------------------------------------------------

def test_missing_docker_is_said_in_the_summary(tmp_path):
    rig = Rig(tmp_path, tools=("git", "python3"))
    assert rig.run() == 2
    assert rig.summary()["why"] == "missing on this machine: docker"
    assert rig.calls("git") == "" and rig.left_behind() == []


def test_missing_docker_and_git_are_both_named(tmp_path):
    rig = Rig(tmp_path, tools=("python3",))
    assert rig.run() == 2
    assert rig.summary()["why"] == "missing on this machine: docker git"


def test_missing_python_still_leaves_a_plain_summary(tmp_path):
    rig = Rig(tmp_path, tools=("docker", "git"))
    assert rig.run() == 2
    md = rig.md()
    assert "FAILED" in md and "Why: missing on this machine: python3" in md


def test_live_mode_without_aws_says_so(tmp_path):
    rig = Rig(tmp_path, tools=("docker", "git", "python3"))
    assert rig.run("--mode", "live", **live_env(tmp_path)) == 2
    assert rig.summary()["why"] == "missing on this machine: aws"


def test_sample_mode_does_not_need_aws(tmp_path):
    rig = Rig(tmp_path, tools=("docker", "git", "python3"))
    assert rig.run() == 0


# --- live mode ------------------------------------------------------------------------------------------------------

def test_live_run_passes_short_lived_credentials_in_and_removes_them(rig):
    env = live_env(rig.tmp)
    assert rig.run("--mode", "live", **env) == 0, rig.stdout + rig.stderr
    assert "--profile sandbox-admin" in rig.calls("aws")
    assert (rig.fake / "seen-aws.mode").read_text().strip() == "600"
    docker = rig.calls("docker")
    assert "-e TIDEWATER_CONSOLE_MODE=live" in docker and f"--env-file {env['TW_FI_CONSOLE_ENV']}" in docker
    assert f"--env-file {env['TW_FI_CHECK_ENV']}" in docker and f"{env['TW_FI_SECRETS_DIR']}:/secrets:ro" in docker
    seen = rig.stdout + rig.stderr + "".join(p.read_text(errors="replace") for p in rig.out.rglob("*") if p.is_file())
    assert "made-up-secret-value" not in seen
    assert rig.left_behind() == []


def test_live_run_with_an_expired_sign_in_ends_with_a_summary(rig):
    assert rig.run("--mode", "live", FAKE_AWS_FAIL="1", **live_env(rig.tmp)) == 2
    assert "no sandbox sign-in" in rig.summary()["why"]
    assert "run -d" not in rig.calls("docker")


@pytest.mark.parametrize("over, says", [
    ({"TW_FI_AWS_PROFILE": None}, "live mode needs TW_FI_AWS_PROFILE"),
    ({"TW_FI_CONSOLE_ENV": None}, "live mode needs TW_FI_CONSOLE_ENV"),
    ({"TW_FI_CHECK_ENV": None}, "live mode needs TW_FI_CHECK_ENV"),     # once checked only after the install
    ({"TW_FI_SECRETS_DIR": None}, "live mode needs TW_FI_SECRETS_DIR"),
    ({"TW_FI_CONSOLE_ENV": "/nowhere/console.env"}, "TW_FI_CONSOLE_ENV must be an owner-only file"),
])
def test_live_settings_are_checked_before_anything_runs(rig, over, says):
    assert rig.run("--mode", "live", **live_env(rig.tmp, **over)) == 2
    assert says in rig.stderr
    assert rig.calls("git") == "" and rig.calls("aws") == ""


def test_live_env_files_readable_by_others_are_refused(rig):
    env = live_env(rig.tmp)
    Path(env["TW_FI_CHECK_ENV"]).chmod(0o644)
    assert rig.run("--mode", "live", **env) == 2
    assert "TW_FI_CHECK_ENV must be an owner-only file" in rig.stderr


def test_live_secrets_folder_readable_by_others_is_refused(rig):
    env = live_env(rig.tmp)
    Path(env["TW_FI_SECRETS_DIR"]).chmod(0o755)
    assert rig.run("--mode", "live", **env) == 2
    assert "TW_FI_SECRETS_DIR must be an owner-only folder" in rig.stderr


# --- the summary writer on its own --------------------------------------------------------------------------------------

def write_out(tmp: Path, report=None, gaps=None, log=None) -> Path:
    out = tmp / "out"
    (out / "check").mkdir(parents=True)
    if report is not None:
        data = report if isinstance(report, bytes) else (report if isinstance(report, str) else json.dumps(report)).encode()
        (out / "check" / "report.json").write_bytes(data)
    if gaps is not None:
        (out / "doc-gaps.txt").write_bytes(gaps)
    if log is not None:
        (out / "install.log").write_text(log)
    return out


def test_summary_with_nothing_to_read_still_writes_both_files(tmp_path):
    out = tmp_path / "fresh"
    assert summary.main([str(out), "fi-1", "sample", "failed", "skipped"]) == 2
    assert json.loads((out / "summary.json").read_text())["passed"] is False
    assert "The install did not finish (see install.log)." in (out / "summary.md").read_text()


@pytest.mark.parametrize("report, note", [
    ("{", "is not valid JSON"),
    ("[1, 2]", "is not a report"),
    ("null", "is not a report"),
    (b"\xff\xfe{", "is not valid JSON"),
])
def test_summary_reads_a_broken_report_as_a_note(tmp_path, report, note):
    s = summary.build(write_out(tmp_path, report=report), "r", "sample", "ok", "passed")
    assert note in s["report_problem"] and s["passed"] is False and summary.exit_code(s) == 1


def test_summary_reads_scenarios_of_odd_shapes(tmp_path):
    rep = {"scenarios": [{"id": "a", "result": "pass"}, "not a scenario", 7,
                         {"result": "fail"}, {"id": ["x"], "result": "PASS", "why": {"step": "fill"}},
                         {"id": "long", "result": "fail", "why": "w" * 1000}]}
    s = summary.build(write_out(tmp_path, report=rep), "r", "sample", "ok", "failed")
    got = s["scenarios"]
    assert [x["id"] for x in got] == ["a", "(no id)", '["x"]', "long"]
    assert [x["result"] for x in got] == ["pass", "fail", "fail", "fail"]   # only "pass" is a pass
    assert got[2]["why"] == '{"step": "fill"}'
    assert len(got[3]["why"]) == summary.WHY_MAX and got[3]["why"].startswith("www")


def test_summary_with_scenarios_not_a_list(tmp_path):
    s = summary.build(write_out(tmp_path, report={"scenarios": {"a": 1}}), "r", "sample", "ok", "passed")
    assert s["scenarios"] == [] and "The check reported no scenarios." in summary.markdown(s)


def test_summary_start_failed_of_any_shape_is_one_line(tmp_path):
    s = summary.build(write_out(tmp_path, report={"start_failed": "line one\nline two"}), "r", "sample", "ok",
                      "could-not-start")
    assert s["start_failed"] == "line one line two"
    s = summary.build(write_out(tmp_path / "b", report={"start_failed": ""}), "r", "sample", "ok", "could-not-start")
    assert s["start_failed"] is None and "see check.log" in summary.markdown(s)


def test_summary_gaps_drop_blanks_repeats_and_unreadable_bytes(tmp_path):
    gaps = b"GAP: one\n\n  \none\ntwo \xff\nGAP:   spaced   out  \n"
    s = summary.build(write_out(tmp_path, gaps=gaps), "r", "sample", "ok", "passed")
    assert s["doc_gaps"] == ["one", "two " + chr(0xFFFD), "spaced out"]


def test_summary_names_the_last_doc_step_reached(tmp_path):
    out = write_out(tmp_path, log="== prepare\n== doc step install (a)\nok\n== doc step plug-in (b)\nfailed\n")
    s = summary.build(out, "r", "sample", "failed", "skipped")
    assert s["stopped_at_step"] == "plug-in"
    out2 = write_out(tmp_path / "b", log="== prepare\napt failed\n")
    s2 = summary.build(out2, "r", "sample", "failed", "skipped", "")
    assert s2["stopped_at_step"] is None and "did not finish" in summary.markdown(s2)


def test_summary_markdown_ends_with_one_newline(tmp_path):
    s = summary.build(write_out(tmp_path, report=REPORT_PASS), "r", "sample", "ok", "passed")
    md = summary.markdown(s)
    assert md.endswith("- PASS backups\n") and not md.endswith("\n\n")


@pytest.mark.parametrize("args", [[], ["o", "r", "sample", "ok"], ["o", "r", "sample", "maybe", "passed"],
                                  ["o", "r", "sample", "ok", "fine"]])
def test_summary_wrong_arguments_exit_2(tmp_path, args, capsys):
    assert summary.main(args) == 2
    assert "OUT RUN MODE INSTALL CHECK" in capsys.readouterr().err
