import { UPDATE_MAY_HELP } from "@/lib/cant-show";
import { isObj, type Obj } from "@/lib/shape";
import { ApiError, getJson } from "@/lib/api";
import { LINE_MAX, shorten, WORDS_MAX } from "@/lib/limits";
import { getTogether } from "@/lib/together";
import { fmt, noReading } from "@/lib/numbers";
import type { PageDoc, PageKind } from "@/lib/plugins";
import type { QueryCheck, QueryRun } from "@/lib/query-page";

// A tool's page as the console can draw it. A plug-in page is
// data from another program: one part of the wrong shape (a list where an object belongs, an object where words
// belong, null in a list) used to stop the whole page with "This page didn’t open". Every page the console
// reads goes through cleanPage first: each known part is kept only in a shape its drawing parts can use (words,
// finite numbers, lists of objects with the fields they need); a part or an item that is not is left out, so the
// rest of the page still draws. Keys the console does not know are passed on as sent (a newer tool's extras).

type Spec = (v: unknown) => unknown;

const KINDS: PageKind[] = ["summary", "list", "detail", "form", "chat", "files", "query"];
const TONES = new Set(["ok", "attention", "broken", "idle"]);

/** Text as sent, a finite number as text; anything else (objects, lists, true) is not words. For keys and addresses. */
export const exact: Spec = (v) => (typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined);
/** Text no longer than is drawn; the page then says that something is left out. */
const upTo = (v: string, max = WORDS_MAX): string => {
  if (v.length <= max) return v;
  cut = true;
  return shorten(v, max);
};
/** Whether anything in it can be seen: not only spaces, zero-width letters or fillers. */
const canBeSeen = (v: string): boolean => /[\p{L}\p{N}\p{P}\p{S}]/u.test(v.replace(/[\u{115f}\u{1160}\u{3164}\u{ffa0}\u{2800}]/gu, ""));
/** Words to read. */
export const text: Spec = (v) => { const t = exact(v) as string | undefined; return t === undefined ? t : upTo(t); };
/** A chat message or a line of a log. */
const long: Spec = (v) => { const t = exact(v) as string | undefined; return t === undefined ? t : upTo(t, LINE_MAX); };
/** A finite number (never NaN, Infinity or text that looks like one). */
export const num: Spec = (v) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
/** A value drawn as it is: words or a finite number, kept as it came; not what is no reading ("NaN", true, a list). */
export const value: Spec = (v) => (v === "" || !noReading(v) ? (typeof v === "string" ? upTo(v) : v) : undefined);
/** The limit after "of": nothing rather than "of —". */
const limit: Spec = (v) => (v === "" ? undefined : value(v));
/** A figure in words; one sent as a number is written as on every card. */
const figure: Spec = (v) => (typeof v === "number" && Number.isFinite(v) ? fmt(v) : (value(v) as string | undefined));
/** A number its part cannot do without. Sent, but no number (null, words, a list): null, "no reading", and the part stays; it used
 *  to vanish and the page blamed the console. Not sent at all: the part is left out. */
const known: Spec = (v) => num(v) ?? null;
/** Yes or no, and nothing else. */
export const flag: Spec = (v) => (typeof v === "boolean" ? v : undefined);
/** One of the four states a tool can give a thing. */
export const tone: Spec = (v) => (typeof v === "string" && TONES.has(v) ? v : undefined);
/** A number or null (a gap in a series). */
const point: Spec = (v) => (v === null ? null : num(v));
/** Anything plain enough to keep (a fact's value: drawn as text, an object as JSON). */
const any: Spec = (v) => v;
const opaque: Spec = (v) => (isObj(v) ? v : undefined);

// How much of one page is drawn. A page of 90,000
// small parts, still under the 2 MB limit, crashes the tab, and with it the menu and every other tool.
// Past these limits the rest is left out and the page says so (`tooLong`).
/** Parts drawn on one page; a board panel or a chart counts as PANEL_PARTS. */
export const PARTS_MAX = 10_000;
/** What one panel or chart counts for. */
export const PANEL_PARTS = 20;
/** Numbers kept in one line of readings, and lines kept of a chat: the newest. */
export const SERIES_MAX = 5_000;
/** Lines of a chat, fields of a form and choices of one field that are kept. */
export const LINES_MAX = 500;
export const FIELDS_MAX = 500;
export const CHOICES_MAX = 5_000;
// Parts left out because the console cannot draw them: a panel of
// a kind it does not know (a newer tool), or an item without what its part needs (an older one, or a field renamed).
// The page says how many (`leftOut`); they used to vanish without a word.
let left = 0;
let room = PARTS_MAX, cut = false;   // of the page being cleaned (cleanPage starts them afresh)
const newest = <T,>(v: T[], max: number): T[] => {
  if (v.length <= max) return v;
  cut = true;
  return v.slice(-max);
};
const first = <T,>(v: T[], max: number): T[] => {
  if (v.length <= max) return v;
  cut = true;
  return v.slice(0, max);
};

/** Shapes whose loss is said elsewhere: links have a notice of their own. */
const told = new Set<Spec>();

/** A list of items of one shape; an item that is not is left out. Not a list: nothing. `parts`: how much of the page
 *  one item takes; 0 for a list whose drawing part shows only so many at a time, or draws nothing for it. */
function list(of: Spec, unique?: string, parts = 1): Spec {
  return (v) => {
    if (!Array.isArray(v)) return undefined;
    const seen = new Set<string>();
    const out: unknown[] = [];
    for (const item of v) {
      if (parts && room < parts) { cut = true; break; }
      const before = left;
      const c = of(item);
      if (c === undefined) {
        // One part, however many of its own it lost. Null and loose words in a list are no part of anything.
        left = before + (isObj(item) && !told.has(of) ? 1 : 0);
        continue;
      }
      room -= parts;
      if (unique) {
        const k = String((c as Obj)[unique]);
        if (seen.has(k)) continue;   // a key twice: the first one wins
        seen.add(k);
      }
      out.push(c);
    }
    return out;
  };
}
/** A series of numbers kept in place: an item that is not a number becomes a gap, so the days stay in line. */
const series: Spec = (v) => (Array.isArray(v) ? newest(v, SERIES_MAX).map((x) => point(x) ?? null) : undefined);

/** An object with these fields cleaned; a missing required field leaves the whole object out. */
export function obj(fields: Record<string, Spec>, required: string[] = [], defaults: Obj = {}): Spec {
  return (v) => {
    if (!isObj(v)) return undefined;
    const out: Obj = { ...v };
    for (const [k, spec] of Object.entries(fields)) {
      const c = v[k] === undefined || (v[k] === null && spec !== known) ? undefined : spec(v[k]);
      if (c === undefined) {
        if (required.includes(k)) return undefined;
        if (k in defaults) out[k] = defaults[k]; else delete out[k];
      } else out[k] = c;
    }
    return out;
  };
}
const either = (...specs: Spec[]): Spec => (v) => {
  for (const s of specs) { const c = s(v); if (c !== undefined) return c; }
  return undefined;
};

/** A value sent as null, or as something that is no reading, is one the tool does not know (yet): the part stays and shows `as`, where it was left out and the page
 *  blamed a console too old to draw it. A value not sent at all still leaves it out. */
const unknownAs = (as: string, of: Spec): Spec => (v) =>
  of(isObj(v) && v.value !== undefined && (v.value === "" || value(v.value) === undefined) ? { ...v, value: as } : v);

const plan = opaque;
const action = obj({ key: exact, label: text, plan, form: exact, ask_first: flag, undo: text, confirm_name: exact, primary: flag,
  setup_step: exact, tab: exact, text: exact, warn: flag, ask: obj({ yes: text, no: text }, ["yes"]), menu: flag, not_now: text }, ["label"], {});
/** A button, with its label as its key when it has none. */
export const actionWithKey: Spec = (v) => {
  const a = action(v) as Obj | undefined;
  if (!a || (!a.plan && !a.form && !a.setup_step && !a.tab)) return undefined;   // a button that does nothing is not drawn
  return { ...a, key: a.key ?? a.label };
};
const toneFlag = obj({ label: text, tone }, ["label"], { tone: "idle" });
const card = unknownAs("", obj({ label: text, value, unit: text, tone, details: text, of: limit, context: text, series }, ["label", "value"]));
const reading = list((p) => (Array.isArray(p) && text(p[0]) !== undefined ? [text(p[0]), point(p[1]) ?? null] : undefined), undefined, 0);
const readings: Spec = (v) => (Array.isArray(v) ? reading(newest(v, SERIES_MAX)) : undefined);
const chart = obj({ key: exact, title: text, unit: text, kind: text, window: text, details: text,
  series: list(obj({ label: text, tone: text, points: readings }, ["label", "points"])),
  limit: obj({ value: num, label: text }, ["value"]) }, ["key", "title", "series"]);
const check = obj({ label: text, tone, line: text, at: text, details: text }, ["label"], { tone: "idle", line: "" });
const event = obj({ at: text, what: text, tone, details: text }, ["what"], { at: "" });
const busy: Spec = (v) => (typeof v === "boolean" || typeof v === "string" ? v : undefined);
/** A bar under a value: how much of a limit is used. Without both numbers there is no bar, and the words stay. */
const bar = obj({ value: num, of: num, tone }, ["value", "of"]);
/** What each step of a row came to; one that is no word keeps its place, as nothing. */
const stepStates: Spec = (v) => (Array.isArray(v) && v.length ? first(v, 50).map((s) => (typeof s === "string" ? s : "")) : undefined);
/** A row's cells by column: words, a number, or words with what they sort by. */
const cell = either(num, text, obj({ text, sort: either(num, text), label: text, meter: bar, warn: text, parts: stepStates }, ["text"]));
const cells: Spec = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, c]) => [k, cell(c)]).filter(([, c]) => c !== undefined)) : undefined);
/** The words of a row of figures by column (`look: "columns"`). */
const wordCells: Spec = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, c]) => [k, text(c)]).filter(([, c]) => c !== undefined)) : undefined);
/** The same words in pieces, the ones that matter in bold (contract section 4, "Words in bold"). */
const parts = list(obj({ text, strong: flag }, ["text"]), undefined, 0);
const row = obj({ key: exact, title: text, parts, status: text, tone, busy, open: exact, action: actionWithKey, actions: list(actionWithKey, "key", 0), cells, details: text, ink: text,
  rich: obj({ figures: list(unknownAs("—", obj({ label: text, value }, ["label", "value"])), undefined, 0), facets: list(text, undefined, 0) }),
  side: text, flag: toneFlag, line: text, facets: opaque, words: text, file: flag, changed: text, status_line: text, open_label: text, meter: obj({ value: num, of: num, tone }, ["value", "of"]), pick: obj({ name: exact, id: exact, not: text, has: flag }),
  day: obj({ key: exact, label: text, line: text, clock: text, flag: toneFlag }, ["key", "label"]), from: flag,
  tags: either(opaque, list(obj({ key: exact, value: text }, ["key"]), undefined, 0)) }, ["key", "title"], { status: "", tone: "idle" });
const listRow = obj({ key: exact, title: text, line: text, side: text, ink: text, flag: toneFlag, open: exact, details: text }, ["key", "title"]);
const span = obj({ from: text, to: text, what: text, ink: text, tone }, ["from", "to"]);
const lane = obj({ key: exact, label: text, ink: text, spans: list(span) }, ["key", "label"], { spans: [] });
const totals = list(unknownAs("—", obj({ label: text, value }, ["label", "value"])));
const timeline = obj({ title: text, lanes: list(lane), totals }, ["lanes"]);
const fact = obj({ label: text, value: any, details: text, meter: bar, copy: flag, group: text, group_line: text, fold: flag, action: actionWithKey }, ["label"]);
const link = obj({ key: exact, label: text, url: exact, open: exact, new_window: flag, details: text, in_place: flag, settings: flag }, ["label"]);
told.add(link);
// "Who has access" (contract section 4). Without its rows or its line on public access it is no such card, and the
// page's facts and buttons are drawn as before. Two rows with one key are both kept: a grant is never dropped without a word.
const access = obj({ title: text, sub: text, add: actionWithKey,
  public: obj({ state: (v) => (v === "closed" || v === "open" ? v : undefined), line: text, details: list(text, undefined, 0) }, ["line"], { state: "unknown" }),
  rows: list(obj({ key: exact, name: text, about: text, details: list(text, undefined, 0), level: exact, note: text, remove: actionWithKey,
    levels: list(obj({ value: exact, label: text, action: actionWithKey }, ["value", "label"]), "value", 0) }, ["name"])),
  empty: text, more: obj({ title: text, items: list(obj({ title: text, text }, ["title", "text"])) }, ["items"], { title: "What this list doesn't show" }) },
["public", "rows"], { title: "Who has access" });
const filter: Spec = (v) => {
  const f = obj({ key: exact, label: text, values: list(text), as: exact, all: text }, ["key"])(v) as Obj | undefined;
  return f && { ...f, label: f.label ?? f.key };
};
/** A list the tool cuts into pages itself (contract section 4, "A list in pages"). */
const paged = obj({ source: exact, search: obj({ key: exact, value: text, placeholder: text }, ["key"], { value: "" }),
  filters: list(obj({ key: exact, label: text, all: text, picked: exact, more: num, as: exact,
    choices: list(obj({ value: exact, label: text }, ["value", "label"]), "value", 0) }, ["key", "label", "choices"]), "key", 0),
  page: num, pages: num, size: num, total: num, from: num, to: num, until: exact, previous: exact, next: exact }, ["source"], { filters: [] });
const chip = either(text, obj({ label: text, details: text }, ["label"]));

// The dashboard board's panels (contract section 4, "Dashboard board").
/** A panel that sends `missing` in place of its numbers may leave those out: `blank` stands in for them, and the card says why. */
const orMissing = (blank: Obj, of: Spec): Spec => (v) => of(isObj(v) && missing(v.missing) !== undefined ? { ...blank, ...v } : v);
const button = obj({ label: text, open: exact, action: actionWithKey, primary: flag, in_place: flag, settings: flag, go: (v) => (v === "region" ? v : undefined) }, ["label"]);
// Long lists and ways to another tab. A word of the address that the console uses itself cannot be a tool's.
const OWN_WORDS = new Set(["q", "open", "display", "part"]);
const askWord: Spec = (v) => (typeof v === "string" && /^[a-z][a-z0-9_-]{0,30}$/.test(v) && !OWN_WORDS.has(v) ? v : undefined);
const pageNo: Spec = (v) => (typeof v === "number" && Number.isSafeInteger(v) && v > 0 ? v : undefined);
/** A tool that does not say whether there is a page before or after is taken at its count of pages. */
const pager: Spec = (v) => {
  const p = pagerAsSent(v) as { page: number; pages: number; previous?: boolean; next?: boolean } | undefined;
  return p && { ...p, previous: p.previous ?? p.page > 1, next: p.next ?? p.page < p.pages };
};
const pagerAsSent = obj({ page: pageNo, pages: pageNo, from: num, to: num, total: num, previous: flag, next: flag, previous_label: text, next_label: text, ask: askWord },
  ["page", "pages", "ask"], { previous_label: "Previous", next_label: "Next" });
const go = obj({ tab: exact, label: text, ask: (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).slice(0, 10)
  .map(([k, x]) => [k, exact(x)]).filter(([, x]) => typeof x === "string" && x.length <= 200)) : undefined) }, ["tab"]);
const missing = obj({ line: text, settings: flag }, ["line"]);
/** Exactly two of something, side by side; fewer or more is no comparison. */
const pair = (of: Spec): Spec => (v) => {
  const two = Array.isArray(v) && v.length === 2 ? v.map((x) => of(x)) : [];
  return two.length && two.every((x) => x !== undefined) ? two : undefined;
};
const searchWord: Spec = (v) => (v === "q" ? v : askWord(v));
/** A form's suggested amount: its words, and under the field's own key the amount. */
const suggested: Spec = (v) => {
  if (!isObj(v)) return undefined;
  const label = text(v.label), line = text(v.line), at = Object.entries(v).find(([k, x]) => k !== "label" && k !== "line" && exact(x) !== undefined);
  return label && at ? { key: at[0], value: exact(at[1]), label, ...(line ? { line } : {}) } : undefined;
};
const segment = obj({ label: text, value: num, tone, ink: text, display: figure }, ["label"]);
/** Bars on a line of time (`look: "timeline"`), and the buttons that ask for another day or other rows. */
const daySpan = obj({ from: text, to: text, state: exact, label: text, what: text, open: exact, clash: flag, usual: pair(text) }, ["from", "to"]);
const dayStep = obj({ n: num, label: text, line: text, spans: list(daySpan) }, ["label"], { spans: [] });
const dayPick = obj({ key: exact, label: text, open: exact, on: flag, count: num }, ["key", "label", "open"]);
const PANELS: Record<string, Spec> = {
  hero: obj({ key: exact, label: text, value: value, number: flag, unit: text, line: text, range: text, missing,
    legend: text,
    ranges: list(obj({ key: exact, label: text, line: text, series, from: text, to: text,
      forecast: obj({ points: series, label: text, end: text }, ["points"]) }, ["key", "label", "series"])),
    status: obj({ over: text, title: text, segments: list(segment), line: text, tone, button }, ["title"]),
    empty: obj({ title: text, line: text, button }, ["title"]) }, ["label"]),
  stat: obj({ key: exact, label: text, value, unit: text, of: limit, line: text, tone, button, missing,
    change: obj({ direction: (v) => v === "up" || v === "down" ? v : undefined, label: text }, ["direction", "label"]),
    meter: obj({ value: num, of: num, tone }, ["value", "of"]) }, ["label"]),
  split: obj({ key: exact, title: text, segments: list(segment), line: text, missing }, ["title"], { segments: [] }),
  figures: obj({ key: exact, title: text, line: text, empty: text, button, missing, corner: figure, corner_tone: tone, look: exact,
    from: text, to: text, now: text, known_to: text, days: list(dayPick, "key"), picks: list(dayPick, "key"), legend: list(obj({ state: exact, label: text }, ["state", "label"]), "state"),
    columns: list(obj({ key: exact, label: text, mono: flag }, ["key", "label"]), "key"),
    pager, search: obj({ key: searchWord, value: text, placeholder: text }, ["key"], { value: "" }),
    rows: list(obj({ key: exact, label: text, line: text, figure, tone, missing: text, button, go, note: text, meter: bar, n: num, state: exact, cells: wordCells, spans: list(daySpan), steps: list(dayStep) }, ["label"], { figure: "" })) }, ["title"], { rows: [] }),
  ranked: orMissing({ switch: [] }, obj({ key: exact, title: text, pick: exact, missing,
    switch: list(obj({ key: exact, label: text, title: text, empty: text,
      rows: list(obj({ key: exact, label: text, value: known, display: figure, open: exact, line: text, ink: text }, ["label", "value"]), undefined, 0) },
    ["key", "label", "title"], { rows: [] })) }, ["switch"])),
  trend: obj({ key: exact, title: text, pill: text, missing,
    items: list(obj({ key: exact, title: text, line: text, series }, ["title"])),
    paid: obj({ line: text, price: text, button }, ["line"]) }, ["title"], { items: [] }),
  timeline: obj({ key: exact, title: text, sub: text, lanes: list(lane), totals }, [], { lanes: [] }),
  // Layout D. A tile's pop-up holds rows of panels of its own.
  tile: obj({ key: exact, label: text, value, unit: text, of: limit, corner: figure, corner_tone: tone, line: text, tone, series,
    ink: text, missing, segments: list(obj({ label: text, tone, ink: text }, ["label"])),
    pop: (v) => popSpec(v) }, ["label"]),
  note: obj({ key: exact, over: text, title: text, line: text, tone, button, details: text, card: flag, small: flag, news: flag, at_step: num }, ["title"]),
  budget: orMissing({ spent: null, of: null }, obj({ key: exact, title: text, label: text, spent: known, forecast: num, of: known, line: text, tone, ink: text, missing },
    ["spent", "of"])),
  stacked: obj({ key: exact, title: text, corner: figure, from: text, to: text, start: text, end: text, line: text, empty: text, missing,
    series: list(obj({ label: text, ink: text, points: series }, ["label", "points"])) }, [], { series: [] }),
  lanes: obj({ key: exact, title: text, max: num, line: text, missing,
    ticks: list(obj({ at: known, label: text }, ["at", "label"])), zone: obj({ from: num, label: text, tone }, ["from"]),
    rows: list(obj({ label: text, value: point, display: figure, size: num, ink: text, tone }, ["label"])) }, [], { rows: [], max: 0 }),
  bars: obj({ key: exact, title: text, corner: figure, missing,
    switches: list(obj({ key: exact, label: text, pick: exact, items: list(obj({ key: exact, label: text }, ["key", "label"]), "key") },
      ["key", "label", "items"]), "key"),
    views: list(obj({ when: (v) => (isObj(v) && Object.values(v).every((x) => typeof x === "string") ? v : undefined),
      readouts: list(unknownAs("—", obj({ value, unit: text, line: text, tone }, ["value"]))),
      mark: obj({ value: num, label: text }, ["value"]),
      columns: list(obj({ label: text, value: num, likely: flag, ghost: num, display: figure, open: exact, ink: text, tone,
        parts: list(obj({ label: text, value: known, ink: text, tone }, ["value"])) }, ["label"])),
      axis: list(text), legend: list(obj({ label: text, ink: text, tone, ghost: flag }, ["label"])), line: text, empty: text },
    [], { columns: [] })) }, [], { views: [] }),
  // Two things side by side.
  compare: obj({ key: exact, title: text, line: text, columns: pair(obj({ title: text, line: text }, ["title"])),
    rows: list(obj({ label: text, values: pair((v) => (v === null ? "" : figure(v) ?? "")) }, ["label", "values"])) }, ["columns", "rows"]),
  segbars: obj({ key: exact, title: text, line: text, missing, names: list(text),
    items: list(obj({ label: text, tone, open: exact, segments: list(obj({ label: text, tone, ink: text }, ["label"])) }, ["label"], { segments: [] })) },
  [], { items: [] }),
  cards: obj({ key: exact, title: text, line: text, empty: text, missing,
    items: list(obj({ title: text, line: text, button, figures: list(unknownAs("—", obj({ value, line: text, tone }, ["value"]))) }, ["title"], { figures: [] })) },
  [], { items: [] }),
  events: obj({ key: exact, title: text, corner: figure, empty: text, missing,
    items: list(obj({ text: text, at: text, tone, details: text }, ["text"])) }, [], { items: [] }),
  // Health KPI cards: `charts` names the tool's charts-over-time page.
  kpis: obj({ key: exact, title: text, note: text, charts: exact, charts_title: text, button: flag, button_label: text,
    items: list(obj({ key: exact, label: text, value, unit: text, tone, line: text, series, warn: num, ink: text, metric: exact }, ["label"])) },
  ["title"], { items: [] }),
};
// A board row (`widths` shares a wide screen); a tile's pop-up is a title, a head and rows of its own.
const boardRow: Spec = (v) => obj({ panels: list(panel, undefined, PANEL_PARTS), widths: list(num), under: flag }, ["panels"])(v);
const popSpec: Spec = (v) => obj({ title: text, value, unit: text, line: text, tone, aside: panel, rows: list(boardRow) }, ["title"], { rows: [] })(v);
const panel: Spec = (v) => {
  if (!isObj(v) || typeof v.kind !== "string") return undefined;
  const spec = Object.hasOwn(PANELS, v.kind) ? PANELS[v.kind] : undefined;   // "constructor" is no panel kind
  if (!spec) return undefined;   // an unknown kind from a newer tool: left out, the rest still draws
  const p = spec(v) as Obj | undefined;
  return p && { ...p, key: p.key ?? (p.label || p.title || v.kind), ...("go" in v ? { go: go(v.go) } : {}) };
};

// The chat kind (contract section 4, "Chat"): a card's choices are numbered, so they are kept only when every one
// is words (one left out would shift the numbers the tool gets back).
const chatChoices: Spec = (v) => (Array.isArray(v) && v.every((c) => text(c) !== undefined) ? v.map(text) : undefined);
const chatLine = obj({ at: text, who: text, text: long, status: text, updates: list(text) }, ["text"], { who: "" });
const chatCard = obj({ id: exact, kind: text, job: text, project: text, title: text, text: text, choices: chatChoices,
  pick: num, words: flag, more: num }, ["id", "text"]);

/** A form field with no more choices than a list can hold. */
const fewer = (f: unknown) => (isObj(f) && Array.isArray(f.choices) && f.choices.length > CHOICES_MAX
  ? { ...f, choices: first(f.choices, CHOICES_MAX) } : f);

// Who can open it. Its rows are drawn a few at a time, so they take no room; one without a tone is grey. A version this
// console does not know is no `who`: the page's facts then say it.
const pick = obj({ key: exact, label: text }, ["key", "label"]);
const whoRow = obj({ key: exact, name: text, kind: exact, kind_label: text, status: exact, level: text, tone, partial: text, why: exact,
  in: list(exact, undefined, 0), reason: text, lines: list(obj({ head: text, text }, ["text"]), undefined, 0), small: text,
  remove: list(obj({ action: exact, label: text }, ["action", "label"]), undefined, 0) }, ["key", "name"], { tone: "idle" });
const whoOne = obj({ version: num, state: exact, title: text, line: text, rows: list(whoRow, undefined, 0), page_size: num, checked: text, others: text,
  counts: list(obj({ key: exact, label: text, value: num }, ["key", "label", "value"]), "key"),
  check_again: obj({ label: text, open: exact }, ["label", "open"]), progress: obj({ title: text, line: text, done: num, of: num }, ["title"]),
  notice: obj({ title: text, lines: list(text) }, ["title"]),
  find: obj({ label: text, placeholder: text, kinds: list(pick, "key"), reasons: list(pick, "key"), nobody: text, everyone: text }, ["label"]),
  how: obj({ title: text, steps: list(text), cant_see_title: text, cant_see: list(text), end: text }, ["title"]),
  folded: obj({ title: text, facts: list(fact) }, ["title", "facts"]) }, ["title", "rows"]);
const who: Spec = (v) => (isObj(v) && (v.version === undefined || v.version === 1) ? whoOne(v) : undefined);

// Steps on AWS. A list with a step this console can't read, another version or an account it does not know is not drawn at all: half a
// list would lead a person wrong. The page's facts then say it, as for an older console.
const awsStep = obj({ title: text, why: text, line: text, after: text, copy: list(obj({ label: text, text: exact }, ["text"]), undefined, 0), button: obj({ label: text, url: exact, direct: flag }, ["label", "url"]),
  fold: obj({ title: text, text }, ["title", "text"]), check: obj({ label: text, open: exact, said: text }, ["label"]) }, ["title"]);
const WHOSE = new Set(["managed", "main", "sign-in"]);
const awsStepsOne = obj({ version: num, line: text, account: exact, number: exact, account_line: text, steps: list(awsStep, undefined, 0), undo: text, message: long, task: text, prompt: long }, ["account", "steps"]);
const awsSteps: Spec = (v) => {
  if (!isObj(v) || (v.version !== undefined && v.version !== 1) || !WHOSE.has(v.account as string) || !Array.isArray(v.steps) || !v.steps.length) return undefined;
  const c = awsStepsOne(v) as { steps?: unknown[] } | undefined;
  return c?.steps?.length === v.steps.length ? c : undefined;
};

// What the Costs pages draw (lib/costs.ts), cleaned after lib/costs-read.ts has put the tool's answers together. An amount comes as text, so that no
// digit is lost on the way; what is no number is not known (null), never zero. The lists are drawn a page at a time or by a few, so they take no room.
const money: Spec = (v) => (typeof v === "string" ? (/^-?\d+(\.\d+)?$/.test(v.trim()) ? num(Number(v)) : undefined) : num(v));
/** A day as "2026-12-28". */
export const day: Spec = (v) => (typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) ? v : undefined);
const month: Spec = (v) => (typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : undefined);
/** A list that takes no room of the page's limit, for answers that come a page at a time. */
export const some = (of: Spec, unique?: string) => list(of, unique, 0);
const amounts: Spec = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, a]) => [k, money(a) ?? null])) : undefined);
/** One of these words; anything else is left out. */
export const oneOf = (...words: string[]): Spec => (v) => (typeof v === "string" && words.includes(v) ? v : undefined);
const costPart = some(obj({ name: text, amount: money, tool: exact, none: flag }, ["name"], { amount: null }));
const costLines = some(obj({ label: text, sub: text, amount: money, tool: exact }, ["label"], { amount: null }));
const costGroups = some(obj({ key: exact, name: text, amount: money, before: money, none: flag, open: exact }, ["key", "name"], { amount: null, before: null }), "key");
const idleThings = some(obj({ key: exact, name: text, what: text, why: text, tool: exact, project: text, owner: text, month: money, url: exact },
  ["key", "name"], { why: "", tool: "other", month: null }), "key");
const NO_GROUPS = { tool: [], project: [], owner: [] }, NO_SETTINGS = { read: "day", limit: null, budget: null, aws_idle: false, prices: {} };
const NO_PRESS = { ask: false, hide: false, unhide: false, settings: false, daily: false };
/** One cleaner for each thing the Costs pages read. */
export const costsShape = {
  groups: costGroups,
  one: obj({ by: obj({ tool: costPart, project: costPart, owner: costPart, service: costPart }), idle: idleThings, idle_not_shown: text }, [], { by: {}, idle: [] }),
  change: obj({ rows: costLines, smaller: money, total: money }, [], { rows: [], smaller: null, total: null }),
  untagged: obj({ can: costLines, never: costLines }, [], { can: [], never: [] }),
  again: obj({ questions: money, cost: money, at_most_cost: money, asked_today: flag, may: flag, words: text }, [], { questions: null, cost: null, at_most_cost: null, asked_today: false, may: true, words: "" }),
  costs: obj({ state: oneOf("ok", "never", "getting_ready", "refused", "limit", "cut_short", "other"), by_itself: oneOf("day", "week"), daily_words: text, needs_yes: flag, daily_most: money, new_yes: obj({ read: oneOf("day", "week"), words: text }, ["read", "words"]), note: text, example: flag, read_at: exact, counted_to: day, from: day, to: day,
    before_from: day, before_to: day, so_far: money, before: money, usual_day: money, likely: money,
    guess: obj({ amount: money, from: day, to: day, missing: some(day) }, [], { amount: null, missing: [] }),
    tags: obj({ project: flag, owner: flag }, [], { project: false, owner: false }), tags_since: month,
    tools: some(obj({ key: exact, name: text }, ["key", "name"]), "key"),
    groups: obj({ tool: costGroups, project: costGroups, owner: costGroups }, [], NO_GROUPS), biggest: obj({ tool: exact, project: exact, amount: money }, ["tool", "amount"]),
    untagged: obj({ amount: money, fixable: money }, [], { amount: null, fixable: null }),
    days: some(obj({ day, parts: amounts }, ["day"])), months: some(obj({ month, parts: amounts, tagged: money, guess: money }, ["month"])),
    idle: idleThings, idle_sum: money, idle_unknown: num, idle_words: some(text), looked: some(exact), asked_aws: flag, asked_about: text, not_shown: text, without_key: text, hidden: num, may: obj({ ask: flag, hide: flag, unhide: flag, settings: flag, daily: flag }, [], NO_PRESS),
    settings: obj({ read: oneOf("day", "week", "hand"), limit: money, budget: money, aws_idle: flag, prices: amounts }, [], NO_SETTINGS) },
  ["state"], { needs_yes: false, daily_most: null, example: false, so_far: null, before: null, usual_day: null, likely: null, guess: { amount: null, missing: [] }, tags: { project: false, owner: false }, tools: [],
    groups: NO_GROUPS, untagged: { amount: null, fixable: null }, days: [], months: [], idle: [], idle_sum: null, idle_unknown: 0, idle_words: [], looked: [], asked_aws: false, hidden: 0, may: NO_PRESS,
    settings: NO_SETTINGS }),
};
// Costs' two lists the tool searches and cuts into pages itself: Project and owner, and What changed with the card behind each change (lib/costs-lists.ts).
const moneys: Spec = (v) => (Array.isArray(v) ? v.slice(0, 62).map((a) => money(a) ?? null) : undefined);
const costsOld = obj({ title: text, words: text, connection: flag }, ["title"], { words: "", connection: false });
const listFoot = { said: text, old: costsOld, title: text, words: text, note: text, count: num, all: num, size: num, skip: num, previous: num, next: num };
const FOOT_LESS = { said: "", old: null, title: "", words: "", note: "", count: null, all: null, size: 25, skip: 0, previous: null, next: null, rows: null };
const NO_AMOUNTS = { amount: null, before: null, change: null };
const changeRow = { key: exact, name: text, tool: exact, project: text, none: flag, kind: oneOf("on", "over", "slowly", "down", "follows"), tag: text, words: text, amount: money, before: money, change: money };
const CHANGE_LESS = { ...NO_AMOUNTS, tool: "other", project: null, none: false, kind: "slowly", tag: "", words: "" };
const pairBox = obj({ amount: money, share: num, words: text, open: exact, show: exact }, [], { amount: null, share: null, words: "", open: null, show: null });
const toolGo = obj({ label: text, tool: exact, open: exact }, ["label", "tool", "open"]), doesButton = obj({ label: text, does: exact }, ["label", "does"]);
const partKind = oneOf("files", "old", "uploads", "class"), pillShape = obj({ tone: oneOf("ok", "warn", "neutral"), label: text }, ["label"], { tone: "neutral" });
/** The cleaners for Project and owner, What changed and the buckets that grew (lib/costs-lists.ts). */
export const costsListsShape = {
  pair: obj({ ...listFoot, amount: money, change_words: text, missing: some(oneOf("project", "owner")), boxes: obj({ both: pairBox, can: pairBox, never: pairBox }, ["both", "can", "never"]),
    rows: some(obj({ key: exact, name: text, none: flag, amount: money, before: money, change: money, same: flag, open: exact,
      owners: some(obj({ name: text, none: flag, amount: money, share: num }, ["name"], { none: false, amount: null, share: null })),
      more_owners: obj({ count: num, amount: money, share: num }, ["count"], { amount: null, share: null }) },
    ["key", "name"], { ...NO_AMOUNTS, same: false, owners: [], more_owners: null }), "key") }, [], { ...FOOT_LESS, amount: null, change_words: "", missing: [], boxes: null }),
  changed: obj({ ...listFoot, line: text, days_words: text, projects_words: text, change: money, smaller: obj({ count: num, change: money }, ["change"]),
    short: obj({ title: text, words: text, strong: text, amount: money, before: money, parts: some(obj({ key: exact, name: text, project: text, change: money }, ["name", "change"], { key: null, project: null })) },
      ["title"], { words: "", strong: "", amount: null, before: null, parts: null }),
    rows: some(obj({ ...changeRow, days: moneys, open: exact }, ["key", "name"], { ...CHANGE_LESS, days: [], open: null }), "key"),
    buckets: obj({ key: exact, name: text, words: text, amount: money, count: num, button: obj({ label: text, open: exact }, ["label", "open"]) }, ["name"], { key: null, words: "", amount: null, count: null, button: null }) },
  [], { ...FOOT_LESS, buckets: null, line: "", days_words: "", projects_words: "", change: null, smaller: null, short: null }),
  buckets: obj({ title: text, words: text, hide: text, days: num, show: exact, search: text, periods_label: text, periods: some(obj({ key: num, label: text }, ["key", "label"])),
    box: obj({ tone: exact, title: text, text, pill: text, button: doesButton }, ["title"], { tone: "warn", text: "", pill: "", button: null }),
    filters: some(obj({ key: exact, label: text, count: num }, ["key", "label"], { count: null }), "key"), legend: some(obj({ kind: partKind, label: text }, ["kind", "label"]), "kind"),
    heads: obj({ name: text, amount: text, why: text }, [], { name: "", amount: "", why: "" }), empty: obj({ title: text, text }, ["title"], { text: "" }),
    rows: some(obj({ id: exact, name: text, small: text, amount_words: text, under: text, why: text, bar: some(obj({ kind: partKind, share: num }, ["kind", "share"]), "kind"), pill: pillShape, button: toolGo },
      ["id", "name"], { small: "", amount_words: "Not known", under: "", why: "", bar: [], pill: null, button: null }), "id"),
    count: num, size: num, skip: num, previous: num, next: num },
  ["title", "rows"], { words: "", hide: "", days: null, show: "all", search: "Search", periods_label: "", periods: [], box: null, filters: [], legend: [], heads: { name: "", amount: "", why: "" }, empty: null, count: null, size: 25, skip: 0, previous: null, next: null }),
  why: obj({ ...changeRow, means: text, month: text, before_month: text, span: text, before_span: text,
    days: some(obj({ day, amount: money, before_day: day, before: money }, ["day"], { amount: null, before: null }), "day"),
    ask: obj({ title: text, words: text, button: text, may: flag, cost: money }, ["words", "button"], { title: "Want to know more?", may: false, cost: null }),
    answer: obj({ title: text, words: text, note: text, facts: some(obj({ name: text, value: text }, ["name", "value"])) }, ["words"], { title: "What AWS adds", note: "", facts: [] }) },
  ["key", "name"], { ...CHANGE_LESS, means: "", month: "This month", before_month: "the month before", span: "", before_span: "", days: [], ask: null, answer: null }),
};
// Costs' Savings with the card of one find, and Budgets, one line for each project (lib/costs-savings.ts).
const NO_FOOT = { count: null, size: 25, skip: 0, previous: null, next: null };
const footOnly = { count: num, size: num, skip: num, previous: num, next: num };
const listFilters = some(obj({ key: exact, label: text, count: num }, ["key", "label"], { count: null }), "key");
const titled = obj({ title: text, text }, ["title"], { text: "" }), titledWords = obj({ title: text, words: text }, ["title"], { words: "" });
const savingLink = obj({ label: text, url: exact, new_tab: flag }, ["label", "url"], { new_tab: false });
const savingBring = obj({ label: text, plan: opaque }, ["label", "plan"]);
const budgetLine = obj({ name: text, state: oneOf("passed", "likely", "ok", "not_known", "none"), label: text, budget: money, spent: money, likely: money, words: text, last_month: money,
  suggest: some(obj({ amount: money, words: text }, ["amount"], { words: "" })), help: text },
["name"], { state: "not_known", label: "", budget: null, spent: null, likely: null, words: "", last_month: null, suggest: [], help: "" });
const countTile = obj({ label: text, count: num, of: num, words: text }, ["label"], { count: null, of: null, words: "" });
/** The cleaners for Savings and Budgets (lib/costs-savings.ts). */
export const costsSavingsShape = {
  savings: obj({ ...footOnly, under: text, box: obj({ title: text, text, pill: text, button: obj({ label: text, does: exact }, ["label", "does"]) }, ["title"], { text: "", pill: "", button: null }), left_out: some(obj({ title: text, text, button: doesButton }, ["title"], { text: "", button: null })),
    tiles: some(obj({ key: exact, label: text, amount: money, unit: text, text }, ["key", "label"], { amount: null, unit: "", text: "" }), "key"),
    search: text, tools: some(obj({ key: exact, label: text }, ["key", "label"]), "key"), filters: listFilters,
    heads: obj({ what: text, why: text, pill: text, amount: text }, [], { what: "", why: "", pill: "", amount: "" }),
    rows: some(obj({ id: exact, name: text, what: text, why: text, small: text, pill: obj({ tone: oneOf("ok", "warn", "neutral"), label: text }, ["label"], { tone: "neutral" }), amount: money, amount_words: text, open: exact,
      link: savingLink, go: toolGo, more: toolGo, bring: savingBring }, ["id", "name"], { what: "", why: "", small: "", pill: null, amount: null, amount_words: null, open: null, link: null, go: null, more: null, bring: null }), "id"),
    empty: obj({ title: text, text, button: obj({ label: text, does: exact }, ["label", "does"]) }, ["title"], { text: "", button: null }), notes: some(text) },
  ["rows", "filters"], { ...NO_FOOT, under: "", box: null, left_out: [], tiles: [], search: "Search", tools: [], heads: { what: "", why: "", pill: "", amount: "" }, empty: null, notes: [] }),
  // The box Not in use on Overview, from the same place as the page Savings; without `tab` it is an older tool's.
  unused: obj({ amount: money, count: num, text, first: idleThings, not_shown: text, box: titled, empty: titled, tab: exact }, ["tab"], { amount: null, count: 0, text: "", first: [], not_shown: "", box: null, empty: null }),
  saving: obj({ title: text, small: text, facts: some(obj({ label: text, text }, ["label", "text"])), parts: some(obj({ title: text, lines: some(text) }, ["title", "lines"])), help: text,
    choices: some(obj({ key: exact, label: text, title: text, button: text, note: text, chosen: exact,
      options: some(obj({ key: exact, label: text, text, suggested: flag, plan: opaque }, ["key", "label", "plan"], { text: "", suggested: false }), "key") },
    ["key", "label", "title", "button", "options"], { note: "", chosen: null }), "key"),
    link: savingLink, go: toolGo, more: toolGo, bring: savingBring }, ["title"], { small: "", facts: [], parts: [], help: "", choices: [], link: null, go: null, more: null, bring: null }),
  budgets: obj({ ...footOnly, title: text, words: text, missing: some(exact), rows: some(budgetLine, "name"),
    old: obj({ title: text, words: text, pill: text, again: flag, connection: flag }, ["title"], { words: "", pill: "", again: false, connection: false }),
    warnings: some(obj({ id: exact, title: text, words: text, row: budgetLine }, ["id", "title", "row"], { words: "" }), "id"), more_words: text,
    tiles: obj({ whole: obj({ label: text, likely: money, budget: money, words: text }, ["label"], { likely: null, budget: null, words: "" }), with: countTile, over: countTile }, ["whole", "with", "over"]),
    empty: obj({ title: text, words: text, button: text, row: budgetLine }, ["title"], { words: "", button: null, row: null }), nothing: titledWords,
    filters: listFilters, column: text, last_month: text, untagged: text, not_here: text, readers: text, note: text },
  [], { ...NO_FOOT, size: 10, title: "", words: "", missing: [], rows: null, old: null, warnings: [], more_words: "", tiles: null, empty: null, nothing: null, filters: [], column: "", last_month: null,
    untagged: "", not_here: "", readers: "", note: "" }),
};
/** The Costs tool's own contract (tools/costs/docs/contract.md in tidewater-toolkit): its answers name it in place of a page kind. */
export const COSTS_CONTRACT = "costs-1";

// What the Catalog's pages draw (lib/catalog.ts). A count that is not known is null, never zero. Every name, description and column is text from outside.
export const markWord = oneOf("good", "checked", "care", "bad"), thingKind = oneOf("table", "view", "bucket", "database");
const NO_WORDS = { text: null, from: null, by: null, at: null, version: 0 };
const written = obj({ text, from: oneOf("person", "comment", "tag"), by: text, at: exact, version: num }, [], NO_WORDS);
// The word list, one word and who changed what; an older Catalog sends none of it, and null says so.
export const inWords = some(obj({ number: num, word: text, meaning: text }, ["number", "word"], { meaning: "" }), "number");
const aWord = { number: num, word: text, meaning: text, by: text, at: exact, version: num }, A_WORD = { meaning: "", by: null, at: null, version: 0 };
/** A thing of the Catalog that is named by another; `here` is false when it is gone for now. */
export const goesWith = obj({ id: exact, name: text, here: flag }, ["id"], { name: null, here: true });
const catalogSources = some(obj({ tool: exact, name: text, state: oneOf("ok", "never", "failed"), words: text, read_at: exact }, ["tool", "name"], { state: "ok", words: "", read_at: null }), "tool");
const catalogCounting = obj({ days: num, since: day, started: day, full_on: day }, ["days"], { since: null, started: null, full_on: null });
/** What every screen of the Catalog begins with, and what stands there when an older one does not send it. */
export const catalogHead = { example: flag, may_change: flag, may_edit: flag, now: exact, read_at: exact, sources: catalogSources, counting: catalogCounting };
export const HEAD_LESS = { example: false, may_change: false, may_edit: null, now: null, read_at: null, sources: [], counting: null };
const NO_COUNTS = { all: null, table: null, bucket: null, good: null, none: null };
const lacking = obj({ total: num, any: num, description: num, owner: num, mark: num }, ["total", "any"], { description: null, owner: null, mark: null });
const lackWhere = { place: text, database: text, schema: text };
/** One cleaner for each screen of the Catalog; null fields are "not known". */
export const catalogShape = {
  // What still has no description, owner or mark ("What is missing" in the contract).
  missing: obj({ ...catalogHead, data: obj({ line: text, owners: flag, numbers: lacking, csv: exact, asked: opaque,
    tools: some(obj({ tool: exact, name: text, numbers: lacking }, ["tool", "name", "numbers"]), "tool"),
    groups: some(obj({ tool: exact, name: text, ...lackWhere, numbers: lacking }, ["tool", "name", "numbers"], { place: null, database: null, schema: null })), groups_more: num,
    found: num, page: num, pages: num, per_page: num,
    rows: some(obj({ id: exact, name: text, kind: thingKind, place: text, lacks: some(oneOf("description", "owner", "mark")) }, ["id", "name", "kind"], { place: "", lacks: [] }), "id") },
  ["numbers", "found", "rows"], { line: "", owners: true, csv: null, asked: {}, tools: [], groups: [], groups_more: 0, page: 1, pages: 1, per_page: 50 }) }, ["data"], HEAD_LESS),
  list: obj({ ...catalogHead, data: obj({ total: num, found: num, page: num, pages: num, per_page: num, most: num, owners: some(text),
    counts: obj({ all: num, table: num, bucket: num, good: num, none: num }, [], NO_COUNTS),
    rows: some(obj({ id: exact, name: text, kind: thingKind, place: text, description: text, owner: text, mark: markWord, queries: num, people: num, last: exact, waiting: num, database: text, where: text, not_counted: text,
      hit: obj({ column: text, means: text, more: num }, ["column"], { means: null, more: 0 }) },
    ["id", "name", "kind"], { place: "", description: null, owner: null, mark: null, queries: null, people: null, last: null, hit: null, waiting: 0, database: null, where: null, not_counted: null }), "id"),
    filters: some(obj({ label: text, show: oneOf("all", "table", "bucket", "database", "good", "checked", "bad", "none"), tool: exact, count: num }, ["label", "show"], { tool: "", count: null })),
    late: some(obj({ tool: exact, name: text, read_at: exact, says: text }, ["tool", "name"], { read_at: null, says: "" }), "tool"), nothing: obj({ title: text, says: text }, ["title"], { says: "" }),
    empty: some(obj({ tool: exact, name: text, says: text }, ["name", "says"], { tool: null })),
    waiting: obj({ line: text, link: obj({ label: text, show: oneOf("all", "waiting") }, ["label", "show"]) }, ["line"], { link: null }) },
  ["total", "found", "rows"], { page: 1, pages: 1, per_page: 50, most: null, owners: [], counts: NO_COUNTS, empty: null, waiting: null, filters: null, late: null, nothing: null }) }, ["data"], HEAD_LESS),
  one: obj({ ...catalogHead, data: obj({ id: exact, name: text, kind: thingKind, place: text, tool: obj({ id: exact, name: text }, ["id", "name"]), url: exact,
    description: written, owner: text, owner_note: obj({ from: oneOf("person", "tool"), by: text, at: exact, version: num }, [], { from: null, by: null, at: null, version: 0 }), words: inWords,
    mark: obj({ mark: markWord, why: text, by: text, at: exact, version: num, instead: obj({ id: exact, name: text }, ["id", "name"]) }, [], { mark: null, why: null, by: null, at: null, version: 0, instead: null }),
    use: obj({ queries: num, people: num, programs: num, last: exact, days: some(obj({ day, queries: num }, ["day"], { queries: null }), "day") },
      [], { queries: null, people: null, programs: null, last: null, days: [] }),
    ask: obj({ names: flag, people: some(obj({ name: text, queries: num, owner: flag }, ["name"], { queries: null, owner: false })), more: num }, [], { names: false, people: [], more: null }),
    columns: some(obj({ name: text, type: text, means: written }, ["name"], { type: "", means: NO_WORDS }), "name"),
    together: some(obj({ id: exact, name: text, queries: num }, ["id", "name"], { queries: null }), "id"), rows: num, bytes: num, waiting: num,
    facts: some((v) => (Array.isArray(v) && text(v[0]) !== undefined && text(v[1]) !== undefined ? [text(v[0]), text(v[1])] : undefined)) },
  ["id", "name", "kind"], { place: "", tool: null, url: null, description: NO_WORDS, owner: null, owner_note: null, words: null, use: null, columns: [], together: [], rows: null, bytes: null, waiting: null, facts: [],
    mark: { mark: null, why: null, by: null, at: null, version: 0, instead: null }, ask: { names: false, people: [], more: null } }) }, ["data"], HEAD_LESS),
  words: obj({ ...catalogHead, data: obj({ total: num, found: num, page: num, pages: num, per_page: num, rows: some(obj({ ...aWord, tables: num, columns: num }, ["number", "word"], { ...A_WORD, tables: 0, columns: 0 }), "number") },
    ["total", "found", "rows"], { page: 1, pages: 1, per_page: 50 }) }, ["data"], HEAD_LESS),
  word: obj({ ...catalogHead, data: obj({ ...aWord, tables: some(goesWith, "id"), columns: some(obj({ table: goesWith, column: text, here: flag }, ["table", "column"], { here: true })) },
    ["number", "word", "tables"], { ...A_WORD, columns: [] }) }, ["data"], HEAD_LESS),
  questions: obj({ ...catalogHead, data: obj({ total: num, waiting: num, found: num, page: num, pages: num, per_page: num, box: obj({ title: text, text }, ["title"], { text: "" }), empty: obj({ title: text, text }, ["title"], { text: "" }),
    rows: some(obj({ number: num, version: num, text, by: text, at: exact, may_take_back: flag, may_delete: flag,
      answer: obj({ text, by: text, at: exact, owner: flag, may_delete: flag }, ["text"], { by: null, at: null, owner: false, may_delete: false }) }, ["number", "text"],
      { version: 0, by: null, at: null, may_take_back: false, may_delete: false, answer: null }), "number") }, ["total", "found", "rows"], { waiting: 0, page: 1, pages: 1, per_page: 50, box: null, empty: null }) }, ["data"], HEAD_LESS),
  history: obj({ ...catalogHead, data: obj({ changes: some(obj({ at: exact, by: text, what: oneOf("description", "column", "mark", "owner", "word", "question", "answer"), column: text, now: obj({ text, mark: markWord, back: flag }) }, ["what"],
    { at: null, by: null, column: null, now: null })) }, ["changes"]) }, ["data"], HEAD_LESS),
};
/** The Catalog tool's own contract (tools/catalog/docs/contract.md in tidewater-toolkit). */
export const CATALOG_CONTRACT = "catalog-1";

const fileFilters: Spec = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, as]) => (typeof as === "string" && as)
  || (isObj(as) && typeof as.key === "string" && isObj(as.values) && Object.values(as.values).every((w) => typeof w === "string")))) : undefined);
const fileCaptions: Spec = (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).filter(([, by]) => isObj(by) && Object.values(by).every((w) => typeof w === "string"))) : undefined);
// A coloured note: a form calls its words `text`, a detail page `line`. One with no words is none.
const noteShape = obj({ tone, title: text, line: text, text, links: list(obj({ key: exact, label: text, url: exact, go: exact, new_window: flag }, ["label"]), undefined, 0) });
const note: Spec = (v) => {
  const { text: words, ...n } = (noteShape(v) ?? {}) as Obj;
  const line = n.line ?? words;
  return n.title || line ? { ...n, line } : undefined;
};
const STATES = new Set(["wait", "now", "done", "bad", "skip"]);
const step = obj({ key: exact, label: text, text, state: (v) => (STATES.has(v as string) ? v : undefined) }, ["label"], { state: "wait" });
// A tool's settings as rows, each changed by a plan (contract section 5, "Settings as rows"; pages/setting-rows.tsx).
const settingRow = obj({ key: exact, part: exact, card: text, display: figure, label: text, value: any, line: text, about: text, why: text, open: exact,
  button: obj({ label: text, plan, not_now: text }, ["label", "plan"]),
  ask: obj({ title: text, line: text, field: obj({ key: exact, label: text, value: exact }, ["key", "label"]), button: text }, ["title", "field"]) }, ["key", "label"]);
/** A tool's settings, drawn as one page of parts. */
export const settingsPageShape = obj({ title: text, line: text, pill: obj({ text, tone }, ["text"], { tone: "idle" }), wrong: obj({ title: text, line: text, button: text }, ["title"]),
  empty: obj({ title: text, line: text }, ["title"]), parts: some(obj({ key: exact, title: text, line: text }, ["key", "title"]), "key"),
  settings: some(settingRow, "key"), not_yet: text }, ["settings"], { title: "Settings", parts: [] });
/** A tool's settings as plain rows under the console's own. */
export const settingsRowsShape = obj({ title: text, line: text, note: text, on: num, total: num, rows: some(settingRow, "key") }, ["rows"], { title: "Settings" });

const oneAction = obj({ key: exact, label: text, doing: text, did: text, plan, form: exact }, ["key", "label"]);
const severalAction: Spec = (v) => { const a = oneAction(v) as Obj | undefined; return a && (a.plan || a.form) ? a : undefined; };

/** The second row of tabs, as a list or with a name for it. */
const viewItems = list(obj({ key: exact, label: text, open: exact }, ["key", "label", "open"]), "key");
const views: Spec = (v) => (Array.isArray(v) ? { items: viewItems(v) } : obj({ label: text, items: viewItems }, ["items"])(v));

/** Needs you at the top of a tool's page (contract section 4, "Needs you first"). A sentence over 200 characters is left out, not cut: half of it may say something else. */
export const needsFirst = obj({ clear: (v) => (typeof v === "string" && v.length <= 200 ? text(v) : undefined) });

/** The promise of a calm form (contract section 4, "A calmer form"). */
const points = list(text, undefined, 0);
const promise = obj({ line: text, more: text, points, when: obj({ field: exact, values: (v) => (isObj(v)
  ? Object.assign(Object.create(null), Object.fromEntries(Object.entries(v).map(([k, w]) => [k, obj({ line: text, points })(w)]).filter(([, w]) => w))) : undefined) }, ["field", "values"]) }, ["line"]);

const PAGE: Record<string, Spec> = {
  title: text, line: text, details: text, status: text, status_line: text, rows_as: exact, tone, busy, example: flag, layout: text, empty: text, empty_next: obj({ text, link: text }, ["text"]), running: flag,
  cards: list(card), bar: list(obj({ label: text, value: known, tone }, ["label", "value"], { tone: "idle" })),
  charts: list(chart, "key", PANEL_PARTS), checks: list(check), activity: list(event, undefined, 0),
  headline: obj({ text: text, line: text, tone }, ["text"]),
  meters: list(obj({ key: exact, label: text, value: known, of: known, ink: text, tone, context: text }, ["key", "label", "value", "of"]), "key"),
  asks: obj({ count: known, title: text, line: text, tone }, ["count", "title"]),
  needs_first: needsFirst,
  lists: list(obj({ key: exact, title: text, style: text, rows: list(listRow, "key"), empty: text }, ["key", "title"], { rows: [] }), "key"),
  rows: list(row, "key", 0), actions: list(actionWithKey, "key"),
  paged, parts, search: either(flag, obj({ placeholder: text })), filters: list(filter, "key"), noun: obj({ one: text, many: text }, ["one"]),
  none: obj({ title: text, line: text, looked: obj({ line: text, button }, ["line"]), more: (v) => list(button)(Array.isArray(v) ? v.slice(0, 3) : v) }, ["title"]),
  tabs_now: (v) => (Array.isArray(v) ? v.filter((k) => typeof k === "string") : undefined), suggested, now: obj({ spent: num, likely: num, at_least: flag }, ["spent"]),
  columns: list(obj({ key: exact, label: text, end: flag, mono: flag }, ["key", "label"]), "key"),
  several: obj({ by: exact, most: num, actions: list(severalAction, "key") }, ["actions"]),
  several_form: obj({ key: exact, label: text, form: exact, most: num, hint: text }, ["key", "label", "form"]),
  sum: obj({ column: exact, label: text, before: text, after: text, digits: num, line: text }, ["column"]),
  long: obj({ source: exact, title: text, q: exact, matched: num, total: num, pager,
    pick: obj({ key: askWord, label: text, all: text, value: exact, as: exact, more: num, choices: list(obj({ value: exact, label: text, count: num }, ["value", "label"]), "value", 0) },
      ["key", "choices"], { label: "Show", value: "" }) }, ["source", "pager"]),
  access, facts: list(fact), history: list(obj({ at: text, what: text }, ["what"], { at: "" })),
  // A form's fields are checked by the form's own reader (cleanFields), which knows every field kind.
  fields: (v) => (Array.isArray(v) ? first(v, FIELDS_MAX).map(fewer) : undefined), submit: obj({ label: text, plan }, ["plan"]),
  chips: list(chip), chips_label: text, look: exact, promise, foot: text, intro: text, can: flag, steps: list(step),
  hero: unknownAs("", obj({ label: text, value, unit: text, of: limit, tone, line: text, series, window: text, tiles: list(card) }, ["label", "value"])),
  timeline, how: obj({ steps: list(obj({ title: text, line: text }, ["title"])), never: list(text) }, [], { steps: [] }),
  runs: list(obj({ key: exact, title: text, status: text, tone, at: text, running: flag, peek: exact, open: exact }, ["key", "title"], { status: "", tone: "idle" }), "key", 0),
  log: list(obj({ at: text, text: long }, ["text"]), undefined, 0),
  links: list(link), views, setup_step: exact, not_set_up: flag, off_for_now: flag, who, aws_steps: awsSteps,
  board: list(boardRow),
  period: exact, periods: list(exact, undefined, 0),
  period_words: (v) => (isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, text(w)]).filter(([, w]) => w !== undefined)) : undefined),
  head: obj({ needs: num, fresh: obj({ text: text, tone, details: text }, ["text"]),
    check: obj({ text: text, tone, details: text, action: actionWithKey }, ["text"]),
    refresh: obj({ label: text, source: exact, reading: flag }, ["source"], { label: "Refresh" }) }),
  month_report: obj({ source: exact }, ["source"]),
  // A files page (contract section 4, "Files"). A part without the addresses its button calls is left out, button and all.
  file: obj({ source: exact, name: exact, whole: flag, filters: fileFilters, slow: obj({ over: num, line: text }, ["over", "line"]), captions: fileCaptions, caption: text,
    ask: obj({ title: text, holds: text, where: text, button: text, note: obj({ title: text, line: text }, ["title"]) }, ["title"]) }, ["source", "name"]),
  own_lists: list(obj({ source: exact, instead_of: obj({ filter: exact, value: exact }, ["filter", "value"]) }, ["source"]), "source"),
  bucket: exact, region: exact, prefix: exact, note: either(text, note), not_yet: text,
  sign_in: obj({ state: exact, title: text, label: text, line: text, problem: text, no_address: flag, role: exact, change_role: flag }, ["state"]),
  upload: obj({ on: flag, label: text, line: text, reason: exact, start: exact, part: exact, finish: exact, stop: exact, part_bytes: num, max_bytes: num, folders: list(exact, undefined, 0) },
    ["start", "part", "finish", "stop", "part_bytes", "max_bytes"], { on: false, label: "Upload" }),
  closed: obj({ reason: exact, title: text, line: text, folder: exact, label: text }, ["title"]),
  download: obj({ label: text, address: exact, seconds: num }, ["address"], { label: "Download" }),
  commands: obj({ label: text, facts: list(fact) }, ["facts"], { label: "Use commands instead" }),
  drive: obj({ label: text, line: text }, ["label"]),
  lines: (v) => (Array.isArray(v) ? list(chatLine)(newest(v, LINES_MAX)) : undefined), updates: list(text), send: exact,
};

// A query page (contract section 4, "Query"; components/blocks/query-view.tsx). The words of a query are kept as sent, never cut.
const wayOn = obj({ label: text, tool: exact, tab: exact, goes: exact }, ["label"]);
/** Its pages are asked for with `page` unless the tool names another word. */
const queryPager: Spec = (v) => pager(isObj(v) ? { ask: "page", ...v } : v);
const QUERY: Record<string, Spec> = {
  text: exact, max_length: num, label: text,
  note: obj({ tone, title: text, line: text, button: wayOn }, ["title"], { tone: "attention" }),
  empty: obj({ title: text, line: text, button: wayOn }, ["title"]),
  tables: obj({ title: text, empty: text, pager: queryPager,
    filter: obj({ key: askWord, label: text, all: text, value: exact, choices: list(obj({ value: exact, label: text }, ["value", "label"]), "value", 0) }, ["key", "choices"], { label: "Show", all: "All", value: "" }),
    rows: list(obj({ key: exact, title: text, line: text, open: exact }, ["key", "title"]), "key", 0) }, ["rows"], { title: "Tables" }),
  saved: obj({ title: text, rows: list(obj({ key: exact, title: text, line: text, button: obj({ label: text, text: exact }, ["label", "text"]) }, ["key", "title"]), "key", 0) },
    ["rows"], { title: "Saved queries" }),
};
const queryCheck = obj({ state: oneOf("ok", "wide", "over", "refused"), title: text, value: figure, line: text, mark: exact,
  more: obj({ line: text, label: text, text: exact }, ["label", "text"]), run: obj({ label: text, on: flag }, [], { label: "Run", on: false }) },
["state", "title"], { mark: "", run: { label: "Run", on: false } });
/** Rows of an answer drawn at once; the contract asks for no more in one page of it. */
export const ANSWER_ROWS = 100;
const answerCell: Spec = (v) => (v === null || v === undefined ? null : typeof v === "string" || typeof v === "number" ? text(v) ?? null : upTo(JSON.stringify(v)));
const runButton: Spec = (v) => (isObj(v) && v.csv === true ? obj({ key: exact, label: text, csv: flag }, ["label"], { key: "csv" })(v) : actionWithKey(v));
const queryRun = obj({ state: oneOf("running", "done", "failed", "stopped"), title: text, line: text, foot: text, pager: queryPager, buttons: list(runButton, "key", 0),
  columns: (v) => (Array.isArray(v) ? v.map((c) => text(c) ?? "") : undefined),
  rows: (v) => (Array.isArray(v) ? first(v.filter(Array.isArray), ANSWER_ROWS).map((r) => (r as unknown[]).map(answerCell)) : undefined) },
["state", "title"], { columns: [], rows: [] });
/** One answer cleaned outside a page: with room of its own, and whether something was left out. */
const alone = <T,>(spec: Spec) => (raw: unknown): (T & { tooLong?: boolean }) | null => {
  room = PARTS_MAX;
  cut = false;
  const doc = spec(raw) as (T & { tooLong?: boolean }) | undefined;
  return doc ? { ...doc, tooLong: cut || undefined } : null;
};
/** What a query would cost, cleaned (lib/query-page.ts). */
export const cleanCheck = alone<QueryCheck>(queryCheck);
/** How a query goes and the rows it brought, cleaned. */
export const cleanRun = alone<QueryRun>(queryRun);

/** The page cleaned for drawing, or null when it is not a page at all (not an object, or no kind the console
 *  draws). A chat page's `cards` are its open questions, not stat cards. */
export function cleanPage(raw: unknown): PageDoc | null {
  if (isObj(raw) && raw.contract === COSTS_CONTRACT && raw.kind === undefined) return { kind: "costs", title: "", answer: raw };
  if (isObj(raw) && raw.contract === CATALOG_CONTRACT && raw.kind === undefined) return { kind: "catalog", title: "", answer: raw };
  if (!isObj(raw) || typeof raw.kind !== "string" || !KINDS.includes(raw.kind as PageKind)) return null;
  const fields = raw.kind === "chat" ? { ...PAGE, cards: list(chatCard, "id") } : raw.kind === "query" ? { ...PAGE, ...QUERY } : PAGE;
  room = PARTS_MAX;
  cut = false;
  left = 0;
  // How many of them each part of the page lost: a Home card and Peek draw only some parts, and say only those.
  const by: Record<string, number> = {};
  const counted = Object.fromEntries(Object.entries(fields).map(([k, spec]): [string, Spec] => [k, (v) => {
    const before = left;
    const c = spec(v);
    if (left > before) by[k] = left - before;
    return c;
  }]));
  const doc = obj(counted, [], { title: "" })(raw) as Obj;
  // Only the console sets these flags. Keep useful links alongside one warning per page.
  const page = doc as unknown as PageDoc;
  // A title nobody can see is no title: the page then goes by its tab's name.
  if (!canBeSeen(page.title)) page.title = "";
  delete page.omittedLinks;
  delete page.tooLong;
  delete page.leftOut;
  delete page.leftOutIn;
  if (left) { page.leftOut = left; page.leftOutIn = by; }
  if (cut) page.tooLong = true;
  if (raw.links != null && (!Array.isArray(raw.links) || raw.links.length !== page.links?.length)) {
    page.omittedLinks = true;
  }
  return page;
}

/** Reads a form for a pop-up card and cleans it as a page is: an object where words belong stopped the card, and with it
 *  the whole console when the form was opened from the search box. */
export async function getForm(url: string): Promise<PageDoc> {
  const raw = await getJson<unknown>(url);
  const ok = isObj(raw) && (raw.fields === undefined || Array.isArray(raw.fields));
  const doc = ok && cleanPage({ ...raw, kind: "form",
    ...(isObj(raw.submit) ? { submit: { ...raw.submit, plan: isObj(raw.submit.plan) ? raw.submit.plan : {} } } : {}) });
  if (!doc) throw new ApiError(502, "The tool sent a form the console cannot read.");
  return doc;
}

/** Words for a page that is not a page (502: the tool's side, as the server says for a form it cannot read). */
export const UNREADABLE = "The tool sent a page the console cannot read.";

const KIND_WORD = /^[a-z][a-z0-9_-]{1,30}$/;

/** Reads one of a tool's pages through the console and cleans it for drawing (every page loader uses this).
 *  `together`: one of many tools' pages read at once (Home, Ctrl K), given up when `left` says so (lib/together.ts). */
export async function getPage(url: string, together?: { left: AbortSignal }): Promise<PageDoc> {
  const raw = await (together ? getTogether<unknown>(url, together.left) : getJson<unknown>(url));
  const doc = cleanPage(raw);
  if (doc) return doc;
  if (isObj(raw) && typeof raw.kind === "string" && KIND_WORD.test(raw.kind)) {
    throw new ApiError(501, `The tool sent a kind of page this console does not know. ${UPDATE_MAY_HELP}`);
  }
  throw new ApiError(502, UNREADABLE);
}
