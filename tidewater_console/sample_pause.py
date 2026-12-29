"""A question with cards, and work that shows how it goes, on a made-up fan (contract section 4, "A question with cards").

Every state can be opened from the page "pause": the card that pauses the big fan by itself, and the one that starts it, cleans
its blades and pauses it again. The second one moves by itself, a step every few seconds. Nothing here reaches a cloud.
"""

from __future__ import annotations

import time
from typing import Any, Callable

FAN, RATE = "big-fan", "$0.54"
PAGE, WORK = "pause", "pause/clean"
STATES = {"idle": "No one uses it", "busy": "Somebody uses it", "on": "It pauses by itself already", "paused": "It is paused",
          "wrong": "Its use cannot be seen", "look": "Tidewater may only look"}
WAITS = {"30": "30 minutes", "60": "1 hour", "120": "2 hours"}
HOW = {"working": "At work", "done": "Done", "inuse": "Somebody started using it", "failed": "One blade could not be cleaned",
       "stuck": "It could not be paused", "none": "Nothing is being cleaned"}
STEP_SECONDS = 4.0
KEYS = ("start", "change", "look", "pause")
MAY_NOT = "Tidewater may not do this yet."


def _choice(value: str, label: str, line: str, **more: Any) -> dict[str, Any]:
    return {"value": value, "label": label, "line": line, **more}


class PauseCards:
    """The two cards and the cleaning that was started here. clock can be put in by a test."""

    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self.clock = clock
        self.began: float | None = None     # the cleaning that was started here
        self.stopped = False

    # ------------------------------------------------------------ the page the cards open from

    def page(self, key: str) -> dict[str, Any] | None:
        """The page every state opens from, or how the cleaning goes. None: another page's key."""
        if key == PAGE:
            return {"contract": "v1", "kind": "detail", "title": "Pause by itself", "example": True,
                    "facts": [*({"group": "The Pause card", "label": label, "action": {"key": f"pause-{k}", "label": "Open", "form": f"/v1/forms/pause?show={k}"}}
                                for k, label in STATES.items()),
                              {"group": "Start, clean, pause again", "label": "The question", "details": "4 blades need cleaning, and the fan is paused.",
                               "action": {"key": "clean", "label": "Clean them", "form": "/v1/forms/clean"}}],
                    "links": [{"key": k, "label": label, "open": f"/v1/pages/{WORK}/{k}"} for k, label in HOW.items()], "history": [], "actions": []}
        if key == WORK:
            return self._work("none" if self.began is None else self._now(), self._step())
        if key.startswith(WORK + "/") and key[len(WORK) + 1:] in HOW:
            return self._work(key[len(WORK) + 1:], 1)
        return None

    def _step(self) -> int:
        return 0 if self.began is None else int((self.clock() - self.began) / STEP_SECONDS)

    def _now(self) -> str:
        return "working" if self._step() < len(KEYS) else "stopped" if self.stopped else "done"

    def _work(self, state: str, at: int) -> dict[str, Any]:
        """How the cleaning goes: numbered steps with a note, and the same as facts for a console that draws no steps."""
        hour = f"It costs {RATE} an hour"
        tone, title, line = {
            "working": ("idle", "Stopping after this step." if self.stopped else "Working.",
                        "You can close this card. The work goes on. Keep this computer on: it does the pausing."),
            "done": ("ok", f"Done. {FAN} is paused again.", "4 blades are clean. It ran for 24 minutes, about $0.22."),
            "stopped": ("ok", f"Stopped. {FAN} is paused again.", "The other blades can be cleaned later."),
            "inuse": ("attention", f"The blades are clean. {FAN} is still running, because somebody is using it.",
                      "Tidewater looks again every five minutes and pauses it once no one uses it."),
            "failed": ("attention", f"1 of 4 blades could not be cleaned. {FAN} is paused again.", "The other 3 are done. The last one was stuck."),
            "stuck": ("broken", f"The blades are clean, but {FAN} could not be paused. It is still running.", f"{hour} until it is paused."),
            "none": ("idle", "Nothing to show", "Nothing is being cleaned now."),
        }[state]
        usual = ("5 min", "18 min", "a moment", "2 min")
        steps = []
        for n, (k, label) in enumerate(zip(KEYS, (f"Start {FAN}", "Clean 4 blades", "See whether anybody uses it", "Pause it again"), strict=True)):
            how, text = "done", usual[n]
            if state == "working":
                how, text = ("done", text) if n < at else ("now", "Now, 2 of 4 done" if k == "change" else "Now") if n == at else ("wait", text)
            elif (state, k) == ("failed", "change"):
                how, text = "bad", "3 of 4 done"
            elif (state, k) == ("stopped", "change"):
                how, text = "skip", "2 of 4 done"
            elif (state, k) == ("inuse", "pause"):
                how, text = "skip", "Not done"
            elif (state, k) == ("stuck", "pause"):
                how, text = "bad", "Did not work"
            steps.append({"key": k, "label": label, "state": how, "text": text})
        actions: dict[str, list[dict[str, Any]]] = {
            "working": [] if self.stopped or at > 1 else [{"key": "stop", "label": "Stop after this step", "plan": {"action": "clean-stop"}}],
            "stuck": [{"key": "pause", "label": "Try to pause again", "form": "/v1/forms/pause?show=idle", "primary": True}],
            "inuse": [{"key": "by-itself", "label": "Turn on pausing by itself", "form": "/v1/forms/pause?show=busy"}],
            "failed": [{"key": "again", "label": "Try the last blade again", "form": "/v1/forms/clean", "primary": True}]}
        steps = [] if state == "none" else steps
        return {"contract": "v1", "kind": "detail", "title": "Clean blades" if state == "none" else "Clean 4 blades", "status": title.rstrip("."), "tone": tone, "busy": False,
                "running": state == "working", "note": {"tone": tone, "title": title, "line": line}, "steps": steps,
                "facts": [{"label": "How it goes", "value": title, "details": line}, *({"label": s["label"], "value": s["text"]} for s in steps)],
                "history": [], "actions": actions.get(state, [])}

    # ------------------------------------------------------------ step 1

    def form(self, key: str, show: str | None) -> dict[str, Any] | None:
        """Step 1, the question with its cards; show: the state the fan is in. None: another form's key."""
        if key == "clean":
            return self._form("Clean 4 blades", f"The blades are dusty. Cleaning needs {FAN} to run, and it is paused.", [
                _choice("pause", "Start it, clean, and pause it again", "About 25 minutes in all, and about $0.23.", suggested=True),
                _choice("leave", "Start it, clean, and leave it running", f"It then costs {RATE} an hour until someone pauses it.")], {"action": "clean"})
        if key != "pause":
            return None
        state = show if show in STATES else "idle"
        own, now = "Pause it by itself from now on", "Pause it now"
        stops = f"Stops the {RATE} an hour. You can start it again any time."
        leave = _choice("leave", "Leave it running", "This reminder is hidden until tomorrow.")
        idle = f"{FAN} has been running for 3 hours with no one using it."
        intro, choices = {
            "idle": (f"{idle} What would you like to do?", [
                _choice("self", own, "After this long without work. It has been idle for 3 hours, so it also pauses now.", suggested=True, **{"with": "minutes"}),
                _choice("now", now, stops), leave]),
            "busy": (f"{FAN} is running, and somebody used it a moment ago.", [
                _choice("self", own, "After this long without work.", suggested=True, **{"with": "minutes"}),
                _choice("now", now, "Whoever uses it now would be cut off.")]),
            "on": (f"{FAN} pauses by itself after 1 hour without work. Last checked at 13:05: no one has used it for 23 minutes.", [
                _choice("now", now, stops), _choice("change", "Change how long it waits", "Pauses after this long without work.", **{"with": "minutes"}),
                _choice("end", "Stop pausing it by itself", "It then runs until someone pauses it.")]),
            "paused": (f"{FAN} is paused. Running costs {RATE} an hour.", [
                _choice("self", "Start it, and pause it by itself later", "Pauses after this long without work.", suggested=True, **{"with": "minutes"}),
                _choice("now", "Start it now", "It runs until someone pauses it.")]),
            "wrong": (f"{FAN} is running. Tidewater can't see who uses it, so it can't tell for sure whether somebody does.", [
                _choice("self", own, "Needs one step first: somebody turns on its counter.", disabled=True),
                _choice("now", now, "Somebody may be using it, and would be cut off."), leave]),
            "look": (idle, [_choice("self", own, MAY_NOT, disabled=True), _choice("now", now, MAY_NOT, disabled=True)]),
        }[state]
        doc = self._form(f"{'Start' if state == 'paused' else 'Pause'} {FAN}", intro, choices, {"action": "pause"})
        doc["fields"].append({"key": "show", "label": "show", "kind": "hidden", "default": state})
        if state == "look":
            doc["note"] = {"tone": "attention", "title": "Tidewater may only look here.", "text": "To pause from here, an admin gives it one more level. Or pause it at the wall yourself.",
                           "links": [{"key": "level", "label": "Change what it may do", "go": "level"},
                                     {"key": "wall", "label": "How to pause it at the wall", "url": "https://example.com/fans", "new_window": True}]}
        return doc

    def _form(self, title: str, intro: str, choices: list[dict[str, Any]], plan: dict[str, Any]) -> dict[str, Any]:
        can = [c for c in choices if not c.get("disabled")]
        fields: list[dict[str, Any]] = [{"key": "pick", "label": "What to do", "kind": "choice", "drawn": "cards", "required": True, "choices": choices,
                                         **({"default": can[0]["value"]} if can else {})}]
        if any("with" in c for c in can):
            fields.append({"key": "minutes", "label": "After this long without work", "kind": "choice", "required": True, "default": "60",
                           "help": "This computer does the pausing, so it must be on.", "choices": [{"value": v, "label": w} for v, w in WAITS.items()]})
        said = " ".join(f"{c['label']}: {c['line']}" for c in choices)
        return {"contract": "v1", "kind": "form", "title": title, "intro": intro, "line": f"{intro} {said}", "can": bool(can), "fields": fields,
                "submit": {"label": "Continue", "plan": plan}}

    # ------------------------------------------------------------ step 2, and the yes

    def plan(self, body: dict[str, Any]) -> tuple[int, dict[str, Any]] | None:
        """The answer to a plan request of these cards; None when it is another one's."""
        action = body.get("action")
        if action not in ("pause", "clean", "clean-stop"):
            return None
        if action == "clean-stop":
            return self._planned(body, "Clean 4 blades", ["The step that runs now is finished first", f"Then {FAN} is paused again"], ["The blades that are clean stay clean"],
                                 "Nothing to undo. You can clean the other blades later.", "Stop after this step")
        fields = body.get("fields")
        fields = fields if isinstance(fields, dict) else {}
        pick, show = fields.get("pick"), fields.get("show")
        form = self.form("clean" if action == "clean" else "pause", show if isinstance(show, str) else None)
        assert form is not None
        if pick not in [c["value"] for c in form["fields"][0]["choices"] if not c.get("disabled")]:
            return 422, {"message": "Pick one of the choices.", "problems": {"pick": "pick one of these"}}
        if action == "clean":
            again = pick == "pause"
            return self._planned(body, form["title"], [f"{FAN} starts", "4 blades are cleaned", f"If no one else is using it by then, {FAN} is paused again" if again else f"{FAN} keeps running"],
                                 ["Nothing is taken off the wall"], "Nothing to undo. You can stop between two steps.",
                                 "Start, clean and pause again" if again else "Start and clean", cost="Likely cost: about $0.23.")
        minutes = fields.get("minutes", "60")
        if not isinstance(minutes, str) or minutes not in WAITS:
            return 422, {"message": "Pick how long it may wait.", "problems": {"minutes": "pick how long it may wait"}}
        after = f"After {WAITS[minutes]} without work"
        runs = f"{FAN} keeps running and costs {RATE} an hour"
        if form["title"].startswith("Start"):
            will = [f"{FAN} starts, ready in about five minutes", f"You pay {RATE} an hour while it runs", *([f"{after} this computer pauses it"] if pick == "self" else [])]
            return self._planned(body, form["title"], will, ["It never pauses while somebody uses it"], "Press Pause.", f"Start {FAN}")
        now = show not in ("busy",)
        will, wont, undo, button = {
            "self": (["This computer looks every five minutes whether anybody uses it", f"{after} it pauses {FAN}",
                      *(["It also pauses now, as no one has used it for 3 hours"] if now else [])],
                     ["It never pauses while somebody uses it", "It never starts by itself: someone presses Start", f"If this computer is off, {FAN} keeps running"],
                     "Open this card again and pick “Stop pausing it by itself”.", "Turn on and pause now" if now else "Turn on"),
            "now": ([f"{FAN} pauses in a few minutes", f"You stop paying {RATE} an hour"], ["It stays where it is"], "Press Start. It is back in about five minutes.", f"Pause {FAN}"),
            "leave": (["This reminder is hidden until tomorrow"], [runs], "It shows again tomorrow by itself.", "Leave it running"),
            "change": ([f"{FAN} pauses after {WAITS[minutes]} without work"], ["Nothing else changes"], "Pick the old time here again.", "Save"),
            "end": ([f"Tidewater no longer pauses {FAN} by itself"], [runs], "Open this card and turn it on again.", "Stop pausing it"),
        }[str(pick)]
        return self._planned(body, form["title"], will, wont, undo, button)

    def _planned(self, body: dict[str, Any], title: str, will: list[str], wont: list[str], undo: str, button: str, **more: Any) -> tuple[int, dict[str, Any]]:
        fields = body.get("fields") if isinstance(body.get("fields"), dict) else {}
        return 200, {"status": "planned", "title": title, "will": will, "wont": wont, "undo": undo, "confirm_label": button, "summary": [*will, *wont, undo],
                     "details": f"Made up: {button}, {FAN}", "plan": {"action": body["action"], "pick": (fields or {}).get("pick"), "minutes": (fields or {}).get("minutes")}, **more}

    def apply(self, plan: Any) -> tuple[int, dict[str, Any]] | None:
        """The yes: starts or stops the cleaning, or says what pausing would do. None when the plan is another one's."""
        action = plan.get("action") if isinstance(plan, dict) else None
        if action == "clean":
            self.began, self.stopped = self.clock(), False
            message = f"Starting {FAN}. The cleaning begins by itself once it runs."
            return 200, {"status": "held", "message": message, "result": {"status": "held", "message": message, "calls": []}, "open": f"/v1/pages/{WORK}"}
        if action == "clean-stop":
            if self.began is None or self._step() > 1:
                return 409, {"message": "There is nothing left to stop."}
            self.stopped = True
            return 200, {"status": "done", "message": "It stops after this step."}
        if action != "pause":
            return None
        wait = WAITS.get(str(plan.get("minutes")), "1 hour")
        message, after = {"self": (f"{FAN} pauses by itself from now on.", f"After {wait} without work."), "now": (f"{FAN} is told.", "It takes a few minutes."),
                          "leave": ("Left running.", "The reminder is hidden until tomorrow."), "change": ("Saved.", f"It pauses after {wait} without work."),
                          "end": ("It no longer pauses by itself.", f"{FAN} runs until someone pauses it.")}.get(str(plan.get("pick")), ("Done.", "Made up: nothing changed."))
        return 200, {"status": "done", "message": message, "next": after, "result": {"status": "done", "calls": []}}
