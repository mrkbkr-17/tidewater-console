#!/usr/bin/env bash
# Browser tests of the console's pages (web/e2e, Playwright) in sample mode, offline: builds the pages, starts a
# console in sample mode for each worker, on a free port with its own folders, runs the tests in the pinned Playwright image (with
# the made-up failing tool, web/e2e/stub-tool.mjs), stops the consoles. Run from anywhere.
#   scripts/web-e2e.sh                     every test
#   scripts/web-e2e.sh --no-build          use the web/dist already built
#   scripts/web-e2e.sh tests/menu.spec.ts  any other words go to "playwright test"
#   scripts/web-e2e.sh tests/menu.spec.ts --trace on   also writes down each step, to look at one that fails (a trace)
# TIDEWATER_E2E_WORKERS: how many run side by side (one for every two processors; never more than 6).
# The speed tests (tests/speed.spec.ts, each step with a budget) run too, in a run of everything after all others and alone, so
# that they measure the console and not the other tests; TIDEWATER_CHECK_SPEED=off leaves them out.
# A test can stop the console for real and start it again (kit.ts, stopConsole and startConsole): it writes the word in a file
# that this script looks at while the tests run.
# A run ends by saying how many pages crashed in the test browser; crash files are off (scripts/count-crashes.sh).
# A failed run keeps its screenshots in web/e2e/test-results and the consoles' logs there too.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
IMAGE="${TW_E2E_IMAGE:-mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27}"
NODE_IMAGE="node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a"

BUILD=1
ARGS=()
for a in "$@"; do
  if [ "$a" = "--no-build" ]; then BUILD=0; else ARGS+=("$a"); fi
done

# Installed again only when the lock file is newer than what is there.
PACKAGES='{ [ node_modules/.package-lock.json -nt package-lock.json ] || npm ci --silent --no-audit --no-fund; }'
WORKERS="${TIDEWATER_E2E_WORKERS:-$(( $(nproc) / 2 ))}"
[ "$WORKERS" -le 6 ] || WORKERS=6
[ "$WORKERS" -ge 1 ] || WORKERS=1

cd "$ROOT"
. scripts/beside.sh
if [ "$BUILD" = 1 ]; then
  if command -v npm >/dev/null 2>&1; then
    (cd web && sh -c "$PACKAGES && npm run build >/dev/null")
  else
    docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$ROOT:/repo" -w /repo/web "$NODE_IMAGE" \
      sh -c "$PACKAGES && npm run build >/dev/null"
  fi
fi

# shellcheck source=scripts/sample-console.sh
source scripts/sample-console.sh   # free_port, sample_console
WORK="$(mktemp -d "${TMPDIR:-/tmp}/tidewater-console-e2e.XXXXXX")"
OUT="$ROOT/web/e2e/test-results"
rm -rf "$OUT"
mkdir -p "$OUT"
# One of each for every worker, in the order of the workers.
PORTS=() STUB_PORTS=() SIGNIN_PORTS=() SERVERS=() SIGNINS=()
for ((i = 0; i < WORKERS; i++)); do
  PORTS+=("$(free_port)") STUB_PORTS+=("$(free_port)") SIGNIN_PORTS+=("$(free_port)")
  mkdir -p "$WORK/$i/signin"
done
each() {  # the list playwright.config.ts deals out: each "a/%/b" is a/0/b,a/1/b,...
  local all="" i
  for ((i = 0; i < WORKERS; i++)); do all+=",${1//%/$i}"; done
  echo "${all:1}"
}
of() { local IFS=,; echo "$*"; }

# A tool that never answers is given up on after 8 seconds, not 30, so the tests
# of a stopped tool stay short (the page calls it slow after 5).
start_console() {  # of worker $1
  sample_console "$WORK/$1" "${PORTS[$1]}" "$OUT/console-$1.log" TIDEWATER_CONSOLE_WORK_TIMEOUT=8 TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE=on
  SERVERS[$1]=$!
}
stop_console() {
  kill "${SERVERS[$1]}" 2>/dev/null || true
  wait "${SERVERS[$1]}" 2>/dev/null || true
}
wait_console() {
  for _ in $(seq 1 300); do
    if curl -fsS "http://127.0.0.1:${PORTS[$1]}/healthz" >/dev/null 2>&1; then return 0; fi
    if ! kill -0 "${SERVERS[$1]}" 2>/dev/null; then echo "the console did not start:"; cat "$OUT/console-$1.log"; return 1; fi
    sleep 0.2
  done
  echo "the console did not answer"; cat "$OUT/console-$1.log"; return 1
}
# Settings > Sign-in needs live consoles and a stand-in for AWS: made on demand, https on 127.0.0.1 only.
start_signin() {
  E2E_SIGNIN_PORT="${SIGNIN_PORTS[$1]}" E2E_SIGNIN_WORK="$WORK/$1/signin" \
    uv run --no-project --with-requirements requirements-dev.txt python web/e2e/signin_consoles.py >"$OUT/signin-$1.log" 2>&1 &
  SIGNINS[$1]=$!
}
wait_signin() {
  for _ in $(seq 1 300); do
    if curl -fsSk "https://127.0.0.1:${SIGNIN_PORTS[$1]}/healthz" >/dev/null 2>&1; then return 0; fi
    if ! kill -0 "${SIGNINS[$1]}" 2>/dev/null; then echo "the sign-in consoles did not start:"; cat "$OUT/signin-$1.log"; return 1; fi
    sleep 0.2
  done
  echo "the sign-in consoles did not answer"; cat "$OUT/signin-$1.log"; return 1
}

TESTS=""
stop() {
  if [ -n "$TESTS" ]; then kill "$TESTS" 2>/dev/null || true; wait "$TESTS" 2>/dev/null || true; fi
  if [ "${#SERVERS[@]}${#SIGNINS[@]}" != 00 ]; then
    kill "${SERVERS[@]}" "${SIGNINS[@]}" 2>/dev/null || true
    wait "${SERVERS[@]}" "${SIGNINS[@]}" 2>/dev/null || true
  fi
  rm -rf "$WORK"
}
trap stop EXIT
for ((i = 0; i < WORKERS; i++)); do start_console "$i"; start_signin "$i"; done
for ((i = 0; i < WORKERS; i++)); do wait_console "$i" && wait_signin "$i" || exit 2; done

# A run of everything leaves the speed tests for the end, alone.
ALONE=""
if [ "${#ARGS[@]}" = 0 ] && [ "${TIDEWATER_CHECK_SPEED:-on}" != off ]; then ALONE=on; fi
RUN='if [ -z "$E2E_ALONE" ]; then exec npx playwright test "$@"; fi
E2E_LATER=speed npx playwright test; pages=$?
E2E_OUT="$E2E_OUT-speed" npx playwright test tests/speed.spec.ts --workers 1; speed=$?
[ "$pages" = 0 ] && exit "$speed"; exit "$pages"'

set +e
docker run --rm --init --network host --memory "$((WORKERS + 1))g" -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e E2E_BASE="$(of "${PORTS[@]/#/http://127.0.0.1:}")" -e E2E_STUB_PORT="$(of "${STUB_PORTS[@]}")" -e E2E_PLUGINS_DIR="$(each "$WORK/%/plugins")" \
  -e E2E_SIGNIN="$(of "${SIGNIN_PORTS[@]/#/https://127.0.0.1:}")" -e E2E_CONSOLE_ASK="$(each "$WORK/%/console-ask")" \
  -e E2E_OLD_BUILD="${E2E_OLD_BUILD:-}" -e E2E_SPEED="${TIDEWATER_CHECK_SPEED:-on}" -e E2E_ALONE="$ALONE" -e E2E_OUT="$OUT/pages" -e E2E_SHOTS="${E2E_SHOTS:-}" \
  -v "$ROOT:$ROOT" -v "$WORK:$WORK" -v "$ROOT/scripts/count-crashes.sh:/count-crashes.sh:ro" -w "$ROOT/web/e2e" "$IMAGE" \
  sh -c "$PACKAGES"' && sh /count-crashes.sh sh -c "$0" sh "$@"' "$RUN" ${ARGS[@]+"${ARGS[@]}"} &
TESTS=$!
while kill -0 "$TESTS" 2>/dev/null; do
  for ((i = 0; i < WORKERS; i++)); do
    [ -f "$WORK/$i/console-ask" ] || continue
    ASK="$(cat "$WORK/$i/console-ask")"
    stop_console "$i"   # also before a start, so there are never two
    if [ "$ASK" = start ]; then start_console "$i"; wait_console "$i"; fi
    rm -f "$WORK/$i/console-ask"   # last: the test goes on once it is gone
  done
  sleep 0.2
done
wait "$TESTS"
CODE=$?
TESTS=""
set -e
if [ "$CODE" = 0 ]; then rm -rf "$OUT"; else echo "failed: screenshots and the consoles' logs in $OUT"; fi
exit "$CODE"
