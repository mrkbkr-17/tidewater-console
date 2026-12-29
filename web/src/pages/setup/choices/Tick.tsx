import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One tick beside the levels of a tool, off until somebody ticks it: Amazon Redshift's "Also let it make a warehouse", or one that a level asks for (LevelAsks.tsx). */
export function Tick({ id, title, text, on, set, busy, bad, children }: { id: string; title: string; text: string; on: boolean; set: (on: boolean) => void; busy?: boolean; bad?: boolean; /** What is wrong with it. */ children?: ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer gap-2.5 rounded-tile border px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent", bad ? "border-crit" : on ? "border-accent bg-accent-soft" : "border-line hover:border-accent/50")}>
      <input id={id} type="checkbox" checked={on} disabled={busy} aria-label={title} aria-invalid={bad || undefined} aria-describedby={`${id}-help`} onChange={(e) => set(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent-solid outline-none" />
      <span className="min-w-0"><b className="block font-medium [overflow-wrap:anywhere]">{title}</b><span id={`${id}-help`} className="block text-caption text-muted">{text}{children}</span></span>
    </label>
  );
}
