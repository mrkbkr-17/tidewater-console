"""Who may do what at each address of the made-up tools: every address, asked as nobody, as somebody outside the team and as an admin.

The answers are kept in sample_roles.json: the status, and what a refusal says or which parts an answer has. So a change to the code the made-up tools
share can't open or close an address unseen. After a change that is meant, write the file again and read what differs:

    TIDEWATER_WRITE_SAMPLE_ROLES=1 pytest tests/test_sample_roles.py
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient

from tidewater_console import sample_tell_me
from tidewater_console.plugins.client import PERSON_HEADER, sign_person

from test_console import sample_console

KEPT = Path(__file__).with_name("sample_roles.json")
TEAM = "tidewater_admin"
TOOLS = {"/sample-tool/ec2": "ec2", "/sample-tool-costs": "ledger", "/sample-tool-glue": "glue", "/sample-tool-redshift": "redshift", "/sample-tool": "lamps"}
ROLES: dict[str, list[str] | None] = {"nobody": None, "somebody": ["reader"], "admin": [TEAM]}
BODIES: tuple[Any, ...] = ([], {})      # not an object, and an object that asks nothing


def addresses(app: FastAPI, under: str) -> list[tuple[str, str]]:
    """Each way to ask each address below `under`; a name in an address is filled with one that does not exist."""
    return sorted((how.upper(), re.sub(r"\{[^}]*\}", "nothing", path)) for path, ways in app.openapi()["paths"].items() if path.startswith(under)
                  for how in ways)


def said(r: Any) -> str:
    """An answer in one line: the status, and the words of a refusal or the names of what came."""
    doc = r.json()
    words = doc.get("message") or doc.get("error") if isinstance(doc, dict) and r.status_code != 200 else None
    return f"{r.status_code} {words or ' '.join(sorted(doc))}"


def asked(c: TestClient, how: str, path: str, headers: dict[str, str]) -> list[str]:
    """What the address says; one that takes a body is asked once with each of BODIES."""
    if how == "GET":
        return [said(c.get(path, headers=headers))]
    return [said(c.request(how, path, json=body, headers=headers)) for body in BODIES]


def tools_answers(tmp_path: Path) -> dict[str, dict[str, list[str]]]:
    """Every address of the five made-up tools, asked straight at the tool, as the console asks it."""
    c = sample_console(tmp_path)
    folder = tmp_path / "plugins.d"
    out: dict[str, dict[str, list[str]]] = {}
    for how, path in addresses(c.app, "/sample-tool"):
        tool = next(t for at, t in TOOLS.items() if path.startswith(at + "/v1/"))
        token = (folder / f".{tool}.token").read_text().strip()
        out[f"{how} {path}"] = {role: asked(c, how, path, {} if roles is None else {
            PERSON_HEADER: sign_person(token, "sam-rivera", "Sam Rivera", roles, tool)}) for role, roles in ROLES.items()}
    return out


def tell_me_answers() -> dict[str, dict[str, list[str]]]:
    """The made-up Tell me, which the console answers itself."""
    who: dict[str, Any] = {}
    app = FastAPI()
    app.include_router(sample_tell_me.build_router(sample_tell_me.TellMe(), lambda _: who["now"], TEAM))
    c = TestClient(app)
    out: dict[str, dict[str, list[str]]] = {}
    for how, path in addresses(app, sample_tell_me.AT):
        out[f"{how} {path}"] = {}
        for role, roles in ROLES.items():
            who["now"] = None if roles is None else {"id": "sam-rivera", "name": "Sam Rivera", "roles": roles}
            out[f"{how} {path}"][role] = asked(c, how, path, {})
    return out


def test_every_made_up_address_answers_each_role_as_before(tmp_path):
    now = {**tools_answers(tmp_path), **tell_me_answers()}
    if os.environ.get("TIDEWATER_WRITE_SAMPLE_ROLES"):
        lines = ",\n".join(f"{json.dumps(k)}: {json.dumps(v, ensure_ascii=False)}" for k, v in now.items())     # one line an address
        KEPT.write_text(f"{{\n{lines}\n}}\n", encoding="utf-8")
    assert len(now) > 50 and now == json.loads(KEPT.read_text(encoding="utf-8"))


def test_a_header_made_for_another_tool_or_with_another_token_is_nobody(tmp_path):
    c = sample_console(tmp_path)
    for at, tool in TOOLS.items():
        token = (tmp_path / "plugins.d" / f".{tool}.token").read_text().strip()
        for secret, audience in ((token, "another"), ("another", tool)):
            r = c.get(f"{at}/v1/needs", headers={PERSON_HEADER: sign_person(secret, "sam-rivera", "Sam Rivera", [TEAM], audience)})
            assert (r.status_code, r.json()) == (401, {"message": "Sign in through the console."})
