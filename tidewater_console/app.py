"""The console's server: sign-in, who is looking, the plug-in loader, and the web app at /app/.

    GET  /healthz            up (for a container's health check)
    GET  /api/v1/me          the signed-in person, their roles and the console's own settings the web app shows
    the plug-in loader's routes (plugins/api.py), the sign-in routes (signin/web.py), Settings > AWS connection
    (aws_disconnect.py) and Settings > Tags
    (tag_rules.py: the shared tag rules file every Tidewater tool reads; naming_rules.py: the shared naming patterns)
    GET  /app/...            the web app (one page app: unknown paths get index.html)
"""

from __future__ import annotations

import logging
import os
import tempfile
import time
from pathlib import Path
from typing import Any, Callable
from urllib.parse import quote

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse, Response
from tidewater_toolkit.naming import short_name

from . import __version__, apt, aws_disconnect, browser_safety, catalog, errors, guard, logs, naming_rules, once, own_page, people, people_groups, people_page, releases, same_site, sample, sample_costs, sample_ec2, sample_glue, sample_tell_me, sample_warehouses, session, settings_file, setup_choices, tag_rules, tags_used, team_aws, tell_me, tool_pages, tool_ready, update_check, end_user_api, end_user_app, end_user_counts, end_user_services
from .aws_signin import DeviceSignIn
from .tool_install import api as tool_install_api
from .tool_install.confirmed import in_first_setup
from .tool_install.new_tools import NewTools
from .tool_steps import api as tool_steps_api
from .tool_steps import ids
from .tool_steps import tool_page_api
from .tool_facts import web as tool_facts_web
from .tool_facts.facts import ToolFacts
from .tool_steps.owner import AlreadySetUp, FirstRunOwner, OwnerSetup
from .tool_steps.progress import Progress
from .held import Held
from .limits import BodyLimit
from .plugins import api as plugins_api
from .plugins.client import Caller, PluginError
from .plugins.files_signin import FilesSignIns, KeptRoles
from .plugins.registry import Registry, manifests_dir, plugins_dir
from .plugins.catalog_lists import CatalogBringer
from .plugins.list_key import ListKey
from .plugins.unused import Bringer
from .settings import Settings, load, session_key
from .signin import web as signin_web
from .firstrun import web as firstrun_web
from .firstrun.identity_center import region_of
from .firstrun.state import StateError
from .signin.groups import CONSOLE
from .signin.providers import Person, Provider, ProviderSlot, make_provider


def provider_named(settings: Settings) -> bool:
    """Whether the settings set up an identity provider (with the owner's sign-in on, it is optional)."""
    if settings.provider == "entra":
        return bool(settings.entra.tenant_id or settings.entra.client_id or settings.entra.client_secret_file)
    return settings.saml.any_set()

log = logging.getLogger("tidewater_console")
HERE = Path(__file__).resolve().parent


def web_dir(settings: Settings) -> Path:
    """Where the built web app is: the setting, else the package's own copy, else the build in this repository."""
    if settings.web_dir:
        return Path(settings.web_dir).expanduser()
    packaged = HERE / "web"
    return packaged if packaged.is_dir() else HERE.parent / "web" / "dist"


def create_app(settings: Settings | None = None, *, key: bytes | None = None, caller: Caller | None = None,
               folder: Path | None | str = "setting", provider: Provider | None = None,
               clock: Callable[[], float] = time.time, start_catalog: bool = False,
               owner: OwnerSetup | None = None, settings_problem: str = "", kept: Path | None = None,
               sample_roles: bool = False) -> FastAPI:
    """sample_roles: the sample copy with the installed tools' own samples (sample_programs.py), which ask for a role as in a real
    console: the made-up admin is admin in every tool. Without it a sample's made-up tools go by the person's own roles."""
    settings = settings or load()
    if unknown := settings.unknown_roles():
        log.warning("TIDEWATER_CONSOLE_GROUP_ROLES names a role that opens nothing: %s. Only %s does.", ", ".join(unknown), settings.team_role)
    key = key if key is not None else session_key(settings.session_key_file)
    app = FastAPI(title="Tidewater console", version=__version__, docs_url=None, redoc_url=None, openapi_url=None)
    app.state.settings = settings
    about = releases.about(settings.release_set_file)
    if folder == "setting":
        # Each tool's last good manifest is kept for the next start (never in sample mode: its tools are made up).
        kept = kept or (None if settings.sample else manifests_dir())
        folder = plugins_dir()
        if settings.sample and folder is not None:
            # A folder someone named is made and used (a test run's own folder); the default one is left alone. From the
            # package also when it is there: it holds the real tools.
            if (os.environ.get("TIDEWATER_CONSOLE_PLUGINS_DIR") or "").strip():
                folder.mkdir(parents=True, exist_ok=True)
            elif apt.installed() or not folder.exists():
                folder = Path(tempfile.mkdtemp(prefix="tidewater-console-sample-"))
    caller = caller or Caller()
    caller.team_role = settings.team_role  # the signed header says who holds it ("team")
    registry = Registry(folder if isinstance(folder, Path) else None, caller.fetch_manifest, kept=kept)
    app.state.plugins = registry
    # Each tool's list of what nobody uses, to Costs: by the console itself, in the background, never from a page.
    app.state.unused = Bringer(registry, caller, settings.team_role, list_key=None if settings.sample else ListKey(settings.state_dir))
    app.state.catalog_lists = CatalogBringer(registry, caller, settings.team_role)  # and what it looks after, to Catalog

    def turned(tool: str, on: bool) -> None:
        """A tool was turned on or off: both hear of it at once, not only with the next round."""
        app.state.unused.changed(tool, on)
        app.state.catalog_lists.changed(tool, on)
    caller.turned = turned
    if start_catalog:
        if not settings.sample:  # the sample's Costs is the console's own and has its rows
            app.state.unused.start()
        app.state.catalog_lists.start()  # also in sample mode: real tools on their made-up data can be plugged in there
    if settings.sample and settings.sample_tool and isinstance(folder, Path):
        app.state.sample_tool = sample.install(app, folder, settings.port, settings.team_role)
        app.state.sample_costs = sample_costs.install(app, folder, settings.port, settings.team_role)
        app.state.sample_ec2 = sample_ec2.install(app, folder, settings.port, settings.team_role)
        app.state.sample_warehouses = sample_warehouses.install(app, folder, settings.port, settings.team_role)
        app.state.sample_glue = sample_glue.install(app, folder, settings.port, settings.team_role)
    elif settings.sample and isinstance(folder, Path) and folder.is_dir():
        sample.unplug_leftovers(folder)  # switched off: no made-up tool from an earlier run stays plugged in
    if not settings.sample and provider is None and (not settings.local_signin or provider_named(settings)):
        provider = make_provider(settings)

    sessions = app.state.sessions = session.Sessions(key, clock)
    slot = app.state.provider = ProviderSlot(provider)
    first_run = app.state.first_run = None if settings.sample or not settings.local_signin else \
        firstrun_web.FirstRun(settings, sessions, slot, clock)

    def who(request: Request) -> dict[str, Any] | None:
        p = sessions.check(request.cookies.get(session.COOKIE))
        if p is None or (first_run is not None and not first_run.still_signed_in(p)):
            return None
        # A role this console does not know counts as none (a sample's made-up people have theirs from sample.py).
        if settings.sample:  # the made-up admin's is from sample.py
            return {"id": p["id"], "name": p["name"], "roles": p["roles"]}
        # Worked out on every request, never read from the cookie. people.py alone says who is an admin and who may be here.
        assert access is not None
        owner_here = first_run is not None and p["id"] == signin_web.OWNER_ID
        if not owner_here and not access.lands(p["groups"], mine is not None and mine.on()):
            return None
        roles = access.console_roles(p["id"], p["groups"])
        # Asked again: with Sign in with AWS switched off in between, there was no rule, and no rule is how a provider of the settings
        # file looks, whose admin group counts.
        if first_run is not None and not first_run.still_signed_in(p):
            return None
        aws = sessions.aws_identity(request.cookies.get(session.COOKIE))
        return {"id": p["id"], "name": p["name"], "roles": roles, "groups": p["groups"],
                "short_name": short_name(aws.username) if aws is not None else ""}

    # Who is an admin (people.py): asked on every request and at every call to a tool. Not in sample mode.
    access = app.state.people = None if settings.sample else people.People(
        people.folder_of(settings), settings, lambda: slot.rule,
        first_run.owner.exists if first_run is not None else None, clock,
        first_run.owner.name if first_run is not None else lambda: "")
    if access is not None:
        caller.tool_role = access.role
        sessions.signed_in = access.signed_in
    elif sample_roles:
        caller.tool_role = sample.tool_role(settings.team_role)

    def no_role(p: dict[str, Any]) -> bool:
        """Not an admin: the console is not for them. The pages say the same from
        /api/v1/me (web/src/lib/queries.ts, onlyEndUser)."""
        return settings.team_role not in p["roles"]

    def aws_who(request: Request) -> tuple[str, session.AwsIdentity | None]:
        """For End user services only. Asked after who(): the sign-in stands."""
        value = request.cookies.get(session.COOKIE)
        if settings.sample:
            made_up = sessions.check(value)
            return ("unknown", None) if made_up is None else ("ok", sample_costs.identity(made_up["id"]))
        aws = sessions.aws_identity(value)
        if aws is not None:
            return ("ok" if aws.username else "no_username"), aws
        p = sessions.check(value)
        return ("owner" if settings.local_signin and p is not None and p["id"] == signin_web.OWNER_ID else "unknown"), None

    # End user services and its switch, where this console has it (end_user_services.OFFERED). In sample mode there is no switch: the page is
    # there, with the made-up tools' made-up lists.
    offered = end_user_services.OFFERED
    sample_access = offered and settings.sample and settings.sample_tool
    mine = app.state.end_user_services = None if settings.sample or not offered else end_user_services.Switch(Path(settings.state_dir), slot, clock)
    slot.on_change.append(sessions.end_outside)  # a name from the old directory can be somebody else's in the new one
    if mine is not None:
        slot.on_change.append(mine.provider_changed)
        counts = app.state.end_user_counts = end_user_counts.Counts(Path(settings.state_dir), clock)
        assert access is not None

        def came(person_id: str, name: str) -> None:
            """At every sign-in, so that lines over 90 days old go also while nobody uses the page."""
            access.signed_in(person_id, name)
            counts.tidy()
        sessions.signed_in = came
        app.include_router(end_user_counts.build_router(counts, access, sessions, who))
        kept = own_page.Kept(Path(settings.state_dir))
        slot.on_change.append(kept.clear_all)
        own_shown = app.state.own_shown = own_page.Shown(Path(settings.state_dir))
        if first_run is not None:
            first_run.own_door = mine.on
        start = "/signin/external" if first_run is not None else "/signin/start"
        app.include_router(own_page.build_router(mine.on, who, aws_who, kept, own_shown))
        # Their pages in an app of its own, when that is installed: what is passed on to it, and the API it asks (end_user_api_v1.json).
        own_app = app.state.end_user_app = end_user_app.EndUserApp(folder.parent / end_user_app.FILE if isinstance(folder, Path) else None)
        passes = app.state.end_user_passes = end_user_api.Passes()
        app.include_router(end_user_app.build_router(own_app, passes, mine.on, who, sessions, lambda: plugins_api.files_timeout() + 15,
                                                     own_page.own_door(mine.on, who, aws_who, start, own_shown),
                                                     lambda resp: signin_web.clear_session_cookie(resp, settings)))
        app.include_router(end_user_api.build_router(mine.on, who, aws_who, own_shown, start, lambda p: not no_role(p),
                                                     lambda p: access.who_gives_roles() if no_role(p) else []))

    @app.middleware("http")
    async def one_page_only(request: Request, call_next: Any) -> Response:
        """With End user services on, somebody with no role gets that page and nothing else, whatever the menu shows."""
        if mine is not None and mine.on():
            def shut(method: str, path: str) -> bool:
                return end_user_services.switched_off(own_shown, method, path)
            method, path = request.method, request.scope["path"]
            if end_user_services.refused(method, path, who(request), True, no_role, shut):
                return end_user_services.refusal(own_page.SWITCHED_OFF) if shut(method, path) else end_user_services.refusal()
        return await call_next(request)

    @app.middleware("http")
    async def same_site_posts(request: Request, call_next: Any) -> Response:
        words = same_site.problem(request)  # changes come only from this console's own pages
        return await call_next(request) if words is None else same_site.refusal(request, words)

    @app.get("/healthz")
    def healthz() -> Any:
        return {"ok": True, "version": __version__, "mode": settings.mode}

    @app.get("/api/v1/me")
    def me(request: Request) -> Any:
        p = guard.signed_in(request, who)
        if isinstance(p, JSONResponse):
            return p
        # A damaged settings file (settings_file.py): one plain line, for those who can put it right.
        damaged = {"settings_problem": settings_problem} if settings_problem and settings.team_role in p["roles"] else {}
        hidden = {"aws_disconnect_page": True} if settings.aws_disconnect_page else {}
        # On the console team but not the one who runs setup: the pages then don't ask where setup stands, which is refused.
        no_setup = {"runs_setup": False} if settings.team_role in p["roles"] and not owner.is_owner(p) else {}
        if team is not None and settings.team_role in p["roles"]:
            hidden["aws_address"] = True  # Settings > AWS connection has the team's AWS sign-in, also with no tool to disconnect
        shown = {"end_user_services": True} if sample_access or (mine is not None and mine.on()) else {}
        if mine is not None and shown:  # what an admin chose for everyone's page there
            shown["end_user_page"] = {"help": own_shown.help, "message": own_shown.message, "files": own_shown.on("bucket"),
                                           "download": own_shown.allows("bucket", "download"), "upload": own_shown.allows("bucket", "upload")}
        if access is not None and not access.console_admin(p):
            hidden["ask"] = access.who_gives_roles()  # End user services names somebody to ask
        return {**damaged, **hidden, **no_setup, **shown, "person": {"id": p["id"], "name": p["name"]}, "roles": p["roles"],
                # The name of the console's team role only to who holds it: the page asks no more than "is this one of mine".
                "team_role": settings.team_role if settings.team_role in p["roles"] else "",
                "environment": {"name": settings.environment, "is_prod": settings.environment.lower() in ("prod", "production")}
                if settings.environment else None,
                "product": {"name": settings.product_name},
                "identity": "sample" if settings.sample else "owner" if first_run is not None and p["id"] == "owner"
                else settings.provider,
                "about": about, "signed_in": True, "sample": settings.sample, "other_screens": settings.other_screens}

    by_apt = apt.installed()
    # An apt install asks no address for the list: the packaged catalog.json is the list (catalog.py).
    tools = catalog.Catalog(settings.catalog_file, "off" if settings.sample or by_apt else settings.catalog_url,
                            cache=Path("~/.cache/tidewater-console/plugins.json").expanduser())
    if start_catalog:
        tools.start()
    app.state.catalog = tools

    # Where the team signs in to AWS: the settings file's address, else the one kept in the state folder. Not in sample mode.
    team = app.state.team_aws = None if settings.sample else team_aws.TeamAws(
        (settings.install_aws_start_url, settings.install_aws_region) if settings.install_aws_start_url else None,
        Path(settings.state_dir).expanduser(), lambda url, region, name: DeviceSignIn(url, region, name=name), clock)

    versions: dict[str, tuple[float, str]] = {}   # what apt said, asked again after ten minutes: pages read this often

    def apt_version(package: str) -> str:
        at, found = versions.get(package, (float("-inf"), ""))
        if clock() - at >= 600:
            found = apt.version(package)
            versions[package] = (clock(), found)
        return found

    ready = tool_ready.Ready(lambda: tools.tools, by_apt and not settings.sample)
    before = app.state.tool_pages = tool_pages.ToolPages(lambda: tools.tools, by_apt and not settings.sample, settings.state_dir)
    app.include_router(tool_pages.build_router(before, who, settings.team_role))

    @app.get("/api/v1/catalog")
    def tool_list(request: Request) -> Any:
        """The tools that can plug into this console, each with its state here (installed, available, coming)."""
        p = guard.signed_in(request, who)
        if isinstance(p, JSONResponse):
            return p
        if settings.team_role not in p["roles"]:  # not told which tools there are or are here; "off" draws no card for it
            return {"tools": [], "source": "off", "checked_at": None}
        here = registry.plugins()
        plugged = {x.id: x.state for x in here}
        reported = {x.id: x.manifest["version"] for x in here if x.usable and x.manifest}
        listed = catalog.for_apt(ready.tools(), apt_version) if by_apt else tools.tools
        out = {"tools": catalog.with_states(listed, plugged, reported), "source": tools.source,
               "checked_at": tools.checked_at}
        if owner.is_owner(p) and (new := new_tools.now()):   # only for who may install one: Home says that they are ready to add
            out["new"] = new
        return out

    # Update available: the daily check and Settings > Updates.
    prefs = settings.update_prefs_file
    if settings.sample and settings.update_prefs_file in ("", update_check.PREFS):
        prefs = str(folder / ".updates.json") if isinstance(folder, Path) else ""  # never the real one in sample mode
    updates = update_check.Updates(about, check=settings.update_check, channel=settings.update_channel,
                                   url=settings.update_url or "off", prefs_file=prefs, sample=settings.sample, clock=clock,
                                   by_apt=by_apt, packages=lambda: catalog.apt_packages(tools.tools))
    app.state.updates = updates
    if start_catalog:
        updates.start()
    app.include_router(update_check.build_router(updates, who, settings.team_role))
    def account_of(p: Any) -> str:
        """The AWS account the S3 tool is connected to, asked by the console itself."""
        try:
            at = aws_disconnect.Service(caller, p.registration, {"id": "console", "name": "Tidewater console",
                                                                 "roles": [settings.team_role]}, p.name).connected()
        except (aws_disconnect.CannotTell, PluginError):
            return ""
        return at.account if at is not None else ""

    # The Files page's own sign-in to AWS, one for each console sign-in. None in sample mode; while nobody has said where the team
    # signs in to AWS, the page says who can.
    def held_as(request: Request) -> tuple[bytes, float] | None:
        return sessions.held_as(request.cookies.get(session.COOKIE))

    roles_kept = KeptRoles(None if settings.sample else Path(settings.state_dir).expanduser())
    files_in = app.state.files_in = FilesSignIns(None if team is None else lambda: team.signin("Tidewater"), account_of, clock,
                                                 lambda: team is not None and team.now() is not None, roles_kept)
    sessions.on_gone = files_in.keep_only
    slot.on_change.append(roles_kept.clear)
    if team is not None:
        tries = app.state.aws_tries = team_aws.Tries(team)

        def gone(alive: set[bytes]) -> None:
            files_in.keep_only(alive)
            tries.keep_only(alive)
        sessions.on_gone = gone
        app.include_router(team_aws.build_router(team, tries, who, settings.team_role, held_as))
    app.include_router(plugins_api.build_router(registry, caller, who, settings.team_role, aws_who,
                                                None if not offered else (lambda: mine.on()) if mine is not None else (lambda: sample_access),
                                                caller.tool_role, app.state.unused.words, files_in, held_as,
                                                None if settings.sample else app.state.unused.again,
                                                own_rows=own_shown.of if mine is not None else None,
                                                counts=counts if mine is not None else None))
    if mine is not None:
        def address() -> str:
            """Where people sign in: the address AWS sends them back to, when Identity Center was set up from the console."""
            return (first_run.ic.doc()["base"] if first_run is not None else "") or settings.url.rstrip("/")

        def own_facts() -> dict[str, Any]:
            name = access.users_group() if access is not None and access.rule() is not None else None
            by_rule = access is not None and access.rule() is not None
            return {"users": {"done": name is not None, "name": name or ""} if by_rule else None, "aws_address": team is not None and team.now() is not None}

        def own_held_back() -> str:
            return end_user_services.held_back(mine, registry, own_facts(), own_app.not_yet())
        app.include_router(end_user_services.build_router(mine, registry, caller, who, settings.team_role, address, own_shown, own_facts, own_held_back))
        if first_run is not None:
            first_run.users_on = mine.from_setup
    changes: people_groups.GroupChanges | None = None
    if access is not None:
        app.include_router(people.build_router(access, who, lambda: [p.id for p in registry.plugins()], sessions.end))

        def ask_s3(person: dict[str, Any], path: str, **query: str) -> Any:
            """The groups in AWS, read by the S3 tool with the role it has already; it answers its admins only."""
            s3 = registry.get(ids.plugged(registry, "s3"))
            if s3 is None or not s3.usable or access.role(person, s3.id) != people.ADMIN:
                raise people_page.NoReader
            return caller.call(s3.registration, "GET", path, person, query=query, timeout=20)
        if first_run is not None:
            first_run.aws_groups = lambda person: people_page.names_in_aws(lambda p: ask_s3(p, "/v1/groups"), person)

        def own_page_now() -> dict[str, Any] | None:
            return {"on": mine.on(), "address": address() + signin_web.OWN_DOOR} if mine is not None else None
        app.include_router(people_page.build_router(
            access, who, sessions,
            lambda person, group: ask_s3(person, "/v1/group-people", group=group), lambda person: ask_s3(person, "/v1/groups"),
            lambda: "password" if slot.provider is None else "aws" if slot.rule is not None else "file", own_page_now))
        if first_run is not None:
            changes = people_groups.GroupChanges(first_run, access, slot, sessions, mine, own_held_back if mine is not None else None, clock)
            app.include_router(people_groups.build_router(changes, access, who))
    app.state.tags_file = tag_rules.file_for(settings.tags_file, settings.sample)
    app.include_router(tag_rules.build_router(app.state.tags_file, who, settings.team_role))
    app.include_router(tags_used.build_router(app.state.tags_file, registry, caller, who, settings.team_role, caller.tool_role))
    app.state.naming_file = naming_rules.file_for(settings.naming_file, settings.sample)
    # Only what is installed: a console with the S3 tool alone has no use for a row on Redshift schemas. A
    # service's row shows when its tool's own pages do. Sample mode is left as it was, every service.
    def naming_shown() -> set[str]:
        return naming_rules.services_of({x.id for x in registry.plugins() if x.usable}, tools.tools)
    app.include_router(naming_rules.build_router(app.state.naming_file, who, settings.team_role,
                                                 None if settings.sample else naming_shown,
                                                 (lambda: naming_rules.SAMPLE_SAYS) if settings.sample else
                                                 lambda: naming_rules.s3_says(registry.plugins(), tools.tools)))
    if settings.sample:   # Settings > Tell me, made up, with nothing in it that sends
        app.include_router(sample_tell_me.build_router(sample_tell_me.TellMe(), who, settings.team_role))
    else:   # off until an admin sets it up: until then no tool is asked and nothing is sent (tell_me.py)
        app.state.tell_me = tell_me.TellMe(settings.state_dir, registry, caller, clock)
        app.include_router(tell_me.build_router(app.state.tell_me, who, settings.team_role))
        if start_catalog:
            app.state.tell_me.start()
    if first_run is not None:
        app.include_router(firstrun_web.build_router(first_run, who))

    async def test_answers(request: Request, form: dict[str, str]) -> Response | None:
        """An answer to a test sign-in, from End user services, People or Sign-in: it signs no one in."""
        found = await mine.test_answer(request, form) if mine is not None else None
        if found is None and changes is not None:
            found = await changes.answer(request, form)
        return found if found is not None or first_run is None else await first_run.test_answer(request, form)

    def end_users_on() -> bool:
        return mine is not None and mine.on()

    def lands(groups: tuple[str, ...]) -> str:
        return access.lands(groups, end_users_on()) if access is not None else CONSOLE

    def not_yet(person: Person) -> Response:
        """In neither group. While End user services is off, being in the users group opens nothing, so it is not named."""
        ask = access.who_gives_roles() if access is not None else []
        return own_page.not_yet_page(person.aws.username if person.aws is not None else "", (own_shown.help if mine is not None else "") or (ask[0] if ask else ""),
                                     access.users_group() if access is not None and end_users_on() else None,
                                     access is None or access.rule() is not None)

    app.include_router(signin_web.build_router(settings, sessions, slot, sample.person(settings.team_role), None if settings.sample else test_answers,
                                               lands, not_yet,
                                               first_run.not_working if first_run is not None else None))

    # The first run (docs/first-run.md, docs/tool-steps.md): the setup code and the owner's sign-in (firstrun/), then
    # each installed tool's setup steps, in the same progress store in the state folder, so setup carries on after the
    # page is closed. A sample keeps its progress in a folder of its own, never the real one.
    owner = owner or (FirstRunOwner(first_run) if first_run is not None else AlreadySetUp(settings.team_role))
    data = Path(settings.state_dir).expanduser()
    if settings.sample:
        data = folder / ".tool-steps" if isinstance(folder, Path) else Path(tempfile.mkdtemp(prefix="tidewater-console-sample-"))
    # Connect AWS in one visit (the step "aws-connect"): the tool's six calls are asked of its own service through the
    # caller, for the owner's request; a sample answers with made-up values and reaches nothing.
    from .tool_steps import connect as aws_connect
    tool_steps = tool_steps_api.ToolSteps(registry, caller, Progress(data, clock), owner,
                                          aws_connect.StandIn() if settings.sample else aws_connect.OverCaller(caller),
                                          first_run.account if first_run is not None else None)
    app.state.tool_steps = tool_steps
    if first_run is not None:
        first_run.windows = tool_steps.windows
    app.include_router(tool_steps_api.build_router(tool_steps, who))
    app.include_router(tool_page_api.build_router(tool_steps, who, settings.team_role, caller.tool_role))
    app.include_router(tool_facts_web.build_router(tool_steps, who))
    # The first setup's choices in one place. What each tool may do is asked where it is known; while the helper is at work nothing changes.
    choices = app.state.setup_choices = setup_choices.Choices(tool_steps, first_run, lambda: tools.tools, clock, settings.team_role)
    choices.facts = ToolFacts(tool_steps).now
    choices.installing = lambda: bool((helper := tool_install.now()) and helper.running)
    app.include_router(setup_choices.build_router(choices, who))

    def address_from_setup() -> None:
        """The team's AWS sign-in address, from what the first setup already knows: at the start, when the address is told and when the
        AWS sign-in is turned on. It stops nothing."""
        if team is None:
            return
        team.from_first_setup((choices.kept.read() or {}).get("link", ""), region_in_file())

    def region_in_file() -> str:
        """The region of IAM Identity Center, from the sign-in file AWS gave; "" without one, or when it names none."""
        try:
            active = first_run.ic.active() if first_run is not None else None
        except StateError:
            return ""
        return region_of(active[1]) if active else ""

    if team is not None:
        team.on_address, team.region_known = choices.kept.follow_address, region_in_file

    choices.kept.on_change = address_from_setup
    slot.on_change.append(address_from_setup)
    address_from_setup()
    tool_steps.budget_of = choices.budget_of
    tool_steps.managed = choices.managed
    tool_steps.sample = settings.sample
    tool_steps.make_of = choices.make_of
    tool_steps.answers_of = choices.answers_of
    tool_steps.agreed = lambda tool, person: choices.refusal(tool, person) if in_first_setup(first_run) else ""
    if first_run is not None:   # a console whose tools were turned on from their own pages is not in its first setup
        first_run.tools_on = lambda person: tool_page_api.any_on(tool_steps, person)
        tool_steps.picked.open = first_run.choosing_tools
    tool_steps_api.install_gate(app, owner, settings.sample)
    # The tools chosen in the setup, installed by the helper on this computer (tool_install/). A sample asks no helper.
    tool_install = app.state.tool_install = tool_install_api.ToolInstall(
        "" if settings.sample else settings.tool_install_socket, "" if settings.sample else settings.tool_install_state_file,
        ready.tools, lambda: {p.id for p in registry.plugins()}, dpkg=not settings.sample)
    new_tools = NewTools(data, ready.sure, tool_install.really, lambda: in_first_setup(first_run))
    app.include_router(tool_install_api.build_router(
        tool_install, who, owner.is_owner,
        lambda: in_first_setup(first_run),
        lambda: getattr(app.state, "setup_choices", None), new_tools.dismiss))
    if start_catalog:
        tool_install.resume()
    # Settings > AWS connection: the tools' own services are asked (aws_disconnect.OverTools); a sample has a stand-in.
    # With the setting TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE off the routes are not there ("not found"), /api/v1/me does
    # not name the page, and Settings has no entry for it.
    app.state.aws_leave = aws_disconnect.sample_tools() if settings.sample else \
        aws_disconnect.OverTools(registry, caller, tool_steps.disconnected)
    if settings.aws_disconnect_page:
        app.include_router(aws_disconnect.build_router(app.state.aws_leave, who, settings.team_role, left=aws_disconnect.Left(data)))

    dist = web_dir(settings)

    @app.get("/")
    def root() -> Response:
        return RedirectResponse("/app/", status_code=307)

    @app.get("/app/theme.css")
    def theme() -> Response:
        return Response("", media_type="text/css")

    @app.get(errors.PLAIN_SHEET)
    def plain_styles() -> Response:
        # The small plain pages' look (errors.py): here, not in the build, so a refusal looks right with no web app built.
        return Response(errors.PLAIN_STYLES, media_type="text/css")

    @app.get(firstrun_web.FONTS_AT + "{name}")
    def first_page_font(name: str) -> Response:
        # The first pages' fonts, before anyone signed in: only the names listed there, out of the web app's build.
        files = sorted((dist / "assets").glob(firstrun_web.FONTS[name])) if name in firstrun_web.FONTS else []
        if not files:
            return JSONResponse({"error": "not found"}, status_code=404)
        return FileResponse(files[0], media_type="font/woff2", headers={"Cache-Control": browser_safety.OTHER_FILES})

    @app.get("/app/{path:path}")
    def web(path: str, request: Request) -> Response:
        if mine is not None and signin_web.on_own_page("/app/" + path) and mine.on() and own_app.draws():
            rest = "/app/" + path  # their page before there was an app, where the sign-in still lands
            to = signin_web.OWN_DOOR + quote(rest.removeprefix(signin_web.END_USER_PAGE).rstrip("/"))
            return RedirectResponse(to + (f"?{request.url.query}" if request.url.query else ""), 303)
        index = dist / "index.html"
        if not index.is_file():
            return JSONResponse({"error": "The web app is not built (npm run build in web/)."}, status_code=503)
        try:
            target = (dist / path).resolve()
            found = bool(path) and target.is_file() and dist.resolve() in target.parents and target != index.resolve()
        except (OSError, ValueError):  # a name too long for a file, or one with a NUL: it gave a 500
            found = False
        if found:
            # The web app's own files hold nothing of the person's, so the browser may keep them (browser_safety.py).
            keep = browser_safety.BUILD_FILES if path.startswith("assets/") else browser_safety.OTHER_FILES
            return FileResponse(target, headers={"Cache-Control": keep})
        if path.startswith("assets/"):
            # A file of an older build (a page opened before the console was updated): a 404, never the app's
            # index.html as a script (the browser then reported a script it could not run, and the page "could
            # not be drawn"); the web app says to reload.
            return JSONResponse({"error": "That file is not part of this console's version. Reload the page.",
                                 "details": "HTTP 404"}, status_code=404)
        return FileResponse(index, headers={"Cache-Control": browser_safety.NO_STORE})

    # A route that fails is one log line and plain words (logs.py); outside it, a body over 1 MB or an
    # address that is too long is refused before any route (or the same-site check) reads it. Outermost, every
    # answer, whatever made it, gets the browser safety headers (browser_safety.py).
    errors.install(app)
    app.add_middleware(logs.PlainFailure)
    app.add_middleware(once.Once)  # a change the browser sends again by itself is carried out once
    app.add_middleware(BodyLimit, signed_in=lambda request: who(request) is not None)
    if mine is not None:  # outside the body limit, which asks who is signed in: the app's calls say so with a pass
        app.add_middleware(end_user_api.EndUserApi, secret=own_app.secret, passes=passes, on=mine.on, who=who, aws_who=aws_who, shown=own_shown, clock=clock)
    app.add_middleware(Held, for_app=mine is not None)  # how many requests are at work at once; one more is told the console is busy (held.py)
    app.add_middleware(browser_safety.Safety, written=browser_safety.StartPage(dist / "index.html").written)
    logs.quiet_access_log()
    return app


def app_factory() -> FastAPI:
    """The app as the service runs it, made by uvicorn at the start: the settings file read, the background checks started, and in a sample
    copy the installed tools' own samples and the stop when idle."""
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    s = settings_file.started
    if s.problem:
        log.warning("%s", s.problem)
    from . import on_demand, sample_programs
    settings = load()
    programs = sample_programs.folder(os.environ, settings)
    app = create_app(settings=settings, start_catalog=True, settings_problem=s.problem, sample_roles=programs is not None)
    settings_file.remember(s)
    if programs is not None and app.state.plugins.folder is not None:
        # The sample copy shows the installed tools with their own made-up data (sample_programs.py).
        samples = app.state.sample_programs = sample_programs.Programs(programs, app.state.plugins.folder)
        samples.start()
        app.add_middleware(sample_programs.StopWith, programs=samples)
    if (os.environ.get(on_demand.SETTING) or "").strip() and on_demand.stop is not None:
        # A sample that stops itself when nobody uses it (on_demand.py); __main__ gave the way to stop the server.
        app.add_middleware(on_demand.Idle, seconds=on_demand.idle_seconds(os.environ, app.state.settings),
                           stop=on_demand.stop)
    return app
