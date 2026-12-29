import { LEDGER_NAME } from "@/lib/ledger";
import { useState, type ReactNode } from "react";
import { BudgetChart } from "@/components/blocks/costs-budget-chart";
import { Bar, Heading, Line, Note, option, input, tick, withFields, failedTone } from "@/components/blocks/costs-cards";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { ApiError } from "@/lib/api";
import { usd, type Costs, type Money, type ReadHow } from "@/lib/costs";
import { against, readBudget, WARNS, type Itself, type ItselfCard, type Warn } from "@/lib/costs-budget";
import { readTyped } from "@/lib/numbers";
import { usePressing } from "@/lib/once";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// "Monthly budget" and "Reading by itself": the box above the figures, the bar "x of y", and the two cards
// behind them. The tool's words are shown as they come.

const BOX = { info: "bg-info-soft", warning: "border-warn/40 bg-warn-soft", error: "border-crit/40 bg-crit-soft" };
const HEAD = { info: "", warning: "text-warn", error: "text-crit" };
/** One thing to know, with what to do about it. */
export function ToneBox({ tone, title, children, buttons, testId }: { tone: keyof typeof BOX; title: string; children: ReactNode; buttons?: ReactNode; testId?: string }) {
  return (
    <Card className={cn("flex flex-wrap items-center gap-x-5 gap-y-3", BOX[tone])} data-testid={testId}>
      <div className="min-w-0 flex-[1_1_340px]"><b className={cn("mb-0.5 block text-[15px] font-semibold", HEAD[tone])}>{title}</b>{children}</div>
      {buttons && <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-auto">{buttons}</div>}
    </Card>
  );
}

/** How much of an amount is used, with one line under it. */
export function UsedBar({ meter }: { meter: NonNullable<Itself["meter"]> }) {
  return (
    <Card data-testid="costs-paid">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="card-label">{meter.title}</h2>
        <span className="font-mono text-[12.5px]">{usd(meter.paid)} of {usd(meter.limit)}</span>
      </div>
      <Bar value={meter.share} of={100} color={meter.full ? "rgb(var(--warn-solid))" : "rgb(var(--cat-1))"} />
      <p className="mt-2 text-[12.5px] text-muted">{meter.text}</p>
    </Card>
  );
}

const CHOICES: Record<Warn, [string, string]> = {
  likely: ["When the month will likely go over (suggested)", "Goes by AWS’s guess, so it comes days before. Not in the first 5 days of a month, when the guess still jumps."],
  spent: ["When 80% of it is spent", "Simple, and it comes late or early depending on the month."],
};

/** What was typed as a budget: empty or 0 is none. */
function typed(words: string): { value: Money } | { problem: string } {
  const bare = words.trim().replace(/^\$\s*/, "");
  if (!bare) return { value: null };
  const n = readTyped(bare);
  return "problem" in n ? n : n.value < 0 ? { problem: "enter 0 or more" } : { value: n.value || null };
}

/** The month against the budget, and for an admin the budget itself. */
export function BudgetCard({ plugin, budget, warns, may, save, close }: {
  plugin: string; budget: Money; warns: Warn[]; may: boolean; save: (values: Record<string, unknown>) => Promise<unknown>; close: () => void;
}) {
  const page = useScreen(plugin, "/v1/pages/budget");
  const shown = page.data ? readBudget(page.data.answer) : null;
  const [amount, setAmount] = useState(budget ? String(budget) : "");
  const [on, setOn] = useState<Warn[]>(warns);
  const [wrong, setWrong] = useState("");
  const { busy: going, problem, setProblem, press } = usePressing(), failed = problem ? withFields(problem, "The budget could not be saved.") : null;
  const now = typed(amount), live = "value" in now ? now.value : budget, how = shown && against(shown, live);
  const send = () => {
    setProblem(null);
    setWrong("problem" in now ? now.problem : "");
    if ("problem" in now) return document.getElementById("costs-month-budget")?.focus();
    const values = { ...(now.value !== (budget || null) ? { budget: now.value === null ? null : String(now.value) } : {}),
      ...(WARNS.some((w) => on.includes(w) !== warns.includes(w)) ? { early_warning: WARNS.filter((w) => on.includes(w)) } : {}) };
    if (!Object.keys(values).length) return close();
    return press(() => save(values).catch((e) => {
      if (e instanceof ApiError && typeof e.fields.budget === "string") setWrong(e.fields.budget);
      throw e;
    }));
  };
  return (
    <Sheet open onOpenChange={(open) => { if (!open) close(); }} title="Monthly budget" footer={(
      <ButtonRow end phone="even">
        <Button onClick={close}>{may ? "Cancel" : "Close"}</Button>
        {may && <Button variant="primary" disabled={going} aria-busy={going || undefined} onClick={() => void send()}>{going && <Spinner />}Save</Button>}
      </ButtonRow>
    )}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (may && !going) void send(); }}>
        {failed && <Problem error={failed} tone={failedTone(failed)} />}
        {page.error ? <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /> : !page.data ? <Waiting what="the month" tool={LEDGER_NAME} />
          : !shown || !how ? <p className="text-muted">There are no numbers to draw yet.</p> : (
            <div>
              {(how.title || how.words) && <p className="mb-2" aria-live="polite">{how.title && <b className={cn("font-semibold", how.warn && "text-warn")}>{how.title}</b>} {how.words}</p>}
              <BudgetChart line={shown.line} budget={live} passes={how.passes} guess={shown.by === "aws" ? "AWS’s guess" : undefined} />
            </div>
          )}
        {may ? (
          <>
            <div>
              <label htmlFor="costs-month-budget" className="mb-1.5 block font-medium">Your budget for a month, in dollars</label>
              <input id="costs-month-budget" value={amount} onChange={(e) => { setAmount(e.target.value); setWrong(""); }} inputMode="decimal" maxLength={20} autoComplete="off" placeholder="None"
                aria-invalid={!!wrong || undefined} aria-describedby="costs-month-budget-help" className={cn(input, wrong ? "border-crit" : "border-line")} />
              <p id="costs-month-budget-help" className="mt-1.5 text-[12.5px] text-muted">{wrong && <span className="block text-crit">{wrong}</span>}Only a line to compare with. Going over it stops nothing and blocks no one. Leave it empty for none.</p>
            </div>
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="mb-1.5 font-medium">Give me an early warning</legend>
              {WARNS.map((w) => (
                <label key={w} className={cn(option, on.includes(w) ? "border-accent bg-accent-soft" : "border-line hover:border-accent")}>
                  <input type="checkbox" className={tick} checked={on.includes(w)} onChange={(e) => setOn(e.target.checked ? [...on, w] : on.filter((x) => x !== w))} />
                  <span><span className="font-medium">{CHOICES[w][0]}</span><span className="block text-[12.5px] text-muted">{CHOICES[w][1]}</span></span>
                </label>
              ))}
            </fieldset>
            <Note>The warning shows on this page and on Home, at most once a month for each choice. It costs nothing extra. It is as new as the last reading: with a reading every morning, at most a day late.</Note>
          </>
        ) : null}
        {!!shown?.sum.length && (
          <div>
            <Heading>How it adds up</Heading>
            {shown.sum.map((r, i) => <Line key={i} label={r.label} sub={r.words || undefined} value={usd(r.amount)} strong={i > 0 && i === shown.sum.length - 1} />)}
          </div>
        )}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Sheet>
  );
}

/** In Settings: what the budget is, and the way to its own card. */
export const BudgetRow = ({ costs, warns, open }: { costs: Costs; warns: Warn[]; open: () => void }) => (
  <div className="flex items-center justify-between gap-3">
    <span><span className="block font-medium">Monthly budget</span>
      <span className="block text-[12.5px] text-muted">{costs.settings.budget ? `${usd(costs.settings.budget, costs.settings.budget % 1 ? 2 : 0)}, ${warns.length ? "with an early warning" : "no early warning"}` : "None"}</span></span>
    <Button type="button" size="sm" aria-label="Change the monthly budget" onClick={open}>Change</Button>
  </div>
);

/** The one yes to reading with nobody pressing, also to a raised limit. Each choice brings its own words and its own plan, with the amount in it. */
export function ItselfYes({ card, start, yes, reread, close }: { card: ItselfCard; start?: ReadHow; yes: (plan: Record<string, unknown>) => Promise<unknown>; reread: () => Promise<unknown>; close: () => void }) {
  const [key, setKey] = useState<ReadHow | undefined>(start);
  const { busy: going, problem, setProblem, press } = usePressing(), failed = problem ? withFields(problem, "This could not be saved.") : null;
  const now = card.choices.find((c) => c.key === key) || card.choices.find((c) => c.chosen) || card.choices[0];
  const say = () => void press(() => yes(now.plan).catch(async (e) => {
    setProblem(e);
    await reread();   // the limit may be another one by now, and with it the amount in the plan
    throw e;
  }));
  return (
    <Sheet open onOpenChange={(open) => { if (!open) close(); }} title={card.title} footer={(
      <ButtonRow end phone="card">
        <Button onClick={close}>{card.cancel}</Button>
        <Button variant="primary" disabled={going} aria-busy={going || undefined} onClick={say}>{going && <Spinner />}{now.button}</Button>
      </ButtonRow>
    )}>
      <div className="flex flex-col gap-3.5">
        {failed && <Problem error={failed} tone={failedTone(failed)} />}
        {card.raised && (
          <>
            <p>{card.raised.words}</p>
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {card.raised.figures.map((f, i) => <div key={i}><b className="readout block text-[20px] font-medium sm:text-[24px]">{usd(f.amount)}</b><span className="text-caption text-muted">{f.label}</span></div>)}
            </div>
          </>
        )}
        <div role="radiogroup" aria-label="How often to read the costs" className="flex flex-col gap-2">
          {card.choices.map((c) => (
            <label key={c.key} className={cn(option, c === now ? "border-accent bg-accent-soft" : "border-line hover:border-accent")}>
              <input type="radio" name="costs-itself" className={tick} checked={c === now} onChange={() => { setKey(c.key); setProblem(null); }} />
              <span><span className="font-medium">{c.label}</span><span className="block text-[12.5px] text-muted">{c.text}</span></span>
            </label>
          ))}
        </div>
        <div className="rounded-control border border-line bg-panel-2/50 px-3.5 py-3" aria-live="polite"><span className="card-label mb-1 block">{now.title}</span>{now.says}</div>
        {card.note && <p className="text-caption text-muted">{card.note}</p>}
      </div>
    </Sheet>
  );
}
