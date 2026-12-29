""""Get help from an AI assistant": a fixed text the person copies into any assistant. The console sends it nowhere.

The text is built here from fixed parts, so it never holds the setup code, a sign-in code, a password, a key, an
account number or the person's sign-in address. The one part that comes from outside, AWS's own error, is scrubbed
first (scrub): account numbers (12 digits), ARNs, request ids, web addresses, host names, IP addresses and anything
shaped like a key or secret are replaced with words saying what was taken out.

The wording is final, with one change: a sign-in on AWS's page is "allowed", since its button is called Allow.
"""

from __future__ import annotations

import re

MAPS = [("Subject", "${user:subject}"), ("name", "${user:name}"), ("email", "${user:email}"),
        ("groups", "${user:groups}"), ("username", "${user:preferredUsername}")]  # username: for End user services

# topic: (where I am, what is happening, what I need). {error} is AWS's own words, scrubbed.
TOPICS: dict[str, tuple[str, str, str]] = {
    "apt": ("installing it with apt on Ubuntu or Debian",
            "I ran the commands that save Tidewater’s signing key and its apt source file, then “sudo apt update”. "
            "The install then stopped with:\n\n{error}",
            "find out why apt doesn’t see the package, and get it installed. The two files should be "
            "/usr/share/keyrings/tidewater-archive-keyring.gpg and /etc/apt/sources.list.d/tidewater.sources"),
    "code": ("entering the one-time setup code on the first web page",
             "I can’t find the code, or it doesn’t work. On the computer where Tidewater is installed, "
             "“sudo tidewater-console setup-code” shows a new one.",
             "open a terminal on that computer and run that command, so I can type the code into the page myself"),
    "otp": ("adding an authenticator app to my sign-in",
            "The page shows a QR code and asks for the 6 digits from the app. Tidewater said: “Those digits didn’t match.”",
            "have an authenticator app on my phone showing digits that work. Things to check include the phone’s and "
            "the computer’s clocks being right"),
    "link": ("letting my team sign in to Tidewater with AWS IAM Identity Center",
             "I need to add Tidewater in AWS as a customer managed SAML 2.0 application. Tidewater gives me a metadata "
             "file to upload, and needs the IAM Identity Center SAML metadata file back.",
             "have the application made, both files swapped, my group assigned to it, and these five attribute "
             "mappings added:\n\n" + "\n".join(f"{a} = {b}" for a, b in MAPS)),
    "groups": ("testing sign-in with AWS IAM Identity Center",
               "The sign-in worked, but Tidewater said: “AWS didn’t send your groups.”",
               "have the SAML application in IAM Identity Center send my groups. It needs an attribute mapping called "
               "groups with the value ${user:groups}, and my group has to be assigned to the application"),
    "refused": ("making the things Tidewater needs in AWS",
                "AWS refused one of the changes. Its answer, with my account number taken out, is:\n\n{error}",
                "find out what is blocking me and what to ask for. It could be my permission set, or a rule set by my "
                "organization. If I’m not the administrator, write a short message I can send to the person who is"),
    "offline": ("using it after setup",
                "The console says the S3 tool can’t reach AWS. The error is:\n\n{error}",
                "find out whether the computer running Tidewater can reach the internet and AWS. Things to check "
                "include its connection, DNS, firewall and clock"),
}
NO_ERROR = "(no error was shown)"

INTRO_TOOL = {"buckets": " for Amazon S3. It’s a tool that I run on my own computer to make and manage Amazon S3 "
                         "buckets, and I use it in a browser"}
INTRO_CONSOLE = ". It’s a console that I run on my own computer and use in a browser"

WAYS = """Please help me like this:
- Give me one step at a time, in plain words, and wait until I say it’s done.
- If my screen doesn’t match what you describe, ask me what I see. Don’t guess.
- Tell me before any step that costs money, deletes something or changes who can sign in."""

ERROR_MAX = 1000

# What scrub takes out, in this order (the longer shapes first, so an ARN is not cut up by the account rule).
SCRUB: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\barn:aws[a-z-]*:[^\s\"'<>]*", re.IGNORECASE), "[ARN removed]"),
    (re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s\"'<>]*", re.IGNORECASE), "[address removed]"),
    (re.compile(r"[^\s\"'<>@]+@[^\s\"'<>@]+"), "[email address removed]"),
    (re.compile(r"(request[ _-]?id|x-amzn?-requestid|x-amz-id-2)\s*[:=]?\s*[A-Za-z0-9+/=-]{8,}", re.IGNORECASE),
     r"\1: [request id removed]"),
    (re.compile(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", re.IGNORECASE), "[request id removed]"),
    # Every kind of AWS key and unique id starts with one of these.
    (re.compile(r"(ABIA|ACCA|AGPA|AIDA|AIPA|AKIA|ANPA|ANVA|APKA|AROA|ASCA|ASIA)[A-Z0-9]{12,}"), "[key removed]"),
    (re.compile(r"(?<![A-Za-z0-9/+=])[A-Za-z0-9/+=]{40,}(?![A-Za-z0-9/+=])"), "[secret removed]"),
    # A token in the letters web addresses use (- and _): long and with a capital, so a long bucket name stays.
    (re.compile(r"(?<![A-Za-z0-9_-])(?=[a-z0-9_-]*[A-Z])[A-Za-z0-9_-]{40,}"), "[secret removed]"),
    (re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"), "[address removed]"),
    (re.compile(r"\b(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}\b", re.IGNORECASE), "[address removed]"),
    (re.compile(r"(?<!\d)\d{4}[- ]?\d{4}[- ]?\d{4}(?!\d)"), "[account number removed]"),
    (re.compile(r"\b[A-Z0-9]{4}-[A-Z0-9]{4}\b"), "[code removed]"),  # a setup code, an AWS sign-in code
    (re.compile(r"\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}\b", re.IGNORECASE), "[address removed]"),
]


def scrub(text: str) -> str:
    """AWS's words with account numbers, ARNs, request ids, addresses, host names, IPs and key shapes taken out."""
    # Scrubbed first, cut after: a value the limit cut in two would no longer look like one.
    out = "".join(c for c in (text or "")[:ERROR_MAX * 20] if c in "\n\t" or ord(c) >= 32).strip()
    for pattern, words in SCRUB:
        out = pattern.sub(words, out)
    return out[:ERROR_MAX].strip() or NO_ERROR


def text(topic: str, tool: str = "", error: str = "") -> str | None:
    """The whole text to copy, or None for a topic there is none for."""
    parts = TOPICS.get(topic)
    if parts is None:
        return None
    where, what, need = parts
    what = what.replace("{error}", scrub(error))
    return (f"I’m setting up Tidewater{INTRO_TOOL.get(tool, INTRO_CONSOLE)}. You may not know it, so go by what I tell you "
            f"here.\n\nWhere I am: {where}.\n\nWhat’s happening: {what}\n\nWhat I need: to {need}.\n\n{WAYS}")
