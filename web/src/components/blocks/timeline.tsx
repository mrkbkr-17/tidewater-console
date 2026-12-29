import { useState, type CSSProperties } from "react";
import { useFold } from "@/components/blocks/fold";
import { NoData } from "@/components/blocks/no-data";
import { CardLeftOut } from "@/components/blocks/tool-read";
import { ListCard } from "@/components/blocks/tiles";
import { inkColour } from "@/components/blocks/queue-parts";
import { Time } from "@/components/ui/time";
import { cantShow, UPDATE_MAY_HELP } from "@/lib/cant-show";
import { clock, stampTitle, toMs, zoneName } from "@/lib/format";
import { fmt } from "@/lib/numbers";
import { cn } from "@/lib/utils";
import type { PageTimeline, TimelineLane, TimelineSpan } from "@/lib/plugins";

// The 24-hour timeline: one lane each, busy spans in their ink, idle time hatched, hour marks, busy time per lane. A tap on a span reads it. Only
// bars on a time line: no dials. The tool sends its own spans; the console cuts them to the last 24 hours.

/** How far from a bar a finger may land, in px: half of the 44 px a finger needs. */
export const REACH = 22;

/** The bar a finger means at `at` px along a lane `wide` px long. A bar narrower than a finger is met anywhere within reach
 *  of its middle, the nearest first, else a short spell beside a long one could never be read; then the bar under the
 *  finger, then the nearest in reach. `bars` are [from, to] in per cent. */
export function barAt(bars: [number, number][], at: number, wide: number): number {
  const px = bars.map(([a, b]) => [(a * wide) / 100, (b * wide) / 100]);
  const nearest = (far: (a: number, b: number) => number) => px.reduce((best, [a, b], i) => {
    const d = far(a, b);
    return d <= REACH && (best < 0 || d < far(px[best][0], px[best][1])) ? i : best;
  }, -1);
  const narrow = nearest((a, b) => (b - a < 2 * REACH ? Math.abs(at - (a + b) / 2) : Infinity));
  return narrow >= 0 ? narrow : nearest((a, b) => Math.max(a - at, at - b, 0));
}

const DAY = 24 * 3600 * 1000;
/** "45 min", "3 h", "3 h 05 min". */
export function hours(ms: number): string {
  const m = Math.round(ms / 60000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, "0")} min` : ""}`;
}

/** A lane, with the name of its tool where lanes of several tools stand together. */
export interface Lane extends TimelineLane { tool?: string }
interface Cut { lane: Lane; span: TimelineSpan; a: number; b: number }

/** The spans of a lane inside [start, end], cut to it; spans that do not parse or end before they start are left out. */
export function cutSpans(lane: Lane, start: number, end: number): Cut[] {
  return (lane.spans || []).flatMap((span) => {
    const a = Math.max(start, toMs(span.from) ?? NaN), b = Math.min(end, toMs(span.to) ?? NaN);
    return Number.isFinite(a) && Number.isFinite(b) && b > a ? [{ lane, span, a, b }] : [];
  });
}

/** Busy time of a lane: the union of its spans, so overlaps count once. */
export function busyMs(cuts: Cut[]): number {
  let total = 0, until = -Infinity;
  for (const c of [...cuts].sort((x, y) => x.a - y.a)) {
    if (c.b <= until) continue;
    total += c.b - Math.max(c.a, until);
    until = c.b;
  }
  return total;
}

// Where hour marks may sit along the 24 hours, in per cent (room for a half label on the left, and for a half label
// and "now" on the right, on a phone 390 px wide).
export const MARK_FROM = 6, MARK_TO = 86;

/** The whole local hours (every sixth hour) inside [start, end]. Walked in 15-minute steps of real time: adding an
 *  hour to the first mark moves off the whole hour where the zone changes by half an hour (Lord Howe) or when the
 *  clocks change. Every zone's offset is a multiple of 15 minutes. */
export function hourMarks(start: number, end: number): number[] {
  const step = 15 * 60e3;
  const out: number[] = [];
  for (let t = Math.ceil(start / step) * step; t <= end; t += step) {
    const d = new Date(t);
    if (d.getMinutes() === 0 && d.getSeconds() === 0 && d.getHours() % 6 === 0) out.push(t);
  }
  return out;
}

/** The card with the last 24 hours up to `now`: a lane for each of `lanes`, and the tool's own totals under them. */
export function Timeline24({ lanes, totals, title = "Last 24 hours", sub, now = Date.now(), left = 0 }: {
  lanes: Lane[]; totals?: PageTimeline["totals"]; title?: string; sub?: string; now?: number;
  /** How many lanes, spells and totals the console could not draw, where the card is all a person sees of them (Home). */
  left?: number;
}) {
  const [picked, setPicked] = useState<Cut | null>(null);
  const end = now, start = now - DAY;
  const x = (t: number) => (100 * (t - start)) / DAY;
  const marks = hourMarks(start, end);
  const rows = lanes.map((lane) => ({ lane, cuts: cutSpans(lane, start, end) }));
  const idle = rows.every((r) => !r.cuts.length);
  const name = (l: Lane) => (l.tool ? `${l.tool} · ${l.label}` : l.label);
  const { away, button } = useFold("lanes", rows.length, "lanes");
  if (!lanes.length) {
    return <ListCard title={title} sub={sub}>{left
      ? <NoData className="px-[18px] pb-4 pt-0" why={cantShow("The last 24 hours")} next={UPDATE_MAY_HELP} />
      : <NoData className="px-[18px] pb-4 pt-0" why="Nothing to time in the last 24 hours." />}</ListCard>;
  }
  return (
    <ListCard title={title} sub={sub || <>Coloured: busy. Hatched: idle.{!idle && <span className="no-print"> Tap a bar to read it.</span>}</>}>
      <div className="flex flex-col gap-2 px-[18px] pb-4" aria-label={title} role="group">
        {rows.map(({ lane, cuts }, row) => (
          // On a phone the name and busy time sit above a full-width bar (beside it, the bar would be a hundred pixels
          // wide and its hour marks would run into each other).
          <div key={`${lane.tool || ""}:${lane.key}`} className={cn("grid grid-cols-[minmax(0,1fr)_88px] items-center gap-x-3 gap-y-1 sm:grid-cols-[minmax(0,140px)_minmax(0,1fr)_88px] sm:gap-y-3", away(row))}>
            {/* A long tool name is trimmed before the lane's own, or its lanes would all read the same. The two
                are one text: read by its first letter, also in a mirrored page, and it stands where a name does. */}
            <span dir="auto" className="flex min-w-0 max-w-full justify-self-start text-[13px]" title={name(lane)}>
              {lane.tool && <><span className="min-w-[3ch] truncate">{lane.tool}</span><span className="shrink-0 whitespace-pre"> · </span></>}
              <span className={cn("truncate", lane.tool && "max-w-[70%] shrink-0")}>{lane.label}</span>
            </span>
            <div dir="ltr" className="tl-idle relative col-span-2 row-start-2 h-5 overflow-hidden rounded-md border border-line [@media(pointer:coarse)]:h-11 sm:col-span-1 sm:col-start-2 sm:row-start-1"
              onClick={(e) => {
                // A finger is wider than most bars, so the whole lane takes its tap. A key press (detail 0) or a mouse is exact.
                if (!e.detail || !window.matchMedia?.("(pointer: coarse)").matches) return;
                const box = e.currentTarget.getBoundingClientRect();
                const i = barAt(cuts.map((c) => [x(c.a), x(c.b)]), e.clientX - box.left, box.width);
                if (i >= 0) setPicked(cuts[i]);
              }} aria-label={`${name(lane)}: ${cuts.length} busy ${cuts.length === 1 ? "spell" : "spells"}`}>
              {cuts.map((c, i) => (
                <button key={i} type="button" data-testid="tl-span" onClick={() => setPicked(c)}
                  className="tap-own absolute inset-y-0 left-[min(var(--at),calc(100%-3px))] min-w-[3px] rounded-[3px] focus-visible:left-[min(var(--at),calc(100%-9px))] focus-visible:z-10 focus-visible:min-w-[9px] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-fg focus-visible:!shadow-[inset_0_0_0_4px_rgb(var(--panel))]"
                  style={{ "--at": `${x(c.a)}%`, width: `${x(c.b) - x(c.a)}%`, background: inkColour(c.span.ink || lane.ink || "accent") } as CSSProperties}
                  aria-label={`${name(lane)}: ${c.span.what || "busy"}, ${clock(c.a)} ${zoneName(c.a)} to ${clock(c.b)} ${zoneName(c.b)}`} title={`${stampTitle(c.a)} to ${stampTitle(c.b)}`} />
              ))}
            </div>
            <span className="col-start-2 row-start-1 whitespace-nowrap text-end font-mono text-[12px] tabular-nums text-muted sm:col-start-3">{hours(busyMs(cuts))}</span>
          </div>
        ))}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,140px)_minmax(0,1fr)_88px]" aria-hidden>
          <span className="hidden sm:block" />
          <div dir="ltr" className="relative h-4 font-mono text-[10.5px] text-muted">
            {/* A mark centred on its hour needs room beside it: one near the left edge would be cut, and one in
                the last hour or so would run into "now".
                Marks are 25% apart, so at least three are always kept between 6% and 86%. */}
            {marks.filter((t) => x(t) >= MARK_FROM && x(t) <= MARK_TO).map((t) => (
              <span key={t} className="absolute -translate-x-1/2" style={{ left: `${x(t)}%` }}><Time at={t} look="clock" /></span>
            ))}
            <span className="absolute right-0">now</span>
          </div>
          <span className="hidden sm:block" />
        </div>
        {button}
        <p className="min-h-[20px] text-caption" role="status">
          {picked ? <><span className="font-medium">{name(picked.lane)}</span>: {picked.span.what || "busy"} · <span className="font-mono"><Time at={picked.a} look="clock" />–<Time at={picked.b} look="clock" /></span> ({hours(picked.b - picked.a)})</>
            : idle ? <span className="text-muted">Nothing was busy in the last 24 hours. A busy spell shows here by itself.</span> : null}
        </p>
        {totals && totals.length > 0 && (
          <ul className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-2 text-caption text-muted" aria-label="Totals">
            {totals.map((t) => <li key={t.label}>{t.label} <span className="font-mono text-fg">{fmt(t.value)}</span></li>)}
          </ul>
        )}
        <CardLeftOut n={left} />
      </div>
    </ListCard>
  );
}
