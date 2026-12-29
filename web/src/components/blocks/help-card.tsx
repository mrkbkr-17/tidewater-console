import { useRef, useState, type ReactNode } from "react";
import { inSentence } from "@/components/blocks/form-kit";
import { AccountNames } from "@/components/ui/account-names";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import type { HelpCardDef } from "@/lib/plugins";
import { HELP_HEADS } from "./help-heads";

// The round "?" and the parts of the card it opens: the first setup's help (pages/setup/HelpPair.tsx) and a field's own
// `help_card` on a calm form (contract section 4, "A calmer form").

/** The small round button that opens a help card. `label` is its name for a screen reader and on hover. */
export const HelpRound = ({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-label={label} title={label} aria-haspopup="dialog" onClick={onClick}
    className="touch-44 no-print inline-grid size-[30px] shrink-0 place-items-center rounded-full border border-line bg-panel text-sm font-semibold text-accent hover:border-accent">{children}</button>
);

/** Numbered steps in a help card, with the names of the two AWS accounts bold. */
export const HelpSteps = ({ steps }: { steps: readonly ReactNode[] }) => (
  <ol className="flex list-decimal flex-col gap-2 pl-5">{steps.map((s, n) => <li key={n} className="[overflow-wrap:anywhere]"><AccountNames>{s}</AccountNames></li>)}</ol>
);

/** One titled part of a help card. */
export const HelpHead = ({ head, children }: { head: string; children: ReactNode }) => (
  <div className="[overflow-wrap:anywhere]"><h3 className="font-semibold">{head}</h3><p><AccountNames>{children}</AccountNames></p></div>
);

/** A tool's words as they are; only what stands between backticks is drawn as code, and the names of the two AWS accounts bold. title: of a step,
 *  which is bold already. */
export const Coded = ({ text, title }: { text: string; title?: boolean }) => <>{text.split(/`([^`]+)`/).map((p, n) => (n % 2
  ? <code key={n} className="rounded-[5px] bg-panel-2 px-1.5 py-0.5 font-mono text-[12.5px] [overflow-wrap:anywhere]">{p}</code> : title ? p : <AccountNames key={n}>{p}</AccountNames>))}</>;

/** "?" beside a field's label, with its card. steps: draws the tool's own page of steps in the card's place, and the card itself when there is none. */
export function FieldHelp({ card, steps }: { card: HelpCardDef; steps?: (card: ReactNode) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const shown = useRef(false);
  const show = (on: boolean) => { shown.current = on; setOpen(on); };
  const words = (
    <div className="flex flex-col gap-3.5">
      {card.lines?.map((l, n) => <p key={n} className="[overflow-wrap:anywhere]"><Coded text={l} /></p>)}
      {card.steps && <HelpSteps steps={card.steps.map((s, n) => <Coded key={n} text={s} />)} />}
      {card.see && <HelpHead head={HELP_HEADS.see}><Coded text={card.see} /></HelpHead>}
      {card.different && <HelpHead head={HELP_HEADS.different}><Coded text={card.different} /></HelpHead>}
      {card.good_to_know && <HelpHead head={HELP_HEADS.good}><Coded text={card.good_to_know} /></HelpHead>}
      {card.source && <p className="text-caption text-muted [overflow-wrap:anywhere]"><Coded text={card.source} /></p>}
    </div>
  );
  return (
    // Reading the help is not leaving the field: the keyboard going into the card must not have the field checked.
    <span className="inline-flex" onBlur={(e) => { if (shown.current) e.stopPropagation(); }}>
      <HelpRound label={`Help: ${inSentence(card.title)}`} onClick={() => show(true)}>?</HelpRound>
      <Sheet open={open} onOpenChange={show} title={card.title} tall whole wide={!!steps}
        footer={<div className="flex justify-end"><Button type="button" onClick={() => show(false)}>Close</Button></div>}>
        {steps ? steps(words) : words}
      </Sheet>
    </span>
  );
}
