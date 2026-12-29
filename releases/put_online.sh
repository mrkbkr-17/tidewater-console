#!/usr/bin/env bash
# Puts the finished, signed apt repository (releases/apt_repo.py build) online, in its Cloudflare R2 bucket (docs/apt-repository.md).
#
#   releases/put_online.sh FOLDER [KEY_FILE]
#
# Run by the owner, in a terminal of their own. It needs the Cloudflare account ID and an R2 token that may only write to that bucket.
# KEY_FILE, best on a USB stick, holds them on three lines: account ID, Access Key ID, Secret Access Key. Without it the script asks, and
# the secret isn't shown while it is typed. It writes them to no file, no argument and no log, and no message shows them.
#
# It looks at the folder first (releases/no_test_parts.py) and stops on any find. The packages go up first and the signed lists last, so
# somebody who installs in between gets the old lists or the new ones, never a list of files that aren't there yet. It deletes nothing
# online. It can be run again after an error: what is there already stays or is replaced by the same file. Needs aws (the AWS CLI).
set -euo pipefail
export LC_ALL=C   # sort and comm must agree on the order
BUCKET=tidewater-apt
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FOLDER="${1:-}"
KEY_FILE="${2:-}"
[[ $# = [12] && -f $FOLDER/dists/stable/InRelease && -f $FOLDER/dists/edge/InRelease && -d $FOLDER/pool ]] || { sed -n '2,5p' "$0" >&2; exit 2; }

python3 "$HERE/no_test_parts.py" "$FOLDER"

# Nothing of this computer's own AWS sign-in may take part, or be sent to Cloudflare.
unset "${!AWS_@}"
export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null AWS_EC2_METADATA_DISABLED=true AWS_DEFAULT_REGION=auto
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

if [ -n "$KEY_FILE" ]; then
  [ -r "$KEY_FILE" ] || { echo "Stopped: can't read the key file $KEY_FILE. Is the stick open?" >&2; exit 1; }
  # Typed by hand, so empty lines, a name before a colon, spaces and Windows line ends don't matter: only letters and digits count.
  mapfile -t typed < <(sed 's/.*://' "$KEY_FILE" | tr -cd '0-9A-Za-z\n' | sed '/^$/d')
  [ ${#typed[@]} = 3 ] || { echo "Stopped: the key file has ${#typed[@]} filled lines, not 3: account ID, Access Key ID, Secret Access Key." >&2; exit 1; }
  account="${typed[0],,}" AWS_ACCESS_KEY_ID="${typed[1]}" AWS_SECRET_ACCESS_KEY="${typed[2]}"
else
  read -rp "Cloudflare account ID: " account
  read -rp "Access Key ID: " AWS_ACCESS_KEY_ID
  read -rsp "Secret Access Key (not shown): " AWS_SECRET_ACCESS_KEY; echo
fi
[[ $account =~ ^[0-9a-f]{32}$ ]] || { echo "Stopped: an account ID is 32 characters, 0-9 and a-f; this one has ${#account}." >&2; exit 1; }
[[ -n $AWS_ACCESS_KEY_ID && -n $AWS_SECRET_ACCESS_KEY ]] || { echo "Stopped: the key is missing." >&2; exit 1; }
# A slip in copying shows here, before Cloudflare says only "access denied". Not a stop: Cloudflare may change the lengths.
[ ${#AWS_ACCESS_KEY_ID} = 32 ] || echo "Note: an Access Key ID has 32 characters, this one ${#AWS_ACCESS_KEY_ID}."
[ ${#AWS_SECRET_ACCESS_KEY} = 64 ] || echo "Note: a Secret Access Key has 64 characters, this one ${#AWS_SECRET_ACCESS_KEY}."
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
URL="https://$account.r2.cloudflarestorage.com"
# Only for the test of this script: a stand-in on this computer itself.
[[ ${TIDEWATER_TEST_BUCKET_AT:-} =~ ^http://127\.0\.0\.1:[0-9]+$ ]] && URL="$TIDEWATER_TEST_BUCKET_AT"

# aws names the address in some errors, and the account ID is part of it.
hide() { local line; while IFS= read -r line; do line="${line//$account/ACCOUNT}"; echo "${line//$AWS_ACCESS_KEY_ID/KEY-ID}" >&2; done; }
s3() { { aws --endpoint-url "$URL" s3 "$@" 2>&1 >&3 | hide; } 3>&1; }
put() { s3 cp --recursive --only-show-errors "$@"; }
# A package or picture never changes under its name. Everything else is asked for again each time, so an update shows at once.
echo "1 of 3: packages and pictures"
for part in pool pages; do
  [ ! -d "$FOLDER/$part" ] || put "$FOLDER/$part" "s3://$BUCKET/$part" --cache-control "public, max-age=86400"
done
echo "2 of 3: the public key, the sources files and the package lists"
put "$FOLDER" "s3://$BUCKET" --exclude '*' --include '*.gpg' --include '*.sources' --exclude 'dists/*' --cache-control no-cache
put "$FOLDER/dists" "s3://$BUCKET/dists" --exclude '*/InRelease' --exclude '*/Release' --exclude '*/Release.gpg' --include '*/binary-*/Release' --cache-control no-cache
echo "3 of 3: the signed lists"
for suite in edge stable; do
  for name in Release.gpg Release InRelease; do
    s3 cp --only-show-errors "$FOLDER/dists/$suite/$name" "s3://$BUCKET/dists/$suite/$name" --cache-control no-cache
  done
done

local_files="$(cd "$FOLDER" && find . -type f -printf '%P %s\n' | sort)"
online="$(s3 ls --recursive "s3://$BUCKET" | awk '{print $4, $3}' | sort)"
if missing="$(comm -23 <(echo "$local_files") <(echo "$online"))" && [ -n "$missing" ]; then
  echo "NOT complete. Run it again. Missing or of another size:" >&2; echo "$missing" >&2; exit 1
fi
echo "Online: $(wc -l <<<"$local_files") files. Take the key file's stick out now, or delete the token at Cloudflare if you typed it."
