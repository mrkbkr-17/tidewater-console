import type { Paged, PluginInfo } from "@/lib/plugins";

// A list whose tool searches, filters and cuts it into pages itself (contract section 4, "A list in pages"): thousands
// of rows, of which the console holds one page. What is asked is an address of the tool's own; on a tab it is kept in the console's
// address under "p.", so a link, a reload and Back show the same.

const UNDER = "p.";
/** What turns a page only: a new search or pick starts without them. */
const PLACE = ["page", "until"];

const cut = (address: string): [string, URLSearchParams] => {
  const at = address.indexOf("?");
  return at < 0 ? [address, new URLSearchParams()] : [address.slice(0, at), new URLSearchParams(address.slice(at + 1))];
};
const joined = (path: string, asked: URLSearchParams) => { const q = asked.toString(); return q ? `${path}?${q}` : path; };

/** An address without its question: the part before "?". */
export const pathOf = (address: string) => cut(address)[0];

/** A tool's address with what is asked of it, in this order. What is empty is left out, so the plain page has one address only. */
export function askSource(path: string, asked: readonly (readonly [key: string, value: string | number | false | null | undefined])[]): string {
  const said = asked.filter(([, v]) => v !== "" && v !== false && v !== null && v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(v as string | number)}`);
  return said.length ? `${path}?${said.join("&")}` : path;
}

/** The tool's address a tab asks: its own source, with what the console's address holds for it. */
export function askedAt(source: string, params: URLSearchParams): string {
  const mine = [...params].filter(([k]) => k.startsWith(UNDER) && k.length > UNDER.length);
  if (!mine.length) return source;
  const [path, asked] = cut(source);
  for (const [k, v] of mine) asked.set(k.slice(UNDER.length), v);
  return joined(path, asked);
}

/** The console's address for one of the tool's: what was asked before goes, and so does an opened row. */
export function inAddress(address: string, now = new URLSearchParams()): URLSearchParams {
  const out = new URLSearchParams([...now].filter(([k]) => !k.startsWith(UNDER) && k !== "open"));
  for (const [k, v] of cut(address)[1]) out.set(UNDER + k, v);
  return out;
}

/** In the console's address of a list under a tab's own address: what follows the tab's address. */
export const UNDER_PARAM = "under";

/** Where in the console a list in pages is shown: on its tab, or as a page of its own over the tab whose list it is under. Null when it is neither. */
export function placeOf(tabs: PluginInfo["tabs"] | undefined, source: string): { tab: string; search: string } | null {
  const path = pathOf(source), search = inAddress(source);
  const own = tabs?.find((t) => pathOf(t.source) === path);
  if (own) return { tab: own.key, search: search.toString() };
  const over = tabs?.filter((t) => t.kind === "list" && path.startsWith(`${pathOf(t.source)}/`)).sort((a, b) => b.source.length - a.source.length)[0];
  if (!over) return null;
  search.set(UNDER_PARAM, path.slice(pathOf(over.source).length + 1));
  return { tab: over.key, search: search.toString() };
}

/** An address a button of the page sent, without the words that are asked once ("again=1"): those are not in the console's address, or a
 *  reload would ask them again. The words that stay are the page's own search and filters, the page, and what is asked already. */
export function lasting(address: string, at: string, docs: (Paged | undefined)[]): { address: string; once: boolean } {
  const [path, asked] = cut(address);
  const stay = new Set([...PLACE, ...cut(at)[1].keys(), ...docs.flatMap((p) => (p ? [p.search?.key ?? "", ...p.filters.map((f) => f.key)] : []))]);
  const gone = [...asked.keys()].filter((k) => !stay.has(k));
  for (const k of gone) asked.delete(k);
  return { address: joined(path, asked), once: gone.length > 0 };
}

/** The same question with other words or picks, from its first page; "" takes one away. */
export function askWith(at: string, changes: Record<string, string>): string {
  const [path, asked] = cut(at);
  for (const k of PLACE) asked.delete(k);
  // A control character in an address is refused (lib/plugins.ts, ownAddress), and is nothing to search for.
  for (const [k, v] of Object.entries(changes)) { if (v) asked.set(k, v.replace(/\p{Cc}/gu, " ")); else asked.delete(k); }
  return joined(path, asked);
}

/** What is picked in a filter: as asked, else as the tool answered (its usual pick). */
export const pickedIn = (at: string, f: Paged["filters"][number]): string => cut(at)[1].get(f.key) ?? f.picked ?? "";

/** Whether anything was asked beside the page: there is something to clear. */
export const asksMore = (at: string): boolean => [...cut(at)[1].keys()].some((k) => !PLACE.includes(k));

/** The words this list may be asked with: its page, its search and its filters. */
const ownWords = (paged: Paged) => new Set([...PLACE, ...(paged.search ? [paged.search.key] : []), ...paged.filters.map((f) => f.key)]);

/** Words of this console's own in a tab's address: never taken for a list's. */
const CONSOLES = new Set(["open", "period", "part", "display", UNDER_PARAM]);
/** A link from elsewhere (Needs you, the search) is made before anybody knows that the tab is a list in pages, so it has the tool's words as they
 *  are ("?person=Ana"). The address as this list reads it, or null when there is nothing to change. */
export function settled(paged: Paged, now: URLSearchParams): URLSearchParams | null {
  const loose = [...ownWords(paged)].filter((k) => now.has(k) && !CONSOLES.has(k));
  if (!loose.length) return null;
  const out = new URLSearchParams(now);
  for (const k of loose) {
    if (!out.has(UNDER + k)) out.set(UNDER + k, now.get(k)!);
    out.delete(k);
  }
  return out;
}

/** What an address asks of this list: true when every word is one of its own, "again" with none, false when one is not. */
export function knownTo(paged: Paged, address: string): boolean | "again" {
  const words = [...cut(address)[1].keys()], own = ownWords(paged);
  return words.length ? words.every((w) => own.has(w)) : "again";
}
