import { useContext, useId, type CSSProperties, type ReactNode } from "react";
import { Settings2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Dot } from "@/components/blocks/charts";
import { FILLS, NoData, NoValue, saysNext } from "@/components/blocks/no-data";
import { Timeline24 } from "@/components/blocks/timeline";
import { BigNumber, Said } from "@/components/ui/said";
import { Card } from "@/components/ui/card";
import { SubHead } from "@/components/ui/heading";
import { StatusPill } from "@/components/ui/status-pill";
import { WordSwitch } from "@/components/ui/word-switch";
import { longNumber, veryLong } from "@/lib/format";
import { isDayTimeline } from "@/lib/day-timeline";
import { fmt } from "@/lib/numbers";
import { useKept } from "@/lib/places";
import { extent, pickPeaks, place, readings, runsOf, share, shares } from "@/lib/scale";
import { cn, wrapsWhenLong, rem } from "@/lib/utils";
import { ButtonFor, Frame, inkColour, known, PanelFoot, panelD, striped, TONE_TEXT, Words } from "@/components/blocks/board-d";
import { GoCard, GoLink, PagerFoot, PanelSearch } from "@/components/blocks/page-ways";
import { BoardOf } from "@/components/blocks/slow-way";
import { MeterBar } from "@/components/blocks/meter-bar";
import { isSteps, placeNotes, StepFlow } from "@/components/blocks/step-flow";
import { DayTimeline } from "@/components/blocks/day-timeline";
import { FigureColumns } from "@/components/blocks/figure-columns";
import { Kpis } from "@/components/blocks/charts-over-time";
import {
  settingsPath, type Action, type BoardFigures, type BoardHero, type BoardInk, type BoardMissing,
  type BoardPanel, type BoardRanked, type BoardRow, type BoardSegment, type BoardSplit, type BoardStat, type BoardTrend,
} from "@/lib/plugins";

// The dashboard board (contract section 4, "Dashboard board"; first user the S3 Overview). Rows of panels drawn with the console's own parts: a hero with a range switch and
// a status block, small cards, a weighted segmented bar with a legend, label-and-figure rows, a ranked bar list with
// a switch, a trend card with a callout for an AWS extra and its cost, and the 24-hour timeline. Every number and word comes from the
// tool; the console only draws it. Colour means status: amber only for what the tool marks as attention.

/** What a card cannot read, in words, with the way to the tool's Settings. Never a zero in place of an unknown. */
function Missing({ m, plugin }: { m: BoardMissing; plugin: string }) {
  return (
    <div className="board-missing flex flex-col gap-2 rounded-tile bg-warn-soft px-3 py-2.5 text-[13.5px] text-warn" role="status">
      <span><Said text={m.line} /></span>
      {m.settings !== false && plugin && (
        <Link to={settingsPath(plugin)} className="inline-flex items-center gap-1.5 self-start font-medium underline underline-offset-2">
          <Settings2 className="size-3.5" aria-hidden />Open Settings
        </Link>
      )}
    </div>
  );
}

/** A switch of two to four words (7d / 30d / 90d; Size / Growth / Cost), on one line. */
export const Switch = WordSwitch;

/** A wide trend line with a faint grid and a soft fill under it; gaps (unknown days) are left as gaps. Apart from SmallTrend (charts.tsx): this one
 *  goes on into a forecast on the same scale. */
export function TrendLine({ series, height = 120, ink = "accent", label, ahead }: {
  series: (number | null)[]; height?: number; ink?: BoardInk; label: string;
  /** A forecast after the last reading: drawn dashed from the last point, a dot at its end. */
  ahead?: (number | null)[];
}) {
  const id = useId().replace(/:/g, "");
  // At most one point per unit of width, every spike, dip and gap kept; any size of number stays inside the box.
  const next = ahead || [];
  const at = pickPeaks(series, 600), shown = at.map((i) => series[i]);
  const atNext = pickPeaks(next, AHEAD_MAX), later = atNext.map((i) => next[i]);
  const vals = [...shown, ...later].filter((v): v is number => typeof v === "number");
  if (vals.length < 2) return <NoData why="Not enough days measured yet." next="Nothing to do: the line starts once there are two readings." />;
  const w = 600, h = height, [min, max] = extent(vals);
  // A flat line sits in the middle; otherwise 8% room above and below (as halves, so nothing runs past the largest number).
  const pad = (max / 2 - min / 2) * 0.16;
  const lo = Math.max(-Number.MAX_VALUE, min - pad), hi = Math.min(Number.MAX_VALUE, max + pad);
  const total = series.length + next.length;
  const x = (i: number) => (total <= 1 ? 0 : (i / (total - 1)) * w);
  const y = (v: number) => h - 3 - (max === min ? 0.5 : place(v, lo, hi)) * (h - 10);
  const runs = runsOf(shown).map((r) => r.map((k) => [x(at[k]), y(shown[k] as number)] as [number, number]));
  const colour = inkColour(ink);
  // The forecast: from the last reading on, through its own numbers (gaps skipped), dashed.
  const last = runs.length ? runs[runs.length - 1][runs[runs.length - 1].length - 1] : undefined;
  const fpts = later.map((v, j) => (typeof v === "number" ? [x(series.length + atNext[j]), y(v)] as [number, number] : null)).filter((p): p is [number, number] => !!p);
  const dashed = last && typeof shown[shown.length - 1] === "number" ? [last, ...fpts] : fpts;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block w-full overflow-visible" style={{ height: rem(height) }} role="img" aria-label={label}>
      <defs>
        <linearGradient id={`t${id}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={colour} stopOpacity=".2" /><stop offset="1" stopColor={colour} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.33, 0.66].map((f) => (
        <line key={f} x1={0} x2={w} y1={h * f} y2={h * f} stroke="rgb(var(--line))" strokeDasharray="2 5" vectorEffect="non-scaling-stroke" />
      ))}
      {min < 0 && max > 0 && <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="rgb(var(--faint))" vectorEffect="non-scaling-stroke" data-testid="trend-zero" />}
      {runs.filter((r) => r.length > 1).map((r, k) => {
        const d = r.map(([px, py], j) => `${j ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
        return (
          <g key={k}>
            <path d={`${d} L${r[r.length - 1][0].toFixed(1)},${h} L${r[0][0].toFixed(1)},${h} Z`} fill={`url(#t${id})`} />
            <path d={d} fill="none" stroke={colour} strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
      {runs.filter((r) => r.length === 1).map(([[px, py]]) => <Dot key={px} x={px} y={py} colour={colour} />)}
      {dashed.length === 1 && fpts.length === 1 && <Dot x={fpts[0][0]} y={fpts[0][1]} colour={colour} />}
      {dashed.length > 1 && (
        <g data-testid="trend-forecast">
          <path d={dashed.map(([px, py], j) => `${j ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ")} fill="none" stroke={colour}
            strokeWidth="2" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" />
        </g>
      )}
    </svg>
  );
}

/** A forecast draws at most this many points after the readings. */
export const AHEAD_MAX = 200;

/** One segment per item (a bar of equal parts), or weighted by value: the recipe check and storage by class. */
export function SegBar({ segments, weighted = false, tall = false, label }: {
  segments: BoardSegment[]; weighted?: boolean; tall?: boolean; label: string;
}) {
  const parts = weighted ? segments.filter((s) => (s.value || 0) > 0) : segments;
  if (!parts.length) return null;
  // Shares of the whole, not the values themselves: parts that add up to less than 1 would leave the bar part empty.
  const wide = weighted ? shares(parts.map((s) => s.value || 0)) : [];
  return (
    <div className={cn("board-segbar flex gap-[3px]", tall ? "h-4" : "h-2.5")} role="img" aria-label={label}>
      {parts.map((s, i) => (
        <i key={`${s.label}-${i}`} title={s.label} className="block rounded-[3px]"
          style={{ flex: weighted ? `${wide[i]} 1 0` : "1 1 0", background: inkColour(s.ink, s.tone) }} />
      ))}
    </div>
  );
}

/** The big card of a board: one number with its line over time, a switch between ranges and the state beside it. The pick is kept for the way back. */
function Hero({ p, plugin, onOpen, run }: { p: BoardHero; plugin: string; onOpen: (s: string, t: string) => void; run?: (a: Action) => void }) {
  const ranges = p.ranges || [];
  const [key, setKey] = useKept(`hero:${p.key}`, p.range && ranges.some((r) => r.key === p.range) ? p.range : ranges[ranges.length > 1 ? 1 : 0]?.key,
    (v) => ranges.some((r) => r.key === v));
  const r = ranges.find((x) => x.key === key) || ranges[0];
  if (p.empty) {
    return (
      <Card className="board-hero flex flex-col items-start gap-3 p-5" aria-label={p.label}>
        <SubHead className="card-label">{p.label}</SubHead>
        <p className="readout text-[34px] leading-tight">{p.empty.title}</p>
        {p.empty.line ? <p className="text-muted">{p.empty.line}</p> : !p.empty.button && !saysNext(p.empty.title) && <p className="text-muted">{FILLS}</p>}
        <ButtonFor b={p.empty.button} onOpen={onOpen} run={run} />
      </Card>
    );
  }
  const s = p.status;
  return (
    <Card className="board-hero flex flex-col gap-3 p-5" aria-label={p.label}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SubHead className="card-label">{p.label}</SubHead>
        {ranges.length > 1 && key && (
          <Switch label={`${p.label}: range`} items={ranges.map((x) => ({ key: x.key, label: x.label }))} value={key} onChange={setKey} />
        )}
      </div>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className={cn("min-w-[180px]", p.number === false && !p.missing && !r?.line && !p.line && "hidden")}>
          {p.missing ? <Missing m={p.missing} plugin={plugin} /> : p.number !== false && (
            <div className={cn("readout leading-none tabular-nums sm:text-[64px]", veryLong(fmt(p.value)) ? "text-[min(28px,6vw)] sm:text-[min(64px,5vw)]" : longNumber(fmt(p.value)) ? "text-[min(34px,10vw)]" : "text-[56px]")} data-testid="hero-value">
              {fmt(p.value)}{p.unit && known(p.value) && <span className="ms-1.5 font-sans text-[22px] font-normal text-muted">{p.unit}</span>}
            </div>
          )}
          {!p.missing && p.number !== false && !known(p.value) && !r?.line && !p.line && <NoValue className="mt-1.5 block" />}
          {(r?.line || p.line) && <p className={cn("text-caption text-muted", (p.missing || p.number !== false) && "mt-1.5")} data-testid="hero-line"><Said text={[r?.line, p.line].filter(Boolean).join(" · ")} /></p>}
        </div>
        {s && (
          <div className="board-status flex min-w-[240px] flex-[1_1_280px] flex-col gap-2 border-s-2 border-line-2 ps-4">
            {s.over && <span className="text-caption text-muted">{s.over}</span>}
            <b className={cn("text-[17px] font-semibold", s.tone === "attention" && "text-warn")}><Words text={s.title} /></b>
            {!!s.segments?.length && <SegBar segments={s.segments} label={s.title} />}
            {s.button ? <ButtonFor b={s.button} onOpen={onOpen} run={run} />
              : s.line && <Words text={s.line} className={cn("text-caption", s.tone ? TONE_TEXT[s.tone] : "text-muted")} />}
          </div>
        )}
      </div>
      {r && !p.missing && (
        <div>
          <div className="relative" dir="ltr">
            {r.forecast?.end && <span className="absolute right-0 top-[-14px] font-mono text-[11.5px] text-muted" data-testid="hero-forecast-end">{r.forecast.end}</span>}
            <TrendLine series={r.series} ahead={r.forecast?.points} height={r.forecast ? 180 : 120} label={`${p.label}, ${r.label}`} />
          </div>
          {readings(r.series) + readings(r.forecast?.points || []) > 1 && <HeroAxis r={r} />}
          {r.forecast && (r.forecast.label || p.legend) && (
            <div className="mt-2 flex flex-wrap gap-x-4 text-[13.5px]" data-testid="hero-legend">
              {p.legend && <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 [overflow-wrap:anywhere] [&>*]:shrink-0"><i aria-hidden className="size-2.5 rounded-[3px] bg-chart" />{p.legend}</span>}
              {r.forecast.label && <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 [overflow-wrap:anywhere] [&>*]:shrink-0"><i aria-hidden className="size-2.5 rounded-[3px] border border-dashed border-accent" />{r.forecast.label}</span>}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** Under a hero's line: its first day on the left and "today" under the last reading (where a forecast starts). */
function HeroAxis({ r }: { r: BoardHero["ranges"] extends (infer R)[] | undefined ? R : never }) {
  const nA = r.series.length, nF = r.forecast?.points.length ?? 0;
  const at = nF && nA ? ((nA - 1) / (nA + nF - 1)) * 100 : 100;
  return (
    <div dir="ltr" className="relative mt-1 h-4 font-mono text-[11.5px] text-faint">
      <span className="absolute left-0">{r.from || ""}</span>
      <span className="absolute whitespace-nowrap" style={at >= 100 ? { right: 0 } : { left: `${at}%`, transform: "translateX(-50%)" }}>{r.to || "today"}</span>
    </div>
  );
}

/** One number in a small card, with a bar where it has a whole. */
function Stat({ p, plugin, onOpen, run }: { p: BoardStat; plugin: string; onOpen: (s: string, t: string) => void; run?: (a: Action) => void }) {
  const m = p.meter, foot = useContext(PanelFoot);
  const pct = m && !p.missing ? share(m.value, m.of) : null;
  return (
    <Card className="board-stat flex h-full flex-col gap-1 p-4" aria-label={p.label}>
      <span className="card-label text-[12px] leading-tight">{p.label}</span>
      {p.missing ? <Missing m={p.missing} plugin={plugin} /> : (
        <span className={cn("num-room readout text-[26px] leading-tight tabular-nums", fmt(p.value).length > 8 && "max-xl:text-[22px]", longNumber(fmt(p.value)) && "max-xl:text-[18px]", veryLong(fmt(p.value)) && "!text-[18px] max-sm:!text-[13px]", p.tone === "attention" && "text-warn", p.tone === "broken" && "text-crit")}>
          <BigNumber value={p.value} />
          {p.unit && known(p.value) && <span className="ms-1 font-sans text-[12px] font-normal text-muted">{p.unit}</span>}
          {known(p.of) && <span className="ms-1 font-sans text-[12px] font-normal text-muted">of {fmt(p.of)}</span>}
        </span>
      )}
      {!p.missing && !known(p.value) && !p.line && <NoValue />}
      {p.line && <span className={cn("text-caption", p.tone === "attention" ? "text-warn" : "text-muted")}><Said text={p.line} /></span>}
      {!p.missing && p.change && (
        <span className="text-caption text-muted">
          <span aria-hidden>{p.change.direction === "up" ? "↑" : "↓"}</span>
          <span className="sr-only">{p.change.direction === "up" ? "Up" : "Down"}</span> {p.change.label}
        </span>
      )}
      {pct !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-panel-2" role="meter" aria-valuenow={Math.round(pct)}
          aria-valuemin={0} aria-valuemax={100} aria-label={`${p.label}: ${Math.round(pct)}%`}>
          <div className="h-full rounded-full" style={{ width: `${pct}%`, background: m?.tone === "attention" ? "rgb(var(--warn-solid))" : "rgb(var(--accent-solid))" }} />
        </div>
      )}
      <ButtonFor b={p.button} onOpen={onOpen} run={run} className="mt-1.5" />
      {foot}
    </Card>
  );
}

/** What a whole is made of: one bar in parts, and each part by name under it. Parts below 0 are not drawn as if they added up. */
function Split({ p, plugin }: { p: BoardSplit; plugin: string }) {
  const none = p.segments.every((s) => s.value === undefined);
  const above = p.segments.some((s) => (s.value || 0) > 0), below = p.segments.some((s) => (s.value || 0) < 0);
  return (
    <Frame className="board-split gap-3" label={p.title}>
      <SubHead className="card-label">{p.title}</SubHead>
      {p.missing ? <Missing m={p.missing} plugin={plugin} /> : !p.segments.length ? (
        <><NoData why="Nothing to split up yet." />{p.line && <p className="text-caption text-muted"><Said text={p.line} /></p>}</>
      ) : (
        <>
          <SegBar segments={p.segments} weighted tall label={p.segments.map((s) => `${s.label} ${s.display || (s.value === undefined ? "no reading" : fmt(s.value))}`).join(", ")} />
          {(!above || below) && (
            <p className="text-caption text-muted" data-testid="split-note">{above ? "Parts below 0 are listed but not in the bar." : none ? "No part has a reading yet, so there is no bar to draw." : "No part is above 0, so there is no bar to draw."}</p>
          )}
          <ul className="flex flex-col gap-1.5" aria-label={`${p.title}: legend`}>
            {p.segments.map((s, i) => (
              <li key={i} className="flex items-center gap-2 text-[13.5px]">
                <i className="size-2.5 shrink-0 rounded-[3px]" style={{ background: inkColour(s.ink, s.tone) }} aria-hidden />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{s.label}</span>
                <b className="font-mono text-[13px] font-medium tabular-nums">{s.display ?? fmt(s.value)}</b>
              </li>
            ))}
          </ul>
          {p.line && <p className="text-caption text-muted"><Said text={p.line} /></p>}
        </>
      )}
    </Frame>
  );
}

/** A row whose tone has no figure to show it in: a dot in that tone stands before its name. */
const marked = (r: BoardFigures["rows"][number]) => !!r.tone && !r.figure && !r.missing;

/** Rows with a label and a figure each; also steps, where no row has a figure. */
function Figures({ p, plugin, onOpen, run }: { p: BoardFigures; plugin: string; onOpen: (s: string, t: string) => void; run?: (a: Action) => void }) {
  // Rows with no figure in any of them, but with buttons or a line each, are steps, not readings: nothing is missing from them.
  const wordsOnly = !p.rows.some((r) => r.figure || r.missing) && (p.rows.some((r) => r.button) || p.rows.every((r) => r.line));
  return (
    <Frame className="board-figures" label={p.title}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <SubHead className="card-label">{p.title}</SubHead>
        {p.corner && <span className={cn("font-mono text-[12.5px] tabular-nums", p.corner_tone ? TONE_TEXT[p.corner_tone] : "text-muted")} data-testid="panel-corner">{p.corner}</span>}
      </div>
      {p.search && !p.missing && <PanelSearch search={p.search} pager={p.pager} label={p.title} />}
      {p.missing ? <Missing m={p.missing} plugin={plugin} /> : !p.rows.length ? <NoData said={p.empty} why="No figures here yet." /> : p.look === "columns" && p.columns?.length ? <FigureColumns p={p} columns={p.columns} onOpen={onOpen} run={run} /> : (
        <ul className="flex flex-col">
          {p.rows.map((r, i) => (
            <li key={i} className={cn("flex items-center gap-3 py-2.5", r.button || r.note ? "max-sm:flex-wrap max-sm:gap-y-1.5" : "flex-wrap", i && "border-t border-line")}>
              <div className={cn("min-w-0", r.button || r.note ? "flex-1 max-sm:basis-full" : "flex-[1_1_200px]")}>
                <div className={cn(marked(r) && "flex items-baseline gap-2.5")}>
                  {marked(r) && <i aria-hidden className="size-2 shrink-0 self-center rounded-full" style={{ background: inkColour(undefined, r.tone) }} data-testid="row-dot" />}
                  {r.go && !r.go.label ? <GoLink plugin={plugin} go={r.go}><Words text={r.label} /></GoLink> : <Words text={r.label} />}
                </div>
                {r.line && <Words text={r.line} className={cn("block text-caption text-muted", marked(r) && "ps-[18px]")} />}
                {r.go?.label && <GoLink plugin={plugin} go={r.go} className="text-caption" />}
              </div>
              {r.meter && !r.missing && <MeterBar m={r.meter} className="mt-0 min-w-0 max-w-[260px] flex-1" />}
              {r.missing ? <span className="text-caption text-warn">{r.missing}</span>
                : (r.figure || !(r.button || r.note || marked(r) || wordsOnly)) && <span className={cn("min-w-0 font-mono text-[13.5px] tabular-nums [overflow-wrap:anywhere]", r.meter && "min-w-[64px] text-end", r.tone && TONE_TEXT[r.tone])}>{r.figure || "—"}</span>}
              {r.button && <ButtonFor b={r.button} onOpen={onOpen} run={run} className={wrapsWhenLong(r.button.label) && "sm:max-w-[30%]"} />}
              {r.note && !r.button && <StatusPill tone="ok">{r.note}</StatusPill>}
            </li>
          ))}
        </ul>
      )}
      {p.pager && <PagerFoot pager={p.pager} className="border-t border-line pt-3" />}
      {p.line && <p className="mt-1 text-caption text-muted"><Said text={p.line} /></p>}
      <ButtonFor b={p.button} onOpen={onOpen} run={run} className="mt-2" />
    </Frame>
  );
}


/** A ranked list draws its first 50 rows; the tool sends them in order, so these are its top 50. */
export const RANKED_MAX = 50;

/** A list from large to small with a bar each, and a switch for what it is ranked by. */
function Ranked({ p, plugin, onOpen }: { p: BoardRanked; plugin: string; onOpen: (s: string, t: string) => void }) {
  const [key, setKey] = useKept(`ranked:${p.key}`, p.pick && p.switch.some((s) => s.key === p.pick) ? p.pick : p.switch[0]?.key,
    (v) => p.switch.some((s) => s.key === v));
  const cur = p.switch.find((s) => s.key === key) || p.switch[0];
  if (!cur) {
    return (
      <Frame className="board-ranked" label={p.title || "Ranking"}>
        <SubHead className="card-label mb-2">{p.title || "Ranking"}</SubHead>
        {p.missing ? <Missing m={p.missing} plugin={plugin} /> : <NoData why="Nothing to rank yet." />}
      </Frame>
    );
  }
  const top = extent(cur.rows.map((r) => Math.abs(r.value ?? 0)))[1] || 1;
  const rows = cur.rows.slice(0, RANKED_MAX);
  // Every row is a grid of its own: the figures' width is set by the longest, so all bars start and end at the same place.
  const figures = rows.map((r) => r.display ?? fmt(r.value));
  const wide = { "--figure": rem(Math.min(200, Math.max(76, 8.3 * extent(figures.map((s) => s.length))[1]))) } as CSSProperties;
  return (
    <Frame className="board-ranked" label={cur.title}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <SubHead className="card-label" data-testid="ranked-title">{cur.title}</SubHead>
        {p.switch.length > 1 && <Switch label={p.title || "Rank by"} items={p.switch.map((s) => ({ key: s.key, label: s.label }))} value={cur.key} onChange={setKey} />}
      </div>
      {p.missing ? <Missing m={p.missing} plugin={plugin} /> : !cur.rows.length ? (
        <NoData said={cur.empty} why="Nothing to rank yet." />
      ) : (
        <ol className="flex flex-col" style={wide}>
          {rows.map((r, n) => {
            const body = (
              <>
                <span className="flex min-w-0 items-center gap-2 truncate font-mono text-[13px]" title={r.line || r.label}>
                  {r.ink && <i aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: inkColour(r.ink) }} />}
                  <span className="truncate">{r.label}</span>
                </span>
                <i dir="ltr" className="hidden h-2.5 rounded-[3px] bg-panel-2 sm:block" aria-hidden>
                  <u className="block h-full rounded-[3px] bg-chart" data-testid="ranked-bar"
                    style={{ width: `${r.value ? Math.max(2, share(Math.abs(r.value), top) ?? 0) : 0}%`, ...((r.value ?? 0) < 0 ? { background: striped(inkColour(r.ink)) } : r.ink ? { background: inkColour(r.ink) } : {}) }} />
                </i>
                <b className="text-end font-mono text-[13.5px] font-medium tabular-nums [overflow-wrap:anywhere]">{figures[n]}</b>
              </>
            );
            // On a phone the bar gives way so the whole name fits (layout D).
            const cls = "grid w-full grid-cols-[minmax(0,1fr)_var(--figure)] items-center gap-2.5 border-t border-line py-2 text-start sm:grid-cols-[minmax(0,190px)_minmax(0,1fr)_var(--figure)]";
            return (
              <li key={n}>
                {r.open ? <button type="button" className={cn(cls, "hover:bg-panel-2/60")} onClick={() => onOpen(r.open!, r.label)}>{body}</button>
                  : <div className={cls}>{body}</div>}
              </li>
            );
          })}
        </ol>
      )}
      {!p.missing && rows.some((r) => (r.value ?? 0) < 0) && (
        <p className="hidden border-t border-line pt-2 text-caption text-muted sm:block" data-testid="ranked-below">Striped: below 0.</p>
      )}
      {!p.missing && cur.rows.length > RANKED_MAX && (
        <p className="border-t border-line pt-2 text-caption text-muted" data-testid="ranked-more">
          {(cur.rows.length - RANKED_MAX).toLocaleString("en-US")} more not shown.
        </p>
      )}
    </Frame>
  );
}

/** A line over time in a card, with what an extra of AWS would cost when the tool offers one. */
function Trend({ p, plugin, onOpen, run }: { p: BoardTrend; plugin: string; onOpen: (s: string, t: string) => void; run?: (a: Action) => void }) {
  return (
    <Card className="board-trend flex flex-col p-4" aria-label={p.title}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <SubHead className="card-label">{p.title}</SubHead>
        {p.pill && <span className="inline-flex h-6 items-center rounded-full bg-panel-2 px-2.5 text-[12.5px] font-semibold text-muted">{p.pill}</span>}
      </div>
      {p.missing ? <Missing m={p.missing} plugin={plugin} /> : !p.items.length ? !p.paid && <NoData why="No trend to show yet." /> : p.items.map((it, i) => (
        <div key={i} className={cn("flex flex-col gap-1 py-2", i && "border-t border-line")}>
          <div><span className="font-mono text-[13.5px]">{it.title}</span>{it.line && <div className="text-caption text-muted"><Said text={it.line} /></div>}</div>
          {it.series && <TrendLine series={it.series} height={56} ink="teal" label={`${it.title}: ${p.title}`} />}
        </div>
      ))}
      {p.paid && (
        <div className="board-paid mt-2 flex flex-wrap items-center gap-2.5 rounded-tile bg-panel-2 px-3 py-2.5 text-[13.5px]" data-testid="paid-callout">
          <span className="min-w-0 flex-[1_1_220px]">
            {p.paid.price && !p.paid.line.includes(p.paid.price) && <strong>{p.paid.price} · </strong>}
            {p.paid.line}
          </span>
          <ButtonFor b={p.paid.button} onOpen={onOpen} run={run} />
        </div>
      )}
    </Card>
  );
}

/** A panel, with its way to another tab: a small card is the link itself, any other panel has one at its foot. */
function Panel(props: { p: BoardPanel; plugin: string; onOpen: (s: string, t: string) => void; run?: (a: Action) => void }) {
  const { p, plugin } = props;
  if (p.go && !p.go.label && ((p.kind === "stat" && !p.button) || (p.kind === "tile" && !p.pop))) return <GoCard plugin={plugin} go={p.go}><PanelOf {...props} /></GoCard>;
  return <PanelFoot.Provider value={p.go ? <GoLink plugin={plugin} go={p.go} className="mt-2" /> : null}><PanelOf {...props} /></PanelFoot.Provider>;
}

/** The right part for a panel's kind. A kind this console does not know goes to the parts in board-d.tsx. */
function PanelOf({ p, plugin, onOpen, run }: { p: BoardPanel; plugin: string; onOpen: (s: string, t: string) => void; run?: (a: Action) => void }) {
  switch (p.kind) {
    case "hero": return <Hero p={p} plugin={plugin} onOpen={onOpen} run={run} />;
    case "stat": return <Stat p={p} plugin={plugin} onOpen={onOpen} run={run} />;
    case "split": return <Split p={p} plugin={plugin} />;
    case "figures": return isDayTimeline(p) && !p.missing ? <DayTimeline p={p} onOpen={onOpen} run={run} /> : isSteps(p) && p.rows.length && !p.missing ? <StepFlow p={p} onOpen={onOpen} run={run} /> : <Figures p={p} plugin={plugin} onOpen={onOpen} run={run} />;
    case "ranked": return <Ranked p={p} plugin={plugin} onOpen={onOpen} />;
    case "trend": return <Trend p={p} plugin={plugin} onOpen={onOpen} run={run} />;
    case "timeline": return <Timeline24 lanes={p.lanes} totals={p.totals} title={p.title} sub={p.sub} />;
    // Health KPI cards that open the charts over time.
    case "kpis": return <Kpis p={p} plugin={plugin} />;
    // Layout D kinds; an unknown kind from a newer tool is left out, the rest still draws.
    default: return panelD(p, { plugin, onOpen, run }, (rows, open, go) => <Rows rows={rows} plugin={plugin} onOpen={open} run={go} />);
  }
}

/** The board: rows in the order sent. One panel is full width, two sit side by side (stacked on a phone), more are
 *  small cards in one row on a desktop that wrap on narrower screens. A hero with `empty` hides the rest. */
export function Board({ rows, plugin, onOpen, run, ranked }: {
  rows: BoardRow[]; plugin: string; onOpen: (source: string, title: string) => void; run?: (a: Action) => void;
  /** A part of the console's own, straight after the first ranked list, or last without one. */
  ranked?: ReactNode;
}) {
  // A blank or odd panel (null, no kind) from a tool is left out here too, never taken down the whole board.
  const empty = rows.some((r) => (r?.panels || []).some((p) => p?.kind === "hero" && p.empty));
  const shown = empty ? rows.filter((r) => (r?.panels || []).some((p) => p?.kind === "hero")) : rows;
  const drawn = placeNotes(shown), cut = ranked ? drawn.findIndex((r) => (r?.panels || []).some((p) => p?.kind === "ranked")) + 1 || drawn.length : drawn.length;
  return (
    <BoardOf.Provider value={plugin}>
      <div className="board flex flex-col gap-4" data-testid="board">
        <Rows rows={drawn.slice(0, cut)} plugin={plugin} onOpen={onOpen} run={run} />
        {ranked}
        {cut < drawn.length && <Rows rows={drawn.slice(cut)} plugin={plugin} onOpen={onOpen} run={run} />}
      </div>
    </BoardOf.Provider>
  );
}

/** Rows of panels (the board, or a tile's pop-up card). A row's `widths` share a wide screen ([2, 1]); a row of
 *  tiles is one tile a line on a phone. */
function Rows({ rows, plugin, onOpen, run }: {
  rows: BoardRow[]; plugin: string; onOpen: (source: string, title: string) => void; run?: (a: Action) => void;
}) {
  return (
    <>
      {rows.map((r, i) => {
        const panels = (r?.panels || []).filter((p) => p && typeof p.kind === "string");
        if (!panels.length) return null;
        const widths = Array.isArray(r.widths) && r.widths.length === panels.length && r.widths.every((w) => typeof w === "number" && w > 0 && w <= 12)
          ? r.widths : null;
        let wrap: ReactNode;
        if (panels.length === 1) wrap = <Panel p={panels[0]} plugin={plugin} onOpen={onOpen} run={run} />;
        else if (widths) {
          wrap = (
            <div className="board-shared grid grid-cols-1 items-stretch gap-4 lg:[grid-template-columns:var(--cols)]" data-testid="board-shared"
              style={{ "--cols": widths.map((w) => `minmax(0,${w}fr)`).join(" ") } as CSSProperties}>
              {panels.map((p, k) => <Panel key={`${p.key}-${k}`} p={p} plugin={plugin} onOpen={onOpen} run={run} />)}
            </div>
          );
        } else if (panels.length === 2) {
          wrap = <div className="grid items-start gap-4 md:grid-cols-2">{panels.map((p, k) => <Panel key={`${p.key}-${k}`} p={p} plugin={plugin} onOpen={onOpen} run={run} />)}</div>;
        } else {
          const tiles = panels.every((p) => p.kind === "tile");
          wrap = (
            <div className="board-small grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(${rem(tiles ? 220 : 150)}, 100%), 1fr))` }}>
              {panels.map((p, k) => <Panel key={`${p.key}-${k}`} p={p} plugin={plugin} onOpen={onOpen} run={run} />)}
            </div>
          );
        }
        return <div key={i}>{wrap}</div>;
      })}
    </>
  );
}
