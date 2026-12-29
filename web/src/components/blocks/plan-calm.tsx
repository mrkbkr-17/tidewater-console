import type { ReactNode } from "react";
import { inSentence } from "@/components/blocks/form-kit";
import { NO_PLAN, NoData } from "@/components/blocks/no-data";
import { CopyBox } from "@/components/ui/copy-box";
import { Folded } from "@/components/ui/folded";
import { SubHead } from "@/components/ui/heading";
import type { PlanAnswer } from "@/lib/plugins";

// The plan card of an answer with `good_to_know` (contract section 4, "A calmer plan"): what to know first, the rest
// in two closed rows. Everything is the tool's own words, never markup.

/** The notes that stand nowhere else on the card: not among the points and not under Technical details. */
export function notesLeft(a: PlanAnswer): string[] {
  const said = new Set([...(a.good_to_know || []), ...(a.details || [])].map((x) => x.trim()));
  return (a.notes || []).filter((n) => n.trim() && !said.has(n.trim()));
}

/** The label of the box for the name. "Bucket name" on the card makes it "Type the bucket's name to confirm": the name itself stands above. */
export function typeWords(a: PlanAnswer, need: string): string {
  const named = a.chosen?.find((c) => c.name);
  if (!named || named.value !== need) return `Type ${need} to confirm`;
  const label = inSentence(named.label);
  return label.endsWith(" name") ? `Type the ${label.slice(0, -5)}'s name to confirm` : `Type the ${label} to confirm`;
}

/** The body of the calmer plan card: what is changed and its cost, what is good to know, then the steps and the exact calls, closed at first. */
export function CalmPlan({ a, only, steps, full, technical, undo, nameBox }: {
  a: PlanAnswer; /** It is only shown, with nothing to confirm. */ only: boolean;
  steps: string[] | null; /** The tool's full text, "" for none. */ full: string; /** The exact calls. */ technical: string;
  undo?: string; nameBox: ReactNode;
}) {
  const named = a.chosen?.find((c) => c.name), chosen = (a.chosen || []).filter((c) => c !== named);
  const notes = notesLeft(a), warning = a.confirm_warning;
  return (
    <div className="flex flex-col gap-5 [overflow-wrap:anywhere]" data-testid="plan-calm">
      {a.lead && <p className="text-muted">{a.lead}</p>}
      {(only || !a.lead) && <p className="text-muted">{only ? "This only shows what would change." : "Nothing changes until you confirm."}</p>}
      {(named || a.cost) && (
        <div className="flex flex-col gap-1">
          {named && <p className="break-all font-mono text-[18px] leading-snug" data-testid="plan-name">{named.value}</p>}
          {a.cost && <p data-testid="plan-cost">{a.cost}</p>}
        </div>
      )}
      <section>
        <SubHead className="mb-2 text-[13px] font-semibold">{a.good_title || "Good to know"}</SubHead>
        <ul className="flex list-disc flex-col gap-1.5 ps-5" aria-label={a.good_title || "Good to know"}>{a.good_to_know!.map((x, n) => <li key={n}>{x}</li>)}</ul>
        {notes.length > 0 && <ul className="mt-3 list-disc ps-5 text-caption text-muted" aria-label="Notes">{notes.map((x, n) => <li key={n}>{x}</li>)}</ul>}
        {undo && <p className="mt-3 text-caption text-muted">{undo}</p>}
      </section>
      {(warning || nameBox) && (
        <div className="flex flex-col gap-3">
          {warning && <p className="rounded-tile border border-warn/40 bg-warn-soft px-3.5 py-3" data-testid="confirm-warning">{warning.title && <strong className="font-semibold">{warning.title}</strong>}{warning.title && " "}{warning.line}</p>}
          {nameBox}
        </div>
      )}
      <div className="border-t border-line">
        {chosen.length > 0 && (
          <Folded title="Everything you chose">
            <dl className="grid grid-cols-1 gap-x-3 sm:grid-cols-[150px_minmax(0,1fr)] sm:gap-y-1.5">
              {chosen.map((c, n) => <div key={n} className="contents"><dt className="text-muted">{c.label}</dt><dd className="mb-2 sm:mb-0">{c.value}</dd></div>)}
            </dl>
          </Folded>
        )}
        {steps || full || technical ? (
          <Folded title="Technical details">
            <div className="flex flex-col gap-3">
              {steps ? <ol className="flex list-decimal flex-col gap-1 ps-5" aria-label="The plan">{steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
                : full && <pre className="whitespace-pre-wrap rounded-tile border border-line bg-panel-2 p-3 font-mono text-[12px] [overflow-wrap:anywhere]" aria-label="The plan">{full}</pre>}
              {technical && <div className="flex flex-col gap-1.5 [@media(pointer:fine)]:[&_button]:min-h-6"><p className="text-caption text-muted">The exact calls, in order.</p><CopyBox text={technical} label="Technical details" wrap /></div>}
            </div>
          </Folded>
        ) : <NoData why={NO_PLAN.why} next={only ? "This plan cannot be confirmed here." : NO_PLAN.next} />}
      </div>
    </div>
  );
}
