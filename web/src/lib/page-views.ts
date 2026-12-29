import { askWords, askOf } from "@/lib/long-list";
import { inAddress, pathOf, placeOf as placeUnder } from "@/lib/paged";
import { PART, partPath, partSource } from "@/lib/page-part";
import { PAGES, tabPath, type PageDoc, type PageView, type PluginInfo } from "@/lib/plugins";

// The second row of tabs (contract section 4, "Several pages in one tab"): pages of a tool that have no tab of their own and stand
// in a tab's place, with a row of links from one to the other. Which one is open is kept in the console's address (lib/page-part.ts).

/** One tab of a tool, as its list of tabs has it. */
export type Tab = PluginInfo["tabs"][number];

/** The tab whose own page this is. */
export const tabAt = <T extends { source: string }>(tabs: T[], open?: string) => (open ? tabs.find((t) => pathOf(t.source) === pathOf(open)) : undefined);
const marked = (doc: PageDoc) => (doc.links || []).filter((l) => l.open && l.key?.startsWith("view-"));

/** The views of a page, the one shown marked. A tool sends them all as `views`, or the others as links with a key "view-...": the page
 *  itself then stands after the tab's own. Fewer than two: no row. */
export function viewsOf(doc: PageDoc, at: string, tabs: { source: string }[]): PageView[] {
  const here = (open: string) => pathOf(open) === pathOf(at);
  const sent = doc.views?.items.map((v) => ({ ...v, on: here(v.open) }));
  if (sent?.length) return sent.length > 1 ? sent : [];
  const others = marked(doc).filter((l) => !here(l.open!)).map((l) => ({ key: l.key, label: l.label, open: l.open!, on: false }));
  if (!others.length) return [];
  const own = others.findIndex((v) => tabAt(tabs, v.open));
  others.splice(own + 1, 0, { key: "here", label: doc.title, open: pathOf(at), on: true });
  return others;
}

/** Where a view leads in the console: the tab whose own page it is, or this tab with the page in its place. Null when no address can say it. */
export function viewPath(plugin: string, tabs: Tab[], tab: string, open: string): string | null {
  const own = tabAt(tabs, open), now = tabs.find((t) => t.key === tab);
  if (own && own.key !== tab) return tabPath(plugin, own.key);
  // Asked as if another page were drawn: the open one leads to itself as it opens.
  return now ? partPath(plugin, now, "", open) : null;
}

/** Where a list opened from a card belongs: on the tab that is its own, or on the one its views (or, for a long list, its links) lead back to; a
 *  list in pages also as a page over the tab whose list it is under. Null: nowhere, so it stays in the card. */
export function placeOf(doc: PageDoc, source: string, tabs: Tab[]): { tab: string; search: string } | null {
  if (doc.kind !== "list" || !(doc.paged || doc.long || doc.views?.items.length || marked(doc).length)) return null;
  const back = [...(doc.views?.items || []), ...marked(doc), ...(doc.long ? doc.links || [] : [])].map((v) => v.open);
  const own = tabAt(tabs, source), home = own ?? back.map((open) => tabAt(tabs, open)).find((t) => t), path = pathOf(source);
  // A name the address cannot say would open the tab's own page in its place.
  if (!home || (!own && partSource(home.source, path.slice(PAGES.length)) !== path)) return doc.paged ? placeUnder(tabs, source) : null;
  const now = new URLSearchParams(own ? {} : { [PART]: path.slice(PAGES.length) });
  if (doc.paged) return { tab: home.key, search: inAddress(source, now).toString() };
  const sent = askOf(source);
  for (const w of askWords(doc)) { const v = sent.get(w); if (v) now.set(w, v); }
  return { tab: home.key, search: now.toString() };
}
