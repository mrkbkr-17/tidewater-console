"""The one key for the fingerprints in the tools' lists of what nobody uses: the same for every tool in a round, in no other call,
and never where a person or a log could see it. Offline: made-up tools and people."""

from __future__ import annotations

import base64
import json
import logging
import stat
from urllib.parse import urlsplit

import pytest

from test_unused import PATH, a_list, world  # noqa: F401  (world is a fixture)
from test_no_role import ask, every_route
from tidewater_console.app import create_app
from tidewater_console.plugins import list_key
from tidewater_console.plugins.client import PERSON_HEADER, Caller
from tidewater_console.plugins.list_key import KEY, KeyTrouble, ListKey
from tidewater_console.settings import load


class Asks:
    """The made-up tools of test_unused, with a Costs whose manifest says list_key. elsewhere: those reached over plain http on
    another machine."""

    def __init__(self, tools, says=True, elsewhere=()):
        self.tools, self.says, self.elsewhere = tools, says, elsewhere

    def __call__(self, method, url, headers, body, timeout, way=None):
        if way is not None:
            headers = way(urlsplit(url).hostname.split(".")[0] not in self.elsewhere)
        status, raw = self.tools(method, url, headers, body, timeout)
        if url == "http://ledger.test/v1/plugin.json" and self.says is not None:
            raw = json.dumps({**json.loads(raw), "list_key": self.says}).encode()
        return status, raw


@pytest.fixture()
def keyed(world, tmp_path):  # noqa: F811
    app, tools, _ = world
    app.state.unused.caller.transport = Asks(tools)
    return app, tools, tmp_path / "state" / list_key.FILE


def claims(headers):
    part = headers[PERSON_HEADER].split(".")[1]
    return json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))


def brought(tools):
    """{(tool, method): the key in its note, or None} on /v1/unused."""
    return {(t, m): claims(h).get("list_key") for t, m, p, h, _ in tools.asked if p == PATH}


def test_every_tool_and_costs_get_the_same_key_in_a_round_and_in_the_next(keyed):
    app, tools, path = keyed
    assert app.state.unused.round() is True
    got = brought(tools)
    assert set(got) == {("ledger", "POST"), ("harbor", "GET"), ("orchard", "GET"), ("quarry", "GET")}
    assert set(got.values()) == {path.read_text().strip()} and KEY.fullmatch(path.read_text().strip())
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    tools.asked.clear()
    app.state.unused.round()
    assert set(brought(tools).values()) == {path.read_text().strip()}


@pytest.mark.parametrize("says", [None, False, "true", 1])
def test_a_costs_that_does_not_ask_for_it_gets_none_and_none_is_made(keyed, says):
    app, tools, path = keyed
    app.state.unused.caller.transport = Asks(tools, says)
    assert app.state.unused.round() is True
    assert len(brought(tools)) == 4 and set(brought(tools).values()) == {None} and not path.exists()


def test_the_lists_go_on_unchanged_from_an_old_tool_beside_a_new_one(keyed):
    app, tools, _ = keyed
    new = {**a_list("orchard"), "key": "0123456789abcdef"}
    tools.says["orchard"] = (200, new)
    assert app.state.unused.round() is True
    assert [x["list"] for x in tools.bodies()[0]["lists"]] == [a_list("harbor"), new]


def test_no_other_call_and_no_answer_to_a_browser_has_it(keyed):
    app, tools, path = keyed
    app.state.unused.round()
    app.state.catalog_lists.round()
    key = path.read_text().strip()
    tools.asked.clear()
    team = app.state.settings.team_role
    for method, _, address in every_route(app):
        for tool in ("harbor", "ledger"):
            r = ask(app, [team], method, address.replace("harbor", tool), **({} if method == "GET" else {"json": {}}))
            assert key not in r.text and key not in str(r.headers), (method, address)
    notes = [claims(h) for _, _, _, h, _ in tools.asked if PERSON_HEADER in h]
    assert len(notes) > 10 and not [n for n in notes if "list_key" in n]


def test_it_is_in_no_log_line_also_when_a_tool_repeats_it(keyed, caplog):
    app, tools, path = keyed
    with caplog.at_level(logging.DEBUG):
        app.state.unused.round()
        key = path.read_text().strip()
        tools.says["ledger"] = (200, {"status": "done", "refused": {"harbor": f"made with {key}"}})
        app.state.unused.round()
        tools.says["ledger"] = (400, {"message": f"the key {key} is damaged"})
        assert app.state.unused.round() is False
    assert "did not take harbor's list" in caplog.text and key not in caplog.text


def test_when_it_is_lost_a_new_one_goes_to_every_tool(keyed):
    app, tools, path = keyed
    app.state.unused.round()
    old = path.read_text().strip()
    path.unlink()
    tools.asked.clear()
    assert app.state.unused.round() is True
    new = path.read_text().strip()
    assert new != old and set(brought(tools).values()) == {new}


@pytest.mark.parametrize("inside", [
    b"", b"short", b"one-letter-too-many-in-a-made-up-damaged-key", b"a-made-up-damaged-key-with-an-odd-letter-!!", b"\xff\xfe", b"k" * 5000])
def test_a_damaged_file_gives_a_new_key_and_the_log_says_so_without_it(tmp_path, inside, caplog):
    path = tmp_path / list_key.FILE
    path.write_bytes(inside)
    path.chmod(0o600)
    key = ListKey(tmp_path)()
    assert KEY.fullmatch(key) and path.read_text().strip() == key and ListKey(tmp_path)() == key
    assert "a new one was made" in caplog.text and key not in caplog.text


def test_one_that_others_could_read_is_replaced(tmp_path):
    first = ListKey(tmp_path)()
    (tmp_path / list_key.FILE).chmod(0o644)
    second = ListKey(tmp_path)()
    assert second != first and stat.S_IMODE((tmp_path / list_key.FILE).stat().st_mode) == 0o600


def test_no_key_no_lists_rather_than_lists_with_plain_fingerprints(keyed, caplog):
    app, tools, path = keyed
    path.mkdir(parents=True)  # nothing can be read or put there
    with pytest.raises(KeyTrouble):
        ListKey(path.parent)()
    assert app.state.unused.round() is False and app.state.unused.round() is False
    assert tools.unused() == [] and caplog.text.count("no list is asked for") == 1
    path.rmdir()
    assert app.state.unused.round() is True and None not in brought(tools).values()


def test_the_sample_has_none(tmp_path):
    settings = load({"TIDEWATER_CONSOLE_MODE": "sample", "TIDEWATER_CONSOLE_STATE_DIR": str(tmp_path / "state"),
                     "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    assert settings.sample
    app = create_app(settings, key=b"n" * 40, folder=None, caller=Caller(lambda *a, **k: pytest.fail("a tool was called"), timeout=1))
    assert app.state.unused.list_key is None and app.state.catalog_lists.list_key is None
