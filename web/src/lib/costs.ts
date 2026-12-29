import { dollars, MONTHS } from "@/lib/format";

// What the Costs pages draw: one AWS account's spend, read from the Costs tool's answers (contract costs-1) by lib/costs-read.ts.

/** An amount in dollars; null when the tool does not know it. */
export type Money = number | null;
/** The ways the spend is split. */
export type Dim = "tool" | "project" | "owner";
export interface CostPart { name: string; amount: Money; tool?: string; none?: boolean }
/** One tool, project or owner. `none`: what has no tag. `open`: the address of what is behind it. */
export interface CostGroup { key: string; name: string; amount: Money; before: Money; none?: boolean; open?: string }
/** What is behind one of them: the same amount split the other ways, and what is not in use there. */
export interface CostOne { by: Partial<Record<Dim | "service", CostPart[]>>; idle: IdleThing[];
  /** As `not_shown` below, for this list. */
  idle_not_shown?: string }
export interface CostTool { key: string; name: string }
/** One line of a sum. */
export interface CostLine { label: string; sub?: string; amount: Money; tool?: string }
/** Something that is paid for and not used. */
export interface IdleThing {
  key: string; name: string; what?: string; why: string; tool: string; project?: string; owner?: string; month: Money; url?: string;
}
/** Overview's box Not in use, from the page Savings. `amount` null: it is not known, and `box` says why. `box`: an old list, or one that is not whole. `empty`: stands in place of
 *  a sum when nothing was found, or nothing has looked yet. `tab`: the key of the tab it leads to. The words are the tool's. */
export interface Unused {
  amount: Money; count: number; text: string; first: IdleThing[]; not_shown: string; box: { title: string; text: string } | null; empty: { title: string; text: string } | null; tab: string;
}
/** How often the costs are read: by themselves each day or week, or only when somebody presses. */
export type ReadHow = "day" | "week" | "hand";
/** `prices`: what each way of reading costs. */
export interface CostSettings { read: ReadHow; limit: Money; budget: Money; aws_idle: boolean; prices: Partial<Record<ReadHow, Money>> }
export interface CostChanges { rows: CostLine[]; smaller: Money; total: Money }
/** What has no tag, apart: what can still get one, and what never can. */
export interface CostUntagged { can: CostLine[]; never: CostLine[] }
/** What Read again takes: the usual price, and the most it can cost (not known from an older tool); `words`: why it may not be pressed now. */
export interface CostAgain { questions: Money; cost: Money; at_most_cost: Money; asked_today: boolean; may: boolean; words: string }
/** All that the Costs pages draw, put together from the tool's screens. */
export interface Costs {
  /** Without numbers: never asked, not ready at AWS yet, refused, the monthly limit reached, a reading cut short at the most it may cost, or
   *  anything else (a damaged file, not connected). */
  state: "ok" | "never" | "getting_ready" | "refused" | "limit" | "cut_short" | "other";
  /** How often the tool reads by itself, only while it names its next time; without it no page promises one. `daily_words`: its own line on that. */
  by_itself?: "day" | "week"; daily_words?: string;
  /** Nobody said yes yet to reading as often as the settings say. `daily_most`: the dollars a month an earlier yes named; null when there was none. */
  needs_yes: boolean; daily_most: Money;
  /** The limit was raised above that yes: `words` says so, and is the end of `daily_words` too; `read` is what the card then opens with. */
  new_yes?: { read: "day" | "week"; words: string };
  /** The tool's own words on why there is nothing newer. */
  note?: string;
  example: boolean; read_at?: string; counted_to?: string; from: string; to: string; before_from?: string; before_to?: string;
  so_far: Money; before: Money; usual_day: Money;
  likely: Money; guess: { amount: Money; from?: string; to?: string; missing: string[] };
  /** Whether AWS splits by the tag; `tags_since`: the first month it does. */
  tags: Record<"project" | "owner", boolean>; tags_since?: string;
  tools: CostTool[]; groups: Record<Dim, CostGroup[]>;
  biggest?: { tool: string; project?: string; amount: Money };
  /** What has no project tag, and how much of it a tag would fix. */
  untagged: { amount: Money; fixable: Money };
  days: { day: string; parts?: Record<string, Money> }[];
  months: { month: string; parts?: Record<string, Money>; tagged?: Money; guess?: Money }[];
  /** `idle_sum`: of the known amounts; `idle_unknown`: how many have none; `idle_words`: who could not be asked, and why. */
  idle: IdleThing[]; idle_sum: Money; idle_unknown: number; idle_words: string[]; asked_aws: boolean;
  /** Who did look for things not in use, by key; empty: nobody has. */
  looked: string[]; hidden: number;
  /** The tool's own line on the regions AWS's list is of. */
  asked_about?: string;
  /** The tool's words when things of tools this person may not open are left out of the list and the sum. `asked_about` ends with them too. Then no
   *  page says that nothing is unused, or that nothing was checked. */
  not_shown?: string;
  /** The console's own sentence when tools' lists came without its key: a tool, or Costs, is on another machine without https. */
  without_key?: string;
  settings: CostSettings;
  /** What this person may press, by the name of its plan. The tool refuses the rest; the page leaves those buttons out. */
  may: Record<"ask" | "hide" | "unhide" | "settings" | "daily", boolean>;
}

/** The pages, by the last part of their address. An older tool has no tab for "changed". */
export const VIEWS = ["overview", "where", "changed", "idle", "savings", "budgets"] as const;
export type View = (typeof VIEWS)[number];

const parts = (day: string) => day.split("-").map(Number) as [number, number, number];
/** "December" of "2026-12-22" or "2026-12". */
export const monthName = (day: string) => MONTHS[parts(day)[1] - 1] || "";
/** "Dec" of "2026-12-22". */
export const shortMonth = (day: string) => monthName(day).slice(0, 3);
/** "Dec 22" of "2026-12-22". */
export const dayName = (day: string) => `${shortMonth(day)} ${parts(day)[2]}`;
/** "Dec 1 to 22"; one day is "Dec 1". */
export const range = (from: string, to: string) => (from >= to ? dayName(to) : `${dayName(from)} to ${from.slice(0, 7) === to.slice(0, 7) ? parts(to)[2] : dayName(to)}`);

/** Dollars as on the bill: "$1,234.50"; a dash when it is not known. */
export const usd = (v: Money | undefined, digits = 2): string => dollars(v, { digits });
/** A small price in words: "5 cents", "$1.55". What rounds to 100 cents is "$1.00". */
export function cents(v: Money | undefined): string {
  if (v === null || v === undefined || v >= 1) return usd(v);
  const n = Math.round(v * 100);
  return n === 100 ? usd(1) : `${n} ${n === 1 ? "cent" : "cents"}`;
}
/** A change: "+$18.50", "−$1.60". */
export const plus = (v: Money) => dollars(v, { change: true });
/** The difference of two amounts; not known when either is not. */
export const less = (a: Money, b: Money): Money => (a === null || b === null ? null : a - b);
/** The sum of what is known; null when nothing is. */
export const total = (all: Money[]): Money => { const k = all.filter((v): v is number => v !== null); return k.length || !all.length ? k.reduce((t, v) => t + v, 0) : null; };
/** A change worth amber: more than $5 and more than a fifth. */
export const jumped = (a: Money, b: Money) => a !== null && b !== null && a - b > 5 && a - b > b * 0.2;

/** "today at 6:10 AM", or "Dec 23 at 6:10 AM", in the person's own zone. */
export function readWords(iso: string, now = new Date()): string | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${isToday(iso, now) ? "today" : at.toLocaleDateString("en-US", { month: "short", day: "numeric" })} at ${time}`;
}
const isToday = (iso: string | undefined, now = new Date()) => !!iso && new Date(iso).toDateString() === now.toDateString();
