"""Settings > Naming: the shared naming patterns every Tidewater tool reads (one file on this machine).

    GET /api/v1/settings/naming   each service's pattern, example names, where the file is, a fingerprint (console team)
    PUT /api/v1/settings/naming   {patterns: {service: pattern}, base: <fingerprint>}  the whole set afterwards (console team)

The file is the tools' own (the toolkit's naming module reads it; its README has the format): TOML, version 1, one
table per service ([s3], [redshift_schema]) with a pattern. A service the file does not name uses the tool's own
setting (like S3's name_pattern), else the toolkit's default; an empty pattern sent here takes the service out of
the file. Only a service whose tool is plugged into this console is shown (shown: a call that gives the services'
keys; None shows them all, as sample mode does). A pattern the file has for a service that is not shown is kept as it
is at every save, so its row comes back, as it was, when the tool is plugged in. A table for a service this console does not know (another tool's) is ignored, named in `others`, and kept
value for value at every save. Saving checks every pattern the way the tools' adapters do, writes the file aside and renames it
(readable by the tools; nothing secret in it), and refuses when someone else saved since it was read, and when the file
there cannot be read as TOML, since what is in it would be lost. A plain
settings file: no history, no sign-off; whoever is on the console team edits it.

S3's access points have a pattern of their own, in S3's own settings and not in this file. The page shows it and cannot
change it (`shown_only` in the answer). S3 says it in its manifest (`naming: {access_point: pattern}`); an S3 that does
not say it has no such row, as this console cannot know what it uses.
"""

from __future__ import annotations

import hashlib
import re
import tempfile
import threading
import tomllib
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool
from tidewater_toolkit import naming
from tidewater_toolkit.naming import FIELD_RE, MAX_PATTERN, naming_text

from . import guard
from .firstrun import state
from .guard import Who
from .limits import Unreadable, read_json
from .plugins.text import odd_letter

DEFAULT_FILE = naming.DEFAULT_PATH
MAX_SENT = 50
Shown = Callable[[], "set[str]"]
Says = Callable[[], "dict[str, Any] | None"]   # what the S3 tool's manifest says under naming (None: nothing)


@dataclass(frozen=True)
class Service:
    """One service as this page shows it. Its limits are those of the toolkit's adapter for it, which the tools check names with."""

    key: str
    tools: tuple[str, ...]   # the ids of the tool that names things this way (a tool list entry's id or a registered tool's)
    chars: str            # what may stand between the parts, in the page's words
    title: str = ""       # the row's name where it is more than the label and an s; label is the one used inside sentences
    line: str = ""        # what stands under the row's name

    @property
    def adapter(self) -> naming.Adapter:
        """The service's own limits, default pattern and help."""
        return naming.ADAPTERS[self.key]

    @property
    def label(self) -> str:
        """The service's name inside a sentence, like S3 bucket."""
        return self.adapter.label


SERVICES = (
    Service("s3", ("s3", "buckets"), "lowercase letters, digits and single hyphens",
            "S3 buckets and table buckets", "New buckets and new table buckets start with this name. People can edit it."),
    Service("redshift_schema", ("redshift",), "lowercase letters, digits and underscores, starting with a letter"),
)
BY_KEY = {s.key: s for s in SERVICES}
# Made-up parts for the example names the page shows.
EXAMPLE = {"environment": "dev", "region": "us-east-1", "region_short": "use1", "code": "a7f3",
           "account": "111122223333", "purpose": "exports"}
# After the reason a file cannot be read as TOML: a save would lose what is in it.
HELD = "Nothing is saved over it, so nothing in it is lost. Put the file right by hand, or move it away to start a new one here."
SAMPLE_PATTERNS = {"s3": "{scope}-{environment}-{region_short}-{code}"}
# S3's access points: the parts S3 may use, and the page's words. The first sentence stands only while it is true.
POINT_RE = re.compile(r"(?:[a-z0-9-]|{(?:point|project|scope|owner|environment|bucket)})+")
POINT_FROM = "The project and environment come from the bucket."
POINT_KEEP = "Access points you already have keep their names."
SAMPLE_SAYS = {"access_point": "{project}-{environment}-{point}"}


class NamingError(ValueError):
    """Patterns that cannot be saved or read. fields: {"patterns.<service>": plain words}."""

    def __init__(self, message: str, fields: dict[str, str] | None = None) -> None:
        super().__init__(message)
        self.fields = fields or {}


def pattern_problem(svc: Service, pattern: str) -> str | None:
    """Plain words for a pattern the tools would refuse, else None. The toolkit's adapter decides and says why; here its words become a
    sentence, and for a wrong letter between the parts also say which one it is."""
    adapter = svc.adapter
    words = adapter.pattern_problem(pattern)
    if words is None:
        return None
    if words.endswith(adapter.chars):
        odd = odd_letter(FIELD_RE.sub("", pattern), adapter.literal)
        return f"Between the parts {adapter.article} {svc.label} pattern may hold only {svc.chars}; not {odd}."
    return f"{words[0].upper()}{words[1:]}."


def example(svc: Service, pattern: str, who: str) -> str:
    """The name the pattern gives for made-up parts (who: the project, or a person's short name)."""
    return svc.adapter.render(pattern, {**EXAMPLE, "scope": who, "project": who, "owner": "ana-ruiz"})


def access_points(says: dict[str, Any] | None) -> list[dict[str, Any]]:
    """The row for S3's access points, or none when S3 does not say how it names them. A pattern this console cannot
    read gives the row without a pattern and without examples, never one that could be wrong."""
    if not says or "access_point" not in says:
        return []
    said = says["access_point"]
    pattern = said if isinstance(said, str) and len(said) <= MAX_PATTERN and POINT_RE.fullmatch(said) and "{point}" in said else None
    parts = set(FIELD_RE.findall(pattern or ""))
    examples = None
    if pattern and "bucket" not in parts:   # a bucket's name follows the row above, or is a person's own
        def name(who: str) -> str:
            values = {"scope": who, "project": who, "owner": "ana-ruiz", "environment": EXAMPLE["environment"], "point": "loader"}
            return FIELD_RE.sub(lambda m: values[m.group(1)], pattern)
        examples = {"project": name("crm"), "personal": name("ana-ruiz")}
    from_bucket = pattern is None or ("environment" in parts and parts & {"project", "scope"})
    return [{"service": "s3_access_point", "title": "S3 access points", "pattern": pattern, "examples": examples,
             "line": f"{POINT_FROM} {POINT_KEEP}" if from_bucket else POINT_KEEP}]


def s3_says(plugins: Any, lists: Any = ()) -> dict[str, Any] | None:
    """What the plugged-in S3 tool says of its own naming. plugins: the registry's; lists: as in services_of."""
    for p in plugins:
        if p.usable and "s3" in services_of({p.id}, lists):
            return p.manifest.get("naming")
    return None


def services_of(plugged: set[str], lists: Any = ()) -> set[str]:
    """The services whose tool is plugged in. plugged: the ids of the registered tools whose pages show; lists: the
    tool list's entries, since an entry may know a tool by more ids than this file does."""
    out = set()
    for svc in SERVICES:
        ids = set(svc.tools)
        for e in lists:
            if ids & set(e.get("ids") or ()):
                ids |= set(e["ids"])
        if ids & plugged:
            out.add(svc.key)
    return out


def check_patterns(items: Any, known: set[str] | None = None) -> dict[str, str]:
    """{service: pattern} as the tools would read them (empty ones dropped), or NamingError naming the field.
    known: the services shown here; one outside it is refused like a name that is no service, and not listed."""
    if not isinstance(items, dict):
        raise NamingError("Send the patterns as an object of service and pattern.")
    if len(items) > MAX_SENT:  # each one that is not a service is named in the answer, which would be larger than what was sent
        raise NamingError(f"Send at most {MAX_SENT} patterns at once.")
    fields: dict[str, str] = {}
    out: dict[str, str] = {}
    for key, raw in items.items():
        svc = BY_KEY.get(key)
        if svc is not None and known is not None and key not in known:
            fields[f"patterns.{key}"] = f"{svc.label} names have no tool plugged in here, so their pattern is not changed."
            continue
        if svc is None:
            key = key if len(key) <= MAX_PATTERN else key[:MAX_PATTERN] + "…"
            names = ", ".join(k for k in BY_KEY if known is None or k in known) or "none here yet"
            fields[f"patterns.{key}"] = f"{key} is not a service with a naming rule ({names})."
            continue
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            continue
        if not isinstance(raw, str):
            fields[f"patterns.{key}"] = "A pattern is text, like " + svc.adapter.default_pattern + "."
            continue
        words = pattern_problem(svc, raw.strip())
        if words:
            fields[f"patterns.{key}"] = words
        else:
            out[key] = raw.strip()
    if fields:
        raise NamingError("Some patterns need a change: " + " ".join(sorted(set(fields.values()))), fields)
    return out


def fingerprint(text: str | None) -> str:
    """A short mark of the text of the naming or the tags file ("none" without a file): a save names the one it was read with, so nobody
    overwrites a list they did not see."""
    return "none" if text is None else "sha256:" + hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def write_naming(path: Path, patterns: Any, known: set[str] | None = None, keep: dict[str, str] | None = None,
                 others: dict[str, dict[str, Any]] | None = None) -> str:
    """Write the file aside and rename it (0644: the tools read it). Returns the text written. keep: the patterns of
    the services not shown, written as they were; others: the tables of services this console does not know. Not the toolkit's
    files.write_whole, whose words for a failed save are others than this page's."""
    text = naming_text({**check_patterns(patterns, known), **(keep or {})}, others)
    path.parent.mkdir(parents=True, exist_ok=True)
    state.write_bytes(path, text.encode("utf-8"), mode=state.SHARED)
    return text


def file_for(setting: str, sample: bool) -> Path:
    """The naming file: the setting, else the default; sample mode without a setting gets a made-up one."""
    if setting:
        return Path(setting).expanduser()
    if sample:
        path = Path(tempfile.mkdtemp(prefix="tidewater-console-sample-naming-")) / "naming.toml"
        write_naming(path, SAMPLE_PATTERNS)
        return path
    return Path(DEFAULT_FILE).expanduser()


def _others(data: dict[str, Any]) -> dict[str, dict[str, Any]]:
    """The tables for services this console does not know: another tool's, never a mistake."""
    return {k: v for k, v in data.items() if k != "version" and k not in BY_KEY and isinstance(v, dict)}


def _parse(data: dict[str, Any]) -> tuple[dict[str, str], str | None]:
    """The good patterns, and plain words for the mistakes (None: none). Not the toolkit's parse_naming, which refuses the whole file at the
    first look, as a tool must; the page still shows what is good. A mistake in one service's table leaves the
    other services' patterns good, so the page shows them and a save keeps them."""
    if data.get("version", 1) != 1:
        raise NamingError(f"This console reads version 1 naming files, not {data.get('version')!r}.")
    items: dict[str, Any] = {}
    wrong: list[str] = []
    for key, table in data.items():
        if key == "version" or key in _others({key: table}):
            continue
        if not isinstance(table, dict) or set(table) - {"pattern"}:
            wrong.append(f"[{key}] holds one setting, pattern.")
            continue
        items[key] = table.get("pattern")
    try:
        return check_patterns(items), " ".join(wrong) or None
    except NamingError as e:
        good = {k: v for k, v in items.items() if f"patterns.{k}" not in e.fields}
        return check_patterns(good), " ".join([*wrong, str(e)])


def read_naming(path: Path, known: set[str] | None = None, says: dict[str, Any] | None = None) -> dict[str, Any]:
    """What the page shows: each service with its pattern and where it comes from, example names, whether the file
    is there, a fingerprint, and plain words if it is broken. known: the services to show (None: all); says: what S3
    says of its own naming."""
    text, saved, problem, others = _read(path)
    services = []
    for svc in SERVICES:
        if known is not None and svc.key not in known:
            continue
        pattern = saved.get(svc.key) or svc.adapter.default_pattern
        services.append({"service": svc.key, "label": svc.label, "title": svc.title or svc.label + "s", "line": svc.line, "pattern": pattern, "default": svc.adapter.default_pattern,
                         "source": "file" if svc.key in saved else "tool", "fields": sorted(svc.adapter.fields),
                         "chars": svc.chars, "max": svc.adapter.max_len, "help": svc.adapter.help,
                         "examples": {"project": example(svc, pattern, "crm"),
                                      "personal": example(svc, pattern, "ana-ruiz")}})
    return {"file": str(path), "exists": text is not None, "base": "unreadable" if problem and text is None
            else fingerprint(text), "problem": problem, "services": services, "others": list(others or {}),
            "shown_only": access_points(says) if known is None or "s3" in known else []}


def _read(path: Path) -> tuple[str | None, dict[str, str], str | None, dict[str, dict[str, Any]] | None]:
    """The file's text (None: not there or not readable), its patterns, plain words if it is broken, and the tables of
    services this console does not know (None: the file cannot be read as TOML, so nobody can say what a save would lose)."""
    problem = None
    others: dict[str, dict[str, Any]] | None = {}
    try:
        text: str | None = path.read_text(encoding="utf-8")
    except FileNotFoundError:
        text = None
    except OSError as e:
        text, others, problem = None, None, f"The naming file could not be read ({e.strerror or e}). {HELD}"
    except ValueError:  # not text at all
        text, others, problem = None, None, f"The naming file {path} is not plain text. {HELD}"
    saved: dict[str, str] = {}
    wrong: str | None = None
    if text is not None and not text.strip():   # this page always writes something, so an empty file has lost its patterns
        problem = f"The naming file {path} is empty, so its patterns are lost. Saving here writes a good file."
    elif text is not None:
        try:
            data = tomllib.loads(text)
            others = _others(data)
            saved, wrong = _parse(data)
        except NamingError as e:   # a version this console does not read: its patterns may mean something else
            wrong = str(e)
        except (ValueError, RecursionError) as e:   # not TOML
            others = None
            problem = f"The naming file {path} is broken, so the tools refuse new names until it is fixed: {e}. {HELD}"
        if wrong:
            problem = (f"The naming file is broken, so the tools refuse new names until it is fixed: {wrong} "
                       "Saving here writes a good file.")
    return text, saved, problem, others


# One save at a time. Another program that writes the file is not kept out: the tools take no lock on it.
SAVING = threading.Lock()


def build_router(path: Path, who: Who, team_role: str, shown: Shown | None = None, says: Says = lambda: None) -> APIRouter:
    """The page's two addresses. path: the shared file; shown and says: as in the module's text."""
    router = APIRouter()

    def known() -> set[str] | None:
        return None if shown is None else shown()

    def team_or_error(request: Request) -> dict[str, Any] | JSONResponse:
        return guard.allowed(request, who, guard.has(team_role), "Only the console team changes the naming rule.")

    @router.get("/api/v1/settings/naming")
    def get_naming(request: Request) -> Any:
        person = team_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        return read_naming(path, known(), says())

    @router.put("/api/v1/settings/naming")
    async def put_naming(request: Request) -> Any:
        person = team_or_error(request)
        if isinstance(person, JSONResponse):
            return person
        try:
            body = await read_json(request)
        except Unreadable as e:
            # Too large (413), not marked as JSON (415) or not strict JSON (400).
            return JSONResponse({"error": "Send the patterns as JSON." if e.status == 422 else e.words},
                                status_code=400 if e.status == 422 else e.status)
        if not isinstance(body, dict):
            return JSONResponse({"error": "Send {patterns, base}."}, status_code=400)
        return await run_in_threadpool(save, body)

    def save(body: dict[str, Any]) -> Any:
        with SAVING:
            here = known()
            now = read_naming(path, here)
            if body.get("base") != now["base"]:
                return JSONResponse({"error": "Someone saved the naming rule after you opened this page, so nothing "
                                              "was saved. Look at what is there now, then save yours again."}, status_code=409)
            _, saved, problem, others = _read(path)
            if others is None:
                return JSONResponse({"error": problem, "fields": {}}, status_code=422)
            try:
                # A service not shown keeps the pattern the file has for it: its row comes back when its tool is plugged in.
                keep = {} if here is None else {k: v for k, v in saved.items() if k not in here}
                write_naming(path, body.get("patterns"), here, keep, others)
            except NamingError as e:
                return JSONResponse({"error": str(e), "fields": e.fields}, status_code=422)
            except (ValueError, RecursionError):   # another tool's table is nested too deep to write again
                return JSONResponse({"error": f"The naming file {path} holds a table that cannot be written again. {HELD}",
                                     "fields": {}}, status_code=422)
            except OSError as e:
                return JSONResponse({"error": f"The naming file could not be written ({e.strerror or e})."},
                                    status_code=500)
            return {**read_naming(path, here, says()), "saved": True}

    return router
