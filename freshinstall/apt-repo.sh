#!/usr/bin/env bash
# The apt repository, for real (releases/apt_repo.py, docs/apt-repository.md): makes small stand-in packages, three
# sets and a throwaway key with a passphrase, builds and signs the repository, then on each system lets apt install the whole set, go
# back, stay back, upgrade, move to Edge and remove it, and checks that a changed or wrongly signed repository is refused.
#
#   APTLY=<file> freshinstall/apt-repo.sh            # Debian 12 and 13, Ubuntu 24.04 and 26.04
#   freshinstall/apt-repo.sh debian:13-slim          # only these images
#
# The containers have no network. Nothing is published and the key is deleted. Needs Docker, gpg, dpkg-deb and aptly.
# The stand-ins hold no service: the real packages with systemd come from scripts/deb.sh. Exit 0 = passed everywhere.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
[[ $# -gt 0 ]] || set -- debian:bookworm-slim debian:13-slim ubuntu:24.04 ubuntu:26.04
WORK="$(mktemp -d)"
mkdir -m 700 "$WORK/gpg2"
finish() {
  GNUPGHOME="$WORK/gpg2" gpgconf --kill gpg-agent || true
  rm -rf "$WORK"
}
trap finish EXIT
mkdir "$WORK/debs"

read -ra ARCHES < <(python3 -c 'import json, sys; print(*json.load(open(sys.argv[1])))' "$ROOT/releases/architectures.json")

part() {  # NAME VERSION: every architecture of a release, each with its .sha256
  local arch root="$WORK/root"
  for arch in "${ARCHES[@]}"; do
    mkdir -p "$root/DEBIAN" "$root/usr/share/$1"
    echo "$2" >"$root/usr/share/$1/version"
    printf 'Package: %s\nVersion: %s\nArchitecture: %s\nMaintainer: Example <packages@example.com>\nDescription: stand-in\n' \
      "$1" "$2" "$arch" >"$root/DEBIAN/control"
    dpkg-deb --root-owner-group --build "$root" "$WORK/debs/$1_$2_$arch.deb" >/dev/null
    rm -rf "$root"
    (cd "$WORK/debs" && sha256sum "$1_$2_$arch.deb" >"$1_$2_$arch.deb.sha256")
  done
}
release() {  # SET CHANNEL CONSOLE S3
  python3 - "$@" >"$WORK/$1.json" <<'EOF'
import json, sys
name, channel, console, s3 = sys.argv[1:]
parts = {"tidewater-console": console, "tidewater-toolkit": "0.6.1", "tidewater-s3": s3}
print(json.dumps({"set": name, "channel": channel, "contract": "v1", "min_upgrade_from": None, "parts": parts,
                  "requires": {"tidewater-console": {"contracts": ["v1"]},
                               "tidewater-s3": {"contract": "v1", "toolkit": ">=0.6,<0.7"}},
                  "sha256": dict.fromkeys(parts, "a" * 64)}))
EOF
  python3 "$ROOT/releases/apt_repo.py" set --set "$WORK/$1.json" --debs "$WORK/debs" >/dev/null
}
typed() {  # TIMES COMMAND...: runs it in a made terminal and types the throwaway passphrase each time it asks
  python3 "$ROOT/tests/made_terminal.py" "$1" 'throwaway kite words' "${@:2}"
}

part tidewater-console 0.1.0-1; part tidewater-console 0.2.0-1; part tidewater-s3 0.7.0-1; part tidewater-s3 0.8.0-1
# What a set only suggests must be there too, or no set is made.
for name in $(python3 -c 'import json, sys; print(*(name for name, word in json.load(open(sys.argv[1]))["tidewater-console"]["beside"].items() if word == "released"))' "$ROOT/releases/parts.json"); do
  part "$name" 0.1.0-1
done
release 2026.12.1 stable 0.1.0 0.7.0
release 2026.12.2 stable 0.2.0 0.7.0
release 2026.12.3 edge 0.2.0 0.8.0
typed 2 python3 "$ROOT/releases/signing_key.py" make "$WORK/key"
GNUPGHOME="$WORK/gpg2" gpg --batch --quiet --passphrase '' --quick-generate-key 'Throwaway <packages@example.com>' ed25519 sign never
(umask 077 && GNUPGHOME="$WORK/gpg2" gpg --batch --export-secret-keys >"$WORK/other")
typed 1 python3 "$ROOT/releases/apt_repo.py" build --debs "$WORK/debs" --key "$WORK/key/tidewater-signing-key.asc" --out "$WORK/repo" --url file:/repo
# Three bad copies: an index changed after signing, a package changed after signing, and another key's signature.
cp -r "$WORK/repo" "$WORK/index"
for f in "$WORK"/index/dists/stable/main/binary-*/Packages*; do [[ $f == *.gz ]] && rm "$f" || echo >>"$f"; done
rm -rf "$WORK"/index/dists/stable/main/binary-*/by-hash
cp -r "$WORK/repo" "$WORK/package"
for f in "$WORK"/package/pool/main/t/tidewater-s3/*_0.7.0-1_*.deb; do printf x | dd of="$f" bs=1 seek=200 conv=notrunc status=none; done
python3 "$ROOT/releases/apt_repo.py" build --debs "$WORK/debs" --key "$WORK/other" --out "$WORK/signer" --url file:/repo >/dev/null
cp "$WORK/repo/tidewater-archive-keyring.gpg" "$WORK/signer/"

cat >"$WORK/check.sh" <<'EOF'
set -eu
export DEBIAN_FRONTEND=noninteractive
rm -rf /etc/apt/sources.list /etc/apt/sources.list.d/*
step() { echo "  $1"; }
fail() { echo "  FAILED: $1"; cat /tmp/log; exit 1; }
use() { cp "/$1/tidewater-archive-keyring.gpg" /usr/share/keyrings/; sed "s,file:/repo,file:/$1," "/$1/tidewater-$2.sources" >/etc/apt/sources.list.d/tidewater.sources; rm -rf /var/lib/apt/lists/*; }
apt_() { apt-get -y "$@" >/tmp/log 2>&1; }
# Only what is installed: dpkg also names a package that another one merely suggests.
here() { dpkg-query -W -f '${db:Status-Status} ${Package}=${Version}\n' 'tidewater*' 2>/dev/null | sed -n 's/^installed //p' | xargs; }
has() { [ "$(here)" = "$1" ] || { dpkg-query -W 'tidewater*' >>/tmp/log; fail "expected $1"; }; }
for bad in index signer; do
  use $bad stable
  ! apt-get -o APT::Update::Error-Mode=any update >/tmp/log 2>&1 || fail "a bad repository ($bad) was read"
done
use package stable; apt_ update || fail update
! apt_ install tidewater || fail "a changed package was installed"
step "refused: a changed index, a changed package, another key"
use repo stable
apt_ -o APT::Update::Error-Mode=any update || fail update
apt_ install tidewater || fail install
has "tidewater=2026.12.2 tidewater-console=0.2.0-1 tidewater-s3=0.7.0-1"
grep -q '"2026.12.2"' /usr/share/tidewater/release-set.json || fail "the set file"
step "installed the newest stable set"
! apt_ --allow-downgrades install tidewater=2026.12.1 || fail "apt now goes back by the set's name alone: docs/apt-repository.md can say so"
apt_ --allow-downgrades install tidewater=2026.12.1 tidewater-console=0.1.0-1 tidewater-s3=0.7.0-1 || fail "going back"
has "tidewater=2026.12.1 tidewater-console=0.1.0-1 tidewater-s3=0.7.0-1"
grep -q '"2026.12.1"' /usr/share/tidewater/release-set.json || fail "the set file"
apt-mark hold tidewater >/dev/null; apt_ upgrade || fail "upgrade while held"
has "tidewater=2026.12.1 tidewater-console=0.1.0-1 tidewater-s3=0.7.0-1"
step "went back a set, and a hold kept the whole set there"
apt-mark unhold tidewater >/dev/null; apt_ upgrade || fail upgrade
has "tidewater=2026.12.2 tidewater-console=0.2.0-1 tidewater-s3=0.7.0-1"
step "apt upgrade moved the whole set"
use repo edge; apt_ update && apt_ upgrade || fail edge
has "tidewater=2026.12.3 tidewater-console=0.2.0-1 tidewater-s3=0.8.0-1"
step "Edge gave the edge set"
apt_ purge 'tidewater*' || fail purge
[ -z "$(here)" ] && [ ! -e /usr/share/tidewater ] || fail "something is left"
step "purged"
EOF

code=0
for image in "$@"; do
  echo "$image"
  docker run --rm --network none -v "$WORK/check.sh:/check.sh:ro" -v "$WORK/repo:/repo:ro" -v "$WORK/index:/index:ro" \
    -v "$WORK/package:/package:ro" -v "$WORK/signer:/signer:ro" "$image" sh /check.sh || code=1
done
[[ $code == 0 ]] && echo "passed" || echo "NOT PASSED"
exit "$code"
