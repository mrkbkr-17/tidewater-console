# The sample copy

The installed console, started a second time with made-up people and made-up data, so anyone can try it before
connecting AWS. It comes with the console (nothing more to install) and costs nothing while no one uses it.

The console's package carries these two files, as they are, in `/usr/lib/systemd/system` (`[tool.tidewater.deb.on_demand]`
in `pyproject.toml`).

| | The real console | The sample copy |
|---|---|---|
| Address | `https://<this machine>:21090` | `http://<this machine>:21190` |
| Runs | always | from the first visit until 15 minutes after the last request |
| As | the user `tidewater` | a user made for each run, which owns nothing |
| Settings and data | `/etc/tidewater`, `/var/lib/tidewater` | one folder in memory, deleted at each stop; the real ones cannot be seen |
| Network | this machine's | none of its own: only the visits handed to it |
| Sign-in | the owner, or the company's | none: a made-up person, picked from a list |

- **Starts on demand.** `tidewater-console-sample.socket` listens on port 21190 and starts
  `tidewater-console-sample.service` at the first visit (a few seconds). The console serves on the socket it is handed
  (`tidewater_console/on_demand.py`).
- **Shows the installed tools.** For each tool that is installed (S3, EC2, Redshift, Ledger, Catalog, Bedrock, CloudTrail, Glue) the console starts
  that tool's own sample, `serve --sample`, inside the copy's service (`tidewater_console/sample_programs.py`): the
  same locks, a folder of its own, no setting or key handed on. They stop with the copy. The real tools are not asked
  and not changed. A tool installed while the copy runs shows from its next start.
- **Stops when idle.** After 15 minutes without a request it stops itself; the socket stays. A page left open keeps
  asking, so the copy stays up while a tab is open. Every start is a fresh sample: what someone changed is gone.
- **Has a memory limit.** The console and the tools' samples together are slowed above 744 MB and stopped at 768 MB; the next visit
  starts the copy again, and the log says it was the limit (`tidewater_console/memory_note.py`). With five tools it uses about
  190 MB; the most seen, with 50 askers at once, was 277 MB. Set your own: `docs/apt.md`, "The sample copy's memory limit".
- **Cannot reach AWS or real data.** The service has no network of its own (`PrivateNetwork`), no address but its own
  loopback is allowed, the real folders are hidden from it, and a sample console refuses to start beside cloud
  credentials or real sign-in settings.
- **Who can open it.** Whoever can reach this machine on port 21190, as with the real console. With
  `ListenStream=127.0.0.1:21190` in the socket file it is this machine only.
- **Plain HTTP.** It holds nothing real and no one signs in, so it makes no certificate (a new one at every start
  would warn in the browser every time).
- **Remove and purge.** The copy keeps nothing on disk, so removing the package's files removes all of it. The
  package's scripts must stop both units before that.

What the package's scripts do with them (made by the toolkit's `tw-deb`): on install, enable and start the socket
only; on upgrade and remove, stop the service and the socket; on purge, forget the socket's enabled state.

Tests: `tests/test_sample_programs.py` (the tools' samples), `tests/test_sample_units.py` (the locks, line by line, and the settings the service starts with),
`tests/test_on_demand.py` (a real start on a handed-over socket and the stop when idle).
