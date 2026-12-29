"""The tool list behind the catalog page (Home's tools card, Operate > Services) with made-up tools: plugged in or
not, a published list on a private repository (404), a sign-in page in its place, a cache from another address or from
the future, long lists. Offline: fetches are stand-ins, no network, no credentials."""

from __future__ import annotations

import io
import json
import logging
import os
import urllib.error

import pytest

from tidewater_console import catalog

URL = "https://lists.example/tools.json"
OTHER = "https://other.example/tools.json"


def tool(i, **extra):
    return {"id": f"t{i:02d}", "name": f"Tool {i}", "what": f"Made-up tool {i}.", **extra}


def doc(*tools):
    return json.dumps({"tools": list(tools)}).encode()


LAMPS = tool(1, name="Lamps", state="available", steps=[{"say": "Run it:", "command": "lamps up"}])


class Clock:
    def __init__(self, t=1_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


def failing(e):
    def fetch(url):
        raise e
    return fetch


def http(code):
    return urllib.error.HTTPError(URL, code, "no", {}, io.BytesIO(b"Not Found"))


# ------------------------------------------------------------------ a published list that cannot be had


def test_private_repository_404_keeps_the_built_in_list_and_says_why(tmp_path, caplog):
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=failing(http(404)))
    with caplog.at_level(logging.WARNING, logger="tidewater_console.catalog"):
        assert c.refresh() is False
    assert c.source == "built-in, not reached" and [t["id"] for t in c.tools][:1] == ["s3"]
    assert "HTTP 404" in caplog.text and "private repository" in caplog.text
    assert not (tmp_path / "c.json").exists()


@pytest.mark.parametrize("code", [401, 403, 500])
def test_other_http_answers_name_their_code(tmp_path, caplog, code):
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=failing(http(code)))
    with caplog.at_level(logging.WARNING, logger="tidewater_console.catalog"):
        c.refresh()
    assert f"HTTP {code}" in caplog.text and "private" not in caplog.text


@pytest.mark.parametrize("body", [b"<!doctype html><title>Sign in</title>", b"", b"\xff\xfe\x00"])
def test_a_sign_in_page_instead_of_a_list(tmp_path, caplog, body):
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: body)
    with caplog.at_level(logging.WARNING, logger="tidewater_console.catalog"):
        assert c.refresh() is False
    assert "did not send a tool list" in caplog.text and "Sign in" not in caplog.text
    assert c.source == "built-in, not reached"


def test_unknown_failures_log_only_their_kind(tmp_path, caplog):
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=failing(TimeoutError("secret-ish detail")))
    with caplog.at_level(logging.WARNING, logger="tidewater_console.catalog"):
        c.refresh()
    assert "TimeoutError" in caplog.text and "secret-ish" not in caplog.text


def test_a_cached_copy_that_could_not_be_renewed_says_so(tmp_path):
    clock = Clock()
    answers = [doc(LAMPS)]
    def fetch(url):
        if not answers:
            raise http(404)
        return answers.pop()
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=fetch, clock=clock)
    assert c.refresh() is True and c.source == "published"
    clock.t += catalog.DAY + 1
    assert c.refresh() is False and c.source == "published, not reached" and c.tools[0]["id"] == "t01"
    answers.append(doc(LAMPS, tool(2)))
    assert c.refresh(force=True) is True and c.source == "published" and len(c.tools) == 2


def test_a_cached_copy_from_a_restart_then_a_404(tmp_path):
    clock = Clock()
    catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: doc(LAMPS), clock=clock).refresh()
    clock.t += catalog.DAY + 1
    again = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=failing(http(404)), clock=clock)
    assert again.source == "published"
    assert again.refresh() is False and again.source == "published, not reached"


# ------------------------------------------------------------------ the cache


def test_a_cache_from_another_address_is_not_used(tmp_path):
    clock = Clock()
    catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: doc(LAMPS), clock=clock).refresh()
    assert (tmp_path / "c.json.from").read_text().strip() == URL
    moved = catalog.Catalog(url_setting=OTHER, cache=tmp_path / "c.json", fetch=lambda url: doc(tool(9)), clock=clock)
    assert moved.source == "built-in" and moved.checked_at is None
    assert moved.refresh() is True and [t["id"] for t in moved.tools] == ["t09"]   # due at once, not in a day
    assert (tmp_path / "c.json.from").read_text().strip() == OTHER


def test_a_cache_without_its_address_note_is_not_used(tmp_path):
    (tmp_path / "c.json").write_bytes(doc(LAMPS))
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: doc(tool(3)))
    assert c.source == "built-in" and c.refresh() is True and c.tools[0]["id"] == "t03"


def test_a_cache_from_the_future_is_due_now(tmp_path):
    clock = Clock()
    catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: doc(LAMPS), clock=clock).refresh()
    os.utime(tmp_path / "c.json", (clock.t + 30 * catalog.DAY, clock.t + 30 * catalog.DAY))
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: doc(tool(4)), clock=clock)
    assert c.source == "published" and c.checked_at is None
    assert c.refresh() is True and c.tools[0]["id"] == "t04"


def test_a_cache_of_today_waits_a_day(tmp_path):
    clock = Clock()
    catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: doc(LAMPS), clock=clock).refresh()
    os.utime(tmp_path / "c.json", (clock.t, clock.t))
    calls = []
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: calls.append(url) or doc(tool(5)), clock=clock)
    assert c.refresh() is False and calls == []


@pytest.mark.parametrize("body", [b"{", b'{"tools": "x"}', json.dumps({"tools": [{"id": "Bad"}]}).encode()])
def test_a_broken_cache_is_ignored(tmp_path, body):
    (tmp_path / "c.json").write_bytes(body)
    (tmp_path / "c.json.from").write_text(URL)
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: doc(LAMPS))
    assert c.source == "built-in" and c.refresh() is True


def test_a_cache_that_cannot_be_written_still_takes_the_list(tmp_path):
    (tmp_path / "file").write_text("not a folder")
    c = catalog.Catalog(url_setting=URL, cache=tmp_path / "file" / "c.json", fetch=lambda url: doc(LAMPS))
    assert c.refresh() is True and c.source == "published"


def test_off_reads_no_cache(tmp_path):
    catalog.Catalog(url_setting=URL, cache=tmp_path / "c.json", fetch=lambda url: doc(LAMPS)).refresh()
    off = catalog.Catalog(url_setting="off", cache=tmp_path / "c.json", fetch=failing(AssertionError("fetched")))
    assert off.source == "built-in" and off.refresh() is False


# ------------------------------------------------------------------ plugged in or not, long lists


def test_fifty_tools_plugged_in_first_then_not_answering_ready_coming():
    tools = catalog.parse({"tools": [tool(i, state="available" if i % 3 == 0 else "coming",
                                          ids=[f"t{i:02d}", f"alias-{i}"]) for i in range(50)]})
    out = catalog.with_states(tools, {"alias-10": "ok", "t11": "down", "t12": "refused", "elsewhere": "ok"})
    assert len(out) == 50
    assert [t["id"] for t in out[:3]] == ["t10", "t11", "t12"]
    assert [t["state"] for t in out[:3]] == ["installed", "not_answering", "refused"]
    states = [t["state"] for t in out[3:]]
    assert states == sorted(states, key=["available", "coming"].index)
    ready = [t for t in out if t["state"] == "available"]
    assert [t["id"] for t in ready] == sorted(t["id"] for t in ready)   # the list's own order
    assert all("ids" not in t for t in out)


def test_fifty_one_tools_are_refused_whole():
    with pytest.raises(catalog.CatalogError, match="at most 50"):
        catalog.parse({"tools": [tool(i) for i in range(51)]})


def test_the_route_for_a_person_outside_the_console_team(tmp_path):
    from test_console import become, sample_console
    c = sample_console(tmp_path)
    c.get("/signin/start", follow_redirects=False)
    become(c, "jordan-lee")
    got = c.get("/api/v1/catalog").json()
    assert got == {"tools": [], "source": "off", "checked_at": None}   # not told which tools there are


def test_the_route_says_where_the_list_came_from(tmp_path):
    from test_console import sample_console
    c = sample_console(tmp_path)
    c.get("/signin/start", follow_redirects=False)
    cat = c.app.state.catalog
    cat.url, cat.fetch, cat.cache = URL, failing(http(404)), tmp_path / "c.json"
    cat.refresh(force=True)
    assert c.get("/api/v1/catalog").json()["source"] == "built-in, not reached"
    cat.fetch = lambda url: doc(LAMPS, *[tool(i) for i in range(2, 50)])
    cat.refresh(force=True)
    got = c.get("/api/v1/catalog").json()
    assert got["source"] == "published" and len(got["tools"]) == 49 and got["tools"][0]["id"] == "t01"
