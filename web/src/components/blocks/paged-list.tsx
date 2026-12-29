import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { CountChip, nouns, whole } from "@/components/blocks/list-search";
import { useFailure } from "@/components/blocks/tool-read";
import { ListPages } from "@/components/ui/list-pages";
import { SearchField } from "@/components/ui/search-field";
import { fmt } from "@/lib/numbers";
import { askWith, asksMore, pathOf, pickedIn } from "@/lib/paged";
import { getPage } from "@/lib/page-shape";
import { pageApi, type PageDoc, type Paged, type WordPart } from "@/lib/plugins";
import { cn } from "@/lib/utils";

/** The tool is asked once the typing rests. */
export const TYPING_RESTS = 300;

/** Asks the tool for another part of a list in pages: `address` is the tool's own, with the page, words and picks in it. */
export type Ask = (address: string) => void;

const CONTROL = "h-10 [@media(pointer:coarse)]:h-[46px] rounded-control border border-line bg-panel px-3 text-[14px]";

/** The search box, the filters and the chips above a list in pages. `at` is the address asked now, also while its answer is on its way. */
export function PagedBar({ doc, paged, at, ask }: { doc: PageDoc; paged: Paged; at: string; ask: Ask }) {
  const box = paged.search, value = box?.value ?? "";
  const [text, setText] = useState(value);
  // The words last asked for: the answer brings them back, and only others (Back, a link, Clear) are taken over into the box.
  const sent = useRef(value);
  useEffect(() => {
    if (value === sent.current) return;
    sent.current = value;
    setText(value);
  }, [value]);
  const now = useRef({ at, ask });
  useEffect(() => { now.current = { at, ask }; });
  const key = box?.key;
  useEffect(() => {
    const words = text.trim();
    if (!key || words === sent.current) return;
    const rest = setTimeout(() => { sent.current = words; now.current.ask(askWith(now.current.at, { [key]: words })); }, TYPING_RESTS);
    return () => clearTimeout(rest);
  }, [text, key]);
  const pick = (k: string, v: string) => ask(askWith(at, { [k]: v }));
  const clear = () => { sent.current = ""; setText(""); ask(pathOf(at)); };
  const chips = paged.filters.filter((f) => f.as === "chips"), menus = paged.filters.filter((f) => f.as !== "chips");
  const placeholder = box?.placeholder || `Search ${nouns(doc).many}`;
  return (
    <div className="flex flex-col gap-2 px-[18px] pb-3">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Search and filters">
        {box && (
          <SearchField value={text} onChange={(v) => setText(whole(v))} placeholder={placeholder} clear ground="soft" className="flex-[1_1_240px] text-[14px]" />
        )}
        {menus.map((f) => {
          const picked = pickedIn(at, f), there = f.choices.some((c) => c.value === picked);
          return (
            <select key={f.key} aria-label={f.label} value={picked} onChange={(e) => pick(f.key, e.target.value)}
              className={cn(CONTROL, "min-w-0 max-w-full flex-[0_1_auto] max-sm:flex-[1_1_40%]")}>
              {f.all !== undefined && <option value="">{f.all}</option>}
              {/* One picked by a link that is not among the choices still says what narrows the list. */}
              {picked && !there && <option value={picked}>{picked}</option>}
              {f.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              {!!f.more && <option disabled value="(more)">{fmt(f.more)} more: search for the name</option>}
            </select>
          );
        })}
      </div>
      {(chips.length > 0 || asksMore(at)) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {chips.map((f) => (
            <span key={f.key} role="group" aria-label={f.label} className={chips.length > 1 ? "flex basis-full flex-wrap gap-1.5" : "contents"}>
              {f.choices.map((c) => { const on = pickedIn(at, f) === c.value; return <CountChip key={c.value} label={c.label} on={on} press={() => { if (!on) pick(f.key, c.value); }} />; })}
            </span>
          ))}
          {asksMore(at) && <button type="button" onClick={clear} className="touch-44 ms-1 text-caption font-medium text-accent hover:underline">Clear all</button>}
        </div>
      )}
    </div>
  );
}

/** "38 changes", as the tool counted them. */
export const PagedCount = ({ doc, paged }: { doc: PageDoc; paged: Paged }) =>
  paged.total === undefined ? null : <span aria-live="polite">{fmt(paged.total)} {paged.total === 1 ? nouns(doc).one : nouns(doc).many}</span>;

/** "1 to 10 of 73" with Previous and Next, which ask the tool's own addresses. */
export function PagedFoot({ paged, ask, reading }: { paged: Paged; ask: Ask; reading: boolean }) {
  const { from, to, total, previous, next } = paged;
  if (!previous && !next && !total) return null;
  const words = (from !== undefined && to !== undefined ? `${fmt(from)} to ${fmt(to)}${total === undefined ? "" : ` of ${fmt(total)}`}` : "") + (reading ? " · Reading…" : "");
  return <ListPages words={words} says="status" size="text-caption" className="border-t border-line px-[18px] py-3" testId="paged-foot" one={!previous && !next}
    previous={previous ? () => ask(previous) : undefined} next={next ? () => ask(next) : undefined} />;
}

/** A list in pages inside a pop-up card: what is asked stays in the card. Any other list is handed back as it came. */
export function usePagedCard(plugin: string, source: string, first: PageDoc) {
  const [asked, setAsked] = useState({ from: source, at: source });
  const at = asked.from === source ? asked.at : source, url = pageApi(plugin, at), other = at !== source;
  const q = useQuery({ queryKey: ["plugins", plugin, "page", at], enabled: other && !!url, retry: false, queryFn: () => getPage(url!),
    placeholderData: (before: PageDoc | undefined) => before });
  const failure = useFailure(at, q);
  const ask: Ask = (address) => setAsked({ from: source, at: address });
  return { doc: (other && q.data) || first, at, ask, reading: other && (q.isPlaceholderData || (q.isPending && !failure)), failure: other ? failure : null, again: q.refetch, asking: q.isFetching };
}

/** Whether the parts say the same words: only then are they drawn in place of them. */
export const saysTheSame = (parts: WordPart[] | undefined, words?: string): parts is WordPart[] => !!parts?.length && parts.map((p) => p.text).join("") === words;

/** Words with the ones that matter in bold. */
export function Bold({ parts }: { parts: WordPart[] }) {
  return <>{parts.map((p, i) => (p.strong ? <b key={i} className="font-semibold">{p.text}</b> : <span key={i} className="font-normal">{p.text}</span>))}</>;
}
