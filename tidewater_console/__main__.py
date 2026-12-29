"""python -m tidewater_console: run the console on TIDEWATER_CONSOLE_PORT (default 21090), on this machine only
unless TIDEWATER_CONSOLE_HOST says otherwise. `tidewater-console rollback` says which apt line goes back
to the set before (tidewater_console/apt.py). `setup-code`, `prepare`,
`address` and `certificate` are the first run's (tidewater_console/firstrun/cli.py, docs/first-run.md). `channel` says or
changes whether apt brings this computer Stable or Edge versions (tidewater_console/channel.py; it runs as root).
`sample-stopped` is the sample copy's service's own, after each stop (tidewater_console/memory_note.py).
TIDEWATER_CONSOLE_LISTEN=lan serves HTTPS on every address with the certificate the console made for itself."""

import os
import sys

import uvicorn

from .server import STOP_SECONDS, PlainH11
from . import settings_file
from .settings import SettingsError, load


def main() -> None:
    """One word after "tidewater-console" runs that command and ends; without one the console is served until it is stopped."""
    if sys.argv[1:2] == ["rollback"]:
        from .apt import rollback
        sys.exit(rollback())
    if sys.argv[1:2] in (["setup-code"], ["prepare"], ["address"], ["certificate"]):
        from .firstrun.cli import main as first_run_main
        sys.exit(first_run_main(sys.argv[1:]))
    if sys.argv[1:2] == ["channel"]:
        from .channel import main as channel_main
        sys.exit(channel_main(sys.argv[1:]))
    if sys.argv[1:2] == ["sample-stopped"]:
        from .memory_note import main as note_main
        sys.exit(note_main())
    if sys.argv[1:2] == ["check-set"]:
        import argparse
        from .releases import read_set
        parser = argparse.ArgumentParser(prog="tidewater-console check-set")
        parser.add_argument("file")
        args = parser.parse_args(sys.argv[2:])
        try:
            doc = read_set(args.file)
        except OSError:
            parser.error("Cannot read release set")
        except ValueError as error:
            parser.error(str(error))
        print(f"Compatible set {doc['set']} ({doc['channel']})")
        return
    settings_file.start(os.environ)
    s = load()
    from . import on_demand, sample_programs
    from .firstrun.cli import serve_options
    try:
        fd, idle = on_demand.listen_fd(os.environ), on_demand.idle_seconds(os.environ, s)
        sample_programs.folder(os.environ, s)  # a wrong one is said here, in plain words; app_factory starts them
    except SettingsError as error:
        sys.exit(str(error))
    if fd is None and not idle:
        uvicorn.run("tidewater_console.app:app_factory", factory=True, port=s.port, http=PlainH11,
                    timeout_graceful_shutdown=STOP_SECONDS, **serve_options(s))  # type: ignore[arg-type]
        return
    # Started on demand, or one that stops when idle (on_demand.py). On a handed-over socket nothing is opened here:
    # who can reach it is the socket's own business, so no certificate is made and the pages are plain HTTP.
    where: dict[str, object] = {"fd": fd, "proxy_headers": False} if fd is not None else \
        {"port": s.port, **serve_options(s)}
    server = uvicorn.Server(uvicorn.Config("tidewater_console.app:app_factory", factory=True, http=PlainH11,
                                           timeout_graceful_shutdown=STOP_SECONDS, **where))  # type: ignore[arg-type]
    on_demand.stop = lambda: setattr(server, "should_exit", True)
    server.run()


if __name__ == "__main__":
    main()
