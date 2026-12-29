"""The check of an AWS sign-in address (aws_address.py), the kinds of setup step, the help text for an AI assistant (help.py) and
the signature on a call to AWS (aws_org.py). Offline."""

from __future__ import annotations

import re

import pytest

from test_tool_steps import step, world  # noqa: F401  (the fixture)
from tidewater_console import aws_org
from tidewater_console.tool_steps import aws_address as A
from tidewater_console.tool_steps import help as H

SECRET = "wJ" + "a1Xb" * 9 + "Ex"  # 40 characters, a made-up secret shape (built, so no scan takes it for one)
USER_IN = "https://u:p" + "@d-1.awsapps.com/start"  # an address with a user and password in it


@pytest.mark.parametrize("typed,address,problem,region", [
    ("", "", A.FIRST, ""),
    ("  https://d-1234567890.awsapps.com/start#/  ", "https://d-1234567890.awsapps.com/start", "", ""),
    ("d-1234567890.awsapps.com/start/extra?x=1", "https://d-1234567890.awsapps.com/start", "", ""),
    # the three AWS shows on IAM Identity Center's dashboard: Dual-stack, Regional IPv4 URL, IPv4-only
    ("https://ssoins-1234567890abcdef.portal.us-east-1.app.aws", "https://ssoins-1234567890abcdef.portal.us-east-1.app.aws", "", "us-east-1"),
    ("https://ssoins-1234567890abcdef.us-east-1.portal.amazonaws.com", "https://ssoins-1234567890abcdef.us-east-1.portal.amazonaws.com", "", "us-east-1"),
    ("https://d-1234567890.awsapps.com/start", "https://d-1234567890.awsapps.com/start", "", ""),
    ("https://ssoins-111.portal.eu-west-2.app.aws/whatever", "https://ssoins-111.portal.eu-west-2.app.aws", "", "eu-west-2"),
    ("https://d-1.ap-southeast-2.portal.amazonaws.com/start", "https://d-1.ap-southeast-2.portal.amazonaws.com", "", "ap-southeast-2"),
    ("http://d-1.awsapps.com/start", "http://d-1.awsapps.com/start", A.PLAIN_HTTP, ""),
    ("someone@example.com", "someone@example.com", A.EMAIL, ""),
    ("https://console.aws.amazon.com/", "https://console.aws.amazon.com/", A.CONSOLE, ""),
    ("https://111122223333.signin.aws.amazon.com/console", "https://111122223333.signin.aws.amazon.com/console", A.ONE_ACCOUNT, ""),
    ("https://identitycenter.amazonaws.com/ssoins-1", "https://identitycenter.amazonaws.com/ssoins-1", A.ISSUER, ""),
    ("https://aws.amazon.com/", "https://aws.amazon.com/", A.AMAZON, ""),
    ("https://localhost/start", "https://localhost/start", A.NOT_ADDRESS, ""),
    (USER_IN, USER_IN, A.NOT_ADDRESS, ""),
    ("https://a.example\\.awsapps.com/start", "https://a.example\\.awsapps.com/start", A.NOT_ADDRESS, ""),   # a browser would open a.example
    ("https://d-1.awsapps.com:99999/start", "https://d-1.awsapps.com:99999/start", A.NOT_ADDRESS, ""),
])
def test_the_address_is_checked_and_cleaned(typed, address, problem, region):
    c = A.check(typed)
    assert (c.address, c.problem, c.region) == (address, problem, region)


@pytest.mark.parametrize("key", ["AKIA" + "ABCDEFGHIJKLMNOP", "ASIA" + "0123456789ABCDEF", SECRET, " AKIA" + "Q" * 16 + " "])
def test_a_pasted_key_is_cleared(key):
    c = A.check(key)
    assert c.address == "" and c.cleared and c.problem == A.KEY


def test_an_unknown_address_is_warned_about_once_then_taken():
    first = A.check("https://sso.example.org/start/more")
    assert first.unsure and first.problem == A.UNKNOWN and first.address == "https://sso.example.org/start"
    again = A.check("https://sso.example.org/start", first.address)
    assert again.ok and again.address == "https://sso.example.org/start"
    assert A.check("https://other.example.org/x", first.address).unsure


def test_the_sign_in_region():
    assert A.signin_region(A.check("https://x.portal.us-west-2.app.aws"), "eu-west-1") == ("us-west-2", "")
    assert A.signin_region(A.check("https://d-1.awsapps.com/start"), "") == ("", A.PICK_REGION)
    assert A.signin_region(A.check("https://d-1.awsapps.com/start"), "eu-west-1") == ("eu-west-1", "")


# ------------------------------------------------------------------ the step


def test_the_kind_is_checked():
    from tidewater_console.plugins.setup_steps import check_setup_steps
    for kind in ("robot", "aws-signin"):   # the second: the console's own AWS sign-in with a code, taken out on 2026-12-28
        assert any("kind must be" in p for p in check_setup_steps([step("a", kind=kind)])[1])
    ok = {"key": "k", "label": "K", "kind": "choice", "default": "", "options": [{"value": "v", "label": "V"}]}
    assert check_setup_steps([step("a", fields=[ok])])[1] == []  # a choice may start with nothing picked
    assert check_setup_steps([step("a")])[0][0]["kind"] == "tool"


def test_the_connect_step_of_the_s3_tool_is_taken_as_it_sends_it():
    """The S3 tool's manifest step for Connect AWS in one visit, word for word (src/tidewater_s3/connect/routes.py STEP):
    a kind the console did not know refused the whole tool, and the first run then said setup was finished."""
    from tidewater_console.plugins.setup_steps import check_setup_steps
    sent = {"id": "aws-connect", "title": "Connect AWS", "kind": "aws-connect",
            "description": "See what Tidewater will do in your AWS account. Nothing is made until you say so on AWS’s "
                           "own page.",
            "endpoint": "/v1/setup/connect"}
    steps, problems = check_setup_steps([sent])
    assert problems == [] and steps[0]["kind"] == "aws-connect" and steps[0]["id"] == "aws-connect"


# ------------------------------------------------------------------ the help text


PLANTED = {
    "account": "111122223333", "spaced account": "1111-2222-3333", "arn": "arn:aws:iam::444455556666:role/Admin",
    "request id": "RequestId: 4C1A7B3D2E5F6A7B", "uuid": "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d",
    "url": "https://d-1234567890.awsapps.com/start", "host": "secret-host.corp.example.net", "ip": ".".join(["192", "168", "1", "50"]),
    "ipv6": "fe80::1ff:fe23:4567:890a", "key": "AKIA" + "ABCDEFGHIJKLMNOP", "secret": SECRET,
}


def test_aws_errors_lose_every_planted_value():
    said = "AccessDenied: " + " and ".join(f"{k} {v}" for k, v in PLANTED.items())
    text = H.text("refused", "buckets", said)
    for kind, value in PLANTED.items():
        assert value not in text, kind
    assert "AccessDenied" in text and "[account number removed]" in text and "[ARN removed]" in text
    assert "[request id removed]" in text and "[address removed]" in text and "[key removed]" in text


def test_the_fixed_texts_hold_nothing_private():
    for topic in H.TOPICS:
        text = H.text(topic)
        assert text and "Where I am:" in text and "Please help me like this:" in text
        assert not re.search(r"\d{12}|AKIA|ASIA|awsapps\.com/start|password:", text)
        assert "nlet" not in text
    assert H.text("refused", "buckets").count(H.NO_ERROR) == 1
    assert "for Amazon S3" in H.text("offline", "buckets") and "It’s a console" in H.text("offline")
    assert H.text("nothing") is None


def test_the_help_route(world):  # noqa: F811
    world.owner.now = "setup-code"  # open before the owner exists: it holds nothing private
    r = world.client.post("/api/v1/setup/help", json={"topic": "code"})
    assert r.status_code == 200 and "sudo tidewater-console setup-code" in r.json()["text"]
    r = world.client.post("/api/v1/setup/help", json={"topic": "refused", "tool": "buckets", "error": "x 111122223333"})
    assert "111122223333" not in r.json()["text"]
    assert world.client.post("/api/v1/setup/help", json={"topic": "nope"}).status_code == 404
    assert world.client.post("/api/v1/setup/help", json={"topic": 1}).status_code == 422
    assert world.client.post("/api/v1/setup/help", json=[1]).status_code == 422


# ------------------------------------------------------------------ security review S2 to S4


def test_scrub_takes_out_the_shapes_the_review_found():
    token = "IQoJ" + "b3JpZ2lu" * 12  # a made-up session token: far longer than 40
    acct = "1234" + "5678" + "9012"
    role, user = "AR" + "OA" + "ABCDEFGHIJKLMNOP", "AI" + "DA" + "QRSTUVWXYZ234567"
    mail = "sam.rivera" + "@" + "example" + ".test"
    said = (f"token {token} account_{acct} {role} {user} code WDJB-MJHT and K7QM-4TXD from {mail} "
            "a long-term self-test")
    out = H.scrub(said)
    for gone in (token, acct, role, user, "WDJB-MJHT", "K7QM-4TXD", mail, "sam.rivera"):
        assert gone not in out, gone
    assert "a long-term self-test" in out  # plain words stay
    # Scrubbed before it is cut: an account number at the limit is not left in two halves.
    near = "x" * (H.ERROR_MAX - 6) + " " + acct
    assert "1234" not in H.scrub(near) and len(H.scrub(near)) <= H.ERROR_MAX


def test_a_tool_cannot_draw_the_consoles_own_sign_in_screen():
    from tidewater_console.plugins.setup_steps import clean_answer
    raw = {"status": "working", "view": {"mode": "aws-code", "code": "WDJB-MJHT",
                                         "link": {"url": "https://example.test/start", "label": "Open the AWS page"}}}
    assert "mode" not in clean_answer(raw, [])["view"]
    assert clean_answer({"status": "working", "view": {"mode": "list"}}, [])["view"]["mode"] == "list"


@pytest.mark.parametrize("bad", ["Turn <b>on</b>", "See https://example.test", "a > b"])
def test_a_manifest_text_with_markup_or_an_address_is_refused(bad):
    from tidewater_console.plugins.setup_steps import check_setup_steps
    assert check_setup_steps([step("a", title=bad[:40])])[1]
    assert check_setup_steps([step("a", description=bad)])[1]
    assert check_setup_steps([step("a", fields=[{"key": "k", "label": "Name", "kind": "text", "help": bad}])])[1]


def test_scrub_takes_out_web_safe_tokens_and_every_kind_of_aws_id():
    token = "aB3-" + "dE_f" * 20  # a made-up token with - and _, as sign-in tokens have
    ids = [kind + "ABCDEFGHIJKLMNOP" for kind in ("AB" + "IA", "AG" + "PA", "AN" + "PA", "AI" + "PA")]
    name = "a-long-made-up-bucket-name-for-the-records-of-2026"
    out = H.scrub(f"token={token} {' '.join(ids)} {name}")
    assert all(gone not in out for gone in (token, token[10:40], *ids)) and name in out


def test_the_signature_is_awss():
    """The same as AWS's own SDK (botocore 1.x) made for this request, checked on 2026-12-22."""
    creds = {"access_key_id": "ASIAEXAMPLE", "secret_access_key": "made-up", "session_token": "tok"}
    h = aws_org.sign(creds, "sso", "eu-west-1", "sso.eu-west-1.amazonaws.com",
                     {"Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": "SWBExternalService.ListInstances"}, b"{}", 1766400000)
    assert h["Authorization"].endswith("Signature=2cc48ca204a9f35de9c5f63789550d29d23583864055f4ce92ee09a1e158b4f4")
