import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const LOOK = {
  plain: { all: "font-medium", on: "", off: "border-line bg-panel hover:bg-panel-2/70" },
  // On a dark strip (the timeline of a day): only the picked one stands out.
  quiet: { all: "", on: "font-medium", off: "border-line-2 text-muted hover:text-fg" },
};

/** A round button that narrows a list, with or without how many rows it would leave. `commas`: whether a count is written "1,240" or "1240". */
export function RoundFilter({ on, press, count, commas = true, size = "text-[12.5px]", look = "plain", className, children }: {
  on: boolean; press: () => void; count?: number | null; commas?: boolean; /** The size of the words, as a class. */ size?: string; look?: keyof typeof LOOK; className?: string; children: ReactNode;
}) {
  const { all, on: picked, off } = LOOK[look];
  return (
    <button type="button" aria-pressed={on} onClick={press}
      className={cn("touch-44 inline-flex h-8 items-center gap-1 rounded-full border px-3", size, all, on ? cn("border-accent bg-accent-soft text-accent", picked) : off, className)}>
      {children}{typeof count === "number" && <> <span className="tabular-nums">{commas ? count.toLocaleString("en-US") : count}</span></>}
    </button>
  );
}
