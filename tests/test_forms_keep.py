"""A refused form of the setup and sign-in pages keeps what was typed, never a secret, and says what is wrong at the field;
and the authenticator app's QR code (docs/first-run.md). Offline, made-up values; the code is read back with zxing-cpp."""

from __future__ import annotations

import logging
import re
import urllib.parse
from html.parser import HTMLParser
from pathlib import Path

import pytest
import zxingcpp
from fastapi.testclient import TestClient

from test_first_run import (BASE, PASSWORD, a_code, idp, make_owner, quick_hashes, same_umask,  # noqa: F401
                            world)
from tidewater_console.firstrun import totp
from tidewater_console.firstrun.owner import MIN_PASSWORD, OwnerRefused, check_new

NAME = 'Sam "the <b>owner</b>" O’Neill & co'
SECRET_FIELDS = {"password", "password_again", "digits"}


class Page(HTMLParser):
    """The page's forms: {action: {field name: its attributes}}, and every element with an id."""

    def __init__(self, text: str) -> None:
        super().__init__()
        self.forms: dict[str, dict[str, dict[str, str]]] = {}
        self.ids: dict[str, str] = {}
        self.focused: list[str] = []
        self._form = self._id = ""
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = {k: v if v is not None else "" for k, v in attrs}
        if tag == "form":
            self._form = a.get("action", "")
            self.forms[self._form] = {}
        if tag == "input" and a.get("name"):
            self.forms[self._form].setdefault(a["name"], a)
        if "autofocus" in a:
            self.focused.append(a.get("name", ""))
        self._id = a.get("id", "")

    def handle_data(self, data):
        if self._id:
            self.ids[self._id] = self.ids.get(self._id, "") + data


def said_at(text: str, action: str, field: str) -> str:
    """The words at a field: marked wrong, tied to it, and the cursor in it."""
    p = Page(text)
    box = p.forms[action][field]
    assert box["aria-invalid"] == "true" and p.focused == [field]
    return " ".join(p.ids[i] for i in box["aria-describedby"].split() if i.endswith("-err"))


def with_app(world) -> str:
    """The owner, signed out, with the authenticator app on. Returns its key."""
    make_owner(world, name=NAME)
    owner, clock = world["fr"].owner, world["clock"]
    key = owner.totp_start()
    assert owner.totp_confirm(totp.code(key, int(clock() // 30)))
    world["client"].post("/signin/sign-out")
    return key


# Every form of these pages: how to get to it, and values the console refuses. A new form needs a line here.
OWNER, LOCAL = "/signin/setup/owner", "/signin/local"
REFUSED = {
    "/signin/setup/code": [{"code": "AAAA-AAAA", "name": NAME}, {"code": ""}],
    OWNER: [{"name": NAME, "password": "too short 1", "password_again": "too short 1"},
            {"name": NAME, "password": PASSWORD, "password_again": PASSWORD + " not"},
            {"name": NAME, "password": "x" * 1025, "password_again": "x" * 1025},
            {"name": NAME * 3, "password": PASSWORD, "password_again": PASSWORD}],
    LOCAL: [{"name": NAME, "password": "not the password", "next": "/app/tools?a=1&b=2"}],
    "/signin/local/digits": [{"digits": "000 001"}, {"digits": "12345x"}],
    "/signin/setup/authenticator": [{"digits": "12345x"}, {"digits": ""}],
}


def arrive(world, idp, action: str) -> None:
    c = world["client"]
    if action == "/signin/setup/code":
        a_code(world)
    elif action == OWNER:
        c.post("/signin/setup/code", data={"code": a_code(world)})
    elif action == "/signin/setup/authenticator":
        make_owner(world)
    else:
        with_app(world)
        if action.endswith("digits"):
            c.post(LOCAL, data={"name": NAME, "password": PASSWORD, "next": "/app/tools"})


def test_every_form_of_these_pages_is_looked_at():
    source = (Path(totp.__file__).parent / "web.py").read_text(encoding="utf-8")
    actions = set(re.findall(r'<form method="post" action="([^"]+)"', source))
    assert actions - set(REFUSED) == {"/signin/setup/authenticator/skip"}  # a button, nothing to type
    assert set(REFUSED) <= actions


@pytest.mark.parametrize("action, typed", [(a, t) for a, all_ in REFUSED.items() for t in all_])
def test_a_refused_form_loses_nothing_but_secrets(world, idp, action, typed):
    arrive(world, idp, action)
    r = world["client"].post(action, data=typed, follow_redirects=False)
    assert r.status_code in (403, 409, 422) and r.headers["cache-control"] == "no-store"
    # The box for a setup code stands on the form that makes the admin account.
    form = Page(r.text).forms[OWNER if action == "/signin/setup/code" else action]
    for field, value in typed.items():
        if field in SECRET_FIELDS:
            assert "value" not in form[field], field
            assert not value or value not in r.text
        else:
            assert form[field].get("value", "") == value, field
    assert 'role="alert"' in r.text and "<b>owner" not in r.text


@pytest.mark.parametrize("change, field, words", [
    ({"password": "too short 1", "password_again": "too short 1"}, "password", f"at least {MIN_PASSWORD} characters"),
    ({"password": "x" * 1025}, "password", "too long"),
    ({"password_again": "something else entirely"}, "password_again", "not the same"),
    ({"name": "  "}, "name", "Type a name"),
    ({"name": "n" * 61}, "name", "at most 60 letters"),
])
def test_what_is_wrong_is_said_at_its_field(world, idp, change, field, words):
    arrive(world, idp, OWNER)
    r = world["client"].post(OWNER, data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD, **change})
    assert words in said_at(r.text, OWNER, field)
    assert [n for n, box in Page(r.text).forms[OWNER].items() if "aria-invalid" in box] == [field]


def test_the_rule_is_the_checks_own_and_stands_above_the_box(world, idp):
    arrive(world, idp, OWNER)
    text = world["client"].get("/signin/setup").text
    p = Page(text)
    for field in ("password", "password_again"):
        assert p.forms[OWNER][field]["minlength"] == str(MIN_PASSWORD)
    rule = f"At least {MIN_PASSWORD} characters."
    assert rule in p.ids["password-rule"] and text.index(rule) < text.index('<input id="pw"') and "password-rule" in \
        p.forms[OWNER]["password"]["aria-describedby"]
    assert check_new("Sam", "x" * MIN_PASSWORD, None)[0] == "Sam"
    with pytest.raises(OwnerRefused):
        check_new("Sam", "x" * (MIN_PASSWORD - 1), None)


def test_a_password_typed_as_the_name_does_not_come_back(world, idp):
    c = world["client"]
    arrive(world, idp, OWNER)
    r = c.post(OWNER, data={"name": PASSWORD, "password": PASSWORD, "password_again": PASSWORD})
    assert r.status_code == 422 and PASSWORD not in r.text and "not the name" in said_at(r.text, OWNER, "password")
    c.post(OWNER, data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD})
    c.post("/signin/sign-out")
    r = c.post(LOCAL, data={"name": PASSWORD.upper(), "password": PASSWORD})
    assert r.status_code == 403 and PASSWORD not in r.text.lower() and Page(r.text).focused == ["name"]


def test_the_name_outlives_a_setup_pass_that_ended(world, idp):
    c, clock = world["client"], world["clock"]
    arrive(world, idp, OWNER)
    clock.move(61 * 60)
    code = a_code(world)
    r = c.post(OWNER, data={"name": NAME, "password": PASSWORD, "password_again": PASSWORD})
    assert r.status_code == 403 and "Enter the setup code first" in r.text and PASSWORD not in r.text
    p = Page(r.text)
    assert p.forms[OWNER]["name"]["value"] == NAME and p.focused == ["code"]
    assert c.post(OWNER, data={"code": code, "name": NAME, "password": PASSWORD, "password_again": PASSWORD},
                  follow_redirects=False).status_code == 303


def test_an_error_about_no_field_stands_above_the_form(world, idp):
    c = world["client"]
    arrive(world, idp, OWNER)
    world["fr"].owner.create("Robin", PASSWORD, PASSWORD)
    r = c.post(OWNER, data={"name": "Sam", "password": PASSWORD, "password_again": PASSWORD})
    assert r.status_code == 422 and r.text.index("already exists") < r.text.index("<form") and 'aria-invalid="' not in r.text
    assert Page(r.text).forms[OWNER]["name"]["value"] == "Sam"


def test_the_sign_in_keeps_the_name_and_where_to_go(world):
    c, clock = world["client"], world["clock"]
    key = with_app(world)
    r = c.post(LOCAL, data={"name": "sam", "password": "not the password", "next": "/app/tools"})
    assert "isn’t right" in said_at(r.text, LOCAL, "password")
    r = c.post(LOCAL, data={"name": "sam", "password": PASSWORD, "next": "/app/tools"})  # too soon
    form = Page(r.text).forms[LOCAL]
    assert r.status_code == 429 and form["name"]["value"] == "sam" and form["next"]["value"] == "/app/tools"
    clock.move(5)
    right = {"name": NAME, "password": PASSWORD, "next": "/app/tools"}
    c.post(LOCAL, data=right)
    wrong = "111111" if totp.code(key, int(clock() // 30)) != "111111" else "222222"
    assert "didn’t match" in said_at(c.post("/signin/local/digits", data={"digits": wrong}).text, "/signin/local/digits", "digits")
    r = c.post("/signin/local/digits", data={"digits": wrong})  # too soon: the password is not asked for again
    assert r.status_code == 429 and "Wait" in said_at(r.text, "/signin/local/digits", "digits")
    clock.move(6 * 60)  # that step is over: back to the first one, with the name and the page asked for
    r = c.post("/signin/local/digits", data={"digits": wrong})
    form = Page(r.text).forms[LOCAL]
    assert r.status_code == 403 and form["name"]["value"] == NAME and form["next"]["value"] == "/app/tools"
    c.cookies.delete("tw_signin_step")
    assert "that step has ended" in c.post("/signin/local/digits", data={"digits": wrong}).text


def test_a_wait_of_one_second_is_said_so(world):
    c, clock = world["client"], world["clock"]
    make_owner(world)
    c.post("/signin/sign-out")
    c.post(LOCAL, data={"name": "Sam", "password": "not the password"})
    clock.move(0.5)
    assert "Wait 1 second, then" in c.post(LOCAL, data={"name": "Sam", "password": PASSWORD}).text


# ------------------------------------------------------------------ the QR code


def read(svg: str, module: int = 4) -> list[str]:
    """The drawing painted as a browser would, then read with a real decoder. segno draws each row as lines one module
    thick: M x y starts, m dx dy moves on, h n draws."""
    side = int(re.search(r'viewBox="0 0 (\d+) \d+"', svg).group(1)) // 4  # type: ignore[union-attr]
    grey = [bytearray([255]) * (side * module) for _ in range(side * module)]
    x = y = 0.0
    for step, a, b in re.findall(r"([Mmh])(-?[\d.]+)(?: (-?[\d.]+))?", re.search(r'stroke="#000" d="([^"]+)"', svg).group(1)):  # type: ignore[union-attr]
        if step == "h":
            for row in range(int(y) * module, (int(y) + 1) * module):
                grey[row][int(x) * module:int(x + float(a)) * module] = bytes(int(a) * module)
            x += float(a)
        else:
            x, y = (float(a), float(b)) if step == "M" else (x + float(a), y + float(b))
    picture = memoryview(b"".join(grey)).cast("B", shape=[side * module, side * module])
    return [b.text for b in zxingcpp.read_barcodes(picture)]


def in_page(text: str) -> str:
    return re.search(r'<div class="qr">(<svg .*?</svg>)</div>', text, re.S).group(1)  # type: ignore[union-attr]


@pytest.mark.parametrize("name", ["Sam", NAME, "n" * 60, "名" * 60])
def test_the_picture_reads_back_as_the_address(name):
    link = totp.link(totp.new_secret(), name, "Tidewater")
    assert read(totp.qr_svg(link)) == [link]


def test_the_page_and_the_settings_page_show_the_same_code_also_after_wrong_digits(world):
    c = world["client"]
    make_owner(world, name=NAME)
    first = c.get("/signin/setup/authenticator")
    j = c.get("/api/v1/setup/authenticator")
    assert first.headers["cache-control"] == j.headers["cache-control"] == "no-store"
    again = c.post("/signin/setup/authenticator", data={"digits": "12345x"})
    assert again.headers["cache-control"] == "no-store" and "didn’t match" in said_at(
        again.text, "/signin/setup/authenticator", "digits")
    link = j.json()["link"]
    settings = urllib.parse.unquote(j.json()["qr"])
    lines = re.search(r"d=.(M4[^\"']+)", settings).group(1)  # type: ignore[union-attr]
    for text in (first.text, again.text):
        assert read(in_page(text)) == [link] and lines in in_page(text)
        assert f"<span>{j.json()['key'][:4]}</span><wbr>" in text
        assert "<script" not in text and "<img" not in text and "http" not in in_page(text)


def test_the_key_and_its_picture_are_in_no_log(world, caplog):
    caplog.set_level(logging.DEBUG)
    c = world["client"]
    make_owner(world)
    j = c.get("/api/v1/setup/authenticator").json()
    c.get("/signin/setup/authenticator")
    c.post("/signin/setup/authenticator", data={"digits": "12345x"})
    c.post("/signin/setup/authenticator", json={"digits": "12345x"})
    log = caplog.text + repr([r.__dict__ for r in caplog.records])
    for secret in (j["key"], j["grouped"], j["link"], j["qr"][300:500], PASSWORD):
        assert secret not in log


def test_someone_else_gets_no_picture(world):
    make_owner(world)
    stranger = TestClient(world["app"], base_url=BASE)
    assert "qr" not in stranger.get("/api/v1/setup/authenticator").json()
