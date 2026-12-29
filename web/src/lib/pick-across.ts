// What is ticked in a list the server searches and pages, so the page never holds the whole list: either the names ticked one by one, or
// "all that match these words" less the ones unticked again. Thousands of names are never sent. For any tool's list.

/** One row that was ticked, with enough to know later whether a search still shows it. */
export interface Ticked { id: string; /** What a search is known to look in. */ text: string; /** The words in the search box when it was ticked. */ under: string }
/** What is ticked: these rows, or all that match some words less a few. */
export type Across = { kind: "some"; on: Ticked[] } | { kind: "all"; words: string; /** How many matched. */ total: number; off: string[] };
/** As it is sent. */
export type Pick = { ids: string[] } | { all: { q: string }; except: string[] };

/** Nothing is ticked: how every list starts. */
export const NOTHING: Across = { kind: "some", on: [] };
/** Names one request may hold. */
export const MOST = 1_000;

const plain = (words: string) => words.trim().toLowerCase();
const holds = (text: string, words: string) => text.toLowerCase().includes(plain(words));

/** How many are ticked. */
export const countOf = (a: Across) => (a.kind === "some" ? a.on.length : Math.max(0, a.total - a.off.length));
/** What is ticked, as the server takes it. */
export const toPick = (a: Across): Pick => (a.kind === "some" ? { ids: a.on.map((o) => o.id) } : { all: { q: a.words }, except: a.off });

/** Whether a row is ticked. Undefined: "all that match" was chosen with other words than those in the box now, and only the server can say
 *  whether this row is one of them (it may match by a tag that isn't in the list). */
export function isOn(a: Across, id: string, text: string, words: string): boolean | undefined {
  if (a.kind === "some") return a.on.some((o) => o.id === id);
  if (a.off.includes(id)) return false;
  // Whatever matches longer words matches a part of them too.
  return plain(words).includes(plain(a.words)) || holds(text, a.words) || undefined;
}

/** Ticks or unticks rows, as far as one request can hold them. A row nobody can tell about stays as it is. */
export function tick(a: Across, rows: { id: string; text: string }[], words: string, on: boolean): Across {
  const ids = rows.filter((r) => { const now = isOn(a, r.id, r.text, words); return now !== undefined && now !== on; });
  if (!ids.length) return a;
  const gone = new Set(ids.map((r) => r.id));
  if (a.kind === "some") return { ...a, on: on ? [...a.on, ...ids.map((r) => ({ ...r, under: plain(words) }))].slice(0, MOST) : a.on.filter((o) => !gone.has(o.id)) };
  return { ...a, off: on ? a.off.filter((id) => !gone.has(id)) : [...a.off, ...gone].slice(0, MOST) };
}

/** Whether "all that match" can take the place of what is ticked now: only when nothing ticked would be lost by it. */
export function canTakeAll(a: Across, words: string, total: number): boolean {
  const w = plain(words);
  if (a.kind === "all") return w === plain(a.words) ? a.off.length > 0 : !w;
  return a.on.length < total && a.on.every((o) => !w || o.under.includes(w) || holds(o.text, w));
}
/** Ticks all that match these words, also on the pages not in sight. */
export const takeAll = (words: string, total: number): Across => ({ kind: "all", words: words.trim(), total, off: [] });
/** No room for one more name. */
export const isFull = (a: Across) => (a.kind === "some" ? a.on.length : a.off.length) >= MOST;
