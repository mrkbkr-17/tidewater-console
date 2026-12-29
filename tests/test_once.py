"""A change the browser sends twice by itself is made once. Made-up lamps and people, offline."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest

from test_console import sample_console
from tidewater_console import once

OWN = "http://127.0.0.1:21090"
NAME = "0123456789abcdef0123456789abcdef"
NEW = {"plan": {"action": "create", "lamp": "attic"}}
APPLY = "/api/v1/plugins/lamps/apply"


@pytest.fixture()
def console(tmp_path):
    c = sample_console(tmp_path)
    c.get("/signin/start")
    return c


def press(c: Any, name: str | None = NAME, path: str = APPLY, body: Any = NEW, **headers: str) -> Any:
    return c.post(path, json=body, headers={"Origin": OWN, **({"X-Tidewater-Once": name} if name else {}), **headers})


def test_the_same_press_again_gets_the_first_answer_and_changes_nothing_more(console):
    first, again = press(console), press(console)
    assert first.status_code == again.status_code == 200
    assert first.json() == again.json() and first.json()["status"] == "done"
    assert again.headers["x-content-type-options"] == "nosniff"
    other = press(console, "f" * 32)
    assert "already" in other.text  # another press is another change


@pytest.mark.parametrize("name", [None, "short", "x" * 65, "no spaces or such !!"])
def test_without_a_proper_name_each_request_goes_through(console, name):
    assert press(console, name).json()["status"] == "done"
    assert "already" in press(console, name).text


def test_the_answer_goes_only_to_the_same_session_and_origin(console):
    assert press(console).status_code == 200
    assert press(console, Origin="https://elsewhere.example").status_code == 403
    console.cookies.clear()
    assert press(console).status_code == 401


@pytest.mark.parametrize("path", ["/api/v1/plugins/buckets/files/download", "/end-user-services/files/download"])
def test_a_download_link_is_never_kept(path):
    async def go() -> None:
        r = Route()
        r.go.set()
        app = once.Once(r)
        for _ in range(2):
            await ask(app, {**scope(), "path": path})
        assert r.runs == 2 and not app.kept
    asyncio.run(go())


# ------------------------------------------------------------ the parts a browser cannot show

def scope(name: str = NAME, method: str = "POST") -> dict[str, Any]:
    return {"type": "http", "method": method, "path": "/x", "query_string": b"", "headers": [(once.HEADER, name.encode())]}


async def ask(app: Any, sc: dict[str, Any]) -> list[Any]:
    got: list[Any] = []

    async def receive() -> Any:
        return {"type": "http.request", "body": b""}

    async def send(m: Any) -> None:
        got.append(m)

    await app(sc, receive, send)
    return got


class Route:
    def __init__(self, body: bytes = b"{}", fails: bool = False) -> None:
        self.body, self.fails, self.runs, self.go = body, fails, 0, asyncio.Event()

    async def __call__(self, sc: Any, receive: Any, send: Any) -> None:
        self.runs += 1
        await self.go.wait()
        if self.fails:
            raise RuntimeError("cut")
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": self.body[:1], "more_body": True})
        await send({"type": "http.response.body", "body": self.body[1:]})


def test_one_that_comes_while_the_first_is_at_work_waits_for_it():
    async def go() -> None:
        route = Route()
        app = once.Once(route)
        both = [asyncio.create_task(ask(app, scope())) for _ in range(2)]
        await asyncio.sleep(0.02)
        assert route.runs == 1 and not any(t.done() for t in both)
        route.go.set()
        a, b = await asyncio.gather(*both)
        assert a == b and a[0]["status"] == 200 and route.runs == 1
    asyncio.run(go())


@pytest.mark.parametrize("route", [{"fails": True}, {"body": b"x" * (once.KEEP_BYTES + 1)}])
def test_an_answer_that_was_not_kept_is_said_plainly_and_the_change_not_made_again(route):
    async def go() -> None:
        r = Route(**route)
        r.go.set()
        app = once.Once(r)
        if r.fails:
            with pytest.raises(RuntimeError):
                await ask(app, scope())
        else:
            await ask(app, scope())
        again = await ask(app, scope())
        assert again[0]["status"] == 504 and b"look again" in again[1]["body"] and r.runs == 1
    asyncio.run(go())


def test_reads_pass_and_old_answers_are_forgotten(monkeypatch):
    async def go() -> None:
        now = [0.0]
        r = Route()
        r.go.set()
        app = once.Once(r, clock=lambda: now[0])
        for _ in range(2):
            await ask(app, scope(method="GET"))
        assert r.runs == 2 and not app.kept
        await ask(app, scope())
        now[0] = once.KEEP_SECONDS + 1
        await ask(app, scope())
        assert r.runs == 4 and len(app.kept) == 1
        monkeypatch.setattr(once, "KEEP_MOST", 3)
        for i in range(6):
            await ask(app, scope(f"{i:032d}"))
        assert len(app.kept) == 4  # the newest three, and the one just answered
    asyncio.run(go())
