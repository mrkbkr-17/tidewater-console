// Sorting for the console's tables: one comparator for every
// table. Empty cells stay last whichever way a column is sorted; numbers and quantities compare by size, with units
// converted when they measure the same thing (bytes, seconds, metres, grams, litres); dates compare as moments, not
// as words; long text and ties keep the order the page sent. The pick is remembered in this browser only, so a
// reload draws the table as it was left; with storage off or full, for this visit only (lib/stored.ts).
import { ISO } from "@/lib/format";
import { keep } from "./stored";

export type SortDir = "asc" | "desc";
/** The column a table is sorted by, and which way. The heading is kept too, as a column may have moved. */
export interface SortState { col: number; label: string; dir: SortDir }

const KEY = "tidewater.sort.";

/** The storage key for one table's sort, so a test can look it up. */
export const sortKey = (id: string) => KEY + id;

/** The sort saved for `id`, or null when there is none or what is saved is not a sort. */
export function readSort(id: string): SortState | null {
  try {
    const raw = localStorage.getItem(KEY + id);
    if (!raw) return null;
    const doc: unknown = JSON.parse(raw);
    if (!doc || typeof doc !== "object") return null;
    const { col, label, dir } = doc as Record<string, unknown>;
    if (typeof col !== "number" || !Number.isInteger(col) || col < 0) return null;
    if (typeof label !== "string") return null;
    if (dir !== "asc" && dir !== "desc") return null;
    return { col, label, dir };
  } catch {
    return null;
  }
}

/** Keeps or clears the sort for `id`; a browser with no storage keeps sorting for this visit only. */
export function writeSort(id: string, state: SortState | null): void {
  keep(KEY + id, state ? JSON.stringify(state) : null);
}

/** A saved sort fitted to the table's headers now: the same column, else the column with that name, else none. */
export function fitSort(state: SortState | null, head: string[]): SortState | null {
  if (!state) return null;
  const ok = (i: number) => i >= 0 && i < head.length && head[i].trim() !== "";
  if (ok(state.col) && head[state.col] === state.label) return state;
  const at = state.label ? head.findIndex((h) => h === state.label && h.trim() !== "") : -1;
  if (at >= 0) return { ...state, col: at };
  if (ok(state.col) && state.label === "") return { ...state, label: head[state.col] };
  return null;
}

type Parsed =
  | { kind: "empty" }
  | { kind: "date"; ms: number; raw: string }
  | { kind: "quantity"; value: number; base: number; unit: string; family: string; raw: string }
  | { kind: "text"; text: string; raw: string };

/** A cell with nothing to show: blank, or a dash standing in for nothing. */
export function isEmptyCell(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  const s = String(v).trim();
  return s === "" || /^[-–—]+$/.test(s);
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
// The console's own wording (lib/format.ts): "Dec 17", "Dec 17 2026", "Dec 17 09:05", "Dec 17 2026 09:05 UTC".
// Without "UTC" it is the viewer's own clock, so it is read as a local moment (the clocks changing can make that hour
// differ from UTC's); with it, as UTC.
const TEXT_DATE = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (\d{1,2})(?: (\d{4}))?(?: (\d{2}):(\d{2})(?::(\d{2}))?)?(?: (UTC))?$/i;

function parseDate(v: unknown, now: number): number | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > 100) return null;
  let m = ISO.exec(s);
  if (m) {
    const zone = !m[3] || /^z$/i.test(m[3]) ? "Z" : `${m[3].slice(0, 3)}:${m[3].slice(3).replace(":", "") || "00"}`;
    const ms = Date.parse(m[2] ? `${m[1]}T${m[2]}${zone}` : `${m[1]}T00:00:00Z`);
    return Number.isFinite(ms) && Math.abs(ms) <= 8.64e15 ? ms : null;
  }
  m = TEXT_DATE.exec(s);
  if (m) {
    const mon = MONTHS.indexOf(m[1].toLowerCase());
    const day = Number(m[2]), hour = Number(m[4] || 0), minute = Number(m[5] || 0), sec = Number(m[6] || 0);
    if (mon < 0 || day < 1 || day > 31 || hour > 23 || minute > 59 || sec > 59) return null;
    const utc = !!m[7];
    const at = (yy: number) => (utc ? Date.UTC(yy, mon, day, hour, minute, sec) : new Date(yy, mon, day, hour, minute, sec).getTime());
    let year: number;
    if (m[3]) year = Number(m[3]);
    else {
      // A day without its year (within half a year of now): pick the year that puts it nearest now.
      const y = utc ? new Date(now).getUTCFullYear() : new Date(now).getFullYear();
      year = [y - 1, y, y + 1].reduce((best, yy) => Math.abs(at(yy) - now) < Math.abs(at(best) - now) ? yy : best, y);
    }
    const ms = at(year);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

interface Unit { family: string; factor: number }
const UNITS: Record<string, Unit> = {};
function units(family: string, factor: number, ...names: string[]) {
  for (const n of names) UNITS[n] = { family, factor };
}
units("bytes", 1, "b", "byte", "bytes");
units("bytes", 1024, "kb", "kib", "kilobyte", "kilobytes");
units("bytes", 1024 ** 2, "mb", "mib", "megabyte", "megabytes");
units("bytes", 1024 ** 3, "gb", "gib", "gigabyte", "gigabytes");
units("bytes", 1024 ** 4, "tb", "tib", "terabyte", "terabytes");
units("bytes", 1024 ** 5, "pb", "pib", "petabyte", "petabytes");
units("time", 1, "ms", "msec", "msecs", "millisecond", "milliseconds");
units("time", 1000, "s", "sec", "secs", "second", "seconds");
units("time", 60_000, "min", "mins", "minute", "minutes");
units("time", 3_600_000, "h", "hr", "hrs", "hour", "hours");
units("time", 86_400_000, "d", "day", "days");
units("time", 604_800_000, "w", "wk", "week", "weeks");
units("length", 0.001, "mm", "millimetre", "millimetres", "millimeter", "millimeters");
units("length", 0.01, "cm", "centimetre", "centimetres", "centimeter", "centimeters");
units("length", 1, "m", "metre", "metres", "meter", "meters");
units("length", 1000, "km", "kilometre", "kilometres", "kilometer", "kilometers");
units("length", 0.0254, "in", "inch", "inches");
units("length", 0.3048, "ft", "foot", "feet");
units("length", 0.9144, "yd", "yard", "yards");
units("length", 1609.344, "mi", "mile", "miles");
units("mass", 1e-6, "mg", "milligram", "milligrams");
units("mass", 0.001, "g", "gram", "grams");
units("mass", 1, "kg", "kilogram", "kilograms");
units("mass", 1000, "t", "tonne", "tonnes", "ton", "tons");
units("mass", 0.45359237, "lb", "lbs", "pound", "pounds");
units("mass", 0.028349523, "oz", "ounce", "ounces");
units("volume", 0.001, "ml", "millilitre", "millilitres", "milliliter", "milliliters");
units("volume", 0.01, "cl", "centilitre", "centilitres");
units("volume", 0.1, "dl", "decilitre", "decilitres");
units("volume", 1, "l", "litre", "litres", "liter", "liters");
units("percent", 1, "%");

// Commas are thousands marks only in threes ("1,234,567"): "1,5 GB" written with a decimal comma is not 15 GB, so it is
// read as words, not as a wrong number.
const QTY = /^([+-]?)\s*([$€£¥])?\s*([+-]?)((?:(?:\d{1,3}(?:,\d{3})+|\d[\d_]*)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?)(?![\d,.])\s*(.*)$/u;
const UNIT_TEXT = /^[%°]?[A-Za-zµμ°²³]+(?:\/[A-Za-zµμ°²³]+)?$/u;

function parseQuantity(v: unknown): Extract<Parsed, { kind: "quantity" }> | null {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return null;
    return { kind: "quantity", value: v, base: v, unit: "", family: "", raw: String(v) };
  }
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\u2212/g, "-");
  if (!s || s.length > 120) return null;
  const m = QTY.exec(s);
  if (!m) return null;
  const sign = m[1] || m[3] || "";
  const value = Number((sign === "-" ? "-" : "") + m[4].replace(/[,_]/g, ""));
  if (!Number.isFinite(value)) return null;
  const unitRaw = m[5].trim();
  let unit = "", family = "", base = value;
  if (unitRaw) {
    if (unitRaw === "%") {
      unit = "%"; family = "percent"; base = value;
    } else if (unitRaw.length <= 24 && UNIT_TEXT.test(unitRaw)) {
      unit = unitRaw.toLowerCase();
      const u = UNITS[unit];
      family = u ? u.family : `unit:${unit}`;
      base = value * (u ? u.factor : 1);
    } else {
      return null;
    }
  }
  return { kind: "quantity", value, base, unit, family, raw: s };
}

/** A cell as the comparator reads it: empty, a date, a number (with its unit), or plain text. */
export function parseCell(value: unknown, now = Date.now()): Parsed {
  if (isEmptyCell(value)) return { kind: "empty" };
  if (value instanceof Date) {
    const ms = value.getTime();
    if (Number.isFinite(ms)) return { kind: "date", ms, raw: value.toISOString() };
  }
  const date = parseDate(value, now);
  if (date !== null) return { kind: "date", ms: date, raw: String(value).trim() };
  const qty = parseQuantity(value);
  if (qty) return qty;
  const raw = String(value);
  return { kind: "text", text: raw.trim(), raw };
}

const COLLATOR = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const textCmp = (a: string, b: string) => COLLATOR.compare(a, b);
const numCmp = (a: number, b: number) => (a < b ? -1 : a > b ? 1 : 0);

function compareQuantity(a: Extract<Parsed, { kind: "quantity" }>, b: Extract<Parsed, { kind: "quantity" }>): number {
  if (a.family && a.family === b.family) return numCmp(a.base, b.base);
  if (!a.family && !b.family) return numCmp(a.value, b.value);
  if (a.unit === b.unit) return numCmp(a.value, b.value);
  const byValue = numCmp(a.value, b.value);
  return byValue || textCmp(a.unit, b.unit);
}

function compareParsed(a: Parsed, b: Parsed): number {
  if (a.kind === "date" && b.kind === "date") return numCmp(a.ms, b.ms);
  if (a.kind === "quantity" && b.kind === "quantity") return compareQuantity(a, b);
  const raw = (p: Parsed) => (p.kind === "empty" ? "" : p.raw);
  return textCmp(raw(a), raw(b));
}

function compareParsedIn(pa: Parsed, pb: Parsed, dir: SortDir): number {
  if (pa.kind === "empty" || pb.kind === "empty") {
    if (pa.kind === "empty" && pb.kind === "empty") return 0;
    return pa.kind === "empty" ? 1 : -1;
  }
  const c = compareParsed(pa, pb);
  if (c === 0) return 0;
  return dir === "desc" ? -c : c;
}

/**
 * `rows` sorted by the cell `cell(row, col)` gives: a new array, never the same one touched. Equal cells keep
 * their original order in both directions (ties), and empty cells go last in both directions.
 */
export function sortRows<T>(rows: T[], cell: (row: T, col: number) => unknown, col: number, dir: SortDir, now = Date.now()): T[] {
  const keyed = rows.map((row, i) => ({ row, i, parsed: parseCell(cell(row, col), now) }));
  keyed.sort((a, b) => {
    const c = compareParsedIn(a.parsed, b.parsed, dir);
    return c !== 0 ? c : a.i - b.i;
  });
  return keyed.map((k) => k.row);
}
