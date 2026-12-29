"""Changes come only from this console's own pages.

Every request that is not a plain read (GET, HEAD, OPTIONS) must name this console in its Origin header, which every
browser sends with a change and no page on another site can alter. A missing, doubled, "null" or other Origin is refused
before any route reads the request, so nothing is changed. Sec-Fetch-Site, when the browser sends it, must agree: it also
tells http from https on the same host, which Host alone does not.

Not asked of a call that End user services' app proved with its key (end_user_api.py): no browser makes those. Nor of two kinds of address,
which take no cookie as proof of who is calling:
- the identity provider's answer, posted from its own site: proved by its signature or code, and used once;
- the sample tools, which the console's server calls: proved by the signed person header.
"""

from __future__ import annotations

from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from . import errors

READS = ("GET", "HEAD", "OPTIONS")
IDP_ANSWERS = ("/signin/saml/acs", "/signin/oidc/callback")
FROM_APP = "tidewater.end_user_app"  # set in the request's scope by end_user_api.py alone; no header can put it there
TOOLS = ("/sample-tool/", "/sample-tool-costs/", "/sample-tool-glue/", "/sample-tool-redshift/")
OTHER_SITE = "This came from another site, so nothing was changed. Changes are accepted from this console's own pages only."
NO_ORIGIN = ("This did not say which page it came from, so nothing was changed. Changes are accepted from this "
             "console's own pages only.")


def problem(request: Request) -> str | None:
    """Why this request may not change anything, in plain words; None when it may go on."""
    path = request.url.path
    if request.scope.get(FROM_APP) or request.method in READS or (request.method == "POST" and path in IDP_ANSWERS) or path.startswith(TOOLS):
        return None
    sites = [s.strip().lower() for s in request.headers.getlist("sec-fetch-site")]
    if any(s != "same-origin" for s in sites):
        return OTHER_SITE
    origins = [o.strip().lower() for o in request.headers.getlist("origin")]
    if not any(origins):
        return NO_ORIGIN
    hosts = [h.strip().lower() for h in request.headers.getlist("host")]
    if len(origins) != 1 or len(hosts) != 1 or not hosts[0]:
        return OTHER_SITE
    return None if origins[0] in (f"http://{hosts[0]}", f"https://{hosts[0]}") else OTHER_SITE


def refusal(request: Request, words: str) -> Response:
    """The web app and scripts read JSON; a form posted from another site lands the person on a small plain page."""
    if "text/html" in (request.headers.get("accept") or ""):
        return errors.page("Nothing was changed", words, 403)
    return JSONResponse({"error": words, "details": "HTTP 403"}, status_code=403)
