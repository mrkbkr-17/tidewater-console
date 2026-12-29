import { LEDGER_NAME } from "@/lib/ledger";
import { dayName, monthName, range, usd } from "@/lib/costs";
import { readEarly } from "@/lib/costs-budget";
import { readCosts, readUnused } from "@/lib/costs-read";
import type { PageCard, PageDoc, PageHero } from "@/lib/plugins";

// Home's card for Costs: the Costs tool answers in its own contract, so its card is put together here, by the same reader as the Costs
// pages: this month so far, and how many things need a look, which is the number of "Not in use" there.

/** The second of the tool's screens the card needs: the overview says how many things there are, only this one whether anybody looked. */
export const IDLE_SCREEN = "/v1/pages/idle";
const LABEL = "This month so far";

/** What Home draws for Costs. `idle`: that screen's answer; `idleFailed`: it could not be read. `trouble`: why the overview kept here could not be
 *  read again just now. */
export function costsHome(overview: unknown, idle: unknown, { idleFailed = false, trouble = "", now = new Date() } = {}): PageDoc | undefined {
  const costs = readCosts(overview, idle, undefined);
  if (!costs) return undefined;
  const hero = (h: PageHero): PageDoc => ({ kind: "costs", title: "", hero: h });
  const none = (tone: PageHero["tone"], line: string) => hero({ label: LABEL, value: "—", tone, line: [line, trouble].filter(Boolean).join(" ") });
  if (costs.state === "never") return none("idle", costs.may.ask ? `The costs have not been read yet. Open ${LEDGER_NAME} and press “Read the costs”.`
    : `The costs have not been read yet. Open ${LEDGER_NAME} to see why.`);
  if (costs.state === "getting_ready") return none("idle", "AWS is getting your numbers ready. It needs about a day the first time.");
  if (costs.state !== "ok") return none("attention", costs.note || "The tool has no numbers yet.");

  // A tool with Savings says it all on its overview.
  const unused = readUnused(overview), count = unused ? unused.count : costs.idle.length;
  const known = unused ? unused.amount !== null && (count > 0 || costs.looked.length > 0) : idle !== undefined && (count > 0 || costs.looked.length > 0);
  const things: PageCard = {
    label: count === 1 ? "Thing that needs a look" : "Things that need a look", value: known ? count : "—", tone: count ? "attention" : undefined,
    context: count ? "You pay for them and nothing uses them." : unused ? unused.empty?.title || unused.box?.title : costs.not_shown ? costs.not_shown : known ? "Nothing found that you pay for and don’t use."
      : idle !== undefined ? "Nothing has been checked yet." : idleFailed ? "Could not be read just now." : "Loading…",
  };
  if (count === 1) things.context = "You pay for it and nothing uses it.";
  // How the month goes against the budget, in the tool's words; an older tool sends none.
  const budget = readEarly(overview)?.home;
  // In a month's first days, or after readings that failed, the last numbers are an earlier month's: never called this month's.
  const current = costs.to.slice(0, 7) === now.toISOString().slice(0, 7);
  // The tool's read_at is its last try, also a failed one, so an older amount is dated by the last day in it.
  const old = costs.note || trouble ? `The amount is an older one, counted up to ${dayName(costs.to)}.` : "";
  const line = [costs.note, trouble, old].filter(Boolean).join(" ") || (current ? undefined : "There are no numbers for this month yet.");
  return hero({ label: current ? LABEL : `Costs in ${monthName(costs.to)}`, window: range(costs.from, costs.to), value: usd(costs.so_far),
    tone: costs.note || trouble || count || budget?.tone ? "attention" : "ok", line, tiles: budget ? [budget, things] : [things] });
}
