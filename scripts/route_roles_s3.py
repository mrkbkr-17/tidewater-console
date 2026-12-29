"""Which note S3's service takes at each of its addresses: a table, made by asking.

    python scripts/route_roles_s3.py <a checkout of tidewater-s3> > table.md      (with that checkout's own Python)

The console signs a note with who asks and their role. S3 has to refuse a note without a role, as a console from before the one role
or one gone wrong sends. The addresses and the made-up notes are those of S3's own tests; its AWS is the sample's. The script ends with an
error when a note without a role gets anywhere but the addresses of End user services.
"""

from __future__ import annotations

import sys
import tempfile
from pathlib import Path

S3 = Path(sys.argv[1]).resolve()
sys.path[:0] = [str(S3 / "src"), str(S3 / "tests")]

import test_who_may_change as own  # noqa: E402  (S3's own test of the same)
from tidewater_s3 import web  # noqa: E402

NOTES = {"no note": {}, "no role": own.REFUSED["no role"], "no roles field": own.REFUSED["no roles field"],
         "admin without team": own.REFUSED["no team, admin"], "another word": own.REFUSED["another word"], "admin": own.ADMIN}
FOR_PEOPLE = {web.SELF_SERVICE, web.MY_ACCESS}  # the signed-in person's own list, by who AWS says they are
METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE")


def service(folder: Path) -> web.S3Service:
    sample = own.Sample(own.Settings(), now=lambda: own.NOW, folder=folder)
    clock = own.NOW.timestamp
    return web.S3Service(web.BucketsTool(sample.settings, sample.aws, sample.state, clock=clock), own.SECRET, tool_id=own.OURS,
                         openapi_doc=own.openapi_doc(), clock=clock)


def main() -> int:
    asked = [(m, p) for p in own.addresses() for m in METHODS]
    got: dict[tuple[str, str], list[int]] = {x: [] for x in asked}
    for note in NOTES.values():
        with tempfile.TemporaryDirectory() as folder:  # a service for each note, so none finds what another changed
            svc = service(Path(folder) / "state")
            for method, path in asked:
                got[method, path].append(own.ask(svc, note, method, path, None if method == "GET" else {})[0])
    print(f"# Which note S3 takes at each address\n\nMade by `scripts/route_roles_s3.py`. {len(asked)} calls: {len(asked) // len(METHODS)} addresses, "
          f"each with {', '.join(METHODS)}. A call that S3 has no use for is refused in the same way.\n")
    print("| Method | Address | " + " | ".join(NOTES) + " |\n" + "| --- " * (len(NOTES) + 2) + "|")
    for (method, path), codes in got.items():
        print(f"| {method} | `{path}` | " + " | ".join(map(str, codes)) + " |")
    let_in = [(m, p) for (m, p), codes in got.items() if any(c not in (401, 403) for c in codes[:-1]) and p not in FOR_PEOPLE]
    for method, path in let_in:
        print(f"let in without the admin role: {method} {path}", file=sys.stderr)
    return 1 if let_in else 0


if __name__ == "__main__":
    raise SystemExit(main())
