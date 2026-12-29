import { isObj } from "@/lib/shape";
import { ApiError, getJson } from "@/lib/api";
import { clock, MON, toMs, when as stamp } from "@/lib/format";
import { shorten } from "@/lib/limits";
import type { PluginTone } from "@/lib/plugins";

// Charts over time (contract section 4, "Health and charts over time"). A tool's page of kind "charts": one series per metric over a window the console asks for (?range=24h, or ?from=&to= after a drag to zoom), grey bands where there
// is no reading, and events. Cleaned here part by part like every page (web/src/lib/page-shape.ts): a part of
// another shape is left out and the rest still draws. Every number comes from the tool; the console only draws it
// and reads min, average, max and latest off the points it was sent for the window shown.

/** The windows a person can pick, each with its length in seconds. */
export const RANGES: [string, number][] = [["1h", 3600], ["6h", 21600], ["24h", 86400], ["7d", 604800], ["30d", 2592000], ["90d", 7776000]];
const RANGE_KEYS = new Set(RANGES.map((r) => r[0]));
const TONES = new Set(["ok", "attention", "broken", "idle"]);
/** At most this many points per metric are kept (the newest; a long list is thinned when drawn, its spikes, dips and gaps kept). */
export const POINTS_MAX = 5000;
/** At most this many metrics and events are kept of one page; more would only slow the drawing. */
export const METRICS_MAX = 24;
export const EVENTS_MAX = 200;

/** One reading: when (milliseconds) and what; null is a gap, drawn as a grey band and never as zero. */
export interface ChartsPoint { t: number; v: number | null }
/** One line of the page, with all its readings. */
export interface ChartsMetric {
  key: string; label: string; unit?: string; ink?: string; tone?: PluginTone; warn?: number; top?: number;
  /** Before this time: "not recorded yet" (a grey band), never a zero. */
  since?: number; line?: string; points: ChartsPoint[];
}
/** Something that happened, marked on the time line. */
export interface ChartsEvent { at: number; text: string; line?: string; tone?: PluginTone; ink?: string; routine?: boolean }
/** A charts page as it is drawn, after cleanCharts. */
export interface ChartsDoc {
  kind: "charts"; title: string; line?: string; example?: boolean; range?: string; from?: number; to?: number;
  ranges: string[]; off_word?: string; empty?: string; metrics: ChartsMetric[]; events: ChartsEvent[];
  /** Set by the console: how many metrics and events it could not draw and left out (a newer or older tool), as on every page. */
  leftOut?: number;
}

const words = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? shorten(v) : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined);
const finite = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
/** An ISO time (or epoch milliseconds) as milliseconds; anything else is not a time. */
export function when(v: unknown): number | undefined {
  return toMs(v) ?? undefined;
}
const tone = (v: unknown) => (typeof v === "string" && TONES.has(v) ? (v as PluginTone) : undefined);

function metric(v: unknown): ChartsMetric | undefined {
  if (!isObj(v)) return undefined;
  const key = words(v.key), label = words(v.label) ?? key;
  if (!key || !label || !Array.isArray(v.points)) return undefined;
  const points: ChartsPoint[] = [];
  for (const p of v.points) {
    if (!Array.isArray(p)) continue;
    const t = when(p[0]);
    if (t === undefined) continue;
    points.push({ t, v: finite(p[1]) ?? null });
  }
  points.sort((a, b) => a.t - b.t);
  const m: ChartsMetric = { key, label, points: points.length > POINTS_MAX ? points.slice(-POINTS_MAX) : points };
  const unit = words(v.unit); if (unit) m.unit = unit;
  const ink = words(v.ink); if (ink) m.ink = ink;
  const tn = tone(v.tone); if (tn) m.tone = tn;
  const warn = finite(v.warn); if (warn !== undefined) m.warn = warn;
  const top = finite(v.top); if (top !== undefined && top > 0) m.top = top;
  const since = when(v.since); if (since !== undefined) m.since = since;
  const line = words(v.line); if (line) m.line = line;
  return m;
}

function event(v: unknown): ChartsEvent | undefined {
  if (!isObj(v)) return undefined;
  const at = when(v.at), text = words(v.text);
  if (at === undefined || !text) return undefined;
  const e: ChartsEvent = { at, text };
  const line = words(v.line); if (line) e.line = line;
  const tn = tone(v.tone); if (tn) e.tone = tn;
  const ink = words(v.ink); if (ink) e.ink = ink;
  if (v.routine === true) e.routine = true;
  return e;
}

/** The charts page cleaned for drawing, or null when it is not one. */
export function cleanCharts(raw: unknown): ChartsDoc | null {
  if (!isObj(raw) || raw.kind !== "charts") return null;
  const seen = new Set<string>();
  const metrics: ChartsMetric[] = [];
  // Counted as on every page (lib/page-shape.ts): an object without what its part needs. Not null, loose words, a key twice
  // or a point of a line (a reading that is no number is a gap already).
  let left = 0;
  for (const m of Array.isArray(raw.metrics) ? raw.metrics : []) {
    const c = metric(m);
    if (!c && isObj(m)) left++;
    if (!c || seen.has(c.key)) continue;   // a key twice: the first one wins
    seen.add(c.key);
    metrics.push(c);
    if (metrics.length >= METRICS_MAX) break;
  }
  const sent = Array.isArray(raw.events) ? raw.events : [];
  const events = sent.map(event).filter((e): e is ChartsEvent => !!e);
  left += sent.filter(isObj).length - events.length;
  events.splice(EVENTS_MAX);
  const ranges = Array.isArray(raw.ranges) ? raw.ranges.filter((r): r is string => typeof r === "string" && RANGE_KEYS.has(r)) : [];
  const doc: ChartsDoc = { kind: "charts", title: words(raw.title) ?? "", metrics, events,
    ranges: ranges.length ? RANGES.map((r) => r[0]).filter((k) => ranges.includes(k)) : RANGES.map((r) => r[0]) };
  const line = words(raw.line); if (line) doc.line = line;
  if (raw.example === true) doc.example = true;
  const range = words(raw.range); if (range && RANGE_KEYS.has(range)) doc.range = range;
  const from = when(raw.from), to = when(raw.to);
  if (from !== undefined && to !== undefined && to > from) { doc.from = from; doc.to = to; }
  const off = words(raw.off_word); if (off) doc.off_word = off;
  const empty = words(raw.empty); if (empty) doc.empty = empty;
  if (left) doc.leftOut = left;
  return doc;
}

/** Said when an answer is no charts page at all. */
export const UNREADABLE_CHARTS = "The tool sent charts the console cannot read.";

/** The console's address for a window of a tool's charts page: a range from the picker, or a zoomed window. */
export function chartsUrl(api: string, w: { range: string } | { from: number; to: number }): string {
  const q = "range" in w ? `range=${encodeURIComponent(w.range)}`
    : `from=${encodeURIComponent(new Date(w.from).toISOString())}&to=${encodeURIComponent(new Date(w.to).toISOString())}`;
  return `${api}${api.includes("?") ? "&" : "?"}${q}`;
}

/** Reads a charts page through the console and cleans it; an answer that is none becomes an error the page can show. */
export async function getCharts(url: string): Promise<ChartsDoc> {
  const doc = cleanCharts(await getJson<unknown>(url));
  if (!doc) throw new ApiError(502, UNREADABLE_CHARTS);
  return doc;
}

/** How long a range is, in seconds; one this console does not know counts as a day. */
export const rangeSeconds = (key: string) => (RANGES.find((r) => r[0] === key) || RANGES[2])[1];

// ------------------------------------------------------------------ reading a window

/** A time as the charts show it, in the browser's own time: hours on a day or less, day and hour up to a week, the
 *  day past that. */
export function timeLabel(t: number, spanMs: number): string {
  const d = new Date(t);
  const hm = clock(t);
  if (spanMs <= 86400e3) return hm;
  const day = `${MON[d.getMonth()]} ${d.getDate()}`;
  return spanMs <= 7 * 86400e3 ? `${day} ${hm}` : day;
}
/** Day and time, always (the cursor's box on long ranges), as everywhere in the console. */
export const fullTime = (t: number, now?: number) => stamp(t, now);

/** A reading with its unit: whole and grouped from 100, one decimal from 10, else two; % sits on the number. */
export function reading(v: number | null | undefined, unit?: string): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "—";
  const a = Math.abs(v);
  const n = a >= 1e15 ? v.toLocaleString("en-US", { notation: "scientific", maximumFractionDigits: 2 })
    : a >= 100 ? Math.round(v).toLocaleString("en-US") : a >= 10 ? v.toFixed(1) : a > 0 && a < 0.01 ? v.toLocaleString("en-US", { maximumSignificantDigits: 2 }) : v.toFixed(2);
  return unit ? (unit === "%" ? `${n}%` : `${n} ${unit}`) : n;
}

/** What the row under a chart says of the readings in sight. */
export interface WindowStats { min: number; average: number; max: number; latest: number; count: number }
/** Min, average, max and latest of the readings in a window (null when there are none). */
export function stats(points: ChartsPoint[], from: number, to: number): WindowStats | null {
  let min = Infinity, max = -Infinity, mean = 0, count = 0, latest = NaN;
  for (const p of points) {
    if (p.t < from || p.t > to || p.v === null) continue;
    if (p.v < min) min = p.v;
    if (p.v > max) max = p.v;
    count++;
    mean += p.v / count - mean / count;   // a running mean never runs past the largest number
    latest = p.v;
  }
  if (!count) return null;
  return { min, average: mean, max, latest, count };
}

/** A stretch without readings: before the metric began ("since"), or in a gap ("off"). */
export interface Band { from: number; to: number; why: "since" | "off" }
/** Grey bands: before a metric's `since` (not recorded yet), and from a gap (null) to the next reading. */
export function bands(m: ChartsMetric, from: number, to: number): Band[] {
  const out: Band[] = [];
  if (m.since !== undefined && m.since > from) out.push({ from, to: Math.min(m.since, to), why: "since" });
  let start: number | null = null;
  for (const p of m.points) {
    if (p.t > to) { if (start !== null) { out.push({ from: Math.max(start, from), to, why: "off" }); start = null; } break; }
    if (p.v === null) { if (start === null) start = p.t; continue; }
    if (start !== null) {
      if (p.t >= from) out.push({ from: Math.max(start, from), to: p.t, why: "off" });
      start = null;
    }
  }
  if (start !== null && start < to) out.push({ from: Math.max(start, from), to, why: "off" });
  return out.filter((b) => b.to > b.from && !(m.since !== undefined && b.why === "off" && b.to <= m.since));
}

/** The reading nearest a time (its value null in a gap), or null with no points in the window. */
export function nearest(points: ChartsPoint[], t: number, from: number, to: number): ChartsPoint | null {
  let best: ChartsPoint | null = null;
  for (const p of points) {
    if (p.t < from || p.t > to) continue;
    if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
  }
  return best;
}

/** Events in a window, newest first; routine ones (a daily start) only up to 24 hours, the rest counted. */
export function windowEvents(events: ChartsEvent[], from: number, to: number): { shown: ChartsEvent[]; routine: number } {
  const inside = events.filter((e) => e.at >= from && e.at <= to);
  const short = to - from <= 86400e3;
  return { shown: inside.filter((e) => short || !e.routine).sort((a, b) => b.at - a.at), routine: short ? 0 : inside.filter((e) => e.routine).length };
}
