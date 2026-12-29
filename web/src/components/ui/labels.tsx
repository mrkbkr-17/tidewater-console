import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const LOOK = {
  /** The value at the right end of the line. */
  ends: { row: "flex justify-between gap-4 border-t border-line py-2 first:border-t-0", label: "shrink-0 text-muted", value: "min-w-0 text-end [overflow-wrap:anywhere]" },
  /** The same, but a long value goes on the next line instead of breaking. */
  wrap: { row: "flex flex-wrap justify-between gap-x-3 border-t border-line py-2 first:border-t-0", label: "text-muted", value: "min-w-0 break-words" },
  /** The values in a column beside the labels; under them on a phone. The list needs `grid gap-3.5`. */
  side: { row: "grid grid-cols-[120px_minmax(0,1fr)] gap-3 text-[15px] max-[600px]:grid-cols-1 max-[600px]:gap-0.5", label: "text-muted", value: "" },
  /** Two columns of one grid, whose widths the caller gives in `className`. */
  columns: { row: "contents", label: "text-muted", value: "min-w-0 max-sm:mb-1.5 [overflow-wrap:anywhere]" },
};

/** Labels with their values, such as who, when and where. */
export function Labels({ rows, look = "ends", className }: { rows: readonly (readonly [string, ReactNode])[]; look?: keyof typeof LOOK; className?: string }) {
  const l = LOOK[look];
  return (
    <dl className={cn(look === "side" && "grid gap-3.5", className) || undefined}>
      {rows.map(([label, value]) => <div key={label} className={l.row}><dt className={l.label}>{label}</dt><dd className={l.value || undefined}>{value}</dd></div>)}
    </dl>
  );
}
