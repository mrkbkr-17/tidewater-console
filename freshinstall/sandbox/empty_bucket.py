#!/usr/bin/env python3
"""Remove every object version and delete marker from one sandbox bucket (cleanup.sh calls it after its checks).

Uses the AWS CLI already signed in (AWS_PROFILE), 1000 at a time. Exit 1 if S3 refused any (an object lock);
it never asks to bypass a lock. Needs nothing installed: json_depth.py of the console, read from the same copy of the repository, uses
the standard library only.
"""
import json
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from tidewater_console import json_depth  # noqa: E402


def aws(*args: str) -> dict:
    """One "aws s3api" call's answer; ValueError when it is not a JSON object."""
    out = subprocess.run(["aws", "s3api", *args, "--output", "json"], check=True, capture_output=True, text=True).stdout
    doc = json_depth.loads(out) if out.strip() else {}
    if not isinstance(doc, dict):
        raise ValueError("not a JSON object")
    return doc


def main(bucket: str, region: str) -> int:
    """Delete page after page until none is left: 0, or 1 when S3 refused some."""
    refused = 0
    while True:
        page = aws("list-object-versions", "--region", region, "--bucket", bucket, "--max-items", "1000")
        items = [{"Key": v["Key"], "VersionId": v["VersionId"]} for v in page.get("Versions", []) + page.get("DeleteMarkers", [])]
        if not items:
            return 1 if refused else 0
        res = aws("delete-objects", "--region", region, "--bucket", bucket, "--delete", json.dumps({"Objects": items, "Quiet": True}))
        errors = res.get("Errors", [])
        if errors and len(errors) == len(items):
            print(f"  {len(errors)} version(s) refused, for example: {errors[0].get('Code')}", file=sys.stderr)
            return 1
        refused += len(errors)


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv[1], sys.argv[2]))
    except ValueError as e:  # the AWS CLI's answer could not be read
        print(f"  the AWS CLI's answer was not JSON this script reads ({e})", file=sys.stderr)
        raise SystemExit(1) from None
