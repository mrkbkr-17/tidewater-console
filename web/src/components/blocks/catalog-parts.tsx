import { useQuery } from "@tanstack/react-query";
import type { ComponentProps, ReactNode } from "react";
import { Link, useSearchParams, type To } from "react-router-dom";
import { listSource, MARKS, readData, readList, type Advice } from "@/lib/catalog";
import { ApiError } from "@/lib/api";
import { START } from "@/lib/catalog-collections";
import { getPage } from "@/lib/page-shape";
import { pageApi } from "@/lib/plugins";
import { rowsShown } from "@/lib/format";
import { ListPages } from "@/components/ui/list-pages";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// Small parts that the Catalog's pages share: its list, one thing's page and the word list.

/** The look of a link in running words. */
export const link = "touch-44 text-accent underline underline-offset-2 hover:no-underline";
/** One thing's page is the tab's own address with its id; the search and filters stay in it for the way back. */
export const OPEN = "open";
/** Which of the Catalog's own tabs is open; none: the list. */
export const TAB = "tab", WORDS = "words", MISSING = "missing", STARTS = "start", FIND = "find", MINE = "mine";
/** Which collection is open, inside Start here. */
export const COLLECTION = "collection";
/** The page that says which files this Catalog hands out. */
export const EXPORT = "/v1/pages/export";
/** Which tab of one thing's page is open; none: Overview. Another thing starts at its Overview. */
export const VIEW = "view", QUESTIONS = "questions";

/** Keeps the search in the address, for the way back. */
export function useOpen() {
  const [params] = useSearchParams();
  return (id: string | null) => { const p = new URLSearchParams(params); p.delete(VIEW); if (id === null) p.delete(OPEN); else p.set(OPEN, id); return { search: p.toString() }; };
}
/** A page this Catalog does not have, as it is from before it; not a tool that was unplugged. */
export const isOlder = (e: unknown) => e instanceof ApiError && e.status === 404 && !e.message.startsWith("This tool is not plugged in");
/** Whether this Catalog has Start here, and My list with it; undefined: not asked yet; null: it could not be read, and the page
 *  itself says why. Asked apart from the page, and never a failure of its own, so that a "no" stays one while the lists are read again after a change. */
export function useStarts(plugin: string) {
  return useQuery({ queryKey: ["plugins", plugin, "page", START, "there"], retry: false, queryFn: () => getPage(pageApi(plugin, START)!).then(() => true, (e): false | null => (isOlder(e) ? false : null)) });
}
/** The address of one of the Catalog's own tabs. */
export function useTab() {
  const [params] = useSearchParams();
  return (tab: string | null) => { const p = new URLSearchParams(params); p.delete(OPEN); p.delete(VIEW); p.delete(COLLECTION); if (tab === null) p.delete(TAB); else p.set(TAB, tab); return { search: p.toString() }; };
}

/** Tabs inside the Catalog. One tab alone needs no strip, so a page can name its only one and wait for the next. */
export function Strip({ label, tabs }: { label: string; tabs: { key: string; label: string; to: To; on: boolean }[] }) {
  if (tabs.length < 2) return null;
  return (
    <nav aria-label={label} className="flex flex-wrap gap-x-5 border-b border-line">
      {tabs.map((t) => (
        <Link key={t.key} to={t.to} aria-current={t.on ? "page" : undefined}
          className={cn("touch-44 -mb-px inline-flex min-h-[38px] items-center border-b-2 font-medium", t.on ? "border-accent text-accent" : "border-transparent text-muted hover:text-fg")}>{t.label}</Link>
      ))}
    </nav>
  );
}
const WHOLE = listSource({ q: "", show: "all", owner: "", sort: "use", page: 1 });
/** The Catalog's own tabs, one strip for all of them. A tab an older Catalog does not know is left out, but never the one that is open (an old link leads
 *  there): one from before words does not say who may edit them; one from before files names none on its export page, and does not know what is missing. */
export function TopTabs({ plugin, on, source = WHOLE }: { plugin: string; on: "start" | "find" | "words" | "missing"; source?: string }) {
  const to = useTab(), page = useScreen(plugin, source, { keep: true }), about = useScreen(plugin, EXPORT), starts = useStarts(plugin).data === true;
  const list = page.data && readList(page.data.answer), empty = list?.data.total === 0;
  const words = !list || list.may_edit !== null, missing = !empty && !about.error && (!about.data || typeof readData(about.data.answer).csv === "string");
  return <Strip label="Catalog" tabs={[
    ...(starts || on === "start" ? [{ key: STARTS, label: "Start here", to: to(STARTS), on: on === "start" }] : []),
    { key: FIND, label: "Find data", to: to(starts ? FIND : null), on: on === "find" },
    ...(words || on === "words" ? [{ key: WORDS, label: "Words", to: to(WORDS), on: on === "words" }] : []),
    ...(missing || on === "missing" ? [{ key: MISSING, label: "What is missing", to: to(MISSING), on: on === "missing" }] : []),
  ]} />;
}

/** A list the Catalog cuts into pages: how many were found, and which page of them this is. */
interface OnePage { found: number; page: number; pages: number; per_page: number; rows: unknown[] }
/** "Showing 51 to 100 of 1,240", without the full stop. */
export const pageRows = ({ found, page, per_page, rows }: OnePage) => { const from = (page - 1) * per_page; return rowsShown(from + 1, from + rows.length, found); };
/** The foot of such a list, the same for all of them: which rows these are and, when there are more pages, the way to the others. */
export const PagesFoot = ({ data, go, words = `${pageRows(data)}.`, after, className }: { data: OnePage; go: (page: number) => void; words?: string } & Pick<ComponentProps<typeof ListPages>, "after" | "className">) => (
  <ListPages words={words} says="polite" after={after} className={className} one={data.pages <= 1}
    previous={data.page > 1 ? () => go(data.page - 1) : undefined} next={data.page < data.pages ? () => go(data.page + 1) : undefined} />
);

const TONES = { ok: "bg-ok-soft text-ok", info: "bg-info-soft text-info", warn: "bg-warn-soft text-warn", crit: "bg-crit-soft text-crit", quiet: "bg-panel-2 text-muted" };
/** A small mark on a row, in its colour, such as "Gone for now". The Costs pages have a round one with a line around it (costs-press.tsx, Pill).
 *  Two marks stay as they are drawn, their dot stands a little differently: "No answer yet" (catalog-questions.tsx) and what a row lacks (catalog-missing.tsx). */
export const Chip = ({ tone, children }: { tone: keyof typeof TONES; children: ReactNode }) => (
  <span className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-[7px] py-0.5 text-[11.5px] font-medium", TONES[tone])}>{children}</span>
);
const ADVICE = { good: "ok", checked: "info", care: "warn", bad: "crit" } as const;
/** What somebody says of a thing, such as "Checked" or "Do not use". */
export const Pill = ({ mark }: { mark: Advice }) => <Chip tone={ADVICE[mark]}>{MARKS[mark]}</Chip>;

/** A person with their first letters, whether they own the thing, and a number or a line about them. */
export function Person({ name, owner, sub, value }: { name: string; owner?: boolean; sub?: ReactNode; value?: string }) {
  const letters = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("");
  return (
    <div className="flex items-center gap-2.5 border-t border-line py-[9px] first-of-type:border-t-0">
      <span aria-hidden className="grid size-[30px] shrink-0 place-items-center rounded-full bg-accent-soft text-[11.5px] font-semibold text-accent">{letters}</span>
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><b className="font-semibold"><bdi>{name}</bdi></b>{owner && <span className="ms-1.5 rounded-md bg-panel-2 px-[7px] py-0.5 text-[11.5px] font-medium text-muted">Owner</span>}
        {sub && <span className="block text-caption text-muted">{sub}</span>}</span>
      {value && <span className="shrink-0 text-muted">{value}</span>}
    </div>
  );
}
