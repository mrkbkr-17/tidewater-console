import { cn, wrapsWhenLong } from "@/lib/utils";

/** The colours a state may have. Each goes with a word, never alone. */
export type Tone = "ok" | "warn" | "crit" | "info" | "muted";

const TONES: Record<Tone, string> = {
  ok: "text-ok bg-ok-soft ring-line-2",
  warn: "text-warn bg-warn-soft ring-line-2",
  crit: "text-crit bg-crit-soft ring-line-2",
  info: "text-info bg-info-soft ring-line-2",
  muted: "text-muted bg-panel-2 ring-line",
};

const DOTS: Record<Tone, string> = { ok: "bg-ok", warn: "bg-warn", crit: "bg-crit", info: "bg-info", muted: "bg-current" };

/** Fully rounded, 6 px dot plus a word: status is never colour alone (console-look.md). */
export function StatusPill({ tone, children, className }: { tone: Tone; children: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset",
        TONES[tone],
        // A short status is never broken inside a word, not even in a crowded table whose cells break theirs.
        wrapsWhenLong(children) ? [wrapsWhenLong(children), "rounded-[12px]"] : "[overflow-wrap:normal]",
        className,
      )}
    >
      <span aria-hidden="true" className={cn("size-[6px] shrink-0 rounded-full", DOTS[tone])} />
      {children}
    </span>
  );
}
