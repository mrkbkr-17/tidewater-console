import { useSearchParams } from "react-router-dom";
import { ListPages } from "@/components/ui/list-pages";
import { RoundFilter } from "@/components/ui/round-filter";
import { SearchField } from "@/components/ui/search-field";
import { useTypedSearch } from "@/lib/typed-search";
import type { Asked } from "@/lib/why-slow";

// A list the tool searches, narrows and pages, with what is asked kept in the address: the queries that took longest, and hour by hour.

/** The most letters the tool searches for. */
const LONGEST = 100;

/** What the address asks for, and the box typed in. */
export function useListAsk() {
  const [params, setParams] = useSearchParams();
  const at: Asked = { search: (params.get("search") ?? "").slice(0, LONGEST), show: params.get("show") ?? "all", page: Math.max(1, Math.floor(Number(params.get("page"))) || 1) };
  const go = (to: Partial<Asked>, replace = false) => setParams((old) => {
    const p = new URLSearchParams(old), next = { ...at, page: 1, ...to };
    for (const [k, v] of [["search", next.search], ["show", next.show === "all" ? "" : next.show], ["page", next.page > 1 ? String(next.page) : ""]]) { if (v) p.set(k, v); else p.delete(k); }
    return p;
  }, { replace });
  const [typed, setTyped] = useTypedSearch(at.search, (q) => go({ search: plainWords(q) }, true));
  return { at, typed, setTyped, go };
}
/** Typed words without tabs and other signs nobody sees, which a tool refuses. */
export const plainWords = (typed: string) => typed.replace(/\p{Cc}/gu, " ").trim();
/** Changes what the address asks for; the page starts at 1 again unless it is given. */
type Go = ReturnType<typeof useListAsk>["go"];

/** The box to search in. What is typed goes to the address once the typing rests (useListAsk). */
export const SearchBox = ({ typed, setTyped, placeholder, label }: { typed: string; setTyped: (v: string) => void; placeholder: string; label: string }) =>
  <SearchField value={typed} onChange={setTyped} placeholder={placeholder} label={placeholder || label} max={LONGEST} className="mt-2.5" />;

/** The buttons that narrow the list, each with how many it leaves. Nothing without filters. */
export const Chips = ({ filters, show, go }: { filters: { key: string; label: string; count: number }[]; show: string; go: Go }) => (filters.length > 0 ? (
  <div className="mb-1.5 mt-2.5 flex flex-wrap gap-2">
    {filters.map((f) => <RoundFilter key={f.key} on={show === f.key} press={() => go({ show: f.key })} size="text-[12px]">{f.label} {f.count.toLocaleString("en-US")}</RoundFilter>)}
  </div>
) : null);

/** Which rows are shown, and the buttons to the pages before and after. */
export const Pager = ({ p, waits, go }: { p: { page: number; previous: boolean; next: boolean; previousLabel: string; nextLabel: string; line: string }; waits: boolean; go: Go }) => (
  <ListPages words={p.line} says="status" size="text-[13px]" buttons="default" className="gap-2.5 border-t border-line pt-3" previousLabel={p.previousLabel} nextLabel={p.nextLabel}
    previous={p.previous && !waits ? () => go({ page: p.page - 1 }) : undefined} next={p.next && !waits ? () => go({ page: p.page + 1 }) : undefined} />
);
