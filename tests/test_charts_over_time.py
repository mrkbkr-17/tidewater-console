"""Charts over time (2026-12-18; toolkit's overview pages plan "Health
and charts over time"): the console passes a tool's page of kind "charts" through, with the window the browser asks
for, and the made-up Lamps tool answers every range, a zoomed window and odd queries with made-up readings."""

from __future__ import annotations

import time
from datetime import datetime, timezone

import pytest

from test_console import become
from tidewater_console import sample
from tidewater_console.plugins.api import page_readable

from test_sample_mode import signed_in, tool

RANGES = {"1h": 3600, "6h": 21600, "24h": 86400, "7d": 604800, "30d": 2592000, "90d": 7776000}


def secs(iso: str) -> float:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()


def test_a_charts_page_is_a_page_the_console_passes_on():
    assert page_readable({"kind": "charts", "metrics": []})
    assert not page_readable({"kind": "chart"})


@pytest.mark.parametrize("rng", list(RANGES))
def test_every_range_comes_back_through_the_console_with_its_window(tmp_path, rng):
    c = signed_in(tmp_path)
    r = c.get(f"/api/v1/plugins/lamps/pages/energy/charts?range={rng}")
    assert r.status_code == 200, r.text
    doc = r.json()
    assert doc["kind"] == "charts" and doc["range"] == rng and doc["example"] is True
    span = secs(doc["to"]) - secs(doc["from"])
    assert abs(span - RANGES[rng]) < 2
    assert len(doc["metrics"]) == 8 and len({m["key"] for m in doc["metrics"]}) == 8
    for m in doc["metrics"]:
        assert 61 <= len(m["points"]) <= 301
        times = [secs(p[0]) for p in m["points"]]
        assert times == sorted(times) and times[0] >= secs(doc["from"]) - 1 and times[-1] <= secs(doc["to"]) + 1
        assert all(p[1] is None or isinstance(p[1], (int, float)) for p in m["points"])
    # Routine daily events only matter to the browser on short ranges; the tool sends them all.
    assert all(e["at"] and e["text"] for e in doc["events"])


def test_switch_numbers_before_they_were_turned_on_are_gaps_never_zeros(tmp_path):
    c = signed_in(tmp_path)
    doc = c.get("/api/v1/plugins/lamps/pages/energy/charts?range=90d").json()
    use = next(m for m in doc["metrics"] if m["key"] == "switches")
    since = secs(use["since"])
    before = [p for p in use["points"] if secs(p[0]) < since]
    assert before and all(p[1] is None for p in before)
    assert all(p[1] is not None for p in use["points"] if secs(p[0]) > since + 86400 and not (19 * 3600 < time.time() - secs(p[0]) < 21 * 3600))
    healthy = next(m for m in doc["metrics"] if m["key"] == "healthy")
    assert healthy["top"] == 100 and min(p[1] for p in healthy["points"] if p[1] is not None) == 92


def test_the_hub_offline_is_a_gap_on_every_chart(tmp_path):
    c = signed_in(tmp_path)
    now = time.time()
    q = f"from={time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(now - 21 * 3600))}&to={time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime(now - 18 * 3600))}"
    doc = c.get(f"/api/v1/plugins/lamps/pages/energy/charts?{q}").json()
    assert "range" not in doc and doc["off_word"]
    for m in doc["metrics"]:
        gap = [p for p in m["points"] if now - 20 * 3600 + 60 < secs(p[0]) < now - 19.3 * 3600 - 60]
        assert gap and all(p[1] is None for p in gap), m["key"]


def test_a_zoomed_window_is_answered_for_that_window(tmp_path):
    c = signed_in(tmp_path)
    now = time.time()
    a, b = now - 5 * 3600, now - 3 * 3600
    iso = lambda t: datetime.fromtimestamp(t, timezone.utc).isoformat()  # noqa: E731
    r = c.get("/api/v1/plugins/lamps/pages/energy/charts", params={"from": iso(a), "to": iso(b)})
    doc = r.json()
    assert abs(secs(doc["from"]) - a) < 2 and abs(secs(doc["to"]) - b) < 2
    assert len(doc["metrics"][0]["points"]) == 121


@pytest.mark.parametrize("query", [
    {}, {"range": "2y"}, {"range": ""}, {"from": "x", "to": "y"}, {"from": "2026-12-17T10:00:00Z"},
    {"from": "2026-12-17T12:00:00Z", "to": "2026-12-17T10:00:00Z"},           # backwards
    {"from": "2026-12-17T10:00:00Z", "to": "2026-12-17T10:00:30Z"},           # under a minute
    {"from": "9" * 50, "to": "2026-12-17T10:00:00Z"},                         # too long to be a time
])
def test_odd_queries_fall_back_to_the_last_24_hours(query):
    state, t, h = tool()
    r = t.get("/t/v1/pages/energy/charts", params=query, headers=h)
    doc = r.json()
    assert r.status_code == 200 and doc["range"] == "24h"
    assert abs(secs(doc["to"]) - secs(doc["from"]) - 86400) < 2


def test_a_window_reaching_past_now_or_long_ago_is_cut_to_what_is_kept():
    state = sample.Lamps()
    now = time.time()
    a, b, rng = state.charts_window({"from": "2000-01-01T00:00:00", "to": "2099-01-01T00:00:00+00:00"})
    assert rng is None and b <= now + 1 and abs(b - a - 400 * 86400) < 2


def test_the_energy_tab_has_two_rows_of_health_cards_that_open_the_charts(tmp_path):
    c = signed_in(tmp_path)
    doc = c.get("/api/v1/plugins/lamps/pages/energy").json()
    kpis = [p for r in doc["board"] for p in r["panels"] if p["kind"] == "kpis"]
    assert [k["title"] for k in kpis] == ["Health · use", "Health · lamps"]
    charts = c.get(f"/api/v1/plugins/lamps/pages/{kpis[0]['charts'].removeprefix('/v1/pages/')}").json()
    keys = [m["key"] for m in charts["metrics"]]
    for k in kpis:
        assert len(k["items"]) == 4
        assert all(i["key"] in keys and len(i["series"]) == 32 for i in k["items"])
    warned = {i["key"] for k in kpis for i in k["items"] if "warn" in i}
    assert {"refused", "hot"} <= warned


def test_a_person_without_the_energy_tab_cannot_read_its_charts(tmp_path):
    c = signed_in(tmp_path)
    become(c, "jordan-lee")
    assert c.get("/api/v1/plugins/lamps/pages/energy/charts?range=1h").status_code == 404


@pytest.mark.parametrize("rng", list(RANGES))
def test_two_reads_in_one_minute_are_the_same_and_the_next_minute_moves_on(monkeypatch, rng):
    """The browser tests read a page in two languages seconds apart: the figures must not move in between."""
    lamps = sample.Lamps()
    minute = 1797915600   # 2026-12-22 05:00 UTC

    def read(at: float) -> dict:
        monkeypatch.setattr(sample.time, "time", lambda: at)
        return lamps.charts_page({"range": rng})

    first = read(minute + 0.2)
    assert read(minute + 31) == first and read(minute + 59.9) == first
    later = read(minute + 60)
    assert later["to"] != first["to"] and later["metrics"] != first["metrics"]
