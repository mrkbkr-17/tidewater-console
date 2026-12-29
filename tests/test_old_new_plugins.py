"""Tools made for an older, a newer or an unknown contract: each one's card says which
and what to do, and every other tool, and the console, works as before.

Over real HTTP on loopback with the health tests' made-up tools. Offline: 127.0.0.1 only, made-up tools, names and tokens.
"""

from __future__ import annotations

from typing import Any

import pytest

from test_contract import doc_manifest
from test_health import agents, lab, now, services  # noqa: F401  (lab is a fixture)
from test_version_skew import newer_manifest
from tidewater_console.plugins import registry
from tidewater_console.plugins.registry import FITS, contract_fit

MISSING = object()
PAGE = "/api/v1/plugins/bells/pages/buckets"
ARABIC_TWO, TURN = chr(0x0662), chr(0x202E)


def manifest(contract: Any, **more: Any) -> dict[str, Any]:
    m = {**doc_manifest("lamps"), "name": "Lamps", "version": "4.2.0", "contract": contract, **more}
    return {k: v for k, v in m.items() if v is not MISSING}


@pytest.mark.parametrize("said,which", [
    ("v2", "newer"), ("v10", "newer"), ("v9999", "newer"), ("v0", "older"),
    (MISSING, "unknown"), (None, "unknown"), ("", "unknown"), ("V1", "unknown"), ("v1.1", "unknown"), ("v02", "unknown"),
    ("v-1", "unknown"), ("v" + ARABIC_TWO, "unknown"), ("2", "unknown"), (2, "unknown"), (True, "unknown"), (["v1"], "unknown"),
    ({"v": 1}, "unknown"), ("v" * 5000, "unknown"), ("v1 ", "unknown"),
])
def test_the_card_says_which_and_what_to_do_and_the_other_tool_works(lab, said, which):
    [bells] = lab["tools"]("bells")
    bells.scripted[("GET", "/v1/pages/buckets")] = (200, {"kind": "list", "title": "Bells", "rows": []}, {})
    bells.scripted[("GET", "/v1/needs")] = (200, {"items": [{"id": "q", "title": "Ring?", "own_words": True}]}, {})
    lab["tools"]("lamps", manifest=manifest(said))
    c = lab["console"]
    s = services(c)
    line, step = FITS[which]
    assert s["lamps"]["state"] == "refused" and s["lamps"]["fit"] == {"which": which, "line": line, "next": step}
    # The card names the tool and the version to change, not only the id of its file.
    assert (s["lamps"]["name"], s["lamps"]["version"]) == ("Lamps", "4.2.0") and len(s["lamps"]["reasons"]) == 1
    assert s["bells"]["state"] == "ok" and s["bells"]["fit"] is None and s["bells"]["reasons"] == []
    assert [p["id"] for p in c.ask("GET", "/api/v1/plugins").json()["plugins"]] == ["bells"]
    assert c.ask("GET", PAGE).status_code == 200
    assert list(now(c)) == ["bells"] and list(agents(c)) == ["bells"]
    needs = c.ask("GET", "/api/v1/plugins/needs").json()
    assert [i["id"] for i in needs["items"]] == ["q"] and needs["not_answering"] == []


def test_each_case_has_words_of_its_own_with_no_contract_talk():
    assert len({line for line, _ in FITS.values()}) == len(FITS)
    for line, step in FITS.values():
        assert not any(w in f"{line} {step}".lower() for w in ("contract", "manifest", "json", "v1"))
    assert "Update the console" in FITS["newer"][1] and "Update the tool" in FITS["older"][1]


def test_a_console_on_a_later_contract_calls_todays_tools_older(lab, monkeypatch):
    lab["tools"]("lamps", manifest=manifest("v1"))
    monkeypatch.setattr(registry, "CONTRACT", "v3")
    assert services(lab["console"])["lamps"]["fit"]["which"] == "older"
    assert [contract_fit({"contract": v}) for v in ("v2", "v3", "v4")] == ["older", None, "newer"]


def test_a_newer_tool_on_the_same_contract_stays_and_its_card_says_what_to_do(lab):
    lab["tools"]("lamps", manifest=newer_manifest())
    s = services(lab["console"])["lamps"]
    assert s["state"] == "ok" and s["fit"]["which"] == "partly" and len(s["reasons"]) == 3
    assert "the rest of it works" in s["fit"]["line"] and "Update the console" in s["fit"]["next"]


@pytest.mark.parametrize("name,version", [(MISSING, MISSING), ({"en": "Lamps"}, 4), ("x" * 41, "9" * 31), (f"La{TURN}mps", "")])
def test_a_name_or_version_this_console_cannot_show_falls_back_to_the_id(lab, name, version):
    lab["tools"]("lamps", manifest=manifest("v2", name=name, version=version))
    s = services(lab["console"])["lamps"]
    assert (s["name"], s["version"], s["fit"]["which"]) == ("lamps", None, "newer")


@pytest.mark.parametrize("raw", [[], "v2", {**doc_manifest("lamps"), "version": ""}])
def test_a_tool_refused_for_another_reason_is_not_called_older_or_newer(lab, raw):
    lab["tools"]("lamps", manifest=raw)
    s = services(lab["console"])["lamps"]
    assert s["state"] == "refused" and s["fit"] is None and s["name"] == "lamps"


def test_the_card_goes_back_to_normal_once_the_tool_fits_again(lab):
    [t] = lab["tools"]("lamps", manifest=manifest("v2"))
    c = lab["console"]
    assert services(c)["lamps"]["fit"]["which"] == "newer"
    t.manifest = manifest("v1")
    c.registry.plugins(force=True)
    s = services(c)["lamps"]
    assert (s["state"], s["fit"], s["reasons"]) == ("ok", None, [])
