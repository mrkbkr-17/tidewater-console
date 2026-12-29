import { LEDGER_NAME } from "@/lib/ledger";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Loading } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";
import { clock, dayOf, plus, usd, weekOf, type WhoWeek } from "@/lib/week";
import { WeekList } from "./WeekList";
import { BrokeLine, CostLine, Facts, Line, MissingBox, NeedLine, None, Opened, OwnLine, Link2, type Opened as Open } from "./parts";
import { CATALOG, COSTS, homeOf, labelOf, placeIn, TRAIL, useWeek, type Week } from "./use-week";
import { KINDS, W } from "./words";

// The Weekly summary, opened from a line on Home: four numbers, the first rows of each, and a list behind
// each. It is in no menu. It only shows: nothing on it is sent or changed.

/** /week, and the whole lists under it (/week/<list>). */
export function WeekPage() {
  const { list } = useParams(), week = useWeek();
  const [now] = useState(() => Date.now());
  const [what, setWhat] = useState<Open | null>(null);
  const kind = KINDS.find((k) => k === list);
  if (!week.ready) return <Loading what="the week" />;
  return (
    <>
      {kind ? <WeekList key={kind} kind={kind} week={week} now={now} open={setWhat} /> : <Summary week={week} now={now} open={setWhat} />}
      <Opened what={what} week={week} now={now} close={() => setWhat(null)} />
    </>
  );
}

/** One big number, with a line under it. to: it leads to its list. */
function Tile({ label, dot, big, words, sub, to }: { label: string; dot?: string; big: string; words?: boolean; sub: string; to?: string }) {
  const look = "block min-w-0 rounded-card border border-line bg-panel px-[18px] py-3.5 text-start shadow-[var(--shadow)]";
  const inside = (
    <>
      <span className="flex items-center gap-[7px] text-[12px] font-medium text-muted"><span aria-hidden className={cn("size-2 shrink-0 rounded-full", dot || "bg-muted")} />{label}</span>
      <span className={cn("readout my-0.5 block leading-9 tabular-nums [overflow-wrap:anywhere]", words ? "text-[19px] md:text-[22px]" : "text-[24px] md:text-[28px]")}>{big}</span>
      <span className="block text-[12px] text-muted md:text-[13px]">{sub}</span>
    </>
  );
  return to ? <Link to={to} className={cn(look, "hover:border-accent")}>{inside}</Link> : <div className={look}>{inside}</div>;
}

const count = (n: number, least: boolean) => `${least ? `${W.least} ` : ""}${n.toLocaleString("en-US")}`;
/** Why a part is not known, for a part that no box above explains. */
const why = (state: "away" | "old" | "failed", name: string, away: string) => (state === "away" ? away : state === "old" ? W.older(name) : W.failed(name));

/** The two numbers that can be "at least" so many, in words; "" is a number that is not known. Home says the same. */
export const needsLeast = (w: Week) => w.needs.quiet.length > 0 || w.needs.starting.length > 0;
/** How much broke, in words; null: not known. */
export function brokeCount(w: Week): string | null {
  const b = w.broke;
  if (b.state !== "ok") return null;
  // Nothing seen, and there are tools that would not have told: not known, never 0.
  return b.data.rows.length ? count(b.data.rows.length, b.least) : b.least ? null : "0";
}

/** What was changed in AWS and in Catalog, as one number; null: not known. Nothing seen while a part is missing is never 0. */
export function changedCount({ changed, catalog }: Week): { n: number; least: boolean } | null {
  const aws = changed.state === "ok" && !changed.unknown ? changed.data.total : null, own = catalog.state === "ok" ? catalog.data.data.total : 0;
  if (!own && (aws === null || (!aws && catalog.least))) return null;
  return { n: (aws ?? 0) + own, least: aws === null || changed.least || catalog.least };
}

/** The page itself: the numbers, then the first few of each list. */
function Summary({ week, now, open }: { week: Week; now: number; open: (o: Open) => void }) {
  const { needs, broke, cost, changed, catalog } = week, [tools, setTools] = useState(false), go = useNavigate();
  const costs = week.tool(COSTS), toCosts = costs && placeIn(costs, "/v1/pages/changed");
  const least = needsLeast(week), rows = broke.state === "ok" ? broke.data.rows : [], back = rows.filter((r) => r.state === "back").length, still = rows.filter((r) => r.state === "broken").length;
  const c = cost.state === "ok" && !cost.data.old ? cost.data : null, old = cost.state === "ok" && cost.data.old ? cost.data : null;
  const oldWords = !old ? "" : old.read ? `${LEDGER_NAME} was last read on ${dayOf(old.read)}` : `${LEDGER_NAME} has not been read yet`;
  const wait = "…", brokeSays = brokeCount(week);
  const nothingSeen = broke.seen ? `Nothing broke in ${broke.seen}` : "Nothing recorded yet";
  const more = c?.rows.filter((r) => r.change > 0) || [];
  const ch = changed.state === "ok" && !changed.unknown ? changed.data : null, all = changedCount(week);
  const own = catalog.state === "ok" ? catalog.data.data : null, inCatalog = own?.total ? `${own.total.toLocaleString("en-US")} in ${catalog.name}` : "";
  const noAws = ch ? W.quietAws : changed.state === "ok" ? W.unread : changed.state === "reading" ? "" : why(changed.state, changed.name, changed.away);
  const changedSub = !ch ? `${inCatalog}. ${W.unknownAws}` : !ch.total ? (inCatalog ? `${inCatalog}. ${W.quietAws}` : "No one changed anything")
    : `${ch.who ? apart(ch.who) : `By ${ch.people.toLocaleString("en-US")} ${ch.people === 1 ? "person or program" : "people and programs"}${inCatalog ? " in AWS" : ""}`}${inCatalog ? `, ${inCatalog}` : ""}${ch.refused ? `. AWS refused ${ch.refused.toLocaleString("en-US")} of them` : ""}`;
  return (
    <div className="flex flex-col gap-4">
      <Crumb here={W.title} />
      <div>
        <h1 className="page-title text-title">{W.title}</h1>
        <p className="page-sub mt-1 text-muted">{W.sub}<br />{weekOf(now)}. <button type="button" className="font-medium text-accent underline underline-offset-2" onClick={() => setTools(true)}>{W.which}</button></p>
      </div>
      <MissingBox week={week} />
      <div className="grid grid-cols-2 gap-3.5 xl:grid-cols-4" data-testid="week-tiles">
        <Tile label={W.kinds.needs} to="/week/needs" dot={needs.failed || needs.reading ? undefined : needs.total || least ? "bg-warn" : "bg-ok"}
          {...(needs.failed ? { big: W.unknown, words: true, sub: "Could not be read" } : needs.reading ? { big: wait, sub: "Loading…" }
            : !needs.total && least ? { big: W.unknown, words: true, sub: "Not every tool answered" }
            : { big: count(needs.total, least), words: least, sub: needs.total ? `As of today, ${clock(needs.at)} UTC` : "Nothing is waiting" })} />
        <Tile label="Broke" to="/week/broke" dot={broke.state !== "ok" || brokeSays === null ? undefined : still ? "bg-crit" : "bg-ok"}
          {...(broke.state === "reading" ? { big: wait, sub: "Loading…" } : brokeSays === null ? { big: W.unknown, words: true, sub: broke.state === "ok" ? nothingSeen : why(broke.state, broke.name, W.noGlue) }
            : { big: brokeSays, words: broke.least, sub: rows.length ? `${back.toLocaleString("en-US")} ${back === 1 ? "works" : "work"} again, ${still.toLocaleString("en-US")} still broken${rows.length > back + still ? `, ${(rows.length - back - still).toLocaleString("en-US")} removed` : ""}` : "No tool saw a problem" })} />
        <Tile label={c && c.change > 0 ? "Cost more" : "Cost"} to={toCosts} dot={!c ? undefined : c.change > 0 ? "bg-warn" : "bg-ok"}
          {...(cost.state === "reading" ? { big: wait, sub: "Loading…" } : !c ? { big: W.unknown, words: true, sub: cost.state === "ok" ? oldWords : why(cost.state, LEDGER_NAME, cost.away) }
            : { big: c.change ? plus(c.change) : "No change", words: !c.change, sub: c.change ? `About ${usd(c.is)} in all. An estimate.` : "The same as the 7 days before" })} />
        <Tile label="Changed" to="/week/changed"
          {...(changed.state === "reading" || catalog.state === "reading" ? { big: wait, sub: "Loading…" } : !all ? { big: W.unknown, words: true, sub: changed.state === "ok" ? (ch ? W.quietAws : "Nothing could be read") : why(changed.state, changed.name, changed.away) }
            : { big: count(all.n, all.least), words: all.least, sub: changedSub })} />
      </div>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Part title={W.kinds.needs} more={needs.total ? `See all ${needs.total.toLocaleString("en-US")}` : ""} to="/week/needs">
          {needs.own.slice(0, 3).map((n) => <OwnLine key={n.key} need={n} />)}
          {needs.items.slice(0, Math.max(0, 3 - needs.own.length)).map((n) => <NeedLine key={`${n.plugin}/${n.id}`} need={n} week={week} now={now} open={open} />)}
          {!needs.total && (needs.reading ? <Wait /> : needs.failed || least ? <None title={W.unknown} words="Not every tool answered." /> : <None title={W.none.needs} words="New things show here and on Home." />)}
        </Part>
        <Part title="What broke, and was fixed" more={rows.length ? `See all ${rows.length.toLocaleString("en-US")}` : ""} to="/week/broke">
          {[...rows.filter((r) => r.state === "broken").slice(0, rows.length > still ? 1 : 3), ...rows.filter((r) => r.state !== "broken")].slice(0, 3).map((r) => <BrokeLine key={r.key} row={r} week={week} now={now} open={open} />)}
          {!rows.length && (broke.state === "reading" ? <Wait /> : broke.state !== "ok" ? <None title={W.unknown} words={why(broke.state, broke.name, W.noGlue)} />
            : broke.least ? <None title={W.unknown} words={`${nothingSeen}. ${broke.says}`} /> : <None title={W.none.broke} words="No tool saw a problem in these 7 days." />)}
          {rows.length > 0 && broke.says && <p className="border-t border-line px-[18px] py-3 text-[13px] text-muted">{broke.says}</p>}
        </Part>
        <Part title="What cost more" more={toCosts ? `Open ${LEDGER_NAME}` : ""} to={toCosts || ""}>
          {more.slice(0, 3).map((r) => <CostLine key={r.key} row={r} open={open} />)}
          {c && more.length > 0 && <p className="border-t border-line px-[18px] py-3 text-[13px] text-muted">{c.days}, compared with {c.before}, for each tool.</p>}
          {!more.length && (c ? <None title="Nothing cost more" words="No tool cost more than in the 7 days before." /> : cost.state === "reading" ? <Wait />
            : old ? <None title="Not known yet" words={old.read ? `${oldWords}. This card compares the last 7 days with the 7 before, and some of those days are missing. ${LEDGER_NAME} can read again, and shows the price first.`
              : `${oldWords}, so there is nothing to compare. Open ${LEDGER_NAME} to read your costs. It shows the price first.`}>{costs && <Button asChild><Link to={homeOf(costs)}>Open {LEDGER_NAME}</Link></Button>}</None>
            : cost.state !== "ok" && <None title={W.unknown} words={why(cost.state, LEDGER_NAME, cost.away)} />)}
        </Part>
        <Part title="What was changed, and by whom" more={all?.n ? `See all ${all.n.toLocaleString("en-US")}` : ""} to="/week/changed">
          {!!ch?.total && ch.who && <WhoLines who={ch.who} name={changed.name} go={go} />}
          {!!ch?.total && !ch.who && changed.top.slice(0, 3).map((t) => (
            <Line key={t.who} onClick={() => go(`/week/changed?person=${encodeURIComponent(t.who)}`)} title={<b className="font-semibold group-hover:text-accent"><bdi>{t.who}</bdi></b>} sub={changed.name} right={`${t.n.toLocaleString("en-US")} ${t.n === 1 ? "change" : "changes"}`} />
          ))}
          {!!ch?.total && !ch.who && !changed.top.length && <p className="px-[18px] pb-4 text-muted">Open the list to see who.</p>}
          {inCatalog && <Line onClick={() => go("/week/changed?in=catalog")} title={<b className="font-semibold group-hover:text-accent"><bdi>{catalog.name}</bdi></b>} sub={own?.line || inCatalog} />}
          {inCatalog && !ch?.total && noAws && <p className="border-t border-line px-[18px] py-3 text-[13px] text-muted">{noAws}{/[.]$/.test(noAws) ? "" : "."}</p>}
          {!inCatalog && !ch?.total && (changed.state === "reading" || catalog.state === "reading" ? <Wait /> : ch ? <None title={all ? W.none.changed : W.unknown} words={`Nothing was changed in AWS${own && all ? ` or in ${catalog.name}` : ""}.`} />
            : <None title={W.unknown} words={noAws} />)}
        </Part>
      </div>
      <p className="text-[13px] text-muted">{W.foot} {c ? `${W.estimate} ` : ""}{W.only}</p>
      {tools && <Reads week={week} close={() => setTools(false)} />}
    </div>
  );
}

/** "178 by people, 330 by programs", and what AWS does not say, so that the two do not look like all of it. */
const apart = ({ people, programs, unclear }: WhoWeek) =>
  `${people.changes.toLocaleString("en-US")} by people, ${programs.changes.toLocaleString("en-US")} by programs${unclear.changes ? `, ${unclear.changes.toLocaleString("en-US")} where AWS does not say which` : ""}`;

/** The two people who changed most, then all programs, then what is not known; each opens the list with just those. */
function WhoLines({ who, name, go }: { who: WhoWeek; name: string; go: (to: string) => void }) {
  const line = (key: string, title: string, sub: string, n: number, asked: Record<string, string>) => (
    <Line key={key} onClick={() => go(`/week/changed?${new URLSearchParams(asked)}`)} title={<b className="font-semibold group-hover:text-accent"><bdi>{title}</bdi></b>} sub={sub} right={`${n.toLocaleString("en-US")} ${n === 1 ? "change" : "changes"}`} />
  );
  return <>
    {who.people.top.slice(0, 2).map((t) => line(`person/${t.name}`, t.name, name, t.changes, { by: "people", person: t.name }))}
    {who.programs.changes > 0 && line("programs", W.programs, who.programs.top.slice(0, 3).map((t) => t.name).join(", ") || name, who.programs.changes, { by: "programs" })}
    {who.unclear.changes > 0 && line("unclear", W.unclear, "AWS does not say whether a person or a program made these", who.unclear.changes, { by: "unclear" })}
  </>;
}

/** While a part is read. */
const Wait = () => <p role="status" className="px-[18px] pb-4 text-muted">Loading…</p>;
/** A card with a list and the link to all of it. */
const Part = ({ title, more, to, children }: { title: string; more: string; to: string; children: ReactNode }) => (
  <Card className="min-w-0 overflow-hidden !p-0" aria-label={title}>
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-[18px] pb-2.5 pt-4"><h2 className="card-label">{title}</h2>{more && <span className="text-[13px]"><Link2 to={to}>{more}</Link2></span>}</div>
    {children}
  </Card>
);

/** The way back, in words: the page is in no menu. */
export function Crumb({ here, over }: { here: string; over?: boolean }) {
  return <nav aria-label="Where this is" className="text-[13px] text-muted"><Link2 to="/">Home</Link2> / {over && <><Link2 to="/week">{W.title}</Link2> / </>}<b className="font-medium text-fg">{here}</b></nav>;
}

/** "Which tools": what each tool gives this page, and which did not answer. */
function Reads({ week, close }: { week: Week; close: () => void }) {
  const { broke, cost, changed, needs, catalog } = week;
  const failed = (id: string, name: string) => needs.quiet.includes(name) || broke.of(id) === "failed" || (id === COSTS && cost.state === "failed") || (id === TRAIL && changed.state === "failed") || (id === CATALOG && catalog.state === "failed");
  const old = cost.state === "ok" && cost.data.old ? cost.data.read : null;
  const says = (id: string) => (broke.of(id) === "ok" ? W.read[(id === "buckets" ? "s3" : id) as "glue" | "ec2" | "bedrock" | "redshift" | "s3"] : id === TRAIL ? W.read.cloudtrail : id === COSTS ? W.read.costs : id === CATALOG ? (catalog.state === "ok" ? W.read.catalog : W.read.catalogOld) : W.read.other);
  return (
    <Sheet open onOpenChange={(v) => { if (!v) close(); }} title={W.read.title} footer={<div className="flex justify-end"><Button variant="primary" onClick={close}>Close</Button></div>}>
      <Facts rows={week.tools.map((p) => [labelOf(p), failed(p.id, p.name) ? <StatusPill tone="crit">Did not answer</StatusPill>
        : p.id === COSTS && old ? <StatusPill tone="warn">{`Last read on ${dayOf(old)}`}</StatusPill> : says(p.id)])} />
      <p className="mt-3 text-[13px] text-muted">{W.read.only}</p>
    </Sheet>
  );
}
