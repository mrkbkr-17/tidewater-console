#!/usr/bin/env bash
# Settings, AWS connection, on an INSTALLED package: builds the console's .deb from the last
# commit, installs it with dpkg in a throwaway container that has no network, starts it as its service does, puts a stand-in
# tool behind it (web/e2e/installed/tool.py) and lets a real browser connect, open Settings, press Disconnect and look again.
#   scripts/installed-disconnect.sh                 build and test
#   scripts/installed-disconnect.sh --deb FILE      test a package that is already built
#   scripts/installed-disconnect.sh --out DIR       keep the pictures and the console's log there
# Nothing on this machine is installed or touched, and nothing reaches AWS: neither container has a network. Building
# needs what scripts/deb.sh needs. Exit 0 = passed, 1 = the browser test failed, 2 = it could not be set up.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE="${TW_INSTALLED_BASE:-python:3.13-slim}"   # Debian 13 with what the package depends on; its Python is not used
IMAGE="${TW_E2E_IMAGE:-mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27}"
DEB=""; OUT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --deb) DEB="$(realpath "$2")"; shift 2 ;;
    --out) mkdir -p "$2"; OUT="$(realpath "$2")"; shift 2 ;;
    *) echo "installed-disconnect.sh: unknown option $1" >&2; exit 2 ;;
  esac
done
WORK="$(mktemp -d "${TMPDIR:-/tmp}/tidewater-installed.XXXXXX")"
NAME="tw-installed-$(basename "$WORK" | tr -cd 'A-Za-z0-9')"
finish() { docker rm -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap finish EXIT
[ -n "$OUT" ] || { OUT="$WORK/out"; mkdir "$OUT"; }

if [ -z "$DEB" ]; then
  "$ROOT/scripts/deb.sh" --arch "$(dpkg --print-architecture)" --out "$WORK/deb" >"$OUT/build.log" 2>&1 \
    || { tail -20 "$OUT/build.log" >&2; exit 2; }
  DEB="$(ls "$WORK"/deb/tidewater-console_*.deb)"
fi
echo "package: $(basename "$DEB")"
[ -d "$ROOT/web/e2e/node_modules/@playwright/test" ] \
  || docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$ROOT/web/e2e:/e2e" -w /e2e "$IMAGE" npm ci --silent --no-audit --no-fund

docker run -d --network none --memory 1g --name "$NAME" -v "$DEB:/deb/console.deb:ro" -v "$ROOT/web/e2e/installed:/stand-in:ro" \
  "$BASE" sleep 1800 >/dev/null
docker exec "$NAME" dpkg -i /deb/console.deb >"$OUT/install.log" 2>&1 || { cat "$OUT/install.log" >&2; exit 2; }
# As the package's service starts it: its user, its environment file (runuser would change HOME), its folder, its umask. No
# systemd in the container.
docker exec -d "$NAME" sh -c 'cd /var/lib/tidewater/console && umask 0077 && set -a && . /opt/tidewater/console/service.env && set +a \
  && exec setpriv --reuid=tidewater --regid=tidewater --init-groups --no-new-privs /opt/tidewater/console/bin/tidewater-console >/var/log/console.log 2>&1'
docker exec -d "$NAME" sh -c 'exec setpriv --reuid=tidewater --regid=tidewater --init-groups --no-new-privs /opt/tidewater/console/python/bin/python3 -I /stand-in/tool.py \
  /etc/tidewater/console/plugins.d /var/lib/tidewater/console >/var/log/tool.log 2>&1'
logs() { docker exec "$NAME" sh -c 'cat /var/log/console.log /var/log/tool.log' >"$OUT/services.log" 2>&1 || true; }
up() {
  docker exec "$NAME" python3 -c '
import ssl, sys, time, urllib.request
c = ssl._create_unverified_context()
for _ in range(120):
    try:
        urllib.request.urlopen("https://localhost:21090/healthz", context=c, timeout=2)
        urllib.request.urlopen("http://127.0.0.1:21101/v1/plugin.json", timeout=2)
        sys.exit(0)
    except OSError:
        time.sleep(0.5)
sys.exit(1)'
}
up || { logs; cat "$OUT/services.log" >&2; exit 2; }
CODE="$(docker exec "$NAME" tidewater-console setup-code | grep -oE '\b[A-Z0-9]{4}-[A-Z0-9]{4}\b' | head -1)"
[ -n "$CODE" ] || { echo "no setup code was printed" >&2; exit 2; }

set +e
docker run --rm --network "container:$NAME" --memory 2g -u "$(id -u):$(id -g)" -e HOME=/tmp -e SETUP_CODE="$CODE" \
  -v "$ROOT/web/e2e:/e2e:ro" -v "$OUT:/out" \
  -v "$ROOT/scripts/count-crashes.sh:/count-crashes.sh:ro" -w /e2e "$IMAGE" \
  sh /count-crashes.sh npx playwright test -c playwright.installed.config.ts
RC=$?
set -e
logs
if [ "$RC" != 0 ]; then tail -30 "$OUT/services.log" >&2; exit 1; fi
# Nothing of the stack is kept once the person said it is deleted, and the log never named the account.
if docker exec "$NAME" test -e /var/lib/tidewater/console/aws-left.json; then echo "aws-left.json is still there" >&2; exit 1; fi
if grep -q 444455556666 "$OUT/services.log"; then echo "the log names the account" >&2; exit 1; fi
echo "passed on the installed package"
