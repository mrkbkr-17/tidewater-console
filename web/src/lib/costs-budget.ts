import { eachIn, obj as o, type Obj } from "@/lib/shape";
import { dayName, monthName, usd, type Money, type ReadHow } from "@/lib/costs";
import { text } from "@/lib/page-shape";
import type { PageCard } from "@/lib/plugins";

// What a newer Costs tool adds to its answers (contract costs-1): the early warning of the monthly budget with the card behind it, and the page
// "by-itself" with the yes to a raised limit. An older tool sends none of it: every reader here then answers null, and the pages stay as they were.

const words = (v: unknown): string => (typeof v === "string" ? String(text(v) ?? "") : "");
const data = (answer: unknown) => o(o(answer).data);
/** An amount comes as text; what is no number is not known, never zero. */
const money = (v: unknown): Money => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v) ? v : null);
const pick = <T extends string>(v: unknown, all: readonly T[]): T | undefined => all.find((x) => x === v);

/** The choices of the early warning. */
export type Warn = "likely" | "spent";
/** All choices of the early warning, in the order the settings show them. */
export const WARNS: readonly Warn[] = ["likely", "spent"];

/** `by`: who expects it, AWS or the pace of the last 7 days. */
export interface MonthOver { expected: string; budget: string; by: "aws" | "days" }
/** The sentence when AWS expects the month to go over. Null when it is not AWS that expects it: then what the tool says stands. */
export const awsExpects = (over: MonthOver | null | undefined) => (over?.by === "aws" ? `AWS expects ${over.expected}. Your budget is ${over.budget}.` : null);
const monthOver = (v: unknown): MonthOver | null => {
  const m = o(v), expected = words(m.expected), budget = words(m.budget), by = pick(m.by, ["aws", "days"] as const);
  return expected && budget && by ? { expected, budget, by } : null;
};

/** The early warning of the monthly budget, as the Overview and Home draw it. */
export interface Early {
  state: string;
  /** What there is to warn of now; null: nothing, or somebody pressed Got it. */
  box: { id: string; title: string; words: string } | null;
  /** Why no early warning can come now. */
  stopped: string;
  home: PageCard | null;
  /** Whether this person may press Got it. */
  seen: boolean;
  /** The two amounts of a month over its budget; null from an older tool. */
  over: MonthOver | null;
}
/** The early warning out of the overview's answer; null for a tool that has none. */
export function readEarly(overview: unknown): Early | null {
  const e = o(data(overview).early_warning), box = o(e.box), home = o(e.home);
  if (typeof e.state !== "string") return null;
  return {
    state: e.state, stopped: words(e.stopped), seen: o(o(overview).may_press).seen === true, over: monthOver(e.month_over),
    box: typeof box.id === "string" && words(box.title) ? { id: box.id, title: words(box.title), words: words(box.words) } : null,
    home: words(home.label) && words(home.value) ? { label: words(home.label), value: words(home.value), context: words(home.line) || undefined,
      tone: home.tone === "attention" ? "attention" : undefined } : null,
  };
}

const ticked = (v: unknown): Warn[] => WARNS.filter((w) => Array.isArray(v) && v.includes(w));
/** The choices as saved, from the settings; null: this tool gives no early warning. */
export function readWarns(settings: unknown): Warn[] | null {
  const said = o(data(settings).values).early_warning;
  return Array.isArray(said) ? ticked(said) : null;
}

/** One day of the budget's line: what was spent by then, or what is expected. */
export interface BudgetPoint { day: string; spent: Money; guess: Money }
/** The card behind the monthly budget: where the month stands and what it adds up from. */
export interface Budget {
  state: string; budget: Money; title: string; words: string; likely: Money;
  /** Who worked out what is likely: AWS, or the pace of the last days. */
  by: "aws" | "days" | null;
  line: BudgetPoint[]; sum: { label: string; words: string; amount: Money }[];
}
/** The budget's card out of the tool's answer; null when there is none. */
export function readBudget(answer: unknown): Budget | null {
  const c = o(data(answer).card);
  if (typeof c.state !== "string") return null;
  return {
    state: c.state, budget: money(c.budget), title: words(c.title), words: words(c.words), likely: money(c.likely), by: pick(c.by, ["aws", "days"] as const) || null,
    line: eachIn(c.line, (p) => { const d = day(p.day); return d ? { day: d, spent: money(p.spent), guess: money(p.guess) } : null; }, 31),
    sum: eachIn(c.adds_up, (r) => (words(r.label) ? { label: words(r.label), words: words(r.words), amount: money(r.amount) } : null)),
  };
}

/** The states in which the month can be set against another amount than the saved one. In the others the tool's own words say why not. */
const SURE = ["none", "ok", "likely", "passed"];
/** What is said of the month against one amount; `passes` is the day it goes over. */
export interface Against { title: string; words: string; warn: boolean; passes: string | null }
/** The month against an amount, also while it is typed: the tool's own words for the saved one, the same sentences for any other. */
export function against(b: Budget, amount: Money): Against {
  const at = amount && SURE.includes(b.state) ? b.line.find((p) => (p.spent ?? p.guess ?? 0) > amount) : undefined, passes = at?.day ?? null;
  if ((amount || null) === (b.budget || null) || !SURE.includes(b.state)) return { title: b.title, words: b.words, warn: b.state === "likely" || b.state === "passed", passes };
  const whose = b.by === "days" ? "The pace of the last 7 days" : "AWS’s guess";
  if (!amount) return { title: "No budget yet.", words: b.likely !== null && b.line.length ? `${b.by === "days" ? `At the pace of the last 7 days ${monthName(b.line[0].day)} comes to` : `AWS’s guess for ${monthName(b.line[0].day)} is`} ${usd(b.likely)}. A round number a little above it is a good start.` : "", warn: false, passes: null };
  const over = b.likely !== null && b.likely > amount ? `The month will likely end ${usd(b.likely - amount)} over.` : "";
  if (at) return { title: at.spent !== null ? `Passed on ${dayName(at.day)}.` : `Likely passed around ${dayName(at.day)}.`, words: over, warn: true, passes };
  if (b.likely === null) return { title: "", words: "", warn: false, passes: null };
  if (over) return { title: "Likely passed.", words: over, warn: true, passes: null };
  return { title: "Likely to stay under.", words: `${whose} leaves ${usd(amount - b.likely)} to spare.`, warn: false, passes: null };
}

/** Where the button of the box on that page may lead. */
export type Opens = "daily" | "settings" | "connection";
/** One way to have the costs read, with what the person says yes to and the plan it sends. */
export interface ItselfChoice { key: ReadHow; label: string; text: string; chosen: boolean; title: string; says: string; button: string; plan: Obj }
export interface ItselfCard {
  title: string; note: string; cancel: string; choices: ItselfChoice[];
  /** The limit was raised above the yes: what was, what will be, what is paid. */
  raised: { words: string; figures: { amount: Money; label: string }[] } | null;
}
/** The page "by-itself": how the costs are read without anybody pressing. */
export interface Itself {
  /** The line under the title. */
  line: string;
  box: { kind: string; tone: "info" | "warning" | "error"; title: string; text: string; button: { label: string; opens: Opens } | null } | null;
  meter: { title: string; paid: Money; limit: Money; share: number; full: boolean; text: string } | null;
  /** Null for who may not say the yes. */
  card: ItselfCard | null;
}
/** That page out of the tool's answer; null when the answer is another screen. */
export function readItself(answer: unknown): Itself | null {
  const d = data(answer), box = o(d.box), button = o(box.button), meter = o(d.meter), card = o(d.card), raised = o(card.new_amount);
  if (o(answer).screen !== "by-itself" || typeof d.line !== "string") return null;
  const opens = pick(button.opens, ["daily", "settings", "connection"] as const);
  const choices = eachIn(card.choices, (c): ItselfChoice | null => {
    const key = pick(c.key, ["day", "week", "hand"] as const), plan = o(c.plan);
    // Only the two plans this card is for; any other is not sent from here.
    if (!key || !words(c.says) || (plan.action !== "daily" && plan.action !== "settings")) return null;
    return { key, label: `${words(c.label)}${c.suggested === true ? " (suggested)" : ""}`, text: words(c.text), chosen: c.chosen === true, title: words(c.says_title), says: words(c.says), button: words(c.button) || "Yes", plan };
  });
  return {
    line: words(d.line),
    box: words(box.title) ? { kind: words(box.kind), tone: pick(box.tone, ["info", "warning", "error"] as const) || "info", title: words(box.title), text: words(box.text),
      button: opens && words(button.label) ? { label: words(button.label), opens } : null } : null,
    meter: words(meter.title) ? { title: words(meter.title), paid: money(meter.paid), limit: money(meter.limit), share: money(meter.share) ?? 0, full: meter.full === true, text: words(meter.text) } : null,
    card: choices.length ? { title: words(card.title) || "Read the costs by itself?", note: words(card.note), cancel: words(card.cancel) || "Not now", choices,
      raised: words(raised.words) ? { words: words(raised.words), figures: eachIn(raised.figures, (f) => ({ amount: money(f.amount), label: words(f.label) }), 3) } : null } : null,
  };
}
