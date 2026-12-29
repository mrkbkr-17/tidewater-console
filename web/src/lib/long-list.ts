import { isDayTimeline, timelineWords } from "@/lib/day-timeline";
import type { PageDoc } from "@/lib/plugins";

// Long lists (contract section 4, "Long lists"): the tool searches and pages, the console only asks. What is asked for
// stands in the console's own address, so a link, a reload and Back keep it.

/** Words of the address one tab may pass on; more than this is no list's. */
const WORDS_MAX = 40;

/** The words of the address this page's lists take: the search, the row a link opens, the pull-down's and each pager's own. None: no long list. */
export function askWords(doc?: PageDoc): string[] {
  const words = (doc?.board || []).flatMap((r) => r.panels.flatMap((p) => (p.kind === "figures" ? [...(p.pager ? [p.pager.ask] : []), ...(p.search ? [p.search.key] : []), ...(isDayTimeline(p) ? timelineWords(p) : [])] : [])));
  if (doc?.long) words.push("q", "open", doc.long.pager.ask, ...(doc.long.pick ? [doc.long.pick.key] : []));
  return [...new Set(words)];
}
/** Both lists of words, each once; the first list itself when nothing is new, so that nothing is drawn again for it. */
export const joinWords = (a: string[], b: string[]): string[] => {
  const all = [...new Set([...a, ...b])].slice(0, WORDS_MAX);
  return all.length === a.length ? a : all;
};

/** The picks a link of another page made ("f.last=Failed"): a long list's tool gets them too, until another one is picked here. */
export const linkPicks = (p: URLSearchParams): string[] => [...new Set(p.keys())].filter((k) => /^f\.[a-z][a-z0-9_-]{0,30}$/.test(k)).slice(0, WORDS_MAX);
/** Takes the picks of such a link out of the address. */
export const dropPicks = (p: URLSearchParams): void => { for (const k of linkPicks(p)) p.delete(k); };

/** A tool's address with these words of the console's address in it. */
export function withAsk(source: string, words: string[], params: URLSearchParams): string {
  const at = source.indexOf("?"), path = at < 0 ? source : source.slice(0, at);
  const p = new URLSearchParams(at < 0 ? "" : source.slice(at + 1));
  for (const w of [...words, ...(words.includes("q") ? linkPicks(params) : [])].sort()) {
    const v = params.get(w);
    if (v) p.set(w, v);
  }
  const asked = p.toString();
  return asked ? `${path}?${asked}` : path;
}
export { pathOf } from "@/lib/paged";
/** What a tool's address asks for: its part after the question mark. */
export const askOf = (source: string) => new URLSearchParams(source.includes("?") ? source.slice(source.indexOf("?") + 1) : "");

/** The console's address as this answer says it is: a page's own words and no others of the list's. */
export function sayPlace(p: URLSearchParams, doc: PageDoc): void {
  const long = doc.long;
  if (!long) return;
  const put = (k: string, v: string) => (v ? p.set(k, v) : p.delete(k));
  put("q", long.q || "");
  put(long.pager.ask, long.pager.page > 1 ? String(long.pager.page) : "");
  if (long.pick) { put(long.pick.key, long.pick.value); if (long.pick.value) dropPicks(p); }
  p.delete("open");
}
