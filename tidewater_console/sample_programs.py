"""The installed tools' own samples, inside the sample copy (packaging/sample/README.md).

The copy has no network of its own, so a tool's sample cannot be a service beside it: the console starts it itself, as a
program of its own, when the copy starts, and stops it with the copy. So it runs only while somebody uses the copy, as
the copy's user and inside every lock of the copy's service.

TIDEWATER_CONSOLE_SAMPLE_PROGRAMS names the folder the Debian packages put the tools in (/opt/tidewater). Without it
nothing is started. Only the tools named in TOOLS are, and only those whose program is there. A sample console only.

Each one gets a folder of its own (its home, its temporary files and the secret it shares with the console) and an
environment written here from nothing: no variable of the console's, no cloud setting and no settings file of the real
tool is handed on. It listens on this machine only, on a free port.
"""

from __future__ import annotations

import logging
import os
import socket
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Mapping

from .sample import new_token, register
from .settings import Settings, SettingsError

log = logging.getLogger("tidewater_console")

SETTING = "TIDEWATER_CONSOLE_SAMPLE_PROGRAMS"
START_SECONDS = 5.0  # how long the first visit waits for them all; a later one shows as starting until it answers
STOP_SECONDS = 5.0


@dataclass(frozen=True)
class Tool:
    """One tool's sample. Its program is <folder>/<id>/bin/<command>, as its package installs it."""

    id: str                      # the package's folder, and the id its sample answers with
    command: str
    looks_in: str = ""           # the file in its home where it looks for the secret; "" for --token-file
    settings: str = ""           # the variable that names its settings file, when it needs one
    open: bool = False           # its sample takes no secret (and changes nothing)
    host: bool = True            # takes --host; one that does not only ever listens on this machine


TOOLS = (
    # Its settings file is named, or it would look for the real tool's in /etc. "s3": the console's own name for the tool.
    Tool("s3", "tw-s3", looks_in="console.token", settings="TW_S3_SETTINGS"),
    Tool("ec2", "tw-ec2", open=True),
    # It refuses to start beside any setting of its own, so the secret goes where it looks without one.
    Tool("redshift", "tw-redshift", looks_in=".config/tidewater-redshift/console.token"),
    Tool("ledger", "tw-ledger"),
    Tool("catalog", "tw-catalog"),
    Tool("bedrock", "tw-bedrock"),
    Tool("cloudtrail", "tw-cloudtrail", host=False),
    Tool("glue", "tw-glue"),
)


def folder(env: Mapping[str, str], settings: Settings) -> Path | None:
    """The folder with the installed tools, or None when their samples are not asked for."""
    raw = (env.get(SETTING) or "").strip()
    if not raw:
        return None
    if not settings.sample:
        raise SettingsError(f"{SETTING} is for a sample console only: a real one shows the real tools.")
    if not raw.startswith("/"):
        raise SettingsError(f"{SETTING} must be a whole path, such as /opt/tidewater (it says {raw[:40]})")
    return Path(raw)


def installed(programs: Path) -> list[Tool]:
    """The tools of TOOLS whose program is in this folder and can be run."""
    return [t for t in TOOLS if os.access(programs / t.id / "bin" / t.command, os.X_OK)]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def _write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)


class StopWith:
    """Around the whole app: ends the samples when the server says it is stopping (its lifespan call). Under systemd the
    whole service is ended anyway; this is for a clean stop, and for a sample console somebody runs by hand."""

    def __init__(self, app: Any, programs: Programs) -> None:
        self.app, self.programs = app, programs

    async def __call__(self, scope: Any, receive: Any, send: Any) -> None:
        if scope["type"] != "lifespan":
            await self.app(scope, receive, send)
            return

        async def heard() -> Any:
            message = await receive()
            if message["type"] == "lifespan.shutdown":
                self.programs.stop()
            return message

        await self.app(scope, heard, send)


class Programs:
    """The running samples of one sample console. plugins: the folder its tools register in, which is its own."""

    def __init__(self, programs: Path, plugins: Path) -> None:
        self.programs, self.plugins = programs, plugins
        self.running: dict[str, tuple[subprocess.Popen[bytes], int]] = {}

    def start(self, wait: float = START_SECONDS) -> None:
        """Start every installed tool's sample and plug it in. One that cannot start is a log line, never a console that
        does not open."""
        for tool in installed(self.programs):
            try:
                self._start(tool)
            except OSError as e:
                log.warning("the sample of %s could not be started: %s", tool.id, e.strerror or type(e).__name__)
        until = time.monotonic() + wait
        for tid, (process, port) in self.running.items():
            while not self._answers(port) and process.poll() is None and time.monotonic() < until:
                time.sleep(0.05)
            if process.poll() is not None:
                log.warning("the sample of %s stopped as it started (status %s)", tid, process.returncode)

    def _start(self, tool: Tool) -> None:
        home = self.plugins / ".samples" / tool.id
        home.mkdir(parents=True, exist_ok=True, mode=0o700)
        secret, token_file = new_token(self.plugins, tool.id)
        port = _free_port()
        command = [str(self.programs / tool.id / "bin" / tool.command), "serve", "--sample",
                   *(("--host", "127.0.0.1") if tool.host else ()), "--port", str(port)]
        env = {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8", "HOME": str(home), "TMPDIR": str(home)}
        if tool.looks_in:
            _write(home / tool.looks_in, secret + "\n")
        elif not tool.open:
            command += ["--token-file", str(token_file)]
        if tool.settings:
            _write(home / "settings.toml", f"plugin_id = '{tool.id}'\ntoken_file = '{home / tool.looks_in}'\n"
                                           f"state_dir = '{home / 'state'}'\n")
            env[tool.settings] = str(home / "settings.toml")
        # No file of the console's is handed on either (close_fds): not the socket people come in by.
        process = subprocess.Popen(command, env=env, cwd=home, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                   stderr=subprocess.DEVNULL, close_fds=True)
        self.running[tool.id] = (process, port)
        register(self.plugins, {"id": tool.id, "base_url": f"http://127.0.0.1:{port}", "manifest": "/v1/plugin.json",
                                "token_file": str(token_file)})

    @staticmethod
    def _answers(port: int) -> bool:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                return True
        except OSError:
            return False

    def stop(self) -> None:
        """Stop them all: asked first, then ended. Safe to call twice."""
        going = [process for process, _ in self.running.values() if process.poll() is None]
        self.running.clear()
        for process in going:
            process.terminate()
        until = time.monotonic() + STOP_SECONDS
        for process in going:
            try:
                process.wait(max(until - time.monotonic(), 0.1))
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()
