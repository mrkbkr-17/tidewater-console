# The apt repository

How the Debian packages ([apt.md](apt.md)) reach people through apt (plan: the toolkit's releases plan, 2.9).
They stand at https://apt.tidewater.tools. The tools below only make a folder; the owner signs it and puts it online himself.

## What is in it

| Suite | Holds |
|---|---|
| `stable` | Every stable release set |
| `edge` | Every set, stable and edge, so Edge is never behind Stable |

- A set is the small package `tidewater`, with the set's name as its version (`2026.12.2`). It depends on the exact package
  of every part, so apt installs and upgrades the tested set together. It carries the set file the console's About and
  Settings → Updates read, and restarts a running console when the set changes.
- Some packages go with a set and are no part of it: `beside` in `releases/parts.json` names them. The set suggests the exact version of each
  one marked `released` (none now), so it is there to install and nothing installs it by itself. Its packages must
  be in the folder below, for every architecture of the release: nothing fetches them.
- One marked `later` (now EC2, Redshift, Ledger and Athena) is not out yet: a set neither suggests it nor waits for it, and the console shows
  it without an Install button. To release it, change its word to `released` before the next set is made. Sets made before stay as they are.
- Only packages a set names go in. Every set stays in, so people can go back.
- `releases/architectures.json` names the architectures of a release, and is the only place that does: now `amd64` (Intel and AMD computers)
  alone. Every part has a package for each of them, or the build stops. To add ARM, make that line `["amd64", "arm64"]` before the next set is
  made. Sets made before stay as they are: each says which architectures it was made for.

## Build it

Put every `.deb` with its `.sha256` file in one folder. Then, in this repository's folder:

    uv run --no-project --with-requirements requirements-dev.txt python releases/apt_repo.py set --set releases/sets/2026.12.2.json --debs DIR

This makes the set's package, once, when the set is published. Keep it with the release files.

    uv run --no-project --with-requirements requirements-dev.txt python releases/apt_repo.py build --debs DIR --key KEY_FILE --out NEW_FOLDER

This makes the whole repository again from the release files, signs it, checks the signature and adds the public key and
a sources file per suite. When the key has a passphrase it asks for it, so run it in a terminal.
It needs `dpkg-deb`, `gpg` and `aptly` (`APTLY=<file>` when it is not on the PATH).

It refuses a package, and then the finished folder, that holds anything made for a test computer: a test script, a home address or a
test key. It names the file and the kind. No option switches this off (`releases/no_test_parts.py`).

## Put it online

The owner does it, in his own terminal, with a token for this one bucket that he makes at Cloudflare and keeps on a USB stick, away from this computer:

    releases/put_online.sh NEW_FOLDER KEY_FILE

It looks at the folder once more (`releases/no_test_parts.py`) and stops unless that says "test parts: none". `KEY_FILE`
is a text file on a USB stick with three lines: the Cloudflare account ID, the token's Access Key ID and its Secret Access Key. Without it
the script asks for them. It keeps them nowhere and shows them in no message. The packages go up first and the signed lists last, and it
deletes nothing online. At the end it compares every file's size with the folder's. Change nothing in the folder after the look.

## The signing key

Made on 29 December 2026; its fingerprint is `REAL_KEY` in `releases/no_test_parts.py`, and tests make throwaway keys. It is an Ed25519
key that can only sign, with a passphrase only the owner knows. He types it each time a release is signed. Whoever has the key and the passphrase can give every user a false update, so no
release job, session or script holds either of them. The key says "Tidewater" and no email address, as none is agreed.

Every command below runs on the owner's own computer, in his own terminal, in this repository's folder. Nothing shows while he types a passphrase.

### Make it, once

Think of the passphrase first: six or more random words. Nobody can open the key when it is lost.

    python3 releases/signing_key.py make ~/tidewater-signing-key

It asks for the passphrase twice and prints the fingerprint, 40 characters, which is public. The folder must be new or empty. It then holds:

| File | What it is |
|---|---|
| `tidewater-signing-key.asc` | The secret half, locked with the passphrase |
| `tidewater-signing-key-revocation.txt` | Tells everybody the key is no longer good. It needs no passphrase, so keep it as safe as the key. How to use it stands in it |

The fingerprint goes into `REAL_KEY` in `releases/no_test_parts.py`. Only the key named there can sign for `apt.tidewater.tools`, and only
with a passphrase.

### The offline copy, once

Put in a USB stick and open it in the file manager. This shows where it is, under MOUNTPOINTS:

    lsblk -o NAME,SIZE,LABEL,MOUNTPOINTS

Copy the folder to it. Put the place you just saw where it says STICK, here and below:

    cp -r ~/tidewater-signing-key STICK/

Take the stick out with the file manager's eject button, and put it in again, so the next command reads the stick and not the computer's memory:

    python3 releases/signing_key.py check STICK/tidewater-signing-key/tidewater-signing-key.asc

It asks for the passphrase and must print the same fingerprint. Then compare both files; no output means they are the same:

    diff -r ~/tidewater-signing-key STICK/tidewater-signing-key

Eject the stick and keep it somewhere safe, away from the computer. Keep the passphrase somewhere else, never on the stick.

### Sign a release, each time

    uv run --no-project --with-requirements requirements-dev.txt python releases/apt_repo.py build --debs DIR --key ~/tidewater-signing-key/tidewater-signing-key.asc --out NEW_FOLDER

It checks the packages, then asks for the passphrase once. A wrong one stops it, and nothing is made: run it again. The key is opened
only in a keyring made for this build; that and the passphrase are gone when the build ends, also after an error, Ctrl-C or a closed window.

## For people who install (once it is published)

    sudo curl -fsSLo /usr/share/keyrings/tidewater-archive-keyring.gpg https://apt.tidewater.tools/tidewater-archive-keyring.gpg

The key apt checks the repository with.

    sudo curl -fsSLo /etc/apt/sources.list.d/tidewater.sources https://apt.tidewater.tools/tidewater-stable.sources

Where the packages are, and for which computers. For Edge take `tidewater-edge.sources`, saved under the same name.

    sudo apt update

    sudo apt install tidewater

From then on `sudo apt upgrade` moves the whole set.

### Go back to the set before

    tidewater-console rollback

It changes nothing: it shows the one command to run, which names every part, like
`sudo apt install tidewater=2026.12.1 tidewater-console=0.1.0-1 tidewater-s3=0.7.0-1`. The set's name alone is not
enough: apt refuses to take older parts nobody named. Where the console was installed by itself (`apt install tidewater-console`), there is no
package `tidewater`, and the command names only the parts that are installed.

The next `apt upgrade` would move forward again. To stay on the older set:

    sudo apt-mark hold tidewater

`sudo apt-mark unhold tidewater` ends that.

## Test it

    APTLY=<file> freshinstall/apt-repo.sh

It builds a repository of small stand-in packages with a throwaway key and passphrase, typed in a made terminal.
Then, on Debian 12 and 13 and Ubuntu 24.04 and
26.04 without a network, it installs the set, goes back, holds, upgrades, moves to Edge and purges. It also checks that
apt refuses a changed index, a changed package and another key's signature. It takes seconds once the images are here.

## Right after the first upload

- Take the **"Not online yet"** note out of both READMEs (this console's and Tidewater S3's)
  as soon as the upload works and `apt.tidewater.tools` serves the key and the sources file.

## The pictures of a tool's own page

The tool's build puts them in `pages/<package>/<version>/` beside its package. Keep that folder beside the packages in `--debs`: `build` puts it beside `pool/`, and stops
when a picture is missing or isn't the one the package names. Upload `pages/` with the rest.

## Before it is published

- **File size.** Cloudflare Pages takes files up to 25 MiB. The console's package is 31 MiB (`amd64`; one for
  `arm64` is 27 MiB); `build` names every file over the limit. Packed harder (`xz -9e`, a change in the toolkit's kit) they
  come to 24 and 21 MiB, which fits with little room. The other way is to keep the packages on the GitHub releases and
  redirect to them.
- The fresh-reader test before the release includes "I don't have an AWS account yet" on Connect AWS (and the same section of the S3
  README), up to where a real card would be needed. Reading only: no sign-up.
- The maintainer name and address apt shows are made up (`pyproject.toml`).
- S3 and Redshift have no packages of their own yet, and no set is published.
- The release candidate does not collect packages yet, and `tw-deb` takes only versions like 1.2.3, so a build of every
  commit for Edge needs a version form first.
