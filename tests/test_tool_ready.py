"""A tool whose package is not in this computer's package list (tidewater_console/tool_ready.py): "coming", so no button and no command."""

from __future__ import annotations

from stand_in_installer import Everything
from test_tool_install import AT, world  # noqa: F401 - the console with the stand-in helper
from tidewater_console import apt, catalog, tool_ready

LISTED = """tidewater-console:
  Installed: 0.8.0-1
  Candidate: 0.8.0-1
  Version table:
 *** 0.8.0-1 500
        500 https://apt.example.test stable/main amd64 Packages
        100 /var/lib/dpkg/status
tidewater-s3:
  Installed: (none)
  Candidate: 0.8.0-1
  Version table:
     0.8.0-1 500
        500 https://apt.example.test stable/main amd64 Packages
tidewater-ec2:
  Installed: (none)
  Candidate: (none)
  Version table:
     0.33.0-1 -1
        100 /var/lib/dpkg/status
"""
NO_LIST = LISTED.split("tidewater-s3")[0].replace("        500 https://apt.example.test stable/main amd64 Packages\n", "")
FOUR = ("tidewater-s3", "tidewater-ec2", "tidewater-ledger", "tidewater-console")


def test_what_apt_does_not_know():
    assert tool_ready.missing(FOUR, lambda *a: LISTED) == {"tidewater-ec2", "tidewater-ledger"}


def test_without_a_list_of_the_repository_nothing_is_said():
    assert tool_ready.missing(FOUR, lambda *a: NO_LIST) == set() == tool_ready.missing(FOUR, lambda *a: "")


def test_only_reads_and_asks_once_a_minute(monkeypatch):
    asked = []
    monkeypatch.setattr(apt, "ask", lambda *a: asked.append(a) or LISTED)
    r = tool_ready.Ready(catalog.load, True)
    states = {e["id"]: e["state"] for e in r.tools()}
    r.tools()
    assert (states["s3"], states["ec2"], states["ledger"]) == ("available", "coming", "coming")
    assert len(asked) == 1 and asked[0][:2] == ("apt-cache", "policy")


def test_a_release_with_s3_alone_offers_no_other_tool(monkeypatch):
    monkeypatch.setattr(apt, "ask", lambda *a: LISTED)
    states = {e["id"]: e["state"] for e in tool_ready.Ready(catalog.load, True).tools()}
    assert len(states) > 9 and {t for t, state in states.items() if state != "coming"} == {"s3"}


def test_a_console_not_from_apt_asks_nothing(monkeypatch):
    monkeypatch.setattr(apt, "ask", lambda *a: 1 / 0)
    assert tool_ready.Ready(catalog.load, False).tools() == catalog.load()


def test_the_list_and_the_installation_say_the_same(world, monkeypatch):  # noqa: F811
    monkeypatch.setattr(apt, "installed", lambda *a: True)
    monkeypatch.setattr(apt, "version", lambda package: "")
    monkeypatch.setattr(apt, "ask", lambda *a: LISTED)
    world.start()
    world.app.state.setup_choices = Everything()
    c = world.make_owner()
    rows = {t["id"]: t for t in c.get("/api/v1/catalog").json()["tools"]}
    assert rows["s3"]["state"] == "available" and rows["s3"]["steps"][0]["command"] == "sudo apt install tidewater-s3"
    assert rows["ec2"]["state"] == "coming" and not any("apt" in s["command"] for s in rows["ec2"]["steps"])
    assert [t["id"] for t in c.get(AT).json()["tools"]] == ["s3"]
    assert c.post(AT, json={"tools": ["ec2"]}).status_code == 422 and world.helper.requests() == []
