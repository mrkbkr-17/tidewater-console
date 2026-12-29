# The install helper

The console installs Tidewater's tools itself, through a small helper with admin rights. It is part of the console's Debian
package (`packaging/installer/`; `scripts/deb.sh` puts it in with `into_deb.py`). Without systemd or apt there is no helper.

## Switch it off for good

    sudo systemctl disable --now tidewater-installer.socket

It stays off over updates and restarts. On again: the same with `enable`. `mask --now` works too, but then the state file goes
on saying `"on": true`: a reader must also take a socket that does not answer as off.

## The path of a request

1. The console connects to `/run/tidewater-installer/helper.sock` and sends one line, at most 400 bytes:
   `{"v":1,"action":"install"|"remove"|"check","tools":["s3"]}`.
2. systemd starts `tidewater-installer@.service` as root for this one connection. It is a unit of its own, so it lives on when
   the console restarts.
3. The helper asks the kernel who connected. It must be the user `tidewater` **and** a process of `tidewater-console.service`.
4. It reads the line: exactly the three fields, names from its own list (`s3`, `ec2`, `redshift`, `ledger`), none twice.
5. It answers at once: `{"v":1,"ok":true}`, or `"ok":false` with `busy`, `off`, `refused`, `too_often` or `bad_request`. One run at a
   time; 10 installs or removals in 10 minutes and 40 in a day; 600 looks (`check`) in 10 minutes.
6. Tool by tool: check that apt's settings, the sources file and the key are root's alone; refresh the list; work out what apt
   would do; refuse or go on; download into its own empty folder; compare each file with the signed list's SHA256; work it out
   again; install exactly that version from that folder, with no download and no removal.
7. It writes the state file after each step. A request and its end are in the log: `journalctl -t tidewater-installer`.

`check` looks at what is installed and changes no package. During a run it answers yes and leaves the state to the run.

## What it refuses

Another source than Tidewater's repository for a Tidewater package; an older version than the installed one; any removal beside
the named tool and the whole set's own package (below); any change to an installed package that is not Tidewater's; a new package from anywhere but Debian's or Ubuntu's
own repositories; more than 40 new packages; a line of apt's it can't read; a sources file that is not exactly as the install
guide writes it.

## Files

| Path | Owner, mode | What |
|---|---|---|
| `/opt/tidewater/console/installer/helper.py` | root:root 0644 | The helper |
| `/usr/lib/systemd/system/tidewater-installer.socket`, `tidewater-installer@.service` | root:root 0644 | Its units |
| `/run/tidewater-installer/helper.sock` | root:tidewater 0660, in root's folder 0755 | The socket |
| `/var/lib/tidewater-installer/state.json` | root:tidewater 0640, in root's folder 0755 | The state the console reads |
| `starts.json`, `checks.json`, `run.lock`, `state.lock` beside it | root:root 0600 | Limits and locks |
| `/var/cache/tidewater-installer/archives/` | root:root 0755 | The packages of one run; deleted at its end |

Read, never written: `/etc/apt`, `/etc/dpkg`, the keyring in `/usr/share/keyrings`. Purging the console deletes the state and the cache.

## After something went wrong

- **Half installed:** dpkg finishes the package. If it can't, the tool is taken off again. What is left is said in dpkg's words.
- **Another program holds apt:** it waits two minutes, then `busy`.
- **The computer stopped in the middle:** at the next start the tool says `failed`, `stopped`; the next install tidies first.
- **Asked to end:** dpkg finishes the package it is at, and nothing new begins.
- **Removing** keeps the settings and data, as `apt remove` does.
- **Removing a tool that came with the whole set** (`apt install tidewater`): the package `tidewater` needs every tool, so it goes
  too. It holds no program, only the set's file. First the console and the other tools are marked as wanted (`apt-mark manual`),
  or the next `apt autoremove` would take them. If apt's plan names anything else, nothing is changed. Nobody can ask for
  `tidewater` itself.

## What could not be locked down

Installing packages means writing anywhere on the system and running the packages' own scripts as root. So the service runs as root,
`ProtectSystem` and `RestrictSUIDSGID` are not set, and it keeps the network and the permissions to change owners, modes and
users. Locked: no new permissions, no home folders, no devices, no kernel settings, modules or clock, no mounts, no other
kinds of network, `/boot` read-only. `systemd-analyze security` says 3.3, "OK".
