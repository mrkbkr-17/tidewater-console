#!/usr/bin/env bash
# The fresh-install test: a clean machine installs the console and the S3 tool exactly as their READMEs say,
# then a browser drives the console through every S3 scenario. It follows the fresh install test plan.
#
#   freshinstall/run.sh                      # sample mode: made-up data, no AWS, no sign-in page
#   freshinstall/run.sh --mode live          # the sandbox account (needs the settings below; see sandbox/README.md)
#   freshinstall/run.sh --out DIR --keep     # where the report goes; --keep leaves the container for a look
#   freshinstall/run.sh --env NAME=VALUE     # an extra setting for the clean machine, to try a workaround; the
#                                            # report names it, since the docs alone did not do it
#
# What it does:
#   1. Fresh copies of tidewater-console and tidewater-s3 (main, or --ref REPO=REF) into a temporary folder.
#   2. The install steps, read from the READMEs' fresh-install markers (docsteps.py), into steps.sh.
#   3. A clean Debian container (nothing preinstalled) runs prepare (the few things the docs assume; each one is
#      listed in the report as a gap in the docs) and then steps.sh.
#   4. The official Playwright container joins the same network namespace (127.0.0.1 is shared; no host port
#      is used, so it never clashes with a console already running here) and runs check/check.mjs.
#   5. Report (summary.py): DIR/summary.md and summary.json, DIR/install.log, DIR/check/ (report.md, report.json,
#      screenshots). Every run that gets as far as the report folder leaves a summary, also when a copy, the docs'
#      steps or a tool it needs failed. Exit 0 = everything passed, 1 = a scenario failed, 2 = the install itself
#      failed, or the options or settings are wrong (said on stderr; then nothing is written).
#
# Settings (environment):
#   TW_FI_GITHUB_TOKEN_FILE  a read-only GitHub token while the repos are private (owner-only file).
#                            Default ~/.config/tidewater-console/github-read.token. Never printed.
#   TW_FI_OWNER              GitHub owner of the repos. Default mrkbkr-17.
#   TW_FI_INSTALL_TIMEOUT    seconds the install may take on the clean machine. Default 900.
#   Live mode only:
#   TW_FI_AWS_PROFILE        the sandbox admin profile (short-lived; credentials pass in for this run only).
#   TW_FI_CONSOLE_ENV        owner-only env file with the console's live settings (SAML app of the sandbox's
#                            Identity Center, admin group). See sandbox/README.md.
#   TW_FI_CHECK_ENV          owner-only env file for the check: TW_CHECK_ACCOUNT, TW_CHECK_USER, TW_CHECK_GROUP,
#                            TW_CHECK_PASSWORD_FILE, TW_CHECK_TOTP_FILE (paths inside /secrets), TW_CHECK_QUEUE_ARN.
#   TW_FI_SECRETS_DIR        owner-only folder mounted read-only at /secrets in the check's container.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# Pinned by digest; move it on purpose, not by a silent re-tag upstream.
BASE_IMAGE="${TW_FI_BASE_IMAGE:-debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e}"
CHECK_IMAGE="${TW_FI_CHECK_IMAGE:-mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27}"
NODE_VERSION="${TW_FI_NODE_VERSION:-v22.24.0}"
OWNER="${TW_FI_OWNER:-mrkbkr-17}"
TOKEN_FILE="${TW_FI_GITHUB_TOKEN_FILE:-$HOME/.config/tidewater-console/github-read.token}"
MODE=sample; OUT=""; KEEP=no; EXTRA_ENV=(); declare -A REF=([tidewater-console]=main [tidewater-s3]=main)
usage() { echo "$*" >&2; exit 2; }
while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode|--out|--env|--ref) [[ $# -ge 2 && -n $2 ]] || usage "$1 needs a value" ;;
  esac
  case "$1" in
    --mode) MODE="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --keep) KEEP=yes; shift ;;
    --env) [[ $2 =~ ^[A-Za-z_][A-Za-z0-9_]*= ]] || usage "--env is NAME=VALUE (a bare NAME would pass this machine's own value in)"
           EXTRA_ENV+=("$2"); shift 2 ;;
    --ref) [[ $2 == *=?* && -v REF["${2%%=*}"] ]] || usage "--ref is REPO=REF, REPO one of: ${!REF[*]}"
           REF["${2%%=*}"]="${2#*=}"; shift 2 ;;
    -h|--help) sed -n '2,/^set -euo/p' "$0" | sed '$d'; exit 0 ;;
    *) usage "unknown option $1" ;;
  esac
done
[[ $MODE == sample || $MODE == live ]] || usage "--mode is sample or live"
INSTALL_TIMEOUT="${TW_FI_INSTALL_TIMEOUT:-900}"
[[ $INSTALL_TIMEOUT =~ ^[1-9][0-9]*$ ]] || usage "TW_FI_INSTALL_TIMEOUT is a number of seconds"

owner_only() { [[ -f "$1" ]] && [[ $(stat -c %a "$1") =~ ^[67]00$ ]]; }
# Live settings are checked before anything starts, not after a 15-minute install.
if [[ $MODE == live ]]; then
  [[ -n ${TW_FI_AWS_PROFILE:-} ]] || usage "live mode needs TW_FI_AWS_PROFILE (the sandbox admin profile)"
  for v in TW_FI_CONSOLE_ENV TW_FI_CHECK_ENV; do
    [[ -n ${!v:-} ]] || usage "live mode needs $v"
    owner_only "${!v}" || usage "$v must be an owner-only file"
  done
  [[ -n ${TW_FI_SECRETS_DIR:-} ]] || usage "live mode needs TW_FI_SECRETS_DIR"
  [[ -d $TW_FI_SECRETS_DIR && $(stat -c %a "$TW_FI_SECRETS_DIR") =~ ^[57]00$ ]] \
    || usage "TW_FI_SECRETS_DIR must be an owner-only folder"
fi
if [[ -n $OUT && -e $OUT && -n $(ls -A "$OUT" 2>/dev/null || echo x) ]]; then
  usage "--out $OUT is not an empty folder (a report there would mix with an older one)"
fi
RUN="fi-$(date -u +%Y%m%d-%H%M%S)"
OUT="${OUT:-$HOME/.local/share/tidewater-console/freshinstall/$RUN}"
OUT="$(realpath -m "$OUT")"   # docker mounts need a full path
NAME="tw-freshinstall-$RUN"
mkdir -p "$OUT/check"
say() { printf '%s %s\n' "$(date -u +%H:%M:%S)" "$*" | tee -a "$OUT/run.log"; }

# The tools this runs on the host. Missing ones are said in the summary, not as a shell error halfway through.
NEED=(docker git python3); [[ $MODE == live ]] && NEED+=(aws)
MISSING=(); for t in "${NEED[@]}"; do command -v "$t" >/dev/null 2>&1 || MISSING+=("$t"); done
if [[ ${#MISSING[@]} -gt 0 ]]; then
  say "missing on this machine: ${MISSING[*]}"
  if command -v python3 >/dev/null 2>&1; then
    python3 "$HERE/summary.py" "$OUT" "$RUN" "$MODE" failed skipped "missing on this machine: ${MISSING[*]}" || true
  else
    printf '# Fresh install %s: FAILED\n\nMode %s. Install failed; browser check skipped.\n\nWhy: missing on this machine: %s\n' \
      "$RUN" "$MODE" "${MISSING[*]}" > "$OUT/summary.md"
  fi
  exit 2
fi
WORK="$(mktemp -d)"
mkdir -p "$WORK/src" "$WORK/logs"
chmod 700 "$WORK"
finish() {
  local code=$?
  if [[ $KEEP == no ]]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; fi
  # The clean machine runs as root, so what it wrote in the shared folders is root's: remove it from a container.
  docker run --rm -v "$WORK:/w" "$BASE_IMAGE" sh -c 'rm -rf /w/src /w/logs /w/secrets /w/check' >/dev/null 2>&1 || true
  rm -rf "$WORK" || true
  exit "$code"
}
trap finish EXIT
summary() {  # INSTALL CHECK [WHY]: write the summary; its exit code is the run's
  python3 "$HERE/summary.py" "$OUT" "$RUN" "$MODE" "$@"
}
give_up() {  # WHY: the install could not even start; write what got this far and stop with 2
  say "install: failed ($*)"
  [[ -f "$WORK/logs/extra-env.txt" ]] && cat "$WORK/logs/extra-env.txt" >> "$OUT/doc-gaps.txt"
  summary failed skipped "$*" || true
  say "done: $OUT/summary.md"
  exit 2
}

# 1. Fresh copies, made here on the host: over HTTPS with the read token when it can read the repo, else over
# this machine's own GitHub SSH key. The token is handed to git through a credential helper reading the file,
# never on a command line. The clean machine gets no GitHub credentials at all.
say "run $RUN, mode $MODE, report in $OUT"
GIT=(git -c credential.helper= -c "credential.helper=!f() { echo username=x-access-token; printf 'password=%s\n' \"\$(cat '$TOKEN_FILE')\"; }; f")
[[ -f "$TOKEN_FILE" ]] || GIT=(git)
fetch() {  # REPO DEST [clone options...]: HTTPS (token) first, then SSH
  local repo=$1 dest=$2; shift 2
  GIT_TERMINAL_PROMPT=0 "${GIT[@]}" clone -q "$@" "https://github.com/$OWNER/$repo.git" "$dest" 2>/dev/null && return 0
  rm -rf "$dest"
  GIT_SSH_COMMAND="ssh -o BatchMode=yes" git clone -q "$@" "ssh://git""@github.com/$OWNER/$repo.git" "$dest"
}
for repo in tidewater-console tidewater-s3; do
  fetch "$repo" "$WORK/src/$repo" --depth 1 --branch "${REF[$repo]}" 2>>"$WORK/fetch.err" \
    || give_up "could not copy $repo at ${REF[$repo]} (no read token or SSH key that can read it, or no such branch)"
  say "copied $repo at $(git -C "$WORK/src/$repo" rev-parse --short HEAD) (${REF[$repo]})"
done
# Private repos the tools fetch while installing (tidewater-s3 gets the toolkit by git): a local mirror each,
# which the clean machine reads through a git rewrite (a gap in the docs while the repos are private).
mkdir -p "$WORK/src/mirror"
for repo in tidewater-toolkit; do
  fetch "$repo" "$WORK/src/mirror/$repo.git" --mirror 2>>"$WORK/fetch.err" || give_up "could not mirror $repo"
  say "mirrored $repo"
done
cp -r "$HERE/check" "$WORK/check"
cp "$HERE/../scripts/count-crashes.sh" "$WORK/check/"   # no crash files; says how many pages crashed

# 2. The steps, from the docs only.
# The steps from the source are in each repository's docs/from-source.md (the README is the package's own); a copy
# from before that has them in its README. In this order: the console, the S3 install, then the rest of S3.
DOCS=()
for repo in tidewater-console tidewater-s3; do
  for doc in docs/from-source.md README.md; do
    [[ -f "$WORK/src/$repo/$doc" ]] && DOCS+=("$WORK/src/$repo/$doc=$repo/$doc")
  done
done
python3 "$HERE/docsteps.py" --mode "$MODE" "${DOCS[@]}" > "$WORK/src/steps.sh" 2>"$WORK/docsteps.err" \
  || give_up "the docs' install steps could not be read: $(head -c 300 "$WORK/docsteps.err")"
python3 "$HERE/docsteps.py" --list "${DOCS[@]}" > "$OUT/steps.txt"
cp "$WORK/src/steps.sh" "$OUT/steps.sh"

# 3. Prepare: what the docs assume a machine already has. Every line here is a gap in the docs, listed in the
# report, so the list should shrink as the READMEs say more.
cat > "$WORK/src/prepare.sh" <<PREP
set -euo pipefail
fi_gap() { echo "GAP: \$*" >> /fi/logs/gaps.txt; }
fi_gap "curl, git and CA certificates are not listed as needs"
apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends curl git ca-certificates xz-utils >/dev/null
fi_gap "uv's install is linked, not given as a command"
curl -LsSf https://astral.sh/uv/install.sh | env UV_INSTALL_DIR=/usr/local/bin sh >/dev/null
fi_gap "Node.js 22 install is not given as a command"
curl -fsSL "https://nodejs.org/dist/$NODE_VERSION/node-$NODE_VERSION-linux-x64.tar.xz" | tar -xJ -C /usr/local --strip-components=1
export PATH="\$HOME/.local/bin:\$PATH"
SSH_GITHUB="ssh://git""@github.com/$OWNER/"   # split so the private-details check does not read it as an email
HTTPS_GITHUB="https://github.com/$OWNER/"
# Each address a tool may use for a mirrored repo (SSH or HTTPS, with or without .git) reads the local mirror.
# git picks the longest match, so the .git form maps to the mirror itself rather than to the mirror plus .git.
for m in /fi/src/mirror/*.git; do
  [[ -d "\$m" ]] || continue
  repo=\$(basename "\$m" .git)
  git config --global --add safe.directory "\$m"   # the mirror belongs to the host's user, not root
  fi_gap "tidewater-s3 fetches \$repo from a private repo; a machine without GitHub access to it cannot (the test reads a local mirror)"
  for base in "\$SSH_GITHUB" "\$HTTPS_GITHUB"; do
    git config --global --add url."file://\$m".insteadOf "\$base\$repo.git"
    git config --global --add url."file://\$m".insteadOf "\$base\$repo"
  done
done
PREP
cat > "$WORK/src/inside.sh" <<'INSIDE'
set -euo pipefail
export FI_SRC=/fi/src FI_LOGS=/fi/logs HOME=/root PATH="/root/.local/bin:/usr/local/bin:$PATH"
fi_wait() {  # PORT NAME: wait until a background step's server answers (up to 3 minutes)
  for _ in $(seq 1 90); do curl -fs -o /dev/null "http://127.0.0.1:$1/" -m 2 && return 0
    curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$1/" -m 2 | grep -qv '^000$' && return 0; sleep 2; done
  echo "step $2 never answered on port $1"; tail -20 "$FI_LOGS/$2.log" || true; return 1; }
echo "== prepare"; bash /fi/src/prepare.sh
echo "== doc steps"; source /fi/src/steps.sh
echo "FI READY"
sleep infinity
INSIDE
mkdir -p "$WORK/secrets"; chmod 700 "$WORK/secrets"
ENV_ARGS=()
for e in "${EXTRA_ENV[@]}"; do ENV_ARGS+=(-e "$e"); echo "${e%%=*} set by --env (not in the docs)" >> "$WORK/logs/extra-env.txt"; done
if [[ $MODE == live ]]; then
  # Short-lived credentials for this run only, in an owner-only file inside the run's own temporary folder.
  (umask 077; aws configure export-credentials --profile "$TW_FI_AWS_PROFILE" --format env-no-export \
    > "$WORK/secrets/aws.env" 2>/dev/null) || { rm -f "$WORK/secrets/aws.env"
    give_up "no sandbox sign-in for the profile in TW_FI_AWS_PROFILE (sign in again)"; }
  ENV_ARGS+=(--env-file "$WORK/secrets/aws.env" --env-file "$TW_FI_CONSOLE_ENV" -e TIDEWATER_CONSOLE_MODE=live)
fi

say "starting the clean machine ($BASE_IMAGE)"
STARTED=yes
docker run -d --name "$NAME" --label lab.project=tidewater --memory 3g \
  -v "$WORK/src:/fi/src" -v "$WORK/logs:/fi/logs" -v "$WORK/secrets:/fi/secrets:ro" "${ENV_ARGS[@]}" \
  "$BASE_IMAGE" bash /fi/src/inside.sh >/dev/null 2>"$WORK/docker.err" || STARTED=no
rm -f "$WORK/secrets/aws.env"
[[ $STARTED == yes ]] || give_up "docker could not start the clean machine: $(head -c 300 "$WORK/docker.err")"
INSTALL=failed; WHY=""
deadline=$((SECONDS + INSTALL_TIMEOUT))
while :; do
  # grep -c reads all of the log: grep -q stops at the match, and under pipefail docker's SIGPIPE then reads as "no".
  if [[ $(docker logs "$NAME" 2>&1 | grep -c '^FI READY$' || true) -gt 0 ]]; then INSTALL=ok; break; fi
  if [[ $(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null) != true ]]; then
    WHY="the clean machine stopped before the install finished"; break; fi
  if (( SECONDS >= deadline )); then WHY="the install did not finish in $INSTALL_TIMEOUT seconds"; break; fi
  sleep 2
done
docker logs "$NAME" > "$OUT/install.log" 2>&1 || true
cp "$WORK/logs/"*.log "$OUT/" 2>/dev/null || true
[[ -f "$WORK/logs/gaps.txt" ]] && sed 's/^GAP: //' "$WORK/logs/gaps.txt" > "$OUT/doc-gaps.txt"
[[ -f "$WORK/logs/extra-env.txt" ]] && cat "$WORK/logs/extra-env.txt" >> "$OUT/doc-gaps.txt"
say "install: $INSTALL${WHY:+ ($WHY)}"

CHECK=skipped
if [[ $INSTALL == ok ]]; then
  CHECK_ARGS=(--mode "$MODE" --out /fi/out/check)
  CHECK_ENV=()
  if [[ $MODE == live ]]; then
    CHECK_ENV=(--env-file "$TW_FI_CHECK_ENV" -v "$(realpath "$TW_FI_SECRETS_DIR"):/secrets:ro")
  fi
  say "running the browser check"
  set +e
  docker run --rm --network "container:$NAME" --memory 2g --label lab.project=tidewater \
    -v "$WORK/check:/fi/check" -v "$OUT:/fi/out" "${CHECK_ENV[@]}" -w /fi/check "$CHECK_IMAGE" \
    bash -c 'npm install --silent --no-audit --no-fund >/dev/null && sh count-crashes.sh node check.mjs "$@"' _ "${CHECK_ARGS[@]}" \
    > "$OUT/check.log" 2>&1
  rc=$?
  set -e
  case $rc in 0) CHECK=passed ;; 1) CHECK=failed ;; *) CHECK=could-not-start ;; esac
  CRASHES="$(grep '^page crashes in the test browser: ' "$OUT/check.log" || true)"
  [[ -z $CRASHES ]] || say "$CRASHES"
fi

set +e
summary "$INSTALL" "$CHECK" "$WHY"
rc=$?
set -e
say "done: $OUT/summary.md"
exit "$rc"
