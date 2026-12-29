"""A stand-in for the S3 tool's service, for the test on an installed package (scripts/installed-disconnect.sh): the calls
under /v1/setup/connect/ as docs/tool-steps.md has them, with made-up answers. It reaches nothing. Run in the container
as the package's own user with the package's own Python; it writes its plug-in file like a tool's package does.

    tool.py <plug-ins folder> <a folder for its token>
"""

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

PORT = 21101
VALUE = re.compile(r"tidewater-connect:1:(\d{12}):([a-z0-9-]+):[0-9a-f-]{36}:[0-9a-f-]{36}")
PLUGINS, OWN = Path(sys.argv[1]), Path(sys.argv[2])
TOKEN = secrets.token_hex(32)
AWS = "https://{r}.console.aws.amazon.com/cloudformation/home?region={r}"
saved = {}   # what this computer is connected to: empty, or account and region

MANIFEST = {"contract": "v1", "id": "buckets", "name": "Buckets", "version": "0.0.1", "section": {"label": "Buckets"},
            "tabs": [{"key": "buckets", "label": "Buckets", "who": ["everyone"], "page": {"kind": "list", "source": "/v1/pages/buckets"}}],
            "setup_steps": [{"id": "aws-connect", "title": "Connect AWS", "kind": "aws-connect",
                             "description": "A made-up step.", "endpoint": "/v1/setup/connect"}]}


def place():
    r = saved["region"]
    return {**saved, "stack": "tidewater",
            "link": AWS.format(r=r) + "#/stacks?filteringText=tidewater&filteringStatus=active&viewNested=true"}


def connect(call, body):
    if call == "where":
        return {"connected": True, **place()} if saved else {"connected": False}
    if call == "disconnect":
        was = place() if saved else None
        saved.clear()
        return {"was": was}
    if call == "certificate":
        return {"certificate": "-----BEGIN CERTIFICATE-----\nMIIBExampleOnly\n-----END CERTIFICATE-----\n"}
    if call == "template":
        return {"template": "Description: made up\n"}
    if call == "link":
        return {"link": "", "upload": AWS.format(r=body["region"]) + "#/stacks/create/template?stackName=tidewater", "parameters": {}}
    if call == "file":
        return {"name": "tidewater-setup.yaml", "text": "Description: made up\n"}
    found = VALUE.fullmatch(body.get("value", ""))
    if found is None:   # a newer call this stand-in does not have, as from an older tool: answered 404
        return None
    at = {"account": found[1], "region": found[2]}
    if call == "parse":
        return {**at, "stack": "tidewater"}
    if call == "test":
        return {"checks": [{"ok": True, "title": "t", "sentence": "Made up: yes.", "exact": ""}] * 3}
    if call == "save":
        saved.update(at)
        return {"saved": True}
    return None


def signed(header):
    """The console's own signature, by the token only the two of them hold."""
    version, body, sig = (header or "..").split(".", 2)
    want = base64.urlsafe_b64encode(hmac.new(TOKEN.encode(), f"v1.{body}".encode(), hashlib.sha256).digest()).rstrip(b"=")
    if version != "v1" or not hmac.compare_digest(want, sig.encode()):
        return False
    person = json.loads(base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)))
    return person["aud"] == "buckets" and person["exp"] > time.time()


class Handler(BaseHTTPRequestHandler):
    def answer(self, status, doc):
        raw = json.dumps(doc).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/v1/plugin.json":
            return self.answer(200, MANIFEST)
        if self.path == "/v1/pages/buckets":
            return self.answer(200, {"contract": "v1", "kind": "list", "title": "Buckets", "empty": "None yet.", "rows": []})
        return self.answer(404, {"message": "no such page"})

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        if not signed(self.headers.get("X-Tidewater-Person")):
            return self.answer(401, {"message": "not signed"})
        start = "/v1/setup/connect/"
        doc = connect(self.path[len(start):], body) if self.path.startswith(start) else None
        return self.answer(200, doc) if doc is not None else self.answer(404, {"message": "no such page"})


os.umask(0o077)
server = HTTPServer(("127.0.0.1", PORT), Handler)
token = OWN / "stand-in.token"
token.write_text(TOKEN)
PLUGINS.mkdir(exist_ok=True)
(PLUGINS / "buckets.json").write_text(json.dumps({"id": "buckets", "base_url": f"http://127.0.0.1:{PORT}", "token_file": str(token)}))
server.serve_forever()
