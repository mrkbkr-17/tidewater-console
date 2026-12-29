"""Tools that start slowly, restart or vanish while the console runs.

The console's first check, and every check after a file came, changed or went, used to wait for the slowest tool in full,
with every page behind it; a tool that had not answered yet was not told apart from one that is not there.

Over real HTTP on loopback with the health tests' made-up tools (the console gives up on a tool after 2 seconds).
Offline: 127.0.0.1 only, made-up tools, names and tokens.
"""

from __future__ import annotations

import json
import threading
import time
from typing import Any

from test_console import sample_console
from test_contract import doc_manifest
from test_health import lab, services  # noqa: F401  (lab is a fixture)
from test_live_parts import timed
from test_misbehave import until
from tidewater_console import catalog
from tidewater_console.plugins import registry as R
from tidewater_console.plugins.api import NOT_PLUGGED_IN
from tidewater_console.plugins.registry import Registry

MANIFEST = "/v1/plugin.json"


def menu(c: Any) -> list[str]:
    return [p["id"] for p in c.ask("GET", "/api/v1/plugins").json()["plugins"]]


def look_now(c: Any) -> None:
    """The background look at silent tools is due on the next request."""
    c.registry._looked = 0.0


def write(folder: Any, pid: str, base: str) -> None:
    (folder / f"{pid}.json").write_text(json.dumps({"id": pid, "base_url": base}))


# ------------------------------------------------------------ starting slowly

def test_the_console_starts_while_tools_start_slowly(lab):
    """The first page after a start: the tool that is up is there, the slow ones are "starting", then join by themselves."""
    bells, fans, lamps = lab["tools"]("bells", "fans", "lamps")
    bells.delay[MANIFEST] = fans.delay[MANIFEST] = 1.7
    lamps.scripted[("GET", "/v1/pages/buckets")] = (200, {"kind": "list", "title": "Lamps", "rows": []}, {})
    c = lab["console"]
    doc, took = timed(lambda: c.ask("GET", "/api/v1/plugins").json())
    assert took < 1.6, took
    assert [p["id"] for p in doc["plugins"]] == ["lamps"] and doc["waiting"] == 2
    s = {r["id"]: r for r in doc["registered"]}
    assert (s["bells"]["state"], s["bells"]["reasons"], s["bells"]["checked_at"]) == ("starting", [R.STARTING], None)
    assert s["bells"]["address"] == bells.base
    r, took = timed(lambda: c.ask("GET", "/api/v1/plugins/lamps/pages/buckets"))
    assert r.status_code == 200 and took < 0.5, took
    r = c.ask("GET", "/api/v1/plugins/bells/pages/buckets")
    assert r.status_code == 404 and r.json() == {"error": NOT_PLUGGED_IN}
    until(lambda: menu(c) == ["bells", "fans", "lamps"])
    doc = c.ask("GET", "/api/v1/plugins").json()
    assert doc["waiting"] == 0 and {r["state"] for r in doc["registered"]} == {"ok"}


def test_the_consoles_own_pages_never_wait_for_a_tool(lab):
    [bells] = lab["tools"]("bells")
    """A page that waited for the tool would take at least the tool's delay. Measured against that delay, not a fixed
    half second, so a slow shared machine (GitHub's took 0.53 s for /app/) does not read as waiting."""
    delay = bells.delay["*"] = 1.9
    c = sample_console(lab["console"].folder, sample_tool=False)
    for path in ("/healthz", "/app/", "/v1/console.json"):
        _, took = timed(lambda: c.get(path))
        assert took < delay / 2, (path, took)


def test_a_tool_not_listening_yet_joins_soon_after_it_starts(tmp_path):
    """Nothing listens yet: not answering at once, then asked again in the background every 5 seconds, not every 30."""
    clock, up = [1000.0], [False]
    write(tmp_path, "lamps", "http://127.0.0.1:1")

    def fetch(reg: dict[str, Any]) -> Any:
        if not up[0]:
            raise ConnectionRefusedError
        return doc_manifest("lamps")

    r = Registry(tmp_path, fetch, clock=lambda: clock[0])
    [p] = r.plugins()
    assert p.state == "down" and p.waiting and not p.usable
    up[0] = True
    clock[0] += R.RECHECK_SECONDS - 1
    assert r.plugins()[0].state == "down"
    clock[0] += 1
    r.plugins()
    until(lambda: r.plugins()[0].state == "ok")
    assert not r.plugins()[0].waiting


def test_a_silent_tool_is_never_asked_twice_at_once_and_its_late_answer_counts(tmp_path):
    """A tool slower than the time between two looks: one call at a time, and its answer is not thrown away."""
    clock, calls, go = [1000.0], [], threading.Event()
    write(tmp_path, "lamps", "http://127.0.0.1:1")

    def fetch(reg: dict[str, Any]) -> Any:
        calls.append(1)
        go.wait(10)
        return doc_manifest("lamps")

    r = Registry(tmp_path, fetch, clock=lambda: clock[0])
    assert r.plugins()[0].state == "starting"
    for _ in range(4):
        clock[0] += R.RECHECK_SECONDS
        _, took = timed(r.plugins)
        assert took < 0.5, took
    assert len(calls) == 1
    go.set()
    until(lambda: r.plugins()[0].state == "ok")


def test_a_slow_tool_plugged_in_never_holds_the_others(lab):
    c = lab["console"]
    lab["tools"]("lamps")
    assert menu(c) == ["lamps"]
    [bells] = lab["tools"]("bells")
    bells.delay[MANIFEST] = 1.7
    got, took = timed(lambda: menu(c))
    assert got == ["lamps"] and took < 1.6, took
    _, took = timed(lambda: menu(c))
    assert took < 0.5, took
    until(lambda: menu(c) == ["bells", "lamps"])


def test_a_reader_learns_how_many_tools_are_waited_for_never_which(lab):
    [bells] = lab["tools"]("bells")
    bells.delay[MANIFEST] = 1.7
    doc = lab["console"].ask("GET", "/api/v1/plugins", who="pat").json()
    assert doc == {"plugins": [], "waiting": 1}


def test_a_starting_tool_is_not_offered_for_install():
    entry = {"id": "lamps", "ids": ["lamps"], "name": "Lamps", "what": "", "steps": [], "version": "", "state": "available"}
    assert catalog.with_states([entry], {"lamps": "starting"})[0]["state"] == "starting"


# ------------------------------------------------------------ restarting

def test_a_tool_that_restarts_keeps_its_menu_entry_and_is_back_soon(lab):
    [lamps] = lab["tools"]("lamps")
    c = lab["console"]
    assert menu(c) == ["lamps"]
    lamps.scripted[("GET", MANIFEST)] = (503, {}, {})
    c.registry._scanned = 0.0
    doc = c.ask("GET", "/api/v1/plugins").json()
    assert [(p["id"], p["answering"]) for p in doc["plugins"]] == [("lamps", False)] and doc["waiting"] == 0
    newer = {**doc_manifest("lamps"), "version": "2.0.0"}
    lamps.scripted[("GET", MANIFEST)] = (200, newer, {})
    look_now(c)
    menu(c)
    until(lambda: services(c)["lamps"]["state"] == "ok")
    assert services(c)["lamps"]["version"] == "2.0.0"


def test_a_tool_moved_to_a_new_address_never_keeps_its_old_pages_there(tmp_path):
    """Its file says another address and nothing has answered there yet: "starting", not the old manifest."""
    slow = threading.Event()
    write(tmp_path, "lamps", "http://127.0.0.1:1")

    def fetch(reg: dict[str, Any]) -> Any:
        if reg["base_url"].endswith(":2"):
            slow.wait(10)
        return doc_manifest("lamps")

    r = Registry(tmp_path, fetch)
    assert r.plugins()[0].state == "ok"
    write(tmp_path, "lamps", "http://127.0.0.1:2")
    [p] = r.plugins()
    assert (p.state, p.manifest, p.registration["base_url"]) == ("starting", None, "http://127.0.0.1:2")
    slow.set()
    until(lambda: r.plugins()[0].state == "ok")


def test_the_same_file_written_again_keeps_a_slow_tool_in_the_menu(lab):
    [lamps] = lab["tools"]("lamps")
    c = lab["console"]
    assert menu(c) == ["lamps"]
    lamps.delay[MANIFEST] = 1.7
    f = c.folder / "lamps.json"
    f.write_text(f.read_text() + "\n")
    assert menu(c) == ["lamps"]


# ------------------------------------------------------------ vanishing

def test_a_tool_removed_while_another_hangs_is_gone_at_once(lab):
    """Before: the next page waited for the hanging tool in full."""
    bells, _ = lab["tools"]("bells", "lamps")
    c = lab["console"]
    assert menu(c) == ["bells", "lamps"]
    bells.delay["*"] = 1.9
    (c.folder / "lamps.json").unlink()
    got, took = timed(lambda: menu(c))
    assert got == ["bells"] and took < 1.6, took
    assert c.ask("GET", "/api/v1/plugins/lamps/pages/buckets").json() == {"error": NOT_PLUGGED_IN}


def test_a_tool_removed_before_it_ever_answered_never_comes_back(lab):
    [bells] = lab["tools"]("bells")
    bells.delay[MANIFEST] = 1.5
    c = lab["console"]
    assert c.ask("GET", "/api/v1/plugins").json()["waiting"] == 1
    (c.folder / "bells.json").unlink()
    time.sleep(1)
    doc = c.ask("GET", "/api/v1/plugins").json()
    assert (doc["plugins"], doc["waiting"], doc["registered"]) == ([], 0, [])


# ------------------------------------------------------------ down across a console restart

def restart(lab: Any, kept: Any) -> Any:
    """The same folder and kept manifests under a console started afresh."""
    return type(lab["console"])(lab["console"].folder, kept=kept)


def test_a_tool_down_when_the_console_restarts_keeps_its_menu_entry_as_not_answering(lab):
    """Before: nothing was kept, so the tool had no menu entry (and its pages read "not plugged in") until it answered."""
    kept = lab["tmp"] / "kept"
    bells, lamps = lab["tools"]("bells", "lamps")
    c = restart(lab, kept)
    assert menu(c) == ["bells", "lamps"]
    assert sorted(p.name for p in kept.iterdir()) == ["bells.json", "lamps.json"]
    assert (kept / "lamps.json").stat().st_mode & 0o777 == 0o600
    lamps.close()
    c = restart(lab, kept)
    doc = c.ask("GET", "/api/v1/plugins").json()
    assert [(p["id"], p["answering"]) for p in doc["plugins"]] == [("bells", True), ("lamps", False)] and doc["waiting"] == 0
    s = services(c)["lamps"]
    assert s["state"] == "down" and s["version"] == "1.0.0" and s["tabs"] == 1 and "did not answer" in s["reasons"][0]
    r = c.ask("GET", "/api/v1/plugins/lamps/pages/buckets")
    assert r.status_code != 404 and r.json()["error"] != NOT_PLUGGED_IN
    # Without the kept manifests (the setting empty, or sample mode) it is as before.
    c = restart(lab, None)
    doc = c.ask("GET", "/api/v1/plugins").json()
    assert [p["id"] for p in doc["plugins"]] == ["bells"] and doc["waiting"] == 1


def registry(tmp_path: Any, answer: list[Any]) -> Registry:
    def fetch(reg: dict[str, Any]) -> Any:
        if isinstance(answer[0], Exception):
            raise answer[0]
        return answer[0]
    return Registry(tmp_path / "plugins.d", fetch, kept=tmp_path / "kept")


def test_a_kept_manifest_is_used_only_for_the_registration_it_was_read_through(tmp_path):
    (tmp_path / "plugins.d").mkdir()
    write(tmp_path / "plugins.d", "lamps", "http://127.0.0.1:1")
    answer: list[Any] = [doc_manifest("lamps")]
    assert registry(tmp_path, answer).plugins()[0].state == "ok"
    answer[0] = ConnectionRefusedError()
    [p] = registry(tmp_path, answer).plugins()
    assert p.state == "down" and p.usable and not p.waiting and p.manifest["name"] == "S3 buckets"
    # Moved to another address while the console was off: the old pages are never shown for the new address.
    write(tmp_path / "plugins.d", "lamps", "http://127.0.0.1:2")
    [p] = registry(tmp_path, answer).plugins()
    assert p.state == "down" and p.manifest is None and p.waiting


def test_a_kept_manifest_follows_the_tool(tmp_path):
    """A newer manifest replaces it, one that breaks a rule ends it, and an unplugged tool's is removed."""
    folder, kept = tmp_path / "plugins.d", tmp_path / "kept" / "lamps.json"
    folder.mkdir()
    write(folder, "lamps", "http://127.0.0.1:1")
    answer: list[Any] = [doc_manifest("lamps")]
    r = registry(tmp_path, answer)
    r.plugins()
    answer[0] = {**doc_manifest("lamps"), "version": "2.0.0"}
    r.plugins(force=True)
    answer[0] = ConnectionRefusedError()
    assert registry(tmp_path, answer).plugins()[0].manifest["version"] == "2.0.0"
    # It answers with a manifest that breaks a rule, then goes down: after a restart the old one is not brought back.
    answer[0] = {**doc_manifest("lamps"), "name": ""}
    assert r.plugins(force=True)[0].state == "refused" and not kept.exists()
    answer[0] = ConnectionRefusedError()
    assert registry(tmp_path, answer).plugins()[0].manifest is None
    # Unplugged: its kept manifest goes too, so the same id plugged in again later starts clean.
    answer[0] = doc_manifest("lamps")
    r.plugins(force=True)
    assert kept.exists()
    (folder / "lamps.json").unlink()
    assert r.plugins() == [] and not kept.exists()


def test_a_kept_manifest_that_is_damaged_or_cannot_be_written_stops_nothing(tmp_path, caplog):
    folder, kept = tmp_path / "plugins.d", tmp_path / "kept"
    folder.mkdir()
    write(folder, "lamps", "http://127.0.0.1:1")
    answer: list[Any] = [doc_manifest("lamps")]
    registry(tmp_path, answer).plugins()
    good = (kept / "lamps.json").read_text()
    down: list[Any] = [ConnectionRefusedError()]
    for damaged in ("", "{", "[1]", good[: len(good) // 2], json.dumps({"registration": json.loads(good)["registration"], "manifest": {"contract": "v1"}}),
                    "[" * 100_000, " " * (R.MAX_KEPT + 1)):
        (kept / "lamps.json").write_text(damaged)
        [p] = registry(tmp_path, down).plugins()
        assert p.state == "down" and p.manifest is None, damaged[:20]
    # The folder for them cannot be made (a file is in its place): the tool plugs in all the same, and the log says so once.
    (kept / "lamps.json").unlink()
    kept.rmdir()
    kept.write_text("in the way")
    r = registry(tmp_path, answer)
    with caplog.at_level("WARNING", logger="tidewater_console.plugins"):
        assert r.plugins()[0].state == "ok" and r.plugins(force=True)[0].state == "ok"
    assert len([x for x in caplog.records if "was not kept" in x.getMessage()]) == 1


def test_the_kept_manifests_stay_when_the_tools_folder_is_missing_for_a_moment(tmp_path):
    folder, kept = tmp_path / "plugins.d", tmp_path / "kept" / "lamps.json"
    folder.mkdir()
    write(folder, "lamps", "http://127.0.0.1:1")
    answer: list[Any] = [doc_manifest("lamps")]
    r = registry(tmp_path, answer)
    r.plugins()
    folder.rename(tmp_path / "away")
    assert r.plugins() == [] and kept.exists()


def test_where_the_manifests_are_kept(tmp_path):
    assert R.manifests_dir({}) == R.Path(R.DEFAULT_KEPT).expanduser()
    assert R.manifests_dir({"TIDEWATER_CONSOLE_MANIFESTS_DIR": " "}) is None
    assert R.manifests_dir({"TIDEWATER_CONSOLE_MANIFESTS_DIR": str(tmp_path)}) == tmp_path
