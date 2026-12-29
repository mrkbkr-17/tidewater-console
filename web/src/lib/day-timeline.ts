import { askOf } from "@/lib/long-list";
import { toMs } from "@/lib/format";
import type { BoardFigures, BoardPanel, DaySpan, PageDoc } from "@/lib/plugins";

// A day's runs on one line of time (contract section 4, "Runs on a line of time"): what is drawn where, apart from how it looks.

const MIN = 60_000;
/** A panel this look can draw: it names a stretch of time. Any other is drawn as rows of words, as an older console does. */
export function isDayTimeline(p: BoardPanel): p is BoardFigures & { from: string; to: string } {
  if (p.kind !== "figures" || p.look !== "timeline") return false;
  const a = toMs(p.from), b = toMs(p.to);
  return a !== null && b !== null && b > a;
}

/** The words the days and the round buttons ask with; not the search and the pager, which have their own. */
export function timelineWords(p: BoardFigures): string[] {
  const own = new Set([p.search?.key, p.pager?.ask]);
  return [...new Set([...(p.days || []), ...(p.picks || [])].flatMap((d) => [...askOf(d.open).keys()]))].filter((w) => !own.has(w));
}

/** Whether the page has the switch for the days: the links for a console without it (keys that start with "day-") are then left out. */
export const hasDays = (doc?: PageDoc): boolean => !!doc?.board?.some((r) => r.panels.some((p) => isDayTimeline(p) && !!p.days?.length));

/** How much of the line is seen: from this many minutes after its start, this many minutes long. */
export interface Seen { start: number; end: number }
/** How much of the day is in sight at once, in minutes. */
export const WINDOWS = [{ key: "1440", label: "Whole day" }, { key: "360", label: "6 hours" }, { key: "120", label: "2 hours" }];

/** Where a shorter window starts: now in its middle, or noon on another day, on a half hour and inside the day. */
export function windowFrom(from: number, to: number, now: number | null, minutes: number): number {
  const all = (to - from) / MIN;
  if (minutes >= all) return 0;
  const middle = now !== null && now > from && now < to ? (now - from) / MIN : all / 2;
  return Math.max(0, Math.min(all - minutes, Math.floor((middle - minutes / 2) / 30) * 30));
}

const STEPS = [5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];
/** The marks of the line, on whole steps of the clock: at most eight, four where it is narrow. */
export function marksOf({ start, end }: Seen, narrow: boolean): number[] {
  const step = (STEPS.find((s) => (end - start) / MIN / s <= (narrow ? 4 : 8)) ?? Math.ceil((end - start) / MIN / 4)) * MIN;
  const out: number[] = [];
  for (let t = Math.ceil(start / step) * step; t < end; t += step) out.push(t);
  return out;
}

/** Where a time stands in what is in sight, from 0 to 100. */
export const percent = (t: number, { start, end }: Seen): number => (100 * (t - start)) / (end - start);

/** A stretch cut to what is seen, in per cent; null outside it, or for times that cannot be read. */
export function cutTo(from: string | undefined, to: string | undefined, seen: Seen): [number, number] | null {
  const a = toMs(from), b = toMs(to);
  if (a === null || b === null || b < a || b < seen.start || a >= seen.end || (b === seen.start && a < b)) return null;
  return [percent(Math.max(a, seen.start), seen), percent(Math.min(b, seen.end), seen)];
}

/** The bars of a row: each time through as one, and nearer by (a shorter window) each step of it. */
export function barsOf(row: BoardFigures["rows"][number], near: boolean): DaySpan[] {
  const whole = row.spans || [], steps = (row.steps || []).flatMap((s) => s.spans);
  if (!near || !steps.length) return whole;
  const clash = new Set(whole.filter((s) => s.clash).map((s) => s.from));
  return steps.map((s) => (clash.has(s.from) ? { ...s, clash: true } : s));
}

/** A moment on the line, in UTC as the tool's own words are. */
export const clockUtc = (t: number): string => new Date(t).toISOString().slice(11, 16);
