"""A sign-in with the admin account's old password ends when a recovery code sets a new one, also one that is only half done."""

from __future__ import annotations

from test_signin_rule import PASSWORD, w  # noqa: F401 (the fixture)
from tidewater_console.firstrun import totp

NEW = "four other new words"


def recover(w):  # noqa: F811
    """The owner sets a new password with a recovery code, in a browser of their own."""
    c = w.browser()
    code = w.app.state.first_run.codes.make("recovery")
    assert c.post("/signin/setup/code", json={"code": code}).status_code == 200
    assert c.post("/signin/setup/owner", json={"name": "Sam", "password": NEW, "password_again": NEW}).status_code == 200
    return c


def turn_on_digits(w, c, steps_ago: int = 0):  # noqa: F811
    """Turns on the authenticator app; gives what makes its digits, now or some steps of 30 seconds later."""
    key = c.get("/api/v1/setup/authenticator").json()["key"]
    step = int(w.app.state.first_run.clock() // 30)
    assert c.post("/signin/setup/authenticator", json={"digits": totp.code(key, step - steps_ago)}).status_code == 200
    return lambda later: totp.code(key, step + later)


def test_the_step_with_the_digits_ends_with_the_password_it_began_with(w):  # noqa: F811
    turn_on_digits(w, w.owner)
    old = w.browser()
    assert old.post("/signin/local", json={"name": "Sam", "password": PASSWORD}).json()["digits"] is True
    digits = turn_on_digits(w, recover(w), steps_ago=1)
    r = old.post("/signin/local/digits", json={"digits": digits(0)})
    assert r.status_code == 403 and "that step has ended" in r.json()["error"]
    assert old.get("/api/v1/me").status_code == 401
    # The right password still gets in, and with the digits the old step did not use up.
    new = w.browser()
    assert new.post("/signin/local", json={"name": "Sam", "password": NEW}).json()["digits"] is True
    assert new.post("/signin/local/digits", json={"digits": digits(0)}).status_code == 200
    assert new.get("/api/v1/me").status_code == 200


def test_a_password_replaced_while_it_was_checked_opens_nothing(w, monkeypatch):  # noqa: F811
    owner = w.app.state.first_run.owner
    checked = owner.sign_in
    owners = []

    def replaced_meanwhile(*what):
        attempt = checked(*what)
        monkeypatch.setattr(owner, "sign_in", checked)
        owners.append(recover(w))
        return attempt
    monkeypatch.setattr(owner, "sign_in", replaced_meanwhile)
    old = w.browser()
    assert old.post("/signin/local", json={"name": "Sam", "password": PASSWORD}).status_code == 403
    assert old.get("/api/v1/me").status_code == 401 and owners[0].get("/api/v1/me").status_code == 200
