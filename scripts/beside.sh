#!/usr/bin/env bash
# Read by the scripts here that start Python (". scripts/beside.sh"), not run by itself.
# The console uses the toolkit, and pyproject.toml names it by its https address. While that repository is private, a computer that
# signs in to GitHub with a key has no sign-in for https. So git takes the toolkit from beside this repository, the way this copy
# reaches its own; or from TIDEWATER_TOOLKIT, a git copy that has the commit. For this script's own programs only: no settings change.
_kit=""
_at="$(sed -n 's/^tidewater-toolkit = { git = "\([^"]*\)".*/\1/p' "$(dirname "${BASH_SOURCE[0]}")/../pyproject.toml")"
if [ -n "${TIDEWATER_TOOLKIT:-}" ]; then
  _kit="$(cd "$TIDEWATER_TOOLKIT" && pwd)"
else
  _origin="$(git -C "$(dirname "${BASH_SOURCE[0]}")" remote get-url origin 2>/dev/null || true)"
  case "$_origin" in *@*:*/tidewater-console|*@*:*/tidewater-console.git) _kit="${_origin%tidewater-console*}tidewater-toolkit.git" ;; esac
fi
if [ -n "$_kit" ]; then
  _n="${GIT_CONFIG_COUNT:-0}"
  export "GIT_CONFIG_KEY_$_n=url.$_kit.insteadOf" "GIT_CONFIG_VALUE_$_n=$_at" GIT_CONFIG_COUNT="$((_n + 1))"
fi
unset _kit _at _origin _n
