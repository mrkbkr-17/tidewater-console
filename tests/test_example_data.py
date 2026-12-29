"""The example page is left out of the first release (kept in web/later/example), and the server never had an example mode.

So the server has
no example mode: no route, no setting, no made-up person, and the sign-in and the gate before setup are as they were.
Offline: the owner sign-in is a stand-in, and the web app is one made-up file.
"""

from __future__ import annotations

import datetime
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeClock, FakeIdP
from tidewater_console import session, settings as settings_module
from tidewater_console.app import create_app
from tidewater_console.settings import load
from tidewater_console.tool_steps import api as steps_api

KEY = b"k" * 40
PAGE = "/app/example"


class Owner:
    def __init__(self, phase: str) -> None:
        self.now = phase

    def phase(self) -> str:
        return self.now

    def is_owner(self, person: dict[str, Any]) -> bool:
        return person.get("id") == "owner"


@pytest.fixture()
def console(tmp_path):
    idp = FakeIdP(FakeClock(datetime.datetime.now(datetime.timezone.utc).replace(microsecond=0)))
    web = tmp_path / "web"
    web.mkdir()
    (web / "index.html").write_text("<html>the web app</html>")
    (tmp_path / "plugins.d").mkdir()
    owner = Owner("ready")
    app = create_app(load({**idp.env(), "TIDEWATER_CONSOLE_WEB_DIR": str(web), "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "data")}), key=KEY, folder=tmp_path / "plugins.d", owner=owner)
    return app, TestClient(app, base_url="https://console.test"), owner


@pytest.mark.parametrize("phase", ["setup-code", "owner"])
def test_before_the_owner_exists_the_example_is_not_open(console, phase):
    app, c, owner = console
    owner.now = phase
    assert not steps_api.is_open(PAGE)
    for path in (PAGE, PAGE + "/", PAGE + "?x=1"):
        r = c.get(path, follow_redirects=False)
        assert r.status_code == 307 and r.headers["location"] == "/signin/setup", path
        assert "web app" not in r.text


def test_the_page_is_only_the_web_apps_file_and_the_console_answers_nobody_who_is_not_signed_in(console):
    app, c, _ = console
    r = c.get(PAGE, follow_redirects=False)
    assert r.status_code == 200 and r.text == "<html>the web app</html>"   # the same file as every page: nothing of anyone's
    assert "session" not in r.headers.get("set-cookie", "").lower()          # opening it signs nobody in
    assert not c.cookies
    for path in ("/api/v1/me", "/api/v1/plugins", "/api/v1/catalog"):
        assert c.get(path).status_code == 401, path
    assert c.get("/api/v1/setup/steps").status_code == 401
    assert c.get("/signin/sample/people").status_code == 404                  # nor made-up people to pick from
    assert c.get("/api/v1/me").status_code == 401                             # still nobody


def test_the_server_has_no_example_mode(console):
    app, c, _ = console
    paths = [getattr(r, "path", "") for r in app.routes]
    assert paths and not [p for p in paths if "example" in p.lower() or "demo" in p.lower()]
    assert settings_module.MODES == ("sample", "live")
    assert app.state.settings.mode == "live" and not app.state.settings.sample
    names = Path(settings_module.__file__).read_text().lower()
    assert "tidewater_console_example" not in names and "tidewater_console_demo" not in names
    # Signed in, the page is still the same file, and the console is the same live console.
    c.cookies.set(session.COOKIE, app.state.sessions.issue("owner", "Owner", [], 600, ["console-admins"]))
    assert c.get(PAGE).text == "<html>the web app</html>"
    me = c.get("/api/v1/me").json()
    assert me["sample"] is False and me["person"]["id"] == "owner"
