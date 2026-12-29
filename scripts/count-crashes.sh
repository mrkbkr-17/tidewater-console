#!/bin/sh
# Runs a browser test inside the Playwright container: no crash files, but the page crashes are counted and said.
# A crashed page left a file of about 15 MB in the working folder each time, gigabytes in half an hour.
#   sh count-crashes.sh npx playwright test ...
# The test browser prints "Received signal" once for each crash; Playwright's own log of the browser goes through a pipe and only
# the count is kept. A page the system kills for want of memory prints nothing and is not counted. The exit code is the test's own.
ulimit -c 0
dir="$(mktemp -d)"
mkfifo "$dir/log"
grep -o 'err\] Received signal [0-9]*' <"$dir/log" >"$dir/crashes" &
reader=$!
exec 3>"$dir/log"   # held open, so the count ends only when the test has ended, however many programs wrote to it
DEBUG=pw:browser DEBUG_FILE="$dir/log" "$@" 3>&-
code=$?
exec 3>&-
wait "$reader"
echo "page crashes in the test browser: $(wc -l <"$dir/crashes" | tr -d ' ')"
rm -rf "$dir"
exit "$code"
