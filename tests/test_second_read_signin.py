"""Attacks on the sign-in's joined checks (signed_note.py, check_test_answer), written by a second reader: a note for one use shown for
another, times that are no times, an answer used twice, a cookie after its sign-out. Offline: made-up keys and people."""

from __future__ import annotations

import pytest

from fake_idp import ACS, IDP_ENTITY, IDP_SSO, SP_ENTITY, FakeClock, FakeIdP
from test_end_user_services import ADMINS
from test_end_user_services_switch import run_test, world  # noqa: F401 (the fixture)
from test_one_place_signin import NOW, READERS, SECRET, by_hand
from tidewater_console import session, signed_note
from tidewater_console.plugins.client import sign_alone, sign_person
from tidewater_console.signin.providers import Pending, check_test_answer
from tidewater_console.signin.saml import SamlRefused, SamlSettings

each_reader = pytest.mark.parametrize("name", list(READERS))


# --- signed notes: every one is signed with the right key here, so only what the note says can stop it -------------

@each_reader
def test_the_note_for_tell_me_opens_nothing_else(name):
    assert not READERS[name].takes(sign_alone(SECRET, "lamps", now=NOW))


@each_reader
@pytest.mark.parametrize("aud", [None, "", [], ["lamps"], {"lamps": 1}, True, 0, "Lamps", "lamps ", "tidewater-consoles"])
def test_whom_a_note_is_for_is_that_very_word(name, aud):
    # Also for a cookie, which names nobody: one that does, even as null, is no cookie.
    reader = READERS[name]
    assert not reader.takes(by_hand(reader.word, {**reader.payload, "aud": aud}))


@each_reader
def test_a_note_without_a_time_it_ends_is_refused(name):
    reader = READERS[name]
    assert not reader.takes(by_hand(reader.word, {k: v for k, v in reader.payload.items() if k != "exp"}))
    for exp in (None, True, str(NOW + 60), [NOW + 60], NOW + 60.5, float("inf"), float("nan"), -1, 0, NOW):
        assert not reader.takes(by_hand(reader.word, {**reader.payload, "exp": exp})), exp


@pytest.mark.parametrize("name, ahead", [("tool", 5), ("app", 60)])
def test_a_short_note_is_not_from_later_and_lives_two_minutes_at_most(name, ahead):
    reader = READERS[name]

    def takes(iat, exp) -> bool:
        return reader.takes(by_hand(reader.word, {**reader.payload, "iat": iat, "exp": exp}))
    assert takes(NOW + ahead, NOW + ahead + 120) and not takes(NOW + ahead + 1, NOW + ahead + 121)
    assert not takes(NOW, NOW + 121) and not takes(NOW - 60, NOW + 61) and not takes(0, NOW + 60)
    for iat in (None, True, str(NOW), float(NOW), float("-inf")):
        assert not takes(iat, NOW + 60), iat


def test_a_cookie_is_over_after_sign_out_and_no_note_brings_it_back():
    clock = [float(NOW)]
    sessions = session.Sessions(SECRET.encode(), lambda: clock[0])
    old, other_browser = (sessions.issue("u-ana", "Ana", ["reader"], 600) for _ in range(2))
    assert sessions.check(old) and sessions.check(old, sign_out=True)
    assert sessions.check(old) is None and sessions.check(other_browser) is None
    assert sessions.check(sign_person(SECRET, "u-ana", "Ana", ["reader"], "lamps", now=NOW)) is None
    new = sessions.issue("u-ana", "Ana", ["reader"], 600)
    assert sessions.check(new) and sessions.check(old) is None  # the next sign-in does not wake the old one
    clock[0] += 600
    assert sessions.check(new) is None


def test_no_caller_can_forget_the_time_or_whom_a_note_is_for():
    note = by_hand("v1", READERS["tool"].payload)
    for forgot in ({}, {"now": NOW}, {"to": "lamps"}):
        with pytest.raises(TypeError):
            signed_note.check(SECRET.encode(), "v1", note, **forgot)
    assert signed_note.check(SECRET.encode(), "v1", note, to="lamps", now=NOW) == READERS["tool"].payload
    assert signed_note.check(SECRET.encode(), "v1", note, to="garden", now=NOW) is None
    assert signed_note.check(SECRET.encode(), "v1", note, to=None, now=NOW) is None


# --- the answer to a test sign-in ----------------------------------------------------------------------------------

def of(idp: FakeIdP) -> SamlSettings:
    return SamlSettings(sp_entity_id=SP_ENTITY, acs_url=ACS, idp_entity_id=IDP_ENTITY, idp_sso_url=IDP_SSO, idp_cert=idp.cert)


def test_an_answer_with_a_very_long_id_counts_once_too():
    # Only the first 200 letters of its ID are remembered.
    idp, pending = FakeIdP(FakeClock()), Pending()
    value = idp.response(assertion_id="_" + "a" * 300)
    assert check_test_answer(value, of(idp), "tw_one", idp.clock(), pending)
    with pytest.raises(SamlRefused, match="already used"):
        check_test_answer(value, of(idp), "tw_two", idp.clock(), pending)


def test_a_refusal_repeats_nothing_from_the_answer():
    idp = FakeIdP(FakeClock())
    for how in ({"issuer": "https://spy.test/a"}, {"audience": "https://spy.test/a"}, {"recipient": "https://spy.test/a"}, {"in_response_to": "tw_spy.test"},
                {"status": "spy.test"}, {"user_id": "spy.test" * 40}, {"key": idp.other_key, "name": "spy.test"}):
        with pytest.raises(SamlRefused) as e:
            check_test_answer(idp.response(**how), of(idp), "tw_one", idp.clock(), Pending())
        assert "spy.test" not in str(e.value) + e.value.reason, how


def post(c, value: str, rid: str = ""):
    return c.post("/signin/saml/acs", data={"SAMLResponse": value, "RelayState": rid})


@pytest.mark.end_user_services
def test_an_answer_used_for_a_test_signs_nobody_in(world):  # noqa: F811
    # An answer that names no request (AWS's tile, with the sign-in from the settings file) fits a test and a real sign-in alike.
    admin = world.sign_in(usernames=("alex.moreno",))
    value = world.idp.response(usernames=("alex.moreno",), groups=ADMINS)
    world.idp.response, made = lambda **kw: value, world.idp.response
    c, _ = run_test(world, admin)
    world.idp.response = made
    assert world.mine.last["state"] == "worked"
    r = post(c, value)
    assert r.status_code == 403 and "already used" in r.text and session.COOKIE not in c.cookies


@pytest.mark.end_user_services
def test_an_answer_that_signed_somebody_in_is_no_good_for_a_test(world):  # noqa: F811
    admin = world.sign_in(usernames=("alex.moreno",))
    value = world.idp.response(usernames=("alex.moreno",), groups=ADMINS)
    assert post(admin, value).status_code == 303
    world.idp.response = lambda **kw: value
    run_test(world, admin)
    assert world.mine.last["state"] == "refused"
