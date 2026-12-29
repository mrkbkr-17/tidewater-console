import type { ReactNode } from "react";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { FoldedText } from "@/components/ui/folded";
import { cn } from "@/lib/utils";

// The pieces a tool's own page is drawn with.

/** A card, with a title if it has one. */
export function Section({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return <Card className={className}>{title && <h2 className="card-label mb-2">{title}</h2>}{children}</Card>;
}
/** Lines with a tick, a cross or a dash (not tried) before them. A line that says nothing of it has a tick. */
export function Lines({ rows }: { rows: readonly { title: string; text?: string; ok?: boolean | null }[] }) {
  return (
    <ul>
      {rows.map((r, i) => {
        const ok = r.ok === undefined || r.ok;
        return (
          <li key={i} className="flex gap-2.5 border-t border-line py-2.5 first:border-t-0 first:pt-1 last:pb-0">
            <span aria-hidden className={cn("w-5 shrink-0 font-semibold", ok ? "text-ok" : ok === null ? "text-muted" : "text-crit")}>
              {ok ? "✓" : ok === null ? "–" : "×"}</span>
            <div className="min-w-0 [overflow-wrap:anywhere]"><b className="block font-semibold">{r.title}</b>{r.text}</div>
          </li>
        );
      })}
    </ul>
  );
}
/** A label with its value on one line. The label may be more than words and the value never breaks, so not ui/labels.tsx. */
export function Pair({ name, children }: { name: ReactNode; children: ReactNode }) {
  return <div className="flex justify-between gap-3 border-t border-line py-2 first:border-t-0"><span className="min-w-0">{name}</span><span className="shrink-0 text-end">{children}</span></div>;
}
/** The buttons at the end of a page; on a phone they fill the line. */
export const Acts = ({ children, className }: { children: ReactNode; className?: string }) => <ButtonRow phone="fill" className={className}>{children}</ButtonRow>;
/** More about something, folded. */
export const Fold = ({ title, children }: { title: string; children: ReactNode }) => <FoldedText title={title} summary="py-1 text-accent">{children}</FoldedText>;
/** A page's title and the line under it. In the size of the tool's own page, not of the setup's (ui/page-title.tsx). */
export const Words = ({ title, lead }: { title: string; lead?: string }) =>
  <div><h1 className="page-title text-title [text-wrap:balance]">{title}</h1>{lead && <p className="mt-2 max-w-[620px] text-[14.5px] text-muted">{lead}</p>}</div>;
