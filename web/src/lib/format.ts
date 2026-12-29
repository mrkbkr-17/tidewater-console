// Plain-language times and numbers (docs/console-look.md, "Copy": relative times like 4m, 2h; units in labels).

/** A number too long for the big type on a phone, where it would break in the middle ("1,234,5 / 67.89"). */
export const longNumber = (v: unknown) => String(v ?? "").length > 9;
/** One too long for a small card even then ("987,654,321,098,765"): broken in two, its end reads as a number of its own. */
export const veryLong = (v: unknown) => String(v ?? "").length > 14;

// Times: one format everywhere, "Dec 17 09:05", 24-hour clock, in the zone of
// the person's browser; the same moment in UTC is on hover (components/ui/time.tsx, which every page uses).

/** The months by name, January first, and their short names as times are written with. */
export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");
/** A date or a date with a time, as tools write them: the day, the time, the zone. */
export const ISO = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?) ?(Z|[+-]\d{2}(?::?\d{2})?)?)?$/i;
/** Past this far from now a day carries its year: nearer, "Dec 17" can only be one day. */
const NEAR = 180 * 86400e3;

type At = string | number | null | undefined;

/** A plain date ("2026-12-15"): a day on the calendar, the same one in every zone. */
export const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** An ISO time, or milliseconds, as milliseconds; null for anything else ("17:46" and "Dec 16" are words, not times).
 *  A time that names no zone is UTC, never the zone of whoever reads it. */
export function toMs(v: unknown): number | null {
  let t = NaN;
  if (typeof v === "number") t = v;
  else if (typeof v === "string") {
    const m = ISO.exec(v.trim());
    if (m) t = Date.parse(m[2] ? `${m[1]}T${m[2]}${zone(m[3])}` : m[1]);
  }
  return Math.abs(t) <= 8.64e15 ? t : null;
}
const zone = (z?: string) => (!z || /^z$/i.test(z) ? "Z" : `${z.slice(0, 3)}:${z.slice(3).replace(":", "") || "00"}`);

/** The time of day in a zone that is named: "UTC", or the "viewer"'s own. "09:05", "09:05:07" with `seconds`, "9:05 AM" with `twelve`. */
export function clockIn(zone: "UTC" | "viewer", t: number, { seconds = false, twelve = false }: { seconds?: boolean; twelve?: boolean } = {}): string {
  const d = new Date(t), utc = zone === "UTC";
  const hours = utc ? d.getUTCHours() : d.getHours(), minutes = two(utc ? d.getUTCMinutes() : d.getMinutes());
  const rest = minutes + (seconds ? `:${two(utc ? d.getUTCSeconds() : d.getSeconds())}` : "");
  return twelve ? `${hours % 12 || 12}:${rest} ${hours < 12 ? "AM" : "PM"}` : `${two(hours)}:${rest}`;
}
/** "09:05", or "09:05:07", in the viewer's own zone. */
export const clock = (t: number, seconds = false): string => clockIn("viewer", t, { seconds });

/** "Dec 17", with its year when that is not plain. */
export function day(at: At, now = Date.now()): string {
  const t = isDay(at) ? Date.parse(`${at}T12:00:00`) : toMs(at);   // a plain date stays that day west of Greenwich too
  if (t === null || Number.isNaN(t)) return String(at ?? "");
  const d = new Date(t);
  return `${MON[d.getMonth()]} ${d.getDate()}${Math.abs(now - t) > NEAR ? ` ${d.getFullYear()}` : ""}`;
}

/** "Dec 17 09:05"; a plain date is its day; words that are no time stay as sent. */
export function when(at: At, now = Date.now()): string {
  const t = toMs(at);
  return t === null || isDay(at) ? day(at, now) : `${day(t, now)} ${clock(t)}`;
}

/** "Dec 17 2026 09:05 UTC", for the hover. */
export function utc(t: number, seconds = false): string {
  const d = new Date(t);
  return `${MON[d.getUTCMonth()]} ${d.getUTCDate()} ${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}${seconds ? `:${two(d.getUTCSeconds())}` : ""} UTC`;
}

// The person's zone at a moment, as a browser writes it in English: "EST", "EDT", "GMT+5:30". Read for the moment
// shown (a plain formatter made each time, as the zone may change), so the clocks changing never name the wrong one.
export function zoneName(t: number): string {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(t).find((p) => p.type === "timeZoneName")?.value || "";
  } catch { return ""; }
}

/** "Dec 17 2026 04:05 EST": the viewer's own time with the name of the zone it is in. */
export function localStamp(t: number, seconds = false): string {
  const d = new Date(t);
  const z = zoneName(t);
  return `${MON[d.getMonth()]} ${d.getDate()} ${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}${seconds ? `:${two(d.getSeconds())}` : ""}${z ? ` ${z}` : ""}`;
}

/** What a time's hover says: the viewer's time in their own zone, then the same moment in UTC. In UTC UTC says it alone. */
export function stampTitle(t: number, seconds = false): string {
  const u = utc(t, seconds);
  const z = zoneName(t);
  if (!z || z === "UTC") return u;
  return `${localStamp(t, seconds)} (your time) · ${u}`;
}

/** "just now", "4m ago", "in 2h", "3d ago"; the day itself from 60 days. */
export function ago(at: At, now = Date.now()): string {
  const t = toMs(at);
  if (t === null) return "";
  const s = Math.round((now - t) / 1000), a = Math.abs(s);
  if (a < 60) return "just now";
  if (a >= 86400 * 60) return day(at, now);
  const text = a < 3600 ? `${Math.floor(a / 60)}m` : a < 86400 ? `${Math.floor(a / 3600)}h` : `${Math.floor(a / 86400)}d`;
  return s < 0 ? `in ${text}` : `${text} ago`;
}

/** "1 bucket", "3 buckets"; `many` for a word that takes more than an s. */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "1 table", "1,240 tables": as `plural`, with commas in a long number. */
export const counted = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "Showing 26 to 50 of 1,240", under a list. The caller adds the full stop and what else its line says. */
export const rowsShown = (from: number, to: number, of: number): string => `Showing ${[from, to].map((n) => n.toLocaleString("en-US")).join(" to ")} of ${of.toLocaleString("en-US")}`;

/** "A, B and C". */
export const listed = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** Dollars as on a bill: "$1,234.50", "-$1.60"; `unknown` for what is not known, never a zero. `digits`: behind the dot. `whole`: none for a whole
 *  amount, "$50". `change`: a difference, always with its sign, "+$18.50" and "−$1.60". Other currencies: `money` in lib/month-report.ts. */
export function dollars(v: number | null | undefined, { digits = 2, whole = false, change = false, unknown = "—" }: { digits?: number; whole?: boolean; change?: boolean; unknown?: string } = {}): string {
  if (v === null || v === undefined) return unknown;
  const size = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: whole && Number.isInteger(v) ? 0 : digits, maximumFractionDigits: digits });
  if (change) return `${v < 0 ? "−" : "+"}$${size}`;
  // What rounds to nothing has no sign: "$0.00", never "-$0.00".
  return `${v < 0 && Number(size.replace(/,/g, "")) ? "-$" : "$"}${size}`;
}
