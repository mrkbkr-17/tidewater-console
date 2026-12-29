import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { toMs } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Said } from "@/pages/sign-in/parts";
import { dollars, listed, type InAws } from "./state";
import { B } from "./words";

// The card of a budget that is there: the console's own, with what the person said, and Ledger's, with what AWS says now.

const S = B.settings;
const Small = ({ children }: { children: ReactNode }) => <small className="font-sans text-[14.5px] font-normal text-muted">{children}</small>;

/** b: the amount, the warnings and who gets them. now: what Ledger read in AWS; without it nothing is said of the spending. acts: the buttons in the card. */
export function BudgetCard({ b, now, title, acts }: { b: Pick<InAws, "amount" | "points" | "emails">; now?: InAws; title?: string; acts?: ReactNode }) {
  const spent = now?.spent ?? null, part = spent === null || b.amount <= 0 ? null : spent / b.amount;
  const minutes = now && Math.max(0, Math.floor((Date.now() - (toMs(now.read_at) ?? Date.now())) / 60_000));
  const rows = [[S.points, listed(b.points.map((p) => p + "%"))], [S.to, b.emails.join(", ")], [S.read, minutes === undefined ? "" : S.ago(minutes)]].filter(([, v]) => v);
  return (
    <>
      {part !== null && part >= 1 && <div role="status"><Said tone="warn" title={S.over[0]}>{S.over[1]}</Said></div>}
      <Card>{title && <h2 className="mb-1.5 font-semibold">{title}</h2>}
        <p className="font-serif text-[34px] font-medium leading-[1.15]">{!now ? <>{dollars(b.amount)} <Small>{S.month}</Small></> : spent === null ? S.noSpent(dollars(b.amount))
          : <>${spent.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <Small>{S.of(dollars(b.amount))}</Small></>}</p>
        {part !== null ? (
          <div role="img" aria-label={S.percent(Math.round(part * 100))} className="mb-1.5 mt-3 h-2.5 overflow-hidden rounded-[5px] bg-panel-2">
            <span className={cn("block h-full", part >= 1 ? "bg-crit" : "bg-accent")} style={{ width: `${Math.min(100, part * 100)}%` }} /></div>) : now && <p className="mt-2 text-caption text-muted">{S.noSpentLine}</p>}
        <dl className="mt-3">{rows.map(([k, v]) => (
          <div key={k} className="flex flex-wrap justify-between gap-x-4 border-t border-line py-2.5 first:border-t-0 last:pb-0">
            <dt className="text-muted">{k}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{v}</dd></div>))}</dl>{acts && <div className="mt-3.5">{acts}</div>}
      </Card>
    </>
  );
}
