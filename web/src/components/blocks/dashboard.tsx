import { useState, type KeyboardEvent } from "react";
import { Card } from "@/components/ui/card";
import { SubHead } from "@/components/ui/heading";
import { Dot, FarOff, Spark } from "@/components/blocks/charts";
import { useFold } from "@/components/blocks/fold";
import { NoData, NoValue } from "@/components/blocks/no-data";
import { CardLeftOut } from "@/components/blocks/tool-read";
import { ListCard } from "@/components/blocks/tiles";
import { StatusPill } from "@/components/ui/status-pill";
import { BigNumber, Said, Whole } from "@/components/ui/said";
import { Time } from "@/components/ui/time";
import { cantShow, UPDATE_MAY_HELP } from "@/lib/cant-show";
import { markInk } from "@/lib/inks";
import { isDay, longNumber, toMs, veryLong } from "@/lib/format";
import { TONE_DOT as DOT, TONE, type PageCard, type PageChart, type PageCheck, type PageEvent, type PluginTone } from "@/lib/plugins";
import { fmt, noReading } from "@/lib/numbers";
import { extent, farOff, pickBiggest, pickPeaks, place, runsOf, share, total, type Reading } from "@/lib/scale";
import { onceLeft } from "@/lib/focus";
import { withHeld } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

// The dashboard parts of a summary page (contract v1, section 4): stat cards with a trend line and a
// value against its limit, time charts (lines or bars, never dials, pies or rings), health checks and recent
// activity. Every number comes from the plug-in; the console only draws it.

type Ink = "accent" | "ok" | "warn" | "crit" | "info" | "muted";
const INK: Record<string, Ink> = { ok: "ok", attention: "warn", broken: "crit", idle: "muted", accent: "accent" };
/** The chart colours in their order: never the colour of a state for a thing. */
const PALETTE = ["accent", "cat-2", "cat-3", "cat-4"];

/** The small technical line under a part; nothing when the tool sent none. */
function Details({ children }: { children?: string }) {
  if (!children) return null;
  return <div className="mt-0.5 font-mono text-[11.5px] text-muted [overflow-wrap:anywhere]"><Whole text={children} /></div>;
}

/** A number in a card, with its bar, its trend and a mark when it needs a look. */
export function StatCard({ c }: { c: PageCard }) {
  const ink = INK[c.tone || "accent"] === "muted" ? "accent" : (INK[c.tone || "accent"] as Exclude<Ink, "muted">);
  return (
    <Card className="kpi-card flex h-full flex-col gap-1 p-4 pb-3">
      <span className="card-label">{c.label}</span>
      <span className={cn("kpi-num num-room readout text-[30px] leading-none tabular-nums", longNumber(fmt(c.value)) && "long-num max-xl:text-[22px]", veryLong(fmt(c.value)) && "!text-[18px]")}>
        <BigNumber value={c.value} />{c.unit && !noReading(c.value) && <span className="kpi-unit ms-1 text-[14px] font-medium text-muted">{c.unit}</span>}
        {c.of !== undefined && <span className="kpi-unit ms-1 font-mono text-[13px] font-medium text-muted">of {fmt(c.of)}</span>}
      </span>
      {c.context ? <span className="text-caption font-medium text-muted"><Said text={c.context} /></span> : fmt(c.value) === "—" && <NoValue />}
      <OfBar c={c} />
      {c.tone && c.tone !== "ok" && (
        <span className="mt-1"><StatusPill tone={TONE[c.tone]}>{c.tone === "attention" ? "Needs a look" : c.tone === "broken" ? "Broken" : "Idle"}</StatusPill></span>
      )}
      {c.series && <div className="mt-auto pt-1"><Spark data={c.series} tone={ink} label={`${c.label} trend`} /></div>}
      <Details>{c.details}</Details>
    </Card>
  );
}

/** The share of its limit or whole, as a thin bar in the card's own tone (a full bar is not a warning by itself). */
export function OfBar({ c }: { c: PageCard }) {
  const pct = c.of === undefined || fmt(c.value) === "—" ? null : share(Number(c.value), Number(c.of));
  if (pct === null) return null;
  const ink = INK[c.tone || "accent"] === "muted" ? "accent" : INK[c.tone || "accent"];
  return (
    <div className="of-bar mt-1 h-[5px] overflow-hidden rounded-full bg-panel-2" role="meter" aria-valuenow={Math.round(pct)}
      aria-valuemin={0} aria-valuemax={100} aria-label={`${c.label}: ${fmt(c.value)} of ${fmt(c.of)}`}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: markInk(ink) }} />
    </div>
  );
}

/** A small grey tile inside a bigger card (the hero card's tiles): label, monospace "value / of", a bar. With no
 *  value, why: the tool's own words, else the console's. */
export function MiniStat({ c }: { c: PageCard }) {
  const none = fmt(c.value) === "—";
  return (
    <div className="mini-stat flex flex-col gap-1 rounded-tile bg-panel-2/70 px-3 py-2.5">
      <span className="mini-label text-[12px] text-muted">{c.label}</span>
      <span className={cn("mini-value font-mono text-[15px] tabular-nums", longNumber(fmt(c.value)) && "max-sm:text-[13px]", veryLong(fmt(c.value)) && "!text-[10.5px]",
        // No number is that long: a word without end wraps, or Home would be as wide as the word.
        fmt(c.value).length > 40 && "![overflow-wrap:anywhere]", c.tone === "broken" ? "text-crit" : c.tone === "attention" ? "text-warn" : "text-fg")}>
        {fmt(c.value)}{c.of !== undefined && <span className="text-muted"> / {fmt(c.of)}</span>}{c.unit && !none && <span className="ms-1 text-muted">{c.unit}</span>}
      </span>
      <OfBar c={c} />
      {(c.of === undefined || none) && c.context ? <span className="text-[11.5px] text-muted"><Said text={c.context} /></span> : none && <NoValue />}
    </div>
  );
}

/** The most times one chart draws (a chart is some 320 units wide). */
const TIMES_MAX = 240;

/** One time chart: a big serif readout of the latest reading, lines (or bars) over a shared time axis, an optional
 *  dashed limit line, start and end dates. Hover or tap a point to read it, or move along it with the arrow keys.
 *  A gap (null) breaks the line and is grey; a reading on its own is a dot; bars below 0 hang from a 0 line; with no
 *  reading at all it says so in words. */
export function ChartCard({ chart, bare = false }: { chart: PageChart; bare?: boolean }) {
  const [hover, setHover] = useState<number | null>(null);
  const measured = (s: PageChart["series"][number]) => s.points.some((p) => typeof p[1] === "number");
  const series = chart.series.filter(measured);
  const silent = chart.series.filter((s) => !measured(s));
  // Each series' readings by time, once (a find per time and series was n² for a long chart).
  const byTime = series.map((s) => { const m = new Map<string, number | null>(); for (const p of s.points) if (!m.has(p[0])) m.set(p[0], p[1]); return m; });
  // Times compare as moments, not as words: on a day the clocks change, or with an offset in the tool's answer,
  // "01:15-05:00" is later than "01:30-04:00" though it reads earlier.
  const every = Array.from(new Set(series.flatMap((s) => s.points.map((p) => p[0])))).sort((a, b) => {
    const ta = toMs(a), tb = toMs(b);
    if (ta !== null && tb !== null) return ta - tb;
    if (ta !== null) return -1;
    if (tb !== null) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const bars = chart.kind === "bar";
  // null: the tool said there is no reading; undefined: this series has no such time (another one does).
  const valueAt = (k: number, t: string): Reading => byTime[k].get(t);
  /** A stack's height above 0 and its depth below it. */
  const stack = (t: string): [number, number] => {
    const vs = series.map((_, k) => valueAt(k, t) ?? 0);
    return [total(vs.filter((v) => v > 0)), total(vs.filter((v) => v < 0))];
  };
  const newest = every.reduce((last, t, i) => (byTime.some((m) => typeof m.get(t) === "number") ? i : last), -1);
  // No more times drawn than the chart has room for: 100,000 readings are not 100,000 shapes. The first, the last, the
  // newest reading and every spike, dip and gap are kept.
  const kept = every.length <= TIMES_MAX ? every.map((_, i) => i) : Array.from(new Set([newest, ...(bars
    ? pickBiggest(every.map((t) => { const [up, down] = stack(t); return Math.max(up, -down); }), TIMES_MAX - 1)
    : series.flatMap((_, k) => pickPeaks(every.map((t) => valueAt(k, t)), Math.max(5, Math.floor((TIMES_MAX - 1) / series.length)))))])).sort((a, b) => a - b);
  const times = kept.map((i) => every[i]);
  const n = times.length;
  // Readings inside two days would all read as the same day or two: those carry their hour.
  const look = n && !isDay(times[0]) && (toMs(times[n - 1]) ?? Infinity) - (toMs(times[0]) ?? 0) <= 2 * 86400e3 ? "stamp" : "day";
  const stacks = bars ? times.map(stack) : [];
  const drawn = bars ? stacks.flat() : series.flatMap((_, k) => times.map((t) => valueAt(k, t) ?? 0));
  const [min, max] = extent([...drawn, chart.limit?.value ?? 0]);
  const lo = Math.min(0, min), top = max > 0 ? max : 1e-9;
  const w = 320, h = 120, pad = 6;
  // A bar stands in the middle of its own share of the width, so the first and the last are not cut by the edges.
  const x = (i: number) => (every.length <= 1 ? w / 2 : bars ? ((kept[i] + 0.5) / every.length) * w : pad + (kept[i] / (every.length - 1)) * (w - 2 * pad));
  /** The strip of the chart that belongs to a time: half way to the times beside it. */
  const strip = (i: number) => { const a = i ? (x(i - 1) + x(i)) / 2 : 0, b = i < n - 1 ? (x(i) + x(i + 1)) / 2 : w; return { x: a, width: b - a }; };
  // Up from the floor (0, or the lowest reading below it) to 8% over the top, inside the box whatever the size.
  const y = (v: number) => h - 4 - place(v, lo, Math.min(Number.MAX_VALUE, top + (top / 2 - lo / 2) * 0.16)) * (h - 12);
  /** What the big number says at a time: the one series' reading, else the sum of those there are; null in a gap. */
  const readAt = (i: number): number | null => {
    const vs = series.map((_, k) => valueAt(k, times[i])).filter((v): v is number => typeof v === "number");
    return vs.length ? total(vs) : null;
  };
  const last = kept.indexOf(newest);
  const at = hover !== null && hover < n ? hover : last;
  const gaps = times.map((_, i) => i).filter((i) => readAt(i) === null);
  const far = farOff(bars ? stacks.map(([up, down]) => (up > -down ? up : down)) : drawn);
  const ink = (s: PageChart["series"][number], i: number) => ((s.tone && INK[s.tone]) || PALETTE[i % PALETTE.length]);
  const bw = Math.max(2, Math.min(18, w / Math.max(1, n) - 3));

  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (withHeld(e)) return;
    const to = e.key === "ArrowLeft" ? at - 1 : e.key === "ArrowRight" ? at + 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (to === null) return;
    e.preventDefault();
    setHover(Math.max(0, Math.min(n - 1, to)));
  };

  const Box = bare ? "section" : Card;
  return (
    <Box className={cn("flex flex-col gap-2", !bare && "p-4")} aria-label={chart.title}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {bare ? <h3 className="card-label">{chart.title}</h3> : <SubHead className="card-label">{chart.title}</SubHead>}
          {chart.window && <p className="text-caption text-muted">{chart.window}</p>}
        </div>
        <div className="shrink-0 text-end">
          <div className="readout text-[24px] leading-none tabular-nums" data-testid="chart-readout">
            {fmt(n ? readAt(at) : null)}{chart.unit && <span className="ms-1 text-[13px] font-medium text-muted">{chart.unit}</span>}
          </div>
          {n > 0 && (
            <div className="font-mono text-[11.5px] text-muted" data-testid="chart-when">
              {hover === null ? (last === n - 1 ? "latest" : <>latest, <Time at={times[last]} look={look} /></>)
                : <><Time at={times[at]} look={look} />{readAt(at) === null && ", no reading"}</>}
            </div>
          )}
        </div>
      </div>
      {n === 0 ? (chart.series.some((s) => s.points.length)
        ? <NoData className="py-4 text-center" why="No readings in this time." next="Nothing to do: the chart draws again with the tool's next reading." />
        : <NoData className="py-4 text-center" why="No readings yet." next="Nothing to do: the chart starts with the tool's first reading." />) : (
        <svg viewBox={`0 0 ${w} ${h}`} className="h-[120px] w-full rounded-[4px]" preserveAspectRatio="none" role="img"
          tabIndex={0} onKeyDown={key} onBlur={onceLeft(() => setHover(null))}
          aria-label={`${chart.title}: ${series.map((s) => s.label).join(", ")}`} onMouseLeave={() => setHover(null)}>
          {gaps.map((i) => <rect key={i} {...strip(i)} y={0} height={h} fill="rgb(var(--faint))" opacity={0.16} data-testid="chart-gap" />)}
          {chart.limit && (
            <line x1={0} x2={w} y1={y(chart.limit.value)} y2={y(chart.limit.value)} stroke="rgb(var(--warn-solid))"
              strokeDasharray="4 4" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          )}
          {lo < 0 && <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="rgb(var(--faint))" strokeWidth="1" vectorEffect="non-scaling-stroke" data-testid="chart-zero" />}
          {bars ? times.map((t, i) => {
            // Parts above 0 stack up from the 0 line and parts below it hang down, so neither covers the other.
            let up = 0, down = 0;
            return (
              <g key={t}>
                {series.map((s, k) => {
                  const v = valueAt(k, t) ?? 0;
                  if (!v) return null;
                  const from = v > 0 ? up : down, to = total([from, v]);
                  if (v > 0) up = to; else down = to;
                  // Beside a huge bar a small one still shows: at least 1 high.
                  const tall = Math.max(1, Math.abs(y(from) - y(to)));
                  return <rect key={k} x={x(i) - bw / 2} y={v > 0 ? y(from) - tall : y(from)} width={bw} height={tall} rx="1.5"
                    fill={markInk(ink(s, k))} opacity={hover === null || hover === i ? 0.9 : 0.45} />;
                })}
              </g>
            );
          }) : series.map((s, k) => {
            const colour = markInk(ink(s, k)), vals = times.map((t) => valueAt(k, t));
            return runsOf(vals).map((r) => (r.length > 1
              ? <path key={`${k}-${r[0]}`} d={r.map((i, j) => `${j ? "L" : "M"}${x(i).toFixed(1)},${y(vals[i] as number).toFixed(1)}`).join(" ")} fill="none" stroke={colour} strokeWidth="1.75" vectorEffect="non-scaling-stroke" data-testid="chart-line" />
              : <Dot key={`${k}-${r[0]}`} x={x(r[0])} y={y(vals[r[0]] as number)} colour={colour} />));
          })}
          {/* The line at the time pointed at: 3 to 1 on a card in every look, as in Charts over time (a rule's grey was 1.4 to 1.5). */}
          {hover !== null && !bars && <line x1={x(at)} x2={x(at)} y1={0} y2={h} stroke="rgb(var(--fg))" strokeWidth="1" opacity={0.5} vectorEffect="non-scaling-stroke" data-testid="chart-cursor" />}
          {times.map((t, i) => (
            <rect key={t} {...strip(i)} y={0} height={h} fill="transparent"
              onMouseEnter={() => setHover(i)} onClick={() => setHover(i)} />
          ))}
        </svg>
      )}
      {n > 0 && (
        <div dir="ltr" className={cn("flex font-mono text-[11px] text-muted", n > 1 ? "justify-between" : "justify-center")}>
          <Time at={times[0]} look={look} />{n > 1 && <Time at={times[n - 1]} look={look} />}
        </div>
      )}
      {n === 1 && !bars && <p className="text-caption text-muted" data-testid="one-reading">One reading so far: the line starts with the second.</p>}
      {far !== null && Math.abs(far) >= Math.abs(chart.limit?.value ?? 0) && <FarOff value={`${fmt(far)}${chart.unit ? ` ${chart.unit}` : ""}`} />}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted">
        {series.map((s, k) => (
          <li key={k} className="inline-flex min-w-0 max-w-full items-center gap-1.5 [overflow-wrap:anywhere] [&>*]:shrink-0">
            <span className="size-2 rounded-full" style={{ background: markInk(ink(s, k)) }} aria-hidden />{s.label}
            {n > 0 && <span className="font-mono text-fg">{fmt(valueAt(k, times[at]))}</span>}
          </li>
        ))}
        {n > 0 && silent.map((s, k) => <li key={`none-${k}`}>{s.label}: no readings</li>)}
        {gaps.length > 0 && (
          <li className="inline-flex items-center gap-1.5"><span className="size-2 bg-faint/30" aria-hidden />Grey: no reading</li>
        )}
        {chart.limit && (
          <li className="inline-flex min-w-0 max-w-full items-center gap-1.5 [overflow-wrap:anywhere] [&>*]:shrink-0"><span className="h-0 w-3 border-t border-dashed border-warn" aria-hidden />{chart.limit.label}
            <span className="font-mono text-fg">{fmt(chart.limit.value)}</span></li>
        )}
      </ul>
      <Details>{chart.details}</Details>
    </Box>
  );
}

/** How a list of checks stands, the same count for Home's number and the list's own line. An idle check looked at
 *  nothing (no buckets yet): it neither passes nor needs a look. */
export function tally(checks: PageCheck[]) {
  const ok = checks.filter((c) => c.tone === "ok").length;
  const idle = checks.filter((c) => c.tone === "idle").length;
  const bad = checks.length - ok - idle;
  const words = !ok && !bad ? "Nothing to check yet"
    : [bad ? `${bad} ${bad === 1 ? "needs" : "need"} a look` : "", idle ? `${idle} not checked yet` : ""].filter(Boolean).join(", ");
  return { ok, bad, checked: ok + bad, words };
}

/** Health checks: one row each, worst first, a dot, the plain line and when it was last checked. A long list is folded, never
 *  a check that needs a look. `left`: how many the console could not draw, where the card is all a person sees of them (Home). */
export function ChecksCard({ checks, left = 0 }: { checks: PageCheck[]; left?: number }) {
  const rank: Record<PluginTone, number> = { broken: 0, attention: 1, idle: 2, ok: 3 };
  const rows = [...checks].sort((a, b) => rank[a.tone] - rank[b.tone]);
  const bad = checks.filter((c) => c.tone === "broken" || c.tone === "attention").length;
  const { away, button } = useFold("checks", rows.length, "checks", bad);
  return (
    <ListCard id="checks" className="scroll-mt-20" title="Health checks" sub={rows.length ? tally(checks).words || "All healthy" : undefined}>
      {!rows.length && left > 0 && <NoData className="px-[18px] pb-4 pt-0" why={cantShow("The health checks")} next={UPDATE_MAY_HELP} />}
      <ul aria-label="Health checks">
        {rows.map((c, i) => (
          <li key={i} className={cn("flex items-start gap-2 border-t border-line px-[18px] py-2.5", away(i))}>
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", DOT[c.tone] || "bg-muted")} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{c.label}</span>
                {c.at && <Time at={c.at} className="shrink-0 font-mono text-[11.5px] text-muted" />}
              </div>
              <div className="text-caption text-muted"><Said text={c.line} /></div>
              <Details>{c.details}</Details>
            </div>
          </li>
        ))}
      </ul>
      {button && <div className="no-print border-t border-line px-[18px] py-2.5">{button}</div>}
      <CardLeftOut n={rows.length ? left : 0} className="border-t border-line px-[18px] py-2.5" />
    </ListCard>
  );
}

/** Recent activity as a short timeline, newest first. */
export function ActivityCard({ events, left = 0 }: { events: PageEvent[]; left?: number }) {
  const rows = [...events].sort((a, b) => (toMs(b.at) ?? -9e15) - (toMs(a.at) ?? -9e15)).slice(0, 12);
  return (
    <ListCard title="Recent activity" >
      {!rows.length && (left
        ? <NoData className="px-[18px] pb-4 pt-0" why={cantShow("The recent activity")} next={UPDATE_MAY_HELP} />
        : <NoData className="px-[18px] pb-4 pt-0" why="Nothing happened yet." next="Nothing to do: what happens next shows here by itself." />)}
      <ol aria-label="Recent activity" className="pb-2">
        {rows.map((e, i) => (
          <li key={`${e.at}-${i}`} className="relative flex gap-3 px-[18px] py-2">
            <span className="relative flex w-2 shrink-0 justify-center">
              <span className={cn("mt-1.5 size-2 rounded-full", DOT[e.tone || "idle"] || "bg-muted")} aria-hidden />
              {i < rows.length - 1 && <span className="absolute top-4 h-[calc(100%)] w-px bg-line" aria-hidden />}
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px]"><Said text={e.what} /></div>
              <div className="font-mono text-[11.5px] text-muted"><Time at={e.at} /></div>
              <Details>{e.details}</Details>
            </div>
          </li>
        ))}
      </ol>
      <CardLeftOut n={rows.length ? left : 0} className="border-t border-line px-[18px] py-2.5" />
    </ListCard>
  );
}
