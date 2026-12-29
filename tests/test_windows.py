"""Which Tidewater window goes on when AWS sends the person back (tool_steps/windows.py). Offline, made-up tools and people."""

from __future__ import annotations

from urllib.parse import parse_qs, quote, urlsplit

import pytest
from starlette.testclient import TestClient

from test_first_run import BASE, idp_metadata, make_owner  # noqa: F401
from test_first_run import idp, world as signing  # noqa: F401
from fake_idp import FakeIdP
from test_tool_page import VALUE, back, ec2, look, to_aws  # noqa: F401
from test_tool_steps import world  # noqa: F401
from test_tool_steps_new_account_file import MAIL, NEW, act as account_act, hand_out, look as account_look, wire as wire_account
from test_tool_steps_budget import ONE, act as budget_act, link as budget_link, look as budget_look, wire
from tidewater_console.tool_steps import windows as W

URL = "/api/v1/setup/windows"


class Clock:
    now = 1000.0

    def __call__(self) -> float:
        return self.now


ME, HER = {"id": "owner"}, {"id": "ana"}


@pytest.fixture()
def w():
    clock = Clock()
    return W.Windows(clock), clock


def landing(to: str) -> str:
    assert to.startswith(W.BACK_PAGE + "?landing="), to
    return parse_qs(urlsplit(to).query)["landing"][0]


def test_no_window_waits_so_the_link_leads_where_it_did(w):
    windows, clock = w
    assert windows.landed("budget", "/app/x") == "/app/x"
    windows.waits("budget", "a", ME)
    assert windows.landed("ec2", "/app/x") == "/app/x" and windows.landed("budget", "/app/x", "ana") == "/app/x"
    clock.now += W.LIVE_SECONDS + 1   # it was closed, or its computer sleeps
    assert windows.landed("budget", "/app/x") == "/app/x"
    windows.waits("budget", "a", ME, last=True)
    assert windows.landed("budget", "/app/x") == "/app/x"


def test_of_two_first_windows_the_one_used_last_goes_on_and_only_that_one(w):
    windows, clock = w
    windows.waits("budget", "a", ME, used=True)
    clock.now += 1
    windows.waits("budget", "b", ME)
    windows.waits("budget", "b", ME, used=True)
    clock.now += 1
    windows.waits("budget", "a", ME)
    name = landing(windows.landed("budget", "/app/x", "owner"))
    assert windows.look(name) == {"taken": False, "soon": True}
    assert windows.waits("budget", "a", ME) == {}
    assert windows.waits("budget", "b", ME) == {"goes_on": name, "to": "/app/x"}
    assert windows.waits("budget", "a", ME) == {"over": name}
    assert windows.look(name)["taken"] is True and windows.here(name, "p", False) == {"taken": True}
    assert windows.went_on(name, "b") == {}
    assert windows.here(name, "p", True) == {"to": "/app/x"}   # "Go on here instead"
    assert windows.went_on(name, "b") == {"over": name} and windows.went_on(name, "p") == {}
    assert windows.here(name, "a", True) == {"to": "/app/x"} and windows.went_on(name, "p") == {"over": name}   # and back again


def test_the_page_aws_came_back_to_goes_on_when_none_answers_and_a_late_window_says_so(w):
    windows, _ = w
    windows.waits("ec2", "a", ME, every=60)
    name = landing(windows.landed("ec2", "/app/x"))
    assert windows.look(name) == {"taken": False, "soon": False}
    assert windows.here(name, "p", False) == {"to": "/app/x"}
    assert windows.waits("ec2", "a", ME) == {"over": name}


@pytest.mark.parametrize("to, unfinished", [("/app/first-run?step=s3/aws-connect#paste-old", True), ("/app/tools/ec2/setup#paste", True), ("/app/first-run#other-account", True),
                                            ("/app/first-run#confirm", False), ("/app/tools/ec2/setup", False)])
def test_the_page_aws_came_back_to_hears_when_the_link_could_not_be_used(w, to, unfinished):
    windows, _ = w
    windows.waits("s3", "a", ME)
    assert windows.look(landing(windows.landed("s3", to))) == {"taken": False, "soon": True, **({"unfinished": True} if unfinished else {})}


def test_a_window_that_opened_after_the_landing_has_nothing_to_do_with_it(w):
    windows, _ = w
    windows.waits("ec2", "a", ME)
    windows.landed("ec2", "/app/x")
    assert windows.waits("ec2", "new", ME) == {} and windows.waits("ec2", "a", ME)["to"] == "/app/x"


def test_another_window_may_go_on_when_the_one_used_last_is_gone(w):
    windows, clock = w
    windows.waits("ec2", "a", ME, used=True)
    windows.waits("ec2", "b", ME)
    clock.now += 1
    windows.waits("ec2", "a", ME, used=True)
    windows.landed("ec2", "/app/x")
    assert windows.waits("ec2", "b", ME) == {}
    clock.now += W.FIRST_SAY + 1
    assert windows.waits("ec2", "b", ME)["to"] == "/app/x"


def test_only_that_browser_for_a_sign_in_test(w):
    windows, _ = w
    windows.waits("sign-in", "a", ME, browser="one")
    assert windows.landed("sign-in", "/app/x", browser="two") == "/app/x"
    assert landing(windows.landed("sign-in", "/app/x", browser="one"))


def ask(client, status: int = 200, **body):
    r = client.post(URL, json={"every": 2, **body})
    assert r.status_code == status, r.text
    return r.json()


def test_the_budget_goes_on_in_the_first_window(world):  # noqa: F811
    wire(world)
    budget_act(world, "save", amount="50", emails=[ONE])
    link = budget_link(world)
    assert ask(world.client, id="first", at="budget", used=True) == {}
    assert world.client.get("/setup/budget", follow_redirects=False).headers["location"] == "/app/settings/budget"   # no key: the window waits on
    to = world.client.get(link, follow_redirects=False).headers["location"]
    name = landing(to)
    assert world.client.get(f"{URL}/{name}").json() == {"taken": False, "soon": True, "signed_in": True}
    assert ask(world.client, id="first", at="budget") == {"goes_on": name, "to": "/app/setup/budget/confirm"}
    assert world.client.get(link, follow_redirects=False).headers["location"] == "/app/setup/budget/confirm"   # none waits now


def test_the_budget_with_nobody_signed_in_where_aws_came_back(world):  # noqa: F811
    wire(world)
    budget_act(world, "save", amount="50", emails=[ONE])
    link = budget_link(world)
    other = TestClient(world.app, base_url="https://192.0.2.7")
    back = lambda path: other.get(path, follow_redirects=False).headers["location"]  # noqa: E731
    assert back(link).startswith("/signin/start?next=") and budget_look(world)["state"] == "chosen"   # no window waits: nothing is kept
    ask(world.client, id="first", at="budget")
    assert back(link[:-1] + "_").startswith("/signin/start?next=") and budget_look(world)["state"] == "chosen"
    name = landing(back(link))
    assert budget_look(world)["state"] == "on"
    assert other.get(f"{URL}/{name}").json() == {"taken": False, "soon": True, "signed_in": False}
    r = other.post(f"{URL}/{name}", json={"instead": True}, headers={"Origin": "https://192.0.2.7"})
    assert r.status_code == 401
    assert ask(world.client, id="first", at="budget")["to"] == "/app/setup/budget/confirm"


NEW_BACK = "/app/sign-in/new-account"


@pytest.fixture()
def account_link(world):  # noqa: F811
    """The file for a new account was handed out: AWS's link up to the number."""
    wire_account(world)
    account_act(world, "save", name="Lab", email=MAIL)
    return hand_out(world)


def test_a_new_account_goes_on_in_the_first_window(world, account_link):  # noqa: F811
    back = lambda path: world.client.get(path, follow_redirects=False).headers["location"]  # noqa: E731
    old = f"/setup/new-account?key={'x' * 32}&account={NEW}"
    for i, (link, why) in enumerate(((old, "#old"), (account_link, "#unusable"), (account_link + NEW, ""))):
        first = f"first-{i}"   # a page that is loaded again has a name of its own
        assert ask(world.client, id=first, at="new-account") == {} and account_look(world)["state"] == "started"
        name = landing(back(link))
        assert world.client.get(f"{URL}/{name}").json() == {"taken": False, "soon": True, "signed_in": True}   # no tool to name
        assert ask(world.client, id=first, at="new-account") == {"goes_on": name, "to": NEW_BACK + why}
    assert account_look(world)["account"] == NEW
    assert back(account_link + NEW) == NEW_BACK   # none waits now


def test_a_new_account_with_nobody_signed_in_where_aws_came_back(world, account_link):  # noqa: F811
    other = TestClient(world.app, base_url="https://192.0.2.7")
    back = lambda path: other.get(path, follow_redirects=False).headers["location"]  # noqa: E731
    first_sign_in = "/signin/start?next=" + quote(NEW_BACK + "#signed-out", safe="")
    assert back(account_link + NEW) == first_sign_in   # no window waits: nothing is kept
    ask(world.client, id="first", at="new-account")
    for wrong in (f"/setup/new-account?key={'x' * 32}&account={NEW}", f"/setup/new-account?account={NEW}"):
        assert back(wrong) == first_sign_in
    assert account_look(world)["state"] == "started"
    name = landing(back(account_link + NEW))
    assert other.get(f"{URL}/{name}").json() == {"taken": False, "soon": True, "signed_in": False}
    assert ask(world.client, id="first", at="new-account") == {"goes_on": name, "to": NEW_BACK}
    assert account_look(world)["account"] == NEW


def test_a_new_account_when_the_one_who_waits_is_no_admin_any_more(world, account_link):  # noqa: F811
    other = TestClient(world.app, base_url="https://192.0.2.7")
    world.app.state.tool_steps.windows.waits("new-account", "first", {"id": "bo", "name": "Bo", "groups": []})
    assert other.get(account_link + NEW, follow_redirects=False).headers["location"].startswith("/signin/start?next=")
    assert account_look(world)["state"] == "started"


def test_a_tool_goes_on_in_the_first_window_also_with_nobody_signed_in_there(ec2):  # noqa: F811
    world, _ = ec2  # noqa: F811
    key = to_aws(world)
    other = TestClient(world.app, base_url="https://192.0.2.7")
    link = lambda k: other.get(f"/setup/aws?key={quote(k)}&from={quote(VALUE)}", follow_redirects=False).headers["location"]  # noqa: E731
    assert link(key).startswith("/signin/start?next=") and look(world)["state"]["step"] == 5   # no window waits: nothing is kept
    ask(world.client, id="first", at="ec2")
    for wrong in ("", key[:-1], "x" * 43):   # the key of the setup file is asked for as strictly as ever
        assert link(wrong).startswith("/signin/start?next=") and look(world)["state"]["step"] == 5
    name = landing(link(key))
    assert other.get(f"{URL}/{name}").json() == {"taken": False, "soon": True, "signed_in": False}   # no word about the tool
    said = world.client.get(f"{URL}/{name}").json()
    assert said["signed_in"] is True and said["tool"]["id"] == "ec2" and said["tool"]["name"]
    assert ask(world.client, id="first", at="ec2") == {"goes_on": name, "to": "/app/tools/ec2/setup"}
    assert look(world)["state"]["step"] == 6


def test_a_tool_signed_in(ec2):  # noqa: F811
    world, _ = ec2  # noqa: F811
    key = to_aws(world)
    ask(world.client, id="first", at="ec2")
    assert landing(back(world, key).headers["location"])
    world.sign_in("bo", ())
    assert world.client.post(URL, json={"id": "x", "at": "ec2"}).status_code == 401   # no admin: as good as not signed in


def test_what_is_wrong_is_refused(world):  # noqa: F811
    wire(world)
    for body in ({}, {"id": "a b"}, {"id": "a"}, {"id": "a", "at": "../x"}, {"id": 5, "at": "ec2"}):
        assert world.client.post(URL, json=body).status_code == 422
    assert world.client.get(f"{URL}/none").status_code == 404 and world.client.post(f"{URL}/none", json={"id": "p"}).status_code == 404
    assert ask(world.client, id="a", landing="none") == {}


def test_the_sign_in_test_goes_on_in_the_window_that_started_it(signing, idp):  # noqa: F811
    c = signing["client"]
    make_owner(signing)
    c.post("/api/v1/identity-center/file", files={"file": ("aws.xml", idp_metadata(idp))})

    def answered():
        rid = FakeIdP.request_id(c.post("/api/v1/identity-center/test", json={}).json()["go"])
        ask(c, id="first", at="sign-in", used=True)
        answer = idp.response(in_response_to=rid, groups=("edw-admins",), audience="https://console.test/signin/saml")
        return c.post("/signin/saml/acs", data={"SAMLResponse": answer, "RelayState": rid}, follow_redirects=False).headers["location"]
    landing(answered())
    assert ask(c, id="first", at="sign-in")["to"] == "/app/sign-in/admins"
