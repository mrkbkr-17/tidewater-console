import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useChange } from "@/components/blocks/catalog-cards";
import { Chip, COLLECTION, link, OPEN, pageRows, PagesFoot, Pill, STARTS, TAB, useOpen, VIEW } from "@/components/blocks/catalog-parts";
import { withFields } from "@/components/blocks/costs-cards";
import { Blank } from "@/components/blocks/costs-view";
import { Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { AmberBox } from "@/components/ui/amber-box";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RoundFilter } from "@/components/ui/round-filter";
import { SearchField } from "@/components/ui/search-field";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { ApiError } from "@/lib/api";
import { dayName, onDay } from "@/lib/catalog";
import { changesSource, inCollections, readChanges, savedOf, type Narrow, type Says, type ShowOnly, type TableRow } from "@/lib/catalog-collections";
import { usePressing } from "@/lib/once";
import { ownSentence } from "@/lib/own-words";
import { UNREADABLE } from "@/lib/page-shape";
import { useTypedSearch } from "@/lib/typed-search";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// What Start here, a collection and My list share: the search with its buttons and pages, a row for one table,
// the button Save, and the card with what changed. Everything is kept by the Catalog tool; nothing here changes anything in AWS.

/** What was done, with the tool's own way back. */
export interface Kept { message?: string; number?: number; undo?: boolean; undo_with?: unknown }
/** Sends a change and says what came of it, with Undo when the tool offers one. */
export function useKeep(plugin: string) {
  const { ask, apply } = useChange(plugin), toast = useToast();
  const finish = async (plan: object): Promise<Kept> => {
    const done: Kept = await apply(plan), back = done.undo_with;
    toast(ownSentence(done.message) || "Saved.", "ok", done.undo && back && typeof back === "object" ? { undo: async () => apply((await ask(back as Record<string, unknown>)).plan) } : undefined);
    return done;
  };
  return { ask, finish, send: async (body: Record<string, unknown>) => finish((await ask(body)).plan) };
}
/** One press outside a card: what stands in the way is said in a short message, and the page is read again when somebody else was first. */
export function usePress(plugin: string) {
  const { send } = useKeep(plugin), { busy: going, press: start } = usePressing(), toast = useToast(), qc = useQueryClient();
  const press = (body: Record<string, unknown>) => void start(async () => {
    try {
      await send(body);
    } catch (e) {
      const refused = e instanceof ApiError && e.status > 0 && e.status < 500;
      toast(withFields(e, "This could not be saved.").message, refused ? "warn" : "crit");
      if (refused) await qc.invalidateQueries({ queryKey: ["plugins", plugin] });
    }
  });
  return { press, going };
}

/** ☆ Save, or ★ Saved to take it off again. Not there for what cannot be saved, and in a Catalog from before lists. */
export function Save({ plugin, thing, large }: { plugin: string; thing: { id: string; name: string }; large?: boolean }) {
  const { press, going } = usePress(plugin), on = savedOf(thing);
  if (on === null) return null;
  return (
    <Button size={large ? undefined : "sm"} aria-pressed={on} aria-label={on ? `Saved: take ${thing.name} off my list` : `Save ${thing.name} to my list`} aria-busy={going || undefined} className={cn("shrink-0", on && "border-accent/50 text-accent")}
      onClick={() => press({ action: on ? "take-off-list" : "save-to-list", ids: [thing.id] })}>{on ? "★ Saved" : "☆ Save"}</Button>
  );
}

/** The address of one collection, with nothing searched in it. */
export function useCollection() {
  const [params] = useSearchParams();
  return (number: number) => {
    const p = new URLSearchParams(params);
    for (const k of [OPEN, VIEW, IN, `${IN}-show`, `${IN}-page`]) p.delete(k);
    p.set(TAB, STARTS);
    p.set(COLLECTION, String(number));
    return { search: p.toString() };
  };
}
/** On one table's page: the collections it is in. */
export function InCollections({ thing }: { thing: object }) {
  const to = useCollection(), all = inCollections(thing);
  if (!all.length) return null;
  return (
    <Card data-testid="catalog-in">
      <h2 className="card-label mb-2">Collections it is in</h2>
      <ul>{all.map((c) => <li key={c.number} className="border-t border-line py-2 first:border-t-0 [overflow-wrap:anywhere]"><Link to={to(c.number)} className={link}>{c.name}</Link></li>)}</ul>
    </Card>
  );
}

// ---------------------------------------------------------------- a list the tool searches

/** The name of one collection's search in the address. */
export const IN = "in";
/** What one list is asked for. It stands in the address under a name of its own, beside the other lists' searches, so each comes back as it was. */
export function useNarrow(name: string) {
  const [params, setParams] = useSearchParams(), n = Number(params.get(`${name}-page`));
  const asked: Narrow = { q: (params.get(name) || "").slice(0, 200), show: (params.get(`${name}-show`) || "all").slice(0, 20), page: Number.isInteger(n) && n > 1 ? n : 1 };
  const ask = (change: Partial<Narrow>) => setParams((old) => {
    const p = new URLSearchParams(old), next = { q: p.get(name) || "", show: p.get(`${name}-show`) || "all", page: 1, ...change };
    for (const [k, v, plain] of [[name, next.q, ""], [`${name}-show`, next.show, "all"], [`${name}-page`, String(next.page), "1"]]) { if (v === plain) p.delete(k); else p.set(k, v); }
    return p;
  }, { replace: true });
  const [typed, setTyped, empty] = useTypedSearch(asked.q, (q) => ask({ q }));
  return { asked, typed, setTyped, ask, clear: () => { empty(); ask({ q: "", show: "all" }); } };
}
type Narrowed = ReturnType<typeof useNarrow>;

/** The search, its buttons, what was found and the way to the other pages. */
export function Searched({ of, words, filters, data, nothing, children }: { of: Narrowed; words: string; filters: ShowOnly[]; data: { found: number; page: number; pages: number; per_page: number; rows: unknown[] }; nothing: Says | null; children: ReactNode }) {
  const go = (page: number) => { of.ask({ page }); window.scrollTo?.({ top: 0, behavior: "instant" }); };
  return (
    <>
      <SearchField value={of.typed} onChange={of.setTyped} placeholder={words} />
      <span role="group" aria-label="Show" className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <RoundFilter key={f.show} on={of.asked.show === f.show} press={() => of.ask({ show: f.show })} count={f.count} className="whitespace-nowrap">{f.label}</RoundFilter>
        ))}
      </span>
      {!data.rows.length ? <Blank title={nothing?.title ?? "Nothing found"} buttons={<Button onClick={of.clear}>Clear the search</Button>}><p>{nothing?.text || "Nothing matches this search and filter. Try a shorter word."}</p></Blank> : (
        <>
          {children}
          <PagesFoot data={data} go={go} words={pageRows(data)} />
        </>
      )}
    </>
  );
}

/** Amber: what somebody should know first, in the tool's words. */
export const Told = ({ title, children }: { title: string; children: ReactNode }) => <AmberBox title={title} testId="catalog-told">{children}</AmberBox>;
/** The look of a thing's name where a press opens it. */
export const nameLink = "touch-44 text-start font-semibold [overflow-wrap:anywhere] hover:text-accent hover:underline";

/** Tables, one under the other. mine: on my own list, where what changed stands first; without it as an editor put them into a collection. */
export function TableRows({ plugin, label, rows, now, mine, out }: { plugin: string; label: string; rows: TableRow[]; now: string | null; mine?: boolean; out?: (row: TableRow) => ReactNode }) {
  const to = useOpen(), [diff, setDiff] = useState<TableRow | null>(null);
  const small = "mt-[3px] block text-caption text-muted";
  return (
    <Card className="py-1 sm:py-1">
      <ul aria-label={label}>
        {rows.map((r) => {
          const day = r.changed && onDay(r.changed.at, now);
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line py-3 first:border-t-0">
              <div className="min-w-0 flex-[1_1_260px] [overflow-wrap:anywhere]">
                <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  {r.here ? <Link to={to(r.id)} className={nameLink}><bdi>{r.name}</bdi></Link> : <bdi className="font-semibold text-muted">{r.name}</bdi>}
                  {r.mark && <Pill mark={r.mark} />}
                  {r.first && <Chip tone="ok">Start with this one</Chip>}
                  {!r.here && <Chip tone="warn">Gone for now</Chip>}
                </span>
                {!r.here ? <span className="mt-[3px] block">{r.says ?? "Not in the catalog now."}</span> : mine ? (
                  <>
                    <span className={cn("mt-[3px] block", !r.changed && "text-muted")}>{r.changed ? `${r.changed.line}${day ? ` ${day[0].toUpperCase()}${day.slice(1)}.` : ""}` : "No change since last week."}</span>
                    {r.where && <span className={small}>{r.where}</span>}
                  </>
                ) : (
                  <>
                    <span className="mt-[3px] block max-w-[70ch] text-muted">{r.description ?? "No description yet"}</span>
                    {r.instead && <span className="mt-[3px] block text-crit">Use <Link to={to(r.instead.id)} className="touch-44 underline underline-offset-2 hover:no-underline"><bdi>{r.instead.name}</bdi></Link> instead.</span>}
                    {r.changed && <span className="mt-[3px] block text-caption"><button type="button" className={link} aria-label={`Changed since last week: ${r.name}`} onClick={() => setDiff(r)}>Changed since last week</button></span>}
                  </>
                )}
              </div>
              <span className="flex flex-wrap items-center gap-2">
                {mine && r.changed && <Button size="sm" aria-label={`See what changed in ${r.name}`} onClick={() => setDiff(r)}>See what changed</Button>}
                {r.here || mine ? <Save plugin={plugin} thing={r} /> : out?.(r)}
              </span>
            </li>
          );
        })}
      </ul>
      {diff && <ChangedCard plugin={plugin} table={diff} close={() => setDiff(null)} />}
    </Card>
  );
}

/** What changed in one table in the last 7 days, before and now. */
function ChangedCard({ plugin, table, close }: { plugin: string; table: TableRow; close: () => void }) {
  const page = useScreen(plugin, changesSource(table.id)), answer = page.data && readChanges(page.data.answer), to = useOpen(), d = answer?.data;
  const line = (label: string, words: string | null) => words !== null && <span className="mt-1 block"><span className="text-muted">{label}:</span> {words}</span>;
  return (
    <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={`What changed in ${table.name}`} footer={(
      <ButtonRow end><Button asChild><Link to={to(table.id)}>Open the table</Link></Button><Button variant="primary" onClick={close}>Close</Button></ButtonRow>
    )}>
      <div>
        {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
        {answer === null && <Problem error={new Error(UNREADABLE)} />}
        {!page.data && !page.error && <Waiting what="what changed" tool="Catalog" />}
        {d && (
          <>
            {d.since && <p className="text-muted">Since {dayName(d.since)}.</p>}
            {d.note && <p className="mt-1 text-caption text-muted">{d.note}</p>}
            {d.changes.length ? (
              <ul className="mt-1.5">
                {d.changes.map((c, i) => (
                  <li key={i} className="border-t border-line py-2.5 first:border-t-0 [overflow-wrap:anywhere]"><b className="font-semibold">{c.title}</b>
                    <span className="block text-caption text-muted">{[c.by, onDay(c.at, answer!.now)].filter(Boolean).join(", ")}</span>
                    {line("Before", c.before)}{line("Now", c.now)}</li>
                ))}
              </ul>
            ) : <p className="mt-1.5">No change since last week.</p>}
          </>
        )}
      </div>
    </Sheet>
  );
}
