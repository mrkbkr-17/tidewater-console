import { useEffect, useRef } from "react";
import { usePageWays } from "@/components/blocks/page-ways";
import { CountChip, SearchBar } from "@/components/blocks/list-search";
import { dropPicks } from "@/lib/long-list";
import { fmt } from "@/lib/numbers";
import type { PageDoc, PageLong } from "@/lib/plugins";

// Over the rows of a long list (contract section 4, "Long lists"): the search and the pull-down or the chips, all answered by the tool.

const NONE = {}, nothing = () => undefined;

/** The search box and filters of a long list. Each change goes into the address, and the tool then sends the page that fits. Nothing where
 *  there is no address of its own to change (a pop-up card). */
export function LongTools({ doc, long, q }: { doc: PageDoc; long: PageLong; q: string }) {
  const ways = usePageWays();
  const pick = long.pick;
  // A pick from a button further up the page ("Show tables") brings the rows into sight.
  const top = useRef<HTMLDivElement>(null), was = useRef(pick?.value);
  useEffect(() => {
    if (was.current === pick?.value) return;
    was.current = pick?.value;
    const at = top.current?.getBoundingClientRect().top ?? 0;
    if (pick?.value && at > window.innerHeight * 0.6) top.current?.closest("section")?.scrollIntoView?.({ block: "start" });
  }, [pick?.value]);
  if (!ways) return null;
  /** Another search or pick starts at its first page. */
  const look = (key: string, v: string) => ways.ask((p) => {
    if (key === pick?.key) dropPicks(p);
    if (v) p.set(key, v); else p.delete(key);
    p.delete(long.pager.ask);
    p.delete("open");
  });
  const chips = pick?.as === "chips";
  const there = !pick?.value || pick.choices.some((c) => c.value === pick.value);
  return (
    <div ref={top} className="flex flex-wrap items-start sm:pe-[18px]">
      <div className="min-w-0 flex-[1_1_260px]"><SearchBar doc={{ ...doc, filters: undefined }} q={q} setQ={(v) => look("q", v)} picked={NONE} pick={nothing} clear={() => look("q", "")} rows={[]} /></div>
      {pick && chips && (
        <div className="mb-3 flex basis-full flex-wrap gap-1.5 px-[18px] max-sm:px-0" role="group" aria-label={pick.label}>
          {/* Without a word for nothing picked, one of them always is: the tool has an All of its own. */}
          {(pick.all || !pick.value) && !pick.choices.some((c) => !c.value || c.label === (pick.all || "All")) && <CountChip label={pick.all || "All"} on={!pick.value} press={() => look(pick.key, "")} />}
          {pick.choices.map((c) => <CountChip key={c.value} label={c.label} count={c.count} on={c.value === pick.value} press={() => look(pick.key, c.value)} />)}
        </div>
      )}
      {pick && !chips && (
        <select aria-label={pick.label} value={pick.value} onChange={(e) => look(pick.key, e.target.value)}
          className="mb-3 h-10 min-w-0 max-w-full rounded-control border border-line bg-panel px-2.5 max-sm:mx-[18px] max-sm:w-full [@media(pointer:coarse)]:h-[46px]">
          <option value="">{pick.all || "All"}</option>
          {!there && <option value={pick.value}>{pick.value}</option>}
          {pick.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          {!!pick.more && <option disabled value=" more">{fmt(pick.more)} more: search for them</option>}
        </select>
      )}
    </div>
  );
}
