"""Settings > Updates on an apt install: what apt on this computer says, read from
saved answers of `apt-cache policy` and `dpkg-query` and from a stand-in folder (never the real /etc/apt or /var/lib/apt),
and that such a console makes no call for updates. Made-up versions only."""

from __future__ import annotations

import os
import threading

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import apt, catalog, update_check as U
from tests.test_update_check import ABOUT, GOOD, Clock, Fetch, updates

TEAM = {"id": "a", "name": "Ana Ruiz", "roles": ["tidewater_admin"]}
TOOLS = [("tidewater-s3", "Tidewater for Amazon S3"), ("tidewater-redshift", "Tidewater for Amazon Redshift")]
NOW = 1_800_000_000.0

DPKG = "tidewater-console installed 0.3.0-9\ntidewater-s3 installed 0.8.0-4\n"
POLICY_CURRENT = """tidewater-console:
  Installed: 0.3.0-9
  Candidate: 0.3.0-9
  Version table:
 *** 0.3.0-9 500
        500 https://apt.example.test stable/main amd64 Packages
        100 /var/lib/dpkg/status
tidewater-s3:
  Installed: 0.8.0-4
  Candidate: 0.8.0-4
  Version table:
 *** 0.8.0-4 500
        500 https://apt.example.test stable/main amd64 Packages
        100 /var/lib/dpkg/status
"""
POLICY_NEWER = """tidewater-console:
  Installed: 0.3.0-9
  Candidate: 0.3.1-10
  Version table:
     0.3.1-10 500
        500 https://apt.example.test stable/main amd64 Packages
 *** 0.3.0-9 100
        100 /var/lib/dpkg/status
tidewater-s3:
  Installed: 0.8.0-4
  Candidate: 0.8.1-5
  Version table:
     0.8.1-5 500
        500 https://apt.example.test stable/main amd64 Packages
 *** 0.8.0-4 100
        100 /var/lib/dpkg/status
"""
SOURCES = """Types: deb
URIs: https://apt.example.test
Suites: {suite}
Components: main
Architectures: amd64 arm64
Signed-By: /usr/share/keyrings/tidewater-archive-keyring.gpg
"""


class Apt:
    """apt on a made-up computer: what its two read-only commands answer, and every command it was asked."""

    def __init__(self, dpkg=DPKG, policy=POLICY_CURRENT):
        self.dpkg, self.policy, self.asked = dpkg, policy, []

    def __call__(self, *args):
        self.asked.append(args)
        return {"dpkg-query": self.dpkg, "apt-cache": self.policy}[args[0]]


def computer(tmp_path, *, suite="stable", stamp=NOW - 3600, lists=None, sources=SOURCES, listed="stable"):
    """A stand-in for the computer's apt files under the test's own folder."""
    places = apt.Places.under(tmp_path / "root")
    assert str(tmp_path) in str(places.sources) and str(tmp_path) in str(places.lists)
    places.sources.parent.mkdir(parents=True)
    places.lists.mkdir(parents=True)
    places.stamp.parent.mkdir(parents=True)
    if sources is not None:
        places.sources.write_text(sources.format(suite=suite))
    if stamp is not None:
        places.stamp.write_text("")
        os.utime(places.stamp, (stamp, stamp))
    if lists is not None:
        f = places.lists / f"apt.example.test_dists_{listed}_InRelease"
        f.write_text("")
        os.utime(f, (lists, lists))
    return places


def rows(facts):
    return [(p["name"], p["installed"], p["candidate"], p["newer"]) for p in facts["parts"]]


# ------------------------------------------------------------------ reading apt's answers


def test_everything_current(tmp_path):
    f = apt.facts(TOOLS, "0.3.0", NOW, computer(tmp_path), Apt())
    assert f["state"] == "current"
    assert rows(f) == [("Tidewater console", "0.3.0", "0.3.0", False), ("Tidewater for Amazon S3", "0.8.0", "0.8.0", False)]
    assert (f["refreshed_at"], f["days"], f["channel"], f["source"], f["command"]) == \
        (NOW - 3600, 0, "stable", "apt.example.test", apt.UPDATE)


def test_newer_versions_are_out_and_only_installed_parts_are_listed(tmp_path):
    asked = Apt(policy=POLICY_NEWER)
    f = apt.facts(TOOLS, "0.3.0", NOW, computer(tmp_path, suite="edge"), asked)
    assert f["state"] == "newer" and f["channel"] == "edge"
    assert rows(f) == [("Tidewater console", "0.3.0", "0.3.1", True), ("Tidewater for Amazon S3", "0.8.0", "0.8.1", True)]
    assert "Redshift" not in str(f)   # it has a package, but it is not installed here
    # dpkg is asked of every package Tidewater has; apt only of the installed ones. Both read only, no shell.
    assert asked.asked[0][:2] == ("dpkg-query", "-W") and set(asked.asked[0][4:]) == {"tidewater-console", "tidewater-s3", "tidewater-redshift"}
    assert asked.asked[1] == ("apt-cache", "policy", "tidewater-console", "tidewater-s3")


def test_a_rebuild_of_the_same_version_is_newer(tmp_path):
    f = apt.facts([], "0.3.0", NOW, computer(tmp_path), Apt("tidewater-console installed 0.3.0-9\n",
                  "tidewater-console:\n  Installed: 0.3.0-9\n  Candidate: 0.3.0-10\n"))
    assert f["state"] == "newer" and rows(f) == [("Tidewater console", "0.3.0", "0.3.0", True)]


def test_a_package_apt_does_not_know_is_not_known_never_a_guess(tmp_path):
    policy = POLICY_CURRENT.split("tidewater-s3:")[0]   # apt answers for the console alone
    f = apt.facts(TOOLS, "0.3.0", NOW, computer(tmp_path), Apt(policy=policy))
    assert f["state"] == "unknown"
    assert rows(f) == [("Tidewater console", "0.3.0", "0.3.0", False), ("Tidewater for Amazon S3", "0.8.0", None, False)]
    none = POLICY_CURRENT.replace("Candidate: 0.8.0-4", "Candidate: (none)")
    assert rows(apt.facts(TOOLS, "0.3.0", NOW, computer(tmp_path / "b"), Apt(policy=none)))[1][2] is None


@pytest.mark.parametrize("policy", [
    "", "E: something went wrong\n", "\x00\x01 garbage \xff\n" * 3,
    "tidewater-console:\n  Installed: 0.3.0-9\n",                                   # cut short
    "tidewater-console:\n  Installiert: 0.3.0-9\n  Installationskandidat: 0.3.1-10\n",   # another language
    "tidewater-console:\n  Installed: 0.3.0-9\n  Candidate: 0.3.1-10; rm -rf /\n",
    "tidewater-console:\n Installed: 0.3.0-9\n Candidate: 0.3.1-10\n",              # not apt's own spacing
    "tidewater-console:\n  Installed: 0.2.0-1\n  Candidate: 0.3.1-10\n",            # not the version dpkg has
    "other-package:\n  Installed: 0.3.0-9\n  Candidate: 0.3.1-10\n",
])
def test_garbage_from_apt_is_not_known(tmp_path, policy):
    f = apt.facts([], "0.3.0", NOW, computer(tmp_path), Apt("tidewater-console installed 0.3.0-9\n", policy))
    assert f["state"] == "unknown" and rows(f) == [("Tidewater console", "0.3.0", None, False)]


@pytest.mark.parametrize("dpkg", ["", "dpkg-query: no packages found matching tidewater-console\n",
                                  "tidewater-console half-installed 0.3.0-9\n", "tidewater-console installed\n",
                                  "tidewater-console installed 0.3.0-9 extra\n", "garbage\x00\n"])
def test_garbage_from_dpkg_shows_the_running_console_alone(tmp_path, dpkg):
    asked = Apt(dpkg, POLICY_NEWER)
    f = apt.facts(TOOLS, "0.3.0", NOW, computer(tmp_path), asked)
    assert f["state"] == "unknown" and rows(f) == [("Tidewater console", "0.3.0", None, False)]
    assert [a[0] for a in asked.asked] == ["dpkg-query"]   # nothing installed is known, so apt is not asked


def test_versions_as_people_write_them():
    assert [apt.people(v) for v in ("0.3.0-9", "1:0.3.0-9", "0.3.0", "0.3.0~rc1-2", "2026.12.3")] == \
        ["0.3.0", "0.3.0", "0.3.0", "0.3.0~rc1", "2026.12.3"]
    assert [apt.people(v) for v in ("", "(none)", "v0.3.0", "0.3.0 9", "0." + "1" * 60, "0.3.0-9\n")] == [""] * 6


def test_a_list_older_than_a_week_says_nothing_of_what_is_newest(tmp_path):
    f = apt.facts(TOOLS, "0.3.0", NOW, computer(tmp_path, stamp=NOW - 9 * 86400 - 60), Apt(policy=POLICY_NEWER))
    assert (f["state"], f["days"]) == ("stale", 9)
    assert rows(f) == [("Tidewater console", "0.3.0", None, False), ("Tidewater for Amazon S3", "0.8.0", None, False)]
    week = apt.facts(TOOLS, "0.3.0", NOW, computer(tmp_path / "b", stamp=NOW - 7 * 86400 + 60), Apt(policy=POLICY_NEWER))
    assert (week["state"], week["days"]) == ("newer", 6)


def test_never_refreshed(tmp_path):
    f = apt.facts(TOOLS, "0.3.0", NOW, computer(tmp_path, stamp=None), Apt(policy=POLICY_NEWER))
    assert (f["state"], f["refreshed_at"], f["days"]) == ("never", None, None)
    assert [r[2] for r in rows(f)] == [None, None]


def test_the_refresh_time_is_the_success_stamps_and_nothing_elses(tmp_path):
    """A clean install of build 9: only update-success-stamp moves when `apt update` worked. The list files carry the
    server's Last-Modified, and update-stamp moves on a daily run that failed."""
    places = computer(tmp_path, stamp=NOW - 5000, lists=NOW - 60)   # the list files are newer: not a refresh time
    other = places.stamp.with_name("update-stamp")
    other.write_text("")
    os.utime(other, (NOW - 100, NOW - 100))                         # the daily job ran later: not read either
    assert apt.refreshed(places) == NOW - 5000
    f = apt.facts(TOOLS, "0.3.0", NOW, places, Apt())
    assert (f["state"], f["refreshed_at"], f["days"]) == ("current", NOW - 5000, 0)
    os.utime(places.stamp, (NOW - 9 * 86400, NOW - 9 * 86400))      # the stamp is old, whatever the other files say
    assert apt.facts(TOOLS, "0.3.0", NOW, places, Apt())["state"] == "stale"


def test_without_the_success_stamp_the_time_is_not_known(tmp_path):
    """A computer without Ubuntu's update-notifier-common has no success stamp: never, with the line that looks."""
    places = computer(tmp_path, stamp=None, lists=NOW - 60)         # fresh list files and the other stamp are there
    other = places.stamp.with_name("update-stamp")
    other.write_text("")
    os.utime(other, (NOW - 100, NOW - 100))
    assert apt.refreshed(places) is None
    f = apt.facts(TOOLS, "0.3.0", NOW, places, Apt(policy=POLICY_NEWER))
    assert (f["state"], f["refreshed_at"], f["days"]) == ("never", None, None)
    assert [r[2] for r in rows(f)] == [None, None] and f["command"] == apt.UPDATE
    places.stamp.mkdir()                                            # not a file: not a time
    assert apt.refreshed(places) is None
    assert apt.refreshed(apt.Places.under(tmp_path / "nothing")) is None


def test_an_edge_list_is_told_by_its_files_name_never_by_a_time(tmp_path):
    places = computer(tmp_path, suite="edge", lists=NOW - 60)       # switched, not yet refreshed: only stable's list
    assert apt.listed("stable", places) and not apt.listed("edge", places)
    (places.lists / "apt.example.test_dists_edge_InRelease").write_text("")   # after `apt update`
    assert apt.listed("edge", places)
    assert not apt.listed("nightly", places) and not apt.listed("", places)
    port = computer(tmp_path / "b", sources=SOURCES.replace("apt.example.test", "apt.example.test:8443"))
    assert not apt.listed("edge", port)
    (port.lists / "apt.example.test:8443_dists_edge_InRelease").write_text("")   # apt keeps the port in the name
    assert apt.listed("edge", port)
    other = computer(tmp_path / "c", lists=None)
    for name in ("deb.debian.org_debian_dists_edge_InRelease", "apt.example.test.evil_dists_edge_InRelease",
                 "xapt.example.test_dists_edge_InRelease", "apt.example.test_dists_edge_main_binary-amd64_Packages"):
        (other.lists / name).write_text("")                         # another source, or not the signed list
    (other.lists / "apt.example.test_dists_edge_InRelease").mkdir()  # a folder of that name
    assert not apt.listed("edge", other)
    assert not apt.listed("edge", computer(tmp_path / "d", sources=None, lists=NOW, listed="edge"))   # no source of ours
    assert not apt.listed("edge", apt.Places.under(tmp_path / "nothing"))


def test_the_guides_sources_file_is_six_lines_and_gives_channel_and_host(tmp_path):
    text = SOURCES.format(suite="stable")
    assert text.splitlines() == ["Types: deb", "URIs: https://apt.example.test", "Suites: stable", "Components: main",
                                 "Architectures: amd64 arm64", "Signed-By: /usr/share/keyrings/tidewater-archive-keyring.gpg"]
    assert apt.source(computer(tmp_path)) == ("apt.example.test", "stable")
    assert apt.source(computer(tmp_path / "b", suite="edge")) == ("apt.example.test", "edge")


@pytest.mark.parametrize("text, found", [
    (SOURCES.format(suite="stable"), ("apt.example.test", "stable")),
    (SOURCES.format(suite="edge"), ("apt.example.test", "edge")),
    (SOURCES.format(suite="stable edge"), ("apt.example.test", None)),
    (SOURCES.format(suite="nightly"), ("apt.example.test", None)),
    (SOURCES.format(suite="stable") + "\n" + SOURCES.format(suite="edge"), (None, None)),   # two entries: someone's own edit
    (SOURCES.format(suite="stable").replace("https://apt.example.test", "https://Apt.Example.test:8443/x?y=1"),
     ("apt.example.test", "stable")),                                                       # the host only
    (SOURCES.format(suite="stable").replace("https://apt.example.test", "file:/repo"), (None, "stable")),
    (SOURCES.format(suite="stable").replace("https://apt.example.test", "https://a.test https://b.test"), (None, "stable")),
    (SOURCES.format(suite="stable").replace("https://apt.example.test", "https://[bad"), (None, "stable")),
    ("deb https://apt.example.test stable main\n", (None, None)),
    ("", (None, None)), ("x" * 20_000, (None, None)),
])
def test_where_tidewater_comes_from(tmp_path, text, found):
    assert apt.source(computer(tmp_path, sources=text.replace("{", "{{").replace("}", "}}"))) == found


def test_no_sources_file_or_one_that_cannot_be_read(tmp_path):
    places = computer(tmp_path, sources=None)
    assert apt.source(places) == (None, None)
    places.sources.write_bytes(b"URIs: \xff\xfe\n")
    assert apt.source(places) == (None, None)
    places.sources.unlink()
    places.sources.mkdir()
    assert apt.source(places) == (None, None)
    f = apt.facts(TOOLS, "0.3.0", NOW, places, Apt())
    assert (f["state"], f["channel"], f["source"]) == ("current", None, None)   # the stamp still says when


def test_the_real_places_are_apts_own():
    p = apt.Places()
    assert str(p.sources) == "/etc/apt/sources.list.d/tidewater.sources" and str(p.lists) == "/var/lib/apt/lists"
    assert str(p.stamp) == "/var/lib/apt/periodic/update-success-stamp"


def test_the_update_line_changes_only_tidewater():
    assert apt.UPDATE == "sudo apt update && sudo apt install --only-upgrade 'tidewater*'"


def test_the_tools_that_have_a_package():
    assert catalog.apt_packages(catalog.load()) == [("tidewater-s3", "Tidewater for Amazon S3"),
                                                   ("tidewater-ec2", "Tidewater for Amazon EC2"), ("tidewater-redshift", "Tidewater for Amazon Redshift"),
                                                   ("tidewater-ledger", "Ledger"), ("tidewater-athena", "Tidewater for Amazon Athena"),
                                                   ("tidewater-rds", "Tidewater for Amazon RDS"), ("tidewater-lambda", "Tidewater for AWS Lambda"),
                                                   ("tidewater-glue", "Tidewater for AWS Glue"), ("tidewater-cloudtrail", "Tidewater for AWS CloudTrail"),
                                                   ("tidewater-bedrock", "Tidewater for Amazon Bedrock")]
    old = [{"id": "s3", "name": "S3", "apt": ""}, {"id": "kites", "name": "Kites", "apt": "tidewater-kites"}]
    assert catalog.apt_packages(old)[:2] == [("tidewater-s3", "S3"), ("tidewater-kites", "Kites")]


# ------------------------------------------------------------------ the console: no call, the routes


def console(tmp_path, asked=None, clock=None, **kw):
    fetch = Fetch(AssertionError("an apt install called out for updates"))
    u = updates(tmp_path, fetch, ABOUT, by_apt=True, packages=lambda: TOOLS, places=computer(tmp_path),
                ask=asked or Apt(policy=POLICY_NEWER), clock=clock or (lambda: NOW), **kw)
    app = FastAPI()
    app.include_router(U.build_router(u, lambda r: TEAM, "tidewater_admin"))
    return u, fetch, TestClient(app)


def test_an_apt_console_makes_no_call_for_updates(tmp_path):
    u, fetch, c = console(tmp_path)
    assert u.url == "" and u.refresh() is False and u.refresh(force=True) is False
    before = threading.active_count()
    u.start()
    assert threading.active_count() == before and not [t for t in threading.enumerate() if t.name == "update-check"]
    v = c.get("/api/v1/updates").json()
    assert (v["by_apt"], v["offer"], v["checked_at"], v["command"]) == (True, None, None, apt.UPDATE)
    assert v["apt"]["state"] == "newer" and v["apt"]["command"] == apt.UPDATE
    assert [(p["name"], p["installed"], p["candidate"]) for p in v["apt"]["parts"]] == \
        [("Tidewater console", "0.3.0", "0.3.1"), ("Tidewater for Amazon S3", "0.8.0", "0.8.1")]
    r = c.post("/api/v1/updates/check")
    assert r.status_code == 409 and "nothing to check from here" in r.json()["error"]
    assert fetch.urls == [] and u.sets is None and u.checked_at is None


def test_an_apt_console_in_sample_mode_shows_made_up_versions_and_asks_this_computer_nothing(tmp_path, monkeypatch):
    def real(*a, **k):
        raise AssertionError("sample mode read this computer's apt")
    monkeypatch.setattr(apt, "facts", real)
    monkeypatch.setattr(apt, "channel", real)   # Stable or Edge is made up too: the sources file is not read
    asked = Apt(dpkg="tidewater-console installed 9.9.9-1\n", policy="")   # what the computer would have said
    u, fetch, c = console(tmp_path, asked, sample=True)
    assert u.refresh(force=True) is False and u.offer() is None and fetch.urls == []
    v = c.get("/api/v1/updates").json()
    assert (v["sample"], v["by_apt"], v["offer"], v["command"]) == (True, True, None, apt.UPDATE)
    a = v["apt"]
    assert rows(a) == [("Tidewater console", "0.3.0", "0.3.1", True), ("Tidewater for Amazon S3", "0.8.0", "0.8.1", True)]
    assert (a["state"], a["refreshed_at"], a["days"], a["channel"], a["source"], a["command"]) == \
        ("newer", NOW - 7200, 0, "stable", "apt.example.test", apt.UPDATE)
    assert asked.asked == [] and "9.9.9" not in str(v)
    assert c.post("/api/v1/updates/check").status_code == 409   # still an apt install: nothing to check


def test_the_channel_and_the_check_are_not_saved_on_an_apt_console(tmp_path):
    u, fetch, c = console(tmp_path)
    for change in ({"channel": "edge"}, {"check": "off"}, {"check": "daily"}):
        r = c.put("/api/v1/settings/updates", json=change)
        assert r.status_code == 409 and "not used on this computer" in r.json()["error"]
    assert u.prefs() == {"check": "daily", "channel": "stable"} and not (tmp_path / "updates.json").exists()
    assert fetch.urls == []


def test_apt_is_asked_again_only_after_ten_minutes(tmp_path):
    clock, asked = Clock(), Apt()
    clock.t = NOW
    u, _, c = console(tmp_path, asked, clock)
    for _ in range(3):
        assert c.get("/api/v1/updates").json()["apt"]["state"] == "current"
    assert len(asked.asked) == 2
    asked.policy = POLICY_NEWER
    clock.t += 599
    assert c.get("/api/v1/updates").json()["apt"]["state"] == "current"
    clock.t += 2
    assert c.get("/api/v1/updates").json()["apt"]["state"] == "newer" and len(asked.asked) == 4


def test_apt_is_asked_again_at_once_after_a_package_was_installed(tmp_path):
    asked = Apt()
    u, _, c = console(tmp_path, asked)
    u.places.dpkg.parent.mkdir(parents=True)
    for at in (NOW - 60, NOW - 60, NOW - 5, NOW - 5):       # dpkg's own file moves with the install
        u.places.dpkg.write_text("")
        os.utime(u.places.dpkg, (at, at))
        c.get("/api/v1/updates")
    assert len(asked.asked) == 4       # two questions each time the file was new, none in between


def test_any_other_console_keeps_its_page_and_asks_apt_nothing(tmp_path):
    asked = Apt()
    u = updates(tmp_path, Fetch(GOOD), ABOUT, packages=lambda: TOOLS, ask=asked, places=computer(tmp_path))
    assert u.refresh() is True and u.offer()["set"] == "2026.12.3"
    v = u.view()
    assert "apt" not in v and v["by_apt"] is False and asked.asked == []
