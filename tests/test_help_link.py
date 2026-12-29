"""A link beside a field's help (contract section 4): the stand-in tool's New lamp form
carries one, to a page of AWS's own console, and the console hands a tool's form on with the link exactly as the tool
sent it. Whether an address becomes a link is decided where it is drawn (the web app's own tests: other sites, scripts
and the like stay plain words); the server asks nothing of the address. Offline: a scripted transport answers for the tool."""

from __future__ import annotations

import re

from tidewater_console import sample

from test_cov_plugins import ask, tool  # noqa: F401  (the scripted Lamps tool and its client)

# The same rule the web app keeps (web/src/lib/plugins.ts, awsConsoleUrl), for the one address the sample ships.
AWS_PAGE = re.compile(r"https://(([a-z0-9-]+\.)*console|signin)\.aws\.amazon\.com(/[!-\[\]-~]*)?")


def test_the_sample_form_shows_one_help_link_to_awss_own_console():
    fields = sample.Lamps().form()["fields"]
    linked = [f for f in fields if "help_link" in f]
    assert [f["key"] for f in linked] == ["room"]
    link = linked[0]["help_link"]
    assert set(link) == {"label", "url"}
    assert link["label"] == "Open the AWS console" and len(link["label"]) <= 80
    assert AWS_PAGE.fullmatch(link["url"]) and len(link["url"]) <= 2000
    assert linked[0]["help"]   # the help reads whole without the link (an older console draws the help alone)


def test_a_forms_help_link_is_passed_on_as_the_tool_sent_it_and_nothing_is_asked_of_its_address(tool):  # noqa: F811
    for url in ("https://us-east-1.console.aws.amazon.com/iam/home#/users", "https://example.com/iam", "javascript:alert(1)", 7, None):
        form = {"contract": "v1", "kind": "form", "title": "Add access",
                "fields": [{"key": "who", "label": "Who", "kind": "text", "help": "Search by name.",
                            "help_link": {"label": "Add a user or role in AWS", "url": url}}],
                "submit": {"label": "Show the plan", "plan": {"action": "grant"}}}
        tool["t"].answers[("GET", "/v1/forms/access")] = (200, form)
        before = len(tool["t"].calls)
        r = ask(tool, "GET", "/api/v1/plugins/lamps/forms/access")
        assert r.status_code == 200 and r.json() == form
        # Only the tool's own addresses are asked (its form, and its manifest when the console reads it again): the
        # link's address is words to the server.
        paths = [c["path"] for c in tool["t"].calls[before:]]
        assert "/v1/forms/access" in paths and set(paths) <= {"/v1/forms/access", "/v1/plugin.json"}
