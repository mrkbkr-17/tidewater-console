import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { isObj, listIn, obj, wordIn } from "@/lib/shape";
import { untilRead } from "./busy";
import { at } from "@/lib/addresses";
import { getJson } from "@/lib/api";
import { needKey, useHiddenNeeds } from "@/lib/not-now";
import type { RowPick, Several } from "@/lib/several";
import type { ForTicked, SeveralForm } from "@/lib/several-form";
import type { Me } from "@/lib/types";
import { isTeam } from "@/lib/queries";
import type { AgentDot, AgentRow, PluginTab } from "@/shell/nav";

// The plug-in loader's data (tidewater_console/plugins/api.py; contract v1, docs/console-plugins.md).
// A plug-in's pages are data, each of one kind (PageKind), drawn with the console's own parts.

/** The four states a tool can give anything: fine, needs a look, broken, or nothing to say. */
export type PluginTone = "ok" | "attention" | "broken" | "idle";

/** One tool as the console's list has it: its name, its place in the menu and its tabs. */
export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  answering: boolean;
  section?: { label: string; group?: string };
  /** `find`: Ctrl K finds this list tab's rows. */
  tabs: { key: string; label: string; kind: PageKind; source: string; find?: boolean; /** Keys this tab had before: an old address leads to it. */ was?: string[]; /** Everyday words the search finds it by; never drawn. */ words?: string[] }[];
  /** What the search box offers to start (contract section 3, "Search"): each opens one thing of the tool's own. */
  tasks?: ToolTask[];
  /** Of a tool whose tabs come and go: the keys that show no tab now; their addresses lead to the first one that does (contract section 5). */
  away?: string[];
  request_types: { key: string; label: string; form: string }[];
  agents?: { key: string; label: string }[];
  now_checks?: { key: string; label: string }[];
  /** Home's lead card: the tool claims it with one of its own summary tabs. */
  home?: { lead?: string };
  /** The tool has settings (manifest `settings`); shown to the console team only, under Settings. */
  settings?: boolean;
  /** It sends a settings page of its own: as data (lib/settings-page.ts), or as rows changed by a plan (pages/setting-rows.tsx). */
  settings_page?: boolean;
  /** That page is all it has: it describes no settings, so asking for them is answered 404. Not said by an older console server. */
  only_own_page?: boolean;
  /** The tool's own setup steps, by id, with the title a button to one of them carries (docs/tool-steps.md). */
  setup_steps?: { id: string; title: string }[];
  /** Turned on from a page of its own, in seven steps (lib/tool-page.ts). */
  setup_page?: boolean;
}

export interface ToolTask { key: string; label: string; line?: string; words?: string[]; common?: boolean;
  opens: { tab?: string; page?: string; form?: string; setting?: string } }

/** A tool's setting (contract section 5, "Settings"). */
export type SettingKind = "text" | "choice" | "toggle" | "list" | "number";
/** One setting a tool describes for the console's own form. */
export interface SettingField {
  key: string; label: string; kind: SettingKind; default?: unknown; help?: string; placeholder?: string;
  /** Changing it changes something in the cloud: the tool keeps the wanted value and asks for a yes first. */
  needs_aws?: boolean;
  asks_line?: string;         // with needs_aws: the tool's own line under "Asks you first", in place of the usual one
  choices?: { value: string; label: string }[]; min?: number; max?: number; step?: number; unit?: string; max_length?: number;
  /** Everyday words the search finds it by; never drawn. */ words?: string[];
}
/** `newer`: labels of settings of a kind this console does not know (a newer tool); they are named, never edited. */
export interface SettingsSection { key: string; label: string; line?: string; fields: SettingField[]; newer?: string[] }
/** A tool's settings with their values, as the server sends them. */
export interface SettingsDoc {
  plugin: { id: string; name: string; label: string }; line?: string | null; sections: SettingsSection[];
  values: Record<string, unknown>; base: string | null; waiting: Record<string, string>; status: PageCheck[];
  problem: string | null; answering: boolean; message?: string; saved?: boolean;
}
/** Where a tool's settings are read and saved. */
export const settingsApi = (plugin: string) => `/api/v1/plugins/${encodeURIComponent(plugin)}/settings`;
/** One part of the settings a tool sends as rows (contract section 5, "Settings as rows"): "page", or what a row opens. */
export const settingRowsApi = (plugin: string, part: string) => `${settingsApi(plugin)}-rows/${encodeURIComponent(part)}`;
/** The part a row's `open` names ("/v1/settings/rules"), or null for any other address. */
export const settingsPart = (open: string): string | null => /^\/v1\/settings\/([a-z0-9][a-z0-9_-]{0,62})$/.exec(open)?.[1] ?? null;
export interface SettingRow {
  key: string; part?: string; label: string; value?: unknown;
  /** The heading of its card, for a page that sends no `parts`; and the value in words, drawn at the right. */
  card?: string; display?: string; line?: string; about?: string;
  /** Why it cannot be changed here. */
  why?: string; open?: string; button?: { label: string; plan: Record<string, unknown>; not_now?: string };
  /** A value to type first, in a small window: it goes into the button's plan as `fields.<key>`. */
  ask?: { title: string; line?: string; field: { key: string; label: string; value?: string }; button?: string };
}
export interface SettingsPageDoc {
  title: string; line?: string; pill?: { text: string; tone: PluginTone }; wrong?: { title: string; line?: string; button?: string }; empty?: { title: string; line?: string };
  parts: { key: string; title: string; line?: string }[]; settings: SettingRow[]; not_yet?: string;
}
export interface SettingRowsDoc { title: string; line?: string; note?: string; on?: number; total?: number; rows: SettingRow[] }
/** The page of a tool's settings in the console. */
export const settingsPath = (plugin: string) => `/settings/tools/${encodeURIComponent(plugin)}`;
/** The tools with settings, for the Settings menu entry (team only: the server marks them for the team). */
export function pluginSettings(list?: PluginList): { plugin: string; label: string; to: string }[] {
  return cleanPluginList(list).plugins.filter((p) => p.settings).map((p) => ({ plugin: p.id, label: p.section?.label || p.name, to: settingsPath(p.id) }));
}
/** One registration file the console read, and how that tool is; the console team sees them all. */
export interface Registration {
  id: string; name: string; state: "ok" | "refused" | "down" | "starting"; reasons: string[]; version: string | null;
  address: string | null; tabs: number; checked_at: string | null;
  /** Made for another console than this one: which way, why it matters and what
   *  to do, in plain words. "partly": plugged in, with parts only a newer console knows. */
  fit?: { which: "newer" | "older" | "unknown" | "partly" | string; line: string; next: string } | null;
}
/** folder_problem: why the registration folder itself could not be read (the team only), so an unreadable folder is
 *  not mistaken for "no tool is plugged in". */
/** waiting: how many registered tools have not answered yet since the console started, or since they were added; they
 *  have no menu entry until they do. */
export interface PluginList { waiting?: number; plugins: PluginInfo[]; registered?: Registration[]; folder?: string | null; folder_problem?: string }

/** How many tools are here and how many of them answer, counted in one place for Home and Services. Nothing while the list of
 *  tools here is not read, or is not this person's to see (the server names them to the console team only). */
export const toolCount = (list?: PluginList) =>
  (list?.registered ? { ok: list.registered.filter((r) => r.state === "ok").length, all: list.registered.length } : undefined);

/** Every kind of page the console can draw. */
export type PageKind = "summary" | "list" | "detail" | "form" | "chat" | "files" | "query" | "costs" | "catalog";
/** Chat page parts (contract section 4, "Chat"). */
export interface ChatLine { at?: string; who: "owner" | "coordinator" | string; text: string; status?: string; updates?: string[] }
export interface ChatCard {
  id: string; kind?: string; job?: string | null; project?: string | null; title?: string | null; text: string;
  choices?: string[]; pick?: number | null; words?: boolean; more?: number;
}
export interface ChatDoc {
  kind: "chat"; title: string; lines?: ChatLine[]; cards?: ChatCard[]; updates?: string[]; status?: string; send?: string;
}
/** A button that changes something: a plan first, or a form, or the way to a setup step. */
export interface Action {
  key: string; label: string; plan?: Record<string, unknown>; form?: string; ask_first?: boolean; undo?: string;
  confirm_name?: string; primary?: boolean;
  /** In place of a plan or a form: opens this one of the tool's own setup steps, in the same window. */
  setup_step?: string;
  /** In place of a plan or a form: goes to this one of the tool's own tabs, by its key. */
  tab?: string;
  /** With `tab`, where that tab is a query page: these words are put in its box. Never in an address. */
  text?: string;
  /** Only on an item of Needs you, in place of a plan or a form: leads to this page of the tool (/v1/pages/...). The server leaves it out for who may not open it. */
  page?: string;
  /** It turns something off or takes something away: the button is drawn red, with nothing typed. */
  warn?: boolean;
  /** On a row's `actions` (contract section 4, "Row buttons and columns"). `ask`: a light change, asked in the row itself
   *  with these two answers; `menu`: always behind "•••"; `not_now`: why it cannot be pressed at the moment. */
  ask?: { yes: string; no?: string }; menu?: boolean; not_now?: string;
  /** Only from the console itself: it was pressed for the rows ticked. */ ticked?: ForTicked;
}
/** How an action's button is drawn: red when the tool marks it `warn`, else as its place draws it. */
export const actionVariant = <T,>(a: Action | undefined, usual: T): T | "danger" => (a?.warn === true ? "danger" : usual);
export interface PageCard {
  label: string; value: number | string; unit?: string; tone?: PluginTone; details?: string;
  /** Dashboard extras (contract section 4): the limit or whole the value is out of, one small line
   *  (e.g. "+2 this week"), and a short run of earlier values for a trend line, oldest first. */
  of?: number | string; context?: string; series?: (number | null)[];
}
export interface ChartSeries { label: string; tone?: PluginTone | "accent"; points: [string, number | null][] }
export interface PageChart {
  key: string; title: string; unit?: string; kind?: "line" | "bar"; window?: string;
  series: ChartSeries[]; limit?: { value: number; label: string }; details?: string;
}
export interface PageCheck { label: string; tone: PluginTone; line: string; at?: string | null; details?: string }
export interface PageEvent { at: string; what: string; tone?: PluginTone; details?: string }
/** A piece of a row's title or a detail's line; `strong` is drawn in bold (contract section 4, "Words in bold"). */
export interface WordPart { text: string; strong?: boolean }
/** A list the tool searches, filters and cuts into pages itself (contract section 4, "A list in pages"; lib/paged.ts). */
export interface Paged {
  source: string; search?: { key: string; value: string; placeholder?: string };
  filters: { key: string; label: string; /** Said while nothing is picked; without it one is always picked. */ all?: string; picked?: string; as?: string;
    /** How many choices are not sent. */ more?: number; choices: { value: string; label: string }[] }[];
  page?: number; pages?: number; size?: number; total?: number; from?: number; to?: number; until?: string; previous?: string; next?: string;
}
/** One row of a list. */
export interface PageRow {
  key: string; title: string; parts?: WordPart[]; status: string; tone: PluginTone; open?: string; action?: Action; details?: string;
  /** On a files page: this row is a file, and its key is the file's whole name. */
  file?: boolean;
  /** In a list with columns: grey words under the status, the words of the button that opens the row, and a bar before
   *  the status, which is then an amount. */
  status_line?: string; open_label?: string; meter?: Meter;
  /** On a files page: when the file was last changed, an ISO time. */
  changed?: string;
  /** On its way somewhere (contract section 4, "Busy"): words, true, or false (lib/busy.ts). */
  busy?: boolean | string;
  /** Row extras (contract section 4, "Work queue parts"): a colour for its left bar (whose work it is),
   *  a short word on the right (its project) and a small coloured flag ("Waiting at a prompt"). */
  ink?: Ink; side?: string; flag?: { label: string; tone: PluginTone };
  /** Search and filters (contract section 4): a second plain line (a description), values the page's
   *  `filters` pick from (`{region: "eu-west-1", owner: "Sales team"}`), tags and more words to find it by. */
  line?: string; facets?: Record<string, string | number | null>;
  tags?: Record<string, string> | { key: string; value?: string }[]; words?: string;
  /** A rich row (contract section 4, "Needs you"): the status as a chip, small figures, and which facets to show. */
  rich?: { figures?: { label: string; value: string | number }[]; facets?: string[] };
  /** Whether the row can be picked for a plan of several. */
  pick?: RowPick;
  /** The row's own buttons, in place of `action`: two on the row, the rest behind "•••". */
  actions?: Action[];
  /** In a list by day (contract section 4, "A list by day"): the heading over the first row of each `key`, and the row's time under it. */
  day?: RowDay;
  /** The row the person came from: marked, and found by "Show it in the list". */ from?: boolean;
  /** What the page's `columns` show, by column key; `sort` is what a cell sorts and sums by, `label` its own name where it stands
   *  beside its column's name and not under it ("Running for" in place of "For"). */
  cells?: Record<string, string | number | { text: string; sort?: string | number; label?: string; meter?: Meter;
    /** What cannot be undone, or costs something: on a line of its own, in red. */ warn?: string;
    /** One small part for each step: "fine", "failed", "running", "missing" or nothing. */ parts?: string[] } | null>;
}
export interface RowDay { key: string; label: string; line?: string; clock?: string; flag?: { label: string; tone: PluginTone } }
/** A column of a list: `key` names a row's cell, or `title` or `status`. */
export interface PageColumn { key: string; label: string; end?: boolean; mono?: boolean }
/** The sum of one column under a list: "Together $196.60 a month." */
export interface PageSum { column: string; label?: string; before?: string; after?: string; digits?: number; line?: string }
/** A filter chip on a list page: `key` names a row facet (or `status`); `values` fixes the order. */
export interface PageFilter {
  key: string; label: string; values?: string[];
  /** "chips": each value is a chip of its own with its count, in place of one menu. */
  as?: string;
  /** What its menu says while nothing is picked ("All piers"); without it the console's own words for the usual ones. */
  all?: string;
}
/** The console's named inks for whose work a row or meter is (for example Claude accent, Codex pink, Gemini blue, local teal). */
export type Ink = "accent" | "pink" | "blue" | "teal" | "muted";
/** A big serif line at the top of a summary page, in its tone. */
export interface PageHeadline { text: string; line?: string; tone?: PluginTone }
/** One row with a segmented bar: "2 of 4", in its ink. */
export interface PageMeter { key: string; label: string; value: number | null; of: number | null; ink?: Ink; tone?: PluginTone; context?: string }
/** The tool's own count of what waits for the person; Open shows its Needs you items in a pop-up card. */
export interface PageAsks { count: number | null; title: string; line?: string; tone?: PluginTone }
export interface PageListRow {
  key: string; title: string; line?: string; side?: string; ink?: Ink; flag?: { label: string; tone: PluginTone };
  open?: string; details?: string;
}
/** A short list beside the meters: "bars" (a solid left bar in the row's ink, as Running now) or "dots" (dotted, as Up next). */
export interface PageList { key: string; title: string; style?: "bars" | "dots"; rows: PageListRow[]; empty?: string }
/** A bar under a value: how much of a limit is used. */
export interface Meter { value: number; of: number; tone?: PluginTone }
/** A fact; `copy: true` draws its value as a copy box (monospace, line breaks kept, a Copy button). */
export interface Fact {
  label: string; value: unknown; details?: string; copy?: boolean; meter?: Meter;
  /** Consecutive facts with the same `group` sit under that title in one framed block. */
  group?: string; group_line?: string;
  /** Closed at first: one row with the label and `details`; pressed, the value (or its copy box) opens under it. */
  fold?: boolean;
  /** One button at the fact's right ("Close it"; contract section 4, "One row as a page of its own"). */
  action?: Action;
}
/** One person, group or role with access. `level` null, or no `levels`: the level is words, not a list. */
export interface AccessRow {
  key?: string; name: string; about?: string; details?: string[]; level?: string | null; note?: string;
  levels?: { value: string; label: string; action?: Action }[]; remove?: Action | null;
}
/** The Who has access card of a detail page (contract section 4), drawn in place of its facts and actions. */
export interface Access {
  title: string; sub?: string; add?: Action | null;
  public: { state: "closed" | "open" | "unknown"; line: string; details?: string[] };
  rows: AccessRow[]; empty?: string; more?: { title: string; items: { title: string; text: string }[] };
}
/** A small fixed-promise chip at the top of a form, e.g. "Public access blocked". */
export type FormChip = string | { label: string; details?: string };
/** A page's link button: `url` (https or http) opens in a new window; `open` (a /v1/pages/ address)
 *  shows that page in a pop-up card. One of the two; a link with neither, or another kind of address, is not drawn. */
export interface PageLink { key: string; label: string; url?: string; open?: string; new_window?: boolean; details?: string;
  /** `open` is drawn in the page's place, not in a card (contract section 4, "Several pages in one tab"). */ in_place?: boolean;
  /** With `in_place`: leads to the tool's own page in Settings; an older console opens `open`. */ settings?: boolean }
/** The pages of one tab, as a second row of tabs. */
export interface PageView { key: string; label: string; open: string; on?: boolean }
export interface PageViews { label?: string; items: PageView[] }
/** One link beside a field's help, to a page of AWS's own console (contract section 4 "A link beside a
 *  field's help"). Without `url`, or with one the console refuses, the label is drawn as plain words. */
export interface HelpLinkDef { label: string; url?: string }
/** One field of a form. */
export interface FieldDef {
  key: string; label: string; kind: "text" | "number" | "choice" | "choices" | "check" | "list" | "hidden";
  choices?: { value: string | number; label: string; short?: string; /** Grey, not to be picked: read in a `search` list and, on a calm form, on buttons. */ disabled?: boolean;
    /** With `drawn: "cards"`: the sentence under it, the Suggested mark, and the key of the field drawn inside its box. */
    line?: string; suggested?: boolean; with?: string }[]; required?: boolean; default?: unknown; help?: string;
  /** A text field's help while something is typed, with {answer} where the typed words stand. Empty, `help` is there. */ help_typed?: string;
  /** "cards": each choice is a box with a radio button, its label and its line (contract section 4 "A question with cards"). */
  drawn?: string;
  /** With `drawn: "cards"`: the words over the boxes. Without it only a screen reader is told the label. */
  heading?: string;
  help_link?: HelpLinkDef;
  allow_other?: boolean; pattern?: string;
  /** On a form with `look: "calm"` (contract section 4, "A calmer form"): said when a required field is empty, and when typed words do not
   *  fit `pattern`. Without `wrong` the console does not check `pattern`. */
  missing?: string; wrong?: string;
  /** Also of a calm form: asked, checked and sent only while the other field holds one of these answers; the line of "Already set for you" it
   *  stands in (`off`: with that answer the line only says so); and, for `pairs`, the locked rows without a value come first of all. */
  only_when?: FormWhen; row?: { key: string; label: string; off?: FormWhen & { line: string };
    /** What the closed line says while every field of the row has the answer the form opened with, in place of the answers. */ untouched?: string;
    /** What the closed line says while this field has no answer and needs one, in place of "Label needs your answer". */ needs?: string;
    /** What the closed line says for an answer, in place of "Label: answer"; `other` for any other one, with {answer} in it. */
    says?: { values: Record<string, string>; other?: string } };
  /** Also of a calm form: while the other field holds one of these answers, "Required then" stands beside the label of an optional field.
   *  Only the words: the form asks for nothing more, the tool does. */
  required_then?: FormWhen;
  ask_first?: boolean; hint_first?: string;
  /** Set by the console on an optional choice with no starting answer. "list" (a calm form): a pull-down that starts at None. "clear" (other
   *  forms): the same with a single answer; two to four buttons can be cleared once one is picked. */ can_be_none?: "list" | "clear";
  /** Also of a calm form: what the round "?" beside the label opens. */ help_card?: HelpCardDef;
  /** With `allow_other`: draws the pull-down's last entry as "Add a new …" with a text box and Add, in place of "Other…"
   *  An object, which may be empty; its words, all optional, replace the console's own. */
  other?: { entry?: string; label?: string; placeholder?: string; help?: string; wrong?: string;
    /** On a calm form: the own answer is a plain box under the list, with no Add. */ inline?: boolean };
  /** On a calm form's name: drawn after it once the fields it names are filled in and fit; never sent. */
  suffix?: { field: string; values: Record<string, string> };
  /** The least a number may be: a settings field's own (not sent in tools' forms); from 0 up, phones offer a number pad. */
  min?: number;
  /** A starting value made from other fields of the form, e.g. "{environment}-{owner}-{purpose}" (contract section 4). */
  suggest?: string;
  /** A choice drawn as a type-to-filter list (first user: Tidewater S3's Owner). */
  search?: boolean;
  /** Grey words in an empty text box or search list, e.g. "Search people and groups". */
  placeholder?: string;
  /** A `list` drawn as Key and Value rows (first user: Tidewater S3's Tags). `rows` start it; `hint`
   *  replaces `help` under the rows (`help` is for consoles that draw one box); `quick_keys` add a row with that key. */
  pairs?: boolean;
  rows?: { key: string; value?: string; locked?: boolean; from?: string; /** Said when it is asked first and empty. */ missing?: string; choices?: (string | { value: string; label: string })[] }[];
  /** "tags" with `pairs` (contract section 4 "Tags from the one list"): the console fills the rows from Settings > Tags. `was`: every
   *  tag the thing has now, on a form that changes one. `skip`: tags the tool fills in itself. */
  source?: string; was?: Record<string, string>; skip?: string[]; /** Set by the console: the field is filled from the list. */ tags?: boolean;
  hint?: string; quick_keys?: string[]; add_label?: string; key_label?: string; value_label?: string;
  /** Layout hints (contract section 4 "Form layout"): consecutive fields with the same `group` sit
   *  under that small heading (`group_line` on its first field shows under it); `more` folds the field under
   *  More options; `width` overrides the console's two-column choice; `preview` (a text field) draws it as the big
   *  name at the top of the card (a text field with `suggest` is one unless it says `preview: false`). */
  group?: string; group_line?: string; more?: boolean; width?: "half" | "full"; preview?: boolean;
  /** Words that follow another field's answer (contract section 4 "Form layout"): while the field
   *  named by `field` holds one of the `values` keys, that entry's label, help, placeholder and required replace this field's,
   *  and its `default` becomes the value when the answer changes (unless the person has changed the value). */
  vary?: { field: string; values: Record<string, FieldVariant> };
  /** A group kept at its starting values until the person asks to change it (contract section 4 "Locked
   *  groups"): on a field with a `group`, the first one of the group that carries it. */
  locked?: GroupLock;
}
/** Something of a form that counts only while another field holds one of these answers. */
export interface FormWhen { field: string; values: (string | number)[] }
/** A field's help in a card: plain words, code between backticks; only what is sent is drawn. */
export interface HelpCardDef { title: string; lines?: string[]; steps?: string[]; see?: string; different?: string; good_to_know?: string; source?: string;
  /** The tool's own page of steps on AWS, drawn in the card's place; `open_with` names the field whose answer goes with it, under the same name. */
  open?: string; open_with?: string }
/** The quiet line under a calm form's name, in place of the chips: `more` is the link that opens `points`; `when` has other words for another field's answer. */
export interface FormPromise { line: string; more?: string; points?: string[]; when?: { field: string; values: Record<string, { line?: string; points?: string[] }> } }
/** A locked group's words. `line` under the summary, `button` opens the question, `confirm` beside the tick box,
 *  `warning` above it, `summary` in place of the console's own line of the group's answers; `key` is the name the
 *  form sends true (locked) or false (unlocked) under. */
export interface GroupLock { line?: string; button?: string; confirm?: string; warning?: string; summary?: string; key?: string }
/** What of a field is different while the other field holds one answer. */
export interface FieldVariant { label?: string; help?: string; placeholder?: string; default?: unknown; required?: boolean;
  /** Choices of this field left out while the other field holds this answer; a pick that gets hidden goes to `default`. */
  hide?: (string | number)[];
  /** `false`, on a calm form: no own answer while the other field holds this one; one that was typed goes to `default`. */ allow_other?: boolean }
/** Home's lead card: one big number, its trend (oldest first), its health and a few small tiles. */
export interface PageHero {
  label: string; value: number | string; unit?: string; of?: number | string; tone?: PluginTone; line?: string;
  series?: (number | null)[]; window?: string; tiles?: PageCard[];
}
/** A 24-hour timeline: one lane each, busy spans in an ink; time in no span is idle. */
export interface TimelineSpan { from: string; to: string; what?: string; ink?: Ink; tone?: PluginTone }
export interface TimelineLane { key: string; label: string; ink?: Ink; spans: TimelineSpan[] }
export interface PageTimeline { title?: string; lanes: TimelineLane[]; totals?: { label: string; value: number | string }[] }
/** The agent page template's parts: numbered steps, what it never does, its runs (a run may be peeked at). */
export interface PageHow { steps: { title: string; line?: string }[]; never?: string[] }
export interface PageRun {
  key: string; title: string; status: string; tone: PluginTone; at?: string | null; running?: boolean; peek?: string; open?: string;
}
/** Dashboard board (contract section 4, "Dashboard board"; first user: the S3 Overview). A summary
 *  page with `board` is drawn as rows of panels in the order sent: a row of one is full width, a row of two sits
 *  side by side (stacked on a phone), a longer row is small cards that wrap. Every panel takes data only. */
export type BoardInk = "accent" | "accent-2" | "accent-3" | "teal" | "teal-2" | "muted" | "ok" | "warn" | "crit"
  /** One colour per thing (a bucket), the same in every chart; never red, amber or green. */
  | "c1" | "c2" | "c3" | "c4" | "c5" | "c6" | "c7" | "c8";
/** What a panel's button does: open one of the tool's pages in a pop-up card, or start a plan (an Action). */
export interface BoardButton {
  label: string; open?: string; action?: Action; primary?: boolean;
  /** `open` is drawn in the page's place, not in a card (contract section 4, "Long lists"). */
  in_place?: boolean;
  /** With `in_place`: leads to the tool's own page in Settings; an older console opens `open`. */
  settings?: boolean;
  /** "region": the tool's region in Settings (lib/region-place.ts). */
  go?: "region";
}
/** Another page of rows, asked of the tool: `ask` is the word in the address that says which. */
export interface PagePager {
  page: number; pages: number; from?: number; to?: number; total?: number; previous: boolean; next: boolean;
  previous_label: string; next_label: string; ask: string;
}
/** A list the tool itself searches and pages, for thousands of rows (contract section 4, "Long lists"). */
export interface PageLong {
  source: string; title?: string; q?: string; matched?: number; total?: number; pager: PagePager;
  pick?: { key: string; label: string; /** The choice for nothing picked. */ all?: string; value: string; /** "chips": round buttons with their counts, else a pull-down. */ as?: string;
    choices: { value: string; label: string; count?: number }[]; more?: number };
}
/** A press goes to this tab of the same tool, with `ask` in its address; with `label`, a link at the panel's foot. */
export interface BoardGo { tab: string; ask?: Record<string, string>; label?: string }
/** The card cannot read its source: says what is missing; the console links to the tool's Settings. Never a zero. */
export interface BoardMissing { line: string; settings?: boolean }
export interface BoardRange {
  key: string; label: string; line?: string; series: (number | null)[]; from?: string; to?: string;
  /** Where the line is heading: dashed after the last reading, its end words at the top right. */
  forecast?: { points: (number | null)[]; label?: string; end?: string };
}
export interface BoardSegment { label: string; value?: number; tone?: PluginTone; ink?: BoardInk; display?: string }
export interface BoardHero {
  kind: "hero"; key: string; label: string; value?: number | string | null; unit?: string; line?: string;
  /** false: no big number, only its label, line, ranges and chart. */ number?: boolean;
  ranges?: BoardRange[]; range?: string;
  /** The legend word for the solid line when a range has a forecast ("Actual"). */
  legend?: string;
  /** The status block on the right: one small line, a bold sentence, one segment per item, a line or a button. */
  status?: { over?: string; title: string; segments?: BoardSegment[]; line?: string; tone?: PluginTone; button?: BoardButton };
  /** Nothing to show yet (no buckets): the title and one button, the rest of the board hidden. */
  empty?: { title: string; line?: string; button?: BoardButton };
  missing?: BoardMissing;
}
export interface BoardStat {
  kind: "stat"; key: string; label: string; value?: number | string | null; unit?: string; of?: number | string;
  change?: { direction: "up" | "down"; label: string };
  line?: string; tone?: PluginTone; meter?: { value: number; of: number; tone?: PluginTone }; button?: BoardButton;
  missing?: BoardMissing;
}
export interface BoardSplit { kind: "split"; key: string; title: string; segments: BoardSegment[]; line?: string; missing?: BoardMissing }
/** One bar on a line of time. `usual`: when it usually runs. */
export interface DaySpan { from: string; to: string; state?: string; label?: string; what?: string; open?: string; clash?: boolean; usual?: [string, string] }
export interface DayStep { n?: number; label: string; line?: string; spans: DaySpan[] }
export interface DayPick { key: string; label: string; open: string; on?: boolean; count?: number }
export interface BoardFigures {
  kind: "figures"; key: string; title: string;
  /** Sent as a number, null or nothing too: the console writes the number, or a dash. */
  rows: { key?: string; label: string; line?: string; figure: string; tone?: PluginTone; missing?: string; button?: BoardButton; go?: BoardGo;
    /** A bar before the figure; and with `look: "steps"` the step's number and what it came to. */ meter?: Meter; n?: number; state?: string;
    /** A short word where the button would be: "Shown". */ note?: string;
    /** With `look: "columns"`: its words by the key of the column. */ cells?: Record<string, string>;
    /** With `look: "timeline"`: a bar for each time through, and under a chain its steps. */ spans?: DaySpan[]; steps?: DayStep[] }[];
  /** With `look: "timeline"`: the stretch of time drawn, now, and until when the tool knows what happened; the days, the round buttons, and the colours in words. */
  from?: string; to?: string; now?: string; known_to?: string; days?: DayPick[]; picks?: DayPick[]; legend?: { state: string; label: string }[];
  /** With `look: "columns"`: the rows as a small table; without them they are rows as ever. */
  columns?: { key: string; label: string; mono?: boolean }[];
  /** "steps": rows that follow each other, as numbered circles on a line. `notes` is the console's: those that stand under a step. */
  look?: string; notes?: BoardNote[];
  /** The tool's own search over these rows, by a word of the console's address. */
  search?: { key: string; value: string; placeholder?: string };
  /** More rows than are sent at once: the other pages. */
  pager?: PagePager;
  button?: BoardButton; line?: string; empty?: string; missing?: BoardMissing; corner?: string; corner_tone?: PluginTone;
}
export interface BoardRankedRow { key?: string; label: string; value: number | null; display?: string; open?: string; line?: string; ink?: BoardInk }
export interface BoardRanked {
  kind: "ranked"; key: string; title?: string;
  switch: { key: string; label: string; title: string; rows: BoardRankedRow[]; empty?: string }[]; pick?: string;
  missing?: BoardMissing;
}
/** An extra AWS bills for: one sentence with its cost first, and one button (its plan states the cost again). */
export interface BoardPaid { line: string; price: string; button?: BoardButton }
export interface BoardTrend {
  kind: "trend"; key: string; title: string; pill?: string;
  items: { key?: string; title: string; line?: string; series?: (number | null)[] }[];
  paid?: BoardPaid; missing?: BoardMissing;
}
export interface BoardTimeline { kind: "timeline"; key: string; title?: string; sub?: string; lanes: TimelineLane[]; totals?: PageTimeline["totals"] }
/** Layout D kinds (first user the S3 Overview). */
export interface BoardPop { title: string; value?: number | string; unit?: string; line?: string; tone?: PluginTone; aside?: BoardPanel; rows: BoardRow[] }
export interface BoardTile {
  kind: "tile"; key: string; label: string; value?: number | string | null; unit?: string; of?: number | string;
  corner?: string; corner_tone?: PluginTone; line?: string; tone?: PluginTone; series?: (number | null)[]; ink?: BoardInk;
  segments?: { label: string; tone?: PluginTone; ink?: BoardInk }[]; pop?: BoardPop; missing?: BoardMissing;
}
/** With a `button` or `details` it is a box in its tone; `card` sets it in the middle of a card, for a page with nothing yet. */
export interface BoardNote { kind: "note"; key: string; over?: string; title: string; line?: string; tone?: PluginTone; button?: BoardButton; details?: string; card?: boolean;
  /** One small grey sentence, its button a link in it. */ small?: boolean; /** News, not a warning: a blue box, whatever its tone but "broken". */ news?: boolean;
  /** Stands under this step of the card's steps. */ at_step?: number
  /** Set by the console on a page without a tab: a note there is a box, with or without a button. */ box?: boolean }
export interface BoardBudget {
  kind: "budget"; key: string; title?: string; label?: string; spent: number | null; forecast?: number; of: number | null; line?: string;
  tone?: PluginTone; ink?: BoardInk; missing?: BoardMissing;
}
export interface BoardStacked {
  kind: "stacked"; key: string; title?: string; corner?: string; series: { label: string; ink?: BoardInk; points: (number | null)[] }[];
  from?: string; to?: string; start?: string; end?: string; line?: string; empty?: string; missing?: BoardMissing;
}
export interface BoardLanes {
  kind: "lanes"; key: string; title?: string; max: number; ticks?: { at: number | null; label: string }[];
  zone?: { from: number; label?: string; tone?: PluginTone };
  rows: { label: string; value?: number | null; display?: string; size?: number; ink?: BoardInk; tone?: PluginTone }[];
  line?: string; missing?: BoardMissing;
}
export interface BoardBarPart { label?: string; value: number | null; ink?: BoardInk; tone?: PluginTone }
export interface BoardBarColumn { /** Still to come: drawn paler. */ likely?: boolean; label: string; value?: number; parts?: BoardBarPart[]; ghost?: number; display?: string; open?: string; ink?: BoardInk; tone?: PluginTone }
export interface BoardBarsView {
  when?: Record<string, string>; readouts?: { value: number | string; unit?: string; line?: string; tone?: PluginTone }[];
  columns: BoardBarColumn[]; axis?: string[]; legend?: { label: string; ink?: BoardInk; tone?: PluginTone; ghost?: boolean }[];
  line?: string; empty?: string;
  /** A line across at this value, with its words: a budget, an early warning. */
  mark?: { value: number; label?: string };
}
export interface BoardBars {
  kind: "bars"; key: string; title?: string; corner?: string;
  switches?: { key: string; label: string; items: { key: string; label: string }[]; pick?: string }[];
  views: BoardBarsView[]; missing?: BoardMissing;
}
export interface BoardSegBars {
  kind: "segbars"; key: string; title?: string; names?: string[]; line?: string; missing?: BoardMissing;
  items: { label: string; tone?: PluginTone; open?: string; segments: { label: string; tone?: PluginTone; ink?: BoardInk }[] }[];
}
export interface BoardCards {
  kind: "cards"; key: string; title?: string; line?: string; empty?: string; missing?: BoardMissing;
  items: { title: string; figures: { value: number | string; line?: string; tone?: PluginTone }[]; line?: string; button?: BoardButton }[];
}
export interface BoardEvents {
  kind: "events"; key: string; title?: string; corner?: string; empty?: string; missing?: BoardMissing;
  items: { text: string; at?: string; tone?: PluginTone; details?: string }[];
}
/** Health KPI cards (contract section 4, "Health and charts over time"): a heading, one
 *  card per KPI (big number, trend line, amber dashed warn level, one line); with `charts` (a /v1/pages/ address of
 *  kind "charts") a tap on a card, or the "Charts over time ›" button, opens the shared charts view at that metric. */
export interface BoardKpis {
  kind: "kpis"; key: string; title: string; note?: string; charts?: string; charts_title?: string; button?: boolean; button_label?: string;
  items: { key?: string; label: string; value?: number | string | null; unit?: string; tone?: PluginTone; line?: string;
    series?: (number | null)[]; warn?: number; ink?: BoardInk; metric?: string }[];
}
/** Two things side by side: what is there now and what could stand in its place. */
export interface BoardCompare {
  kind: "compare"; key: string; title?: string; line?: string;
  columns: { title: string; line?: string }[]; rows: { label: string; values: string[] }[];
}
export type BoardPanel = (BoardCompare | BoardHero | BoardStat | BoardSplit | BoardFigures | BoardRanked | BoardTrend | BoardTimeline
  | BoardTile | BoardNote | BoardBudget | BoardStacked | BoardLanes | BoardBars | BoardSegBars | BoardCards | BoardEvents | BoardKpis) & { go?: BoardGo; /** The tool's own list of what needs somebody, left out where the page has `needs_first`. */ old_needs?: boolean };
/** A board row; `widths` shares a row of two or more on a wide screen ([2, 1]: the first twice the second). */
export interface BoardRow { panels: BoardPanel[]; widths?: number[]; /** On a list page: stands below the list, whatever its panels are. */ under?: boolean }
/** The page header's own pills: this page's needs count, and a freshness pill with words. */
export interface PageHeadPills {
  needs?: number; fresh?: { text: string; tone?: PluginTone; details?: string };
  /** A check pill first (layout D): "1 bucket off the recipe" (amber) whose tap starts a plan, or all well (green). */
  check?: { text: string; tone?: PluginTone; details?: string; action?: Action };
  /** A Refresh button beside `fresh`: a press puts `source`'s answer in the page's place. `reading`: the tool is reading
   *  anew by itself, so the page is asked for again soon (lib/busy.ts). */
  refresh?: { label: string; source: string; reading?: boolean };
}
/** Who or what can use a thing (contract section 4, "Who can open it"): counts that filter, rows that open in place. */
export interface WhoRow {
  key: string; name: string; kind?: string; kind_label?: string; status?: string; level?: string; tone: PluginTone; partial?: string;
  why?: string; in?: string[]; reason?: string; lines?: { head?: string; text: string }[]; small?: string; remove?: { action: string; label: string }[];
}
export interface PageWho {
  version?: number; state?: string; title: string; line?: string; rows: WhoRow[]; page_size?: number;
  counts?: { key: string; label: string; value: number }[]; checked?: string; check_again?: { label: string; open: string };
  progress?: { title: string; line?: string; done?: number; of?: number }; notice?: { title: string; lines?: string[] };
  find?: { label: string; placeholder?: string; kinds?: { key: string; label: string }[]; reasons?: { key: string; label: string }[]; nobody?: string; everyone?: string };
  others?: string; how?: { title: string; steps?: string[]; cant_see_title?: string; cant_see?: string[]; end?: string };
  folded?: { title: string; facts: Fact[] };
}
/** A coloured note on a form or a detail page. `go: "level"` leads to the console's own steps for what Tidewater may do, `go: "region"` to its region in Settings. */
export interface NoteLink { key?: string; label: string; url?: string; go?: string; new_window?: boolean }
export interface PageNote { tone?: PluginTone; title?: string; line?: string; links?: NoteLink[] }
/** One step on AWS: words; what is copied; a button to a page of AWS's own console; and "Come back here" with its check. */
export interface AwsToolStep { title: string; /** Why it is there, in one sentence. */ why?: string; line?: string; copy?: { label?: string; text: string }[]; button?: { label: string; url: string; direct?: boolean };
  after?: string; fold?: { title: string; text: string }; check?: { label: string; open?: string; said?: string } }
/** All such steps of one page, and the AWS account they are done in. */
export interface AwsStepsDoc { version?: number; line?: string; account: "managed" | "main" | "sign-in"; number?: string; account_line?: string; steps: AwsToolStep[];
  undo?: string; message?: string; /** The star: its card's first words, and the whole prompt. */ task?: string; prompt?: string }
/** One numbered step on a detail page, with its state and the words at its right. */
export interface PageStep { key?: string; label: string; state: "wait" | "now" | "done" | "bad" | "skip"; text?: string }
/** Needs you stands at the top of the page; `clear` is said there when nothing does. */
export interface NeedsFirst { clear?: string }
/** A tool's page after lib/page-shape.ts: which parts are there depends on its kind. */
export interface PageDoc {
  kind: PageKind; title: string; line?: string;
  /** On the kinds "costs" and "catalog" only, which are the console's words: that tool's answer as it came (lib/costs-read.ts, lib/catalog.ts). */
  answer?: Record<string, unknown>;
  cards?: PageCard[]; bar?: { label: string; value: number | null; tone: PluginTone }[];
  charts?: PageChart[]; checks?: PageCheck[]; activity?: PageEvent[]; example?: boolean;
  headline?: PageHeadline; meters?: PageMeter[]; asks?: PageAsks; lists?: PageList[];
  /** The console draws Needs you at the top of this page; `clear` stands after "Nothing needs you." (lib/needs-first.ts). */
  needs_first?: NeedsFirst;
  /** "column": the work-queue parts in one column at every width; "display": the whole page for a
   *  wall tablet, no menu (contract "Display mode"); anything else is the two halves. */
  layout?: "column" | "display";
  rows?: PageRow[]; empty?: string; actions?: Action[];
  /** Under `empty` in a list with no rows: what to do, with one part of it (`link`) leading to the tool's own page in Settings. */
  empty_next?: { text: string; link?: string };
  /** A list with nothing in it yet, in place of its card. */
  none?: { title: string; line?: string; /** Where the tool looked, and when. */ looked?: { line: string; button?: BoardButton }; /** Small buttons under the card. */ more?: BoardButton[] };
  /** Which of the tool's tabs show now (contract section 5, "Tabs that come and go"). */
  tabs_now?: string[];
  /** A form's suggestion for one of its fields, and what is spent today for the sentence under it (amount-field.tsx). */
  suggested?: { key: string; value: string; label: string; line?: string }; now?: { spent: number; likely?: number; at_least?: boolean };
  /** A list's search box (on by default past 8 rows), filter chips and what a row is called ("12 of 340 buckets"). */
  paged?: Paged; parts?: WordPart[];
  search?: boolean | { placeholder?: string }; filters?: PageFilter[]; noun?: { one: string; many?: string };
  /** A list drawn as a table that sorts, and the sum at its foot (contract section 4, "Row buttons and columns"). */
  columns?: PageColumn[]; sum?: PageSum; long?: PageLong;
  /** Rows that can be picked, and what one plan does with them (contract section 4, "Several at once"). */
  several?: Several;
  /** The ticks go to this form first, then to one plan ("Several at once, with a form"). */
  several_form?: SeveralForm;
  /** "page": a row pressed is shown in the list's place, at ?open=<its key>, not in a pop-up card. */
  rows_as?: string;
  access?: Access;
  /** After the status on a page of its own: "for 12 days". */
  status_line?: string;
  status?: string; tone?: PluginTone; facts?: Fact[]; history?: { at: string; what: string }[]; details?: string;
  /** The page's thing on its way somewhere (contract section 4, "Busy"): words, true or false. */
  busy?: boolean | string;
  /** A form's first sentence in place of `line`, and `false` when nothing can be picked, so there is no button to go on. */
  intro?: string; can?: boolean;
  /** Numbered steps: with `note` they stand in place of the status, the facts and the log. */
  steps?: PageStep[];
  fields?: FieldDef[]; submit?: { label: string; plan: Record<string, unknown> };
  /** A form's: "calm" draws it as contract section 4, "A calmer form" says; any other word is ignored. */
  look?: string; promise?: FormPromise; /** The last line above its buttons. */ foot?: string;
  /** A form's fixed promises as small chips under the name preview, in place of `line`. */
  chips?: FormChip[]; chips_label?: string;
  hero?: PageHero; timeline?: PageTimeline; how?: PageHow; runs?: PageRun[];
  /** Peek (a detail page): what the run is doing right now, read again every 2 seconds while running. */
  log?: { at?: string; text: string }[]; running?: boolean;
  /** Link buttons: to another site in a new window, or to another of the tool's pages in a pop-up card. */
  links?: PageLink[]; views?: PageViews;
  /** One of the tool's own setup steps: a button to it, named by the step's title (docs/tool-steps.md). */
  setup_step?: string;
  /** Set by the console's server from the tool's status: it waits for its setup, or is off for now (docs/tool-steps.md). */
  not_set_up?: boolean; off_for_now?: boolean;
  who?: PageWho;
  /** Steps to do on AWS (contract section 4, "Steps on AWS"), in place of the status, the facts and the links. */
  aws_steps?: AwsStepsDoc;
  omittedLinks?: boolean;
  /** Set by the console: the page held more than it draws, so the end was left out (lib/page-shape.ts). */
  tooLong?: boolean;
  /** Set by the console: how many parts it could not draw and left out (a newer or older tool; lib/page-shape.ts). */
  leftOut?: number;
  /** Set by the console: the same count for each part of the page that lost some ("cards", "log"), for a card that draws only some parts. */
  leftOutIn?: Record<string, number>;
  /** Dashboard board and the header's own pills. */
  board?: BoardRow[]; head?: PageHeadPills;
  /** A switch for the whole page: the one shown, the ones to pick, and their words. The page is asked for again with `?period=`. */
  period?: string; periods?: string[]; period_words?: Record<string, string>;
  /** A folder with Upload and Download buttons (kind "files"; contract section 4, "Files"). */
  bucket?: string; region?: string; prefix?: string; /** Words on a files page; a coloured note on a form or a detail page. */ note?: string | PageNote; not_yet?: string;
  sign_in?: { state: string; title?: string; label?: string; line?: string;
    /** Set by the console: why the person is asked to sign in to AWS again (plugins/files_signin.py). */
    problem?: string;
    /** Set by the console too: nobody has said where the team signs in to AWS; the role in use, and that there is another. */
    no_address?: boolean; role?: string; change_role?: boolean };
  /** AWS does not open this bucket or folder ("bucket", "folder"): drawn in place of the list, with the folder they can use when it is known. */
  closed?: { reason?: string; title: string; line?: string; folder?: string; label?: string };
  upload?: FilesUpload; download?: { label: string; address: string; seconds?: number };
  /** A list that can be downloaded as a CSV file (contract section 4, "A list as a file"). */
  file?: ListFile;
  /** Lists on a card of their own under this page (contract section 4, "A list on a card of its own"). */
  own_lists?: OwnList[];
  /** Where this page's month report is (contract section 4, "A month report"). */
  month_report?: { source: string };
  commands?: { label: string; facts: Fact[] }; drive?: { label: string; line?: string };
}
/** Where a list's file is, what it is called, and which of the page's filters it knows. */
export interface ListFile {
  source: string; name: string;
  /** The page's filter -> the file's name for it, with its words where they are others than the page's. */
  filters?: Record<string, string | { key: string; values: Record<string, string> }>;
  /** The file is always the whole list. */ whole?: boolean;
  /** Said before a longer file than this many rows is made. */ slow?: { over: number; line: string };
  /** The words under the button by what is picked in a filter ("All {rows} of the last 24 hours"), and those for the plain list. */
  captions?: Record<string, Record<string, string>>; caption?: string;
  /** A card before every download: what the file holds, where it goes, and a reminder. */
  ask?: { title: string; holds?: string; where?: string; button?: string; note?: { title: string; line?: string } };
}
/** Another list of the tool, drawn on a card of its own under the page; `instead_of`: the page's rows with this pick are in that card, not in its own list. */
export interface OwnList { source: string; instead_of?: { filter: string; value: string } }
/** What Upload calls, how big a piece and a file may be, and why it is off when it is. */
export interface FilesUpload {
  on: boolean; label: string; line?: string;
  /** Where they may add files, when it is off with the reason "folder". */
  folders?: string[];
  /** Why it is off: aws-access, folder, bucket or unknown. A tool from before 2026-12-24 does not say. */
  reason?: string;
  start: string; part: string; finish: string; stop: string;
  part_bytes: number; max_bytes: number;
}
/** What a tool would do, before it is confirmed; after it, how it went. */
export interface PlanAnswer {
  status: string; plan: Record<string, unknown>; summary?: string | string[]; shown?: unknown; notes?: string[];
  confirm_name?: string | null;
  /** Plan fold: the changes as plain steps, one line each, and the exact calls, in order. With `steps` the plan
   *  card lists them and keeps `details` (or, without them, `summary`) under a closed row "Technical details". */
  steps?: string[]; details?: string[]; technical?: unknown;
  /** The second step of a question: what will happen, what will not change, and how to undo it. With `will` the plan
   *  card lists these in place of `summary`. */
  will?: string[]; wont?: string[]; undo?: string;
  /** A change AWS bills for: the cost in one sentence, shown first, and the confirm button's words, which
   *  repeat it ("Turn on for $4.80 a month"). */
  cost?: string; confirm_label?: string;
  /** The plan card's title ("Make orders-api?"); without it, the words of the button that was pressed. */
  title?: string;
  /** `null`: the plan is only shown and cannot be done, so the card has no confirm button. */
  apply?: string | null;
  /** Back to the form with its answers, and ways on from here: read by lib/plan-ways.ts. */
  back?: unknown; ways?: unknown;
  /** The change turns something off: the card and its confirm are red, with nothing typed. */
  warn?: boolean;
  /** With `good_to_know` the plan card is the calmer one (contract section 4, "A calmer plan"): `lead` under the title, the points under
   *  `good_title`, every answer in `chosen` (`name`: the thing's own name, drawn large), and a warning over the box for the name. */
  lead?: string; good_title?: string; good_to_know?: string[]; chosen?: { label: string; value: string; name?: true }[]; confirm_warning?: { title?: string; line?: string };
  /** Only from the console itself: the Undo of a plan for several. */ undoes?: boolean;
}

/** Words of a plan part: a text as is, a finite number as its digits; anything else none. */
const planWord = (v: unknown): string | undefined =>
  typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined;

/** The first `max` of a list, and one line that counts the rest. */
export const cutList = (list: string[], max: number, what: string) => (list.length > max ? [...list.slice(0, max), `and ${list.length - max} more ${what}`] : list);

/** Notes drawn under a plan; the rest are counted. */
const NOTES_MAX = 500;

/**
 * A tool's plan answer, read as far as it is sound:
 * the plan itself is kept exactly as sent (it goes back on the confirm); the summary is a text or a list of lines,
 * notes a list of lines (one text is one note), cost and the confirm button's words texts, the name to type back a
 * text or number with something in it. Parts of any other shape are left out, so one odd part never stops the card.
 */
export function cleanPlanAnswer(a: PlanAnswer): PlanAnswer {
  const lines = (v: unknown) => (Array.isArray(v) ? v : [v]).map(planWord).filter((s): s is string => s !== undefined);
  const summary = typeof a.summary === "string" ? a.summary : Array.isArray(a.summary) ? lines(a.summary) : undefined;
  const name = planWord(a.confirm_name)?.trim();
  const notes = lines(a.notes);
  const some = (v: unknown) => { const l = v === undefined || v === null ? [] : lines(v).filter((s) => s.trim()); return l.length ? l : undefined; };
  const said = (v: unknown) => planWord(v)?.trim() || undefined;
  const good = some(a.good_to_know);
  const chosen = (Array.isArray(a.chosen) ? a.chosen : []).flatMap((c) => { const o = obj(c), label = said(o.label), value = said(o.value); return label && value ? [{ label, value, named: o.name === true }] : []; });
  const name1 = chosen.find((c) => c.named), warning = { title: said(obj(a.confirm_warning).title), line: said(obj(a.confirm_warning).line) };
  return {
    ...a,
    lead: said(a.lead), good_title: said(a.good_title), good_to_know: good && cutList(good, NOTES_MAX, "points"),
    chosen: chosen.length ? [...chosen.slice(0, NOTES_MAX).map((c) => ({ label: c.label, value: c.value, ...(c === name1 ? { name: true as const } : {}) })),
      ...(chosen.length > NOTES_MAX ? [{ label: "And more", value: `${chosen.length - NOTES_MAX} more answers` }] : [])] : undefined,
    confirm_warning: warning.title || warning.line ? warning : undefined,
    // `technical` is a tool's newer name for the exact calls.
    steps: some(a.steps), details: Array.isArray(a.details) || typeof a.details === "string" ? some(a.details) : Array.isArray(a.technical) ? some(a.technical) : undefined,
    summary: Array.isArray(summary) && !summary.length ? undefined : summary,
    notes: a.notes === undefined || a.notes === null ? undefined : notes.length > NOTES_MAX
      ? [...notes.slice(0, NOTES_MAX), `and ${notes.length - NOTES_MAX} more notes`] : notes,
    cost: typeof a.cost === "string" && a.cost.trim() ? a.cost : undefined,
    title: typeof a.title === "string" && a.title.trim() ? a.title.trim() : undefined,
    confirm_label: typeof a.confirm_label === "string" && a.confirm_label.trim() ? a.confirm_label : undefined,
    confirm_name: name || undefined,
    warn: a.warn === true || undefined,
    will: some(a.will), wont: some(a.wont), undo: typeof a.undo === "string" && a.undo.trim() ? a.undo.trim() : undefined,
  };
}
/** One thing a tool asks of a person, in Needs you. */
export interface PluginNeed {
  id: string; title: string; /** Empty or left out when the title says it all: then no line, dot or gap stands for it. */ why?: string; plugin: string; plugin_name: string;
  choices?: { key: string; label: string; what: string; suggested?: boolean }[];
  action?: Action; own_words?: boolean; snooze?: boolean; undo?: string; details?: string;
  /** One of the tool's own setup steps: a button to it above the choices, which stay (docs/tool-steps.md). */
  setup_step?: string;
  /** The words of the button that opens it on Home ("See the repair"), and how serious it is; without them "Open" and amber. */
  button?: string; tone?: "broken" | "attention";
  /** Costs' two amounts of a month over its budget (lib/costs-budget.ts). */
  month_over?: { expected: string; budget: string; by: "aws" | "days" };
  /** Since when: a day or a time, only where the tool knows it. since_or_before: it may be earlier. */
  since?: string; since_or_before?: boolean;
  /** The console's mark of what the question asks; sent back with the answer, which is refused (409) when the
   *  question asks something else by then. */
  seen?: string;
}
/** How one tool is just now, in one line. */
export interface NowLine { plugin: string; label: string; tone: PluginTone; line: string; numbers: { label: string; value: number | string }[];
  /** Grey because this setup step of the tool is still to do (only sent with the tone idle). */ setup_step?: string }
/** What a grey tool reads when it waits for its setup, in place of "Idle". */
export const NOT_SET_UP = "Not set up";
/** One thing a tool runs by itself. */
export interface PluginAgent {
  plugin: string; key: string; label: string; tone: PluginTone; line?: string | null; last_run?: string | null;
  next_run?: string | null; tab?: string | null; count?: number | string | null;
  /** The agent page template: the agent's own summary page and its own tabs of the tool. */
  page?: string; tabs?: string[];
  /** Its tool waits for this setup step, so the agent is not set up either (sent with the tone idle). */
  setup_step?: string;
}


/** The tool list is read again this often while a tool has not answered yet or is not answering, so one that starts
 *  late or restarts is back by itself; else once a minute. */
export const QUIET_POLL = 10_000;
/** Whether a tool has not answered yet or has stopped answering. */
export const someQuiet = (list?: PluginList) => !!list && (!!list.waiting || list.plugins.some((p) => p.answering === false));
/** The registered tools that have not answered yet, by name (the console team's list names them). */
export const waitingTools = (list?: PluginList): Registration[] => {
  const here = new Set((list?.plugins || []).map((p) => p.id));
  return listOf<Registration>(list?.registered).filter((r) => isObj(r) && (r.state === "starting" || r.state === "down") && !here.has(r.id));
};
/** A registered tool the console refused, if this is one (the console team's list says so). */
export const refusedTool = (list: PluginList | undefined, id: string): Registration | undefined =>
  listOf<Registration>(list?.registered).find((r) => isObj(r) && r.id === id && r.state === "refused");
/** Which tools are there and answering, as one line of text: it changes when a tool comes, goes, stops or is back. */
export const listMark = (list?: PluginList) => list && list.plugins.map((p) => `${p.id}:${p.answering !== false}`).join(" ");

/** The tools that are plugged in. */
export const usePlugins = (me?: Me) =>
  useQuery({ queryKey: ["plugins"], enabled: !!me, retry: false, staleTime: 30_000,
    refetchInterval: (q) => untilRead(q) || (someQuiet(q.state.data) ? QUIET_POLL : 60_000),
    queryFn: () => getJson<unknown>("/api/v1/plugins").then(cleanPluginList) });

// What the server checks in a manifest (tidewater_console/plugins/registry.py): ids and tab keys.
const TOOL_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const TAB_KEY = /^[a-z0-9][a-z0-9_-]{0,62}$/;
const listOf = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);

/**
 * The tool list as far as it is sound: a tool with no usable id, a
 * tab with no usable key or label, and the same tool or tab again are left out (the first wins, as the server's own
 * rules say), so one odd entry can no longer stop the menu, and with it every page. The rest keeps the server's order.
 */
export function cleanPluginList(raw: unknown): PluginList {
  const doc = isObj(raw) ? raw : {};
  const seen = new Set<string>();
  const plugins: PluginInfo[] = [];
  for (const p of listIn(doc.plugins)) {
    if (!isObj(p) || typeof p.id !== "string" || p.id.length > 40 || !TOOL_ID.test(p.id) || seen.has(p.id)) continue;
    seen.add(p.id);
    const name = wordIn(p.name) || p.id;
    const keys = new Set<string>();
    const tabs = listIn(p.tabs).filter((t): t is PluginInfo["tabs"][number] => {
      if (!isObj(t) || typeof t.key !== "string" || !TAB_KEY.test(t.key) || !wordIn(t.label) || keys.has(t.key)) return false;
      keys.add(t.key);
      return true;
    }).map((t) => ("was" in t ? { ...t, was: listIn(t.was).filter((k): k is string => typeof k === "string" && TAB_KEY.test(k)) } : t));
    const label = isObj(p.section) ? wordIn(p.section.label) : undefined;
    const group = isObj(p.section) ? wordIn(p.section.group) : undefined;
    plugins.push({ ...(p as unknown as PluginInfo), id: p.id, name, section: { label: label || name, ...(group ? { group } : {}) }, tabs,
      ...("away" in p ? { away: listIn(p.away).filter((k): k is string => typeof k === "string") } : {}),
      request_types: listOf(p.request_types) });
  }
  // One heading however a tool writes it: "Café" with the accent apart, "AWS" and "aws" (headings are drawn in capitals)
  // made two that looked the same. The first tool's spelling is the one shown.
  const headings = new Map<string, string>();
  for (const p of plugins) {
    const group = p.section?.group;
    if (!group) continue;
    const same = group.normalize("NFC").replace(/[\u{ad}\u{200b}\u{2060}\u{feff}]/gu, "").replace(/\s+/g, " ").toUpperCase();
    if (!headings.has(same)) headings.set(same, group);
    p.section!.group = headings.get(same)!;
  }
  const waiting = typeof doc.waiting === "number" && doc.waiting > 0 ? Math.floor(doc.waiting) : 0;
  return { ...(doc as unknown as PluginList), waiting, plugins };
}
/** Needs you over all tools, with those that gave no answer. */
export interface NeedsFeed { items: PluginNeed[]; total: number; not_answering: string[]; starting?: string[] }
/** The feed without what is hidden by "Not now" (lib/not-now.ts), so every place that lists or counts it leaves out the same. */
export const usePluginNeeds = (me?: Me) => {
  const hidden = useHiddenNeeds();
  const select = useCallback((d: NeedsFeed): NeedsFeed => {
    const items = d.items?.filter((n) => !hidden.has(needKey(n)));
    return !items || items.length === d.items.length ? d : { ...d, items, total: d.total - (d.items.length - items.length) };
  }, [hidden]);
  return useQuery({ queryKey: ["plugins", "needs"], enabled: !!me, retry: false, select,
    refetchInterval: (q) => (q.state.data?.starting?.length ? QUIET_POLL : 60_000),
    // starting: tools too slow for this in their first moments (plugins/first_answers.py); what they need is not known yet.
    queryFn: () => getJson<NeedsFeed>("/api/v1/plugins/needs") });
};
/** How each tool is just now; for the console team only. */
export const usePluginNow = (me?: Me) =>
  useQuery({ queryKey: ["plugins", "now"], enabled: isTeam(me), retry: false, refetchInterval: 30_000,
    queryFn: () => getJson<{ lines: NowLine[] }>("/api/v1/plugins/now") });
/** What the tools run by themselves; for the console team only. */
export const usePluginAgents = (me?: Me) =>
  useQuery({ queryKey: ["plugins", "agents"], enabled: isTeam(me), retry: false, refetchInterval: 30_000,
    queryFn: () => getJson<{ rows: PluginAgent[] }>("/api/v1/plugins/agents") });

/** The console address of a plug-in's tab. */
export const tabPath = (plugin: string, tab: string) => `/p/${encodeURIComponent(plugin)}/${encodeURIComponent(tab)}`;

/** The address of a panel's `go`: the tab, with what it asks for. */
export const goPath = (plugin: string, go: BoardGo) => {
  const ask = new URLSearchParams(go.ask).toString();
  return tabPath(plugin, go.tab) + (ask && `?${ask}`);
};

/** The console's setup page, opened at one of a tool's own steps. Only ids go in, never an address a tool sent. */
export const setupPath = (tool: string, step: string) => `/first-run?step=${encodeURIComponent(tool)}/${encodeURIComponent(step)}`;

/** The console's page for one of a tool's agents (the agent page template). */
export const agentPath = (plugin: string, agent: string) => `/agents/${encodeURIComponent(plugin)}/${encodeURIComponent(agent)}`;

/** The menu tabs the plug-ins add, each inside its own plug-in's menu entry. */
export function pluginTabs(list?: PluginList): PluginTab[] {
  return cleanPluginList(list).plugins.flatMap((p) =>
    p.tabs.map((t) => ({ plugin: p.id, sectionLabel: p.section?.label || p.name, group: p.section?.group, key: t.key, label: t.label, to: tabPath(p.id, t.key) })));
}

/** A plug-in's tone as a menu dot: broken is red, attention amber (it needs a look), fine green; one that has not run is grey, as nothing is known to be fine. */
const DOT: Record<PluginTone, [AgentDot, string]> = {
  broken: ["failed", "Failed"], attention: ["held", "Needs a look"], ok: ["fine", "Fine"], idle: ["off", "Not run yet"],
};
/**
 * Each tool's heading for its agents, in menu order: tools without a group under their own menu name first, then the
 * grouped ones under the group's words (the agents named and grouped like the menu, the AWS tools'
 * under AWS).
 */
export function pluginHeadings(list?: PluginList): { plugin: string; heading: string }[] {
  const all = cleanPluginList(list).plugins.map((p) => ({ plugin: p.id, heading: p.section?.group || p.section?.label || p.name,
    grouped: !!p.section?.group }));
  return [...all.filter((p) => !p.grouped), ...all.filter((p) => p.grouped)].map(({ plugin, heading }) => ({ plugin, heading }));
}

/** The agents as the menu lists them. */
export function pluginAgentRows(rows?: PluginAgent[]): AgentRow[] {
  // The same tool's agent once: twice drew two rows with one key, and hiding
  // one hid both.
  const seen = new Set<string>();
  return (rows || []).filter((r) => { const k = `${r.plugin}:${r.key}`; return !seen.has(k) && !!seen.add(k); }).map((r) => ({
    plugin: r.plugin, key: r.key, label: r.label, dot: r.setup_step ? "off" : DOT[r.tone][0], words: r.setup_step ? NOT_SET_UP : DOT[r.tone][1],
    to: agentPath(r.plugin, r.key),
  }));
}

/** Under which address every tool has its pages. */
export const PAGES = "/v1/pages/";
/** A page address the plug-in gave (/v1/pages/...) as the console's own API address. */
export function pageApi(plugin: string, source: string): string | null {
  const rest = ownAddress(source, PAGES);
  return rest === null ? null : `${at.tool(plugin)}/pages/${rest}`;
}
/** One of the tool's pages under another part of the console's addresses ("list-file": the same list as a file); null for a page with a
 *  question behind it, or one the console does not follow. */
export function pageAs(plugin: string, source: string, part: "list-file" | "month-report" | "month-file"): string | null {
  const rest = source.includes("?") ? null : ownAddress(source, PAGES);
  return rest === null ? null : `${at.tool(plugin)}/${part}/${rest}`;
}
/** An address a files page gave for one of its buttons (/v1/files/...) as the console's own API address. */
export function filesApi(plugin: string, source: string): string | null {
  const rest = ownAddress(source, "/v1/files/");
  return rest === null || rest.includes("?") ? null : `${at.tool(plugin)}/files/${rest}`;
}
/** What follows `under` in an address a tool gave, or null when the browser could read it as another address. */
function ownAddress(source: unknown, under: string): string | null {
  if (typeof source !== "string" || !source.startsWith(under)) return null;
  // Reject paths the browser could normalize outside this tool before the server sees them.
  const path = source.slice(under.length).split("?", 1)[0];
  if (/[\\#\s\p{Cc}]|%(?![a-f\d]{2})|%(?:[01][a-f\d]|7f)/iu.test(source)
      || /%(?:2e|2f|5c)/i.test(path) || path.split("/").some(part => !part || part === "." || part === "..")) return null;
  return source.slice(under.length);
}
/** A link's web address if it is one the console opens (http or https only; never javascript:, data: and the like). */
export function linkUrl(url: unknown): string | null {
  if (typeof url !== "string" || !/^https?:\/\/[^/?#]/i.test(url) || /[\\\s\p{Cc}]/u.test(url)) return null;
  try {
    const u = new URL(url);
    return u.username || u.password ? null : u.href;
  } catch {
    return null;
  }
}
/** Letters of a help link's label that are kept (the rest is cut with dots), and of its address (a longer one is refused). */
export const HELP_LINK_LABEL_MAX = 80, HELP_LINK_URL_MAX = 2000;
/** The sites a help link may lead to: AWS's own console (console.aws.amazon.com and a region's or a service's
 *  name before it) and AWS's sign-in site, the ones the setup pages already open. */
const awsConsoleHost = (host: string, signIn: boolean) =>
  host === "console.aws.amazon.com" || host.endsWith(".console.aws.amazon.com") || (signIn && host === "signin.aws.amazon.com");
/**
 * A help link's address if it is a page of AWS's own console, else null (contract section 4, "A link beside a
 * field's help"). The address comes from a tool, so it is read strictly: `https://`, the site's name in small
 * letters with nothing before it (no name and password) and no port after it, then only plain visible letters (no
 * space, no backslash, no control or non-English letter), and not too long. What the browser itself reads from it
 * must be the same site. `signIn`: whether AWS's sign-in site counts too; a link that is said to open the console leaves it out.
 */
export function awsConsoleUrl(url: unknown, { signIn = true }: { signIn?: boolean } = {}): string | null {
  if (typeof url !== "string" || url.length > HELP_LINK_URL_MAX) return null;
  const m = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/?#][\x21-\x5b\x5d-\x7e]*)?$/.exec(url);
  if (!m || !awsConsoleHost(m[1], signIn)) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === m[1] && !u.port && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
/** The same for one page of it: CloudFormation in a region, where a stack is made, looked at or deleted. */
export function awsStacksUrl(url: unknown): string | null {
  const page = awsConsoleUrl(url, { signIn: false });
  return page && /^https:\/\/[a-z0-9-]+\.console\.aws\.amazon\.com\/cloudformation\/home\?/.test(page) ? page : null;
}
/** A field's help link as the tool sent it, kept only when it has a label in words: the label cut when long, the
 *  address as it came when it is text (it is checked where it is drawn; one that is refused leaves the label as plain words). */
export function cleanHelpLink(raw: unknown): HelpLinkDef | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const { label, url } = raw as Record<string, unknown>;
  if (typeof label !== "string" || !label.trim()) return undefined;
  const words = label.trim().replace(/[\s\p{Cc}]+/gu, " ");
  return { label: words.length > HELP_LINK_LABEL_MAX ? words.slice(0, HELP_LINK_LABEL_MAX).replace(/\p{Cs}$/u, "") + "…" : words,
    ...(typeof url === "string" && url.length <= HELP_LINK_URL_MAX ? { url } : {}) };
}
/** The console's signed send route for a chat tab (it sends to the tab's own source + "/send"). */
export const chatApi = (plugin: string, tab: string) =>
  `/api/v1/plugins/${encodeURIComponent(plugin)}/chat/${encodeURIComponent(tab)}`;
/**
 * A form address the plug-in gave (/v1/forms/...) as the console's own API address. Held to the same rule as a page's:
 * "/v1/forms/../../other-tool/pages/x" from one tool's page was read by the
 * browser as the other tool's address, and what came back was drawn as the first tool's form.
 */
export function formApi(plugin: string, source: string): string | null {
  const rest = ownAddress(source, "/v1/forms/");
  return rest === null ? null : `/api/v1/plugins/${encodeURIComponent(plugin)}/forms/${rest}`;
}

/** The console's tone names (StatusPill) for a plug-in's. */
export const TONE: Record<PluginTone, "ok" | "warn" | "crit" | "muted"> = { ok: "ok", attention: "warn", broken: "crit", idle: "muted" };
/** The same for a tone as a tool's screen sent it; one this console does not know is grey. */
export const toneIn = (v: unknown): "ok" | "warn" | "crit" | "muted" => (typeof v === "string" && Object.hasOwn(TONE, v) ? TONE[v as PluginTone] : "muted");
/** The fill of a dot or bar in a tool's tone. */
export const TONE_DOT: Record<PluginTone, string> = { ok: "bg-ok", attention: "bg-warn", broken: "bg-crit", idle: "bg-muted" };
/** The colour of words in a tool's tone. */
export const TONE_TEXT: Record<PluginTone, string> = { ok: "text-ok", attention: "text-warn", broken: "text-crit", idle: "text-muted" };
