import { Button } from "@/components/ui/button";
import type { Way } from "@/lib/plan-ways";

// The buttons a tool sends with its plan or its refusal (lib/plan-ways.ts).

/** Under the reason why there is no plan: each way on in a row, the first one the main button. */
export function RefusalWays({ ways, take }: { ways: Way[]; take: (w: Way) => void }) {
  const main = ways.find((w) => !w.notNow);
  return (
    <ul aria-label="What you can do" className="flex flex-col divide-y divide-line">
      {ways.map((w) => (
        <li key={w.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
          <div className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">
            <div className="font-medium">{w.title || w.label}</div>
            {w.line && !w.notNow && <div className="text-[13px] text-muted">{w.line}</div>}
            {w.notNow && <div className="text-[13px] text-muted">{w.notNow}</div>}
          </div>
          {!w.notNow && <Button variant={w === main ? "primary" : "default"} onClick={() => take(w)}>{w.label}</Button>}
        </li>
      ))}
    </ul>
  );
}

/** On a plan that can be made and has a drawback: what it is, and the button that takes it away. */
export function PlanWays({ lead, ways, take }: { lead?: string; ways: Way[]; take: (w: Way) => void }) {
  return (
    <section aria-label="Before you go on" className="flex flex-col gap-2.5 rounded-tile bg-warn-soft px-3.5 py-3 text-[14px] [overflow-wrap:anywhere]">
      {lead && <p>{lead}</p>}
      {ways.map((w) => (
        <div key={w.key} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {!w.notNow && <Button onClick={() => take(w)}>{w.label}</Button>}
          {(w.notNow || w.line) && <span className="min-w-0 text-[13px]">{w.notNow || w.line}</span>}
        </div>
      ))}
    </section>
  );
}

/** What the change on the way did, above the plan it led back to. */
export const WayDone = ({ said }: { said: string }) => (
  <p role="status" className="mb-3 rounded-tile bg-ok-soft px-4 py-3 text-[14px] [overflow-wrap:anywhere]">{said}</p>
);
