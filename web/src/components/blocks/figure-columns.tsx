import { ButtonFor, inkColour, Words, type Open, type Run } from "@/components/blocks/board-d";
import type { BoardFigures } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// A panel of figures as a table, for tools whose rows have more than one value.

/** The rows of a `figures` panel side by side in the columns the tool names (`look: "columns"`, contract section 4). A row's tone is a dot
 *  before its first cell; a cell the tool left out is a dash. Words break inside their column, so a phone needs no sideways scroll. */
export function FigureColumns({ p, columns, onOpen, run }: { p: BoardFigures; columns: NonNullable<BoardFigures["columns"]>; onOpen: Open; run?: Run }) {
  const buttons = p.rows.some((r) => r.button);
  return (
    <table className="w-full table-fixed border-collapse text-start" aria-label={p.title} data-testid="figure-columns">
      <thead>
        <tr>
          {columns.map((c) => <th key={c.key} scope="col" className="py-2 pe-3 ps-0 text-start text-caption font-medium text-muted [overflow-wrap:anywhere]">{c.label}</th>)}
          {buttons && <th scope="col" className="w-[30%] py-2"><span className="sr-only">Open</span></th>}
        </tr>
      </thead>
      <tbody>
        {p.rows.map((r, i) => (
          <tr key={i} className="border-t border-line align-baseline">
            {columns.map((c, n) => (
              <td key={c.key} className={cn("py-2.5 pe-3 ps-0 [overflow-wrap:anywhere]", c.mono && "font-mono text-[13px]")}>
                {n === 0 && r.tone && <i aria-hidden className="me-2 inline-block size-2 rounded-full" style={{ background: inkColour(undefined, r.tone) }} data-testid="row-dot" />}
                {r.cells?.[c.key] ? <Words text={r.cells[c.key]} /> : "—"}
              </td>
            ))}
            {buttons && <td className="py-1.5 text-end"><ButtonFor b={r.button} onOpen={onOpen} run={run} /></td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
