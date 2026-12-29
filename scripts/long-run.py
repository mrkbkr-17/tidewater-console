#!/usr/bin/env python3
"""The long run: one sample-mode console (its own process, made-up people, the stand-in tools, no cloud, no network
beyond this machine) under many mixed requests, watched from outside for what must not grow: memory, open files, threads,
temporary files, and the log beyond one line a request.

    uv run --no-project --with-requirements requirements-dev.txt python scripts/long-run.py            # 100,000 requests
    uv run --no-project --with-requirements requirements-dev.txt python scripts/long-run.py --requests 4000 --quiet

It prints a table of samples and ends 0 when everything stayed flat, 1 with the reasons when not. Only the standard
library is used on the sending side; the console runs as "python -m tidewater_console" in a temporary folder of its own.
Not part of scripts/check.sh: the full run takes a few minutes. tests/test_long_run.py runs a short one.
"""

from __future__ import annotations

import argparse
import http.client
import json
import os
import random
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
SERVE = "--serve-counted"  # this script's own way to start the console it watches
ROOMS = ("attic", "bathroom", "bedroom", "cellar", "garage", "landing", "pantry", "porch")
# What may still grow after the warm-up (the first fifth of the requests), from there to the end.
# A leak is something the console keeps, so that is counted in the console itself, after Python has tidied up: the small
# blocks of memory its objects use, and what it asked the C library for. In a run of hundreds of thousands of requests the
# blocks stayed within about 200 of each other, so 1,000 more means something is kept.
KEPT_BLOCKS = 1_000
KEPT_C_KB = 4_000    # the C library's side moves by 0.4 MB, and grows once by 1.9 MB before 60,000 requests, then no more
# Resident memory is only a coarse net, for memory that is freed but torn into pieces: the allocators hold on to more
# pages while nothing is kept, most of them in the first 200,000 requests, then a few MB in rare steps (measured to
# 680,000). From 25,000 to 60,000 requests that was 5 to 7 MB. So: this much for settling, and this much a request.
RSS_KB = 12_000
RSS_BYTES_A_REQUEST = 60
LOG_LINE = 200       # bytes of log for one request, at most (one access line; a stack trace or a repeated warning is more)
THREADS = 64         # the server's worker threads come and go up to 40, a read of every tool at once a few more


def count_what_is_kept(to: Path) -> None:
    """In the console's own process: on SIGUSR2, write what it keeps to that file (whole, or not at all)."""
    import ctypes
    import gc

    class CLibrary(ctypes.Structure):  # struct mallinfo2, glibc's own count over all its arenas
        _fields_ = [(name, ctypes.c_size_t) for name in ("arena", "ordblks", "smblks", "hblks", "hblkhd", "usmblks",
                                                         "fsmblks", "uordblks", "fordblks", "keepcost")]

    ask = getattr(ctypes.CDLL(None), "mallinfo2", None)  # not there in another C library: only the blocks count then
    if ask is not None:
        ask.restype = CLibrary

    def write(*_signal: object) -> None:
        gc.collect()  # what only waits to be tidied up is not kept
        c = ask() if ask is not None else None
        part = to.with_suffix(".part")
        part.write_text(json.dumps({"blocks": sys.getallocatedblocks(),
                                    "c_kb": (c.uordblks + c.hblkhd) // 1024 if c is not None else 0}))
        part.replace(to)

    signal.signal(signal.SIGUSR2, write)


def serve_counted(to: Path) -> None:
    """Run the console as "python -m tidewater_console" does, with the count beside it."""
    import runpy

    count_what_is_kept(to)
    sys.argv = ["tidewater-console"]
    sys.path.pop(0)  # the scripts folder, which "python -m" would not have there
    runpy.run_module("tidewater_console", run_name="__main__", alter_sys=True)


def free_port() -> int:
    """A port nothing listens on now."""
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


class Console:
    """The console under test, in its own process and its own folders."""

    def __init__(self, work: Path, env_more: dict[str, str] | None = None) -> None:
        self.work, self.port = work, free_port()
        self.log = work / "console.log"
        self.tmp = work / "tmp"
        home = work / "home"
        for d in (self.tmp, home, work / "plugins.d"):
            d.mkdir(parents=True)
        web = work / "web"
        built = ROOT / "web" / "dist"
        if (built / "index.html").is_file():
            web = built
        else:  # not built here: a stand-in page, so /app/ answers
            (web / "assets").mkdir(parents=True)
            (web / "index.html").write_text("<!doctype html><title>stand-in</title>")
            (web / "assets" / "app.js").write_text("// stand-in\n")
        keep = {k: v for k, v in os.environ.items() if k in ("PATH", "LANG", "LC_ALL", "VIRTUAL_ENV", "PYTHONPATH")}
        self.env = {**keep, "HOME": str(home), "TMPDIR": str(self.tmp), "PYTHONUNBUFFERED": "1",
                    "PYTHONPATH": os.pathsep.join([str(ROOT), keep.get("PYTHONPATH", "")]).rstrip(os.pathsep),
                    "TIDEWATER_CONSOLE_MODE": "sample", "TIDEWATER_CONSOLE_PORT": str(self.port),
                    "TIDEWATER_CONSOLE_PLUGINS_DIR": str(work / "plugins.d"),
                    "TIDEWATER_CONSOLE_SESSION_KEY_FILE": str(work / "session.key"),
                    "TIDEWATER_CONSOLE_UPDATE_PREFS_FILE": str(work / "updates.json"),
                    "TIDEWATER_CONSOLE_TAGS_FILE": str(work / "tags.toml"),
                    "TIDEWATER_CONSOLE_NAMING_FILE": str(work / "naming.toml"),
                    "TIDEWATER_CONSOLE_WEB_DIR": str(web), "TIDEWATER_CONSOLE_CATALOG_URL": "off",
                    "TIDEWATER_CONSOLE_UPDATE_URL": "off", **(env_more or {})}
        self.out = self.log.open("wb")
        self.kept = work / "kept.json"
        self.proc = subprocess.Popen([sys.executable, str(Path(__file__).resolve()), SERVE, str(self.kept)], cwd=work, env=self.env,
                                     stdout=self.out, stderr=subprocess.STDOUT)
        self.assets = sorted(p.name for p in (web / "assets").iterdir() if p.is_file())[:4]
        deadline = time.monotonic() + 30
        while True:
            try:
                c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=2)
                c.request("GET", "/healthz")
                if c.getresponse().status == 200:
                    c.close()
                    return
            except OSError:
                pass
            if self.proc.poll() is not None or time.monotonic() > deadline:
                self.stop()
                raise RuntimeError("the console did not start:\n" + self.log.read_text(errors="replace")[-2000:])
            time.sleep(0.1)

    def what_is_kept(self) -> dict[str, int]:
        """The console's own count of what it keeps (count_what_is_kept)."""
        self.kept.unlink(missing_ok=True)
        self.proc.send_signal(signal.SIGUSR2)
        deadline = time.monotonic() + 30
        while not self.kept.exists():
            if self.proc.poll() is not None or time.monotonic() > deadline:
                raise RuntimeError("the console did not say what it keeps")
            time.sleep(0.05)
        return json.loads(self.kept.read_text())

    def sample(self) -> dict[str, int]:
        """What the process holds now: its own count, and /proc (Linux)."""
        pid = self.proc.pid
        kept = self.what_is_kept()
        status = Path(f"/proc/{pid}/status").read_text()
        field = lambda name: int(next(line.split()[1] for line in status.splitlines() if line.startswith(name + ":")))  # noqa: E731
        return {**kept, "rss_kb": field("VmRSS"), "threads": field("Threads"), "files": len(os.listdir(f"/proc/{pid}/fd")),
                "log_bytes": self.log.stat().st_size,
                "temp": sum(len(names) + len(dirs) for _, dirs, names in os.walk(self.tmp))
                        # a tool's registration comes and goes; anything else left there counts
                        + sum(1 for n in os.listdir(self.work / "plugins.d") if not n.endswith(".json"))}

    def stop(self) -> None:
        """End the process, by force after ten seconds."""
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(10)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait(10)
        self.out.close()


class Person:
    """One browser: a connection it keeps, a cookie, and the mixed things a person and a careless script send."""

    def __init__(self, console: Console, seed: int, only: tuple[str, ...] = ()) -> None:
        self.c, self.rnd = console, random.Random(seed)
        self.mix = tuple(m for m in self.MIX if not only or m[0] in only)
        self.host = f"127.0.0.1:{console.port}"
        self.conn: http.client.HTTPConnection | None = None
        self.cookie = ""
        self.sent = 0
        self.by_status: dict[int, int] = {}
        self.sign_in()

    def ask(self, method: str, path: str, body: Any = None, headers: dict[str, str] | None = None, raw: bytes | None = None,
            origin: bool = True, cookie: bool = True) -> tuple[int, Any]:
        """Send one request, once more on a new connection when it broke; (status, JSON or None)."""
        h = {"Accept": "application/json", **(headers or {})}
        if cookie and self.cookie:
            h["Cookie"] = self.cookie
        if origin and method not in ("GET", "HEAD"):
            h["Origin"] = f"http://{self.host}"
        data = raw
        if body is not None:
            data = json.dumps(body).encode()
            h.setdefault("Content-Type", "application/json")
        for attempt in (1, 2):
            if self.conn is None:
                self.conn = http.client.HTTPConnection("127.0.0.1", self.c.port, timeout=60)
            try:
                self.conn.request(method, path, body=data, headers=h)
                r = self.conn.getresponse()
                got = r.read()
                break
            except (OSError, http.client.HTTPException):
                self.hang_up()
                if attempt == 2:
                    self.count(0)
                    return 0, None
        self.count(r.status)
        if r.status == 401 and "Cookie" in h and cookie:
            self.cookie = ""  # signed out, here or by the same person in another browser: sign in before the next thing
        for value in r.headers.get_all("set-cookie") or []:
            if value.startswith("tw_console="):
                pair = value.split(";", 1)[0]
                self.cookie = "" if pair == 'tw_console=""' or pair == "tw_console=" else pair
        if r.headers.get("connection", "").lower() == "close":
            self.hang_up()
        try:
            return r.status, json.loads(got) if got else None
        except ValueError:
            return r.status, None

    def count(self, status: int) -> None:
        """Note one answer by its status."""
        self.sent += 1
        self.by_status[status] = self.by_status.get(status, 0) + 1

    def hang_up(self) -> None:
        """Close the connection; the next request opens a new one."""
        if self.conn is not None:
            self.conn.close()
            self.conn = None

    # ------------------------------------------------------------------ what gets sent

    def sign_in(self) -> None:
        """The sample console signs a made-up person in on this visit."""
        self.ask("GET", "/signin/start")

    def read_home(self) -> None:
        """What Home asks when it opens."""
        for path in ("/api/v1/me", "/api/v1/plugins", "/api/v1/plugins/needs", "/api/v1/plugins/now", "/api/v1/plugins/agents",
                     "/api/v1/catalog"):
            self.ask("GET", path)

    def read_page(self) -> None:
        """A page of a tool, and one of the smaller questions."""
        tool = self.rnd.choice(("lamps", "lamps", "ec2"))
        key = self.rnd.choice(("lamps", "lamps/hall", "chat", "energy", "charts", "health", "timeline", "agent", "dashboard",
                               "no-such-page", "lamps?q=" + self.rnd.choice(ROOMS)))
        self.ask("GET", f"/api/v1/plugins/{tool}/pages/{key}")
        self.ask("GET", self.rnd.choice(("/api/v1/plugins/pages", "/api/v1/plugins/lamps/forms/lamp", "/api/v1/plugins/lamps/settings",
                                         "/api/v1/settings/tags", "/api/v1/settings/naming", "/api/v1/updates",
                                         "/v1/console.json", "/healthz", "/signin/signed-out")))

    def web_app(self) -> None:
        """The pages and files of the web app, wrong addresses among them."""
        self.ask("GET", self.rnd.choice(("/", "/app/", "/app/services", "/app/theme.css", "/app/assets/gone-1234.js",
                                         "/app/" + "x" * 300, "/nowhere", "/app/%00",
                                         *("/app/assets/" + a for a in self.c.assets))), headers={"Accept": "text/html"})

    def change_lamp(self) -> None:
        """Plan and apply, as the page does (each press named once), a switch back and forth and a lamp added and removed."""
        room = self.rnd.choice(ROOMS)
        once = lambda: {"X-Tidewater-Once": secrets.token_hex(12)}  # noqa: E731
        status, plan = self.ask("POST", "/api/v1/plugins/lamps/plan", {"action": "create", "fields": {"room": room, "tags": []}},
                                headers=once())
        if status == 200 and isinstance(plan, dict) and plan.get("plan"):
            name = once()
            self.ask("POST", "/api/v1/plugins/lamps/apply", {"plan": plan["plan"]}, headers=name)
            self.ask("POST", "/api/v1/plugins/lamps/apply", {"plan": plan["plan"]}, headers=name)  # the browser's own second send
        status, plan = self.ask("POST", "/api/v1/plugins/lamps/plan", {"action": "remove", "lamp": room})
        if status == 200 and isinstance(plan, dict) and plan.get("plan"):
            self.ask("POST", "/api/v1/plugins/lamps/apply", {"plan": plan["plan"], "confirm": room}, headers=once())
        on = self.rnd.random() < 0.5
        status, plan = self.ask("POST", "/api/v1/plugins/lamps/plan", {"action": "switch", "lamp": "kitchen", "on": on})
        if status == 200 and isinstance(plan, dict) and plan.get("plan"):
            self.ask("POST", "/api/v1/plugins/lamps/apply", {"plan": plan["plan"]})

    def chat(self) -> None:
        """A message to the sample assistant, and its page."""
        self.ask("POST", "/api/v1/plugins/lamps/chat/chat", {"message": "Is the hall lamp on? " + secrets.token_hex(40)})
        self.ask("GET", "/api/v1/plugins/lamps/pages/chat")

    def answer_need(self) -> None:
        """Answer something that waits, sometimes with nonsense."""
        status, doc = self.ask("GET", "/api/v1/plugins/needs")
        items = doc.get("items") if isinstance(doc, dict) else None
        if items:
            i = self.rnd.choice(items)
            self.ask("POST", f"/api/v1/plugins/{i.get('plugin')}/needs/{i.get('id')}/answer",
                     {"choice": self.rnd.choice(("later", "on", "nonsense"))})

    def save_settings(self) -> None:
        """Save settings: a section that is not there, the same again, and from an outdated base."""
        status, doc = self.ask("GET", "/api/v1/plugins/lamps/settings")
        if status == 200 and isinstance(doc, dict):
            self.ask("PUT", "/api/v1/plugins/lamps/settings", {"section": "nope", "values": {}, "base": doc.get("base")})
        for what in ("tags", "naming"):
            status, doc = self.ask("GET", f"/api/v1/settings/{what}")
            if status == 200 and isinstance(doc, dict):
                key = "rules" if what == "tags" else "patterns"
                self.ask("PUT", f"/api/v1/settings/{what}", {key: doc.get(key), "base": doc.get("base")})
                self.ask("PUT", f"/api/v1/settings/{what}", {key: doc.get(key), "base": "sha256:someone-elses"})
        self.ask("PUT", "/api/v1/updates/settings", {"check": self.rnd.choice(("daily", "off")), "channel": "stable"})

    def sign_in_again(self) -> None:
        """Sign out and in again, or only in: each makes a new sign-in."""
        if self.rnd.random() < 0.5:
            self.ask("POST", "/signin/sign-out")
            self.ask("GET", "/api/v1/me")
        self.sign_in()

    def new_tab(self) -> None:
        """A browser that opens the console again and again without ever signing out, on a new connection each time."""
        self.hang_up()
        self.cookie = ""
        self.sign_in()
        self.ask("GET", "/api/v1/me")

    def refused(self) -> None:
        """What a careless script or another site sends: all of it is refused, none of it may stay behind."""
        pick = self.rnd.randrange(9)
        if pick == 0:
            self.ask("POST", "/api/v1/plugins/lamps/plan", raw=b'{"action": NaN', headers={"Content-Type": "application/json"})
        elif pick == 1:
            self.ask("POST", "/api/v1/plugins/lamps/plan", raw=b"action=create", headers={"Content-Type": "text/plain"})
        elif pick == 2:
            self.ask("POST", "/api/v1/plugins/lamps/plan", {"action": "create"}, origin=False)
        elif pick == 3:
            self.ask("POST", "/api/v1/plugins/lamps/apply", {"plan": {}}, headers={"Origin": "https://elsewhere.example"}, origin=False)
        elif pick == 4:
            self.ask("PUT", "/api/v1/settings/tags", raw=b"x" * 1_000_100, headers={"Content-Type": "application/json"})
        elif pick == 5:
            self.ask("GET", "/api/v1/plugins/lamps/pages/lamps?q=" + "a" * 9_000)
        elif pick == 6:
            self.ask("GET", "/api/v1/me", cookie=False)
            self.ask("GET", "/api/v1/plugins", headers={"Cookie": "tw_console=v1." + secrets.token_urlsafe(60) + ".x"}, cookie=False)
        elif pick == 7:
            self.ask("POST", "/api/v1/plugins/" + secrets.token_hex(8) + "/plan", {"action": "create"},
                     headers={"X-Tidewater-Once": secrets.token_hex(12)})
            self.ask("DELETE", "/api/v1/me")
        else:
            self.broken_connection()

    def broken_connection(self) -> None:
        """Bytes that are no request, and a request that stops half-way: the connection is the console's to close."""
        try:
            with socket.create_connection(("127.0.0.1", self.c.port), timeout=5) as s:
                if self.rnd.random() < 0.5:
                    s.sendall(b"\x16\x03\x01 not a web request\r\n\r\n")
                    s.settimeout(5)
                    s.recv(4096)
                else:
                    s.sendall(b"POST /api/v1/plugins/lamps/plan HTTP/1.1\r\nHost: " + self.host.encode()
                              + b"\r\nContent-Type: application/json\r\nContent-Length: 500\r\n\r\n{\"action\":")
        except OSError:
            pass
        self.count(-1)

    MIX = (("read_home", 22), ("read_page", 30), ("web_app", 10), ("change_lamp", 8), ("chat", 5), ("answer_need", 3),
           ("save_settings", 4), ("sign_in_again", 4), ("new_tab", 5), ("refused", 9))

    def one(self) -> None:
        """One thing from the mix, signed in first when needed."""
        names, weights = zip(*self.mix)
        if not self.cookie:
            self.sign_in()
        getattr(self, self.rnd.choices(names, weights)[0])()


def run(requests: int, people: int = 8, samples: int = 20, seed: int = 7, quiet: bool = False,
        work: Path | None = None, env_more: dict[str, str] | None = None, only: tuple[str, ...] = (),
        warm_up: int = 0, memory: bool = True) -> dict[str, Any]:
    """Send about that many requests and report: {"rows": [...], "faults": [...], "by_status": {...}}.
    only: names from Person.MIX, to send just those kinds (to find which one something grows with).
    warm_up: requests sent before memory is measured (0: the first fifth). The console's memory climbs while
    Python's and the C library's allocators settle; what it keeps is level from 20,000 requests on (KEPT_BLOCKS).
    memory=False judges threads, files, temporary files and the log only (a short run is all warm-up)."""
    own = work is None
    work = Path(tempfile.mkdtemp(prefix="tidewater-console-long-run-")) if work is None else work
    console = Console(work, env_more)
    rows: list[dict[str, int]] = []
    try:
        folk = [Person(console, seed * 1000 + i, only) for i in range(people)]
        stop = threading.Event()
        failed: list[BaseException] = []

        def work_loop(p: Person, upto: int) -> None:
            try:
                while p.sent < upto and not stop.is_set():
                    p.one()
            except BaseException as e:  # noqa: BLE001 - said at the end, never a silent short run
                failed.append(e)
                stop.set()

        if not quiet:
            print(f"{'requests':>9} {'memory KB':>10} {'blocks':>8} {'C KB':>7} {'threads':>8} {'files':>6} {'temp':>5} {'log bytes':>10}")
        for n in range(1, samples + 1):
            upto = requests * n // samples // people + 1
            threads = [threading.Thread(target=work_loop, args=(p, upto)) for p in folk]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            if failed:
                raise failed[0]
            if console.proc.poll() is not None:
                raise RuntimeError("the console stopped during the run:\n" + console.log.read_text(errors="replace")[-2000:])
            for p in folk:
                p.hang_up()  # a sample is taken with every connection closed and every request answered
            time.sleep(0.5)
            row = {"requests": sum(p.sent for p in folk), **console.sample()}
            rows.append(row)
            if not quiet:
                print(f"{row['requests']:>9} {row['rss_kb']:>10} {row['blocks']:>8} {row['c_kb']:>7} {row['threads']:>8} {row['files']:>6} {row['temp']:>5} {row['log_bytes']:>10}",
                      flush=True)
        by_status: dict[int, int] = {}
        for p in folk:
            for k, v in p.by_status.items():
                by_status[k] = by_status.get(k, 0) + v
        log_text = console.log.read_text(errors="replace")
    finally:
        console.stop()
        if own:
            shutil.rmtree(work, ignore_errors=True)
    return {"rows": rows, "faults": faults(rows, by_status, log_text, warm_up, memory), "by_status": by_status}


def faults(rows: list[dict[str, int]], by_status: dict[int, int], log_text: str, warm_up: int = 0,
           memory: bool = True) -> list[str]:
    """Why the run was not flat, in plain words; empty when it was. From the end of the warm-up (the first fifth, or
    the first row past warm_up requests) to the end. memory=False leaves the memory out."""
    warm, last = rows[max(0, len(rows) // 5 - 1)], rows[-1]
    if warm_up:
        warm = next((r for r in rows if r["requests"] >= warm_up), last)
    out = []
    sent = last["requests"] - warm["requests"]
    grew, most = last["rss_kb"] - warm["rss_kb"], RSS_KB + sent * RSS_BYTES_A_REQUEST // 1024
    if memory:
        for key, limit, words in (("blocks", KEPT_BLOCKS, "blocks of memory for Python's objects"),
                                  ("c_kb", KEPT_C_KB, "KB from the C library")):
            more = last.get(key, 0) - warm.get(key, 0)
            if more > limit:
                out.append(f"the console keeps {more} more {words} than after the warm-up (at most {limit}): a leak")
    if memory and grew > most:
        out.append(f"memory grew by {grew} KB after the warm-up ({warm['rss_kb']} to {last['rss_kb']} KB; at most {most})")
    if last["threads"] > max(warm["threads"], THREADS):
        out.append(f"threads grew from {warm['threads']} to {last['threads']} after the warm-up (at most {THREADS})")
    for key, word in (("files", "open files"), ("temp", "temporary files")):
        if last[key] > warm[key]:
            out.append(f"{word} grew from {warm[key]} to {last[key]} after the warm-up")
    a_line = (last["log_bytes"] - warm["log_bytes"]) / max(1, sent)
    if a_line > LOG_LINE:
        out.append(f"the log grew by {a_line:.0f} bytes a request (at most {LOG_LINE}: one line each)")
    if "Traceback" in log_text:
        out.append("the log holds a stack trace")
    if by_status.get(500):
        out.append(f"{by_status[500]} requests were answered 500")
    if by_status.get(0, 0) > last["requests"] // 100:
        out.append(f"{by_status[0]} requests got no answer")
    return out


def main() -> int:
    if sys.argv[1:2] == [SERVE]:
        serve_counted(Path(sys.argv[2]))
        return 0
    ap = argparse.ArgumentParser(description="The console under many mixed requests: does anything grow?")
    ap.add_argument("--requests", type=int, default=100_000)
    ap.add_argument("--people", type=int, default=8, help="browsers at once")
    ap.add_argument("--samples", type=int, default=20)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--quiet", action="store_true")
    ap.add_argument("--warm-up", type=int, default=25_000, help="requests before memory is measured")
    ap.add_argument("--only", default="", help="just these kinds of request, comma-separated: " + ", ".join(m[0] for m in Person.MIX))
    a = ap.parse_args()
    started = time.monotonic()
    got = run(a.requests, a.people, a.samples, a.seed, a.quiet, only=tuple(x for x in a.only.split(",") if x),
              warm_up=a.warm_up)
    print("answers by status (0: none, -1: a broken connection sent on purpose):",
          ", ".join(f"{k}: {v}" for k, v in sorted(got["by_status"].items())))
    print(f"{got['rows'][-1]['requests']} requests in {time.monotonic() - started:.0f} s")
    for f in got["faults"]:
        print("NOT FLAT:", f)
    if not got["faults"]:
        print("flat: memory, threads, open files, temporary files and the log (one line a request)")
    return 1 if got["faults"] else 0


if __name__ == "__main__":
    sys.exit(main())
