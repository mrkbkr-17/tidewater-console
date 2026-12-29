import { Frame, Words } from "@/components/blocks/board-d";
import { SubHead } from "@/components/ui/heading";
import type { BoardCompare } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// Two things side by side (contract section 4, "Two things side by side"): what is there now and what could stand in its
// place, row by row. On a phone a row's name stands over its two values.

const ROW = "grid grid-cols-2 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]";
const NAME = "min-w-0 text-muted max-sm:col-span-2 max-sm:px-0 max-sm:pb-0 max-sm:text-caption sm:pe-3.5 py-2.5";
const CELL = "min-w-0 px-3.5 py-2.5 max-sm:pt-1 [overflow-wrap:anywhere]";

/** Draws the comparison as a table for a screen reader, with the second column marked as the one that could come. */
export function Compare({ p }: { p: BoardCompare }) {
  return (
    <Frame label={p.title} testid="compare">
      {p.title && <SubHead className="card-label mb-2">{p.title}</SubHead>}
      <div role="table" aria-label={p.title || "Side by side"}>
        <div role="row" className={ROW}>
          <span role="columnheader" className="max-sm:sr-only"><span className="sr-only">What</span></span>
          {p.columns.map((c, i) => (
            <div key={i} role="columnheader" className={cn(CELL, "max-sm:pt-2.5", i === 1 && "rounded-t-tile bg-accent-soft")}>
              <Words text={c.title} className="block text-[17px] font-semibold" />
              {c.line && <Words text={c.line} className="block text-caption text-muted" />}
            </div>
          ))}
        </div>
        {p.rows.map((r, n) => (
          <div key={n} role="row" className={cn(ROW, "border-t border-line")}>
            <div role="rowheader" className={NAME}><Words text={r.label} /></div>
            {r.values.map((v, i) => (
              <div key={i} role="cell" className={cn(CELL, "tabular-nums", i === 1 && "bg-accent-soft", i === 1 && n === p.rows.length - 1 && "rounded-b-tile")}>
                {v ? <Words text={v} /> : <span className="sr-only">nothing</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
      {p.line && <Words text={p.line} className="mt-3 block text-caption text-muted" />}
    </Frame>
  );
}
