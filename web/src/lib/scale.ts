// Drawing numbers a tool sends, whatever their size: no spread of a long
// list into Math.max (past about 120,000 items it throws and the page could not be drawn), no sum or product that runs
// past the largest number (NaN and Infinity in a chart), and no more points drawn than a chart has room for.

/** Smallest and largest of a list, in one pass; [0, 0] for an empty list. */
export function extent(vals: readonly number[]): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const v of vals) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return lo > hi ? [0, 0] : [lo, hi];
}

/** Where v sits between lo and hi, 0 to 1, without overflowing for numbers near the largest one. */
export function place(v: number, lo: number, hi: number): number {
  const s = Math.max(Math.abs(lo), Math.abs(hi)) || 1;
  const span = hi / s - lo / s;
  if (!(span > 0)) return 0.5;
  return Math.max(0, Math.min(1, (v / s - lo / s) / span));
}

/** v as a percentage of of, 0 to 100 (null when there is no sound share to draw). */
export function share(v: number, of: number): number | null {
  if (!Number.isFinite(v) || !Number.isFinite(of) || of <= 0) return null;
  const p = (100 * v) / of;   // as before; v / of first only where 100 × v would run past the largest number
  return Math.max(0, Math.min(100, Number.isFinite(p) ? p : (v / of) * 100));
}

/** Sum without running past the largest number. */
export function total(vals: readonly number[]): number {
  let t = 0;
  for (const v of vals) t = Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, t + v));
  return t;
}

/** Each value's share of their sum, 0 to 100 (below 0 counts as none), right even when the sum would run past the
 *  largest number; all 0 when there is nothing to share. */
export function shares(vals: readonly number[]): number[] {
  const pos = vals.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const s = extent(pos)[1];
  if (!(s > 0)) return pos.map(() => 0);
  const parts = pos.map((v) => v / s), sum = parts.reduce((a, b) => a + b, 0);
  return parts.map((p) => (100 * p) / sum);
}

/** At most max indexes of a list of n, evenly spread, always the first and the last. */
export function pick(n: number, max: number): number[] {
  if (n <= max) return Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  for (let k = 0; k < max; k++) out.push(Math.round((k * (n - 1)) / (max - 1)));
  return out;
}

// Edges of a chart: a long list is thinned without losing a spike, a dip
// or a gap; readings on their own between gaps are found, so they can be drawn as dots; one far-off reading is told.

/** A reading, a gap (null), or nothing at this place (undefined: another series' time, not a gap). */
export type Reading = number | null | undefined;
const isNum = (v: Reading): v is number => typeof v === "number" && Number.isFinite(v);

/** How many real readings a list holds. */
export const readings = (vals: readonly Reading[]): number => vals.reduce<number>((n, v) => n + (isNum(v) ? 1 : 0), 0);

/** [from, to) of each of `parts` stretches of the places between the first and the last of n. */
const stretch = (n: number, parts: number, k: number): [number, number] =>
  [1 + Math.floor((k * (n - 2)) / parts), 1 + Math.floor(((k + 1) * (n - 2)) / parts)];

/** At most max places of a line's readings: the first, the last, and from each stretch between them its lowest, its
 *  highest and a gap. An even pick (one in so many) could leave out the one reading that matters. */
export function pickPeaks(vals: readonly Reading[], max: number): number[] {
  const n = vals.length;
  if (n <= max) return pick(n, max);
  const parts = Math.max(1, Math.floor((max - 2) / 3));
  const out = [0];
  for (let k = 0; k < parts; k++) {
    const [from, to] = stretch(n, parts, k);
    let lo = -1, hi = -1, gap = -1;
    for (let i = from; i < to; i++) {
      const v = vals[i];
      if (isNum(v)) {
        if (lo < 0 || v < (vals[lo] as number)) lo = i;
        if (hi < 0 || v > (vals[hi] as number)) hi = i;
      } else if (v === null && gap < 0) gap = i;
    }
    out.push(...[...new Set([lo, hi, gap])].filter((i) => i >= 0).sort((a, b) => a - b));
  }
  out.push(n - 1);
  return out;
}

/** At most max places of a row of bars: the first, the last, and the largest (up or down) of each stretch between. */
export function pickBiggest(sizes: readonly number[], max: number): number[] {
  const n = sizes.length;
  if (n <= max) return pick(n, max);
  const out = [0];
  for (let k = 0; k < max - 2; k++) {
    const [from, to] = stretch(n, max - 2, k);
    let big = from;
    for (let i = from; i < to; i++) if (Math.abs(sizes[i]) > Math.abs(sizes[big])) big = i;
    out.push(big);
  }
  out.push(n - 1);
  return out;
}

/** The places of the readings between gaps, one list per unbroken run; a run of one is a dot, not a line. */
export function runsOf(vals: readonly Reading[]): number[][] {
  const out: number[][] = [];
  let run: number[] | null = null;
  vals.forEach((v, i) => {
    if (v === null) { run = null; return; }
    if (!isNum(v)) return;
    if (!run) { run = []; out.push(run); }
    run.push(i);
  });
  return out;
}

/** A reading so far from the rest that they look flat beside it (null when there is none): at least 20 times the
 *  middle one, with at most one in twenty readings of its size. Zeros are flat anyway and do not count. */
export function farOff(vals: readonly Reading[]): number | null {
  const all = vals.filter(isNum).filter((v) => v !== 0);
  if (all.length < 5) return null;
  const far = all.reduce((a, v) => (Math.abs(v) > Math.abs(a) ? v : a));
  const sizes = all.map(Math.abs).sort((a, b) => a - b), top = Math.abs(far);
  const like = sizes.filter((v) => v > top / 2).length;
  return sizes[Math.floor(sizes.length / 2)] <= top / 20 && like <= Math.max(1, all.length / 20) ? far : null;
}

/** How a line of readings is laid in its box. */
export interface LineBox {
  width: number; height: number;
  /** The room under the lowest reading, and what of the height the readings leave free in all. */ foot: number; free: number;
  /** How high a line stands whose readings are all the same: 0 at the foot, 0.5 in the middle. */ flat?: number;
  /** The most points drawn, one for each unit of width at most. */ points?: number;
  /** Room over and under the readings, as a part of the space between the lowest and the highest. */ air?: number;
  /** A level that must be in the picture too, such as where a warning comes. */ level?: number;
}
/** The points of a trend line, one list for each unbroken run (a gap stays a gap), and the height of any number on the same scale. */
export function linePoints(vals: readonly Reading[], { width, height, foot, free, flat = 0.5, points = 160, air = 0, level }: LineBox): { runs: [number, number][][]; y: (v: number) => number } {
  const at = pickPeaks(vals, points), shown = at.map((i) => vals[i]);
  const [min, max] = extent([...shown.filter(isNum), ...(level === undefined ? [] : [level])]);
  // As halves, so that nothing runs past the largest number.
  const more = (max / 2 - min / 2) * 2 * air, lo = Math.max(-Number.MAX_VALUE, min - more), hi = Math.min(Number.MAX_VALUE, max + more);
  const x = (k: number) => (at[k] / Math.max(1, vals.length - 1)) * width;
  const y = (v: number) => height - foot - (max === min ? flat : place(v, lo, hi)) * (height - free);
  return { runs: runsOf(shown).map((run) => run.map((k): [number, number] => [x(k), y(shown[k] as number)])), y };
}
/** One run of points as the path of a line. */
export const linePath = (run: readonly [number, number][]): string => run.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
