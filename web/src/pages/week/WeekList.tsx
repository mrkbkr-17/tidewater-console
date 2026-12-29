import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { inputClass } from "@/components/blocks/form-kit";
import { Loading } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ListPages } from "@/components/ui/list-pages";
import { RoundFilter } from "@/components/ui/round-filter";
import { readWeek, weekSource } from "@/lib/catalog-week";
import { toMs } from "@/lib/format";
import { getPage } from "@/lib/page-shape";
import { askWith, pickedIn } from "@/lib/paged";
import { pageApi } from "@/lib/plugins";
import { useTypedSearch } from "@/lib/typed-search";
import { cn } from "@/lib/utils";
import { weekOf } from "@/lib/week";
import { BrokeLine, CatalogRow, ChangeRow, MissingBox, NeedLine, None, OwnLine, toolOf, type Opened } from "./parts";
import { CATALOG, CHANGES, TRAIL, type Week } from "./use-week";
import { brokeCount, changedCount, Crumb, needsLeast } from "./WeekPage";
import { KINDS, W, type Kind } from "./words";

// One of the three lists behind the Weekly summary, with the other two as tabs. What was changed can be thousands: CloudTrail and Catalog
// each search and cut their own, so the two are not mixed in one list.

const SIZE = 25;
/** What the lists share: the week, the time the page was opened, and the way to open one thing in a card. */
interface Ways { week: Week; now: number; open: (o: Opened) => void }

/** One whole list of the week: what needs somebody, what broke, or what changed. */
export function WeekList({ kind, week, now, open }: Ways & { kind: Kind }) {
  const { needs, broke, changed, catalog } = week, days = weekOf(now), all = changed.state === "reading" || catalog.state === "reading" ? null : changedCount(week);
  const n = (k: Kind): string => k === "needs" ? (needs.failed || needs.reading ? "" : `${needs.total.toLocaleString("en-US")}${needsLeast(week) ? " or more" : ""}`)
    : k === "broke" ? (brokeCount(week) === null || broke.state !== "ok" ? "" : `${broke.data.rows.length.toLocaleString("en-US")}${broke.least ? " or more" : ""}`)
    : all ? `${all.n.toLocaleString("en-US")}${all.least ? " or more" : ""}` : "";
  return (
    <div className="flex flex-col gap-4">
      <Crumb here={W.kinds[kind]} over />
      <div><h1 className="page-title text-title">{W.kinds[kind]}</h1><p className="page-sub mt-1 text-muted">{kind === "needs" ? W.lines.needs : W.lines[kind](days)}</p></div>
      <MissingBox week={week} />
      <nav aria-label="The lists" className="flex max-w-full flex-wrap gap-0.5 self-start rounded-[10px] bg-panel-2 p-[3px]">
        {KINDS.map((k) => <Link key={k} to={`/week/${k}`} aria-current={k === kind ? "page" : undefined}
          className={cn("touch-44 inline-flex items-center whitespace-nowrap rounded-lg px-3 py-[7px] font-medium", k === kind ? "bg-panel text-fg shadow-[var(--shadow)]" : "text-muted hover:text-fg")}>{W.kinds[k]} {n(k)}</Link>)}
      </nav>
      {kind === "changed" ? <Changed week={week} now={now} open={open} /> : <Held key={kind} kind={kind} week={week} now={now} open={open} />}
    </div>
  );
}

/** The box to search a list by. A plain box like the lists to pick from beside it, so not the one with a picture (ui/search-field.tsx). */
const Search = ({ value, set }: { value: string; set: (v: string) => void }) => (
  <input type="search" value={value} maxLength={200} onChange={(e) => set(e.target.value)} aria-label="Search" placeholder="Search for a name or a thing" className={cn(inputClass(false), "w-auto min-w-0 flex-[1_1_260px]")} />
);
/** A list to pick from, with "all" when that is a choice. */
const Pick = ({ label, all, value, choices, set }: { label: string; all?: string; value: string; choices: { value: string; label: string }[]; set: (v: string) => void }) => (
  <select aria-label={label} value={value} onChange={(e) => set(e.target.value)} className={cn(inputClass(false), "w-auto min-w-0 max-w-full")}>
    {all !== undefined && <option value="">{all}</option>}{choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
  </select>
);
/** Buttons of which one is picked. */
const Chips = ({ now, choices, pick }: { now: string; choices: [string, string][]; pick: (v: string) => void }) => (
  <div className="flex flex-wrap gap-2 px-[18px] pb-2.5">{choices.map(([k, w]) => (
    <RoundFilter key={k} on={now === k} press={() => pick(k)} size="text-[13px]">{w}</RoundFilter>
  ))}</div>
);
/** Which rows are shown, and the pages before and after. */
const Foot = ({ words, previous, next }: { words: string; previous?: () => void; next?: () => void }) => (
  <ListPages words={words} previous={previous} next={next} says="status" size="text-[13px]" buttons="default" className="gap-2.5 border-t border-line px-[18px] py-3" />
);
/** The row over a list with its search and filters. */
const Tools = ({ children }: { children: ReactNode }) => <div className="flex flex-wrap gap-2 p-[18px] pb-2.5">{children}</div>;
/** In place of a list that has nothing to show. */
const Nothing = ({ title, words, children }: { title: string; words: string; children?: ReactNode }) => <Card className="!p-0 !pt-4"><None title={title} words={words}>{children}</None></Card>;
/** Back to the weekly summary. */
const Back = () => <Button asChild><Link to="/week">Back to the weekly summary</Link></Button>;
const range = (from: number, to: number, total: number, least: boolean) => (total ? `${from.toLocaleString("en-US")} to ${to.toLocaleString("en-US")} of ${least ? "at least " : ""}${total.toLocaleString("en-US")}` : "0 found");
const top = () => window.scrollTo?.({ top: 0, behavior: "instant" });

/** What needs somebody and what broke: the console holds all of it, so it searches here. */
function Held({ kind, week, now, open }: Ways & { kind: "needs" | "broke" }) {
  const { needs, broke } = week;
  const [q, setQ] = useState(""), [tool, setTool] = useState(""), [chip, setChip] = useState("all"), [page, setPage] = useState(0);
  const least = kind === "needs" ? needsLeast(week) : broke.least;
  const all = kind === "needs"
    ? [...needs.own.map((n) => ({ key: n.key, tool: n.from, text: `${n.title} ${n.why}`, state: "", row: <OwnLine need={n} /> })),
      ...needs.items.map((n) => ({ key: `${n.plugin}/${n.id}`, tool: needs.labelOf(n.plugin, n.plugin_name), text: `${n.title} ${n.why || ""}`, state: "", row: <NeedLine need={n} week={week} now={now} open={open} /> }))]
    : (broke.state === "ok" ? broke.data.rows : []).map((r) => ({ key: r.key, tool: toolOf(week, r), text: `${r.thing} ${r.what} ${r.why}`, state: r.state, row: <BrokeLine row={r} week={week} now={now} open={open} /> }));
  if (kind === "needs" ? needs.reading : broke.state === "reading") return <Loading what="the list" />;
  if (!all.length) {
    const known = kind === "needs" ? !needs.failed && !least : broke.state === "ok" && !least;
    const words = known ? "A quiet week in every tool you may open." : kind === "needs" ? "Not every tool answered." : broke.state === "ok" ? `${broke.seen ? `Nothing broke in ${broke.seen}. ` : ""}${broke.says}`
      : broke.state === "away" ? W.noGlue : broke.state === "old" ? W.older(broke.name) : W.failed(broke.name);
    return <Nothing title={known ? W.none[kind] : W.unknown} words={words}><Back /></Nothing>;
  }
  const words = q.trim().toLowerCase();
  const hit = all.filter((x) => (!tool || x.tool === tool) && (chip === "all" || x.state === chip) && (!words || `${x.tool} ${x.text}`.toLowerCase().includes(words)));
  const at = Math.min(page, Math.max(0, Math.ceil(hit.length / SIZE) - 1)), from = at * SIZE, first = (f: () => void) => { f(); setPage(0); }, turn = (n: number) => { setPage(n); top(); };
  return (
    <Card className="overflow-hidden !p-0">
      <Tools><Search value={q} set={(v) => first(() => setQ(v))} /><Pick label="All tools" all="All tools" value={tool} set={(v) => first(() => setTool(v))} choices={[...new Set(all.map((x) => x.tool))].sort().map((t) => ({ value: t, label: t }))} /></Tools>
      {kind === "broke" && <Chips now={chip} pick={(v) => first(() => setChip(v))} choices={[["all", "All"], ["broken", "Still broken"], ["back", "Works again"], ...(all.some((x) => x.state === "gone") ? [["gone", "Removed"] as [string, string]] : [])]} />}
      {hit.length ? <ul className="border-t border-line">{hit.slice(from, from + SIZE).map((x) => <li key={x.key} className="border-t border-line first:border-t-0">{x.row}</li>)}</ul>
        : <None title="Nothing matches" words="Try other words, or show all."><Button onClick={() => { setQ(""); setTool(""); setChip("all"); setPage(0); }}>Show all</Button></None>}
      <Foot words={range(from + 1, Math.min(hit.length, from + SIZE), hit.length, least)} previous={at ? () => turn(at - 1) : undefined} next={from + SIZE < hit.length ? () => turn(at + 1) : undefined} />
    </Card>
  );
}

/** What was changed, in AWS or in Catalog: a choice of the two where both have something, else the one that has. */
function Changed(ways: Ways) {
  const { changed, catalog } = ways.week, [asked, ask] = useSearchParams();
  if (changed.state === "reading" || catalog.state === "reading") return <Loading what="the list" />;
  const own = catalog.state === "ok" && catalog.data.data.total > 0, aws = changed.state === "ok" && changed.data.total > 0;
  const inCatalog = own && (!aws || asked.get("in") === "catalog");
  const where = own && aws && <Pick label={W.where} value={inCatalog ? "catalog" : ""} choices={[{ value: "", label: changed.name }, { value: "catalog", label: catalog.name }]} set={(v) => ask(v ? { in: v } : {})} />;
  return inCatalog ? <InCatalog {...ways} where={where} aws={aws} /> : <InAws {...ways} where={where} />;
}

/** Catalog's own list of these 7 days. Its times are told by its own clock, as made-up data stands still. */
function InCatalog({ week, now, open, where, aws }: Ways & { where: ReactNode; aws: boolean }) {
  const { changed, catalog } = week, [asked, setAsked] = useState({ q: "", show: "all", page: 1 });
  const [words, setWords, emptyBox] = useTypedSearch(asked.q, (to) => setAsked((a) => ({ ...a, q: to, page: 1 })));
  const source = weekSource(asked);
  const q = useQuery({ queryKey: ["plugins", CATALOG, "page", source], retry: false, placeholderData: keepPreviousData, queryFn: () => getPage(pageApi(CATALOG, source)!) });
  const doc = q.data && readWeek(q.data.answer), d = doc?.data, turn = (page: number) => () => { setAsked((a) => ({ ...a, page })); top(); };
  const from = d ? (d.page - 1) * d.per_page : 0, clock = toMs(doc?.now) ?? now;
  return (
    <Card className="overflow-hidden !p-0">
      <Tools><Search value={words} set={setWords} />{where}</Tools>
      {!!d?.filters.length && <Chips now={asked.show} pick={(show) => setAsked((a) => ({ ...a, show, page: 1 }))} choices={d.filters.map((f): [string, string] => [f.show, f.label])} />}
      {q.isError || (q.data && !d) ? <div className="px-[18px] pb-4"><ReadProblem error={q.error} again={q.refetch} asking={q.isFetching} /></div> : !d ? <p role="status" className="px-[18px] pb-4 text-muted">Loading…</p>
        : d.rows.length ? <ul className="border-t border-line">{d.rows.map((r, i) => <li key={`${r.thing?.id ?? r.word?.number}/${r.title}/${i}`} className="border-t border-line first:border-t-0"><CatalogRow row={r} now={clock} names={d.names} open={open} /></li>)}</ul>
        : <None title="Nothing matches" words="Try other words, or show all."><Button onClick={() => { emptyBox(); setAsked({ q: "", show: "all", page: 1 }); }}>Show all</Button></None>}
      {d?.note && <p className="border-t border-line px-[18px] py-3 text-[13px] text-muted">{d.note}</p>}
      {!aws && <p className="border-t border-line px-[18px] py-3 text-[13px] text-muted">{changed.state === "ok" && !changed.unknown ? W.quietAws : W.unknownAws}.</p>}
      <Foot words={range(from + 1, from + (d?.rows.length ?? 0), d?.found ?? 0, catalog.least)} previous={d && d.page > 1 ? turn(d.page - 1) : undefined} next={d && d.page < d.pages ? turn(d.page + 1) : undefined} />
    </Card>
  );
}

/** CloudTrail's own list of these 7 days, page by page, as it sends it. */
function InAws({ week, open, where }: Ways & { where: ReactNode }) {
  const { changed, catalog } = week, [asked] = useSearchParams(), who = asked.get("person") || "", by = asked.get("by") || "";
  // An older CloudTrail does not know "by", and is not asked for it.
  const start = askWith(CHANGES, { person: who, by: changed.state === "ok" && changed.data.who ? by : "" });
  const [at, setAt] = useState(start);
  const [words, setWords, emptyBox] = useTypedSearch(new URLSearchParams(at.split("?")[1]).get("search") || "", (search) => setAt((a) => askWith(a, { search })));
  useEffect(() => { setAt(start); emptyBox(); }, [start]);   // eslint-disable-line react-hooks/exhaustive-deps
  const q = useQuery({ queryKey: ["plugins", TRAIL, "page", at], enabled: changed.state === "ok", retry: false, placeholderData: keepPreviousData, queryFn: () => getPage(pageApi(TRAIL, at)!) });
  if (changed.state === "reading") return <Loading what="the list" />;
  if (changed.state !== "ok") return <Nothing title={W.unknown} words={changed.state === "away" ? changed.away : changed.state === "old" ? W.older(changed.name) : W.failed(changed.name)}><Back /></Nothing>;
  if (!changed.data.total) return <Nothing title={changed.unknown || catalog.least ? W.unknown : W.none.changed} words={changed.unknown ? W.unread : catalog.least ? `${W.quietAws}. ${catalog.name} could not show everything.` : "A quiet week in every tool you may open."}><Back /></Nothing>;
  const doc = q.data, paged = doc?.paged, rows = doc?.rows || [];
  const made = paged?.filters.find((f) => f.key === "by"), chip = made ? pickedIn(at, made) : "";
  const turn = (to?: string) => (to ? () => { setAt(to); top(); } : undefined);
  return (
    <Card className="overflow-hidden !p-0">
      <Tools><Search value={words} set={setWords} />{where}
        {paged?.filters.filter((f) => f.key === "person" || f.key === "kind").map((f) => <Pick key={f.key} label={f.label} all={f.all} value={pickedIn(at, f)} choices={f.choices} set={(v) => setAt((a) => askWith(a, { [f.key]: v, ...(f.key === "person" ? { by: "" } : {}) }))} />)}</Tools>
      {made && <Chips now={chip} pick={(v) => setAt((a) => askWith(a, { by: v, person: "" }))} choices={[["", "All"], ...made.choices.filter((c) => c.value).map((c): [string, string] => [c.value, c.label])]} />}
      {q.isError ? <div className="px-[18px] pb-4"><ReadProblem error={q.error} again={q.refetch} asking={q.isFetching} /></div> : !doc ? <p role="status" className="px-[18px] pb-4 text-muted">Loading…</p>
        : rows.length ? <ul className="border-t border-line">{rows.map((r) => (
          <li key={r.key} className="border-t border-line first:border-t-0"><ChangeRow open={open} row={{ key: r.key, title: r.title, parts: r.parts, line: (r as { line?: string }).line || "", at: r.side || "", status: r.status, done: r.status === "Done" }} /></li>
        ))}</ul>
        : <None title="Nothing matches" words="Try other words, or show all."><Button onClick={() => { emptyBox(); setAt(CHANGES); }}>Show all</Button></None>}
      <Foot words={range(paged?.from ?? 0, paged?.to ?? 0, paged?.total ?? 0, changed.least)} previous={turn(paged?.previous)} next={turn(paged?.next)} />
    </Card>
  );
}
