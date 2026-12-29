"""Offline release set reader. The active file is selected at startup by the installer."""

import re
from pathlib import Path

from . import __version__, json_depth

CONSOLE = "tidewater-console"
KIT = "tidewater-toolkit"
NUMBER = r"(?:0|[1-9][0-9]*)"


def unique(pairs):
    """For the JSON reader: an object's fields, refused when one is there twice (JSON itself would quietly keep the last)."""
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Repeated field in release set")
    return result


def set_number(value):
    """A set's number, like 2026.12.2, as numbers that can be compared. ValueError for anything else."""
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{3}\.(?:0[1-9]|1[0-2])\.[1-9][0-9]*", value):
        raise ValueError("Expected a set like 2026.12.2")
    return tuple(map(int, value.split(".")))


def version(value):
    """A version like 1.2.3 as numbers that can be compared. ValueError for anything else."""
    if not isinstance(value, str) or not re.fullmatch(rf"{NUMBER}(?:\.{NUMBER}){{2}}", value):
        raise ValueError("Expected a version like 1.2.3")
    return tuple(map(int, value.split(".")))


def check_range(name, spec, kit):
    """Raises ValueError unless the toolkit's version (kit) is in the range that the part called name asks for, like ">=0.8,<0.9"."""
    if not isinstance(spec, str):
        raise ValueError(f"{name} needs a toolkit range")
    for term in spec.split(","):
        match = re.fullmatch(r"\s*([<>]=?|==|!=)\s*([0-9]+(?:\.[0-9]+){0,2})\s*", term)
        if not match:
            raise ValueError(f"Invalid toolkit range for {name}")
        op, number = match.groups()
        bound = version(number + ".0" * (2 - number.count(".")))
        if not {"<": kit < bound, ">": kit > bound, "==": kit == bound,
                "<=": kit <= bound, ">=": kit >= bound, "!=": kit != bound}[op]:
            raise ValueError(f"Toolkit version incompatible with {name}")


def read_set(path):
    """The release set in this file, checked. ValueError for one that breaks a rule, OSError for one that cannot be read."""
    with Path(path).open("rb") as stream:
        raw = stream.read(65537)
    if len(raw) > 65536:
        raise ValueError("Release set exceeds 64 KiB")
    return check_doc(json_depth.loads(raw.decode(), object_pairs_hook=unique))


def check_doc(doc):
    """One set, already read as JSON (a file of its own, or one entry of the published list of sets)."""
    fields = {"set", "channel", "contract", "parts", "sha256", "requires", "min_upgrade_from"}
    if not isinstance(doc, dict) or set(doc) != fields:
        raise ValueError("Unexpected or missing release set fields")
    current = set_number(doc["set"])
    floor = doc["min_upgrade_from"]
    if floor is not None and set_number(floor) >= current:
        raise ValueError("Minimum upgrade source must be an earlier set")
    if doc["channel"] not in ("stable", "edge") or doc["contract"] != "v1":
        raise ValueError("Unsupported channel or contract")
    parts, hashes, needs = doc["parts"], doc["sha256"], doc["requires"]
    if not all(isinstance(m, dict) for m in (parts, hashes, needs)) or not {CONSOLE, KIT} <= parts.keys():
        raise ValueError("Expected parts including console and toolkit, checksums and requirements")
    if hashes.keys() != parts.keys() or needs.keys() != parts.keys() - {KIT}:
        raise ValueError("Checksums or requirements do not match the parts")
    kit = version(parts[KIT])
    for name, pin in parts.items():
        if not re.fullmatch("[a-z][a-z0-9-]{0,79}", name):
            raise ValueError("Invalid part name")
        version(pin)
        if not isinstance(hashes[name], str) or not re.fullmatch("[a-f0-9]{64}", hashes[name]):
            raise ValueError(f"Invalid SHA-256 for {name}")
        if name == KIT:
            continue
        rule = needs[name]
        if not isinstance(rule, dict):
            raise ValueError(f"Missing requirements for {name}")
        if name == CONSOLE:
            contracts = rule.get("contracts")
            if (rule.keys() - {"contracts", "toolkit"} or not isinstance(contracts, list)
                    or "v1" not in contracts or not all(isinstance(c, str) and re.fullmatch("v[1-9][0-9]*", c) for c in contracts)):
                raise ValueError("Console must support v1")
            if "toolkit" not in rule:
                continue
        elif rule.keys() != {"contract", "toolkit"} or rule["contract"] != doc["contract"]:
            raise ValueError(f"Incompatible contract or missing requirements for {name}")
        check_range(name, rule["toolkit"], kit)
    return doc


def about(path):
    """For the console's own page on its version: which release it is part of. path: the set's file, or None. A file that cannot be used is said
    under "problem" and stops nothing."""
    info = {"console": __version__}
    # No set file yet is no problem: the setting can name one that is written later.
    if path and Path(path).expanduser().exists():
        try:
            doc = read_set(path)
        except (OSError, ValueError):
            return {**info, "problem": "The release set could not be read or is incompatible."}
        if doc["parts"][CONSOLE] != __version__:
            return {**info, "problem": "The release set names a different console version."}
        info.update({field: doc[field] for field in ("set", "channel", "parts")})
    return info
