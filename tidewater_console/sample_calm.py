"""The sample tool's New fan as a calmer form (contract section 4, "A calmer form"): made up, nothing is made.

A required tag without a value, a promise behind a link, rows already set, a lock inside a row, fields that come with another answer, a grey
button, an own answer in a plain box, a line for each choice, an ending after the name and a "?" with its card. Its plan is the calmer one
("A calmer plan"), with the name to type for a hard lock; the yes makes nothing and says so.
"""

from __future__ import annotations

import re
from typing import Any

ACTION = "fan-calm"
FORM = "/v1/forms/new-fan-calm"
SOCKET = re.compile(r"s[0-9]{1,2}")
STEP = re.compile(r"(LOW|OFF):[1-9][0-9]{0,2}")
WRONG = {"cost-center": "Enter a cost-center.", "name": "Use 3 to 40 lower-case letters, digits and dashes for the fan name. For example: crm-dev-fan",
         "socket": "Enter a socket ID, such as s4. A name like left-wall is not the ID.", "quiet": "Enter at least one step for quiet hours, like LOW:30."}

SOLAR_HELP = {"title": "Set up your own solar panel", "lines": ["Power from the wall is right for most fans. With your own panel, you decide when it runs."],
              "steps": ["On the computer the fans run on, sign in as someone who may add a panel.", "Run `fans setup --solar`. It shows what it would add and changes nothing.",
                        "Come back here and open this form again."],
              "see": "You can pick Your own solar panel.", "good_to_know": "If the panel is ever taken away, its fans stop.", "source": "Made up, like the fans."}
SOCKET_HELP = {"title": "Find the socket's ID", "lines": ["Each socket has an ID. The fan is quietest on the one closest to the window."],
               "steps": ["Open the cupboard under the stairs.", "Find the list inside its door.", "Copy the ID of the socket, and enter it here."],
               "see": "An ID like `s4`.", "different": "A name like `left-wall` is not the ID. If the list is gone, ask the person who runs the house.", "source": "Made up, like the fans."}


def _choices(*pairs: tuple[str, str]) -> list[dict[str, Any]]:
    return [{"value": v, "label": label} for v, label in pairs]


def form() -> dict[str, Any]:
    """The form, in the calmer look."""
    guard = {"key": "protection", "label": "Protection", "off": {"field": "kind", "values": ["fast"], "line": "Not available on a high-speed fan"}}
    more = {"key": "more", "label": "Advanced settings", "untouched": "Fan kind and description"}
    fields: list[dict[str, Any]] = [
        {"key": "name", "label": "Fan name", "kind": "text", "required": True, "suggest": "{project}-{env}-fan", "pattern": "^[a-z][a-z0-9-]{2,39}$",
         "missing": WRONG["name"], "wrong": WRONG["name"], "suffix": {"field": "kind", "values": {"fast": "--{socket}--x-fan"}}},
        {"key": "project", "label": "Project", "kind": "choice", "required": True, "allow_other": True, "default": "ana", "pattern": "^[a-z][a-z0-9-]*$",
         "help": "Starts the fan's suggested name.", "missing": "Please name the project, like crm (it starts the fan's name).",
         "other": {"label": "New project's short name", "placeholder": "like crm", "help": "Lower-case letters, digits and dashes. It starts the fan's name.",
                   "wrong": "Use lower-case letters, digits and dashes, starting with a letter. For example: crm"},
         "choices": _choices(("ana", "Personal: just for you (ana)"), ("crm", "crm"), ("finance", "finance"))},
        {"key": "env", "label": "Environment", "kind": "choice", "required": True, "default": "dev", "help": "Goes in the fan's suggested name.",
         "choices": _choices(("dev", "dev"), ("qa", "qa"), ("prod", "prod"))},
        {"key": "power", "label": "Power", "kind": "choice", "required": True, "default": "mains", "help": "Your own solar panel is not set up yet.", "help_card": SOLAR_HELP,
         "choices": [{"value": "mains", "label": "From the wall"}, {"value": "solar", "label": "Your own solar panel", "disabled": True}]},
        {"key": "quiet", "label": "Quiet hours", "kind": "choice", "required": True, "default": "auto", "allow_other": True, "help": "You can change this later.",
         "pattern": r"^(LOW|OFF):[1-9][0-9]{0,2}(\s*,\s*(LOW|OFF):[1-9][0-9]{0,2})*$", "missing": WRONG["quiet"], "wrong": WRONG["quiet"],
         "other": {"inline": True, "entry": "Your own steps…", "label": "Your own steps", "placeholder": "LOW:30", "help": "The speed and after how many minutes, like LOW:30."},
         "choices": [{"value": "auto", "label": "By itself (recommended)", "line": "The fan slows down when no one is in the room."},
                     {"value": "never", "label": "Never", "line": "The fan keeps its speed all night."}],
         "vary": {"field": "kind", "values": {"fast": {"default": "never", "hide": ["auto"], "allow_other": False, "help": "A high-speed fan has no quiet hours."}}}},
        {"key": "tags", "label": "Other tags", "kind": "list", "pairs": True, "source": "tags", "ask_first": True, "hint_first": "Your settings ask for this tag on every fan.",
         "hint": "The project tag is added for you.", "rows": [{"key": "project", "from": "project", "locked": True}, {"key": "cost-center", "locked": True}]},
        {"key": "owner", "label": "Owner", "kind": "choice", "required": True, "default": "ana", "search": True, "row": {"key": "owner", "label": "Owner"},
         "help": "Who is responsible for this fan.", "choices": _choices(("ana", "ana (you)"), ("sam", "sam"), ("house-team", "house-team (group)"))},
        {"key": "lock", "label": "Speed lock", "kind": "choice", "required": True, "default": "off", "group": "Protection", "row": guard,
         "locked": {"key": "protection_locked", "line": "Set to the safe defaults. Most fans never need to change these.", "button": "Change protection",
                    "confirm": "I know which room this fan is for and want to set its protection myself.", "summary": "Speed lock off · guard kept on"},
         "choices": _choices(("off", "Off"), ("soft", "Soft lock"), ("hard", "Hard lock"))},
        {"key": "lock_days", "label": "Lock the speed for (days)", "kind": "number", "group": "Protection", "row": {**guard, "needs": "Lock days are missing"},
         "required_then": {"field": "lock", "values": ["soft", "hard"]}},
        {"key": "kind", "label": "Fan kind", "kind": "choice", "required": True, "default": "standard", "help": "A standard fan is right for almost every room.",
         "row": {**more, "says": {"values": {"standard": "Standard fan", "fast": "High-speed fan"}}},
         "choices": _choices(("standard", "Standard fan"), ("fast", "High-speed fan"))},
        {"key": "socket", "label": "Socket", "kind": "text", "required": True, "row": more, "only_when": {"field": "kind", "values": ["fast"]}, "placeholder": "s4",
         "pattern": "^s[0-9]{1,2}$", "missing": "Enter the socket's ID, such as s4.", "wrong": WRONG["socket"], "help_card": SOCKET_HELP,
         "help": "The ID of the socket closest to the window, for example s4."},
        {"key": "note", "label": "Description", "kind": "text", "row": more, "placeholder": "like Fan for the server room"}]
    return {"contract": "v1", "kind": "form", "title": "New fan", "look": "calm", "line": "Made up: no fan is bought and no network is touched.",
            "promise": {"line": "Quiet, guarded and earthed.", "more": "What does that mean?",
                        "points": ["No one can reach the blades.", "The plug is earthed.", "The last speed is kept when the power goes."],
                        "when": {"field": "kind", "values": {"fast": {"line": "Guarded and earthed.", "points": ["No one can reach the blades.", "The plug is earthed."]}}}},
            "foot": "House: ground floor, the only one turned on in Settings.", "fields": fields, "submit": {"label": "Continue", "plan": {"action": ACTION}}}


def plan(body: dict[str, Any], taken: set[str]) -> tuple[int, dict[str, Any]]:
    """(status, answer) to the form: what is wrong with it, or the plan. taken: the fans' names there are already."""
    f = body.get("fields")
    f = f if isinstance(f, dict) else {}
    wrong: dict[str, str] = {}
    name, kind, quiet, tags = str(f.get("name", "")), f.get("kind"), str(f.get("quiet", "")), f.get("tags")
    if name in taken:
        wrong["name"] = f"There is a fan called {name} already. Use another name."
    elif not re.fullmatch(r"[a-z][a-z0-9-]{2,39}", name):
        wrong["name"] = WRONG["name"]
    if not any(isinstance(t, dict) and t.get("key") == "cost-center" and t.get("value") for t in (tags if isinstance(tags, list) else [])):
        wrong["tags"] = WRONG["cost-center"]
    if kind == "fast" and not SOCKET.fullmatch(str(f.get("socket", ""))):
        wrong["socket"] = WRONG["socket"]
    if quiet not in ("auto", "never") and not all(STEP.fullmatch(s.strip()) for s in quiet.split(",")):
        wrong["quiet"] = WRONG["quiet"]
    if f.get("power") == "solar":
        wrong["power"] = "Your own solar panel is not set up yet. Pick the other one."
    if f.get("protection_locked") is False and f.get("lock") in ("soft", "hard") and not f.get("lock_days"):
        wrong["lock_days"] = "Enter how many days the speed stays locked, like 30."
    if wrong:
        return 422, {"status": "refused", "message": "Check the marked answers.", "problems": wrong}
    full = name + (f"--{f['socket']}--x-fan" if kind == "fast" else "")
    lock = f.get("lock") if f.get("protection_locked") is False and kind != "fast" and f.get("lock") in ("soft", "hard") else None
    words = {x["key"]: {c["value"]: c["label"] for c in x.get("choices", [])} for x in form()["fields"]}
    good = [f"The speed lock can never be turned off again. The speed stays locked for {f['lock_days']} days."] if lock else []
    good += ["The fan runs until you switch it off."]
    good += ["It keeps no last speed: when the power goes, it starts from zero."] if kind == "fast" else ["The last speed is kept when the power goes."]
    own = ", ".join(f"{t['key']}={t.get('value')}" for t in tags if isinstance(t, dict) and t.get("key") not in (None, "", "project")) if isinstance(tags, list) else ""
    rows = [("Project", f.get("project")), ("Environment", f.get("env")), ("Owner", f.get("owner")), ("Power", f.get("power")), ("Quiet hours", quiet), ("Tags", own),
            ("Speed lock", lock or "off"), ("Fan kind", kind), ("Socket", f.get("socket") if kind == "fast" else None), ("Description", f.get("note"))]
    keys = {"Project": "project", "Owner": "owner", "Power": "power", "Quiet hours": "quiet", "Speed lock": "lock", "Fan kind": "kind"}
    told = "The project tag is added for you."
    return 200, {"status": "planned", "plan": {"action": ACTION, "name": full, **({"typed": True} if lock == "hard" else {})}, "title": "Check the new fan",
                 "lead": "Nothing has been made yet. Check this, then make the fan.", "cost": "A fan that stands still costs nothing. You pay for the power it uses.",
                 "good_title": "Good to know before you make it", "good_to_know": good, "confirm_label": "Make fan", "confirm_name": full if lock == "hard" else None,
                 "chosen": [{"label": "Fan name", "value": full, "name": True},
                            *({"label": k, "value": words.get(keys.get(k, ""), {}).get(str(v), str(v))} for k, v in rows if v)],
                 **({"confirm_warning": {"title": "A hard lock can't be undone.", "line": "No one can change the speed before the lock runs out, not even you."}}
                    if lock == "hard" else {}),
                 "summary": [f"Make the fan {full}"], "steps": [f"Make the fan {full}", "Set its quiet hours", "Add its tags"],
                 "details": ["1. MakeFan", "2. SetQuietHours", "3. TagFan", "Also noted:", told], "notes": [told, "This is a sample: the fan is not made."]}


def apply(plan_: dict[str, Any], confirm: Any) -> tuple[int, dict[str, Any]]:
    """The yes. A hard lock needs the name typed; nothing is made, and the answer says so."""
    if plan_.get("typed") and confirm != plan_.get("name"):
        return 422, {"message": "Type the fan's name to confirm.", "problems": {"confirm": "Type the fan's name."}}
    return 200, {"status": "done", "message": "This is a sample: no fan was made.", "next": "Nothing was changed."}
