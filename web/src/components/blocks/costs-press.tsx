import { useState, type ReactNode } from "react";
import { withFields, failedTone } from "@/components/blocks/costs-cards";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import type { Money } from "@/lib/costs";
import { usd } from "@/lib/costs";
import type { PillTone } from "@/lib/costs-savings";
import { useOnce } from "@/lib/once";
import { cn } from "@/lib/utils";

// What Costs' Savings and Budgets share: a press that is planned and made at once (it changes only what Costs shows, nothing in AWS), what the tool says
// after it with Undo beside it, the three boxes over the list, the marks and the list's own columns.

type Body = Record<string, unknown>;
/** Plans a change and makes it. Answers what the tool said and what takes it back; null when the plan card took over. */
export type SendPlan = (title: string, body: Body) => Promise<{ said: string | null; ok: boolean; undo: Body | null } | null>;

/** One press at a time for a whole page. Not `usePressing` alone: it also keeps what the tool said, and a card may say its own failure. `told`: what the tool said or what went wrong, with Undo, for the page to put on top. */
export function usePress(send: SendPlan) {
  const [going, setGoing] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<Error | null>(null);
  const [said, setSaid] = useState<{ text: string; undo: Body | null } | null>(null);
  const once = useOnce();
  /** `done`: after it went through. `failed`: where a card says itself what went wrong; without it the page does. */
  const press = (key: string, title: string, body: Body, { done, failed }: { done?: () => void; failed?: (e: Error, raw: unknown) => void } = {}) => once(async () => {
    setGoing(key);
    setTrouble(null);
    try {
      const went = await send(title, body);
      setSaid(went && { text: went.said || "Done.", undo: went.undo });
      done?.();
    } catch (e) {
      const why = withFields(e, "The change could not be made.");
      if (failed) return failed(why, e);
      setSaid(null);
      setTrouble(why);
    } finally {
      setGoing(null);
    }
  });
  const told = (
    <>
      {trouble && <Problem error={trouble} tone={failedTone(trouble)} details={trouble instanceof ApiError ? trouble.details : undefined} />}
      <div role="status" className="empty:hidden">
        {said && (
          <Card className="flex flex-wrap items-center justify-between gap-3 border-ok/40 bg-ok-soft" data-testid="costs-said">
            <span className="min-w-0 [overflow-wrap:anywhere]">{said.text}</span>
            {said.undo && <Button disabled={!!going} onClick={() => press("undo", "Undo", said.undo!)}>{going === "undo" && <Spinner />}Undo</Button>}
          </Card>
        )}
      </div>
    </>
  );
  return { going, press, told };
}
/** What `usePress` gives, for the cards that press too. */
export type Pressing = ReturnType<typeof usePress>;

/** One of the three boxes over the list; on a phone its number stands beside its name and the line under it is left out, as drawn. */
export function NumberBox({ label, value, small, children }: { label: string; value: string; small?: string; children?: ReactNode }) {
  return (
    <Card className="flex min-w-0 flex-col gap-0.5 max-md:flex-row max-md:items-center max-md:justify-between max-md:gap-3 max-md:py-2.5">
      <h2 className="card-label">{label}</h2>
      <span className="readout text-[22px] leading-tight max-md:text-end md:mt-1 md:text-[30px]"><b className="font-medium">{value}</b>{small && <small className="ms-1.5 whitespace-nowrap font-sans text-[13px] font-normal text-muted">{small}</small>}</span>
      <p className="text-[13px] text-muted max-md:hidden">{children}</p>
    </Card>
  );
}

const PILL: Record<PillTone, string> = { ok: "border-transparent bg-ok-soft text-ok", warn: "border-transparent bg-warn-soft text-warn", neutral: "border-line-2 bg-panel text-muted" };
/** A mark on a row, in the colour of its tone. Not the Catalog's Chip, which is square and has no line around it, nor Tag (costs-view.tsx), the taller one beside a title. */
export const Pill = ({ tone, children }: { tone: PillTone; children: ReactNode }) => (
  <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[12px] font-medium", PILL[tone])}>{children}</span>
);

/** One row of `FiveColumns`, column by column. */
export interface ListRow { key: string; what: ReactNode; why: ReactNode; mark: ReactNode; amount: ReactNode; act: ReactNode }
/** Five columns; on a phone the name and the amount, the reason under them, then the mark and the button. */
export function FiveColumns({ label, heads, rows, wide, waiting }: { label: string; heads: [what: string, why: string, mark: string, amount: string]; rows: ListRow[]; wide: string; waiting: boolean }) {
  const line = cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-[18px] py-3 lg:gap-x-3.5", wide);
  return (
    <Card className={cn("overflow-hidden p-0 sm:p-0", waiting && "opacity-60")} aria-busy={waiting || undefined}>
      <div role="table" aria-label={label}>
        <div role="row" className={cn(line, "text-[13px] font-medium text-muted max-lg:sr-only")}>
          {heads.map((h, i) => <span key={i} role="columnheader" className={i === 3 ? "text-end" : undefined}>{h}</span>)}
          <span role="columnheader"><span className="sr-only">Open or change</span></span>
        </div>
        {rows.map((r) => (
          <div key={r.key} role="row" className={cn(line, "border-t border-line max-lg:first-of-type:border-t-0")}>
            <div role="cell" className="min-w-0 max-lg:col-start-1 max-lg:row-start-1">{r.what}</div>
            <div role="cell" className="min-w-0 max-lg:col-span-2 max-lg:row-start-2">{r.why}</div>
            <div role="cell" className="max-lg:col-start-1 max-lg:row-start-3">{r.mark}</div>
            <div role="cell" className="whitespace-nowrap text-end font-mono text-[13px] max-lg:col-start-2 max-lg:row-start-1">{r.amount}</div>
            <div role="cell" className="text-end max-lg:col-start-2 max-lg:row-start-3">{r.act}</div>
          </div>
        ))}
      </div>
    </Card>
  );
}

/** Names and what they are, on a quiet ground, at the top of a card. */
export const Facts = ({ facts }: { facts: { label: string; text: string }[] }) => (
  <dl className="rounded-control bg-panel-2 px-3.5 py-3">
    {facts.map((f) => <div key={f.label} className="flex justify-between gap-3.5 py-0.5"><dt>{f.label}</dt><dd className="text-end tabular-nums [overflow-wrap:anywhere]">{f.text}</dd></div>)}
  </dl>
);
/** An amount, or that it is not known. */
export const known = (v: Money) => (v === null ? "Not known" : usd(v));
