import { pathOf } from "@/lib/long-list";
import { PAGES, pageApi, tabPath } from "@/lib/plugins";

// Several pages in one tab (contract section 4, "Several pages in one tab"): a link or a button that is drawn in the page's
// place may lead to another of the tool's pages. Which one stands in the console's own address, so Back, a reload and a link keep it.

/** The console's word for it; never a tool's own (lib/page-shape.ts). */
export const PART = "part";
const PLAIN = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const LONGEST = 120;
/** Words of the address the console keeps for itself: a tool's link cannot set them. */
const OWN = ["open", "display", PART];

/** The page a tab draws: its own, or the one its address names. An odd word is passed over. */
export const partSource = (tabSource: string, part: string | null): string =>
  (part && part.length <= LONGEST && PLAIN.test(part) && PAGES + part !== pathOf(tabSource) ? PAGES + part : tabSource);

/** Where `open` leads in the console: an address of this tab; "" when it is the page drawn now; null when no address can say it. */
export function partPath(plugin: string, tab: { key: string; source: string }, now: string, open: string): string | null {
  const path = pathOf(open);
  if (path === pathOf(now)) return "";
  const own = path === pathOf(tab.source), part = path.slice(PAGES.length);
  if (!pageApi(plugin, open) || (!own && partSource(tab.source, part) !== path)) return null;
  const p = new URLSearchParams(open.slice(path.length + 1));
  for (const w of OWN) p.delete(w);
  if (!own) p.set(PART, part);
  const asked = p.toString();
  return tabPath(plugin, tab.key) + (asked && `?${asked}`);
}
