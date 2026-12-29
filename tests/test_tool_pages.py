"""The page of a tool before it is installed (tidewater_console/tool_pages.py): from the package list, with pictures that are checked.
Offline: made-up tools, apt's answers written here, and a stand-in for the place the pictures come from."""

from __future__ import annotations

import hashlib
import json
import struct
import threading
import zlib
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from test_tool_install import world  # noqa: F401 - the console with the stand-in helper
from tidewater_console import apt, tool_pages, tool_ready
from tidewater_toolkit.tool_page import MAX_PICTURE, PNG

SOURCES = ("Types: deb\nURIs: https://apt.example.test/\nSuites: stable\nComponents: main\n"
           "Signed-By: /usr/share/keyrings/tidewater-archive-keyring.gpg\n")


def png(width=4, height=3) -> bytes:
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))  # noqa: E731
    rows = zlib.compress((b"\0" + b"\x12\x30\x5e" * width) * height)
    return PNG + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", rows) + chunk(b"IEND", b"")


def field(version="1.0-1", package="tidewater-kite", pictures=(png(),), **change) -> str:
    return json.dumps({"v": 1, "name": "Tidewater for Kites", "title": "Fly them all", "lead": "It’s made up.", "color": "#12305e",
                       "shots": [{"label": f"Picture {n}", "alt": "Kites", "path": f"pages/{package}/{version}/kite-{n}.png", "width": 4, "height": 3,
                                  "sha256": hashlib.sha256(data).hexdigest()} for n, data in enumerate(pictures)],
                       "groups": [{"title": "Fly", "features": [{"title": "Look", "text": "Up.", "level": "View"}]}],
                       "levels": [{"title": "View", "text": "It only looks."}], "which": "Only yours."} | change)


class Computer:
    """apt's package list, the sources file and the place the pictures come from, all made up."""

    def __init__(self, tmp_path, monkeypatch) -> None:
        self.places, self.folder = apt.Places.under(tmp_path / "root"), tmp_path / "state"
        for path in (self.places.sources, self.places.stamp):
            path.parent.mkdir(parents=True)
        self.places.lists.mkdir(parents=True)
        self.places.sources.write_text(SOURCES)
        self.fields, self.asked, self.got = {"tidewater-kite": ("1.0-1", field())}, [], []
        self.files = {"https://apt.example.test/pages/tidewater-kite/1.0-1/kite-0.png": png()}
        monkeypatch.setattr(apt, "ask", self.ask)
        monkeypatch.setattr(tool_pages, "repository", lambda: apt.address(self.places))
        self.start()

    def ask(self, *args) -> str:
        self.asked.append(args)
        return "\n".join(f"Package: {p}\nVersion: {v}\nDescription: made up\n more\n" + (f"Tidewater-Page: {f}\n" if f else "")
                         for p, (v, f) in self.fields.items() if p in args)

    def get(self, url):
        self.got.append(url)
        return self.files.get(url)

    def start(self) -> None:
        entries = [{"id": i, "ids": [i, i + "s"], "apt": f"tidewater-{i}"} for i in ("kite", "boat")] + [{"id": "plain", "ids": ["plain"], "apt": ""}]
        self.pages = tool_pages.ToolPages(lambda: entries, True, self.folder, self.places, self.get)

    def update(self, **fields) -> None:
        """What `apt update` does."""
        self.fields = {f"tidewater-{k}": v for k, v in fields.items()}
        self.places.stamp.write_text(str(len(self.asked)))
        (self.places.lists / f"list-{len(self.asked)}").touch()

    def shows(self) -> list[str]:
        return [f.name for f in (self.folder / "tool-pages").glob("*.png")]


@pytest.fixture()
def computer(tmp_path, monkeypatch):
    return Computer(tmp_path, monkeypatch)


SHA = hashlib.sha256(png()).hexdigest()


def test_the_page_comes_from_the_package_list_and_is_asked_once(computer):
    got = computer.pages.view("kites")
    assert got["state"] == "ready" and got["page"]["lead"] == "It’s made up."
    assert got["page"]["shots"] == [{"label": "Picture 0", "alt": "Kites", "width": 4, "height": 3, "src": f"/api/v1/tool-pages/kites/{SHA}.png"}]
    assert computer.pages.view("kite")["state"] == "ready"
    assert computer.asked == [("apt-cache", "show", "--no-all-versions", "tidewater-boat", "tidewater-kite")]
    assert computer.got == []   # the pictures only once the page's own browser asks


def test_another_package_list_is_read_and_the_old_pictures_go(computer):
    assert computer.pages.picture("kite", SHA) == png() and computer.shows() == [f"{SHA}.png"]
    new = png(5)
    computer.update(kite=("1.0-2", field("1.0-2", pictures=(), title="Newer")))
    assert computer.pages.view("kite")["page"]["title"] == "Newer" and computer.shows() == []
    computer.update(kite=("1.0-3", field("1.0-3", pictures=(new,))))   # its size is not the one the page names
    assert computer.pages.picture("kite", hashlib.sha256(new).hexdigest()) is None
    assert computer.pages.picture("kite", SHA) is None
    computer.update(kite=("1.0-4", ""))
    assert computer.pages.view("kite") == {"state": "none"}


def test_without_a_list_the_last_good_page_and_pictures_stay(computer):
    computer.pages.picture("kite", SHA)
    computer.update()
    assert computer.pages.view("kite")["state"] == "ready"
    computer.start()   # the console starts again, still without a list
    computer.files.clear()
    assert computer.pages.view("kite")["state"] == "ready" and computer.pages.picture("kite", SHA) == png()
    assert len(computer.got) == 1


def test_never_read_and_not_in_the_list_are_two_things(computer, monkeypatch):
    computer.update()
    assert computer.pages.view("kite") == {"state": "unread"}
    monkeypatch.setattr(tool_ready, "missing", lambda packages: set(packages))   # the list is there, without this tool
    assert computer.pages.view("kite") == {"state": "none"}
    assert computer.pages.view("plain") == computer.pages.view("nothing") == {"state": "none"}


@pytest.mark.parametrize("wrong", [field("1.0-2"), field(color="#ffffff"), field(v=2), field(lead="<b>x</b>"), "{", "[]"])
def test_a_wrong_field_is_not_used(computer, wrong):
    computer.update(kite=("1.0-1", wrong))
    assert computer.pages.view("kite") == {"state": "none"}


def test_a_picture_that_is_wrong_or_missing_is_left_out_and_not_asked_for_at_once_again(computer):
    [url] = computer.files
    computer.files[url] = png()[:-1] + b"x"
    assert computer.pages.picture("kite", SHA) is None is computer.pages.picture("kite", SHA)
    assert computer.got == [url] and computer.shows() == []
    computer.pages.failed.clear()
    computer.files[url] = png()
    assert computer.pages.picture("kite", SHA) == png()
    (computer.folder / "tool-pages" / f"{SHA}.png").write_bytes(b"changed on the disk")
    assert computer.pages.picture("kite", SHA) == png() and len(computer.got) == 3


def test_no_address_no_picture(computer):
    computer.places.sources.write_text(SOURCES + "# changed by hand\n")
    assert computer.pages.picture("kite", SHA) is None and computer.got == []


def test_a_console_not_from_apt_asks_nothing(computer):
    computer.pages.on = False
    assert computer.pages.view("kite") == {"state": "none"} and computer.pages.picture("kite", SHA) is None and computer.asked == []


def test_a_fetch_follows_no_redirect_and_stops_at_the_limit(monkeypatch):
    class Place(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            status, body = {"/good.png": (200, png()), "/big.png": (200, b"x" * (MAX_PICTURE + 1)), "/moved.png": (302, b"")}.get(self.path, (404, b""))
            self.send_response(status)
            if status == 302:
                self.send_header("Location", "/good.png")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass
    monkeypatch.setenv("http_proxy", "http://127.0.0.1:9")
    server = HTTPServer(("127.0.0.1", 0), Place)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    at = f"http://127.0.0.1:{server.server_port}"
    try:
        assert tool_pages.fetch(f"{at}/good.png") == png()
        assert [tool_pages.fetch(f"{at}/{n}.png") for n in ("big", "moved", "gone")] == [None] * 3
    finally:
        server.shutdown()
        server.server_close()
    assert tool_pages.fetch(f"{at}/good.png") is None


def test_only_an_admin_gets_it_and_a_picture_is_a_picture(world, computer):  # noqa: F811
    at = "/api/v1/tool-pages/kite"
    world.app.state.tool_pages.__dict__.update(computer.pages.__dict__)
    c = world.make_owner()
    assert c.get(at).json()["page"]["name"] == "Tidewater for Kites"
    r = c.get(f"{at}/{SHA}.png")
    assert r.content == png() and r.headers["content-type"] == "image/png" and r.headers["x-content-type-options"] == "nosniff"
    assert "img-src 'self'" in r.headers["content-security-policy"]
    assert [c.get(f"{at}/{n}").status_code for n in ("x.png", f"{'0' * 64}.png")] == [404, 404]
    c.cookies.clear()
    assert [c.get(a).status_code for a in (at, f"{at}/{SHA}.png")] == [401, 401]
