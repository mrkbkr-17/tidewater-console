"""The first run's commands (docs/first-run.md), for people and for the packages' install scripts.

    sudo tidewater-console setup-code     a new code, shown with the address and the certificate's fingerprint.
                                          Before the owner is made: the setup code. After: a recovery code (a lost
                                          password or phone): whoever enters it sets a new owner password, and the
                                          authenticator app is switched off. Either way the sign-in lock is cleared
                                          and the old code stops working.
    tidewater-console setup-code --show-if-pending
                                          for every Tidewater package's postinst, last: shows the address and a new
                                          setup code once, when the console's own install asked for one, and only from
                                          the last Tidewater package apt sets up in this run. Prints nothing otherwise
                                          (an upgrade, or setup already done).
    tidewater-console prepare --upgrade-from "$2"
                                          for the console's postinst, before the service starts: the certificate (HTTPS
                                          on the network), and on a first install (no earlier version) a setup code is
                                          asked for and the one list of tags is started (first_tags). Safe to run on every configure (it keeps what is there). Prints
                                          nothing; a problem is one line on stderr and never fails the install.
    sudo tidewater-console address        the addresses and the certificate's fingerprint (no code). It only reads
    sudo tidewater-console certificate --new   a new certificate (after the machine got another address or name)

They all need sudo, as only the console's own user, its group and root read its settings file. Run with sudo, each first becomes the console's own user (state.drop_to_owner). The code is shown on the
terminal and is not kept in the console's own logs; apt may keep it in its log (/var/log/apt/term.log, readable by
administrators), and it stops working at setup or after 60 minutes.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import textwrap
from pathlib import Path
from typing import Callable, Sequence, TextIO

from .. import apt, tag_rules
from ..settings import Settings, SettingsError, load, read_file
from . import state, tls
from .owner import Owner
from .setup_code import SetupCode

WANTED = "setup-code-wanted.json"
# Root's own mark, made by a script that installs Tidewater and has more to do after apt. While it is there the
# packages show no link, and the script asks for it at its end: each link replaces the one before, so two would leave a dead one on the screen.
SHOWN_LATER = Path("/run/tidewater-link-later")
NOT_YET = ("unpacked", "half-installed")
THE_SET = "tidewater"  # the package of a whole set: apt sets it up last, and it shows no code


def service_env(env: dict[str, str] | os._Environ[str], prefix: str | None = None) -> None:
    """A command run by hand gets the settings the service runs with (the package's service.env)."""
    if not apt.installed(prefix):
        return
    path = Path(prefix or sys.prefix).parent / "service.env"
    for line in path.read_text(encoding="utf-8").splitlines():
        name, sep, value = line.partition("=")
        if sep and name.strip().isidentifier():
            env.setdefault(name.strip(), value.strip().strip('"'))


def serve_options(s: Settings, env: dict[str, str] | os._Environ[str] | None = None,
                  ensure: Callable[[Path], str] = tls.ensure) -> dict[str, object]:
    """Where and how the console listens: lan = HTTPS on every address, loopback = plain HTTP on 127.0.0.1."""
    environ = os.environ if env is None else env
    # X-Forwarded-For is believed only when a proxy stands in front (url is set): without one, anyone on this machine
    # could name another address and have wrong tries counted there.
    proxy = {"proxy_headers": bool(s.url)}
    if s.listen == "lan":
        folder = state.folder(s.state_dir)
        print(f"HTTPS certificate SHA-256 {ensure(folder)}", file=sys.stderr)
        crt, key = tls.files(folder)
        return {"host": "0.0.0.0", "ssl_certfile": str(crt), "ssl_keyfile": str(key), **proxy}
    if s.listen == "loopback":
        return {"host": "127.0.0.1", **proxy}
    return {"host": environ.get("TIDEWATER_CONSOLE_HOST", "127.0.0.1"), **proxy}


def addresses(s: Settings, lan: Callable[[], list[str]] | None = None, name: Callable[[], str] | None = None) -> list[str]:
    """Where people open this console, the best address first."""
    if s.listen == "lan":
        # The address towards the network, then the machine's name (the certificate names every address).
        return [*(f"https://{a}:{s.port}" for a in (lan or tls.lan_addresses)()[:1]), f"https://{(name or tls.hostname)()}:{s.port}"]
    if s.url:
        return [s.url]
    return [f"http://127.0.0.1:{s.port}"]


def others_pending(query: Callable[[], str] | None = None) -> bool:
    """Whether apt still has another Tidewater package to set up in this run that shows the code then."""
    def ask() -> str:
        try:
            return subprocess.run(["dpkg-query", "-W", "-f", "${Package} ${db:Status-Status}\n", "tidewater*"],
                                  capture_output=True, text=True, timeout=30, stdin=subprocess.DEVNULL,
                                  check=False).stdout
        except (OSError, subprocess.SubprocessError):
            return ""
    for line in (query or ask)().splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[0] != THE_SET and parts[1] in NOT_YET:
            return True
    return False


def first_tags(s: Settings) -> bool:
    """The one list of tags of a new install, so every tool's first form has it. Whether it was written.

    Never on an update, as without a list people may type any tag, and the list would refuse the ones that aren't on it. For the same
    reason not where a tool was set up before the console (every tool's package has the console set up first, so in a new install none
    has its settings yet). Only the file the package names: a console run by hand never writes in somebody's home."""
    if not s.tags_file:
        return False
    path = Path(s.tags_file)
    if any(p.parent.name != "console" for p in path.parent.parent.glob("*/settings.toml")):
        return False
    return tag_rules.start_list(path)


WIDTH = 64
# Under the link, for whoever can't open it: the same address and code, to type by hand. The one place these words are.
BESIDE_LINK = "If the link doesn't work, open {address} and type this setup code: {code}"


def banner(title: str, *under: str) -> list[str]:
    """The framed lines at the top of a message in the terminal."""
    return ["#" * WIDTH, "#", f"#   {title}", *(f"#   {u}" for u in under), "#", "#" * WIDTH]


def notice(s: Settings, folder: Path, code: str | None, kind: str, out: TextIO) -> None:
    """The message in the terminal: a banner, numbered steps, a closing line. Plain ASCII, 64 columns; an address is
    never cut or wrapped (it may be longer), so it can be opened or copied from the terminal."""
    # A recovery code is typed on a page of its own: with an owner, the address alone opens the sign-in page.
    # A setup code goes inside one link, after the #, which a browser sends to no server (web.py, START_SCRIPT).
    link = code is not None and kind != "recovery"
    page = "/signin/setup" if kind == "recovery" else f"/start#{code}" if link else ""
    where, lan = [w.rstrip("/") + page if page else w for w in addresses(s)], s.listen == "lan"
    beside: list[str] = []
    if link:
        where = where[:1]
        # Wrapped between words only: neither the address nor the code is ever cut.
        beside = ["", *textwrap.wrap(BESIDE_LINK.format(address=where[0].removesuffix(page), code=code), WIDTH - 4,
                                     break_long_words=False, break_on_hyphens=False)]
    # Without a code (`address`) nothing is made, so anyone may ask.
    seen = (tls.ensure(folder) if code else tls.shown(folder)) if lan else ""
    lines = {
        "install": banner("TIDEWATER IS INSTALLED", "Finish the setup in your browser."),
        "setup": banner("A NEW SETUP CODE", "The old one no longer works."),
        "recovery": banner("A RECOVERY CODE FOR THE ADMIN ACCOUNT", "Whoever enters it sets a new admin password. The",
                           "authenticator app is switched off and the sign-in lock is", "cleared."),
    }.get(kind) or banner("WHERE TO OPEN TIDEWATER")
    steps: list[tuple[str, list[str]]] = []
    opens = [f"    {w}" for w in where]
    if len(opens) > 1:
        opens.insert(1, "or")
    inside = ["The setup code is inside the link. It works for 60 minutes."]
    if lan and link:
        opens += ["", "From any computer on this network. The setup code is", "inside the link. It works for 60 minutes."]
    elif lan:
        opens += ["", "From any computer on this network."]
    elif s.listen == "loopback":
        opens += ["", "On this computer only. From another one, first run there:", "",
                  f"    ssh -L {s.port}:127.0.0.1:{s.port} <this computer>", "",
                  *(["Then open the link there.", *inside] if link else [f"Then open http://127.0.0.1:{s.port}{page} there."])]
    elif link:
        opens += ["", *inside]
    steps.append(("OPEN THIS LINK" if link else "OPEN THIS ADDRESS", opens + beside))
    pairs = seen.split(":")
    print_of = [f"    {':'.join(pairs[i:i + 16])}" for i in range(0, len(pairs), 16)]
    if lan and seen and link:
        steps.append(("YOUR BROWSER WARNS YOU THE FIRST TIME", [
            "This computer made its own certificate. To be sure it is", "this computer, compare the SHA-256 fingerprint:", "", *print_of]))
    elif lan and seen:
        steps.append(("CHECK THE CERTIFICATE", [
            "Your browser warns you the first time, because this", "computer made its own certificate. Before you continue, open",
            "the certificate's details from that warning, or from", "\"Not secure\" beside the address. Its SHA-256 fingerprint",
            "should be:", "", *print_of, "",
            "Colons and capitals don't matter."]))
    elif lan:
        steps.append(("CHECK THE CERTIFICATE", [
            "It could not be read. The console makes it when it starts:", "", "    sudo systemctl start tidewater-console"]))
    if code and not link:
        steps.append(("TYPE THIS RECOVERY CODE",
                      [f"    {code}", "", "It works for 60 minutes."]))
    for n, (title, body) in enumerate(steps, 1):
        lines += ["", f" {n}. {title}" if len(steps) > 1 else f" {title}", "", *(f"    {x}" if x else "" for x in body)]
    print("\n".join([*lines, "", "-" * WIDTH]), file=out)


def main(argv: Sequence[str], env: dict[str, str] | os._Environ[str] | None = None, out: TextIO = sys.stdout,
         err: TextIO = sys.stderr, euid: int | None = None, pending: Callable[[], str] | None = None) -> int:
    """Runs one command and returns its exit status. It becomes the console's own user first, and a fault is one line on stderr."""
    env = os.environ if env is None else env
    root = (os.geteuid() if euid is None else euid) == 0   # asked now: root becomes the console's user below
    parser = argparse.ArgumentParser(prog="tidewater-console")
    sub = parser.add_subparsers(dest="command", required=True)
    code = sub.add_parser("setup-code", help="a new setup code (or a recovery code after setup)")
    code.add_argument("--show-if-pending", action="store_true",
                      help="for install scripts: the code the install asked for, once, from the last package")
    prep = sub.add_parser("prepare", help="for the console's install script")
    prep.add_argument("--upgrade-from", default="", metavar="VERSION", help="the version before (empty: a new install)")
    sub.add_parser("address", help="where to open the console, and the certificate's fingerprint")
    cert = sub.add_parser("certificate", help="the certificate for HTTPS on the network")
    cert.add_argument("--new", action="store_true", help="make a new one (the fingerprint changes)")
    args = parser.parse_args(list(argv))
    args.show_if_pending = getattr(args, "show_if_pending", False)
    try:
        service_env(env)
        known = env.get("TIDEWATER_CONSOLE_STATE_DIR")   # the package names it, and the settings file can't change it
        if known and root:
            # Before the settings file is read: its folder belongs to the console's user, who could put a link there to a file
            # that only root may read.
            state.drop_to_owner(state.folder(known, make=False), euid)
        read_file(env, with_sudo=root)
        s = load(env)
        folder = state.folder(s.state_dir, make=False)
        if args.command != "address" or (os.geteuid() if euid is None else euid) == 0:
            state.drop_to_owner(folder, euid)
        elif not folder.is_dir():
            raise state.StateError(f"{folder} is not there: is the console installed?")
        return _run(args, s, folder, out, pending)
    except (SettingsError, state.StateError, OSError) as e:
        print(f"tidewater-console {args.command}: {e}", file=err)
        # The package scripts' calls never fail an install: setup can always be finished with
        # `sudo tidewater-console setup-code` once the cause is fixed.
        return 0 if args.command == "prepare" or args.show_if_pending is True else 1


def _run(args: argparse.Namespace, s: Settings, folder: Path, out: TextIO, pending: Callable[[], str] | None) -> int:
    owner, codes, wanted = Owner(folder), SetupCode(folder), folder / WANTED
    if args.command == "prepare":
        if s.listen == "lan":
            tls.ensure(folder)
        if not args.upgrade_from.strip() and s.local_signin and not s.sample and not owner.exists():
            state.write(wanted, {"v": 1})
        if not args.upgrade_from.strip() and not s.sample:
            first_tags(s)   # last: a problem with it never costs the setup code
        return 0
    if args.command == "address":
        notice(s, folder, None, "address", out)
        return 0
    if args.command == "certificate":
        if args.new:
            print(f"New certificate, SHA-256 {tls.make(folder, tls.hostname(), tls.lan_addresses())}", file=out)
            print("Restart the console to use it: sudo systemctl restart tidewater-console", file=out)
        else:
            print(f"SHA-256 {tls.ensure(folder)}", file=out)
        return 0
    if s.sample or not s.local_signin:
        if args.show_if_pending:
            return 0
        raise SettingsError("the admin account is off: set local_signin = \"on\" and mode = \"live\" in the "
                            "console's settings.toml, then restart it")
    if args.show_if_pending:
        if SHOWN_LATER.exists() or state.read(wanted) is None or owner.exists() or others_pending(pending):
            return 0
        plain = codes.make("setup")
        state.remove(wanted)
        notice(s, folder, plain, "install", out)
        return 0
    kind = "recovery" if owner.exists() else "setup"
    plain = codes.make(kind)
    owner.clear_lock()
    state.remove(wanted)
    notice(s, folder, plain, kind, out)
    return 0
