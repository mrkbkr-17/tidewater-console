import { useQuery } from "@tanstack/react-query";
import { eachIn, listIn, obj, sentIn as text, type Obj } from "@/lib/shape";
import { getJson } from "@/lib/api";
import { tabPath, toneIn, type PluginInfo } from "@/lib/plugins";
import { stepsPath } from "@/lib/step-screen";
import { tabOf } from "@/lib/tool-places";
import { num, pill, said, withQuery, type Asked, type Pill, type Tone } from "@/lib/why-slow";

// The busy and empty hours of a usual week, and every hour behind them (docs/console-plugins.md section 5; GET /v1/week and /v1/week/hours).
// All words are the tool's. What it sends is read part by part; a button this console cannot follow is left out.

/** Settings of the tool, filled in by a pick and saved by the person. rule: the save must say that they were picked. */
export interface Fill { section: string; values: Obj; rule: boolean }
/** One answer to pick on a card: it opens a form of the tool, or fills in its settings. */
export interface WeekChoice { value: string; label: string; line: string; suggested: boolean; disabled: boolean; form: string; fill: Fill | null }
/** One with neither an address nor a card closes the card it is in. */
export interface WeekButton { label: string; primary: boolean; opens: string; card: WeekCard | null }
/** A pop-up card of the week's page, with whatever parts the tool sent for it. */
export interface WeekCard {
  title: string; line: string; pill: Pill | null; choices: WeekChoice[]; heads: string[]; rows: string[][]; facts: { label: string; value: string }[];
  parts: { title: string; lines: string[] }[]; foot: string; buttons: WeekButton[];
}
/** How busy an hour was. "unread": there are no figures for it, which is not the same as idle. */
export const STATES = ["idle", "little", "busy", "wait", "unread"] as const;
/** One of STATES. */
export type HourState = (typeof STATES)[number];
/** One hour of the week in the picture; `day` 0 to 6 in the order of the tool's days, `said` for a screen reader. */
export interface Cell { day: number; hour: number; state: HourState; mark: string; said: string; card: WeekCard }
/** A coloured note above the page. */
export interface WeekNote { tone: Tone; title: string; line: string; buttons: WeekButton[] }
/** One thing that would help with the busy hours, with its price. */
export interface WeekHelp { key: string; title: string; line: string; price: string; suggested: boolean; button: WeekButton | null }
interface Base { state: string; title: string; name: string; size: string; note: WeekNote | null }
/** The page of the usual week. */
export interface Week extends Base {
  headline: string; line: string; days: string[]; hours: string[]; cells: Cell[]; legend: { state: HourState | ""; mark: string; label: string }[]; hint: string; range: string;
  link: WeekButton | null; helps: { title: string; rows: WeekHelp[] } | null; about: { title: string; line: string } | null; empty: { title: string; line: string } | null;
}
/** One hour in the list behind the week. */
export interface HourRow { id: string; day: string; time: string; pill: Pill | null; line: string; cost: string; button: WeekButton | null }
/** The list of every hour, one page of it. */
export interface HourList extends Base {
  heading: string; columns: string[]; rows: HourRow[]; filters: { key: string; label: string; count: number }[]; show: string; placeholder: string; buttons: WeekButton[];
  empty: { title: string; line: string; button: WeekButton | null } | null;
  pager: { page: number; previous: boolean; next: boolean; previousLabel: string; nextLabel: string; line: string } | null;
}

const words = (v: unknown, most: number, max = 300) => listIn(v, most).map((x) => text(x, max));
const button = (v: unknown, deep = true): WeekButton | null => {
  const r = obj(v);
  return text(r.label) ? { label: text(r.label, 80), primary: r.primary === true, opens: text(r.opens, 300), card: deep && r.card ? card(r.card) : null } : null;
};
const choice = (r: Obj): WeekChoice | null => {
  const s = obj(r.settings), form = text(r.form, 300);
  const fill = text(s.section) && Object.keys(obj(s.values)).length ? { section: text(s.section, 60), values: obj(s.values), rule: s.rule === true } : null;
  return text(r.value) && text(r.label) ? { value: text(r.value, 60), label: text(r.label, 300), line: text(r.line), suggested: r.suggested === true, disabled: r.disabled === true || !(form || fill), form, fill } : null;
};
function card(v: unknown): WeekCard {
  const r = obj(v);
  return {
    title: text(r.title, 200), line: text(r.line), pill: pill(r.pill), choices: eachIn(r.choices, choice, 8), heads: words(r.heads, 6, 60), rows: listIn(r.rows, 12).map((x) => words(x, 6, 80)),
    facts: eachIn(r.facts, (f) => (text(f.label) ? { label: text(f.label, 80), value: text(f.value, 200) } : null), 12),
    parts: eachIn(r.parts, (p) => (text(p.title) ? { title: text(p.title, 200), lines: words(p.lines, 12, 500).filter(Boolean) } : null), 6), foot: text(r.foot), buttons: eachIn(r.buttons, (b) => button(b, false), 4),
  };
}
const base = (r: Obj): Base => {
  const n = obj(r.note);
  return { state: text(r.state, 40), title: text(r.title, 200), name: text(obj(r.warehouse).name, 200), size: text(obj(r.warehouse).line, 200),
    note: text(n.title) ? { tone: toneIn(n.tone), title: text(n.title, 200), line: text(n.line), buttons: eachIn(n.buttons, (b) => button(b), 4) } : null };
};
const stateOf = (v: unknown): HourState => STATES.find((s) => s === v) ?? "unread";
const place = (v: unknown, below: number) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < below ? v : -1);

/** The week's page as far as it is sound. The picture needs all 7 days and 24 hours by name; else it has no cells. */
export function cleanWeek(raw: unknown): Week {
  const r = obj(raw), h = obj(r.helps), days = words(r.days, 7, 20), hours = words(r.hours, 24, 20), seen = new Set<number>();
  const cells = eachIn<Cell>(r.cells, (c) => {
    const day = place(c.day, 7), hour = place(c.hour, 24), at = day * 24 + hour;
    if (day < 0 || hour < 0 || seen.has(at)) return null;
    seen.add(at);
    const more = button(c.button);
    return { day, hour, state: stateOf(c.state), mark: text(c.mark, 2), said: text(c.said, 300), card: { ...card(c), buttons: more ? [more] : [] } };
  }, 168).sort((a, b) => a.day * 24 + a.hour - (b.day * 24 + b.hour));
  const helps = eachIn<WeekHelp>(h.rows, (x) => (text(x.title) ? { key: text(x.key, 60) || text(x.title), title: text(x.title, 200), line: text(x.line), price: text(x.price), suggested: x.suggested === true, button: button(x.button) } : null), 8);
  return {
    ...base(r), headline: text(r.headline, 300), line: text(r.line), days, hours, cells: days.length === 7 && hours.length === 24 ? cells : [], hint: text(r.hint, 300), range: text(r.range, 300),
    legend: eachIn(r.legend, (l) => (text(l.label) ? { state: l.state ? stateOf(l.state) : "", mark: text(l.mark, 2), label: text(l.label, 200) } : null), 8),
    link: button(r.link), helps: helps.length ? { title: text(h.title, 200), rows: helps } : null, about: said(r.about), empty: said(r.empty),
  };
}
/** The list of hours as far as it is sound. */
export function cleanHours(raw: unknown): HourList {
  const r = obj(raw), p = obj(r.pager), empty = said(r.empty);
  return {
    ...base(r), heading: text(r.heading, 200), columns: words(r.columns, 3, 60), show: text(r.show, 40) || "all", placeholder: text(r.placeholder, 200), buttons: eachIn(r.buttons, (b) => button(b), 4),
    rows: eachIn(r.rows, (x) => (text(x.id) ? { id: text(x.id, 64), day: text(x.day, 80), time: text(x.time, 80), pill: pill(x.pill), line: text(x.line, 300), cost: text(x.cost, 40), button: button(x.button) } : null), 100),
    filters: eachIn(r.filters, (f) => (text(f.key) && text(f.label) ? { key: text(f.key, 40), label: text(f.label, 80), count: num(f.count) } : null), 12),
    empty: empty && { ...empty, button: button(obj(r.empty).button) },
    pager: r.pager ? { page: num(p.page) || 1, previous: p.previous === true, next: p.next === true, previousLabel: text(p.previous_label, 40) || "Previous", nextLabel: text(p.next_label, 40) || "Next", line: text(p.line, 300) } : null,
  };
}

// ---------------------------------------------------------------- where it is
export const PATH = "/v1/week", HOURS = `${PATH}/hours`;
/** The words of the list's own address; the rest of what a tool puts in one is left out. */
const LIST_ASKS = ["search", "show", "page"];
/** The address of the list of hours on a tab. `ask`: the search, filter and page of the tool's own address. */
export const hoursPath = (plugin: string, tab: string, keep: URLSearchParams, ask = "") => {
  const q = new URLSearchParams(keep), asked = new URLSearchParams(ask);
  for (const k of LIST_ASKS) { const v = asked.get(k); if (v) q.set(k, v); }
  return withQuery(`${tabPath(plugin, tab)}/week/hours`, q);
};
/** Where an address of the tool leads in the console, or "" for one it does not know. */
export function weekWay(opens: string, info: PluginInfo, tab: string, keep: URLSearchParams): string {
  const [path, ask = ""] = opens.split("?");
  if (path === HOURS) return hoursPath(info.id, tab, keep, ask);
  if (path === PATH) return withQuery(tabPath(info.id, tab), keep);
  if (path === "/v1/setup/queries") return stepsPath(info.id);
  const to = tabOf(opens, info);
  return to && withQuery(to, keep);
}

/** What a pick hands to the tool's settings page. In the browser's history, never in an address: a link from somebody else must not fill in settings. */
export const fillState = (fill: Fill) => ({ fill });
/** What `fillState` put in the browser's history, read again; null when there is nothing sound. */
export const fillOf = (state: unknown): Fill | null => {
  const f = obj(obj(state).fill);
  return text(f.section) ? { section: text(f.section, 60), values: obj(f.values), rule: f.rule === true } : null;
};

const api = (plugin: string, part: string, q: URLSearchParams) => withQuery(`/api/v1/plugins/${encodeURIComponent(plugin)}/week${part}`, q);
/** Reads the usual week. `keep`: the words of the address that say which warehouse it is about. */
export const useWeek = (plugin: string, keep: URLSearchParams, enabled: boolean) =>
  useQuery({ queryKey: ["plugins", plugin, "week", keep.toString()], enabled, retry: false, staleTime: 60_000, queryFn: () => getJson<unknown>(api(plugin, "", keep)).then(cleanWeek) });
/** Reads one page of the hours behind the week, as searched and filtered. */
export const useWeekHours = (plugin: string, keep: URLSearchParams, a: Asked, enabled: boolean) => {
  const q = new URLSearchParams(keep);
  if (a.search) q.set("search", a.search);
  if (a.show && a.show !== "all") q.set("show", a.show);
  if (a.page > 1) q.set("page", String(a.page));
  // The page before stays until the next one is there.
  return useQuery({ queryKey: ["plugins", plugin, "week-hours", q.toString()], enabled, retry: false, queryFn: () => getJson<unknown>(api(plugin, "/hours", q)).then(cleanHours), placeholderData: (before: HourList | undefined) => before });
};
