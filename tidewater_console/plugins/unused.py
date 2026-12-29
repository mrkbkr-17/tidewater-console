"""Brings each tool's list of what nobody uses to the Costs tool.

    GET  /v1/unused   asked of every plugged-in tool but Costs; 404 says the tool has no such list
    POST /v1/unused   to Costs: {"plugged": [every id that has a list], "lists": [{"tool", "name", "list"}]}

The console does this by itself, on a timer, when a tool is plugged in or out, when one is turned on or off (changed), and when an admin
of Costs presses "Try again" beside an old list (again; the press only asks for a round, and gets no list): never because a page
was opened, and never for a browser (Caller.call refuses the address; only Caller.unused, used here alone, asks it). A list holds every
name a tool knows, so nothing of one is logged or shown here. A tool is asked for its own list and told of no other tool.
When Costs says it takes them, every call of a round brings the same key for the lists' fingerprints (list_key.py), but only on a
private connection: this same machine, or https with a checked certificate (client.py, private_connection). Another tool's list goes
without it, as an older tool's does; with Costs itself on such a connection nobody gets a key. The page Not in use says so (words).

Each round then brings what S3 and Redshift worked out, in the same way and as unchanged:

    GET  /v1/grew?days=30 and 90 of S3, /v1/week/savings of Redshift; 404 says the tool is an older one
    POST /v1/from-tools to Costs: {"plugged": [every id], "answers": [{"tool", "name", "answer"}]}; 404 says Costs is, and then no tool is asked
"""

from __future__ import annotations

import json
import logging
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable

from .. import logs
from ..ledger import LEDGER_NAME
from .client import COSTS, WORKED_OUT, Caller, PluginError
from .list_key import KeyTrouble
from .registry import ID, MAX_PLUGINS, Plugin, Registry

log = logging.getLogger("tidewater_console.plugins")

LOOK_SECONDS = 15        # between two looks at the plug-ins folder (its files' times only; no tool is asked)
EVERY_SECONDS = 3600     # between two rounds when all went well
AGAIN_SECONDS = 300      # after a round in which a tool, or Costs, did not answer
PRESS_SECONDS = 30       # at least this long between a round and one that a person asked for
SETTLE_SECONDS = 3       # after a tool was turned on or off, so that several changes in a row make one round
READ_LOOK_SECONDS = 30   # between two looks whether a tool that was turned on has done its first reading
READ_WAIT_SECONDS = 1800 # and for how long; after that its list comes with the next round
CALL_SECONDS = 30.0
MAX_BODY = 1_000_000     # bytes Costs takes in one call
MAX_ANSWERS = 4_000_000  # the same for what S3 and Redshift worked out


def _bytes(doc: Any) -> int:
    """How long it is as Caller sends it."""
    return len(json.dumps(doc, allow_nan=False, ensure_ascii=False, separators=(",", ":")).encode())


def _mark(doc: Any) -> tuple[Any, Any]:
    """How a list stands: its state and when the tool read. Another one means that the tool has read again."""
    return (doc.get("state"), doc.get("read_at")) if isinstance(doc, dict) else (None, None)


class Bringer:
    """Asks the tools for their lists and brings them to one tool, in rounds, from a thread of its own."""

    what, thread = f"the lists of what is not in use to {LEDGER_NAME}", "unused"  # catalog_lists.py brings others the same way
    to = COSTS  # the id of the tool the lists go to

    def __init__(self, registry: Registry, caller: Caller, team_role: str, clock: Callable[[], float] = time.monotonic,
                 list_key: Callable[[], str] | None = None) -> None:
        self.registry, self.caller, self.clock = registry, caller, clock
        self.list_key = list_key  # where the key comes from; None: there is none (the sample, Catalog's lists)
        self._key: str | None = None  # this round's
        self._private: dict[str, bool] = {}  # this round's: whether the connection to a tool was private
        self._without: dict[str, str] = {}  # {id: name} of who could not get the key in the last round; Costs: then nobody could
        # The console itself, not a person: Costs takes the lists from the console's team only.
        self.person = {"id": "console", "name": "Tidewater console", "roles": [team_role]}
        self._stamp: Any = None
        self._next = float("-inf")
        self._said: dict[str, str] = {}
        self._lock, self._wake = threading.Lock(), threading.Event()  # changed() comes from a request's own thread
        self._soon: float | None = None  # when the round after a change, or after a press, is due
        self._round_at = float("-inf")  # when the last round began
        self._reads: dict[str, float] = {}  # {id: until when} of the tools turned on whose first reading is waited for
        self._read_look = float("-inf")
        self._marks: dict[str, Any] = {}  # {id: how its list stood when it was last asked for in a round}

    def changed(self, tool: str, on: bool) -> None:
        """A tool was turned on or connected again (on), or turned off for now or disconnected. Only noted here: the console's own
        thread makes the round, in a moment, and one more when a tool that is on has read."""
        now = self.clock()
        with self._lock:
            self._soon = now + SETTLE_SECONDS
            if on and tool != self.to:
                self._reads[tool] = now + READ_WAIT_SECONDS
            else:
                self._reads.pop(tool, None)
        self._wake.set()

    def again(self) -> None:
        """A person asked for the lists anew. Only noted here, as in changed(); however often it is pressed, there is one round in PRESS_SECONDS."""
        with self._lock:
            if self._soon is None:
                self._soon = max(self.clock(), self._round_at + PRESS_SECONDS)
        self._wake.set()

    def start(self) -> None:
        """Starts the thread that looks for work; none when the console loads no tools."""
        if self.registry.folder is None:
            return

        def loop() -> None:
            while True:
                try:
                    self.look()
                except Exception as e:  # noqa: BLE001 - never stop the loop
                    log.warning("bringing %s failed (%s)", self.what, e.__class__.__name__)
                self._wake.wait(self._pause())
                self._wake.clear()
        threading.Thread(target=loop, name=self.thread, daemon=True).start()

    def _pause(self) -> float:
        """Seconds until the next look: sooner when a change waits for its round."""
        with self._lock:
            return LOOK_SECONDS if self._soon is None else min(LOOK_SECONDS, max(0.0, self._soon - self.clock()))

    def look(self) -> bool:
        """One look: a round when it is time, when a tool was plugged in or out, or after changed(). Whether there was a round."""
        early = self._early()
        stamp = self.registry.stamp()
        if not early and stamp == self._stamp and self.clock() < self._next:
            return False
        self._round_at = self.clock()
        self._stamp, self._next = stamp, self._round_at + AGAIN_SECONDS
        if self.round():
            self._next = self.clock() + EVERY_SECONDS
        return True

    def _early(self) -> bool:
        """Whether a change is due for its round, or a tool that was turned on has read since the last one."""
        now = self.clock()
        with self._lock:
            if self._soon is not None:
                if now < self._soon:
                    return False
                self._soon, self._read_look = None, now + READ_LOOK_SECONDS
                return True
            self._reads = {tool: until for tool, until in self._reads.items() if now < until}
            waited = dict(self._reads)
        if not waited or now < self._read_look:
            return False
        self._read_look = now + READ_LOOK_SECONDS
        tools = {p.id: p for p in self.registry.plugins() if p.state == "ok"}
        if self.to not in tools:
            return False
        before, news = dict(self._marks), False
        for p, doc, e in self._ask([tools[t] for t in waited if t in tools]):
            mark = _mark(doc)
            if e is None and mark != before.get(p.id):
                news = True
            if (e is None and mark != before.get(p.id) and mark[0] == "ok") or (e is not None and e.status == 404):
                with self._lock:  # read, or it has no list; turned on once more in between: waited for again
                    if self._reads.get(p.id) == waited[p.id]:
                        del self._reads[p.id]
        return news

    def round(self) -> bool:
        """Every list, asked for and brought. False when something did not answer, so it is worth trying again soon."""
        tools = self.registry.plugins()
        costs = next((p for p in tools if p.id == COSTS), None)
        if costs is None or costs.state == "refused":
            return True
        if costs.state != "ok":
            return False
        wanted = self.list_key is not None and (costs.manifest or {}).get("list_key") is True  # an older Costs would refuse such lists
        self._key, self._private = None, {}
        try:  # Costs first: without the key there, no tool may make its list with it
            private = wanted and self.caller.private(costs.registration or {})
        except PluginError:
            return False
        try:  # once a round, so that every tool and Costs get the same one
            self._key = self.list_key() if private and self.list_key else None
        except KeyTrouble:
            self._say("key", "the key for the lists of what is not in use cannot be read or saved in the console's state folder, so no list "
                      f"is asked for; {LEDGER_NAME} keeps its last ones")
            return False
        self._say("key", "")
        # A file name that is no id (shown as refused) would make Costs refuse the whole call.
        others = [p for p in tools if p.id != COSTS and ID.fullmatch(p.id)][:MAX_PLUGINS]
        asked = [p for p in others if p.state == "ok"]
        answers = self._ask(asked)
        none = {p.id for p, _, e in answers if e is not None and e.status == 404}
        silent = [p for p, _, e in answers if e is not None and e.status != 404]
        for p, _, e in answers:
            self._say(p.id, f"{p.id} did not give its list of what is not in use (HTTP {e.status})" if e and p.id not in none else "")
        plugged = [p.id for p in others if p.id not in none]
        lists = [{"tool": p.id, "name": p.name, "list": doc} for p, doc, e in answers if e is None]
        brought = self._bring(costs, plugged, lists)
        worked_out = self._worked_out(costs, others)
        if wanted and self._private.get(COSTS, private) is not True:
            self._without = {COSTS: costs.name}
        else:
            self._without = {p.id: p.name for p, _, e in answers if wanted and e is None and self._private.get(p.id) is not True}
        self._say("way", self.words(lambda _: True))
        return brought and worked_out and not silent and not any(p.state in ("down", "starting") for p in others)

    def _worked_out(self, costs: Plugin, others: list[Plugin]) -> bool:
        """What S3 and Redshift worked out, brought to Costs one answer a call. False when soon again may help."""
        plugged = [p.id for p in others]

        def give(answers: list[dict[str, Any]]) -> Any:
            return self.caller.worked_out(costs.registration or {}, self.person, body={"plugged": plugged, "answers": answers}, timeout=CALL_SECONDS)
        good = True
        try:
            give([])  # who is still plugged in, and whether this Costs takes answers at all
            for p in others:
                for path in WORKED_OUT.get(p.id, ()) if p.state == "ok" else ():
                    try:
                        doc = self.caller.worked_out(p.registration or {}, self.person, path, timeout=CALL_SECONDS)
                    except PluginError as e:
                        self._say(f"{p.id} {path}", "" if e.status == 404 else f"{p.id} did not give what it worked out for {LEDGER_NAME} (HTTP {e.status})")
                        good = good and e.status == 404
                        continue
                    one = {"tool": p.id, "name": p.name, "answer": doc}
                    try:
                        fits = _bytes({"plugged": plugged, "answers": [one]}) <= MAX_ANSWERS
                    except ValueError:  # half a letter, which cannot be sent
                        fits = False
                    got = give([one]) if fits else {}
                    refused = got.get("refused") if isinstance(got, dict) else None
                    why = next((r.get("words") for r in refused if isinstance(r, dict)), None) if isinstance(refused, list) else None
                    self._say(f"{p.id} {path}", f"what {p.id} worked out cannot be sent to {LEDGER_NAME}: it is too large or holds letters that cannot be sent" if not fits
                              else f"{LEDGER_NAME} did not take what {p.id} worked out: {logs.scrub(why)[:300]}" if why else "")
        except PluginError as e:  # Costs itself
            self._say("worked out", "" if e.status == 404 else f"{LEDGER_NAME} did not take what the tools worked out (HTTP {e.status})")
            return e.status == 404
        self._say("worked out", "")
        return good

    def words(self, may_open: Callable[[str], bool]) -> str:
        """One plain sentence for the page Not in use on why lists came without the key; "" when none did. It names only tools this
        person may open."""
        without = dict(self._without)
        if COSTS in without:
            return f"{without[COSTS]} is on another machine without https, so the tools' lists came without the key that protects account numbers."
        names = sorted(name for pid, name in without.items() if may_open(pid))
        if not names:
            return ""
        if len(names) == 1:
            return f"{names[0]} is on another machine without https, so its list came without the key that protects account numbers."
        return (f"{', '.join(names[:-1])} and {names[-1]} are on other machines without https, so their lists came without the key that "
                "protects account numbers.")

    def _call(self, p: Plugin, lists: Any = None) -> Any:
        return self.caller.unused(p.registration or {}, self.person, lists, CALL_SECONDS, list_key=self._key,
                                  told=(lambda private: self._private.update({p.id: private})) if self._key else None)

    def _get(self, p: Plugin) -> Any:
        return self._call(p)

    def _ask(self, tools: list[Plugin]) -> list[tuple[Plugin, Any, PluginError | None]]:
        def one(p: Plugin) -> tuple[Plugin, Any, PluginError | None]:
            try:
                return p, self._get(p), None
            except PluginError as e:
                return p, None, e
            except Exception:  # noqa: BLE001 - one tool never stops the others
                return p, None, PluginError(502, "it failed")
        if not tools:
            return []
        with ThreadPoolExecutor(max_workers=len(tools), thread_name_prefix=self.thread) as pool:
            answers = list(pool.map(one, tools))
        self._marks.update({p.id: _mark(doc) if e is None else None for p, doc, e in answers})
        return answers

    def _bring(self, costs: Plugin, plugged: list[str], lists: list[dict[str, Any]]) -> bool:
        """As few calls as fit, each with every id in `plugged`: Costs takes out the tools that are not named there."""
        room = MAX_BODY - _bytes({"plugged": plugged, "lists": []})
        calls: list[list[dict[str, Any]]] = [[]]
        left = room
        for one in lists:
            try:
                size = _bytes(one) + 1
            except ValueError:  # half a letter, which cannot be sent
                size = room + 1
            self._say(f"{one['tool']} size", f"{one['tool']}'s list of what is not in use cannot be sent to {LEDGER_NAME}: it is too "
                      f"large or holds letters that cannot be sent; {LEDGER_NAME} keeps its last one" if size > room else "")
            if size > room:
                continue
            if size > left:
                calls.append([])
                left = room
            calls[-1].append(one)
            left -= size
        for some in calls:
            try:
                got = self._call(costs, {"plugged": plugged, "lists": some})
            except PluginError as e:
                self._say(COSTS, f"this {LEDGER_NAME} does not take lists of what is not in use yet: a newer one does" if e.status == 404
                          else f"{LEDGER_NAME} did not take the lists of what is not in use (HTTP {e.status})")
                return e.status == 404  # an older Costs: soon again would not help
            self._say(COSTS, "")
            refused = got.get("refused") if isinstance(got, dict) else None
            for one in some:
                why = refused.get(one["tool"]) if isinstance(refused, dict) else None
                self._say(f"{one['tool']} refused", f"{LEDGER_NAME} did not take {one['tool']}'s list: {logs.scrub(why)[:300]}" if why else "")
        return True

    def _say(self, about: str, words: str) -> None:
        """One log line when something is wrong, not one every round."""
        if words and self._said.get(about) != words:
            log.warning("%s", words)
        self._said[about] = words
