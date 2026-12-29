"""The sample tool's New fan (contract section 4, "Who can reach it" and "Back and ways on from a plan"): made up, kept in memory.

A form whose way out follows the network, with a firewall group that exists and on and off times; a plan with Back and with a button
that takes its drawback away; and a refusal with the button that puts its reason right. Nothing here reaches a network.
"""

from __future__ import annotations

import re
import threading
from typing import Any

from .amounts import usd
from .sample_times import asked, saves, words

FORM = "/v1/forms/new-fan"
ACTIONS = ("fan-new", "fan-close")
NAME = re.compile(r"[a-z][a-z0-9-]{0,39}")
OWN, SHARED = 3.65, "The network's shared one"
#: network: its label, and the ways out it has
NETS: dict[str, tuple[str, tuple[str, ...]]] = {
    "house": ("House network (suggested) · has a way out to the internet", ("yes", "no")),
    "office": ("Office network · has a shared way out", ("yes", "shared")),
    "back-room": ("Back room · no way out to the internet", ("no",))}
WAYS = {"yes": "Its own public address", "shared": "The network's shared way out", "no": "None"}
NO_REACH = "Remote control and updates will not work."
HELP = {"house": f"Its own address is for updates and remote control. No port is open. About ${OWN} a month. With None, they will not work.",
        "office": "This network has one already, so the fan needs no address of its own.",
        "back-room": f"This network has none, and an address of its own would not help. {NO_REACH}"}


class NewFan:
    """The form, its two plans and which firewall groups are open. Closing one is kept until the sample stops."""

    def __init__(self) -> None:
        self.lock = threading.Lock()
        self.open = {"open-remote"}   # groups that let the internet in, until their port is closed
        self.late = {"opens-later"}   # opened by somebody between the plan and the yes, once: the last step then says no
        self.groups = ["inside-only", "office-only", "open-remote", "opens-later", *(f"fan-group-{n:03d}" for n in range(1, 301))]

    def form(self, key: str, query: dict[str, str]) -> dict[str, Any] | None:
        """The form for a new fan, or the one that closes a group's port. None: there is no such form."""
        if key == "new-fan-close":
            return self.close_form(query.get("group", ""))
        if key != "new-fan":
            return None
        example = query.get("example", "")
        with self.lock:
            opened = set(self.open)
        groups = [] if example == "empty" else self.groups
        net, times = {"group": "Network", "more": False}, {"group": "My own times", "more": False}
        clock = [{"value": f"{h:02d}:00", "label": f"{h:02d}:00"} for h in range(24)]
        reach = [{"value": "default", "label": "The network's default group (suggested)"}, {"value": "group", "label": "A group you already have"}]
        fields: list[dict[str, Any]] = [
            {"key": "name", "label": "Name", "kind": "text", "required": True, "default": "new-fan", "group": "Basics", "more": False,
             "help": "Lower-case letters, digits and dashes."},
            {"key": "network", "label": "Network", "kind": "choice", "required": True, "default": "house", "search": True, **net,
             "choices": [{"value": k, "label": label} for k, (label, _) in NETS.items()]},
            {"key": "address", "label": "Way out to the internet", "kind": "choice", "required": True, "default": "yes", "width": "full", **net,
             "choices": [{"value": k, "label": v} for k, v in WAYS.items()],
             "vary": {"field": "network", "values": {k: {"hide": [w for w in WAYS if w not in has], "help": HELP[k],
                                                         "default": "shared" if "shared" in has else has[0]} for k, (_, has) in NETS.items()}}},
            {"key": "reach", "label": "Who inside your network can reach it", "kind": "choice", "required": True, "width": "full", **net,
             "default": "group" if example == "wrong" else "default", "choices": reach if groups else reach[:1],
             "help": ("With the default group, other fans in the same firewall group can reach it. With a group of yours, its rules decide. "
                      "A group that lets in the internet is refused.") if groups else
             "Other fans in the same firewall group can reach it. You have no other firewall group yet."},
            *([{"key": "wall", "label": "Firewall group", "kind": "choice", "search": True, "width": "full", **net,
                **({"default": "open-remote"} if example == "wrong" else {}), "placeholder": "Search firewall groups",
                "choices": [{"value": g, "label": g + (" · lets in the internet" if g in opened else "")} for g in groups]}] if groups else []),
            {"key": "times", "label": "When it is on", "kind": "choice", "required": True, "default": "never", "group": "On and off times", "more": False, "choices": [
                {"value": "nights", "label": "Off every night and weekend: on Monday to Friday from 08:00 to 18:00"},
                {"value": "own", "label": "My own times: pick the days and the hours"},
                {"value": "never", "label": "Never: it runs until somebody stops it"}]},
            {"key": "days", "label": "On these days", "kind": "choices", "default": ["mon", "tue", "wed", "thu", "fri"], **times,
             "choices": [{"value": d.lower(), "label": d} for d in ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")]},
            {"key": "on", "label": "Start at", "kind": "choice", "default": "08:00", **times, "choices": [{"value": "none", "label": "I start it myself"}, *clock]},
            {"key": "off", "label": "Stop at", "kind": "choice", "default": "18:00", **times, "choices": clock},
            {"key": "time_zone", "label": "Time zone", "kind": "choice", "default": "UTC", "group": "Time zone", "more": False,
             "choices": [{"value": z, "label": z} for z in ("UTC", "Europe/Berlin", "America/New_York")]}]
        return {"contract": "v1", "kind": "form", "title": "New fan", "line": "Made up: no fan is bought and no network is touched.", "fields": fields,
                "submit": {"label": "Continue", "plan": {"action": "fan-new"}}}

    def close_form(self, group: str) -> dict[str, Any] | None:
        """The form that closes the open port of one group."""
        if group not in self.groups:
            return None
        return {"contract": "v1", "kind": "form", "title": "Close the open port",
                "line": f"The firewall group {group} lets anyone on the internet use the remote control. Nothing changes when you press Continue.",
                "fields": [{"key": "pick", "label": "What to do", "kind": "choice", "required": True, "default": "all",
                            "choices": [{"value": "all", "label": "Close it for everyone"}]}],
                "submit": {"label": "Continue", "plan": {"action": "fan-close", "group": group}}}

    @staticmethod
    def ways(wall: str, f: dict[str, Any]) -> list[dict[str, Any]]:
        """The buttons of a refusal for an open group, at the plan and at the last step."""
        return [{"key": "close", "title": "Close the port, then make the fan", "label": "Close it", "form": f"/v1/forms/new-fan-close?group={wall}",
                 "line": "Shows first what changes.", "then": {"action": "fan-new", "fields": f}},
                {"key": "back", "title": "Pick another network or group", "label": "Back to the form", "line": "Your other answers are kept.",
                 "back": {"label": "Back", "form": FORM, "fields": f}}]

    def plan(self, body: dict[str, Any], taken: set[str]) -> tuple[int, dict[str, Any]]:
        """What making the fan costs and does; taken: the names there are. An open group is refused, with the ways out of it."""
        if body.get("action") == "fan-close":
            group = body.get("group")
            if not isinstance(group, str) or group not in self.groups:
                return 404, {"message": "No such firewall group."}
            if group not in self.open:
                return 200, {"status": "nothing to do"}
            return 200, {"status": "planned", "plan": {"action": "fan-close", "group": group}, "confirm_name": None, "title": "Close the port to the internet?",
                         "confirm_label": "Close the port", "summary": ["What will happen", f"- No one on the internet can reach the fans in {group} any more",
                                                                        "", "What will not change", "- Those fans keep running"]}
        f = body.get("fields")
        f = f if isinstance(f, dict) else {}
        wrong, times = self.check(f, taken)
        back = {"label": "Back", "form": FORM, "fields": f}
        wall = f.get("wall") if f.get("reach") == "group" else None
        if not wrong and wall in self.open:
            return 422, {"status": "refused", "message": "This cannot go ahead yet: one thing needs changing first.",
                         "problems": {"wall": f"The firewall group {wall} lets anyone on the internet in, so no fan is made with it."},
                         "ways": self.ways(str(wall), f)}
        if wrong:
            return 422, {"status": "refused", "message": "Check the marked answers.", "problems": wrong}
        name, way = f["name"], f["address"]
        month = 4.0 + (OWN if way == "yes" else 0)
        less = saves(times) if times else None
        bill = [f"Name        {name}", "", "Fan                         $4.00", *([f"Public address              ${OWN}"] if way == "yes" else []),
                f"A month, if it always runs  {usd(month)}", *([f"With its times, about       {usd(month - less)}"] if less else []), "",
                f"Network     {NETS[f['network']][0].split(' · ')[0].removesuffix(' (suggested)')}",
                f"Way out     {SHARED if way == 'shared' else WAYS[way]}", f"Firewall    {wall or 'default'}", f"Times       {words(times) if times else 'Never'}"]
        doc: dict[str, Any] = {"status": "planned", "plan": {"action": "fan-new", "name": name, "times": words(times) if times else None, "wall": wall, "fields": f},
                               "title": f"Make {name}?", "confirm_label": "Make this fan", "confirm_name": None, "summary": bill, "back": back}
        if way == "no":
            shut = f["network"] == "back-room"
            doc |= {"confirm_label": "Make it anyway", "summary": [f"You will not be able to reach this fan. It has no way out to the internet. {NO_REACH}", "", *bill],
                    "ways": [{"key": "way-out", "label": "Use the house network" if shut else "Give it a way out", "line": "It gets its own public address. No port is open.",
                              "plan": {"action": "fan-new", "fields": {**f, "address": "yes", **({"network": "house"} if shut else {})}}}]}
        return 200, doc

    def check(self, f: dict[str, Any], taken: set[str]) -> tuple[dict[str, str], dict[str, Any] | None]:
        """What is wrong by field, and the on and off times that were asked for."""
        times, wrong = asked(f)
        name, net = f.get("name"), f.get("network")
        if not isinstance(name, str) or not NAME.fullmatch(name):
            wrong["name"] = "Use lower-case letters, digits and dashes, starting with a letter."
        elif name in taken:
            wrong["name"] = "There is a fan with this name already."
        if not isinstance(net, str) or net not in NETS:
            wrong["network"] = "Pick a network from the list."
        elif f.get("address") not in NETS[net][1]:
            wrong["address"] = "This network has no such way out. Pick another answer, or another network."
        if f.get("reach") not in ("default", "group"):
            wrong["reach"] = "Pick one of the two."
        elif f["reach"] == "group" and f.get("wall") not in self.groups:
            wrong["wall"] = "Pick a firewall group."
        return wrong, times

    def apply(self, p: dict[str, Any], fans: dict[str, dict[str, Any]]) -> tuple[int, dict[str, Any]]:
        """Makes the fan in fans, or closes the port. A group opened since the plan stops it at this last step."""
        with self.lock:
            if p["action"] == "fan-close":
                if p.get("group") not in self.open:
                    return 409, {"message": "That port is closed already. Nothing changed."}
                self.open.discard(p["group"])
                return 200, {"status": "done", "message": "The port is closed. The fan can be made now."}
            name, wall = p.get("name"), p.get("wall")
            if not isinstance(name, str) or not NAME.fullmatch(name):
                return 422, {"message": "Not a plan this tool made."}
            if wall in self.late:
                self.late.discard(wall)
                self.open.add(wall)
            if wall in self.open and name not in fans and isinstance(p.get("fields"), dict):
                return 200, {"status": "refused", "message": f"The firewall group {wall} lets anyone on the internet in since this plan was made. Nothing was made.",
                             "ways": self.ways(wall, p["fields"])}
            if name in fans or wall in self.open:
                return 409, {"message": "Something changed after this plan was made. Nothing was made."}
            fans[name] = {"name": name, "state": "on", "size": "30 cm", "room": "New", "owner": "", "for": "1 minute", "cost": 4.0, "way": None}
        times = p.get("times")
        return 200, {"status": "done", "message": f"{name} is starting." + (f" Its on and off times are saved: {times}." if isinstance(times, str) else "")}
