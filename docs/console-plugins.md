# Console plug-ins: any project plugs into the Tidewater console

This is the main spec of this repository: contract v1, which a tool builds to so it can appear in the console. Agreed 2026-12-15. A dated
note is newer than the text under it.

## 1. Why

Any project should be able to plug into the Tidewater console. Each Tidewater tool is also a standalone project, free to use;
the console is the place they all come together.

So the console needs one small, versioned contract that a standalone project implements to
appear in it. The contract must:

- give **each plug-in its own menu entry** with its tabs inside. The menu is Home, one entry per plug-in, Operate, then agent
  rows and Other screens. Home's Needs you feed, the Now box and the agent rows stay shared;
- keep one look: a plug-in's pages use the console's own building blocks;
- let a project work alone, with **no approval or audit code in the open parts** (section 6);
- be open and boring: JSON over HTTP with an OpenAPI file, any language (core principles 3,
  12, 13).

## 2. What a plug-in is

A **plug-in** is a running service plus a **manifest**. The manifest says what the plug-in adds
to the console; the service answers a few fixed `/v1/` endpoints. The console never imports a
plug-in's code, and a plug-in never imports the console's.

```
standalone project (free to use)                Tidewater console
┌──────────────────────────┐   manifest        ┌──────────────────────────────────┐
│ its own CLI or small page│ ───────────────▶  │ menu: tabs + agent rows           │
│ /v1/status /v1/needs     │   /v1/ calls      │ Home feed, Now box                │
│ /v1/plan  /v1/apply      │ ◀───────────────  │ a request → its plan → your yes   │
└──────────────────────────┘   signed user     └──────────────────────────────────┘
```

## 3. The manifest (`/v1/plugin.json`, contract `v1`; shown here as YAML)

```yaml
contract: v1
id: s3-buckets                 # lower case, unique; prefixes every key below
name: S3 buckets               # plain words, shown to people
version: 1.0.0
base_url: http://tidewater-s3-buckets:8080   # a setting at install time, never in code
section: { label: S3 }         # the plug-in's own menu entry (default: name); exactly one
                               # optional group (2026-12-18): { label: Amazon S3, group: AWS } puts the entry
                               # under a small menu heading with every tool of the same group (plain words, at most 24)
tabs:                          # inside that entry, in this order
  - key: buckets
    label: Buckets
    who: [everyone]            # ignored since 2026-12-27: the console is for admins, who see every tab
    page: { kind: list, source: /v1/pages/buckets }   # built from the console's blocks (section 4)
    find: true                 # optional, list tabs only: Ctrl K finds this list's rows (section 4, "Search and filters")
    words: [storage, folder]   # optional: everyday words the search finds this tab by, never drawn ("Search" below)
    was: [old-buckets]         # optional: keys of tabs that are gone; their addresses lead here (section 4, "Long lists")
request_types:                 # optional: things people ask for through Requests
  - key: s3_bucket
    label: New bucket
    form: /v1/forms/s3_bucket  # field list: drop-downs, text, numbers, with choices
tasks:                         # optional: what the search box offers to do, at most 30 ("Search" below)
  - key: own-key
    label: Encrypt a bucket with your own key        # at most 60
    line: Choose the key, see the plan first.        # optional, at most 120
    words: [encryption, kms]                         # optional, never drawn: at most 20, each at most 40
    common: true                                     # optional: may stand under Common tasks, before anything is typed
    who: [everyone]                                  # ignored, as on a tab
    opens: { form: /v1/forms/own-key }               # exactly one of tab, page, form, setting
agents:                        # optional: rows under Agents in the menu
  - key: s3-handler
    label: S3 handler
now_checks:                    # optional: lines in the Now box
  - key: buckets
    label: Buckets
settings:                      # optional: the tool's setup, shown under Settings (section 5, "Settings")
  sections:
    - key: naming
      label: Naming
      fields:
        - { key: name_template, label: Name template, kind: text, default: "{environment}-{owner}-{purpose}" }
settings_page: true            # optional: the tool sends its settings as rows (section 5, "Settings as rows")
setup_page: true               # optional: the tool is turned on from its own page (section 5, "The tool's page")
tabs_change: true              # optional: the tool says which of its tabs it shows now (section 5, "Tabs that come and go")
settings_page: true            # optional: the tool sends a settings page of its own (section 5, "Which shape is drawn")
role_words:                    # ignored: there are no roles (section 5); a manifest may still hold it
  viewer: Sees everything, and may ask and answer questions.
naming: { access_point: "{project}-{environment}-{point}" }   # only for the S3 tool: how it names access points, for Settings > Naming (below)
list_key: true                 # only for the Costs tool: it takes lists made with the console's key (section 5, "What nobody uses")
```

**Search** (2026-12-25). Three optional parts help the search box (Ctrl K) find what a tool can do by everyday words:
`tasks`, `words` on a tab, and `words` on a setting (`settings.sections[].fields[].words`). `opens.tab` and `opens.setting` are keys of this same
manifest, `opens.page` a `/v1/pages/...` (or `/v1/slow`, section 5, "Why is it slow") and `opens.form` a `/v1/forms/...` address; never another site. A task only opens something: a form
still shows its plan first, and the tool still refuses what a person may not do. A task is sent only while the tab or page it opens shows; its `who` is ignored; one
that opens a setting goes to the console team alone. A task with the form of a request type or of a list's button is one line, with the task's
words; when its `who` leaves somebody out, that request type is not sent to them either. A task or a list of words that breaks a rule is left out and named on
Operate > Services; the rest of the tool works. An older console ignores all three parts, and a tool without them is searched as before.
Settings in `settings` are found one by one, with their value, for the console team only and only once the box is open. The value is never shown when the key or label
says secret, password, passphrase, passcode, token, credential or e-mail, or when it holds an @. A settings page of the tool's own is found as a page;
a tool with `settings_page` and no `settings` is not asked for settings by the search. A task with the typed words in its name stands before the settings, unless a setting is called exactly that. The console does not know whether a tool is connected: a tool
that is not leaves the `request_types` and `tasks` that need AWS out of its manifest.

**Access points in Settings > Naming** (2026-12-27). S3 names access points by its own setting, which the shared naming file does not hold. With
`naming: {access_point: <the pattern in use now>}` in S3's manifest the page has the row "S3 access points" with that pattern, without Edit. Send the
line once new access points follow `{project}-{environment}-{point}` by default, and send a person's own pattern as it is. Parts the console
knows: `{point}` (must be there), `{project}`, `{scope}`, `{owner}`, `{environment}`, `{bucket}`. Another part leaves the row without pattern and example; without the line there is
no row. An older console ignores it.

Rules: unknown fields are ignored (so `v1` can grow), including a tab's old `section` field from
before 2026-12-15; a manifest that asks for more than one menu entry (`sections`, `menu`) is refused
with a plain reason on Operate > Services.

Note 2026-12-19, **a tool newer than the console**: a tab whose page `kind`, or
a setting whose `kind`, is a word this console does not know (lower case letters, digits, `-`, `_`, 2 to 31 characters) no
longer refuses the manifest. The tool is plugged in; Services names each such tab and setting in amber. The tab stays in
the menu and its page is asked for: a tool may answer an older console with a kind it knows, else the page says "<tool
name> sent a kind of page this console does not know" (the console's 501, amber) and where to look for a newer console.
`find` on such a tab is ignored, and `home.lead` naming it claims nothing. A setting of an unknown kind is named in its
section as not shown; it is never edited or sent, so **a tool keeps its own value for any field missing from a
`PUT /v1/settings`**. Every other broken rule refuses the manifest as before. A higher `contract` (`v2`) is still refused,
and the console team, opening the tool's address, reads that it does not fit this console, not that it was removed.

Note 2026-12-22, **a tool made for another console**: `contract` is written `v` and a
whole number. A higher one than the console's is a newer tool, a lower one an older tool; none, or anything else (`V1`, `v1.1`,
`2`), is unknown. All three are refused, and the tool's card on Operate > Services and its own address say which it is and what
to do: update the console, update the tool, or ask its maker. The card shows the `name` and `version` from the refused
manifest when they are plain words, so **keep those two as they are in every later contract**; the contract words are under Details.
A tool on this contract with tabs or settings of a newer kind stays plugged in, and its card says to update the console.
In `/api/v1/plugins`, each `registered` entry has `fit`: null, or `{which, line, next}`.

Note 2026-12-27: **`who` is read by nobody any more.** The console is only for admins, and an admin sees every tab and every task, whatever `who` says; a word the
console does not know no longer refuses the manifest. Leave it out of a new tool:
an older console then shows the tab to everybody it lets in. Somebody who is no admin reaches no tool: no tab, page, form, search, question, chat, plan or apply, and gets the same 404 as for a tool that is
not there. Pages under no tab (an agent's page, another
address a row opens) reach the tool as before. `home.lead` is sent only while the tool shows that tab.

Note 2026-12-17: the tools' entries come in id order (the registration file's
name less `.json`; "reef" before "reef-log" before "reef2"), not by label or by when they were installed; the shared
lists (Needs you, Now, agent rows) and Home's lead claims follow the same order, and a tool that stops answering
keeps its place. Duplicates: two tools may share an entry label, a name like a console entry ("Settings") or tab
keys; each keeps its own entry and addresses. A tab key twice in one manifest refuses it; two tabs may share a
label. In the browser the same tool or tab again in the list is left out (the first wins), and a tool or tab with no
usable id, key or label is left out rather than stopping the menu.

Note 2026-12-22: `section.group` is one heading for tools that write it alike but for
capitals, spaces or an accent written apart ("AWS" and "aws"); the first tool by id gives the spelling. A letter in a name, label,
version or settings word holds at most six accents or marks; with more it is not plain words. A page's `title` that is missing, blank
or cannot be seen is the tab's label. In a registration file's name, letters that cannot be seen are shown as the replacement sign.

Note 2026-12-17: `contract`, `id`, `name` and `version` are
needed; every list and `section`, `home` and `settings` may be left out. `version` is text of at most 30
characters, shown as the tool wrote it (any scheme: `1.2.0-rc.1`, `2026.12.17`, `v3`); a number such as `1.2` is
refused ("version must be text ... (in quotes)"), and a missing or blank one reads "version is missing". Names,
labels, versions and settings words are plain words: no control characters, line or paragraph separators,
right-to-left or left-to-right override marks, or half letters (a lone surrogate escape in any JSON the console
reads is not JSON), and at least one letter, digit or sign one can see (a label of zero-width spaces or Hangul
fillers is refused). Accents, any script and emoji are fine. Addresses (the manifest, tab sources, agent pages,
forms) are printable ASCII: other letters are written escaped (`/v1/pages/caf%C3%A9`), a `%` only as a proper escape
that is not a control character, no `#`, and a page name after the prefix with no empty or `.` parts (`/v1/pages/`
alone, `//x`, `/./x` and `x/` are refused). `home.lead` is the key of one of the tool's summary tabs, as text.
`home` is always an object (`{"lead": "<summary tab key>"}`, or `{}` to claim nothing); there is no `/v1/home`
address in contract v1, and `home` written as an address or any other value refuses the manifest with words that show
the object wanted (note 2026-12-17: the Redshift tool 0.5.0 sends
`"home": "/v1/home"` and is refused). A tool's Home card is drawn from its own summary tab's `hero`, `cards` and
`timeline`, and its Needs you items from `/v1/needs`. `scripts/tool-look.sh <address> <id>` plugs a running tool
(its own offline sample) into a throwaway sample console and opens every page light, dark and on a phone.
A tool that answers with another tool's manifest (its `id`) is refused; with an `id` written twice, the last one
counts, as in any JSON reader. A registration file whose name is not UTF-8 is shown with the replacement sign.

## 4. Pages from the console's own blocks

A plug-in page is data, not markup. `GET /v1/pages/<key>` returns one of seven kinds, which
the console draws with its own components (same look as every other page):

| Kind | What it shows | Console part |
|---|---|---|
| `summary` | A one-line summary, compact cards with one big number each (trend line, value against limit), optional split bar, time charts, health checks and recent activity (a dashboard) | the Home card row |
| `list` | Rows with a title, a plain status, one primary action; a row opens its detail in a pop-up card | list + pop-up card |
| `detail` | Facts, a short history, actions (each with ask-first or undo) | pop-up card |
| `form` | Fields with drop-downs and checks | the New bucket form |
| `chat` | A conversation with the tool's helper: its last lines, open cards answered with one tap, a message box (2026-12-15, below) | the Chat page |
| `files` | A folder with Upload, and Download on each file (2026-12-23, "Files" below); a card's page, not a tab kind | pop-up card |
| `query` | A box to write a query in, what it costs at most before it runs, and its answer (2026-12-26, "Query" below) | the Query page |

Text is plain; technical names go in a `details` field shown smaller in monospace. Numbers
come from the plug-in, never invented by the console. A plug-in that needs something these four
cannot show asks for a new kind (a contract change), not a custom page.

Note 2026-12-17: a page is a JSON object whose `kind` is one of those
above, exactly as written. Anything else (a list, words, null, no `kind`) is answered
by the console with 502 "<tool> sent a page the console cannot read."; a kind from a newer tool with 501 (section 3, note
2026-12-19). Inside a page, each part is drawn only in the
shape this section gives it: words are text (a finite number is shown as text), numbers are finite numbers, lists are
lists of objects with their named fields (a row needs `key` and `title`; a card `label` and `value`; a meter
`key`, `label`, `value` and `of`; a check `label`; an event `what`; a fact `label`; a board panel its
`label` or `title`). A part or an item of another shape is left out and the rest of the page draws. A key used
twice in rows, meters, lists, runs, charts or filters: the first wins. An action needs a `plan` or a `form`. A chat
card's `choices` are kept only when every one is words (they are numbered). A series keeps its length: a value that
is not a number is a gap. Keys the console does not know are passed on as sent.
Note 2026-12-19: what is left out is counted and said on the page in amber ("2 parts
of this page can’t be shown. An update may help: look under Settings > Updates."): a board panel of an unknown kind, or an item (an object) without
the fields its part needs, such as a row with no `key` or a button with no `plan` or `form`. Not counted: null or loose words in a
list, a key used twice, unknown extra fields, links (they have their own notice). A form names each field of a kind it does not
know, which is drawn as a plain text box, and counts fields with no `key` or `label`.
Note 2026-12-22: the same is said where only part of a page is drawn. A tool's card on Home counts what its
overview page lost in `cards`, `hero` and `charts` ("... of this card ...", a quiet amber line under the card); Peek counts `log` lines
("... of what this run wrote ..."); a `charts` page counts metrics and events (objects) without what they need. What the rest of the page
lost is said on that page, not on the card. With nothing left to draw, the card or the charts say that, not "no numbers yet".

**Dashboards** (2026-12-15; first user the S3 Overview). A `summary` page may carry, besides `line`, `cards` and `bar`:

- `cards[]` extras: `of` (the limit or whole the value is out of, shown "11 of 12"), `context` (one small
  line, such as "+1.4 GB this week") and `series` (earlier values, oldest first, drawn as a trend line).
- `charts[]`: `{key, title, unit?, kind: "line" | "bar", window?, series: [{label, tone?, points: [[ISO date,
  number | null]]}], limit?: {value, label}, details?}`. Bars stack the series. The latest value is the big
  readout; hover or tap reads a day. A `detail` page may carry `charts` too (one bucket's size).
- `checks[]`: `{label, tone, line, at?, details?}`: health checks (a nightly check's results), worst first. A check that had
  nothing to look at is `idle`, with the reason in its `line`: it counts neither as passing nor as needing a look, and when every
  check is idle Home says "Nothing to check yet" (2026-12-22).
- `activity[]`: `{at, what, tone?, details?}`: recent activity, newest first, at most 12 shown.
- `example: true`: the page is labelled "Sample data".

Trend lines, bars, segmented bars and timelines only: the console draws no dials, gauges, pies or rings. Tone
means the same everywhere (broken red, attention amber, ok green). Older consoles ignore these fields.

**Work queue parts** (2026-12-15). A
`summary` page may also carry:

| Field | Shape | Drawn as |
|---|---|---|
| `headline` | `{text, line?, tone}` | a big serif line at the top, amber for attention, red for broken; `line` under it. The page's own `line` is then not repeated under the title |
| `meters[]` | `{key, label, value, of, ink?, tone?, context?}` | one row each: the label in its ink, a segmented bar (one segment per `of`, the used ones in the ink; one plain bar past 24), "value of of", `context` under it (amber for attention) |
| `asks` | `{count, title, line?, tone?}` | the questions card, amber with "Open ›" when `count` is above 0; Open shows this tool's own Needs you items (`/v1/needs`) in a pop-up card, answered there as on Home. With `count` 0 and a check in `checks` that needs a look, the console says so in amber in place of `line` (2026-12-24). For someone who may only look: see "One count" below |
| `lists[]` | `{key, title, style: "bars" \| "dots", rows[], empty?}`; a row is `{key, title, line?, side?, ink?, flag?: {label, tone}, open?, details?}` | short lists beside the meters: `bars` a solid left bar in the row's ink (Running now), `dots` a dotted one (Up next); `side` on the right, `flag` a small word in its tone; a row with `open` opens that detail page in a pop-up card |

Rows of a `list` page may carry `ink`, `side` and `flag` too. Inks are the console's named colours for whose
work it is: `accent`, `pink`, `blue`, `teal`, `muted` (an unknown name is muted). Laid out like the tablet's card:
headline across the top, the questions card and the meters on the left, the lists on the right (one column on a
phone). A page with `meters` does not draw its split `bar` (the rows show the same numbers); its `cards` stay.
`layout: "column"` (2026-12-16) draws the parts in one column at every
width, top to bottom: the questions card, the agent rows, then the lists (no halves). Any other value, or none, keeps
the halves. Older consoles ignore all of these.

**Display mode** (2026-12-19). A `summary` page may carry
`layout: "display"`: the console draws it for a tablet on a wall or a desk. It takes the whole window (no menu, top bar or
tabs), with a big clock and date in the tablet's own zone, the title, the tool's name and when it was last read, then the
page's parts in larger type, the work-queue parts in two halves from 768 px wide. It is read again every 30 seconds while it
is on the screen (sooner while busy or failing); a failed read keeps what was shown and says so. Lists and questions still
open their cards; the page's own `actions`, `links` and `head` are not drawn. It follows the console's look (the one picked in Settings, Appearance;
Tablet dark was removed, 2026-12-23). "Leave tablet view" goes Home. On any other kind of page the value is ignored.
Any summary page also opens in display mode at its own address with `?display=1`, with nothing to send, and "Leave tablet view"
goes back to it. The console shows no button or link for this (the "Open as tablet" button was removed, 2026-12-23). "Full screen" hides the browser's own bars
where the browser allows it. While a page in display mode is open and in sight the console asks the browser to keep the screen on
(2026-12-22; the browser's screen wake lock, so only at a secure address and not while the tablet saves power); a tool sends nothing for it. Older consoles draw a page with this layout as an ordinary page.

**Home and agent pages** (2026-12-15). All optional; older consoles ignore them.

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| manifest | `home` | `{lead: "<tab key>"}`, one of the tool's own `summary` tabs (anything else refuses the manifest) | names the tab the tool's Home card is drawn from (without it: the first `summary` tab). Since 2026-12-25 no tool has a large first card on Home: what needs somebody stands first. A choice of one saved before is ignored |
| summary page | `hero` | `{label, value, unit?, of?, tone?, line?, series?: number[], window?, tiles?: card[]}` | the tool's card on Home, three beside each other on a computer (2026-12-25): one big number "of" its limit, a trend line (oldest first; without `series` the first chart's first line), its line when the tool sends no Now line, and the **first two** small tiles, so send the two that matter most first. When `home.lead` is not sent and the page has `cards`, the first card is the big number and the next two the small ones; its tone sets the card's health word (2026-12-25: with no tone here and none in its Now line the card says "Not known", never "Healthy") |
| summary page | `timeline` | `{title?, lanes: [{key, label, ink?, spans: [{from, to, what?, ink?}]}], totals?: [{label, value}]}` | 24 hours, one lane each: spans in their ink, idle time hatched, busy time per lane (overlaps once), hour marks; a tap reads a span. Home joins every tool's lanes in one card |
| manifest | `agents[].page`, `agents[].tabs` | a `/v1/pages/` address (a `summary` page); keys of the tool's own tabs | the agent page `/agents/<tool>/<agent>` (menu and Services rows open it): health, last and next run, tabs Summary, its own tabs, How it works (only when its page has `how.steps`), Activity |
| agent page | `how` | `{steps: [{title, line?}], never?: [text]}` | numbered steps; "What it never does". With no steps (no `how`, an empty list, or only `never`) the agent page has no How it works tab and no How it works button (2026-12-23) |
| agent page | `runs[]` | `{key, title, status, tone, at?, running?, peek?, open?}` | the Runs list on Activity; a run with `peek` gets an eye |
| peek page (`detail`) | `log[]`, `running` | `[{at?, text}]`; true while it runs | Peek, a pop-up card read every 2 seconds while `running`, then no more. Read only |

Customize Home (order, wide or half, hide) is kept in the person's browser only; nothing goes to the tools.
An agent without `page` still gets the template from its `/v1/agents` row (Summary and Activity; it has no steps, so no How it works).

**Suggested values** (2026-12-15, first user: the bucket name in Tidewater S3). A form field may
carry `suggest`, a template naming other fields of the same form, for example
`"{environment}-{owner}-{purpose}-{region}"`. The console fills the field from it when the form
opens (with the other fields' defaults) and again whenever a named field changes; an empty field
leaves its part blank, a list is joined with `-`, an unknown name is blank. Once the person types in
that field the suggestion stops following, and what they typed is sent. A field with its own
`default` counts as typed. Older consoles ignore `suggest` (the field stays empty, and the tool uses
its own suggestion). On a calm form a name the person changed says "You chose this name." with the button "Use the
suggested name", which makes it follow again; the console draws both, the tool sends nothing for it (2026-12-27).

**A pull-down that takes a new answer** (2026-12-23, first user: Tidewater S3's Project). A `choice` drawn as a
pull-down (no `search`) with `allow_other: true` **and the hint `other`** (an object; `"other": {}` is enough) ends with the entry "＋ Add a new <label>…" (the field's label as it
reads in a sentence: "Project" gives "Add a new project…"). Picking it opens a text box named "New <label>" with an
Add button. Until Add, Enter, or leaving the box with words in it, the earlier pick stands (the name at the top of
the form follows the pick, so it changes then); Escape, or leaving the box empty, goes back to the earlier pick. The
new answer joins the list after the tool's choices and is picked; an answer the form came with that is not among the
choices is shown the same way. Words that match a choice's value or label pick that choice. With a `pattern` on
the field, words that do not fit are said in red and not added (capitals are made small when that alone makes them
fit); a person who moves on with such words in the box sends them, so the tool's own check answers and the plan
never quietly uses the earlier pick. The tool still checks every value itself. Optional words, all short strings, in
`other` on the field: `entry` (in place of "Add a new <label>…"), `label` (the text box's name, e.g. "New
project's short name"), `placeholder` (else the field's own), `help` (shown in place of the field's help while the
box is open) and `wrong` (said when the words do not fit the pattern; else "That cannot be used as a <label>.").
A field without `allow_other` is drawn as before, and `other` on it adds nothing. **`allow_other` alone keeps
"Other…"** (note 2026-12-23): the last entry "Other…" with a plain text box under
it, what is typed being the value at once, with no Add and no reading of `pattern`; a value the form came with that
is not a choice shows in that box. An older console ignores `other` and draws "Other…" too.

**Searchable lists** (2026-12-15, first user: Tidewater S3's Owner picker). A `choice` field may carry
`search: true`: the console draws a text box that narrows the choices as the person types (every typed word must
appear in a choice's label or value, any case), arrows to move, Enter to pick, Escape to close; up to 50 rows show,
then "N more; type to narrow". With `allow_other`, words that match no choice can be used as they are (a "Use …"
row, or by leaving the box); typing a choice's exact value or label picks that choice. Leaving the box without
typing keeps what was picked; clearing it empties the field. `placeholder` (any text, number or searchable field)
is the grey hint in an empty box. Once picked, the closed box shows only the choice's name: its optional `short`,
else its `label` up to the first " · " (so a label like "Ana Diaz (you) · person · ana · 2 buckets" shows "Ana Diaz
(you)"; the open list and a hover show the whole label). The value sent is the choice's `value`, as before. Older consoles ignore both
hints and draw a plain list.

A choice in such a list may carry `disabled: true` (2026-12-24, first user: Tidewater S3's request numbers): its line is
grey, a screen reader says it cannot be picked, and the arrows, Enter, a press and its typed name pass it over. Say why
in the label ("sales-prod · already on"). Only `true` counts, and only with `search: true`; other drawings of a choice
and older consoles ignore it, and a `default` that names such a choice is shown and sent. So the tool still checks
the value and refuses it itself. In a pop-up card the open list reaches past the card's edge (under its box, or over it
where the screen has more room there), so a short form needs no empty space for it.

**Key and value rows** (2026-12-15, first user: Tidewater S3's Tags). A `list` field may carry `pairs: true`: the
console draws rows of two boxes, Key and Value (column names `key_label`, `value_label`), each with a remove button,
then an Add button (`add_label`, default "Add tag") and quick picks, one per `quick_keys` entry, that add a row with
that key (a pick is hidden while a row has that key, any case). `rows` start the list, each
`{key, value, locked?, from?, choices?}`: a `locked` row's key is read-only and it has no remove button (a required
tag); a row with `from` names another field of the form and shows that field's value, read-only, while it has one
(else its own box); `choices` (strings or `{value, label}`) make the value a list to pick from. `hint` is shown under
the rows instead of `help`. The field sends `[{key, value}]` in order, trimmed, a `from` row with its field's
value, rows with both boxes empty dropped; the list is always sent, even empty (on a Change form that means none of
your own afterwards). `required` asks for at least one row. Without `rows`, the rows start from `default` read as
text (one `key=value` per line or comma; a word alone is a key with an empty value). The tool checks keys and values
itself and returns problems under the field's key. Older consoles ignore `pairs` and draw one text box with
`default` and `help`, so a tool should send both and accept rows or text.

**Tags from the one list** (2026-12-26, the owner's yes to the drawing; for every tool). A `pairs` field with `source: "tags"` is the tag part of a
form, the same in every tool. The console fills it from Settings > Tags: the names, the values, the help, and which tags are required. It takes the place of
a tool's own tag rows, also on a calm form.

```json
{"key": "tags", "label": "Tags", "kind": "list", "pairs": true, "source": "tags"}
```

| Name | Shape | Meaning |
|---|---|---|
| `source` | `"tags"` | fill this field from the list. Only on a `list` field with `pairs: true`, one a form |
| `was` | `{tag: value}` | only on a form that changes something: every tag it has in AWS now, with Owner, Project and Environment. Left out, the form makes something new. `{}`: it has none |
| `skip` | `[tag]` | tags the tool fills in itself, beside those three (EC2: `Name`, `Recipe`). They are not asked for and can't be picked |

| The console does | Something new | A change (`was`) |
|---|---|---|
| Required tags | asked on top of the form; it can't be sent without them | never asked for: one line says which it lacks, and that they can be added here |
| The rest | "Other tags": pick a tag, then a value | "Tags": every tag it has, each to change or remove. The three stand there to read |
| A tag or value that is not on the list | refused, unless the list allows it | what it has already stays, with a line that says so |
| "Used before" | values from every tool's `GET /v1/tags`, where the list lets people type their own | the same |

**What reaches the tool:** `[{key, value}]` under the field's key, as from any `pairs` field: the required tags first, then the others. Owner, Project, Environment
and the `skip` tags are never in it. On a change it is every tag of that kind the thing should have afterwards, so one that is missing is to be removed. A tag in
`was` that Tidewater adds by itself (`ManagedBy`, `DataSensitivity`, `created-by`, names that start with `Tw`) is not shown and not sent: **the tool keeps it.**

**What the tool still does:**

- Owner, Project and Environment are fields of its own, as today. It takes the choices for Project and Environment from the list with the toolkit
  (`tags.load_rules()`), and allows a new one where the list does (`any_value`).
- It checks the tags again with the toolkit's `tags.check_tags`, with `was` for a change, as the command line and the API come past no form. It returns what is wrong under the field's key.
- It sends `rows` and `help` as well, for an older console and for a computer with no list yet: both draw the field as "Key and value rows" above. From these rows
  the console takes only the values for tags on the list, and unlocked rows with a value.

**What the tools have in AWS now: `GET /v1/tags`.** The fields are in the toolkit's `docs/tags.md` (`read_at`, `total`, `tags`, `things`, and `own_list` where the tool kept a list of its own). It
is asked as the person who is signed in and may never need a new AWS permission. A tool that doesn't answer it, or answers something else, is left out of the counts
and not named. A tool that answers it also answers **`GET /v1/forms/tags?id=<id>`**, the form that changes the tags of one of its things: `id` is the one from `things`, the form has
one field with `source` and `was`, and its plan is the tool's usual one. The console opens it from Settings > Tags.

An older tool sends no `source`, and its form is drawn as before.

**Who has access** (2026-12-24, first user: Tidewater S3's Access card). A `detail` page may carry `access`: one row for each
person, group or role, drawn **in place of** the page's `status`, `line`, `facts`, `actions` and `details`. Send those too: an
older console ignores `access` and draws them. Links, charts and history are drawn under the card as before.

| Field | Shape | Drawn as |
|---|---|---|
| `title`, `sub` | words | the card's title (default "Who has access") and what it is about (the bucket) under it |
| `add` | an action, or null | the button at the top right |
| `public` | `{state, line, details?: [text]}`, needed | `state` is `closed`, `open` or `unknown` (any other word is `unknown`). `closed`: the `line` under the title. Else the `line` is the first thing on the card, in amber. `details` open under a "Details" link |
| `rows[]` | `{key, name, about?, details?: [text], level, levels?, remove?, note?}`, needed | the `name` in bold, `about` ("Sign-in role · whole bucket") and a "Details" link (AWS's full name) under it, then `note`; on the right the level and Remove. A grant for a folder, or a second level, is a row of its own. Past ten rows the card has the search field; past 200 a "Show more" button. Up to 1,000 rows |
| `level`, `levels[]` | a value or null; `{value, label, action}` | a list named "Level for NAME". Picking another level starts its `action`; the list always shows `level`, so Cancel changes nothing. No `levels`: the level as words (`read`, `write`, `read-write`, `admin`, or words of the tool's own); `level` null: "Other level", so say in `note` what it is |
| `remove` | an action, or null | the row's Remove button |
| `empty` | words | with no rows (default "No one has been given access here yet.") |
| `more` | `{title, items: [{title, text}]}` | folded lines at the end, for what the list does not show |

A page that sends both `access` and `who` ("Who can open it") shows the `access` card only: also not `who`'s Check again (the page link to
the same address goes too), and `busy` sent with `who.progress` is taken as `who`'s own check, so it holds no button of `access`.
A person who may not change access gets no `add`, `remove` or `levels`; the tool checks every plan all the same. An `access` without
`rows` or `public.line` is not drawn, and the page's facts and actions are.

**A link beside a field's help** (2026-12-23, the owner: "maybe we can add a link to the aws console to add users or
roles"; first user to be: Tidewater S3's Who on Add access). A form field may carry `help_link: {label, url}`: **one**
link drawn after the field's help, beside it when both fit on the line and under it when they do not, opened in a new
window with `rel="noopener noreferrer"` and marked with an arrow. It is for a page of **AWS's own console only**. The
console takes the address as untrusted and draws a link only when all of this holds: it starts `https://`; the
site, written in small letters, is `console.aws.amazon.com`, a name that ends `.console.aws.amazon.com` (a region
or a service before it) or `signin.aws.amazon.com`; nothing stands before the site (no name and password) and no
port after it; the rest is plain visible letters (no space, no backslash, no control or non-English letter; write
those as `%` codes); and the whole is at most 2,000 characters. **Anything else is refused and the label is shown as
plain words**, never as a link: another site, a look-alike (`console.aws.amazon.com.example.com`), `http`,
`javascript:`, `data:`, an address that starts `//`. No request is made to the address by the console; the browser
opens it when the person presses it. `label` is words, at most 80 characters shown (the rest cut with dots), line
breaks read as spaces; a long one wraps and is never cut at the side. A `help_link` with no `label` is not drawn.
The link shows where the help shows: not while the field shows a problem, and it stays when `vary` or `other`
changes the help's words. It is one link, not a list, and it is for forms: a settings field has none. Other AWS
partitions' console sites are not on the list yet. Older consoles ignore `help_link` and draw the help alone, so the
help must make sense without it.

**Form layout** (2026-12-15, the owner: "the new bucket card could be designed nicer. give it a facelift"; first user
Tidewater S3's New bucket). All optional; a form without them looks as before apart from the console's own
choices below, and older consoles ignore them.

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| form field | `group` | short title | consecutive fields with the same `group` sit under that small heading, sections split by a thin line |
| form field | `group_line` | one line | on a group's first field: shown under the heading |
| form field | `more` | `true` or `false` | `true`: folded under "More options" at the end of the form (opened by itself when one of them has a problem); `false`: never folded by the console's own rule below (2026-12-16) |
| form field | `help_link` | `{label, url}` | one link after the field's help, to a page of AWS's own console, in a new window; an address the console refuses leaves the label as plain words (2026-12-23, "A link beside a field's help" above) |
| form field, `text` | `help_typed` | one sentence with `{answer}` in it | shown in place of `help` while something is typed, with the typed text where `{answer}` stands ("Its full name will be crm-prod-{answer}."); with nothing typed, and on older consoles, `help` shows. Without `{answer}` it is not used; a `vary` entry with its own `help` wins (2026-12-27, Tidewater S3's New access point) |
| form field | `width` | `half` or `full` | overrides the console's choice of one or two columns |
| form field | `vary` | `{field, values: {answer: {label?, help?, placeholder?, default?, required?, hide?}}}` | while the field named by `field` holds one of the answers, that entry's label, help, placeholder and `required` are used instead of the field's own; when the answer changes, a field still holding the old answer's starting value (`default` of its entry, else the field's own) takes the new answer's, and one the person changed is kept. On opening, the entry for the starting answer gives the starting value. Older consoles draw the field's own words and `default` (2026-12-15, Tidewater S3's Project / Your short name) |
| form field | `preview` | `true` or `false` | a `text` field drawn as the big name at the top of the card (monospace, follows its `suggest`), its box behind an Edit button; a form's first `text` field with `suggest` is the preview unless it says `preview: false`. While it follows its `suggest`, a part whose field is blank is drawn as a grey stand-in word (the field's `placeholder`, else its label as one lowercase word), so the preview never shows a bare dash; the value sent is unchanged |
| form | `chips[]` | strings, or `{label, details?}` | a row of small chips (fixed promises, such as "Public access blocked") under the name preview; with chips the form's `line` is not shown, so a tool sends both for older consoles |
| form | `chips_label` | short words | before the chips (default none) |
| `detail` fact | `group`, `group_line` | as for fields | consecutive facts with the same `group` in their own framed block under that title |
| `detail` fact | `fold` | `true` or `false` | `true` (2026-12-23): closed when the page opens, one row with the `label` and its `details` (say in one sentence what it is for); pressed, by mouse or keyboard, the value opens under it, in its copy box when `copy`. A console before 0.3.0-11 ignores it and shows the fact open |
| `detail` | `line` | one sentence | in a pop-up card, the card's first sentence, above its buttons (2026-12-23); on a full page, under the title |

**One answer hides a choice in another field** (2026-12-24, first user Tidewater S3's Encryption): `hide` in a `vary` entry of a
`choice` or `choices` field is a list of that field's own choice values. While the field named by `field` holds that answer,
those choices are not drawn. A pick that gets hidden goes to the entry's `default` (else the field's own), also when the
person made it, and is empty when that is hidden too; of several picks only the hidden ones go. With another answer the
choices are back, but not the earlier pick. A single choice left is drawn as a fixed answer. A `hide` that is not a list
of words or numbers, or that would leave nothing to pick, is ignored. Say in the entry's `help` why a choice is missing.
The tool still checks what is sent: an older console ignores `hide` and shows every choice. For example:
`"vary": {"field": "kind", "values": {"fast": {"default": "standard", "hide": ["own-key"]}}}`.

The console's own choices: short fields (text, number, a list to pick from, two to four short buttons, a fixed
answer) sit two to a row on a wide screen and one on a phone; lists, key and value rows, check boxes and buttons
with long labels take the full width. A `choice` with exactly one answer (and no `allow_other` or `search`) that is `required` or has a `default` is drawn as a fixed
chip with a lock, and its value is sent; an optional one with no `default` is a pull-down that starts at "None", and nothing is sent until it is picked (2026-12-25). It stays filled in where another field's answer (`vary`) makes it required or gives it a `default`. An optional choice of two to four buttons with no `default` has "Clear" after them once one is picked, and then sends nothing. Help has up to two lines under its field: what fits on two lines is shown whole, longer help is cut with "more", which opens it (every field, nothing to ask for; 2026-12-23). A `group_line` is one line, cut with "more" when it does not fit. A section of one
field whose label says the heading again shows the heading only. In a pop-up card, a form with two or more
sections folds what is already answered under More options by itself (2026-12-16, so the usual case fits a 1280 x 800
window): after the first section, a fixed answer, a field with a starting value, or an optional empty field; in the
first section, only an optional empty field. Kept in view: a required field that starts empty, one that follows
another field's answer (`vary`), key and value rows with a row the person must fill in, and `more: false`. Decided
once, on opening. While closed, a line under More options lists the folded answers ("Object lock: Off · Storage
class: Intelligent-Tiering · Tags: Owner"). On a full page nothing folds by itself. In two columns, a short field
left alone on its row because a wide one follows takes the section's last short field beside it, when that one
would otherwise end the section alone. Controls are 36 px high with a mouse and 44 px on
a touch screen. In a pop-up
card the form's buttons sit in a footer that stays in view (Cancel left, the submit button right) and the card is up
to 720 px wide. A page link with `open` followed from a row's pop-up card replaces that card's content, with "Back
to <row>" at the top, instead of a second card on top.

**Locked groups** (2026-12-23, the owner: "put the project pull-down and Data protection lock in this build"; first user
Tidewater S3's Data protection). A form field with a `group` may carry `locked`, an object; the first one among a
group's fields is the group's. All of it is optional (`"locked": {}` is enough), and older consoles ignore it and draw
the fields as before.

| `locked` | Shape | Drawn as |
|---|---|---|
| `line` | one sentence | under the summary, beside a small lock (default "Set to the usual answers.") |
| `button` | short words | the button that opens the question (default "Change these") |
| `confirm` | one sentence | beside the tick box (default "I want to set these myself.") |
| `warning` | one sentence | above the tick box, in amber (default none) |
| `summary` | one line | in place of the console's own line of the group's answers ("Object lock Off"), for a fact that is no field ("Versioning on") |
| `key` | a name (letters, digits, `_`, `-`, at most 64) | the name the form sends the lock under (default: the group's title in lowercase with `_`, then `_locked`: "Data protection" gives `data_protection_locked`) |

While locked the group is one greyed box: its answers in one line, `line`, and `button`. Its fields are not drawn, so
they cannot be changed or reached by Tab. The button shows "Before you change these", `warning`, a tick box with
`confirm`, and Unlock (off until the box is ticked) beside "Keep the defaults". Unlocked, the fields are drawn as ever
in a frame, with "Back to the safe defaults" under them: it puts every field of the group back to its starting value
and locks the group again. The tick is asked again each time.

**What the form sends.** With the plan request's `fields`, one more entry per locked group: `<key>: true` while it is
locked, `<key>: false` once the person has unlocked it. The group's own fields are sent as always (while locked,
their starting values, with the same rules as any field: an empty optional one is left out). So a tool reads
`<key>`: **true**, use your own safe answers whatever else arrived; **false**, use what was sent; **absent**, an
older console drew the fields openly, so use what was sent. While locked, the console asks for nothing inside the
group (a required field left empty there is the tool's to answer with its default). A problem the tool returns under
a field of a locked group opens the group, as it opens More options, and it then counts as unlocked.

The console never folds a locked group under More options by its own rule (the box is already one line); `more: true`
on its fields still puts the whole box there. Keep a group's fields together and all of them either with `more: true`
or without. A `locked` on a field with no `group`, one that is not an object, or one whose `key` is a field's own key
or another lock's, is ignored and the fields are drawn as before. A form that is kept while the person is away keeps
an unlocked group open.

**A calmer form** (2026-12-25, the owner's yes to the mockup; first user to be: Tidewater S3's New bucket). A form with `look: "calm"` is drawn
in one quiet column and says itself what is missing and how to fix it. All of it is optional, everything is text and never markup, an odd shape is
left out, and an older console ignores these names and draws the form as before. Without `look` the names below do nothing. A form with on and off times, or with
"Who can reach it", keeps its own drawing.

| Where | Name | Shape | Meaning |
|---|---|---|---|
| form | `look` | `"calm"` | turns this on, for this form only |
| form | `promise` | `{line, more, points[], when?: {field, values: {answer: {line, points[]}}}}` | the quiet line under the name, in place of `chips` and `line`; `more` is the link that opens `points` (else "What does that mean?"); `when` has other words for another field's answer |
| form | `foot` | one sentence | the last line above the buttons |
| form field | `missing` | one sentence | said when a required field is empty (else "Fill this in.") |
| form field | `wrong` | one sentence | said when the typed words do not fit `pattern`. Without `wrong` the console does not check `pattern`. A choice from the list is never checked |
| form field, `choice` | (nothing to send) | | an optional choice with no `default` (and no `allow_other`, `search` or cards) is a pull-down that starts at "None", also with a single choice, and sends nothing until one is picked |
| form field | `only_when` | `{field, values[]}` | the field is drawn, checked and sent only while the other field holds one of these answers. What was typed comes back with that answer |
| form field | `row` | `{key, label, off?: {field, values[], line}}` | fields with the same `key` stand in one line under "Already set for you". `off`: with that answer the line shows `line`, has no Change, and its fields are not sent |
| form field, in `row` | `says` | `{values: {answer: words}, other?}` | what the closed line says for this field's answer, in place of "Label: answer", such as "files kept until you delete them"; `other` for any answer not named, with `{answer}` in it. Without it the label stands before the answer |
| form field, in `row` | `untouched` | one line | on one field of the row is enough. The line says this in place of the answers while every field of the row that is asked has the answer the form opened with, such as "Bucket kind, automatic deletion, description and folders"; changed back counts too. What needs an answer or is wrong is said first, and `off` as well. Plain text, cut at 300 characters. An older console ignores it (2026-12-27; first user Tidewater S3's New bucket) |
| form field, in `row` | `needs` | a few words | what the closed line says in amber while this field has no answer and needs one, such as "Lock days are missing", in place of "LABEL needs your answer". A wrong answer keeps the console's words |
| form field | `required_then` | `{field, values[]}` | "Required then" stands beside the label in place of "Optional" while the other field holds one of these answers. Only the words: the form refuses nothing for it, so the tool checks the answer |
| form field, `pairs` | `source` | `"tags"` | the tag part from the one list ("Tags from the one list" above), in place of the two lines below. The lines below are for an older tool |
| form field, `pairs` | (nothing to send) | | one button, "Add a tag" (an `add_label` other than "Add tag" is kept), and no `quick_keys` |
| form field, `pairs` | `ask_first`, `hint_first` | `true`; one sentence | the `locked` rows with no `from` and no value are asked on top of the form, with `hint_first` under them; empty, one says its own `missing` (a name on the row), else "Enter a KEY." or "Pick a KEY." |
| a choice | `disabled` | `true` | also on buttons: grey with a dashed edge, not to be picked. As the starting answer it stays, for the tool to answer |
| a choice | `line` | one sentence | in a pull-down (`allow_other`, or more than four choices): the picked choice's `line` stands before the field's `help`. Not on buttons |
| form field, `other` | `inline` | `true` | the own answer is a plain box under the list, named by `label`, with no Add. It is checked by `missing` and `wrong`, and `help` stands before the field's while it is open |
| form field, `vary` entry | `allow_other` | `false` | no own answer while the other field holds that one; one that was typed goes to the entry's `default`. With `hide` that leaves one choice, that is a fixed answer |
| form field | `help_card` | `{title, lines[], steps[], see?, different?, good_to_know?, source}` | a round "?" beside the label opens this in a card: `lines`, numbered `steps`, "What you should see", "If it looks different", "Good to know", `source` in small words. Only the parts sent are drawn; words between backticks are drawn as code, here only. Not on a field drawn as cards or with a suggested amount |
| form field, `help_card` | `open`, `open_with` | `/v1/pages/...`, a field's key | the "?" opens this page of the tool's in place of the card, when the page has `aws_steps` ("Steps on AWS", below). `open_with` names a field of the form: its answer goes with the address under that name, as in `/v1/pages/zone-id?region=eu-west-1`. A page that is not there or has no steps: the card is drawn, so send its words too (2026-12-26; first user Tidewater S3's Data center) |
| name field | `suffix` | `{field, values: {answer: "--{zone}--x"}}` | drawn after the name once every field in it is filled in and fits; never sent |

A field is checked once the person has left it, and the message goes as soon as the answer is right. The button checks every field: what is
to fix stands in one box at the top ("One answer to fix", "2 answers to fix"), which gets the keyboard; each line leads to its field and opens what that is in. The tool's
own `problems` stand in the same box, without a line above it that only counts them. Send whole sentences that name the field, as they are shown there without its label. "Required" or "Optional"
stands beside each label, so leave it out of `help`; help is shown whole. In the Add box of a pull-down (`other`) wrong words say `other.wrong` and
an empty box the field's `missing`; a good name still in the box when the button is pressed counts as added.

From top to bottom: what is to fix; the answers that are missing ("One answer is missing", quiet once they are there, never moved); the name with Edit,
and `promise`; the other fields in the order sent, one under the other, without the headings of their groups; "Already set for you"; fields with `more` and no
`row`, under More options; `foot`; the buttons. Nothing folds by the console's own rule. A line under "Already set for you" shows its fields' answers and
Change; one that still needs an answer says so in amber ("Zone needs your answer", or the field's own `needs`). A locked group in a row shows the lock's `line`, tick box and button once
the row is open, and its `summary` in the line; it is sent as ever, and as locked while its row is off. The sample tool's Fans tab has a form with all of it ("New fan, the calmer form").

**A calmer plan** (2026-12-25, the same yes). A plan answer with `good_to_know` is drawn from top to bottom as: `title`, `lead`, the thing's name with `cost` as a plain
line under it, what to know, the box for `confirm_name`, and two closed rows. An older console ignores the names and draws `summary`, `steps`, `notes` and `details` as
before, so send those too. All is text, never markup, and an odd shape is left out. An answer with `will`, of on and off times or for several things keeps its own card.

| Plan answer | Shape | Drawn as |
|---|---|---|
| `lead` | one sentence | under the title (else "Nothing changes until you confirm.") |
| `good_title`, `good_to_know[]` | words; sentences | the heading (else "Good to know") and its points |
| `chosen[]` | `{label, value, name?: true}` | the row "Everything you chose"; the one with `name` is the big name at the top instead |
| `confirm_warning` | `{title, line}` | in amber over the box for the name. `confirm_name` works without it too |

A note that is neither a point nor a line of `details` is shown under the points, so none goes missing: to leave one to "Technical details", put it in `details` word for word.
That row holds the steps, then the exact calls with Copy. The action's `undo` line stands under the points. Back takes Cancel's place and opens the form as it was. The
button can be pressed before the name fits; then nothing is sent and the box says "The name doesn't match. Type NAME exactly."

**Chat** (2026-12-15, the owner's yes to a shared chat page). A tab of kind `chat`
names its page as usual (`/v1/pages/chat`); `GET` on it returns:

| Field | Shape | Drawn as |
|---|---|---|
| `lines[]` | `{at?, who: "owner" \| other, text, updates?[], status?}`, oldest first, at most 50 | the person's lines on the right; the tool's with its `updates` first, then its `text`, then one `status` line |
| `cards[]` | `{id, kind?, title?, project?, text, choices[], pick?, words?, more?}` | one card each, every choice a button numbered from 1, `pick` marked "Suggested" (never chosen for the person); `words` adds a box for own words; `more` says how many more choices wait in Needs you |
| `updates[]` | plain lines | "New since you last wrote", shown once above the message box; the tool replaces them on each read |
| `status` | one plain line | under the title (running and waiting work) |
| `send` | `<source>/send` | information only: the console always sends to the tab's source + `/send` |

Text is plain (no markup). The console sends through its own route `POST /api/v1/plugins/<id>/chat/<tab>`,
signed for the person like every call, to `POST <source>/send` with exactly one of `{"message": "..."}`
(at most 8000 characters), `{"card": id, "choice": n}` (one-based) or `{"card": id, "text": "..."}` (at most
300); anything else is refused before it reaches the tool. Only a tab of kind `chat` that the person may see. A
send may change things in the tool, so the console never retries it, allows one at a time, keeps the typed words
when it fails (the tool's own message shown, a busy 409 included) and reads the page again when it works. A send
may wait up to `TIDEWATER_CONSOLE_CHAT_TIMEOUT` seconds (default 120; other calls keep their 5). Sends are not
plans: anything bigger the tool wants to do stays behind its own Yes card. A console from before 2026-12-15 refuses a manifest
with a `chat` tab, so a tool adds the tab only after the console it plugs into speaks this.

**Costs** (2026-12-24; the owner's yes to the mockup). The Costs tool's answers follow a contract of their own, `costs-1`, kept in one
place, with that tool's own code, and public once the tool is. Such an answer says `"contract": "costs-1"` and no `kind`; the console passes it on and draws the
four Costs pages (Overview, Where it goes, What changed, Not in use) and their cards, whatever kind the tab names. The pages know each other by the tabs' addresses
(`/v1/pages/overview`, `where`, `changed`, `idle`). They read `overview`, `idle` and `settings` together, the rest when a card opens; none of it asks AWS. Buttons post to `/v1/plan`
and send the plan to `/v1/apply` at once: Read again has had its yes in a card that says the price, the others change nothing in AWS. A plan with `cost`,
`notes`, `warn` or a name to type opens the plan card instead. A row of `idle` may also carry `url`: the tool's own page for the thing
(`/p/<tool>/<tab>`), drawn as "Open in <tool>" when this person has that tool in their menu, or a page of AWS's own console, for "Open in AWS". An
older console says it cannot read the page.

2026-12-25: with `tab` in `idle` of `overview`, the box Not in use there shows the tool's `text`, `box` and `empty` and leads to that tab (Savings). Home counts from it too. Without
`tab` both are made from the page `idle`, as before.

2026-12-25: two long lists. `pair` (`q`, `show`: `all`, `noowner`, `up`; `skip`) is the split "Project and owner" on Where it goes; `changed` (`q`, `show`: `all`, `up`,
`down`, `on`; `skip`) is the tab What changed, and `why?key=` the card behind one of its rows. The tool searches, narrows and sends 25 rows a page. A tool that
answers 404 for `pair` gets no fourth button; one without the `changed` tab keeps the small card. "Ask AWS for 1 cent" plans `{"action": "why", "key": …}` and applies
it at once, but only if the plan's `line` is the sentence the person pressed on; otherwise nothing is asked and the page says so.

2026-12-25: two tabs more, drawn when the tool lists them; an older tool keeps the tabs it has. `savings` (`q`, `show`: `todo`, `off`, `no`, `saved`; `tool`; `skip`)
takes the place of `idle` in the tabs, with `saving?id=` as the card of one find; `budgets` (`q`, `show`: `all`, `over`, `with`, `none`; `skip`) has one budget for each project.
The tool searches, narrows, counts and sends the pages. Savings is drawn also while the tool has read no costs yet. The bodies to plan come from the tool
(`choices`, `bring`); a budget is planned as `{"action": "budget", "name": …, "amount": … or null}`, and only with `may_press.budget`. An apply answer with `undo`, itself
a body to plan, gets an Undo button beside its `message`. A box's button with `"does": "lists"` is not drawn yet: the console brings the lists by itself.

**Catalog** (2026-12-24; the owner's yes to the mockup). The Catalog tool's answers follow `catalog-1`, kept in one place,
with that tool's own code, and public once the tool is. Such an answer says `"contract": "catalog-1"` and no `kind`. The tool has one tab, whose source is
`/v1/pages/list`; the console draws the list there and one table or bucket at `?open=<id>` (read from `one?id=`). Search, filters, order and page stand in the
address and are the tool's work. `export`, `file` (part by part) and `settings` are read when a card opens; none of it asks AWS. Buttons post to `/v1/plan` and
send the plan to `/v1/apply` at once, with the `version` that was read; a 409 reads the thing again, keeps the typed words and shows what is there now. Buttons
that write are drawn only with `may_change`. `url` is drawn as "Open in <tool>" only when this person has that tool in their menu. Every name, description and
column is drawn as text. With nothing in the whole catalog the page draws `data.empty`, each tool's name and its sentences as they are (2026-12-24); it knows no reason
of its own, so with an older Catalog, which sends none, it says "Nothing here yet."
The tab Words stands at `?tab=words` (2026-12-25), read from `words` and `word`; it is there once an answer has `may_edit`. On one thing's page the card "Owner and trust
mark" is there once `one` has `owner_note`, "Words that go with it" once it has `words`, and "Who changed what" reads `history`. A Catalog that sends none of these keeps its pages as
they were. Buttons for owners, marks and words are drawn only with `may_edit`. A word is saved with the ids of all its tables, also of those that are gone for now, and without `columns`.
The tab Questions stands at `?open=<id>&view=questions` (2026-12-25), read from `questions`; it is there once `one` has `waiting`, a number. Its buttons are drawn for everyone who can open the tool, whatever
`may_change` and `may_edit` say, and Undo sends the `undo_with` of the answer before. A small Delete stands on a question and on an
answer only where that row, or its `answer`, has `may_delete` (an admin); it draws the plan's `line` and sends the plan only after a yes. The list draws `data.waiting` (`line`, `link`) above its rows and each row's `waiting` beside its name.
The list draws the tool's own words where it sends them (2026-12-25): `data.filters` (the buttons; a press asks for `show` and `tool`), `data.late` (an amber box for each tool not read), `data.nothing`
(the words when there is no row), and a row's `where` and `not_counted`. Without them it draws as before. Descriptions are drawn for `may_edit` too once `one` has `waiting`; before that only with `may_change`.

Its tab **What is missing** (2026-12-25; the owner's yes to the mockup) is at `?tab=missing`, shown when `export` names a `csv` file. It reads `missing` once for the whole
catalog and once for what is picked, and `missing-csv` for the file. A file brought back goes as `{"action": "bring-in", "text"}` to `/v1/plan`; its `look` is drawn in full before
the yes, then the plan goes to `/v1/apply`. Status `nothing` with no plan is a readable answer: the file changes nothing. A 422's `fields` ("row 4, owner") are drawn row by
row. Undo is `{"action": "undo", "what": "file", "version"}`. The search box is drawn only when the answer's `asked` has `q`.

Its tab **Start here**, with **My list** as its first card (2026-12-25; the owner's yes to the page and to the drawing "Fewer tabs"), is there once `start` answers; a 404 means an older Catalog, which keeps opening with the list. With them the tab's own address opens Start here, the list stands at
`?tab=find`, one collection at `?tab=start&collection=<number>` (read from `collection`) and My list at `?tab=mine`; an address with a search or a filter and no `tab` is still the list. All are searched and cut into pages by the tool, and `box`, `late`,
`empty`, `nothing`, `note` and a row's `says` are drawn as sent, but `late` on Start here and My list is one box: which tools did not answer, up to when their changes are known, and each `says`. The card My list takes its numbers from `start`'s `mine` and its first three rows from `mine?show=changed`. Buttons that make, change or remove a collection need `may_edit`; ☆ Save is drawn for everyone where `saved` is true or false. The card reads `collection-edit` anew each time; on a 409 only its
`version` is read again and what was typed stays. A removal draws the plan's `line` and waits for a second yes. Undo sends `undo_with`.

**Files** (2026-12-23; first user Tidewater S3's Files card, whose `docs/files-buttons.md` holds the
fields one by one). The console sends `X-Tidewater-Draws: files` with every page it asks for; only then may a tool answer the
kind `files`, so an older console never gets it. The page has `bucket`, `region?`, `prefix`, `line`, `empty`, `sign_in`
(`state`, `line`), `rows` (as on a list; `file: true` marks a file, whose `key` is its whole name and `status` its size; `changed`, an ISO
time, fills the Changed column, 2026-12-24; `details` stands under the name, so leave the time out of it then), `upload` (`on`, `label`,
`line`, `reason?`, the addresses `start`, `part`, `finish`, `stop`, `part_bytes`, `max_bytes`), `download` (`label`, `address`),
`commands` (`label`, `facts`, folded), `drive` (`label`, `line`), `note` and `not_yet`. A row's `open` shows that folder in the
same card. The path above the list (2026-12-24) opens the page's own address with another `prefix` (and no `after` or `q`), so the
tool must take `prefix` there; the row with the key `..` is then left out. A folder's `key` ends in `/`.

- The buttons call `/v1/files/download`, `/v1/files/upload/start`, `/v1/files/upload/finish`, `/v1/files/upload/stop` (POST, JSON) and
  `/v1/files/upload/part?bucket=&key=&region=&upload=&part=` (PUT, the bytes of one piece). The console passes on these five and no
  other, signed for the person, and waits up to `TIDEWATER_CONSOLE_FILES_TIMEOUT` seconds (default 120) for each.
- A piece is at most 8 MB, from someone who is signed in, four at once for the whole console (one more gets 429 and the page sends
  it again). It is held in memory while it passes, never written down or logged. `X-Tidewater-Sha256` goes with it when
  the browser can make one (not on a console opened by plain http).
- One file at a time, its pieces in order. A piece that did not get through is sent again up to three times; a refusal ends the
  upload and the console calls `stop`, as it does for Stop. Uploads go on when the card is closed, not when the tab is.
- Download opens the answer's `url` only when it is https; any other `status` shows its `message`.
- **A person's own AWS sign-in** (2026-12-24; for somebody who signed in to the console with AWS, taken only when AWS names the same person) goes in `X-Tidewater-Aws-Sign-In` to the tool with the id `s3` only, over loopback or
  https, on `/v1/pages/buckets/<bucket>/files` and the five calls above. While the tool answers `sign_in.state: "needed"` the console shows its `title`,
  `line` and `label`, then the code to compare. A 403 with `"error": "aws-sign-in"` drops the sign-in and asks again; any other 403 on the page shows
  its message with "Sign in again", and the sign-in stays. The console adds `sign_in.problem`, never the tool.
- **An upload carries on** (2026-12-26): when a piece failed after its tries or the AWS sign-in ended, the page keeps the upload. It then sends `upload/start` with `upload`, `key` and `replace` as they were
  answered, and the pieces missing from the answer's `sent`. A refusal's `error` (`aws-sign-in`, `other-sign-in`, `upload-gone`, `uploads-full`) reaches the page as `why`.
- The sign-in is IAM Identity Center's device code, for the account `POST /v1/setup/connect/where` names and a role AWS lists for the person there. It
  is offered when the console knows the team's AWS sign-in address: the settings file's (`TIDEWATER_CONSOLE_INSTALL_AWS_START_URL`, `_REGION`), else the one
  in Settings, AWS connection. Without one the page says who can add it (`sign_in.no_address`). In sample mode and for any
  other tool, a page that answers "needed" is asked for once more without `X-Tidewater-Draws`, and the older page is shown.
- With more than one role the person picks one, after AWS has said the sign-in is theirs, within 10 minutes; then AWS's token is dropped. Only the role's name can be kept, for that person and account.
  The console adds `sign_in.role` and `sign_in.change_role` to a signed-in page; these and `no_address` are taken out when a tool sends them.
- While `upload.on` is false the page shows the tool's own `line`. `upload.reason` says why it is off: `aws-access` (the AWS access of this sign-in),
  `bucket` or `unknown`. Only with `aws-access`, and when the person has another role, "If you have a role that can, press Change role." stands under it. No
  `reason`, or another word, counts as `unknown`.

**Search and filters** (2026-12-15; first user Tidewater S3's Buckets, which
may run to hundreds). A `list` page gets a search box above its rows, filter chips, an "N of M" count and its own
empty state. All optional; older consoles ignore the fields and draw the plain list.

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| `list` page | `search` | `true`, `false` or `{placeholder}` | the search box. Without the field, a list with more than 8 rows gets one anyway; `false` turns it off, except while the page's address holds words or picks (2026-12-22) |
| `list` page | `filters[]` | `{key, label, values?, all?}` | one chip each, after the box: a menu of the values the rows hold (with counts; those in `values` first, in that order, then any others the rows hold, 2026-12-22; the first 100 are shown), several may be picked (any of them), chips together narrow further; a picked chip shows "Region: eu-west-1" and an ×; "Clear all". With nothing picked it says "All regions": `all` when sent, else the console's own plural for the usual labels (Region, Owner, Environment, Status, Project and the like), else the `label` (2026-12-24). `key` names a row's `facets` key, or `status` for the rows' status words |
| `list` page | `noun` | `{one, many?}` | the count under the title: "340 buckets", "12 of 340 buckets" while searching (default "rows"). At the foot of every list: "Showing 12 of 340"; a table says its count only there until it is narrowed (2026-12-24) |
| row | `line` | text | a second plain line after the status (S3: the bucket's description) |
| row | `facets` | `{key: text}` | values the chips pick from (S3: region, owner, environment); searched too, not drawn |
| row | `tags` | `{key: value}` or `[{key, value}]` | searched as `key`, `value` and `key=value`; not drawn |
| row | `words` | text | more words to find the row by; not drawn |
| manifest tab | `find` | `true` (list tabs only) | Ctrl K also finds this list's rows: the five best over all lists, with how many there are ("Buckets and servers, 5 of 113"; without S3 or EC2, the names of the lists); picking one opens its card on the list page. A row needs a `key` and a `title` in words to be drawn or found; a list that cannot be read is named under the results (2026-12-17) |
| manifest, `list` page | `request_types`, `actions` | as in sections 3 and 4 | Ctrl K also offers them, under Tasks (2026-12-19; see "Search" in section 3): every request type, and the `actions` of each list marked `find`. Two with the same `form` are one line. Enter opens the same form or plan card as the button, over the page the person is on; nothing changes before the confirm. A row's own actions stay on its card, and those of other pages stay on the page. Request types go to everyone who sees the tool, so the tool refuses what a person may not do |

Search: every typed word must appear somewhere in the row (title, status, `line`, `details`, `side`, flag,
facets, tags, words, key), any case and order, part of a word is enough; accents typed or not, look-alike letters
(full-width, ligatures, Turkish İ, German ß as ss) and invisible marks such as a soft hyphen count as the plain word,
and signs (`( [ * | % &`) are plain letters, never a pattern (2026-12-17). The search and picks are kept in the page's
address (`?q=finance+eu&f.region=eu-west-1`), so Back, a reload or a shared link brings them back; `?open=<row key>`
opens that row's card, and Back to the address without it closes it (2026-12-20). Nothing matching shows "No buckets match …" with what was searched and "Clear the search"
(the tool's `empty` stays for a list with no rows at all). Fast for hundreds: the console searches in the browser
over what the page sent, and draws 200 rows at a time ("Show 200 more"). A tool with thousands of rows sends
one page at a time and searches on its own side: "A list in pages" below (2026-12-25).

**A list in pages** (2026-12-25; first user Tidewater CloudTrail). For a list too long to send whole: the tool searches, filters and cuts it, the
console draws the bar and the foot and asks again. A `list` page sends `paged`:

| Part of `paged` | Meaning |
|---|---|
| `source` | required: the list's own address, without what is asked |
| `search` | `{key, value?, placeholder?}`: the search box; `key` is the word the tool is asked with, `value` what it searched for |
| `filters` | `[{key, label, choices: [{value, label}], all?, picked?, as?, more?}]`. `all` is the choice for nothing picked ("Everybody"); without it one is always picked. `as: "chips"` draws round buttons, else a drop-down. `more`: how many choices were not sent |
| `total`, `from`, `to` | numbers for "1 to 10 of 73" |
| `previous`, `next` | whole addresses of the pages beside this one, with everything that was asked; null or left out at the ends |

Other words, or another pick, always start from the first page. What is asked stands in the console's address (`?p.person=Ben&p.page=2`), so Back, a reload and a
shared link bring it back. A button or link whose `open` is a tab's own address with picks (`/v1/pages/changes?person=Ben`) goes to that tab; a list under a list tab's own address is a page of its own ("A list under a row" below); any other list in
pages stays in its pop-up card. The bar stays on an empty list. Send `rows` for one page only, and `empty` for the reason there are none. An older
console ignores `paged` and draws the rows it got.

**A list under a row** (2026-12-25; first user Tidewater CloudTrail). A list in pages whose address goes on from a `list` tab's own (`/v1/pages/changes/<key>/thing`
under `/v1/pages/changes`) is opened as a page over that tab, not in a card: the tabs stay, and the console's address is the tab's with `?under=<key>/thing`. Send it from
the row's card, as a button of a `cards` panel. On this page:

- every panel stands over the list, and `cards` without figures are rows of words with their button at the right (in a pop-up card too);
- the link whose `open` is the tab's own address is the way back at the top, in your words;
- a button or a link with `in_place: true` changes this page. Its words that are the list's own (search, filters, `page`, `until`) go in the console's address; any other word
  (`again=1`, `stop=1`) is asked once and is not kept, so a reload does not ask it again. While `head.refresh.reading` is true the page is asked again every 5 seconds;
- a 403 shows its `message` on a card with the way back, like any other failure. Its `links` are not drawn since 2026-12-27, as only admins reach a tool;
- a `note` panel may have a `button` (`{label, open, in_place?}`), as "Try again" where a part did not answer.

An older console opens the same list in the card.

**A list by day** (2026-12-25): a row may send `day: {key, label, line?, clock?, flag?: {label, tone}}`. A heading with `label`, `line` and `flag` stands over the first row of
each `key`, and the row shows `clock` in place of `side`. `from: true` marks the one row the person came from; a button with `in_place` that leads to its page brings it into sight.

**Words in bold** (2026-12-25): a row, or a detail page, may send `parts: [{text, strong?}]`: its `title` (on a detail page, its `line`) in pieces. They are
drawn only when together they say exactly the same words; otherwise the plain words are.

**A list as a file** (2026-12-25; the owner's yes to the mockup): a list page may carry `file`, and the console then draws "Download as
CSV" at the top right of the list, with what the file will hold under it. Without `file` there is no button; older consoles ignore it.

```json
"file": {"source": "/v1/pages/csv/servers", "name": "ec2-servers",
         "filters": {"state": "state", "show": {"key": "show", "values": {"Other accounts": "accounts"}}},
         "slow": {"over": 10000, "line": "AWS is read again for each part, so this can take several minutes."}}
```

- `source` is a `/v1/pages/` address of the same tool, with no `?`. `name` starts the file's name; the console adds the day of `read_at`.
- `filters` names the page's filters the file knows, each with the file's word for it, or `{key, values}` where the values differ too. The
  person's words go as `search`, picks as their filter, one for each value. With a pick the file does not know, or with `whole: true`, the
  console asks for the whole list and says "The whole list, not only what you filtered".
- `slow` is said before a file of more than `over` rows is made.
- `ask` (2026-12-25) is a card before every download: `{title, holds?, where?, button?, note?: {title, line?}}`. `holds` says what is in the file, `where` where it goes, `note` is
  a reminder, such as that the file is about one person. The console adds how many rows. Nothing is read before the yes.
- The answer is one part, at most 5,000 rows: `{"kind": "csv", "text", "rows", "after", "total"?, "read_at"?, "unread"?}`. Every part has the
  headings; the console keeps the first. `after` is what the next part is asked with, `null` at the end. Go by key, not by place, so a list read
  again between two parts loses no row. `unread` is a sentence on what is missing, shown when the file is ready. (`{"type": "text/csv", "text",
  "rows", "next"}`, also under `data`, is read too.)
- `captions` (2026-12-25) are the words under the button by what is picked in a filter: `{"day": {"24": "All {rows} of the last 24 hours"}}`; the console puts
  "77 changes" in place of `{rows}`. Use it for a filter that says what the list is about (its days, one side of it): such a pick is then not called "what you
  filtered". `caption` is the same for the plain list, for a file that holds fewer rows than there are ("The 1,000 that need it most, of 6,210 tables").
- Refuse a filter you do not know: a file must never hold more than was asked without saying so. Put a `'` before a cell a spreadsheet would run.
- More than 5,000 rows, or more than one part: the console asks first, shows the progress, and has Stop and Try again, which goes on from the part that failed.
- Some lists of EC2, Redshift and CloudTrail do not send `file` yet. The console knows them (`plugins/list_files.py`) and draws the button only
  when the tool's `/v1/openapi.json` has the address.

**A list on a card of its own** (2026-12-25; the owner's yes to the mockup): a tab's `summary` or `list` page may carry `own_lists`, and the console draws each
under the page as a card with its own search, pages and "Download as CSV". Older consoles ignore it.

```json
"own_lists": [{"source": "/v1/pages/hidden", "instead_of": {"filter": "show", "value": "Hidden costs"}}]
```

- `source` is a `list` page of the same tool. Its `line` stands in the card, `noun` names its rows, `file` gives it the button. One that cannot be read says so in its place.
- `instead_of`, when the page's own list has the same rows: those with this pick are then left out of it. Keep sending them, for older consoles and for links that open one.
- EC2's Costs tab does not send it yet; the console adds it (`plugins/list_files.py`) when the tool has the file of its hidden costs.

**A month report** (2026-12-25; the owner's yes to the mockup): a page may carry `month_report`, and the console then draws the card "Month report"
on it, which opens one month. Without it there is no card; older consoles ignore it.

```json
"month_report": {"source": "/v1/pages/costs/month"}
```

`source` is a `/v1/pages/` address of the same tool, with no `?`. The console asks it with `?month=2026-11`, and without `month` for the last month that is
over. The answer:

```json
{"kind": "month", "month": "2026-11", "months": ["2026-12", "2026-11", "2026-10"], "finished": true, "currency": "USD",
 "amount": 568.74, "at_least": false, "before": 547.80, "change": 20.94, "against": "month",
 "facts": ["Schedules saved $51.71."], "missing": [], "not_known": ["Tax never has a tag."], "foot": "An estimate. AWS is not asked.",
 "splits": [{"key": "project", "label": "By project", "head": "Project", "more": 0,
             "rows": [{"name": "shop", "amount": 226.81, "before": 192.85, "change": 33.96}, {"name": "No project tag", "amount": 53.84, "none": true}]}]}
```

- An amount is a number, or text that is one. **What is not known is `null`, never 0**; the page says "not known".
- `against`: `month` (the whole month before), `same_days` (a month under way against the same days), or `likely` (a month under way by its likely end: send
  `likely` for the total, and the likely amounts in the rows). `sentence` replaces the console's own sentence on the change.
- `at_least` puts "At least" before an amount that lacks a part; `missing` says which part, in an amber note.
- The console sorts the rows: biggest increase first, a row with `none` (no tag) last. Send all of them, up to 10,000 a split; `more` counts what is left
  out. A split with `"chart": "days"` is drawn as bars, one a day (`name` is the date).
- Nothing to show: `"none": {"title", "line"}` in place of the amounts.
- The console writes the CSV file from the same answer.
- Costs, EC2, Redshift and Bedrock have a month's answer of their own shape and do not send `month_report` yet. The console knows their pages
  (`plugins/month_reports.py`), turns each answer into this one, and draws the card only when the tool has the address. Costs and EC2 hand out their own file.

**Long lists, and ways from one page to another** (2026-12-25; first user Tidewater Glue's Overview and Databases and tables). For every tool. All
optional; an older console ignores them and draws the first page of rows, with a button's answer in a card.

| Where | Field | Shape | What the console does |
|---|---|---|---|
| `list` page | `long` | `{source, title?, q?, matched?, total?, pager, pick?}` | the tool searches and pages, for thousands of rows. The console asks `source` with `q` (the search), `pick.key`, `pager.ask` and `open` (the row a link opens) from its own address, 250 ms after the last letter. A new search or pick starts at the first page. The rows are drawn as sent: headers do not sort, `filters` are left out. `title` is the heading over the rows, `empty` the words when nothing fits. A page that cannot be read leaves the one before, with the reason over it |
| `long`, `figures` panel | `pager` | `{page, pages, ask, from?, to?, total?, previous?, next?, previous_label?, next_label?}` | "Showing 11 to 20 of 2,136" with Previous and Next. `ask` is the word in the address: small letters, digits, `-` and `_`, at most 31, never `q`, `open`, `display` or `sub`. In a `figures` panel it pages that panel's rows |
| `long` | `pick` | `{key, choices: [{value, label, count?}], label?, all?, value?, more?, as?}` | one pull-down beside the search; `more` says how many choices were not sent. `as: "chips"`: round buttons under the search instead, each with its `count` |
| `long` | `f.<word>` in the address | from a `go` | sent on to `source` as it is, until a choice of `pick` is pressed |
| row, in a list with columns | `status_line`, `open_label`, `meter` | text; text; `{value, of}` | grey words under the status; a button with these words that opens the row (a row with an `action` has that button instead); a bar before the status, which is then an amount |
| `detail` page | `board` | as on an overview | its panels stand in the card, for example the last runs; `history` is then left out |
| page `links` | a `key` that starts with `long-` | as any link | left out here: a Next button for consoles that cannot page |
| button | `in_place` | `true` | the answer of its `open` is drawn in the page's place, not in a card. Words of the list in `open` (`?database=x`) go in the console's address. Any other word (`?fresh=1`) is asked once, with the search and the page kept. If it fails, the page stays and one line says so. In a card it opens as any other button |
| panel, `figures` row | `go` | `{tab, ask?, label?}` | leads to that tab of the same tool with `ask` in its address (`{"f.last": "Failed"}`). Without `label` a `stat`, or a `tile` with no `pop`, is the link itself, and so is a row's name; with `label` it is a link at the foot. No link for somebody who does not have that tab |
| manifest tab | `was` | `[old key]`, at most 20 | an address of a tab that is gone leads to this one, with what is behind the `?`. An odd key is left out |
| `note` panel | `button`, `details` | a button; text | with either, the note is a box in its `tone`: what is wrong, the technical name in small letters, and the button at the right (under the words where there is no room, as on a phone) |
| `note` panel | `card` | `true` | in the middle of a card, for a page with nothing yet |
| `note` panel | `small` | `true` | one small grey sentence, its button a link in it: a check that found nothing. An older console draws the box |
| `note` panel | `news` | `true` | a blue box: something to know, not a warning. Send a `tone` too, which an older console draws; `"broken"` stays red |

A `figures` row with a `tone` and no `figure` has a dot in that tone before its name. More than 16 `bars` columns, or fewer with long words, have their `display` on hover, not above
them. A long list opened from a button or a row is a page of its own ("A page without a tab", below), never a pop-up card. Without `previous` and `next` the console goes by `page` and `pages`. The sample console's AWS Glue sends all of it (`tidewater_console/sample_glue.py`).

**Several pages in one tab, and what cannot be undone** (2026-12-25; first user Tidewater S3's Clean up). For every tool. All optional; an older console
ignores `views` and `warn`, and opens the link in a card.

| Where | Field | Shape | What the console does |
|---|---|---|---|
| page `links`, a panel's `button` | `in_place` on an `open` that leads to another page of the tool | `true` | that page is drawn in the tab's place, with its own search, round buttons and pages. The tab stays marked. The address holds it (`?part=clean-up-rule`), so a reload, Back and a shared link work. A link to the page that is drawn now is asked once, as a button with `in_place` is |
| any page of a tab | `views` | `{label?, items: [{key, label, open}]}`, or the list of items alone | a second row of tabs over the title, one for each page ("List, Chains, All runs"); a page that is another tab's own leads there; one alone is no row; `open` is a `/v1/pages/` address. Send the same `views` on each of these pages. A link in `links` with the same `open` is then left out, so send that too, for older consoles |
| a list with no `rows` | `empty_next` | `{text, link?}` | under `empty`: what to do, in place of the console's own line. The part of `text` that is `link` leads to the tool's own page in Settings. The page is read again every few seconds until it has a row, so it goes away by itself (2026-12-28). An older console leaves it out |
| page `links`, a panel's `button` | `settings` beside `in_place` | `true` | leads to the tool's own page in Settings (2026-12-28). Send `open` as well: an older console opens that |
| a row's `cells` | `warn` | `{text, warn}` | the sentence in red, on a line of its own under the text: what cannot be undone. The search finds it |
| `long` | `pick` with a choice `all` of the tool's own | as above | the console adds no "All" beside it. It also adds none when the tool says something else is picked from the start (`value`) and sends no `all` |

`part` is the console's own word in the address: a tool's `pager.ask`, `pick.key` or link cannot use it. Put the second page under the tab's own address
(`/v1/pages/clean-up/rule`) when the tab has a `who`: the console then hides both from whoever may not see the tab. A text of more than 60 letters in a row takes the full
width on a phone. The sample tool's Clean up sends all of it (`tidewater_console/sample_clean_up.py`).

**Steps one after the other, and lists reached from a card** (2026-12-25; first user Tidewater Glue's Chains, All runs and "Changed outside Tidewater"). For every tool. All
optional; an older console ignores them: a link opens the list in a card, steps are plain rows, a cell has only its words.

| Where | Field | Shape | What the console does |
|---|---|---|---|
| page `links` | a `key` that starts with `view-` | as any link | the same row, from the links to the *other* views; the page itself is put after the tab's own. Not drawn as a link then |
| a link or button to a list with `views`, `paged` or `long` | `open` | its address, with what is asked (`/v1/pages/work/runs?search=x`) | goes there and closes the card, when one of its views, or a link of its `long` list, is a tab's own page; else it stays in a card |
| `paged` page, a button with `in_place` | `open` | the list's own address with its own words | the search and picks go in the console's address and the list under it follows. No words: the page is read again. Any other word (`?fresh=1`) is asked once, with the search and page kept |
| `figures` panel | `look` | `"steps"`; its rows send `n` (the number) and `state`: `fine`, `failed`, `missing`, `running`, any other is grey | numbered circles on a line, each with its `label`, `line` and `button`. In a card it stands before the facts |
| `figures` panel | `look`, `columns` | `"columns"` and `[{key, label, mono?}]`; each row sends `cells: {key: words}` | the rows as a small table, a row's `tone` as a dot before its first cell, the panel's `line` at the foot; a cell not sent is a dash. Send `label` and `line` too: an older console draws those, and so does this one without `columns` |
| `figures` panel | `look`, `from`, `to` | `"timeline"` and two ISO times; see "Runs on a line of time" below | the rows with a bar for each run on one line of time |
| a row of `board` on a `list` page | `under` | `true` | the row stands below the list; without it only a row of `cards` does |
| `head.check` | `tone` | `"idle"` | a grey pill, for what was not looked at ("Columns not checked"). Without a tone it is green |
| `note` panel | `at_step` | the `n` of a step on the same board | the note stands under that step; without such a step it is a panel as before |
| row `cells` | `parts` | `{text, parts: ["fine", "failed", ""]}`, the words of `state` | one small part for each step, over the words. The words must say it too |
| `figures` row | `meter` | `{value, of, tone?}` | a bar before the figure |
| plan | `technical` | `["..."]` | the exact calls, under the closed row "Technical details"; the same as `details`, which wins when both are sent |

The sample console's AWS Glue sends all of it but the timeline (`tidewater_console/sample_glue_chains.py`).

**Runs on a line of time** (2026-12-25; first user Tidewater Glue, All runs). A `figures` panel with `look: "timeline"`, on a page or in a card. Say everything in the rows' `label`,
`line` and `figure` too: an older console draws only those, and so does this one when `from` or `to` is no time. The marks are written in UTC, so use UTC in the words.

| Where | Field | Shape | What the console does |
|---|---|---|---|
| panel | `from`, `to`, `now`, `known_to` | ISO times | the stretch drawn, and a line for now. Between `known_to` and `now` it is hatched, "Not known". Longer than 6 hours: a switch Whole day, 6 hours, 2 hours |
| panel | `days` | `[{key, label, open, on?}]` | a switch over the rows. The page's links whose `key` starts with `day-` are then left out |
| panel | `picks` | `[{key, label, open, count?, on?}]` | round buttons. The panel's `button` and `corner` are then left out |
| panel | `legend` | `[{state, label}]` | the colours in words. The console adds Clash, Now, Not known and Its usual time where they are drawn |
| row | `spans` | `[{from, to, state?, label?, what?, open?, clash?}]` | a bar each; `what` is its sentence, for a screen reader too, `open` its card, `clash` a line round it |
| row | `steps` | `[{n?, label, line?, spans}]` | behind an arrow, a line for each step; a span's `usual: [from, to]` is a thin line under it. In 6 and 2 hours the row itself shows the steps' bars |
| span | `state` | `fine`, `running`, `to-come`, `late`, `not-started`, `failed`, `did-not-run`, `stopped` | its colour; any other is grey |

`open` of a day or a pick is this same page with words of its own (`?day=tomorrow&look=all`). They stand in the console's address, so a reload, a link and a search of the list below keep
them; a word that one `open` has and the pressed one has not is taken away. The `search` stays, and the `pager` starts at its first page.

**Row buttons and columns** (2026-12-24; the owner's OK on the server list; first user Tidewater EC2, Redshift next).
All optional; without them a list looks as before, and older consoles ignore them, so send a row's one `action` as well for those.

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| row | `actions[]` | actions as anywhere, in the order to show | in place of `action`: the first two are buttons on the row, the rest are behind "•••" |
| row action | `menu` | `true` | always behind "•••", also when there is room |
| row action | `not_now` | words ("Stop it first") | grey, not to be pressed; in the menu the reason stands under it, and one with `warn` stays red |
| any action | `tab` | the key of one of the tool's own tabs | in place of a `plan` or `form`: goes to that tab (2026-12-24). A console from before that leaves the button out and says that a part is missing, so send it only once your users have this one |
| row action | `ask` | `{yes, no?}` ("Stop it", "Keep running") | a light change, only with a `plan`: pressed, the row itself asks, with these two answers (`no` is "Cancel" without words). See below |
| row action | `warn` | `true` | red, with a line above it in the menu |
| `list` page | `columns[]` | `{key, label, end?, mono?}` | the list as a table; every header sorts, over all rows found, and the pick is kept in this browser. `end` sets it to the right, `mono` in the fixed-width letters. The keys `title` and `status` are the row's own; not sent, they are added as "Name" and "State". Rows sent in the order of their names show the arrow at the name. On a phone each row is a card of its own with its values at the right; below 1024 px each row is a card, its buttons under it. Send the most needed first: when there is no room for all, columns go under the name, the last one first, those with `end` after the others |
| row | `cells` | `{key: text \| number \| {text, sort, label?}}` | the row's words in those columns; `sort` is what it sorts and sums by (`{"text": "$34.00", "sort": 34}`); none is "–". Searched too. `label` is this row's own name for it on a card and under the name ("Running for", "Stopped for"), where the header would say "For" (2026-12-24) |
| row | `flag` | as before | in a table: the small line under the name, in its tone ("No Project tag") |
| row | `busy` | as under "Busy" | in a table: the dot of the state moves; the row's plan buttons wait |
| `filters[]` | `as` | `"chips"` | each value is a chip with its count ("Tags missing 2"), after one "All"; one value of a filter at a time, filters together narrow. More than 6 values: the menu, as before |
| `list` page | `sum` | `{column, label?, before?, after?, digits?, line?}` | at the foot, over the rows found: "Together $196.60 a month." and the `line`. It adds the cells' numbers (`sort`, or a number sent as it is) and names how many rows have none |

In a table a row's `ink`, `side` and `rich` are not drawn: send them as columns.

*A light change* goes through the same two calls as any other: after the yes the console asks for the plan and, when it is
clean, applies it at once, without the card. A plan with a `cost`, `notes`, a `confirm_name` or `warn` opens the plan card instead and
nothing is applied before its confirm, so keep `ask` for what can be taken back, and send those whenever a person should read
something first. The person has not seen the plan's `summary`: `ask.yes` must say all that happens. A failure or a refusal is said above
the list, in the tool's own sentence. The tool checks again on apply, as always.

**Several at once** (2026-12-25; the owner's OK on the mockup month-and-files; first user Tidewater EC2). For every tool. All optional: without it a list has
no ticks, and an older console ignores it.

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| `list` page (a tab) | `several` | `{actions[], by?, most?}` | a tick on each row and, once something is picked, a bar with "3 picked", Clear and one button for each action. Leave it out for a person who may not change anything. In a list inside a card it is ignored |
| `several.actions[]` | | `{key, label, doing?, did?, plan}` | `label` is the button and starts the plan's title ("Stop"), `doing` and `did` the titles while it runs and after ("Stopping", "Stopped") |
| `several` | `by` | a key of the rows' `facets` ("region") | rows with two values of it turn the buttons off: "One plan covers one region. You picked 1 in us-east-1 and 1 in us-west-2." |
| `several` | `most` | a number | more picked than that turns the buttons off |
| row | `pick` | `{name, id}`, or `{id, not}` | `name` is what the plan is asked with, `id` what your answers call it; `not` says why it can't be picked ("Give it a name to pick it here."). A row with no `pick` has no tick |

- **The plan** is asked for as any other: the action's `plan`, with `several: {"names": [...]}` and, with `by`, that value under its own key (`"region": "us-east-1"`).
- **Its answer** has, beside `status` and `plan`: `servers[]` (`{id, name, region?, state, to, per_month?}`; the key is `servers` whatever the things are, and `state` and `to` are
  words as "running" and "stopped"), `left_out[]` (`{id, name, why}`), `money` (`{kind: "saves" | "costs"}`), `notes` and `technical`. A note that starts with "Together " stands under the
  things; without one the console adds the sum up. Notes from "Left out, " on are not drawn, as the card lists `left_out` itself. Nothing left to do: `status: "nothing to do"` with `left_out`.
- **The answer of the apply** has `status`, `message`, `result.found` (`{id: state}`), `result.calls[]` (`{operation, ok, error?, instance}`, where `instance` is the id) and, when something changed,
  `undo_plan`: a plan like any other, whose `action` is that of one of `several.actions`. Undo shows it first; it is applied only after a yes.
- **A change that takes longer** is answered with `status: "accepted"`. The console then reads the list every 4 seconds, for 15 minutes at most, until none of these rows is `busy`. Only when at least one has
  reached its `to` does it send the same plan once more, to hear how it went. So a tool that answers "accepted" must know a plan it has made, answer with the result, and never make it twice.

```json
{"kind": "list", "title": "Servers", "several": {"by": "region", "most": 200, "actions": [{"key": "stop", "label": "Stop", "doing": "Stopping", "did": "Stopped", "plan": {"action": "stop"}}]},
 "rows": [{"key": "i-0example11", "title": "web-1", "status": "Running", "facets": {"state": "Running", "region": "us-east-1"}, "pick": {"name": "web-1", "id": "i-0example11"}}]}
```

**Several at once, with a form** (2026-12-25; the owner's OK on the page ec2-many-times; first user Tidewater EC2). For every tool. The ticks go to a form first, then to one plan. All optional;
without it nothing changes, and an older console ignores it. Two ways to send it; pick one for a page:

| Where | Field | Shape | What the console does |
|---|---|---|---|
| `list` page | `several_form` | `{key, label, most?, hint?, form}` | ticks, the `hint` above the rows, a button `label`. The form is asked for with `?servers=<how many>&with=<how many whose pick has "has">`; the plan's body gets `several: {"keys": [row keys]}` and `action` from the form's `submit.plan` |
| `several.actions[]` | `form` in place of `plan` | an address | the form is asked for with `?servers=KEY,KEY`; its own `submit.plan` holds what it needs, and the console adds nothing |
| row | `pick` | `{id, name, has?}` or `{id, not}` | as above; `has: true` says that the row has such a setting already |

- **One row ticked** opens that row's own form, when the row has an action with one. At most `most` rows (200 when left out) can be picked.
- **The plan's answer**: `will`, `wont`, `undo`, `technical`, `notes` as for on and off times, `servers[]` (`{id, name, region?}`) with `go_title`, and `left_out[]` (`{id, name, region?, why}`) with `left_title`.
  Equal `why` are one line with their number before it, so write "set to these times already", not "is set to". Nobody left: `status: "nothing to do"` with `title`, `summary` and `left_out`.
- **A plan that can only be looked at**: `off: {title, line, open?}` stands above it, there is no button to save, and `open` is a page of the tool about the permission.
- **The answer of the apply**: `done` or `differs`, `message`, `not_done[]` (`{id, name, why}`), and for Undo `undo_plan` with `undo_card` (`{title, will, wont, confirm_label, notes}`). Undo shows that card first and applies only after a yes.

The sample tool's tab Lamp times shows the first way, with one lamp that fails on purpose (attic-06).

**On and off times** (2026-12-25; first user Tidewater EC2). For every tool. The console knows these three by their shape; in any other shape
each is drawn as every list, form and plan, and a tool that sends none of them is drawn as before.

| Part | Shape | Drawn as |
|---|---|---|
| a tab of kind `list` | a link with the `key` `times`, or one ending in `-times` (`backup-times`), whose `open` ends in `/` and that key, and is a `list` page, or a `summary` page with a `board` while there is nothing to list | that page on the tab itself, with its title, pills, `board`, search and columns; what the tab sent comes under it, without this link. If the page cannot be read, the tab's own part stays |
| a form | exactly the fields `times` (`choice`: `nights`, `own`, `never`), `days` (`choices`: `mon` to `sun`), `on` and `off` (`choice`: `HH:MM`; `on` also `none`, "I start it myself") and `time_zone` (`choice`); for several at once also `replace` (`check`, with `help`), not asked with `never` | three cards to pick from; days and hours only with `own`; the time zone not with `never`; the week as a picture. No day, or the same time twice, is said at once and holds the button |
| a plan made from it | `will` and `wont` (lists of lines), `undo` (a line), `technical` (lines) | "What will happen", "What will not change", "To undo", then the notes and Technical details; Back leads to the form, with its answers |

A choice's label is read as "Title: a sentence (suggested)". All five fields are always sent: with `nights` and `never` the tool looks at `times` and
`time_zone` only. The picture for `nights` needs the words "Monday to Friday from 08:00 to 18:00" (any hours) in its label. Each time counts on the days
picked, also past midnight. Send `summary` too, for an older console. The sample tool's tab Lamp times shows all of it.

As one section of a larger form the five fields are drawn the same way when `times` has a `group` that no other field is in.

**Who can reach it** (2026-12-25; first user Tidewater EC2). For every tool, known by its shape: a `choice` `reach` with `default` (and `group`, "one you
already have") and a `choice` `wall`, the group. `reach` is drawn as cards, and so is a `choice` `address` (the ways out) of up to four answers beside it; a
label is read as "Title: a sentence (suggested)". `wall` is asked for, checked and sent only with `group`. With no group to pick from, send `reach` with
`default` alone and no `wall`. `vary` works as in every form.

**Back and ways on from a plan** (2026-12-25; first user Tidewater EC2). For every tool. All optional; an older console leaves them out.

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| a plan | `back` | `{label, form, fields}`: one of the tool's own forms and the answers the plan was made from | the button Back; the form opens with those answers, hidden fields too |
| a plan | `ways` | up to six of the buttons below | a box above the plan. A first line of `summary` followed by an empty one stands in it, as the reason |
| a refused plan (`422`) | `ways`, beside `problems` | the same | a card with the reasons and one row for each button, the first one the main one |
| a change refused at the last step (`200` of `/v1/apply` with `status: "refused"`) | `ways`, beside `message` | the same | the same card, with the `message` as the reason |

A button is `{key, label, title, line}` and one of: `plan` (asked for in place of this one), `form` with `then` (that form, its own plan and yes; once that is
done, `then` is asked for as a plan), `back` (as above), or `not_now` (why it cannot be pressed; no button). Nothing is ever changed by a button here without
its own plan and yes. When such a change is `done`, or `differs`, the console says the tool's own `message`. The sample tool's New fan, on Fans, shows all of it.

**One row as a page of its own** (2026-12-24; the owner's OK on the server page; first user Tidewater EC2). For every tool.
All optional: a tool that sends none of it keeps the pop-up card, and an older console ignores it and opens the card.

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| `list` page (a tab) | `rows_as` | `"page"` | pressing a row that has `open` shows that page in the list's place, not in a pop-up card. Any other value, or none: the card. In a list inside a card it is ignored |
| `detail` page | `status_line` | words ("for 12 days") | after the status, in grey |
| `detail` page | `facts[].group`, `group_line` | as before | on the page of its own: one card for each group, two beside each other (one column on a phone), the `group_line` at the card's foot. Facts without a group stand in a card "About" |
| `detail` fact | `action` | one action as anywhere (`{key, label, plan \| form \| tab, ask?, warn?, not_now?}`) | a button at the fact's right ("Close it", "Connect"), after its `value` when it has one; `details` is the small line under its label. In the pop-up card too |

- **Its address** is the list's own with `?open=<row key>`, the one Ctrl K already uses, so a tool sends nothing for it. Search words and filters stay in the
  address: "Back to <list>" and the browser's Back both show the list as it was left. A key that is not in the list says so, as before.
- **Its top**: `title`, `details` in the fixed-width letters ("t3.medium · us-east-1 · i-0example11"), `line` when there is one, then the status with its dot and `status_line`.
- **Its buttons** are the row's own `actions`, by the same rules as on the row: two shown, the rest behind "•••", `ask`, `warn`, `not_now` and `busy` as there. An
  action of the `detail` page whose `key` the row does not have joins them, behind "•••" when the row has `actions`. So use the same keys in both.
- **A fact's action asks first as any other**: with a `plan` it opens the plan card, or, with `ask`, asks in its own place (on the page of its own; in the pop-up card
  `ask` is not read and the plan card opens). It waits while the page is `busy`. A plan with a `cost`, `notes`, a `confirm_name` or `warn` always opens the card.
- A fact with `copy` or `fold` draws no `action`. Send a `value` beside an `action` where an older console should say something: it shows a dash without one.
- The rest of a `detail` page (links, charts, history, `who`, `access`) stands under the cards, over the full width. A row that opens a `list` or `files` page
  gets that, in one card.

```json
{"kind": "list", "title": "Servers", "rows_as": "page", "rows": [{"key": "i-0example11", "title": "orders-api", "open": "/v1/pages/server/i-0example11", "actions": ["..."]}]}
{"kind": "detail", "title": "orders-api", "details": "t3.medium · us-east-1 · i-0example11", "status": "Running", "tone": "ok", "status_line": "for 12 days", "facts": [
  {"group": "About", "label": "Owner", "value": "Priya N."},
  {"group": "What it costs a month", "group_line": "Stopping it saves $30.00 a month. The disk and everything on it stay.", "label": "Together", "value": "$34.00"},
  {"group": "Who can reach it", "label": "Remote login (SSH)", "details": "Port 22, open to everyone", "action": {"key": "close-ssh", "label": "Close it", "plan": {"do": "close-ssh"}}}]}
```

**Many tools at once** (2026-12-22). With twenty tools plugged in, Home and Ctrl K read the tools' pages
at the same time, up to 50 in one request of the browser, and draw each as it comes: a slow tool delays only its own card. A tool gets the same
calls as before. Home joins every tool's `checks` and `timeline` lanes: past twelve the rest is folded behind a button, except checks that
need a look, so keep a tool's lanes few and the most telling first.

**Nothing to show** (2026-12-19). A page, card, list, chart or pop-up with no data says why and
what to do next; nothing is drawn blank. A tool's own `empty` (on a `summary`, `list` or `detail` page, a short list and
the panels that take one) replaces the console's reason. Send two sentences: why it is empty, then what to do ("No
buckets yet. Press New bucket to make one."); the console then adds nothing. After a single sentence it adds its own next
step: the page's `primary` button with a `form` when a `list` has one, else that the part fills in by itself. The
console cannot know that something is not set up: say so in `empty` or the panel's `missing`. A value that is not known
shows a dash and, when the card has no `line` or `context`, "No value yet". A board with no panel this console knows
says that the page can’t be shown and that an update may help.
Since 2026-12-25: when the page's `line` or `empty` says that the tool "can't connect to AWS", the console does not add that it fills in by itself.
Since 2026-12-22: send `null` for a value the tool does not know. The card, tile or figure
stays and shows a dash with "No value yet" or its `context`; it used to be counted among the parts that "can’t be shown", which
is now said only of a value not sent at all. An abbreviation in `empty` ("St. Ives", "the U.S. rooms") does not count as the end of a sentence.
A plan answered without a `summary` is no longer called "the exact changes": the person is told that the tool did not list
what it would change, so always send one.

**Contrast** (2026-12-21). Every ink above is at least 3 to 1 against its card and a bar's track in
every look, and is changed by the console when the person's computer asks for more contrast or for high contrast; a pale ink
(`accent-2`, `accent-3`, `teal-2`) gets a line round it in bars, segments and legends. A tool sends ink names and tones, never colours, and says in words what a
colour means (a legend, a line), since a person's own palette may leave few colours. Since 2026-12-22
words are at least 4.5 to 1 in every state too: under the pointer, on a chart, and in a control
that is switched off, which is grey rather than faded. Nothing for a tool to do.

**Chart edges** (2026-12-21). What a tool sends is drawn as sent, or the chart says why not:

- A gap (`null`) breaks the line everywhere, a stat card's and a Home card's `series` included (they used to close
  up); a reading alone between gaps is a dot. In `charts[]` and `bars` a time with no reading is grey, "Grey: no
  reading"; a `bars` column with neither `value` nor `parts` is one. Two series read at different times do not break
  each other: only `null` is a gap, a time left out is not.
- A `series` with fewer than two readings says "No trend yet"; leave `series` out to show nothing. A chart with one
  reading draws a dot and says so; with none, "No readings yet" (no points) or "No readings in this time" (all `null`).
- The big number of a `charts[]` chart is the newest reading there is, with its day when gaps follow it, and the
  hovered day's while one is hovered.
- Long lists are thinned to what a chart has room for, always with every stretch's lowest, highest and gap. One reading
  at least 20 times the middle one is told in words, as the rest look flat beside it.
- Below 0: bars, columns and `ghost` hang from a 0 line; lines and fills over time meet at 0; a `ranked` bar is
  striped; a `split` part and a `stacked` reading cannot be drawn and the panel says so.

**Links and copy boxes** (2026-12-15, the owner: "can we add a link or access instructions for each bucket"; first user
Tidewater S3's bucket page and its How to access card). Both optional; older consoles ignore them (a copy box then
shows as a plain fact).

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| any page | `links[]` | `{key, label, url?, open?, new_window?, details?}`, exactly one of `url` or `open` | buttons under the title (in a pop-up card, above the facts). `url`: an `https` (or `http`) address, always opened in a new window with `rel="noopener noreferrer"`, marked with an arrow; `new_window` is information only. `open`: a `/v1/pages/` address of the same tool, shown in a centred pop-up card on top, up to 720 px wide for code (closing it goes back). `details` is the button's hover text. The console leaves out malformed links and shows one warning alongside any usable links. Use a full web address without embedded credentials. Keep `open` inside the tool’s pages, with no empty path segments, dot segments or encoded path separators |
| `detail` fact | `copy: true` | the fact's usual `{label, value, details?}` | a copy box: the label above, the value in monospace with a Copy button, its line breaks kept (scrolls sideways, never wraps); `details` in small text under it |

A `detail` page may also carry `example: true` (labelled "Sample data", as on summary pages). Copy boxes are for
things a person pastes elsewhere (an address, commands, a code snippet), never secrets: the console shows what the
tool sends and keeps nothing. The value is shown and copied exactly as sent, spaces and line breaks included (2026-12-20); send
text, since a number or an object is copied as its JSON. Where the browser allows no copy, the text is selected instead.
A table on a tool's settings page (2026-12-21), selected and copied, goes to a spreadsheet as rows and columns, with an apostrophe
before text it would run as a formula; send values as they are, not already escaped.

**Steps on AWS** (2026-12-26, the owner's OK to the drawing and its words). A `detail` page may carry `aws_steps`: a list of things a person does on
AWS's own pages. Every tool, Settings and the first setup draw it with one part (`web/src/pages/setup/aws/`), so the pages can't drift apart. From top to
bottom: the page's `title`, `line`, the card "What to do on AWS" with the account large on top, the numbered steps and how to undo it.
It is drawn in place of the page's status, facts, links, history, buttons and details. An older console ignores the name and draws those, so **send `facts` that
say the same**. The round "?" is not drawn on such a page. `help_card` on a form field works as before.

```json
{"contract": "v1", "kind": "detail", "title": "Add Tidewater's tag to this server", "facts": [{"label": "In AWS", "value": "Add the tag ManagedBy to this server"}],
 "aws_steps": {"version": 1, "account": "managed", "number": "444455556666", "line": "AWS lets Tidewater start and stop only servers that have this tag.",
  "steps": [
   {"title": "Open the server in AWS", "line": "It's called reports-1.", "button": {"label": "Open the server in AWS", "url": "https://eu-west-1.console.aws.amazon.com/ec2/home?region=eu-west-1#Instances:"}},
   {"title": "Choose “Add new tag”, and type these two", "copy": [{"label": "Key", "text": "ManagedBy"}, {"label": "Value", "text": "tidewater-ec2"}]},
   {"title": "Choose Save"},
   {"title": "Come back here", "check": {"label": "Check it now", "open": "/v1/pages/servers/reports-1/tag?check=1"}}],
  "undo": "To undo it, remove the tag on the same page."}}
```

| Field of `aws_steps` | Shape | Meaning |
|---|---|---|
| `version` | `1` | another version is not drawn: the page's `facts` then say it |
| `line` | text | under the title: what this is for |
| `account` | `managed`, `main` or `sign-in` | **needed.** `managed`: the account Tidewater manages, for nearly everything. `main`: the person's main AWS account, for the bill. `sign-in`: the one their AWS sign-in is in. The console knows the numbers and writes the words |
| `number` | 12 digits | only with `managed`: the tool's own account. The console shows its own number when it has one, and tells it to an admin only; send `number` only to a person who may see it |
| `account_line` | text | the small line under the number, in place of the console's, such as "Sign in as the root user. AWS shows the number at the top right." |
| `steps[]` | below | **needed**, one action each |
| `undo` | text | the last line of the steps: how to undo it, or what happens next |
| `message` | text | taken, and not shown any more: the person who sets Tidewater up is an administrator of the AWS account |
| `prompt`, `task` | text | the star: the whole prompt for an AI assistant, and the task it is about. A **fixed** text: no name, number, address or anything else of the person's in it |

| Field of a step | Shape | Drawn as |
|---|---|---|
| `title` | text | **needed**, in bold. On AWS's pages it starts with the page's name |
| `why` | text | why the step is there, in one sentence: quietly under the title, before `line` (2026-12-28). An older console leaves it out |
| `line` | text | under the title |
| `copy[]` | `{label?, text}` | a copy box each: a name to type or look for, a command. Never a secret |
| `button` | `{label, url, direct?}` | opens a page of AWS's own console in the one AWS window. Send the plain address, the deepest one you know; the console leads through the person's AWS sign-in page into the right account when it can (`tidewater_console/aws_link.py`). `direct: true`: always the plain address, for a page only the root user can open. The address follows the rules of `help_link`; with one that does not, the label is plain words |
| `after` | text | a note under the box and the button |
| `fold` | `{title, text}` | a closed part in the step, such as "Closed that page?" |
| `check` | `{label, open?, said?}` | the button of "Come back here". It reads `open` (a `/v1/pages/` address; without it this same page) and draws the answer in this page's place. Not done yet: send the steps again, with `said` in that step ("Not there yet. AWS can take a minute."). Done: send the page as it is now |

Words between backticks are drawn as code in `title`, `why`, `line`, `after`, `undo` and `fold.text`; all else is plain text, never markup. When one step can't be read, or `account` is
none of the three, the list is not drawn at all, as half a list would lead a person wrong. With no known number the console says it in words: "The one Tidewater
manages", "Your main AWS account", "The one your AWS sign-in is in". When only the sign-in page is known, the console adds one step before the first button, to choose the account
there. With `main`, the first step with a button that is not `direct` also gets the console's own part "AWS says “Access denied”?", with its button for the root user, in place of a `fold` with
that title or where there is none; and its `line` says "AWS asks which role to use. Choose one that may manage billing." when the button leads through the sign-in page and the tool sent no line, or the
usual one ("If AWS asks you to sign in, sign in to your main account. Use a role that may manage billing."). Ledger's four lists are `/v1/pages/steps-tags`, `steps-linked`, `steps-optimizer` and `steps-explorer`;
for an older one the console's own words stand in. The way back is the page's own: Close on a pop-up card, Back on a page.

**Who can open it** (2026-12-23; first user Tidewater S3's Access card, from the mockup the owner approved
that day). A `detail` page may carry `who`: who or what can use a thing, as a list to filter, search and open in place, in a pop-up card or on
a page. Every word is the tool's, but for "Showing 1 to 10 of 44", "Previous" and "Next". Only `title` and `rows` are needed.

| Field of `who` | Shape | Drawn as |
|---|---|---|
| `version` | `1` | a version the console does not know is not drawn: the page's `facts` then say it |
| `title`, `line`, `checked`, `others` | text | the heading and the line under it; when it was checked (under the counts); a line under the list |
| `counts[]` | `{key, label, value}` | tiles; a press shows the rows with that key in their `in`. The first one shows every row and is pressed at the start. `not_sure` is amber above 0 |
| `rows[]` | `{key, name, kind?, kind_label?, level?, tone?, partial?, reason?, status?, why?, in?, lines?: [{head?, text}], small?, remove?: [{action, label}]}` | closed: name, kind, level as a pill, `partial` and `reason` beside it. Pressed, it opens in place: `lines` with a bold `head`, `small` in monospace, and a button for each `remove`, which presses the page's own action of that key. `status: "not_sure"` is counted apart in the line under the list. Drawn in the order sent |
| `page_size` | number | rows at a time (10 when not sent), with Previous and Next |
| `find` | `{label, placeholder?, kinds?: [{key, label}], reasons?: [{key, label}], nobody?, everyone?}` | a search box over the names, and buttons. A kind (`all` for every row) is matched with the row's `kind`, a reason with its `why`; a row whose `why` is `both` has every reason. Leave `find` out for a short list |
| `check_again` | `{label, open}` | a button that reads `open` (a `/v1/pages/` address) and draws the answer in the same card; a page link to the same address is not drawn too. Not there while `progress` is |
| `progress` | `{title, line?, done?, of?}` | a check under way: a bar, with "140 of 214" when both numbers are sent. Send `busy` on the page too, so the card is read again until it is done |
| `notice` | `{title, lines?}` | an amber box: what the list may be missing |
| `how` | `{title, steps?, cant_see_title?, cant_see?, end?}` | a closed part: how it was worked out |
| `folded` | `{title, facts[]}` | a closed part with facts |

Send `facts` that say the same, for a console before this. This console leaves out those that `who` says: facts whose `group` is the
`folded` title or a count's label, facts named like `how`, and, under a `group` equal to `who.title`, the counts and the notice, or all of them
when there are rows and no `counts`. Any other fact is drawn, so nothing is lost. An action used by a row's `remove` is not at the card's foot too.

**Dashboard board** (2026-12-16; first user Tidewater S3's Overview, built to the mockup the owner approved that day).
A `summary` page may carry `board`: rows of panels drawn in the order sent. A row of one panel is full width, two
sit side by side (stacked on a phone), three or more are small cards that wrap. When `board` is present the
console draws it instead of `cards`/`charts`, with `checks` and `activity` below it. Older consoles ignore it and
draw `cards` as before, so a tool keeps sending a few cards for them. Every word and number comes from the tool.

| Panel `kind` | Fields | Drawn as |
|---|---|---|
| `hero` | `label, value, unit?, number?, line?, ranges[] {key, label, line?, series[], from?, to?}, range?, status? {over?, title, segments[], line?, tone?, button?}, empty? {title, line?, button?}` | big number, a range switch (7d/30d/90d) that redraws in place from the ranges sent (no new request), a wide trend line, and the status block on the right (one segment per item). `number: false` (2026-12-25): no big number, only the label, `line`, ranges and chart, for a number that stands elsewhere on the page; an older console ignores it and draws `value`, so send that too. With `empty`, only this panel shows |
| `stat` | `label, value, unit?, of?, line?, tone?, meter? {value, of, tone?}, change? {direction, label}, button?` | small card; `meter` is a value against its limit (amber when its tone is attention) |
| `split` | `title, segments[] {label, value, ink?, display?}, line?` | weighted segmented bar with a legend |
| `figures` | `title, rows[] {label, line?, figure, tone?, missing?}, line?, button?, empty?` | label-and-figure rows. Without rows: the tool's `empty` words, else "No figures here yet." |
| `ranked` | `title?, switch[] {key, label, title, rows[] {label, value, display, open?, line?}, empty?}, pick?` | ranked bars with a switch (Size / Growth / Cost); a row with `open` opens that page in a pop-up card |
| `trend` | `title, pill?, items[] {title, line?, series?}, paid? {line, price, button?}` | small trend lines; `paid` is a callout for an extra AWS bills for, its cost first |
| `timeline` | `title?, sub?, lanes[], totals?` | the 24-hour timeline |

Every panel may carry `missing: {line, settings?}` instead of its numbers: the card says in words what it cannot
read, with a link to the tool's Settings. A tool never sends a zero for an unknown. A button is `{label, open?}`
(a page of the tool in a pop-up card) or `{label, action}` (a plan); nothing changes from a card itself. Inks:
`accent`, `accent-2`, `accent-3`, `teal`, `teal-2`, `muted` for kinds of thing; amber only through `tone:
"attention"`. An unknown panel kind is left out, said on the page (note 2026-12-19 above), and the rest still draws. (2026-12-17) So is a blank panel (null, or
one with no kind) and a row with no panels; before, a null panel stopped the whole board from drawing.

**Needs you** (2026-12-19). A list page can send the same `board` above its search and rows.
Use `hero.ranges` and `hero.status.segments` for a switched trend and check bar. Supply each
`ranked.switch` view in descending order with its own labels and display units.
A stat's optional `change` has direction `up` or `down` and a label such as "12 GB this week".
The arrow indicates direction only. A missing reading hides the arrow and meter.
For an extra AWS bills for send `trend.paid`. The console puts its `price` before the line if absent.
Set `button.action.form` to the form source with the usual action key and label.

On a list row, opt into a status chip with `rich`. Its optional `figures` are label/value pairs.
Its `facets` selects which existing row facet keys to display in order, using filter labels when
available. Other facets remain searchable. The row's `open` and its one `action` are separate
controls. Busy rows disable the action. For example:

```json
{
  "key": "example-store", "title": "Example store", "line": "Daily reports",
  "status": "Differs from the recipe", "tone": "attention",
  "facets": {"owner": "Operations", "region": "West"},
  "rich": {"figures": [{"label": "Size", "value": "0 B"}], "facets": ["owner", "region"]},
  "open": "/v1/pages/stores/example-store",
  "action": {"key": "repair", "label": "Repair store", "plan": {"action": "repair", "store": "example-store"}}
}
```

**Layout D kinds** (2026-12-18; the owner approved the S3 Overview layout D that
day, tidewater-s3's Overview D plan). Nine more panel kinds and a few optional fields on the older ones.
Older consoles leave the new kinds out (the rest of the board still draws; since 2026-12-19 the page says so), so a tool that needs them says which
console it wants in its release notes.

| Panel `kind` | Fields | Drawn as |
|---|---|---|
| `tile` | `label, value?, unit?, of?, corner?, corner_tone?, line?, tone?, series?, ink?, segments[]? {label, tone?, ink?}, pop?, missing?` | a big number with a trend line (or equal parts, one per segment, such as a score's nine) and one line; `corner` is a small figure top right (`+16.6%`). With `pop`, the whole tile is a button that opens a centred pop-up card drawn from `pop` (no request). A row of only tiles is one tile a line on a phone |
| `note` | `over?, title, line?, tone?` | a few words (for a pop-up's `aside`: "Fastest / `models-prod` +112 GB") |
| `budget` | `label?, spent, forecast?, of, line?, tone?, ink?, title?` | a bar: spent solid, forecast hatched after it, room left empty; amber with the budget marked when the forecast is over `of` |
| `stacked` | `title?, corner?, series[] {label, ink?, points[]}, from?, to?, start?, end?, line?, empty?` | a stacked area, one layer per series in the order sent; `start`/`end` are words at the first and last point (`+$0.00`, `+$4.30`); a day that any series lacks (`null`) is left out; under two days, `empty` |
| `lanes` | `title?, max, ticks[]? {at, label}, zone? {from, label?, tone?}, rows[] {label, value?, display?, size?, ink?, tone?}, line?` | one lane per row: a line from 0 to `value` ending in a dot sized by `size` (data); `zone` shades from `from` to `max` (amber unless its tone says otherwise). A row with no `value` (not known) shows its `display` words and no dot, never 0. On a phone only the first, last and zone marks are drawn |
| `bars` | `title?, corner?, switches[]? {key, label, items[] {key, label}, pick?}, views[]` | column bars. Each view: `when? {switch key: item key}`, `readouts[]? {value, unit?, line?, tone?}`, `columns[] {label, value? or parts[] {label?, value, ink?, tone?}, ghost?, display?, open?}`, `axis[]?`, `legend[]? {label, ink?, tone?, ghost?}`, `line?`, `empty?`. The switches pick the first view whose `when` matches (else the first view), redrawn in place. `parts` stack bottom up; `ghost` (the same month last year) stands beside in a faint shade; `display` sits on top; `open` makes the column a button for that page. Labels under each column up to 16 columns, else the `axis` words spread evenly. The last 120 columns are drawn |
| `segbars` | `title?, names[]?, items[] {label, tone?, open?, segments[] {label, tone?, ink?}}, line?` | one small card per thing with its checks as equal parts (green or amber by tone); `names` are numbered above ("1. Public blocked"); an item whose tone is attention has an amber edge |
| `cards` | `title?, items[] {title, figures[] {value, line?, tone?}, line?, button?}, line?, empty?` | small cards of two or three big figures each, with one button (a forgotten bucket: days, $ a month, saving, Plan it) |
| `events` | `title?, corner?, items[] {text, at?, tone?, details?}, empty?` | recent activity in the order sent (newest first), a dot each: green, amber for attention (a change made outside the tool), red only broken |

The pop-up (`tile.pop`): `{title, value?, unit?, line?, tone?, aside?, rows[]}`. The head shows the big value and
line on the left and `aside` (any panel, usually `budget`, `split` or `note`) on the right; `rows` are board rows
like the page's own. Inside it panels are sections, not cards in a card, and a tile does not open a second pop-up. A
button in it closes it first, then opens its page or starts its plan (plan, confirm, apply as everywhere: nothing
changes on a tap).

Also new (all optional): a board row may carry `widths` (`[2, 1]`: on a wide screen the first panel takes twice the
second; one number per panel, each 1 to 12, else ignored); a `hero` range may carry `forecast {points[], label?,
end?}` (drawn dashed after the last reading, `end` at its top right) and the hero `legend` (the solid line's word,
"Actual"); `figures` rows may carry their own `button`, and the panel a `corner` with `corner_tone`
("$11.20 / mo" in green); `ranked` rows an `ink`; any board button `primary: true` (the one filled button of a
card); the page's `head` a `check` pill `{text, tone?, details?, action?}` drawn first ("1 bucket off the recipe" amber, "All
match the recipe" green; with `action`, a tap starts that plan). Inks gain `c1` to `c8`: one colour per thing (a bucket), the same in every chart, light and dark, never red,
amber or green; and `crit` for broken parts (refused requests). Words in the new kinds' lines (and a hero status's
title and line, a figures row's label and line) may put a name in backticks (`` `models-prod` ``): it is drawn
in monospace; nothing else in the words is read. The sample console's Lamps tool has an Energy tab with every kind.

**Health and charts over time** (2026-12-18: the same on every
service; toolkit's overview pages plan 61930a8, example code
`metrics-view.js` in the tidewater-s3 Overview D mockup). Two parts, both optional; older consoles leave the panel
out (the rest of the board draws) and refuse a `charts` page in words.

| Where | Field | Shape | Drawn as |
|---|---|---|---|
| board panel | `kpis` | `title, note?, charts?, charts_title?, button?, button_label?, items[] {key?, label, value?, unit?, tone?, line?, series?, warn?, ink?, metric?}` | the Health section: the title in caps with `note` beside it, then one card per KPI (four a row on a wide screen, one a line on a phone): a big number, a trend line with `warn` dashed amber on the same scale ("where we warn"), one line. With `charts` (a `/v1/pages/` address) every card is a button that opens the charts over time at its own chart (`metric`, else `key`), and a "Charts over time ›" button (`button_label`) sits top right unless `button: false` (the second row) |
| page | kind `charts` | `title, line?, example?, range?, from, to, ranges?[], off_word?, empty?, metrics[] {key, label, unit?, ink?, tone?, warn?, top?, since?, line?, points[[ISO time, number or null]]}, events[] {at, text, line?, tone?, ink?, routine?}` | the big pop-up card (up to 1080 px wide): `<title> · charts over time`, the window ("Dec 17 04:05 → now · `line`"), the range picker, one chart card per metric with min, average, max and latest of the window, then "Events in this window" |

How the charts page is read: the console asks `GET <charts>?range=1h|6h|24h|7d|30d|90d` (24h first; `ranges` lists the
ones the tool offers, in that order) and, after a drag across a chart, `?from=<ISO>&to=<ISO>` (UTC) for the zoomed
window; the tool answers with points for that window and says it back in `from`/`to` (and `range`). A tool keeps
the answer under the 2 MB limit by averaging on long ranges ("longer ranges plot averages": about 300 points a metric
is plenty); the console keeps at most 5,000 points a metric, 24 metrics and 200 events and draws at most 600 points a
chart. Until the zoomed answer comes, the points it already has are drawn; a read that fails keeps the last charts
and says why. `null` is a gap: drawn as a grey band, the cursor reads `off_word` ("the hub was offline", "paused")
or "no reading"; before `since` the band reads "not recorded yet" (never a zero). `warn` is the dashed amber level
(the tool's own setting), `top` a fixed top (100 for a percentage). Min, average, max and latest are read off the
points in the window shown. Events: a dashed line on every chart in their ink or tone (else `c7`) and listed newest
first; `routine` ones (a daily start) only on windows of 24 hours or less, otherwise counted ("90 daily ones shown on
24 hours or less"). One cursor is shared by every chart (mouse, a tap on a touch screen, or the arrow keys on a chart);
a drag zooms every chart ("Custom" lit, Reset zoom). Times follow "Times" below. A `charts` page is not a tab
kind; the same address rules apply (a page under a tab the person may not see is refused). The sample console's
Lamps tool has both on its Energy tab (`/v1/pages/energy/charts`).

**Times** (2026-12-19; 2026-12-21): send a moment
as an ISO time, best in UTC (`2026-12-17T09:05:00Z`), and the console writes it in the zone of the person's browser, one
format everywhere: `Dec 17 09:05` (24-hour clock; the year once it is over 180 days away). On hover it names the viewer's
own zone and UTC: `Dec 17 2026 04:05 EST (your time) · Dec 17 2026 09:05 UTC` (in a UTC zone the one UTC wording says it).
Times are right across the clocks changing (including an hour that repeats or is skipped) and in zones whose offset is
not a whole hour (`GMT+5:45`, `GMT+10:30`, and the half-hour clock change of Lord Howe). An ISO time that names no zone
is read as UTC. A day with no hour is sent as a plain date (`2026-12-17`) and stays that day in every zone; daily chart
points are sent this way. The tablet's big clock, a chart's caption and its cursor name their zone too. This holds for every `at`,
`last_run`, `next_run`, `until`, timeline span and chart point, and for a detail page's fact whose whole `value` is an
ISO time. `at` in an `events` panel also takes short words ("17:46"), drawn as sent. Since 2026-12-24
a full date and time that names its zone inside a tool's own sentence is written the same way:
`Read 2026-12-24 05:21 UTC.` or `2026-12-24T05:21:00Z` reads `Dec 24 00:21` in New York, the exact UTC time on hover. It holds
for a page's `line`, `empty`, status, a row's `line`, `side`, `flag` and facets, facts, history, checks, activity, board
lines, header pills, Now, a Needs you item and a refusal. Never changed: titles of rows, `details`, copy boxes, words in
backticks, commands, a time that is part of a name or a path, a plan's steps and calls, and forms. A time alone ("05:21 UTC") or
with no zone inside a sentence stays as sent: send the whole one.

**Numbers on tiles and charts** (2026-12-17): a number a tool sends is
drawn whatever its size. On stat cards, small tiles, charts and the status bar, a number is grouped with up to two
decimals; one smaller than 0.01 keeps two digits that are not 0 (0.00012); one of 1e15 or more, or below a
millionth, is short (1.5E308) instead of hundreds of digits; -0 is 0. Bars against a limit, ranked bars and the
status bar keep their true shares near the largest number a number can hold. A chart draws at most 240 points in
time (sparklines 160, trend lines 600), evenly spread, first and last kept; the latest reading is the tool's own. A
line chart with readings below 0 draws down to its lowest one, and a bar below 0 hangs down from 0. A `ranked`
panel draws its first 50 rows (the tool sends them in order) and says how many more were not shown. Values sent as
words (a `board` panel's `value`, `figure`, `display`) are shown as sent and may wrap. Cards, rows and series
with the same label all draw.
Since 2026-12-22:

- A number is written the same way everywhere: board panels, meters, list rows, totals, Now and a `figure`, `display` or `corner` sent
  as a number too. They used to show it raw (`0.30000000000000004`, `1e+300`). A fact's number keeps its digits, ungrouped, as it
  may be an account or a port. A number too long for its card is drawn smaller, never broken in two.
- What is sent where a number or a value belongs but is none (`null`, `true`, a list, an object, a blank, or a program's word for it: "NaN",
  "NaN%", "inf", "null", "undefined") is no reading: the card, row, meter or part stays, with a dash, and draws no bar. It used to vanish, and
  the page blamed a console too old to draw it. "None", "n/a" and "∞" are a tool's own words and are shown. A field not sent at
  all still leaves its part out. Where this section says number, words that look like one ("12") are no number.
- A `bars` column with a part that has no reading is drawn without it, and the panel says so. A `ranked` row without `display` shows its value. A
  status `bar` of only zeros names its parts with their 0. A `meter` with a fraction (2.5 of 4) is one plain bar.
- The page itself must still be strict JSON: NaN or Infinity written as bare words makes the whole page unreadable, so send `null`.
- For petabytes send words ("5 PB"): from 1e15 on, a bare number is the short form (5.63E15).

**Right-to-left languages** (2026-12-22): in a browser whose first language is written from right to
left (Arabic, Hebrew, Persian, Urdu and others) the console's pages are mirrored: menu on the right, words from the right edge. A tool
sends nothing for this and is not told. Each text is read in the direction of its own first letter, so a tool may send Arabic, Hebrew or
English words; its numbers, ids and code stay as sent. Charts, meters, code and copy boxes stay left to right. The console's
own words stay English.

**The page's own header pills** (2026-12-16): `head: {needs?, fresh? {text, tone?, details?}}` replaces the
console-wide pills on that page with this page's needs count and a freshness pill in words ("Sizes as of this
morning · checks live"; amber when its tone is attention). With `needs: 0` the pill says "Nothing needs you" only when nothing
on the page needs a look: with a check that does it says "1 needs a look", in amber (2026-12-24).
Since 2026-12-24 the count is a button: it opens this tool's own Needs you items (`/v1/needs`) in a
pop-up card, answered there as on Home. When the tool lists none, the count is plain words, so count in `needs` only what
`/v1/needs` lists or what is on that very page. On a page without `head` the console's own count opens every tool's items.

**One count** (2026-12-24). The menu's badge, Home and the header show one number. For the console team it is the open
Needs you items, and since 2026-12-25 what the console adds itself: a tool that is not answering, a security update for Tidewater, and a month likely over budget (from Costs' `early_warning`, for
somebody who may answer it there). An item of Costs whose id is `budget` or starts with `budget-` stands in for the last one, so it is never there twice. What "Not now" hides is left out of the number everywhere.
Until 2026-12-27 somebody who may only look got each tool's `asks.count` in this number. Only admins reach a tool now, so it is not added any more.

**Needs you first** (2026-12-25; the owner's yes to the drawing). A `summary` page may ask the console to draw Needs you at its top:

| Where | Field | Value | What the console does |
|---|---|---|---|
| `summary` page | `needs_first` | `{clear?}`, also empty | draws this tool's own items at the top of the tab, as Home does: same order, dots, buttons, pop-up card, "Not now" and Undo. The header's "N needs you" is left out on that tab, and so are `head.check` without an `action` (2026-12-25) and the card of `asks` (its `count` still counts) |
| in it | `clear` | a sentence, at most 200 characters | stands after "Nothing needs you.". A longer one is left out |
| board panel | `old_needs` | `true` | the tool's own list of the same things: left out where the page has `needs_first` |

- The items are those of `/v1/needs`; do not send them a second time. Send `clear` only when it is true: not when a check failed or could not be read.
- With something hidden by "Not now" the line reads "1 hidden until tomorrow." in place of `clear`. A tool leaves out what it hides, so the browser in which "Not now" was pressed counts it; another browser shows `clear`.
- While the tool does not answer, the card "<Tool> is not answering" stands there, with the time of the last answer and the old numbers faded under it. With nothing read before, any tool's overview shows the card without the time.
- **Costs** (`costs-1`) sends `needs_first` in its Overview answer, beside `data`. A month over its budget is then a row, with "Got it" in it, and no box; the four numbers follow, then everything else. Who may not press "Got it" keeps the box, under the numbers.
- **An older console** knows neither word and draws the page as before, with the tool's own list. **An older tool** sends neither, and its page looks as before in this console.
- In display mode nothing changes. `web/src/pages/home/tool-needs.test.tsx`.

**Refresh** (2026-12-24; first user the EC2 tool's Overview and Servers): `head` may also carry
`refresh: {label?, source, reading?}`, a button beside the `fresh` pill ("Refresh" when `label` is not sent). For a tool that shows
its last list at once and asks the cloud behind it.

- One press asks for `source` and puts the answer in the page's place: no card, no question, no toast. So `source` answers the same page,
  read anew (`/v1/pages/tab/servers?fresh=1`), with its new time in `fresh`. Only that button is held meanwhile, with a spinner.
- `source` is a `/v1/pages/` address of the same tool. With any other address the button is not drawn.
- A press that fails leaves the page as it was, with one line that says so.
- `reading: true` says that the tool is reading anew by itself: the console asks for the page's usual address every 5 seconds until
  it is not `true`, and holds no button. Unlike `busy`, it does not slow down after a minute, so end it also when the read fails.
- A page in display mode has no header, so no button; `reading` still counts. Older consoles ignore `refresh`.

**A list with nothing in it** (2026-12-24): it shows its `empty` message (under a lone
sentence the console adds what to do next, as before), with no count, search box or filters. A note ("No servers in this region") is never a row: send it as `line` or `empty`, or the page says "1 server".

**Forms, plans and applies** (2026-12-17): a form field needs a `key` and a
`label` in words; a key sent twice keeps the first; a choice is a string, a number, or `{value, label?, short?}` with a
string or number `value` (anything else is left out, and the rest of the form still draws). A required field
holding only spaces, no picks (`choices`), Other… with no words, or left on "Add a new …" with nothing added asks to be filled in; a `number` box must hold a
number ("Enter a number."). Note 2026-12-21: a number box is a plain text box
read the same in every browser language: a dot or a lone decimal comma for decimals ("1.5", "1,5"), thousands marks
only where they can mean one thing ("1,234,567", "1.234,5", "1 000"), digits of other scripts as the same digits; one
mark with three digits after it ("1,500", "1.500") is asked again ("Write 1500, or 1.5 for the decimal ..."), never
guessed; a number the tool sent as its default or setting is taken as it is. The tool always gets a JSON number.
Words are sent without spaces around them; a pick sends the choice's `value` as the tool
gave it (a number stays a number); a `default` that is not one of a `choice`'s choices (without `allow_other`) is
not used. A tool's problem under a key that is no visible field of the form is shown at the top of the form. The
console refuses, with 502 in plain words, a form that is not an object or whose `fields` is not a list, a plan
answer without a `status` in words or (unless `"nothing to do"` or `"refused"`) without a `plan` object, and an apply answer
without a `status` in words; a plan it cannot read is never offered for a confirm. An apply the tool refuses (4xx)
is amber, like a refused plan. A successful plan or apply response with `status: "refused"` also
ends the action. The card shows `message` or, if missing or blank, `result.message` in amber.
The full response stays folded under Details.

**Busy** (2026-12-18; the owner: no second click while a service is already
starting). A `detail` or `list` page, and a list row, may carry `busy`: words ("Resuming, ready in a few minutes"),
`true` (its `status` words are used) or `false` (never busy). Without the field, a `status` whose first word is
starting, resuming, pausing, stopping, restarting, rebooting, changing, modifying or resizing (any letter case) counts as
busy, so a tool that already says "Resuming" or "Changing" works unchanged; a tool sends `busy: false` to opt out. While
a page is busy, its actions (on the page and in its header) are held with a spinner and the line "<words>. These
buttons come back when it settles."; while a row is busy, only its own button is held and its words, with a spinner,
take the place of its status. A plan card opened from a page or row reads it again when it opens and holds its confirm
while that is busy ("<words>. Confirm waits until it settles."). A page with anything busy is read again every 5
seconds for a minute, then every 15 seconds, until nothing on it is busy; then a toast says "<title>: <status>." Older
consoles ignore the field. The tool still refuses a change that is already under way (`status: "refused"`, above):
the console's hold is a courtesy, not the guard.

**An action with a form, opened from a page** (2026-12-18; first user the
Redshift tool's Resize on its warehouse page). An action on a `detail` or `list` page (or a row) may carry `form`
instead of `plan`: the form opens in the card, its answers go to `POST /v1/plan` as `{...submit.plan, fields}`, and
the plan card that follows keeps the action's `undo` line and where it was pressed, so its confirm waits while that
page or row is busy (Busy, above), exactly like an action with a plan. A resize, for example: the warehouse page sends
`{key: "resize", label: "Resize", form: "/v1/forms/resize", undo: "..."}`; the form asks nodes (`number`), node type
(`choice`) and classic (`check`); the plan answer carries the sealed plan, `summary` (size and hourly cost now and
after), `notes` (downtime, dropped connections), `cost` (one sentence with the new rate and the month end against
the cap), `confirm_label` ("Resize to 4 nodes") and, for a long outage, `confirm_name`; a size over the cap is
`status: "refused"` with a `message`. While it resizes the page says so (`busy` or a status starting "Resizing").

**Plan cards** (2026-12-17): beside a sound `plan` the console
reads the other parts as far as they are sound and leaves out the rest: `summary` is a text or a list of lines
(numbers read as their digits), `notes` a list of lines (one text is one note), `cost` and `confirm_label` texts, `title` the
card's title ("Make orders-api?"; without it, the words of the button pressed; since 2026-12-24),
`confirm_name` a text or number with something in it (a blank one asks for no typed name). **A tool that makes no plan before the name
is typed** (2026-12-25) refuses `/v1/plan` with a 4xx (not 404, 409 or 410) and `problems` holding `confirm` alone, its sentence saying what to
type: the card then has an empty box with that sentence, and "Show the plan" sends the same request with `confirm` beside it, as typed. The console
never fills the name in, and a plan with `confirm_name` still asks for it before the change. The plan itself goes
back exactly as sent, however long. A plan or change that comes back after its card was closed never reopens it or
takes the place of the next card's plan; a change still says how it went in a toast. Cancel is held while the change
is made. The console keeps no memory of applies: a second send of the same plan reaches the tool, whose sealed plan
decides.

**A plan that is only shown, and a change that has started** (2026-12-24; first user the Redshift tool). A plan
answer with `apply: null` cannot be done from here (the person may not do it yet, or it is a sample): the card shows it with no confirm
button and no box for a name, so say why in `notes` or `summary`. Any other `apply`, or none, keeps the button. For a change that goes on after
the answer, send `{"status": "started", "message"}`: the card and the toast say "Started" and the message, in blue. "held" with
`result.status` "held" as well is read the same; a bare "held" still means that it waits for another step, in amber. A form's
card, and the plan made from it, has the form's own `title`, not the words of the button; a plan's own `title` still comes first.

**Plain steps and the exact calls** (2026-12-23): a plan answer may also carry `steps`, a list
of plain lines, one per change, with no numbers of their own (the card numbers them), and `details`, a list of lines with the
exact calls in order. With `steps` the card lists them in place of `summary` and keeps `details` under one closed row,
"Technical details", with a Copy button (the indent every line shares is taken off); with `steps` and no `details`, that row
holds `summary`. Without `steps` (or with none that are text) the card shows `summary` whole, as before; `details` beside it (a plan
that comes as a bill) are folded under the same row, unless `summary` holds those lines already (2026-12-24). Nothing in the card scrolls by itself. The cost, the notes, the action's `undo` line and the box for `confirm_name` are
always in view, so a line about deleting, or one that says it cannot be undone, belongs in `notes` or `undo`, never only in
`details`. A tool sends `summary` too, for a console before this. The plan itself goes back exactly as sent.

**A question with cards** (2026-12-25; the owner's yes to the mockup; first user the Redshift tool: its Pause card, and start, tidy, pause
again). A console before this ignores all of it, so send `line`, `summary` and `facts` too. The sample tool's page `pause` shows every state.

| Where | Field | Meaning |
|---|---|---|
| `choice` field | `drawn: "cards"` | each choice is a box with a radio button, its `label` and its `line`. Not with `search` or `allow_other` |
| the same field | `heading` | words over the boxes, such as "Pause it again" (2026-12-26). Without it nothing stands there, as before; `label` is what a screen reader hears |
| a choice in it | `line`, `suggested`, `disabled` | the sentence under it, the mark Suggested, and greyed and not to be picked |
| a choice in it | `with` | the key of another field, drawn inside this box. A new answer there picks the box. It is sent always; the tool reads it only for this pick |
| form | `intro` | the first sentence, in place of `line` |
| form | `can: false` | nothing can be picked: no button to go on |
| form, `detail` page | `note` | `{tone, title, line, links?}`, a coloured note (a form may say `text` for `line`). A link has `label` and `url`, or `go: "level"`: the console's own steps for changing what Tidewater may do, shown only to who can run them. `go: "region"` (2026-12-26): the tool's settings at the row with the key `region`, for the console team, of a tool with settings |
| plan answer | `will[]`, `wont[]`, `undo` | "What will happen", "What will not change" and "To undo", in place of `summary`. `cost`, `notes` and `confirm_name` are drawn as ever, `details` under Technical details. From a form, Cancel is then Back, with the picks as they were; with `apply: null` Back stands beside Close |
| apply's answer | `next` | a second sentence, always shown under `message` |
| apply's answer | `open` | with "done", "started" or "held" twice: one of the tool's own pages (`/v1/pages/...`), shown in the card next. Its buttons stand beside Close; after a change made with one of them the card shows that page again and `message` is the toast. When such a change is refused, Back leads to that page |
| `detail` page | `steps[]` | `{key, label, state, text}`, numbered; `state` is `wait`, `now`, `done`, `bad` or `skip`, `text` the words at the right. With `steps`, also an empty list, the status and the facts are not drawn: `note` says how it goes |
| `detail` page | `running: true` | read again every 2 seconds, in a card and on a tab. Its buttons are not held, as `busy` does |

**Turning something off** (2026-12-24): `warn: true` says that a change turns something off or takes
something away, but is not one to type a name for. On an **action** (a page's, a row's, a board button's `action`, a Needs you
item's, a Remove in `access` or `who`) its button is drawn red; a red button is never also the filled `primary` one. On a **plan answer** the plan card has the red
top line and a red confirm. Each is read on its own, so send both for one change. Only `true` counts. Nothing is typed, and the
plan, the yes and the apply are as for any other plan; `confirm_name` still asks for the name and is red by itself. A check in
the header's pills keeps its status colour. A console before this ignores the flag and draws the button as before.

**Plans AWS bills for** (2026-12-16): a plan answer may carry `cost` (one sentence with the amount, shown first in the
plan card) and `confirm_label` (the confirm button's words, which repeat the amount: "Turn on for $4.80 a month").

**Query** (2026-12-26; first user Tidewater for Amazon Athena). A tab of kind `query`: a box for a text, its price under it before it runs, the answer, the tables beside it.
Any tool may use it. The sample's tab Query shows every state (`sample_query.py`). A console without the kind says it does not know it, and that an update may help (the 501 of section 3).

`GET /v1/pages/KEY` answers `{kind: "query", title, line, text, max_length, label, can?, note?, tables?, saved?, empty?}`:

| Field | Shape | Drawn as |
|---|---|---|
| `text`, `label`, `max_length` | words, words, a number | what the box starts with, the label over it, and the most characters; a longer text is not sent |
| `can` | `false` | Run stays grey, the price is still shown; say why in `note` |
| `note` | `{tone, title, line, button?}` | a card over the page |
| `tables` | `{title, filter?: {key, label, all, value?, choices: [{value, label}]}, rows: [{key, title, line, open}], pager?, empty?}` | the list on the left. A pick reads the page again with `?key=value`, another page with the pager's `ask` (`page` when left out); only `tables` is taken from that answer. `open` is a `detail` page in a pop-up card |
| `saved` | `{title, rows: [{key, title, line, button: {label, text}}]}` | the button puts `text` in the box |
| `empty` | `{title, line, button?}` | in place of everything but `note`, when there is nothing to ask about |

A `button` of `note` and `empty` is `{label}` with one of `tool` (the id of another tool; not drawn when that is not plugged in for the person), `tab` (one of its own) or
`goes` (`level`: the tool's page, where what it may do is changed; or a word of a tool's own page). An action anywhere in the tool with `tab` **and `text`** opens that query tab with the text
in its box ("Ask about this table", "Open in Query").

| Call | In | Out |
|---|---|---|
| `POST /v1/query/check` | `{text}` | `{state, title, value?, line, more?: {line, label, text}, run: {label, on}, mark}`; `state` is `ok`, `wide` (amber), `over` or `refused` (red, never run). `value` is the price in words; `more` a link that puts its `text` in the box; `mark` whatever the tool needs to know that the price was seen (at most 2,000 characters) |
| `POST /v1/query/run` | `{text, mark, once}` | `{id}`: letters, digits, `-` and `_`, at most 128. `once` (32 to 128 letters, digits and `-`) names the press: the same one again gives the same `id` and starts nothing. 409 when the price is not the one seen: the console asks for it again |
| `GET /v1/query/runs/ID?page=` | | `{state, title, line, columns: [words], rows: [[cell]], foot, pager?, buttons?}`; `state` is `running`, `done`, `failed` or `stopped`. At most 1,000 rows in all and 100 in a page; a cell is words, a number or null. Read every 2 seconds while it runs |
| `POST /v1/query/runs/ID/stop` | `{}` | the same; one that was over already answers with its answer |

- The check is asked 400 ms after the last key. An answer for an older text is dropped, and Run is grey until the newest text has its own.
- The text goes in a body, never in an address. The console writes neither the text nor the answer to a log or a file and does not keep them. What is in the box and the id of the last run stay in the browser tab's memory: leaving the page
  stops nothing, coming back shows it again, a reload forgets it.
- `buttons` are actions (`plan` or `form`), or `{key, label, csv: true}`: the console reads every page and makes the file, with an apostrophe before a cell that starts with `=`, `+`, `-` or `@` and is no plain number.
- The console hands the calls on for whoever may see a `query` tab of the tool. **The tool checks everything again at Run**: the text, the limit, the person's role, and that a run is asked for by the person who started it.

## 5. The fixed endpoints

| Endpoint | Used for |
|---|---|
| `GET /v1/plugin.json` | The manifest above, as JSON (also read from a file at install) |
| `GET /v1/status` | `tabs_now`: "Tabs that come and go" below. The Now box: `tone` (ok, attention, broken, idle), one plain line, up to four numbers `{label, value}`; grey because it is not set up: `setup_step` (`docs/tool-steps.md`, "A link to a setup step") |
| `GET /v1/needs?user=` | Items for Home's one Needs you feed: a plain question or title, why now (leave `why` out when the title says it all), and either one action or a **choice list** (2 to 4 choices, each a short label and what happens, the suggested one first and preselected), plus `own_words` (allow a typed answer) and `snooze` (yes or no), and an undo line; technical details only in a folded `details` field (the plain-question format). `button` and `tone`: "A row in Needs you" below |
| `POST /v1/needs/<id>/answer` | The person's pick: `{choice}` or `{own_words}` or `{snooze_until}`; the plug-in acts on it and drops the item |
| `GET /v1/needs` with the console's own header | For Settings, Tell me, every 5 minutes while no page is open, and only of a tool whose manifest has `needs_you` (below, "Tell me") |
| `GET /v1/agents` | Each agent row: status dot, last and next run, one count |
| `GET /v1/pages/<key>`, `GET /v1/forms/<key>` | Section 4 |
| `GET /v1/tags`, `GET /v1/forms/tags?id=<id>` | The tags on the tool's own things, and the form that changes one's (section 4, "Tags from the one list") |
| `POST /v1/pages/<chat>/send` | A chat tab's send (section 4, "Chat"); only for a tab of kind `chat` |
| `POST /v1/files/...`, `PUT /v1/files/upload/part` | The buttons of a `files` page (section 4, "Files") |
| `POST /v1/query/check`, `/v1/query/run`, `/v1/query/runs/ID/stop`, `GET /v1/query/runs/ID` | A `query` page (section 4, "Query"); only for a tab of kind `query` |
| `POST /v1/plan` | A request → the exact list of changes it would make (same shape as today's `Plan`/`Call`) |
| `POST /v1/apply` | Make a plan's changes; returns what was done and a read-back |
| `GET /v1/health` | Up or down, for Operate > Services |
| `GET /v1/settings`, `PUT /v1/settings` | The tool's settings (below), only when its manifest has `settings` |
| `GET /v1/unused` | What the tool knows nobody uses, for Costs (below); 404 when it has no such list. Asked by the console itself only, never for a browser |
| `GET /v1/catalog` | What the tool manages, for Catalog, part by part (below); 404 when it has no such list. Asked by the console itself only, never for a browser |

**What nobody uses** (2026-12-24). The fields are the ones `tidewater_toolkit.unused` checks. About once an
hour, and within 15 seconds of a tool being plugged in or out, the console asks each tool but Costs `GET /v1/unused` and gives the answers, unchanged, to the
tool plugged in as `costs`: `POST /v1/unused` with `{"plugged": [ids], "lists": [{"tool", "name", "list"}]}`, at most 1 MB a call. Both are signed as the console
itself (`sub` "console", `team` true). A tool that did not answer stays in `plugged`, so Costs keeps its last list, and is asked again after 5 minutes; one that
says 404 is left out. Opening a page starts none of this. **"Try again"** (2026-12-25): with `button: {label, does: "lists"}` in the `box` of Costs' `savings` page, an admin can have the console
ask every tool once more, at most every 30 seconds; the browser gets no list, only the page again.
**Also when a tool is turned on or off** (2026-12-24): 3 seconds after `POST /v1/setup/page/save`, `/v1/setup/connect/save`, `/resume`, `/pause` or `/disconnect` was answered (not when
it was refused), so several in a row make one round. After the first three the console then asks that tool alone for its list, every 30 seconds for at most 30 minutes, and makes one more
round when its `state` or `read_at` is another one; at `ok` it stops asking. So answer from what you have kept, and send `never` until the first reading is done. **No route passes either address on**: a list holds every name, whoever asks. No tool is told of another.

**What S3 and Redshift worked out** (2026-12-25). The fields are in the Costs tool's contract, which is public once that tool is. In the same rounds, signed the same way, the console asks the tool
plugged in as `s3` for `GET /v1/grew?days=30` and `?days=90`, and the one plugged in as `redshift` for `GET /v1/week/savings`, and gives each answer, unchanged, to `costs`: `POST /v1/from-tools` with
`{"plugged": [ids], "answers": [{"tool", "name", "answer"}]}`, one answer a call and at most 4 MB. The first call of a round has no answers: it says who is plugged in, and a Costs that answers it with 404 is an older one, so S3 and Redshift are not asked.
A 404 from S3 or Redshift leaves that answer out. No route passes any of these addresses on. A button with `does: "answers"` on Costs' pages is "Try again" above: the same round, then the page anew.
A button with `tool` and `open` leads to that address of that tool, asked for this person: a page in its tabs opens there, `/v1/week` on its Queries tab at the hours, any other as a card. Without that tool in the menu there is no button.
`tests/test_from_tools.py`, `web/src/pages/costs-from-tools.test.tsx`.

**The key for those lists** (2026-12-24). A plain fingerprint in a list (`same_as`) can be tried back to an AWS account's number; one made with a key can't. When
the manifest of the tool plugged in as `costs` says `list_key: true`, the signed note of every `/v1/unused` call, the GETs and the POSTs, has one more field (on a private connection only, below):
`list_key`, 43 letters, digits, `-` and `_`, the same for every tool of a round. No other call has it, and without that line in Costs' manifest none has.
- The toolkit's service does the work: a tool's own code changes nothing. A tool that does not know the field answers as before, and Costs takes both kinds.
- Never keep the key, log it or put it in an answer. It can be another one at the next round: use the one in the call.
- The console makes it once per install, in its state folder (`list-key`, owner-only). Gone or damaged: a new one is made, and the next round replaces every list.
  When it can't be read or saved, no list is asked for and Costs keeps its last ones.
- The sample has no key.
- **The note is signed, not encrypted, so the key goes only where nobody on a network can read it** (2026-12-24): to a tool on this same machine (loopback) or over
  `https` with a checked certificate. The console tells this from the connection it has made, just before it sends, never from the address's name. Any other tool is asked without
  the field and answers as an older one does. With Costs itself on such a connection no tool gets a key that round. A redirect is never followed. Costs' page
  Not in use says it in one sentence, which the console adds to that page's answer as `without_key`; it names only tools the person may open.
- This machine's own network address is not loopback: use `127.0.0.1` or `https` there.

**What each tool manages** (2026-12-24). In the same way and at the same times the console asks each tool but Catalog
`GET /v1/catalog`, then `GET /v1/catalog?after=NEXT` until `next` is null, and gives each part, unchanged, to the tool plugged in as `catalog`:
`POST /v1/catalog` with `{"plugged": [ids], "tool", "name", "round", "last": true or false, "part": {...}}`. A part: `{"from", "state", "words", "read_at", "next",
"things"}`, at most 200 things and 1,000,000 bytes; the call around it is a little larger, so **Catalog must take bodies over 1,000,000 bytes**. `next` is null, a
whole number or a word of at most 1,000 characters, never the same twice.
- `round` is a new word each time a tool's list starts from the beginning. Catalog replaces a tool's old list only when the part with `last` true is in.
- 409 from a tool, or another `read_at` than the part before, starts that tool's list over, at most twice a round.
- A tool that fails halfway is left there and asked again after 5 minutes; it stays in `plugged`. The others go on. 404 on the first part: no list, not in `plugged`.
- When a round has no part to give, Catalog gets `{"plugged": [ids]}` alone, so it learns that the last tool with a list was unplugged.
- A refusal of Catalog's (4xx, not 404) ends that one tool's list for the round. 404, a 5xx or no answer ends the round. The log never repeats Catalog's reason.

Refusals and failures (2026-12-17): a refusal is 400, 401, 403, 404, 409, 422
or 429 with `{message, problems?}`; the person reads "<tool name>: <message>" (amber), and `problems` beside the
fields. A `message` that is only the `problems` again ("subnet: it is full") is not said twice: where the reasons stand by their fields the top
line counts them, elsewhere they are said without their keys (2026-12-24). With no `message` the console says it in plain words (for example "it has no such page") and puts the code
under Details. Anything else (5xx, or another code) is a failure on the tool's side (red): the person reads the tool's own
sentence when it sent one ("<tool name>: AWS refused this: the tool's role is missing the permission ..."), else "<tool
name>: something went wrong on its side; try again in a minute", with what it did send (at most 500 characters) and the
code under Details.
Note 2026-12-23: **a tool's own sentence on a failure.** Until this note a 5xx always read as the
general line. Now `message` is shown when a person can read it: plain words on one line, two words at least, at most 500 characters
(longer is cut with dots). A traceback, a library's own error (`KeyError`, "An error occurred (AccessDenied) when calling ..."), a
proxy's error, a web page, JSON and a bare "502 Bad Gateway" are not, and keep the general line. A redirect (3xx) and a 401 keep the
console's words. It is drawn as letters, never as markup. After a change, a message or an answer the "look again" sentence follows it.
An apply answered `"failed"` with such a `message` shows it too, in place of "The cloud refused this change ...". **No refusal has a green
tick:** `{"status": "refused", "message"}` in a 200 answer to a settings save or a question is the same as a 422; "held" is amber; a
setup step answered `"done"` with an `error` in its view counts as `"partly-done"`. `tests/test_refusals.py`,
`web/src/pages/refusals.test.tsx`, `web/e2e/tests/refusals.spec.ts`.
Note 2026-12-22: in a tool's `message` and `problems` the console shows "[hidden]" in place of
its own signed person header, a token it holds, and anything with a secret's shape or under a secret's name (`password=...`,
`"token": "..."`, `Authorization: ...`, a web token, an access key ID). A tool should not put such things in its words; if it
or a proxy in front of it does, a person still does not read them.
Note 2026-12-17: "another code" includes a redirect (3xx), which the
console never follows: a save answered with one is a failure, never shown as saved. A refusal or failure whose body
is not JSON (a proxy's error page, a bare "Not Found") is read by its code the same way (plain words, the code under
Details); only a 2xx answer must be JSON. `tests/test_contract.py` checks the console against a stub tool written
from this section, 3 and 8b.
Note 2026-12-17: a tool's **401** means it did not accept the console's
signed call (its token or the console's clock does not match), never that the person must sign in again: the
person reads "<tool name>: it did not accept the console's signed call (its token or clock may not match the
console's)" (red, a failure, the console's 502), the tool's words under Details. Passed on as 401 it sent a
signed-in person back to sign in, round and round. Other limits on every call: the timeout (5 seconds, a chat send
its own) is for the **whole call** (connecting, the headers and the whole answer), so a tool that trickles its answer
is cut off on time ("it took too long to answer"); an answer that says its length and stops short is "it did not
answer"; at most 2 MB is read; a 2xx answer must be strict JSON (no NaN or Infinity, nesting Python can read), else
"it sent an answer the console cannot read" (Services, for the team, says "it did not answer with JSON"). What a browser sends is checked the same way before any tool sees it: at most 1 MB
(413 "That is too much to send at once"), on every console route, and strict JSON (422).
Note 2026-12-17: every answer of the console's own that is not a success is
`{"error": "<plain words>"}`, with `details` (the code, a tool's own words) and `fields` when there are any:
an address it does not have (404), a method an address does not take (405, `Allow` kept) and a request it cannot
read (422, never quoting what was sent) too, where FastAPI's own `{"detail": ...}` read "Something went wrong."
A browser that opens such an address itself (a GET asking for HTML, outside `/api/`, `/v1/`, `/sample-tool/`)
gets a small "Not here" page with a link to the console. A file under `/app/assets/` that is not part of this
build is a 404, never the app's page (a tab opened before an update now says "This page could not be loaded ...
Reload"). A 2xx answer to a chat send, a settings read or a settings save that is not a JSON object is the
console's 502 in words (a send: "look at the chat before you send again"; a save: "open its settings again to see
what was saved"; a read: as not answering, nothing can be saved); an agents answer that is not a list names the
tool, as a Now line does. In the browser: a failure with no words of the console's own (a proxy's error page in
front of it) reads by its code (502/503 "not answering just now (it may be restarting)", 504 "took too long", 404,
403, 413, 429; any other one sentence), the code under Details; a 2xx that is not JSON is never taken as done; a
read gives up after 60 seconds and a change after 11 minutes ("The change may still go through: look again before
you redo it"); a failed chat send reads the chat again.
Note 2026-12-19: a page, form, charts view or Peek still waiting after 5 seconds
says "<tool name> is slow to answer" in a plain card. When the call fails or runs out of time (30 seconds for a page or
form) the card gives the reason with a Try again button, and the reason stays while the tool is asked again, also on
the pages read again on their own (Home, an agent's page). Until an agent's page has been read, nothing is said about
its steps or runs.
Note 2026-12-19: a tool's Settings and its questions card have Try again too; a
tool that did not answer for its questions is said to be so, never "nothing to answer" (since 2026-12-25 a tool too slow for
its first `/v1/needs`, `/v1/status` or `/v1/agents` counts as still starting for 30 seconds from the first ask). A plan still being worked out
after 5 seconds shows the slow card. A change (apply) that runs out of time adds "The change may still go through: look
again before you redo it". A plan or a change is never sent again by Try again.
Note 2026-12-19: **how much is drawn.** A page draws at most 10,000 parts (cards, checks,
facts, list entries; a board panel or a chart counts as 20), 5,000 readings a series and 500 chat lines (the newest), 500
form fields and 5,000 choices a field; past that the rest is left out and the page says "This page is too long to show
whole. Part of what the tool sent is left out." The rows of a `list` page do not count (they show a screen at a time). A
plan shows 500 notes and counts the rest. A form in a pop-up card is cleaned as a page is; words that are no words, odd
rows, `quick_keys` and `vary` are left out. On Home a card that cannot be drawn says so in its own place. The 30-second
check of the tools holds a request for at most 1 second: a known tool that has not answered by then keeps its last
state until its answer or its time-out comes in. An agent's `key` that is not text is passed over.
`tests/test_misbehave.py`, `web/src/pages/misbehave.test.tsx`, `web/e2e/tests/misbehave.spec.ts`.
Note 2026-12-22: **what the person is told to do.** When a page, form or plan runs out of time, is not
answered, is over 2 MB or cannot be read, the console's answer carries `next` beside `error`: one sentence on what to try, shown under
the reason and on the tool's card on Home. An apply, a chat send or an answer to a question that ends in one of these ways never says
"try again" but "The change may still go through: look again before you redo it" (or the same for a message or an answer), unless the tool
refused the connection. So answer an apply shortly and in strict JSON: what was done is only known from that answer. **One text** is drawn up to
5,000 characters (a chat message or a line of a log 50,000), then cut with dots, and the page says it is too long to show whole. Keys, addresses,
a form's starting values and a fact with `copy` are never cut. `tests/test_slow_plugin.py`, `web/src/pages/slow-plugin.test.tsx`,
`web/e2e/tests/slow-plugin.spec.ts`.
Note 2026-12-22: the same holds when the tool answers an apply, a chat send or an answer to a question
with a **failure of its own** (a 5xx, a redirect, any code that is no refusal): it had the change and may have made part of it, so the person reads
"<tool name>: something went wrong on its side. The change may still go through: look again before you redo it." (or the same for a message or an
answer), its words and the code under Details, and the page behind is read again. A read and a plan keep "try again in a minute"; a settings save leaves it off
(it has its own "It is not known whether this was saved"). A refusal (429 "it is busy" included) still means nothing was done. So a tool that
did nothing answers a refusal, not a 5xx. `tests/test_slow_plugin.py`.
Note 2026-12-19: **starting, restarting, gone.** No request waits more than 1 second
for a check of the tools, also on the console's first check and when a registration file comes, changes or goes. A tool
asked for the first time that has not answered by then is `starting` (a fourth state in `registered`, beside `ok`,
`down` and `refused`): no menu entry yet, "Starting" on Services. A tool that does not answer is asked again in the
background every 5 seconds while the console is in use, one call at a time, so one that starts late or restarts is back soon.
`/api/v1/plugins` has `waiting`, how many registered tools have never answered, for everyone; which ones, only the team
sees. In the browser: the list is read again every 10 seconds while a tool is quiet; an address of a tool waited for says
"<tool> has not answered yet" and opens by itself; Home names the tools waited for; a page that could not be read is asked
for again every 15 seconds without Try again; a removed tool's page says "Not here". A call to a tool that is not there
answers 404 "This tool is not plugged in just now. It may still be starting, or it was removed." `tests/test_slow_start.py`,
`web/src/pages/slow-start.test.tsx`, `web/e2e/tests/slow-start.spec.ts`.
Note 2026-12-22: **down across a console restart.** The console keeps each tool's last good manifest in a
folder of its own (`TIDEWATER_CONSOLE_MANIFESTS_DIR`, default `~/.cache/tidewater-console/manifests/`, one owner-only file a tool;
an empty value keeps none; never in sample mode). A tool that does not answer when the console starts is then `down` with its menu
entry and "Not answering", as if the console had never stopped, where it had no menu entry before. The kept manifest is used only with
the same registration (address, manifest address, token file) it was read through, and is checked again by the rules of the console
that reads it. It goes when the tool answers with a manifest that breaks a rule and when the tool is unplugged. A tool has nothing to do
for this. `tests/test_slow_start.py`.
Note 2026-12-21: **a record that is not there.** `?open=<row key>` with no such row
reads the list once more, then says "Not in this list" over it. A card, linked page or run whose address answers 404 or 410
says "Not here any more" with the tool's own `message`, if it sent one, and a way back; a tool should answer a removed record so,
never with an empty page or a 5xx. `web/src/pages/not-found.test.tsx`, `web/e2e/tests/not-found.spec.ts`.
Note 2026-12-20: **the line between the browser and the console.** A read that is dropped is asked once
more after 1 second, then the page gives the reason; a plan or a change is never sent again by itself, also not when the
browser was offline and is back. A change whose answer was lost says it may still have gone through, so a tool should make
applying the same plan twice harmless or refuse it. `web/src/pages/slow-network.test.tsx`, `web/e2e/tests/slow-network.spec.ts`.

Note 2026-12-22: **the console itself goes away while a page is open.** One line over the page and any open card
says so (`web/src/shell/AwayBar.tsx`), for the console only: a tool that is away keeps its own words. Once the console answers, everything on the page
is read again at once, so a tool gets a burst of reads after a console restart; no plan or change is ever sent again. New page code reloads
with `ReloadButton`, never `window.location.reload()` on a press. `web/src/shell/away-bar.test.tsx`, `web/e2e/tests/console-stops.spec.ts`, where
`stopConsole` and `startConsole` (`kit.ts`) really stop and start the server.

Note 2026-12-22: **a computer that slept, and a change sent twice by the browser.** After a sleep, or 90 seconds out of
sight, every read on the page is asked again once, so a tool may get a burst of reads as people open their laptops. A change under way when the computer
slept gets 30 more seconds for its answer. A browser repeats a change by itself when the line is cut before the answer; the console passes one press
(`X-Tidewater-Once`, set by the page) to the tool once and gives the repeat the same answer for two minutes. The command line and other callers
do not send the header, and a restarted console forgets, so a tool should still make applying the same plan twice harmless or refuse it.
New page code that goes by the clock uses `useWakes`. `web/src/lib/wake.ts`, `tidewater_console/once.py`, `tests/test_once.py`,
`web/src/lib/wake.test.tsx`, `web/e2e/tests/tab-resume.spec.ts`.

Note 2026-12-22: **cards inside a page.** A card with a read of its own (Home's Now, Needs you and each
tool's numbers, the list of tools, the agents on Services) says "Loading …", after 5 seconds that it still waits, and on a failure the
reason with its own Try again; the reason stays while it is asked again. A chart range that fails keeps the last charts under the
reason. New cards use `CardWaiting` and `CardFailed` with `useFailure` (`web/src/components/blocks/tool-read.tsx`).
`web/src/pages/loading-states.test.tsx`, `web/e2e/tests/slow-network.spec.ts`.
Note 2026-12-22: **Try again.** One button, `TryAgain` in the same file, is behind every one of
them: one press is one request to the tool, a press while it is asked does nothing, the keyboard keeps its place, and a second failure is
said. New cards never draw their own. `web/src/components/blocks/try-again.test.tsx`, `web/e2e/tests/error-retry.spec.ts`.
Note 2026-12-21: **a tool's settings save whose answer was lost.** The console reads the settings again and
compares them with what it sent (a `needs_aws` setting may show under `waiting` instead), says saved, not saved or not known,
and looks again before the next Save. So a tool should answer `GET` with the values as they were sent, and send a `base`.
`web/src/lib/lost.ts`, `web/src/pages/offline-edges.test.tsx`, `web/e2e/tests/offline-edges.spec.ts`.
Note 2026-12-20: **how much goes in.** An address (path and query, as sent) is at most 8,000
characters, on every console route (414, in words, before any tool is asked). A body over 1 MB is read to its end and thrown
away (up to 25 MB or 10 seconds) before the 413, so the browser gets the reason. A tool gets a body as UTF-8 with no
spaces, no larger than the browser sent it; a tool with a lower cap answers 413 (or 414, 431), which reads "that is more than it takes at
once; make it shorter" unless it sends words of its own. In the browser: a change over 1 MB is not sent; a search box takes
200 characters; a paste of more than 100,000 characters into any other box is kept out, and one that a box with a limit cuts says so.
`tests/test_huge_input.py`, `web/src/lib/limits.test.tsx`, `web/e2e/tests/huge-input.spec.ts`.
Note 2026-12-22: **how many at once.** The console has at most 100 requests at work at the same time, at most 20
of them with a body, and at most 200 open connections. One more is answered 429 with `Retry-After` and "The console is busy. Try again in
a minute." before its body is read and before any tool is asked: nothing was changed, so it can be sent again. A body has 60 seconds to
arrive whole (then 408), a request head 20 seconds (then the connection is closed). `/healthz` is always answered. A tool sees none of
this; it still gets at most what the console lets through. `tidewater_console/held.py`, `server.py`, `tests/test_many_requests.py`.
Note 2026-12-21: **what a paste brings along.** Before pasted or dropped text reaches a box it is tidied:
line breaks are `\n`, every kind of space is a plain one, unseen characters are left out (joiners inside other scripts and
emoji stay), and an accent written apart joins its letter (not in a search). A one-line box also loses the spaces at the ends and takes line breaks and tabs
as a space; a `list` box takes a tab as a new line. What was typed, and a tool's own starting values, are not
touched, and a tool still checks what it gets: a name with a space or a dash of another kind arrives as pasted, so say which
character does not fit when refusing it. A `confirm_name` is still matched letter for letter (a paste of it, tidied, counts) and sent
back exactly as the tool gave it. `web/src/lib/paste.ts`, `web/e2e/tests/paste-edges.spec.ts`, `tests/test_paste_edges.py`.
Note 2026-12-20: **Back, Forward, reload and two open tabs.** Every address is a page of its own: an
open form, card or plan goes with the page it was opened on. What was typed in a form, a chat box, a question or a settings card is
kept in that tab's memory until it is sent or cancelled, and is there again when the form is opened again; a reload or a closed
tab drops it, so the browser asks first (also while a change is on its way). A form is read again while it is open: what
the person changed stays, every other field follows the tool, so send the values as they are now in `default`. A change sent
is never offered again; one whose page was left says how it went in a toast. A settings section saved elsewhere since its
card opened is not overwritten: the card shows what is there, keeps what was changed, and asks for a second Save. With `base`
the tool catches it too (409); without it only the console's last read does. `web/src/lib/drafts.ts`,
`web/src/pages/back-forward.test.tsx`, `web/e2e/tests/back-forward.spec.ts`.
Note 2026-12-22: **what is wrong, by the field.** A problem named by a field's key is shown
under that field, a `check` too, and the first one as drawn gets the keyboard; it goes once the person changes that
field, so name every wrong field at once and name it again if it is still wrong. A `pairs` row with a value and no key is
asked about by the console and never sent. A second press while a plan, an apply, an answer or a save is on its way is
not sent. `web/src/lib/once.ts`, `web/src/pages/form-validation.test.tsx`, `web/e2e/tests/form-validation.spec.ts`.
Note 2026-12-22: **the place on a page and its picks.** Back, Forward and a reload bring
back how far down the page one was, the pick of a `hero` range, a `ranked` switch and `bars` switches, and the rows "Show more"
opened; the same page opened from the menu starts at its top with your `range` and `pick`. Picks are kept by the panel's `key`, so keep
that the same between answers and different for each panel of a page; a pick you no longer offer falls back to yours. Kept
for that browser tab only, without anything typed. `web/src/lib/places.ts`, `web/e2e/tests/back-button.spec.ts`.
Note 2026-12-21: **two tabs.** Signing out in one tab sends the other tabs of the same
browser to the signed-out page at once. A save on Tags, Naming, Updates or a tool's Settings reads that settings page again in
the other tabs at once; a card open there keeps what was typed and, when the rule or values it edits changed, is refused plainly
and asks for a second Save. A sample person picked in one tab makes the other tabs read who is signed in again and load afresh
if it changed. Browser-only choices (theme, hidden agents in the menu, Home's layout, table sorts) follow through storage
events; changes to different entries or cards in two tabs are both kept. `web/src/lib/tabs.ts`, `web/src/pages/two-tabs.test.tsx`,
`web/e2e/tests/two-tabs.spec.ts`.
Note 2026-12-22: **a question that changes under its id.** Best: give a question that asks something
else a new `id`, so an answer to the old one meets 404 or 410. For a tool that keeps the id (one settings question whose target moves), the console
protects the person itself: each item in the feed carries the console's mark of what it asks (`seen`: the title, each choice's key, label and
`what`, the action, `undo` and `own_words`; not `why`, `details`, `snooze` or which choice is suggested, so "waiting for 12 minutes" may
count up). The web app sends the mark back with the answer; the console then reads `GET /v1/needs` once more just before, and when the question's
mark is another one answers 409 "this question changed while you had it open, so your answer was not sent. Read it again, then answer." and sends
nothing; when the question is gone, 410. The card then shows the new question with its suggested choice marked again. So an answer costs one more
read of `/v1/needs`, and the mark never reaches the tool. It cannot see a change in the moment between that read and the answer; only a new id closes that.
An answer sent with no mark (the command line, an older page) goes on as before. `tests/test_needs.py`, `web/src/pages/needs-coverage.test.tsx`.
Note 2026-12-22: **two people at once.** *Settings:* send a `base` and refuse a stale save with 409. For a tool
that sends none, the console makes one itself (starting `console:`, from the values and `waiting`, not `status`), reads `GET /v1/settings` again just
before the save and refuses with 409 when they changed; that mark is never sent to the tool, and saves to one tool go one at a time.
It cannot see a change made outside the console between that read and the save, so a `base` of your own is still better. *Plans:*
only the tool can know that a plan no longer holds. At apply, compare what the plan was made from with what is there, and answer
409 (or 404, 410 when the thing is gone) with a `message` that says what changed, having changed nothing. The console then takes
the confirm away, reads the page behind again and offers "Make a new plan", which sends the same request to `/v1/plan`. A 422
keeps the plan and its confirm. An apply that worked is told to the other tabs of that browser, which read your pages again at once; another
computer sees it at its next read. `tests/test_many_tabs.py`, `web/src/pages/many-tabs.test.tsx`, `web/e2e/tests/many-tabs.spec.ts`.
Note 2026-12-17: every console route that takes a body reads it one way
(`limits.read_json`): a body that is not marked `application/json` (or a `+json` type) is 415 "Send the request
as JSON (Content-Type: application/json)." (an empty body is read as nothing, so "Send a JSON object."); at most
1 MB (413); strict JSON (422; Settings > Tags and Naming keep 400 "Send the rules/patterns as JSON."): no NaN or
Infinity, nothing nested past 500 levels, no half letters, no byte order mark, UTF-8 only. That now includes Tags
and Naming, which used Python's own reader (NaN and half letters taken) and
read a body they could not read as `{}` ("that tool cannot be installed"). Sign-in comes first (401, 403 for a
viewer, 404 for a tool or install that is not there), then the body. Tag rules: a key that is not text, a rule that
is not "required" or "suggested" (missing still means required) and help that is not plain words (controls, tabs,
line separators, turning marks) are refused by field.
Note 2026-12-17: a manifest whose `contract` is not `v1` is refused for
that alone (one reason on Operate > Services); the rest is not checked. Status and agent answers: `line` is one
line of text (at most 300 characters shown), Now `numbers` are `{label, value}` with value a number or short
text, an agent's `count` a number or short text, `last_run`/`next_run` ISO times; other shapes are left out. An agent without `last_run` counts as "not run yet" on Home (2026-12-25). The
console reads every registered tool's manifest at once every 30 seconds (when asked); `tests/test_health.py`.
Note 2026-12-17: **Live parts.** Needs you, Now and the agent rows ask
every tool at once (up to 50), each read on its own, so one read takes about the slowest tool's time (at most the
deadline) and Home's three reads do not wait on each other. A status with neither a `line` nor a number reads
"<tool> sent no Now line." In the browser: a Now read that fails after a good one keeps the lines and says what time
they are from, and the top bar's Now dot turns amber (it stayed green); the agent page says when the tool or agent
list could not be read (it said the agent was not reported); Running now is any running run (Peek only when the run
has `peek`); Activity draws the latest 50 runs and counts the rest; Peek draws the last 500 log lines and counts the
earlier ones, leaves out a log `at` that is not a time, and says "Could not be read just now: this is what it said
last." while a read fails. `tests/test_live_parts.py`, `web/src/pages/live-page-coverage.test.tsx`.
Note 2026-12-23: **`setup_step`**, the id of one of the tool's own setup steps, may stand on a page, on a
button in place of `plan` or `form`, on a Needs you item and in `/v1/status`. The shape is in `docs/tool-steps.md`, "A link to a setup step".
Note 2026-12-25: **A row in Needs you.** Home shows each item as one row: its `title`, its `why` on one line, and one button. The button opens the item in a pop-up card with
everything else it has; an item with only a `setup_step` keeps that button. **An item may lead to a page of its tool** (same day): `action: {label, page: "/v1/pages/..."}`, with no `plan` or
`form` (those go first). The address is checked as a tab's own (at most 200 characters, never out of the tool), and the button opens that page; beside choices it stands above them in the pop-up card. Who may not open the
tab the page belongs to sees the item without the button. An item the console cannot read is left out, with one line in its log: the tool and the item's `kind`, once until the console restarts. Two optional fields, for any item:

| Field | Value | What the row does |
|---|---|---|
| `button` | words, at most 40 characters | the action itself ("Make it bigger"). Not sent, longer or no text: "Open" |
| `tone` | `broken` or `attention` | how serious it is: `broken` is red and stands above every `attention`, which is amber. Not sent or another word: `attention`. Within each the tools keep their order |

Costs' item of a month over its budget may have `month_over: {expected, budget, by}`, two amounts in words and `aws` or `days`. With `aws` the row says "AWS expects $668. Your budget is $600."; with `days`, the tool's own `why`.

"Not now" stands in the row only when the item has `snooze: true` or a choice with the key `later`. It hides the item at once, with Undo. The answer (`snooze_until` a day ahead, else
`{choice: "later"}`) is sent only when the Undo has gone, about 8 seconds later, as no tool can take one back; a page closed before that sends nothing, and the item is there again. Neither field is
part of what `seen` marks. `tests/test_needs.py`, `web/src/pages/home/needs-first.test.tsx`.

Note 2026-12-17: **Needs you.** An item needs an `id` (text, at most 200
characters) and a `title` (words), and something to answer it with: choices (`key` and `label`; at most four are
shown, each key once), an `action` (key, label, and a plan or a form; or a label and a page) or `own_words: true`; an item with none of
these is left out. `why`, `undo` and each choice's `what` are one line of words; `own_words` and `snooze` count only
when `true`; `details` is text (2000 characters shown); other fields are not passed on; an id twice in one tool's
list shows once; at most 50 items per tool. A question that is **no longer open** (answered already, by this person
or another, withdrawn, or past its time) answers `POST .../answer` with **410** (or 404), with a `message` in plain
words if it has one ("This question expired."); the person reads it in a note and the question leaves the feed.
A tool drops an expired question from `GET /v1/needs` by its own clock. The console sends a tool exactly one
well-formed answer: a choice key (text), own words (trimmed, at most 2000 characters) or `snooze_until` (an ISO
date and time), else 422 before any tool sees it. The reply is `{status, message?, until?}` (words; `message` is
shown to the person), or a plan answer with `status: "plan"` and a `plan` object; anything else is "sent a reply
the console cannot read". Other refusals as above: 403, 409 (the feed is read again) and 422 in amber with the
reason; `tests/test_needs.py`.

Note 2026-12-20: **zoom and large text.** Every page works at 200% browser zoom and with the
reader's own text size up to twice the usual (on a phone about a third larger). A tool has nothing to do. A long number (over nine
characters) is drawn smaller below 1536 px, so send "1.2M" where the exact figure does not matter.

Note 2026-12-17: how a tool reads the person header. Refuse a value
that is not plain ASCII before comparing signatures (constant-time compare of other letters fails); after the
signature, require `aud` equal to its own id, `sub` a non-empty string, `name` a string, `roles` a list of
strings, `iat` and `exp` whole numbers with `iat - 5 <= now < exp` and `exp - iat <= 120`. The console builds
the header itself for every call; nothing a browser sends (its own header, cookie, bearer, forwarding headers) is
passed to a tool. `sample.read_person` is a reader written this way.

Note 2026-12-24: **the header's `team` claim.** The signed payload has one more field, `team`: `true` when the person holds
the console's team role (`TIDEWATER_CONSOLE_TEAM_ROLE`, whatever it is called; the owner's own sign-in holds it), else `false`. A tool whose own
setting names no roles for changes (an empty `change_roles`) lets only these change things: a person with `team` true or, when the claim
is not there at all (an older console), a person with the role `edw_admin`, the default team role of such a console. Take only a real `true`;
any other value is no. A tool that does not know the claim ignores it, as it must any field it does not know.

Note 2026-12-27: **a tool is told of admins only.** An AWS group for admins opens the console with every tool (`docs/sign-in.md`). So whoever a tool gets a note for is an admin: `roles` is exactly `["admin"]` and `team` is `true`. A tool refuses every other
note, reads too.
A console from before 2026-12-26 sent `viewer` and `editor` too; a tool that refuses them asks for `tidewater-console-tools (>= 5)` (section 8b).

Note 2026-12-24: **the note.** The header is `X-Tidewater-Person: v1.<payload>.<signature>`, HMAC-SHA256 with the tool's own
token, two minutes; the payload is exactly these seven fields, for every tool (a `/v1/unused` call can have `list_key`, above;
the S3 tool can get `short_name`, below):

```json
{"sub": "u-ana", "name": "Ana", "roles": ["admin"], "team": true, "aud": "s3", "iat": 1798128000, "exp": 1798128120}
```

| Field | What it is |
|---|---|
| `sub` | the person's ID: text, never empty |
| `name` | their name: text, to show only, never to decide by |
| `roles` | a list with **exactly one** word, `"admin"` |
| `team` | `true` |
| `aud` | the tool's own id. Another id: refuse, also when the signature is right |
| `iat`, `exp` | whole seconds, `exp` = `iat` + 120 |
| `short_name` | to the S3 tool only, and only when AWS sent the person's username: the part of it before any `@`. It starts the name suggested for a personal bucket. Never to decide by |

- **The tool checks this on every call.** When in doubt, refuse: no role, two roles, another word, or `team` that is not `true` is no admin.
- It is worked out afresh for every call. Do not keep it: the next call may not come.
- **`tool_roles` is gone** (2026-12-27): Costs was told each person's role in every other tool. A Costs that still looks for it hides the things of
  every other tool, so it is updated together with the console.
- A console from before this note sends its own role names (`edw_admin`, `reader`) and `team`. In sample mode the made-up
  people still have those older names.

Note 2026-12-22: **what reaches a tool, and what does not.** A call goes to the
registration's `base_url` and nowhere else: a redirect is never followed, nothing in a manifest, a page or a browser's
address can name another host, and a proxy from the environment is not used. The address is always under `/v1/`,
printable ASCII, with no empty part, `.`, `..`, backslash or `#`; what a browser typed after `/pages/` arrives as
escaped names (`%40`, `%3F`), and a name with a control character or a backslash is refused with 400. The headers are
`Host`, `Accept`, `Accept-Encoding`, `User-Agent`, `X-Tidewater-Person`, on a page `X-Tidewater-Draws`, on a piece of a file
`X-Tidewater-Sha256` and, with a body, `Content-Type` and
`Content-Length`; none of the tool's own headers (a cookie, a redirect, CORS) reach the browser, only its JSON.
A tab's address is compared as letters: `/v1/pages/caf%C3%A9` and "café" are one page. A chat tab whose source has a
query is sent to `<path>/send?<query>`. A Needs you item whose id is `.`, `..` or holds a control character or a
backslash is left out. In the web app a form address is held to the same rule as a page address.
Not covered by the console: a browser sends the console's sign-in cookie to any port of the console's own host
name, so a tool the browser can open under that name sees it; see the decision notes.

Identity: the console calls a plug-in with a short-lived signed header naming the person and
their roles (the console's sign-in stays the only sign-in). A plug-in standing alone uses its
own simple sign-in or none (lab use).

### Settings (2026-12-15, the owner: "each plugin should have a setting section where the tool is setup")

A tool describes its setup in its manifest (`settings`) and keeps the values itself. The console draws one page per
tool under **Settings** (console team only; beside Tags), a card per section with the current values, and edits a
section in a pop-up card. Shared things (Tags, sign-in) stay in the console's own Settings, never in a tool's.
Older consoles ignore `settings`; a console that speaks it refuses a manifest whose description breaks a rule
(plain reasons on Operate > Services).

`settings`: `{line?, sections: [{key, label, line?, fields: [...]}]}`, at most 12 sections, 40 fields each, 120 in
all; field keys are unique across all sections (the values are one flat object).

| Field part | Kinds | Meaning |
|---|---|---|
| `key`, `label`, `kind` | all | `kind` is `text`, `choice`, `toggle`, `list` or `number`; another word is a newer tool's (section 3, note 2026-12-19). `label` is at most 120 characters (60 before 2026-12-23: an older console refuses a tool with a longer one) |
| `default` | all | used when the tool sends no value; must itself fit the field. Shown as a "Default" mark when the value is the default |
| `help` | all | one plain line under the label |
| `needs_aws: true` | all | changing it changes something in the cloud (marked "Asks you first"). The tool **never applies such a change itself**: it keeps the wanted value, shows a `waiting` line, and asks in Needs you (its own item, with the plan) before it changes anything |
| `asks_line` | all, with `needs_aws` | the line under "Asks you first" for this setting, in place of the usual one ("Saving here doesn't change AWS yet. The change waits under Needs you. Once you agree to it there, Tidewater still asks before it changes each bucket."): for a setting that is not about single buckets. Plain words, at most 300 characters; a console that does not know it shows the usual line |
| `placeholder` | text, number | grey words in an empty box |
| `max_length` | text | at most this many characters (default 2000) |
| `choices` | choice (required), list | `[{value, label}]` or plain strings; a `list` with choices is "pick several", without is one item per line. A choice list over 12 is searchable |
| `min`, `max`, `step`, `unit` | number | bounds and a unit shown after the value ("80%", "7 days") |

Values: `text` a string, `choice` one of the values (or empty), `toggle` true or false, `list` a list of distinct
strings (each at most 200 characters, at most 100), `number` a number within the bounds.

`GET /v1/settings` answers `{values: {key: value}, base?, waiting?: {key: line}, status?: [{label, tone, line,
details?}]}`: `base` is a fingerprint of what was read (any string); `waiting` the line for a needs_aws setting that
waits for a yes; `status` up to 8 lines shown on top of the page (for example "The tool's role is behind its
features: the setup preview adds 2 permissions"): status, not actions. A value that does not fit its field is shown
as its default, with a plain warning. `sections`, in the shape of the manifest's, takes the place of the manifest's sections on the page and in the
check of a save (2026-12-28): the manifest is open to anybody who reaches the port, so names of groups or roles belong here. Send it
in the answer to `PUT` too. Sections that break a rule are not used, and the manifest's are shown.

`PUT /v1/settings` takes one section at a time: `{section, values: {key: value}, base?}`, only that section's
fields. The console checks it against the description first (refusing anything else, 422 with problems per field)
and never retries it. The tool checks it again, saves it straight away and answers like GET, plus an optional
`message` (shown as the save's toast); 422 `{message, problems: {key: words}}` shows its words on the fields; 409 when
someone else saved since `base` (the person reads it again). Console routes: `GET`/`PUT
/api/v1/plugins/<id>/settings` (team only, signed as for every call).

Note 2026-12-17: a 422 problem the tool names by a key that is not a
field of the saved section is still shown, at the foot of the card after the tool's sentence; nothing a tool
says is dropped. Where that sentence is only the `problems` again, the foot says just the reasons no field shows, without their keys (2026-12-24).

**Which shape is drawn (2026-12-25).** `GET /v1/settings/page` has four shapes, and the console goes by the shape, not by the tool's name: `screen` (cards: "A tool's own
settings screen") is drawn before the others, then `kind: "settings"` ("A settings page the tool sends"), then rows changed by a plan ("Settings as rows"; the manifest says `settings_page: true`), then `settings`
rows of a tool that says none of these (the next paragraph). A tool sends one;
beside `screen` the other parts are not drawn. A new tool should send `kind: "settings"`.

**A settings page the tool answers itself (2026-12-25).** For a tool without `settings` in its manifest the console asks `GET /v1/settings/page` (`?again=1` after
"Check again"); a tool that answers 404 keeps what it had. The answer: `{state: on|paused|left|off|another-way, wrong: null|{title, line, button}, settings: [{key, label,
value, line, why, button?: {label, plan, not_now?}}]}`. Drawn: the rows `level` ("Name. What it means.") and `account_id`, and each row
with a `button`, whose `plan` goes to `POST /v1/plan` as it is; `not_now` makes it grey. Any other row is left out.

Console route: `GET /api/v1/plugins/<id>/settings/page` (team only). The sample's EC2 (`sample_ec2.py`) answers it; `?example=empty` and `?example=wrong` on the page's address show the other states.

**Managing some or all of what is there (2026-12-28)**: two cards in the tool's settings, and the pages under `/settings/tools/<id>/manage`. The console asks `GET /v1/manage-many` (the cards), `/list`, `/notes`, `/plan/<plan>`,
`/plan/<plan>/left-out` and `/run`; it sends `POST /check`, `/form`, `/plan`, `/plan/<plan>/leave-out`, `/run` and `/run/again`, and `PUT /later`.
With `check: {may, running}` the card has a button "Look again" that sends `POST /check` (the tool looks in AWS now and answers the cards). `state: "view"` says the tool may only look: the console then shows one line that says what to change first, and no cards. What is chosen goes as `{ids}` or `{all: {q}, except}`, at most 1,000 names in each; the tool searches and pages
every list. Only the plan's `run` and `later` change anything. An ended run may also say `left_out: {total, groups}`, the same shape as in the plan (2026-12-29): the result then counts them in its title. `GET /notes?q=&page=` (2026-12-29) is the table "Buckets to know about", at `/settings/tools/<id>/manage/notes` and as the last card of an ended run: `{state, all, total, page, pages, from, to, rows: [{bucket, region, managed, reason, alone?}], file}`, `file` as in section 4 with `whole: true`. The cards' `notes` is how many rows it has; above 0, Settings leads to it. A tool that has no `/notes` and sends no `notes` gets neither. The answers are written out in `docs/manage-many.md` of `tidewater-s3`, the first user. A tool without these, or one that can't do it now, refuses `GET /v1/manage-many`, and the cards are not shown.
Console route: `/api/v1/plugins/<id>/manage-many...` (team only). The ticks of a list the tool pages are a shared part: `web/src/lib/pick-across.ts` and `components/blocks/pick-across.tsx`.

**Steps somebody does outside the console (2026-12-25)**, at `/settings/tools/<id>/queries`: `GET /v1/setup/queries?warehouse=` answers `{state, title, pill: {label, tone}, line,
warehouse: {value, name}, note: {tone, title, line}, steps: [{key, title, line, text, buttons}], buttons, more: {value, name, line}}`. `text` is shown to copy. A button has a `label`,
may be `primary`, and has one of: `copy` (a text), `url` (AWS's own console only), `card` (`{title, intro, text, buttons}`: a text to send), `call` (only
`POST /v1/setup/queries` with `{warehouse}`: the check, which answers the same screen and changes nothing in AWS), `plan` (the plan card), `opens` (the `source` of one of the tool's tabs) or
`goes` (a screen of the console, such as `settings`; more in `web/src/lib/tool-places.ts`). **A button the console cannot follow is not drawn.** Console route:
`GET, POST /api/v1/plugins/<id>/setup/queries` (team only). A tool without it answers 404, and the page says so. Sample: `?example=done|paused|wrong|none`.
`open` (2026-12-26), beside `steps`: the same as a page of the tool's with `aws_steps`, drawn in place of `steps` when it can be read; the buttons under the title stay.

**Why is it slow today, and the queries that took longest (2026-12-25)**, at `/p/<id>/<tab>/slow` and `/slow/queries`, for a tool with a tab whose source is `/v1/pages/queries`. All words, and what each person
sees, are the tool's. `GET /v1/slow?fresh=1&warehouse=` answers `{state, title, pill: {label, tone}, warehouse: {name, line}, answer: {tone, title, line}, checks: [{key, title, status: yes|no|unknown, pill,
value, unit, line}], helps: {title, rows: [{key, title, line, price, suggested, pill, button}], line}, missing: [line], longest: {title, rows, closed, line, button}, hours: {title, rows: [{hour, run, wait}], legend:
{wait, run}, line}, buttons, note: {tone, title, line, buttons}}`; a part that is null is not drawn, and `note` says why there is no answer. `GET /v1/slow/queries?search=&show=&page=` answers `{state: list|closed|empty|...,
title, summary, heading, rows, filters: [{key, label, count}], show, empty: {title, line}, pager: {page, previous, next, previous_label, next_label, line}, placeholder, legend, buttons, note}`; the tool searches and
pages. A row: `{id, who, when, why, took, pill, wait_seconds, run_seconds, said, button}`. `GET /v1/slow/queries/ID`: `{state, title, facts: [{label, value}], why, tip, text: {title, text, line}, buttons}`. A button has
one of `plan`, `form`, `url` (AWS's own console only), `card` (a text to change and copy; nothing is sent) or `opens` (these addresses, `/v1/setup/queries`, or a tab's `source`); any other is not drawn. With `disabled: true` it needs none of them: it is
drawn grey and does nothing, and the row's `line` says why. `helps` is drawn in every state, so what is on can keep its Undo also when nothing is slow. Console
routes: `GET /api/v1/plugins/<id>/slow[/queries[/ID]]`, for who sees that tab. A tool without it answers 404, and its Queries tab is as before. Sample: `?example=heavy|tidy|calm|empty|wrong|paused|unread`.
On any `board`, a button whose `open` is `/v1/slow` leads to this page, for a line on the Overview while something is slow; somebody without the Queries tab gets the line and no button. The console does not
ask `/v1/slow` for it. Since 2026-12-25 a Needs you item (`action: {label, page: "/v1/slow"}`) and a search task (`opens: {page: "/v1/slow"}`) may lead there too, with the same rule on the tab; its list and
one query may not. An older console leaves such an item and such a task out: send the item only to a console that knows it, or with `choices` beside it. `?example=` in the console's address goes on to `/v1/pages/overview` of such a tool.

**Busy and empty hours in a usual week (2026-12-25)**, on that same tab after its ranked list (last on a page without one), and hour by hour at `/p/<id>/<tab>/week/hours`. All words are the tool's.
`GET /v1/week?warehouse=` answers `{state: week|empty|blind|none|..., title, warehouse, note: {tone, title, line, buttons}, headline, line, days: [7 names], hours: [24 names], cells, legend: [{state, mark, label}], hint, range,
link: {label, opens}, empty: {title, line}, helps: {title, rows: [{key, title, line, price, suggested, button}]}, about: {title, line}}`. A cell: `{day: 0-6, hour: 0-23, state: idle|little|busy|wait|unread, mark, said, title, line, heads,
rows, foot, button}`; `said` is what a screen reader hears, and an hour that is not sent or has a state the console does not know is drawn as not known. `GET /v1/week/hours?search=&show=&page=` answers `{title, warehouse, note, heading,
columns, rows: [{id, day, time, pill, line, cost, button}], filters, show, placeholder, empty: {title, line, button}, pager, buttons}`; the tool searches and pages, and the three stay in the console's address.
A button has `opens` (these two addresses, `/v1/setup/queries`, or a tab's `source`) or `card`: `{title, line, pill, facts, heads, rows, parts: [{title, lines}], choices, foot, buttons}`. A choice is `{value, label, line, suggested, disabled}` with
`form` (that question opens; the query in its address goes along) or `settings: {section, values, rule: true}`: Settings opens with that section filled in and nothing saved. When the person presses Save there, the
`PUT /v1/settings` carries `"rule": true` beside `section`, `values` and `base`; a save opened by hand never does, and the console takes no other value. The pick is not in the address, so no link can fill in settings.
Console routes: `GET /api/v1/plugins/<id>/week[/hours]`, for who sees that tab. A tool without it answers 404 and nothing is drawn; nor with the state `none`. Sample: `?example=serverless|empty|wrong`.

### A settings page the tool sends (2026-12-25)

For settings that are more than fields: switches that show a plan first, a list the tool searches, a connection that can be wrong. The
manifest says `settings_page: true`; the tool's name is then under **Settings**, for the console team only. With `settings` too, this page stands
under those sections. An older console passes the mark over. A tool without the mark is still asked once when somebody opens its settings address.

`GET /v1/settings/page?q=&page=&fresh=1` answers `{kind: "settings", title, line?, pill?: {text, tone}, ...}` with these parts, each left out when not sent:

| Part | What it is |
|---|---|
| `wrong` | `{title, line?, button?}`, a red box on top. A button with `source` ("Check again") reads the page anew, with `fresh=1` |
| `empty` | `{title, line?, button?}`: nothing is connected yet |
| `connection` | `[{label, value}]` |
| `settings` | `[{key, label, line?, why?, button?}]`; `why` says why it cannot be changed here |
| `apps` | a list: `{line?, rows, q, page, pages, matched, total, note?, empty?, button?}`. **The tool searches and pages it** and sends one page of rows; the search box shows when there is more than one page |
| `stored` | `{rows, empty?}` |
| `not_yet` | one plain line at the foot: what cannot be done from here yet |
| `titles` | other headings: `{connection, settings, apps, stored}`. Without them: AWS connection, Settings, Your apps, Stored prompts and answers |

A row is `{key, title, line?, region?, tone?, open?, button?}`; `open` is a detail page's address. A `button` is `{label, form}` or `{label, plan: {action, fields}}`, as
anywhere (section 6), with `not_now` (the reason) when it is grey. Nothing on this page changes anything without a plan and a yes.
Console route: `GET /api/v1/plugins/<id>/settings-page` (team only; it hands on `q`, `page`, `fresh`, and in a sample `example`).

### A page without a tab (2026-12-25)

First user Tidewater Bedrock's Your apps, one app and A cheaper model. An answer that is too much for a pop-up card is a page of its own, wherever its button stands:
a `list` with `long`, and a `detail` with both `board` and `head`. From such a page, any `detail` with a `board` is the next page; a smaller answer is a card on top.
A `detail` whose panels are all of the kind `cards` (as "Find the cause" on a change) stays a card.

- **Its address** in the console is a tab's with `/at/` and the tool's address behind it: `/p/bedrock/overview/at/app/support-search`. A link, a reload and Back keep it, with
  its search and page. The menu shows the tab it was opened from, or the tool's first. An address that is a tab's own leads to that tab.
- **Back** is the page before. Opened by a link it is the page's link with the key `back`, or the tab.
- **Facts, links and actions** stand under the panels. With a `compare` panel the facts are left out: they say the same for an older console.
- **Notes** are boxes in their tone, with or without a button.

| Where | Field | Shape | What the console does |
|---|---|---|---|
| board panel | `compare` | `{title?, columns: [{title, line?}] (two), rows: [{label, values: [a, b]}], line?}` | two things side by side, the second one marked. An empty value is an empty place. Not two: left out |
| `bars` column | `likely` | `true` | a day still to come: paler, and "likely" before its amount for a screen reader. Without a `legend` the console writes "So far" and "Likely" |
| `bars` view | `mark` | `{value, label?}` | a dashed line across at that value |
| `figures` panel | `search` | `{key, value?, placeholder?}` | a search box; the page is asked again with `key` in its address, from the first page of its `pager`. No box in a card |
| `figures` row | `note` | text | a short word where the button would be ("Shown") |
| `list` page | `none` | `{title, line?, looked?, more?}` | with no rows and no search: this in place of the list's card, with the page's first button in it ("Tabs that come and go" above) |
| row | `meter.tone` | a tone | the bar's colour: amber or red |
| form | `suggested`, `now` | `{<field>: amount, label, line?}`, `{spent, likely?, at_least?}` | the suggestion or "My own amount" over that field, and a sentence that says whether a warning would come at once |

An older console leaves these out and opens the pages as cards. The sample console shows all but the last under Lamps, Energy, "What each room uses" (`tidewater_console/sample_rooms.py`).

### Tabs that come and go (2026-12-26)

A tool with nothing in it yet shows **one page, its list, and no row of tabs**. All its tabs are there once there is something, without a reload. For every tool; all optional.

1. The manifest lists **every** tab, as always, and says `tabs_change: true`.
2. `GET /v1/status` says which tabs show now: **`tabs_now`, a list of tab keys**. Send it every time, all the keys once there is something.
3. The list page (and any other page that knows) sends the same `tabs_now`. Then the tabs come with that answer, at once; without it, within a minute.

Nothing there yet:

```json
GET /v1/plugin.json      {"contract": "v1", "id": "kiln", "tabs_change": true, "tabs": [{"key": "overview", ...}, {"key": "pots", ...}, {"key": "costs", ...}], ...}
GET /v1/status           {"tone": "idle", "line": "No pots yet.", "tabs_now": ["pots"]}
GET /v1/pages/pots       {"kind": "list", "title": "Pots", "rows": [], "tabs_now": ["pots"],
                          "actions": [{"key": "new", "label": "New pot", "form": "/v1/forms/new", "primary": true}],
                          "none": {"title": "No pots yet",
                                   "line": "A pot is made of clay and holds things. The smallest costs $2.00.",
                                   "looked": {"line": "Looked in account ending 6666, US East (N. Virginia), at 16:31.",
                                              "button": {"label": "Look again", "open": "/v1/pages/pots?fresh=1", "in_place": true}},
                                   "more": [{"label": "Look in another region", "open": "/v1/pages/pots/regions"}]}}
```

After the first pot, the status and the page: `"tabs_now": ["overview", "pots", "costs"]`.

- **One tab shown**: no row of tabs, and the menu entry opens that page. The order is the manifest's, whatever the order in `tabs_now`.
- **An old address of a hidden tab**, or of a page under it, opens the first tab that shows, without what stood behind the `?`.
- **The search, Home, Needs you and permissions follow the same list.** A task or a Needs you button that leads to a hidden tab is left out, `home.lead` on one claims nothing, and
  the console answers 404 "No such page." for its page and for any page under its address. So put the pages that are needed while there is nothing (making the first one, choosing a region) under the
  address of the tab that shows (`/v1/pages/pots/new`), or under no tab. Forms, plans and `request_types` are not touched. An admin gets the tabs that show.
- **Not known is not none.** If the account could not be read, leave `tabs_now` out: the console keeps what it was told last. The same when the status takes over 2 seconds or fails. Told nothing since
  it started, it shows every tab. An empty list, or one without any key of the manifest, counts as not said; an unknown key is passed over.
- The status is asked for the signed-in person, but `tabs_now` is one answer for everybody: it is about the tool, not about who asks. The console keeps it for 5 seconds.
- **Older consoles** ignore all of it and show every tab, so a hidden tab's page still has to answer. **Older tools** say nothing and keep all their tabs.

**The empty list page** is a `list` page with `rows: []` and `none`:

| Field | Shape | What the console does |
|---|---|---|
| `none.title`, `none.line` | text; send two sentences: what the thing is, then what it costs or how to start | the card, with the page's first button (`primary`, else the first of `actions`) in it |
| `none.looked` | `{line, button?}` | the last line of the card: where the tool really looked and when. Never send it when AWS could not be read; say that in `title` instead |
| `none.more` | up to three buttons, each `{label, open}`, `{label, action}` or `{label, go: "region"}` (2026-12-26: "Look in another region") | small links under the card. Any button of a page or a panel may send `go: "region"`; an older console draws none |

An older console draws `title`, `line` and the first button.

### Small parts of a page (2026-12-25)

An older console passes each of these over.

- **A bar under a value**: `meter: {value, of, tone?}` on a list's cell or on a fact. Without both numbers no bar is drawn.
- **Cards under a list**: a `board` row of only `cards` panels stands under the list; any other row stays above it.
- **A period for the whole page**: `period`, `periods` and `period_words` (`{week: "Last 7 days"}`). A press asks for the same page with `?period=`; it is kept in the address.
- **A tab's old keys**: `was: [key]` on a tab in the manifest. An address with an old key leads to the tab.
- **The tool's words after a change**: `message` beside `status: "done"` is shown in place of "Read back after the change: as planned.", with its line breaks. One word is not.

### A tool's own settings screen, and which one to manage (2026-12-25)

Both are optional; a tool that sends neither has its settings page as above. They are for an admin of the tool, and it checks that itself too.

- **`GET /v1/settings/page`** may answer `{screen: {title, state, pill: {label, tone}, note, cards}}`. The cards take the place of the page's head; the
  tool's other settings stay under them. A row has `label`, `line`, and may have `tone` and one `button`. A button has one of: `call` (only the ones the console knows:
  `/v1/setup/only-account`, `/v1/settings/page`, resume), `opens` (one of the tool's pages), `card` (choices, then what will happen), or `goes` (`setup`,
  `which-warehouse`, `groups-and-roles`, `change-level`, `turn-off`). **A button the console has no answer to is not drawn**, so a tool may be newer. Once the page is drawn it is
  asked again with `check=1`: the tool may then ask AWS once whether it still accepts this computer.
- **`GET /v1/setup/warehouse`** (`region`, `search`, `state`, `page`, `fresh=1`) answers one page of the list: `state` is `list`, `empty`, `wrong` or `reading`
  (`poll: true`: asked again every 2 seconds). The tool searches and pages, so the list may hold thousands. **`POST`** takes `{region, warehouse}`; `null` finishes
  without one. `open` (2026-12-26, with any `state` but `list`): a page of the tool's with `aws_steps`, drawn under the reason. The seven steps end here when the settings screen says none is picked yet (a row with `goes: which-warehouse` and the tone `attention`).

### Tell me (2026-12-25)

A message by email, Slack or Teams when something new needs somebody. Off until an admin set it up; until then no tool is asked.

- **The manifest** says that a tool can be asked while no page is open: `needs_you: {asks_aws, every_minutes?, kinds: [{key, name, one?, many?}]}`. `kinds` fills the list
  "What is worth a message"; `one` and `many` are the words of a message ("Costs: 2 likely over budget"). `asks_aws: true` needs `every_minutes` (60 to 10080), and the console
  asks no more often. The page names each such tool near the switch, by its name in the menu, with its rhythm ("Amazon EC2 reads AWS about once an hour"). `idle_check: false` (EC2) leaves out the sentence on what its check for idle servers costs. A part that can't be used is
  left out; the tool stays plugged in.
- **The call** is `GET /v1/needs`, without a query, with `X-Tidewater-Person: v1-needs.<payload>.<signature>`: signed with the tool's token over `v1-needs.<payload>`, the payload
  `{aud, exp, iat, sub: "console"}` and nothing else. It names no person and no role, and opens this one address.
- **The answer**: `{items: [{id, kind?, title, why}], asked_aws, read_at}`. An `id` is told once. Without a known `kind` it counts as "Something else needs you". `title` and `why`
  go into a message only when an admin picked that; a web address in them, or in a name or a kind's words, is written as "(link removed)". `asked_aws: true` against the manifest's word: the console then asks once a day.

### The Weekly summary (2026-12-25)

The page `/week`, opened from a card on Home and in no menu. It reads what tools send already, for this person only, and asks nobody for more:

| Part | From | Without it |
|---|---|---|
| Still needs somebody | `/v1/needs` of every tool, counted as on Home | "At least" while a tool does not answer |
| What broke, and was fixed | each tool that keeps it, below | "At least"; "Not known" when nothing was seen |
| What cost more | the tool `costs`: `days` of its overview, the last 7 counted days against the 7 before, for each tool. Never a new reading | "Not known" when the last counted day is over 4 days old, or 14 days in a row are not there |
| What was changed, and by whom | the tool `cloudtrail`: `/v1/pages/changes?day=168` in pages, and its `week` (`by`: `people`, `programs` and `unclear`, each with `changes` and `top`; `complete`); the list takes `by=`. Without `week`: one number, and "Who changed most" of its overview | "Not known" |
| What was changed in Catalog | the tool `catalog`: `/v1/pages/week?q=&show=&page=` (contract catalog-1, "The week"): `total`, `line`, `filters`, `rows`, `names`, `note`. It is added to the number and has a row and a list of its own. A row with `by_person` false is nobody's change; with `names` false no person is named. A `note` (columns known for a part of the week) makes the number "At least" | 404, an older Catalog: as if it were not there. Any other failure: "At least", and the amber box. With CloudTrail not known: "At least" so many, in Catalog |

**What broke** is asked of the tools the console knows (`KEEPS` in `web/src/pages/week/use-week.ts`):

| Tool | What is asked | Read as |
|---|---|---|
| `glue` | the file `/v1/pages/work/runs/csv?days=7` | A failed run opens a problem, the first run after it with the result "Fine" ends it |
| `ec2` | the file `/v1/pages/csv/broke?days=7`: Name, ID, Region, What broke, Why, Broke (UTC), Works again (UTC), State ("Still broken", "Works again", "Removed"), First seen (UTC) | `since` beside the text: from when on it is noted. Null: "Not known". Within the 7 days, or a `read_at` over a day old: "At least" |
| `bedrock`, `redshift`, `s3` | `/v1/pages/broke`: `{kind: "broke", by?, first?, unread, items: [{id, thing, what, why, region?, start, start_or_before?, end, end_or_before?, page?}]}` | At most 2,000 items are read. A `page` that is one thing of a list (`/v1/pages/buckets/NAME`) opens that list with its card. With `by: "time"` (Redshift, S3), `first` is from when on it is all known: within the 7 days "At least", null "Not known". `unread` makes it "At least" too. A `start` or `end` that is a day ("2026-12-21") is shown without a clock time. `end` null: still broken. The console passes it on at `/api/v1/plugins/<id>/broke`, only these fields |

**A tool that is off is not asked** (2026-12-25), nor named as one that did not answer: one with a page of its own when it says it is off, any other when its first summary page names a `setup_step` or says that it "can't connect to AWS"
(`line` or `empty`), as on its card on Home. That page is read again every minute, so the tool is asked once it is on. A tool whose first page cannot be read is asked, and said when it does not answer.

A 404 means an older tool, a 409 one that is not turned on. Each, and every other tool that can break (all but Costs, CloudTrail and the Catalog), makes the number "At least". Any other failure names the tool in the amber box.

**Since when** (`/v1/needs`): an item may have `since`, a day or a time with its zone, and `since_or_before: true` when it may be earlier. Without them the card says "Not known". A time of exactly
00:00:00 UTC is shown as a day. It is no part of the question's mark, so a changed `since` doesn't refuse an answer.

### Settings as rows (2026-12-25)

For settings where each change is a plan of its own. A tool with `settings_page: true` in its manifest answers, for its admins:

- `GET /v1/settings/page`: `{title, line?, pill?: {text, tone}, wrong?: {title, line?, button?}, empty?: {title, line?}, parts?: [{key, title, line?}], settings: [row], not_yet?}`.
  Each part is a card with the rows that name it; without `parts` a row's `card` is the heading of its card. `wrong` is a red box; its button asks the same address again
  with `?again=1`. `not_yet` is one plain line on what is not there yet.
- `GET /v1/settings/<key>`, for a row's `open`: `{title, line?, note?, on?, total?, rows: [row]}`, shown in the page's place with a way back.

A row is `{key, part?, card?, label, value?, display?, line?, about?, why?, open?, button?: {label, plan, not_now?}, ask?}`. The button sends `plan` to `/v1/plan`, and only the
person's yes goes to `/v1/apply`; then the page is read again. `not_now` makes the button grey and says why; `why` says why a row has no button. `display` is the value in words, at
the right. `ask` is `{title, line?, field: {key, label, value?}, button?}`: a small window asks for a value first, which goes into the plan as `fields.<key>`; a 422 with a problem for
that key brings the window back with what was typed. Beside `settings` in the manifest the rows stand under its sections; alone they are the page. Without the word the console never
asks for them. Console route: `GET /api/v1/plugins/<id>/settings-rows/<key>` (that tool's admins only).

### The tool's page and its setup in seven steps (2026-12-24)

Every tool has one page of its own in the console, before it is installed, while it is off, and once it is on. The console is set up once, by itself, and
asks nothing about AWS. Each tool is then turned on from its own page, in any order; one left half-way holds up no other. The mockup the owner approved:
`tool-page.html`, states #1 to #15.

**The console draws every screen and keeps the person's place. The tool sends its words and answers five calls.** To take part, a tool puts one key in its
manifest, beside `tabs`:

```json
"setup_page": true
```

and answers these, under `/v1/setup/page`, JSON in and out, each with the signed header of the person who asks:

| Route | In | Out | Asked when |
|---|---|---|---|
| `GET /v1/setup/page` | | the words and where the tool stands (below) | its page is opened, and at each step. **From memory or disk, never from AWS**, within 2 seconds |
| `POST /v1/setup/page/file` | `{level, region, address, return_key, change, answers?}`; `answers`: only for a level with `asks` (below) | `{text}` | "Download the setup file" |
| `POST /v1/setup/page/parse` | `{value}` | `{account, region, stack, level?}` | the person is back from AWS. Reads the value only; no call to AWS |
| `POST /v1/setup/page/test` | `{value, level, account?}`; `account`: the number entered in the first setup, only to a tool that lists the step `turn-on` | `{checks: [{ok, title, sentence, exact?}], try?: [{title, text}]}` | "Connect", "Test again". **The only call that may reach AWS**; the console waits 30 seconds |
| `POST /v1/setup/page/save` | `{value, level, account?}`, as above | `{saved: true}` | right after a test with no `ok: false`. From here on `GET` says `on: true` |

A refusal is a 4xx with `{"error": "<one plain sentence>"}`, shown as it is. All five refuse anyone but the console team; the console itself lets only its owner run
the steps. `POST /v1/setup/connect/where` and `/disconnect` stay as they are (`docs/tool-steps.md`): Settings > AWS connection uses them.

**What `GET /v1/setup/page` sends** (made-up EC2 example; every text is plain words, no markup, no address):

```json
{
  "on": false,
  "name": "Amazon EC2",
  "things": "servers",
  "shows": "Your servers, what they cost, what is open to the internet and what sits idle.",
  "does": {
    "can": [{"title": "See your servers and what they cost", "text": "In every region of the account."}],
    "cannot": [{"title": "See your AWS password", "text": "You type it only on AWS’s page."}],
    "made": [{"what": "A role that only Tidewater uses", "name": "tidewater-ec2", "cost": "Free"}],
    "monthly": "Nothing",
    "undo": "To undo it, delete the stack tidewater-ec2 in AWS. Your servers keep running.",
    "rules": "the exact rules, as text"
  },
  "levels": [
    {"value": "look", "title": "View", "text": "See servers and costs. It can change nothing.", "allows": "The role can only look."},
    {"value": "basic", "title": "Operate", "text": "Everything above, plus start and stop.", "allows": "The role can look, and start and stop your servers.", "suggested": true}
  ],
  "region": {"question": "Which region should hold Tidewater’s role?", "lead": "AWS keeps the setup in one region. Tidewater still sees your servers in every region."},
  "stack": "tidewater-ec2",
  "file": "tidewater-ec2-setup.json"
}
```

| Key | Rule |
|---|---|
| `on` | true once a connection is saved, also one saved by an older version or through the older setup, and while the tool is off for now. False again after a disconnect |
| `name` | the page's title and "Turn on ...", at most 40 characters |
| `things` | what the tool manages, one or two words after "your": "What may Tidewater do with your **servers**?", at most 30 |
| `shows` | "What shows here once it is on", at most 300 |
| `does` | step 1. `can` and `cannot`: 1 to 8 lines each; a `text` may be "" when the title says it all (2026-12-28). `made`: 1 to 8, `name` optional. `monthly`: what AWS charges a month for what is made ("Nothing", "About $1"), at most 120 characters (60 before 2026-12-28). `rules`: at most 60,000 characters, optional |
| `levels` | step 2, 1 to 6. `value`: `^[a-z][a-z0-9-]{0,39}$`. `allows`: what AWS itself allows with it, said without softening. At most one `suggested`, picked at first. `title` is View, Operate or Manage, as in every tool (2026-12-27). With one level (Costs, which only reads) step 2 shows it with nothing to pick, and the tool has no "Change what it may do" (2026-12-24) |
| `levels[].list`, `lead`, `end` | optional (2026-12-26): what the level may do as a list, `[{"name": "Servers", "text": "one line, may be empty"}]`, 1 to 12, with the sentence above it (`lead`, else `text`) and under it (`end`). Send the levels from the least to the most, each with everything before it. Keep `text`: an older console shows only that |
| `levels[].asks` | optional (2026-12-27): the few answers this level needs ("A level that asks for answers", below) |
| `levels[].cost` | optional (2026-12-27): what this level costs, one line ("Cost: about $1 a month."). It stands under the level while it is picked |
| `never`, `aws` | optional (2026-12-26): "What Tidewater never does", 1 to 8 of the same `{name, text}`; and "What does AWS itself allow?", up to 6 paragraphs, folded away. With `aws` a level's `allows` is not shown beside it. Both count in what a person agrees to |
| `region` | step 4, both optional: the console has general words |
| `stack`, `file` | the CloudFormation stack's name, and the setup file's: `^tidewater-[a-z0-9-]{1,60}[.](json|yaml)$` |
| `level`, `account`, `region_now` | **only with `on: true`**: what it may do now (a `value` above), the account's 12 digits, the region of its stack |
| `makes` | optional, `true` (2026-12-26): the tool offers the tick "Also let it make a warehouse", and its `file` takes `make`. Said on or off. The console shows the tick by this word, never by the tool's name. A new tool with a tick uses `asks` |
| `make` | only with `on: true` (2026-12-26, a tool that says `makes`): `true` while AWS lets it make a warehouse |
| `answers_now` | only with `on: true`, optional: what the level it has now was answered with, by key. Only an admin gets to see it |
| `last` | only with `on: true`, optional (2026-12-26): `{"open": "/v1/pages/..."}`, the tool's own last step. The console opens that page right after the tool is connected from its own page. Leave it out once there is nothing left to ask |

A line's `title` is at most 120 characters, every other text 400. Unknown keys are ignored. An answer that breaks a rule is not half drawn: the page says that the tool
sent its setup in a way this console cannot read, and turns nothing on.

**The steps, and who does what.** Since 2026-12-26 the pages are the first setup's own (what it may do, Check your choice, Let Tidewater manage it, the account, it is on), without its list of
steps. The console still counts seven steps on the server; 1 and 2 are one page, and so are 3 and 4, so a setup left half-way before goes on at the page that has its answers.

| Step | The person | The tool |
|---|---|---|
| 1, 2 What it may do | picks a level, "Next: check your choices" | `does`, `levels` |
| 3, 4 Check your choices | sees the level, the region and, when another tool is on, its account; "Confirm and set up" | `region` |
| 5 On AWS | "Let Tidewater manage" and the tool's name: opens AWS, downloads the file and uploads it there: the console makes AWS's address from `stack` and the region | `file` |
| 6 Check the account | says yes to the account that AWS's link names (from `parse`); only that yes lets the console call `test`. A pasted value needs the account's twelve digits typed beside it, and one that does not match is dropped and its account not shown. With the number entered in the first setup, nothing is asked | `parse` |
| 7 Connected | sees the checks | `test`, then `save` |

- **The setup file** (`file`): a CloudFormation template with every answer inside it as a default, so the person changes nothing on AWS. It holds this computer's
  public certificate and never a key. Its output **`FinishInTidewater`** is `<address>/setup/aws?key=<return_key>&from=<value>`, both parts URL-encoded; a second output
  **`ConnectionValue`** holds `<value>` alone, for the paste box. `address` and `return_key` come with the call: use them as sent. A new `return_key` means that an
  earlier file no longer leads back.
- **The value** is the tool's own text, at most 600 printable characters with no space. It says where the role is and is **never a key or a secret**. The console keeps it until step 7
  and hands it back to `parse`, `test` and `save`; it never reads it, and refuses anything shaped like an access key.
- **`parse`** gives what the value says, `level` too when the value carries it; that one then wins over the person's pick, as it is what AWS made.

**"Also let it make a warehouse" (2026-12-26).** A tick beside the levels, for a tool whose page says `makes: true`, and off until somebody ticks it. The console sends `make: true|false` with `file`
(and to no other tool); `test` and `save` read it from the value, which then has `:make` in it. A file asked for with the tick that does not hold `:make` is not handed out: that Redshift is too old, and the page
says so. "Check your choices" says under the level whether it may make one. `tidewater_console/tool_steps/make_tick.py`.

**A level that asks for answers (2026-12-26).** Some tools must know a little more than the level, such as the folders they may read. A level may carry `asks`, at most 5 fields; they show
under that level once it is picked, wherever a level is picked: in the first setup, for a tool that is added later, and for a change. A `toggle` is how a tool offers an extra tick:

```json
{"value": "full", "title": "Everything", "text": "Also remove servers.", "allows": "The role can remove the servers you name.",
 "asks": [
   {"key": "names", "kind": "list", "label": "Servers it may remove", "line": "Their names, one on each line.", "placeholder": "test-*", "required": true, "max": 20},
   {"key": "backup", "kind": "toggle", "label": "Make a backup first", "line": "Before a server is removed. AWS charges for the space."}]}
```

| Key | Rule |
|---|---|
| `key` | `^[a-z][a-z0-9_]{0,39}$`, each once in a level. Levels that ask the same use the same key: what was typed for one is then there for the other |
| `kind` | `list`: a text box, one on each line. `toggle`: a tick box |
| `label`, `line` | both needed, at most 120 and 400 characters. `line` stands under the field |
| `required` | true or false, false without it. A list needs at least one line, a tick box its tick. A list that is not required says "(optional)" |
| `placeholder`, `max` | for a list, both optional. `max`: how many lines, 1 to 50, 20 without it |

- **`answers`** comes with `file`: `{"names": ["test-*"], "backup": true}`, one entry for every field that level asks for (`[]` or `false` when left empty). Lines come without spaces around them and each
  once. The console looks only at how many and how long they are, and refuses anything shaped like an access key. **What an answer means is the tool's to check, each time**: it goes into a setup file.
- **An answer that can't be used**: 422 with `{"error": "...", "problems": {"names": "Write the start of a name before the star."}}`. The person is back where the level is picked, with each sentence at its field and
  the answers still there. Send whole sentences. A 422 that names none of the asked keys is shown on the page about AWS like any other refusal.
- **Kept with the person's place** on the console's side: "Finish later" keeps the answers that were sent with Next, and "Check your choices" shows them. Other answers make a new `return_key`, as another level does.
- **"Change what it may do"** starts with `answers_now`, and is there for a tool with one level too when that level asks. Without `answers_now` the fields start empty. Until `save`, the tool works with the answers it had.
- **An older console ignores `asks`** and sends no `answers`. So the tool's package asks for `tidewater-console-tools (>= 6)` (section 8b), and `file` refuses a level whose needed answers are not there.

**A tool or a level that is switched off (2026-12-27).** The console's own list of tools (`catalog.json`) may give a tool `"setup": {"look": true, "limits": false}`, one switch for each level by its
`value`. A level is switched on once its AWS permissions have the owner's yes. A level that is off is not shown and is refused; with every level off the tool is offered nowhere. A published list switches nothing on.

**What is known already.** One Tidewater manages one AWS account: when another tool is connected, a new one goes to the account of the tool that was connected first, and starts with its
region; only the region may be changed, and no number is asked for, also beside a pasted value. A stack made in another account is not connected: the page says so, and how to delete it. The
console asks the connected tools for this (`where`, as in `docs/tool-steps.md`, "What is already known of AWS") and keeps no copy. A tool with `setup_page` is **not** sent `known`:
it gets the region the person chose, in `file`, and the account from AWS's own answer, in `parse`.

**Left half-way.** "Finish later" keeps the place, on the console's side: the page says "You stopped at “Let Tidewater manage” and the tool's name", with "Carry on" and "Start again". The
tool keeps nothing before `save` and needs no route for it. The link on AWS still works after a pause, until "Start again", another region or another level makes a new `return_key`.

**AWS said no.** A check with `ok: false` means nothing is saved. The page shows that check's `title` and `sentence`, `try` (at most 4 lines, what the person can do; without it, "Wait a minute and
test again" and "Look at the stack in AWS"), "Test again", and `exact` folded away. `ok: null` is a check that could not be tried yet: said, and not in the way. Send 1 to 6 checks;
the first is the sign-in itself, and one should prove that AWS refuses what the tool may not do. No account number, key or role address in `title` or `sentence`.

**Off.** With `on: false` the console draws the tool's page in place of every tab, and "Off" beside its name in the menu; none of the tool's page routes is asked. Needs you, Now and Home
need nothing about setup from such a tool. "Turn off for now" is something else: `on` stays true.

**Changing what it may do** (tool on, "Change what it may do"): steps 2, 5, 6 and 7 again. `file` comes with `change: true` and the stack's own region; the person replaces the template of the stack
they have. **Until `save`, the tool works as before**, with the level it had. A value from another account is refused by the console.

**Older ones.** A tool without `setup_page` keeps today's setup, nothing changed: its `setup_steps` run on the console's setup pages (`docs/tool-steps.md`). A tool with `setup_page` should
**keep its `setup_steps` too**: an older console ignores the new key and runs those; this console leaves them out, and every link to one of them (`setup_step`) opens the tool's page. Whichever way
was used, the tool saves the same connection and says `on: true`.

## 6. Plan, then apply, and the one hook

The framework (shell, sign-in, menu, page kinds, plug-in loader) and every free plug-in contain no approvals, policy checks, audit log,
register, lineage, drift check or privacy features.

The person fills a plug-in's form, the framework shows the plan from `/v1/plan` (the exact changes), the person confirms, the framework
calls `/v1/apply` and shows the read-back. Nothing is stored about it beyond what the plug-in keeps.

The framework knows only that an optional `before_apply` hook may exist (a name and a shape, no logic): a separate module can register
it to step in between plan and apply. A plug-in cannot switch it off, and needs no change for it.

## 7. Calls (all decided 2026-12-15)

1. **A plugged-in project's screens are built from the console's own parts** (section 4); no frames or a project's own screens inside
   the console.
2. **Sign-in is by cloud identity**; identity providers are plug-ins, so more can follow (section 9).

## 8. The console is a framework

The console keeps only what every plug-in shares: the look, the menu (Home, one entry per plug-in, Operate, agent rows, Other screens),
sign-in and roles, Home's one Needs you feed and the Now box (filled from plug-ins' `/v1/needs` and `/v1/status`), the detail panel,
the page kinds, and plan, confirm, apply. Features (warehouse, buckets, catalog, statistics) come from plug-ins.

## 8b. One console, installed on its own

- The **free console** is one package of its own (framework, sign-in providers, plug-in loader,
  sample mode), installed once. It is written once, not copied into each tool.
- A **tool** (Buckets, Warehouse, EC2, ...) ships no web page of its own: only its CLI, its
  `/v1/` API and `/v1/plugin.json`. To get screens you install the console and point it at the
  tool; several tools plug into the same console.
- **The first tool sets the console up; later tools just plug in.** Each tool's installer runs one shared step,
  `console ensure`: if no console answers at the configured address (or the default local one),
  it installs and starts it and asks for the cloud sign-in setup once; if one is already there, it
  only registers the tool's `plugin.json` with it. Running it again changes nothing.
- **A tool's package asks for a console that has the parts it needs** (2026-12-24). The console's package says
  `Provides: tidewater-console-tools (= 6)`. A tool's package lists `tidewater-console-tools (>= 1)` in its `depends`, with the lowest number
  that has what it needs; apt then refuses to put it beside an older console, whatever that console's own version is. A console package
  without the line, such as the released 0.3.0-16, satisfies no number.

  | Number | What a console with it can carry |
  |---|---|
  | 1 | Everything in this document and in `docs/tool-steps.md` as of 2026-12-24, with each tool's setup opening on its own, in any order |
  | 2 | A tool's own page and its setup in seven steps (`setup_page`, section 5). A tool that sends no `setup_steps` any more needs 2 |
  | 3 | The Catalog's pages (the page kind `catalog`, contract `catalog-1`, section 4), each tool's list for it brought by the console, and one role for each tool in the signed note: `viewer`, `editor` or `admin` (section 5). The Catalog tool needs 3 |
  | 4 | A tool that runs as a user of its own (`account` in its registration, section 8b) |
  | 5 | Only admins: the signed note says `["admin"]` and `team` true, or the tool is not called (section 5). A tool that no longer knows `viewer` and `editor` needs 5. One thing of 4 is gone: `tool_roles`, so Costs must be one that needs 5 |
  | 6 | A level that asks for a few answers in setup, such as folders or a tick (`asks`, section 5) |

  **Raise it by one when a tool needs something new from the console**: `tools` under `[tool.tidewater-console]` in `pyproject.toml`, with a
  row here, in the same change. Each number keeps everything the ones before it had, so `>=` stays true; it never goes down. A mend that
  asks nothing new of a tool does not raise it. The test `tests/test_deb_provides.py` keeps the package and this table alike.

### Registration (what the installer does)

1. **Find the console.** `GET <console>/v1/console.json` at the configured address (setting
   `TIDEWATER_CONSOLE_URL`, default `http://127.0.0.1:21090`). Answer: `{contract: "v1",
   version, plugins_dir}`. No answer: install and start the console, then ask again.
2. **Register by file** (the one way on the same machine). Write
   `<plugins_dir>/<id>.json` (default `~/.config/tidewater-console/plugins.d/`, mode 600):
   ```json
   {"id": "buckets", "base_url": "http://127.0.0.1:21101", "manifest": "/v1/plugin.json",
    "token_file": "~/.config/tidewater-console/tokens/buckets.token"}
   ```
   A tool whose service runs as a user of its own names it (2026-12-24): `"account": "tidewater-catalog"`. The
   name starts with `tidewater-`, then small letters, digits and hyphens, at most 32 characters, and only for a tool on this machine. The
   console then sends that tool a call only when its port is held by that user or root, in place of the console's own user; when there is
   no such user, it sends nothing. A console before `tidewater-console-tools` 4 drops the field and refuses the port.
   Write to a temporary name and rename, so the console never reads half a file. The console
   watches the folder (and rescans every 30 seconds), fetches the manifest, checks it, and shows
   the tool or a plain reason on Operate > Services. Same id again = replaced; file removed =
   tool unplugged. Idempotent by design.
3. **Another machine** (console elsewhere): the same JSON goes to
   `POST <console>/v1/plugins`, allowed only for an admin's signed-in session or a one-time
   registration code the admin makes on Operate > Services. Nothing else can register a tool.
4. **Trust between them**: `token_file` holds a random shared secret the installer makes, by default
   at `~/.config/tidewater-console/tokens/<id>.token` (mode 600; the one folder besides `plugins.d`
   that the console's container mounts, so `console ensure` and registration write it there); the
   tool accepts the console's calls only with it (on top of the signed identity header, section 5),
   and the console never sends it anywhere else.
   *2026-12-17:* the console reads the token file afresh for
   every signed call, so a rotated token counts from the next call. Rotate by writing the new token to
   a temporary name (mode 600) and renaming it over the old file; the tool takes the new token at the
   same moment (until both sides hold it, the console shows the tool's 401 as "did not accept the
   console's signed call", never as a sign-in). The file must be a regular file (a link to one is
   fine; a folder, pipe or device is refused), readable by its owner only (no group or other bit),
   text, at most 4 KB, and at least 32 characters once trimmed; otherwise the call is not made and
   the console says which in plain words ("its token file is not there", "... is not a file",
   "... cannot be read", "... can be read by others", "... does not hold text", "... is too large
   to hold a token", "its token is too short").
   *2026-12-17:* rules the console checks on registration, each refused
   in plain words on Operate > Services: the file is at most 64 KB of strict JSON (a UTF-8 BOM is fine; NaN,
   Infinity and nesting too deep are not JSON); `base_url` is http(s) with a host, a port that is a port, no
   user, query or fragment (not even a trailing `?` or `#`), no spaces or control characters, at most 300
   characters; only `127.0.0.1`, `localhost` and `::1` may go without `token_file` (any other address,
   `127.0.0.2` and `0.0.0.0` included, needs one); the manifest address, tab sources, agent pages and forms stay
   under their `/v1/` prefix (no `..`, backslash, or `%2e`, `%2f`, `%5c`; no spaces; at most 200 characters;
   a query is allowed). In the manifest, request types, agents and Now lines are at most 50 each, each key once.
   At most 50 tools: files past the 50th by name are refused, never read. Reasons are at most 20 per tool, each
   once, with a tool's own values quoted short. A token file that cannot be used is checked with the manifest and
   said on Services in amber (the tool stays plugged in; its pages fail until it is fixed). A folder that cannot be
   read is said, not shown as "no tool is plugged in". The remote registration of step 3 (`POST /v1/plugins`,
   registration codes) is not built yet.
- Packaging: the console is a package of its own, `tidewater-console`. Each part has its own version; the contract version (`v1`) is what
  they agree on.

## 9. Sign-in is the framework's main job

- **Cloud identity, and the owner's own sign-in.** The console signs people in through a cloud identity provider,
  turns their groups into roles (mapped by a setting), and hands every plug-in a short-lived signed
  header with the person and roles. No plug-in has its own sign-in when plugged in. Changed 2026-12-22: one local sign-in, the owner's,
  made in the first run with a setup code, kept for good beside one identity provider
  ([first-run.md](first-run.md)). No other local accounts.
- **Identity providers are plug-ins** (`signin.provider`, [sign-in design](sign-in.md)), each
  behind the same small interface (start sign-in, finish it, read the person's groups):

| Provider | How | State |
|---|---|---|
| AWS | IAM Identity Center over SAML, groups from SCIM | Built and live (2026-12-12) |
| Microsoft Entra ID | OpenID Connect straight to Entra (issuer, client id, group claim); Entra behind Identity Center already works | Built offline (2026-12-15), not tried against a real tenant |
| Google Cloud | OpenID Connect with Google Workspace or Cloud Identity groups | Later, as a plug-in |
| Azure (other tenants, B2B) | Through the Entra provider's settings | Later |

2026-12-15 note: `TIDEWATER_CONSOLE_PROVIDER=entra` is built offline:
authorization code with PKCE, form_post to `/signin/oidc/callback`, client secret from an owner-only file, ID token
checked (RS256, keys by kid with rotation, issuer, audience, tenant, times, nonce), one tenant only, groups claim
(object IDs) or app roles by setting, group overage refused in plain words. Every provider now names its
`callback` address in the one interface. [Sign-in](sign-in.md).

- **One shared identity idea: which directory groups is this person in.** The sign-in provider
  answers only that (person, verified groups). Each cloud plug-in then maps groups to its own
  cloud's roles, so the same groups work everywhere:

| Cloud plug-in | Groups reach the cloud through | Roles there |
|---|---|---|
| AWS | IAM Identity Center, groups synced by SCIM (for example from Entra) | Permission sets per account |
| Azure | Entra groups directly | Azure role assignments (RBAC) |
| Google Cloud | Cloud Identity / Workspace sync, or Workforce Identity Federation from Entra | IAM role bindings |

  The console's own roles (reader, data owner, EDW admin...) are a mapping from groups too. No
  plug-in stores a person's cloud rights; it reads them from the groups at the moment of use.
- **First admin**: whoever sets the console up names a group in their cloud directory as the
  admin group (a setting at install); the first person who signs in from it is the admin. No
  default account and no setup password.
- **Demos**: a sample mode (`console.mode = sample`) with made-up data and stand-in plug-ins
  that cannot reach any real cloud resource; you are signed in there as one made-up admin. It
  refuses to start if real cloud settings or credentials are present.

  2026-12-17 note: "credentials" also means a credentials file named
  elsewhere, a web identity token file, a container's credentials address, an Azure certificate or federated token
  and a Google access token (`settings.CLOUD_CREDENTIALS`); each is named in the refusal, never its value.
  `TIDEWATER_CONSOLE_SAMPLE_TOOL` takes on or off only (other words are refused, not read as on); off also takes out
  the made-up tools an earlier sample run registered in the same folder (known by id and a loopback
  `/sample-tool` address; nothing else is touched). The made-up tools answer like any tool should: a body that is
  not a JSON object is a 400, odd fields a 422 in words, a need answered with a choice it does not offer a 422, and
  a new lamp applied twice is refused, not made again.

  2026-12-24 note: a made-up **Costs** tool is there too (id `costs`, at `/sample-tool-costs`, `sample_costs.py`), with the numbers
  of the Costs page tests, the two long lists included (`sample_costs_lists.py`); a `costs.json` in the folder that is not the sample's own is left alone. `TIDEWATER_CONSOLE_SAMPLE_TOOL=off` takes both out.
