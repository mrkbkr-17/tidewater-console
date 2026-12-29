import { useQuery } from "@tanstack/react-query";
import { eachIn, listIn, obj, sentIn as text, type Obj } from "@/lib/shape";
import { getJson } from "@/lib/api";
import { awsConsoleUrl, tabPath, toneIn, type PluginInfo } from "@/lib/plugins";
import { stepsPath } from "@/lib/step-screen";
import { tabOf } from "@/lib/tool-places";

// Why is it slow today, and the queries behind it (docs/console-plugins.md section 5; GET /v1/slow, /v1/slow/queries and /v1/slow/queries/ID).
// All words are the tool's. What it sends is read part by part; a button this console cannot follow is left out.

export type Tone = "ok" | "warn" | "crit" | "muted";
/** A short word in a colour. */
export interface Pill { text: string; tone: Tone }
/** A text the person may change, and copies. Nothing is sent. */
export interface Message { title: string; intro: string; text: string; edit: boolean; note: string; copy: string; close: string; copied: { title: string; line: string } }
/** One of: a change (its plan first), a form of the tool, a page of AWS, a text to copy, or an address of the tool. disabled: grey, does nothing; the words beside it say why. */
export interface SlowButton { label: string; primary: boolean; disabled: boolean; plan: Obj | null; form: string; url: string; card: Message | null; opens: string }
/** A box with a sentence and its buttons. */
export interface SlowNote { tone: Tone; title: string; line: string; buttons: SlowButton[] }
/** One thing the tool looked at, and what it found. */
export interface Check { key: string; title: string; yes: boolean; pill: Pill | null; value: string; unit: string; line: string }
/** One thing that could make it faster, with its price. */
export interface Help { key: string; title: string; line: string; price: string; suggested: boolean; pill: Pill | null; button: SlowButton | null }
/** One query: who, how long it waited and how long it ran. */
export interface SlowRow { id: string; who: string; when: string; why: string; took: string; pill: Pill | null; wait: number; run: number; said: string; button: SlowButton | null }
/** One hour of the day's chart. */
export interface Hour { hour: string; run: number; wait: number }
/** The words for the two colours of the bars. */
export interface Legend { wait: string; run: string }
interface Base { state: string; title: string; pill: Pill | null; name: string; size: string; note: SlowNote | null; buttons: SlowButton[] }
/** The page "Why is it slow today". */
export interface SlowDoc extends Base {
  answer: { tone: Tone; title: string; line: string } | null; checks: Check[]; helps: { title: string; rows: Help[]; line: string } | null; missing: string[];
  longest: { title: string; rows: SlowRow[]; closed: string; line: string; button: SlowButton | null } | null;
  hours: { title: string; rows: Hour[]; legend: Legend; line: string } | null;
}
/** The queries behind it, one page at a time. */
export interface SlowList extends Base {
  summary: string; heading: string; rows: SlowRow[]; filters: { key: string; label: string; count: number }[]; show: string; empty: { title: string; line: string } | null;
  pager: { page: number; previous: boolean; next: boolean; previousLabel: string; nextLabel: string; line: string } | null; placeholder: string; legend: Legend;
}
/** The card of one query. */
export interface OneQuery {
  title: string; note: SlowNote | null; facts: { label: string; value: string }[]; parts: { title: string; line: string }[]; text: { title: string; text: string; line: string } | null; buttons: SlowButton[];
}

/** A number above zero; 0 for anything else. */
export const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
/** A pill out of the tool's answer; null without words. */
export const pill = (v: unknown): Pill | null => (text(obj(v).label) ? { text: text(obj(v).label, 80), tone: toneIn(obj(v).tone) } : null);
/** A title and its sentence; null without a title. */
export const said = (v: unknown) => (text(obj(v).title) ? { title: text(obj(v).title, 200), line: text(obj(v).line) } : null);
const legend = (v: unknown): Legend => ({ wait: text(obj(v).wait, 80) || "Waiting", run: text(obj(v).run, 80) || "Running" });

const message = (v: unknown): Message | null => {
  const r = obj(v), inCard = eachIn(r.buttons, (b) => (text(b.label) ? { label: text(b.label, 60), copy: text(b.copy, 4000) } : null), 4);
  if (!text(r.title) || !text(r.text)) return null;
  return { title: text(r.title, 200), intro: text(r.intro), text: text(r.text, 4000), edit: r.edit === true, note: text(r.note), copy: inCard.find((b) => b.copy)?.label || "Copy",
    close: inCard.find((b) => !b.copy)?.label || "Cancel", copied: said(r.copied) ?? { title: "Copied.", line: "" } };
};
const button = (v: unknown): SlowButton | null => {
  const r = obj(v);
  if (r.disabled === true) return text(r.label, 80) ? { label: text(r.label, 80), primary: false, disabled: true, plan: null, form: "", url: "", card: null, opens: "" } : null;
  const b: SlowButton = { label: text(r.label, 80), primary: r.primary === true, disabled: false, plan: Object.keys(obj(r.plan)).length ? obj(r.plan) : null, form: text(r.form, 300),
    url: awsConsoleUrl(r.url) ?? "", card: message(r.card), opens: text(r.opens, 300) };
  return b.label && (b.plan || b.form || b.url || b.card || b.opens) ? b : null;
};
const note = (v: unknown): SlowNote | null => {
  const r = obj(v);
  return text(r.title) || text(r.line) ? { tone: toneIn(r.tone), title: text(r.title, 200), line: text(r.line), buttons: eachIn(r.buttons, button, 4) } : null;
};
const row = (r: Obj): SlowRow | null => (text(r.id) ? { id: text(r.id, 64), who: text(r.who, 200), when: text(r.when, 80), why: text(r.why), took: text(r.took, 40), pill: pill(r.pill),
  wait: num(r.wait_seconds), run: num(r.run_seconds), said: text(r.said, 200), button: button(r.button) } : null);
const base = (r: Obj): Base => ({ state: text(r.state, 40), title: text(r.title, 200), pill: pill(r.pill), name: text(obj(r.warehouse).name, 200), size: text(obj(r.warehouse).line, 200),
  note: note(r.note), buttons: eachIn(r.buttons, button, 4) });

/** The page out of the tool's answer. */
export function cleanSlow(raw: unknown): SlowDoc {
  const r = obj(raw), a = said(r.answer), h = obj(r.helps), l = obj(r.longest), t = obj(r.hours);
  const helps = eachIn<Help>(h.rows, (x) => (text(x.title) ? { key: text(x.key, 60) || text(x.title), title: text(x.title, 200), line: text(x.line), price: text(x.price), suggested: x.suggested === true,
    pill: pill(x.pill), button: button(x.button) } : null), 12);
  const hours = eachIn<Hour>(t.rows, (x) => (text(x.hour) ? { hour: text(x.hour, 10), run: num(x.run), wait: num(x.wait) } : null), 24);
  return {
    ...base(r), answer: a && { ...a, tone: toneIn(obj(r.answer).tone) },
    checks: eachIn(r.checks, (c) => (text(c.title) ? { key: text(c.key, 60) || text(c.title), title: text(c.title, 200), yes: c.status === "yes", pill: pill(c.pill), value: text(c.value, 40), unit: text(c.unit, 80), line: text(c.line) } : null), 6),
    helps: helps.length ? { title: text(h.title, 200), rows: helps, line: text(h.line) } : null, missing: listIn(r.missing, 12).map((x) => text(x)).filter(Boolean),
    longest: text(l.title) ? { title: text(l.title, 200), rows: eachIn(l.rows, row, 10), closed: text(l.closed), line: text(l.line), button: button(l.button) } : null,
    hours: hours.length ? { title: text(t.title, 200), rows: hours, legend: legend(t.legend), line: text(t.line) } : null,
  };
}
/** One page of the queries out of the tool's answer. */
export function cleanList(raw: unknown): SlowList {
  const r = obj(raw), p = obj(r.pager);
  return {
    ...base(r), summary: text(r.summary), heading: text(r.heading, 200), rows: eachIn(r.rows, row, 100), show: text(r.show, 40) || "all", empty: said(r.empty),
    filters: eachIn(r.filters, (f) => (text(f.key) && text(f.label) ? { key: text(f.key, 40), label: text(f.label, 80), count: num(f.count) } : null), 12),
    pager: r.pager ? { page: num(p.page) || 1, previous: p.previous === true, next: p.next === true, previousLabel: text(p.previous_label, 40) || "Previous", nextLabel: text(p.next_label, 40) || "Next", line: text(p.line, 200) } : null,
    placeholder: text(r.placeholder, 200), legend: legend(r.legend),
  };
}
/** One query out of the tool's answer. */
export function cleanOne(raw: unknown): OneQuery {
  const r = obj(raw), t = obj(r.text);
  return { title: text(r.title, 200), note: note(r.note), facts: eachIn(r.facts, (f) => (text(f.label) ? { label: text(f.label, 80), value: text(f.value, 300) } : null), 12),
    parts: [said(r.why), said(r.tip)].filter((x): x is { title: string; line: string } => !!x), text: text(t.text, 20000) ? { title: text(t.title, 200), text: text(t.text, 20000), line: text(t.line) } : null,
    buttons: eachIn(r.buttons, button, 4) };
}

// ---------------------------------------------------------------- where it is
const PATH = "/v1/slow", LIST = `${PATH}/queries`;
/** The tab it belongs to, by the page it shows. */
const TAB = "/v1/pages/queries";
/** Whether an address of the tool is the page's own. */
export const isSlow = (open?: string) => open?.split("?", 1)[0] === PATH;
/** The tab this page belongs to; undefined for a tool that has none. */
export const slowTab = (info?: PluginInfo) => info?.tabs.find((t) => t.source.split("?", 1)[0] === TAB);
/** What stays in the address from one of these pages to the next: which warehouse, and the sample's example. */
export const kept = (p: URLSearchParams) => {
  const q = new URLSearchParams();
  for (const k of ["warehouse", "example"]) { const v = p.get(k); if (v) q.set(k, v); }
  return q;
};
/** The address with these words, or as it is when there are none. */
export const withQuery = (path: string, q: URLSearchParams) => (q.size ? `${path}?${q}` : path);
/** The Overview of a tool with that page is asked for with the sample's example too, so that its line and the page tell of the same day. */
export const withExample = (source: string, info: PluginInfo | undefined, p: URLSearchParams) => {
  const example = p.get("example");
  return example && source === "/v1/pages/overview" && slowTab(info) ? withQuery(source, new URLSearchParams({ example })) : source;
};
/** The page in the console. */
export const slowPath = (plugin: string, tab: string, keep = new URLSearchParams()) => withQuery(`${tabPath(plugin, tab)}/slow`, keep);
/** Its list of queries in the console. */
export const slowListPath = (plugin: string, tab: string, keep = new URLSearchParams()) => withQuery(`${tabPath(plugin, tab)}/slow/queries`, keep);

/** Where an address of the tool leads: one of the queries (a card), the page read anew, or a page of the console. null: nowhere this console knows. */
export function leadsTo(opens: string, info: PluginInfo, tab: string, keep: URLSearchParams): { one: string } | { again: true } | { to: string } | null {
  const [path, ask = ""] = opens.split("?");
  if (path === PATH) return new URLSearchParams(ask).get("fresh") === "1" ? { again: true } : { to: slowPath(info.id, tab, keep) };
  if (path === LIST) return { to: slowListPath(info.id, tab, keep) };
  if (path.startsWith(`${LIST}/`)) { const one = path.slice(LIST.length + 1); return /^[A-Za-z0-9_-]{1,64}$/.test(one) ? { one } : null; }
  if (path === "/v1/setup/queries") return { to: stepsPath(info.id) };
  const to = tabOf(opens, info);
  return to ? { to } : null;
}

const api = (plugin: string, part: string, q: URLSearchParams) => withQuery(`/api/v1/plugins/${encodeURIComponent(plugin)}/slow${part}`, q);
/** The key the page is kept under. */
export const slowKey = (plugin: string, keep: URLSearchParams) => ["plugins", plugin, "slow", keep.toString()];
/** Reads the page; `fresh`: the tool asks the warehouse again. */
export const readSlow = (plugin: string, keep: URLSearchParams, fresh = false) => {
  const q = new URLSearchParams(keep);
  if (fresh) q.set("fresh", "1");
  return getJson<unknown>(api(plugin, "", q)).then(cleanSlow);
};
/** The tool asks its warehouse at most once a minute, so this page does not ask the tool more often by itself. */
export const useSlowDoc = (plugin: string, keep: URLSearchParams, enabled: boolean) =>
  useQuery({ queryKey: slowKey(plugin, keep), enabled, retry: false, staleTime: 60_000, queryFn: () => readSlow(plugin, keep) });

/** What is asked of the list. */
export interface Asked { search: string; show: string; page: number }
/** One page of the queries. */
export const useSlowList = (plugin: string, keep: URLSearchParams, a: Asked, enabled: boolean) => {
  const q = new URLSearchParams(keep);
  if (a.search) q.set("search", a.search);
  if (a.show && a.show !== "all") q.set("show", a.show);
  if (a.page > 1) q.set("page", String(a.page));
  // The page before stays until the next one is there.
  return useQuery({ queryKey: ["plugins", plugin, "slow-list", q.toString()], enabled, retry: false, queryFn: () => getJson<unknown>(api(plugin, "/queries", q)).then(cleanList), placeholderData: (before: SlowList | undefined) => before });
};
/** One query with its text. */
export const useOneQuery = (plugin: string, keep: URLSearchParams, id: string) =>
  useQuery({ queryKey: ["plugins", plugin, "slow-one", id, keep.toString()], retry: false, queryFn: () => getJson<unknown>(api(plugin, `/queries/${encodeURIComponent(id)}`, keep)).then(cleanOne) });
