"""Says in the log that it was the memory limit that stopped the sample copy (packaging/sample/tidewater-console-sample.service).

systemd's own words are "Failed with result 'oom-kill'". `tidewater-console sample-stopped` runs after every stop of the copy
(ExecStopPost), in the copy's own memory group, and says it plainly when that group reached its limit. The other services have
the toolkit's bin/memory-note; the copy's words differ, as the next visit starts it and not systemd. It never fails a stop.
"""

from __future__ import annotations

import os
import re
import sys
from pathlib import Path
from typing import Mapping

UNIT = "tidewater-console-sample"
PROC, GROUPS = Path("/proc/self/cgroup"), Path("/sys/fs/cgroup")


def words(env: Mapping[str, str]) -> list[str]:
    """The lines for the log; none when it stopped for any other reason."""
    if env.get("SERVICE_RESULT", "success") == "success":
        return []
    try:
        own = re.search(r"^0::/(.*)$", PROC.read_text(), re.M)
        if not own:
            return []
        group = GROUPS / own[1]
        # "oom" counts this service's own limit only: when the whole computer ran out of memory it stays 0.
        times = re.search(r"^oom (\d+)$", (group / "memory.events").read_text(), re.M)
        if not times or not int(times[1]):
            return []
        limit = (group / "memory.max").read_text().strip()
    except OSError:
        return []
    size = f" of {int(limit) // 1048576} MB" if limit.isdigit() else ""
    return [f"{UNIT} was stopped because it reached its memory limit{size} (MemoryMax). It starts again when someone opens it.",
            f"If this happens again, give it more: sudo systemctl edit {UNIT}"]


def main() -> int:
    """Writes the lines to stderr, which is the service's log. Always 0."""
    for line in words(os.environ):
        print(f"<4>{line}", file=sys.stderr)   # <4>: a warning, as the journal reads it
    return 0
