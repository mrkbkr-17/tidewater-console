import { pathOf } from "@/lib/paged";
import { PAGES, pageApi, tabPath, type Action, type BoardButton, type PageDoc, type PluginInfo } from "@/lib/plugins";

// A tool's page that is no tab and too much for a pop-up card (contract section 4, "A page without a tab"). Its address in the
// console is a tab's own with `/at/` and the tool's address behind it, so a link, a reload and Back keep it, and the menu shows the tab.

/** Panels that are too much for a card. Ways on to other pages ("cards", as "Find the cause" on a change) are not. */
const panels = (doc: PageDoc) => !!doc.board?.some((r) => r?.panels?.some((p) => p?.kind !== "cards"));

/** Whether this answer is a page of its own wherever it is opened: a list the tool searches and pages, or panels under a head. */
export const isOwnPage = (doc: PageDoc): boolean => (doc.kind === "list" ? !!doc.long : doc.kind === "detail" && panels(doc) && !!doc.head);
/** Opened from such a page, one with panels is the next page; anything smaller is a card on top. */
export const isNextPage = (doc: PageDoc): boolean => isOwnPage(doc) || (doc.kind === "detail" && panels(doc));

/** A list with nothing in it yet that says so itself (`none`): its first button stands in that card, not in the page's head. */
export function noneYet(doc?: PageDoc): { button?: BoardButton } | null {
  if (doc?.kind !== "list" || !doc.none || doc.rows?.length || doc.long?.q) return null;
  const a = doc.actions?.find((x) => x.primary) || doc.actions?.[0];
  return a ? { button: { label: a.label, action: a, primary: true } } : {};
}
/** The buttons in the head of the page: all but the one that stands in the card of an empty list. */
export const headActions = (doc: PageDoc): Action[] => { const own = noneYet(doc)?.button?.action; return (doc.actions || []).filter((a) => a !== own); };

/** The console's address for it; null when the console does not follow the tool's address. */
export function ownPagePath(plugin: string, tab: string, source: string): string | null {
  return pageApi(plugin, source) ? `${tabPath(plugin, tab)}/at/${source.slice(PAGES.length)}` : null;
}
/** Where one of the tool's pages is shown in the console: on the tab that is its own, else as a page under `under`, or the tab it belongs to.
 *  Null when the tool has no tab here or the console does not follow the address. */
export function pagePlace(plugin: string, tabs: PluginInfo["tabs"], source: string, under?: string): string | null {
  const path = pathOf(source), same = tabs.find((t) => pathOf(t.source) === path);
  if (same) return pageApi(plugin, source) && tabPath(plugin, same.key) + source.slice(path.length);
  const over = tabs.filter((t) => path.startsWith(`${pathOf(t.source)}/`)).sort((a, b) => pathOf(b.source).length - pathOf(a.source).length)[0];
  const at = under ?? (over || tabs[0])?.key;
  return at === undefined ? null : ownPagePath(plugin, at, source);
}
/** The tool's address behind one of the console's: "/p/mill/home/at/wheel/a%20b" and "?page=2". */
export const sourceAt = (pathname: string, search: string): string => PAGES + pathname.split("/").slice(5).join("/") + search;

/** The page with every note in a box of its tone: there a note says how the page stands, and is no line beside a card. */
export const boxedNotes = (doc: PageDoc): PageDoc => (doc.board
  ? { ...doc, board: doc.board.map((r) => ({ ...r, panels: r.panels.map((p) => (p.kind === "note" ? { ...p, box: true } : p)) })) } : doc);

/** Where Back leads, kept with the step in the browser's history: the name of the page before. */
export interface CameFrom { before?: string }
