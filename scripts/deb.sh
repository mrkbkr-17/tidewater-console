#!/usr/bin/env bash
# The Debian package of the console (docs/apt.md), from the last commit, into dist/deb:
#
#   scripts/deb.sh                   amd64 and arm64
#   scripts/deb.sh --arch amd64      one of them; other options go to tw-deb build too (--revision 18)
#
# Needs uv, git, nfpm (NFPM=<file> when it is not on the PATH), npm or Docker for the web app, and the network. It works
# in a clean copy, so nothing unsaved gets into a package. tw-deb, and the part of the toolkit inside the console, come from the
# commit that pyproject.toml names; TIDEWATER_TOOLKIT may name a git copy that has it. Nothing is installed, signed or published.
set -euo pipefail
# The number after the dash in the package's version (0.4.0~try1-1): apt replaces a package only with a higher one. Raise it for each
# package handed over at the same version.
REVISION=1
# The try line's packages: 0.4.0~try1 is higher than every 0.3.0 and lower than the released 0.4.0, which leaves this empty.
TRY=
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_IMAGE="node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a"
KIT_REV="$(sed -n 's/^tidewater-toolkit = { .*rev = "\([0-9a-f]\{40\}\)" }$/\1/p' "$ROOT/pyproject.toml")"
[ -n "$KIT_REV" ] || { echo "deb.sh: pyproject.toml does not name one full toolkit commit" >&2; exit 1; }
KIT="git+$(sed -n 's/^tidewater-toolkit = { git = "\([^"]*\)".*/\1/p' "$ROOT/pyproject.toml")@$KIT_REV"
. "$ROOT/scripts/beside.sh"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir "$work/t"
export TMPDIR="$work/t"   # what npm and the package build leave behind goes with our own folder
git -C "$ROOT" archive --format=tar HEAD | tar -x -C "$work"
SOURCE_DATE_EPOCH="$(git -C "$ROOT" log -1 --format=%ct)"
export SOURCE_DATE_EPOCH
# A try may go without the owner's name in the licence; a real package may not.
if [ -z "$TRY" ]; then python3 "$work/scripts/licence_owner.py" "$work/LICENSE"; fi

build='npm ci --silent && node scripts/licences.mjs && npm run build'
if command -v npm >/dev/null 2>&1; then
  (cd "$work/web" && sh -c "$build")
else
  docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$work:/repo" -w /repo/web "$NODE_IMAGE" sh -c "$build"
fi
mv "$work/web/dist" "$work/tidewater_console/web"
# An apt install asks no address for updates or for the list of tools, so its package carries none.
python3 "$work/scripts/no_address.py" "$work/tidewater_console"
python3 "$work/scripts/shipped_names.py" "$work/tidewater_console" "$work/packaging"
# The package's README has no repository around it, so the pictures from docs/ stay out of it.
python3 "$work/scripts/packaged_readme.py" "$work/README.md"

out="$ROOT/dist/deb"
options=()
while [ $# -gt 0 ]; do
  case "$1" in
    --out) out="$2"; shift 2 ;;
    --out=*) out="${1#--out=}"; shift ;;
    *) options+=("$1"); shift ;;
  esac
done
case " ${options[*]} " in *" --arch"*) ;; *) options=(--arch amd64 --arch arm64 "${options[@]}") ;; esac
case " ${options[*]} " in *" --revision"*) ;; *) options+=(--revision "$REVISION") ;; esac
mkdir -p "$out"
out="$(cd "$out" && pwd)"
cd "$work"
# Python's package build puts a socket below the temp folder, and Linux allows 107 letters for the whole name: a TMPDIR of 76 was
# already too long. This is a short name for the same folder (this script's current folder, as Linux names it). Keep the script in
# "$work" from here on.
if [ -d "/proc/$$/cwd/t" ]; then export TMPDIR="/proc/$$/cwd/t"; fi
# nfpm with one line added to what it is given, what tools can ask of this console (docs/console-plugins.md, section 8b), and the
# version with TRY in it, which tw-deb takes only as 1.2.3.
printf '#!/bin/bash\nTIDEWATER_DEB_TRY=%q exec python3 %q %q "$@"\n' "$TRY" "$work/scripts/nfpm_provides.py" "${NFPM:-nfpm}" >"$work/nfpm-provides"
chmod +x "$work/nfpm-provides"
uvx --quiet --from "$KIT" tw-deb build --nfpm "$work/nfpm-provides" --out "$work/built" "${options[@]}" >/dev/null
python3 "$work/packaging/installer/into_deb.py" "$work"/built/*.deb
# The finished packages, compiled files and details included: one that fails the check never reaches the folder. It looks for our
# addresses and for names that must not ship; the packages' own Python version, as only that one can read their compiled files.
uv run --quiet --no-project --python 3.13 python "$work/scripts/shipped_names.py" "$work"/built/*.deb
for deb in "$work"/built/*.deb; do
  name="$(basename "$deb")"
  if [ -n "$TRY" ]; then name="$(sed -E "s/^([^_]+_[0-9.]+)-/\1~$TRY-/" <<<"$name")"; fi
  mv "$deb" "$out/$name"
  echo "$out/$name"
done
