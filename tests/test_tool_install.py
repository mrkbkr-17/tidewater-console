"""The console's server side of installing the chosen tools (tidewater_console/tool_install/): who may ask, what is asked of
the helper, what the page is told, and what the log says. Offline: a stand-in helper (stand_in_installer.py), made-up people."""

from __future__ import annotations

import json
import logging
import time

import pytest

from stand_in_installer import Everything, StandIn, line
from test_signin_choice import World
from tidewater_console import apt, catalog
from tidewater_console.app import create_app
from tidewater_console.firstrun import kdf
from tidewater_console.settings import load
from tidewater_console.tool_facts.shipped import TOOLS
from tidewater_console.tool_install import api, link, state

AT = "/api/v1/setup/tool-install"
NAMES = {"s3": "Amazon S3", "ec2": "Amazon EC2", "redshift": "Amazon Redshift", "ledger": "Ledger", "athena": "Amazon Athena",
         "rds": "Amazon RDS", "lambda": "AWS Lambda", "glue": "AWS Glue", "cloudtrail": "AWS CloudTrail", "bedrock": "Amazon Bedrock"}
LINES = {t["id"]: t["page"]["line"] for t in catalog.load() if t["page"]}
OFF = {"here": False, "running": False,
       "tools": [{"id": i, "name": n, "package": f"tidewater-{i}", "line": LINES[i], "state": "available", "reason": None, "detail": ""} for i, n in NAMES.items()]}


class Setup(World):
    """A console with nothing plugged in and the stand-in helper beside it."""

    def __init__(self, tmp_path, **env: str) -> None:
        self.helper = StandIn(tmp_path / "helper")
        super().__init__(tmp_path, TIDEWATER_CONSOLE_TOOL_INSTALL_SOCKET=self.helper.socket_path,
                         TIDEWATER_CONSOLE_TOOL_INSTALL_STATE_FILE=str(self.helper.state_file), **env)
        (self.plugins / "buckets.json").unlink()
        self.start()

    def start(self) -> None:
        super().start()
        self.app.state.tool_install.look = 0.02
        self.app.state.setup_choices = Everything()


@pytest.fixture()
def world(tmp_path, monkeypatch, caplog):
    monkeypatch.setattr(kdf, "N", 2 ** 10)
    caplog.set_level(logging.INFO, logger="tidewater_console")
    w = Setup(tmp_path)
    monkeypatch.setattr(apt, "installed_versions", w.helper.installed_versions)
    yield w
    w.helper.close()


def s3(answer) -> dict:
    return answer.json()["tools"][0]


def until(true, seconds: float = 5.0) -> None:
    end = time.monotonic() + seconds
    while not true():
        assert time.monotonic() < end, "it did not come"
        time.sleep(0.01)


def lines(caplog) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.getMessage().startswith("tool install")]


# ------------------------------------------------------------------ the way through


def test_right_after_the_admin_account_a_tool_is_installed(world, caplog):
    c = world.make_owner()
    assert c.get(AT).json() == OFF | {"here": True}
    world.helper.go.clear()
    r = c.post(AT, json={"tools": ["s3"]})
    assert r.status_code == 202 and r.json()["running"] is True and s3(r)["state"] in ("waiting", "installing")
    assert world.helper.requests() == [{"v": 1, "action": "install", "tools": ["s3"]}]
    r = c.post(AT, json={"tools": ["s3"]})
    assert r.status_code == 409 and r.json()["why"] == "busy"
    world.helper.go.set()
    until(lambda: not c.get(AT).json()["running"])
    assert s3(c.get(AT)) == OFF["tools"][0] | {"state": "installed"}
    until(lambda: "tool install: s3: installed" in lines(caplog))
    assert "tool install: owner asked for install s3: the helper began" in lines(caplog)


def test_the_helper_the_server_and_the_choices_have_the_same_tools():
    from test_install_helper import H
    assert tuple(H.TOOLS) == api.HELPED and H.TOOLS == {t["id"]: t["apt"] for t in catalog.load() if t["apt"]}
    # A tool whose switches are off is known to the helper, and offered by nobody.
    assert [t["id"] for t in api.offered(catalog.load())] == [t["id"] for t in TOOLS] == [t for t in H.TOOLS if catalog.is_offered(t)]


def test_costs_is_installed_alone(world):
    c = world.make_owner()
    assert c.post(AT, json={"tools": ["ledger"]}).status_code == 202
    until(lambda: not c.get(AT).json()["running"])
    assert world.helper.requests() == [{"v": 1, "action": "install", "tools": ["ledger"]}]
    assert {t["id"]: t["state"] for t in c.get(AT).json()["tools"]}["ledger"] == "installed"


def test_a_failure_says_why_and_try_again_is_the_same_request(world, caplog):
    c = world.make_owner()
    world.helper.fail["s3"] = ("no_connection", "\x1b[31mErr\x1b[0m https://sam:made-up" + "@" + "apt.example.test\x07 " + "x" * 700 + " end")
    c.post(AT, json={"tools": ["s3"]})
    until(lambda: s3(c.get(AT))["state"] == "failed")
    got = s3(c.get(AT))
    assert got["reason"] == "no_connection" and len(got["detail"]) <= 600 and got["detail"].endswith(" end")
    until(lambda: "tool install: s3: failed (no_connection)" in lines(caplog))
    assert not any("made-up" in x or "xxx" in x for x in lines(caplog))
    world.helper.fail.clear()
    assert c.post(AT, json={"tools": ["s3"]}).status_code == 202
    until(lambda: s3(c.get(AT))["state"] == "installed")


def test_a_restart_in_the_middle_gives_the_true_state_and_the_log_its_end(world, caplog):
    c = world.make_owner()
    world.helper.go.clear()
    c.post(AT, json={"tools": ["s3"]})
    world.start()
    caplog.clear()
    c = world.by_password()
    assert c.get(AT).json()["running"] is True
    until(lambda: s3(c.get(AT))["state"] == "installing")
    world.helper.go.set()
    until(lambda: s3(c.get(AT))["state"] == "installed")
    until(lambda: "tool install: s3: installed" in lines(caplog))


def test_an_installation_that_runs_at_the_start_is_followed_without_a_page(world, caplog):
    c = world.make_owner()
    world.helper.go.clear()
    c.post(AT, json={"tools": ["s3"]})
    world.start()
    caplog.clear()
    world.app.state.tool_install.resume()   # what the console does when it starts
    world.helper.go.set()
    until(lambda: "tool install: s3: installed" in lines(caplog))


def test_remove(world):
    c = world.make_owner()
    assert c.post(AT + "/remove", json={"tool": "s3"}).status_code == 202 and world.helper.requests() == []   # it is not here
    world.helper.packages["tidewater-s3"] = "0.8.0-1"
    assert s3(c.get(AT))["state"] == "installed"
    assert c.post(AT, json={"tools": ["s3"]}).status_code == 202 and world.helper.requests() == []   # it is here already
    assert c.post(AT + "/remove", json={"tool": "s3"}).status_code == 202
    assert world.helper.requests() == [{"v": 1, "action": "remove", "tools": ["s3"]}]
    until(lambda: s3(c.get(AT))["state"] == "available")


def test_why_a_removal_failed_is_told_until_it_is_tried_again(world):
    c = world.make_owner()
    world.helper.packages["tidewater-s3"] = "0.8.0-1"
    world.helper.fail = {"s3": ("busy", "dpkg: made-up last line")}
    assert c.post(AT + "/remove", json={"tool": "s3"}).status_code == 202
    until(lambda: "not_removed" in s3(c.get(AT)))
    world.helper.tools["s3"] = world.helper.entry("installed")   # the helper's next look says so, as the package is there
    world.helper.save()
    assert s3(c.get(AT)) == OFF["tools"][0] | {"state": "installed", "not_removed": {"reason": "busy", "detail": "dpkg: made-up last line"}}
    assert not world.app.state.tool_install.leaving
    world.helper.fail = {}
    assert "not_removed" not in s3(c.post(AT + "/remove", json={"tool": "s3"}))
    until(lambda: s3(c.get(AT)) == OFF["tools"][0])


def test_while_a_tool_is_removed_the_helper_is_not_made_to_look_again(world):
    c = world.make_owner()
    world.helper.packages["tidewater-s3"] = "0.8.0-1"
    world.helper.go.clear()
    assert s3(c.post(AT + "/remove", json={"tool": "s3"}))["state"] in ("waiting", "removing")
    world.app.state.tool_install.heard = (float("-inf"), "")
    asked = len(world.helper.asked)
    assert c.get(AT).json()["running"] and len(world.helper.asked) == asked
    world.helper.go.set()
    until(lambda: s3(c.get(AT))["state"] == "available")


# ------------------------------------------------------------------ who may ask, and for what


def test_only_an_admin_from_the_consoles_own_page(world):
    before = world.browser()
    assert before.get(AT).status_code == before.post(AT, json={"tools": ["s3"]}).status_code == 401   # no admin account yet
    owner = world.make_owner()
    world.turn_on_aws(owner)
    for c, status in ((world.browser(), 401), (world.by_aws("u-vera", "viewers", let_in=False), 401), (world.by_aws("u-ana", "crew"), 200)):
        assert c.get(AT).status_code == status
        if status != 200:
            assert c.post(AT, json={"tools": ["s3"]}).status_code == status
            assert c.post(AT + "/remove", json={"tool": "s3"}).status_code == status
    for headers in ({"origin": "https://other.test"}, {"sec-fetch-site": "cross-site"}):
        assert owner.post(AT, json={"tools": ["s3"]}, headers=headers).status_code == 403
    assert world.helper.requests() == []


@pytest.mark.parametrize("body", [{}, [], {"tools": []}, {"tools": "s3"}, {"tools": ["s3", "s3"]}, {"tools": ["catalog"]}, {"tools": [1]},
                                  {"tools": [["s3"]]}, {"tools": ["s3"], "more": 1}, {"tools": ["s3;reboot"]}, {"tool": "s3"}])
def test_only_offered_tools_each_once_and_nothing_beside_them(world, body):
    c = world.make_owner()
    assert c.post(AT, json=body).status_code == 422
    assert c.post(AT, content="s3").status_code == 415
    assert c.post(AT + "/remove", json={"tool": ["s3"]}).status_code == 422
    assert world.helper.requests() == []


class Chosen:
    def __init__(self, *ids: str) -> None:
        self.ids = ids

    def confirmed_tools(self):
        return set(self.ids)


class Broken:
    def confirmed_tools(self):
        raise OSError("made up")


@pytest.mark.parametrize("choices", [None, Chosen(), Chosen("ec2"), Broken()])
def test_in_the_first_setup_only_what_was_confirmed(world, choices, caplog):
    c = world.make_owner()
    world.app.state.setup_choices = choices
    r = c.post(AT, json={"tools": ["s3"]})
    assert r.status_code == 409 and r.json()["why"] == "not_confirmed" and world.helper.requests() == []
    assert "tool install: owner asked for install s3: not in a confirmed choice" in lines(caplog)
    world.app.state.setup_choices = Chosen("s3")
    assert c.post(AT, json={"tools": ["s3"]}).status_code == 202


def test_looking_at_the_steps_or_the_sign_in_choice_alone_does_not_end_the_first_setup(world):
    c = world.make_owner()
    world.app.state.setup_choices = Chosen()
    c.get("/api/v1/setup/steps")   # with no tool this marks the steps as through
    assert c.post(AT, json={"tools": ["s3"]}).json()["why"] == "not_confirmed"


def test_after_the_first_setup_nothing_has_to_be_confirmed(world):
    c = world.make_owner()
    world.app.state.setup_choices = None
    c.post("/api/v1/signin-choice", json={"choice": "password"})
    c.get("/api/v1/setup/steps")
    assert c.post(AT, json={"tools": ["s3"]}).status_code == 202


# ------------------------------------------------------------------ no helper, or one that answers nonsense


@pytest.mark.parametrize("answer", [b"hello\n", b"{}\n", b"\xff\n", line({"v": 1, "ok": True, "more": 1}), line({"v": 2, "ok": True}),
                                    line({"v": True, "ok": True}), line({"v": 1, "ok": 1}), line({"v": 1, "ok": False}),
                                    line({"v": 1, "ok": False, "why": "tea"}), line({"v": 1, "ok": True}) * 2, b"[" * 390 + b"\n",
                                    b"x" * 5000, line({"v": 1, "ok": True})[:-1]])
def test_an_answer_that_is_not_the_contracts_is_no_helper(world, answer, caplog):
    c = world.make_owner()
    world.helper.answer = answer
    assert c.get(AT).json() == OFF
    assert c.get(AT).json() == OFF
    assert lines(caplog) == ["tool install: no install helper to use: its answer could not be read"]   # once, not at every look
    r = c.post(AT, json={"tools": ["s3"]})
    assert r.status_code == 503 and r.json()["why"] == "off"


def test_a_silent_helper_is_given_up_and_not_waited_for_at_every_look(world, monkeypatch, caplog):
    assert link.PATIENCE == 3.0
    monkeypatch.setattr(link.ask, "__defaults__", (0.2,))
    monkeypatch.setattr("tidewater_console.tool_install.api.SLOW", 0.1)
    world.helper.answer = b""
    c = world.make_owner()
    assert c.get(AT).json() == OFF and c.get(AT).json() == OFF
    assert len(world.helper.asked) == 1 and lines(caplog) == ["tool install: no install helper to use: it did not answer in time"]


def test_a_helper_that_comes_is_seen_at_the_next_look(world, caplog):
    c = world.make_owner()
    world.helper.on = False
    world.helper.save()
    assert c.get(AT).json() == OFF
    world.helper.on = True
    world.helper.save()
    assert c.get(AT).json()["here"] is True
    assert lines(caplog) == ["tool install: no install helper to use: it is switched off", "tool install: the install helper answers again"]


@pytest.mark.parametrize("why,status", [("busy", 409), ("too_often", 429), ("off", 503), ("refused", 502), ("bad_request", 502)])
def test_the_helpers_no(world, why, status):
    c = world.make_owner()
    assert c.get(AT).json()["here"] is True
    world.helper.why = why
    r = c.post(AT, json={"tools": ["s3"]})
    assert r.status_code == status and r.json()["why"] == why


@pytest.mark.parametrize("text", ["", "[]", "{", '{"v":1}', '{"v":1,"on":1,"running":false,"tools":{}}', '{"v":1,"on":true,"running":false,"tools":[]}',
                                  '{"v":1,"on":true,"running":false,"tools":{"s3":{"state":"fine"}}}', '{"v":1,"on":true,"running":false,"tools":{"s3":[]}}',
                                  " " * (state.MAX_FILE + 1), None])
def test_a_state_file_that_is_not_the_contracts_is_no_helper(world, text):
    c = world.make_owner()
    if text is None:
        world.helper.state_file.unlink()
    else:
        world.helper.state_file.write_text(text)
    assert c.get(AT).json() == OFF


def test_no_link_and_no_folder_is_read_as_the_state_file(tmp_path):
    (tmp_path / "real").write_text("{}")
    (tmp_path / "link").symlink_to(tmp_path / "real")
    for name in ("link", "."):
        with pytest.raises(link.NoHelper):
            state.read(str(tmp_path / name), ["s3"])


# ------------------------------------------------------------------ what is really here wins over the file


@pytest.mark.parametrize("running,told,package,shown,reason", [
    (False, "installed", False, "available", None), (False, "available", True, "installed", None), (False, "failed", True, "installed", None),
    (False, "installing", False, "failed", "stopped"), (False, "waiting", True, "installed", None), (False, "removing", False, "available", None),
    (True, "installing", True, "installing", None), (True, "removing", True, "removing", None)])
def test_what_is_installed_comes_from_dpkg(world, running, told, package, shown, reason):
    c = world.make_owner()
    world.helper.running, world.helper.tools["s3"] = running, world.helper.entry(told, "other" if told == "failed" else None)
    world.helper.save()
    if package:
        world.helper.packages["tidewater-s3"] = "0.8.0-1"
    got = c.get(AT).json()
    assert (got["running"], got["tools"][0]["state"], got["tools"][0]["reason"]) == (running, shown, reason)
    world.helper.running = False
    world.helper.save()


def test_nothing_else_of_the_file_is_passed_on(world):
    c = world.make_owner()
    world.helper.tools["s3"] = {"state": "failed", "reason": "tea", "detail": ["x"], "version": "9", "more": "made-up"}
    world.helper.tools["kites"] = world.helper.entry("installed")
    world.helper.save()
    assert c.get(AT).json() == {"here": True, "running": False, "tools": [OFF["tools"][0] | {"state": "failed", "reason": "other"}, *OFF["tools"][1:]]}


def test_without_a_helper_a_tool_plugged_in_from_a_copy_counts_as_installed(world):
    c = world.make_owner()
    (world.plugins / "s3.json").write_text(json.dumps({"id": "s3", "base_url": "https://s3:21101", "token_file": "/nowhere"}))
    world.helper.on = False
    world.helper.save()
    got = c.get(AT).json()
    assert got["here"] is False and got["tools"][0]["state"] == "installed"   # January's switch: no page, straight on


# ------------------------------------------------------------------ the settings


def test_the_paths_are_fixed_and_can_be_switched_off(tmp_path):
    s = load({})
    assert (s.tool_install_socket, s.tool_install_state_file) == ("/run/tidewater-installer/helper.sock", "/var/lib/tidewater-installer/state.json")
    assert load({"TIDEWATER_CONSOLE_TOOL_INSTALL_SOCKET": "off"}).tool_install_socket == ""


def test_a_sample_asks_no_helper(monkeypatch, tmp_path):
    def never(*a, **k):
        raise AssertionError("a sample asked")
    monkeypatch.setattr(link, "ask", never)
    monkeypatch.setattr(apt, "installed_versions", never)
    # Without it the sample's made-up tools go into the real folder of whoever runs the tests.
    monkeypatch.setenv("TIDEWATER_CONSOLE_PLUGINS_DIR", str(tmp_path / "plugins"))
    app = create_app(load({"TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)}), key=b"k" * 40)
    assert app.state.tool_install.view()["here"] is False


def test_a_request_is_one_line_of_at_most_400_bytes():
    assert link.request("check", []) == b'{"v":1,"action":"check","tools":[]}\n'
    for action, tools in (("reboot", []), ("install", ["x" * 400])):
        with pytest.raises(ValueError):
            link.request(action, tools)
