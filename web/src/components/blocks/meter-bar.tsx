import { share } from "@/lib/scale";
import type { Meter } from "@/lib/plugins";
import { cn } from "@/lib/utils";

/** The fill of a meter by its tone. Fine and idle are the accent colour, so only a bar that wants a look stands out. */
export const INK = { ok: "bg-accent", idle: "bg-accent", attention: "bg-warn", broken: "bg-crit" };

/** The bar under "108 of 120" in a list or beside a fact: amber close to the limit, red at it. The words say the same, so it is hidden from
 *  a screen reader. Without a limit there is no bar. */
export function MeterBar({ m, className }: { m?: Meter; className?: string }) {
  const pct = m ? share(m.value, m.of) : null;
  if (pct === null) return null;
  return (
    <span className={cn("mt-1.5 block h-1.5 w-full min-w-[96px] max-w-[220px] overflow-hidden rounded-full bg-panel-2", className)} data-testid="meter-bar" aria-hidden>
      <span className={cn("block h-full rounded-full", INK[m?.tone || "ok"])} style={{ width: `${pct}%` }} />
    </span>
  );
}
