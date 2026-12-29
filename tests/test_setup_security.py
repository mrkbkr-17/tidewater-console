"""The security read of January's first setup: each test holds one thing it looked at. Offline: made-up
people, numbers and identity provider."""

from __future__ import annotations

import base64
import re
from datetime import datetime, timedelta, timezone

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID, ObjectIdentifier

from test_first_run import idp_metadata
from test_setup_path import ACCOUNT, IC, MINE, world  # noqa: F401 (world is a fixture)
from test_signin_choice import CHOICE, PASSWORD, aws_offered


def large_certificate() -> bytes:
    """A certificate that can be read and is far larger than any real one."""
    key, name = ec.generate_private_key(ec.SECP256R1()), x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "made-up")])
    now = datetime.now(timezone.utc)
    return (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(1)
            .not_valid_before(now).not_valid_after(now + timedelta(days=9))
            .add_extension(x509.UnrecognizedExtension(ObjectIdentifier("1.2.3.4"), b"a" * 60_000), False)
            .sign(key, hashes.SHA256()).public_bytes(serialization.Encoding.DER))


def test_a_file_too_large_to_keep_is_refused_and_the_sign_in_stays_on(world):
    c = world.make_owner()
    world.turn_on_aws(c)
    before = (world.folder / "identity-center.json").read_bytes()
    cert = b"<ds:X509Certificate>" + base64.b64encode(large_certificate()) + b"</ds:X509Certificate>"
    r = c.post(IC + "/file", content=re.sub(rb"<ds:X509Certificate>.*</ds:X509Certificate>", cert, idp_metadata(world.idp), flags=re.S))
    assert r.status_code == 422 and "too large" in r.json()["error"]
    assert (world.folder / "identity-center.json").read_bytes() == before and c.get(IC).json()["on"] is True
    world.start()  # it was kept before, could not be read back, and AWS sign-in was off for everyone from here on
    assert aws_offered(world)


BOMB = b"".join(b'<!ENTITY a%d "%s">' % (n, (b"&a%d;" % (n - 1) if n else b"aaaaaaaaaa") * 10) for n in range(9))


@pytest.mark.parametrize("raw", [
    b"<!DOCTYPE a [" + BOMB + b']><a b="&a8;"/>', b"<!DOCTYPE a [" + BOMB + b"]><a>&a8;</a>",
    b'<!DOCTYPE a SYSTEM "http://127.0.0.1:9/x.dtd"><a/>', b'<!DOCTYPE a [<!ENTITY % p SYSTEM "file:///etc/hostname"> %p;]><a/>',
    '<?xml version="1.0" encoding="utf-16"?><!DOCTYPE a [<!ENTITY x "y">]><a/>'.encode("utf-16"),
    b"<a>" * 60_000, b"\0" * 1000, b'<?xml version="1.0" encoding="made-up"?><a/>'])
def test_hostile_xml_is_refused_and_keeps_nothing(world, raw):
    c = world.make_owner()
    r = c.post(IC + "/file", content=raw)
    assert r.status_code == 422 and c.get(IC).json()["file_saved"] is False


def test_the_number_is_changed_only_by_json_from_the_consoles_own_pages(world):
    c = world.make_owner()
    assert c.post(ACCOUNT, data={"number": MINE}).status_code == 415
    for headers in ({"origin": ""}, {"origin": "null"}, {"sec-fetch-site": "same-site"}, {"sec-fetch-site": "cross-site"}):
        assert c.post(ACCOUNT, json={"number": MINE}, headers=headers).status_code == 403
    r = c.post(ACCOUNT, content=b'{"number":"' + b"4" * 1_100_000 + b'"}', headers={"content-type": "application/json"})
    assert r.status_code == 413
    r = c.get(ACCOUNT)
    assert r.json() == {"number": None} and r.headers["cache-control"] == "no-store"


def test_a_skip_turns_no_sign_in_on_and_makes_nobody_an_admin(world):
    c = world.make_owner()
    c.post(IC + "/file", content=idp_metadata(world.idp))
    assert world.browser().post(CHOICE, json={"choice": "password"}).status_code == 403  # a stranger skips nothing
    got = c.post(CHOICE, json={"choice": "password"}).json()
    assert got["on"] is False and got["aws_ready"] is False and not aws_offered(world)
    view = c.get(IC).json()
    assert view["on"] is False and view["has_admin"] is False and view["group"] == ""
    assert world.browser().get("/signin/external").headers["location"].startswith("/signin/local")


def test_a_setup_page_open_since_before_cannot_switch_aws_off(world):
    c = world.make_owner()
    world.turn_on_aws(c)
    admin = world.by_aws("u-ana", "crew")
    kept = (world.folder / "signin-choice.json").read_bytes()
    r = c.post(CHOICE, json={"choice": "password", "from": "setup"})
    assert r.status_code == 409 and r.json() == {"error": "AWS is now your normal sign-in."}
    assert (world.folder / "signin-choice.json").read_bytes() == kept and aws_offered(world)
    assert admin.get("/api/v1/me").status_code == 200  # nobody is signed out
    assert c.post(CHOICE, json={"choice": "password"}).json()["on"] is False  # Settings, on purpose: as before
    assert admin.get("/api/v1/me").status_code == 401 and not aws_offered(world)


def test_the_name_filled_in_opens_nothing_without_the_code(world):
    """The box for the code stands on the same page as the name, which is the same "admin" on every new console."""
    code = world.app.state.first_run.codes.make("setup")
    b = world.browser()
    assert 'name="code"' in b.get("/signin/setup").text
    form = {"name": "admin", "password": PASSWORD, "password_again": PASSWORD}
    assert b.post("/signin/setup/owner", data=form).status_code == 403  # the name opens nothing without the code
    b.post("/signin/setup/code", data={"code": code})
    assert 'value="admin"' in b.get("/signin/setup").text
    assert b.post("/signin/setup/owner", data=form).status_code == 303
    assert world.browser().post("/signin/setup/code", json={"code": code}).status_code == 403  # used once
    assert 'value="admin"' not in world.browser().get("/signin/local").text
    # The right name and a wrong one get the same answer.
    said = []
    for name in ("admin", "somebody"):
        world.app.state.first_run.owner.clear_lock()
        r = world.browser().post("/signin/local", json={"name": name, "password": "not the password at all"})
        said.append((r.status_code, r.json()))
    assert said[0] == said[1] and said[0][0] == 403
