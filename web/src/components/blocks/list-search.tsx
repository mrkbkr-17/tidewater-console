import * as Menu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigationType } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { RoundFilter } from "@/components/ui/round-filter";
import { SearchField } from "@/components/ui/search-field";
import { pageDirection } from "@/lib/direction";
import type { PageDoc, PageFilter, PageRow } from "@/lib/plugins";
import { localTimes } from "@/lib/said-times";
import { cn } from "@/lib/utils";

// Search and filters on a list page (contract section 4, "Search and filters"; first user: Tidewater
// S3's Buckets). The console knows nothing about buckets: it searches the words a row carries and filters on the
// row's `facets`, so every tool's list gets the same box, chips, count and empty state.

/** The rows a list shows at once; "Show more" adds this many again (hundreds stay quick on a phone). */
export const PAGE_ROWS = 200;
/** The values a filter's menu shows at once; the search box finds the rest. */
export const VALUES_SHOWN = 100;
/** The most values a filter shows as chips of their own; one with more stays a menu. */
export const CHIPS_MAX = 6;
/** A list with more rows than this gets the search box even if the tool did not ask for one. */
export const SEARCH_FROM = 8;

/**
 * The rows a list draws, searches and Ctrl K finds: each an object with a key and a title in words. A tool's page reaches the browser as the tool sent it, so one odd row (null,
 * a number for a title, rows that are not a list) must not stop the list page, or the whole console when Ctrl K opens.
 */
export function listRows(doc?: PageDoc): PageRow[] {
  const rows: unknown = doc?.rows;
  if (!Array.isArray(rows)) return [];
  const words = (v: unknown) => typeof v === "string" && !!v.trim();
  const said = (v: unknown) => (typeof v === "string" ? v : undefined);
  return rows.filter((r): r is PageRow => !!r && typeof r === "object" && words((r as PageRow).key) && words((r as PageRow).title))
    // The words a row draws are words: an object there would stop the page ("Objects are not valid as a React child").
    .map((r) => ({ ...r, status: said(r.status) ?? "", line: said(r.line), details: said(r.details), side: said(r.side),
      open: said(r.open), flag: r.flag && typeof r.flag === "object" && words(r.flag.label) ? r.flag : undefined,
      facets: r.facets && typeof r.facets === "object" ? r.facets : undefined, words: said(r.words) }));
}

/** A row's tags as [key, value] pairs, whichever shape the tool sent. */
export function rowTags(r: PageRow): [string, string][] {
  const t = r.tags;
  if (!t) return [];
  if (Array.isArray(t)) return t.filter((x) => x && typeof x.key === "string").map((x) => [x.key, String(x.value ?? "")]);
  if (typeof t === "object") return Object.entries(t).map(([k, v]) => [k, String(v ?? "")]);
  return [];
}

/** A row's value for a filter: `status` is the row's status words; any other key one of its `facets`. */
export function facetOf(r: PageRow, key: string): string {
  if (key === "status") return r.status || "";
  // Its own keys only: a filter called "constructor" would find a value on every row.
  const v = r.facets && Object.hasOwn(r.facets, key) ? r.facets[key] : undefined;
  return v === undefined || v === null ? "" : String(v);
}

/** Half an emoji (text cut in its middle) has no place in an address: encoding it stopped the search. */
export const whole = (s: string) => s.replace(/\p{Cs}/gu, "\u{fffd}");

/** Letters and signs that Unicode keeps apart but people type as one: a phone's curly quotes and long dashes, ø, ł, final ς. */
const SAME: Record<string, string> = { "ß": "ss", "ς": "σ", "ı": "i", "ø": "o", "đ": "d", "ð": "d", "ł": "l", "ħ": "h", "æ": "ae", "œ": "oe", "þ": "th" };
const APART = new RegExp(`[${Object.keys(SAME).join("")}]`, "g");

/**
 * Words as search compares them: any case, accents typed or not (café, cafe and a decomposed cafe + accent are one word), look-alike letters as plain ones (full-width ＷＥＳＴ,
 * ligatures, Turkish İ, German ß as ss), emoji with or without their colour sign, and invisible marks pasted with the
 * words (soft hyphen, zero-width spaces, marks that turn text around) dropped. So "cafe" finds "Café" and "izmir" finds "İzmir".
 */
export function fold(s: string): string {
  return whole(s).normalize("NFKD").replace(/\p{M}+/gu, "")
    .replace(/[\u{ad}\u{61c}\u{200b}-\u{200f}\u{202a}-\u{202e}\u{2060}-\u{2069}\u{feff}]/gu, "")
    .toLowerCase().replace(APART, (c) => SAME[c])
    .replace(/[\u{2018}-\u{201b}\u{2032}\u{2bc}`]/gu, "'").replace(/[\u{201c}-\u{201f}]/gu, '"').replace(/[\u{2010}-\u{2015}\u{2212}]/gu, "-");
}

/**
 * Every word a row may be found by, folded: title, status, line, details, side, flag, facets, tags, words. Fields are
 * kept apart by a new line, which no typed word holds: with a sign between them, that sign would find every row.
 */
export function haystack(r: PageRow): string {
  // A time is found as it is shown, and as the tool sent it.
  const local = [r.status, r.line, r.side, r.flag?.label].map((t) => { const l = t && localTimes(t); return l === t ? "" : l; });
  const parts = [r.title, r.status, r.line, r.details, r.side, r.flag?.label, r.words, r.key, ...local,
    ...Object.values(r.facets || {}).map((v) => String(v ?? "")),
    ...Object.values(r.cells || {}).map((c) => String((c && typeof c === "object" ? `${c.text} ${c.warn || ""}` : c) ?? "")),
    ...rowTags(r).flatMap(([k, v]) => [`${k}=${v}`, k, v])];
  return fold(parts.filter(Boolean).join("\n"));
}

/** The typed words, folded: each must appear somewhere in a row (any order, any case, accents or not). */
export const wordsOf = (q: string) => fold(q).split(/\s+/).filter(Boolean);

/** The values picked in a list's filters, by the filter's key. */
export type Picked = Record<string, string[]>;

/** Rows that hold every typed word and, for each filter with picks, one of the picked values. */
export function narrow(rows: PageRow[], hay: string[], q: string, picked: Picked): PageRow[] {
  const words = wordsOf(q);
  const active = Object.entries(picked).filter(([, v]) => v.length);
  if (!words.length && !active.length) return rows;
  const out: PageRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    const h = hay[i];
    if (!words.every((w) => h.includes(w))) continue;
    if (!active.every(([k, vals]) => vals.includes(facetOf(rows[i], k)))) continue;
    out.push(rows[i]);
  }
  return out;
}

/** A filter's values with how many rows hold each: the tool's `values` in its order, then the others, most first, then A to Z. */
export function filterValues(rows: PageRow[], f: PageFilter): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of rows) {
    const v = facetOf(r, f.key);
    if (v) counts.set(v, (counts.get(v) || 0) + 1);
  }
  const named = [...new Set((f.values || []).map(String))].filter(Boolean);
  const out = named.map((value) => ({ value, count: counts.get(value) || 0 }));
  for (const v of named) counts.delete(v);
  const order = new Intl.Collator(undefined, { numeric: true });
  return [...out, ...[...counts.entries()].map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || order.compare(a.value, b.value))];
}

/** The search box is drawn when the tool asks for it, or by default once the list is longer than a screen. */
export function wantsSearch(doc: PageDoc): boolean {
  if (doc.search === false || doc.paged) return false;
  return !!doc.search || !!doc.filters?.length || (doc.rows || []).length > SEARCH_FROM;
}

/** What a list calls its rows, for one and for many; "row" and "rows" when the tool gives no word. */
export const nouns = (doc: PageDoc) => {
  const one = doc.noun?.one || "row";
  return { one, many: doc.noun?.many || (doc.noun?.one ? one + "s" : "rows") };
};

/** "1 bucket", "12 buckets", "12 of 340 buckets". */
export function countLine(doc: PageDoc, shown: number, all: number): string {
  const n = nouns(doc), word = all === 1 ? n.one : n.many;
  return shown === all ? `${all} ${word}` : `${shown} of ${all} ${word}`;
}

/** The filter picks in the page's address: ?q=words&f.region=eu-west-1&f.region=us-east-1. */
export function readPicked(params: URLSearchParams, filters: PageFilter[]): Picked {
  const out: Picked = Object.create(null);
  for (const f of filters) {
    const v = [...new Set(params.getAll(`f.${f.key}`))].filter(Boolean);
    if (v.length) out[f.key] = v;
  }
  return out;
}

/** `pick` changes one filter from its picks as they are in the address, not as last drawn: two quick picks both count. */
export function SearchBar({ doc, q, setQ, picked, pick, clear, rows }: {
  doc: PageDoc; q: string; setQ: (q: string) => void; picked: Picked; pick: (key: string, change: (was: string[]) => string[]) => void;
  clear: () => void; rows: PageRow[];
}) {
  const filters = doc.filters || [];
  // A filter sent `as: "chips"` shows each value with its count; one with more values than fit in a row stays a menu.
  const chips = useMemo(() => (doc.filters || []).filter((f) => f.as === "chips").map((f) => ({ f, values: filterValues(rows, f) }))
    .filter((c) => c.values.length > 0 && c.values.length <= CHIPS_MAX), [doc.filters, rows]);
  const menus = filters.filter((f) => !chips.some((c) => c.f.key === f.key));
  const picksOf = (f: PageFilter) => (Object.hasOwn(picked, f.key) ? picked[f.key] : []);
  // The box holds its own words: the address follows a moment later, and a box drawn from it lost the caret's place and, typed
  // fast, letters. Words that come from elsewhere (Back, a link, Clear) are taken over; its own, coming back, are not.
  const [text, setText] = useState(q);
  const mine = useRef<string[]>([]);
  const back = useNavigationType() === "POP";
  useEffect(() => {
    const at = back ? -1 : mine.current.indexOf(q);
    mine.current = at < 0 ? [] : mine.current.slice(at + 1);
    if (at < 0) setText(q);
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  const type = (raw: string) => { const v = whole(raw); mine.current.push(v); setText(v); setQ(v); };
  const placeholder = (typeof doc.search === "object" && doc.search?.placeholder) || `Search ${nouns(doc).many === "rows" ? doc.title.toLowerCase() : nouns(doc).many}`;
  const anything = !!q || Object.values(picked).some((v) => v.length);
  return (
    <div className={cn("flex flex-col gap-2 px-[18px] pb-3", !anything && "no-print")}>
      <SearchField value={text} onChange={type} placeholder={placeholder} clear ground="soft" className="text-[14px]" />
      {filters.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filters">
          {chips.length > 0 && <CountChip label="All" count={rows.length} on={!chips.some((c) => picksOf(c.f).length)}
            press={() => { for (const c of chips) if (picksOf(c.f).length) pick(c.f.key, () => []); }} />}
          {chips.map(({ f, values }) => values.map((v) => (
            <CountChip key={`${f.key} ${v.value}`} label={v.value} count={v.count} on={picksOf(f).includes(v.value)}
              press={() => pick(f.key, (was) => (was.includes(v.value) ? [] : [v.value]))} />
          )))}
          {menus.map((f) => (
            <FilterChip key={f.key} f={f} rows={rows} picked={Object.hasOwn(picked, f.key) ? picked[f.key] : []}
              change={(fn) => pick(f.key, fn)} />
          ))}
          {anything && (
            <button type="button" onClick={() => { type(""); clear(); }}
              className="touch-44 ms-1 text-caption font-medium text-accent hover:underline">Clear all</button>
          )}
        </div>
      )}
    </div>
  );
}

/** Under a list drawn a part at a time: a button for the next `PAGE_ROWS` of the rows that are `left`; nothing once all are drawn. */
export const ShowMore = ({ left, press, className }: { left: number; press: () => void; className: string }) =>
  left > 0 ? <div className={cn("text-center", className)}><Button size="sm" onClick={press}>Show {Math.min(PAGE_ROWS, left)} more of {left}</Button></div> : null;

/** One value of a filter with how many rows hold it ("Stopped 2"); pressed again it is taken off. Its words are as large as those around it. */
export const CountChip = ({ label, count, on, press }: { label: string; count?: number; on: boolean; press: () => void }) => (
  <RoundFilter on={on} press={press} count={count} commas={false} size="" className={cn("max-w-full", !on && "text-fg")}><span className="truncate">{label}</span></RoundFilter>
);

/** The first `max` letters, never half an emoji. */
const short = (s: string, max: number) => {
  const letters = Array.from(s.slice(0, max * 2 + 2));
  return letters.length > max ? `${letters.slice(0, max).join("").trimEnd()}…` : s;
};
/** "eu-west-1, us-east-1, us-west-2 or 4 more". */
function anyOf(vals: string[]): string {
  const said = vals.slice(0, 3).map((v) => short(v, 60));
  if (vals.length > 3) return `${said.join(", ")} or ${vals.length - 3} more`;
  return said.length > 1 ? `${said.slice(0, -1).join(", ")} or ${said[said.length - 1]}` : said.join("");
}

/** The usual filters' names for more than one; any other says its own label, as a guess at its plural may be wrong ("Show"). */
const MANY: Record<string, string> = { account: "accounts", environment: "environments", group: "groups", kind: "kinds", network: "networks", owner: "owners",
  project: "projects", region: "regions", size: "sizes", state: "states", status: "statuses", team: "teams", type: "types" };
/** What a filter's menu says while nothing is picked: "All regions". */
export function allOf(f: PageFilter): string {
  const word = f.label.trim().toLowerCase();
  return f.all || (Object.hasOwn(MANY, word) ? `All ${MANY[word]}` : f.label);
}

function FilterChip({ f, rows, picked, change }: { f: PageFilter; rows: PageRow[]; picked: string[]; change: (fn: (was: string[]) => string[]) => void }) {
  const all = useMemo(() => filterValues(rows, f), [rows, f]);
  // What is picked is always in the menu, also when no row holds it any more (an old link), so it can be taken off again.
  const values = useMemo(() => {
    const top = all.slice(0, VALUES_SHOWN), there = new Set(top.map((v) => v.value));
    const held = new Map(all.map((v) => [v.value, v.count]));
    return [...top, ...picked.filter((v) => !there.has(v)).map((value) => ({ value, count: held.get(value) || 0 }))];
  }, [all, picked]);
  if (!values.length) return null;
  const more = all.length - VALUES_SHOWN;
  const on = picked.length > 0;
  const words = !on ? allOf(f) : picked.length === 1 ? `${f.label}: ${picked[0]}` : `${f.label}: ${picked.length} picked`;
  const said = picked.length > 1 ? `${words} (${anyOf(picked)})` : words;
  const toggle = (v: string) => change((was) => (was.includes(v) ? was.filter((x) => x !== v) : [...was, v]));
  return (
    <span className={cn("inline-flex h-8 [@media(pointer:coarse)]:h-auto items-center rounded-full border text-caption",
      on ? "border-accent bg-accent-soft font-medium text-accent" : "border-line bg-panel text-fg")}>
      <Menu.Root dir={pageDirection()}>
        <Menu.Trigger asChild>
          <button type="button" title={picked.length > 1 ? anyOf(picked) : undefined} aria-label={on ? `${said}. Change` : `Filter by ${f.label}${words === f.label ? "" : `: ${words}`}`}
            className="touch-44 inline-flex h-full items-center gap-1 rounded-full ps-3 pe-2 hover:bg-panel-2/70">
            <span className="max-w-[220px] truncate">{words}</span>
            <ChevronDown className="size-3.5 opacity-70" aria-hidden />
          </button>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content align="start" sideOffset={6} aria-label={f.label}
            className="z-50 max-h-[50vh] min-w-[200px] max-w-[min(420px,calc(100vw-24px))] overflow-y-auto rounded-card border border-line bg-panel p-1 shadow-[var(--shadow)]">
            {values.map((v) => (
              <Menu.CheckboxItem key={v.value} checked={picked.includes(v.value)}
                onSelect={(e) => e.preventDefault()} onCheckedChange={() => toggle(v.value)}
                className="flex h-9 cursor-pointer items-center gap-2 rounded-control px-2 text-[13.5px] outline-none focus-visible:-outline-offset-2 focus-visible:outline-accent data-[highlighted]:bg-panel-2">
                <span className="grid size-4 place-items-center">
                  <Menu.ItemIndicator><Check className="size-3.5 text-accent" aria-hidden /></Menu.ItemIndicator>
                </span>
                <span className="min-w-0 flex-1 truncate">{v.value}</span>
                <span className="font-mono text-[11.5px] text-muted">{v.count}</span>
              </Menu.CheckboxItem>
            ))}
            {more > 0 && <Menu.Label className="px-2 py-2 text-caption text-muted">{more} more. Search finds them by name.</Menu.Label>}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {on && (
        <button type="button" aria-label={`Remove the ${f.label} filter`} onClick={() => change(() => [])}
          className="touch-44 me-1 grid size-6 place-items-center rounded-full hover:bg-panel-2/70">
          <X className="size-3.5" aria-hidden />
        </button>
      )}
    </span>
  );
}

/** Nothing matches: say what was searched and offer the way back. */
export function NoMatch({ doc, q, picked, clear }: { doc: PageDoc; q: string; picked: Picked; clear: () => void }) {
  const bits = [q.trim() && `“${short(q.trim(), 80)}”`, ...Object.entries(picked).filter(([, v]) => v.length).map(([k, v]) => {
    const label = doc.filters?.find((f) => f.key === k)?.label || k;
    return `${label}: ${anyOf(v)}`;
  })].filter(Boolean);
  return (
    <div className="mx-[18px] mb-4 rounded-tile border border-dashed border-line px-4 py-6 text-center" role="status">
      <p className="font-medium">No {nouns(doc).many} match {bits.join(", ")}.</p>
      <p className="mt-1 text-caption text-muted">Try fewer words, part of a word, or another filter.</p>
      <button type="button" onClick={clear} className="touch-44 mt-3 text-caption font-medium text-accent hover:underline">
        Clear the search
      </button>
    </div>
  );
}
