"""The log hides what the toolkit's list of secret shapes (tidewater_toolkit/hide.py) finds, with the console's own word for it, and the whole of
logs.scrub() stays fast. Every secret is made up."""

import time

import pytest

from tidewater_console import logs
from tidewater_toolkit import hide

SECRET = "Zz9" + "k" * 34 + "41x"
SIGN_IN = "v1." + "QUJD" * 30
CODE = "K7QM-" + "4TXD"
SLACK = "https://hooks.slack.com/services/"
# What is looked at, and what the toolkit makes of it.
SAMPLES = {
    "a private key": ("-----BEGIN RSA PRIVATE " + f"KEY-----\n{SECRET}\n-----END RSA PRIVATE " + "KEY-----",
        '[hidden]'),
    "a private key with no end": ("-----BEGIN PRIVATE " + f"KEY-----\n{SECRET}",
        '[hidden]'),
    "clientSecret in JSON": (f'{{"clientSecret": "{SECRET}"}}',
        '{"clientSecret": [hidden]}'),
    "clientSecret with an equals sign": (f"clientSecret={SECRET}",
        'clientSecret=[hidden]'),
    "clientSecret close to its colon": (f"clientSecret:{SECRET}",
        'clientSecret:[hidden]'),
    "a name before PASSWORD": (f"DB_PASSWORD={SECRET}",
        'DB_PASSWORD=[hidden]'),
    "a name before PASS": (f"DB_PASS={SECRET}",
        'DB_PASS=[hidden]'),
    "AWS's settings file": (f"aws_secret_access_key = {SECRET}",
        'aws_secret_access_key = [hidden]'),
    "AWS's settings file, the token": (f"aws_session_token = {SECRET}",
        'aws_session_token = [hidden]'),
    "a password without quotes": (f"password: {SECRET}",
        'password: [hidden]'),
    "a password without a space": (f"password:{SECRET}",
        'password:[hidden]'),
    "AWS's XML, the token": (f"<SessionToken>{SECRET}</SessionToken>",
        '<SessionToken>[hidden]</SessionToken>'),
    "AWS's XML, a numbered token": (f"<Token-0>{SECRET}</Token-0>",
        '<Token-0>[hidden]</Token-0>'),
    "AWS's XML, the key": (f"<SecretAccessKey>{SECRET}</SecretAccessKey>",
        '<SecretAccessKey>[hidden]</SecretAccessKey>'),
    "AWS's XML, the signature": (f"<SignatureProvided>{SECRET}</SignatureProvided>",
        '<SignatureProvided>[hidden]</SignatureProvided>'),
    "the request AWS signed": (f"host:s3\nx-amz-security-token:{SECRET}\n\nhost;x-amz-date",
        'host:s3\nx-amz-security-token:[hidden]\n\nhost;x-amz-date'),
    "the header with a person's AWS sign-in": (f"X-Tidewater-Aws-Sign-In: {SIGN_IN}",
        'X-Tidewater-Aws-Sign-In: [hidden]'),
    "that header in a list": (f"(b'x-tidewater-aws-sign-in', b'{SIGN_IN}')",
        "(b'x-tidewater-aws-sign-in', b'[hidden]')"),
    "the note that reads need no one": ("v1-needs." + "a" * 40 + f".{SECRET}",
        '[hidden]'),
    "a Slack address": (f"{SLACK}T00/B00/{SECRET}",
        'https://hooks.slack.com/[hidden]'),
    "a setup code": (f"Type this setup code: {CODE}",
        'Type this setup code: [hidden]'),
    "a setup code in a sentence": (f"The setup code is now {CODE}.",
        'The setup code is now [hidden].'),
    "a code without its kind": (f"code {CODE}",
        'code [hidden]'),
    "a setup code in a link": (f"http://localhost:8080/start#{CODE}",
        'http://localhost:8080/start#[hidden]'),
    "a setup code as typed": ("setup_code=" + CODE.replace("-", "").lower(),
        'setup_code=[hidden]'),
}


@pytest.mark.parametrize("text, theirs", SAMPLES.values(), ids=SAMPLES.keys())
def test_the_log_hides_what_the_toolkit_finds(text, theirs):
    assert hide.mask_text(text) == theirs.replace(logs.HIDDEN, hide.HIDDEN)
    line = logs.scrub(f"before {text}\nafter")   # with the console's own shapes too
    assert logs.HIDDEN in line and line.startswith("before ")
    for secret in (SECRET, SIGN_IN, CODE, CODE.replace("-", "").lower()):
        assert secret not in line


def test_what_the_consoles_own_shapes_hid_is_not_hidden_again():
    """The toolkit's list passes over its own word only; with the console's word in the text a second one, or a loose bracket, stayed."""
    assert logs.scrub(f"password={SECRET}") == "password=[hidden]"
    assert logs.scrub(f'{{"password": "{SECRET}"}}') == '{"password": "[hidden]"}'
    assert logs.scrub(f"https://ana:{SECRET}@host/") == "https://[hidden]@host/"


@pytest.mark.parametrize("text", [
    "See <Token> in the guide", "<NextToken>abc</NextToken>", "The console token file is missing.", "error code: AccessDenied",
    "status code 200, FULL-TEXT search", "a READ-ONLY code", "the version v1.2.3 of app-v1.27.4", "arn:aws:secretsmanager:eu-west-1:x:secret:name",
    "https://hooks.slack.com/", "3 pass=2", "Type the setup code: it is on the terminal"])
def test_ordinary_text_stays(text):
    assert logs.scrub(text) == text


# What each pattern starts with, again and again: the worst text for one that looks ahead without a limit.
PIECES = ["-----BEGIN PRIVATE " + "KEY", "clientSecret", "DB_PASSWORD=", "_PASS=", "aws_secret_access_key = ", "password:", "password: ",
          "<Token>", "<SessionToken>x", "</Token-0>", "x-tidewater-aws-sign-in", "X-Tidewater-Aws-Sign-In: ", "v1.", "v1.aaaaaaaaaaaaaaaaaaaa",
          "v1-needs.", "hooks.slack.com/", SLACK, "setup code", "setup code: ", "/start#", "code ", "K7QM-", "://a:", "eyJ", "Bearer ",
          "signature=", "a", "A", " ", "'", '"', "\\", "=", "-", "\n"]


def test_a_megabyte_takes_seconds_whatever_it_holds():
    """A pattern whose time grows with the square of the text needs minutes for this, and the console stands still."""
    texts = [piece * (1_000_000 // len(piece)) for piece in PIECES]
    texts += [f"{piece}{fill * 1_000_000}" for piece in ("password", "setup code", "authorization:", "v1.", "<Token>") for fill in (" ", "a")]
    for text in texts:
        started = time.process_time()
        logs.scrub(text)
        assert time.process_time() - started < 10, text[:30]
