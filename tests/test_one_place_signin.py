"""The checks that several parts of the sign-in share, held for every part that uses them: a signed note (the session cookie, the note to a
tool, the End user services app's note) and AWS's answer to a test sign-in (a new file, "Test it again", End user services, a new group
for admins). What a good one looks like, and the attacks on each. Offline: made-up keys and people, a made-up identity provider."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
from datetime import timedelta
from typing import Any, Callable, NamedTuple

import httpx
import pytest
from fastapi.testclient import TestClient

from fake_idp import ACS, IDP_ENTITY, IDP_SSO, SP_ENTITY, FakeClock, FakeIdP
from test_end_user_services_switch import HOME, SWITCH, world  # noqa: F401 (the fixture)
from test_first_run import idp_metadata
from test_people_groups import NEW, TO_NEW
from test_people_groups import World as GroupWorld
from test_signin_rule import IC
from test_signin_rule import World as RuleWorld
from tidewater_console import end_user_api, sample, session, signed_note
from tidewater_console.firstrun import kdf
from tidewater_console.plugins.client import sign_alone, sign_person
from tidewater_console.signin.providers import Pending, check_test_answer
from tidewater_console.signin.saml import SamlRefused, SamlSettings

NOW = 1_800_000_000
SECRET, OTHER = "one-made-up-key-" * 3, "another-made-up-key-" * 3


# --- signed notes --------------------------------------------------------------------------------------------------

def by_hand(word: str, payload: Any, key: str = SECRET) -> str:
    """A note as the contract writes it, made here without the console's code: this format may not change."""
    raw = payload if isinstance(payload, bytes) else json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    body = base64.urlsafe_b64encode(raw).rstrip(b"=").decode()
    return f"{word}.{body}.{base64.urlsafe_b64encode(hmac.new(key.encode(), f'{word}.{body}'.encode(), hashlib.sha256).digest()).rstrip(b'=').decode()}"


COOKIE = {"sub": "u-ana", "name": "Ana", "roles": ["reader"], "iat": NOW, "exp": NOW + 120, "nonce": "made-up"}
PERSON = {"sub": "u-ana", "name": "Ana", "roles": ["reader"], "team": False, "aud": "lamps", "iat": NOW, "exp": NOW + 120}
APP = {"sub": end_user_api.APP_ID, "aud": end_user_api.CONSOLE_ID, "iat": NOW, "exp": NOW + 120}


class Reader(NamedTuple):
    word: str
    payload: dict[str, Any]
    takes: Callable[..., bool]  # (note, key, now)


READERS = {
    "session": Reader("v1", COOKIE, lambda note, key=SECRET, now=NOW: session.read(key.encode(), note, now) is not None),
    "tool": Reader("v1", PERSON, lambda note, key=SECRET, now=NOW: sample.read_person(key, note, "lamps", now) is not None),
    "app": Reader(end_user_api.APP_WORD, APP, lambda note, key=SECRET, now=NOW: end_user_api._signed_by(key, note, now)),
}


@pytest.fixture(params=list(READERS))
def reader(request) -> Reader:
    return READERS[request.param]


def test_a_note_in_todays_format_is_taken_so_people_stay_signed_in_over_an_update(reader):
    assert reader.takes(by_hand(reader.word, reader.payload))


def test_the_console_writes_notes_in_todays_format():
    assert sign_person(SECRET, "u-ana", "Ana", ["reader"], "lamps", now=NOW) == by_hand("v1", PERSON)
    assert sign_alone(SECRET, "lamps", now=NOW) == by_hand("v1-needs", {"sub": "console", "aud": "lamps", "iat": NOW, "exp": NOW + 120})
    assert signed_note.sign(SECRET.encode(), end_user_api.APP_WORD, APP) == by_hand(end_user_api.APP_WORD, APP)
    cookie = session.make(SECRET.encode(), "u-ana", "Ana", ["reader"], 120, NOW)
    said = json.loads(base64.urlsafe_b64decode(cookie.split(".")[1] + "=="))
    assert {**said, "nonce": "made-up"} == COOKIE and cookie == by_hand("v1", said)


def test_a_changed_cut_or_odd_note_is_refused(reader):
    good = by_hand(reader.word, reader.payload)
    word, body, sig = good.split(".")
    changed = by_hand(reader.word, {**reader.payload, "roles": ["tidewater_admin"], "exp": NOW + 119}).split(".")[1]
    other_sig = ("A" if sig[0] != "A" else "B") + sig[1:]
    for bad in (f"{word}.{changed}.{sig}", f"{word}.{body}.{other_sig}", f"{word}.{body}.{sig[:-1]}", f"{word}.{body[:-1]}.{sig}", f"{word}.{body}.",
                f"{word}.{body}", f"{word}.{body}.{sig}=", f"{good}.{sig}", f"{word}.{sig}.{body}", f"{body}.{sig}", "", ".", "..", "...",
                f"{word}.{body}.{chr(233)}{sig[1:]}", f"{chr(0x2603)}.{body}.{sig}", good.upper(), " " + good, good + "\n", "A" * 300_000,
                f"{word}.{'A' * 300_000}.{sig}"):
        assert not reader.takes(bad), bad[:80]


def test_a_note_that_is_signed_but_no_json_object_is_refused(reader):
    for raw in (b"", b"[1]", b'"text"', b"7", b"null", b"{half", bytes([255, 254]), b"[" * 5000 + b"]" * 5000):
        assert not reader.takes(by_hand(reader.word, raw)), raw[:20]


def test_an_expired_note_and_a_wrong_key_are_refused(reader):
    good = by_hand(reader.word, reader.payload)
    assert reader.takes(good, now=NOW + 119) and not reader.takes(good, now=NOW + 120)
    assert not reader.takes(good, key=OTHER) and not reader.takes(by_hand(reader.word, reader.payload, OTHER))


def test_a_note_that_is_too_long_is_refused_though_it_is_signed(reader):
    assert not reader.takes(by_hand(reader.word, {**reader.payload, "name": "a" * 20_000}))


# Every note is signed with the same key here, which no console does: the note alone has to say what it is for.
@pytest.mark.parametrize("reads, made", [("tool", "session"), ("tool", "app"), ("session", "app"), ("session", "tool"), ("app", "session"), ("app", "tool")])
def test_a_note_for_one_use_is_no_note_for_another(reads, made):
    assert not READERS[reads].takes(by_hand(READERS[made].word, READERS[made].payload))


def test_the_word_in_front_is_signed_and_other_names_are_refused(reader):
    for word in {"v1", "v1-app", "v1-needs", "v2", "V1", ""} - {reader.word}:
        good = by_hand(word, reader.payload)
        assert not reader.takes(good) and not reader.takes(reader.word + good[len(word):]), word
    if "aud" in reader.payload:
        assert not reader.takes(by_hand(reader.word, {**reader.payload, "aud": "garden"}))


# --- the answer to a test sign-in ----------------------------------------------------------------------------------

class Place:
    """One of the four places that send an admin to AWS for a test. begin(): the test's ID. worked(r): whether that answer counted."""

    def __init__(self, w: Any, admin: Any, begin: Callable[[], str], worked: Callable[[Any], bool], groups: tuple[str, ...]) -> None:
        self.w, self.admin, self.begin, self.worked, self.groups = w, admin, begin, worked, groups

    def made(self, rid: str | None, **how: Any) -> str:
        return self.w.idp.response(**{"user_id": "u-ana", "groups": self.groups, "usernames": ("ana",), "in_response_to": rid, **how})

    def send(self, rid: str, value: str, c: Any = None) -> Any:
        r = (c or self.admin).post("/signin/saml/acs", data={"RelayState": rid, "SAMLResponse": value})
        assert r.status_code in (303, 400, 403) and session.COOKIE + "=" not in r.headers.get("set-cookie", "")  # a test signs nobody in
        return r


def go(r: Any) -> str:
    assert r.status_code == 200, r.text
    return FakeIdP.request_id(r.json()["go"])


@pytest.fixture()
def place(request, tmp_path, monkeypatch) -> Place:
    monkeypatch.setattr(kdf, "N", 2 ** 10)  # quick password hashes
    if request.param == "end user services":
        w = request.getfixturevalue("world")
        admin = w.sign_in(usernames=("alex.moreno",))

        def test_it() -> str:
            w.mine.last = None
            return go(admin.post(SWITCH + "/test", json={}, headers=HOME))
        return Place(w, admin, test_it, lambda r: (w.mine.last or {}).get("state") == "worked", ("crew",))
    if request.param == "new group":
        w = GroupWorld(tmp_path)
        w.both()
        w.post("/admins/new", TO_NEW)
        return Place(w, w.owner, lambda: go(w.post("/admins/check")), lambda r: w.how()["state"] == "in", (NEW,))
    w = RuleWorld(tmp_path)
    if request.param == "test it again":
        w.on()
        return Place(w, w.owner, lambda: go(w.owner.post(IC + "/test?what=active", json={})),
                     lambda r: r.headers.get("location") == "/app/settings/sign-in", ("crew",))
    assert w.owner.post(IC + "/file", content=idp_metadata(w.idp)).status_code == 200
    return Place(w, w.owner, lambda: go(w.owner.post(IC + "/test", json={})), lambda r: r.headers.get("location") == "/app/sign-in/admins", ("crew",))


PLACES = ["new file", "test it again", pytest.param("end user services", marks=pytest.mark.end_user_services), "new group"]
everywhere = pytest.mark.parametrize("place", PLACES, indirect=True)


def other_signature(value: str) -> str:
    head, mark, rest = base64.b64decode(value).partition(b"SignatureValue>")
    assert mark
    return base64.b64encode(head + mark + (b"A" if rest[:1] != b"A" else b"B") + rest[1:]).decode()


@everywhere
def test_a_good_answer_counts_and_every_forged_one_is_refused(place):
    key = place.w.idp.other_key
    attacks: dict[str, Callable[[str], str]] = {
        "changed": lambda rid: place.made(rid, tamper="email"),
        "changed signature": lambda rid: other_signature(place.made(rid)),
        "cut": lambda rid: place.made(rid)[:-400],
        "empty": lambda rid: "",
        "too long": lambda rid: place.made(rid) + "A" * 300_000,
        "expired": lambda rid: place.made(rid, lifetime=timedelta(minutes=-10)),
        "wrong key": lambda rid: place.made(rid, key=key),
        "other issuer": lambda rid: place.made(rid, issuer="https://other.test/saml"),
        "other audience": lambda rid: place.made(rid, audience="https://other.test/signin/saml"),
        "other address": lambda rid: place.made(rid, recipient="https://other.test/signin/saml/acs"),
        "for somebody else's request": lambda rid: place.made("tw_somebody_elses"),
        "refused by AWS": lambda rid: place.made(rid, status="urn:oasis:names:tc:SAML:2.0:status:Responder"),
    }
    for name, attack in attacks.items():
        rid = place.begin()
        assert not place.worked(place.send(rid, attack(rid))), name
    rid = place.begin()
    assert place.worked(place.send(rid, place.made(rid)))


@everywhere
def test_an_answer_in_another_browser_does_not_count_and_the_test_stays_open(place):
    rid = place.begin()
    value = place.made(rid)
    other = TestClient(place.w.app, base_url=str(place.admin.base_url), follow_redirects=False)
    assert not place.worked(place.send(rid, value, other))
    assert place.worked(place.send(rid, value))


@everywhere
def test_an_answer_counts_once(place):
    rid = place.begin()
    value = place.made(rid)
    assert place.worked(place.send(rid, value))
    assert place.send(rid, value).status_code in (400, 403)  # its test is over
    again = place.begin()
    assert not place.worked(place.send(again, value))  # nor for the next test


@everywhere
def test_an_answer_that_names_no_request_counts_once_at_most(request, place):
    # Only a sign-in from the settings file takes one at all, as the tile in AWS's access portal sends it; there, End user services tests it.
    tile = request.node.callspec.params["place"] == "end user services"
    rid = place.begin()
    value = place.made(None)
    assert place.worked(place.send(rid, value)) is tile
    again = place.begin()
    assert not place.worked(place.send(again, value))


def test_a_used_answer_stays_used_for_as_long_as_a_clock_that_is_behind_would_take_it():
    idp, pending = FakeIdP(FakeClock()), Pending()
    s = SamlSettings(sp_entity_id=SP_ENTITY, acs_url=ACS, idp_entity_id=IDP_ENTITY, idp_sso_url=IDP_SSO, idp_cert=idp.cert)
    value = idp.response()  # good for 5 minutes, and 2 more for the clocks
    assert check_test_answer(value, s, "tw_one", idp.clock(), pending).directory_id == "u-robin"
    idp.clock.move(minutes=6)
    assert check_test_answer(value, s, "tw_two", idp.clock(), Pending()).directory_id == "u-robin"  # never used there
    with pytest.raises(SamlRefused, match="already used"):
        check_test_answer(value, s, "tw_two", idp.clock(), pending)


@everywhere
def test_of_two_answers_at_once_one_counts(place):
    rid = place.begin()
    sent = {"RelayState": rid, "SAMLResponse": place.made(rid)}

    async def both() -> list[Any]:
        # One event loop, as the real server has.
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=place.w.app), base_url=str(place.admin.base_url),
                                     cookies=dict(place.admin.cookies)) as c:
            return await asyncio.gather(*(c.post("/signin/saml/acs", data=sent) for _ in range(2)))

    first, second = sorted(asyncio.run(both()), key=lambda r: r.status_code)
    assert first.status_code == 303 and place.worked(first)
    assert second.status_code in (400, 403)
