import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ApiError } from "@/lib/api";
import { leftOutWords } from "@/lib/cant-show";
import { stayNear } from "@/lib/focus";
import { useOnce } from "@/lib/once";
import { useSlow } from "@/lib/slow";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

// Reading a tool that is slow or has stopped. A read with no data
// yet loses its failure the moment it is asked again, so a page read every 30 seconds from a tool that never answers
// (each call waits up to 30) would say "Loading" for good. So the last failure stays until an answer comes.

export { SLOW_AFTER, useSlow } from "@/lib/slow";

interface Read { key: string; error: unknown; data: unknown }

/** Each read's failure, kept while it is asked again and dropped once it answers. */
export function useFailures(reads: Read[]): unknown[] {
  const kept = useRef(new Map<string, unknown>());
  return reads.map((r) => {
    if (r.error) kept.current.set(r.key, r.error);
    else if (r.data !== undefined) kept.current.delete(r.key);
    return kept.current.get(r.key);
  });
}

/** The same for one read. `key` names what is read: another key starts without a failure. */
export function useFailure(key: string, q: { error: unknown; data: unknown }): unknown {
  return useFailures([{ key, error: q.error, data: q.data }])[0];
}

/** Waiting for a tool: one line at first (`first`, else "Loading ..."), a plain card once it is slow. */
export function Waiting({ what, tool = "The tool", first }: { what: string; tool?: string; first?: string }) {
  const slow = useSlow();
  if (!slow) return first ? <p className="text-muted" role="status">{first}</p> : <Loading what={what} />;
  return (
    <Card className="p-5" role="status" data-testid="tool-slow">
      <p className="font-medium">{tool} is slow to answer.</p>
      <p className="mt-1 text-muted">Still waiting for {what}. If no answer comes, this card says so. The rest of the console works meanwhile.</p>
    </Card>
  );
}

/** " The reason. What to try." after a sentence, from a failed read (the plain words api.ts makes), or nothing. */
export function because(e: unknown): string {
  const why = e instanceof Error ? e.message : "";
  const next = e instanceof ApiError && e.next ? ` ${e.next}` : "";
  return why ? ` ${why.replace(/\.?$/, ".")}${next}` : "";
}

/** One card among others waiting for its answer: a small line that says so once it is slow. */
export function CardWaiting({ what, first = `Loading ${what}…`, className }: { what: string; first?: string; className?: string }) {
  const slow = useSlow();
  return <p className={cn("text-caption text-muted", className)} role="status">{slow ? `Still waiting for ${what}. The answer is slow; this goes on by itself.` : first}</p>;
}

/** Asks again; a react-query `refetch` fits as it is. What it resolves to says with `isError` that it failed again. */
export type Again = (how?: { cancelRefetch?: boolean }) => unknown;

/**
 * The one Try again button. One press is one request: a press while an answer is on its way
 * does nothing, also when the page asks by itself just then. While it asks it is grey but never `disabled`, which would take the
 * keyboard's place away; once the page is there, the keyboard goes on from the card or page the button stood on. A press
 * that fails again says so, or the same reason would look as if nothing had happened.
 */
export function TryAgain({ again, asking, what, size }: { again: Again; asking: boolean; what?: string; size?: "sm" }) {
  const button = useRef<HTMLButtonElement>(null);
  const once = useOnce();
  const [failedAgain, setFailedAgain] = useState(false);
  useLayoutEffect(() => {
    const el = button.current;
    return () => { if (el) stayNear(el); };
  }, []);
  const press = () => {
    if (asking) return;
    once(async () => {
      setFailedAgain(false);
      let failed = false;
      // cancelRefetch: by default a refetch drops the read on its way and sends another.
      try { failed = !!(await again({ cancelRefetch: false }) as { isError?: boolean } | undefined)?.isError; } catch { failed = true; }
      setFailedAgain(failed);
    });
  };
  const word = asking ? "Asking again…" : "Try again";
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button ref={button} type="button" size={size} aria-label={what ? `${word} (${what})` : undefined} onClick={press}
        aria-disabled={asking || undefined} aria-busy={asking || undefined}>{word}</Button>
      <span aria-live="polite" className="text-caption text-muted">{failedAgain && "Asked again. That did not work either."}</span>
    </div>
  );
}

/** One card among others that could not be read: its own sentence (children), and a way to ask again for this card only.
 *  `what` names the card for a screen reader, as a page can hold several of these buttons. */
export function CardFailed({ what, again, asking, className, children }: { what: string; again: Again; asking: boolean; className?: string; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col items-start gap-2", className)} data-testid="card-failed">
      {children}
      <TryAgain size="sm" what={what} again={again} asking={asking} />
    </div>
  );
}

/** Said on a page that held more than the console draws. */
export function TooLong({ doc }: { doc: { tooLong?: boolean } }) {
  if (!doc.tooLong) return null;
  return <Problem tone="warn" error={new Error("This page is too long to show whole. Part of what the tool sent is left out.")} />;
}

/** Said on a page with parts the console cannot draw. */
export function LeftOut({ doc, of }: { doc: { leftOut?: number }; of?: string }) {
  return doc.leftOut ? <Problem tone="warn" error={new Error(leftOutWords(doc.leftOut, of))} /> : null;
}

/** Under a card that draws less than the tools sent: a quiet line, as Home is read again every minute. */
export const CardLeftOut = ({ n, className }: { n: number; className?: string }) => (n
  ? <p className={cn("text-caption text-warn", className)} data-testid="card-left-out">{leftOutWords(n, "this card")}</p> : null);

/** How many parts a page lost among the ones named: a Home card or Peek draws only those. */
export const leftOutOf = (doc: { leftOutIn?: Record<string, number> } | undefined, parts: string[]) =>
  parts.reduce((n, k) => n + (doc?.leftOutIn && Object.hasOwn(doc.leftOutIn, k) ? doc.leftOutIn[k] : 0), 0);

/** The tool answered that the record is not there. The console's own "not plugged in just now" is also a 404, but the tool may
 *  only be restarting, so that stays a failed read. */
const recordGone = (e: unknown): e is ApiError =>
  e instanceof ApiError && (e.status === 404 || e.status === 410) && !e.message.startsWith("This tool is not plugged in");

/** A record's card that could not be read. A record that is gone says so plainly, with the way back first. */
export function CardProblem({ error, again, asking, back, to }: { error: unknown; again: Again; asking: boolean; back: () => void; to: string }) {
  if (!recordGone(error)) return <ReadProblem error={error} again={again} asking={asking} />;
  return (
    <div className="flex flex-col items-start gap-3" data-testid="record-gone">
      <div role="alert">
        <p className="font-medium">Not here any more</p>
        <p className="mt-1 text-muted">It may have been removed or renamed.</p>
        {/* The tool's own reason; with none, the console's stand-in words would only repeat the line above. */}
        {!error.details && <p className="mt-1 text-caption text-muted [overflow-wrap:anywhere]">{error.message}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={back}>Back to {to}</Button>
        <TryAgain again={again} asking={asking} />
      </div>
    </div>
  );
}

/** A tool's page that could not be read: why, and a way to ask again. */
export function ReadProblem({ error, again, asking, tone = error instanceof ApiError && error.status === 501 ? "warn" : undefined }: { error: unknown; again: Again; asking: boolean; tone?: "crit" | "warn" }) {
  return (
    <div className="flex flex-col items-start gap-2" data-testid="tool-failed">
      <div className="w-full"><Problem error={error} tone={tone} /></div>
      <TryAgain again={again} asking={asking} />
    </div>
  );
}
