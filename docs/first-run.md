# First run: the setup code, the admin account and HTTPS

A console installed with apt starts live, not as a sample, and asks for its admin account. Code: `tidewater_console/firstrun/`.
Tests: `tests/test_first_run.py`.

## What the install does

The console's package (`packaging/settings.toml`) starts with three settings:

    mode = "live"
    local_signin = "on"     # the admin account's name and password, for good
    listen = "lan"          # HTTPS on this machine's addresses

1. The console's `postinst` runs `tidewater-console prepare --upgrade-from "$2"`. It makes the certificate (below) and,
   on a first install only (`$2` empty), notes that a setup code is wanted and starts the one list of tags (Owner, Project,
   Environment) in `TIDEWATER_TAGS_FILE`: never over a file that is there, and not where a tool was set up before the console. It prints
   nothing.
2. Every Tidewater package's `postinst` (the console's and each tool's) ends with
   `tidewater-console setup-code --show-if-pending`. The last Tidewater package apt sets up in that run prints the
   address, the certificate's fingerprint and the setup code, once. "Last" is read from dpkg: while another
   `tidewater*` package is still only unpacked, the call prints nothing and leaves the wish for that package. The
   whole set's own package, `tidewater`, does not count: apt sets it up last, and it shows no code.
   **It is the last thing a Tidewater package prints, not always the last thing on the screen**:

   | System | After the setup code |
   |---|---|
   | Debian 13 | Nothing |
   | Ubuntu 26.04 (and any system with `needrestart`) | Ubuntu's own check of what to restart: "Scanning processes..." to "No VM guests are running outdated hypervisor...", about ten lines. Scroll up to "TIDEWATER IS INSTALLED" |

   A package cannot change that: apt starts that check itself, after every package's script, and it reads its list of
   such checks before it installs anything, so one that comes with Tidewater does not run on the first install. The
   guides and the setup page say to scroll up; `sudo tidewater-console setup-code` shows a new code at any time.
   **A script that has more to do after apt** makes the empty file `/run/tidewater-link-later` first (root only). The packages then print
   no link. The script removes the file and calls `tidewater-console setup-code --show-if-pending` at its end, so there is one link and it
   works.
3. An upgrade prints nothing (`$2` names the version before). A reinstall over an existing owner prints nothing.

What it prints:

    ################################################################
    #
    #   TIDEWATER IS INSTALLED
    #   Finish the setup in your browser.
    #
    ################################################################

     1. OPEN THIS LINK

            https://192.0.2.10:21090/start#K7QM-4TXD

        From any computer on this network. The setup code is
        inside the link. It works for 60 minutes.

        If the link doesn't work, open https://192.0.2.10:21090 and
        type this setup code: K7QM-4TXD

     2. YOUR BROWSER WARNS YOU THE FIRST TIME

        This computer made its own certificate. To be sure it is
        this computer, compare the SHA-256 fingerprint:

            6F:94:B9:DE:03:28:4D:72:97:BC:E1:06:2B:50:75:9A
            BF:E4:09:2E:53:78:9D:C2:E7:0C:31:56:7B:A0:C5:EA

    ----------------------------------------------------------------

`sudo tidewater-console setup-code` prints the same with its own heading. A recovery code is still typed: that message, and
`sudo tidewater-console address`, show the addresses and the certificate as steps of their own.

### For the toolkit's package scripts (the interface)

Console package, `postinst`, in `configure`, after the settings file and the data folder exist:

    /opt/tidewater/console/bin/tidewater-console prepare --upgrade-from "$2" || true

Every Tidewater package (console and tools), `postinst`, `configure`, as the last thing, after the service is started:

    if [ -x /usr/bin/tidewater-console ]; then
        tidewater-console setup-code --show-if-pending || true
    fi

Both run as root and first become the owner of the console's data folder (`/var/lib/tidewater/console`, user
`tidewater`): root never writes in a folder another user owns. Neither fails the install. A tool installed later,
on its own, prints nothing (no code is wanted any more).

## Commands for people

| Command | What it does |
|---|---|
| `sudo tidewater-console setup-code` | A new code; the old one stops working; the sign-in lock is cleared. Before the admin account is made it is the setup code. After, it is a recovery code: whoever enters it sets a new admin password, and the authenticator app is switched off (a lost password, a lost phone, a lock). One command for all three. The address it prints then ends in `/signin/setup`, the page that takes the recovery code; the sign-in page, also when locked, links to that page and names the command. |
| `sudo tidewater-console address` | The addresses and the certificate's fingerprint, no code. It only reads. |
| `sudo tidewater-console certificate --new` | A new certificate (the machine got another address or name). Restart the console after it. |

Without sudo, each says "Only an administrator of this computer can do this. Run it with sudo." and changes nothing.

## The setup code

- Eight letters and digits (40 bits; no 0, O, 1 or I), shown as `K7QM-4TXD`. Shown once, on the terminal; kept only as
  a scrypt hash in `setup-code.json` (owner-only). It is not kept in the console's own logs, but apt may keep it in its
  log (`/var/log/apt/term.log`, readable by administrators); it stops working at setup or after 60 minutes.
- It is inside the link the install shows, `/start#<code>`, and once more under it, to type when the link doesn't work. A browser sends nothing after the `#` to a server, so no web
  server or proxy log has it. The page's one script takes it out of the address bar and posts it to `/signin/setup/code`,
  where it is checked like a typed one. Without the link, "Create the admin account" starts with a box for it.
- Works for 60 minutes. 5 wrong tries in all lock it until a new one is made (the count is the code's, not an
  address's).
- A right code gives that browser a setup pass (a cookie, `SameSite=Strict`, HttpOnly; its SHA-256 is stored) for 60
  minutes. Setup goes on where it stopped: the same browser comes back to "Create the admin account"; another browser types the
  same code again, which is not a wrong try.
- Making the admin account spends the code (the file is removed), in one step: a pass works once. After that the code page sends
  people to sign in.
- The console and `sudo tidewater-console setup-code` take turns at the file (a lock beside it), so a new code is never
  lost to a try that was under way, and an old one never comes back.

## The admin account

The one built-in account. It runs the whole console, and is the way back in if AWS sign-in fails. "Admin" on its own is always the role a person has.
In the code and in addresses it is called `owner`.

- The admin name, to sign in with (`admin` is filled in and can be changed; at most 60 characters; typed at every sign-in) and a password of at least 14 characters, typed twice; not the name. Nothing is
  checked online. Kept as a scrypt hash (N=2^17, r=8, p=1: 128 MiB, about a third of a second; the parameters are
  kept with the hash) in `owner.json`. One hash at a time, so many sign-ins at once cannot use up memory.
- The admin account has the team role and the person ID `owner`. The local sign-in is for good: it stays when an identity
  provider is switched on, as the way back in.
- Wrong tries (a wrong name and a wrong password take the same time and say the same thing), counted in
  `signin-lock.json`:
  - **Each address on its own.** After each, the next from that address waits 1, 2, 4, 8 seconds; the fifth locks the
    address for 15 minutes, and each later lock is twice as long (at most a day). Someone who guesses locks only
    themselves out. An IPv6 network (/64) is one address.
  - **All addresses together.** After 10 wrong tries every further one makes the next wait, up to a minute, until an hour
    passes without one: at most about one guess a minute, however many addresses. An address the admin account signed in from
    in the last 90 days is not slowed by the others' tries.
  - **The authenticator app's digits.** One count for every address, with the same waits and locks: whoever types
    digits knows the password already.
  - A right sign-in clears its own address's count and the digits' count; `sudo tidewater-console setup-code` clears all.
  - Behind a proxy (`url` set) the address is the one the proxy on this machine names (`X-Forwarded-For`). A proxy that
    names none makes everyone one address. Without `url`, the header is not believed.
- A new password (recovery) ends every sign-in with the admin account made before it.

- A refused form of the setup and sign-in pages keeps what was typed, says what is wrong at the field and puts the cursor
  there. A password and the 6 digits never go back into a page, nor does a name that is the password. The
  least length in the page (`minlength`, the words) is `MIN_PASSWORD`, the check's own. `tests/test_forms_keep.py`
  goes through every form and fails on one it does not know.

## The authenticator app

Not asked for on a new console, whose two setup pages go straight on to the choice of sign-in: it is turned on under Settings > Sign-in. TOTP (RFC 6238: HMAC-SHA1, 6 digits, 30 seconds, one step
of clock either side), standard library only. The page and Settings > Sign-in show, in this order: a QR code of the
`otpauth://` address, drawn by the console itself as SVG (`totp.py`, with segno; black on white in light and dark, nothing
asked of another service, in no log, the page never cached); then "Can't scan it?" with the key in groups that are
selected and copied without spaces. The `otpauth://` link does nothing on a computer, so it shows on touch screens only. The key shown stays the same until the digits confirm it. A code works once.
When it is on, signing in asks for the digits after the password (a 5-minute second step). A lost phone:
`sudo tidewater-console setup-code`.

## Setup progress

`firstrun/progress.py` (`Progress`) is the one place setup steps are kept: `done(step)`, `mark(step, skipped)`,
`undo(step)`, `next(order)`, `finish()`, `finished()`, `view()`. `owner` is done when `owner.json` is there;
`authenticator`, `identity-center` and `signin-chosen` (the choice of sign-in, below) are marked by these routes; the setup step pages add their own
(`tool:<plug-in id>:<step id>`). `GET /api/v1/setup` shows it with the code's state (never the code).

## Routes

Each takes a form from its own small page, or JSON (`content-type: application/json`) from the setup step pages, with
the same checks; JSON answers are `{"ok": true, "next": ...}` or `{"error": ...}`. All changes pass the same-site check.

| Route | |
|---|---|
| `GET /api/v1/setup` | admin account made, the code's state, this browser's pass, the steps, the authenticator, Identity Center on. Once people can sign in, a stranger and a person with no console role get only whether there is an admin account |
| `GET /start` | the install's link: the page below, with the script that takes the code from the link |
| `GET /signin/setup` | "Create the admin account", with the box for the setup code while this browser has no pass; once there is an admin account, the page for a recovery code |
| `POST /signin/setup/code` | `{code}`; `link: "1"` when it came with the link |
| `POST /signin/setup/owner` | `{name, password, password_again}`, and `code` (the setup code) from a browser with no pass |
| `GET /signin/setup/authenticator`, `GET /api/v1/setup/authenticator` | the key (admin account only); the JSON has `key`, `grouped`, `link` and `qr` (the picture, as a data address) |
| `POST /signin/setup/authenticator`, `.../skip` | `{digits}` |
| `GET /signin/local`, `POST /signin/local` | `{name, password, next}`; answers `{"digits": true}` when the app is on |
| `POST /signin/local/digits` | `{digits}` |
| `GET /signin/external` | off to the identity provider |
| `GET /signin/identity-center/metadata.xml` | the console's SAML metadata (team role) |
| `GET /api/v1/identity-center`, `POST .../file`, `POST .../test`, `POST .../activate` | Identity Center from the console |
| `GET /api/v1/signin-choice`, `POST /api/v1/signin-choice` | how people sign in, `{choice}` (team role; the section below) |
| `GET /api/v1/setup/aws-account`, `POST /api/v1/setup/aws-account` | the AWS account to manage, `{number}`: twelve digits or null (team role; the section below) |
| `GET /api/v1/setup/tools`, `POST /api/v1/setup/tools` | the tools chosen in the first setup: `{"picked": [ids]}` (`[]`: none, and not asked again; no page sends it, as "Skip for now" sends nothing); the answer has `picked`, `next` (an id or null) and `first_setup` (lead there or not). Admins only; `GET` still tells everyone with a role which tools are on |
| `POST /api/v1/setup/tools/<tool>/use-account` | `{account}`: "Use ... instead", for the account the server refused last for that tool; it connects nothing |
| `GET /api/v1/setup/steps`, `.../steps/<tool>/<step>` (+ `/skip`), `POST /api/v1/setup/help` | the installed tools' steps, after the admin account (docs/tool-steps.md) |

## The choice of sign-in

`firstrun/choice.py`, kept in `signin-choice.json`, so it holds over a restart: `aws` (IAM Identity Center, the section below), or `password` (the
admin account only). **The admin account works with every choice.**

The page is `/app/sign-in/choose`: right after "Create the admin account", from Settings > Sign-in, and from every page of the app while
`first_setup` (below) is true.

- `GET /api/v1/signin-choice`: `next` (where "add your tools" leads), `choice` (null: nobody chose, the page asks), `choices`, `aws_ready` (file, test and group for admins done), `on`
  (a sign-in beside the password works now), `from_settings`, `problem`. `POST` with `{choice}` keeps one. Team role only; 409 when
  `settings.toml` names the sign-in, which wins. The setup's pages send `from: "setup"` with it: `password` is then refused (409, nothing changes) while AWS
  sign-in is on, as such a page may have been open since before. Settings sends no `from`, and switches it off.
- Sign in with AWS is on only while the choice is `aws`. Another choice switches it off at once and keeps its file and its groups, so
  choosing `aws` again brings it back. Turning it on (step 5 below) chooses `aws`. A console that had it on before the choice was kept counts as `aws`.
- When the setup turns a sign-in on or off, everyone but the admin account is signed out. A group changed in Settings > People signs out only whoever's sign-in opens nothing any more ([sign-in.md](sign-in.md)).
- A choice that cannot be read leaves only the admin account.
- `first_setup` (in the answers of both): the first setup's AWS sign-in part is still to do or skip. False when any of these holds: the sign-in is
  set in the settings file; sample mode; the kept choice is `password`; AWS sign-in is on or ready; the progress store has `signin-chosen`; a tool's
  step is done or partly done; a tool with a page of its own says it is on, or cannot be asked just now; one of those files cannot be read. It is about the order of the pages, not safety: every route keeps its own checks.
- `signin-chosen` is marked when `password` is kept, when AWS sign-in is turned on, at the start of a console that was set up before the mark
  existed, and when a tool with a page of its own first says it is on. Nothing takes it away, so who starts AWS sign-in later from Settings is never sent back into the first setup.
- The tools part (`tools-chosen`) is over at once for a console whose admin account was made before that part existed. Such a console is known by what it kept, never by its version number, which can
  stay the same over an update: a console that starts with no admin account notes `asks-tools`; one that has an admin account, not that note and no chosen tools gets `tools-chosen` at its start. `GET /api/v1/setup` leaves the note out.
- **Who may run a tool's setup steps**: the admin account, and an admin (the team role, which `people.py` gives the members of the AWS group for admins). The server checks it at each step (`tool_steps/owner.py`); anyone else gets a 403.

## IAM Identity Center from the console

The pages are `/app/sign-in/<page>` (`web/src/pages/sign-in/Setup.tsx`), for the team role, one address each: account, new, how, link, turn-on, user, ask, add,
file, maps, group, assign, test, admins. The addresses of earlier builds (once, fits, have, alone, member, main, app/1 to 5, on, and
`/signin/identity-center/tested`) lead to the page that has their task now. Their words are in `web/src/pages/sign-in/setup-words.ts`; those of the sign-in page and of Settings in
`tidewater_console/signin/page-words.json`. `GET /api/v1/identity-center` says what the console knows: `base` (the
file was downloaded), `file_saved`, `tested`, `own_group`, `on`, `last_test`; `address` is the address AWS would be given (empty on plain http). The page a person was on is
kept in their browser only, and one ahead of its turn leads back. So is the address of their AWS sign-in page (`link`, only for somebody who has one; it can be skipped): it is
sent and logged nowhere, and `portalAddress` (`sign-in/state.ts`) lets only AWS's own three kinds of address through, each time it is read. "Confirm on AWS" has a button for it too, so it is kept until the first setup is over, also with AWS sign-in on
(`usePortal`, same file: an admin only, on the setup's pages); over is when every tool that was picked is on (`first_setup` of `GET /api/v1/setup/tools`). It is forgotten then, on Sign out, and
when another way to sign in is picked. The test sign-in comes back to `/app/sign-in/admins`, or to
`/app/sign-in/test-failed` when it did not work: `failed` then holds one of seven fixed `reason`s (`signin/saml.py`, `WHY_FAILED`), the console's own sentence (`said`), `again` (a test
from Settings) and the two addresses AWS must have (`acs`, `audience`). A test from Settings fails for everybody a real sign-in refuses, no groups too; somebody
in another group gets the reason `not_in_group`, with the name of the group picked and never their own; for the user ID "owner" no reason is true, so a small page says it in the sign-in's own words. When the person said that somebody else manages AWS (kept in their
browser only), the page has a message to send in place of the steps, and a link to each from the other; from Settings "Back to Settings" stands there in place of "Next: set up your tools". Nothing out of AWS's answer is kept or shown. It goes when a test works or another file is saved. An answer that comes
after ten minutes, in a browser that did not ask, or (while AWS sign-in is off) after a restart, gets the server's own page, the same for everyone, and nothing is kept.
Settings > Sign-in shows how it stands, tests the sign-in that is on again (`POST .../test?what=active`: it signs no one in and changes only `last_test` and `failed`), and turns the
authenticator app on later (the admin account only).

**The sign-in page with AWS on** has AWS first and the password behind a link (`/signin/local?owner=1`). `tw_aws_asked`, a cookie set on the way to AWS and taken away when an
answer comes, tells it that AWS did not answer: it then says so and offers the password at once, as it does with a refused answer.

With a provider in the settings (Entra too) `from_settings` is true: Settings > Sign-in is read only and the four changes answer 409.

1. Download the console's file (`tidewater-sign-in.xml`): entity ID `<address>/signin/saml`, sign-in answers
   to `<address>/signin/saml/acs`. The address is kept from that moment: AWS can only send people back there.
   While AWS sign-in is not on, a new download takes the address the page is open on then. If that is another one, the saved draft and a
   sign-in that was switched off are dropped, as AWS needs the new file. While it is on, the address stays.
2. In IAM Identity Center: Application assignments, Applications, Add application, "I have an application I want to set up", SAML 2.0. Download
   IAM Identity Center's SAML metadata file and give it to the console, then upload the console's file and choose Submit. AWS's file is read safely:
   at most 256 KB, no DTD, no entities, nothing fetched (lxml with those switched off; the console has no other XML
   package), https sign-in address and a signing certificate required.
3. Attribute mappings: Subject `${user:subject}`, `name`, `email`, `groups` (`${user:groups}`) and
   `username` (`${user:preferredUsername}`), which is for the names of personal buckets. Assign the group.
   The person may type the group's ID and its name (`POST .../group`, `own_group`): kept with the saved file, for showing and picking only.
   AWS sends only IDs. The last page shows that group by its name and picks it, or says that the test did not name it. Turning on still takes
   only a group the test named; the name is then kept (`people.learn`) until AWS gives one.
4. Save and test: one sign-in through the saved file, checked like every sign-in (`signin/saml.py`), signs no one in;
   the console shows the person and the groups. An email address or a name as the person's ID is refused: Subject must be
   `${user:subject}`, as an address can pass to somebody else later. The answer counts only in the browser that asked.
5. The group for admins, one the test named, so whoever sets this up is in it (`{admins, admins_name}`). Then Identity Center sign-in is on, without a
   restart. People get "Sign in with AWS"; the admin account still works. Later changes are in Settings > People ([sign-in.md](sign-in.md)).

**The account number** (`firstrun/account_number.py`, `aws-account.json`, owner-only): the AWS account to manage. The setup never asks for it.
It is there from an older setup, or after "Use another AWS account", and is shown beside the AWS steps. Exactly twelve digits; spaces and dashes are taken out. Never in a log. A tool that would
connect to another account is refused (docs/tool-steps.md, "The account entered in the first setup").

**The hint `other_account`** (`GET /api/v1/identity-center` and the answer to `POST .../file`): the account the uploaded file seems to come from, when it
is not the number kept; else null. The setup asks nothing about it. It is read from the issuer address (`https://portal.sso.<region>.amazonaws.com/saml/metadata/<text>`, whose text,
decoded, often starts with the account number and `_ins-`). AWS does not document that, so the file is always kept and nothing is refused or allowed by it.

Settings in `settings.toml` (`saml_*`) win: such a console is not changed from the page. Entra comes in an update, the
same way (one provider at a time beside the admin account).

## HTTPS

- `listen = "lan"`: HTTPS on every address (`0.0.0.0`, IPv4), with `tls/console.crt` and `tls/console.key` in the data
  folder. The key is owner-only; the certificate may be read by anyone on the machine, as every browser is sent it, and
  the `tls` folder can be passed through but not listed. Cookies are `Secure`.
- `listen = "loopback"`: plain HTTP on 127.0.0.1 only, for an ssh tunnel (`ssh -L 21090:127.0.0.1:21090 <machine>`) or
  a proxy in front.
- Not set (Docker, development): as before, plain HTTP on `TIDEWATER_CONSOLE_HOST` or 127.0.0.1.
- The certificate: self-signed (no certificate authority: trusting it trusts this console only, it can sign nothing
  else), ECDSA P-256, for the host name, `<name>.local`, `localhost` and the machine's addresses (bridges for containers
  left out), 397 days, made again by the console's start when it has 30 days left (the fingerprint then changes; the
  journal says the new one). Made with the `cryptography` package the console already needs; no `openssl` call.

## Security review: what someone on the network could try

| They try | Why it fails |
|---|---|
| Guess the setup code | 40 bits, 5 tries in all, then locked; 60 minutes. The chance is 5 in a trillion. |
| Lock the code over and over so setup can't be finished | Possible, and only annoying: each `sudo tidewater-console setup-code` makes a new code. To finish undisturbed, set `listen = "loopback"` and use an ssh tunnel. |
| Read the code from disk | Only a scrypt hash is kept, owner-only. The plain code is on the terminal, and in `/var/log/apt/term.log` (root and `adm` only), which apt keeps of every install: whoever reads that is already an administrator, and the code is spent at setup or ends in 60 minutes. |
| Make the admin account first, while the person who installed it reads the terminal | Needs the code. |
| Use a setup pass from another browser | The pass is a random token in an HttpOnly, SameSite=Strict cookie, compared by hash; it ends with the code. |
| Guess the admin password | At least 14 characters; 1-8 seconds between tries, then 15 minutes, 30, 60... locks; from many addresses about one guess a minute in all; scrypt behind it. |
| Lock the admin account out | A guesser locks only their own address. From many addresses they can slow down a sign-in from an address the admin account never used (up to a minute at a time). Who knows the password can lock the digits. Identity Center sign-in still works, and `sudo tidewater-console setup-code` clears it. |
| Learn the admin name | `GET /api/v1/setup` gives the admin name, and whether the authenticator app is on, only to an admin. |
| Show the console inside another page (clickjacking) | Every answer says `X-Frame-Options: DENY` and `frame-ancestors 'none'`; the sign-in pages also run no script, except the one on `/start`, named by its SHA-256. |
| Find the code in the browser | The link is taken out of the address bar at once, but the browser's history or a copied link may still hold it. It ends when the admin account is made, or after 60 minutes. |
| Be called "owner" by the identity provider | Refused: that ID is kept for the admin account. |
| Tell a right name from a wrong one by the answer or the time | Same words, a hash each time. |
| Replay authenticator digits | Each time step works once. |
| Make the console write a file elsewhere | Every state file is written whole, owner-only, from a new file renamed into place; links are not followed; commands run with sudo become the folder's owner first. |
| Make a browser post to the console from another site | The same-site check refuses it before anything is read. |
| Upload a hostile metadata file (entities, DTD, huge) | Refused: no DTD, no entities, no network, 256 KB. Only the team role may upload. |
| Run a tool's setup without being an admin | Every step asks the server: the admin account, or the team role from the sign-in in use. Somebody who isn't an admin gets a 403, or a 401 without a sign-in. |
| Go on with an AWS sign-in someone else started in setup | Each person's is their own (`aws_key` in `tool_steps/api.py`): an admin sees neither the AWS accounts the admin account typed nor the address. |
| Keep an admin's sign-in after AWS is switched off or its group changed | Switched off: everyone but the admin account is signed out at that moment. Another group: everyone whose sign-in opens nothing any more. |
| Lock every admin out with a wrong group | Another group for admins is taken only after AWS said, in a sign-in of its own, that the asker is in it. The admin account always gets in. |
| Switch on a provider that lets them in | Only the team role may; the test sign-in must work and the group must be one the test named. |
| Become an admin by taking an admin's name or email | Only the ID of the AWS group for admins counts, as AWS sends it at the sign-in. Who may add people to that group in AWS decides who is an admin. |
| Listen to the network | HTTPS; the fingerprint the install printed tells the right certificate from another. A person who clicks through the warning without checking it can still be fooled; the install says to check. |
| Keep a sign-in with the admin account after a new password | Sign-ins made before it no longer count. |

Not covered: someone with root on the machine (they can do anything), and the browser warning's own weakness above.
