"""The release candidate: the newest release of every part, put together as a set, through its gates, then published.

Run it from this repository's top folder:

    python releases/candidate.py prepare --work DIR          pick, download and check the candidate set
    python releases/candidate.py gates --work DIR [--live]   run the gates; --only 1,6 runs some again
    python releases/candidate.py publish --work DIR          write the set into releases/sets (only when all passed)
    python releases/candidate.py list --out sets.json        the published list, from releases/sets (the workflow's step)

prepare takes each part's newest vX.Y.Z tag (releases/parts.json says which parts, and the file each release carries);
the toolkit is the version the plug-ins were built with. It copies the code at those tags, downloads the release files,
works out their sha256 and writes the set file. Nothing is published, installed or changed outside DIR.

Gates: 1 CI green on every part at its tag; 2 the fresh-install test; 3 the live sandbox test (only with --live: it
uses the sandbox AWS account, and refuses any other); 5 the browser check of the console's pages;
6 a changelog entry for people for every part that changes. One that did not run counts as not passed.

publish refuses a file that holds anything made for a test computer (no_test_parts.py). It writes <set>.json and <set>.notes.json; pushing them to main is what publishes (.github/workflows/
release-set.yml). The first set published from a public repository needs the owner's yes: --yes "the owner's words, with the date".

Exit 0 = done, 1 = a gate did not pass or publishing is refused, 2 = it could not be prepared, 3 = nothing new to release.
Settings: TW_FI_GITHUB_TOKEN_FILE, the read-only GitHub token (default as freshinstall/run.sh's; it needs to read
contents and Actions). Gate 3 also needs run.sh's live settings.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tomllib
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

sys.path.insert(0, str(ROOT / "releases"))
import no_test_parts  # noqa: E402
import github_read  # noqa: E402 - beside this file
from tidewater_console import releases, update_check  # noqa: E402

CONSOLE, KIT = releases.CONSOLE, releases.KIT
SETS = ROOT / "releases" / "sets"
TOKEN_FILE = "~/.config/tidewater-console/github-read.token"
MAX_FILE = 2_000_000_000
NOTE_LIMIT = update_check.NOTE_LIMIT
GATES = {"1": "CI on every part", "2": "Fresh install", "3": "Live sandbox test",
         "5": "Browser check of the console", "6": "Changelogs for people"}


class Stop(Exception):
    """Why it stopped, in plain words; code is the exit code."""

    def __init__(self, plain: str, code: int = 2) -> None:
        super().__init__(plain)
        self.code = code


def run(args: list[str], cwd: Path | None = None, env: dict[str, str] | None = None, log: Path | None = None) -> int:
    """A long step, its output in log; its exit code."""
    with (log or Path(os.devnull)).open("ab") as out:
        return subprocess.run(args, cwd=cwd, env={**os.environ, **(env or {})}, stdout=out, stderr=subprocess.STDOUT,
                              stdin=subprocess.DEVNULL, check=False).returncode


def git(*args: str, cwd: Path | None = None) -> str:
    """What git printed, without asking for a password; a failure is a Stop."""
    r = subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, stdin=subprocess.DEVNULL, check=False,
                       env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    if r.returncode != 0:
        raise Stop(f"git {args[0]} failed: {r.stderr.strip()[-200:]}")
    return r.stdout.strip()


sha256 = github_read.sha256_of


def read_json(path: Path) -> Any:
    """The JSON in a file; None when it is missing or broken."""
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def write_json(path: Path, doc: Any) -> None:
    """Write it readable, as the repository keeps it."""
    path.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


# ------------------------------------------------------------------ GitHub and git


class GitHub:
    """Reads only: release files and CI results. The token stays in its file and in the request."""

    def __init__(self, owner: str, opener: Callable[..., Any] = github_read.https_open) -> None:
        self.owner, self.opener = owner, opener
        path = Path(os.environ.get("TW_FI_GITHUB_TOKEN_FILE") or TOKEN_FILE).expanduser()
        self.token = github_read.read_private(path, "the GitHub read token file")

    def _open(self, url: str, accept: str) -> Any:
        req = urllib.request.Request(url, headers=github_read.headers(self.token, accept))
        try:
            return self.opener(req, 60)
        except urllib.error.HTTPError as e:
            raise Stop(f"GitHub answered {e.code} for {url.removeprefix(github_read.API)}"
                       + (" (may the read token see it?)" if e.code in (401, 403, 404) else "")) from None
        except OSError as e:
            raise Stop(f"GitHub did not answer ({e.__class__.__name__})") from None

    def get(self, path: str) -> Any:
        """GitHub's answer about one of the owner's repositories."""
        with self._open(f"{github_read.API}/repos/{self.owner}/{path}", "application/vnd.github+json") as r:
            try:
                return json.loads(r.read(5_000_000))
            except ValueError:
                raise Stop(f"GitHub's answer for {path} is not JSON") from None

    def download(self, part: str, version: str, name: str, dest: Path) -> str:
        """The release file at dest; its sha256, checked against GitHub's own when it gives one."""
        release = self.get(f"{part}/releases/tags/v{version}")
        asset = next((a for a in release.get("assets", []) if a.get("name") == name), None)
        if asset is None or not str(asset.get("url", "")).startswith(github_read.API + "/"):
            raise Stop(f"the release v{version} of {part} carries no file {name}")
        h, size = hashlib.sha256(), 0
        with self._open(asset["url"], "application/octet-stream") as r, dest.open("wb") as out:
            for block in iter(lambda: r.read(github_read.CHUNK), b""):
                size += len(block)
                if size > MAX_FILE:
                    raise Stop(f"{name} is larger than {MAX_FILE} bytes")
                h.update(block)
                out.write(block)
        digest = asset.get("digest")
        if digest and digest != f"sha256:{h.hexdigest()}":
            raise Stop(f"{name} does not match the checksum GitHub lists for it")
        return h.hexdigest()


def origin() -> tuple[str, str]:
    """(the GitHub owner, the address with {part} for the repository) of this copy's origin."""
    url = git("remote", "get-url", "origin", cwd=ROOT)
    m = re.fullmatch(r"(.*[:/])([A-Za-z0-9-]+)/tidewater-console(?:\.git)?", url)
    if not m:
        raise Stop("this copy's origin is not a tidewater-console repository")
    return m[2], f"{m[1]}{m[2]}/{{part}}.git"


def newest_tag(url: str) -> tuple[str, str] | None:
    """(version, commit) of the highest vX.Y.Z tag."""
    found: dict[str, str] = {}
    for line in git("ls-remote", "--tags", url).splitlines():
        commit, _, ref = line.partition("\t")
        m = re.fullmatch(r"refs/tags/v((?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2})(\^\{\})?", ref)
        if m and (m[2] or m[1] not in found):   # the peeled line (^{}) names the commit of an annotated tag
            found[m[1]] = commit
    if not found:
        return None
    best = max(found, key=releases.version)
    return best, found[best]


# ------------------------------------------------------------------ the sets already published


def published(folder: Path | None = None) -> list[dict[str, Any]]:
    """Every set file, oldest first, each checked."""
    out = []
    for f in (folder or SETS).glob("*.json"):
        if update_check.SET_NAME.fullmatch(f.stem):
            doc = releases.read_set(f)
            if doc["set"] != f.stem:
                raise Stop(f"the set file {f.name} holds set {doc['set']}")
            out.append(doc)
    return sorted(out, key=lambda d: releases.set_number(d["set"]))


def next_name(sets: list[dict[str, Any]], today: dt.date) -> str:
    """The next set's name, YEAR.MONTH.NUMBER; a Stop when the date would put it before one that is out."""
    numbers = [releases.set_number(d["set"]) for d in sets]
    n = max((c for y, m, c in numbers if (y, m) == (today.year, today.month)), default=0) + 1
    name = f"{today.year}.{today.month:02d}.{n}"
    if numbers and releases.set_number(name) <= max(numbers):
        raise Stop("a set with a later name is already published: is this machine's date right?")
    return name


# ------------------------------------------------------------------ changelogs (gate 6)

JOB_WORDS = re.compile(r"\b(?:In" r"let job|\d+ (?:tests?|passed)|tests?:? \d+)\b", re.I)   # as tw-release refuses them


def entries(text: str, after: str | None, upto: str) -> list[tuple[str, str]]:
    """(kind, words) of every change in the versions after `after` up to `upto`; ValueError says what is missing."""
    out: list[tuple[str, str]] = []
    parts = re.split(r"(?m)^##[ \t]+", text)
    low = releases.version(after) if after else None
    seen = False
    for section in parts[1:]:
        head, _, body = section.partition("\n")
        m = re.match(r"\[?v?(\d+\.\d+\.\d+)\]?(?:\s|$)", head)
        if not m:
            continue
        v = releases.version(m[1])
        if v > releases.version(upto) or (low is not None and v <= low) or (low is None and m[1] != upto):
            continue
        seen = seen or m[1] == upto
        kind = ""
        for line in body.splitlines():
            if line.startswith("### "):
                kind = line[4:].strip()
            elif kind in ("Breaking", "Added", "Fixed") and re.match(r"[-*] +\S", line):
                out.append((kind, line[1:].strip()))
            elif out and kind and line.startswith("  ") and line.strip():
                out[-1] = (out[-1][0], f"{out[-1][1]} {line.strip()}")
    if not seen:
        raise ValueError(f"no section for {upto}")
    if not out:
        raise ValueError(f"no entry under Breaking, Added or Fixed for {upto}")
    if any(JOB_WORDS.search(words) for _, words in out):
        raise ValueError("an entry talks about jobs or tests, not about what changed for people")
    return out


def plain(words: str) -> str:
    """A changelog line without its links, code marks and bold."""
    return re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", words).replace("`", "").replace("**", "").strip()


def note(changes: list[tuple[str, str]]) -> str:
    """One part's note for the list of sets: whole entries, at most NOTE_LIMIT characters."""
    lines = [f"{kind}: {plain(words)}" for kind, words in changes]
    out = ""
    for i, line in enumerate(lines):
        more = f" And {len(lines) - i} more in the changelog."
        longer = f"{out} {line}".strip()
        if len(longer) + (len(more) if i < len(lines) - 1 else 0) > NOTE_LIMIT:
            return (out + more).strip() if out else line[:NOTE_LIMIT - 1] + "…"
        out = longer
    return out


def notes_of(work: Path, doc: dict[str, Any], previous: dict[str, Any] | None) -> tuple[dict[str, str], bool, list[str]]:
    """(notes by part, whether one is a security fix, what is wrong) for every part that changes."""
    before = (previous or {}).get("parts", {})
    notes, security, wrong = {}, False, []
    for part, v in doc["parts"].items():
        if before.get(part) == v:
            continue
        try:
            got = entries((work / "src" / part / "CHANGELOG.md").read_text(encoding="utf-8"), before.get(part), v)
        except (OSError, ValueError) as e:
            wrong.append(f"{part}: {e if isinstance(e, ValueError) else 'no CHANGELOG.md'}")
            continue
        notes[part] = note(got)
        security = security or any(re.search(r"\bsecurity fix\b", w, re.I) for _, w in got)
    return notes, security, wrong


# ------------------------------------------------------------------ prepare


def built_with(src: Path, part: str) -> tuple[str, str | None]:
    """(toolkit version, commit or None) in a plug-in's uv.lock: what its release image really holds."""
    try:
        lock = tomllib.loads((src / "uv.lock").read_text(encoding="utf-8"))
        kit = next(p for p in lock["package"] if p["name"] == KIT)
        return kit["version"], (kit["source"].get("git", "").partition("#")[2] or None)
    except (OSError, ValueError, KeyError, StopIteration):
        raise Stop(f"{part}: its uv.lock does not say which toolkit it is built with") from None


def kit_range(src: Path, part: str) -> str:
    """The toolkit versions a part's pyproject.toml accepts."""
    project = tomllib.loads((src / "pyproject.toml").read_text(encoding="utf-8"))["project"]
    for dep in project.get("dependencies", []):
        m = re.fullmatch(rf"{KIT}\s*([<>=!][^;\[\]]*)", dep)
        if m:
            return m[1].strip()
    raise Stop(f"{part}: its pyproject.toml names no toolkit range")


def checkout(url: str, part: str, version: str, commit: str, dest: Path) -> None:
    """Copy one part at its tag, and check that the tag is the commit and the version it was picked for."""
    git("-c", "advice.detachedHead=false", "clone", "-q", "--depth", "1", "--branch", f"v{version}", url.format(part=part), str(dest))
    if git("rev-parse", "HEAD", cwd=dest) != commit:
        raise Stop(f"{part}: the tag v{version} moved while it was copied")
    said = tomllib.loads((dest / "pyproject.toml").read_text(encoding="utf-8"))["project"]["version"]
    if said != version:
        raise Stop(f"{part}: the tag v{version} holds version {said}")


def local_name(part: str, version: str, name: str) -> str:
    """The file's name in the release folder: images by part and version, the toolkit's wheel as it is."""
    return name if part == KIT else f"{part}-{version}.tar"


def prepare(work: Path, floor: str | None, today: dt.date, github: Callable[[str], GitHub] = GitHub) -> dict[str, Any]:
    """Pick, download and check the newest parts, and write the set and candidate.json into work."""
    if work.exists() and any(work.iterdir()):
        raise Stop(f"--work {work} is not an empty folder")
    parts = read_json(ROOT / "releases" / "parts.json")
    owner, url = origin()
    sets = published()
    previous = next((d for d in reversed(sets) if d["channel"] == "stable"), None)
    tags: dict[str, tuple[str, str]] = {}
    for part in parts:
        if part != KIT:
            tag = newest_tag(url.format(part=part))
            if tag is None:
                raise Stop(f"{part} has no release yet (no tag like v1.2.3)")
            tags[part] = tag
    (work / "src").mkdir(parents=True)
    (work / "release").mkdir()
    for part, (v, commit) in tags.items():
        checkout(url, part, v, commit, work / "src" / part)
    kits = {part: built_with(work / "src" / part, part) for part in tags if part != CONSOLE}
    if len(set(kits.values())) != 1:
        raise Stop("the plug-ins are built with different toolkits: "
                   + ", ".join(f"{p} with {v}" for p, (v, _) in sorted(kits.items())))
    kit, kit_commit = next(iter(kits.values()))
    listed = git("ls-remote", "--tags", url.format(part=KIT), f"refs/tags/v{kit}", f"refs/tags/v{kit}^{{}}").splitlines()
    if not listed:
        raise Stop(f"the plug-ins are built with toolkit {kit}, which has no release (no tag v{kit})")
    tag_commit = listed[-1].split("\t")[0]
    if kit_commit and kit_commit != tag_commit:
        raise Stop(f"the plug-ins are built with a toolkit commit that is not its release v{kit}")
    tags[KIT] = (kit, tag_commit)
    versions = {p: tags[p][0] for p in parts}
    if previous and previous["parts"] == versions:
        raise Stop(f"nothing new: every part is as in {previous['set']}", 3)
    checkout(url, KIT, kit, tag_commit, work / "src" / KIT)

    gh, sums = github(owner), {}
    for part, v in versions.items():
        name = parts[part]["file"].format(version=v)
        sums[part] = gh.download(part, v, name, work / "release" / local_name(part, v, name))
    doc = {"set": next_name(sets, today), "channel": "stable", "contract": "v1",
           "min_upgrade_from": floor or (previous["set"] if previous else None), "parts": versions,
           "requires": {p: ({"contracts": parts[p]["contracts"]} if p == CONSOLE else
                            {"contract": parts[p]["contract"], "toolkit": kit_range(work / "src" / p, p)})
                        for p in parts if p != KIT},
           "sha256": sums}
    path = work / "release" / f"{doc['set']}.json"
    write_json(path, doc)
    try:
        releases.read_set(path)
    except ValueError as e:
        raise Stop(f"the parts do not fit together: {e}") from None
    if previous:
        # The set people are on: its files must still be the ones it named.
        for part, v in previous["parts"].items():
            if part == KIT or part not in parts:
                continue
            name = parts[part]["file"].format(version=v)
            dest = work / "release" / local_name(part, v, name)
            if not dest.exists():
                gh.download(part, v, name, dest)
            if sha256(dest) != previous["sha256"][part]:
                raise Stop(f"{part} {v} is not the file {previous['set']} was published with")
        write_json(work / "release" / f"{previous['set']}.json", previous)
    cand = {"set": doc["set"], "previous": previous["set"] if previous else None, "owner": owner,
            "commits": {p: c for p, (_, c) in tags.items()}, "gates": {}}
    write_json(work / "candidate.json", cand)
    return cand


# ------------------------------------------------------------------ the gates: each gives (passed, one line)


class Gates:
    """The checks of one candidate. Each gateN gives (passed, what it saw); run() writes that into candidate.json."""

    def __init__(self, work: Path, cand: dict[str, Any], live: bool = False,
                 github: Callable[[str], GitHub] = GitHub, step: Callable[..., int] = run) -> None:
        self.work, self.cand, self.live, self.github, self.step = work, cand, live, github, step
        self.doc = releases.read_set(work / "release" / f"{cand['set']}.json")
        self.previous = releases.read_set(work / "release" / f"{cand['previous']}.json") if cand["previous"] else None

    def out(self, name: str) -> Path:
        """A new folder for one run's report (an earlier run's stays)."""
        n = 1
        while (path := self.work / "reports" / f"{name}-{n}").exists():
            n += 1
        path.parent.mkdir(parents=True, exist_ok=True)
        return path

    def gate1(self) -> tuple[bool, str]:
        """CI passed on the very commit of every part."""
        gh, bad = self.github(self.cand["owner"]), []
        for part, commit in self.cand["commits"].items():
            runs = gh.get(f"{part}/actions/runs?head_sha={commit}&per_page=100").get("workflow_runs", [])
            ci = max((r for r in runs if r.get("path", "").split("@")[0] == ".github/workflows/ci.yml"
                      and r.get("head_sha") == commit), key=lambda r: r.get("run_number", 0), default=None)
            if ci is None:
                bad.append(f"{part}: CI never ran on the release's commit")
            elif ci.get("status") != "completed" or ci.get("conclusion") != "success":
                bad.append(f"{part}: CI is {ci.get('conclusion') or ci.get('status')}")
        return not bad, "; ".join(bad) or f"green on all {len(self.cand['commits'])} parts"

    def _fresh(self, mode: str) -> tuple[bool, str]:
        out = self.out(f"fresh-install-{mode}")
        refs = [a for p in (CONSOLE, "tidewater-s3") for a in ("--ref", f"{p}=v{self.doc['parts'][p]}")]
        code = self.step([str(ROOT / "freshinstall/run.sh"), "--mode", mode, *refs, "--out", str(out)],
                         log=self.work / f"fresh-install-{mode}.log")
        s = read_json(out / "summary.json") or {}
        good, bad = s.get("scenarios_passed", 0), s.get("scenarios_failed", 0)
        why = [f"{x['id']}: {x.get('why')}" for x in s.get("scenarios", []) if x.get("result") != "pass"]
        ok = code == 0 and s.get("passed") is True and good > 0 and not bad
        return ok, f"{good} of {good + bad} scenarios passed" + (
            "" if ok else ". " + ("; ".join(why) or s.get("why") or f"exit {code}")) + f" ({out.name})"

    def gate2(self) -> tuple[bool, str]:
        """The fresh-install test with made-up data."""
        return self._fresh("sample")

    def gate3(self) -> tuple[bool, str]:
        """The same in the sandbox AWS account; only with --live."""
        if not self.live:
            return False, "not run: it uses the sandbox AWS account, so it needs --live"
        profile = os.environ.get("TW_FI_AWS_PROFILE", "")
        if not profile:
            return False, "not run: TW_FI_AWS_PROFILE (the sandbox sign-in) is not set"
        cleanup, env = str(ROOT / "freshinstall/sandbox/cleanup.sh"), {"TW_FI_SANDBOX_PROFILE": profile}
        log = self.work / "sandbox.log"
        # The cleanup's dry run first: its guard stops at any account but the sandbox, before anything is made there.
        if self.step([cleanup], env=env, log=log) != 0:
            return False, "not run: the sign-in is not the sandbox account, or has expired (sandbox.log)"
        ok, detail = self._fresh("live")
        if self.step([cleanup, "--apply"], env=env, log=log) != 0:
            return False, detail + "; the sandbox could not be emptied afterwards (sandbox.log)"
        return ok, detail + "; sandbox emptied"

    def gate5(self) -> tuple[bool, str]:
        """The console's pages in a browser."""
        code = self.step([str(self.work / "src" / CONSOLE / "scripts/web-e2e.sh")], cwd=self.work / "src" / CONSOLE,
                         log=self.work / "browser.log")
        return code == 0, "every page test passed" if code == 0 else f"exit {code} (browser.log)"

    def gate6(self) -> tuple[bool, str]:
        """A changelog entry for each part that changes."""
        notes, _, wrong = notes_of(self.work, self.doc, self.previous)
        return not wrong, "; ".join(wrong) or f"an entry for each of {len(notes)} changed parts"

    def run(self, only: list[str]) -> bool:
        """Run these gates; True when all of them, earlier results too, have passed."""
        for n in only:
            print(f"gate {n}: {GATES[n]} ...", flush=True)
            try:
                ok, detail = getattr(self, f"gate{n}")()
            except (Stop, github_read.ReadError, OSError) as e:
                ok, detail = False, f"could not run: {e}"
            at = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
            self.cand["gates"][n] = {"passed": ok, "detail": " ".join(detail.split())[:600], "at": at}
            print(f"gate {n}: {'passed' if ok else 'NOT PASSED'}: {detail}", flush=True)
            write_json(self.work / "candidate.json", self.cand)   # after each, so a stop part way keeps what is known
            (self.work / "summary.md").write_text(summary(self.cand, self.doc), encoding="utf-8")
        return all_passed(self.cand)


def all_passed(cand: dict[str, Any]) -> bool:
    """Whether every gate has passed; one that did not run has not."""
    return all(cand["gates"].get(n, {}).get("passed") is True for n in GATES)


def summary(cand: dict[str, Any], doc: dict[str, Any]) -> str:
    """summary.md: each gate, its result and what it saw."""
    lines = [f"# Release candidate {cand['set']}: {'PASSED' if all_passed(cand) else 'NOT PASSED'}", "",
             ", ".join(f"{p} {v}" for p, v in doc["parts"].items()) + f". Before it: {cand['previous'] or 'no Stable set'}.",
             "", "| Gate | Result | What it saw |", "|---|---|---|"]
    for n, title in GATES.items():
        g = cand["gates"].get(n)
        lines.append(f"| {n}. {title} | {'not run' if g is None else 'passed' if g['passed'] else 'NOT PASSED'} | "
                     f"{(g or {}).get('detail', '').replace('|', '/')} |")
    return "\n".join(lines) + "\n"


# ------------------------------------------------------------------ publish


def has_yes(folder: Path) -> bool:
    """Whether a published set holds the owner's yes to the first public release."""
    return any(isinstance(n, dict) and isinstance(n.get("yes"), str) and n["yes"].strip()
               for n in map(read_json, folder.glob("*.notes.json")))


def publish(work: Path, cand: dict[str, Any], yes: str | None, folder: Path,
            github: Callable[[str], GitHub] = GitHub) -> list[Path]:
    """The set and its notes written into releases/sets. Refused unless all gates passed on exactly these files."""
    if not all_passed(cand):
        missing = [f"{n} ({GATES[n]})" for n in GATES if cand["gates"].get(n, {}).get("passed") is not True]
        raise Stop("not published: not passed yet: " + ", ".join(missing), 1)
    doc = releases.read_set(work / "release" / f"{cand['set']}.json")
    parts = read_json(ROOT / "releases" / "parts.json")
    for part, v in doc["parts"].items():
        f = work / "release" / local_name(part, v, parts[part]["file"].format(version=v))
        if not f.is_file() or sha256(f) != doc["sha256"][part]:
            raise Stop(f"not published: {f.name} is not the file that was tested", 1)
        if found := no_test_parts.look(f):
            raise Stop(f"not published: parts of the tests: {no_test_parts.said(found)}", 1)
    sets = published(folder)
    newest = next((d["set"] for d in reversed(sets) if d["channel"] == "stable"), None)
    if newest != cand["previous"] or any(d["set"] == doc["set"] for d in sets):
        raise Stop(f"not published: {newest} was published since this candidate was prepared", 1)
    private = github(cand["owner"]).get(CONSOLE).get("private")
    if private is not True and not yes and not has_yes(folder):
        raise Stop("not published: this is the first public release, which needs the owner's yes (--yes)", 1)
    previous = next((d for d in sets if d["set"] == cand["previous"]), None)
    notes, security, wrong = notes_of(work, doc, previous)
    if wrong:
        raise Stop("not published: " + "; ".join(wrong), 1)
    record = {"notes": notes, "security": security, "yes": yes,
              "gates": {n: {"detail": g["detail"], "at": g["at"]} for n, g in sorted(cand["gates"].items())}}
    build_list([*sets, doc], {doc["set"]: record}, folder)   # what the console would read, checked before anything is written
    out = [folder / f"{doc['set']}.json", folder / f"{doc['set']}.notes.json"]
    shutil.copy(work / "release" / out[0].name, out[0])
    write_json(out[1], record)
    return out


def build_list(sets: list[dict[str, Any]], extra: dict[str, Any], folder: Path) -> dict[str, Any]:
    """sets.json: the newest sets with their notes, checked the way the console checks it."""
    out = []
    for doc in sets[-update_check.MAX_SETS:]:
        n = extra.get(doc["set"]) or read_json(folder / f"{doc['set']}.notes.json")
        if not isinstance(n, dict) or "notes" not in n or "security" not in n:
            raise Stop(f"{doc['set']} has no notes file", 1)
        out.append({"set": doc, "notes": n["notes"], "security": n["security"]})
    listed = {"sets": out}
    try:
        update_check.parse(json.dumps(listed))
    except update_check.ListError as e:
        raise Stop(f"the list of sets would be refused by the console: {e}", 1) from None
    return listed


# ------------------------------------------------------------------ the command


def main(argv: list[str] | None = None, github: Callable[[str], GitHub] = GitHub, step: Callable[..., int] = run,
         today: dt.date | None = None) -> int:
    p = argparse.ArgumentParser(prog="candidate.py", description="Pick, test and publish a release set.")
    sub = p.add_subparsers(dest="command", required=True)
    a = sub.add_parser("prepare")
    a.add_argument("--work", type=Path, required=True, help="a new or empty folder")
    a.add_argument("--floor", help="the earliest set it updates from (default: the Stable set before it)")
    a = sub.add_parser("gates")
    a.add_argument("--work", type=Path, required=True)
    a.add_argument("--live", action="store_true", help="also gate 3, in the sandbox AWS account")
    a.add_argument("--only", default=",".join(GATES), help="some gates, like 1,6; the others keep their last result")
    a = sub.add_parser("publish")
    a.add_argument("--work", type=Path, required=True)
    a.add_argument("--yes", help="the owner's yes to the first public release: the owner's words and the date")
    a = sub.add_parser("list")
    a.add_argument("--out", type=Path, required=True)
    a.add_argument("--public", action="store_true", help="the repository is public: the first yes must be on record")
    args = p.parse_args(argv)
    try:
        if args.command == "list":
            if args.public and not has_yes(SETS):
                raise Stop("the repository is public and the owner's yes to the first public release is not on record", 1)
            listed = build_list(published(), {}, SETS)
            if not listed["sets"]:
                raise Stop("no set is published yet", 3)
            write_json(args.out, listed)
            print(listed["sets"][-1]["set"]["parts"][CONSOLE])   # the release that carries the list: the newest set's
            return 0
        work = args.work.resolve()
        if args.command == "prepare":
            cand = prepare(work, args.floor, today or dt.datetime.now(dt.timezone.utc).date(), github)
            print((work / "release" / f"{cand['set']}.json").read_text())
            return 0
        cand = read_json(work / "candidate.json")
        if not isinstance(cand, dict):
            raise Stop(f"no candidate in {work}: run prepare first")
        if args.command == "gates":
            only = args.only.split(",")
            if not set(only) <= GATES.keys():
                p.error(f"--only takes gate numbers: {', '.join(GATES)}")
            ok = Gates(work, cand, args.live, github, step).run(only)
            print(f"{cand['set']}: {'all gates passed' if ok else 'not passed'}. {work / 'summary.md'}")
            return 0 if ok else 1
        for f in publish(work, cand, args.yes, SETS, github):
            print(f"wrote releases/sets/{f.name}")
        print("Commit both and push to main: the release-set workflow publishes the list.")
        return 0
    except Stop as e:
        print(f"Stopped: {e}", file=sys.stderr)
        return e.code
    except github_read.ReadError as e:
        print(f"Stopped: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
