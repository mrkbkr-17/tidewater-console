import { ButtonFor, Frame, Words, type Open, type Run } from "@/components/blocks/board-d";
import { SubHead } from "@/components/ui/heading";
import type { BoardFigures, BoardNote, BoardRow } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// Steps that follow each other (contract section 4, "Steps one after the other"): the picture in a card, and the small bar in a list.

const RING: Record<string, string> = { fine: "border-ok bg-ok-soft text-ok", failed: "border-crit bg-crit-deep text-on-accent", missing: "border-crit bg-crit-deep text-on-accent",
  running: "border-accent bg-accent-soft text-accent" };
const BAR: Record<string, string> = { fine: "bg-ok", failed: "bg-crit", missing: "bg-crit", running: "bg-accent" };
const WHY = { ok: "bg-ok-soft", attention: "bg-warn-soft", broken: "bg-crit-soft", idle: "bg-panel-2" };

/** A panel of figures that its tool asks to have drawn as steps. */
export const isSteps = (p: { kind: string; look?: string }): p is BoardFigures => p.kind === "figures" && p.look === "steps";
/** A row of the board with the picture of the steps in it. */
export const hasSteps = (r: BoardRow) => (r?.panels || []).some((p) => !!p && isSteps(p));

/** The notes that name a step (`at_step`) are taken out of the board and stand under that step; one whose step is not there stays where it was. */
export function placeNotes(rows: BoardRow[]): BoardRow[] {
  const steps = new Set(rows.flatMap((r) => (r?.panels || []).filter((p) => !!p && isSteps(p)).flatMap((p) => (p as BoardFigures).rows.map((s) => s.n))));
  if (!steps.size) return rows;
  const notes: BoardNote[] = [];
  const left = rows.map((r) => ({ ...r, panels: (r?.panels || []).filter((p) => {
    const under = p?.kind === "note" && p.at_step !== undefined && steps.has(p.at_step);
    if (under) notes.push(p);
    return !under;
  }) }));
  return notes.length ? left.map((r) => ({ ...r, panels: r.panels.map((p) => (p && isSteps(p) ? { ...p, notes } : p)) })) : rows;
}

/** The steps from top to bottom, each with its number in the colour of its state, its button and the notes that belong to it. */
export function StepFlow({ p, onOpen, run }: { p: BoardFigures; onOpen: Open; run?: Run }) {
  return (
    <Frame label={p.title} testid="step-flow">
      <SubHead className="card-label mb-2">{p.title}</SubHead>
      <ol className="flex flex-col">
        {p.rows.map((r, i) => (
          <li key={i} data-state={r.state} className={cn("relative grid grid-cols-[28px_minmax(0,1fr)_auto] gap-x-3", i < p.rows.length - 1 && "pb-4")}>
            {i < p.rows.length - 1 && <i aria-hidden className="absolute bottom-0 start-[13px] top-7 w-0.5 bg-line-2" />}
            <span aria-hidden className={cn("grid size-7 place-items-center rounded-full border font-mono text-[13px] font-medium", RING[r.state || ""] || "border-line-2 bg-panel-2 text-muted")}>{r.n ?? i + 1}</span>
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <Words text={r.label} className="font-semibold" />
              {r.line && <Words text={r.line} className="block text-caption text-muted" />}
            </div>
            <ButtonFor b={r.button} onOpen={onOpen} run={run} />
            {(p.notes || []).filter((n) => n.at_step === r.n).map((n, k) => (
              <div key={k} data-testid="step-note" className={cn("col-start-2 col-end-4 mt-2 flex flex-col gap-1 rounded-tile px-3 py-2.5 [overflow-wrap:anywhere]", WHY[n.tone || "idle"])}>
                <Words text={n.title} className="font-semibold" />
                {n.line && <Words text={n.line} />}
                {n.details && <span className="text-caption text-muted">{n.details}</span>}
                <ButtonFor b={n.button} onOpen={onOpen} run={run} className="mt-1" />
              </div>
            ))}
          </li>
        ))}
      </ol>
      {p.line && <Words text={p.line} className="mt-2 text-caption text-muted" />}
    </Frame>
  );
}

/** One small part for each step, over the words that say the same. */
export function StepBar({ parts }: { parts?: string[] }) {
  if (!parts?.length) return null;
  return (
    <span className="mb-1.5 flex w-full min-w-[96px] max-w-[230px] gap-1" data-testid="step-bar" aria-hidden>
      {parts.map((s, i) => <i key={i} data-state={s} className={cn("block h-[7px] min-w-0 flex-1 rounded-[4px]", BAR[s] || "bg-line-2")} />)}
    </span>
  );
}
