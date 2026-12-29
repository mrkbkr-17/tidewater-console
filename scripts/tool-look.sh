#!/usr/bin/env bash
# One real tool in a throwaway sample console, in a real browser, offline:
# plugs the tool at the given address in (a registration file in a temporary folder), opens Home, every tab it lists,
# its settings page and its request forms in light, dark and on a phone (light and dark), fails on technical words,
# pages that could not draw and browser errors, and keeps a screenshot of every page. Start the tool's own offline
# sample first (for example tw-redshift serve --sample --open --port 21150). Nothing reaches a cloud account.
#   scripts/tool-look.sh http://127.0.0.1:21150 redshift [shots-folder] [spec]
# TOOL_TOKEN_FILE=FILE: the secret the tool was started with (--token-file), so it knows who presses; without it the tool must be open.
# Specs: tool-look (the pages and their pictures), whole-words (no word or number broken in the middle, four widths) and one of a
# tool's own (catalog); with none named, all that fit the tool run.
# Screenshots go to the shots folder (default web/e2e/tool-shots, not saved to Git).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE="${1:?give the tool address, like http://127.0.0.1:21150}"
TOOL="${2:?give the tool id, like redshift}"
SHOTS="$(mkdir -p "${3:-$ROOT/web/e2e/tool-shots}" && cd "${3:-$ROOT/web/e2e/tool-shots}" && pwd)"
IMAGE="$(grep -o 'mcr.microsoft.com/playwright[^}"]*' "$ROOT/scripts/web-e2e.sh" | head -1)"

cd "$ROOT"
. scripts/beside.sh
if [ ! -f web/dist/index.html ]; then echo "build the pages first: cd web && npm run build"; exit 2; fi
# shellcheck source=scripts/sample-console.sh
source scripts/sample-console.sh   # free_port, sample_console
WORK="$(mktemp -d "${TMPDIR:-/tmp}/tidewater-console-look.XXXXXX")"
PORT="$(free_port)"
SPEC="${4:-}"
OUT="$WORK/results"
mkdir -p "$WORK/plugins" "$OUT"
if [ -n "${TOOL_TOKEN_FILE:-}" ]; then
  printf '{"id": "%s", "base_url": "%s", "token_file": "%s"}\n' "$TOOL" "$BASE" "$(realpath "$TOOL_TOKEN_FILE")" >"$WORK/plugins/$TOOL.json"
else
  printf '{"id": "%s", "base_url": "%s"}\n' "$TOOL" "$BASE" >"$WORK/plugins/$TOOL.json"
fi

sample_console "$WORK" "$PORT" "$WORK/console.log"
SERVER=$!
stop() {
  kill "$SERVER" 2>/dev/null || true
  wait "$SERVER" 2>/dev/null || true
  rm -rf "$WORK"
}
trap stop EXIT
for _ in $(seq 1 120); do
  if curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$SERVER" 2>/dev/null; then echo "the console did not start:"; cat "$WORK/console.log"; exit 2; fi
  sleep 0.5
done

set +e
docker run --rm --network host --memory 2g -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e E2E_BASE="http://127.0.0.1:$PORT" -e TOOL_ID="$TOOL" -e TOOL_SHOTS="$SHOTS" -e E2E_OUT="$OUT" -e SPEC="$SPEC" \
  -v "$ROOT:$ROOT" -v "$WORK:$WORK" -v "$SHOTS:$SHOTS" \
  -v "$ROOT/scripts/count-crashes.sh:/count-crashes.sh:ro" -w "$ROOT/web/e2e" "$IMAGE" \
  sh -c 'npm ci --silent --no-audit --no-fund && sh /count-crashes.sh npx playwright test -c playwright.tool.config.ts $SPEC'
CODE=$?
set -e
if [ "$CODE" != 0 ]; then
  echo "failed; the console's log:"; tail -40 "$WORK/console.log"
  cp -r "$OUT" "$SHOTS/failures" 2>/dev/null || true
fi
echo "screenshots: $SHOTS"
exit "$CODE"
