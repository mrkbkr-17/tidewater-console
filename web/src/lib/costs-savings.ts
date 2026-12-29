import { obj as o } from "@/lib/shape";
import type { Money } from "@/lib/costs";
import { costsSavingsShape } from "@/lib/page-shape";

// Two pages of the Costs tool (contract costs-1): Savings, all that the tools found in one list, and Budgets, one for
// each project. Each may have thousands of rows, so the tool searches, narrows and cuts them into pages. The words are the tool's.

/** The first page of each, as its tab opens it. */
export const SAVINGS = "/v1/pages/savings", BUDGETS = "/v1/pages/budgets";

type Body = Record<string, unknown>;
interface Foot { count: number | null; size: number; skip: number; previous: number | null; next: number | null }
/** One button above a list that shows only some of its rows. */
export interface Filter { key: string; label: string; count: number | null }
export type PillTone = "ok" | "warn" | "neutral";
/** `plan`: what the button sends, ready made by the tool. */
export interface Press { label: string; plan: Body }
/** A button that leads to an address of another tool (blocks/costs-go.tsx). */
export interface ToolGo { label: string; tool: string; open: string }
export interface SavingLink { label: string; url: string; new_tab: boolean }
/** One thing that could cost less. */
export interface SavingRow {
  id: string; name: string; what: string; why: string; small: string; pill: { tone: PillTone; label: string } | null; amount: Money;
  /** "$38.20 to $56.40", in place of `amount`, which is the lower one and counts in the sums. */
  amount_words: string | null;
  /** The address of its card. */
  open: string | null; link: SavingLink | null; /** In place of `link`, with a small link under it: a warehouse that could pause. */ go: ToolGo | null; more: ToolGo | null; bring: Press | null;
}
export interface SavingsPage extends Foot {
  under: string; box: { title: string; text: string; pill: string; button: { label: string; does: string } | null } | null; left_out: { title: string; text: string; button: { label: string; does: string } | null }[];
  tiles: { key: string; label: string; amount: Money; unit: string; text: string }[];
  search: string; tools: { key: string; label: string }[]; filters: Filter[]; heads: { what: string; why: string; pill: string; amount: string };
  rows: SavingRow[]; empty: { title: string; text: string; button: { label: string; does: string } | null } | null; notes: string[];
}
export interface SavingChoice {
  key: string; label: string; title: string; button: string; note: string; chosen: string | null;
  options: { key: string; label: string; text: string; suggested: boolean; plan: Body }[];
}
/** The card of one such thing: the facts, and what can be done about it. */
export interface Saving {
  title: string; small: string; facts: { label: string; text: string }[]; parts: { title: string; lines: string[] }[]; help: string;
  choices: SavingChoice[]; link: SavingLink | null; go: ToolGo | null; more: ToolGo | null; bring: Press | null;
}

export type BudgetState = "passed" | "likely" | "ok" | "not_known" | "none";
/** A project with its budget, and all that its card needs. */
export interface BudgetLine {
  name: string; state: BudgetState; label: string; budget: Money; spent: Money; likely: Money; words: string;
  last_month: Money; suggest: { amount: number; words: string }[]; help: string;
}
export interface BudgetsPage extends Foot {
  /** With `rows` null: why there is no list. */
  title: string; words: string; missing: string[]; rows: BudgetLine[] | null;
  /** For a box above the page when nothing newer has come. */
  old: { title: string; words: string; pill: string; again: boolean; connection: boolean } | null;
  warnings: { id: string; title: string; words: string; row: BudgetLine }[]; more_words: string;
  tiles: { whole: { label: string; likely: Money; budget: Money; words: string }; with: CountTile; over: CountTile } | null;
  empty: { title: string; words: string; button: string | null; row: BudgetLine | null } | null;
  nothing: { title: string; words: string } | null;
  filters: Filter[]; column: string; last_month: string | null; untagged: string; not_here: string; readers: string; note: string;
  /** Only an admin sets a budget. */
  may: boolean;
}
export interface CountTile { label: string; count: number | null; of: number | null; words: string }


/** Null when it is no such page. */
export const readSavings = (answer: unknown) => (costsSavingsShape.savings(o(answer).data) ?? null) as SavingsPage | null;
/** That card out of the tool's answer; null when it is none. */
export const readSaving = (answer: unknown) => (costsSavingsShape.saving(o(answer).data) ?? null) as Saving | null;
/** The page Budgets out of the tool's answer; null when it is none. Who may set one is said beside the page, not in it. */
export function readBudgets(answer: unknown): BudgetsPage | null {
  const page = costsSavingsShape.budgets(o(answer).data) as Omit<BudgetsPage, "may"> | undefined;
  return page ? { ...page, may: o(o(answer).may_press).budget === true } : null;
}

/** How the month goes against an amount that is only typed; exactly on it is still within it, as the tool counts. */
export function monthAgainst(row: Pick<BudgetLine, "spent" | "likely">, amount: number): { how: "over" | "likely" | "under"; by: number } | null {
  if (row.spent !== null && row.spent > amount) return { how: "over", by: row.spent - amount };
  if (row.likely === null) return null;
  return row.likely > amount ? { how: "likely", by: row.likely - amount } : { how: "under", by: amount - row.likely };
}
