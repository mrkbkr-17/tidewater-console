"""The owner's sign-in page after an update (release 10 follow-up): sign-ins are kept in the console's memory, so an
update signs everyone out. A browser that was signed in before it is told so in one line; nobody else is."""
from __future__ import annotations

import json

from fastapi.testclient import TestClient

from test_first_run import BASE, KEY, PASSWORD, make_owner, quick_hashes, same_umask, world  # noqa: F401
from tidewater_console import __version__, session
from tidewater_console.app import create_app
from tidewater_console.firstrun.web import UPDATED_WORDS

SAID = UPDATED_WORDS.split(",")[0]


def signed_in(world) -> str:
    make_owner(world)
    c = world["client"]
    c.post("/signin/local", data={"name": "Sam Rivera", "password": PASSWORD}, follow_redirects=False)
    cookie = c.cookies.get(session.COOKIE)
    assert cookie
    return cookie


def restart(world, version: str | None):
    """The console starts again on the same state folder and key; version: the one the state folder says ran last
    (None: no such file, as a console from before it left)."""
    path = world["folder"] / "version.json"
    if version is None:
        path.unlink(missing_ok=True)
    else:
        path.write_text(json.dumps({"version": version}))
        path.chmod(0o600)
    world["clock"].move(30)
    app = create_app(world["settings"], key=KEY, folder=None, clock=world["clock"])
    return app, TestClient(app, base_url=BASE)


def page(client, cookie: str | None) -> str:
    if cookie:
        client.cookies.set(session.COOKIE, cookie)
    r = client.get("/signin/local")
    assert r.status_code == 200
    return r.text


def test_signed_in_before_an_update_is_told_why(world):
    cookie = signed_in(world)
    app, client = restart(world, "0.0.1-old")
    assert app.state.first_run.updated
    assert SAID in page(client, cookie)
    assert json.loads((world["folder"] / "version.json").read_text()) == {"version": __version__}


def test_an_update_from_a_console_that_kept_no_version_counts(world):
    cookie = signed_in(world)
    _, client = restart(world, None)
    assert SAID in page(client, cookie)


def test_a_plain_restart_says_nothing(world):
    cookie = signed_in(world)
    _, client = restart(world, __version__)
    assert SAID not in page(client, cookie)


def test_no_sign_in_or_a_new_one_says_nothing(world):
    cookie = signed_in(world)
    _, client = restart(world, "0.0.1-old")
    assert SAID not in page(client, None)
    assert SAID not in page(client, "v1.not.signed")
    client.cookies.clear()
    client.post("/signin/local", data={"name": "Sam Rivera", "password": PASSWORD}, follow_redirects=False)
    fresh = client.cookies.get(session.COOKIE)
    assert fresh and fresh != cookie and SAID not in page(client, fresh)


def test_a_fresh_install_is_not_an_update(tmp_path):
    from test_first_run import Clock, env_for
    from tidewater_console.settings import load
    settings = load({**env_for(tmp_path / "state"), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    app = create_app(settings, key=KEY, folder=None, clock=Clock())
    assert not app.state.first_run.updated
    assert json.loads((tmp_path / "state" / "version.json").read_text()) == {"version": __version__}


def test_a_damaged_version_file_leaves_the_line_out(world):
    cookie = signed_in(world)
    path = world["folder"] / "version.json"
    path.write_text("not json"); path.chmod(0o600)
    world["clock"].move(30)
    app = create_app(world["settings"], key=KEY, folder=None, clock=world["clock"])
    assert not app.state.first_run.updated
    assert SAID not in page(TestClient(app, base_url=BASE), cookie)
