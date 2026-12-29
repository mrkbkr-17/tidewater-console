import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { cantShow, UPDATE_MAY_HELP } from "@/lib/cant-show";
import { useWidth } from "@/lib/use-width";
import { Button } from "@/components/ui/button";
import { SubHead } from "@/components/ui/heading";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { Time } from "@/components/ui/time";
import { FarOff, SmallTrend } from "@/components/blocks/charts";
import { NoData, NoValue } from "@/components/blocks/no-data";
import { Problem } from "@/components/blocks/page-head";
import { LeftOut, ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { inkColour, known, TONE_INK, Words } from "@/components/blocks/board-d";
import {
  bands, chartsUrl, fullTime, getCharts, nearest, rangeSeconds, reading, stats, timeLabel, windowEvents, RANGES,
  type ChartsDoc, type ChartsEvent, type ChartsMetric,
} from "@/lib/charts-shape";
import { longNumber, stampTitle, utc, zoneName, veryLong } from "@/lib/format";
import { fmt } from "@/lib/numbers";
import { extent, farOff, pickPeaks, place, runsOf } from "@/lib/scale";
import { pageApi, type BoardKpis, type PluginTone } from "@/lib/plugins";
import { onceLeft } from "@/lib/focus";
import { KeptScope, KeptScroll, useKept, useKeptCard, useLeftPlace } from "@/lib/places";
import { withHeld } from "@/lib/shortcuts";
import { cn, rem, textScale } from "@/lib/utils";
import { SAMPLE } from "@/shell/sample-words";

// Charts over time (contract section 4, "Health and charts over time"), the same for every tool. One range
// picker (1h to 90d; Custom while zoomed), one chart card per metric with min, average, max and latest, one time
// cursor shared by every chart, drag across a chart to zoom (Reset zoom), grey bands where there is no reading, events
// marked on the charts and listed below (routine daily ones only up to 24 hours). The tool sends the points for each
// window (averages on long ranges); the console asks again for a zoomed window and draws what it has meanwhile.
// The Health KPI cards (`kpis` board panel) open it.

/** A metric's or event's colour: its ink, else its tone, else the accent (an event: c7). */
const colourOf = (ink?: string, tone?: PluginTone, fallback = "accent") => (ink ? inkColour(ink) : tone ? TONE_INK[tone] : inkColour(fallback));

/** Points drawn per chart at most (the first, the last and every spike, dip and gap kept). */
export const DRAWN_MAX = 600;
/** The longest range there is to pick. */
const LONGEST = Math.max(...RANGES.map((r) => r[1])) * 1000;
const H = 140, L = 44, R = 8, T = 8, B = 20;

type Win = { range: string } | { from: number; to: number };

/** The big pop-up card with every chart. `metric` scrolls to that chart (a tapped KPI card). */
export function ChartsSheet({ plugin, source, title, metric, open, onOpenChange }: {
  plugin: string; source: string; title: string; metric?: string; open: boolean; onOpenChange: (o: boolean) => void;
}) {
  const [name, setName] = useState(title);
  return (
    <Sheet huge open={open} onOpenChange={onOpenChange} title={`${name} · charts over time`}>
      {open && <><KeptScroll /><ChartsView plugin={plugin} source={source} metric={metric} onTitle={(t) => setName(t || title)} /></>}
    </Sheet>
  );
}

/** A kept zoom that can still be drawn: two moments, the first before the second. */
const isWindow = (v: unknown) => v === null || (typeof v === "object" && Number.isFinite((v as { from: unknown }).from)
  && Number.isFinite((v as { to: unknown }).to) && (v as { from: number }).from < (v as { to: number }).to);

/** The page of charts. All charts share one range, one zoom and one cursor, so the same moment can be read in each. */
export function ChartsView({ plugin, source, metric, onTitle }: { plugin: string; source: string; metric?: string; onTitle?: (t: string) => void }) {
  const api = pageApi(plugin, source);
  // The range and the zoom belong to this visit: Back, Forward and a reload that open the card again bring them back.
  const [range, setRange] = useKept<string>("range", "24h", (v) => typeof v === "string");
  const [zoom, setZoom] = useKept<{ from: number; to: number } | null>("zoom", null, isWindow);
  const [hover, setHover] = useState<number | null>(null);
  // In the charts' own units: with the reader's text twice as large, half as many fit (their words are drawn in them too).
  const [ref, width, box] = useWidth(960, textScale);
  const win: Win = zoom ?? { range };
  const q = useQuery({
    queryKey: ["plugins", plugin, "charts", source, zoom ? `${zoom.from}-${zoom.to}` : range],
    queryFn: () => getCharts(chartsUrl(api!, win)), enabled: !!api, retry: false, placeholderData: keepPreviousData,
  });
  // The last good answer stays drawn while the next window loads or if its read fails.
  const last = useRef<ChartsDoc | undefined>(undefined);
  if (q.data && !q.isPlaceholderData) last.current = q.data;
  const doc = q.data ?? last.current;
  // The last window's charts stand in while this one is read: they are not its answer, so its failure stays.
  const failure = useFailure(zoom ? `${zoom.from}-${zoom.to}` : range, { error: q.error, data: q.isPlaceholderData ? undefined : q.data });
  const stale = !q.data || q.isPlaceholderData;
  useEffect(() => { if (doc?.title) onTitle?.(doc.title); }, [doc?.title, onTitle]);
  // A tool that offers no 24 hours: its first range instead.
  useEffect(() => { if (doc && !zoom && !doc.ranges.includes(range)) setRange(doc.range && doc.ranges.includes(doc.range) ? doc.range : doc.ranges[0]); }, [doc, zoom, range]);
  const [scrolled, setScrolled] = useState(false);
  // A card that came back (Back, Forward, a reload) is where the person left it, its very top too: the chart it was opened
  // at is brought into sight only when the card is opened by hand.
  const left = useLeftPlace();
  useEffect(() => {
    if (!doc || !box || scrolled || !metric || left) return;
    setScrolled(true);
    const el = (box.querySelector(`[data-metric="${CSS.escape(metric)}"]`) as HTMLElement | null);
    if (el && typeof el.scrollIntoView === "function") setTimeout(() => el.scrollIntoView({ block: "center" }), 0);
  }, [doc, metric, scrolled, box, left]);
  if (!api) return <Problem error={new Error("This opens an address the console does not follow.")} />;
  if (failure && !doc) return <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />;
  if (!doc) return <Waiting what="the charts" />;
  const now = Date.now();
  // The window: the zoom, else the one the tool says it answered (not while the next range is still loading).
  const [a, b] = zoom ? [zoom.from, zoom.to]
    : !stale && doc.from !== undefined && doc.to !== undefined ? [doc.from, doc.to]
      : [now - rangeSeconds(range) * 1000, now];
  const ev = windowEvents(doc.events, a, b);
  const toNow = !zoom || b >= now - 120e3;
  const zoomTo = (from: number, to: number) => { setHover(null); setZoom({ from, to }); };
  return (
    <div ref={ref} className="flex flex-col gap-3" data-testid="charts-view">
      <p className="text-caption text-muted" data-testid="charts-window">
        <Time at={a} /> → {toNow ? "now" : <Time at={b} />}{doc.line && <> · <Words text={doc.line} /></>}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {/* Apart from WordSwitch (ui/word-switch.tsx): joined buttons in one frame, none pressed while zoomed, and "Custom", which is no button. */}
        <div className="inline-flex flex-wrap overflow-hidden rounded-control border border-line-2" role="group" aria-label="Range">
          {doc.ranges.map((k) => (
            <button key={k} type="button" aria-pressed={!zoom && range === k} onClick={() => { setZoom(null); setHover(null); setRange(k); }}
              className={cn("touch-44 border-s border-line px-3 py-1 font-mono text-[12.5px] first:border-s-0 focus-visible:-outline-offset-2",
                !zoom && range === k ? "bg-accent font-semibold text-on-accent focus-visible:outline-on-accent" : "text-muted hover:text-fg focus-visible:outline-fg")}>{k}</button>
          ))}
          <span className={cn("border-s border-line px-3 py-1 font-mono text-[12.5px]", zoom ? "bg-accent font-semibold text-on-accent" : "text-faint")}
            title="Drag across a chart to pick a window" data-testid="charts-custom">Custom</span>
        </div>
        {zoom && <Button onClick={() => { setZoom(null); setHover(null); }}>Reset zoom</Button>}
        {doc.example && <StatusPill tone="muted">{SAMPLE.word}</StatusPill>}
        {q.isFetching && <span className="text-caption text-faint" role="status">Loading…</span>}
      </div>
      <p className="text-[12px] text-faint">
        <span className="no-print">Drag across a chart to zoom into that window. Hover to read every chart at the same moment. By keyboard: the arrow keys move along a chart, Enter zooms in there.</span>{doc.off_word ? ` Grey bands: ${doc.off_word}.` : ""} Times in your time zone{zoneName(now) ? ` (${zoneName(now)})` : ""}.
      </p>
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} tone="warn" />}
      {doc.metrics.length > 0 && <LeftOut doc={doc} />}
      {!doc.metrics.length ? (doc.leftOut
        ? <NoData box why={cantShow("These charts")} next={UPDATE_MAY_HELP} />
        : <NoData box said={doc.empty} why="Nothing measured yet." next="Nothing to do: the charts start once the tool has readings. A longer range may show older ones." />)
        : doc.metrics.map((m) => (
          <MetricChart key={m.key} m={m} a={a} b={b} width={width} hover={hover} setHover={setHover} onZoom={zoomTo}
            events={ev.shown} offWord={doc.off_word} focus={m.key === metric} />
        ))}
      <EventList shown={ev.shown} routine={ev.routine} />
    </div>
  );
}

/** The events in the window, in words: what the marks on the charts stand for. */
function EventList({ shown, routine }: { shown: ChartsEvent[]; routine: number }) {
  return (
    <section className="rounded-card border border-line bg-panel px-4 py-3" aria-label="Events in this window" data-testid="charts-events">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b className="text-[13.5px] font-semibold">Events in this window</b>
        <span className="text-caption text-muted">
          {shown.length} marked on the charts{routine ? ` · ${routine} daily ones shown on 24 hours or less` : ""}
        </span>
      </div>
      {shown.length ? (
        <ol className="mt-1">
          {shown.map((e, i) => (
            <li key={i} className={cn("grid grid-cols-[12px_1fr_auto] items-center gap-2.5 py-2 text-[13.5px]", i && "border-t border-line")} data-testid="charts-event">
              <i aria-hidden className="size-[7px] rounded-full" style={{ background: colourOf(e.ink, e.tone, "c7") }} />
              <span className="min-w-0"><Words text={e.text} />{e.line && <Words text={e.line} className="block text-[12px] text-muted" />}</span>
              <Time at={e.at} className="whitespace-nowrap font-mono text-[11.5px] text-faint" />
            </li>
          ))}
        </ol>
      ) : <NoData why="Nothing happened in this window." next="Pick a longer range above to look further back." />}
    </section>
  );
}

/** One metric's chart card. Exported for tests. */
export function MetricChart({ m, a, b, width, hover, setHover, onZoom, events, offWord, focus }: {
  m: ChartsMetric; a: number; b: number; width: number; hover: number | null; setHover: (t: number | null) => void;
  onZoom: (from: number, to: number) => void; events: ChartsEvent[]; offWord?: string; focus?: boolean;
}) {
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const span = Math.max(1, b - a);
  const inside = m.points.filter((p) => p.t >= a && p.t <= b);
  const shown = pickPeaks(inside.map((p) => p.v), DRAWN_MAX).map((i) => inside[i]);
  const st = stats(m.points, a, b);
  const W = Math.max(180, width - 34), iw = W - L - R, ih = H - T - B;
  const vals = shown.filter((p) => p.v !== null).map((p) => p.v as number);
  const [vmin, vmax] = extent(vals);
  const lo = Math.min(0, vmin, m.warn ?? 0);
  let hi = Math.max(vmax, m.warn ?? -Infinity, 0);
  hi = m.top !== undefined && vmax <= m.top && (m.warn ?? 0) <= m.top ? m.top : hi > 0 ? Math.min(Number.MAX_VALUE, hi * 1.15) : lo < 0 ? 0 : 1;
  if (!(hi > lo)) hi = lo + 1;
  const x = (t: number) => L + ((t - a) / span) * iw;
  const y = (v: number) => T + ih - place(v, lo, hi) * ih;
  const colour = colourOf(m.ink, m.tone);
  // Runs of readings between gaps; filled to the 0 line, which is the floor unless something is below 0.
  const runs = runsOf(shown.map((p) => p.v)).map((r) => r.map((i) => [x(shown[i].t), y(shown[i].v as number)] as [number, number]));
  const zero = y(0);
  const line = runs.filter((r) => r.length > 1).map((r) => r.map(([px, py], j) => `${j ? "L" : "M"}${px.toFixed(1)} ${py.toFixed(1)}`).join(""));
  const area = runs.filter((r) => r.length > 1).map((r) => `M${r[0][0].toFixed(1)} ${zero.toFixed(1)}` + r.map(([px, py]) => `L${px.toFixed(1)} ${py.toFixed(1)}`).join("") + `L${r[r.length - 1][0].toFixed(1)} ${zero.toFixed(1)}Z`);
  const single = runs.filter((r) => r.length === 1).map((r) => r[0]);
  const grey = bands(m, a, b);
  // On a narrow chart only the first, the middle and the last time, or the two ends: five would run into each other.
  const ticks = (iw < 220 ? [0, 4] : iw < 390 ? [0, 2, 4] : [0, 1, 2, 3, 4]).map((k) => a + (span * k) / 4);
  // Above and below 0: 0 is marked instead of the middle, and an end too near it to be read is left unnamed.
  const yt = lo < 0 && hi > 0 ? [0, ...[lo, hi].filter((v) => Math.abs(y(v) - zero) >= 12)] : [lo, lo / 2 + hi / 2, hi];
  const far = farOff(vals);
  // With no reading, and no level of the tool's own to draw against, the scale would be made up: lines, no numbers.
  const scaled = vals.length > 0 || m.top !== undefined || m.warn !== undefined;
  const tAt = (e: RPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = r.width > 0 ? (e.clientX - r.left) * (W / r.width) : e.clientX;
    return a + Math.max(0, Math.min(1, (px - L) / iw)) * span;
  };
  const near = hover !== null && hover >= a && hover <= b ? nearest(m.points, hover, a, b) : null;
  const why = hover !== null && m.since !== undefined && hover < m.since ? "not recorded yet" : offWord || "no reading";
  const hx = hover !== null ? x(hover) : 0;
  // The cursor's words: right of it, left near the right edge, and never past an edge of a narrow chart.
  const bx = Math.max(2, Math.min(W - 152, hx > W - 170 ? hx - 158 : hx + 8));
  const label = `${m.label}${st ? `: min ${reading(st.min, m.unit)}, average ${reading(st.average, m.unit)}, max ${reading(st.max, m.unit)}, latest ${reading(st.latest, m.unit)}` : ": no readings in this window"}`;
  const key = (e: KeyboardEvent<SVGSVGElement>) => {
    if (withHeld(e)) return;
    const step = span / 60;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const t = hover !== null && hover >= a && hover <= b ? hover : b;
      setHover(Math.max(a, Math.min(b, t + (e.key === "ArrowLeft" ? -step : step))));
    }
    // What a drag does, without a mouse: the half of the window around the cursor (kept inside the window).
    if (e.key === "Enter" && hover !== null && span / 2 >= 60e3) {
      e.preventDefault();
      const from = Math.max(a, Math.min(b - span / 2, hover - span / 4));
      onZoom(from, from + span / 2);
    }
  };
  return (
    <section className={cn("rounded-card border bg-panel px-4 pb-2 pt-3", focus ? "border-accent" : "border-line")} aria-label={m.label}
      data-testid="metric-chart" data-metric={m.key}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <b className="text-[13.5px] font-semibold">{m.label}{m.unit && m.unit !== "%" && <span className="font-normal text-muted"> · {m.unit}</span>}</b>
        <dl className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11.5px] text-muted" data-testid="metric-stats">
          {(["min", "average", "max", "latest"] as const).map((k) => (
            <div key={k}><dt className="inline">{k}</dt><dd className="line-gap ms-1 inline font-mono text-fg">{st ? reading(st[k], m.unit) : "—"}</dd></div>
          ))}
        </dl>
      </div>
      {m.line && <Words text={m.line} className="block text-[12px] text-muted" />}
      {!vals.length && (
        <p className="mt-1 text-caption text-muted" data-testid="metric-none">
          {m.since !== undefined && m.since >= b ? <>Not recorded yet in this window: the readings start <Time at={m.since} />.</>
            : <>No readings in this window. {span < LONGEST ? "Pick a longer range above to look further back." : "Nothing to do: the chart starts with the first reading."}</>}
        </p>
      )}
      {st?.count === 1 && <p className="mt-1 text-caption text-muted" data-testid="metric-one">One reading in this window, drawn as a dot.</p>}
      {far !== null && Math.abs(far) >= Math.abs(m.warn ?? 0) && <FarOff value={reading(far, m.unit)} />}
      <svg viewBox={`0 0 ${W} ${H}`} style={{ height: rem(H) }} className="mt-1 block w-full cursor-crosshair touch-pan-y select-none rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-accent" role="img" aria-label={label}
        tabIndex={0} onKeyDown={key} onBlur={onceLeft(() => setHover(null))} data-testid="metric-svg"
        onPointerDown={(e) => {
          const t = tAt(e);
          if (e.pointerType === "touch") { setHover(t); return; }
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setDrag([t, t]);
        }}
        onPointerMove={(e) => { const t = tAt(e); setHover(t); if (drag) setDrag([drag[0], t]); }}
        onPointerUp={(e) => {
          if (!drag) return;
          const t = tAt(e), t0 = Math.min(drag[0], t), t1 = Math.max(drag[0], t);
          setDrag(null);
          if (t1 - t0 > span / 50 && t1 - t0 >= 60e3) onZoom(t0, t1);
        }}
        // The browser took the pointer over, as a pen that scrolls the page does: no lift follows, so the drag ends here.
        onPointerCancel={() => setDrag(null)}
        onPointerLeave={() => { if (!drag) setHover(null); }}>
        {grey.map((g, i) => <rect key={i} x={x(g.from)} y={T} width={Math.max(1, x(g.to) - x(g.from))} height={ih} fill="rgb(var(--faint))" opacity={0.16} data-testid="metric-band" data-why={g.why} />)}
        {yt.map((v, i) => (
          <g key={i} data-testid="metric-level">
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 && lo < 0 ? "rgb(var(--faint))" : "rgb(var(--line))"} strokeWidth={1} />
            <text x={L - 6} y={y(v) + 3} textAnchor="end" className="fill-faint font-mono" fontSize={10}>{scaled ? axisNumber(v) : ""}</text>
          </g>
        ))}
        {m.warn !== undefined && <line x1={L} x2={W - R} y1={y(m.warn)} y2={y(m.warn)} stroke="rgb(var(--warn-solid))" strokeDasharray="4 4" data-testid="metric-warn" />}
        {events.map((e, i) => <line key={i} x1={x(e.at)} x2={x(e.at)} y1={T} y2={T + ih} stroke={colourOf(e.ink, e.tone, "c7")} strokeWidth={1.2} strokeDasharray="2 3" data-testid="metric-event" />)}
        {area.map((d, i) => <path key={i} d={d} fill={colour} opacity={0.12} />)}
        {line.map((d, i) => <path key={i} d={d} fill="none" stroke={colour} strokeWidth={1.6} strokeLinejoin="round" data-testid="metric-line" />)}
        {single.map(([px, py], i) => <circle key={i} cx={px} cy={py} r={single.length > 40 ? 1.5 : 3} fill={colour} data-testid="metric-dot" />)}
        {ticks.map((t, k) => (
          <g key={k} data-testid="metric-tick">
            <title>{stampTitle(t)}</title>
            <text x={x(t)} y={H - 5} textAnchor={k === 0 ? "start" : k === ticks.length - 1 ? "end" : "middle"} className="fill-faint font-mono" fontSize={10}>{timeLabel(t, span)}</text>
          </g>
        ))}
        {drag && <rect x={Math.min(x(drag[0]), x(drag[1]))} y={T} width={Math.abs(x(drag[1]) - x(drag[0]))} height={ih} fill="rgb(var(--accent))" opacity={0.15} data-testid="metric-drag" />}
        {hover !== null && hover >= a && hover <= b && (
          <g data-testid="metric-cursor">
            <line x1={hx} x2={hx} y1={T} y2={T + ih} stroke="rgb(var(--fg))" strokeWidth={1} opacity={0.5} />
            {near && near.v !== null && <circle cx={hx} cy={y(near.v)} r={3.5} fill={colour} />}
            <rect x={bx} y={T + 2} width={150} height={48} rx={6} fill="rgb(var(--panel-2))" stroke="rgb(var(--line))" />
            <text x={bx + 8} y={T + 16} className="fill-faint font-mono" fontSize={10}>{span <= 86400e3 ? timeLabel(near?.t ?? hover, span) : fullTime(near?.t ?? hover)}{zoneName(near?.t ?? hover) ? ` ${zoneName(near?.t ?? hover)}` : ""}</text>
            <text x={bx + 8} y={T + 30} className="fill-fg font-mono" fontSize={10} data-testid="metric-cursor-value">
              {near && near.v !== null && !(m.since !== undefined && hover < m.since) ? reading(near.v, m.unit) : why}
            </text>
            <text x={bx + 8} y={T + 44} className="fill-faint font-mono" fontSize={10} data-testid="metric-cursor-utc">{utc(near?.t ?? hover)}</text>
          </g>
        )}
      </svg>
    </section>
  );
}

/** An axis number, never wider than the room beside the chart (six signs): whole from 10, short from 10,000 ("12.3K"),
 *  its power of ten past 1,000 T; below 1 its first two digits, so no two levels of a chart of tiny numbers read the same. */
export function axisNumber(v: number): string {
  if (!Number.isFinite(v)) return "";
  const a = Math.abs(v);
  if (a === 0) return "0";
  const power = (digits: number) => v.toLocaleString("en-US", { notation: "scientific", maximumFractionDigits: digits });
  if (a >= 999.5e12 || a < 0.001) return power(1).length <= 6 ? power(1) : power(0);
  if (a >= 9999.5) return v.toLocaleString("en-US", { notation: "compact", maximumSignificantDigits: 3 });
  if (a >= 10) return Math.round(v).toLocaleString("en-US");
  return a >= 1 ? v.toFixed(1) : v.toLocaleString("en-US", { maximumSignificantDigits: a < 0.01 && v < 0 ? 1 : 2 });
}

// ------------------------------------------------------------------ Health KPI cards (board panel `kpis`)

/** A KPI card's trend line with the warn level dashed in amber (where we warn), drawn on one scale. */
export function KpiSpark({ series, warn, ink, tone, label }: { series: (number | null)[]; warn?: number; ink?: string; tone?: PluginTone; label: string }) {
  const colour = colourOf(ink, tone === "attention" ? "attention" : tone === "broken" ? "broken" : undefined);
  return <SmallTrend data={series} label={label} colour={colour} box={{ width: 200, height: 38, foot: 3, free: 6, air: 0.1, level: warn }} line={1.6} dot={4} round none="min-h-[38px]" />;
}

/** A row of numbers with small lines. With `charts` each one opens the charts over time, at its own chart. */
export function Kpis({ p, plugin }: { p: BoardKpis; plugin: string }) {
  const card = `charts:${p.key}`;
  const [open, setOpen] = useKeptCard<{ metric?: string } | null>(card, null,
    (v) => typeof v === "object" && ["undefined", "string"].includes(typeof (v as { metric?: unknown }).metric));
  const charts = p.charts && pageApi(plugin, p.charts) ? p.charts : undefined;
  const id = useId();
  const body = (k: BoardKpis["items"][number], i: number): ReactNode => (
    <>
      <span className="card-label text-[12px] leading-tight">{k.label}</span>
      <span className={cn("readout mt-1 text-[30px] leading-none tabular-nums", longNumber(fmt(k.value)) && "max-2xl:text-[22px]", veryLong(fmt(k.value)) && "!text-[18px]", k.tone === "attention" && "text-warn", k.tone === "broken" && "text-crit")} data-testid="kpi-value">
        {fmt(k.value)}{k.unit && known(k.value) && <span className="ms-1.5 font-sans text-[13px] font-normal text-muted">{k.unit}</span>}
      </span>
      <div className="mt-2">{k.series && <KpiSpark series={k.series} warn={k.warn} ink={k.ink} tone={k.tone} label={`${k.label}: trend`} />}</div>
      {!known(k.value) && !k.line && <NoValue className="mt-1.5" />}
      {k.line && <span id={`${id}-${i}`} className="mt-1.5 text-[13px] text-muted"><Words text={k.line} /></span>}
    </>
  );
  return (
    <section aria-label={p.title} data-testid="kpis">
      <div className="print-keep mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <SubHead className="card-label inline">{p.title}</SubHead>
          {p.note && <Words text={p.note} className="line-gap ms-2 text-caption text-muted" />}
        </div>
        {charts && p.button !== false && <Button onClick={() => setOpen({})} data-testid="kpis-open">{p.button_label || "Charts over time ›"}</Button>}
      </div>
      {!p.items.length && <NoData box why="No health figures yet." />}
      <ul className="grid gap-4 empty:hidden" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(12.5rem, 100%), 1fr))" }}>
        {p.items.map((k, i) => {
          const cls = "flex h-full w-full min-w-0 flex-col rounded-card border border-line bg-panel p-4 text-start sm:p-5";
          return (
            <li key={i} className="min-w-0" data-testid="kpi">
              {charts ? (
                <button type="button" className={cn(cls, "transition-colors hover:border-line-2 hover:bg-panel-2/60")} aria-haspopup="dialog"
                  aria-label={`${k.label}: ${fmt(k.value)}${k.unit && known(k.value) ? " " + k.unit : ""}. Charts over time`}
                  aria-describedby={k.line ? `${id}-${i}` : undefined}
                  onClick={() => setOpen({ metric: k.metric || k.key })}>{body(k, i)}</button>
              ) : <div className={cls} role="group" aria-label={k.label}>{body(k, i)}</div>}
            </li>
          );
        })}
      </ul>
      {charts && <KeptScope name={card}><ChartsSheet plugin={plugin} source={charts} title={p.charts_title || p.title} metric={open?.metric} open={!!open} onOpenChange={(o) => { if (!o) setOpen(null); }} /></KeptScope>}
    </section>
  );
}
