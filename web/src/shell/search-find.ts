import { fold } from "@/components/blocks/list-search";
import type { Origin } from "@/lib/busy";
import { stored, keep } from "@/lib/stored";
import type { Action } from "@/lib/plugins";

// What the search box finds and in which order (Ctrl K; contract section 3, "Search"). Four kinds, each a group of its own: tasks,
// settings, pages, and the rows of the lists a tool marks `find`. No AI, and nothing typed leaves the browser.

/** task: something to do. set: a setting. page: a page. row: a row of a list. */
export type Kind = "task" | "set" | "page" | "row";
/** Something a tool can start: its action, and the page its button is on (if known). */
export interface Start { plugin: string; action: Action; from?: Origin }
/** One thing the box can show and open. */
export interface Found {
  /** The same thing in another visit, for "Opened lately". */
  id: string; kind: Kind; label: string; where: string; line?: string; now?: string; to: string;
  /** Settings opens at this one. */ setting?: string;
  start?: Start;
}
/** The words one thing is found by, folded once. `lead`: on a tool's first page, the tool's own name. */
export interface Entry { f: Found; name: string; place: string; line: string; words: string; lead: string }

/** How many of a kind are shown at once. */
export const EACH = 5;
const spaced = (s: string) => fold(s).split(/\s+/).filter(Boolean).join(" ");
/** Makes a thing findable: its words are folded once, here. place: words that count as its place. words: words nobody sees. */
export const entry = (f: Found, more: { place?: string; words?: string[]; lead?: string } = {}): Entry => {
  const name = spaced(f.label), place = `${name}\n${fold(more.place ?? f.where)}`, line = `${place}\n${fold(f.line ?? "")}`;
  return { f, name, place, line, words: `${line}\n${fold((more.words ?? []).join("\n"))}`, lead: spaced(more.lead ?? "").replace(/^(amazon|aws) (?=.)/, "") };
};

const has = (hay: string, words: string[]) => words.every((w) => hay.includes(w));
/** From here on the name itself holds what was typed, and not only the line, the place or the words nobody sees. */
const IN_NAME = 3;
/** From here on a name starts with what was typed, or is it: such a find lifts its group to the top. */
export const STARTS = 4;
/** As good as it gets: a page this good opens before every list is read. */
export const EXACT = 5;
/** How well a name fits: is it, starts with it, holds the words. 0: it does not. */
const byName = (name: string, words: string[], q: string) => (name === q ? EXACT : name.startsWith(q) ? STARTS : has(name, words) ? (name.startsWith(words[0]) ? 3.5 : IN_NAME) : 0);

/** An exact name first, then one that starts with the words, words in the name, in the line, and in the words nobody sees. 0: not found. */
export function score(e: Entry, words: string[]): number {
  if (!has(e.words, words)) return 0;
  const q = words.join(" ");
  // A tool's own name typed opens the tool: "costs", Enter.
  if (e.lead && e.lead === q) return 6;
  const name = byName(e.name, words, q);
  if (name >= STARTS) return name;
  if (e.lead && e.lead.startsWith(q)) return 4.5;
  return name || (has(e.place, words) ? 2 : has(e.line, words) ? 1.5 : 1);
}
/** A row's: `hay` begins with its title, on a line of its own. */
export function rowScore(hay: string, words: string[]): number {
  if (!has(hay, words)) return 0;
  const end = hay.indexOf("\n");
  return byName(end < 0 ? hay : hay.slice(0, end), words, words.join(" ")) || 2;
}

/** The finds of one kind. all: how many there are, also those not shown. best: how good the best one is (score). */
export interface Group { kind: Kind | "lately" | "common"; title: string; items: Found[]; all: number; best: number }
const ORDER: Kind[] = ["task", "set", "page", "row"];
/** Of two groups with an equally good name, pages and rows stand first: typing a page's name and Enter opens it. */
const TIE: Kind[] = ["page", "row", "task", "set"];

/** The groups with something in them: those lifted by a name that starts with the words, the best first, then the usual order. Settings are not
 *  lifted over a task that has the words in its name, as "New bucket" cannot start with "bucket"; a setting of exactly that name still is. */
export function inOrder(groups: (Group & { kind: Kind })[]): Group[] {
  const named = groups.some((g) => g.kind === "task" && g.best >= IN_NAME);
  const lift = (g: Group) => (g.best < STARTS || (g.kind === "set" && named && g.best < EXACT) ? 0 : g.best);
  return groups.filter((g) => g.items.length).sort((a, b) => {
    const x = lift(a), y = lift(b);
    return y - x || (x ? TIE.indexOf(a.kind) - TIE.indexOf(b.kind) : ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  });
}

/** The best few of what was found, in the order it came where two are as good. */
export function best<T>(found: { s: number; f: T }[]): { items: T[]; best: number } {
  const top = found.map((x, i) => ({ ...x, i })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, EACH);
  return { items: top.map((x) => x.f), best: top[0]?.s ?? 0 };
}

/** Common tasks, spread over the tools: the first of each in the menu's order, then the second of each. */
export function spread(byTool: Found[][]): Found[] {
  const out: Found[] = [];
  for (let n = 0; out.length < EACH && byTool.some((t) => t.length > n); n++) for (const t of byTool) if (t[n] && out.length < EACH) out.push(t[n]);
  return out;
}

// "Opened lately": what this person opened from the box, in this browser only. One person's at a time: somebody else's go.
const LATELY = "tidewater.search.lately", KEPT = 3;
/** What this person opened last, by id. */
export function lately(person?: string): string[] {
  try {
    const v = JSON.parse(stored(LATELY) || "null");
    return person && v?.person === person && Array.isArray(v.ids) ? v.ids.filter((x: unknown): x is string => typeof x === "string").slice(0, KEPT) : [];
  } catch { return []; }
}
/** `still`: whether one kept before may stay (not when the person may no longer open it). */
export function openedNow(person: string | undefined, id: string, still: (id: string) => boolean): void {
  if (person) keep(LATELY, JSON.stringify({ person, ids: [id, ...lately(person).filter((x) => x !== id && still(x))].slice(0, KEPT) }));
}
