"""Reading GitHub's releases for a release candidate (candidate.py): https only, the read token to GitHub alone, checksums."""

from __future__ import annotations

import hashlib
import urllib.request
from pathlib import Path
from typing import IO
from urllib.parse import urlsplit

from tidewater_console.secret_file import WORDS, SecretFileError, read_owner_only

CHUNK = 1024 * 1024
API = "https://api.github.com"


class ReadError(Exception):
    """A read that did not work, in plain words (never with a secret in it)."""


class _SafeRedirect(urllib.request.HTTPRedirectHandler):
    """https only; the GitHub token goes to the host it was meant for, never to the file host after a redirect."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[no-untyped-def]
        """Follow a redirect to https only, without the token when it leads to another host."""
        if not newurl.startswith("https://"):
            raise ReadError("the download redirected away from https")
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and urlsplit(newurl).hostname != urlsplit(req.full_url).hostname:
            new.remove_header("Authorization")
        return new


_OPENER = urllib.request.build_opener(_SafeRedirect)


def https_open(req: urllib.request.Request, timeout: float) -> IO[bytes]:
    """Open a request, https only."""
    if not req.full_url.startswith("https://"):
        raise ReadError("downloads are https only")
    return _OPENER.open(req, timeout=timeout)


def headers(token: str, accept: str) -> dict[str, str]:
    """The headers GitHub asks for, with the token when there is one."""
    h = {"Accept": accept, "User-Agent": "tidewater-console-release", "X-GitHub-Api-Version": "2022-11-28"}
    if token:
        h["Authorization"] = f"Bearer {token}"
    return h


def sha256_of(path: Path) -> str:
    """The checksum of a file, read in pieces."""
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(CHUNK), b""):
            h.update(block)
    return h.hexdigest()


def read_private(path: Path, what: str) -> str:
    """An owner-only secret file's text; "" when it is not there. Anything else wrong with it is a ReadError in
    plain words (never its contents)."""
    try:
        return read_owner_only(path)
    except SecretFileError as e:
        if e.kind == "missing":
            return ""
        raise ReadError(f"{what} {WORDS[e.kind]}") from None
