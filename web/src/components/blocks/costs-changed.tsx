import { useWidth } from "@/lib/use-width";
import { LEDGER_NAME } from "@/lib/ledger";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { AxisLines, PointedWords, usePointed } from "@/components/blocks/charts";
import { Buckets } from "@/components/blocks/costs-buckets";
import { figure, withFields, failedTone, Note } from "@/components/blocks/costs-cards";
import { stepOf, Swatch } from "@/components/blocks/costs-chart";
import { Chips, ListFoot, OldBox, SearchBox, Strong, useAsked } from "@/components/blocks/costs-lists";
import { Blank } from "@/components/blocks/costs-view";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { ApiError } from "@/lib/api";
import { cents, dayName, monthName, plus, usd, type Costs, type Money } from "@/lib/costs";
import { BUCKET_ASKS, bucketsDays, bucketsOpen, CHANGED, changeName, readChanged, readWhy, type ChangeRow, type Grown, type InShort, type Why, type WhyDay } from "@/lib/costs-lists";
import { usePressing } from "@/lib/once";
import { UNREADABLE } from "@/lib/page-shape";
import { pageApi, type PluginInfo } from "@/lib/plugins";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// What changed, and why: each change against the month before with what its days say, and a card with the days and
// one question AWS can answer for a cent. Opening the page or a card asks AWS nothing; only the button that names the price does.

const NOW = "rgb(var(--cat-1))", WARN = "rgb(var(--warn-solid))", GREY = "rgb(var(--cat-7))", PARTS = [NOW, "rgb(var(--cat-2))", "rgb(var(--cat-3))", "rgb(var(--cat-4))"];

/** Sends the paid question; `agreed` is the sentence with the price that stood on the card. Answers what the tool said, or null when another card took over. */
export type AskWhy = (title: string, body: Record<string, unknown>, agreed: string) => Promise<{ said: string | null; ok: boolean } | null>;
interface Props { plugin: string; plugins: PluginInfo[] | undefined; costs: Costs; toOverview?: () => void; openTool: (tool: string) => (() => void) | undefined; ask: AskWhy }

/** The tab What changed: the difference in short, then every line that changed, with a card on why. */
export function ChangedView({ plugin, plugins, costs, toOverview, openTool, ask }: Props) {
  const asked = useAsked(plugin, CHANGED), { page } = asked, list = page.data && readChanged(page.data.answer);
  const [open, setOpen] = useState<ChangeRow | null>(null);
  // The buckets behind the row of Amazon S3; whether they are open stands in the address (lib/costs-lists.ts).
  const [params, setParams] = useSearchParams(), grown = list?.buckets, days = grown?.button ? bucketsDays(grown.button.open) : null, shown = !!days && bucketsOpen(params);
  const show = (on: boolean) => setParams((old) => { const p = new URLSearchParams(old); BUCKET_ASKS.forEach((k) => p.delete(k)); if (on && days) p.set("days", days); return p; }, { replace: true });
  const button = days && !shown && <Button size="sm" className="mt-2" onClick={() => show(true)}>{grown!.button!.label}</Button>;
  const part = shown && <Buckets plugin={plugin} plugins={plugins} readAgain={page.refetch} hide={() => show(false)} />;
  if (list && !list.rows) return (
    <>
      <OldBox old={list.old} said={list.said} />
      <Blank title={list.title || "Nothing to compare yet"} buttons={toOverview && <Button onClick={toOverview}>Back to Overview</Button>}><p>{list.words}</p></Blank>
    </>
  );
  return (
    <>
      {list && <OldBox old={list.old} said={list.said} />}
      {list?.short && <Short short={list.short} />}
      {[list?.days_words, list?.projects_words].map((w) => w && <p key={w} className="text-[12.5px] text-muted">{w}</p>)}
      <div className="flex flex-wrap items-center gap-2">
        <Chips asked={asked} items={[["all", "All"], ["up", "Went up"], ["down", "Went down"], ["on", "Still going on"]]} />
        <SearchBox asked={asked} label="Search for a service or a project" />
      </div>
      {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {!list ? !page.error && <Waiting what="what changed" tool={LEDGER_NAME} /> : !list.rows!.length && asked.narrowed ? (
        <Blank title="Nothing matches" buttons={<Button onClick={asked.clear}>Show all</Button>}><p>{list.words}</p></Blank>
      ) : (
        <>
          <Card className={cn("p-0 sm:p-0", page.isPlaceholderData && "opacity-60")} aria-busy={page.isPlaceholderData || undefined}>
            <ul aria-label="What changed">
              {!list.rows!.length && <li className="px-[18px] py-3.5 text-muted">{list.words}</li>}
              {list.rows!.map((r) => <Row key={r.key} row={r} month={costs.to && monthName(costs.to)} open={() => setOpen(r)} grown={grown?.key === r.key ? { words: grown.button ? "" : grown.words, button, part } : undefined} />)}
              {grown && grown.key === null && <GrownLine grown={grown} button={button}>{part}</GrownLine>}
              {list.smaller && <li className="flex justify-between gap-4 border-t border-line px-[18px] py-3.5 lg:pe-[120px]"><span className="text-muted">All smaller changes</span><span className="font-mono text-[13.5px]">{plus(list.smaller.change)}</span></li>}
            </ul>
          </Card>
          <ListFoot page={list} asked={asked} together={`Together ${plus(list.change)}`} />
        </>
      )}
      {list?.note && <Note flat>{list.note}</Note>}
      {open && <WhyCard plugin={plugin} row={open} mayAsk={costs.may.ask} openTool={openTool} ask={ask} close={() => setOpen(null)} />}
    </>
  );
}

/** The whole difference in one sentence and one bar. */
function Short({ short: { title, words, strong, amount, before, parts } }: { short: InShort }) {
  // A bar can't hold a part below zero: then only the words under it.
  const inks = (parts || []).map((p, i) => (p.key === null ? GREY : PARTS[i % PARTS.length])), bar = !!parts?.length && parts.every((p) => (p.change ?? -1) >= 0);
  return (
    <Card data-testid="costs-short">
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><h2 className="card-label">In short</h2><span className="font-mono text-[12.5px]">{usd(before)} → {usd(amount)}</span></div>
      <p className="page-title text-[24px] leading-tight md:text-[26px]">{title}</p>
      <p className={cn("mt-1.5", !parts && "text-muted")}><Strong text={words} strong={strong} /></p>
      {!!parts?.length && (
        <div className="mt-3.5">
          {bar && <div aria-hidden className="flex h-3.5 gap-0.5 overflow-hidden rounded" data-testid="costs-short-bar">{parts.map((p, i) => <span key={i} className="min-w-0.5" style={{ flex: `${p.change} 1 0`, background: inks[i] }} />)}</div>}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
            {parts.map((p, i) => <span key={i} className="inline-flex items-center gap-1.5"><Swatch color={inks[i]} />{p.name}{p.project && `, ${p.project}`} {plus(p.change)}</span>)}
          </div>
        </div>
      )}
    </Card>
  );
}

/** What S3 says of its buckets, when the bill has no row for it in this list. */
const GrownLine = ({ grown, button, children }: { grown: Grown; button: ReactNode; children: ReactNode }) => (
  <li className="flex flex-col gap-3 border-t border-line px-[18px] py-3.5 first:border-t-0 lg:pe-[120px]">
    <div className="flex justify-between gap-4"><div className="min-w-0"><b className="font-semibold">{grown.name}</b><div className="mt-0.5 text-[13px] text-muted">{grown.words}</div>{button}</div><span className="font-mono text-[13.5px]">{plus(grown.amount)}</span></div>
    {children}
  </li>
);

/** `grown`: on the row of Amazon S3, the button to its buckets, that part once it is open, and words when no bucket grew. */
function Row({ row, month, open, grown }: { row: ChangeRow; month: string; open: () => void; grown?: { words: string; button: ReactNode; part: ReactNode } }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[18px] gap-y-1.5 border-t border-line px-[18px] py-3.5 first:border-t-0 lg:grid-cols-[minmax(0,1fr)_170px_96px_84px]">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <b className="font-semibold"><bdi>{row.name}</bdi></b> <span className="text-muted">{row.project ? <>for <bdi>{row.project}</bdi></> : row.none && "no project tag"}</span>{" "}
        {row.tag && <span className={cn("inline-flex h-[22px] items-center whitespace-nowrap rounded-full px-[9px] text-[12px] font-medium", row.kind === "on" ? "bg-warn-soft text-warn" : "bg-panel-2 text-muted")}>{row.tag}</span>}
        <div className="mt-0.5 text-[13px] text-muted">{row.words}</div>
        {grown?.words && <div className="mt-0.5 text-[13px] text-muted">{grown.words}</div>}
        {grown?.button}
      </div>
      <div className="max-lg:col-span-2 max-lg:row-start-2"><Spark days={row.days} color={row.kind === "on" ? WARN : NOW} label={month ? `The days of ${month}` : "The days of this month"} /></div>
      <div className="text-end font-mono text-[13.5px] max-lg:col-start-2 max-lg:row-start-1 max-lg:self-start">{plus(row.change)}</div>
      <div className="text-end max-lg:col-span-2">{row.open && <Button size="sm" className="max-lg:w-full" aria-label={`See why, ${changeName(row)}`} onClick={open}>See why</Button>}</div>
      {grown?.part && <div className="col-span-full mt-1 min-w-0">{grown.part}</div>}
    </li>
  );
}

/** The days in one small line; a day that is not compared is a gap in it. Not SmallTrend (charts.tsx): that one lies between its lowest and highest
 *  reading, this one starts at zero, so a small change looks small. */
function Spark({ days, color, label }: { days: Money[]; color: string; label: string }) {
  const max = Math.max(...days.map((v) => v ?? 0), 0.01) * 1.05, step = 160 / Math.max(1, days.length - 1);
  const lines = days.reduce<string[][]>((all, v, i) => {
    if (v === null) return [...all, []];
    all[all.length - 1].push(`${(3 + i * step).toFixed(1)},${(27 - (24 * Math.max(0, v)) / max).toFixed(1)}`);
    return all;
  }, [[]]).filter((l) => l.length);
  if (!lines.length) return null;
  return (
    <svg viewBox="0 0 166 30" width="100%" height={30} preserveAspectRatio="none" role="img" aria-label={label} className="block">
      {lines.map((l, i) => <polyline key={i} points={(l.length > 1 ? l : [l[0], l[0]]).join(" ")} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" vectorEffect="non-scaling-stroke" />)}
    </svg>
  );
}

// ---------------------------------------------------------------- the card behind one change

/** Why one line changed. The days behind it are asked of AWS only at a press, as that costs money. */
function WhyCard({ plugin, row, mayAsk, openTool, ask, close }: Pick<Props, "plugin" | "openTool" | "ask"> & { row: ChangeRow; mayAsk: boolean; close: () => void }) {
  const url = pageApi(plugin, row.open || ""), page = useScreen(plugin, row.open);
  const why = page.data ? readWhy(page.data.answer) : undefined, title = changeName(row), go = openTool(row.tool);
  const { busy: going, problem, press: start } = usePressing(), failed = problem ? withFields(problem, "AWS could not be asked.") : null;
  const press = () => {
    if (why?.ask) void start(async () => {
      const went = await ask(title, { action: "why", key: row.key }, why.ask!.words).catch((e) => { void page.refetch(); throw e; });
      if (!went) return close();
      // "Done", and yet no answer: AWS said no, or its answer was too long. The question is paid for, so its words stand here.
      if (!went.ok) throw new ApiError(409, went.said || "AWS gave no answer to this.");
    });
  };
  return (
    <Sheet open wide whole onOpenChange={(o) => { if (!o) close(); }} title={title} footer={(
      <ButtonRow end phone="card">
        <Button onClick={close}>Close</Button>
        {why?.ask && mayAsk ? <Button variant="primary" disabled={going || !why.ask.may} aria-busy={going || undefined} onClick={press}>{going && <Spinner />}{why.ask.button}</Button>
          : why && go && <Button variant={why.answer ? "primary" : undefined} onClick={go}>Open {row.name.split(",")[0]}</Button>}
      </ButtonRow>
    )}>
      <div className="flex flex-col gap-3.5">
        {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
        {!url || why === null ? <Problem error={new Error(UNREADABLE)} /> : !why ? !page.error && <Waiting what="the days" tool={LEDGER_NAME} /> : <Behind why={why} />}
        {failed && <Problem error={failed} tone={failedTone(failed)} />}
      </div>
    </Sheet>
  );
}

/** What is known about the change: the amounts, the days side by side, and the answer from AWS once it was asked. */
function Behind({ why }: { why: Why }) {
  const { ask, answer } = why, box = "rounded-control border border-line bg-panel-2/50 px-3.5 py-3";
  return (
    <>
      <div className="grid grid-cols-3 gap-2 sm:gap-3">{figure(plus(why.change), `against ${why.before_month}`)}{figure(usd(why.amount), why.span)}{figure(usd(why.before), why.before_span)}</div>
      <div><b className="font-semibold">{why.words}</b><br />{why.means}</div>
      <DayPairs why={why} />
      <div aria-live="polite" className="empty:hidden">
        {answer ? (
          <div className={box} data-testid="why-answer">
            <span className="card-label mb-1 block">{answer.title}</span>
            <b className="font-semibold">{answer.words}</b>
            {answer.facts.length > 0 && <dl className="mt-1.5">{answer.facts.map((f) => <div key={f.name} className="flex items-baseline justify-between gap-3 border-t border-line py-2 first:border-t-0"><dt className="min-w-0">{f.name}</dt><dd className="shrink-0 font-mono text-[12.5px]">{f.value}</dd></div>)}</dl>}
            {answer.note && <p className="mt-1 text-[12.5px] text-muted">{answer.note}</p>}
          </div>
        ) : ask && <div className={box} data-testid="why-ask"><span className="card-label mb-1 block">{ask.title}</span><Strong text={ask.words} strong={cents(ask.cost)} /></div>}
      </div>
    </>
  );
}

const LEFT = 46, FOOT = 22, TOP = 12, H = 200;
/** Each day of this month as a bar, the same day of the month before as a line across it. */
function DayPairs({ why: { days, month, before_month } }: { why: Why }) {
  const [box, w] = useWidth(640);
  const { at, wide, beside, over } = usePointed(days.length, LEFT, w);
  if (!days.length) return null;
  const max = Math.max(...days.flatMap((d) => [d.amount ?? 0, d.before ?? 0]), 0.01) * 1.12, step = stepOf(max);
  const y = (v: number) => TOP + (H - TOP - FOOT) * (1 - Math.max(0, v) / max);
  const label = `Each day of ${month} beside the same day of ${before_month}`, on = at === null ? undefined : days[at];
  const said = (v: Money) => (v === null ? "Not compared" : usd(v));
  return (
    <div>
      <div ref={box} dir="ltr" className="relative" data-testid="why-days" {...over}>
        <svg viewBox={`0 0 ${w} ${H}`} width="100%" height={H} role="img" aria-label={label} className="block overflow-visible">
          <AxisLines max={max} step={step} left={LEFT} width={w} y={y} say={(v) => usd(v, step < 1 ? 2 : 0)} />
          {days.map((d, i) => <Day key={d.day} d={d} x={LEFT + i * wide} wide={wide} y={y} named={i % 7 === 0} />)}
        </svg>
        {on && (
          <PointedWords title={`Day ${Number(on.day.slice(8))}`} style={beside()}>
            {[[month, on.amount], [before_month, on.before]].map(([name, v]) => <span key={name} className="flex justify-between gap-3.5"><span>{name}</span><span className="font-mono">{said(v as Money)}</span></span>)}
          </PointedWords>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
        <span className="inline-flex items-center gap-1.5"><Swatch color={NOW} />{month}</span>
        <span className="inline-flex items-center gap-1.5"><span aria-hidden className="inline-block h-0.5 w-2.5 shrink-0 bg-fg" />The same day in {before_month}</span>
      </div>
      {/* The same numbers for a screen reader. */}
      <table className="sr-only" aria-label={label}>
        <thead><tr><th scope="col">Day</th><th scope="col">{month}</th><th scope="col">{before_month}</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.day}><th scope="row">{dayName(d.day)}</th><td>{said(d.amount)}</td><td>{said(d.before)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
/** One day: a bar for this month and a line for the same day before; a grey field when it is not known. */
function Day({ d, x, wide, y, named }: { d: WhyDay; x: number; wide: number; y: (v: number) => number; named: boolean }) {
  return (
    <g>
      {d.amount === null ? <rect x={x + wide * 0.15} y={TOP} width={wide * 0.7} height={y(0) - TOP} rx={2} fill="rgb(var(--panel-2))" />
        : <rect x={x + wide * 0.15} y={y(d.amount)} width={wide * 0.7} height={Math.max(0, y(0) - y(d.amount))} rx={2} fill={NOW} />}
      {d.before !== null && <line x1={x + wide * 0.05} x2={x + wide * 0.95} y1={y(d.before)} y2={y(d.before)} stroke="rgb(var(--fg))" strokeWidth={2} />}
      {named && <text x={x + wide / 2} y={H - 4} textAnchor="middle" className="fill-muted font-mono text-[11.5px]">{dayName(d.day)}</text>}
    </g>
  );
}
