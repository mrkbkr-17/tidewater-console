"""A stand-in for the install helper (the contract, version 1, is in tidewater_console/tool_install/link.py and state.py). It listens on a file socket, takes the contract's one-line requests, writes the state file in one step and "installs" tool
by tool. Nothing is installed: `packages` is what its made-up dpkg says is there.

For the tests, and to try the page against:

    uv run --no-project --with-requirements requirements-dev.txt python tests/stand_in_installer.py [--port 21990] [--fail s3=no_connection]

starts a real console on 127.0.0.1 with this helper beside it, prints the setup code, and counts every choice as confirmed.
"""

from __future__ import annotations

import json
import os
import socket
import threading
import time
from pathlib import Path
from typing import Any

TOOLS = {"s3": "tidewater-s3", "ec2": "tidewater-ec2", "ledger": "tidewater-ledger"}
ACTIONS = ("install", "remove", "check")


def line(doc: Any) -> bytes:
    return json.dumps(doc, separators=(",", ":")).encode() + b"\n"


class StandIn:
    def __init__(self, folder: Path, pace: float = 0.0, fail: dict[str, tuple[str, str]] | None = None) -> None:
        """fail: a tool's (reason, detail). pace: seconds each tool takes. Clear `go` to stop in the middle of the first tool."""
        folder.mkdir(parents=True, exist_ok=True)
        # A socket's path may have 108 characters and a test's folder is often longer: this way in is short.
        self.fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
        self.socket_path, self.state_file = f"/proc/{os.getpid()}/fd/{self.fd}/helper.sock", folder / "state.json"
        self.pace, self.fail = pace, fail or {}
        self.packages: dict[str, str] = {}
        self.asked: list[bytes] = []
        self.answer: bytes | None = None    # said instead of the contract's answer; b"" says nothing and keeps the line open
        self.why = ""                       # say no, with this word
        self.on, self.running, self.count = True, False, 0
        self.tools = {t: self.entry("available") for t in TOOLS}
        self.go = threading.Event()
        self.go.set()
        self.open_lines: list[socket.socket] = []
        self.save()
        self.server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.server.bind(self.socket_path)
        self.server.listen()
        threading.Thread(target=self.listen, daemon=True).start()

    @staticmethod
    def entry(state: str, reason: str | None = None, detail: str = "", version: str = "") -> dict[str, Any]:
        return {"state": state, "reason": reason, "detail": detail, "version": version}

    def save(self) -> None:
        self.count += 1
        aside = self.state_file.with_suffix(".new")
        aside.write_text(json.dumps({"v": 1, "on": self.on, "running": self.running, "changed": f"2026-12-26T20:00:00.{self.count:06d}Z",
                                     "tools": self.tools}))
        aside.replace(self.state_file)

    def requests(self) -> list[dict[str, Any]]:
        """What was asked, without the questions whether it is there."""
        return [d for d in map(json.loads, self.asked) if d["action"] != "check"]

    def installed_versions(self, packages: Any, *_: Any) -> dict[str, str]:
        """In place of apt.installed_versions."""
        return {p: self.packages[p] for p in packages if p in self.packages}

    def close(self) -> None:
        self.go.set()
        try:
            self.server.shutdown(socket.SHUT_RDWR)   # wakes the thread that waits for a caller
        except OSError:
            pass
        self.server.close()
        for s in self.open_lines:
            s.close()
        Path(self.socket_path).unlink(missing_ok=True)
        os.close(self.fd)

    def listen(self) -> None:
        while True:
            try:
                s, _ = self.server.accept()
            except OSError:
                return
            got = s.makefile("rb").readline(401)
            self.asked.append(got)
            if self.answer == b"":
                self.open_lines.append(s)
                continue
            with s:
                try:
                    s.sendall(self.answer or line(self.take(got)))
                except OSError:
                    pass

    def take(self, got: bytes) -> dict[str, Any]:
        no = lambda why: {"v": 1, "ok": False, "why": why}  # noqa: E731
        try:
            doc = json.loads(got)
            good = got.endswith(b"\n") and set(doc) == {"v", "action", "tools"} and doc["v"] == 1 and doc["action"] in ACTIONS \
                and all(t in TOOLS for t in doc["tools"]) and len(set(doc["tools"])) == len(doc["tools"]) \
                and bool(doc["tools"]) == (doc["action"] != "check")
        except (ValueError, TypeError, AttributeError):
            good = False
        if not good:
            return no("bad_request")
        if self.why or not self.on:
            return no(self.why or "off")
        if doc["action"] != "check":
            if self.running:
                return no("busy")
            self.running = True
            for t in doc["tools"]:
                self.tools[t] = self.entry("waiting")
            self.save()    # before the answer, so whoever reads the file after it sees that it began
            threading.Thread(target=self.work, args=(doc["action"], doc["tools"]), daemon=True).start()
        return {"v": 1, "ok": True}

    def work(self, action: str, tools: list[str]) -> None:
        for t in tools:
            self.tools[t] = self.entry("installing" if action == "install" else "removing")
            self.save()
            self.go.wait()
            time.sleep(self.pace)
            if t in self.fail:
                self.tools[t] = self.entry("failed", *self.fail[t])
            elif action == "install":
                self.packages[TOOLS[t]] = "0.8.0-1"
                self.tools[t] = self.entry("installed", version="0.8.0-1")
            else:
                self.packages.pop(TOOLS[t], None)
                self.tools[t] = self.entry("available")
            self.running = t != tools[-1]
            self.save()


class Everything:
    """In place of the setup's choices: every tool counts as confirmed."""

    def confirmed_tools(self) -> list[str]:
        return list(TOOLS)


def main() -> None:
    import argparse
    import logging
    import sys
    import tempfile

    import uvicorn

    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from tidewater_console import apt
    from tidewater_console.app import create_app
    from tidewater_console.settings import load

    p = argparse.ArgumentParser()
    p.add_argument("--port", type=int, default=21990)
    p.add_argument("--fail", default="", help="TOOL=REASON")
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO)
    with tempfile.TemporaryDirectory() as name:
        folder = Path(name)
        tool, _, reason = a.fail.partition("=")
        helper = StandIn(folder / "helper", pace=4.0, fail={tool: (reason or "other", "E: made-up last line")} if tool else None)
        apt.installed_versions = helper.installed_versions   # type: ignore[assignment]
        app = create_app(load({"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on",
                               "TIDEWATER_CONSOLE_STATE_DIR": str(folder / "state"), "TIDEWATER_CONSOLE_PORT": str(a.port),
                               "TIDEWATER_CONSOLE_URL": f"http://127.0.0.1:{a.port}", "TIDEWATER_CONSOLE_UPDATE_CHECK": "off",
                               "TIDEWATER_CONSOLE_TOOL_INSTALL_SOCKET": helper.socket_path,
                               "TIDEWATER_CONSOLE_TOOL_INSTALL_STATE_FILE": str(helper.state_file)}),
                         key=os.urandom(40), folder=folder / "plugins.d")
        app.state.setup_choices = Everything()
        print(f"http://127.0.0.1:{a.port}  setup code: {app.state.first_run.codes.make('setup')}", flush=True)
        uvicorn.run(app, host="127.0.0.1", port=a.port, log_level="info")


if __name__ == "__main__":
    main()
