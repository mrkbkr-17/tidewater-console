import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// The ticks of a list the server pages (lib/pick-across.ts), and the bar with what is ticked. For any tool's list.

/** One tick. `on` undefined: nobody can tell whether the row is one of "all that match", so it is drawn as neither and can't be pressed. */
export function PickBox({ on, label, disabled, onPick, className }: { on: boolean | undefined; label: string; disabled?: boolean; onPick: (on: boolean) => void; className?: string }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (box.current) box.current.indeterminate = on === undefined; }, [on]);
  return <input ref={box} type="checkbox" checked={!!on} disabled={disabled || on === undefined} aria-label={label} onChange={(e) => onPick(e.target.checked)}
    className={cn("touch-44 size-[18px] shrink-0 accent-accent-solid disabled:opacity-40", className)} />;
}

/** Stays in sight at the foot of the page while something is ticked. */
export function PickBar({ chosen, more, clear, note, children }: { /** "21 buckets chosen" */ chosen: string; /** "Choose all 21 that match" */ more?: { label: string; onPick: () => void };
  clear: { label: string; onPick: () => void }; note?: ReactNode; /** The button for what is ticked. */ children: ReactNode }) {
  return (
    <div role="group" aria-label="What you chose"
      className="no-print sticky bottom-[calc(72px+env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-x-3.5 gap-y-2.5 rounded-card border border-accent bg-panel px-4 py-3 shadow-[var(--shadow)] md:bottom-3">
      <b className="font-semibold" role="status">{chosen}</b>
      {more && <button type="button" className="touch-44 text-start font-medium text-accent hover:underline [overflow-wrap:anywhere]" onClick={more.onPick}>{more.label}</button>}
      <span className="ms-auto flex flex-wrap gap-2 max-sm:ms-0 max-sm:w-full max-sm:[&>*]:grow"><Button onClick={clear.onPick}>{clear.label}</Button>{children}</span>
      {note && <p className="basis-full text-caption text-muted">{note}</p>}
    </div>
  );
}
