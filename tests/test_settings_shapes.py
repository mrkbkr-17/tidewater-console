"""One address of a tool, GET /v1/settings/page, three shapes: each console route hands on its own and says "not here" to the others.
With sample mode's made-up tools, one of each shape. Offline."""

from __future__ import annotations

import pytest

from test_sample_mode import signed_in

ROUTES = {"cards": "setup/screen", "sent": "settings-page", "rows": "settings/page"}


@pytest.mark.parametrize("tool,shape", [("redshift", "cards"), ("lamps", "sent"), ("ec2", "rows")])
def test_each_tool_has_one_page_and_the_other_two_say_no(tmp_path, tool, shape):
    c = signed_in(tmp_path)
    got = {k: c.get(f"/api/v1/plugins/{tool}/{path}") for k, path in ROUTES.items()}
    assert (got["cards"].status_code, bool(got["cards"].json()["screen"])) == (200, shape == "cards")
    assert got["sent"].status_code == (200 if shape == "sent" else 404)
    if shape != "cards":   # beside cards the console asks for neither
        assert got["rows"].status_code == (200 if shape == "rows" else 404)


def test_the_made_up_redshift_asks_for_the_signed_person_not_an_origin(tmp_path):
    """The console's server calls it with no Origin; the same-site check used to refuse that before the tool read anything."""
    c = signed_in(tmp_path)
    assert c.post("/sample-tool-redshift/v1/setup/only-account", json={"on": False}).status_code == 401
