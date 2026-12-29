"""The installed tools' own samples inside the sample copy (tidewater_console/sample_programs.py). Offline: the tools here
are small stand-ins that answer on this machine and write down how they were started."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from tidewater_console import app as app_mod, sample_programs as SP
from tidewater_console.settings import Settings, SettingsError

# Writes how it was started into its home, then answers its manifest under its own id.
STAND_IN = """#!{python}
import json, os, pathlib, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
tid = pathlib.Path(sys.argv[0]).parent.parent.name
home = pathlib.Path(os.environ["HOME"])
(home / "started.json").write_text(json.dumps({{"args": sys.argv[1:], "env": dict(os.environ), "cwd": os.getcwd()}}))
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/v1/pages/"):
            (home / "asked.json").write_text(json.dumps(self.headers.get("X-Tidewater-Person", "")))
        body = json.dumps({{"contract": "v1", "id": tid, "name": tid, "version": "1", "tabs": [
            {{"key": tid, "label": tid, "page": {{"kind": "summary", "source": "/v1/pages/" + tid}}}}]}}).encode()
        self.send_response(200); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    def log_message(self, *a): pass
HTTPServer(("127.0.0.1", int(sys.argv[sys.argv.index("--port") + 1])), H).serve_forever()
"""
ALL = ["s3", "ec2", "redshift", "ledger", "catalog", "bedrock", "cloudtrail", "glue"]


def put(root: Path, tid: str, text: str = "") -> None:
    command = next(t.command for t in SP.TOOLS if t.id == tid)
    program = root / tid / "bin" / command
    program.parent.mkdir(parents=True)
    program.write_text(text or STAND_IN.format(python=sys.executable))
    program.chmod(0o755)


@pytest.fixture
def samples(tmp_path):
    made: list[SP.Programs] = []

    def make(*ids: str) -> SP.Programs:
        for tid in ids:
            put(tmp_path / "opt", tid)
        made.append(SP.Programs(tmp_path / "opt", tmp_path / "plugins.d"))
        return made[-1]

    yield make
    for p in made:
        p.stop()


def started(p: SP.Programs, tid: str) -> dict:
    return json.loads((p.plugins / ".samples" / tid / "started.json").read_text())


def test_only_tools_that_are_installed_and_known_are_started(tmp_path, samples):
    p = samples("s3", "ledger")
    other = tmp_path / "opt" / "console" / "bin"
    other.mkdir(parents=True)
    (other / "tidewater-console").write_text("#!/bin/sh\n")
    p.start()
    assert sorted(p.running) == ["ledger", "s3"]
    assert sorted(f.name for f in p.plugins.glob("*.json")) == ["ledger.json", "s3.json"]


def test_nothing_installed_is_an_empty_copy_not_a_fault(samples):
    p = samples()
    p.start()
    assert p.running == {} and not p.plugins.exists()


def test_each_is_told_sample_and_gets_nothing_of_the_consoles_environment(samples, monkeypatch):
    for name in ("AWS_PROFILE", "AWS_ACCESS_KEY_ID", "TW_REDSHIFT_SETTINGS", "TW_COSTS_SETTINGS", "LISTEN_FDS", "HTTPS_PROXY",
                 "TIDEWATER_CONSOLE_STATE_DIR"):
        monkeypatch.setenv(name, "made-up")
    p = samples(*ALL)
    p.start()
    ports = set()
    for tid in ALL:
        got, home = started(p, tid), p.plugins / ".samples" / tid
        # CloudTrail's knows no --host: it listens on this machine only.
        asked = ["serve", "--sample", *([] if tid == "cloudtrail" else ["--host", "127.0.0.1"]), "--port"]
        assert got["args"][:len(asked)] == asked, tid
        ports.add(got["args"][len(asked)])
        own = {"TW_S3_SETTINGS"} if tid == "s3" else set()
        assert set(got["env"]) - {"LC_CTYPE"} == {"PATH", "LANG", "HOME", "TMPDIR"} | own, tid
        assert got["env"]["HOME"] == got["env"]["TMPDIR"] == got["cwd"] == str(home)
        assert "--open" not in got["args"], tid   # the console's signed note says who is asking
    assert len(ports) == len(ALL)


def test_each_finds_the_secret_of_the_console_in_its_own_place_and_only_its_user_can_read_it(samples):
    p = samples(*ALL)
    p.start()
    secret = {tid: (p.plugins / f".{tid}.token").read_text() for tid in ALL}
    assert len(set(secret.values())) == len(ALL)
    homes = p.plugins / ".samples"
    assert (homes / "s3/console.token").read_text() == secret["s3"]
    assert (homes / "redshift/.config/tidewater-redshift/console.token").read_text() == secret["redshift"]
    for tid in ("ledger", "catalog", "bedrock", "cloudtrail", "glue"):
        args = started(p, tid)["args"]
        assert Path(args[args.index("--token-file") + 1]).read_text() == secret[tid]
    written = [f for f in homes.rglob("*") if f.is_file() and f.name != "started.json"] + list(p.plugins.glob(".*.token"))
    assert written and all(f.stat().st_mode & 0o077 == 0 for f in written)


def test_one_that_cannot_start_leaves_the_others_and_the_console(tmp_path, samples, caplog):
    p = samples("ledger")
    put(tmp_path / "opt", "ec2", "#!/bin/sh\nexit 3\n")
    put(tmp_path / "opt", "redshift", "#!/no/such/program\n")
    p.start()
    assert p._answers(p.running["ledger"][1])
    assert "sample of ec2 stopped as it started (status 3)" in caplog.text
    assert "sample of redshift could not be started" in caplog.text


def test_a_slow_one_does_not_hold_the_first_visit(tmp_path, samples):
    put(tmp_path / "opt", "ec2", "#!/bin/sh\nexec sleep 60\n")
    began = time.monotonic()
    samples().start(wait=0.3)
    assert time.monotonic() - began < 3


def test_the_console_shows_them_and_they_go_when_it_stops(tmp_path, monkeypatch, samples):
    samples("ec2", "catalog")
    for name in [n for n in os.environ if n.startswith(("TIDEWATER_", "AWS_"))]:
        monkeypatch.delenv(name)
    for name, value in {"SAMPLE_PROGRAMS": tmp_path / "opt", "SAMPLE_TOOL": "off", "PLUGINS_DIR": tmp_path / "own",
                        "SESSION_KEY_FILE": tmp_path / "key", "STATE_DIR": tmp_path / "state", "UPDATE_URL": "off",
                        "UPDATE_CHECK": "off"}.items():
        monkeypatch.setenv(f"TIDEWATER_CONSOLE_{name}", str(value))
    app = app_mod.app_factory()
    running = [process for process, _ in app.state.sample_programs.running.values()]
    try:
        with TestClient(app, base_url="http://127.0.0.1:21090") as c:
            c.get("/signin/start")
            assert sorted(x["id"] for x in c.get("/api/v1/plugins").json()["plugins"]) == ["catalog", "ec2"]
            assert [x.poll() for x in running] == [None, None]
            c.get("/api/v1/plugins/ec2/pages/ec2")
            note = json.loads((tmp_path / "own/.samples/ec2/asked.json").read_text()).split(".")[1]
            assert json.loads(base64.urlsafe_b64decode(note + "=="))["roles"] == ["admin"]   # the tool is told
        assert all(x.poll() is not None for x in running)
    finally:
        app.state.sample_programs.stop()


def test_a_stop_ends_one_that_does_not_listen(tmp_path, samples, monkeypatch):
    monkeypatch.setattr(SP, "STOP_SECONDS", 0.3)
    put(tmp_path / "opt", "ec2", f"#!{sys.executable}\nimport signal, time\nsignal.signal(signal.SIGTERM, signal.SIG_IGN)\ntime.sleep(60)\n")
    p = samples()
    p.start(wait=0.5)
    process, _ = p.running["ec2"]
    p.stop()
    p.stop()
    assert process.poll() is not None


def test_only_the_servers_own_stop_ends_them():
    class Fake:
        stopped = 0

        def stop(self) -> None:
            self.stopped += 1

    programs, heard = Fake(), []

    async def inner(scope, receive, send):
        heard.append((await receive())["type"])

    async def says(kind: str, message: str) -> None:
        async def receive():
            return {"type": message}
        await SP.StopWith(inner, programs)({"type": kind}, receive, None)

    asyncio.run(says("lifespan", "lifespan.startup"))
    asyncio.run(says("http", "http.request"))
    assert programs.stopped == 0
    asyncio.run(says("lifespan", "lifespan.shutdown"))
    assert programs.stopped == 1 and len(heard) == 3


def test_the_setting_is_off_unless_set_whole_and_never_for_a_real_console():
    assert SP.folder({}, Settings()) is None and SP.folder({SP.SETTING: " "}, Settings(mode="live")) is None
    assert SP.folder({SP.SETTING: "/opt/tidewater"}, Settings()) == Path("/opt/tidewater")
    with pytest.raises(SettingsError, match="whole path"):
        SP.folder({SP.SETTING: "opt"}, Settings())
    with pytest.raises(SettingsError, match="sample console only"):
        SP.folder({SP.SETTING: "/opt/tidewater"}, Settings(mode="live"))
