import type { ReactNode } from "react";
import { ApiError } from "@/lib/api";
import { FoldedText } from "@/components/ui/folded";
import { Said } from "@/components/ui/said";
import { useSlow } from "@/lib/slow";
import { cn, rem } from "@/lib/utils";
import { HeaderPills } from "./header-pills";

/**
 * A page header (docs/console-look.md, "Page rhythm"): serif title, the "N need you" and
 * "Live" pills beside it, one-line context under it, action buttons on the right.
 */
export function PageHead({ title, sub, under, actions, pills = true, look, extra, beside }: {
  title: string; sub?: ReactNode; /** One more line under `sub`, in its look, that may hold a button (Home's AWS account). */ under?: ReactNode; actions?: ReactNode; pills?: boolean;
  /** Something on this page needs a look: the "need you" pill is not green beside it. */
  look?: boolean;
  /** A page's own pills in place of the console's two (a plug-in page with `head`). */
  extra?: ReactNode;
  /** The buttons stay at the right of the title however long the line under it is; on a phone they take the full width under it
   *  (a tool's list). */
  beside?: boolean;
}) {
  return (
    <div className={cn("page-head flex flex-wrap justify-between gap-3", beside ? "items-start" : "items-end")}>
      <div className={cn("page-head-text min-w-0", beside && "flex-[1_1_320px]")}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="page-title text-title [text-wrap:balance]">{title}</h1>
          {pills && <HeaderPills look={look} />}
          {extra}
        </div>
        {sub && <p className="page-sub mt-1 text-muted">{sub}</p>}
        {under}
      </div>
      {actions && <div className={cn("flex flex-wrap gap-2", beside && "max-w-full max-sm:w-full max-sm:[&>button]:grow")}>{actions}</div>}
    </div>
  );
}

/** Auto-fit grid with a minimum column width (170–230 px on the spec's grids). */
export function Grid({ min = 200, children, className = "" }: { min?: number; children: ReactNode; className?: string }) {
  return (
    <div className={`grid gap-4 ${className}`} style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(${rem(min)}, 100%), 1fr))` }}>
      {children}
    </div>
  );
}

/** A small note when a list is empty: says what would be here and what to do. */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-tile border border-dashed border-line px-4 py-6 text-center text-muted">{children}</p>;
}

/** Shown while a page's data or its code is loading. On a slow line it says so after a few seconds, so nobody takes the
 *  page for stuck. */
export function Loading({ what = "this page" }: { what?: string }) {
  const slow = useSlow();
  return <p className="text-muted" role="status">{slow
    ? `Still loading ${what}. The connection or the console is slow; this goes on by itself.` : `Loading ${what}…`}</p>;
}

/** A problem in plain words: red (crit) when something broke, amber (warn) when it needs the person's attention,
 * such as a plan the tool refused for a reason they can fix. */
export function Problem({ error, tone = "crit", details, next }: { error: unknown; tone?: "crit" | "warn"; details?: string; next?: string }) {
  const message = error instanceof Error ? error.message : "Something went wrong.";
  const look = tone === "warn" ? "bg-warn-soft text-warn" : "bg-crit-soft text-crit";
  // The technical part (an HTTP code, the tool's own words) stays folded under Details, outside the alert.
  const more = details ?? (error instanceof ApiError ? error.details : undefined);
  // What to try, under the reason.
  const step = next ?? (error instanceof ApiError ? error.next : undefined);
  const alert = <p className={`rounded-tile px-4 py-3 ${look}`} role="alert" data-tone={tone}><Said text={message} /></p>;
  if (!more && !step) return alert;
  return (
    <div className="flex flex-col gap-1">
      {alert}
      {step && <p className="px-1 text-caption text-muted" data-testid="problem-next">{step}</p>}
      {more && <div className="px-1"><FoldedText short summary="text-caption text-muted" title="Details">
        <pre className="mt-1 max-h-[30vh] overflow-auto whitespace-pre-wrap break-all rounded-tile bg-panel-2 p-3 font-mono text-[11.5px]" data-testid="problem-details">{more}</pre>
      </FoldedText></div>}
    </div>
  );
}

/** Sentence-case caption text. */
export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`text-caption font-medium text-muted ${className}`}>{children}</span>;
}
