import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { ListPages } from "@/components/ui/list-pages";
import { getPage } from "@/lib/page-shape";
import { askOf, askWords, dropPicks, joinWords, pathOf, withAsk } from "@/lib/long-list";
import { useOnce } from "@/lib/once";
import { fmt } from "@/lib/numbers";
import { goPath, pageApi, usePlugins, type BoardGo, type PageDoc, type PagePager } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";

// The ways on from a part of a page that lead to no card (contract section 4, "Long lists" and "To another tab"): another
// page of rows, an answer drawn in the page's place, and another of the tool's tabs.

/** What a part of a page may ask of the page it stands on. */
export interface Ways {
  /** Changes the words of the console's address; the page is then asked for with them. */
  ask: (change: (p: URLSearchParams) => void) => void;
  /** Draws this address in the page's place. */
  inPlace: (open: string) => void;
  /** Where an answer in the page's place stands: an address of this tab; "" for the page drawn now; null when no address can say it. */
  to?: (open: string) => string | null;
  /** The address being drawn in the page's place just now. */
  asking?: string;
  /** What is on the screen is from before the last press. */
  reading: boolean;
}
/** Null where there is no page of its own to change: in a pop-up card. */
export const PageWays = createContext<Ways | null>(null);
/** The ways of the page this part stands on; null in a pop-up card. */
export const usePageWays = () => useContext(PageWays);

/** The words each tab's lists take, once an answer has said them. They are only ever added to, so that two answers that differ cannot
 *  send the page back and forth. */
const learnt = new Map<string, { source: string; words: string[] }>();

/** The search is asked for this long after the last letter. */
const CALM = 250;

/** What a tab is asked for: its own address, and for a long list what the console's address says. */
export function usePageAsk(plugin: string, source?: string) {
  const [params] = useSearchParams();
  const id = `${plugin} ${source}`;
  const [, again] = useState(0);
  const known = learnt.get(id);
  const want = source && (known ? withAsk(known.source, known.words, params) : source);
  const [at, setAt] = useState(want);
  // Only the words of the search wait; a page, a pick or another tab is asked for at once.
  const typing = !!want && !!at && want !== at && pathOf(want) === pathOf(at) && (askOf(want).get("q") || "") !== (askOf(at).get("q") || "") && !!askOf(want).get("q");
  useEffect(() => {
    if (want === at) return;
    if (!typing) { setAt(want); return; }
    const t = setTimeout(() => setAt(want), CALM);
    return () => clearTimeout(t);
  }, [want, at, typing]);
  const learn = (doc?: PageDoc) => {
    if (!source || !doc) return;
    const was = learnt.get(id), words = joinWords(was?.words || [], askWords(doc));
    if (!words.length || words === was?.words) return;
    const own = doc.long && pageApi(plugin, doc.long.source) ? doc.long.source : was?.source || source;
    learnt.set(id, { source: own, words });
    again((n) => n + 1);
  };
  return { source: typing ? at : want, typing, long: !!known, words: known?.words || [], base: known?.source || source, learn };
}

/** Answers drawn in the page's place. `keyOf` is where the page asked for at an address is kept. */
export function useInPlace(plugin: string, asked: ReturnType<typeof usePageAsk>, keyOf: (source: string) => readonly unknown[]) {
  const qc = useQueryClient();
  const once = useOnce();
  const [, setParams] = useSearchParams();
  const [asking, setAsking] = useState<string>();
  const [failed, setFailed] = useState<{ at?: string; why: string } | null>(null);
  const ask: Ways["ask"] = (change) => setParams(() => {
    const p = new URLSearchParams(window.location.search);
    change(p);
    return p;
  }, { replace: true });
  const inPlace = (open: string) => once(async () => {
    const { source, base, words } = asked;
    if (!source || !base) return;
    setFailed(null);
    const sent = askOf(open), here = new URLSearchParams(window.location.search);
    // "Read again" with a word of its own (?fresh=1) keeps the search and the page; an address that names a place is that place.
    const stays = [...sent.keys()].length > 0 && !words.some((w) => sent.has(w));
    const url = pageApi(plugin, stays ? withAsk(open, words, here) : open);
    if (!url) { setFailed({ at: source, why: "This button opens an address the console does not follow." }); return; }
    setAsking(open);
    try {
      const doc = await getPage(url);
      const all = joinWords(words, askWords(doc)), next = new URLSearchParams(here);
      if (!stays && pathOf(open) === pathOf(base)) {
        dropPicks(next);
        for (const w of all) { const v = sent.get(w); if (v) next.set(w, v); else next.delete(w); }
      }
      const to = keyOf(withAsk(base, all, next));
      // A usual read still on its way began before this answer: it must not take its place.
      await qc.cancelQueries({ queryKey: to, exact: true });
      qc.setQueryData(to, doc);
      asked.learn(doc);
      if (next.toString() !== here.toString()) setParams(next, { replace: true });
    } catch (e) {
      setFailed({ at: source, why: e instanceof Error ? e.message : "" });
    } finally {
      setAsking(undefined);
    }
  }, "in place");
  // The line goes with the next press, or once another page is asked for.
  const line = failed && failed.at === asked.source ? <Problem tone="warn" error={new Error(`That did not work. This is still the page from before. ${failed.why}`.trim())} /> : null;
  return { ask, inPlace, asking, failed: line };
}

/** Previous and Next under rows the tool sends a page at a time. */
export function PagerFoot({ pager, total, className }: { pager: PagePager; total?: number; className?: string }) {
  const ways = usePageWays();
  const to = (n: number) => ways?.ask((p) => { if (n > 1) p.set(pager.ask, String(n)); else p.delete(pager.ask); p.delete("open"); });
  const all = total ?? pager.total;
  const from = pager.from ?? 1, words = all === 0 ? "Showing none" : `Showing ${fmt(from)} to ${fmt(pager.to ?? from)}${all === undefined ? "" : ` of ${fmt(all)}`}`;
  return <ListPages words={words} says="polite" size="" className={className} testId="pager" one={!ways || pager.pages <= 1} previousLabel={pager.previous_label} nextLabel={pager.next_label}
    previous={pager.previous ? () => to(pager.page - 1) : undefined} next={pager.next ? () => to(pager.page + 1) : undefined} />;
}

/** The tool's own search over a panel's rows. In a pop-up card there is no address to keep it in, so no box. */
export function PanelSearch({ search, pager, label }: { search: { key: string; value: string; placeholder?: string }; pager?: PagePager; label: string }) {
  const ways = usePageWays();
  const [params] = useSearchParams();
  if (!ways) return null;
  return (
    <input type="search" value={params.get(search.key) ?? ""} placeholder={search.placeholder} aria-label={search.placeholder || `Search ${label}`}
      onChange={(e) => { const v = e.target.value; ways.ask((p) => { if (v) p.set(search.key, v); else p.delete(search.key); if (pager) p.delete(pager.ask); }); }}
      className="my-2 h-10 w-full rounded-control border border-line bg-panel px-3 [@media(pointer:coarse)]:h-[46px] [@media(pointer:coarse)]:text-[16px]" data-testid="panel-search" />
  );
}

/** What a panel's `go` leads to; no address when this person does not have that tab. */
function useGoTo(plugin: string, go: BoardGo): string | null {
  const tool = usePlugins(useMe().data).data?.plugins.find((p) => p.id === plugin);
  return tool?.tabs.some((t) => t.key === go.tab) ? goPath(plugin, go) : null;
}
/** A whole card that leads to another tab; the card alone where the tab is not this person's. */
export function GoCard({ plugin, go, children }: { plugin: string; go: BoardGo; children: ReactNode }) {
  const to = useGoTo(plugin, go);
  return to ? <Link to={to} className="go-card block h-full rounded-card [&>*]:transition-colors [&>*:hover]:border-accent" data-testid="go-card">{children}</Link> : <>{children}</>;
}
/** The link to another tab, in words. */
export function GoLink({ plugin, go, children, className }: { plugin: string; go: BoardGo; children?: ReactNode; className?: string }) {
  const to = useGoTo(plugin, go);
  if (!to) return <>{children}</>;
  return <Link to={to} className={cn("text-accent hover:underline", !children && "touch-44 inline-flex items-center self-start font-medium", className)}>{children || go.label || "Open"}</Link>;
}
