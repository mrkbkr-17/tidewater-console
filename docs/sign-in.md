# Sign-in

The console signs people in through their identity provider, turns their directory groups into console roles, and
hands every plug-in a short-lived signed header naming the person and roles (contract v1, section 5).

**One local sign-in, the owner's.** With `local_signin = "on"`
(what the package installs), the owner makes a name and password in the first run with the setup code, may add an
authenticator app, and keeps that sign-in for good, beside at most one identity provider: IAM Identity Center now
(set up from the console or in the settings), Entra in an update. Some consoles only ever use the owner's sign-in.
There are no other local accounts. Everything about it: [first-run.md](first-run.md).

## Providers

| Provider | Setting | State |
|---|---|---|
| AWS IAM Identity Center (any SAML 2.0 identity provider) | `TIDEWATER_CONSOLE_PROVIDER=identity-center` | Built |
| Microsoft Entra ID over OpenID Connect | `TIDEWATER_CONSOLE_PROVIDER=entra` | Built offline; not yet tried against a real tenant |
| Google Cloud Identity | `google` | Later |
| The owner's own name and password (beside one of the above) | `TIDEWATER_CONSOLE_LOCAL_SIGNIN=on` | Built, [first-run.md](first-run.md) |

A provider answers one question: who is this, and which directory groups are they in
(`tidewater_console/signin/providers.py`). Each has the same interface: `start` (where to send the browser), `finish`
(the identity provider's answer, posted to the provider's `callback` address, to a person and groups), `sign_out_url`.
A new one is a class there, a name in `settings.PROVIDERS` and a line in `make_provider`; routes, roles and sessions
stay as they are.

## Who may sign in, and who is an admin

`tidewater_console/people.py` is the one place that decides; everything else asks it.

With **Sign in with AWS set up from the console** ([first-run.md](first-run.md)), the AWS group for admins is kept with it, in one write (`signin/groups.py`):

- **Admins** open this console, with every tool and every setting.
- Somebody who isn't in it is refused at sign-in and told whom to ask.
- **The admin account** is in no group: an admin always, with a password that works also when AWS sign-in doesn't.

There are no roles for single tools. A `tool-roles.json` from before stays where it is, and nothing reads it.

`TIDEWATER_CONSOLE_ADMIN_GROUP` and `_GROUP_ROLES` count for nothing there. Someone taken out of the group in AWS is refused at their next
sign-in; a sign-in that is open ends after `TIDEWATER_CONSOLE_SESSION_MINUTES` (60) at most, or at once with "Sign out now".

The next part is only for a console whose **settings file** names the identity provider (Docker, by hand).

## Groups to roles, with the provider in the settings file

- `TIDEWATER_CONSOLE_ADMIN_GROUP`: members get the team role (`TIDEWATER_CONSOLE_TEAM_ROLE`, default
  `tidewater_admin`). Required in live mode: whoever sets the console up names this group; there is no default account.
- The team role is admin for every tool; nobody else opens a tool. Such a console **keeps its admin group in the first release**: it may have no owner's
  password, so without the group nobody could run it.
- `TIDEWATER_CONSOLE_GROUP_ROLES`: more groups of admins, `group=tidewater_admin,group=tidewater_admin`. Any other role in it opens nothing, and the
  console's log names it at the start.
- One admin group only: a `,` or `;` in `TIDEWATER_CONSOLE_ADMIN_GROUP` stops the console from starting (such a
  value matched no group, so no one was admin). More groups onto the team: `TIDEWATER_CONSOLE_GROUP_ROLES` as
  `group=tidewater_admin` (the team role). The default was once called `edw_admin`: in settings that do not set
  `TIDEWATER_CONSOLE_TEAM_ROLE`, `group=edw_admin` still means the team role. Group names cannot hold a comma.
- A group that is an ID (a GUID: Entra object IDs, Identity Center group IDs) matches in any letter case; any other
  group name matches exactly as written.
- Not an admin: a person in none of the admins' groups is refused at the sign-in and no session is kept, as with the sign-in set up from the
  console. The server also refuses them every tool by itself, whatever address they type (`tests/test_no_role.py`).
- Taken out of a group (or out of the directory): the console keeps no list of people to remove anyone from; the
  person keeps the groups of their current sign-in until it ends (at most `TIDEWATER_CONSOLE_SESSION_MINUTES`, or at once with
  "Sign out now"), and the next sign-in has the directory's new answer. A person the identity provider no longer lets in cannot sign in.
- There is no "last admin" to protect in the console: the admin group is a setting, required in live mode, and the
  people in it are the directory's. Keep at least one person in that group there.

## Settings > People

For the console's admins only. `people_page.py` reads, `people_groups.py` changes; the routes are written at the top of each.

- **Who is in a group** is read through the S3 tool (`GET /v1/group-people`), with the permission it has already, each time anew. For somebody signed in, the
  groups their sign-in named count. Without the S3 tool, or when AWS refuses, the page lists only people who have signed in here before, and says so.
- **A group shows by its name, never its long ID.** `group-names.json` keeps its name for when AWS can't be asked; a name decides
  nothing. With none known: the name typed at the setup, else "Group with an ID ending in" and the ID's last four signs.
- **AWS's user names and the sign-in's person IDs are not assumed to be the same**, until somebody known by ID is in a group by that very user name. Until
  then the group of somebody not signed in now shows as "Not known". Nobody is matched by name.
- **Another group for admins** needs a check first: one sign-in with AWS, which signs nobody in, in which AWS says the asker is in the new group. For an admin by
  AWS it must be they themselves; for the admin account, whoever signs in. The check counts for ten minutes, for that group, that asker and the sign-in that is on.
- **A change signs out at once** whoever's sign-in opens nothing any more, and nobody else. An admin whose open sign-in is from before they were in the new
  group is one of them, and signs in once more.
- Tidewater never changes people or groups in AWS: the page says what to do there.
- `people.json` beside it lists who has signed in: ID, name, last time, nothing else. The oldest drop off when it is full (about 60 KB).
- Not in sample mode: the made-up admin is the only one there.

## Sessions

A signed cookie (HMAC-SHA256 with a key in an owner-only file, made on first start), HttpOnly, SameSite=Lax,
Secure when the console's address is https. It lasts `TIDEWATER_CONSOLE_SESSION_MINUTES` (60), or less when the
identity provider's session ends sooner. The directory's groups are kept with the sign-in, in the console's memory and not in the cookie;
roles are never kept, but worked out from them on every request. Sign out ends
all current console sessions for that person, clears the browser cookie and continues to the provider's sign-out.
It cannot close other applications or prevent a fresh sign-in through the provider.

## What every answer tells the browser

On every answer of the console (pages, API answers, files, redirects, refusals, failures; `tidewater_console/browser_safety.py`):

| Header | Value | What it does |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'`, scripts and styles from the console's own files only, plus the start page's own script and style by their SHA-256, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'self'`, `object-src 'none'` | a script or a style someone gets into a page does not run or apply; no other site can frame the console |
| `X-Frame-Options` | `DENY` | the same, for older browsers |
| `X-Content-Type-Options` | `nosniff` | a file is never taken for another kind |
| `Referrer-Policy` | `same-origin` | the console's addresses are not passed on to other sites |
| `Cache-Control` | `no-store` | nothing signed-in is kept by the browser or a proxy; only the web app's own files (`/app/assets/`, `/app/brand/`) may be kept |

Cookies: the sign-in (`tw_console`) is HttpOnly, SameSite=Lax, Path=/, Secure when the console's address is https, and lasts no longer
than the sign-in. The signed-out mark (`tw_signed_out`, the value 1) has the same settings but is readable by the page, which needs it.
`tests/test_browser_safety.py` asks every address with every method and fails on an answer or a cookie without them.

- Styles written into a page are not allowed (no `'unsafe-inline'` in `style-src`): a `<style>` or a `style="..."` in HTML does nothing.
  The small plain pages ask for `/app/plain.css` (`errors.py`). In the web app, put styles in a style sheet or set them from the
  script (React's `style={...}` does that, so the charts are untouched); never build HTML text with a style in it. A package that
  writes a `<style>` of its own needs a way round, as the pop-ups' scroll lock has (`web/src/lib/style-singleton.ts`).
- A change to the script or the style in `web/index.html` needs nothing: their SHA-256 are read from the built file. A script in a tag
  (`onclick=`) will not run; set it from the script.
- Not sent: `Strict-Transport-Security`. It covers every port of the console's host name for as long as it says, so it is the
  owner's choice (or the proxy's that ends https).
- A request so broken that the server program refuses it before the console sees it gets that program's bare answer.

- A sign-in is not made longer by using the console; when it ends, the next call answers 401. A page just opened goes to
  sign in and back to the same page. A page in use stays as it is, with anything typed on it, and asks once: "Your sign-in has
  ended", with Sign in again in a new tab. Afterwards the page goes on by itself. A change pressed while the sign-in was over
  is not sent again by itself; the page says it was not sent. If someone else signed in, the page is loaded afresh. A page in
  display mode with no card open goes to sign in by itself, since nobody may be there to press.
- Sign out also leaves a plain mark (`tw_signed_out=1`, not secret, for the session length; the next sign-in clears
  it). Another open tab of the same browser goes to "You are signed out" at once (a tab message), and a tab that meets the mark on a later read shows "You signed out" instead of
  signing straight back in.
- A cookie that is altered, cut, signed with another key, ended, over 4 KB or not plain ASCII is no sign-in (401 on
  every `/api` address). A new session key ends every sign-in.
- A copied cookie works while its session is active. Sign out or expiry invalidates copies too.
  The single console process keeps cookie and person fingerprints and timing information in memory.
  Restarting it ends all sessions. Multiple workers would need a shared session store.
- The console accepts up to two minutes of clock skew before issue, with no grace after expiry.
  Elapsed time also limits the session if the clock falls behind. An expired provider session is refused.
- No lockout for people who sign in through the identity provider: locking an account after failed tries is its job;
  refused answers at the console do not lock the real person out. The owner's own sign-in slows down and then locks
  after wrong tries ([first-run.md](first-run.md)); Identity Center still works then.
- After sign-in the console only goes back to its own pages: `/app` or `/app/...`, no `.` or `..` steps, no control
  characters.

## Changes come from the console's own pages

Every request that is not a plain read must carry an `Origin` header naming this console (the same host and port as the
`Host` header, http or https); every browser sends it with a change, and a page on another site cannot alter it
(`tidewater_console/same_site.py`). A missing, empty, doubled, `null` or other Origin is refused with 403 before anything is
read, and so is a request whose `Sec-Fetch-Site` says anything but `same-origin`. The answer says that nothing was changed
and why: as JSON, or as a small plain page when a form on another site sent the person here.

- A script that changes something through the console's address must send `Origin: <console address>` and a sign-in.
- A proxy in front of the console must pass the browser's `Host` on unchanged, as before.
- The identity provider's answer is the one post taken from another site: it is proved by its signature or code, and
  works once. The sample tool's addresses take the signed person header instead; the cookie is no use there.
- The test of a new metadata file asks AWS for a fresh sign-in (`ForceAuthn`), as a sign-in that is open in AWS can carry the groups from
  before. AWS may not do so, and the console does not check it. Everyday sign-ins and "Test it again" do not ask.
- A sign-in with AWS set up from the console's page: an answer counts only in the browser that asked for it, the test sign-in too. A
  random value in a cookie (`__Host-tw_aws_browser`, 10 minutes, HttpOnly, Secure, `SameSite=None` as AWS posts from its own site) is
  kept with the request and must come back with the answer.
- A sign-in with Entra, or with IAM Identity Center named in the settings file: the same, with the same cookie.
- Not closed where the settings file names IAM Identity Center: an answer nobody asked for, as its AWS access portal tile works that way. So someone with their own sign-in here could make another person's browser sign in as them. They gain no access, but that person
  would work under the wrong name.

## SAML checks

Signature against the identity provider's certificate (only the signed part is read), issuer, audience,
recipient, times with a small skew, an answer to a sign-in started here (or none, from the provider's portal),
no assertion used twice. Pending sign-ins and used assertions are kept in memory (one console process).

## Sample mode

`TIDEWATER_CONSOLE_MODE=sample` (the default): one made-up admin, signed in without a sign-in page, and a stand-in tool,
with a banner on every page. It refuses to start with real sign-in settings or with cloud credentials in its
environment.

## Setting up Identity Center (click by click)

1. IAM Identity Center > Application assignments > Applications > Add application > I have an application I want to set up > SAML 2.0.
2. Display name: the product name. Application ACS URL: `<console address>/signin/saml/acs`. Application SAML
   audience: the value you put in `TIDEWATER_CONSOLE_SAML_SP_ENTITY_ID` (for example `<console address>/signin/saml`).
3. Download the IAM Identity Center certificate; put the file's path in `TIDEWATER_CONSOLE_SAML_IDP_CERT`. Copy the
   sign-in URL to `TIDEWATER_CONSOLE_SAML_IDP_SSO_URL` and the issuer URL to `TIDEWATER_CONSOLE_SAML_IDP_ENTITY_ID`;
   the sign-out URL to `TIDEWATER_CONSOLE_SAML_LOGOUT_URL`.
4. Attribute mappings: Subject `${user:subject}` (any format: the console never reads it); `name` `${user:name}`; `email` `${user:email}`;
   `groups` `${user:groups}`; `username` `${user:preferredUsername}` (the sign-in name; for the names of personal buckets). Signing in works without the last.
   The console keeps the name and the group ids in memory until the sign-in ends.
5. Assigned users and groups: the admin group and any group in `TIDEWATER_CONSOLE_GROUP_ROLES`.

## Entra ID checks

Authorization code with PKCE (S256), the answer posted back (form_post) to `/signin/oidc/callback`, the code swapped
for an ID token with the client secret. The ID token: RS256 only, signed by a key Entra publishes (fetched by kid;
a new kid fetches the keys again, at most once a minute, which picks up key rotation), issuer, audience (client ID),
tenant, times with a small skew, and the nonce of a sign-in started here; each `state` is used once, ten minutes at
most. The person is the token's `oid`. Entra's own refusals show only their short code.

- One tenant only: `common` and `organizations` are refused (other tenants and B2B are later).
- Groups are the `groups` claim: group **object IDs** (GUIDs), so `TIDEWATER_CONSOLE_ADMIN_GROUP` and
  `TIDEWATER_CONSOLE_GROUP_ROLES` name object IDs. Or `TIDEWATER_CONSOLE_ENTRA_GROUPS_CLAIM=roles` uses app roles
  (for example `Console.Admin`) instead.
- Past about 200 groups Entra sends a pointer instead of the list (group overage); the console refuses that sign-in
  and says why, rather than calling Microsoft Graph. Fix: send only groups assigned to the application (step 5).
- The client secret lives in an owner-only file (`TIDEWATER_CONSOLE_ENTRA_CLIENT_SECRET_FILE`), never in the
  environment, and only goes to Entra's token address.

## Setting up Entra ID (click by click)

1. Microsoft Entra admin center > Identity > Applications > App registrations > New registration. Name: the product
   name. Supported account types: this organizational directory only. Redirect URI: Web,
   `<console address>/signin/oidc/callback`.
2. Overview: copy Application (client) ID to `TIDEWATER_CONSOLE_ENTRA_CLIENT_ID` and Directory (tenant) ID to
   `TIDEWATER_CONSOLE_ENTRA_TENANT_ID`.
3. Authentication: Front-channel logout URL `<console address>/signin/signed-out`; leave implicit grant (access and
   ID tokens) off.
4. Certificates & secrets > New client secret. Put the value in a file only you can read (in vi, then
   `chmod 600`) and its path in `TIDEWATER_CONSOLE_ENTRA_CLIENT_SECRET_FILE`. Note when it expires.
5. Token configuration > Add groups claim: Security groups (ID token: Group ID). Then Enterprise applications > the
   app > Properties: Assignment required = Yes; Users and groups: add the admin group and the mapped groups; and in
   the app registration's manifest set `groupMembershipClaims` to `ApplicationGroup`, so only those groups are sent.
6. Settings: `TIDEWATER_CONSOLE_MODE=live`, `TIDEWATER_CONSOLE_PROVIDER=entra`, `TIDEWATER_CONSOLE_URL`,
   `TIDEWATER_CONSOLE_ADMIN_GROUP` (the admin group's object ID), `TIDEWATER_CONSOLE_GROUP_ROLES` (object ID=tidewater_admin, for more groups of admins).
