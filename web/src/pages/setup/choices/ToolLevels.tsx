import { useState } from "react";
import { LEDGER } from "@/lib/ledger";
import type { Answers, Level } from "@/lib/tool-page";
import { BudgetField, wrongIn, type Wrong } from "@/pages/setup/budget/Fields";
import { amountOf, dollars, emailsOf } from "@/pages/setup/budget/state";
import { levelOf, wantsOf } from "@/pages/setup/ledger/state";
import { L } from "@/pages/setup/ledger/words";
import { Fold, LevelCards, LevelTable } from "@/pages/setup/look";
import type { Fact } from "@/pages/setup/order/state";
import { AwsAllows } from "@/pages/tool-page/level-list";
import { LevelAsks } from "./LevelAsks";
import type { Budget } from "./state";
import { Tick } from "./Tick";
import { Y } from "./words";

// What one tool may do: its levels side by side, and a table of what each holds. It stands under a ticked tool on "What do you want to set up?" and
// on the page of a tool that is added later. The names, the lists and the costs are the tool's own.

/** What is chosen for one tool. */
export interface Pick { level: string; budget?: Budget; /** Only of a tool with the tick "Also let it make a warehouse". */ make?: boolean; /** To what its levels ask for. Only those of the picked level are sent (answersFor). */ answers?: Answers }
export type { Wrong };

/** Ledger, once it sends its two wants. An older one has one level, like any other tool. */
export const twoWants = (f: { id: string; levels?: { value: string }[] }) => f.id === LEDGER && !!f.levels?.some((l) => l.value === "look" || l.value === "budget");
/** What a tool starts with once it is ticked: the level its maker suggests. Ledger has none: it needs an answer. */
export const suggested = (f: Fact): Pick => ({ level: twoWants(f) ? "" : (f.levels.find((l) => l.suggested) ?? f.levels[0])?.value ?? "", ...(f.makes ? { make: false } : {}) });
/** What is wrong with the budget's amount and addresses; null: nothing. */
export function budgetWrong(id: string, p?: Pick): Wrong | null {
  if (id !== LEDGER || !p || !wantsOf(p.level).budget) return null;
  return wrongIn(p.budget?.amount ?? "", p.budget?.emails ?? []);
}
/** What was asked of Ledger, in one line. */
export const getText = (level?: string | null, budget?: Budget) => { const w = wantsOf(level), n = amountOf(budget?.amount ?? ""); return L.get(w.costs, w.budget, n ? dollars(n) : ""); };
/** The one sentence of a level. */
export const lineOf = (l: Pick2) => (l.list?.length && l.lead && !/, and:$/.test(l.lead) ? l.lead : l.text);
type Pick2 = { text: string; lead?: string; list?: unknown[] };
/** The question above a tool's levels. */
export const askOf = (f: { id: string; name: string; levels?: { value: string }[] }) => (twoWants(f) ? L.title : Y.ask(f.name));

interface Of { fact: Fact; now: Pick; set: (p: Pick) => void; busy?: boolean; wrong?: Wrong | null; /** What is wrong with the answers, by key. */ problems?: Record<string, string>; /** false: only what is wanted is asked, not the budget. */ boxes?: boolean }
const plain = (text: string) => text.replace(/\.$/, "");

/** What one tool may do, to choose from. */
export function ToolLevels(of: Of) { return twoWants(of.fact) ? <LedgerLevels {...of} /> : <Levels {...of} />; }

/** Every tool but Ledger with its two wants: pick one level. */
function Levels({ fact, now, set, busy, problems }: Of) {
  const all = fact.levels, at = all.findIndex((l) => l.value === now.level), level = all[at] as Level | undefined, lists = all.some((l) => l.list?.length);
  // A tool that sends no list for each level says what it can do once, for all of them.
  const rows = lists ? all.flatMap((l, n) => (l.list ?? []).map((x) => ({ name: plain(x.name), text: x.text, has: all.map((_, c) => c >= n) }))) : all.length === 1 ? fact.can.map((x) => ({ name: plain(x.title), text: x.text, has: [true] })) : [];
  const never = fact.never?.length ? fact.never.map((x) => ({ name: plain(x.name), text: x.text })) : fact.cant.map((x) => ({ name: plain(x.title), text: x.text }));
  const s3 = (fact.id === "s3" || fact.id === "buckets") && !!level && at === all.length - 1, cost = level?.cost ?? (s3 ? Y.s3.cost : "");
  return (
    <>
      <LevelCards name={`level-${fact.id}`} label={askOf(fact)} levels={all.map((l) => ({ value: l.value, title: l.title, text: lineOf(l), suggested: l.suggested && all.length > 1 }))} picked={[now.level]} onPick={(v) => set({ ...now, level: v })} busy={busy} />
      {level?.end && <p className="text-[14px] text-muted">{level.end}</p>}
      {fact.makes && <Tick id="make-tick" title={Y.make.title} text={Y.make.text} on={!!now.make} set={(make) => set({ ...now, make })} busy={busy} />}
      {!!level?.asks?.length && <LevelAsks key={level.value} tool={fact.id} asks={level.asks} now={now.answers} set={(answers) => set({ ...now, answers })} problems={problems} busy={busy} />}
      <LevelTable label={askOf(fact)} columns={all.map((l) => l.title)} rows={rows} never={never} picked={[at]} />
      {!lists && all.length > 1 && <Fold title={Y.can}><ul className="flex flex-col gap-1.5">{fact.can.map((x) => <li key={x.title}><b className="font-medium">{plain(x.title)}.</b> {x.text}</li>)}</ul></Fold>}
      {cost && <p className="text-[14px] text-muted">{cost}</p>}
      {!fact.aws?.length && level?.allows && !s3 && <p className="text-[14px] text-muted">{level.allows}</p>}
      {fact.aws?.length ? <AwsAllows aws={fact.aws} /> : s3 && <Fold title={Y.s3.more[0]}>{Y.s3.more[1]}</Fold>}
    </>
  );
}

const WANTS = ["costs", "budget"] as const;
/** Ledger: one or both of two things, and with budget warnings the amount and the addresses. The boxes start empty. */
function LedgerLevels({ fact, now, set, busy, wrong, boxes = true }: Of) {
  const [emails, setEmails] = useState(now.budget?.emails.join(", ") ?? "");   // as it is typed
  const has = fact.levels.map((l) => l.value), can = { costs: has.includes("look"), budget: has.includes("budget") && has.includes("both") }, all = WANTS.filter((k) => can[k]);
  const wants = wantsOf(now.level), budget = now.budget ?? { amount: "", emails: [] };
  const put = (level: string, b: Budget) => set({ level, ...(boxes && wantsOf(level).budget ? { budget: b } : {}) });
  return (
    <>
      <LevelCards several name="ledger" label={L.title} levels={all.map((k) => ({ value: k, title: L[k].title, text: L[k].text }))} picked={all.filter((k) => wants[k])} busy={busy}
        onPick={(k) => put(levelOf({ ...wants, [k]: !wants[k] }), budget)} />
      {boxes && wants.budget && <div className="flex flex-col gap-4">
        <BudgetField of="amount" id="ledger-amount" value={budget.amount} set={(amount) => put(now.level, { ...budget, amount })} busy={busy} error={wrong?.amount} />
        <BudgetField of="emails" id="ledger-emails" value={emails} set={(v) => { setEmails(v); put(now.level, { ...budget, emails: emailsOf(v) }); }} busy={busy} error={wrong?.emails} /></div>}
      <LevelTable label={L.title} columns={all.map((k) => L.columns[k])} picked={all.flatMap((k, n) => (wants[k] ? [n] : []))} never={L.nevers.map(([name, text]) => ({ name, text }))}
        rows={all.flatMap((k, n) => L[k].list.map(([name, text]) => ({ name: plain(name), text, has: all.map((_, c) => c === n) })))} />
      <p className="text-[14px] text-muted">{L.late}</p>
      <AwsAllows aws={[L.aws, ...(can.costs ? [L.awsCosts] : []), ...(can.budget ? [L.awsBudget] : [])]} />
    </>
  );
}
