import { LEDGER } from "@/lib/ledger";
import type { Choices, Each } from "@/pages/setup/choices/state";

// The two things Ledger can do, and its level for them, which is what the server keeps and the setup file is made for.

/** Whether it reads costs, and whether it warns with a budget. */
export interface Wants { costs: boolean; budget: boolean }
/** What a level stands for. */
export const wantsOf = (level?: string | null): Wants => ({ costs: level === "look" || level === "both", budget: level === "budget" || level === "both" });
/** "" while nothing is ticked. */
export const levelOf = ({ costs, budget }: Wants) => (costs && budget ? "both" : costs ? "look" : budget ? "budget" : "");

/** The budget that is still to be chosen or confirmed: Ledger with budget warnings, and not on yet. */
export function budgetIn(c: Pick<Choices, "tools" | "each">): NonNullable<Each["budget"]> | null {
  const e = c.tools.includes(LEDGER) ? c.each[LEDGER] : undefined;
  return e && !e.on && wantsOf(e.level).budget ? e.budget ?? { amount: "", emails: [] } : null;
}
