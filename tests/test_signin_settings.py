"""Settings > Sign-in, the server's part (docs/first-run.md): what the page is told, where the test sign-in comes back to,
and a console whose settings file names the identity provider. Offline, made-up values, a fake identity provider."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from fake_idp import FakeIdP
from test_first_run import BASE, KEY, env_for, idp, idp_metadata, make_owner, quick_hashes, same_umask, world  # noqa: F401
from tidewater_console.app import create_app
from tidewater_console.settings import load

IC = "/api/v1/identity-center"
GROUP, FAILED = "/app/sign-in/admins", "/app/sign-in/test-failed"  # the set-up's own pages
AUDIENCE = f"{BASE}/signin/saml"


def test_the_page_of_the_admin_account_goes_on_to_how_to_sign_in(world):  # noqa: F811
    c = world["client"]
    c.post("/signin/setup/code", data={"code": world["fr"].codes.make("setup")})
    text = c.get("/signin/setup").text
    assert "<button>Next: choose how to sign in</button>" in text and text.count("AWS") == 1 and "An authenticator app is in Settings" in text


def test_the_page_is_told_the_address_before_it_is_kept(world, tmp_path):  # noqa: F811
    c = world["client"]
    make_owner(world)
    view = c.get(IC).json()
    assert view["address"] == BASE and view["base"] == "" and view["provider"] == "identity-center" and not view["from_settings"]
    c.get("/signin/identity-center/metadata.xml")
    assert c.get(IC).json()["base"] == BASE
    app = create_app(load({**env_for(tmp_path / "http"), "TIDEWATER_CONSOLE_URL": ""}), key=KEY, folder=None)
    plain = TestClient(app, base_url="http://console.test")
    make_owner({"client": plain, "fr": app.state.first_run})
    assert plain.get(IC).json()["address"] == ""  # AWS sends people back to https only


def test_the_test_sign_in_comes_back_to_the_page_and_a_failed_one_leads_there(world, idp):  # noqa: F811
    c = world["client"]
    make_owner(world)
    c.post(IC + "/file", content=idp_metadata(idp))

    def answer(**how):
        rid = FakeIdP.request_id(c.post(IC + "/test", json={}).json()["go"])
        return c.post("/signin/saml/acs", data={"SAMLResponse": idp.response(in_response_to=rid, **how), "RelayState": rid},
                      follow_redirects=False)
    bad = answer(audience="https://elsewhere")
    assert bad.status_code == 303 and bad.headers["location"] == FAILED
    now = c.get(IC).json()
    assert now["tested"] is None and now["failed"]["reason"] == "address"
    none = answer(audience=AUDIENCE, groups=None)
    assert none.status_code == 303 and none.headers["location"] == FAILED
    now = c.get(IC).json()
    assert now["tested"]["groups"] == [] and now["failed"]["reason"] == "groups"
    good = answer(audience=AUDIENCE, groups=("a",))
    assert good.status_code == 303 and good.headers["location"] == GROUP
    now = c.get(IC).json()
    assert now["tested"]["groups"] == ["a"] and now["failed"] is None


@pytest.mark.parametrize("provider", ["identity-center", "entra"])
def test_a_provider_in_the_settings_file_is_shown_and_never_changed(tmp_path, idp, provider):  # noqa: F811
    secret = tmp_path / "entra"
    secret.write_text("made-up")
    secret.chmod(0o600)
    more = idp.env() if provider == "identity-center" else {
        "TIDEWATER_CONSOLE_PROVIDER": "entra", "TIDEWATER_CONSOLE_ADMIN_GROUP": "console-admins",
        "TIDEWATER_CONSOLE_ENTRA_TENANT_ID": "00000000-0000-4000-8000-aaaaaaaaaaaa",
        "TIDEWATER_CONSOLE_ENTRA_CLIENT_ID": "00000000-0000-4000-8000-bbbbbbbbbbbb",
        "TIDEWATER_CONSOLE_ENTRA_CLIENT_SECRET_FILE": str(secret)}
    app = create_app(load({**more, **env_for(tmp_path / "s")}), key=KEY, folder=None)
    c = TestClient(app, base_url=BASE)
    fr = app.state.first_run
    make_owner({"client": c, "fr": fr})
    view = c.get(IC).json()
    assert view["from_settings"] and view["on"] and view["provider"] == provider and view["admin_group"] == "console-admins"
    assert view["base"] == BASE and "idp_cert" not in view
    # A draft from before the settings file named one is not tested or switched on either.
    fr.ic.save_draft(idp_metadata(idp), BASE)
    assert fr.ic.record_test(fr.ic.draft()[1], "u-robin", "Robin", ("a",), True)
    for r in (c.post(IC + "/file", content=idp_metadata(idp)), c.post(IC + "/test", json={}),
              c.post(IC + "/activate", json={"admins": "a"}), c.get("/signin/identity-center/metadata.xml")):
        assert r.status_code == 409 and "settings file" in r.json()["error"]
    assert fr.ic.active() is None and fr.slot.provider.name == provider
