"""What the console tells a tool of who asks: "admin" of an admin, and nobody else is sent to it (docs/console-plugins.md, section 5).
Offline: made-up tools and people."""

from __future__ import annotations

import base64
import json

import pytest

from test_people import World, token
from tidewater_console.plugins.client import Caller, PluginError

SEVEN = {"sub", "name", "roles", "team", "aud", "iat", "exp"}
HERE = ("ledger", "garden", "harbor")


@pytest.fixture()
def w(tmp_path):
    made = World(tmp_path)
    t = tmp_path / "costs.token"
    t.write_text(token("ledger"))
    t.chmod(0o600)
    (tmp_path / "plugins.d" / "ledger.json").write_text(json.dumps({"id": "ledger", "base_url": "http://ledger.test", "token_file": str(t)}))
    return made


def note(w, c, tool="ledger"):
    """The note that tool got when this person opened its page."""
    assert c.get(f"/api/v1/plugins/{tool}/pages/all").status_code == 200
    assert w.tool.notes[-1][0] == tool
    return w.tool.last()


def test_every_tool_gets_the_same_note_of_an_admin_ledger_too(w):
    sam = w.person("sam", "console-admins")
    for tool in HERE:
        said = note(w, sam, tool)
        assert set(said) == SEVEN and (said["roles"], said["team"]) == (["admin"], True)


def claims(header):
    part = header.split(".")[1]
    return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))


def signed(caller, tool, tmp_path, **more):
    t = tmp_path / f"{tool}.token"
    t.write_text(token(tool))
    t.chmod(0o600)
    reg = {"id": tool, "base_url": f"http://{tool}.test", "token_file": str(t)}
    caller._call(reg, "GET", "/v1/pages/all", {"id": "ana", "name": "Ana", "roles": []}, None, **more)


@pytest.mark.parametrize("role", ["", "viewer", "editor", "boss"])
def test_somebody_who_is_no_admin_gets_no_note_at_all(tmp_path, role):
    caller = Caller(lambda *a, **k: pytest.fail("the tool was called"), timeout=1)
    caller.tool_role = lambda person, tool: role
    with pytest.raises(PluginError) as e:
        signed(caller, "ledger", tmp_path)
    assert e.value.status == 403
