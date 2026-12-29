"""Ways past guard.py, tried on every address of the running console: a cookie that was changed, made by somebody else, signed out or run out,
a pass of End user services as a cookie, a sign-in in the wrong place, a cookie that says "admin" itself, a body that can't be read, and the
same on a console that is not set up yet and on the sample. Each has to get what somebody who is not signed in (or has no role) gets.

To compare two versions of the server, run this in each and compare the two files:

    python tests/test_guard_attacks.py > answers.json
"""

from __future__ import annotations

import json
import os
import stat
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable

import pytest
from fastapi.testclient import TestClient

from test_console import sample_console
from test_first_run import env_for
from test_guard_answers import NO_ROLE, Open, said, table
from test_no_role import BASE, KEY
from test_two_groups import ADMINS, USERS
from tidewater_console import session
from tidewater_console.app import create_app
from tidewater_console.firstrun import kdf, state
from tidewater_console.settings import load
from tidewater_console.signin.web import BROWSER

pytestmark = pytest.mark.end_user_services

ROLE = "tidewater_admin"
Answers = dict[str, list[Any]]


def sign_in(app: Any, pid: str = "u-ana", group: str = ADMINS, seconds: int = 600, roles: tuple[str, ...] = ()) -> str:
    """The cookie of a sign-in the console gave out."""
    return app.state.sessions.issue(pid, pid, list(roles), seconds, (group,), session.AwsIdentity(pid, (group,), True))


def changed(app: Any) -> str:
    start, _, signature = sign_in(app).rpartition(".")
    return f"{start}.{'A' if signature[0] != 'A' else 'B'}{signature[1:]}"


def signed_out(app: Any) -> str:
    value = sign_in(app)
    app.state.sessions.end("u-ana")
    return value


def cookie(value: str, name: str = session.COOKIE) -> dict[str, str]:
    return {"cookie": f"{name}={value}"}


# What somebody sends who is not signed in: each has to be worth nothing.
FORGED: dict[str, Callable[[Any], dict[str, str]]] = {
    "a changed signature": lambda app: cookie(changed(app)),
    "the right key, never given out": lambda app: cookie(session.make(KEY, "owner", "Sam", [ROLE], 600)),
    "another key": lambda app: cookie(session.make(b"x" * 40, "owner", "Sam", [ROLE], 600)),
    "signed out": lambda app: cookie(signed_out(app)),
    "run out": lambda app: cookie(sign_in(app, seconds=0)),
    "a pass of End user services as the cookie": lambda app: cookie(app.state.end_user_passes.make(sign_in(app))),
    "a sign-in under another cookie's name": lambda app: cookie(sign_in(app), BROWSER),
    "a sign-in in a header": lambda app: {"authorization": f"Bearer {sign_in(app)}"},
}


def everything(app: Any, headers: Callable[[Any], dict[str, str]], base: str = BASE, body: bytes | None = None) -> Answers:
    """What every address answers to these headers, made anew for each. body: sent in place of one that can be read."""
    out: Answers = {}
    for method, route in table.routes(app):
        sent = {} if method == "GET" else {"json": table.OWN_BODY.get(route, table.BODY)} if body is None else {"content": body}
        more = {"content-type": "application/json"} if body is not None else {}
        c = TestClient(app, base_url=base, follow_redirects=False)
        out[f"{method} {route}"] = said(c.request(method, table.address(route), headers={**headers(app), **more}, **sent))
    return out


def live(folder: Path, kind: type = table.Console) -> Any:
    folder.mkdir()
    return kind(folder).app


def not_set_up(folder: Path) -> Any:
    return create_app(load({**env_for(folder / "state"), "TIDEWATER_CONSOLE_WEB_DIR": str(folder)}), key=KEY, folder=None)


def nobody(app: Any) -> dict[str, str]:
    return {}


def says_admin(app: Any) -> dict[str, str]:
    """Somebody of the group for users, in whose cookie the role for admins stands."""
    return cookie(sign_in(app, "u-uma", USERS, roles=(ROLE,)))


def no_role(app: Any) -> dict[str, str]:
    return cookie(sign_in(app, "u-uma", USERS))


def differ(got: Answers, wanted: Answers) -> dict[str, Any]:
    return {k: (got[k], wanted[k]) for k in wanted if got[k] != wanted[k]}


@pytest.fixture(autouse=True)
def quick_hashes(monkeypatch):
    monkeypatch.setattr(kdf, "N", 2 ** 10)


@pytest.fixture(scope="module")
def refused(tmp_path_factory):
    """What somebody who is not signed in gets."""
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr(kdf, "N", 2 ** 10)
        return everything(live(tmp_path_factory.mktemp("nobody") / "c"), nobody)


@pytest.mark.parametrize("how", FORGED)
def test_a_cookie_that_is_no_sign_in_opens_nothing(tmp_path, refused, how):
    assert differ(everything(live(tmp_path / "c"), FORGED[how]), refused) == {}


@pytest.mark.parametrize("kind", [table.Console, Open], ids=["End user services on", "its door held open"])
def test_a_role_in_the_cookie_of_a_live_console_counts_for_nothing(tmp_path, kind):
    assert differ(everything(live(tmp_path / "a", kind), says_admin), everything(live(tmp_path / "b", kind), no_role)) == {}


@pytest.mark.parametrize("body", [b"{half", b"[1]", b"[" * 100_000, b'{"a": NaN}', b"\xff\xfe"], ids=["half", "a list", "deep", "NaN", "no UTF-8"])
def test_who_asks_comes_before_what_was_sent(tmp_path, refused, body):
    """A body that can't be read tells nobody more than "Sign in first."."""
    got = everything(live(tmp_path / "c"), nobody, body=body)
    asked = {k: v for k, v in refused.items() if v[0] == 401}
    assert len(asked) > 100 and differ(got, asked) == {}
    assert not [k for k, v in got.items() if v[0] >= 500 and refused[k][0] < 500]   # /app/ says 503: no pages are built here


def test_before_the_setup_no_cookie_is_the_admin_account(tmp_path):
    app = not_set_up(tmp_path)
    wanted = everything(app, nobody)
    for headers in (FORGED["the right key, never given out"], lambda a: cookie(sign_in(a, "owner")), lambda a: cookie(sign_in(a, roles=(ROLE,)))):
        assert differ(everything(app, headers), wanted) == {}
    open_ones = {f"{m} {p}" for m, p in table.OPEN} | {"POST /api/v1/setup/help", "GET /api/v1/setup/steps"}   # help beside the setup code; only that setup is to be done
    assert [k for k, v in wanted.items() if k not in open_ones and v[0] < 300] == []


def test_the_sample_takes_only_a_sign_in_it_gave_out(tmp_path):
    c = sample_console(tmp_path)
    base = str(c.base_url)
    wanted = everything(c.app, nobody, base)
    assert differ(everything(c.app, FORGED["the right key, never given out"], base), wanted) == {}
    ours = [k for k in wanted if k.split(" ")[1].startswith("/api/v1/") and tuple(k.split(" ")) not in table.OPEN]
    assert len(ours) > 100 and {k: wanted[k] for k in ours if wanted[k][0] not in (401, 404, 409)} == {}


# --- the files -------------------------------------------------------------------------------------------------------

def test_a_kept_file_is_owner_only_unless_its_writer_says_shared_and_a_planted_link_is_never_followed(tmp_path):
    other, path = tmp_path / "other", tmp_path / "kept.json"
    other.write_text("theirs")
    old = os.umask(0)
    try:
        for mode in (0o600, state.SHARED):
            path.unlink(missing_ok=True)
            path.symlink_to(other)
            assert state.write_bytes(path, b"ours", exclusive=True, mode=mode) is False and other.read_text() == "theirs"
            assert state.write_bytes(path, b"ours", mode=mode) and not path.is_symlink() and other.read_text() == "theirs"
            assert stat.S_IMODE(path.stat().st_mode) == mode and path.read_bytes() == b"ours"
        state.write_bytes(path, b"ours")
        assert stat.S_IMODE(path.stat().st_mode) == 0o600
    finally:
        os.umask(old)
    assert sorted(p.name for p in tmp_path.iterdir()) == ["kept.json", "other"]


def test_only_these_files_are_readable_by_others():
    """A new one has to be looked at first: it may hold no secret, no address and no account number."""
    package = Path(state.__file__).parents[1]
    found = {str(p.relative_to(package)): n for p in package.rglob("*.py") if (n := p.read_text(encoding="utf-8").count("mode=state.SHARED"))}
    assert found == {"firstrun/tls.py": 1,       # the certificate, which every browser is sent (its key is owner-only)
                     "naming_rules.py": 1, "tag_rules.py": 2,  # the rules every tool reads
                     "tags_used.py": 1,          # which tool's tags were copied, and when
                     "update_prefs.py": 1}       # whether and from which line updates come


def main() -> None:
    kdf.N = 2 ** 10
    out: dict[str, Answers] = {}
    with tempfile.TemporaryDirectory() as made:
        folder = Path(made)
        for n, (how, headers) in enumerate({"nobody": nobody, **FORGED, "says admin": says_admin}.items()):
            out[how] = everything(live(folder / f"live-{n}"), headers)
        for n, (how, headers) in enumerate({NO_ROLE: no_role, "says admin": says_admin}.items()):
            out[f"door open, {how}"] = everything(live(folder / f"open-{n}", Open), headers)
        for n, (how, headers) in enumerate({"nobody": nobody, NO_ROLE: no_role}.items()):
            out[f"half a body, {how}"] = everything(live(folder / f"half-{n}", Open), headers, body=b"{half")
        (setup := folder / "setup").mkdir()
        out["not set up"] = everything(not_set_up(setup), lambda a: cookie(sign_in(a, "owner")))
        (sample := folder / "sample").mkdir()
        c = sample_console(sample)
        out["sample, nobody"] = everything(c.app, nobody, str(c.base_url))
    print(json.dumps(out, indent=1, sort_keys=True))


if __name__ == "__main__":
    sys.exit(main())
