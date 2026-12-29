# Settings and plugging in tools

For people who run or extend the console. Installing it, connecting AWS and upgrading are in the README.

## Plug a tool in

A tool's installer registers it by writing one file into the console's plug-ins folder
(`~/.config/tidewater-console/plugins.d/<id>.json`, setting `TIDEWATER_CONSOLE_PLUGINS_DIR`); the console reads
the folder every 30 seconds. `GET /v1/console.json` tells an installer where that folder is. Details and the
manifest's rules: docs/console-plugins.md, sections 3 to 5 and 8b.

Home and Services list the released tools that can plug in, with their state (plugged in, ready to add, coming),
version and how to add one. Each console release attaches the list as `plugins.json`;
a console installed with apt does not fetch it: its list comes with the package, and apt brings it up to date with the
console. A console run from a copy of the source fetches it once a day from the `updates_from` address
in its built-in copy (`tidewater_console/catalog.json`), keeps the last good copy in
`~/.cache/tidewater-console/plugins.json`, and uses the built-in copy when offline.
A plugged-in tool shows the version it reports itself; a tool this console's own copy has in a
newer version than the published list is shown from its own copy. An entry's `apt` names its Debian package: a console installed with apt shows
`sudo apt install <package>` and apt's own version instead of the entry's steps. Settings: `TIDEWATER_CONSOLE_CATALOG_URL` (your own list, https, or `off`; not read on an apt install),
`TIDEWATER_CONSOLE_CATALOG_FILE` (your own local file, or `off` for no list at all).

## Settings > Updates

Once a day the console reads the published list of release sets (a plain GET; nothing about you or the console is
sent). When a newer set is out on your channel, the Now box has a line and Settings > Updates (console team) shows
what changes in each part and a security mark. Pick Stable or Edge there, or switch the check
off: then no call is made. Nothing updates by itself. The format of the list:
releases/sets/README.md, "Update available".

Settings: `TIDEWATER_CONSOLE_UPDATE_CHECK` (`daily` or `off`), `TIDEWATER_CONSOLE_UPDATE_CHANNEL` (`stable` or
`edge`), `TIDEWATER_CONSOLE_UPDATE_URL` (your own list, https, or `off`). A choice made on the page wins over the
first two; it is kept in `TIDEWATER_CONSOLE_UPDATE_PREFS_FILE` (`~/.config/tidewater-console/updates.json`). Sample
mode makes no call and offers made-up sets.

**Where apt installed Tidewater** the page is another one, and the console makes no call for updates at all. The computer itself gets the list from apt.tidewater.tools. It reads
this computer's own package list (`apt-cache policy` and `dpkg-query`, read only): each installed part with the
version installed here and the newest one offered, and when the computer last refreshed its list. When something newer
is out, or the list is over a week old or was never refreshed, it shows the one line to run yourself:
`sudo apt update && sudo apt install --only-upgrade 'tidewater*'`. There is no Check now, no channel or check choice
(the settings above are not used), and nothing is installed by the console. In sample mode the page shows made-up
versions and does not ask apt. See docs/apt.md, "Updates".
A "Stable or Edge" card says which versions the computer gets and shows the line that switches
(`sudo tidewater-console channel edge`, or `stable`); the page itself switches nothing. See
docs/apt.md, "Stable or Edge".

## Settings > Tags

The console team keeps the one list of tags every Tidewater tool's forms pick from (required or optional, each with its values and
a line of help), in pop-up cards; each edit is saved straight away to the one file the tools read (the toolkit's `tags` module, which
documents the format). The page also shows what is in AWS now, as far as the connected tools can see (`GET /v1/tags`,
`docs/console-plugins.md`, "Tags from the one list"), and brings tags in from there. Nothing in AWS changes. The file: `TIDEWATER_CONSOLE_TAGS_FILE`, else
`TIDEWATER_TAGS_FILE`, else `~/.config/tidewater/tags/tags.toml` (sample mode without a setting: a made-up file in a
temporary folder). A console in a container needs that folder mounted, for example
`-v ~/.config/tidewater/tags:/home/console/.config/tidewater/tags` (its own folder, so nothing else in
`~/.config/tidewater` is shared). A save is refused when someone else saved after the page
was read. A new install with apt starts with the list: Owner, Project and Environment (dev, qa, prod). An update never starts one. With no file, each tool uses its own `required_tags` setting. A file that cannot be read as TOML is never
saved over: put it right by hand, or move it away.

## Settings > Naming

The console team edits how every Tidewater tool names what it makes: one rule (who it is for: the project, or a
person's short name for Personal; the environment; where the service needs them, the short region and a random code)
with one pattern per service, S3 buckets (`{scope}-{environment}-{region_short}-{code}`, like crm-dev-use1-a7f3) and
Redshift schemas (`{scope}_{environment}`, like crm_dev). Each pattern is edited in a pop-up card with live example
names and checked the way the toolkit's `naming` adapters check it; each edit is saved straight away to the one
file the tools read. The file: `TIDEWATER_CONSOLE_NAMING_FILE`, else `TIDEWATER_NAMING_FILE`, else
`~/.config/tidewater/naming/naming.toml` (sample mode without a setting: a made-up file in a temporary folder). A
console in a container needs that folder mounted, like the tags folder:
`-v ~/.config/tidewater/naming:/home/console/.config/tidewater/naming`. An empty pattern hands a service back to the
tool's own setting. Things already made keep their names. The page lists only the services whose tool is plugged
into this console (with the S3 tool alone, S3 buckets only); a pattern the file holds for another service is kept as
it is at every save, and its row comes back when that tool is plugged in. S3's table buckets follow the pattern of its buckets. S3's access points have a row without Edit: that pattern is in S3's
own settings, and the row shows only when S3 says it in its manifest (`naming`). Sample mode lists every service. A table for
a service this console does not know is ignored, named under the list and kept value for value at every save (comments
go). A mistake in one table is said on the page and leaves the other patterns as they are. A file that cannot be read as TOML is never saved over: put it right by hand, or move it away.


## Live

Set `TIDEWATER_CONSOLE_MODE=live`, the provider's settings (SAML for IAM Identity Center, or `TIDEWATER_CONSOLE_PROVIDER=entra`
for Microsoft Entra ID) and the admin group: docs/sign-in.md. Or `TIDEWATER_CONSOLE_LOCAL_SIGNIN=on`
(what the Debian package sets): the admin account, made with the setup code the install prints near its end, with Identity Center set up later from
the console: docs/first-run.md.
Every setting has a default and is listed at the top of `tidewater_console/settings.py`.
