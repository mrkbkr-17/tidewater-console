# First run: the console's setup and each tool's setup steps

The first time someone opens a newly installed console, it walks them through setup in a fixed order:

1. **(a) The setup code.** The install prints a link with the code inside; without the link the person types it in. It proves the computer is theirs.
   A new code (also for a lost phone or a lost password): `sudo tidewater-console setup-code`.
2. **(b) The owner's sign-in.** A name and password (with an optional authenticator app), or Identity Center.
   After 5 wrong tries sign-in locks for 15 minutes, longer each time after that.
3. **(c) Each installed tool's steps**, from the `setup_steps` in that tool's manifest. Tools are listed in id order, and
   each tool's steps come in the order its manifest lists them. **Any tool's setup can be done first**: a step waits only for its own
   tool's steps before it, and one tool left half done holds up no other. Each keeps its own state.

The console needs no AWS. With no tool installed, setup ends after (b) on a plain "done" page that says how to add a
tool. A tool installed later adds its steps as pending. The owner sees them at their next sign-in. A tool that is
removed takes its steps out of the list, and its saved progress is dropped.

(a) and (b) come from the owner sign-in work (setup code, local owner, Identity Center, HTTPS). This page covers (c),
the step framework, and the gate that keeps everything else closed until (b) is done.

## Where the steps are declared: the manifest the tool serves

A tool's installed plug-in file (`/etc/tidewater/console/plugins.d/<id>.json`, made by the toolkit at install) only
points at the tool: `{"id", "base_url", "manifest", "token_file"}`. It does not change. The steps go in the manifest
the tool **serves** at its manifest address (normally `/v1/plugin.json`), as an optional `setup_steps` list.

While a tool's service is not answering, the console doesn't know its steps. The tool then shows as "waiting for the
tool to start" (`waiting` in the API), and any progress saved for it is kept. A tool whose manifest the console
refused shows as `refused`; Operate > Services says why.

## `setup_steps` schema

Checked strictly. Any problem refuses the whole manifest, with plain reasons on Operate > Services. This covers an
unknown key, a wrong type, a text too long, a bad id or address, and too many steps, fields or options.

| Key | Required | Rule |
|---|---|---|
| `id` | yes | `^[a-z0-9-]{1,40}$`, once per tool |
| `title` | yes | plain words, at most 40 characters (shown in the progress list) |
| `description` | yes | plain words, at most 300 characters |
| `skippable` | no | `true` or `false` (default `false`) |
| `endpoint` | yes | the tool's own address for this step: under `/v1/setup/`, at most 200 characters, no `..`, `\`, encoded dots or slashes, query or fragment |
| `fields` | no | the step's settings with their starting values, at most 10 (below) |
| `kind` | no | `tool` (default: the tool answers every press) or `aws-connect` (Connect AWS in one visit: the console's own pages, asking the tool's `/v1/setup/connect/` calls) |

At most 10 steps per tool.

A **field**: `key` (`^[a-z0-9][a-z0-9_-]{0,39}$`, once per step), `label` (at most 60 characters), `kind` (`text` or
`choice`), and optional `help` (at most 200), `required` (true or false) and `default` (text, at most 200; for a choice,
one of its option values, or empty for nothing picked yet). A `choice` has 1 to 20 `options` of `{value, label, hint?}`: value is letters, digits and
`_ . : -`, at most 60; label at most 60; hint at most 80. All texts must be plain words: no control characters, line
breaks or text-turning marks.

## How the console talks to the tool for a step

Through the step's `endpoint` on the tool's `base_url`, signed with the tool's token the way every plug-in call is
(the `X-Tidewater-Person` header, contract section 5).

- `GET <endpoint>`: the step's page as it stands now. Used to resume after the page was closed, and to poll while a
  step works (for example, waiting for an AWS device sign-in to be allowed).
- `POST <endpoint>` with `{"action": "start" | "continue" | "retry", "input": {<field key>: <text>}, "made": [...]}`:
  move the step on. For `retry`, `made` is what the console knows was already made, and the tool must carry on from
  there, not start again. The tool keeps its own record too, and its record wins.

The tool answers with a JSON object:

```json
{"status": "working | waiting | partly-done | done",
 "made": ["A limited role for the S3 tool", "A sign-in for this computer"],
 "view": {"heading": "...", "lead": "...", "code": "WDJB-MJHT", "link": {"label": "Open the AWS page", "url": "https://..."},
          "items": [{"label": "A bucket for access logs", "text": "...", "cost": "A few cents a month",
                     "state": "planned | waiting | making | made | failed"}],
          "fields": [<fields, as in the manifest>], "error": "...", "note": "...", "details": "AWS's exact answer",
          "cost": "A few cents a month", "continue_label": "Make them", "poll": true}}
```

- `working`: the tool is busy. The page asks again (GET) while `view.poll` is true.
- `waiting`: the tool needs the person. The page shows the fields and Continue.
- `partly-done`: part of it was made and then something failed. `made` lists what was made, in plain words. The
  console saves that list with the step, the page shows it with Try again, and Try again sends `retry`.
- `done`: the step is done. The console marks it done and moves to the next one.

**What is already known of AWS**. A tool added after another one is not to ask again for the account and the
region. So the `POST` of a step with the id `turn-on` may carry one more key beside `action`, `input` and `made`:

```json
{"action": "continue", "input": {"level": "look"}, "made": [], "known": {"account": "111122223333", "region": "eu-west-1"}}
```

- **It is what the other connected tools say** (`POST /v1/setup/connect/where`, asked at each press; the console keeps no copy). One that is off for
  now counts, one that was disconnected does not. `region` is left out when they are in several regions, and `known` as a whole when they are in
  several accounts, when none is connected, or when none answers within 2 seconds.
- **It is a starting value, not a decision.** Show it filled in, let the person change it, and keep what they chose. Which account the stack was really
  made in, only AWS's answer says: that one wins.
- **Nothing else goes over**: no role, stack, link or key of another tool, and no other tool's name. Each tool keeps its own stack, its own role and its
  own yes. A step with any other id never gets the key, so a tool that has nothing to do with AWS does not learn the account.
- **A `GET` does not carry it.** Keep what you were told with the step's own record if a later look needs it.
- **Connect AWS in one visit** (`aws-connect`, S3) starts with that region picked on its details page, also one the page's list does not have yet (not China or GovCloud). The account
  is not filled in there: which account it is stays the person's own check.
- **The person** is in the signed header of every call. **Naming patterns, projects, environments and tags** need no hand-over: they are the two files
  every tool reads (`TIDEWATER_NAMING_FILE`, `TIDEWATER_TAGS_FILE`).
- An older tool ignores the key; an older console does not send it.

**The account entered in the first setup** (`tool_steps/account_check.py`). An admin may enter the number of the AWS account Tidewater is to
manage. When there is one, a tool is connected to that account only:

- **The `POST` of `turn-on` carries it** as `"account": "444455556666"` beside `action`, and as `input.entered`; both are left out when none was entered.
  With another account a tool connects nothing, keeps nothing and answers `waiting` with the account AWS named in `view.values.account`. Say it there when done, too.
- **The console checks for itself.** A line from AWS in `input` that names another account never reaches the tool. A tool that says `done` in another
  account, or does not say which (there or in `/v1/setup/connect/where`), does not get its tick. Connect AWS in one visit and a tool's own page are
  checked when AWS's value comes back, before the test and before the save.
- **The answer to the page** has `"other_account": {"entered", "connected"}` and, when the stack is known, `other_stack` (its page in AWS). With the right
  account `state.account_checked` is true and nothing is asked. With no number entered (all tools alike) AWS's link shows its account
  and only "Yes, test the connection" tests it; a pasted value needs the twelve digits typed beside it, and one that does not match never has its account shown.
- **Three short pages.** `GET` and `POST` of `turn-on` carry `X-Tidewater-Draws: setup-may setup-region setup-confirm`, and `"action": "back"` goes to the tool.
  The step also opens for a tool with `setup_page`, though it is in no list.

**Answer in time, and know what the person saw.** The console waits 5 seconds for an answer
(`TIDEWATER_CONSOLE_PLUGIN_TIMEOUT`); after that the person sees an error and the page stays as it was, whatever the tool
did meanwhile. So answer `working` with `poll` well before that, and never take "I sent the list" for "the person saw
it". A key in `view.values` that no field has is not shown, and is sent back in `input` as the tool last gave it: name the
list there, and make it only when that name comes back. The S3 tool does (`plan`).

**Going back to an earlier step.** A `waiting` or `partly-done` answer (to GET or POST) may carry `"back_to": "<step id>"`:
the tool needs one of its own earlier steps done once more, for example because it holds the AWS sign-in only in memory
and was restarted, or the sign-in ran out. The console marks that step pending again and answers with
`"back": {"tool", "id"}` beside `step` and `answer`. The page keeps showing the tool's words (say why, plainly) with one
button (`continue_label`, for example "Connect again") that opens the earlier step; once it is done, the person is back
at the step that asked. What was made (`made`) stays known. Only a step of the same tool that comes before this one can
be named; anything else is dropped.

A refusal uses the contract's usual answers (`422` with `message` and `problems` by field, and so on). The console
passes it on in plain words and changes nothing. An answer with no known status is refused as one the console
cannot read. Unknown parts of `view` are dropped, and texts are cut to their limits. `details` keeps its line breaks
and is shown folded.

Other `view` parts: `mode` (which of the console's own screens draws it, `^[a-z][a-z0-9-]{0,39}$`), `values` (what
each field shows now; a key no field has is not shown and is sent back as it is), `field_errors` (plain words by field key), `help_topic` (the "Get help from an AI assistant"
text that fits, below).

`items[].state` and the cost lines are there for a plan in plain words ("these changes, this cost") with Details,
followed by Continue. The tool decides the wording, including the Continue button's (`continue_label`).

## A link to a setup step

A tool can send the person to one of its **own** setup steps, in the same window. The key is `"setup_step": "<step id>"`, the `id` of
a step in this tool's `setup_steps`. It is never an address, and never another tool's step. The same key goes in four places:

| Where | Shape | What the console does |
|---|---|---|
| A page (`/v1/pages/...`, any kind but `chat`) | `{"kind": "summary", ..., "setup_step": "turn-on"}` | a button at the top and in the page's empty box, named by the step's `title` (below, "A tool that is off") |
| A button (a page's `actions[]`, a row's `action`, a board button's `action`, a Needs you `action`) | `{"key": "on", "label": "Turn on", "setup_step": "turn-on"}`, in place of `plan` or `form` | the button with its own `label`; pressed, it opens the step and asks the tool for no plan |
| A Needs you item | `{"id", "title", "why", "setup_step": "turn-on", "choices": [...]}` | a button named by the step's `title`, above the choices, which stay. An item may have `setup_step` alone |
| `/v1/status` | `{"tone": "idle", "line": "...", "setup_step": "turn-on"}` | "Not set up" in place of "Idle" on Home's card, and in front of the line in Now (once: a line that begins with those words stays as it is). With any other tone it is dropped |

- **Checked against the tool's manifest**, on the server: a value that is not the id of one of its own steps is dropped. The page, the
  item's choices and the line stay; a button left with nothing to do is left out, as any other.
- **The address**: `/app/first-run?step=<tool>/<step id>`. The console makes it; a tool never sends it. It opens the step at once, also one that is
  done or was skipped ("Do this step now" is then the main button), and also while another tool's step still waits. A step that waits for an earlier one of
  its own tool opens that tool's first waiting step; one that is not there opens what setup would show anyway. Setup then goes on with **that tool only** and ends
  there, saying that this tool is set up (or not fully, when a step was skipped), while the other tools' steps wait as they were.
- **"Finish setup"** on Home has a line in Needs you and a button on the card for each tool that waits, each to that tool's own next step. In the header it
  opens the tool whose page it is on, or the only one that waits, else the list on Home.
- **Only the console's owner can run a setup step**; anyone else who follows the button is told so. Send the key only to people in the console
  team (the signed person's roles).
- **An older console** ignores the key on a page, on an item and in the status without a word (so an item should have choices too).
  A button that has only `setup_step` is left out there, and the page says that a part was left out: prefer the page's own key.
- **A tool that is off**: the console draws every tab of it alike, from `/v1/status`, whatever the page says. Grey and naming
  an own step: "Amazon EC2 is not turned on yet.", the step's button at the top, and one box with the same button in place of the page's parts. Someone who may
  not run setup reads who can, and gets no button. So send `setup_step` in the status for everyone; the page's own key is not needed for this.
- **Off for now**: a grey status with **`"off_for_now": true`** (and no `setup_step`) does the same with Connect again; a page that still holds something keeps it, under
  the button. The console team's pages know it without the key (Settings > AWS connection); everyone else's only with it. Answer the status within 2 seconds.
  The marks on the page (`not_set_up`, `off_for_now`) are the console's own; one that a page sends is dropped.
- **A tool that sends no `setup_step`** at all looks as before.

## A step with the id `aws-connect`: Connect AWS in one visit

A tool that lists a setup step with the id `aws-connect` (any kind; its `endpoint` is never called) gets the console's
own pages for it: what Tidewater will do, which account, a few details, one trip to AWS (the setup file uploaded on
AWS's own page), "Is this
the right account?", the three tests, connected. The same steps for the person who installs, with every button's name:
the README, "Connect AWS". The step and its saved state are the console's
(`tool_steps/connect_step.py`, `aws-connect.json` in the state folder); what only the tool can do is asked of the tool.

**The pages**, by their name in `state.page` (wording: `web/src/pages/first-run/connect-words.ts`):

| Page | Heading | Moves on with |
|---|---|---|
| `intro` | What Tidewater may do with Amazon S3 | "Next: choose a region" (`choose`, `have`); "Use another account" opens `which`; "I don’t have an AWS account yet" (`none`). Before it, until the setup file was downloaded, the browser shows "Which tools do you want?", which the server knows nothing of (`web/src/pages/setup/tools/before.tsx`) |
| `which` | Which AWS account is for your buckets? (only after "Use another account") | "Next: what Tidewater may do" and "I don’t know the number" change the number kept (`POST /api/v1/setup/aws-account`) and go back to `intro`; "I need a new AWS account" (`none`) |
| `signup` | Make your AWS account (only after `none`) | "Open AWS sign-up" in a new tab, then "Next" |
| `details` | Where should new buckets be? | "Next: the steps on AWS", which downloads nothing |
| `aws` | Confirm on AWS, a short page with "Open CloudFormation in AWS" and, in the step where AWS asks for the file, "Download the setup file" (`web/src/pages/setup/aws/`). | "Open CloudFormation in AWS": AWS opens in a window of its own, and its link back brings the person to `confirm` |
| `confirm` | Is this the AWS account you want to use? (before AWS's answer: Waiting for you to finish on AWS). Not drawn when the account has matched: the test runs | "Yes, test the connection"; "No, it’s the wrong account" |
| `paste` | Paste the value from AWS (and the account number, when none was entered in the first setup) | "Test the connection"; reached from "The link on AWS didn’t bring me back" |
| `done` | Amazon S3 is on: the page ends the step itself once every test passed (a failed test: the tool's own `title` and `sentence` for it, with "Test again"; "This computer couldn’t sign in" with the advice about the stack only when AWS refused the sign-in, or the tool sent nothing readable) | "Continue" |

Which account it is (`tool_steps/account_check.py`): all twelve digits are compared here, when the value comes, at the test and at the finish. Another
account than the one entered: the value is dropped, nothing is tested or connected, and the page says "This is a different AWS account". The answer has
`other_account: {entered?, connected?}` and `left_stack: {region, stack, link, account?}`, the stack to remove; `state.account_checked` says the account matched.
`POST /api/v1/setup/tools/<tool>/use-account` with `{account}` makes the account refused last the one entered, and connects nothing.
The setup file is asked for with the account's number while one is kept, so that AWS refuses it in any other account (not tried on real AWS).
The short pages are in `web/src/pages/setup/tools/`, the rest in `web/src/pages/first-run/ConnectAws.tsx`.

What the stack makes is listed on the first page: the role `tidewater-buckets`, this computer's
sign-in `tidewater-this-computer`, and the key `alias/tidewater-buckets` (about $1 a month; the rest is free). To undo it: Settings > AWS connection ("The web pages", below).

**The console's routes** (the owner only, after the same tool's steps before this one):

| Route | What |
|---|---|
| `GET /api/v1/setup/steps/<tool>/aws-connect` | `{step: {tool, id, state, made}, state}` |
| `POST /api/v1/setup/steps/<tool>/aws-connect` | body `{action, input}`; the same answer, plus `field_errors` (by box: `region`, `value`, `account`; nothing moved), and `open` (AWS's page for the upload, after `link`) |
| `GET /api/v1/setup/steps/<tool>/aws-connect/file` | the setup file, as a download: `Content-Disposition: attachment; filename="tidewater-s3-setup.yaml"`, never cached. The owner only, once the details are answered (409 before, and for a step that is done); the tool's refusal is a 502 in its own sentence. Reading it changes nothing |
| `GET /setup/aws?key=<return key>&from=<connection value>` | where AWS's link `FinishInTidewater` sends the browser. The signed-in owner only, and only with the step's return key (made when the details are saved, new on `other` and when they change, written into the setup file as `ReturnKey`; never in the pages' state or a log): the value is read and kept, never tested or saved, and the browser goes to `/app/first-run#confirm`. Otherwise the value is dropped and the browser goes to the page with the paste box, which says why in words: `#paste-old` (the link carries another return key: a stack from an earlier setup file), `#paste-other-account` (the setup was done in another account than the new one, below: the page "This is your main account"), `#paste-unusable` (no key, or a value that cannot be read or kept). A step not at its AWS pages: `/app/first-run`. Not signed in: the sign-in page says the person is back from AWS, and the paste page after it (`#paste-signed-out`) says to press the link again |

`state`: `{page, pages, path, region, level?, upload, other, returned: null | {region, stack,
account?}, pasted, account_checked?, checks: null | [{ok, words, title?}], aws_answer?}`. `returned` is what the tool read from the value, never the value;
`stack` is the stack's name as the value gives it (`tidewater` for a version 1 value). `returned.account` is there for a value AWS's link brought, and
for a pasted one only once it matched ("Check the account", below). `account_checked` is true once the account has matched. `pasted` says the value came from the paste box : the action `returned` always is one, whichever page the step was left on, and only the return address is AWS's link; reading the state changes nothing, so a second tab may read it whenever it gets focus, or every few seconds while it waits (the pages do: the tab left on the AWS page says "You're back from AWS" once the value has arrived in another tab, and says only that, whatever the step reaches afterwards, until it is refreshed; it reads once more before any press of its own acts; a tab on a later page shows the connection once it was tested or finished in another);
`upload` is AWS's page
where the person picks the downloaded file. The tool is asked for it when the AWS page opens, and again when its button is pressed. A check's `ok` is
`true`, `false`, or `null` for a test that could not be tried yet (no bucket to try to open a file in): that one is not
shown as passed and is not in the way of connecting. A check that is `false` carries the tool's `title`, when it sent one: the page's
heading, with `words` under it. The page keeps its own "couldn’t sign in" text for a first check that says exactly "AWS answered, but it
didn’t accept this computer."; a tool that means a refused sign-in sends that sentence.

Actions: `go {page}` (a page the answers so far allow; the browser's Back and Forward), `back`, `choose {path}`
(`have`, `new`, `none`; `new` is a 409 until the new account is there, below), `details {region, level?}`, `link` (a 409 when the tool says no page of AWS), `returned {value, account?}` (the paste box: on to `confirm`, nothing is tested), `other` (to `details`, with a
new return key), `test {account?}`, `finish`. `test` is refused with a 409 until the account has matched; after that it may be sent
again without anything ("Test again"). `finish` needs the match as well as the tests. Every move is saved, Back included, so a page opened again is the page that was left. A refusal is a 4xx with
`{error}` (409 for a page not reached yet); a tool that is down or unreadable is a 502 with its name.

**Check the account.** Nothing is tested before the account in AWS's value has matched. All twelve digits are compared, on the server and in
constant time (`tool_steps/account_check.py`):

| | A number was entered in the first setup | None was |
|---|---|---|
| AWS's link brought the value | compared with it as it arrives. The same: matched. Another: `other_account`, and nothing is kept | the page shows `returned.account`; only `test {account}` with that number, the person's yes, is a match |
| The value was pasted | the same | the number is typed beside it, `returned {value, account}`, and compared. Not twelve digits: the field error `account` |

- `other_account {entered?, connected?}` beside `state`: the page "This is a different AWS account". **A pasted value that did not match never
  has its account number in an answer** (anybody could have made it): there is no `connected`, no `account` in `left_stack`, and `use-account`
  ("Use ... instead") is refused.
- **`other_account.fixed: true`**: `entered` is the account of the tool that was connected first, which every later tool uses whatever number was
  entered. The page is "... isn’t connected"; `use-account` is refused, and the setup file that was used no longer leads back (a new return key). When a tool can't say where it is, the account confirmed last counts.
- `left_stack {region, stack, link, account?}`: the stack in the account that is not wanted, for "Remove the stack from account ...", until setup is
  over. The console deletes nothing itself. Both are kept in memory only, so a console that starts again no longer has them.
- With a number entered the return key stays, so the same setup file can be uploaded in the right account. `other` makes a new key: the first
  file and its link are refused from then on.
- A number that is changed or taken away means a new download on the page. With path `new` the value is compared with the new account's number.

**What the console asks of the tool** (`tool_steps/connect.py`, `OverCaller`): eight routes under the tool's
`/v1/setup/connect/`, all `POST` with JSON, each with the signed header of the owner whose request it is. The console
never loads the tool's code: the tool holds this computer's key.

| Route | In | Out |
|---|---|---|
| `certificate` | `{}` | `{certificate}` |
| `link` | `{region, address, certificate, return_key}` | `{upload}`: it must be AWS's own page for that region, `https://<region>.console.aws.amazon.com/cloudformation/home?region=<region>#/stacks/create/template?stackName=<name>`; anything else is not used, and neither is any other part of the answer |
| `file` | `{region, address, return_key, account?, level?}` | `{name: "tidewater-s3-setup.yaml", level, text}`; `level` is what was chosen (S3: `look` is View, `full` is Manage). With a level other than the widest, the answer must name that same level, or the console hands out no file. `text`: the template with the answers as each parameter's `Default`. The console serves `text` under its own file name |
| `parse` | `{value}` | `{account, region, stack?}`; without `stack` the console takes the name a version 2 value carries (`tidewater-connect:2:…:<stack name>`), else `tidewater`, the name an earlier version gave it |
| `test` | `{value}` | `{checks: [{ok, title, sentence, exact}]}`, three, in order; the only call that reaches AWS (the console waits 30 seconds for it) |
| `save` | `{value}` | `{saved: true}` |
| `where` | `{}` | What this computer is connected to: `{connected: true, account, region, stack, link}` (`link`: AWS's own page that lists the stack), or `{connected: false}` (with `another_way`: "What a tool must do", below). With `deletes_read: true` while connected, its `disconnect` also deletes what the tool read from AWS (below, "What a tool must do", 8). Anything else in the answer is not used. Read from this computer, never from AWS. Asked for Settings > AWS connection (`aws_disconnect.py`) for anyone on the console team; a tool that answers 404 is said to need an update, never "not connected" |
| `disconnect` | `{}` | `{was: {account, region, stack, link}}`, or `{was: null}` when nothing was connected. Takes this computer's sign-in and key away, and the running service drops the AWS keys it holds before it answers (the console waits 30 seconds) |

A refusal is a 4xx with `{error: <one plain sentence>}`, shown to the person as it is. Something shaped like an access
key never reaches the tool: the console refuses it first, keeps and logs nothing of it, and clears a value held before.
`address` is the address the owner's browser used for the console. A sample console answers the calls with made-up
values (`connect.StandIn`) and reaches nothing.

### A new AWS account, made by the person (`tool_steps/new_account.py`)

Before Connect AWS the console can help the person make an account for Tidewater. It stands beside the steps (`GET /api/v1/setup/steps` says
nothing of it) and is offered while Connect AWS is not done, also before its turn: the account first, then the sign-in steps, then
Connect AWS. Its pages are `web/src/pages/sign-in/NewAccount.tsx`, reached from the page that asks for the account and from the region page. The console makes no account: it hands out `tidewater-new-account.yaml` with one thing in it, the
account (kept if the stack is deleted; no role, no key). The person uploads it in their main account with their own AWS sign-in, as the stack
`tidewater-new-account` in us-east-1.

| Route (the owner or an admin) | What |
|---|---|
| `GET /api/v1/setup/new-account` | `{offered, state, name, email, account, role, stack, upload}`. `state`: `off`, `named` (name and email saved), `started` (the file was handed out, so AWS may have made the account), `made` (its number is known: `account`). `role`: what AWS puts in the new account, for its Switch Role page. `upload`: AWS's page for uploading the file, in `named` and `started` only |
| `POST /api/v1/setup/new-account` | `{action, input}`: `save {name, email}` (wrong ones come as `field_errors`), `not_made` (the person says AWS made none: name and email may be changed, and the old link stops working), `have {account}` ("I have the account": its number, typed; also mends a wrong one). 409 once Connect AWS is done, for `save` from `started` on, and for `not_made` in `made` |
| `GET /api/v1/setup/new-account/file` | the file, as a download, never cached; the same one each time while `started`; 409 with nothing saved, or in `made` |
| `GET /setup/new-account?key=<return key>&account=<number>` | the link in the stack's Outputs. The number is kept only with this file's own key. Then `/app/sign-in/new-account`, which goes on to where the person was (the sign-in pages, or the tools), with `#old` (another key) or `#unusable` (no key or no number) when it was not kept; not signed in: the sign-in page first, then `#signed-out` |

Kept in `aws-new-account.json` in the state folder (owner-only): name, number, the link's key, and the email until the number is known. It stays over a
restart and a disconnect. The number, the email and the key are never logged.

**Connect AWS with a new account:** once the number is known, the choice `new` uses the usual setup file, asks for no name or email, and takes a
connection value from that account only. Any other is refused in words at the paste box, the test and the save. Without a number, `new` is refused with a 409.

### The optional monthly budget (`tool_steps/budget.py`)

Settings, Budget: for every admin, with or without a tool, and not in the sample. It is off by default, stands beside the steps and not among them
(`GET /api/v1/setup/steps` says nothing of it), and setup counts as finished with or without it; the setup's last page has a card that leads there.
The console makes no budget, needs no permission for one and can't see it in AWS: it hands out `tidewater-budget.yaml` with one budget, `tidewater-budget`, and the person
uploads it with their own AWS sign-in as a stack of its own, `tidewater-budget`. AWS sends the warnings itself, by what was really spent, at 50, 80 and 100 percent.
That it is on, a changed amount and that it is deleted are what the person says. While Ledger has the budget, all of this is Ledger's (below).

| Route (the owner or an admin) | What |
|---|---|
| `GET /api/v1/setup/budget` | `{offered, tool, ledger, own_file, account, account_name, state, amount, currency, emails, points, stack, upload, look, looked_at, look_problem, look_reason}`. `offered`: `false` only in the sample. `account`: the one the tools are connected to, or `null`. `state`: `off`, `chosen` (saved here), `on`, and with Ledger `deleted`. `upload`: AWS's page for uploading the file, in the region of the tools, else `us-east-1` |
| `POST /api/v1/setup/budget` | `{action, input}`. The console's own: `save {amount, emails}` (what is wrong comes as `field_errors`), `made` (it was created, without AWS's link), `amount {amount}` (changed in AWS), `gone` (deleted in AWS; what was typed goes). 409 when it is not their turn, and for all four while Ledger has the budget. Ledger's: `check` and `read` (the tool may give the answer it kept for up to 5 minutes); 422 without Ledger |
| `GET /api/v1/setup/budget/file` | the file, as a download, never cached; 409 with nothing saved, or while it is on |
| `GET /setup/budget?key=` | the link in the stack's Outputs (row `BackToTidewater`), with the address the browser used and this file's own key. With the right key the budget is on, then `/app/setup/budget/confirm`; any other key changes nothing and leads to Settings, Budget. Signed out: through the sign-in to `/app/setup/budget/back?key=`, which opens the link once more. With Ledger, whose link has no key: the console asks Ledger, then `confirm` or `missing` |

Kept in `aws-budget.json` in the state folder (owner-only): the amount, the addresses, the key, and the account and region the file was made for. It stays when a tool is disconnected or
removed, as the stack in AWS stays too. A budget of another account than the one now connected is not shown. The addresses, the amount and the key are never logged.

**With Ledger, the last look** (the link back, or `check`) is kept, so a page can tell "not found" from "no answer":

| `look` | Means | `state` after it |
|---|---|---|
| `null` | never looked since the last `save` or `skip` | as it was |
| `found` | the budget is in AWS | `on` |
| `not_found` | AWS answered: no such budget | `deleted` if it was `on`, else as it was |
| `no_answer` | AWS refused or did not answer, or the tool is down or too old | as it was, never `deleted` |

`looked_at` is its time in UTC, or `null`. `look_problem` is the reason for `no_answer` in one plain sentence, else `""`.
`look_reason` is the tool's own word for it: `no_answer` (AWS did not answer), `refused` (AWS refused) or `other_kind` (changed in AWS to a kind the tool can't show);
`""` from a tool that sends none, for any other word, and when the tool itself is in trouble. The pages then show `look_problem` as it comes.

**Asked of the tool:** `POST /v1/setup/connect/budget` with `{"fresh": true}` (ask AWS now, not the answer kept for 5 minutes); the answer is `{budget: null | {amount, spent, points, emails, read_at}}` (`spent` is `null` while AWS has not worked it out),
or a refusal with `{error: <one plain sentence>, reason?}` (`reason`: one of the three words above). A tool that answers 404 is said to need an update. A budget that can't be read leaves the
state as it was.

## "Get help from an AI assistant"

`POST /api/v1/setup/help` with `{"topic", "tool"?, "error"?}` returns `{"text"}`: a fixed text to copy into any
assistant. The console sends it nowhere. It is open before the owner exists, because it holds nothing private.
Topics: `apt`, `code`, `otp`, `link`, `groups`, `refused`, `offline`
(`tool_steps/help.py`).

The text never holds the setup code, a sign-in code, a password, a key, an account number or the sign-in address.
The only outside part is AWS's own error. Before it goes in, the console takes out account numbers (12 digits),
ARNs, request ids, web addresses, host names, IP addresses (v4 and v6) and key, id, token or secret shapes, and says what was
taken out. Tests plant one of each.

Wording: the coordinator's final text, with one change. "Approve" is written "allow" (AWS's button is called Allow),
because the open console's code holds no word of that family. The texts for another
product's own tool are left out.

## Progress

The first run has one progress store, the owner sign-in's (`tidewater_console/firstrun/progress.py`,
`setup-progress.json` in the state folder, `TIDEWATER_CONSOLE_STATE_DIR`; the package sets it to its data folder). A
tool's step that is done or skipped is marked there as `tool:<tool id>:<step id>`, beside the console's own `owner`
and `authenticator`, so `GET /api/v1/setup` shows it. What that store has no room for (a step that is `partly-done`,
and what the tool said it made) is kept beside it in `tool-steps.json`. Both are owner-only and written aside and
renamed. A step in neither is `pending`. Nothing a person typed into a step is kept. A sample console keeps its own
progress apart, never in the real folder. A file that can't be read counts as no progress; the tools' own answers say
what is already made. When no step is pending (and no tool is still starting), the store's own "finished" mark is set.

Rules:

- A step runs only when every step of the same tool before it is done or skipped. Another tool's step that still waits keeps it
  from nothing: setup shows the steps in order, and an address that names a step ("The address", above) opens that one.
- A `done` step isn't run again. Its page can still be opened: it shows what was made, with Continue. Connect AWS in one visit has its own way, until its Continue is pressed: "Use a
  different account" (`other`).
- A page that shows work being done never moves on by itself: it stays with every item marked, and waits for Continue.
- Skip works only on a step whose manifest says `skippable: true`, and only when it is that step's turn. A skipped
  step can be run later; until the tool says done, it counts as pending again.
- Setup is `done` when no step is pending or partly done. A tool still waiting to start doesn't hold it up: its steps
  show once it answers.

## The API

| Route | Before (b) | After (b) |
|---|---|---|
| `GET /api/v1/setup` | the owner sign-in's route (docs/first-run.md): the setup code, the owner, and `progress` with every step marked, tools' steps included | the same for an admin; anybody else gets only whether there is an owner |
| `GET /api/v1/setup/steps` | `{"phase": "setup-code", "setup": "/signin/setup"}`, no sign-in needed, nothing about tools | the owner only: `{phase: "steps" \| "done", console_steps, steps: [{tool, tool_name, menu (the tool's name in the menu), id, title, description, skippable, fields, state, made}], waiting: [{tool, name, why}], current: {tool, id} \| null, pending}` |
| `GET /api/v1/setup/steps/<tool>/<step>` | 409 | the owner only: `{step: {tool, id, state, made}, answer: {status, made, view}}` |
| `POST /api/v1/setup/steps/<tool>/<step>` | 409 | the owner only: body `{action, input}`; same answer |
| `POST /api/v1/setup/steps/<tool>/<step>/skip` | 409 | the owner only: `{step: {...}}` |
| `POST /api/v1/setup/help` | open | anyone signed in: `{"text"}` |
| `GET`, `POST /api/v1/setup/steps/<tool>/aws-connect` | 409 | the owner only: Connect AWS in one visit (its own section above) |
| `GET /setup/aws?key=...&from=...` | 307 to `/signin/setup` | AWS's link back; the signed-in owner only (above) |

"The owner only" on this page also lets in an admin: someone with the team role from the sign-in in use
(docs/first-run.md, "The choice of sign-in").

"The owner" is the owner sign-in's owner (person id `owner`; `/api/v1/me` says `identity: "owner"`). With the owner
sign-in off (`TIDEWATER_CONSOLE_LOCAL_SIGNIN` not on: Identity Center or Entra only, or a sample), the console counts as
set up and the console team runs the steps (`tool_steps/owner.py`, `AlreadySetUp`).

**The gate.** Until the owner exists (the owner sign-in's own check), only these answer: `/healthz`,
`/v1/console.json` (for installers), every sign-in page (`/signin/` and below: the owner sign-in sends people to setup
itself), `/api/v1/me` ("sign in first"), the setup routes (`/api/v1/setup` and below; the tools' step routes there
answer 409 themselves until then), Identity Center's routes (team only), and the web app's files (`/app/assets/`,
`/app/brand/`, `/app/theme.css`). Any other page (a GET outside `/api/` and `/v1/`) gets a 307 to `/signin/setup`.
Everything else gets `409 {"error": "The console is not set up yet. Finish setup first.", "setup": "/signin/setup"}`.
While an identity provider is in use (named in the settings), the team can sign in before there is an owner, so the
gate is open; the tools' steps still wait for the owner. A sample console has no gate.

**The tool's port.** Every call to a tool on this machine (`plugins/client.py`, `http_transport`) makes a connection of
its own and checks it before anything is sent: the tool's end of that connection must belong to the console's own user, or
to root (`/proc/self/net/tcp` and `tcp6`: the row whose address is the tool's and whose other end is ours). Any other
user's program, or tables that cannot be read, is refused: "another program holds this tool's port". So nobody else on
the machine who takes a stopped tool's port gets a signed call.

- **Root is let through** because Docker publishes a tool's port through a program of root's. Root can read the console's files anyway.
- **A tool that is busy** has not picked the connection up yet; whoever listens on the port then decides.
- **macOS and Windows** have no such tables: **there is no check there**, for a source install. The packages are for Debian
  and Ubuntu.
- **A tool on another machine** is not checked this way. The AWS access for the Files page goes to one only over https.
- **A console in a container** checks what is on 127.0.0.1 as the container sees it. With the machine's own network
  (`network_mode: host`) it must run as the same user as the tools. With a network of its own, the tools are "another
  machine".
- **Docker with `userland-proxy` switched off** has no program on the port, so a tool published on 127.0.0.1 is refused.

**Not there yet: the signed challenge.** The console does not ask the tool to prove that it holds the token. So another
program of the console's own user on that port is not told apart from the tool. That user can read the token file
anyway. The challenge is planned for a later version (it needs code in the tool kit).

## The tools part of the first setup

`/app/first-run` first asks which tools to turn on (Amazon S3, EC2 and Redshift, where installed), then shows the next one's own step in short pages (`web/src/pages/setup/tools/`). It needs a console server that keeps
the choice; without `picked` in the answer, `/first-run` is as described under "The web pages".

- For an admin `GET /api/v1/setup/tools` also gives `picked` (a list of tool ids, `null` when never asked), `next` (the first chosen tool that is not on, worked out by the server, or `null`) and `first_setup` (`false`: this part
  is over, and nobody is led into it). `POST` takes `{"picked": [...]}` and answers the same three; a `next` sent along is ignored. Skip sends `[]`; "Stop here" sends nothing.
- `?step=<next>/<step>` opens the short pages only for the tool that is `next`; for any other tool, the pages of before. Back from AWS (`#confirm`, `#other-account`, `#paste-...`) they open for the tool the link is for.
- `aws-connect`: with an account number entered, the page sends `test` with nothing beside it, and `finish` by itself once every test passed. With no number entered it sends `account`: the one it showed, after the yes, or the one typed beside a pasted value.
- `turn-on`: a view whose `mode` is `setup-may`, `setup-region` or `setup-confirm` is drawn as a short page. In `setup-may`, the first `items` say what each option of the choice field means, in the same order; an item with `cost` is
  the price. Back on the last two sends `back`. A view with any other mode, or none, is drawn as before.
- **The setup file of `turn-on`** is saved by the browser only when "Download the setup file" on `setup-confirm` is pressed. The page takes it from the end of `setup-confirm`'s `details`: after an empty line, a JSON template whole (with `Resources`, no empty
  line inside), letter for letter, its last line break too; `details` holds 60,000 characters. The lines before it name the file (`tidewater-<tool>-setup.json`), and `link` opens AWS's page that takes an upload. An item whose text says "under Details" is
  then left out. Without a whole file, or with another link, the page is drawn as the tool sent it.
- **A tool with `setup_page: true` as well (EC2, Redshift) comes back by AWS's link.** When `setup-confirm` has a `link` to AWS's upload page and `level` and `region` in its `values`, the console draws that page with S3's words and takes the
  file from `POST /v1/setup/page/file`, for that level and region; `parse`, `test` and `save` follow as on the tool's own page. The browser hands the two answers over with `{"action": "first", "input": {"level", "region"}}` to
  `/api/v1/setup/tools/<tool>`; other answers make a new return key. `/setup/aws` then leads to `/app/first-run?step=<tool>/turn-on` with `#confirm`, `#other-account`, `#paste`, or `#paste-old` (another key, but the value names this tool),
  and to `#on` when the link was used already. AWS opened from the tool's own page (`open` without `first`) leads back there. Once `save` said yes, the console asks `GET turn-on` again: it must say `done`, with `account` in `values`.
- Either step's answer may carry `other_account: {"entered": "...", "connected": "..."}` (twelve digits each) at its top level: nothing was connected. `other_stack` beside it is that stack's page in AWS, when
  known; the page links to nothing else. "Use ... instead" sends `{"account"}` to `/api/v1/setup/tools/<tool>/use-account`, which takes only the account the server refused last for that tool and connects nothing. The return key stays,
  so the link of the stack that is there works again.
- The number entered goes to a tool that lists the step `turn-on` as `"account"`: beside `action` and `input` there, and beside `value` and `level` in `POST /v1/setup/page/test` and `/save`. It is left out when none was entered.

## The web pages

`/app/first-run`: a progress list on the left (the console's own two steps, then each tool's), the current step on the
right, with Back, Skip (when allowed) and Continue, or Try again on a partly-done step. The list opens any tool's next step; after it, the same tool's
steps come first, then the other tools'. All wording sits in one file,
`web/src/pages/first-run/words.ts`, so it is easy to change. The console team is sent there once per browser session
when steps are pending.

`/app/example` is not in the first release: the example page is kept in `web/later/example` and is not
built, so the address opens what any unknown page opens. The real console with sample data, as a separate sample copy, is a
first-update item.

`/app/settings/aws`: "AWS connection", for the console team (`web/src/pages/AwsConnection.tsx`; it was "Disconnect from AWS", at the
same address). "Connected now" has the account and the region once, and a row for each tool that connects to AWS: what it may do, its stack
and its state, with Connect or (off for now) Connect again where there is something to do. The tool's name leads to its own settings page,
which has Turn off for now and Disconnect. Under it is "Your AWS sign-in page" (`aws-address.tsx`, `team_aws.py`). The connection cards are on (
`/app/settings/tools/<tool>`; `web/src/pages/aws-connection.tsx`, with the wording). Disconnect asks first and then opens that page at the
next step: "Open the stack in AWS" (AWS's own page, in a new tab), what is still in AWS, and Connect again. The console deletes nothing
in AWS and cannot see whether the stack was deleted, so it keeps the stack's name, account, region and link, one stack for each tool
(`aws-left.json` in the state folder, owner-only), until the person presses "I’ve deleted the stack". With
`TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE` `off` there is no entry, no cards and no routes. The routes, for the console team:

| Route | Answer |
|---|---|
| `GET /api/v1/settings/aws/tools` | `{tools: [{tool, name, step, state, ...}]}`. `state`: `connected` (with `account, region, stack, link`, and `can_pause: true` when it can be turned off for now, and `deletes_read: true` when its Disconnect also deletes what it read), `paused` (off for now, with the same four), `not-connected` (with `another_way` when the tool said so) or `no-answer` (with `error`, `details?`). Unless it is connected or paused, `left {account, region, stack, link}` is the stack it was disconnected from |
| `POST /api/v1/settings/aws/tools/<tool>/disconnect` | that tool's row as it now stands, with `result`: `disconnected`, `was-not-connected`, `failed` (`error`: the tool's own sentence, when it sent one) or `no-answer`; and `read_deleted` when the tool said it. After `false` the row keeps it, until the console starts again, and the same call once more reaches the tool |
| `POST /api/v1/settings/aws/tools/<tool>/pause` | that row, with `result`: `paused`, or `failed` (`error?`), `no-answer`, `was-not-connected` |
| `POST /api/v1/settings/aws/tools/<tool>/resume` | that row, with `result`: `connected`, `gone` (AWS refused the kept key; still paused), or `failed`, `no-answer`, `was-not-connected` |
| `POST /api/v1/settings/aws/tools/<tool>/stack-deleted` | body `{account, region, stack}`: that note is forgotten; the tool's row |

A disconnect asks the named tool alone. No other tool is called, restarted or changed, and there is no route that disconnects several.
After anything but a plain yes the tool is asked again where it stands. A tool that is no longer connected has its own setup step to do
again; it is a 200 also when the disconnect failed: read `state` and `result`.

**What a tool must do** to be in the list and have the cards on its settings page. The console draws both; a tool builds no page, no
button and no card for this, and copies no code:

1. Have the setup step `aws-connect` (S3) or `turn-on` (EC2, Redshift) in its manifest's `setup_steps`. That is what puts it in the list, and
   where Connect and "Connect it again" lead. The step must take the person through connecting again when it was done before.
2. Answer `POST /v1/setup/connect/where` from this computer, without asking AWS: `{connected: true, account, region, stack, link}`, with the name and
   region of **its own** stack, or `{connected: false}`, or `{connected: false, another_way: "<one sentence>"}` when it signs in to AWS but not
   by its stack.
3. Answer `POST /v1/setup/connect/disconnect` with `{was: {account, region, stack, link}}` (`{was: null}`: nothing was connected). It takes away its own
   sign-in and key, and its running service drops the AWS keys it holds before it answers, within 30 seconds and without a restart. It
   never touches another tool's files, service or stack, and deletes nothing in AWS.
4. When it can't: a 4xx (it refused) or a 5xx (it tried and could not) with `{error: "<one plain sentence>"}`, still connected. The sentence is
   shown under "<Tool> is still connected to AWS." Without one the console says that the sign-in key could not be deleted.
5. After a disconnect, keep answering its pages and `where`, and say in its status that it is not set up (`setup_step`, above).
6. Have settings in its manifest (`settings`), so that Settings has a tab for it. Without them the page is there, with these cards alone,
   but only the list leads to it.

7. For "Turn off for now", do what the next section says. A tool that does not is never offered it; the rest works as before.
8. When its `disconnect` also deletes what the tool **read** from AWS and keeps on this computer (first Tidewater S3), say so with `deletes_read: true` in `where` while
   connected, also while off for now. The console then says it on the card and in the question. Without it the page says what it said before, so it is never said of a tool that doesn't do it. In the answer of
   `disconnect`, `read_deleted: true` when all of it is gone, or `false` when the sign-in is gone but some of it is still there: the console offers "Try again", which sends `disconnect` once more (then
   with `was: null`). Never the history of changes, the person's settings, or anything in AWS. The console's words are in `web/src/pages/aws-connection.tsx`, `READ` by tool.

### Turn off for now: the contract (the same for the console, S3, EC2 and Redshift)

Each tool has two choices. **Turn off for now**: the tool stops using AWS, but this computer keeps its key and stack details, and "Connect again" is
one button, with no new stack. **Disconnect** deletes this computer's key for that tool, as above.

| Call | Answer |
|---|---|
| `POST /v1/setup/connect/where` | as before, and `state`: `on`, `paused`, `left` or `off`. An older tool sends none: the console then hides "Turn off for now" for it |
| `POST /v1/setup/connect/pause` | `{"state": "paused"}`. The running service drops the AWS access it holds **before** it answers. Asked twice, it answers the same. If the off mark cannot be saved, nothing changes: 500 with one plain sentence under `error` |
| `POST /v1/setup/connect/resume` | takes the kept key, asks AWS once who it is (the call the tool uses today, no new permission): `{"state": "on"}`. AWS refuses: still paused, 409 with `error` and `"reason": "gone"`. No network is not "gone": 503 with a plain sentence |

The same rights, headers and refusals as `disconnect`: an administrator of the console only; no other page or tool may call it. The console waits 30 seconds.

**Must hold, in every tool:**

1. Off means off: after a restart of the service or the computer, after a package update, for terminal commands, for timers and anything running in the
   background, and never falling back to another sign-in on the computer. A command says in one sentence that the tool is off for now and where to connect
   again, and exits with an error.
2. If the mark for "off" is there but cannot be read, the tool stays off.
3. The kept key stays where it is, with the same owner and file rights. It is never copied, logged, shown, or put in an answer or an error.
4. Disconnect works from "off for now" too, without turning on first: it deletes the kept key and the mark.
5. No permission in AWS is changed or added.

**How the console reads it** (what the contract leaves open, chosen here):

- While paused, `where` also gives `account, region, stack, link`: the page shows them, and Disconnect remembers the stack. Send `connected: false` with
  `state: "paused"`, so that a console from before this does not say that the tool is connected. This console goes by `state`.
- `connected: true` with `state: "on"` is what offers "Turn off for now".
- After an answer that is no plain yes, the console asks `where` again and shows what that says. For "gone" the console has its own words; for any other
  failure it shows the tool's sentence, when it sent one.
- "Set up again" opens the tool's own setup step. When that step is finished the tool is on: it takes the mark away then.
- The tool's status and pages need no new key: the console writes "Off for now" in the menu and on Home itself, from `where`.

The words for what stops and what stays are the console's own for `buckets`, `ec2` and `redshift` (`KNOWN` in `aws-connection.tsx`); any other
tool gets two general sentences until its own are added there. `role` and `stays` in `where` are no longer read.

A kept test does all this on an installed package in a real browser: `scripts/installed-disconnect.sh`.

## Example: the S3 tool (`buckets`)

Setup for S3 now: the setup code, the owner's sign-in, Connect AWS in one visit (the section above), then "Open the
console". The S3 tool lists one step for it, word for word (`tests/test_tool_steps_aws.py` keeps it taken):

```json
{"id": "aws-connect", "title": "Connect AWS", "kind": "aws-connect",
 "description": "See what Tidewater will do in your AWS account. Nothing is made until you say so on AWS’s own page.",
 "endpoint": "/v1/setup/connect"}
```

**There is no first-bucket step.** Home then says there is no
bucket yet, with a New bucket button that opens S3's own page; "Delete files after" (starting at Never) belongs to that
page, not to setup.

```json first-run-example
{
  "contract": "v1",
  "id": "buckets",
  "name": "Amazon S3",
  "version": "0.8.0",
  "section": {"label": "Amazon S3", "group": "AWS"},
  "tabs": [],
  "setup_steps": [
    {"id": "aws-connect", "title": "Connect AWS", "kind": "aws-connect",
     "description": "See what Tidewater will do in your AWS account. Nothing is made until you say so on AWS’s own page.",
     "endpoint": "/v1/setup/connect"}
  ]
}
```

A test (`tests/test_tool_steps.py`) checks this example against the console's own rules.

## What the toolkit and the S3 tool add

- **Nothing in the installed plug-in file.** It stays a pointer.
- **The tool's served manifest** (`/v1/plugin.json`) gets `setup_steps` as above.
- **For Connect AWS in one visit** the tool lists the one step and serves the routes under `/v1/setup/connect/` (the
  table in that section). The console draws every page and keeps the step's state; the tool holds this computer's key,
  makes the setup file and the link, reads the value AWS sends back, and runs the three tests. Nothing is made by the
  tool or the console: the person makes the stack on AWS's own page.
- **The tool** serves `GET` and `POST` on each step's `endpoint`, checks the signed person header like any other call,
  answers in the shape above, and keeps its own record of what it made, so that `retry` carries on and never makes
  something twice. While a step waits on AWS (a device code), `GET` answers `working` with `view.poll: true`.
- The tool's `/v1/setup/` addresses must refuse a person the console didn't sign. They change a real account only on
  the person's Continue, after the changes were shown in plain words.

## How it joins the owner sign-in

The owner sign-in (`tidewater_console/firstrun/`, `docs/first-run.md`) does (a) and (b) with its own small server
pages: the setup code, then the owner, and then sends the browser on to the choice of sign-in, `/app/sign-in/choose` (the authenticator app is in Settings, Sign-in),
and from there to Home, which lists the tools. The web app sends the owner on to `/app/first-run` once per browser session while a tool's step is pending. A tool
with `setup_page` has no steps here: it is turned on from its own page (`docs/console-plugins.md`, section 5).
`tool_steps/owner.py` `FirstRunOwner` reads its owner check; `tool_steps/progress.py` writes into its progress store.
