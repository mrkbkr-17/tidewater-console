"""The console's side of the plug-in contract: what the React console asks, and the calls it makes to plug-ins.

    GET  /v1/console.json                          the console, for installers (contract section 8b)
    GET  /api/v1/plugins                           plug-ins this person sees: tabs, request types; for the
                                                   team also agent rows, Now lines and every registration's state
    GET  /api/v1/plugins/needs                     every plug-in's Needs you items for this person
    POST /api/v1/plugins/<id>/needs/<item>/answer  the person's pick
    GET  /api/v1/plugins/now                       Now lines (team)
    GET  /api/v1/plugins/agents                    agent rows (team)
    GET  /api/v1/plugins/pages?ask=<id>/pages/<key>  several tools' pages in one answer, a line each as it comes
    GET  /api/v1/end-user-services                         what the signed-in person can use in AWS, from each tool that says (off: the team only)
    GET  /api/v1/plugins/<id>/pages/<key>          a page as data (summary, list, detail, form, chat)
    POST /api/v1/plugins/<id>/chat/<tab>           a chat tab's send: the person's message or card answer, signed,
                                                   to the tab's <source>/send (never retried)
    GET  /api/v1/plugins/<id>/forms/<key>          a form as data
    POST /api/v1/plugins/<id>/plan                 the exact changes a request would make
    POST /api/v1/plugins/<id>/apply                after the person's confirm (and the before_apply seam)
    POST /api/v1/plugins/<id>/files/<call>         a files page's buttons: download, upload/start, upload/finish, upload/stop
    PUT  /api/v1/plugins/<id>/files/upload/part    one piece of an upload, passed on as it came and not kept
    POST /api/v1/plugins/<id>/query/check          a query page (query_page.py): what this text costs at most, and whether it may run
    POST /api/v1/plugins/<id>/query/run            start it; GET .../query/runs/<run> its answer, POST .../query/runs/<run>/stop
    GET, POST /api/v1/plugins/s3/aws-sign-in...    the person's own AWS sign-in for that page (files_signin.py)
    GET  /api/v1/plugins/<id>/settings             the tool's settings: its description and values (team)
    GET  /api/v1/plugins/<id>/settings/page        its settings page, where the tool answers that itself (team)
    PUT  /api/v1/plugins/<id>/settings             one section's values, checked, then to the tool's /v1/settings (team)
    GET, POST /api/v1/plugins/<id>/setup/...       its own setup screens: settings as cards, which one to look after (setup_screens.py; team)
    GET, POST, PUT /api/v1/plugins/<id>/manage-many...  managing some or all of what is in AWS already (manage_many.py; team)
    GET  /api/v1/plugins/<id>/slow[/queries[/<one>]]  why it is slow today, and the queries behind it (slow_screen.py)
    GET  /api/v1/plugins/<id>/week[/hours]        the busy and empty hours of a usual week, and hour by hour (week_screen.py)
    GET  /api/v1/plugins/<id>/settings-rows/<part> settings the tool sends as rows, each changed by a plan (team)

Who may see a plug-in: an admin of the console (people.py), and nobody else, whatever the `who` of its tabs says: that is read and
ignored. "Team" above is those admins. The one exception is End user services, for its own addresses (for_files). The plug-in checks
the signed person again on every call.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Callable, Iterator
from urllib.parse import parse_qsl, quote, unquote

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, StreamingResponse
from starlette.concurrency import run_in_threadpool

from . import hooks, setup_screens
from . import settings as tool_settings
from .. import guard, logs, people
from .. import end_user_services as END_USER_SERVICES
from ..end_user_counts import Counts
from ..errors import error
from ..guard import Who
from ..limits import json_object
from ..aws_signin import SignInError
from ..session import AwsIdentity
from ..settings import TEAM_ROLE
from ..tool_steps.ids import plugged
from . import broke, files_signin, list_files, manage_many, month_reports, query_page, slow_screen, step_screen, week_screen
from .tabs_now import TabsNow
from .text import one_line
from .first_answers import FirstAnswers, starting_line
from .menu_places import OPERATE_PLACE
from .client import (AWS_SIGN_IN, AWS_SIGN_IN_HEADER, COSTS, DRAWS_HEADER, FILES_TOOL, MAX_ANSWER, ON_ITS_SIDE, PIECE_SUM_HEADER, REFUSALS, TOO_SLOW, UPLOAD_WAITS, Caller, PluginError,
                     odd_part, page_path)
from .registry import CONTRACT, KEY, MAX_PLUGINS, Plugin, Registry, newer_kind, v1_address

log = logging.getLogger("tidewater_console.plugins")

VERSION = "1.0.0"
TEAM = TEAM_ROLE  # the default; the console passes its own setting (TIDEWATER_CONSOLE_TEAM_ROLE)
MAX_NEEDS = 50
MAX_AT_ONCE = MAX_PLUGINS  # tools one read (Needs you, Now, agents) asks at the same time: all of them
MAX_TOGETHER = 100  # pages one GET /api/v1/plugins/pages takes (the web app asks for 50 at most)
CHAT_MESSAGE_MAX = 8000
CHAT_TEXT_MAX = 300
CHAT_CARD_MAX = 100
# Who the person is in AWS, for End user services only: ("ok" | "no_username" | "owner" | "unknown", what AWS said at sign-in).
AwsWho = Callable[[Request], "tuple[str, AwsIdentity | None]"]
ACCESS_STATES = ("ready", "reading", "needs_permission", "failed")
# One answer for a tool that is gone, still starting, or not for this person: it does not say which.
NOT_PLUGGED_IN = "This tool is not plugged in just now. It may still be starting, or it was removed."


# A tool that is slow, silent, or sends what the console cannot take: what the person
# reads, what they can try, and the technical part for Details. The key is the caller's own reason (plugins/client.py).
LOOK = f"look at the tool under {OPERATE_PLACE}"
FAULT_NEXT = "Try again. If it says the same, the tool has a fault: look for a newer version under Settings > Updates."
UNREAD = "it sent an answer the console cannot read"
NOT_JSON, TOO_BIG, NO_ANSWER = "it did not answer with JSON", "it answered with too much", "it did not answer"
FAULTS: dict[str, tuple[str, str, str | None]] = {
    TOO_SLOW: (TOO_SLOW, f"Try again in a minute. If it stays slow, {LOOK}.", None),
    NO_ANSWER: (NO_ANSWER, f"It may be restarting: try again in a minute. If it stays like this, {LOOK}.", None),
    TOO_BIG: (TOO_BIG, "Trying again may not help: the tool sends too much. Look for a newer version under Settings > Updates.",
              f"The answer was over {MAX_ANSWER // 1_000_000} MB."),
    NOT_JSON: (UNREAD, FAULT_NEXT, "The answer was not valid JSON."),
}
# A tool's own failure (a 5xx, or a code that is no refusal) in answer to a change: it had the change and may have made part of
# it, so the caller's "; try again in a minute" is left off and the person is told to look.
ITS_SIDE = ON_ITS_SIDE.split(";")[0]


def ended(words: str) -> str:
    """The words with a full stop, unless they end a sentence already: another sentence follows."""
    return words if words.endswith((".", "!", "?", "…")) else words + "."


def declined(p: Plugin, doc: Any) -> JSONResponse | None:
    """A tool may say no in a 200 answer ({"status": "refused", "message"}), as it may to a plan or an apply. To a save or an answer
    to a question it is the same refusal as a 4xx, never "Saved." or a green tick."""
    if not isinstance(doc, dict) or doc.get("status") != "refused":
        return None
    said = plain(doc.get("message"))
    return error(422, f"{p.name}: {logs.scrub(said) if said else REFUSALS[403]}")


def task_visible(p: Plugin, task: dict[str, Any], now: frozenset[str] | None = None) -> bool:
    """Whether a task of the search box shows: what it opens (a tab the tool does not show now, or a page under one) takes the task
    with it. now: the tabs the tool shows now (tabs_now.py), None for all."""
    opens = task["opens"]
    if now is None:
        return True
    return opens["tab"] in now if "tab" in opens else "page" not in opens or leads_visible(p, opens["page"], now)


def leads_visible(p: Plugin, page: str, now: frozenset[str] | None = None) -> bool:
    """Whether a page a task or a question leads to shows now; "Why is it slow today?" goes with its Queries tab."""
    if slow_screen.leads(page):
        return slow_screen.shown_to((p.manifest or {}).get("tabs", []), lambda t: now is None or t["key"] in now)
    return page_visible(p, "/".join(_parts(page)[2:]), now)


def _parts(path: str) -> list[str]:
    """The parts of an address a tool gave, as letters: "caf%C3%A9" and "%61dmin" are "café" and "admin", the same
    page to the tool, and what a browser's address reads as once it is here."""
    return [unquote(s) for s in path.split("?", 1)[0].split("/") if s]


def page_visible(p: Plugin, key: str, now: frozenset[str] | None = None) -> bool:
    """A page address the browser asks for, against the tabs the tool shows now (tabs_now.py; None for all): the page of a tab it does
    not show, or any page under it (a row's card), is refused as the menu hides it; the nearest tab decides, so a tab that shows under
    a hidden one stays open. Pages under no tab (agent pages, cards of other addresses) are the tool's to refuse.
    Both sides are compared as letters: a tab whose address has an escape in it ("/v1/pages/caf%C3%A9") matched no address a browser
    asked for, so it was hidden from the menu only."""
    if now is None:
        return True
    want = [s for s in key.split("/") if s]
    best, seen = -1, False
    for t in (p.manifest or {}).get("tabs", []):
        own = _parts(t["source"])[2:]  # after "v1", "pages"
        if not own or want[:len(own)] != own or len(own) < best:
            continue
        if len(own) > best:
            best, seen = len(own), False
        seen = seen or t["key"] in now
    return best < 0 or seen


def build_router(registry: Registry, caller: Caller, who: Who, team_role: str = TEAM, aws_who: AwsWho | None = None,
                 user_self_service_on: Callable[[], bool] | None = None,
                 tool_role: people.ToolRole | None = None,
                 no_key: Callable[[Callable[[str], bool]], str] | None = None,
                 files_in: files_signin.FilesSignIns | None = None,
                 held_as: Callable[[Request], "tuple[bytes, float] | None"] = lambda request: None,
                 lists_again: Callable[[], None] | None = None,
                 own_rows: Callable[[Any], Any] | None = None,
                 counts: Counts | None = None) -> APIRouter:
    """counts: the numbers of End user services (end_user_counts.py); None: nothing is counted (the sample).
    files_in: each person's own AWS sign-in for the Files page; held_as: which console sign-in a request is, and when it ends.
    tool_role: "admin", or "" for somebody who does not reach the tool, asked on every request (people.is_admin).
    no_key: the sentence for Costs' page Not in use on lists that came without the
    console's key (unused.py, words), given which tools this person may open. lists_again: asks for a new round of those lists (unused.py,
    again); None: nobody brings any (the sample)."""
    router = APIRouter()
    files_of = list_files.ListFiles(caller)
    months_of = month_reports.MonthReports(caller, files_of)
    first = FirstAnswers()
    tabs_now = TabsNow(caller)

    def admin(person: dict[str, Any], pid: str) -> bool:
        """Every route to a tool asks this first (plugin_for, or the lists' own look). tests/test_no_role.py walks the router, so a
        new route cannot leave it out."""
        return people.is_admin(person, pid, team_role, tool_role)

    def person_or_401(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.signed_in(request, who)

    def for_files(request: Request, person: dict[str, Any]) -> bool:
        """Whether this is one of the addresses files in End user services need, while it is on, from somebody with no role in the tool.
        They reach it with their own AWS sign-in only (own_only), and only when AWS said who they are: a sign-in is then taken from nobody else."""
        return (user_self_service_on is not None and user_self_service_on() and END_USER_SERVICES.files_address(request.method, request.scope["path"])
                and not admin(person, plugged(registry, FILES_TOOL)))

    def files_tool(pid: str, person: dict[str, Any], request: Request) -> Plugin | JSONResponse:
        """plugin_for, and the S3 tool for files in End user services. That page asks for it as "s3", whichever id it is plugged in under."""
        if pid == FILES_TOOL:
            pid = plugged(registry, pid)
        if not for_files(request, person):
            return plugin_for(pid, person)
        p = registry.get(pid)
        if p is None or not p.usable:
            return error(404, NOT_PLUGGED_IN)
        aws = aws_who(request)[1] if aws_who is not None else None
        if aws is None or not aws.username:
            return error(403, NO_NAME)
        if counts is not None:
            counts.used(str(person["id"]))
        return p

    def count_file(request: Request, person: dict[str, Any], call: str, sent: dict[str, Any], doc: dict[str, Any]) -> None:
        """Counts a download whose link is handed out, and an upload AWS has whole (an empty file is done at its start). Only in End user
        services: an admin's own files, on the S3 pages of the console, are not part of its numbers."""
        if counts is None or not for_files(request, person):
            return
        if call == "download" and doc["status"] == "ready":
            counts.downloaded()
        elif call in ("upload/start", "upload/finish") and doc["status"] == "done":
            counts.uploaded(sent.get("size"))

    def plugin_for(pid: str, person: dict[str, Any]) -> Plugin | JSONResponse:
        p = registry.get(pid)
        if p is None or not p.usable or not admin(person, p.id):
            return error(404, NOT_PLUGGED_IN)
        return p

    def admin_for(pid: str, request: Request) -> tuple[dict[str, Any], Plugin] | JSONResponse:
        """The person who asks and the tool, for an admin of it. A tool this person may not use is answered as one that is not there."""
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        p = plugin_for(pid, person)
        return p if isinstance(p, JSONResponse) else (person, p)

    def open_to(p: Plugin, key: str, person: dict[str, Any]) -> bool:
        """Whether this page of the tool is not under a tab the tool does not show now. Before it is refused for that the tool is asked
        again: its first thing may be a second old."""
        return page_visible(p, key, tabs_now.shown(p, person)) or page_visible(p, key, tabs_now.shown(p, person, fresh=True))

    def ask_tabs(plugins: list[Plugin], person: dict[str, Any]) -> None:
        """Asks these tools at once which tabs they show now, so the loop that follows waits for none of them."""
        each([p for p in plugins if tabs_now.changes(p)], lambda p: tabs_now.shown(p, person))

    def fail(p: Plugin, e: PluginError, sent: str | None = None, ways: bool = False, links: bool = False) -> JSONResponse:
        """ways: the answer to a plan, whose refusal may have buttons. links: the answer to a page, whose refusal (403) may name other pages. sent: for a change, what to do when nobody knows whether the tool made it: it had the change, and then was slow,
        hung up, answered what cannot be read, or failed with an error of its own. "Try again" would be the wrong advice there.
        An empty sent (a settings save) only leaves "try again in a minute" off a failure of the tool's own: the page looks at what is
        saved and says the rest itself."""
        words, next_step, details = (e.plain, None, None) if e.its_side else FAULTS.get(e.plain, (e.plain, None, None))
        if sent is not None and e.its_side:
            words = ITS_SIDE if e.plain == ON_ITS_SIDE else e.plain
            words = f"{ended(words)} {sent}" if sent else words
        elif sent and next_step and not isinstance(e.__cause__, ConnectionRefusedError):  # refused: it never reached the tool
            words, next_step = f"{words}. {sent}", None
        # about: the console's mark on its own failure answer about a tool. A tool that answers 502, 503 or 504 with no words gives
        # Details "HTTP 502", the same as the page writes for an answer of something in front of the console, and the page took the
        # console for away. Only on a failure: a tool's refusal keeps the tool's own code, which nothing takes for away.
        return error(e.status, f"{p.name}: {words}", e.problems, e.details or details, next_step, e.ways if ways else None,
                     e.links if links and e.status == 403 else None, about="tool" if e.status >= 500 else None)

    def each(plugins: list[Plugin], fn: Callable[[Plugin], Any]) -> list[tuple[Plugin, Any, PluginError | None]]:
        def one(p: Plugin) -> tuple[Plugin, Any, PluginError | None]:
            try:
                return p, fn(p), None
            except PluginError as e:
                return p, None, e
            except Exception as e:  # noqa: BLE001
                # The page says "it failed" for this one tool and the others go on; the log says which tool and the
                # kind of failure (never its message: logs.py), so a fault in the console's own reading of an
                # answer does not look like a tool that is down.
                log.error("reading %s failed (%s)", p.id, e.__class__.__name__)
                return p, None, PluginError(502, "it failed")
        if not plugins:
            return []
        # Every tool at once, in a pool of this read's own: in a small shared one slow tools would take several rounds, and
        # Home's three reads (Needs you, Now, agents) would queue behind each other. Each call ends by the caller's own whole-call deadline, so no thread outlives it by much.
        pool = ThreadPoolExecutor(max_workers=min(len(plugins), MAX_AT_ONCE), thread_name_prefix="plugins")
        try:
            return list(pool.map(one, plugins))
        finally:
            pool.shutdown(wait=False)

    @router.get("/v1/console.json")
    def console_json() -> Any:
        """For a tool's installer (console ensure): the contract this console speaks and where to register."""
        folder = registry.folder
        return {"contract": CONTRACT, "version": VERSION, "plugins_dir": str(folder) if folder else None}

    @router.get("/api/v1/plugins")
    def plugins(request: Request) -> Any:
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        out = []
        known = registry.plugins()
        open_now = [p for p in known if p.usable and admin(person, p.id)]
        ask_tabs(open_now, person)
        for p in open_now:
            m = p.manifest or {}
            now = tabs_now.shown(p, person)
            theirs = m.get("tabs", [])
            shown_tabs = [t for t in theirs if now is None or t["key"] in now]
            if theirs and not shown_tabs:   # the tool shows none of its tabs now: no entry that leads nowhere
                continue
            # The search box's tasks: only what opens now. A form whose task is left out is no request type either.
            tasks = [t for t in m.get("tasks", []) if task_visible(p, t, now)]
            closed = {t["opens"]["form"] for t in m.get("tasks", []) if "form" in t["opens"]} - {t["opens"].get("form") for t in tasks}
            item: dict[str, Any] = {
                "id": p.id, "name": p.name, "version": m.get("version"), "answering": p.state == "ok",
                "section": m.get("section") or {"label": p.name},
                "tabs": [{k: t[k] for k in ("key", "label", "kind", "source", "find", "was", "words") if k in t}
                         for t in shown_tabs],
                "request_types": [r for r in m.get("request_types", []) if r["form"] not in closed]}
            if tabs_now.changes(p):   # the keys, old ones too, whose addresses lead to the first tab that shows
                item["away"] = [k for t in theirs if t not in shown_tabs for k in (t["key"], *t.get("was", []))]
            if tasks:
                item["tasks"] = tasks
            # Home's lead names a tab: only when it shows now.
            if m.get("home") and (not m["home"].get("lead") or any(t["key"] == m["home"]["lead"] for t in item["tabs"])):
                item["home"] = m["home"]
            # The names for a page's or question's setup button (docs/tool-steps.md, "A link to a setup step").
            if m.get("setup_steps"):
                item["setup_steps"] = [{"id": s["id"], "title": s["title"]} for s in m["setup_steps"]]
            if m.get("setup_page"):   # turned on from its own page, in seven steps
                item["setup_page"] = True
            if m.get("settings") or m.get("settings_page"):
                item["settings"] = True
            if m.get("settings_page"):
                item["settings_page"] = True
                if not m.get("settings"):   # it describes none, so /settings would answer 404: the search does not ask
                    item["only_own_page"] = True
            item["agents"] = m.get("agents", [])
            item["now_checks"] = m.get("now_checks", [])
            out.append(item)
        # How many registered tools have not answered yet, for everyone: a page that is not here may be one of theirs.
        # Which ones is the team's to see (their roles are in the manifest nobody has read yet).
        doc: dict[str, Any] = {"plugins": out, "waiting": sum(p.waiting for p in known)}
        if team_role in person["roles"]:
            doc["registered"] = [p.summary() for p in known]
            doc["folder"] = str(registry.folder) if registry.folder else None
            if registry.problem:
                doc["folder_problem"] = registry.problem
        return doc

    unread: set[tuple[str, str]] = set()  # the tool and the kind of each item said in the log: once until the console restarts

    def say_unread(p: Plugin, i: Any) -> None:
        """An item the console cannot read is left out, but not without a word: the tool and the item's kind, nothing of its text."""
        kind = i.get("kind") if isinstance(i, dict) else None
        at = (p.id, kind if isinstance(kind, str) and KEY.fullmatch(kind) else "not known")
        if at not in unread and len(unread) < UNREAD_MAX:
            unread.add(at)
            log.warning("an item of %s under Needs you cannot be read and is left out (kind: %s)", *at)

    def may_open(p: Plugin, person: dict[str, Any]) -> Callable[[str], bool]:
        now = tabs_now.shown(p, person)
        return lambda page: leads_visible(p, page, now)

    @router.get("/api/v1/plugins/needs")
    def needs(request: Request) -> Any:
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        shown = [p for p in registry.plugins() if p.usable and admin(person, p.id)]
        ask_tabs(shown, person)
        items: list[dict[str, Any]] = []
        quiet: list[str] = []
        starting: list[str] = []
        for p, doc, err in each(shown, lambda p: first.ask(p, "needs", lambda: caller.call(
                p.registration, "GET", "/v1/needs", person, query={"user": str(person["id"])}))):
            if first.starting(p, "needs", err):
                starting.append(p.name)
                continue
            if err is not None or not isinstance(doc, dict) or not isinstance(doc.get("items"), list):
                quiet.append(p.name)
                continue
            ids: set[str] = set()
            for i in doc["items"][:MAX_NEEDS]:
                item = need_item(i, p, may_open(p, person))
                if item is None:
                    say_unread(p, i)
                elif item["id"] not in ids:  # an id twice: the first one only
                    ids.add(item["id"])
                    items.append(item)
        return {"items": items, "total": len(items), "not_answering": quiet, **({"starting": starting} if starting else {})}

    @router.post("/api/v1/plugins/{pid}/needs/{item}/answer")
    async def answer(pid: str, item: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(answer_now, pid, item, request, body)

    def answer_now(pid: str, item: str, request: Request, body: dict[str, Any] | JSONResponse) -> Any:
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if isinstance(body, JSONResponse):
            return body
        if not item.strip() or len(item) > NEED_ID_MAX or odd_part(item):
            return error(410, f"{p.name}: {NOT_OPEN}")
        picked = {k: body[k] for k in ("choice", "own_words", "snooze_until") if k in body}
        if len(picked) != 1:
            return error(422, "Pick one choice, write your own words, or snooze it.")
        picked, problem = answer_sent(picked)
        if problem:
            return error(422, problem[1], {problem[0]: problem[1]})
        if isinstance(body.get("seen"), str) and body["seen"]:
            changed = need_moved(p, person, item, body["seen"])
            if changed is not None:
                return changed
        try:
            doc = caller.call(p.registration, "POST", f"/v1/needs/{quote(item, safe='')}/answer", person, picked)
        except PluginError as e:
            if e.status in (404, 410):
                # The item is gone: answered already (here, elsewhere, by someone else) or expired. Its own words if
                # it gave any, else this; never "no such page".
                words = e.plain if e.details is None else NOT_OPEN
                return error(410, f"{p.name}: {words}", e.problems, e.details)
            return fail(p, e, "It may have your answer: look again before you answer again.")
        return declined(p, doc) or answer_back(p, doc)

    def need_moved(p: Plugin, person: dict[str, Any], item: str, seen: str) -> JSONResponse | None:
        """A question that kept its id but now asks something else: the
        feed gave the browser a mark of the question as it was drawn (`seen`), and the browser sends it back with the
        answer. The tool's questions are read again just before the answer goes on; when the question's mark is no
        longer that one, nothing is sent and the person is asked to read it again. The tool never sees the mark."""
        try:
            doc = caller.call(p.registration, "GET", "/v1/needs", person, query={"user": str(person["id"])})
        except PluginError as e:
            return fail(p, e)  # the answer was not sent, so "try again" is right
        if not isinstance(doc, dict) or not isinstance(doc.get("items"), list):
            return error(502, f"{p.name} sent questions the console cannot read, so your answer was not sent.")
        for i in doc["items"][:MAX_NEEDS]:
            now = need_item(i, p, may_open(p, person))
            if now is not None and now["id"] == item:  # an id twice: the first one only, as in the feed
                if now["seen"] == seen:
                    return None
                return error(409, f"{p.name}: {MOVED}")
        return error(410, f"{p.name}: {NOT_OPEN}")

    def end_user_services(request: Request) -> Any:
        """The person's own access (contract section 5, "End user services"). Who they are comes from their sign-in alone: nothing in
        the request is read but its cookie, and whether Refresh was pressed (again=1, a yes or no). Switched off (end_user_services.py), it is for the team only. Who is not on the team is told no
        tool's name, only that one did not answer."""
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        team = team_role in person["roles"]
        def on() -> bool:
            return user_self_service_on is not None and user_self_service_on()

        def off() -> bool:
            return not team and not on()

        if off():
            return error(403, END_USER_SERVICES_OFF)
        state, aws = aws_who(request) if aws_who is not None else ("unknown", None)
        again = request.query_params.get("again") == "1"
        shown = [p for p in registry.plugins() if p.usable and (p.manifest or {}).get("user_self_service")]
        tools, silent = [], []
        if aws is not None and (aws.username or aws.groups):
            switched_on = on()
            for p, doc, err in each(shown, lambda p: caller.end_user_services(p.registration, person, aws, again, switched_on)):
                if err is None and access_readable(doc):
                    doc = own_rows(doc) if own_rows is not None else doc  # the kinds an admin switched off are never sent (own_page.Shown)
                    if doc is None:
                        continue
                    tools.append({"id": p.id, "name": p.name, "answer": doc} if team else {"answer": doc})
                else:
                    silent.append({"id": p.id, "name": p.name, "message": failed_line(p, err)} if team else {})
            # Turned off, or the sign-in ended, while the tools were answering: the list is not sent.
            person = person_or_401(request)
            if isinstance(person, JSONResponse):
                return person
            if off():
                return error(403, END_USER_SERVICES_OFF)
        if counts is not None and aws is not None and on():
            counts.used(str(person["id"]))
        who_is = {"state": state, "username": (aws.username or None) if aws else None}
        if aws is not None and not aws.groups and not aws.groups_complete:
            who_is["no_groups"] = True  # else the page says that AWS could not be read, which is not why
        return {"person": who_is, "tools": tools, "not_answering": silent}

    if user_self_service_on is not None:  # None: this console doesn't have End user services
        router.get("/api/v1/end-user-services")(end_user_services)

    @router.get("/api/v1/plugins/now")
    def now(request: Request) -> Any:
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        shown = [p for p in registry.plugins() if p.usable and (p.manifest or {}).get("now_checks")
                 and admin(person, p.id)]
        lines = []
        for p, doc, err in each(shown, lambda p: first.ask(p, "status", lambda: caller.call(p.registration, "GET", "/v1/status", person))):
            label = p.manifest["now_checks"][0]["label"]
            if first.starting(p, "status", err):
                lines.append({"plugin": p.id, "label": label, "tone": "idle", "line": starting_line(p), "numbers": []})
                continue
            if err is not None or not isinstance(doc, dict):
                lines.append({"plugin": p.id, "label": label, "tone": "broken",
                              "line": failed_line(p, err), "numbers": []})
                continue
            tone = doc.get("tone") if doc.get("tone") in TONES else "attention"
            numbers = [{"label": n["label"].strip()[:LINE_MAX], "value": n["value"]}
                       for n in (doc.get("numbers") if isinstance(doc.get("numbers"), list) else [])
                       if isinstance(n, dict) and plain(n.get("label")) and shown_value(n.get("value"))][:4]
            # Neither a line nor a number: say so, never a blank.
            words = plain(doc.get("line")) or ("" if numbers else f"{p.name} sent no Now line.")
            # Grey because its own setup step is still to do: Home and Now then say "Not set up", not "Idle".
            unset = own_step(p, doc.get("setup_step")) if tone == "idle" else None
            lines.append({"plugin": p.id, "label": label, "tone": tone, "line": words, "numbers": numbers,
                          **({"setup_step": unset} if unset else {})})
        return {"lines": lines}

    @router.get("/api/v1/plugins/agents")
    def agents(request: Request) -> Any:
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        shown = [p for p in registry.plugins() if p.usable and (p.manifest or {}).get("agents")
                 and admin(person, p.id)]
        rows = []
        # A tool that waits for its own setup step: its agents are not set up either, whatever tone it sent for them.
        may_wait = [p for p in shown if (p.manifest or {}).get("setup_steps")]
        unset = {p.id: (step, plain(doc.get("line")) or "")
                 for p, doc, err in each(may_wait, lambda p: caller.call(p.registration, "GET", "/v1/status", person))
                 if err is None and isinstance(doc, dict) and doc.get("tone") == "idle"
                 and (step := own_step(p, doc.get("setup_step")))}
        for p, doc, err in each(shown, lambda p: first.ask(p, "agents", lambda: caller.call(p.registration, "GET", "/v1/agents", person))):
            slow_start = first.starting(p, "agents", err)
            listed = {a["key"]: a for a in p.manifest["agents"]}
            readable = err is None and isinstance(doc, dict) and isinstance(doc.get("agents"), list)
            # A key that is not text (a list, an object) cannot be looked up: it stopped the rows of every tool.
            got = {a["key"]: a for a in doc["agents"] if isinstance(a, dict) and isinstance(a.get("key"), str)} \
                if readable else {}
            first_tab = next(iter(p.manifest.get("tabs", [])), None)
            for key, own in listed.items():
                a, label = got.get(key), own["label"]
                extra = {k: own[k] for k in ("page", "tabs") if k in own}
                if a is None:
                    # Not in a readable answer: not reported; no readable answer at all: why, naming the tool.
                    rows.append({"plugin": p.id, "key": key, "label": label, "tone": "idle" if slow_start else "broken",
                                 "line": "Not reported." if readable else starting_line(p) if slow_start else failed_line(p, err),
                                 "tab": first_tab["key"] if first_tab else None, **extra})
                    continue
                if p.id in unset:
                    step, said = unset[p.id]
                    rows.append({"plugin": p.id, "key": key, "label": label, "tone": "idle", "setup_step": step,
                                 "line": said if said.lower().startswith("not set up") else f"Not set up. {said}".strip(),
                                 "last_run": None, "next_run": None, "count": None,
                                 "tab": first_tab["key"] if first_tab else None, **extra})
                    continue
                rows.append({"plugin": p.id, "key": key, "label": label,
                             "tone": a.get("tone") if a.get("tone") in TONES else "attention",
                             "line": plain(a.get("line")), "last_run": stamp(a.get("last_run")),
                             "next_run": stamp(a.get("next_run")),
                             "count": a.get("count") if shown_value(a.get("count")) else None,
                             "tab": first_tab["key"] if first_tab else None, **extra})
        return {"rows": rows}

    @router.get("/api/v1/plugins/pages")
    def pages(request: Request) -> Any:
        """Several tools' pages at once: each `ask` is what follows
        /api/v1/plugins/ in a page's own address. A line of JSON per page, {n: which ask, status, body}, sent as soon as
        its tool answers: the browser's six requests at a time are not held by six slow tools. A page that could not be
        worked out at all gets no line; the web app then asks for it alone."""
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        asked = request.query_params.getlist("ask")
        if not 0 < len(asked) <= MAX_TOGETHER:
            return error(422, f"Ask for 1 to {MAX_TOGETHER} pages at once.")

        mine = held_as(request)

        def one(ask: str) -> tuple[int, Any]:
            path, _, query = ask.partition("?")
            pid, _, key = path.partition("/pages/")
            got = page_now(unquote(pid), unquote(key), dict(parse_qsl(query, keep_blank_values=True)), person, mine)
            return (got.status_code, json.loads(got.body)) if isinstance(got, JSONResponse) else (200, got)

        def lines() -> Iterator[bytes]:
            pool = ThreadPoolExecutor(max_workers=len(asked), thread_name_prefix="plugin-pages")
            try:
                calls = {pool.submit(one, ask): n for n, ask in enumerate(asked)}
                for call in as_completed(calls):
                    failed = call.exception()
                    if failed is None:
                        status, body = call.result()
                        yield json.dumps({"n": calls[call], "status": status, "body": body}, separators=(",", ":")).encode() + b"\n"
                    else:
                        # No line for this page: the browser asks for what did not come on its own (web/src/lib/
                        # together.ts) and gets that request's own answer. The log says it here too:
                        # one line, the kind of failure, never the address asked.
                        log.error("a page read together failed (%s)", failed.__class__.__name__)
            finally:
                pool.shutdown(wait=False, cancel_futures=True)

        # X-Accel-Buffering: a proxy in front (nginx) passes each line on at once.
        return StreamingResponse(lines(), media_type="application/x-ndjson",
                                 headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})

    def off_marks(p: Plugin, person: dict[str, Any]) -> dict[str, bool]:
        """The console's own marks on every page of a tool that is off, from its status: it waits for its own setup step (grey, and
        naming the step), or it is off for now (grey, and saying so). A tool sends a page's `setup_step` only to people who can use
        it, if at all; its status says it for everyone. Asked only of a tool that has a setup; no answer within 2 seconds is no."""
        if not ((p.manifest or {}).get("setup_steps") or (p.manifest or {}).get("setup_page")):
            return {}
        try:
            doc = caller.call(p.registration, "GET", "/v1/status", person, timeout=STATUS_WAIT)
        except PluginError:
            return {}
        if not isinstance(doc, dict) or doc.get("tone") != "idle":
            return {}
        if own_step(p, doc.get("setup_step")) is not None:
            return {NOT_ON: True}
        return {FOR_NOW: True} if doc.get(FOR_NOW) is True else {}

    @router.get("/api/v1/plugins/{pid}/pages/{key:path}")
    def page(pid: str, key: str, request: Request) -> Any:
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        if for_files(request, person):
            p = files_tool(pid, person, request)
            return p if isinstance(p, JSONResponse) else page_now(pid, key, dict(request.query_params), person, held_as(request), p, aws_who(request)[1] if aws_who else None)
        if pid == FILES_TOOL and files_signin.files_page(key):
            pid = plugged(registry, pid)
        return page_now(pid, key, dict(request.query_params), person, held_as(request))

    def page_now(pid: str, key: str, query: dict[str, str], person: dict[str, Any], mine: tuple[bytes, float] | None = None,
                 own: Plugin | None = None, own_aws: AwsIdentity | None = None) -> Any:
        """own: the S3 tool, for a files page in End user services of somebody with no role (files_tool said yes), and who they are in AWS."""
        p = own or plugin_for(pid, person)
        if isinstance(p, JSONResponse):
            return p
        if own is None and not open_to(p, key, person):
            return error(404, "No such page.")
        def ask(headers: dict[str, str] | None) -> Any:
            got = caller.call(p.registration, "GET", page_path(key), person, query=query or None,
                              timeout=work_timeout(), headers=headers, end_user=own_aws)
            if own is not None:
                own_only(got, headers)
            if isinstance(got, dict) and isinstance(got.get("sign_in"), dict):  # the console's own marks, never a tool's to send
                got["sign_in"] = {k: v for k, v in got["sign_in"].items() if k not in files_signin.MARKS}
            return got
        try:
            if files_in is not None and mine is not None and files_in.offered(p) and files_signin.files_page(key):
                doc = with_sign_in(p, mine[0], ask)
            elif files_in is not None and files_in.for_tool(p) and files_signin.files_page(key):
                doc = ask(DRAWS)
                if needs_aws_sign_in(doc):  # nobody has said where the team signs in to AWS: the page says who can
                    doc["sign_in"] = {**doc["sign_in"], "no_address": True}
            else:
                doc = ask(DRAWS)
                if needs_aws_sign_in(doc):
                    # No AWS sign-in address is known here (or it is not the S3 tool), so the page's buttons could do nothing:
                    # the tool is asked for the page it sends a console without them (the commands to copy).
                    doc = ask(None)
        except PluginError as e:
            # A tab the tool refuses because it is off leads to the way back, as its other tabs do; the page names it.
            marks = off_marks(p, person) if e.status == 409 and own is None else {}
            return {"kind": "summary", "title": "", **marks} if marks else fail(p, e, links=True)
        if page_readable(doc) and own is not None:
            return own_steps_only(p, doc)
        if page_readable(doc):
            tabs_now.learn(p, doc)
            doc = own_steps_only(p, doc)
            for mark in (NOT_ON, FOR_NOW):  # the console's own marks, never a page's to send
                doc.pop(mark, None)
            if p.id == COSTS:
                doc.pop(NO_KEY, None)
                if key == "idle" and no_key is not None and (words := no_key(lambda pid: not isinstance(plugin_for(pid, person), JSONResponse))):
                    doc[NO_KEY] = words
            return {**months_of.mark(p, key, person, files_of.mark(p, key, person, doc)), **off_marks(p, person)}
        if isinstance(doc, dict) and newer_kind(doc.get("kind"), PAGE_KINDS):
            # 501, not 502: nothing broke; the page is of a kind only a newer console draws.
            return error(501, f"{p.name} sent a kind of page this console does not know. {UPDATE_MAY_HELP}")
        return error(502, f"{p.name} sent a page the console cannot read.", next_step=FAULT_NEXT)

    @router.get("/api/v1/plugins/{pid}/list-file/{key:path}")
    def list_file(pid: str, key: str, request: Request) -> Any:
        """One part of a list as a CSV file (contract section 4, "A list as a file"). The web app puts the parts together."""
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if not open_to(p, key, person):
            return error(404, "No such page.")
        try:
            # A filter can be there more than once. A part may read the cloud again, so it gets the time of a file.
            doc = caller.call(p.registration, "GET", page_path(key), person, query=request.query_params.multi_items() or None,
                              timeout=max(work_timeout(), files_timeout()))
        except PluginError as e:
            return fail(p, e)
        made = list_files.part(doc)
        return made if made is not None else error(502, f"{p.name} sent a file the console cannot read.", next_step=FAULT_NEXT)

    @router.get("/api/v1/plugins/{pid}/broke")
    def broke_week(pid: str, request: Request) -> Any:
        """What broke in this tool in 7 days, for the Weekly summary. 404: the tool does not send it."""
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if not open_to(p, broke.PAGE, person):
            return error(404, "No such page.")
        try:
            made = broke.week(caller.call(p.registration, "GET", page_path(broke.PAGE), person, timeout=work_timeout()))
        except PluginError as e:
            return fail(p, e)
        return made if made is not None else error(502, f"{p.name} sent an answer the console cannot read.", next_step=FAULT_NEXT)

    def month_of(pid: str, key: str, request: Request, make: Callable[[Plugin, str, str | None, dict[str, Any], float], Any]) -> Any:
        """What a month report's two addresses share: who may see the page it stands on, the month asked for, and what a tool's odd answer says."""
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        key, month = key.strip("/"), request.query_params.get("month")
        if not open_to(p, key, person):
            return error(404, "No such page.")
        if month is not None and not month_reports.MONTH.fullmatch(month):
            return error(422, "Ask for a month like 2026-11.")
        try:
            made = make(p, key, month, person, max(work_timeout(), files_timeout()))
        except PluginError as e:
            return fail(p, e)
        return made if made is not None else error(502, f"{p.name} sent a month the console cannot read.", next_step=FAULT_NEXT)

    @router.get("/api/v1/plugins/{pid}/month-report/{key:path}")
    def month_report(pid: str, key: str, request: Request) -> Any:
        """One month in one report (contract section 4, "A month report"); key: the page it stands on, or the address that page names."""
        return month_of(pid, key, request, lambda p, k, month, person, wait: months_of.read(p, k, month, person, wait))

    @router.get("/api/v1/plugins/{pid}/month-file/{key:path}")
    def month_file(pid: str, key: str, request: Request) -> Any:
        """The same as a CSV file, a part at a time."""
        after = request.query_params.get("after")
        return month_of(pid, key, request, lambda p, k, month, person, wait: months_of.file(p, k, month or month_reports.before(month_reports.this_month()), after, person, wait))

    def with_sign_in(p: Plugin, key: bytes, ask: Callable[[dict[str, str]], Any]) -> Any:
        """A bucket's files page on the person's own AWS sign-in. When it is missing, has ended or is refused, the page that asks
        for it, with why under sign_in.problem."""
        assert files_in is not None
        sent = files_in.header_for(key, p)
        problem = ""
        try:
            doc = ask({**DRAWS, **files_signin.header(sent)})
            if not needs_aws_sign_in(doc):
                if sent and isinstance(doc, dict) and isinstance(doc.get("sign_in"), dict):
                    doc["sign_in"] = {**doc["sign_in"], **files_in.in_use(key)}
                return doc
        except PluginError as e:
            if not sent or e.status != 403:
                raise
            if e.reason != AWS_SIGN_IN:
                problem = e.plain  # this sign-in may not look here; it stays, for the buckets where it may
            doc = ask(DRAWS)
            if not needs_aws_sign_in(doc):
                return doc
        if sent and not problem:
            files_in.ended(key, sent)
            again = ask(DRAWS)  # the page as for somebody who has not signed in: its line then says whose access is used
            doc = again if needs_aws_sign_in(again) else doc
        now = files_in.look(key)
        problem = problem or (now.get("message", "") if now["state"] in ("ended", "refused") else "")
        if problem:
            doc["sign_in"] = {**doc["sign_in"], "problem": logs.scrub(problem)}
        return doc

    def sign_in_for(pid: str, request: Request) -> tuple[Plugin, bytes, float, str] | JSONResponse:
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        p = files_tool(pid, person, request)
        if isinstance(p, JSONResponse):
            return p
        mine = held_as(request)
        if files_in is None or mine is None or not files_in.offered(p):
            return error(404, "Signing in to AWS for files is not set up on this console.")
        return p, *mine, str(person["id"])

    def sign_in_call(pid: str, request: Request, call: Callable[[Plugin, bytes, float, str], dict[str, Any]], body: Any = None) -> Any:
        """body: what the browser sent, or its refusal, which only somebody who may ask is told: who is asking comes first."""
        found = sign_in_for(pid, request)
        if isinstance(found, JSONResponse):
            return found
        if isinstance(body, JSONResponse):
            return body
        try:
            return JSONResponse(call(*found), headers={"Cache-Control": "no-store"})
        except SignInError as e:
            return error(409, files_signin.said(e))

    @router.get("/api/v1/plugins/{pid}/aws-sign-in")
    def files_sign_in(pid: str, request: Request) -> Any:
        return sign_in_call(pid, request, lambda p, key, until, person: files_in.look(key, person, p))  # type: ignore[union-attr]

    @router.post("/api/v1/plugins/{pid}/aws-sign-in")
    async def files_sign_in_start(pid: str, request: Request) -> Any:
        body = await json_object(request)

        def start(p: Plugin, key: bytes, until: float, person: str) -> dict[str, Any]:
            aws = aws_who(request)[1] if aws_who is not None else None
            return files_in.start(key, until, p, aws.username if aws is not None else "", person,  # type: ignore[union-attr]
                                  change=body.get("change") is True, another=body.get("another") is True)
        return await run_in_threadpool(sign_in_call, pid, request, start, body)

    @router.post("/api/v1/plugins/{pid}/aws-sign-in/role")
    async def files_sign_in_role(pid: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(sign_in_call, pid, request,
                                       lambda p, key, until, person: files_in.pick(  # type: ignore[union-attr]
                                           key, body.get("role"), body["keep"] if isinstance(body.get("keep"), bool) else None), body)

    @router.post("/api/v1/plugins/{pid}/aws-sign-in/keep")
    def files_sign_in_keep(pid: str, request: Request) -> Any:
        return sign_in_call(pid, request, lambda p, key, until, person: files_in.keep(key))  # type: ignore[union-attr]

    @router.post("/api/v1/plugins/{pid}/aws-sign-in/end")
    def files_sign_in_end(pid: str, request: Request) -> Any:
        def out(p: Plugin, key: bytes, until: float, person: str) -> dict[str, Any]:
            files_in.end(key)  # type: ignore[union-attr]
            return {"state": "out"}
        return sign_in_call(pid, request, out)

    def files_fail(p: Plugin, e: PluginError, sent: str | None = None) -> JSONResponse:
        """fail, saying in `why` when the AWS sign-in is over (the page then keeps the upload until there is a new one) or an upload cannot carry on now."""
        said = fail(p, e, sent)
        return said if e.reason not in (AWS_SIGN_IN, *UPLOAD_WAITS) else JSONResponse({**json.loads(bytes(said.body)), "why": e.reason}, status_code=said.status_code)

    def files_ask(p: Plugin, request: Request, method: str, path: str, person: dict[str, Any], body: Any,
                  query: dict[str, str] | None = None, headers: dict[str, str] | None = None) -> Any:
        """One of the five files calls, with the person's own AWS sign-in when there is one."""
        mine = held_as(request) if files_in is not None else None
        sent = files_in.header_for(mine[0], p) if files_in is not None and mine is not None else ""
        own = for_files(request, person)
        if own and not sent:
            raise PluginError(403, SIGN_IN_FIRST, reason=AWS_SIGN_IN)
        try:
            return caller.call(p.registration, method, path, person, body, query=query, timeout=files_timeout(),
                               headers={**(headers or {}), **files_signin.header(sent)} or None, end_user=aws_who(request)[1] if own and aws_who else None)
        except PluginError as e:
            if e.reason == AWS_SIGN_IN and files_in is not None and mine is not None:
                files_in.ended(mine[0], sent)
            raise

    @router.get("/api/v1/plugins/{pid}/forms/{key}")
    def form(pid: str, key: str, request: Request) -> Any:
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if not KEY.fullmatch(key):
            return error(404, "No such form.")
        try:
            doc = caller.call(p.registration, "GET", f"/v1/forms/{key}", person, query=dict(request.query_params) or None,
                              timeout=work_timeout())
        except PluginError as e:
            return fail(p, e)
        return doc if form_readable(doc) else error(502, f"{p.name} sent a form the console cannot read.", next_step=FAULT_NEXT)

    @router.post("/api/v1/plugins/{pid}/lists/again")
    def ask_lists_again(pid: str, request: Request) -> Any:
        """"Try again" beside a tool's old list in Costs' Savings: the console asks the tools once more, in the background. Nothing of a list is answered."""
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if p.id != COSTS:
            return error(404, "This tool shows no lists from other tools.")
        if lists_again is None:
            return error(409, "The lists here are made up, so there is nothing to ask again.")
        lists_again()
        return {"status": "asked"}

    @router.post("/api/v1/plugins/{pid}/plan")
    async def plan(pid: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(plan_now, pid, request, body)

    def plan_now(pid: str, request: Request, body: dict[str, Any] | JSONResponse) -> Any:
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if isinstance(body, JSONResponse):
            return body
        try:
            doc = caller.call(p.registration, "POST", "/v1/plan", person, body, timeout=work_timeout())
        except PluginError as e:
            return fail(p, e, ways=True)
        return doc if plan_readable(doc) else error(502, f"{p.name} sent a plan the console cannot read; nothing was changed.")

    @router.post("/api/v1/plugins/{pid}/apply")
    async def apply(pid: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(apply_now, pid, request, body)

    def apply_now(pid: str, request: Request, body: dict[str, Any] | JSONResponse) -> Any:
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if isinstance(body, JSONResponse):
            return body
        if not isinstance(body.get("plan"), dict):
            return error(422, "Send the plan exactly as it was shown.", {"plan": "missing"})
        sent = {"plan": body["plan"], **({"confirm": body["confirm"]} if isinstance(body.get("confirm"), str) else {})}
        waits = hooks.before_apply(p.id, sent, person if tool_role is None else
                                   {"id": person["id"], "name": person["name"], "roles": [tool_role(person, p.id)]})
        if waits is not None:
            return waits
        try:
            doc = caller.call(p.registration, "POST", "/v1/apply", person, sent, timeout=work_timeout())
        except PluginError as e:
            return fail(p, e, "The change may still go through: look again before you redo it.")
        if not isinstance(doc, dict) or not isinstance(doc.get("status"), str) or not doc["status"].strip():
            return error(502, f"{p.name} sent an answer the console cannot read; open its page to see what changed.")
        return doc

    @router.post("/api/v1/plugins/{pid}/chat/{tab}")
    async def chat_send(pid: str, tab: str, request: Request) -> Any:
        """A chat tab's send (contract section 4, "Chat"): the person's own message, or their answer to one card.

        Only to the address the tab names (its source + "/send"), signed for this person, with a longer wait than
        other calls (a reply may take a minute) and never retried: a send can change things in the tool. The tool
        keeps its own Yes steps (a proposal card) for anything bigger; plan and apply are not involved.
        Run in a worker thread, like every route that calls a tool, so a slow reply never holds up the console.
        """
        body = await json_object(request)
        return await run_in_threadpool(chat_now, pid, tab, request, body)

    def chat_now(pid: str, tab: str, request: Request, body: dict[str, Any] | JSONResponse) -> Any:
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        t = next((t for t in (p.manifest or {}).get("tabs", []) if t["key"] == tab and t["kind"] == "chat"), None)
        if t is None:
            return error(404, "No such chat.")
        if isinstance(body, JSONResponse):
            return body
        sent = chat_body(body)
        if isinstance(sent, JSONResponse):
            return sent
        try:
            doc = caller.call(p.registration, "POST", send_address(t["source"]), person, sent, timeout=chat_timeout())
        except PluginError as e:
            return fail(p, e, "It may have your message: look at the chat before you send again.")
        if not isinstance(doc, dict):
            # Nothing, a list, a word or a number: it may have taken the message, so the person looks before sending
            # again (a send is never retried); the reply itself never reaches the browser.
            return error(502, f"{p.name} sent a reply the console cannot read; look at the chat before you send again.")
        return doc

    def query_for(pid: str, request: Request, run: str | None = None) -> tuple[dict[str, Any], Plugin] | JSONResponse:
        """The person and the tool, for whoever may see a query tab of it (contract section 4, "Query"). The tool still decides who may run one."""
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if not any(t["kind"] == "query" and open_to(p, "/".join(_parts(t["source"])[2:]), person) for t in (p.manifest or {}).get("tabs", [])) \
                or (run is not None and not query_page.RUN_ID.fullmatch(run)):
            return error(404, "No such page.")
        return person, p

    @router.post("/api/v1/plugins/{pid}/query/{call}")
    async def query_send(pid: str, call: str, request: Request) -> Any:
        """What a query costs at most (check), and starting it (run). The text comes in the body and is not kept or logged."""
        body = await json_object(request)
        return await run_in_threadpool(query_now, pid, call, request, body)

    def query_now(pid: str, call: str, request: Request, body: dict[str, Any] | JSONResponse) -> Any:
        found = query_for(pid, request)
        if isinstance(found, JSONResponse):
            return found
        person, p = found
        if call not in ("check", "run"):
            return error(404, "No such page.")
        if isinstance(body, JSONResponse):
            return body
        sent = query_page.sent(call, body)
        if isinstance(sent, str):
            return error(422, sent)
        try:
            doc = caller.call(p.registration, "POST", f"/v1/query/{call}", person, sent, timeout=work_timeout())
        except PluginError as e:
            return fail(p, e, query_page.MAYBE_RAN if call == "run" else None)
        if call == "run":
            made = query_page.started(doc)
            return made or error(502, f"{p.name} sent an answer the console cannot read. {query_page.MAYBE_RAN}")
        return doc if query_page.checked(doc) else error(502, f"{p.name} sent an answer the console cannot read.", next_step=FAULT_NEXT)

    @router.get("/api/v1/plugins/{pid}/query/runs/{run}")
    def query_run(pid: str, run: str, request: Request) -> Any:
        """One run: whether it still runs, or one page of its answer."""
        found = query_for(pid, request, run)
        if isinstance(found, JSONResponse):
            return found
        page = request.query_params.get("page")
        if page is not None and not query_page.PAGE_NO.fullmatch(page):
            return error(422, "That is no page of the answer.")
        return query_ran(found, "GET", f"/v1/query/runs/{run}", {"page": page} if page else None)

    @router.post("/api/v1/plugins/{pid}/query/runs/{run}/stop")
    def query_stop(pid: str, run: str, request: Request) -> Any:
        found = query_for(pid, request, run)
        return found if isinstance(found, JSONResponse) else query_ran(found, "POST", f"/v1/query/runs/{run}/stop")

    def query_ran(found: tuple[dict[str, Any], Plugin], method: str, path: str, query: dict[str, str] | None = None) -> Any:
        person, p = found
        stop = query_page.MAYBE_STOPPED if method == "POST" else None
        try:
            doc = caller.call(p.registration, method, path, person, {} if stop else None, query=query, timeout=work_timeout())
        except PluginError as e:
            return fail(p, e, stop)
        return doc if query_page.ran(doc) else error(502, f"{p.name} sent an answer the console cannot read.", next_step=FAULT_NEXT)

    @router.post("/api/v1/plugins/{pid}/files/{call:path}")
    async def files_call(pid: str, call: str, request: Request) -> Any:
        """A files page's buttons (contract section 4, "Files"): only these four calls, never retried."""
        body = await json_object(request)
        return await run_in_threadpool(files_now, pid, call, request, body)

    def files_now(pid: str, call: str, request: Request, body: dict[str, Any] | JSONResponse) -> Any:
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        p = files_tool(pid, person, request)
        if isinstance(p, JSONResponse):
            return p
        if call not in FILE_CALLS:
            return error(404, "No such page.")
        if isinstance(body, JSONResponse):
            return body
        try:
            doc = files_ask(p, request, "POST", f"/v1/files/{call}", person, body)
        except PluginError as e:
            return files_fail(p, e, FILE_CALLS[call])
        if not file_answer(doc):
            return error(502, f"{p.name} sent an answer the console cannot read. Look at the list of files before you try again.")
        count_file(request, person, call, body, doc)
        return doc

    @router.put("/api/v1/plugins/{pid}/files/upload/part")
    async def files_piece(pid: str, request: Request) -> Any:
        """The bytes of one piece (at most limits.MAX_PIECE, held to it before this route), handed to the tool as they came:
        never read, written down or logged here."""
        return await run_in_threadpool(piece_now, pid, request, await request.body())

    def piece_now(pid: str, request: Request, piece: bytes) -> Any:
        person = person_or_401(request)
        if isinstance(person, JSONResponse):
            return person
        p = files_tool(pid, person, request)
        if isinstance(p, JSONResponse):
            return p
        if not piece:
            return error(422, "This piece of the file is empty.")
        given = request.headers.get(PIECE_SUM_HEADER)
        if given is not None and not PIECE_SUM.fullmatch(given):
            return error(422, "The checksum of this piece cannot be read.")
        query = {k: request.query_params[k] for k in ("bucket", "key", "region", "upload", "part") if k in request.query_params}
        try:
            doc = files_ask(p, request, "PUT", "/v1/files/upload/part", person, piece, query,
                            {PIECE_SUM_HEADER: given} if given else None)
        except PluginError as e:
            return files_fail(p, e)  # the same piece sent again takes the place of the first, so "try again" is right
        return doc if file_answer(doc) else error(502, f"{p.name} sent an answer the console cannot read.")

    def settings_for(pid: str, request: Request, described: bool = True) -> tuple[dict[str, Any], Plugin] | JSONResponse:
        """described: only a tool whose manifest describes its settings has them; a part it answers itself needs no description."""
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if described and not (p.manifest or {}).get("settings"):
            return error(404, f"{p.name} has no settings.")
        return person, p

    @router.get("/api/v1/plugins/{pid}/settings-page")
    def settings_page(pid: str, request: Request) -> Any:
        """The settings page a tool sends as data (contract section 5, "A settings page the tool sends"). A tool without one: 404."""
        got = settings_for(pid, request, described=False)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        query = {k: v for k, v in request.query_params.items() if k in SETTINGS_PAGE_ASKS}
        try:
            doc = caller.call(p.registration, "GET", "/v1/settings/page", person, query=query or None, timeout=work_timeout())
        except PluginError as e:
            return error(404, f"{p.name} has no settings.") if e.status == 404 else fail(p, e)
        if isinstance(doc, dict) and doc.get("kind") == "settings":
            return doc
        if isinstance(doc, dict) and "kind" not in doc and (isinstance(doc.get("settings"), list) or isinstance(doc.get("screen"), dict)):
            return error(404, f"{p.name} has no settings.")  # one of the other two shapes; settings_part and setup_screens.py hand those on
        return error(502, f"{p.name} sent settings the console cannot read.", next_step=FAULT_NEXT)

    def settings_doc(p: Plugin, answer: Any, problem: str | None = None) -> dict[str, Any]:
        schema = tool_settings.described(p.manifest["settings"], answer)
        doc = {"plugin": {"id": p.id, "name": p.name, "label": (p.manifest.get("section") or {}).get("label") or p.name},
               "line": schema.get("line"), "sections": schema["sections"], **tool_settings.read_back(schema, answer),
               "problem": problem}
        if doc["base"] is None and isinstance(answer, dict) and not problem:
            doc["base"] = tool_settings.own_base(doc)  # the tool sends none: settings_save_now checks this one
        if doc.get("odd") and not problem:
            doc["problem"] = (f"{p.name} sent values that do not fit for: {', '.join(doc['odd'])}. "
                              "Their defaults are shown; saving sets them.")
        return doc

    setup_screens.add(router, caller, admin_for, fail)

    # One save to a tool at a time, so nobody else's lands between the look below and the save itself.
    saving: dict[str, threading.Lock] = {}

    def settings_moved(p: Plugin, person: dict[str, Any], sent: dict[str, Any]) -> JSONResponse | None:
        """Two people, or two devices, on one tool's settings. A tool with a `base` of its own
        refuses a stale save itself. For one without, the page was given the console's fingerprint: read the settings
        again and refuse when they are no longer the ones shown. The tool never sees that fingerprint."""
        if not str(sent.get("base", "")).startswith(tool_settings.OWN_BASE):
            return None
        now = caller.call(p.registration, "GET", "/v1/settings", person)
        if not isinstance(now, dict):
            return error(502, f"{p.name} sent settings the console cannot read, so nothing was saved.")
        if settings_doc(p, now)["base"] != sent["base"]:
            return error(409, f"{p.name}: someone saved these settings after you opened them, so nothing was saved. "
                              "Look at what is there now, then save yours again.")
        if tool_settings.read_back(p.manifest["settings"], now)["base"] is None:
            del sent["base"]
        return None

    @router.get("/api/v1/plugins/{pid}/settings")
    def settings_read(pid: str, request: Request) -> Any:
        got = settings_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        try:
            answer = caller.call(p.registration, "GET", "/v1/settings", person)
        except PluginError as e:
            # Still show what can be set (with the defaults), but nothing can be saved until the tool answers.
            words = FAULTS.get(e.plain, (e.plain,))[0]
            return {**settings_doc(p, None, f"{p.name}: {ended(words)} Its settings cannot be read or changed now."),
                    "answering": False}
        if not isinstance(answer, dict):
            # Nothing, a list, a word: its defaults were shown as its values and could be saved over them;
            # now the same as not answering.
            return {**settings_doc(p, None, f"{p.name} sent settings the console cannot read. "
                                            "Its settings cannot be read or changed now."), "answering": False}
        return {**settings_doc(p, answer), "answering": True}

    step_screen.add(router, caller, lambda pid, request: settings_for(pid, request, described=False), fail, work_timeout)
    manage_many.add(router, caller, admin_for, fail, declined, work_timeout)

    def asker(pid: str, request: Request, key: str) -> tuple[dict[str, Any], Plugin] | JSONResponse:
        """The person and the tool, for somebody who may open this page of it."""
        got = admin_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        return (person, p) if open_to(p, key, person) else error(404, "No such page.")

    slow_screen.add(router, caller, asker, fail, work_timeout)
    week_screen.add(router, caller, asker, fail, work_timeout)

    @router.get("/api/v1/plugins/{pid}/settings/page")
    def settings_page_own(pid: str, request: Request) -> Any:
        """The tool's own settings page, as it answers it. A tool from before this says 404, and so does this: the web app then shows
        what it showed before."""
        got = settings_for(pid, request, described=False)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        query = {k: request.query_params[k][:200] for k in ("again", "example") if k in request.query_params}
        try:
            doc = caller.call(p.registration, "GET", "/v1/settings/page", person, query=query or None, timeout=work_timeout())
        except PluginError as e:
            return fail(p, e)
        if isinstance(doc, dict) and doc.get("kind") == "settings":
            return error(404, "No such page.")  # its page has the other shape, and settings_page hands that one on
        if not isinstance(doc, dict) or not isinstance(doc.get("settings"), list):
            return error(502, f"{p.name} sent settings the console cannot read.", next_step=FAULT_NEXT)
        return doc

    @router.get("/api/v1/plugins/{pid}/settings-rows/{part}")
    def settings_rows(pid: str, part: str, request: Request) -> Any:
        """Settings as rows (contract section 5): read here, changed through plan and apply as everything else. Only a tool that says it sends
        its settings has them; its page in another shape is handed on by the routes above."""
        got = settings_for(pid, request, described=False)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if not (p.manifest or {}).get("settings_page"):
            return error(404, f"{p.name} has no settings.")
        if not KEY.fullmatch(part):
            return error(404, "No such settings.")
        again = {"again": "1"} if request.query_params.get("again") == "1" else None
        try:
            doc = caller.call(p.registration, "GET", f"/v1/settings/{part}", person, query=again, timeout=work_timeout())
        except PluginError as e:
            return fail(p, e)
        if isinstance(doc, dict) and part == "page" and ("kind" in doc or "screen" in doc):
            return error(404, "No such settings.")
        return doc if isinstance(doc, dict) else error(502, f"{p.name} sent settings the console cannot read.", next_step=FAULT_NEXT)

    @router.put("/api/v1/plugins/{pid}/settings")
    async def settings_save(pid: str, request: Request) -> Any:
        body = await json_object(request)
        return await run_in_threadpool(settings_save_now, pid, request, body)

    def settings_save_now(pid: str, request: Request, body: dict[str, Any] | JSONResponse) -> Any:
        """One section at a time, checked here against the tool's own description, then saved by the tool (which
        checks again). Never retried. A needs_aws setting is only recorded by the tool; it asks for a yes before
        it changes anything in the cloud."""
        got = settings_for(pid, request)
        if isinstance(got, JSONResponse):
            return got
        person, p = got
        if isinstance(body, JSONResponse):
            return body
        sent, message, problems = tool_settings.check_change(p.manifest["settings"], body)
        if sent is None:
            # Perhaps it fits the sections that only the tool's own answer has.
            try:
                now = caller.call(p.registration, "GET", "/v1/settings", person)
            except PluginError:
                now = None  # refused as before
            sent, message, problems = tool_settings.check_change(tool_settings.described(p.manifest["settings"], now), body)
        if sent is None:
            return error(422, message, problems or None)
        had = False  # the tool had the save: a failure of its own after that is no "try again in a minute"
        try:
            with saving.setdefault(p.id, threading.Lock()):
                stale = settings_moved(p, person, sent)
                if stale is not None:
                    return stale
                had = True
                answer = caller.call(p.registration, "PUT", "/v1/settings", person, sent)
        except PluginError as e:
            return fail(p, e, "" if had else None)
        no = declined(p, answer)
        if no is not None:
            return no
        if not isinstance(answer, dict):
            # It may have saved: never "Saved." with the defaults drawn as its values.
            return error(502, f"{p.name} sent an answer the console cannot read; open its settings again to see what "
                              "was saved.")
        return {**settings_doc(p, answer), "answering": True, "saved": True}

    return router


TONES = ("ok", "attention", "broken", "idle")
LINE_MAX = 300
QUIET = (NO_ANSWER, "it failed")


# Forms, plans and applies: a tool's answer the browser cannot
# draw or act on is refused here in words, so a plan with nothing to send back is never offered for a confirm.
def form_readable(doc: Any) -> bool:
    """Whether the browser can draw this form: an object whose fields, when it has any, are a list."""
    return isinstance(doc, dict) and isinstance(doc.get("fields", []), list)


# Pages: a page is an object with one of the kinds the console
# draws; anything else (a list, words, null, no kind, a kind from a newer contract) is said in words here. Its parts
# are checked part by part where they are drawn (web/src/lib/page-shape.ts), so one odd part never stops a page.
# "charts": the charts over time a Health KPI card opens; not a tab kind. "files": a folder with
# Upload and Download buttons; not a tab kind, and sent only to a console that says it draws it.
# "query": a query and its price before it runs; a tab kind (query_page.py).
PAGE_KINDS = ("summary", "list", "detail", "form", "chat", "charts", "files", "query")
DRAWS = {DRAWS_HEADER: "files"}
# What the browser may ask of a tool's own settings page: its list's words and page, AWS read anew, a sample's other states.
SETTINGS_PAGE_ASKS = ("q", "page", "fresh", "example")
# The calls behind a files page's buttons, each with what to do when nobody knows whether the tool carried it out.
FILE_CALLS = {"download": None,
              "upload/start": "Look at the list of files before you send it again.",
              "upload/finish": "The file may be there all the same: look at the list of files before you send it again.",
              "upload/stop": "Some of the file may still be kept in pieces that are not shown."}
PIECE_SUM = re.compile(r"[A-Za-z0-9+/]{43}=")
UPDATE_MAY_HELP = "An update may help: look under Settings > Updates."


# The answers of the Costs tool and the Catalog tool follow a contract of their own and
# name it in place of a kind.
OWN_CONTRACTS = ("costs-1", "catalog-1")
NO_KEY = "without_key"  # the console's own field on Costs' page Not in use


def page_readable(doc: Any) -> bool:
    """Whether this is a page the console draws: an object of a known kind, or an answer in a contract of its own (OWN_CONTRACTS)."""
    if isinstance(doc, dict) and "kind" not in doc and doc.get("contract") in OWN_CONTRACTS:
        return True
    return isinstance(doc, dict) and isinstance(doc.get("kind"), str) and doc["kind"] in PAGE_KINDS


def own_only(doc: Any, headers: dict[str, str] | None) -> None:
    """Files in End user services: without the person's own AWS sign-in only the page that asks for it is passed on, never files read
    with the tool's role."""
    if not needs_aws_sign_in(doc) and AWS_SIGN_IN_HEADER not in (headers or {}):
        raise PluginError(403, SIGN_IN_FIRST)
    if not isinstance(doc, dict) or doc.get("kind") != "files":
        raise PluginError(404, "no such page")


def needs_aws_sign_in(doc: Any) -> bool:
    """A files page whose tool waits for the person's own AWS sign-in."""
    return (isinstance(doc, dict) and doc.get("kind") == "files" and isinstance(doc.get("sign_in"), dict)
            and doc["sign_in"].get("state") == "needed")


def file_answer(doc: Any) -> bool:
    """Whether a tool's answer to one of the files calls says how it went: an object with a status in words."""
    return isinstance(doc, dict) and isinstance(doc.get("status"), str) and bool(doc["status"])


def plan_readable(doc: Any) -> bool:
    """Whether a tool's answer to a plan can be shown: it holds a plan to send back, or says that there is nothing to do, or no."""
    if not isinstance(doc, dict) or not isinstance(doc.get("status"), str):
        return False
    return doc["status"] in ("nothing to do", "nothing", "refused") or isinstance(doc.get("plan"), dict)


def access_readable(doc: Any) -> bool:
    """A tool's End user services answer: a state the console knows, and rows only when it is ready."""
    return isinstance(doc, dict) and doc.get("state") in ACCESS_STATES and isinstance(doc.get("rows"), list) and \
        all(isinstance(r, dict) for r in doc["rows"]) and (doc["state"] == "ready" or not doc["rows"])


def plain(v: Any) -> str | None:
    """One line of words, at most LINE_MAX characters; None for anything that is not text."""
    return one_line(v, LINE_MAX, "…") or None


def shown_value(v: Any) -> bool:
    """A number (not true or false, not NaN) or a short text: what a Now number or an agent's count may be."""
    return tool_settings.finite_number(v) or (isinstance(v, str) and 0 < len(v) <= 40)


def stamp(v: Any) -> str | None:
    """A run time as the tool sent it, when it is a short text (an ISO time); anything else is not shown."""
    return v if isinstance(v, str) and 0 < len(v) <= 40 else None


def failed_line(p: Plugin, err: PluginError | None) -> str:
    """Why a tool's Now line or agent row is missing: not answering (or too slow), or the tool's refusal in plain
    words (a wrong token reads as such, not as 'did not answer'), or an answer of the wrong shape."""
    if err is None or err.plain == NOT_JSON:
        return f"{p.name} sent an answer the console cannot read."
    if err.plain in QUIET or err.plain == TOO_SLOW:
        return f"{p.program} did not answer" + (" in time." if err.plain == TOO_SLOW else ".")
    return plain(f"{p.name}: {err.plain.rstrip('.')}.") or f"{p.program} did not answer."


# Needs you items and answers: only what the feed can draw reaches
# the browser, and only an answer the tool can read reaches the tool.
NEED_ID_MAX = 200
OWN_WORDS_MAX = 2000
NEED_DETAILS_MAX = 2000
NEED_CHOICES_MAX = 4
NEED_BUTTON_MAX = 40
UNREAD_MAX = 1000  # kinds of unread items said in the log, over all tools
NOT_OPEN = "this question is no longer open (it was answered already, or it expired)"
SIGN_IN_FIRST = "Sign in to AWS first."
NO_NAME = "AWS did not send your sign-in name, so your files can't be opened here. An admin can fix this in End user services."
END_USER_SERVICES_OFF = "End user services is not switched on."
MOVED = "this question changed while you had it open, so your answer was not sent. Read it again, then answer."
ACTION_TEXT = ("key", "label", "form", "undo", "confirm_name")
ACTION_FLAGS = ("ask_first", "primary", "warn")


def _key(v: Any) -> str | None:
    return v if isinstance(v, str) and v.strip() and len(v) <= NEED_ID_MAX else None


NOT_ON = "not_set_up"  # on a page: its tool waits for its setup, so the page leads to Turn on
FOR_NOW = "off_for_now"  # on a page, and in a tool's status: turned off for now, so the page leads to Connect again
STATUS_WAIT = 2.0  # seconds for the status beside a page


def own_step(p: Plugin, v: Any) -> str | None:
    """A `setup_step` a tool sent, when it is the id of one of the tool's own setup steps (its manifest's); else None.
    Never an address: the browser makes that itself, from the tool's id and this one (docs/tool-steps.md)."""
    if not isinstance(v, str):
        return None
    return v if any(s["id"] == v for s in (p.manifest or {}).get("setup_steps", [])) else None


BUTTON_LINES = ("line", "details", "why", "empty")


def button_words(p: Plugin, text: Any) -> Any:
    """A tool's line that says to press its setup step by the step's title ("press Turn on Amazon EC2"), with the words its button
    has here: for a tool with a page of its own that is Turn on and the tool's name in the menu (SetupStepButton in the web app)."""
    m = p.manifest or {}
    if not isinstance(text, str) or not m.get("setup_page"):
        return text
    name = (m.get("section") or {}).get("label") or p.name
    for s in m.get("setup_steps", []):
        text = text.replace(f"press {s['title']}", f"press Turn on {name}")
    return text


def own_steps_only(p: Plugin, doc: dict[str, Any]) -> dict[str, Any]:
    """The page without any `setup_step` that is not one of this tool's own, wherever it stands: the page, a button in
    a row or on a board. A button left with nothing to do is then left out by the web app, as any other. A line that names
    the step's button has the button's own words."""
    todo: list[Any] = [doc]
    while todo:
        at = todo.pop()
        if isinstance(at, dict):
            if "setup_step" in at and own_step(p, at["setup_step"]) is None:
                del at["setup_step"]
            for k in BUTTON_LINES:
                if k in at:
                    at[k] = button_words(p, at[k])
            todo.extend(v for v in at.values() if isinstance(v, (dict, list)))
        else:
            todo.extend(v for v in at if isinstance(v, (dict, list)))
    return doc


def need_action(a: Any, p: Plugin) -> dict[str, Any] | None:
    """An item's one action, as a page's action: a key, a label and a plan, a form or one of the tool's own setup steps
    (contract section 4)."""
    if not isinstance(a, dict) or not _key(a.get("key")) or not plain(a.get("label")):
        return None
    step = own_step(p, a.get("setup_step"))
    if not isinstance(a.get("plan"), dict) and not isinstance(a.get("form"), str) and not step:
        return None
    out: dict[str, Any] = {k: a[k] for k in ACTION_TEXT if isinstance(a.get(k), str)}
    if step:
        out["setup_step"] = step
    out["label"] = plain(a["label"])
    out.update({k: a[k] for k in ACTION_FLAGS if isinstance(a.get(k), bool)})
    if isinstance(a.get("plan"), dict):
        out["plan"] = a["plan"]
    return out


def need_page(a: Any) -> dict[str, Any] | None:
    """An item's action that leads to a page of its tool: a label and an address under /v1/pages/, checked as a tab's own (v1_address), or
    "Why is it slow today?" (slow_screen.leads), so it never leads out of the tool. The key is optional, as nothing is sent. need_action goes first: a plan, a form or a step wins."""
    if not isinstance(a, dict) or not plain(a.get("label")) or not (v1_address(a.get("page"), "/v1/pages/") or slow_screen.leads(a.get("page"))):
        return None
    return {"key": _key(a.get("key")) or "page", "label": plain(a["label"]), "page": a["page"]}


def need_item(i: Any, p: Plugin, may_open: Callable[[str], bool]) -> dict[str, Any] | None:
    """One Needs you item as the feed draws it, or None when it cannot be drawn or answered: an id and a title in
    words; why, undo and the choices' words as one line each; at most four choices, each key once; own_words and
    snooze only when true; details folded text; `setup_step` only when it is one of the tool's own. An item with no
    choice, no action, no own words and no setup step is left out (nothing could answer it). may_open: whether this person may open a page
    of the tool; an item that leads to one they may not open stays, without the button. Fields the contract does not name are not passed on."""
    if not isinstance(i, dict) or not _key(i.get("id")) or odd_part(i["id"]) or not plain(i.get("title")):
        return None  # an id that cannot be an address part ("..", a line end) could never be answered
    out: dict[str, Any] = {"id": i["id"], "title": plain(i["title"]), "why": plain(button_words(p, i.get("why"))) or "",
                           "plugin": p.id, "plugin_name": p.name}
    choices: list[dict[str, Any]] = []
    for c in i.get("choices") if isinstance(i.get("choices"), list) else []:
        if not isinstance(c, dict) or not _key(c.get("key")) or not plain(c.get("label")):
            continue
        if any(x["key"] == c["key"] for x in choices):
            continue
        choices.append({"key": c["key"], "label": plain(c["label"]), "what": plain(c.get("what")) or "",
                        **({"suggested": True} if c.get("suggested") is True else {})})
    if choices:
        out["choices"] = choices[:NEED_CHOICES_MAX]
    action = need_action(i.get("action"), p)
    leads = None if action else need_page(i.get("action"))
    if leads and may_open(leads["page"]):
        action = leads
    if action:
        out["action"] = action
    step = own_step(p, i.get("setup_step"))
    if step:
        out["setup_step"] = step
    for flag in ("own_words", "snooze"):
        if i.get(flag) is True:
            out[flag] = True
    if not (choices or action or leads or step or out.get("own_words")):
        return None
    if plain(i.get("undo")):
        out["undo"] = plain(i["undo"])
    # The words of the button that opens it on Home, and how serious it is; not part of what it asks (need_seen).
    button = plain(i.get("button"))
    if button and len(button) <= NEED_BUTTON_MAX:
        out["button"] = button
    if i.get("tone") in ("broken", "attention"):
        out["tone"] = i["tone"]
    over = i.get("month_over")   # Costs' two amounts of a month over its budget; by: who expects it, AWS or the last 7 days
    if isinstance(over, dict) and over.get("by") in ("aws", "days"):
        two = {k: plain(over.get(k)) for k in ("expected", "budget")}
        if all(v and len(v) <= NEED_BUTTON_MAX for v in two.values()):
            out["month_over"] = {**two, "by": over["by"]}
    if isinstance(i.get("details"), str) and i["details"].strip():
        out["details"] = button_words(p, i["details"].strip())[:NEED_DETAILS_MAX]
    since = broke.moment(i.get("since"))
    if since:   # a day or a time; the Weekly summary says it. No part of the mark: the question stays the same
        out["since"] = since
        if i.get("since_or_before") is True:
            out["since_or_before"] = True
    out["seen"] = need_seen(out)
    return out


def need_seen(item: dict[str, Any]) -> str:
    """A mark of what a question asks, as it is drawn: its title, its choices (key, words, what happens), its
    action, its undo line and whether own words are taken. Not why, details or which choice is suggested: a tool may
    count minutes there ("waiting for 12 minutes"), and a question that only grew older is still the same question."""
    action = item.get("action") or {}
    asks = [item["title"], [[c["key"], c["label"], c["what"]] for c in item.get("choices", [])],
            [action.get(k) for k in ("key", "label", "form", "confirm_name")], item.get("undo", ""),
            bool(item.get("own_words"))]
    asks += [s for s in (item.get("setup_step"), action.get("setup_step")) if s]
    return hashlib.sha256(json.dumps(asks, sort_keys=True, default=str).encode()).hexdigest()[:16]


def answer_sent(picked: dict[str, Any]) -> tuple[dict[str, Any], tuple[str, str] | None]:
    """The person's one answer, checked before any tool sees it: a choice key, own words (trimmed, at most
    OWN_WORDS_MAX characters) or a snooze time (an ISO date and time). (answer, None) or ({}, (field, problem))."""
    from datetime import datetime
    (k, v), = picked.items()
    if k == "choice":
        return (({k: v}, None) if _key(v) else ({}, (k, "Pick one of the choices.")))
    if k == "own_words":
        words = v.strip() if isinstance(v, str) else ""
        if not words:
            return {}, (k, "Write your answer, or pick a choice.")
        if len(words) > OWN_WORDS_MAX:
            return {}, (k, f"Write your answer in at most {OWN_WORDS_MAX} characters.")
        return {k: words}, None
    try:
        ok = isinstance(v, str) and len(v) <= 40 and datetime.fromisoformat(v.replace("Z", "+00:00")) is not None
    except ValueError:
        ok = False
    return (({k: v}, None) if ok else ({}, (k, "Snooze until needs a date and time.")))


def answer_back(p: Plugin, doc: Any) -> Any:
    """The tool's reply to an answer, as the feed shows it: a status in words, and when it brings a plan, the plan
    as a plan answer; until and message only as text. Anything else is a reply the console cannot read."""
    if not isinstance(doc, dict) or not plain(doc.get("status")):
        return error(502, f"{p.name} sent a reply to the answer the console cannot read.")
    out: dict[str, Any] = {"status": plain(doc["status"])}
    for k in ("until", "message"):
        if plain(doc.get(k)):
            out[k] = plain(doc[k])
    if out["status"] == "plan":
        if not isinstance(doc.get("plan"), dict):
            return error(502, f"{p.name} sent a plan the console cannot read.")
        out.update({k: v for k, v in doc.items() if k not in out})  # the plan answer as /v1/plan's (contract section 5)
    return out


def send_address(source: str) -> str:
    """A chat tab's send address: its source + "/send", before any query the source has (with one, "/send" landed in
    the query and the message was posted to the page's own address)."""
    path, mark, query = source.partition("?")
    return f"{path}/send{mark}{query}"


def _seconds(name: str, default: float, least: float, most: float) -> float:
    """A time setting, read afresh at every call: its default when it is not set or no number, and never outside least and most."""
    try:
        return max(least, min(most, float(os.environ.get(name) or default)))
    except ValueError:
        return default


def work_timeout() -> float:
    """Seconds one page, form, plan or apply may take (TIDEWATER_CONSOLE_WORK_TIMEOUT, default 30, 1 to 300): these
    read or change the cloud for one person who is waiting on that one page (a warehouse's query activity took about
    9 seconds, past the 5 of the fan-out calls). Status, needs and agents keep TIDEWATER_CONSOLE_PLUGIN_TIMEOUT."""
    return _seconds("TIDEWATER_CONSOLE_WORK_TIMEOUT", 30.0, 1.0, 300.0)


def files_timeout() -> float:
    """Seconds one call of a files page may take (TIDEWATER_CONSOLE_FILES_TIMEOUT, default 120, 5 to 600): the tool
    answers a piece once it has reached the cloud."""
    return _seconds("TIDEWATER_CONSOLE_FILES_TIMEOUT", 120.0, 5.0, 600.0)


def chat_timeout() -> float:
    """Seconds a chat send may take (TIDEWATER_CONSOLE_CHAT_TIMEOUT, default 120): a reply can need a model call."""
    return _seconds("TIDEWATER_CONSOLE_CHAT_TIMEOUT", 120.0, 5.0, 600.0)


def chat_body(body: dict[str, Any]) -> dict[str, Any] | JSONResponse:
    """Exactly one message, or one card with a one-based choice or the person's own words; nothing else is passed on."""
    if set(body) - {"message", "card", "choice", "text"}:
        return error(422, "Send a message, or a card with a choice or your own words.")
    if "message" in body:
        m = body["message"]
        if len(body) != 1 or not isinstance(m, str) or not m.strip():
            return error(422, "Write a message first.", {"message": "empty"})
        if len(m) > CHAT_MESSAGE_MAX:
            return error(422, f"Keep a message under {CHAT_MESSAGE_MAX} characters.", {"message": "too long"})
        return {"message": m}
    card = body.get("card")
    if not isinstance(card, str) or not card or len(card) > CHAT_CARD_MAX or any(ord(c) < 32 for c in card):
        return error(422, "Send a message, or a card with a choice or your own words.")
    choice, text = body.get("choice"), body.get("text")
    if (choice is None) == (text is None):
        return error(422, "Pick one choice, or write your own words.")
    if choice is not None:
        if isinstance(choice, bool) or not isinstance(choice, int) or choice < 1:
            return error(422, "Pick one of the card's choices.", {"choice": "a number from 1"})
        return {"card": card, "choice": choice}
    if not isinstance(text, str) or not text.strip():
        return error(422, "Write your own words first.", {"text": "empty"})
    if len(text) > CHAT_TEXT_MAX:
        return error(422, f"Keep your words under {CHAT_TEXT_MAX} characters.", {"text": "too long"})
    return {"card": card, "text": text}
