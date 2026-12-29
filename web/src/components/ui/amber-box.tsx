import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Amber: what somebody should know first, such as that what is shown is older than it looks. `alert`: a screen reader says it at once.
 *  `beside`: a button at the end of its words, such as Try again. A card in the colour of its weight, with buttons, is ToneBox (blocks/costs-budget.tsx). */
export function AmberBox({ title, children, alert, beside, testId }: { title: ReactNode; children?: ReactNode; alert?: boolean; beside?: ReactNode; testId?: string }) {
  const words = <><b className="block font-semibold text-warn">{title}</b>{children}</>;
  return (
    <div role={alert ? "alert" : undefined} className={cn("rounded-tile bg-warn-soft px-4 py-3 [overflow-wrap:anywhere]", beside && "flex flex-wrap items-center justify-between gap-x-4 gap-y-2")} data-testid={testId}>
      {beside ? <><div className="min-w-0 flex-[1_1_260px]">{words}</div>{beside}</> : words}
    </div>
  );
}
