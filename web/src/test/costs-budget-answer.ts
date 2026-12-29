import { costsAnswer, type State } from "./costs-answer";

// What a newer Costs tool adds, in the shapes and words of its own examples (kept with that tool's code: overview*, budget*,
// by-itself*): the early warning, the card "Monthly budget" and reading by itself.

type Obj = Record<string, unknown>;
const two = (n: number) => String(n).padStart(2, "0");
const HOME = { label: "Budget", value: "Likely over by $68", line: "AWS's guess is $668 of your $600.", tone: "attention" };
export const EARLY = {
  likely: { state: "likely", passes: "2026-12-29", stopped: "", home: HOME, box: { id: "budget-2026-12-likely-9d", kind: "likely", title: "This month will likely go over your budget", words: "AWS's guess is $668, $68 more than your $600. At this pace you pass it around Dec 29." } },
  ok: { state: "ok", passes: null, box: null, stopped: "", home: { label: "Budget", value: "Likely to stay under", line: "AWS's guess is $668 of your $700.", tone: "ok" } },
  none: { state: "none", passes: null, box: null, stopped: "", home: { label: "Budget", value: "None", line: "Set one in Ledger to get an early warning.", tone: "idle" } },
  old: { state: "old", passes: null, box: null, stopped: "No early warning can come until this is fixed.", home: { label: "Budget", value: "Not known", line: "The numbers are old. No early warning can come until this is fixed.", tone: "attention" } },
};
export type EarlyState = keyof typeof EARLY;
const BUDGETS: Record<EarlyState, string | null> = { likely: "600.00", ok: "700.00", none: null, old: "600.00" };
const CARD: Record<EarlyState, Obj> = {
  likely: { title: "Likely passed around Dec 29.", words: "The month will likely end $68.05 over.", passes: "2026-12-29" },
  ok: { title: "Likely to stay under.", words: "AWS's guess leaves $31.95 to spare.", passes: null },
  none: { title: "No budget yet.", words: "AWS's guess for December is $668.05. A round number a little above it is a good start.", passes: null },
  old: { title: "", words: "The numbers stop at Dec 22 and the guess is old, so it is not shown.", passes: null },
};
const REFUSED = { state: "refused", words: "AWS said no: Tidewater is not allowed to read this account's costs yet. Whoever runs the AWS account has to allow it." };

/** The tool's answers on overview, settings and budget with an early warning in this state. */
export function budgetPages(early: EarlyState, state: State = "overview") {
  const old = early === "old", head = old ? REFUSED : {};
  const of = (screen: string) => { const a = costsAnswer(screen, state)!; return { ...a, ...head, may_press: { ...(a.may_press as Obj), seen: a.may_change } } as unknown as Obj & { data: Obj }; };
  const over = of("overview"), set = of("settings"), budget = BUDGETS[early];
  const line = Array.from({ length: 31 }, (_, i) => ({ day: `2026-12-${two(i + 1)}`, spent: i < 22 ? (474.1 * (i + 1) / 22).toFixed(2) : null, guess: i > 22 && !old ? (474.1 + 193.95 * (i - 22) / 8).toFixed(2) : null }));
  const sum = [{ label: "So far, Dec 1 to 22", amount: "474.10", words: "" }, ...(old ? [] : [{ label: "Dec 23", amount: null, words: "AWS has not counted this day yet, so it is in neither number." },
    { label: "AWS's guess for Dec 24 to 31", amount: "193.95", words: "" }, { label: "Likely for December", amount: "668.05", words: "" }])];
  return {
    overview: { ...over, data: { ...over.data, early_warning: EARLY[early] } },
    settings: { ...set, data: { ...set.data, values: { ...(set.data.values as Obj), budget, early_warning: ["likely"] } } },
    budget: { ...over, screen: "budget", data: { card: { ...CARD[early], state: early, budget, warn: ["likely"], spent: "474.10", likely: old ? null : "668.05", by: old ? null : "aws", stopped: EARLY[early].stopped, line, adds_up: sum } } },
  };
}

const says = (read: "day" | "week", most: string) => `Tidewater will read the costs ${read === "day" ? "every morning" : "once a week"} at 06:00 by its computer's clock. There it stops at ${most}.`;
const yesCard = (raised: boolean) => {
  const most = raised ? "5.00" : "3.00", button = (words: string) => (raised ? "Yes, at most $5.00" : words);
  return { title: "Read the costs by itself?", new_amount: raised ? { words: "You raised the limit. The yes until now was for less, so the new amount needs its own.",
    figures: [{ amount: "3.00", label: "at most until now" }, { amount: "5.00", label: "at most from now on" }, { amount: "0.07", label: "paid so far in December" }] } : null,
  choices: [{ key: "day", label: "Every morning", text: "About $1.55 a month.", suggested: true, chosen: true, says_title: "What you say yes to", says: says("day", most), button: button("Yes, every morning"), plan: { action: "daily", read: "day", most } },
    { key: "week", label: "Once a week", text: "About 25 cents a month.", suggested: false, chosen: false, says_title: "What you say yes to", says: says("week", most), button: button("Yes, once a week"), plan: { action: "daily", read: "week", most } },
    { key: "hand", label: "Only when I press Read again", text: "About 5 cents each time.", suggested: false, chosen: false, says_title: "What happens", says: "Nothing is read by itself.", button: "Only when I press", plan: { action: "settings", values: { read: "hand" } } }],
  note: raised ? "Not now changes nothing: it goes on as before and stops at $3.00." : "You can change this in Settings at any time.", cancel: "Not now" };
};
const meter = (more: Obj = {}) => ({ title: "Paid to AWS for reading, this month", paid: "0.07", limit: "3.00", stops_at: "3.00", share: 2, full: false, text: "5 cents each morning. At $3.00 it stops until next month.", ...more });
const LINE = "Last read by itself Dec 24 11:10 UTC. Next reading: Dec 25 06:00 UTC.";
const ITSELF = {
  on: { line: LINE, box: null, meter: meter(), card: yesCard(false) },
  new_yes: { line: LINE, box: { kind: "new_yes", tone: "info", title: "The higher limit needs your yes", text: "You raised the limit to $5.00 a month. Reading by itself still stops at $3.00, the amount you said yes to.", button: { label: "See the new amount", opens: "daily" } },
    meter: meter({ limit: "5.00", share: 1, text: "5 cents each morning. At $3.00 it stops, until the new yes." }), card: yesCard(true) },
  needs_yes: { line: "", box: { kind: "needs_yes", tone: "info", title: "Costs are not read by themselves yet", text: "Choose how often Tidewater may ask AWS. You see the price first.", button: { label: "Choose how often", opens: "daily" } }, meter: null, card: yesCard(false) },
  stopped: { line: "Next reading: Jan 1 06:00 UTC.", box: { kind: "stopped", tone: "warning", title: "Reading stopped at $3.00 for this month", text: "AWS was asked 300 paid questions. The last numbers stay, and it starts again on Jan 1.", button: { label: "Raise the limit", opens: "settings" } },
    meter: meter({ paid: "3.00", share: 100, full: true, text: "The stop is reached. Nothing more is asked before Jan 1." }), card: yesCard(false) },
  wrong: { line: "", box: { kind: "wrong", tone: "error", title: "AWS did not accept this computer", text: "Nothing has been read since Dec 24, four mornings ago, so these numbers are old. An admin can fix it under AWS connection.", button: { label: "Open AWS connection", opens: "connection" } }, meter: meter(), card: yesCard(false) },
  reader: { line: `${LINE} The limit is now $5.00 a month. Reading by itself still stops at $3.00 until an admin says yes to the new amount.`, box: null, meter: meter({ limit: "5.00" }), card: null },
};
export type ItselfState = keyof typeof ITSELF;
export const itselfPage = (state: ItselfState): Obj => ({ ...costsAnswer("overview")!, screen: "by-itself", data: ITSELF[state] });
