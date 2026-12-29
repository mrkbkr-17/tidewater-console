"""Attacks on the first run and the owner's sign-in: requests at the same moment,
someone on the network with many addresses, a page in another tab, and an identity provider's answer that was replayed,
wrapped, meant for another console or names the owner. Offline, made-up values, a fake identity provider."""

from __future__ import annotations

import threading
import time

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeIdP
from test_first_run import BASE, PASSWORD, Clock, a_code, idp, idp_metadata, make_owner, quick_hashes, run_cli, same_umask, world  # noqa: F401
from tidewater_console.firstrun import cli, kdf, totp
from tidewater_console.firstrun.owner import Owner
from tidewater_console.firstrun.setup_code import SetupCode
from tidewater_console.signin.providers import Pending

AUDIENCE = "https://console.test/signin/saml"


def at(world, address: str, **kw) -> TestClient:
    return TestClient(world["app"], base_url=BASE, client=(address, 50000), **kw)


def while_hashing(monkeypatch, other):
    """Runs other() in a second thread while a code or password is being checked (a third of a second for real)."""
    real, started = kdf.check, threading.Event()

    def slow(secret, stored):
        started.set()
        time.sleep(0.2)
        return real(secret, stored)

    def run():
        started.wait(5)
        other()

    monkeypatch.setattr(kdf, "check", slow)
    t = threading.Thread(target=run)
    t.start()
    return t


# ------------------------------------------------------------------ the setup code, at the same moment


def test_a_new_code_made_during_a_wrong_try_is_kept(tmp_path, monkeypatch):
    # sudo tidewater-console setup-code is another process: it shares only the file with the console.
    console, command, new = SetupCode(tmp_path, Clock()), SetupCode(tmp_path, Clock()), []
    console.make("setup")
    t = while_hashing(monkeypatch, lambda: new.append(command.make("setup")))
    assert console.enter("AAAA-AAAA")[0] is None
    t.join(5)
    assert console.status().tries_left == 5 and console.enter(new[0])[0], "the wrong try put the old code back"


def test_the_old_code_is_not_brought_back_by_a_right_try(tmp_path, monkeypatch):
    console, command = SetupCode(tmp_path, Clock()), SetupCode(tmp_path, Clock())
    old = console.make("setup")
    t = while_hashing(monkeypatch, lambda: command.make("setup"))
    token, _ = console.enter(old)
    t.join(5)
    assert console.pass_ok(token) is None and console.enter(old)[0] is None


def test_many_wrong_tries_at_once_get_five_in_all(tmp_path):
    codes = [SetupCode(tmp_path, Clock()) for _ in range(12)]
    codes[0].make("setup")
    checked, real = [], kdf.check
    with pytest.MonkeyPatch.context() as m:
        m.setattr(kdf, "check", lambda *a: checked.append(1) or real(*a))
        threads = [threading.Thread(target=c.enter, args=("AAAA-AAAA",)) for c in codes]
        [t.start() for t in threads]
        [t.join(10) for t in threads]
    assert len(checked) == 5 and codes[0].status().state == "locked"


def test_a_recovery_code_sets_one_password_only(world, monkeypatch):
    # Two requests with the same pass at the same moment: the second finds the code spent.
    make_owner(world)
    fr, c = world["fr"], world["client"]
    c.post("/signin/setup/code", json={"code": fr.codes.make("recovery")})
    token = c.cookies.get("tw_setup")
    results = []

    def one(password):
        results.append(at(world, "192.0.2.7", cookies={"tw_setup": token}).post(
            "/signin/setup/owner", json={"name": "Sam", "password": password, "password_again": password}).status_code)

    real = fr.owner.replace
    monkeypatch.setattr(fr.owner, "replace", lambda *a, **k: (time.sleep(0.2), real(*a, **k))[1])
    threads = [threading.Thread(target=one, args=(f"password number {n} here",)) for n in range(2)]
    [t.start() for t in threads]
    [t.join(10) for t in threads]
    assert sorted(results) == [200, 403]


def test_a_pass_that_was_replaced_meanwhile_does_nothing_and_the_new_code_stays(world, monkeypatch):
    make_owner(world)
    fr, c = world["fr"], world["client"]
    c.post("/signin/setup/code", json={"code": fr.codes.make("recovery")})
    command, real, new, busy = SetupCode(world["folder"], world["clock"]), kdf.make, [], threading.Event()

    def slow(secret):
        if secret == "a brand new password":
            busy.set()
            time.sleep(0.2)
        return real(secret)

    monkeypatch.setattr(kdf, "make", slow)
    t = threading.Thread(target=lambda: (busy.wait(5), new.append(command.make("recovery"))))
    t.start()
    c.post("/signin/setup/owner", json={"name": "Sam", "password": "a brand new password"})
    t.join(5)
    assert command.status().state == "waiting" and command.enter(new[0])[0], "the new code was spent by the old pass"


# ------------------------------------------------------------------ the sign-in lock


def wrong(owner, clock, address, times=5):
    """times wrong tries from one address, each as soon as it may; the seconds it had to wait in all."""
    waited = 0
    for _ in range(times):
        while (stop := owner.gate(address)) is not None:
            waited += stop.seconds
            clock.move(stop.seconds)
        owner.sign_in("Sam", "not the password", address)
    return waited


def test_one_address_that_guesses_locks_only_itself(world):
    c, clock = world["client"], world["clock"]
    make_owner(world)
    bad = at(world, "192.0.2.66")
    for _ in range(5):
        r = bad.post("/signin/local", json={"name": "Sam Rivera", "password": "not the password"})
        clock.move(10)
    assert r.status_code == 429 and "locked for 15 minutes" in r.json()["error"]
    assert bad.post("/signin/local", json={"name": "Sam Rivera", "password": PASSWORD}).status_code == 429
    r = at(world, "192.0.2.10").post("/signin/local", json={"name": "Sam Rivera", "password": PASSWORD})
    assert r.status_code == 200, "someone else's wrong tries kept the owner out"


def test_many_addresses_do_not_help(tmp_path):
    clock = Clock()
    owner = Owner(tmp_path, clock)
    owner.create("Sam", PASSWORD, None)
    start, tries = clock(), 0
    for n in range(200):  # a new address for every try
        address = f"198.51.100.{n}"
        while (stop := owner.gate(address)) is not None:
            clock.move(stop.seconds)
        assert owner.sign_in("Sam", "not the password", address).result == "wrong"
        tries += 1
    assert clock() - start > (tries - 20) * 60, "about one try a minute for all addresses together"


def test_the_owners_own_address_is_not_slowed_by_others(tmp_path):
    clock = Clock()
    owner = Owner(tmp_path, clock)
    owner.create("Sam", PASSWORD, None, "192.0.2.10")
    for n in range(30):
        wrong(owner, clock, f"198.51.100.{n}", 1)
    assert owner.gate("203.0.113.5").result == "wait"  # an address nobody signed in from
    assert owner.sign_in("Sam", PASSWORD, "192.0.2.10").result == "ok"
    # It is not free to guess, though: five wrong tries lock it like any other.
    wrong(owner, clock, "192.0.2.10")
    assert owner.gate("192.0.2.10").result == "locked"


def test_the_slow_down_ends_after_a_quiet_hour(tmp_path):
    clock = Clock()
    owner = Owner(tmp_path, clock)
    owner.create("Sam", PASSWORD, None)
    for n in range(30):
        wrong(owner, clock, f"198.51.100.{n}", 1)
    clock.move(3601)
    for n in range(10):
        assert owner.sign_in("Sam", "not the password", f"203.0.113.{n}").result == "wrong"


def test_wrong_digits_lock_the_second_step_for_every_address(tmp_path):
    # Whoever types digits knows the password already: more addresses must not mean more guesses at six digits.
    clock = Clock()
    owner = Owner(tmp_path, clock)
    owner.create("Sam", PASSWORD, None)
    key = owner.totp_start()
    owner.totp_confirm(totp.code(key, int(clock() // 30)))
    for n in range(5):
        clock.move(60)
        assert owner.sign_in("Sam", PASSWORD, f"198.51.100.{n}").result == "totp"
        last = owner.sign_in_digits("12345x", f"198.51.100.{n}")
    assert last.result == "locked" and owner.gate("203.0.113.9").result == "locked"
    clock.move(15 * 60)
    assert owner.sign_in("Sam", PASSWORD, "203.0.113.9").result == "totp"
    assert owner.sign_in_digits(totp.code(key, int(clock() // 30)), "203.0.113.9").result == "ok"


def test_addresses_are_kept_as_one_per_network_and_not_for_ever(tmp_path):
    from tidewater_console.firstrun.owner import MAX_ADDRESSES, address_key
    assert address_key("2001:db8:1:2::1") == address_key("2001:db8:1:2:ffff::9") != address_key("2001:db8:1:3::1")
    assert address_key("::ffff:192.0.2.1") == address_key("192.0.2.1") == "192.0.2.1"
    assert address_key("") == address_key("made up") == "unknown"
    clock = Clock()
    owner = Owner(tmp_path, clock)
    owner.create("Sam", PASSWORD, None)
    for n in range(MAX_ADDRESSES + 40):
        wrong(owner, clock, f"198.18.{n // 250}.{n % 250}", 1)
    doc = owner._lock_doc()
    assert len(doc["addresses"]) <= MAX_ADDRESSES and owner.lock_path.stat().st_size < 48 * 1024
    clock.move(3 * 24 * 3600)
    wrong(owner, clock, "192.0.2.1", 1)
    assert list(owner._lock_doc()["addresses"]) == ["192.0.2.1"]


def test_two_tries_at_once_are_one_try(tmp_path):
    owners = [Owner(tmp_path, Clock()) for _ in range(6)]
    owners[0].create("Sam", PASSWORD, None)
    results = []
    threads = [threading.Thread(target=lambda o=o: results.append(o.sign_in("Sam", "not the password", "192.0.2.1").result))
               for o in owners]
    [t.start() for t in threads]
    [t.join(10) for t in threads]
    assert sorted(results) == ["wait"] * 5 + ["wrong"]


@pytest.mark.parametrize("listen", ["lan", "loopback", ""])
def test_a_caller_on_this_machine_cannot_name_another_address(tmp_path, listen):
    from test_first_run import env_for
    from tidewater_console.settings import load
    env = {**env_for(tmp_path), "TIDEWATER_CONSOLE_URL": "", "TIDEWATER_CONSOLE_LISTEN": listen}
    assert cli.serve_options(load(env), env, ensure=lambda f: "AA")["proxy_headers"] is False
    env["TIDEWATER_CONSOLE_URL"] = BASE  # a proxy stands in front: it says who is calling
    assert cli.serve_options(load(env), env, ensure=lambda f: "AA")["proxy_headers"] is True


# ------------------------------------------------------------------ what a stranger and another tab can do


def test_a_stranger_is_not_told_who_the_owner_is(world):
    c = world["client"]
    make_owner(world)
    assert "Sam Rivera" not in at(world, "192.0.2.66").get("/api/v1/setup").text
    assert at(world, "192.0.2.66").get("/api/v1/setup").json()["authenticator"] is None
    assert c.get("/api/v1/setup").json()["owner_name"] == "Sam Rivera"


def test_recovery_ends_a_sign_in_of_the_same_second(world):
    c = world["client"]
    make_owner(world)
    other = at(world, "192.0.2.7")
    other.post("/signin/setup/code", json={"code": world["fr"].codes.make("recovery")})
    assert other.post("/signin/setup/owner", json={"name": "Sam", "password": "a brand new password"}).status_code == 200
    assert c.get("/api/v1/me").status_code == 401 and other.get("/api/v1/me").status_code == 200


@pytest.mark.parametrize("path", ["/signin/setup", "/signin/local", "/signin/signed-out", "/app/", "/healthz", "/api/v1/setup"])
def test_no_page_can_be_framed(world, path):
    make_owner(world)
    r = world["client"].get(path)
    assert r.headers["x-frame-options"] == "DENY" and "frame-ancestors 'none'" in r.headers["content-security-policy"]


def test_the_sign_in_pages_run_no_script(world):
    make_owner(world, name="<script>alert(1)</script>")
    for path in ("/signin/local", "/signin/setup/authenticator"):
        r = world["client"].get(path)
        policy = r.headers["content-security-policy"]
        assert "default-src 'none'" in policy and "unsafe-inline" not in policy and "<script" not in r.text
        assert 'style="' not in r.text


@pytest.mark.parametrize("path", ["/signin/setup/code", "/signin/setup/owner", "/signin/setup/authenticator", "/signin/local",
                                  "/signin/setup/authenticator/skip", "/signin/local/digits", "/api/v1/identity-center/file",
                                  "/api/v1/identity-center/test", "/api/v1/identity-center/group", "/api/v1/identity-center/activate"])
def test_another_site_cannot_post_to_any_first_run_address(world, path):
    make_owner(world)
    for headers in ({"origin": "https://elsewhere.test"}, {"origin": "null"}, {"origin": "https://console.test:9999"},
                    {"origin": BASE, "sec-fetch-site": "same-site"}):
        assert world["client"].post(path, data={"code": "x"}, headers=headers).status_code == 403


def test_a_link_on_another_site_does_not_fix_the_consoles_address(world):
    c = world["client"]
    make_owner(world)
    assert c.get("/signin/identity-center/metadata.xml", headers={"sec-fetch-site": "cross-site"}).status_code == 403
    assert c.get("/api/v1/identity-center").json()["base"] == ""
    assert c.get("/signin/identity-center/metadata.xml", headers={"sec-fetch-site": "same-origin"}).status_code == 200


@pytest.mark.parametrize("target", ["//elsewhere.test", "https://elsewhere.test", "/\\elsewhere.test", "/app/..//elsewhere.test",
                                    "/app@elsewhere", "/app\t//x", "javascript:alert(1)"])
def test_sign_in_goes_only_to_this_console(world, target):
    make_owner(world)
    r = world["client"].post("/signin/local", data={"name": "Sam Rivera", "password": PASSWORD, "next": target},
                             follow_redirects=False)
    assert r.headers["location"] == "/app/"


# ------------------------------------------------------------------ the identity provider's answer


@pytest.fixture()
def connected(world, idp):  # noqa: F811
    c = world["client"]
    make_owner(world)
    c.post("/api/v1/identity-center/file", content=idp_metadata(idp))
    rid = FakeIdP.request_id(c.post("/api/v1/identity-center/test", json={}).json()["go"])
    world["test_answer"] = idp.response(in_response_to=rid, audience=AUDIENCE)
    c.post("/signin/saml/acs", data={"SAMLResponse": world["test_answer"], "RelayState": rid})
    world["test_rid"] = rid
    assert c.post("/api/v1/identity-center/activate", json={"admins": "edw-admins"}).status_code == 200
    return world


def begin(c) -> str:
    return FakeIdP.request_id(c.get("/signin/external", follow_redirects=False).headers["location"])


def answer(c, response, rid):
    return c.post("/signin/saml/acs", data={"SAMLResponse": response, "RelayState": rid}, follow_redirects=False)


def test_an_answer_works_once(connected, idp):  # noqa: F811
    c = at(connected, "192.0.2.7")
    rid = begin(c)
    good = idp.response(in_response_to=rid, audience=AUDIENCE)
    assert answer(c, good, rid).status_code == 303
    thief = at(connected, "192.0.2.66")
    assert answer(thief, good, rid).status_code == 403 and answer(thief, good, begin(thief)).status_code == 403
    # Nor does the answer to the test sign-in sign anyone in.
    assert answer(thief, connected["test_answer"], connected["test_rid"]).status_code == 403
    assert thief.get("/api/v1/me").status_code == 401


@pytest.mark.parametrize("change", [
    {"audience": "https://other-console.test/signin/saml"}, {"recipient": "https://other-console.test/signin/saml/acs"},
    {"issuer": "https://other-idp.test/saml"}, {"tamper": "wrap"}, {"tamper": "email"}, {"sign": "none"}, {"in_response_to": None},
    {"in_response_to": "tw_made_up"}])
def test_an_answer_for_another_console_or_changed_on_the_way_is_refused(connected, idp, change):  # noqa: F811
    c = at(connected, "192.0.2.66")
    rid = begin(c)
    r = answer(c, idp.response(**{"in_response_to": rid, "audience": AUDIENCE, **change}), rid)
    assert r.status_code == 403 and c.get("/api/v1/me").status_code == 401


@pytest.mark.parametrize("place", ["before", "extension", "object", "around"])
def test_a_wrapped_answer_never_signs_the_other_person_in(connected, idp, place):  # noqa: F811
    """The known signature wrapping shapes: the signed assertion moved aside, an unsigned one where it is read."""
    import base64
    import copy
    from lxml import etree
    c = at(connected, "192.0.2.66")
    rid = begin(c)
    root = etree.fromstring(base64.b64decode(idp.response(in_response_to=rid, audience=AUDIENCE, groups=("readers",))))
    ns = {"a": "urn:oasis:names:tc:SAML:2.0:assertion", "d": "http://www.w3.org/2000/09/xmldsig#"}
    signed = root.find("a:Assertion", ns)
    evil = copy.deepcopy(signed)
    evil.find("a:Subject/a:NameID", ns).text = "u-evil"
    evil.findall(".//a:AttributeValue", ns)[-1].text = "edw-admins"
    sig = evil.find("d:Signature", ns)
    where = root.index(signed)
    root.remove(signed)
    if place == "before":            # both beside each other, the unsigned one first
        evil.remove(sig)
        evil.set("ID", "_evil")
        root.insert(where, evil)
        root.append(signed)
    elif place == "extension":       # the signed one hidden in the Response's Extensions, its ID kept
        evil.remove(sig)
        evil.set("ID", "_evil")
        ext = etree.SubElement(root, "{urn:oasis:names:tc:SAML:2.0:protocol}Extensions")
        ext.append(signed)
        root.append(evil)
    elif place == "object":          # the unsigned one carries the signature, the signed one inside ds:Object
        evil.set("ID", "_evil")
        etree.SubElement(sig, "{http://www.w3.org/2000/09/xmldsig#}Object").append(signed)
        root.append(evil)
    else:                            # the unsigned one around the signed one, with the same ID
        evil.remove(sig)
        evil.append(signed)
        root.append(evil)
    r = answer(c, base64.b64encode(etree.tostring(root)).decode(), rid)
    assert r.status_code == 403 and c.get("/api/v1/me").status_code == 401


def test_a_person_the_provider_calls_owner_is_not_the_owner(connected, idp):  # noqa: F811
    c = at(connected, "192.0.2.66")
    rid = begin(c)
    r = answer(c, idp.response(user_id="owner", in_response_to=rid, audience=AUDIENCE), rid)
    assert r.status_code == 403 and c.get("/api/v1/setup/authenticator").status_code == 401


def test_an_answer_made_of_entities_is_refused_quickly(connected):
    import base64
    entities = '<!ENTITY a0 "xxxxxxxxxx">' + "".join(f'<!ENTITY a{n} "{f"&a{n - 1};" * 10}">' for n in range(1, 10))
    raw = f'<!DOCTYPE r [{entities}]><r b="&a9;">&a9;</r>'.encode()
    began = time.monotonic()
    r = answer(connected["client"], base64.b64encode(raw).decode(), "tw_x")
    assert r.status_code == 403 and time.monotonic() - began < 2


def test_sign_ins_started_and_never_finished_are_not_kept_without_end():
    from datetime import datetime, timezone
    pending, now = Pending(), datetime.now(timezone.utc)
    for n in range(Pending.MOST + 50):
        pending.add(f"r{n}", "/app/", now)
    assert len(pending.requests) == Pending.MOST and pending.outstanding(f"r{Pending.MOST + 49}", now)
