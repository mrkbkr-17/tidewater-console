"""Who may ask which groups AWS has and who is in them, and that the names of people are neither kept nor logged (people_page.py; job
signin-security-read). Offline: a made-up tool stands in for S3."""

from __future__ import annotations

import logging

from test_people_page import LONG, w  # noqa: F401

ASKS = ("list", "group-names?group=9067-long-id")


def test_only_admins_ask_and_nobody_in_a_group_is_kept_or_logged(w, caplog, tmp_path):  # noqa: F811
    caplog.set_level(logging.DEBUG)
    w.on()
    n = len(w.tool.notes)
    for c in (w.browser(), w.come("u-kai", "guests")[0]):  # somebody with the users group only: tests/test_two_groups.py
        for path in ASKS:
            assert c.get("/api/v1/people/" + path).status_code == 401
    assert not [x for x in w.tool.notes[n:] if x[0] == "s3"]
    assert "Erin Walsh" in str(w.list()) and w.owner.get("/api/v1/people/group-names", params={"group": LONG}).json()["names"] == {}
    kept = "".join(p.read_text(errors="replace") for p in tmp_path.rglob("*") if p.is_file())
    for name in ("Erin Walsh", "u-erin"):
        assert name not in kept and name not in caplog.text
    assert "Finance" not in kept and "Finance" not in caplog.text  # nor a group that isn't one of the two
