"""The console's settings: environment variables, every one with a sensible default (a buyer setting).

    TIDEWATER_CONSOLE_MODE            sample (made-up people and a stand-in tool, no cloud) or live. Default sample.
    TIDEWATER_CONSOLE_PRODUCT_NAME    shown in the menu and the page title. Default Tidewater.
    TIDEWATER_CONSOLE_ENVIRONMENT     a label on every page (dev, prod...). Default none.
    TIDEWATER_CONSOLE_PORT            where it listens. Default 21090.
    TIDEWATER_CONSOLE_URL             its address as people see it (https switches on secure cookies).
    TIDEWATER_CONSOLE_TEAM_ROLE       the role that sees every tool, agent rows and Now. Default tidewater_admin.
                                      Without this setting, edw_admin (the default before) in GROUP_ROLES still means it.
    TIDEWATER_CONSOLE_ADMIN_GROUP     the directory group whose members get the team role (live: required).
    TIDEWATER_CONSOLE_GROUP_ROLES     more groups of admins: "group=<the team role>,group=<the team role>". Any other
                                      role opens nothing, and the log says so when the console starts.
    TIDEWATER_CONSOLE_SESSION_MINUTES how long a sign-in lasts. Default 60.
    TIDEWATER_CONSOLE_LOCAL_SIGNIN    on: the owner's own sign-in (name and password, made in the first run with the
                                      setup code; docs/first-run.md), for good, beside at most one identity provider,
                                      which is then optional and can be set up from the console. Default off.
    TIDEWATER_CONSOLE_LISTEN          lan: HTTPS on every address of this machine, with the certificate it made for
                                      itself; loopback: plain HTTP on 127.0.0.1 only (for an ssh tunnel or a proxy).
                                      Empty (the default): plain HTTP on TIDEWATER_CONSOLE_HOST, else 127.0.0.1.
    TIDEWATER_CONSOLE_STATE_DIR       the owner, the setup code, the certificate and what was set up from the console
                                      (owner-only files). Default ~/.config/tidewater-console; the package: its data folder.
    TIDEWATER_CONSOLE_SESSION_KEY_FILE  the key that signs sessions; made (owner-only) when missing.
                                      Default ~/.config/tidewater-console/session.key
    TIDEWATER_CONSOLE_PROVIDER        the sign-in provider in live mode. Default identity-center.
    TIDEWATER_CONSOLE_SAML_IDP_SSO_URL, _SAML_IDP_ENTITY_ID, _SAML_IDP_CERT (PEM text or a file),
    TIDEWATER_CONSOLE_SAML_SP_ENTITY_ID, _SAML_ACS_URL, _SAML_LOGOUT_URL   the SAML application's settings.
    TIDEWATER_CONSOLE_ENTRA_TENANT_ID   provider entra: the directory (tenant) ID, a GUID (one tenant only).
    TIDEWATER_CONSOLE_ENTRA_CLIENT_ID   the app registration's application (client) ID.
    TIDEWATER_CONSOLE_ENTRA_CLIENT_SECRET_FILE  a file holding the client secret, owner-only (never the secret itself).
    TIDEWATER_CONSOLE_ENTRA_REDIRECT_URL  Default <TIDEWATER_CONSOLE_URL>/signin/oidc/callback.
    TIDEWATER_CONSOLE_ENTRA_GROUPS_CLAIM  groups (security groups, the default) or roles (app roles).
    TIDEWATER_CONSOLE_ENTRA_AUTHORITY     Default https://login.microsoftonline.com (another for national clouds).
    TIDEWATER_CONSOLE_OTHER_SCREENS   links under Other screens: "Label|https://...;Label|https://...". Empty.
    TIDEWATER_CONSOLE_WEB_DIR         the built web app. Default: web/dist beside this package.
    TIDEWATER_CONSOLE_PLUGINS_DIR     where tools register (plugins/registry.py). A sample console from the Debian package
                                      uses a temporary folder, unless its settings file names one.
    TIDEWATER_CONSOLE_MANIFESTS_DIR   where each tool's last good description is kept, so a tool that is down when the
                                      console starts keeps its menu entry. Default ~/.cache/tidewater-console/manifests;
                                      empty keeps none. Not used in sample mode.
    TIDEWATER_CONSOLE_SAMPLE_TOOL     sample mode only: on or off ("off" leaves the stand-in tools out and unplugs any
                                      an earlier sample run registered in the folder). Default on.
    TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE  on or off: whether Settings > AWS connection is served (its page by its
                                      address, and its two routes). Default on; off: the page and the routes
                                      answer "not found", and nothing in Settings leads there.
    TIDEWATER_CONSOLE_TAGS_FILE       the shared tag rules every Tidewater tool reads (Settings > Tags edits it).
                                      Default TIDEWATER_TAGS_FILE, else ~/.config/tidewater/tags/tags.toml; sample mode
                                      without it: a made-up file in a temporary folder.
    TIDEWATER_CONSOLE_NAMING_FILE     the shared naming patterns every Tidewater tool reads (Settings > Naming edits
                                      it). Default TIDEWATER_NAMING_FILE, else ~/.config/tidewater/naming/naming.toml;
                                      sample mode without it: a made-up file in a temporary folder.

    TIDEWATER_CONSOLE_SAMPLE_PROGRAMS  sample mode only: the folder the packages put the tools in (/opt/tidewater). Each
                                      tool there is shown with its own made-up data (sample_programs.py). Default: none.
    TIDEWATER_CONSOLE_IDLE_STOP_MINUTES  sample mode only: the console stops itself after this many minutes without a
                                      request (on_demand.py; the sample copy is started again by its socket). Default: never.

    TIDEWATER_CONSOLE_TOOL_INSTALL_SOCKET, _TOOL_INSTALL_STATE_FILE  the helper that installs the tools chosen in the
                                      setup (tool_install/): where it listens and the file it writes. Defaults
                                      /run/tidewater-installer/helper.sock and /var/lib/tidewater-installer/state.json;
                                      off: the console installs no tools.
    TIDEWATER_CONSOLE_INSTALL_AWS_START_URL, _INSTALL_AWS_REGION  the AWS access portal and its region for each
                                      person's own sign-in (device code) on a bucket's Files page (plugins/files_signin.py). Default region us-east-1.
    TIDEWATER_CONSOLE_SETTINGS_FILE   a TOML file with any of these, named without TIDEWATER_CONSOLE_ and in small
                                      letters (mode = "live"). A variable that is set wins. The Debian package uses
                                      /etc/tidewater/console/settings.toml. Default: no file. A damaged file does not
                                      stop the console: it keeps its last good settings (settings_file.py).

Nothing secret is read from here: the session key lives in its own owner-only file.
"""

from __future__ import annotations

import errno
import os
import re
import secrets
import stat
import tomllib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Mapping, MutableMapping

from . import apt
from .secret_file import WORDS, SecretFileError, read_owner_only

MODES = ("sample", "live")
PROVIDERS = ("identity-center", "entra")
GUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
ENTRA_CLAIMS = ("groups", "roles")
ROLE = re.compile(r"[a-z_]{2,40}")
TEAM_ROLE = "tidewater_admin"  # the console team's role, unless TIDEWATER_CONSOLE_TEAM_ROLE names another
OLD_TEAM_ROLE = "edw_admin"  # what it was called before: saved settings may still name it (load)
# Sample mode refuses to start beside real cloud credentials (docs/console-plugins.md section 9).
# Besides keys and profiles: a credentials file named elsewhere, a web identity token, a container's credentials
# address, an Azure certificate or federated token, and a Google access token: each of these would hand a sample console a real account.
CLOUD_CREDENTIALS = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE",
                     "AWS_SHARED_CREDENTIALS_FILE", "AWS_WEB_IDENTITY_TOKEN_FILE", "AWS_CONTAINER_CREDENTIALS_FULL_URI",
                     "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", "AZURE_CLIENT_SECRET", "AZURE_CLIENT_CERTIFICATE_PATH",
                     "AZURE_FEDERATED_TOKEN_FILE", "GOOGLE_APPLICATION_CREDENTIALS", "GOOGLE_OAUTH_ACCESS_TOKEN",
                     "CLOUDSDK_AUTH_ACCESS_TOKEN")
# An on/off setting takes these words only: "false" or "no" read as on would leave a switch on that someone meant off.
SWITCH = {"on": True, "off": False}
# What a settings file may name (tests/test_apt.py keeps it the same as what the code reads).
IN_FILE = frozenset("""
    mode product_name environment port host url team_role admin_group group_roles session_minutes session_key_file
    provider saml_idp_sso_url saml_idp_entity_id saml_idp_cert saml_sp_entity_id saml_acs_url saml_logout_url
    entra_tenant_id entra_client_id entra_client_secret_file entra_redirect_url entra_groups_claim entra_authority
    other_screens web_dir plugins_dir plugin_timeout work_timeout chat_timeout files_timeout sample_tool
    release_set_file
    update_check update_channel update_url update_prefs_file catalog_file catalog_url
    install_aws_start_url install_aws_region tags_file naming_file local_signin listen state_dir
    aws_disconnect_page tool_install_socket tool_install_state_file""".split())
# Settings that are gone. An older settings file that still has one loads as before, and the setting does nothing.
# They were for installing tools with Docker, and for one setup file for several tools.
GONE = frozenset(("helper_url", "helper_token_file", "one_setup_file"))
LISTEN = ("", "lan", "loopback")


# What a command says to somebody who may not read the package's settings file (the toolkit has the same words for the tools).
ADMIN_ONLY = "Only an administrator of this computer can do this. Run it with sudo."


class SettingsError(Exception):
    """A setting that cannot work, in plain words."""


@dataclass(frozen=True)
class Saml:
    """The settings of a SAML application at the identity provider (TIDEWATER_CONSOLE_SAML_*)."""

    idp_sso_url: str = ""
    idp_entity_id: str = ""
    idp_cert: str = ""
    sp_entity_id: str = ""
    acs_url: str = ""
    logout_url: str = ""

    def any_set(self) -> bool:
        """Whether somebody began to set it up. The sign-out address alone does not count."""
        return any((self.idp_sso_url, self.idp_entity_id, self.idp_cert, self.sp_entity_id, self.acs_url))


@dataclass(frozen=True)
class Entra:
    """The settings of the app registration in Microsoft Entra ID (TIDEWATER_CONSOLE_ENTRA_*)."""

    tenant_id: str = ""
    client_id: str = ""
    client_secret_file: str = ""
    redirect_url: str = ""
    groups_claim: str = "groups"
    authority: str = "https://login.microsoftonline.com"

    @property
    def base(self) -> str:
        """The address of this one tenant, which every other address starts with."""
        return f"{self.authority.rstrip('/')}/{self.tenant_id}"

    @property
    def issuer(self) -> str:
        """Who an ID token of this tenant says it comes from."""
        return f"{self.base}/v2.0"


@dataclass(frozen=True)
class Settings:
    """Every setting as the console uses it, read once at the start by load(). What each means is said at the top of this file."""

    mode: str = "sample"
    product_name: str = "Tidewater"
    environment: str = ""
    port: int = 21090
    url: str = ""
    team_role: str = TEAM_ROLE
    admin_group: str = ""
    group_roles: dict[str, list[str]] = field(default_factory=dict)
    session_minutes: int = 60
    session_key_file: str = "~/.config/tidewater-console/session.key"
    provider: str = "identity-center"
    saml: Saml = field(default_factory=Saml)
    entra: Entra = field(default_factory=Entra)
    other_screens: list[dict[str, str]] = field(default_factory=list)
    web_dir: str = ""
    sample_tool: bool = True
    aws_disconnect_page: bool = True    # Settings > AWS connection
    release_set_file: str = ""
    # Update available (update_check.py): defaults here call nowhere and save nowhere; load() gives the real ones.
    update_check: str = "daily"
    update_channel: str = "stable"
    update_url: str = ""
    update_prefs_file: str = ""
    catalog_file: str = ""
    catalog_url: str = ""
    tool_install_socket: str = ""       # defaults here ask no helper; load() gives the real paths
    tool_install_state_file: str = ""
    install_aws_start_url: str = ""
    install_aws_region: str = "us-east-1"
    tags_file: str = ""
    naming_file: str = ""
    local_signin: bool = False
    listen: str = ""
    state_dir: str = "~/.config/tidewater-console"

    @property
    def sample(self) -> bool:
        """Whether this is a sample console: made-up people and tools, no cloud."""
        return self.mode == "sample"

    @property
    def secure_cookies(self) -> bool:
        """Whether people reach the console over https, so that its cookies are never sent without it."""
        return self.url.startswith("https://") or self.listen == "lan"

    def roles_for(self, groups: list[str] | tuple[str, ...]) -> list[str]:
        """Directory groups to the team role, the one role there is: the admin group gives it, and the groups mapped to it.
        A group that is an ID (a GUID, as Entra and Identity Center send) matches in any letter case: one pasted in
        capitals matched no one, which could leave a console with no admin."""
        admin = group_key(self.admin_group) if self.admin_group else None
        admins = {group_key(g) for g, roles in self.group_roles.items() if self.team_role in roles} | ({admin} if admin is not None else set())
        return [self.team_role] if admins & set(map(group_key, groups)) else []

    def unknown_roles(self) -> list[str]:
        """The roles of group_roles that open nothing."""
        return sorted({r for roles in self.group_roles.values() for r in roles} - {self.team_role})


def group_key(group: str) -> str:
    """How a group, a tenant or an application is compared: an ID (a GUID) in small letters; any other name exactly as written."""
    return group.lower() if GUID.fullmatch(group) else group


def _group_roles(raw: str) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for part in [p.strip() for p in raw.split(",") if p.strip()]:
        group, sep, role = part.rpartition("=")
        if not sep or not group.strip() or not ROLE.fullmatch(role.strip()):
            raise SettingsError(f'TIDEWATER_CONSOLE_GROUP_ROLES: "{part}" must be group=role (role: lower case letters and _)')
        out.setdefault(group.strip(), []).append(role.strip())
    return out


def _other_screens(raw: str) -> list[dict[str, str]]:
    out = []
    for part in [p.strip() for p in raw.split(";") if p.strip()]:
        label, sep, url = part.partition("|")
        if not sep or not label.strip() or not url.strip().startswith(("https://", "http://")):
            raise SettingsError(f'TIDEWATER_CONSOLE_OTHER_SCREENS: "{part}" must be Label|https://address')
        out.append({"label": label.strip()[:40], "url": url.strip()})
    return out


@dataclass(frozen=True)
class Fault:
    """One thing wrong in a settings file, in plain words; key: the setting it is about, "" when it is the whole file."""

    words: str
    key: str = ""


# These hold a number, and host never does: port = "soon" or host = 5 stopped the console long after the file was read.
NUMBERS = ("port", "session_minutes", "plugin_timeout", "work_timeout", "chat_timeout", "files_timeout")
_AT_LINE = re.compile(r"\(at line (\d+), column \d+\)")
_KEY_LINE = re.compile(r"\s*([A-Za-z0-9_-]+)\s*(?:=.*)?")


def _wrong_value(key: str, value: object) -> str:
    """Why this value cannot be the setting's, or nothing."""
    if isinstance(value, bool) or not isinstance(value, (str, int)) or (isinstance(value, int) and abs(value) >= 2 ** 63):
        return "must be text in quotes or a whole number"
    if isinstance(value, str) and "\0" in value:
        return "holds a character that is not text"
    if key == "host" and isinstance(value, int):
        return "must be text in quotes, like \"127.0.0.1\""
    if key in NUMBERS:
        try:
            number = float(value) if key.endswith("_timeout") else int(value)
        except ValueError:
            return "must be a number"
        if not 0 < number < 1e9:   # nan too: it is neither
            return "must be a number above 0"
    return ""


def _broken_at(text: str, error: Exception) -> Fault:
    """Where a file stops being settings: the line and, when it is one of ours, the key. Never the line itself, nor a
    word that is not a setting's name: it may hold something private."""
    lines = text.splitlines()
    m = _AT_LINE.search(str(error))
    at = min(int(m.group(1)), len(lines)) if m else len(lines)
    while at > 1 and not lines[at - 1].strip():
        at -= 1
    key, inside = "", 0
    for n, line in enumerate(lines[:at], 1):   # a text over several lines that never ends: its key is where it began
        if (line.count('"""') + line.count("'''")) % 2:
            inside = 0 if inside else n
    for line in reversed(lines[:inside or at]):
        k = _KEY_LINE.fullmatch(line)
        if k:
            key = k.group(1) if k.group(1) in IN_FILE else ""
            break
    return Fault(f"line {at}{f' ({key})' if key else ''} is broken or half written, so it cannot be read as settings", key)


MAX_FILE = 64 * 1024   # letters in a settings file; the package's own is under 2,000


def _text_of(path: Path) -> str:
    """The text of a settings file. Its folder belongs to the console's own user, who could put a link to anything there, and root's
    commands read it too: so a pipe never holds the reader, and a device or an endless file never fills the memory."""
    fd = os.open(path, os.O_RDONLY | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_CLOEXEC", 0))
    try:
        mode = os.fstat(fd).st_mode
        if not stat.S_ISREG(mode):
            why = errno.EISDIR if stat.S_ISDIR(mode) else errno.EINVAL
            raise OSError(why, os.strerror(why))
        with open(fd, encoding="utf-8-sig", closefd=False) as f:   # some editors put a mark first
            text = f.read(MAX_FILE + 1)
    finally:
        os.close(fd)
    if len(text) > MAX_FILE:
        raise OSError(errno.EFBIG, os.strerror(errno.EFBIG))
    return text


def parse_file(path: Path) -> tuple[dict[str, str], list[Fault]]:
    """What a settings file says, by key, and everything wrong with it. A key that is wrong is left out; a file that
    cannot be read as a whole gives nothing. FileNotFoundError when there is no file."""
    try:
        text = _text_of(path)
    except FileNotFoundError:
        raise
    except OSError as e:
        return {}, [Fault(f"it cannot be read as settings ({e.strerror or e.__class__.__name__})")]
    except ValueError:
        return {}, [Fault("it cannot be read as settings (it is not plain text)")]
    if not text.strip():
        return {}, [Fault("it is empty")]
    try:
        doc = tomllib.loads(text)
    except (ValueError, RecursionError) as e:
        return {}, [_broken_at(text, e)]
    found: dict[str, str] = {}
    faults: list[Fault] = []
    for key, value in doc.items():
        if key in GONE:
            continue
        if key not in IN_FILE:
            name = "".join(c if c.isprintable() else "?" for c in key[:40])
            faults.append(Fault(f"{name} is not a setting", key))
            continue
        wrong = _wrong_value(key, value)
        if wrong:
            faults.append(Fault(f"{key} {wrong}", key))
        else:
            found[key] = str(value)
    return found, faults


def apply(found: Mapping[str, str], env: MutableMapping[str, str]) -> None:
    """Add a settings file's values to env. A variable that is set wins. A sample console from the Debian package is
    kept away from the real tools and rules (apt.REAL), unless the file itself names them."""
    mode = env.get("TIDEWATER_CONSOLE_MODE") or found.get("mode") or "sample"
    if apt.installed() and mode.strip().lower() != "live":
        for real in apt.REAL:
            env.pop(real, None)
    for key, value in found.items():
        env.setdefault(f"TIDEWATER_CONSOLE_{key.upper()}", value)


def _closed(path: Path) -> bool:
    """Whether the file is there but not for this person: the file itself is closed to them, or a folder above it is."""
    try:
        path.stat()
    except PermissionError:
        return True
    except OSError:
        return False
    return not os.access(path, os.R_OK)


def read_file(env: MutableMapping[str, str], with_sudo: bool = False) -> None:
    """Add what TIDEWATER_CONSOLE_SETTINGS_FILE says to env, or a SettingsError for the first thing wrong with it. The
    console itself starts all the same, on its last good settings: settings_file.start. with_sudo: root runs the command, and
    became the console's own user for the reading; "Run it with sudo" would be no help, so a closed file is named instead."""
    name = (env.get("TIDEWATER_CONSOLE_SETTINGS_FILE") or "").strip()
    found: dict[str, str] = {}
    if name:
        path = Path(name).expanduser()
        try:
            found, faults = parse_file(path)
        except FileNotFoundError:
            faults = []
        if faults and not with_sudo and _closed(path):
            raise SettingsError(ADMIN_ONLY)
        if faults and faults[0].words != "it is empty":   # an empty file sets nothing
            raise SettingsError(f"{path}: {faults[0].words}")
    apply(found, env)


def load(environ: Mapping[str, str] | None = None) -> Settings:
    """The settings from these variables (else the process's own), checked, or a SettingsError that names the one that is wrong."""
    env = os.environ if environ is None else environ
    g = lambda k, d="": (env.get(f"TIDEWATER_CONSOLE_{k}") or d).strip()  # noqa: E731
    mode = g("MODE", "sample").lower()
    if mode not in MODES:
        raise SettingsError(f"TIDEWATER_CONSOLE_MODE must be one of {', '.join(MODES)} (it says {mode})")
    try:
        port = int(g("PORT", "21090"))
        minutes = int(g("SESSION_MINUTES", "60"))
    except ValueError as e:
        raise SettingsError("TIDEWATER_CONSOLE_PORT and _SESSION_MINUTES must be whole numbers") from e
    if not 1 <= port <= 65535:
        raise SettingsError("TIDEWATER_CONSOLE_PORT must be between 1 and 65535")
    if not 5 <= minutes <= 24 * 60:
        raise SettingsError("TIDEWATER_CONSOLE_SESSION_MINUTES must be between 5 and 1440")
    sample_tool = g("SAMPLE_TOOL", "on").lower()
    if sample_tool not in SWITCH:
        raise SettingsError(f"TIDEWATER_CONSOLE_SAMPLE_TOOL must be on or off (it says {sample_tool[:20]})")
    disconnect_page = g("AWS_DISCONNECT_PAGE", "on").lower()
    if disconnect_page not in SWITCH:
        raise SettingsError(f"TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE must be on or off (it says {disconnect_page[:20]})")
    admin_group = g("ADMIN_GROUP")
    if any(ch in admin_group for ch in ",;"):
        # It matched no group, so no one was on the console team.
        raise SettingsError("TIDEWATER_CONSOLE_ADMIN_GROUP names one group (it has a , or ;). Put more groups on the "
                            "console team in TIDEWATER_CONSOLE_GROUP_ROLES as group=<the team role>.")
    team = g("TEAM_ROLE", TEAM_ROLE)
    if not ROLE.fullmatch(team):
        raise SettingsError("TIDEWATER_CONSOLE_TEAM_ROLE: lower case letters and _ only")
    if team in ("viewer", "editor"):  # a tool's roles (people.py): every viewer would be on the console team
        raise SettingsError(f"TIDEWATER_CONSOLE_TEAM_ROLE cannot be {team}: that is a role for one tool. Pick another word.")
    group_roles = _group_roles(g("GROUP_ROLES"))
    if not g("TEAM_ROLE"):  # settings from before the default had its new name: their groups stay on the console team
        group_roles = {group: [TEAM_ROLE if r == OLD_TEAM_ROLE else r for r in roles] for group, roles in group_roles.items()}
    saml = Saml(idp_sso_url=g("SAML_IDP_SSO_URL"), idp_entity_id=g("SAML_IDP_ENTITY_ID"), idp_cert=g("SAML_IDP_CERT"),
                sp_entity_id=g("SAML_SP_ENTITY_ID"), acs_url=g("SAML_ACS_URL"), logout_url=g("SAML_LOGOUT_URL"))
    url = g("URL")
    # In small letters, as Entra names them in its tokens: pasted in capitals, every sign-in was refused.
    entra = Entra(tenant_id=group_key(g("ENTRA_TENANT_ID")), client_id=group_key(g("ENTRA_CLIENT_ID")),
                  client_secret_file=g("ENTRA_CLIENT_SECRET_FILE"),
                  redirect_url=g("ENTRA_REDIRECT_URL", f"{url.rstrip('/')}/signin/oidc/callback" if url else ""),
                  groups_claim=g("ENTRA_GROUPS_CLAIM", "groups").lower(),
                  authority=g("ENTRA_AUTHORITY", "https://login.microsoftonline.com"))
    s = Settings(mode=mode, product_name=g("PRODUCT_NAME", "Tidewater")[:40], environment=g("ENVIRONMENT")[:20],
                 port=port, url=g("URL"), team_role=team, admin_group=admin_group,
                 group_roles=group_roles, session_minutes=minutes,
                 session_key_file=g("SESSION_KEY_FILE", "~/.config/tidewater-console/session.key"),
                 provider=g("PROVIDER", "identity-center").lower(), saml=saml, entra=entra, other_screens=_other_screens(g("OTHER_SCREENS")),
                 web_dir=g("WEB_DIR"), sample_tool=SWITCH[sample_tool], aws_disconnect_page=SWITCH[disconnect_page],
                 release_set_file=g("RELEASE_SET_FILE"),
                 update_check=_one_of("UPDATE_CHECK", g("UPDATE_CHECK", "daily").lower(), ("daily", "off")),
                 update_channel=_one_of("UPDATE_CHANNEL", g("UPDATE_CHANNEL", "stable").lower(), ("stable", "edge")),
                 update_url=_update_url(g("UPDATE_URL")),
                 update_prefs_file=g("UPDATE_PREFS_FILE", "~/.config/tidewater-console/updates.json"),  # = update_check.PREFS
                 catalog_file=g("CATALOG_FILE"), catalog_url=g("CATALOG_URL"),
                 tool_install_socket=_path_or_off(g("TOOL_INSTALL_SOCKET", "/run/tidewater-installer/helper.sock")),
                 tool_install_state_file=_path_or_off(g("TOOL_INSTALL_STATE_FILE", "/var/lib/tidewater-installer/state.json")),
                 install_aws_start_url=g("INSTALL_AWS_START_URL"), install_aws_region=g("INSTALL_AWS_REGION", "us-east-1"),
                 tags_file=g("TAGS_FILE", (env.get("TIDEWATER_TAGS_FILE") or "").strip()),
                 naming_file=g("NAMING_FILE", (env.get("TIDEWATER_NAMING_FILE") or "").strip()),
                 local_signin=_switch("LOCAL_SIGNIN", g("LOCAL_SIGNIN", "off").lower()),
                 listen=_one_of("LISTEN", g("LISTEN").lower(), LISTEN[1:]) if g("LISTEN") else "",
                 state_dir=g("STATE_DIR", "~/.config/tidewater-console"))
    check(s, env)
    return s


def _path_or_off(value: str) -> str:
    return "" if value.lower() == "off" else value


def _switch(name: str, value: str) -> bool:
    if value not in SWITCH:
        raise SettingsError(f"TIDEWATER_CONSOLE_{name} must be on or off (it says {value[:20]})")
    return SWITCH[value]


def _one_of(name: str, value: str, allowed: tuple[str, ...]) -> str:
    if value not in allowed:
        raise SettingsError(f"TIDEWATER_CONSOLE_{name} must be {' or '.join(allowed)} (it says {value[:20]})")
    return value


def _update_url(raw: str) -> str:
    """Where the list of release sets is published: https, or off (no address: the check calls nowhere)."""
    if raw.lower() == "off":
        return "off"
    if not raw:
        from .update_check import DEFAULT_URL
        return DEFAULT_URL
    if not raw.startswith("https://") or any(c.isspace() for c in raw):
        raise SettingsError("TIDEWATER_CONSOLE_UPDATE_URL must be an https address (or off)")
    return raw


def check(s: Settings, env: Mapping[str, str]) -> None:
    """Whether the console may start with these settings together. A sample beside real sign-in settings or cloud credentials may not."""
    if s.sample:
        if s.saml.any_set() or any(env.get(f"TIDEWATER_CONSOLE_ENTRA_{k}") for k in
                                   ("TENANT_ID", "CLIENT_ID", "CLIENT_SECRET_FILE", "REDIRECT_URL")):
            raise SettingsError("Sample mode refuses to start with real sign-in settings (TIDEWATER_CONSOLE_SAML_*, "
                                "TIDEWATER_CONSOLE_ENTRA_*). "
                                "Set TIDEWATER_CONSOLE_MODE=live, or remove them.")
        found = [k for k in CLOUD_CREDENTIALS if env.get(k)]
        if found:
            raise SettingsError(f"Sample mode refuses to start beside cloud credentials ({', '.join(found)}): it must "
                                "not be able to reach a real cloud account. Start it without them.")
        return
    if s.install_aws_start_url:
        from .aws_signin import SignInError, check_settings
        try:
            check_settings(s.install_aws_start_url, s.install_aws_region)
        except SignInError as e:
            raise SettingsError(e.plain) from None
    if s.provider not in PROVIDERS:
        raise SettingsError(f"TIDEWATER_CONSOLE_PROVIDER must be one of {', '.join(PROVIDERS)} (it says {s.provider})")
    if s.provider == "entra":
        if s.local_signin and not any((s.entra.tenant_id, s.entra.client_id, s.entra.client_secret_file)):
            return  # the owner's sign-in only, until Entra is set up
        check_entra(s)
        return
    if s.local_signin and not s.saml.any_set():
        return  # the owner's sign-in only, or Identity Center set up from the console (identity_center.py)
    missing = [k for k, v in (("SAML_IDP_SSO_URL", s.saml.idp_sso_url), ("SAML_IDP_ENTITY_ID", s.saml.idp_entity_id),
                              ("SAML_IDP_CERT", s.saml.idp_cert), ("SAML_SP_ENTITY_ID", s.saml.sp_entity_id),
                              ("SAML_ACS_URL", s.saml.acs_url), ("ADMIN_GROUP", s.admin_group)) if not v]
    if missing:
        raise SettingsError("Live mode needs " + ", ".join(f"TIDEWATER_CONSOLE_{m}" for m in missing)
                            + " (or TIDEWATER_CONSOLE_LOCAL_SIGNIN=on: the console's own admin account, with the provider optional; docs/first-run.md).")


def check_entra(s: Settings) -> None:
    """Whether what sign-in through Entra needs is there and has the right shape."""
    e = s.entra
    missing = [k for k, v in (("ENTRA_TENANT_ID", e.tenant_id), ("ENTRA_CLIENT_ID", e.client_id),
                              ("ENTRA_CLIENT_SECRET_FILE", e.client_secret_file),
                              ("ENTRA_REDIRECT_URL (or TIDEWATER_CONSOLE_URL)", e.redirect_url),
                              ("ADMIN_GROUP", s.admin_group)) if not v]
    if missing:
        raise SettingsError("Live mode with Entra needs " + ", ".join(f"TIDEWATER_CONSOLE_{m}" for m in missing)
                            + " (or TIDEWATER_CONSOLE_LOCAL_SIGNIN=on: the console's own admin account, with the provider optional; docs/first-run.md).")
    if not GUID.fullmatch(e.tenant_id):
        raise SettingsError("TIDEWATER_CONSOLE_ENTRA_TENANT_ID must be the directory (tenant) ID, a GUID. Sign-in from "
                            "any tenant (common, organizations) is not offered: one tenant only.")
    if not GUID.fullmatch(e.client_id):
        raise SettingsError("TIDEWATER_CONSOLE_ENTRA_CLIENT_ID must be the application (client) ID, a GUID.")
    if e.groups_claim not in ENTRA_CLAIMS:
        raise SettingsError(f"TIDEWATER_CONSOLE_ENTRA_GROUPS_CLAIM must be one of {', '.join(ENTRA_CLAIMS)}")
    if not e.authority.startswith("https://") or e.authority.count("/") != 2:
        raise SettingsError("TIDEWATER_CONSOLE_ENTRA_AUTHORITY must be an https address with no path")
    local = e.redirect_url.startswith(("http://localhost:", "http://localhost/", "http://127.0.0.1:", "http://127.0.0.1/"))
    if not (e.redirect_url.startswith("https://") or local) or not e.redirect_url.endswith("/signin/oidc/callback"):
        raise SettingsError("TIDEWATER_CONSOLE_ENTRA_REDIRECT_URL must be https (or localhost) and end in "
                            "/signin/oidc/callback")


def read_secret_file(path: str, what: str) -> str:
    """A secret from an owner-only file. The secret is never echoed, only the file's path."""
    p = Path(path).expanduser()
    try:
        value = read_owner_only(p)
    except SecretFileError as e:
        raise SettingsError(f"{what}: {p} {WORDS[e.kind]}") from None
    if not value:
        raise SettingsError(f"{what}: {p} is empty")
    return value


def session_key(path: str) -> bytes:
    """The key that signs sessions: read it, or make it (owner-only) on first start."""
    p = Path(path).expanduser()
    if not p.exists():
        p.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as f:
            f.write(secrets.token_urlsafe(48) + "\n")
    try:
        key = read_owner_only(p)
    except SecretFileError as e:
        raise SettingsError(f"{p} {WORDS[e.kind]}") from None
    if len(key) < 32:
        raise SettingsError(f"{p} is too short: at least 32 characters")
    return key.encode()
