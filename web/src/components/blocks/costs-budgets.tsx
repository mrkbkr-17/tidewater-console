import { LEDGER_NAME } from "@/lib/ledger";
import { useState } from "react";
import { ToneBox } from "@/components/blocks/costs-budget";
import { input, failedTone, roundWord } from "@/components/blocks/costs-cards";
import { Chips, ListFoot, OldBox, SearchBox, useAsked } from "@/components/blocks/costs-lists";
import { Facts, FiveColumns, known, NumberBox, Pill, usePress, type Pressing, type SendPlan } from "@/components/blocks/costs-press";
import { Blank } from "@/components/blocks/costs-view";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { ApiError } from "@/lib/api";
import { usd } from "@/lib/costs";
import { BUDGETS, monthAgainst, readBudgets, type BudgetLine, type BudgetState } from "@/lib/costs-savings";
import { readTyped } from "@/lib/numbers";
import { UNREADABLE } from "@/lib/page-shape";
import { cn } from "@/lib/utils";

// Budgets: each project with its monthly budget and how its month goes, the early warnings, and for an admin the
// card that sets a budget or takes it away. A budget only warns: nothing here stops anything in AWS.

const TONES: Record<BudgetState, "ok" | "warn" | "neutral"> = { passed: "warn", likely: "warn", ok: "ok", not_known: "neutral", none: "neutral" };

/** Dark is spent, light is likely by the end of the month, the line is the budget. The words under it say the same. */
function Meter({ row: { budget, spent, likely, state } }: { row: BudgetLine }) {
  if (budget === null || spent === null) return null;
  const whole = Math.max(budget, likely ?? spent, spent) * 1.05, at = (v: number) => `${whole > 0 ? (Math.max(0, v) / whole) * 100 : 0}%`, ink = TONES[state] === "warn" ? "bg-warn" : "bg-accent";
  return (
    <span aria-hidden className="relative mb-1.5 mt-1 block h-[9px] overflow-hidden rounded bg-panel-2">
      {likely !== null && <span className={cn("absolute inset-y-0 start-0 rounded opacity-30", ink)} style={{ width: at(likely) }} />}
      <span className={cn("absolute inset-y-0 start-0 rounded", ink)} style={{ width: at(spent) }} />
      <span className="absolute inset-y-0 w-0.5 bg-fg" style={{ insetInlineStart: at(budget) }} />
    </span>
  );
}

/** The tab Budgets: every project's budget against its month, and for an admin a card to set one. */
export function BudgetsView({ plugin, send, showTags, readAgain }: { plugin: string; send: SendPlan; showTags: () => void; readAgain: () => void }) {
  const asked = useAsked(plugin, BUDGETS), { page } = asked, list = page.data && readBudgets(page.data.answer);
  const [open, setOpen] = useState<BudgetLine | null>(null);
  const pressing = usePress(send), { going, press, told } = pressing;
  if (page.error) return <>{told}<ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /></>;
  if (!list) return list === null ? <Problem error={new Error(UNREADABLE)} /> : <Waiting what="the budgets" tool={LEDGER_NAME} />;
  const { old, tiles, empty, may } = list;
  const oldBox = <OldBox old={old} amber again={readAgain} testId="budgets-old" />;
  if (!list.rows) return <>{oldBox}<Blank title={list.title || "Nothing to show yet"} buttons={list.missing.length > 0 && <Button variant="primary" onClick={showTags}>Show me how</Button>}><p>{list.words}</p></Blank></>;
  return (
    <>
      {told}
      {oldBox}
      {list.warnings.map((w) => (
        <ToneBox key={w.id} tone="warning" title={w.title} testId="budgets-early" buttons={<>
          <Button variant="primary" onClick={() => setOpen(w.row)}>See the budget</Button>
          <Button disabled={!!going} onClick={() => press(w.id, "Got it", { action: "budget-seen", id: w.id })}>{going === w.id && <Spinner />}Got it</Button>
        </>}>{w.words}</ToneBox>
      ))}
      {list.more_words && <p><button type="button" className="touch-44 text-accent underline underline-offset-2 hover:no-underline" onClick={() => asked.setShow("over")}>{list.more_words}</button></p>}
      {tiles && (
        <div className="grid gap-2.5 md:grid-cols-3 md:gap-4" data-testid="budgets-boxes">
          <NumberBox label={tiles.whole.label} value={tiles.whole.likely === null ? "?" : usd(tiles.whole.likely)} small={tiles.whole.budget === null ? undefined : `of ${usd(tiles.whole.budget)}`}>{tiles.whole.words}</NumberBox>
          {[tiles.with, tiles.over].map((t) => <NumberBox key={t.label} label={t.label} value={t.count === null ? "?" : t.count.toLocaleString("en-US")} small={t.of === null ? undefined : `of ${t.of.toLocaleString("en-US")}`}>{t.words}</NumberBox>)}
        </div>
      )}
      {empty && <ToneBox tone="info" title={empty.title} testId="budgets-none" buttons={may && empty.button && empty.row && <Button variant="primary" onClick={() => setOpen(empty.row)}>{empty.button}</Button>}>{empty.words}</ToneBox>}
      <div className="flex"><SearchBox asked={asked} label="Search by project" /></div>
      <div className="flex flex-wrap gap-2"><Chips asked={asked} items={list.filters.map((f) => [f.key, f.label, f.count])} /></div>
      {!list.rows.length ? <Blank title={list.nothing?.title || "Nothing fits"} buttons={asked.narrowed && <Button onClick={asked.clear}>Show everything</Button>}><p>{list.nothing?.words}</p></Blank> : (
        <>
          <FiveColumns label="Budgets" heads={["Project", list.column, "", "Budget"]} waiting={page.isPlaceholderData} wide="lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_100px_100px_120px]"
            rows={list.rows.map((r) => ({
              key: r.name, what: <b className="font-semibold [overflow-wrap:anywhere]"><bdi>{r.name}</bdi></b>, why: <><Meter row={r} /><span className="block text-[13px] text-muted">{r.words}</span></>,
              mark: r.label && <Pill tone={TONES[r.state]}>{r.label}</Pill>, amount: r.budget === null ? "None" : usd(r.budget),
              act: may && <Button size="sm" aria-label={`${r.budget === null ? "Set a budget" : "Change"}, ${r.name}`} onClick={() => setOpen(r)}>{r.budget === null ? "Set a budget" : "Change"}</Button>,
            }))} />
          <ListFoot page={list} asked={asked} together="" />
        </>
      )}
      {[list.untagged, list.not_here].map((w) => w && <p key={w} className="text-[12.5px] text-muted">{w}</p>)}
      {open && <ProjectBudget row={open} old={!!old} month={list.last_month} pressing={pressing} close={() => setOpen(null)} />}
    </>
  );
}

const WRONG = "Type an amount in dollars, more than 0.";
/** What was typed: an amount, nothing yet, or why it is none. */
function typed(words: string): { value: number | null } | { problem: string } {
  const bare = words.trim().replace(/^\$\s*/, "");
  if (!bare) return { value: null };
  const n = readTyped(bare);
  if ("problem" in n) return n.problem.startsWith("write ") ? { problem: n.problem } : { problem: WRONG };
  return n.value >= 0.01 && n.value < 10_000_000 ? { value: Math.round(n.value * 100) / 100 } : { problem: WRONG };
}

/** The card "Budget for project": only an admin opens it. */
function ProjectBudget({ row, old, month, pressing: { going, press }, close }: { row: BudgetLine; old: boolean; month: string | null; pressing: Pressing; close: () => void }) {
  const [amount, setAmount] = useState(row.budget === null ? "" : String(row.budget));
  const [trouble, setTrouble] = useState<Error | null>(null);
  const [wrong, setWrong] = useState("");
  const now = typed(amount), problem = wrong || ("problem" in now ? now.problem : ""), value = "value" in now ? now.value : null, busy = !!going;
  const goes = value === null ? null : monthAgainst(row, value);
  const live = value === null ? row.suggest.length ? "Type an amount, or pick one above." : "Type an amount."
    : !goes ? old ? "The numbers are old, so it can’t say how this month goes." : "It is not known yet how this month goes."
    : goes.how === "over" ? `This month is over that already, by ${usd(goes.by)}. You get one early warning.`
    : goes.how === "likely" ? `This month will likely go over that, by ${usd(goes.by)}. You get one early warning.`
    : `This month will likely stay under that, with ${usd(goes.by)} to spare.`;
  const may = value !== null && value !== row.budget && !busy;
  const type = (words: string) => { setAmount(words); setWrong(""); setTrouble(null); };
  const send = (to: string | null) => press("budget", `Budget for project ${row.name}`, { action: "budget", name: row.name, amount: to }, { done: close, failed: (e, raw) => {
    const field = raw instanceof ApiError ? raw.fields.amount : undefined;
    if (typeof field === "string") setWrong(`${field[0]?.toUpperCase() ?? ""}${field.slice(1)}`); else setTrouble(e);
  } });
  return (
    <Sheet open whole onOpenChange={(is) => { if (!is) close(); }} title={`Budget for project ${row.name}`} footer={(
      <ButtonRow end phone="card">
        {row.budget !== null && <Button className="sm:me-auto" disabled={busy} onClick={() => send(null)}>Remove this budget</Button>}
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={!may} aria-busy={busy || undefined} onClick={() => send(String(value))}>{busy && <Spinner />}Save</Button>
      </ButtonRow>
    )}>
      <form className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); if (may) send(String(value)); }}>
        {trouble && <Problem error={trouble} tone={failedTone(trouble)} />}
        <Facts facts={[{ label: "So far this month", text: known(row.spent) }, { label: "Likely this month", text: known(row.likely) }, ...(month ? [{ label: month, text: known(row.last_month) }] : [])]} />
        {row.suggest.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {row.suggest.map((s) => (
              <button key={s.amount} type="button" aria-pressed={value === s.amount} onClick={() => type(String(s.amount))}
                className={roundWord(value === s.amount)}>{usd(s.amount)}{s.words && `, ${s.words}`}</button>
            ))}
          </div>
        )}
        <div>
          <label htmlFor="costs-project-budget" className="mb-1.5 block font-medium">Budget for a month, in dollars</label>
          <input id="costs-project-budget" value={amount} onChange={(e) => type(e.target.value)} inputMode="decimal" maxLength={20} autoComplete="off" aria-invalid={!!problem || undefined} aria-describedby="costs-project-budget-help"
            className={cn(input, "font-mono", problem ? "border-crit" : "border-line")} />
          <div id="costs-project-budget-help" className="mt-1.5 text-[13px] text-muted">
            <p aria-live="polite" className={problem ? "text-crit" : undefined}>{problem ? `${problem[0].toUpperCase()}${problem.slice(1)}` : live}</p>
            {row.help && <p className="mt-1">{row.help}</p>}
          </div>
        </div>
      </form>
    </Sheet>
  );
}
