# The Debian package

`tidewater-console` as a `.deb` for Debian and Ubuntu, `amd64` and `arm64` (plan: the toolkit's
the releases plan, 2.9; how every tool's package is made: the toolkit's `docs/deb-packages.md`).

**To install Tidewater, follow the README of Tidewater for Amazon S3**: it has the apt commands, and its package brings the
console with it. This page says what the package holds and does, and how to build it. The apt repository it goes into:
[apt-repository.md](apt-repository.md).

## Build

You need this only to make a package yourself. On the machine with this repository, in its folder:

    scripts/deb.sh

Each says `Provides: tidewater-console-tools (= <number>)`, for a tool's package to ask for (`docs/console-plugins.md`, section 8b).
It builds both packages from the last commit into `dist/deb`. The number after the dash (0.4.0~try1-1) is `REVISION` in the script, or `--revision`; `~try1` is `TRY`, empty for a release. It needs `uv`, `nfpm` (`NFPM=<file>` when it is not on the
PATH), `npm` or Docker for the pages, and the network. The table it reads is `[tool.tidewater.deb]` in
`pyproject.toml`. Python's packages are the ones in `uv.lock`: after changing a pin, run `uv lock`.
The toolkit's commit is named once, in `pyproject.toml`: the package is built with it, and holds the few parts of it that the console uses (`KIT_PARTS` in
`packaging/installer/into_deb.py`), without AWS's library.

## What is installed

| Where | What |
|---|---|
| `/opt/tidewater/console/` | The console, its pages, its own Python and packages (about 107 MB) |
| `tidewater-console.service` | The service, as the user `tidewater`, with HTTPS on port 21090 of this machine's addresses |
| `tidewater-console-sample.socket`, `.service` | The sample copy: the installed tools with made-up data, `http://<this machine>:21190`. Starts when someone opens it, stops after 15 minutes without use, keeps nothing on disk, cannot reach AWS |
| `/etc/tidewater/console/settings.toml` | Your settings. Never changed by an upgrade |
| `/etc/tidewater/console/plugins.d/` | The tools plugged in |
| `/var/lib/tidewater/console/` | The key that signs sessions, the choices on Settings > Updates, the owner, the setup code (a hash), the certificate |

Remove keeps the last three rows; purge deletes them.

## Set up

- It starts live and asks for its owner: near its end, under "TIDEWATER IS INSTALLED", the install prints a link with the
  setup code inside, the address and the code to type if the link doesn't work, and the certificate's fingerprint ([first-run.md](first-run.md)). On Debian they come last; Ubuntu prints
  about ten lines of its own after them ("Scanning processes..."), so scroll up a little. The code is not kept in the console's own logs, but apt may keep it in its log
  (`/var/log/apt/term.log`, readable by administrators); it stops working at setup or after 60 minutes. An upgrade of a console installed before this keeps its own settings (a sample stays a
  sample until `mode`, `local_signin` and `listen` are set as in the new `packaging/settings.toml`).
- A sample console (`mode = "sample"`) never sees the tools and the shared tag and naming rules of this machine,
  because its sign-in is made up.
- To change anything, edit `settings.toml` (the examples in it are the usual ones) and restart the service. A name is any
  setting in `tidewater_console/settings.py` without `TIDEWATER_CONSOLE_`, in small letters. A wrong name or value
  stops the start, and the journal says which. Sign-in: [sign-in.md](sign-in.md).
- **Memory limit.** So that a console that runs away cannot take the machine down, the service is slowed above 744 MB (`MemoryHigh`) and stopped
  and started again at 768 MB (`MemoryMax`); it normally settles near 110 MB. To set your own, run
  `sudo systemctl edit tidewater-console`, write `[Service]` with your `MemoryHigh=` and `MemoryMax=` lines, then
  `sudo systemctl restart tidewater-console`; an upgrade keeps them. Keep `MemoryHigh` about 24 MB below `MemoryMax`: with the two far
  apart, a console that runs away can freeze for minutes instead of being started again. When the limit stopped it,
  `systemctl status tidewater-console` and the journal say so.
- **The sample copy's memory limit.** The sample copy has its own limit, for its console and all the tools' samples together: slowed above 744 MB, stopped
  at 768 MB. It normally uses about 190 MB with five tools. When the limit stopped it, it starts again when someone opens it, and
  `journalctl -u tidewater-console-sample` says so. To set your own, run `sudo systemctl edit tidewater-console-sample` and write the same lines, about 24 MB
  apart; an upgrade keeps them. Then run `sudo systemctl stop tidewater-console-sample.service`; the next visit starts it with your numbers.
- To add a tool: `sudo apt install tidewater-s3`. It plugs itself in. "How to add" on Home and Services shows the same
  command and the version apt has.
- No label is shown on the pages unless you set one: `environment = "dev"` in `settings.toml`.
- A tool installed another way is plugged in from its own install step. One registered while the console is still a sample does
  not work afterwards; run its install step again.

## Commands

| Command | sudo |
|---|---|
| `sudo tidewater-console address`: where to open the console, and the certificate's fingerprint | Yes |
| `sudo tidewater-console setup-code`: a new setup code, or a recovery code once there is an owner | Yes |
| `sudo tidewater-console certificate --new`: a new certificate | Yes |
| `tidewater-console channel`: says whether this computer gets Stable or Edge versions | No |
| `sudo tidewater-console channel edge` (or `stable`): changes which one (see "Stable or Edge") | Yes |
| `sudo apt update`, `sudo apt install`, `sudo apt upgrade`, `sudo systemctl restart tidewater-console` | Yes |

## Updates

apt is the only thing that changes the console's files, and `tidewater-console rollback` only says
which apt command to run; it names every part of the set before. The console knows by the file
`/opt/tidewater/console/service.env`, which only the package writes.

The update line, kept in one place (`apt.UPDATE` in `tidewater_console/apt.py`), changes only Tidewater's packages:

    sudo apt update && sudo apt install --only-upgrade 'tidewater*'

**The list of tools makes no call to the internet on an apt install either**. The console reads the packaged `catalog.json` and nothing else:
the list's `updates_from` address is not asked, `TIDEWATER_CONSOLE_CATALOG_URL` is not read, and a copy kept in
`~/.cache/tidewater-console/plugins.json` by an earlier version is left unread. A new list comes with a new package.

**The page of a tool that isn't installed comes from the package list** (`tidewater_console/tool_pages.py`): the field `Tidewater-Page` of the tool's package, read with
`apt-cache show`. Its pictures are the one thing the console gets itself: only when somebody opens that page, only from the address in `tidewater.sources`, and only with the checksum
the signed list gives. Both are kept in `tool-pages/` in the state folder.
A tool that isn't out has no package in that list. Its page comes with the console (`tidewater_console/coming_pages/`, made from the tools' own repositories by
`scripts/coming_pages.py`), with "Coming", no Install button, and nothing fetched. Once the list has the tool's package, only the package's page counts.
Home then says once that the tool is ready to add, to the people who may install it (`tidewater_console/tool_install/new_tools.py`). The tools this computer knows already are in `new-tools.json`
in the state folder; all that is ready before the first setup is finished goes in without a line.

**The package holds neither address**. `scripts/deb.sh` empties both, the one of the
list of sets and `updates_from`, in the copy it builds from (`scripts/no_address.py`); empty means that nothing is asked. A console
run from its source keeps them. The build then reads every file of the finished package, compiled ones and details included
(`scripts/shipped_names.py PACKAGE.deb`), and stops before handing it over if one of our GitHub addresses is in it. **It also stops for a name that must not ship**: private names and names of what is not released yet, in every file of Tidewater's own. The list of private
names is kept outside the repository (`~/.config/tidewater/private-names.txt`, or the file `TIDEWATER_PRIVATE_NAMES` names); a machine
without the list can't finish a package.

**Settings > Updates makes no call to the internet on an apt install**. The computer itself gets the list from apt.tidewater.tools. The published list of sets is not
read, there is no daily check, no Check now, and the channel and check choices are neither offered nor saved (their
routes answer 409 in plain words). A sample console (`mode = "sample"`, as a fresh install is until setup) shows made-up
versions there and asks apt nothing. Otherwise the page shows what apt on this computer says:

| Shown | Read from |
|---|---|
| Each installed part (the console, and each installed tool that has a package): installed version | `dpkg-query -W` |
| The newest version offered for each | `apt-cache policy` (the Candidate line) |
| When the computer last refreshed its list | the modified time of `/var/lib/apt/periodic/update-success-stamp`, and nothing else |
| Stable or Edge, and the host Tidewater comes from | `/etc/apt/sources.list.d/tidewater.sources` (`Suites`, `URIs`) |

Both commands are run without a shell, with a 30 second limit, and asked again after ten minutes. A line that does not
read exactly as apt writes it gives "Not known", never a guess. The page says one of: everything is up to date; newer
versions are out (with the line); the list is over 7 days old, or was never refreshed (the newest versions are then
"Not known", and the line looks and updates). Home's Now box has a line when newer versions are out. Nothing is
installed by the console.

The refresh time comes from that one file because every `apt update` that worked moves it (a clean install of build 9
on Ubuntu 26.04). The files under `/var/lib/apt/lists/` are never read as a time: apt sets them to the
server's Last-Modified, which says when the list was published. A computer without Ubuntu's `update-notifier-common`
has no such file; the page then says the time is not known and shows the line that looks and updates. The sources file
is the six lines the install guide writes (`Types`, `URIs`, `Suites`, `Components`, `Architectures`, `Signed-By`).

## Stable or Edge

One choice per computer. It is the word after `Suites:` in `/etc/apt/sources.list.d/tidewater.sources`.
Settings > Updates shows which one the computer follows and, when the other tile is picked, the line that switches.
**The page switches nothing**: it makes no call and saves nothing; the person runs the line.

    sudo tidewater-console channel edge
    sudo tidewater-console channel stable
    tidewater-console channel

The command (`tidewater_console/channel.py`) **runs as root, and is in no build until the build thread's security read.**
What it can touch, all of it:

| | |
|---|---|
| Reads | `/etc/apt/sources.list.d/tidewater.sources` (fixed; never a path from the command line or the environment; never through a link) |
| Writes | `/etc/apt/sources.list.d/.tidewater.sources.new`, renamed over `tidewater.sources` with the old file's owner, group and mode |
| Calls | one GET of `<the file's own URIs address>/dists/edge/InRelease`, only before writing `edge`: no proxy, no redirect followed, 15 seconds, 64 KiB at most, nothing kept |
| Runs | no other program; installs nothing |

It changes only the word after `Suites: `. It refuses, with one sentence and no change: any word but `stable` or `edge`; a
run without root; a missing file; a link, a file with a second name, a file or folder that others than root can change; and a
file that is not exactly as the install guide writes it (the lines `Types: deb`, one `URIs` http or https address,
`Suites: stable` or `edge`, `Components: main`, `Signed-By` our key file, and optionally `Architectures`; each once, nothing
else: no comment, no blank line, no second block). Before `edge` it asks whether Edge is offered where the computer gets
Tidewater; when it is not: "Edge isn't offered from where this computer gets Tidewater", nothing changed. The answer's
signature is not checked there: apt checks it at the next update. Already on that one: it says so and changes nothing.
Going back to Stable installs nothing older: the computer keeps the version it has until Stable catches up with it.

The page reads the file as strictly as the command does, at every look: when the command would refuse the file, the card
says it could not read which one the computer follows, and shows no line.

Still to prove on a real install: the update line, and the switch to Edge and back.
