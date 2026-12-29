import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigationType, useSearchParams } from "react-router-dom";
import { DescribeCard, ExportCard, MarkCard, SettingsCard, type CatalogPop } from "@/components/blocks/catalog-cards";
import { Filters, LateBoxes, Where } from "@/components/blocks/catalog-find";
import { Missing } from "@/components/blocks/catalog-missing";
import { OwnerAndMark, WordsOf } from "@/components/blocks/catalog-owner";
import { CollectionPage } from "@/components/blocks/catalog-collection";
import { InCollections, Save } from "@/components/blocks/catalog-keep";
import { MyList } from "@/components/blocks/catalog-mine";
import { COLLECTION, EXPORT, FIND, link, MINE, MISSING, OPEN, pageRows, PagesFoot, Person, Pill, QUESTIONS, STARTS, Strip, TAB, TopTabs, useOpen, useStarts, VIEW, WORDS } from "@/components/blocks/catalog-parts";
import { QuestionsTab, Waits } from "@/components/blocks/catalog-questions";
import { Start } from "@/components/blocks/catalog-start";
import { Words } from "@/components/blocks/catalog-words";
import { Blank, Tag, toolLink } from "@/components/blocks/costs-view";
import { ListDownload } from "@/components/blocks/list-download";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { AmberBox } from "@/components/ui/amber-box";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RoundFilter } from "@/components/ui/round-filter";
import { SearchField } from "@/components/ui/search-field";
import { beganToday, behind, called, count, dayName, GIVES, GIVES_ALL, kindWord, lastUsed, listSource, many, ofGlue, onDay, oneSource, queries, readAt, readData, readList, readThing, SHOWS, size, tablesWord,
  type Asked, type CatalogList, type CatalogOne, type CatalogRow, type Column, type Counting, type Kind, type Show, type Source, type Thing, type Why } from "@/lib/catalog";
import { savedOf } from "@/lib/catalog-collections";
import { focusPage, nowhere } from "@/lib/focus";
import { stampTitle, toMs } from "@/lib/format";
import { UNREADABLE } from "@/lib/page-shape";
import { tabPath, usePlugins, type PluginInfo } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { toolPath } from "@/lib/tool-page";
import { useTypedSearch } from "@/lib/typed-search";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { useItemName } from "@/shell/item-name";

// The Catalog: find the right table or bucket, see what it is, how much it is used and who to ask. The
// Catalog tool answers in its own contract (catalog-1); it asks AWS nothing. Every name, description and column is text from outside, drawn as text.

/** The Catalog. The address alone says which page of it shows, so Back, a kept link and a second browser tab all work. */
export function CatalogView({ info }: { info: PluginInfo }) {
  const [params] = useSearchParams();
  const open = params.get(OPEN), asked = params.get(TAB), tab = [WORDS, MISSING, STARTS, FIND, MINE].find((t) => t === asked) ?? null;
  const number = Number(params.get(COLLECTION)), collection = Number.isSafeInteger(number) && number > 0 && (tab === null || tab === STARTS) ? number : null;
  // An address from before Start here was the first tab: with a search or a filter in it, it is of Find data.
  const finds = tab === FIND || ["q", "show", "tool", "owner", "sort", "page"].some((k) => params.has(k));
  const place = open ?? (collection ? `${COLLECTION} ${collection}` : tab), was = useRef(place), how = useNavigationType();
  // Another thing, or the list again, starts at its top, and the keyboard with it; Back and Forward return to their place by themselves.
  useLayoutEffect(() => {
    if (was.current === place) return;
    was.current = place;
    if (how !== "POP") window.scrollTo?.({ top: 0, behavior: "instant" });
    if (nowhere()) focusPage({ preventScroll: true });
  }, [place, how]);
  return (
    <div className="flex flex-col gap-5" data-testid="catalog">
      {open ? <One key={open} info={info} id={open} /> : collection ? <CollectionPage key={collection} info={info} number={collection} /> : tab === WORDS ? <Words info={info} /> : tab === MISSING ? <Missing info={info} />
        : tab === MINE ? <MyList info={info} /> : tab === STARTS ? <Start info={info} /> : <First info={info} finds={finds} />}
    </div>
  );
}

/** The Catalog's own address: Start here, or the list for a Catalog from before it. `finds`: the address is of the list. Both ways to the list are one
 *  part, or the first search from the bare address would draw a new search box in place of the one being typed in. */
function First({ info, finds }: { info: PluginInfo; finds: boolean }) {
  const starts = useStarts(info.id);
  return finds || starts.data === false ? <Find info={info} /> : starts.data === undefined ? <Waiting what="the catalog" tool={info.name} /> : <Start info={info} />;
}

/** What is not known, in grey words: never a zero or an empty place. */
const Unknown = ({ children = "Not known" }: { children?: ReactNode }) => <span className="text-muted">{children}</span>;
/** What a thing is and where it stands: "Redshift table in a warehouse". */
const Place = ({ of }: { of: { id: string; kind: Kind; place: string } }) => <>{kindWord(of)}{of.place && <> in <bdi className="font-mono [overflow-wrap:anywhere]">{of.place}</bdi></>}</>;

/** Amber, for a list that is not of now, in the tool's own words. */
function Behind({ sources, now }: { sources: Source[]; now: string | null }) {
  return behind(sources, now).map((s) => {
    const at = readAt(s.read_at, now), name = called(s.tool, s.name);
    return (
      <AmberBox key={s.tool} testId="catalog-behind" title={s.state === "never" ? `Nothing was read from ${name} yet.` : at ? `${name} was last read at ${at}.` : `${name} could not be read.`}>{s.words}</AmberBox>
    );
  });
}

/** While 30 days are not complete: since when queries are counted. */
function Counted({ counting, now }: { counting: Counting | null; now: string | null }) {
  if (!counting?.full_on) return null;
  const { days, started, full_on } = counting, span = `${days} ${days === 1 ? "day" : "days"}`;
  return (
    <p className="rounded-tile border border-line bg-panel px-4 py-[11px]" data-testid="catalog-counting">
      {beganToday(counting, now) ? <><b className="font-semibold">Counting started today.</b> Redshift remembers only the last {span}, so that is all you see now. Tidewater keeps a small daily count from here on, and 30 days will be complete on {dayName(full_on)}.</>
        : <><b className="font-semibold">{started ? `Counting started on ${dayName(started)}.` : "Counting has started."}</b> You see the last {span}, and 30 days will be complete on {dayName(full_on)}.</>}
    </p>
  );
}

// ---------------------------------------------------------------- the list

const FILTERS: [Show, string | null][] = [["all", "All"], ["table", null], ["bucket", "S3 buckets"], ["good", "Recommended"], ["none", "No description"]];

function readAsked(p: URLSearchParams): Asked {
  const show = p.get("show") as Asked["show"], page = Number(p.get("page"));
  return { q: (p.get("q") || "").slice(0, 200), show: SHOWS.includes(show) ? show : "all", tool: (p.get("tool") || "").slice(0, 100), owner: p.get("owner") || "", sort: p.get("sort") === "name" ? "name" : "use", page: Number.isInteger(page) && page > 1 ? page : 1 };
}

/** The list of everything, with a search, filters and pages. All of them stand in the address, for the way back. */
function Find({ info }: { info: PluginInfo }) {
  const [params, setParams] = useSearchParams();
  const asked = readAsked(params);
  const page = useScreen(info.id, listSource(asked), { keep: true }), list = page.data && readList(page.data.answer);
  const [pop, setPop] = useState<CatalogPop | null>(null);
  const starts = useStarts(info.id).data === true;
  const ask = (change: Partial<Asked>) => setParams((old) => {
    const p = new URLSearchParams(old), next = { ...readAsked(old), page: 1, ...change };
    if (starts) p.set(TAB, FIND);
    for (const [k, v, plain] of [["q", next.q, ""], ["show", next.show, "all"], ["tool", next.tool, ""], ["owner", next.owner, ""], ["sort", next.sort, "use"], ["page", String(next.page), "1"]]) { if (v === plain) p.delete(k); else p.set(k, v); }
    return p;
  }, { replace: true });
  const [words, setWords, empty] = useTypedSearch(asked.q, (q) => ask({ q }));
  /** One filter alone, without the search and the owner. */
  const only = (show: Asked["show"]) => { empty(); ask({ q: "", show, tool: "", owner: "" }); }, clear = () => only("all");

  const data = list?.data, filters = data?.filters?.length ? data.filters : null, at = list && readAt(list.read_at, list.now);
  return (
    <>
      <TopTabs plugin={info.id} on="find" source={listSource(asked)} />
      <PageHead title="Catalog" pills={false} beside sub="Find the right table or bucket, and who to ask about it." extra={list && (
        <>
          {list.example && <Tag dashed>Example data</Tag>}
          {list.may_change && <button type="button" className={link} onClick={() => setPop({ card: "settings" })}>Settings</button>}
        </>
      )} actions={data ? (
        <div className="flex flex-wrap items-center gap-2.5 text-[12.5px] text-muted max-sm:w-full">
          {at && <span>As of <time dateTime={list.read_at!} title={stampTitle(toMs(list.read_at)!)}>{at}</time></span>}
          {data.total > 0 && <Button className="max-sm:w-full" onClick={() => setPop({ card: "export" })}>Export</Button>}
        </div>
      ) : undefined} />
      {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {list === null && <Problem error={new Error(UNREADABLE)} />}
      {!page.data && !page.error && <Waiting what="the catalog" tool={info.name} />}
      {list && data && (
        <>
          {data.late && <LateBoxes late={data.late} now={list.now} />}
          <Behind sources={data.total ? list.sources.filter((s) => !data.late?.some((l) => l.tool === s.tool)) : list.sources.filter((s) => !saysSo(data.empty, s))} now={list.now} />
          {!data.total ? <Nothing sources={list.sources} why={data.empty} says={data.nothing} /> : (
            <>
              <Counted counting={list.counting} now={list.now} />
              <div className="flex flex-wrap items-center gap-2">
                <SearchField value={words} onChange={setWords} placeholder={data.filters ? "Search names, descriptions, words and owners" : "Search names, descriptions, columns and owners"} label="Search the catalog" className="flex-[1_1_100%]" />
                {filters ? <Filters filters={filters} asked={asked} ask={ask} /> : FILTERS.map(([key, label]) => (
                  <RoundFilter key={key} on={asked.show === key} press={() => ask({ show: key })} count={data.counts[key]}>{label ?? tablesWord(list.sources)}</RoundFilter>
                ))}
                <span className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1 sm:ms-auto">
                  <select aria-label="Owner" value={asked.owner} onChange={(e) => ask({ owner: e.target.value })} className={select}>
                    <option value="">All owners</option>
                    {[...new Set([...data.owners, ...(asked.owner ? [asked.owner] : [])])].map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                  <select aria-label="Order" value={asked.sort} onChange={(e) => ask({ sort: e.target.value === "name" ? "name" : "use" })} className={select}>
                    <option value="use">Most used first</option>
                    <option value="name">By name</option>
                  </select>
                </span>
              </div>
              {data.waiting && <p data-testid="catalog-waiting">{data.waiting.line} {data.waiting.link && <button type="button" className={link} onClick={() => only(data.waiting!.link!.show)}>{data.waiting.link.label}</button>}</p>}
              <CatalogFile plugin={info.id} found={data.found} all={data.total} asked={asked} />
              {data.rows.length ? <Rows plugin={info.id} list={list} q={asked.q} /> : (
                <Blank title={data.nothing?.title ?? "Nothing found"} buttons={<Button onClick={clear}>Clear search and filters</Button>}>
                  <p>{data.nothing ? data.nothing.says : <>{asked.q ? `No name, description, column or owner has “${asked.q}” in it with these filters.` : "Nothing fits these filters."} Try a shorter word.</>}</p>
                </Blank>
              )}
              {data.rows.length > 0 && <Foot data={data} sources={list.sources} now={list.now} go={(n) => { ask({ page: n }); window.scrollTo?.({ top: 0, behavior: "instant" }); }} />}
            </>
          )}
        </>
      )}
      {pop?.card === "export" && <ExportCard plugin={info.id} close={() => setPop(null)} />}
      {pop?.card === "settings" && <SettingsCard plugin={info.id} close={() => setPop(null)} />}
    </>
  );
}
/** Download as CSV, when this Catalog hands out one (its export page names it): always the whole catalog. */
function CatalogFile({ plugin, found, all, asked }: { plugin: string; found: number; all: number; asked: Asked }) {
  const about = readData(useScreen(plugin, EXPORT).data?.answer).csv;
  if (typeof about !== "string" || !about) return null;
  const narrowed: Record<string, string[]> = { show: asked.show === "all" ? [] : [asked.show], tool: asked.tool ? [asked.tool] : [], owner: asked.owner ? [asked.owner] : [] };
  return (
    <div className="flex justify-end">
      <ListDownload plugin={plugin} file={{ source: about, name: "catalog", whole: true }} noun={{ one: "entry", many: "entries" }} found={found} all={all} q={asked.q} picked={narrowed} everything="The whole catalog" />
    </div>
  );
}
const select = "h-[34px] min-w-0 max-w-full rounded-control border border-line bg-panel px-2.5 [@media(pointer:coarse)]:h-[44px]";

/** The words searched for, marked where they stand. */
function Hit({ text, q }: { text: string; q: string }) {
  const low = text.toLowerCase(), at = q && low.length === text.length ? low.indexOf(q.toLowerCase()) : -1;
  return at < 0 ? <>{text}</> : <>{text.slice(0, at)}<mark className="rounded-[3px] bg-warn-soft text-fg [box-shadow:inset_0_-2px_0_rgb(var(--warn-solid)/.45)]">{text.slice(at, at + q.length)}</mark>{text.slice(at + q.length)}</>;
}

const alone = "max-lg:!col-[1/-1] max-lg:!row-auto";
/** The rows of the list, each with who owns it and how much it is used. */
function Rows({ plugin, list: { data, counting, now }, q }: { plugin: string; list: CatalogList; q: string }) {
  const to = useOpen(), days = counting ? `, last ${counting.days} ${counting.days === 1 ? "day" : "days"}` : "";
  const head = "whitespace-nowrap px-2 py-2.5 text-caption font-medium text-muted first:ps-[18px] last:pe-[18px]";
  const used = (r: CatalogRow) => (r.last ? lastUsed(r.last, now) : null) ?? (r.queries === 0 && counting ? `Not in ${counting.days} days` : <Unknown />);
  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      <table className="fold-table w-full border-collapse text-start" aria-label="Catalog">
        <thead><tr>{["Name", "Owner", "Last used", "People", `Queries${days}`].map((h, i) => <th key={h} scope="col" className={cn(head, i === 4 ? "text-end" : "text-start")}>{h}</th>)}</tr></thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-line [&>tr:hover]:bg-panel-2/60 [&_td]:align-top lg:[&_td]:px-2 lg:[&_td]:py-3 lg:[&_td:first-child]:ps-[18px] lg:[&_td:last-child]:pe-[18px]">
          {data.rows.map((r) => (
            <tr key={r.id}>
              <td className="max-lg:!col-[1/-1]">
                <div className="min-w-0">
                  <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                    <Link to={to(r.id)} className="touch-44 font-semibold [overflow-wrap:anywhere] hover:text-accent hover:underline"><bdi><Hit text={r.name} q={q} /></bdi></Link>
                    {r.mark && <Pill mark={r.mark} />}
                    <Waits n={r.waiting} />
                    <Save plugin={plugin} thing={r} />
                  </span>
                  <span className="mt-[3px] block max-w-[62ch] text-muted [overflow-wrap:anywhere]">{r.description ? <Hit text={r.description} q={q} /> : <span className="text-warn">No description yet</span>}</span>
                  {r.hit && <span className="mt-[3px] block text-[12px] [overflow-wrap:anywhere]">In column <bdi className="font-mono"><Hit text={r.hit.column} q={q} /></bdi>{r.hit.means && <>: <Hit text={r.hit.means} q={q} /></>}{r.hit.more > 0 && `, and ${count(r.hit.more)} more`}</span>}
                  <span className="mt-2 block text-caption text-muted">{r.where ? <Where of={{ ...r, where: r.where }} /> : <Place of={r} />}</span>
                </div>
              </td>
              <td data-label="Owner">{r.owner ? <bdi><Hit text={r.owner} q={q} /></bdi> : <Unknown />}</td>
              {r.queries === null ? <td colSpan={3} data-label="Use" className={cn("text-muted", alone)}>{r.not_counted ?? (r.kind === "bucket" ? "Not counted for buckets yet" : ofGlue(r.id) ? "Not counted by Glue" : "Not known yet")}</td> : (
                <>
                  <td data-label="Last used" className="lg:whitespace-nowrap">{used(r)}</td>
                  <td data-label="People" className="tabular-nums">{r.people === null ? <Unknown /> : count(r.people)}</td>
                  <td data-label="Queries" className={alone}>
                    <span className="flex items-center gap-2.5 lg:justify-end">
                      <span aria-hidden className="block h-2 w-[90px] shrink-0 overflow-hidden rounded-full bg-panel-2"><span className="block h-full rounded-full bg-chart" style={{ width: r.queries && data.most ? `max(3px, ${Math.min(100, (r.queries / data.most) * 100)}%)` : 0 }} /></span>
                      <span className="min-w-[52px] text-end font-mono text-[12.5px]">{count(r.queries)}</span>
                    </span>
                  </td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** Which rows these are, the way to the others, and how old the lists behind them are. */
function Foot({ data, sources, now, go }: { data: CatalogList["data"]; sources: Source[]; now: string | null; go: (page: number) => void }) {
  const late = behind(sources, now);
  return (
    <div className="flex flex-col gap-2 text-[12.5px] text-muted">
      <PagesFoot data={data} go={go} words={`${data.pages > 1 ? pageRows(data) : `Showing ${count(data.found)} of ${count(data.total)}`}. ${data.per_page} on a page.`}
        after="A query is counted once for each table it reads. Tidewater never reads the rows." />
      {/* What a list leaves out, in its tool's words. */}
      {sources.filter((s) => s.words && !late.includes(s)).map((s) => <span key={s.tool}><bdi>{called(s.tool, s.name)}</bdi>: {s.words}</span>)}
    </div>
  );
}

/** Whether the empty catalog's card already gives a tool's words, so they do not stand twice. */
const saysSo = (why: Why[] | null, s: Source) => s.state === "never" && !!s.words && !!why?.some((w) => w.tool === s.tool && w.says.includes(s.words));

/** Only Catalog knows whether a tool is off, was not read yet or has nothing, so the sentences are its own. An older one sends none. */
function Nothing({ sources, why, says }: { sources: Source[]; why: Why[] | null; says: CatalogList["data"]["nothing"] }) {
  const me = useMe().data, plugins = usePlugins(me).data?.plugins, said = (why ?? []).filter((w) => w.says.trim());
  // A Catalog with words of its own for this says itself which tools brought no list, Glue too.
  const missing = says ? GIVES_ALL.filter((g) => why?.some((w) => w.tool === null && w.name === g.name)) : GIVES.filter((g) => !sources.some((s) => g.ids.includes(s.tool)));
  const path = ({ ids, listed }: (typeof GIVES)[number]) => {
    const here = plugins?.find((p) => ids.includes(p.id));
    return here && !here.setup_page && here.tabs.length ? tabPath(here.id, here.tabs[0].key) : here?.setup_page || !me?.sample ? toolPath(here?.id ?? listed) : "/services";
  };
  return (
    <Blank title={says?.title ?? "Nothing to show yet"} buttons={missing.length > 0 && missing.map((g, i) => <Button key={g.listed} asChild variant={i ? undefined : "primary"}><Link to={path(g)}>Turn on {g.name}</Link></Button>)}>
      {says?.says && <p className="[overflow-wrap:anywhere]">{says.says}</p>}
      {said.length ? said.map((w, i) => <p key={i} className="[overflow-wrap:anywhere]"><bdi className="font-semibold text-fg">{w.name}</bdi>: {w.says}</p>) : !says?.says && <p>Nothing here yet.</p>}
    </Blank>
  );
}

// ---------------------------------------------------------------- one table or bucket

/** One thing's page with the way back to where the person came from. */
function One({ info, id }: { info: PluginInfo; id: string }) {
  const page = useScreen(info.id, oneSource(id)), one = page.data && readThing(page.data.answer), to = useOpen(), params = useSearchParams()[0], tab = params.get(TAB);
  return (
    <>
      <p><Link to={to(null)} className={link}>{tab === WORDS ? "Back to the words" : tab === MISSING ? "Back to what is missing" : tab === MINE ? "Back to my list" : params.has(COLLECTION) ? "Back to the collection" : tab === STARTS ? "Back to Start here" : "Back to the catalog"}</Link></p>
      {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {one === null && <Problem error={new Error(UNREADABLE)} />}
      {!page.data && !page.error && <Waiting what="this page" tool={info.name} />}
      {one && <ThingPage one={one} info={info} />}
    </>
  );
}

/** The small heading of a part of the page. */
const Label = ({ children }: { children: ReactNode }) => <h2 className="card-label mb-2">{children}</h2>;
/** A name and a value on one line. */
const Line = ({ label, children }: { label: ReactNode; children: ReactNode }) => (
  <div className="flex justify-between gap-3 border-t border-line py-2 first-of-type:border-t-0"><span className="min-w-0 text-muted [overflow-wrap:anywhere]">{label}</span><span className="min-w-0 text-end [overflow-wrap:anywhere]">{children}</span></div>
);

/** What is known about one table, database or bucket, with its questions on a tab beside it. */
function ThingPage({ one: { data: t, now, counting, may_change, may_edit, example, sources }, info }: { one: CatalogOne; info: PluginInfo }) {
  const [pop, setPop] = useState<CatalogPop | null>(null);
  const to = useOpen(), plugins = usePlugins(useMe().data).data?.plugins;
  // A Catalog from before questions says nothing of them: no tab, and an old link to it opens the Overview.
  const asks = t.waiting !== null, questions = useSearchParams()[0].get(VIEW) === QUESTIONS && asks;
  useItemName(t.name);
  const there = toolLink(t.url ?? undefined, plugins), close = () => setPop(null), bucket = t.kind === "bucket", may_mark = may_edit ?? may_change;
  // An editor describes too in a Catalog that keeps questions: the two came together, and one from before would refuse it.
  const may_describe = may_change || (may_edit === true && t.waiting !== null);
  /** This Catalog keeps owners and words: they and the mark have a card of their own. */
  const kept = t.owner_note !== null;
  const { description: d, mark: m } = t, set = m.by && ` Set by ${m.by}${onDay(m.at, now) ? `, ${onDay(m.at, now)}` : ""}.`;
  const from = d.from === "person" ? d.by && `Written by ${d.by}${onDay(d.at, now) ? `, ${onDay(d.at, now)}` : ""}.`
    : d.from === "comment" ? `This comes from the ${ofGlue(t.id) ? "description in Glue" : "comment in Redshift"}.` : d.from === "tag" ? "This comes from the bucket's Description tag." : null;
  const most = t.ask.names && t.ask.people[0], knows = bucket ? "" : most ? ` ${most.name} uses it most and may know.` : t.owner ? ` The owner, ${t.owner}, may know.` : "";
  return (
    <>
      <PageHead title={t.name} pills={false} beside sub={<Place of={t} />} extra={example && <Tag dashed>Example data</Tag>} actions={((may_mark && !kept) || there || savedOf(t) !== null) && (
        <>
          <Save plugin={info.id} thing={t} large />
          {may_mark && !kept && <Button onClick={() => setPop({ card: "mark" })}>{m.mark ? "Change the mark" : "Add a mark"}</Button>}
          {there && t.tool && <Button asChild><Link to={there}>Open in {called(t.tool.id, t.tool.name)}</Link></Button>}
        </>
      )} />
      <Behind sources={sources.filter((s) => s.tool === t.tool?.id)} now={now} />
      {m.mark === "bad" && (
        <div className="rounded-tile bg-crit-soft px-4 py-3 text-crit [overflow-wrap:anywhere]" data-testid="catalog-bad">
          <b className="block font-semibold">Do not use this {t.kind}.</b>
          {m.why}{m.instead && <> Use <Link to={to(m.instead.id)} className="touch-44 underline underline-offset-2 hover:no-underline"><bdi>{m.instead.name}</bdi></Link> instead.</>}{set}
        </div>
      )}
      <Strip label={t.name} tabs={[{ key: "overview", label: "Overview", to: to(t.id), on: !questions },
        ...(asks ? [{ key: QUESTIONS, label: `Questions${t.waiting ? ` ${count(t.waiting)}` : ""}`, to: { search: `${to(t.id).search}&${VIEW}=${QUESTIONS}` }, on: questions }] : [])]} />
      {questions ? <QuestionsTab plugin={info.id} thing={t} /> : <>
      {!bucket && <Counted counting={counting} now={now} />}
      <div className={cn("grid items-start gap-4", kept && "min-[1000px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]")}>
      <Card>
        <Label>What it is</Label>
        {d.text ? <p className="max-w-[70ch] text-[15px] leading-normal [overflow-wrap:anywhere]">{d.text}</p> : <p className="max-w-[70ch] text-[15px] leading-normal text-muted">No one has described this {t.kind} yet.{knows}</p>}
        {d.text && from && <p className="mt-2 text-caption text-muted">{from}</p>}
        {!kept && m.mark && m.mark !== "bad" && <p className="mt-3.5 text-muted [overflow-wrap:anywhere]"><Pill mark={m.mark} /> {m.why}{set}</p>}
        {may_describe && <Button className="mt-3.5" variant={d.text ? undefined : "primary"} onClick={() => setPop({ card: "describe" })}>{d.text ? "Edit the description" : "Describe it"}</Button>}
        {t.words && <WordsOf plugin={info.id} thing={t} words={t.words} may={may_edit === true} />}
      </Card>
      {kept && <OwnerAndMark plugin={info.id} thing={t} now={now} may={may_edit === true} mark={() => setPop({ card: "mark" })} />}
      </div>
      <div className="grid items-start gap-4 min-[1000px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <Card><Label>How much it is used</Label><Use t={t} counting={counting} now={now} /></Card>
          {t.columns.length > 0 && <Columns columns={t.columns} describe={may_describe ? (column) => setPop({ card: "describe", column }) : undefined} />}
        </div>
        <div className="grid min-w-0 gap-4">
          <Card><Label>Who to ask</Label><Ask t={t} days={counting?.days ?? 30} /></Card>
          {t.together.length > 0 && <Card><Label>Often used together</Label>{t.together.map((x) => <Line key={x.id} label={<Link to={to(x.id)} className={link}><bdi>{x.name}</bdi></Link>}><Unknown>{x.queries === null ? "Not known" : queries(x.queries)}</Unknown></Line>)}</Card>}
          <InCollections thing={t} />
          <Card><Label>About</Label><About t={t} /></Card>
        </div>
      </div>
      </>}
      {pop?.card === "mark" && <MarkCard plugin={info.id} thing={t} checks={may_edit !== null} close={close} />}
      {pop?.card === "describe" && <DescribeCard plugin={info.id} thing={t} column={pop.column} close={close} />}
    </>
  );
}

/** How much a thing is used, day by day, or why that is not known. */
function Use({ t: { id, kind, use }, counting, now }: { t: Thing; counting: Counting | null; now: string | null }) {
  if (kind === "bucket") return <p>Tidewater does not count who reads a bucket in this first version. Ask the owner.</p>;
  if (!use && ofGlue(id)) return <p>Glue does not count how often a {kind} is used. Ask the owner.</p>;
  if (!use) return <p className="text-muted">It is not known yet how much this {kind} is used.</p>;
  const days = counting?.days ?? 30, last = lastUsed(use.last, now) ?? (use.queries === 0 ? `Not in ${days} days` : "—");
  const figure = (value: string, words: string) => <p><b className="readout block text-[26px] font-medium leading-tight">{value}</b><span className="text-muted">{words}</span></p>;
  const known = use.days.map((d) => d.queries ?? 0), max = Math.max(1, ...known), first = use.days[0], end = use.days[use.days.length - 1];
  return (
    <>
      <div className="mb-3.5 mt-3 flex flex-wrap gap-x-8 gap-y-1.5">
        {figure(use.queries === null ? "—" : count(use.queries), `${use.queries === 1 ? "query" : "queries"} in ${days} ${days === 1 ? "day" : "days"}`)}
        {figure(use.people === null ? "—" : count(use.people), use.people === 1 ? "person" : "people")}
        {figure(last, "last used")}
      </div>
      {first && (
        <>
          <div className="flex h-[90px] items-end gap-[3px]" role="img" data-testid="catalog-days"
            aria-label={`Queries a day from ${dayName(first.day)} to ${dayName(end.day)}${use.queries === null ? "" : `, ${count(use.queries)} in all`}`}>
            {use.days.map((d) => (
              <span key={d.day} title={`${dayName(d.day)}: ${d.queries === null ? "not counted" : queries(d.queries)}`} className={cn("block flex-1 rounded-t-[3px]", d.queries !== null && "min-h-[2px] bg-chart hover:bg-accent")}
                style={{ height: d.queries === null ? "100%" : `${(d.queries / max) * 100}%` }} />
            ))}
          </div>
          <div className="mt-1.5 flex justify-between text-caption text-muted"><span>{dayName(first.day)}</span><span>{dayName(end.day)}</span></div>
        </>
      )}
    </>
  );
}

/** Columns drawn before the rest is asked for: a table can have 1,600. */
const COLUMNS = 50;
/** A table's columns and what they mean; the first ones, until all are asked for. */
function Columns({ columns, describe }: { columns: Column[]; describe?: (c: Column) => void }) {
  const [all, setAll] = useState(false), shown = all ? columns : columns.slice(0, COLUMNS), cell = "px-2 py-3 first:ps-[18px] last:pe-[18px]";
  return (
    <Card className="overflow-hidden p-0 sm:p-0">
      <div className="px-[18px] pt-[18px]"><h2 className="card-label">Columns, {count(columns.length)}</h2></div>
      <table className="fold-table w-full border-collapse text-start" aria-label="Columns">
        <thead><tr>{["Name", "Type", "What it means"].map((h) => <th key={h} scope="col" className={cn(cell, "py-2.5 text-start text-caption font-medium text-muted")}>{h}</th>)}</tr></thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-line lg:[&_td]:px-2 lg:[&_td]:py-3 lg:[&_td]:align-top lg:[&_td:first-child]:ps-[18px] lg:[&_td:last-child]:pe-[18px]">
          {shown.map((c) => (
            <tr key={c.name}>
              <td className="font-mono text-[12px] [overflow-wrap:anywhere] max-lg:!col-[1/-1]"><bdi>{c.name}</bdi></td>
              <td data-label="Type" className="font-mono text-[12px] text-muted"><bdi>{c.type}</bdi></td>
              <td data-label="What it means" className={alone}><span className="min-w-0 [overflow-wrap:anywhere]">
                {c.means.text ?? (!describe && <Unknown>No description yet</Unknown>)}{" "}
                {describe && <button type="button" className={link} aria-label={c.means.text ? `Edit ${c.name}` : `Add a description of ${c.name}`} onClick={() => describe(c)}>{c.means.text ? "Edit" : "Add a description"}</button>}
              </span></td>
            </tr>
          ))}
        </tbody>
      </table>
      {shown.length < columns.length && <Button className="mx-[18px] mb-[18px] mt-3" onClick={() => setAll(true)}>Show all {count(columns.length)} columns</Button>}
    </Card>
  );
}

/** Who to ask about a thing: its owner and who uses it most, or only how many when names are off. */
function Ask({ t: { ask, owner, use, kind }, days }: { t: Thing; days: number }) {
  const { people, more, names } = ask, programs = use?.programs ?? 0;
  const by = programs > 0 && use?.queries ? `Programs ran ${count(programs)} of the queries.` : "";
  const rest = names && people.length && more ? `And ${count(more)} more ${more === 1 ? "person" : "people"}.` : "";
  // Nobody is named: names are off, or just on again and not here yet.
  const unnamed = (!names || !people.length) && kind !== "bucket" && use?.people ? `${count(use.people)} ${use.people === 1 ? "person" : "people"} used it in the last ${days} days.${names ? "" : " Their names are hidden here."}` : "";
  const line = [rest, unnamed, by].filter(Boolean).join(" ");
  return (
    <>
      {people.map((p, i) => <Person key={i} name={p.name} owner={p.owner} sub={!i && "Uses it most"} value={p.queries === null ? undefined : queries(p.queries)} />)}
      {owner && !people.some((p) => p.owner) && <Person name={owner} owner />}
      {!owner && !people.length && <p className="text-muted">No owner is known.</p>}
      {line && <p className="mt-2 text-caption text-muted">{line}</p>}
    </>
  );
}

/** The facts about a thing: owner, size, and what its tool adds. */
function About({ t }: { t: Thing }) {
  const base = t.kind === "database", bytes = !(base && t.bytes === null) && <Line label="Size">{t.bytes === null ? <Unknown /> : size(t.bytes)}</Line>, files = t.facts.findIndex(([l]) => l === "Files");
  const facts = t.facts.map(([label, value], i) => <Line key={i} label={label}><bdi>{value}</bdi></Line>);
  return (
    <>
      <Line label="Owner">{t.owner ? <bdi>{t.owner}</bdi> : <Unknown />}</Line>
      {t.kind !== "bucket" && !base && <Line label="Rows">{t.rows === null ? <Unknown /> : many(t.rows)}</Line>}
      {files >= 0 && facts[files]}
      {bytes}
      {facts.filter((_, i) => i !== files)}
      {t.kind !== "bucket" && t.place && <Line label={ofGlue(t.id) ? "Region" : "Warehouse"}><bdi className="font-mono">{t.place}</bdi></Line>}
    </>
  );
}
