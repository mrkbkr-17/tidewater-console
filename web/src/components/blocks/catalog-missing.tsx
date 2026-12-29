import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BringCard } from "@/components/blocks/catalog-bring";
import { EXPORT, isOlder, PagesFoot, TopTabs, useOpen } from "@/components/blocks/catalog-parts";
import { Blank, Tag } from "@/components/blocks/costs-view";
import { ListDownload } from "@/components/blocks/list-download";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { TryAgain, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RoundFilter } from "@/components/ui/round-filter";
import { SearchField } from "@/components/ui/search-field";
import { called, count, kindWord, readData } from "@/lib/catalog";
import { LACK_WORDS, LACKS, MISSING_ALL, missingSource, readBrought, readMissing, WHERE, type Group, type Lack, type Lacking, type MissingAsked, type MissingPage, type Where } from "@/lib/catalog-missing";
import { counted } from "@/lib/format";
import { UNREADABLE } from "@/lib/page-shape";
import type { PluginInfo } from "@/lib/plugins";
import { useTypedSearch } from "@/lib/typed-search";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// The Catalog's tab "What is missing": what has no description, owner or mark, counted by tool, database and
// schema, listed with the most used first, and as a file to fill in and bring back. The tool does all of it; nothing here changes anything in AWS.

/** In the address beside the list's own search, so each tab comes back as it was. */
const AT = { q: "miss-q", lacks: "miss", page: "miss-page", tool: "miss-tool", place: "miss-place", database: "miss-database", schema: "miss-schema" };
function readAsked(p: URLSearchParams): MissingAsked {
  const lacks = p.get(AT.lacks) as Lack, page = Number(p.get(AT.page));
  return { q: (p.get(AT.q) || "").slice(0, 200), lacks: LACKS.includes(lacks) ? lacks : "", page: Number.isInteger(page) && page > 1 ? page : 1,
    where: Object.fromEntries(WHERE.flatMap((k) => (p.get(AT[k]) ? [[k, p.get(AT[k])!]] : []))) };
}
const whereOf = (g: Group): Where => Object.fromEntries(WHERE.flatMap((k) => (g[k] ? [[k, g[k]!]] : [])));
const sameWhere = (a: Where, b: Where) => WHERE.every((k) => (a[k] ?? "") === (b[k] ?? ""));

/** What the catalog does not know yet: how much, where, and the list to work through, with a file to fill in and bring back. */
export function Missing({ info }: { info: PluginInfo }) {
  const [params, setParams] = useSearchParams(), asked = readAsked(params);
  // The numbers are of the whole catalog; the list is of what is picked. With nothing picked they are one question.
  const whole = useScreen(info.id, missingSource(MISSING_ALL)), page = useScreen(info.id, missingSource(asked), { keep: true });
  const all = whole.data && readMissing(whole.data.answer), list = page.data && readMissing(page.data.answer);
  const last = readBrought(readData(useScreen(info.id, EXPORT).data?.answer).brought);
  const [bring, setBring] = useState(false);
  /** What the last file was called: only this page knows, the tool does not keep it. */
  const [named, setNamed] = useState<{ version: number; name: string } | null>(null);
  const ask = (change: Partial<MissingAsked>) => setParams((old) => {
    const p = new URLSearchParams(old), next = { ...readAsked(old), page: 1, ...change };
    const say: [string, string | undefined][] = [[AT.q, next.q], [AT.lacks, next.lacks], [AT.page, next.page > 1 ? String(next.page) : ""], ...WHERE.map((k): [string, string | undefined] => [AT[k], next.where[k]])];
    for (const [k, v] of say) { if (v) p.set(k, v); else p.delete(k); }
    return p;
  }, { replace: true });

  // A Catalog from before this has no such page. Only an old link leads here then, so it is no failure.
  const error = whole.error ?? page.error, again = whole.error ? whole : page;
  const older = isOlder(error);
  const n = all?.data.numbers, may = all?.may_change === true, open = () => setBring(true);
  return (
    <>
      <TopTabs plugin={info.id} on="missing" />
      <PageHead title="What is missing" pills={false} beside sub={n && n.any > 0 ? all!.data.line : undefined} extra={all?.example && <Tag dashed>Example data</Tag>} />
      {older ? <Blank title="Not here yet"><p>It comes with a newer version of Catalog.</p></Blank> : error && (
        <Blank title="What is missing could not be read" buttons={<TryAgain again={again.refetch} asking={again.isFetching} />}>
          <p role="alert" className="[overflow-wrap:anywhere]">{error instanceof Error ? error.message : "Catalog did not answer."}</p><p>Nothing has changed.</p>
        </Blank>
      )}
      {!error && (all === null || list === null) && <Problem error={new Error(UNREADABLE)} />}
      {!error && (all === undefined || list === undefined) && <Waiting what="what is missing" tool={info.name} />}
      {!error && n && n.total === 0 && <Blank title="Nothing here yet"><p>What is missing shows here once Catalog has a list of your tables and buckets.</p></Blank>}
      {!error && n && n.total > 0 && n.any === 0 && (
        <Blank title="Nothing is missing here" buttons={may && last?.undo && <Button onClick={open}>Bring a file back</Button>}>
          <p>{all!.data.owners ? "Every entry has a description, an owner and a mark." : "Every entry has a description and a mark. Show names is off, so owners are left out."}</p>
        </Blank>
      )}
      {!error && all && n && n.any > 0 && list && (
        <>
          <Card>
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-[1_1_280px]">
                <h2 className="font-semibold">Fill in many at once</h2>
                {may ? (
                  <ol className="mt-2.5 flex flex-wrap gap-x-[22px] gap-y-1.5 text-muted">
                    {["Download the list", "Fill in the empty cells", "Bring the file back"].map((s, i) => <li key={s}><b className="font-medium text-fg">{i + 1}</b> {s}</li>)}
                  </ol>
                ) : <p className="mt-2.5 text-muted">You can download the list.</p>}
              </div>
              {may && <Button className="max-sm:w-full" onClick={open}>Bring a file back</Button>}
            </div>
          </Card>
          <Places data={all.data} on={asked.where} pick={(where) => ask({ where })} />
          <Entries plugin={info.id} list={list} any={n.any} asked={asked} ask={ask} />
        </>
      )}
      {bring && <BringCard plugin={info.id} last={last} now={all?.now ?? null} any={n?.any ?? null} named={named} name={setNamed} close={() => setBring(false)} />}
    </>
  );
}

/** Places drawn before "Show all": the list below stays in reach. */
const FIRST = 20;
const shown = (n: Lacking, owners: boolean) => LACKS.filter((k) => k !== "owner" || owners).map((k) => (
  <td key={k} className="border-t border-line py-[9px] ps-2 text-end align-top tabular-nums sm:ps-3.5">{n[k] ? count(n[k]!) : <span className="text-muted">{n[k] === null ? "Not known" : 0}</span>}</td>
));

/** The counts by tool, database and schema. A press narrows the list to that place. */
function Places({ data: { tools, groups, groups_more, owners }, on, pick }: { data: MissingPage["data"]; on: Where; pick: (w: Where) => void }) {
  const [every, setEvery] = useState(false), first = every ? groups : groups.filter((g, i) => i < FIRST || sameWhere(whereOf(g), on));
  const head = "py-[7px] ps-2 text-end align-bottom text-caption font-medium text-muted sm:ps-3.5";
  return (
    <Card>
      <h2 className="font-semibold">Where</h2>
      <table className="mt-1.5 w-full border-collapse text-start" aria-label="Where something is missing">
        <thead><tr><th scope="col" className="py-[7px] text-start align-bottom text-caption font-medium text-muted">Tool, database and schema</th>{LACKS.filter((k) => k !== "owner" || owners).map((k) => <th key={k} scope="col" className={head}>{LACK_WORDS[k]}</th>)}</tr></thead>
        {tools.map((t) => (
          <tbody key={t.tool}>
            <tr className="font-semibold"><th scope="row" className="border-t border-line py-[9px] text-start align-top font-semibold [overflow-wrap:anywhere]">{called(t.tool, t.name)}</th>{shown(t.numbers, owners)}</tr>
            {first.filter((g) => g.tool === t.tool).map((g) => {
              const where = whereOf(g), picked = sameWhere(where, on), words = [g.place, g.database, g.schema].filter(Boolean);
              return (
                <tr key={JSON.stringify(where)} onClick={() => pick(picked ? {} : where)} className={cn("cursor-pointer hover:bg-accent-soft", picked && "bg-accent-soft")}>
                  <td className="border-t border-line py-[9px] ps-3.5 align-top [overflow-wrap:anywhere]">
                    <button type="button" aria-pressed={picked} className="touch-44 text-start"><bdi>{words.length ? words.join(" › ") : "Everything"}</bdi> <span className="text-[12.5px] text-muted">{count(g.numbers.any)} of {count(g.numbers.total)}</span></button>
                  </td>
                  {shown(g.numbers, owners)}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      {(first.length < groups.length || groups_more > 0) && (
        <p className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
          {first.length < groups.length ? <><span>The {first.length} places used most.</span><Button size="sm" onClick={() => setEvery(true)}>Show {count(groups.length)}</Button></>
            : <span>{counted(groups_more, "more place has", "more places have")} something missing. All of them are in the list below.</span>}
        </p>
      )}
    </Card>
  );
}

/** The entries that lack something, the most used first, with a search, pages and a download of the same list. */
function Entries({ plugin, list: { data }, any, asked, ask }: { plugin: string; list: MissingPage; any: number; asked: MissingAsked; ask: (c: Partial<MissingAsked>) => void }) {
  const to = useOpen(), top = useRef<HTMLDivElement>(null);
  const [typed, setTyped, empty] = useTypedSearch(asked.q, (q) => ask({ q }));
  const clear = () => { empty(); ask({ q: "", lacks: "", where: {} }); };
  const go = (page: number) => { ask({ page }); top.current?.scrollIntoView?.({ block: "start", behavior: "instant" }); };
  const narrowed = !!asked.q || !!asked.lacks || Object.keys(asked.where).length > 0;
  const file = data.csv?.split("?")[0], one = Object.fromEntries(["q", "lacks", ...WHERE].map((k) => [k, k]));
  return (
    <Card className="p-0 sm:p-0">
      <div ref={top} className="p-4 sm:p-[18px]">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-[1_1_200px]">
            <h2 className="font-semibold">Most used first</h2>
            <p className="text-muted" aria-live="polite">{data.found === any ? counted(any, "entry", "entries") : `${count(data.found)} of ${counted(any, "entry", "entries")}`}</p>
          </div>
          {file && <ListDownload plugin={plugin} file={{ source: file, name: "catalog-missing", filters: one }} noun={{ one: "entry", many: "entries" }} found={data.found} all={any}
            picked={{ q: asked.q ? [asked.q] : [], lacks: asked.lacks ? [asked.lacks] : [], ...Object.fromEntries(Object.entries(asked.where).map(([k, v]) => [k, [v]])) }} />}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {"q" in data.asked && (
            <SearchField value={typed} onChange={setTyped} placeholder="Search names" label="Search what is missing" className="flex-[1_1_100%]" />
          )}
          {LACKS.filter((k) => data.numbers[k] !== null).map((k) => (
            <RoundFilter key={k} on={asked.lacks === k} press={() => ask({ lacks: asked.lacks === k ? "" : k })} count={data.numbers[k]}>{LACK_WORDS[k]}</RoundFilter>
          ))}
          {narrowed && <button type="button" className="touch-44 px-1 text-accent underline underline-offset-2 hover:no-underline" onClick={clear}>Clear</button>}
        </div>
      </div>
      {data.rows.length ? (
        <ul aria-label="What is missing">
          {data.rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5 border-t border-line px-4 py-3 sm:px-[18px]">
              <span className="min-w-0 flex-[1_1_180px] [overflow-wrap:anywhere]">
                <Link to={to(r.id)} className="touch-44 font-semibold hover:text-accent hover:underline"><bdi>{r.name}</bdi></Link>
                <span className="block text-caption text-muted">{kindWord(r)}{r.place && <> in <bdi>{r.place}</bdi></>}</span>
              </span>
              <span className="flex flex-wrap gap-[5px]">{r.lacks.map((k) => <span key={k} className="whitespace-nowrap rounded-md bg-warn-soft px-[7px] py-0.5 text-[11.5px] font-medium text-warn">{LACK_WORDS[k]}</span>)}</span>
            </li>
          ))}
        </ul>
      ) : <div className="border-t border-line px-5 py-11 text-center"><h3 className="page-title text-[22px] leading-tight">{asked.q ? "Nothing fits" : "Nothing is missing here"}</h3>{asked.q && <p className="mt-2 text-muted">Try other words, or press Clear.</p>}</div>}
      {data.pages > 1 && <PagesFoot data={data} go={go} className="border-t border-line px-4 py-3 sm:px-[18px]" />}
    </Card>
  );
}
