"""Console API error answers: what a browser sends that the console will not read.

Every console route that takes a body reads it one way (limits.read_json): marked as JSON when anything is sent
(415), at most 1 MB (413), strict JSON (422; the settings pages keep 400): no NaN or Infinity, nothing nested too
deep, no half letters, UTF-8 only. A body of the wrong kind is refused in words before any tool or file sees it.
Unknown addresses and methods are in tests/test_errors.py; here they are walked on the body routes only.

Two worlds, both offline with made-up names: a made-up tool (Kettles, on 127.0.0.1) behind the plug-in routes,
which records every call, and the whole sample console (Lamps, the settings files, the person picker).
"""

from __future__ import annotations

import json
import tomllib
from pathlib import Path
from typing import Any

import pytest

from test_console import become, sample_console
from test_contract import Console, Stub, doc_manifest, write_token
from tidewater_console import limits
from tidewater_console.plugins import hooks
from tidewater_console.plugins.api import NOT_PLUGGED_IN

BS = chr(92)
JSON = {"Content-Type": "application/json"}

# ------------------------------------------------------------ bodies the console will not read

NOT_JSON = {
    "cut short": b'{"plan": {',
    "a word": b"kettle",
    "single quotes": b"{'plan': {}}",
    "a trailing comma": b'{"plan": {},}',
    "NaN": b'{"plan": {"rows": NaN}}',
    "Infinity": b'{"plan": {"rows": -Infinity}}',
    "a number too large": b'{"plan": {"rows": 1e999}}',
    "digits past Python's limit": b'{"plan": {"rows": ' + b"9" * 5000 + b"}}",
    "nested too deep (lists)": b'{"plan": ' + b"[" * 600 + b"]" * 600 + b"}",
    "nested too deep (objects)": b'{"a": ' * 600 + b"1" + b"}" * 600,
    "not UTF-8": b'{"plan": {"name": "caf' + bytes([0xE9]) + b'"}}',
    "a byte order mark": bytes([0xEF, 0xBB, 0xBF]) + b'{"plan": {}}',
    "half a letter": ('{"plan": {"name": "a' + BS + 'ud800"}}').encode(),
    "UTF-16": '{"plan": {}}'.encode("utf-16"),
    "two documents": b'{"plan": {}} {"plan": {}}',
    "a JSON comment": b'{"plan": {}} // more',
    "spaces only": b"   ",
}
NOT_AN_OBJECT = {"a list": b"[]", "a list of one object": b'[{"plan": {}}]', "text": b'"plan"', "a number": b"5",
                 "true": b"true", "null": b"null", "nothing": b""}


def manifest() -> dict[str, Any]:
    m = doc_manifest("kettle")
    m["name"], m["section"] = "Kettles", {"label": "Kettles"}
    m["tabs"].append({"key": "talk", "label": "Talk", "who": ["everyone"], "page": {"kind": "chat", "source": "/v1/pages/talk"}})
    return m


@pytest.fixture()
def kettle(tmp_path):
    stub = Stub("kettle", manifest=manifest())
    console = Console(tmp_path / "plugins.d")
    console.register(stub, write_token(tmp_path / "tokens" / "kettle.token"))
    hooks.register_before_apply(None)
    yield {"stub": stub, "console": console}
    hooks.register_before_apply(None)
    stub.close()


BODY_ROUTES = [("POST", "/api/v1/plugins/kettle/plan"), ("POST", "/api/v1/plugins/kettle/apply"),
               ("POST", "/api/v1/plugins/kettle/needs/k1/answer"), ("POST", "/api/v1/plugins/kettle/chat/talk"),
               ("PUT", "/api/v1/plugins/kettle/settings")]


def plain(r: Any) -> str:
    doc = r.json()
    assert isinstance(doc, dict) and set(doc) <= {"error", "details", "fields"}, doc
    assert isinstance(doc["error"], str) and doc["error"].strip()
    return doc["error"]


def to_tool(w: dict[str, Any]) -> list[str]:
    """What reached the tool beyond its manifest and health."""
    return [s["path"] for s in w["stub"].seen if s["path"] not in ("/v1/plugin.json", "/v1/health")]


def send(w: dict[str, Any], method: str, path: str, raw: bytes, who: str | None = "sam",
         headers: dict[str, str] | None = None) -> Any:
    h = {**JSON, **(headers or {})}
    if who:
        h["x-test-person"] = who
    return w["console"].client.request(method, path, content=raw, headers=h)


@pytest.mark.parametrize("method,path", BODY_ROUTES)
@pytest.mark.parametrize("name", list(NOT_JSON))
def test_a_body_that_is_not_strict_json_never_reaches_the_tool(kettle, method, path, name):
    r = send(kettle, method, path, NOT_JSON[name])
    assert r.status_code == 422, (name, r.text)
    assert plain(r) == "Send the request as JSON (Content-Type: application/json)."
    assert to_tool(kettle) == []


@pytest.mark.parametrize("method,path", BODY_ROUTES)
@pytest.mark.parametrize("name", list(NOT_AN_OBJECT))
def test_a_body_that_is_not_an_object_never_reaches_the_tool(kettle, method, path, name):
    r = send(kettle, method, path, NOT_AN_OBJECT[name])
    assert r.status_code == 422 and plain(r) == "Send a JSON object.", (name, r.text)
    assert to_tool(kettle) == []


@pytest.mark.parametrize("method,path", BODY_ROUTES)
@pytest.mark.parametrize("ctype", ["text/plain", "text/plain;charset=UTF-8", "application/x-www-form-urlencoded",
                                   "multipart/form-data; boundary=x", "application/xml", "jsonish", "text/json"])
def test_a_body_not_marked_as_json_is_415(kettle, method, path, ctype):
    """A page on another site can send these three kinds without asking first; the console's pages never do."""
    r = send(kettle, method, path, b'{"plan": {"rows": 1}, "message": "hi"}', headers={"Content-Type": ctype})
    assert r.status_code == 415 and plain(r) == "Send the request as JSON (Content-Type: application/json)."
    assert to_tool(kettle) == []


@pytest.mark.parametrize("method,path", BODY_ROUTES)
def test_a_body_with_no_type_is_415_but_nothing_sent_is_just_not_an_object(kettle, method, path):
    c = kettle["console"].client
    r = c.request(method, path, content=b'{"message": "hi"}', headers={"x-test-person": "sam"})
    assert r.status_code == 415
    r = c.request(method, path, headers={"x-test-person": "sam"})
    assert r.status_code == 422 and plain(r) == "Send a JSON object."
    assert to_tool(kettle) == []


@pytest.mark.parametrize("ctype", ["application/json", "Application/JSON", "application/json; charset=utf-8",
                                   " application/json ;charset=UTF-8", "application/merge-patch+json"])
def test_json_marked_any_usual_way_is_read(kettle, ctype):
    kettle["stub"].scripted[("POST", "/v1/plan")] = (200, {"status": "nothing to do"}, {})
    r = send(kettle, "POST", "/api/v1/plugins/kettle/plan", b'{"action": "create"}', headers={"Content-Type": ctype})
    assert r.status_code == 200 and r.json() == {"status": "nothing to do"}
    assert to_tool(kettle) == ["/v1/plan"]


def test_a_plan_that_changes_nothing_comes_with_what_the_tool_says_of_it(kettle):
    """The Catalog's look at a file: status "nothing", no plan, and what was in the file."""
    said = {"status": "nothing", "line": "This file changes nothing.", "plan": None, "look": {"total": 0}}
    kettle["stub"].scripted[("POST", "/v1/plan")] = (200, said, {})
    r = send(kettle, "POST", "/api/v1/plugins/kettle/plan", b'{"action": "bring-in", "text": "id"}')
    assert r.status_code == 200 and r.json() == said


def test_accents_emoji_and_escaped_pairs_are_sent_on_as_written(kettle):
    kettle["stub"].scripted[("POST", "/v1/plan")] = (200, {"status": "nothing to do"}, {})
    raw = ('{"name": "Caf' + chr(233) + ' ' + chr(0x1F375) + '", "pair": "' + BS + 'ud83c' + BS + 'udf75"}').encode()
    assert send(kettle, "POST", "/api/v1/plugins/kettle/plan", raw).status_code == 200
    got = json.loads(kettle["stub"].seen[-1]["body"])
    assert got == {"name": "Caf" + chr(233) + " " + chr(0x1F375), "pair": chr(0x1F375)}


def test_a_key_written_twice_counts_once_the_last(kettle):
    kettle["stub"].scripted[("POST", "/v1/plan")] = (200, {"status": "nothing to do"}, {})
    send(kettle, "POST", "/api/v1/plugins/kettle/plan", b'{"action": "delete", "action": "create"}')
    assert json.loads(kettle["stub"].seen[-1]["body"]) == {"action": "create"}


@pytest.mark.parametrize("method,path", BODY_ROUTES)
def test_signed_out_or_an_unknown_tool_comes_before_the_body(kettle, method, path):
    r = send(kettle, method, path, b"{not json", who=None)
    assert r.status_code == 401
    r = send(kettle, method, path.replace("/kettle/", "/ghost/"), b"{not json")
    assert r.status_code == 404 and plain(r) == NOT_PLUGGED_IN


def test_somebody_who_is_no_admin_saves_no_settings_whatever_the_body(kettle):
    r = send(kettle, "PUT", "/api/v1/plugins/kettle/settings", b"{not json", who="pat")
    assert r.status_code == 404
    assert to_tool(kettle) == []


# ------------------------------------------------------------ fields of the wrong kind


@pytest.mark.parametrize("body,field", [
    ({}, "plan"), ({"plan": None}, "plan"), ({"plan": []}, "plan"), ({"plan": "the plan"}, "plan"), ({"plan": 1}, "plan"),
    ({"plan": True}, "plan")])
def test_apply_without_a_plan_object_never_reaches_the_tool(kettle, body, field):
    r = send(kettle, "POST", "/api/v1/plugins/kettle/apply", json.dumps(body).encode())
    assert r.status_code == 422 and r.json()["fields"] == {field: "missing"}
    assert to_tool(kettle) == []


@pytest.mark.parametrize("confirm", [5, None, ["kettle"], {"name": "kettle"}, True])
def test_a_confirm_that_is_not_text_is_left_out(kettle, confirm):
    kettle["stub"].scripted[("POST", "/v1/apply")] = (200, {"status": "done"}, {})
    r = send(kettle, "POST", "/api/v1/plugins/kettle/apply", json.dumps({"plan": {"id": "p1"}, "confirm": confirm}).encode())
    assert r.status_code == 200
    assert json.loads(kettle["stub"].seen[-1]["body"]) == {"plan": {"id": "p1"}}


@pytest.mark.parametrize("body", [
    {"choice": 5}, {"choice": None}, {"choice": ["a"]}, {"choice": True}, {"choice": ""}, {"own_words": 5},
    {"own_words": ["a"]}, {"own_words": "   "}, {"own_words": "x" * 100_000}, {"snooze_until": 5},
    {"snooze_until": "tomorrow"}, {"snooze_until": "2026-13-45T00:00:00Z"}, {"snooze_until": ["2026-12-18"]},
    {"choice": "a", "own_words": "b"}, {}, {"answer": "a"}])
def test_a_needs_answer_of_the_wrong_kind_never_reaches_the_tool(kettle, body):
    r = send(kettle, "POST", "/api/v1/plugins/kettle/needs/k1/answer", json.dumps(body).encode())
    assert r.status_code == 422, (body, r.text)
    plain(r)
    assert to_tool(kettle) == []


@pytest.mark.parametrize("body", [
    {"message": 5}, {"message": None}, {"message": ["hi"]}, {"message": ""}, {"message": "  "},
    {"message": "x" * 100_000}, {"message": "hi", "card": "c1"}, {"card": 5, "choice": 1}, {"card": "c1"},
    {"card": "c1", "choice": 0}, {"card": "c1", "choice": True}, {"card": "c1", "choice": 1.5},
    {"card": "c1", "choice": "1"}, {"card": "c1", "text": 5}, {"card": "c1", "choice": 1, "text": "x"},
    {"card": "c" + BS + "n1", "choice": 1}, {}])
def test_a_chat_send_of_the_wrong_kind_never_reaches_the_tool(kettle, body):
    raw = json.dumps(body).encode().replace(b"\\\\n", b"\\n")
    r = send(kettle, "POST", "/api/v1/plugins/kettle/chat/talk", raw)
    assert r.status_code == 422, (body, r.text)
    plain(r)
    assert to_tool(kettle) == []


@pytest.mark.parametrize("body", [
    {"section": 5, "values": {}}, {"section": "naming", "values": []}, {"section": "naming", "values": "x"},
    {"section": "naming", "values": {"name_template": 5}}, {"section": "naming", "values": {"name_template": None}},
    {"section": "naming", "values": {"name_template": ["a"]}}, {"section": "naming", "values": {"nope": "x"}},
    {"section": "nope", "values": {}}, {"values": {}}, {}])
def test_a_settings_save_of_the_wrong_kind_never_reaches_the_tool(kettle, body):
    r = send(kettle, "PUT", "/api/v1/plugins/kettle/settings", json.dumps(body).encode())
    assert r.status_code == 422, (body, r.text)
    plain(r)
    assert not any(s["method"] == "PUT" for s in kettle["stub"].seen)


# ------------------------------------------------------------ the whole console: every body route


@pytest.fixture()
def console(tmp_path):
    c = sample_console(tmp_path)
    become(c, "sam-rivera")
    return c


SETTINGS = [("/api/v1/settings/tags", "rules"), ("/api/v1/settings/naming", "patterns")]
EVERY = ([("PUT", p) for p, _ in SETTINGS]
         + [("POST", "/api/v1/plugins/lamps/plan"), ("POST", "/api/v1/plugins/lamps/apply"),
            ("POST", "/api/v1/plugins/lamps/needs/n1/answer"), ("POST", "/api/v1/plugins/lamps/chat/chat"),
            ("PUT", "/api/v1/plugins/lamps/settings")])


def refused_as_unreadable(r: Any, path: str) -> None:
    if path.startswith("/api/v1/settings/"):
        assert r.status_code == 400 and plain(r) in ("Send the rules as JSON.", "Send the patterns as JSON.")
    else:
        assert r.status_code == 422 and plain(r) == "Send the request as JSON (Content-Type: application/json)."


@pytest.mark.parametrize("method,path", EVERY)
@pytest.mark.parametrize("name", list(NOT_JSON))
def test_every_body_route_refuses_what_is_not_strict_json(console, method, path, name):
    r = console.request(method, path, content=NOT_JSON[name], headers=JSON)
    refused_as_unreadable(r, path)
    assert console.get("/api/v1/me").json()["person"]["id"] == "sam-rivera"

@pytest.mark.parametrize("method,path", EVERY)
def test_every_body_route_refuses_a_body_not_marked_as_json(console, method, path):
    r = console.request(method, path, content=b'{"tool": "garden", "person_id": "jordan-lee"}',
                        headers={"Content-Type": "text/plain"})
    assert r.status_code == 415 and plain(r) == "Send the request as JSON (Content-Type: application/json)."
    assert console.get("/api/v1/me").json()["person"]["id"] == "sam-rivera"


@pytest.mark.parametrize("method,path", EVERY)
def test_every_body_route_refuses_more_than_1_mb_however_it_comes(console, method, path):
    big = b'{"a": "' + b"x" * (limits.MAX_REQUEST + 10) + b'"}'
    r = console.request(method, path, content=big, headers=JSON)
    assert r.status_code == 413 and plain(r) == "That is too much to send at once (at most 1 MB)."
    r = console.request(method, path, content=iter([big[:600_000], big[600_000:]]), headers=JSON)  # no length given
    assert r.status_code == 413
    r = console.request(method, path, content=b"{}", headers={**JSON, "Content-Length": "2000000"})
    assert r.status_code == 413


@pytest.mark.parametrize("method,path", EVERY)
def test_just_under_1_mb_is_read(console, method, path):
    raw = b'{"pad": "' + b"x" * (limits.MAX_REQUEST - 20) + b'"}'
    assert len(raw) <= limits.MAX_REQUEST
    r = console.request(method, path, content=raw, headers=JSON)
    assert r.status_code not in (413, 415, 500), r.text[:200]


@pytest.mark.parametrize("path", [p for p, _ in SETTINGS])
@pytest.mark.parametrize("raw", [b"[]", b'"x"', b"5", b"null", b""])
def test_the_settings_pages_want_an_object(console, path, raw):
    r = console.put(path, content=raw, headers=JSON)
    assert r.status_code == 400 and plain(r) in ("Send {rules, base}.", "Send {patterns, base}.")


@pytest.mark.parametrize("method,path", [("PUT", p) for p, _ in SETTINGS])
def test_a_viewer_is_refused_before_the_body_is_read(console, method, path):
    become(console, "jordan-lee")
    r = console.request(method, path, content=b"{not json", headers=JSON)
    assert r.status_code == 403


@pytest.mark.parametrize("method,path", EVERY)
def test_signed_out_is_401_whatever_the_body(tmp_path, method, path):
    c = sample_console(tmp_path)
    r = c.request(method, path, content=b"{not json", headers=JSON)
    assert r.status_code == 401 and plain(r)


@pytest.mark.parametrize("method,path", EVERY)
@pytest.mark.parametrize("other", ["GET", "DELETE", "PATCH"])
def test_a_body_route_asked_another_way_is_405_in_words(console, method, path, other):
    if other == "GET" and method == "PUT":
        return  # those addresses are read with GET
    r = console.request(other, path, headers={"Accept": "application/json"})
    assert r.status_code == 405 and plain(r) == "That address does not take this kind of request."
    # Allow names the methods of the first route with that address only (GET for the PUT settings addresses):
    # Starlette's own reading, left as is.
    assert r.headers["allow"] in (method, "GET")


@pytest.mark.parametrize("path", ["/api/v1/plugins/lamps/plan/x", "/api/v1/plugins/lamps/applyx",
                                  "/api/v1/plugins/lamps/needs//answer", "/api/v1/settings/tagz"])
def test_a_body_sent_to_an_address_the_console_does_not_have_is_404_in_words(console, path):
    r = console.post(path, content=b"{not json", headers={**JSON, "Accept": "application/json"})
    assert r.status_code in (404, 405) and plain(r)


# ------------------------------------------------------------ what a settings page saves into its file

TAG_HELP = {"a carriage return": "a" + chr(13) + "b", "NUL": "a" + chr(0) + "b", "DEL": "a" + chr(127) + "b",
            "a tab": "a" + chr(9) + "b", "a line separator": "a" + chr(0x2028) + "b", "a C1 control": "a" + chr(0x85) + "b",
            "a right-to-left override": "a" + chr(0x202E) + "b", "zero-width spaces only": chr(0x200B) * 3,
            "a number": 5, "a list": ["Who"], "an object": {"en": "Who"}, "true": True}


def with_the_others(c: Any, owner: dict[str, Any]) -> list[dict[str, Any]]:
    """This rule for Owner, and the list's others as they are: Project and Environment can't be taken off."""
    return [owner, *(r for r in c.get("/api/v1/settings/tags").json()["rules"] if r["key"] != "Owner")]


def tags_put(c: Any, rules: Any) -> Any:
    base = c.get("/api/v1/settings/tags").json()["base"]
    return c.put("/api/v1/settings/tags", json={"base": base, "rules": rules})


@pytest.mark.parametrize("name", list(TAG_HELP))
def test_tag_help_that_is_not_plain_words_is_refused_and_the_file_stays_readable(console, name):
    before = console.get("/api/v1/settings/tags").json()
    r = tags_put(console, [{"key": "Owner", "rule": "required", "values": [], "help": TAG_HELP[name]}])
    assert r.status_code == 422 and r.json()["fields"] == {"rules.0.help": "Help is one line of at most 200 characters."}
    after = console.get("/api/v1/settings/tags").json()
    assert after["problem"] is None and after["rules"] == before["rules"]


def test_tag_help_with_half_a_letter_is_refused_not_500(console):
    base = console.get("/api/v1/settings/tags").json()["base"]
    raw = ('{"base": "' + base + '", "rules": [{"key": "Owner", "rule": "required", "values": [], "help": "a'
           + BS + 'udc00"}]}').encode()
    r = console.put("/api/v1/settings/tags", content=raw, headers=JSON)
    assert r.status_code == 400 and plain(r) == "Send the rules as JSON."
    assert console.get("/api/v1/settings/tags").json()["problem"] is None


@pytest.mark.parametrize("help_text", ["Who is responsible for it", "Qui s'en occupe " + chr(233), chr(0x8AB0) + chr(0x304C),
                                       "Budget " + chr(0x1F4B0), "", "   ", None])
def test_plain_tag_help_in_any_language_is_saved_and_read_back(console, help_text, tmp_path):
    r = tags_put(console, with_the_others(console, {"key": "Owner", "rule": "required", "values": [], "help": help_text}))
    assert r.status_code == 200, r.text
    saved = r.json()["rules"][0]["help"]
    assert saved == (help_text or "").strip()
    path = Path(console.get("/api/v1/settings/tags").json()["file"])
    assert tomllib.loads(path.read_text())["tag"][0]["help"] == saved


@pytest.mark.parametrize("key,field", [(5, "A key is text, like Owner."), (True, "A key is text, like Owner."),
                                       (["Owner"], "A key is text, like Owner."), ({"k": 1}, "A key is text, like Owner."),
                                       (None, "Give the tag a key, like Owner."), ("", "Give the tag a key, like Owner.")])
def test_a_tag_key_that_is_not_text_is_refused_not_saved_as_its_spelling(console, key, field):
    r = tags_put(console, [{"key": key, "rule": "required", "values": []}])
    assert r.status_code == 422 and r.json()["fields"]["rules.0.key"] == field


@pytest.mark.parametrize("rule", [[], 0, False, {}, "Required", "must", 1])
def test_a_tag_rule_of_the_wrong_kind_is_refused_not_made_required(console, rule):
    r = tags_put(console, [{"key": "Owner", "rule": rule, "values": []}])
    assert r.status_code == 422 and r.json()["fields"]["rules.0.rule"] == "Pick required or suggested."


@pytest.mark.parametrize("rule", [None, ""])
def test_a_missing_tag_rule_is_still_required(console, rule):
    r = tags_put(console, with_the_others(console, {"key": "Owner", "rule": rule, "values": []}))
    assert r.status_code == 200 and r.json()["rules"][0]["rule"] == "required"


def test_the_rules_file_escapes_controls_if_one_ever_reached_it(tmp_path):
    from tidewater_console.tag_rules import rules_text
    words = "a" + chr(13) + chr(0) + chr(127) + '"' + BS + "b"
    text = rules_text([{"key": "Owner", "rule": "required", "values": [], "help": words}])
    assert tomllib.loads(text)["tag"][0]["help"] == words


@pytest.mark.parametrize("name,patterns", [
    ("half a letter", None), ("a number", {"s3": 5}), ("a list", {"s3": ["{owner}"]}), ("an object", {"s3": {"p": "{owner}"}}), ("true", {"s3": True}),
    ("a carriage return", {"s3": "{owner}" + chr(13) + "-x"}), ("NUL", {"s3": "{owner}" + chr(0)})])
def test_a_naming_pattern_of_the_wrong_kind_leaves_the_file_as_it_was(console, name, patterns):
    before = console.get("/api/v1/settings/naming").json()
    if patterns is None:
        raw = ('{"base": "' + before["base"] + '", "patterns": {"s3": "{owner}' + BS + 'ud800"}}').encode()
        r = console.put("/api/v1/settings/naming", content=raw, headers=JSON)
        assert r.status_code == 400
    else:
        r = console.put("/api/v1/settings/naming", json={"base": before["base"], "patterns": patterns})
        assert r.status_code == 422 and plain(r)
    after = console.get("/api/v1/settings/naming").json()
    assert after["problem"] is None and after["base"] == before["base"]


# ------------------------------------------------------------ the reader itself


@pytest.mark.parametrize("ctype,ok", [(None, False), ("", False), ("application/json", True),
                                      ("APPLICATION/JSON;charset=utf-8", True), ("application/ld+json", True),
                                      ("application/jsonx", False), ("text/json", False), ("application/+json", True),
                                      ("text/plain", False), ("x/application/json", False)])
def test_says_json(ctype, ok):
    assert limits.says_json(ctype) is ok
