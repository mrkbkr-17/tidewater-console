"""Live sign-in through Microsoft Entra ID over OpenID Connect (a fake Entra that signs test tokens; nothing real)."""

from __future__ import annotations

import asyncio
import os
import threading

import httpx
import pytest
from fastapi.testclient import TestClient

from fake_entra import ADMINS, BASE, CLIENT, READERS, SECRET, TENANT, FakeEntra, new_key
from tidewater_console.app import create_app
from tidewater_console.settings import SettingsError, load
from tidewater_console.signin.providers import EntraProvider, IdentityCenterProvider, make_provider

KEY = b"k" * 40


@pytest.fixture()
def secret_file(tmp_path):
    p = tmp_path / "entra.secret"
    p.write_text(SECRET + "\n")
    os.chmod(p, 0o600)
    return str(p)


@pytest.fixture()
def world(tmp_path, secret_file):
    entra = FakeEntra()
    settings = load({**entra.env(secret_file), "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    provider = EntraProvider(settings, fetch=entra.fetch)
    app = create_app(settings, key=KEY, folder=None, provider=provider)
    return {"entra": entra, "client": TestClient(app, base_url="https://console.test"), "provider": provider}


def start(c, next_url="/app/"):
    r = c.get("/signin/start", params={"next": next_url}, follow_redirects=False)
    assert r.status_code == 303
    return r.headers["location"]


def back(c, form, **kw):
    return c.post("/signin/oidc/callback", data=form, follow_redirects=False,
                  headers={"Origin": "https://login.microsoftonline.com"}, **kw)


def test_the_admin_group_gets_the_team_role(world):
    c, entra = world["client"], world["entra"]
    url = start(c, "/app/services")
    r = back(c, entra.sign_in(url))
    assert r.status_code == 303 and r.headers["location"] == "/app/services"
    assert "secure" in r.headers["set-cookie"].lower() and "httponly" in r.headers["set-cookie"].lower()
    me = c.get("/api/v1/me").json()
    assert me["person"] == {"id": "oid-robin", "name": "Robin"} and me["roles"] == ["tidewater_admin"]
    assert me["identity"] == "entra"
    nxt = c.post("/signin/sign-out").json()["next"]
    assert nxt.startswith(f"{BASE}/oauth2/v2.0/logout?") and "console.test%2Fsignin%2Fsigned-out" in nxt


def test_the_secret_and_pkce_go_to_the_token_address_only(world):
    c, entra = world["client"], world["entra"]
    url = start(c)
    assert SECRET not in url and "code_verifier" not in url and "scope=openid+profile" in url
    back(c, entra.sign_in(url))
    post = entra.token_posts[-1]
    assert post["client_secret"] == SECRET and post["code_verifier"] and post["grant_type"] == "authorization_code"


def test_mapped_groups_strangers_and_no_groups(world):
    c, entra = world["client"], world["entra"]
    for groups in ([READERS, "someone-elses-group"], None):  # only the admin group opens the console
        r = back(c, entra.sign_in(start(c), groups=groups))
        assert r.status_code == 403 and "only for admins" in r.text and "AWS" not in r.text
        assert c.get("/api/v1/me").status_code == 401


def test_a_state_is_used_once_and_must_be_ours(world):
    c, entra = world["client"], world["entra"]
    form = entra.sign_in(start(c))
    assert back(c, {**form, "state": "never-started"}).status_code == 403
    assert back(c, form).status_code == 303
    again = entra.sign_in(start(c))
    assert back(c, {**again, "state": form["state"]}).status_code == 403


def test_an_answer_counts_only_in_the_browser_that_asked(world):
    """Somebody with an account there must not make another person's browser finish their sign-in."""
    c, entra = world["client"], world["entra"]
    form = entra.sign_in(start(c))
    other = TestClient(c.app, base_url="https://console.test")
    asked_too = TestClient(c.app, base_url="https://console.test")
    start(asked_too)
    for one in (other, asked_too):
        r = back(one, form)
        assert r.status_code == 403 and "started in this browser" in r.text and one.get("/api/v1/me").status_code == 401
    assert back(c, form).status_code == 303  # the refusals took nothing from the one that asked


def test_two_tabs_of_one_browser_both_get_in(world):
    c, entra = world["client"], world["entra"]
    first, second = entra.sign_in(start(c)), entra.sign_in(start(c))
    assert back(c, second).status_code == 303 and back(c, first).status_code == 303


def test_sign_ins_begun_and_never_finished_do_not_fill_the_memory(world, monkeypatch):
    c, entra, provider = world["client"], world["entra"], world["provider"]
    monkeypatch.setattr(provider.pending, "MOST", 3)
    oldest, *_, newest = [entra.sign_in(start(c)) for _ in range(5)]
    assert len(provider.pending.requests) == 3
    assert "already used" in back(c, oldest).text and back(c, newest).status_code == 303


def test_entras_own_refusal_shows_only_its_code(world):
    c = world["client"]
    start(c)
    r = back(c, {"error": "access_denied", "error_description": "AADSTS50105: trace 1234 <b>x</b>", "state": "s"})
    assert r.status_code == 403 and "access_denied" in r.text and "AADSTS" not in r.text


@pytest.mark.parametrize("over, reason", [
    ({"aud": "ffffffff-ffff-ffff-ffff-ffffffffffff"}, "another application"),
    ({"iss": "https://login.microsoftonline.com/99999999-1111-2222-3333-4444aaaa4444/v2.0"}, "another issuer"),
    ({"tid": "99999999-1111-2222-3333-4444aaaa4444"}, "another tenant"),
    ({"exp": 1000}, "out of date"),
    ({"nbf": 4102444800}, "not valid yet"),
    ({"oid": None}, "does not name"),
    ({"groups": "not-a-list"}, "not a list"),
])
def test_bad_tokens_are_refused(world, over, reason):
    c, entra = world["client"], world["entra"]
    r = back(c, entra.sign_in(start(c), **over))
    assert r.status_code == 403 and reason in r.text
    assert c.get("/api/v1/me").status_code == 401


def test_wrong_nonce_signature_and_algorithm_are_refused(world):
    c, entra = world["client"], world["entra"]
    url = start(c)
    assert "does not answer" in back(c, entra.sign_in(url, token=entra.token(entra.claims("other-nonce")))).text
    url = start(c)
    forged = entra.token(entra.claims(entra.nonce(url)), key=new_key())
    assert "signature" in back(c, entra.sign_in(url, token=forged)).text
    url = start(c)
    head, body, _ = entra.token(entra.claims(entra.nonce(url))).split(".")
    import base64, json  # noqa: E401
    none_head = base64.urlsafe_b64encode(json.dumps({"alg": "none", "kid": "kid-1"}).encode()).rstrip(b"=").decode()
    assert "RS256" in back(c, entra.sign_in(url, token=f"{none_head}.{body}.")).text
    url = start(c)
    stranger = entra.token(entra.claims(entra.nonce(url)), key=new_key(), kid="not-published")
    assert "does not publish" in back(c, entra.sign_in(url, token=stranger)).text


def test_a_key_rotation_is_picked_up(world):
    c, entra, provider = world["client"], world["entra"], world["provider"]
    back(c, entra.sign_in(start(c)))
    back(c, entra.sign_in(start(c)))
    assert entra.key_fetches == 1          # cached
    entra.key, entra.kid = new_key(), "kid-2"
    entra.published["kid-2"] = entra.key
    form = entra.sign_in(start(c))
    assert back(c, form).status_code == 403 and entra.key_fetches == 1   # at most one fetch a minute
    provider.keys.fetched = provider.keys.fetched.replace(year=2000)       # a minute later
    assert back(c, entra.sign_in(start(c))).status_code == 303 and entra.key_fetches == 2


def test_group_overage_is_refused_in_plain_words(world):
    c, entra = world["client"], world["entra"]
    r = back(c, entra.sign_in(start(c), groups=None, _claim_names={"groups": "src1"},
                              _claim_sources={"src1": {"endpoint": "https://graph.example/x"}}))
    assert r.status_code == 403 and "too many groups" in r.text


def test_app_roles_instead_of_groups(tmp_path, secret_file):
    entra = FakeEntra()
    settings = load({**entra.env(secret_file), "TIDEWATER_CONSOLE_ENTRA_GROUPS_CLAIM": "roles",
                     "TIDEWATER_CONSOLE_ADMIN_GROUP": "Console.Admin", "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    c = TestClient(create_app(settings, key=KEY, folder=None, provider=EntraProvider(settings, fetch=entra.fetch)),
                   base_url="https://console.test")
    back(c, entra.sign_in(start(c), roles=["Console.Admin"], groups=[READERS]))
    assert c.get("/api/v1/me").json()["roles"] == ["tidewater_admin"]


def test_each_provider_answers_only_at_its_own_address(world):
    c = world["client"]
    assert c.post("/signin/saml/acs", data={"SAMLResponse": "x"}).status_code == 404


def test_the_token_address_saying_no(world):
    c, entra = world["client"], world["entra"]
    form = entra.sign_in(start(c))
    entra.codes.clear()
    r = back(c, form)
    assert r.status_code == 403 and "invalid_grant" in r.text


def test_a_slow_identity_provider_keeps_nobody_else_waiting(world):
    c, entra, provider = world["client"], world["entra"], world["provider"]
    form, real = entra.sign_in(start(c)), provider.fetch
    answered, others_answered_first = threading.Event(), []

    def slow(url, body):
        others_answered_first.append(answered.wait(3))
        return real(url, body)
    provider.fetch = slow

    async def both():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=c.app), base_url="https://console.test", cookies=c.cookies) as a:
            async def somebody_else():
                await asyncio.sleep(0.2)
                assert (await a.get("/healthz")).status_code == 200
                answered.set()
            signed_in, _ = await asyncio.gather(a.post("/signin/oidc/callback", data=form, headers={"Origin": "https://login.microsoftonline.com"}), somebody_else())
            return signed_in
    assert asyncio.run(both()).status_code == 303 and others_answered_first == [True]


# Settings


def test_ids_pasted_in_capitals_still_sign_people_in(tmp_path, secret_file):
    entra = FakeEntra()
    settings = load({**entra.env(secret_file), "TIDEWATER_CONSOLE_ENTRA_TENANT_ID": TENANT.upper(), "TIDEWATER_CONSOLE_ENTRA_CLIENT_ID": CLIENT.upper(),
                     "TIDEWATER_CONSOLE_WEB_DIR": str(tmp_path)})
    c = TestClient(create_app(settings, key=KEY, folder=None, provider=EntraProvider(settings, fetch=entra.fetch)), base_url="https://console.test")
    assert back(c, entra.sign_in(start(c))).status_code == 303


def test_live_entra_needs_its_settings(secret_file):
    base = FakeEntra().env(secret_file)
    for k in ("TIDEWATER_CONSOLE_ENTRA_TENANT_ID", "TIDEWATER_CONSOLE_ENTRA_CLIENT_ID",
              "TIDEWATER_CONSOLE_ENTRA_CLIENT_SECRET_FILE", "TIDEWATER_CONSOLE_ADMIN_GROUP"):
        with pytest.raises(SettingsError, match=k.removeprefix("TIDEWATER_CONSOLE_")):
            load({**base, k: ""})
    with pytest.raises(SettingsError, match="REDIRECT_URL"):
        load({**base, "TIDEWATER_CONSOLE_URL": ""})
    s = load(base)
    assert s.entra.redirect_url == "https://console.test/signin/oidc/callback" and not s.saml.any_set()


@pytest.mark.parametrize("key, value, words", [
    ("TIDEWATER_CONSOLE_ENTRA_TENANT_ID", "common", "one tenant only"),
    ("TIDEWATER_CONSOLE_ENTRA_TENANT_ID", "organizations", "one tenant only"),
    ("TIDEWATER_CONSOLE_ENTRA_CLIENT_ID", "console", "GUID"),
    ("TIDEWATER_CONSOLE_ENTRA_GROUPS_CLAIM", "wids", "groups, roles"),
    ("TIDEWATER_CONSOLE_ENTRA_AUTHORITY", "http://login.example", "https"),
    ("TIDEWATER_CONSOLE_ENTRA_REDIRECT_URL", "http://console.test/signin/oidc/callback", "https"),
    ("TIDEWATER_CONSOLE_ENTRA_REDIRECT_URL", "https://console.test/elsewhere", "/signin/oidc/callback"),
    ("TIDEWATER_CONSOLE_PROVIDER", "okta", "identity-center, entra"),
])
def test_settings_that_cannot_work(secret_file, key, value, words):
    with pytest.raises(SettingsError, match=words):
        load({**FakeEntra().env(secret_file), key: value})


def test_localhost_redirect_is_allowed_for_trying_it_out(secret_file):
    s = load({**FakeEntra().env(secret_file),
              "TIDEWATER_CONSOLE_ENTRA_REDIRECT_URL": "http://localhost:21090/signin/oidc/callback"})
    assert s.entra.redirect_url.startswith("http://localhost")


def test_sample_mode_refuses_entra_settings():
    with pytest.raises(SettingsError, match="ENTRA"):
        load({"TIDEWATER_CONSOLE_ENTRA_TENANT_ID": TENANT})
    with pytest.raises(SettingsError, match="ENTRA"):
        load({"TIDEWATER_CONSOLE_ENTRA_CLIENT_ID": CLIENT})


def test_the_client_secret_file_must_be_owner_only(tmp_path, secret_file):
    s = load(FakeEntra().env(secret_file))
    assert isinstance(make_provider(s), EntraProvider)
    os.chmod(secret_file, 0o644)
    with pytest.raises(SettingsError, match="chmod 600") as e:
        make_provider(s)
    assert SECRET not in str(e.value)
    empty = tmp_path / "empty"
    empty.write_text("")
    os.chmod(empty, 0o600)
    with pytest.raises(SettingsError, match="empty"):
        make_provider(load(FakeEntra().env(str(empty))))
    with pytest.raises(SettingsError, match="is not there"):
        make_provider(load(FakeEntra().env(str(tmp_path / "missing"))))


def test_both_providers_share_one_interface():
    for cls in (IdentityCenterProvider, EntraProvider):
        for attr in ("name", "callback", "start", "finish", "sign_out_url"):
            assert hasattr(cls, attr), (cls, attr)
    assert {IdentityCenterProvider.callback, EntraProvider.callback} == {"/signin/saml/acs", "/signin/oidc/callback"}
    assert ADMINS != READERS
