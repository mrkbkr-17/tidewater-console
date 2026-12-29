#!/usr/bin/env bash
# The checks (CLAUDE.md). Run from anywhere.
#   scripts/check.sh --quick   before each save: it builds (every server module loads, the web app's types and build, the browser tests' types), then
#                              names that must not ship, private details and secrets. No tests; seconds.
#   scripts/check.sh           before a release and on a release line: everything. Server tests, the web app's licences, tests
#                              and build, the pages in a browser (scripts/web-e2e.sh), then private details and secrets.
# The web app is built in the pinned Node image when npm is not installed.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_IMAGE="node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a"

QUICK=0
case "${1:-}" in
  "") ;;
  --quick) QUICK=1 ;;
  *) echo "check.sh: unknown option $1 (only --quick)" >&2; exit 2 ;;
esac

in_web() {  # one shell line, in web/
  if command -v npm >/dev/null 2>&1; then
    (cd web && sh -c "$1")
  else
    docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$ROOT:/repo" -w /repo/web "$NODE_IMAGE" sh -c "$1"
  fi
}

# The browser tests are only read here, for mistakes in their types; running them is scripts/web-e2e.sh.
E2E_TYPES='{ [ e2e/node_modules/.package-lock.json -nt e2e/package-lock.json ] || npm ci --silent --prefix e2e; } && node_modules/.bin/tsc -p e2e/tsconfig.json'

cd "$ROOT"
. scripts/beside.sh
if [ "$QUICK" = 1 ]; then
  # These three only read, so they go beside the build; what each says comes after it, and any that fails fails the check.
  SAID="$(mktemp -d)"
  trap 'rm -rf "$SAID"' EXIT
  uv run --no-project --with-requirements requirements-dev.txt python -c '
import importlib, pkgutil, tidewater_console as t
for m in pkgutil.walk_packages(t.__path__, t.__name__ + ".", onerror=lambda name: None):
    importlib.import_module(m.name)' >"$SAID/modules" 2>&1 & MODULES=$!
  python3 scripts/private_names.py >"$SAID/names" 2>&1 & NAMES=$!
  python3 scripts/precheck.py "$ROOT" >"$SAID/private" 2>&1 & PRIVATE=$!
  # The packages are installed again only when the lock file is newer than what is there.
  in_web '{ [ node_modules/.package-lock.json -nt package-lock.json ] || npm ci --silent; } && npm run build'
  in_web "$E2E_TYPES"
  python3 scripts/shipped_names.py
  FAILED=0
  wait "$MODULES" || FAILED=1
  wait "$NAMES" || FAILED=1
  wait "$PRIVATE" || FAILED=1
  cat "$SAID/modules" "$SAID/names" "$SAID/private"
  [ "$FAILED" = 0 ] || exit 1
  exit 0
fi

# The long memory check (tests/test_long_run.py) runs here only: minutes, so never in a quick or a single test run.
TIDEWATER_CONSOLE_LONG_RUN=1 uv run --no-project --with-requirements requirements-dev.txt pytest -q --cov=tidewater_console --cov-report=term:skip-covered \
  --cov-fail-under=95
in_web 'npm ci --silent && node scripts/licences.mjs && npm run test:cov && npm run build'
in_web "$E2E_TYPES"
python3 scripts/shipped_names.py
python3 scripts/private_names.py
# The pages in a real browser, sample mode, offline (Playwright image; TIDEWATER_CHECK_E2E=off skips it,
# TIDEWATER_CHECK_SPEED=off only the speed tests in it).
if [ "${TIDEWATER_CHECK_E2E:-on}" != "off" ]; then
  scripts/web-e2e.sh --no-build
fi
python3 scripts/precheck.py "$ROOT"
