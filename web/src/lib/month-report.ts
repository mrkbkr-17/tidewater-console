import { ApiError, getJson } from "./api";
import { MONTHS } from "./format";
import { pageAs } from "./plugins";

// A tool's month in one report (contract section 4, "A month report"), in the one shape the server makes of every tool's answer.

/** An amount; null when it is not known. */
export type Amount = number | null;
export interface MonthRow { name: string; amount: Amount; before: Amount; change: Amount; /** What has no tag: always last. */ none?: boolean; at_least?: boolean }
/** The month divided one way: by service, by project, by owner or by day. */
export interface MonthSplit { key: string; label: string; head: string; rows: MonthRow[]; /** Not sent here, only counted. */ more: number; words: string; change_words: string; chart?: "days" }
/** A month as the server sends it, the same for every tool. */
export interface Month {
  month: string; months: string[]; before_month: string; finished: boolean; currency: string;
  amount: Amount; at_least: boolean; likely: Amount; before: Amount; change: Amount;
  /** What the change is against: the whole month before, its same days, or the whole month before with this month's likely end. */
  against: "month" | "same_days" | "likely";
  sentence: string; line: string; facts: string[]; missing: string[]; splits: MonthSplit[]; not_known: string[]; foot: string;
  none: { title: string; line: string; who: string; read: boolean } | null;
}

const ODD = "The tool sent a month the console cannot read.";
/** Seconds one month may take: a tool may read the cloud for it. */
const SECONDS = 660;

/** The page's address of its report, from any page as it came; null when it has none. */
export function monthSource(doc: unknown): string | null {
  const at = doc && typeof doc === "object" ? (doc as { month_report?: { source?: unknown } | null }).month_report : null;
  return at && typeof at === "object" && typeof at.source === "string" ? at.source : null;
}

/** The console's addresses of a report and its file, or null when the source is not one of the tool's own pages. */
export function monthApi(plugin: string, source: string): { report: string; file: string } | null {
  const report = pageAs(plugin, source, "month-report"), file = pageAs(plugin, source, "month-file");
  return report && file ? { report, file } : null;
}

/** Reads one month; without one, the month the tool begins with. `left`: the person moved on. */
export async function readMonth(url: string, month: string | null, left?: AbortSignal): Promise<Month> {
  const got = await getJson<Month>(month ? `${url}?month=${month}` : url, left, SECONDS);
  if (!got || typeof got.month !== "string" || !Array.isArray(got.months) || !Array.isArray(got.splits)) throw new ApiError(502, ODD);
  return got;
}

/** "December" of "2026-12"; anything else as it is. */
export const nameOf = (month: string) => MONTHS[Number(month.slice(5, 7)) - 1] || month;

/** "$1,234.50"; another currency with its own sign. Apart from `dollars` (lib/format.ts), which knows dollars only. */
export function money(v: number, currency = "USD"): string {
  const s = new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);
  return s === "-$0.00" ? "$0.00" : s;
}

/** The change in a sentence, under the total. */
export function changeWords(m: Month): string {
  if (m.sentence) return m.sentence;
  const prev = nameOf(m.before_month), usd = (v: number) => money(v, m.currency);
  const start = m.against === "likely" && m.likely !== null ? `${usd(m.likely)} is likely for all of ${nameOf(m.month)}` : "";
  if (m.change === null || m.before === null) {
    const why = m.before === null && !m.at_least && !m.missing.length ? `The change is not known: there are no figures for ${prev}.` : "The change is not known.";
    return start ? `${start}. ${why}` : why;
  }
  const than = m.against === "same_days" ? `on the same days of ${prev}` : `in ${prev}`;
  if (Math.abs(m.change) < 0.005) return start ? `${start}, the same as ${than}.` : `The same as ${than}.`;
  const words = `${usd(Math.abs(m.change))} ${m.change > 0 ? "more" : "less"} than ${than} (${usd(m.before)}).`;
  return start ? `${start}, ${words}` : words;
}
