"""Home's Needs you feed and its answers with made-up tools.

Over real HTTP on loopback, with the contract tests' stub (tests/test_contract.py) grown into a made-up desk tool that
keeps its own questions: open ones (listed, for the people they are for), answered ones (gone from the list, and an
answer to one again is refused), expired ones (gone by the tool's own clock, refused when answered late) and refused
answers (not allowed, not a choice, changed meanwhile, the console's signature refused, a failure on its side). Also
what the console checks itself: only items the feed can draw reach the browser, only one well-formed answer reaches
a tool, and only a reply the feed can show comes back.

Offline: 127.0.0.1 only, made-up tools, people, questions and tokens.
"""

from __future__ import annotations

import json
import time
from typing import Any
from urllib.parse import parse_qs, unquote

import pytest

from test_contract import Console, Stub, doc_manifest, write_token
from tidewater_console.plugins import hooks
from tidewater_console.plugins.api import NOT_OPEN, OWN_WORDS_MAX
from tidewater_console.plugins.client import NOT_SIGNED, ON_ITS_SIDE, TOO_SLOW

YES_NO = [{"key": "yes", "label": "Yes", "what": "It goes ahead.", "suggested": True},
          {"key": "no", "label": "No", "what": "Nothing happens."}]


def q(qid: str, **extra: Any) -> dict[str, Any]:
    return {"id": qid, "title": f"Question {qid}?", "why": f"Because of {qid}.", "choices": YES_NO, **extra}


class Desk(Stub):
    """A made-up tool with questions of its own. Each question: the item, who it is for (person ids; None for
    everyone), when it expires (the desk's clock), and whether only the console team may answer it. An answered
    question is gone; an expired one too. Scripted answers (self.scripted) still win, as in the stub."""

    def __init__(self, pid: str, name: str | None = None, who: list[str] | None = None, **kw: Any) -> None:
        m = doc_manifest(pid)
        m["name"] = name or pid.title()
        m["section"] = {"label": m["name"]}
        if who is not None:
            m["tabs"][0]["who"] = who
        super().__init__(pid=pid, manifest=m, **kw)
        self.open: dict[str, dict[str, Any]] = {}
        self.answered: dict[str, tuple[str, dict[str, Any]]] = {}
        self.now = 1000.0
        self.delay = 0.0
        self.gone_body: Any = {"message": "This question expired."}

    def ask(self, item: dict[str, Any], people: list[str] | None = None, expires: float | None = None,
            team_only: bool = False) -> None:
        self.open[item["id"]] = {"item": item, "people": people, "expires": expires, "team_only": team_only}

    def listed(self, sub: str) -> list[dict[str, Any]]:
        return [o["item"] for o in self.open.values()
                if (o["people"] is None or sub in o["people"]) and (o["expires"] is None or o["expires"] > self.now)]

    def answer(self, method: str, path: str, headers: dict[str, str], raw: bytes) -> tuple[int, Any, dict[str, str]]:
        if self.delay and path != "/v1/plugin.json":
            time.sleep(self.delay)
        if (method, path) in self.scripted or path in ("/v1/plugin.json", "/v1/health"):
            return super().answer(method, path, headers, raw)
        who, why = self.person(headers)
        if who is None:
            return 401, {"message": f"not signed: {why}"}, {}
        if (method, path) == ("GET", "/v1/needs"):
            return 200, {"items": self.listed(who["sub"])}, {}
        if method == "POST" and path.startswith("/v1/needs/") and path.endswith("/answer"):
            qid = unquote(path[len("/v1/needs/"):-len("/answer")])
            o = self.open.get(qid)
            if o is None:
                return 404, {}, {}                                     # answered already, or never asked
            if o["expires"] is not None and o["expires"] <= self.now:
                return 410, self.gone_body, {}
            if o["people"] is not None and who["sub"] not in o["people"]:
                return 404, {}, {}
            if o["team_only"] and "tidewater_admin" not in who["roles"]:
                return 403, {"message": "Only the console team may answer this."}, {}
            body = json.loads(raw)
            keys = {c["key"] for c in o["item"].get("choices", [])}
            if "choice" in body and body["choice"] not in keys:
                return 422, {"message": "Not one of the choices.", "problems": {"choice": "not one of them"}}, {}
            del self.open[qid]
            self.answered[qid] = (who["sub"], body)
            if "snooze_until" in body:
                return 200, {"status": "snoozed", "until": body["snooze_until"]}, {}
            if body.get("choice") == "yes" and o["item"].get("plan"):
                return 200, {"status": "plan", "plan": {"desk": qid}, "summary": [f"1. Do {qid}"]}, {}
            return 200, {"status": "done", "message": f"Noted: {qid}."}, {}
        return super().answer(method, path, headers, raw)


@pytest.fixture()
def desks(tmp_path):
    console = Console(tmp_path / "plugins.d")
    tok = write_token(tmp_path / "tokens" / "desks.token")
    made: list[Desk] = []

    def make(pid: str, **kw: Any) -> Desk:
        d = Desk(pid, **kw)
        console.register(d, tok)
        made.append(d)
        return d

    hooks.register_before_apply(None)
    yield {"console": console, "make": make, "tok": tok}
    for d in made:
        try:
            d.close()
        except OSError:
            pass


def feed(console: Console, who: str = "sam") -> dict[str, Any]:
    r = console.ask("GET", "/api/v1/plugins/needs", who)
    assert r.status_code == 200
    return r.json()


def answer(console: Console, pid: str, qid: str, body: Any, who: str = "sam") -> Any:
    from urllib.parse import quote
    return console.ask("POST", f"/api/v1/plugins/{pid}/needs/{quote(qid, safe='')}/answer", who, json=body)


def answers_sent(d: Desk) -> list[dict[str, Any]]:
    return [c for c in d.seen if c["method"] == "POST" and c["path"].startswith("/v1/needs/")]


# ------------------------------------------------------------ open

def test_open_questions_from_three_tools_make_one_feed_in_tool_order(desks):
    a, b, c = desks["make"]("alpha"), desks["make"]("bravo"), desks["make"]("charlie")
    a.ask(q("a1")), a.ask(q("a2")), c.ask(q("c1"))
    doc = feed(desks["console"])
    assert [(i["plugin"], i["id"]) for i in doc["items"]] == [("alpha", "a1"), ("alpha", "a2"), ("charlie", "c1")]
    assert doc["total"] == 3 and doc["not_answering"] == []
    assert doc["items"][0] == {"id": "a1", "title": "Question a1?", "why": "Because of a1.", "plugin": "alpha",
                               "plugin_name": "Alpha", "choices": YES_NO, "seen": doc["items"][0]["seen"]}
    # Each tool was asked for this person's items, signed for this person.
    for d in (a, b, c):
        [call] = d.calls("GET", "/v1/needs")
        assert parse_qs(call["query"]) == {"user": ["sam"]} and call["headers"].get("X-Tidewater-Person")


def test_each_person_sees_their_own_questions(desks):
    d = desks["make"]("alpha")
    d.ask(q("for-sam"), people=["sam"]), d.ask(q("for-kim"), people=["kim"]), d.ask(q("for-all"))
    assert [i["id"] for i in feed(desks["console"], "sam")["items"]] == ["for-sam", "for-all"]
    assert [i["id"] for i in feed(desks["console"], "kim")["items"]] == ["for-kim", "for-all"]


def test_somebody_who_is_no_admin_is_asked_nothing_and_answers_nothing(desks):
    d = desks["make"]("open")
    d.ask(q("o1"))
    assert feed(desks["console"], "pat")["items"] == [] and d.calls("GET", "/v1/needs") == []
    assert answer(desks["console"], "open", "o1", {"choice": "yes"}, "pat").status_code == 404 and answers_sent(d) == []
    assert [i["id"] for i in feed(desks["console"])["items"]] == ["o1"]


def test_a_tool_down_or_refusing_is_named_and_the_others_still_show(desks):
    up, down, refusing = desks["make"]("up"), desks["make"]("down"), desks["make"]("refusing")
    up.ask(q("u1"))
    refusing.scripted[("GET", "/v1/needs")] = (403, {"message": "No."}, {})
    desks["console"].state("down")
    down.close()
    doc = feed(desks["console"])
    assert [i["id"] for i in doc["items"]] == ["u1"] and doc["total"] == 1
    assert sorted(doc["not_answering"]) == ["Down", "Refusing"]


def test_not_signed_in_gets_no_feed_and_cannot_answer(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    assert desks["console"].ask("GET", "/api/v1/plugins/needs", None).status_code == 401
    assert answer(desks["console"], "alpha", "a1", {"choice": "yes"}, None).status_code == 401
    assert d.seen == [c for c in d.seen if c["path"] == "/v1/plugin.json"]


def test_a_question_without_a_why_is_in_the_feed_with_an_empty_one(desks):
    d = desks["make"]("alpha")
    d.ask({k: v for k, v in q("a1").items() if k != "why"}), d.ask(q("a2", why="  "))
    assert [(i["id"], i["why"]) for i in feed(desks["console"])["items"]] == [("a1", ""), ("a2", "")]


def test_only_what_the_feed_can_draw_reaches_the_browser(desks):
    d = desks["make"]("alpha")
    many = [{"key": f"k{n}", "label": f"Choice {n}", "what": "x"} for n in range(6)]
    d.ask({"id": "odd", "title": "  An   odd\nquestion?  ", "why": {"because": 1}, "extra": {"secret": "no"},
           "choices": [{"key": "a", "label": "A", "what": ["list"], "suggested": "yes"},
                       {"key": "a", "label": "A again"}, {"key": "b"}, {"label": "no key"}, "c",
                       {"key": {"x": 1}, "label": "object key"}] + many,
           "own_words": "yes", "snooze": 1, "undo": "  Can be\tundone. ", "details": "x" * 5000,
           "plugin": "someone-else", "plugin_name": "Not me"})
    [item] = feed(desks["console"])["items"]
    assert item["title"] == "An odd question?" and item["why"] == ""
    assert item["choices"] == [{"key": "a", "label": "A", "what": ""}, {"key": "k0", "label": "Choice 0", "what": "x"},
                               {"key": "k1", "label": "Choice 1", "what": "x"}, {"key": "k2", "label": "Choice 2", "what": "x"}]
    assert "own_words" not in item and "snooze" not in item and "extra" not in item
    assert item["undo"] == "Can be undone." and len(item["details"]) == 2000
    assert item["plugin"] == "alpha" and item["plugin_name"] == "Alpha"


def test_an_item_may_name_its_button_and_say_how_serious_it_is(desks):
    d = desks["make"]("alpha")
    d.ask(q("a", button=" See the  options ", tone="broken"))
    d.ask(q("b", button="x" * 41, tone="red"))
    d.ask(q("c", button={"label": "x"}, tone=["broken"]))
    a, b, c = feed(desks["console"])["items"]
    assert (a["button"], a["tone"]) == ("See the options", "broken")
    assert not {"button", "tone"} & (b.keys() | c.keys())       # an odd one is left out, the item stays


def test_an_item_of_a_month_over_its_budget_keeps_the_two_amounts(desks):
    d, over = desks["make"]("alpha"), {"expected": "$668", "budget": "$600", "by": "aws"}
    d.ask(q("a", month_over={**over, "more": "x"}))
    d.ask(q("b", month_over={**over, "by": "me"}))
    d.ask(q("c", month_over={**over, "budget": {"x": 1}}))
    a, b, c = feed(desks["console"])["items"]
    assert a["month_over"] == over and not {"month_over"} & (b.keys() | c.keys())


def test_a_long_title_is_cut_and_a_title_that_is_not_words_is_left_out(desks):
    d = desks["make"]("alpha")
    d.ask(q("long", title="w" * 400))
    for bad in ({"text": "x"}, ["x"], 7, "   ", None):
        d.ask(q(f"bad-{bad!s:.5}", title=bad))
    [item] = feed(desks["console"])["items"]
    assert item["id"] == "long" and len(item["title"]) == 300 and item["title"].endswith("…")


@pytest.mark.parametrize("bad_id", ["", "   ", "x" * 201, 7, None, {"id": "x"}])
def test_an_item_whose_id_cannot_be_answered_is_left_out(desks, bad_id):
    d = desks["make"]("alpha")
    d.open["k"] = {"item": {**q("k"), "id": bad_id}, "people": None, "expires": None, "team_only": False}
    d.ask(q("fine"))
    assert [i["id"] for i in feed(desks["console"])["items"]] == ["fine"]


def test_an_item_nothing_could_answer_is_left_out(desks):
    d = desks["make"]("alpha")
    d.ask(q("none", choices=[]))
    d.ask(q("broken-choices", choices=[{"key": "a"}, "b"]))
    d.ask(q("action-without-plan", choices=None, action={"key": "fix", "label": "Fix"}))
    d.ask(q("words", choices=None, own_words=True))
    d.ask(q("action", choices=None, action={"key": "fix", "label": " Fix  it ", "plan": {"desk": 1}, "ask_first": True,
                                              "undo": "Undo by hand.", "primary": "yes", "warn": True, "secret": "x"}))
    d.ask(q("form", choices=None, action={"key": "edit", "label": "Edit", "form": "/v1/forms/lamp"}))
    items = {i["id"]: i for i in feed(desks["console"])["items"]}
    assert sorted(items) == ["action", "form", "words"]
    assert items["words"]["own_words"] is True and "choices" not in items["words"]
    assert items["action"]["action"] == {"key": "fix", "label": "Fix it", "plan": {"desk": 1}, "ask_first": True,
                                         "undo": "Undo by hand.", "warn": True}
    assert items["form"]["action"] == {"key": "edit", "label": "Edit", "form": "/v1/forms/lamp"}


def lead(qid: str, page: Any, **extra: Any) -> dict[str, Any]:
    return q(qid, choices=None, action={"label": "Open", "page": page}, **extra)


def test_an_item_may_lead_to_a_page_of_its_tool(desks):
    d = desks["make"]("alpha")
    d.ask(lead("tab", "/v1/pages/limits", button="See the limits"))
    d.ask(lead("under", "/v1/pages/shades/north/a%20b?day=7"))
    d.ask(q("both", action={"key": "see", "label": "See it", "page": "/v1/pages/limits"}))
    d.ask(q("plan", choices=None, action={"key": "fix", "label": "Fix", "plan": {"desk": 1}, "page": "/v1/pages/limits"}))
    tab, under, both, plan = feed(desks["console"])["items"]
    assert tab["action"] == {"key": "page", "label": "Open", "page": "/v1/pages/limits"} and tab["button"] == "See the limits"
    assert under["action"]["page"] == "/v1/pages/shades/north/a%20b?day=7"
    assert both["action"] == {"key": "see", "label": "See it", "page": "/v1/pages/limits"} and both["choices"] == YES_NO
    assert plan["action"] == {"key": "fix", "label": "Fix", "plan": {"desk": 1}}       # a plan goes first


@pytest.mark.parametrize("page", ["https://example.com/v1/pages/x", "//example.com/v1/pages/x", "javascript:alert(1)", "/settings", "/v1/needs", "/v1/pages/", "/v1/pages",
                                  "/v1/pages/../needs", "/v1/pages/a/../../needs", "/v1/pages/%2e%2e/needs", "/v1/pages/a%2Fb", "/v1/pages/a%5cb", "/v1/pages/a\\b", "/v1/pages//x",
                                  "/v1/pages/x#y", "/v1/pages/x\n", "/v1/pages/a b", "/v1/pages/" + "x" * 300, 7, None, {"open": "/v1/pages/x"}, ["/v1/pages/x"]])
def test_an_address_that_is_no_page_of_the_tool_never_reaches_the_browser(desks, page):
    d = desks["make"]("alpha")
    d.ask(lead("alone", page)), d.ask(q("choices", action={"key": "go", "label": "Go", "page": page}))
    [item] = feed(desks["console"])["items"]
    assert item["id"] == "choices" and "action" not in item


QUERIES = {"key": "queries", "label": "Queries", "page": {"kind": "summary", "source": "/v1/pages/queries"}}


def test_an_item_may_lead_to_why_it_is_slow(desks):
    d = desks["make"]("alpha")
    d.ask(lead("slow", "/v1/slow", button="Why is it slow today?")), d.ask(lead("again", "/v1/slow?fresh=1"))
    d.manifest["tabs"].append(QUERIES)
    desks["console"].ask("GET", "/api/v1/plugins", "sam")
    assert [i["action"]["page"] for i in feed(desks["console"])["items"]] == ["/v1/slow", "/v1/slow?fresh=1"]


def test_without_the_queries_tab_nobody_gets_the_button_to_why_it_is_slow(desks):
    desks["make"]("alpha").ask(lead("slow", "/v1/slow"))
    [item] = feed(desks["console"])["items"]
    assert item["id"] == "slow" and "action" not in item


@pytest.mark.parametrize("page", ["https://example.com/v1/slow", "//example.com/v1/slow", "/v1/slow/", "/v1/slow/queries", "/v1/slow/queries/48", "/v1/slower", "/v1/slow#x",
                                  "/v1/slow/../needs", "/v1/%73low", "/V1/slow", " /v1/slow", "/v1/slow\n", "/v1/week", "/v1/slow?x=" + "y" * 300])
def test_no_other_address_near_the_slow_page_reaches_the_browser(desks, page):
    d = desks["make"]("alpha")
    d.manifest["tabs"].append({**QUERIES, "who": ["everyone"]})
    d.ask(lead("alone", page)), d.ask(q("choices", action={"key": "go", "label": "Go", "page": page}))
    [item] = feed(desks["console"])["items"]
    assert item["id"] == "choices" and "action" not in item


def test_an_item_the_console_cannot_read_is_said_in_the_log_once_without_its_text(desks, caplog):
    d = desks["make"]("alpha")
    d.ask(q("SECRET-id", choices=None, kind="end-of-life", title="SECRET title", why="SECRET why", action={"label": "SECRET label"}))
    d.ask(q("SECRET-2", choices=None, kind="SECRET words of a kind"))
    d.scripted.clear()
    with caplog.at_level("WARNING", logger="tidewater_console.plugins"):
        for _ in range(3):
            assert feed(desks["console"])["items"] == []
    said = [r.getMessage() for r in caplog.records if "Needs you" in r.getMessage()]
    assert said == ["an item of alpha under Needs you cannot be read and is left out (kind: end-of-life)",
                    "an item of alpha under Needs you cannot be read and is left out (kind: not known)"]
    assert "SECRET" not in caplog.text


def test_the_same_id_twice_in_one_tool_shows_once_but_two_tools_may_share_one(desks):
    a, b = desks["make"]("alpha"), desks["make"]("bravo")
    a.scripted[("GET", "/v1/needs")] = (200, {"items": [q("same"), q("same", title="Again?")]}, {})
    b.ask(q("same"))
    items = feed(desks["console"])["items"]
    assert [(i["plugin"], i["id"], i["title"]) for i in items] == [("alpha", "same", "Question same?"),
                                                                   ("bravo", "same", "Question same?")]


def test_at_most_fifty_items_from_one_tool(desks):
    a, b = desks["make"]("alpha"), desks["make"]("bravo")
    for n in range(60):
        a.ask(q(f"a{n:02}"))
    b.ask(q("b1"))
    doc = feed(desks["console"])
    assert doc["total"] == 51 and doc["items"][49]["id"] == "a49" and doc["items"][50]["id"] == "b1"


# ------------------------------------------------------------ answered

def test_a_choice_is_sent_as_picked_and_the_question_leaves_the_feed(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1")), d.ask(q("a2"))
    r = answer(desks["console"], "alpha", "a1", {"choice": "no"})
    assert r.status_code == 200 and r.json() == {"status": "done", "message": "Noted: a1."}
    assert d.answered["a1"] == ("sam", {"choice": "no"})
    assert json.loads(answers_sent(d)[0]["body"]) == {"choice": "no"}
    doc = feed(desks["console"])
    assert [i["id"] for i in doc["items"]] == ["a2"] and doc["total"] == 1


def test_own_words_are_trimmed_and_checked_before_the_tool_sees_them(desks):
    d = desks["make"]("alpha")
    d.ask(q("w", own_words=True))
    for bad, said in [("   ", "Write your answer"), (7, "Write your answer"), (None, "Write your answer"),
                      ("x" * (OWN_WORDS_MAX + 1), f"at most {OWN_WORDS_MAX}")]:
        r = answer(desks["console"], "alpha", "w", {"own_words": bad})
        assert r.status_code == 422 and said in r.json()["error"] and "own_words" in r.json()["fields"]
    assert answers_sent(d) == []
    r = answer(desks["console"], "alpha", "w", {"own_words": "  only on Sundays \n"})
    assert r.status_code == 200 and d.answered["w"][1] == {"own_words": "only on Sundays"}


@pytest.mark.parametrize("body", [{}, {"choice": "yes", "own_words": "and"}, {"choice": "yes", "snooze_until": "x"},
                                  {"pick": "yes"}, {"choice": 1}, {"choice": None}, {"choice": {"key": "yes"}},
                                  {"choice": ""}, {"choice": "y" * 201}, {"snooze_until": "tomorrow"},
                                  {"snooze_until": 1734400000}, {"snooze_until": "2026-12-18T09:00:00Z" + " " * 30}])
def test_an_answer_the_tool_could_not_read_never_reaches_it(desks, body):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    r = answer(desks["console"], "alpha", "a1", body)
    assert r.status_code == 422 and r.json()["error"]
    assert answers_sent(d) == [] and "a1" in d.open


def test_an_answer_that_is_not_a_json_object_is_refused(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    for raw in (b"[1]", b'"yes"', b"{not json"):
        r = desks["console"].client.post("/api/v1/plugins/alpha/needs/a1/answer", content=raw,
                                         headers={"x-test-person": "sam", "content-type": "application/json"})
        assert r.status_code in (400, 422)
    assert answers_sent(d) == []


def test_a_snooze_goes_to_the_tool_with_its_time(desks):
    d = desks["make"]("alpha")
    d.ask(q("s", snooze=True))
    r = answer(desks["console"], "alpha", "s", {"snooze_until": "2026-12-18T09:00:00Z"})
    assert r.json() == {"status": "snoozed", "until": "2026-12-18T09:00:00Z"}
    assert d.answered["s"][1] == {"snooze_until": "2026-12-18T09:00:00Z"}


def test_an_answer_that_brings_a_plan_comes_back_as_a_plan(desks):
    d = desks["make"]("alpha")
    d.ask(q("p", plan=True))
    r = answer(desks["console"], "alpha", "p", {"choice": "yes"})
    assert r.json() == {"status": "plan", "plan": {"desk": "p"}, "summary": ["1. Do p"]}


@pytest.mark.parametrize("reply, said", [
    ([1, 2], "cannot read"), ({"ok": True}, "cannot read"), ({"status": {"x": 1}}, "cannot read"),
    ({"status": "  "}, "cannot read"), ({"status": "plan", "plan": "do it"}, "plan the console cannot read"),
])
def test_a_reply_the_feed_could_not_show_is_a_plain_failure(desks, reply, said):
    d = desks["make"]("alpha")
    d.scripted[("POST", "/v1/needs/a1/answer")] = (200, reply, {})
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes"})
    assert r.status_code == 502 and said in r.json()["error"] and r.json()["error"].startswith("Alpha ")


def test_a_reply_keeps_its_words_and_drops_what_is_not_words(desks):
    d = desks["make"]("alpha")
    d.scripted[("POST", "/v1/needs/a1/answer")] = (200, {"status": " done ", "message": {"x": 1}, "until": 5,
                                                         "secret": "x"}, {})
    assert answer(desks["console"], "alpha", "a1", {"choice": "yes"}).json() == {"status": "done"}


def test_answering_twice_says_the_question_is_no_longer_open(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    assert answer(desks["console"], "alpha", "a1", {"choice": "yes"}).status_code == 200
    r = answer(desks["console"], "alpha", "a1", {"choice": "no"})
    assert r.status_code == 410 and r.json() == {"error": f"Alpha: {NOT_OPEN}", "details": "HTTP 404"}
    assert d.answered["a1"][1] == {"choice": "yes"}


def test_once_one_person_answers_the_other_is_told_it_is_closed(desks):
    d = desks["make"]("alpha")
    d.ask(q("shared"))
    assert [i["id"] for i in feed(desks["console"], "kim")["items"]] == ["shared"]
    assert answer(desks["console"], "alpha", "shared", {"choice": "yes"}, "sam").status_code == 200
    r = answer(desks["console"], "alpha", "shared", {"choice": "no"}, "kim")
    assert r.status_code == 410 and "no longer open" in r.json()["error"]
    assert feed(desks["console"], "kim")["items"] == []


def test_an_item_id_with_odd_characters_reaches_the_tool_as_one_part(desks):
    d = desks["make"]("alpha")
    d.ask(q("off:hall lamp?#1"))
    r = answer(desks["console"], "alpha", "off:hall lamp?#1", {"choice": "yes"})
    assert r.status_code == 200 and "off:hall lamp?#1" in d.answered
    assert answers_sent(d)[0]["path"] == "/v1/needs/off%3Ahall%20lamp%3F%231/answer"


def test_an_item_id_too_long_to_be_one_is_not_open(desks):
    d = desks["make"]("alpha")
    r = answer(desks["console"], "alpha", "x" * 201, {"choice": "yes"})
    assert r.status_code == 410 and answers_sent(d) == []


# ------------------------------------------------------------ expired

def test_an_expired_question_leaves_the_feed_by_the_tools_clock(desks):
    d = desks["make"]("alpha")
    d.ask(q("soon"), expires=1100.0), d.ask(q("later"), expires=5000.0), d.ask(q("never"))
    assert [i["id"] for i in feed(desks["console"])["items"]] == ["soon", "later", "never"]
    d.now = 1200.0
    assert [i["id"] for i in feed(desks["console"])["items"]] == ["later", "never"]


def test_answering_an_expired_question_says_so_in_the_tools_words(desks):
    d = desks["make"]("alpha")
    d.ask(q("soon"), expires=1100.0)
    d.now = 1200.0
    r = answer(desks["console"], "alpha", "soon", {"choice": "yes"})
    assert r.status_code == 410 and r.json() == {"error": "Alpha: This question expired."}
    assert "soon" not in d.answered


@pytest.mark.parametrize("status, body", [(410, {}), (410, b"Gone"), (404, {}), (404, b"<html>Not Found</html>"),
                                          (404, {"detail": "Not Found"})])
def test_a_gone_question_without_words_is_no_longer_open(desks, status, body):
    d = desks["make"]("alpha")
    d.scripted[("POST", "/v1/needs/a1/answer")] = (status, body, {"Content-Type": "text/html"} if isinstance(body, bytes) else {})
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes"})
    assert r.status_code == 410 and r.json() == {"error": f"Alpha: {NOT_OPEN}", "details": f"HTTP {status}"}


# ------------------------------------------------------------ refused


def test_a_choice_the_tool_does_not_offer_is_refused_with_its_problem(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    r = answer(desks["console"], "alpha", "a1", {"choice": "maybe"})
    assert r.status_code == 422 and r.json() == {"error": "Alpha: Not one of the choices.",
                                                 "fields": {"choice": "not one of them"}}
    assert "a1" in d.open


@pytest.mark.parametrize("status, body, code, words", [
    (409, {}, 409, "something changed meanwhile; look again and redo it"),
    (409, {"message": "Someone changed the lamp."}, 409, "Someone changed the lamp."),
    (429, {}, 429, "it is busy; try again in a minute"),
    (403, {}, 403, "it does not allow this"),
    (400, {}, 400, "it could not use what was sent"),
    (401, {"message": "bad signature"}, 502, NOT_SIGNED),
    (500, {"message": "Traceback: boom"}, 502, "something went wrong on its side. It may have your answer: look again before you answer again."),
    (302, {}, 502, "something went wrong on its side. It may have your answer: look again before you answer again."),
])
def test_other_refusals_and_failures_are_said_plainly(desks, status, body, code, words):
    d = desks["make"]("alpha")
    d.scripted[("POST", "/v1/needs/a1/answer")] = (status, body, {})
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes"})
    assert r.status_code == code and r.json()["error"] == f"Alpha: {words}"
    if code == 502:
        assert "Traceback" not in r.json()["error"]


def test_a_tool_too_slow_to_take_an_answer(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    d.delay = 2.5
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes"})
    assert r.status_code == 502 and r.json()["error"] == f"Alpha: {TOO_SLOW}. It may have your answer: look again before you answer again."


def test_a_wrong_token_refuses_the_answer_without_sending_the_person_to_sign_in(desks, tmp_path):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    desks["console"].register(d, write_token(tmp_path / "tokens" / "other.token", "made-up-" + "z" * 48))
    desks["console"].state("alpha")
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes"})
    assert r.status_code == 502 and NOT_SIGNED in r.json()["error"] and "a1" in d.open
    assert feed(desks["console"])["not_answering"] == ["Alpha"]


# ------------------------------------------------------------ the same id, another question
# The feed gives each question a mark of what it asks; the browser sends it
# back with the answer, and the console reads the tool's questions again just before the answer goes on.

def needs_reads(d: Desk) -> int:
    return len([c for c in d.seen if c["method"] == "GET" and c["path"].startswith("/v1/needs")])


def test_an_answer_to_a_question_that_now_asks_something_else_never_reaches_the_tool(desks):
    d = desks["make"]("alpha")
    d.ask({**q("move"), "title": "Move the backups to Dublin?"})
    [shown] = feed(desks["console"])["items"]
    d.ask({**q("move"), "title": "Move the backups to Oregon?"})  # the same id, another meaning
    r = answer(desks["console"], "alpha", "move", {"choice": "yes", "seen": shown["seen"]})
    assert r.status_code == 409
    assert r.json() == {"error": "Alpha: this question changed while you had it open, so your answer was not sent. "
                                 "Read it again, then answer."}
    assert answers_sent(d) == [] and "move" in d.open
    # Read again, the answer to the new question goes through, and the tool is never sent the mark.
    [again] = feed(desks["console"])["items"]
    assert again["title"] == "Move the backups to Oregon?" and again["seen"] != shown["seen"]
    r = answer(desks["console"], "alpha", "move", {"choice": "yes", "seen": again["seen"]})
    assert r.status_code == 200 and d.answered["move"] == ("sam", {"choice": "yes"})
    assert json.loads(answers_sent(d)[0]["body"]) == {"choice": "yes"}


@pytest.mark.parametrize("change", [
    {"choices": [{"key": "yes", "label": "Yes, delete them", "what": "It goes ahead.", "suggested": True}, YES_NO[1]]},
    {"choices": [{**YES_NO[0], "what": "Everything is removed."}, YES_NO[1]]},
    {"choices": [YES_NO[1], {"key": "yes", "label": "Yes", "what": "It goes ahead."}]},
    {"undo": "Cannot be undone."},
    {"own_words": True},
])
def test_other_words_for_a_choice_or_the_undo_line_are_another_question(desks, change):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    [shown] = feed(desks["console"])["items"]
    d.ask(q("a1", **change))
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes", "seen": shown["seen"]})
    assert r.status_code == 409 and answers_sent(d) == []


@pytest.mark.parametrize("change", [
    {"why": "Waiting for 12 minutes."},
    {"details": "asked at 10:02, read 3 times"},
    {"snooze": True},
    {"choices": [{"key": "yes", "label": "Yes", "what": "It goes ahead."}, {**YES_NO[1], "suggested": True}]},
    {"title": "  Question   a1? "},
    {"extra": "not in the contract"},
    {"button": "See the options", "tone": "broken"},
])
def test_a_question_that_only_grew_older_is_still_the_same_question(desks, change):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    [shown] = feed(desks["console"])["items"]
    d.ask(q("a1", **change))
    r = answer(desks["console"], "alpha", "a1", {"choice": "no", "seen": shown["seen"]})
    assert r.status_code == 200 and d.answered["a1"] == ("sam", {"choice": "no"})


def test_a_question_gone_before_the_answer_is_no_longer_open_and_the_tool_gets_no_answer(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    [shown] = feed(desks["console"])["items"]
    del d.open["a1"]
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes", "seen": shown["seen"]})
    assert r.status_code == 410 and r.json() == {"error": f"Alpha: {NOT_OPEN}"}
    assert answers_sent(d) == []


def test_the_mark_is_the_persons_own_question_not_someone_elses_with_the_same_id(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"), people=["sam"])
    [shown] = feed(desks["console"])["items"]
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes", "seen": shown["seen"]}, who="kim")
    assert r.status_code == 410 and answers_sent(d) == []


def test_an_answer_without_a_mark_goes_on_as_before_with_no_extra_read(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    before = needs_reads(d)
    for seen in (None, "", 7, ["x"]):
        d.ask(q("a1"))
        body = {"choice": "no"} if seen is None else {"choice": "no", "seen": seen}
        assert answer(desks["console"], "alpha", "a1", body).status_code == 200
    assert needs_reads(d) == before
    assert all(json.loads(c["body"]) == {"choice": "no"} for c in answers_sent(d))


def test_a_mark_the_console_never_gave_is_a_changed_question(desks):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes", "seen": "made-up"})
    assert r.status_code == 409 and answers_sent(d) == []


@pytest.mark.parametrize("reply, code, words", [
    ((500, {"message": "Traceback: boom"}, {}), 502, ON_ITS_SIDE),
    ((200, {"items": "none"}, {}), 502, "sent questions the console cannot read, so your answer was not sent."),
    ((200, ["a1"], {}), 502, "sent questions the console cannot read, so your answer was not sent."),
])
def test_when_the_questions_cannot_be_read_again_the_answer_is_not_sent(desks, reply, code, words):
    d = desks["make"]("alpha")
    d.ask(q("a1"))
    [shown] = feed(desks["console"])["items"]
    d.scripted[("GET", "/v1/needs")] = reply
    r = answer(desks["console"], "alpha", "a1", {"choice": "yes", "seen": shown["seen"]})
    assert r.status_code == code and words in r.json()["error"] and "Traceback" not in r.json()["error"]
    assert "may have your answer" not in r.json()["error"]
    assert answers_sent(d) == [] and "a1" in d.open


def test_the_sample_tools_backup_question_cannot_be_answered_as_the_old_one():
    """The sample tool keeps the id settings:backup_region while the region asked about changes."""
    from types import SimpleNamespace
    from tidewater_console.plugins.api import need_item
    from tidewater_console.sample import Lamps
    p: Any = SimpleNamespace(id="sample", name="Sample", manifest={})
    s = Lamps()
    s.wanted["backup_region"] = "eu-west-1"
    [first] = [need_item(n, p, lambda page: True) for n in s.needs() if n["id"] == "settings:backup_region"]
    s.wanted["backup_region"] = "us-east-1"
    [second] = [need_item(n, p, lambda page: True) for n in s.needs() if n["id"] == "settings:backup_region"]
    assert first["id"] == second["id"] and first["seen"] != second["seen"]
