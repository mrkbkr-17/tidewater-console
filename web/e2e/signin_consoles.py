"""Live consoles and a stand-in for AWS, for the browser tests of Settings > Sign-in and People (tests/signin-settings.spec.ts,
tests/people.spec.ts).

Sample mode has no sign-in to set up, so these tests need real consoles: each gets a fresh one, with an owner made, on
https and this machine only (127.0.0.1), its state in a temporary folder. The stand-in for IAM Identity Center is the
server tests' fake identity provider (tests/fake_idp.py) with a page of buttons. It is reached as 127.0.0.1 and the consoles
as localhost, so the browser treats them as two sites, as it does AWS. Nothing reaches a cloud.

    E2E_SIGNIN_PORT  where the stand-in listens        E2E_SIGNIN_WORK  the folder everything is kept in
    POST /control/console?kind=owner|chosen|settings|setup|recovery|tools   a new console: {base, name, password}; chosen: past the first
                                                       setup, with the admin account only; setup: no owner yet, and its setup
                                                       {code}; recovery: an owner, and the recovery {code} of a lost password;
                                                       tools: no owner yet, and a folder tools can be plugged into.
    POST /control/back?base=                    that console, made with kind=back (an owner past the first setup), has a made-up S3 at its AWS page and
                                                       a budget to create: {key, value, budget}, what AWS's links back carry
    POST /control/made?base=                    S3 is on there and a budget is saved, with its file made: {key}, what AWS's link back carries
    POST /control/plug?base=&tool=ec2|costs     plugs that made-up tool (page_tool.py; EC2 if none is named) into that console, as its install does
    POST /control/updated?was=new|password|half|on   a console over the folder an earlier build left (E2E_OLD_BUILD: its source)
    POST /control/people?read=yes|no                a console with AWS sign-in on, S3 (made up) and made-up people: {base, owner, next}, the
                                                       sign-in cookie of the owner and the ID of one more group, which the stand-in's Robin is in.
                                                       read=no: AWS refuses the groups
    POST /control/read-qr?width=                a picture's grey values, one byte a pixel: {texts} of the QR codes in it
    POST /control/restarted?base=               that console forgets the tests of the sign-in it started, as a restart makes it do
    GET  /metadata.xml?account=                 the stand-in's metadata file; account: as from that AWS account
    GET  /start                                 its sign-in page (where a console sends the browser)
"""

from __future__ import annotations

import base64
import html
import json
import os
import secrets
import socket
import subprocess
import sys
import threading
import time
import zlib
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT), str(ROOT / "tests")]
WORK = Path(os.environ["E2E_SIGNIN_WORK"])
os.environ["HOME"] = str(WORK)  # nothing of the person's own settings is read or written

import uvicorn  # noqa: E402
import zxingcpp  # noqa: E402
from cryptography import x509  # noqa: E402
from cryptography.hazmat.primitives.serialization import Encoding  # noqa: E402
from fastapi import FastAPI, Request  # noqa: E402
from fastapi.responses import HTMLResponse, Response  # noqa: E402
from lxml import etree  # noqa: E402

sys.path.append(str(ROOT / "web" / "e2e"))
import page_tool  # noqa: E402
from fake_idp import IDP_ENTITY, FakeIdP  # noqa: E402
from tidewater_console.app import create_app  # noqa: E402
from tidewater_console import people  # noqa: E402
from tidewater_console.firstrun import state, tls  # noqa: E402
from tidewater_console.firstrun.identity_center import IdentityCenterSetup  # noqa: E402
from tidewater_console.plugins.client import Caller  # noqa: E402
from tidewater_console.tool_steps import connect  # noqa: E402
from tidewater_console.settings import load  # noqa: E402
from tidewater_console.signin.providers import Pending  # noqa: E402

PORT = int(os.environ["E2E_SIGNIN_PORT"])
ME = f"https://127.0.0.1:{PORT}"
GROUPS = ("Tidewater users", "1234567890-0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d")  # one named, one as AWS's own long ID
ADMINS_ID, USERS_ID = "0a1b2c3d-1111-2222-3333-abcdefabcdef", "0a1b2c3d-4444-5555-6666-abcdefabcdef"  # the two groups of tests/two-groups.spec.ts
idp = FakeIdP(lambda: datetime.now(timezone.utc))  # type: ignore[arg-type]
tls.make(WORK, "localhost", ["127.0.0.1"], datetime.now(timezone.utc))
CRT, KEY = (str(p) for p in tls.files(WORK))


def serve(app: FastAPI, port: int, plain: bool = False) -> None:
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning",
                                           **({} if plain else {"ssl_certfile": CRT, "ssl_keyfile": KEY})))
    threading.Thread(target=server.run, daemon=True).start()
    while not server.started:
        time.sleep(0.05)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


stand_in = FastAPI()
plugs: dict[str, Path] = {}
APPS: dict[str, FastAPI] = {}  # the consoles made by /control/console, by address


@stand_in.post("/control/console")
def console(kind: str = "owner") -> dict[str, str]:
    port, folder = free_port(), WORK / secrets.token_hex(4)
    base, name, password = f"https://localhost:{port}", "Sam Rivera", " ".join(secrets.token_hex(3) for _ in range(4))
    env = {"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on", "TIDEWATER_CONSOLE_URL": base,
           "TIDEWATER_CONSOLE_STATE_DIR": str(folder), "TIDEWATER_CONSOLE_UPDATE_CHECK": "off"}
    if kind == "settings":
        env |= {"TIDEWATER_CONSOLE_SAML_SP_ENTITY_ID": f"{base}/signin/saml", "TIDEWATER_CONSOLE_SAML_ACS_URL": f"{base}/signin/saml/acs",
                "TIDEWATER_CONSOLE_SAML_IDP_ENTITY_ID": IDP_ENTITY, "TIDEWATER_CONSOLE_SAML_IDP_SSO_URL": f"{ME}/start",
                "TIDEWATER_CONSOLE_SAML_IDP_CERT": idp.cert, "TIDEWATER_CONSOLE_ADMIN_GROUP": GROUPS[0]}
    plugs[base] = folder / "plugins"
    if kind in ("tools", "back"):
        plugs[base].mkdir(parents=True, mode=0o700)
    app = create_app(load(env), key=secrets.token_bytes(40), folder=plugs[base] if kind in ("tools", "back") else None)
    code = ""
    if kind in ("setup", "tools"):
        code = app.state.first_run.codes.make("setup")
    else:
        app.state.first_run.owner.create(name, password, password, "127.0.0.1")
        if kind in ("chosen", "back"):
            app.state.first_run.choose("password")
        if kind == "recovery":
            code = app.state.first_run.codes.make("recovery")
    serve(app, port)
    APPS[base] = app
    return {"base": base, "name": name, "password": password, "code": code}


@stand_in.post("/control/plug")
def plug(base: str, tool: str = "ec2") -> dict[str, str]:
    port, folder = free_port(), plugs[base]
    at = f"http://127.0.0.1:{port}"
    app = page_tool.TOOLS[tool](at)
    if tool == "s3":   # its step's stand-in, in the console; the tool says that it is connected once that has saved
        there = APPS[base].state.tool_steps.connect
        there.connect = connect.StandIn()
        app.state.saved = there.connect.saved
    serve(app, port, plain=True)
    token = folder / f".{tool}.token"
    token.write_text(secrets.token_urlsafe(32) + "\n")
    token.chmod(0o600)
    new = folder / f".{tool}.new"
    new.write_text(json.dumps({"id": tool, "base_url": at, "manifest": "/v1/plugin.json", "token_file": str(token)}))
    new.rename(folder / f"{tool}.json")
    return {"id": tool}


S3_STEP, MADE_UP = "s3/aws-connect", "a1111111-2222-3333-4444-55555555555a"


@stand_in.post("/control/back")
def back(base: str) -> dict[str, str]:
    """S3 at "Confirm on AWS", with the stand-in of the console's own tests for its part."""
    plug(base, "s3")
    flow = APPS[base].state.tool_steps
    flow.connect.connect = connect.StandIn()
    flow.registry.plugins(force=True)
    for action, values in (("go", {"page": "which"}), ("choose", {"path": "have"}), ("details", {"region": "us-east-1"}), ("link", {})):
        flow.connect.act(S3_STEP, action, values, base, None)
    return {"key": flow.connect.state(S3_STEP)["return_key"], "value": f"tidewater-connect:1:{'4444' '5555' '6666'}:us-east-1:{MADE_UP}:{MADE_UP}"}


@stand_in.post("/control/made")
def made(base: str) -> dict[str, str]:
    """S3 is on, and a budget is saved with its file made; key: what the link in the file carries."""
    flow = APPS[base].state.tool_steps
    flow.progress.set("s3", "aws-connect", "done", ["AWS account ending 6666."])
    flow.budget.save({"amount": "50", "emails": ["sam@example.com"]}, "")
    flow.budget.file(base, "", "")
    return {"key": flow.budget.mine("")["key"]}


@stand_in.post("/control/restarted")
def restarted(base: str) -> dict[str, bool]:
    APPS[base].state.first_run.test_pending = Pending()
    return {"ok": True}


# What an earlier build leaves in its folder, made by that build's own code over its own addresses (E2E_OLD_BUILD: a copy of its source).
OLD = """
import json, sys
from pathlib import Path
build, base, folder, name, password, was, file = sys.argv[1:]
sys.path[:0] = [build]
from starlette.testclient import TestClient
from tidewater_console.app import create_app
from tidewater_console.settings import load
app = create_app(load({"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on", "TIDEWATER_CONSOLE_URL": base,
                       "TIDEWATER_CONSOLE_STATE_DIR": folder, "TIDEWATER_CONSOLE_UPDATE_CHECK": "off"}),
                 key=b"k" * 40, folder=None)
fr = app.state.first_run
fr.owner.create(name, password, password, "127.0.0.1")
c = TestClient(app, base_url=base, headers={"origin": base})
def ok(r):
    assert r.status_code < 400, r.text
    return r
ok(c.post("/signin/local", json={"name": name, "password": password}))
if was != "new":
    ok(c.post("/api/v1/signin-choice", json={"choice": "password" if was == "password" else "aws"}))
if was in ("half", "on"):
    ok(c.get("/signin/identity-center/metadata.xml"))
    ok(c.post("/api/v1/identity-center/file", content=Path(file).read_bytes()))
if was == "on":
    assert fr.ic.record_test(fr.ic.draft()[1], "u-robin", "Robin Hale", ("Tidewater users",), True)
    ok(c.post("/api/v1/identity-center/activate", json={"admins": "Tidewater users"}))
"""


@stand_in.post("/control/updated")
def updated(was: str) -> dict[str, str]:
    """A console of this build over the folder of an earlier one. was: new (an owner, nothing chosen), password, half (AWS's file given, not
    tested) or on (AWS sign-in on)."""
    port, folder = free_port(), WORK / secrets.token_hex(4)
    base, name, password = f"https://localhost:{port}", "Sam Rivera", " ".join(secrets.token_hex(3) for _ in range(4))
    file = WORK / "aws.xml"
    file.write_bytes(bytes(metadata().body))
    subprocess.run([sys.executable, "-c", OLD, os.environ["E2E_OLD_BUILD"], base, str(folder), name, password, was, str(file)], check=True)
    env = {"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on", "TIDEWATER_CONSOLE_URL": base,
           "TIDEWATER_CONSOLE_STATE_DIR": str(folder), "TIDEWATER_CONSOLE_UPDATE_CHECK": "off"}
    serve(create_app(load(env), key=secrets.token_bytes(40), folder=None), port)
    return {"base": base, "name": name, "password": password, "code": ""}


PEOPLE = {"ana": "Ana Ruiz", "ben": "Ben Okafor", "chloe": "Chloe Tan", "dev": "Dev Patel", "erin": "Erin Walsh"}
ADMINS = "1234567890-7a6b5c4d-3e2f-4a1b-9c0d-e1f2a3b4c5bb"  # as AWS names a group
IN_GROUP = {ADMINS: ("Tidewater admins", ["ana", "ben", "chloe", "erin"])}


def made_up_s3(read: bool) -> Caller:
    """An S3 tool that answers its manifest, the groups and who is in one, and nothing else."""
    def answer(method: str, url: str, headers: dict[str, str], body: bytes | None, timeout: float) -> tuple[int, bytes]:
        path, _, query = url.removeprefix("http://s3.test").partition("?")
        if path == "/v1/plugin.json":
            tab = {"key": "buckets", "label": "Buckets", "who": ["everyone"], "page": {"kind": "summary", "source": "/v1/pages/buckets"}}
            return 200, json.dumps({"contract": "v1", "id": "s3", "name": "S3 buckets", "version": "0.8.0", "section": {"label": "S3"},
                                    "tabs": [tab]}).encode()
        if path in ("/v1/groups", "/v1/group-people") and not read:
            what = "the groups in Identity Center" if path == "/v1/groups" else "who is in this group"
            return 502, json.dumps({"message": f"Could not read {what}. The tool's role has no permission for it."}).encode()
        if path == "/v1/groups":
            every = [{"id": i, "name": n} for i, (n, _) in IN_GROUP.items()] + [{"id": GROUPS[1], "name": "Finance"}]
            return 200, json.dumps({"groups": every, "complete": True}).encode()
        if path == "/v1/group-people":
            name, ids = IN_GROUP[query.removeprefix("group=")]
            return 200, json.dumps({"group": name, "complete": True, "people": [{"name": PEOPLE[i], "user_name": i} for i in ids]}).encode()
        return 200, json.dumps({"kind": "summary", "title": "Buckets", "cards": [], "items": []}).encode()
    return Caller(answer, timeout=5)


@stand_in.post("/control/people")
def people_console(read: str = "yes") -> dict[str, str]:
    port, folder = free_port(), WORK / secrets.token_hex(4)
    base, plugins = f"https://localhost:{port}", folder / "plugins"
    state.folder(folder)
    plugins.mkdir()
    held = plugins / "s3.token"
    held.write_text(secrets.token_hex(24))
    held.chmod(0o600)
    (plugins / "s3.json").write_text(json.dumps({"id": "s3", "base_url": "http://s3.test", "token_file": str(held)}))
    ic = IdentityCenterSetup(folder)
    ic.save_draft(bytes(metadata().body), base)
    draft = ic.draft()
    assert draft and ic.record_test(draft[1], "ana", PEOPLE["ana"], (ADMINS,), True)
    ic.activate(ADMINS, "Tidewater admins")
    now = int(time.time())
    seen = {"ana": 3 * 3600, "ben": 2 * 3600, "chloe": 26 * 3600, "dev": 12 * 86400}
    state.write(folder / people.SEEN_FILE, {"v": 1, "people": [{"id": i, "name": PEOPLE[i], "last": now - s} for i, s in seen.items()]})
    state.write(folder / people.NAMES_FILE, {"v": 1, "names": {i: name for i, (name, _) in IN_GROUP.items()}})  # AWS said them before
    app = create_app(load({"TIDEWATER_CONSOLE_MODE": "live", "TIDEWATER_CONSOLE_LOCAL_SIGNIN": "on", "TIDEWATER_CONSOLE_URL": base,
                           "TIDEWATER_CONSOLE_STATE_DIR": str(folder),
                           "TIDEWATER_CONSOLE_UPDATE_CHECK": "off"}),
                     key=secrets.token_bytes(40), folder=plugins, caller=made_up_s3(read == "yes"))
    password = " ".join(secrets.token_hex(3) for _ in range(4))
    app.state.first_run.owner.create("Alex Rivera", password, password, "127.0.0.1")
    issue = app.state.sessions._issue  # not noted as a sign-in: the times above stay
    for i in ("ben", "dev"):   # dev is out of the group in AWS: the page shows them only while they are still signed in
        issue(i, PEOPLE[i], [], 3600, (ADMINS,))
    serve(app, port)
    return {"base": base, "owner": issue("owner", "Alex Rivera", [], 3600, ()), "next": GROUPS[1]}


@stand_in.post("/control/read-qr")
async def read_qr(request: Request, width: int) -> dict[str, list[str]]:
    grey = await request.body()
    picture = memoryview(grey).cast("B", shape=[len(grey) // width, width])
    return {"texts": [b.text for b in zxingcpp.read_barcodes(picture)]}


@stand_in.get("/healthz")
def healthz() -> dict[str, bool]:
    return {"ok": True}


@stand_in.get("/metadata.xml")
def metadata(account: str = "") -> Response:
    """account: the file as an IAM Identity Center in that account seems to write it, its number in the issuer address."""
    text = base64.b64encode(f"{account}_ins-0011223344556677".encode()).decode()
    entity = f"https://portal.sso.eu-west-1.amazonaws.com/saml/metadata/{text}" if account else IDP_ENTITY
    der = base64.b64encode(x509.load_pem_x509_certificate(idp.cert.encode()).public_bytes(Encoding.DER)).decode()
    redirect = "urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect"
    return Response(f"""<?xml version="1.0"?><md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata"
 xmlns:ds="http://www.w3.org/2000/09/xmldsig#" entityID="{entity}"><md:IDPSSODescriptor
 protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:KeyDescriptor use="signing"><ds:KeyInfo><ds:X509Data>
 <ds:X509Certificate>{der}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor>
 <md:SingleLogoutService Binding="{redirect}" Location="{ME}/logout"/><md:SingleSignOnService Binding="{redirect}" Location="{ME}/start"/>
 </md:IDPSSODescriptor></md:EntityDescriptor>""", media_type="application/xml")


@stand_in.get("/start")
def start(request: Request) -> HTMLResponse:
    asked = etree.fromstring(zlib.decompress(base64.b64decode(request.query_params["SAMLRequest"]), -15))
    acs, rid = asked.get("AssertionConsumerServiceURL"), request.query_params["RelayState"]
    entity = asked.findtext("{urn:oasis:names:tc:SAML:2.0:assertion}Issuer")

    def button(words: str, **how: object) -> str:
        answer = idp.response(in_response_to=rid, recipient=acs, **{"name": "Robin Hale", "email": "robin@example.com", "user_id": "u-robin", "audience": entity, "groups": GROUPS, **how})  # type: ignore[arg-type]
        return (f'<form method="post" action="{html.escape(acs or "")}"><input type="hidden" name="SAMLResponse" value="{answer}">'
                f'<input type="hidden" name="RelayState" value="{html.escape(rid)}"><button>{words}</button></form>')
    two = [("Sign in as an admin", "u-alex", "alex", "Alex Rivera", (ADMINS_ID,)), ("Sign in as an admin and user", "u-ana", "ana", "Ana Ruiz", (ADMINS_ID, USERS_ID)),
           ("Sign in as a user", "u-ben", "ben", "Ben Okafor", (USERS_ID,)), ("Sign in, in neither group", "u-erin", "erin.walsh", "Erin Walsh", ("others",))]
    return HTMLResponse("<!doctype html><title>Stand-in for AWS</title><h1>Stand-in for AWS</h1>" + button("Sign in as Robin")
                        + "".join(button(words, user_id=i, usernames=(u,), name=n, email=f"{u}@example.com", groups=g) for words, i, u, n, g in two)
                        + button("Sign in, no groups sent", groups=None) + button("Sign in, wrong application", audience="https://other.test")
                        + button("Sign in, email as the user ID", user_id="robin@example.com")
                        + button("Sign in, another application’s file", issuer="https://other-idp.test")
                        + button("Sign in, too late", lifetime=timedelta(minutes=-10))
                        + button("Sign in, no success", status="urn:oasis:names:tc:SAML:2.0:status:Responder"))


if __name__ == "__main__":
    serve(stand_in, PORT)
    print("ready", flush=True)
    threading.Event().wait()
