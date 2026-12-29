"""The one place that builds the way into an AWS account (aws_link.py). Offline, made-up data."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import parse_qs, urlsplit

import pytest

from test_setup_place import w  # noqa: F401
from test_known_user import WHERE, stands  # noqa: F401
from test_tool_steps import world  # noqa: F401
from tidewater_console import aws_link

URL = "/api/v1/setup/aws-link"
PORTAL = "https://example.awsapps.com/start"
NUMBER = "4444" + "5555" + "6666"
CREATE = "https://eu-west-1.console.aws.amazon.com/cloudformation/home?region=eu-west-1#/stacks/create/template?stackName=tidewater-ec2"
ASK = {"page": "create-stack", "region": "eu-west-1", "stack": "tidewater-ec2"}


@pytest.mark.parametrize("portal,start", [(PORTAL, PORTAL + "/#/console?"), ("https://ssoins-1234567890abcdef.portal.us-east-1.app.aws/", "https://ssoins-1234567890abcdef.portal.us-east-1.app.aws/#/console?")])
def test_the_sign_in_page_and_the_number_make_one_way_with_the_whole_address_in_it(portal, start):
    r = aws_link.link("create-stack", "eu-west-1", "tidewater-ec2", NUMBER, portal)
    assert r["kind"] == "both" and r["open"].startswith(start) and r["page"] == CREATE
    said = r["open"].removeprefix(start)
    assert "#" not in said and "%23" in said and parse_qs(said) == {"account_id": [NUMBER], "destination": [CREATE]}
    assert urlsplit(r["open"]).query == ""   # nothing of it is sent to the sign-in page's server


def test_the_other_cases_open_awss_page_itself():
    older = "https://ssoins-1234567890abcdef.eu-west-1.portal.amazonaws.com/"
    for account, portal, kind in ((NUMBER, "", "number"), ("", "", "none"), ("", PORTAL, "portal"), (NUMBER, older, "portal"), (NUMBER, "https://example.com/start", "number")):
        r = aws_link.link("create-stack", "eu-west-1", "tidewater-ec2", account, portal)
        assert (r["kind"], r["open"], r["portal"]) == (kind, CREATE, portal if kind == "portal" else "")


def test_the_stack_list_and_the_budgets():
    assert aws_link.link("stacks", "eu-west-1", "mine")["open"].endswith("#/stacks?filteringText=mine")
    assert aws_link.link("budgets", account=NUMBER)["open"] == aws_link.BUDGETS


def test_a_tools_own_address_goes_the_same_way_and_only_to_awss_console(w):  # noqa: F811
    to = "https://eu-west-1.console.aws.amazon.com/ec2/home?region=eu-west-1#Instances:"
    r = aws_link.link("tool", account=NUMBER, portal=PORTAL, to=to)
    assert r["kind"] == "both" and r["page"] == to and parse_qs(r["open"].split("?", 1)[1])["destination"] == [to]
    for odd in ("", "http://console.aws.amazon.com/", "https://console.aws.amazon.com.example.com/", "https://example.com/?console.aws.amazon.com", "https://a" + "@" + "console.aws.amazon.com/",
                "https://console.aws.amazon.com:8443/", "https://evilconsole.aws.amazon.com/", "https://console.aws.amazon.com/a b", "https://console.aws.amazon.com/\\x", "https://console.aws.amazon.com/\n",
                "https://console.aws.amazon.com/" + "a" * 2000, 4):
        assert w.client.post(URL, json={"page": "tool", "to": odd}).status_code == 422, odd


def test_the_pages_have_the_same_addresses_for_who_may_not_ask():
    way = (Path(__file__).parent.parent / "web/src/pages/setup/aws/way.ts").read_text(encoding="utf-8")
    for page, address in aws_link.PLAIN.items():
        assert aws_link.link(page, account=NUMBER)["open"] == address
        assert page == "budgets" or f'"{address}"' in way


def test_which_accounts_are_told_to_an_admin_only(w):  # noqa: F811
    r = w.client.get("/api/v1/setup/aws-accounts")
    assert r.status_code == 200 and r.json() == {"v": 1, "managed": None, "tools": {}, "sign_in": None}
    w.client.cookies.clear()
    assert w.client.get("/api/v1/setup/aws-accounts").status_code == 401


@pytest.mark.parametrize("more", [{"page": "https://example.com"}, {"page": ""}, {"region": "eu-west-1.example.com/"}, {"region": ""}, {"stack": "a&b"}, {"stack": ""}, {"stack": "a" * 129},
                                  {"account": "123"}, {"account": NUMBER + "\n"}, {"account": 4}, {"region": "eu-west-1\n"}])
def test_any_odd_part_is_refused(w, more):  # noqa: F811
    r = w.client.post(URL, json={**ASK, **more})
    assert r.status_code == 422 and "https" not in r.text


def test_the_kept_sign_in_page_is_used_also_for_a_tool_added_later_and_only_for_who_runs_the_setup(w):  # noqa: F811
    assert w.client.post(URL, json={**ASK, "account": NUMBER}).json()["kind"] == "number"
    w.client.patch("/api/v1/setup/place", json={"link": PORTAL, "fits": "have", "page": "test"})
    w.client.patch("/api/v1/setup/place", json={"fits": None, "page": None})   # the sign-in part is over
    r = w.client.post(URL, json={**ASK, "account": NUMBER})
    assert r.json()["kind"] == "both" and r.json()["v"] == 1 and r.headers["cache-control"] == "no-store"
    w.client.cookies.clear()
    assert w.client.post(URL, json=ASK).status_code == 401
