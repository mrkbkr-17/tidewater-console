import type { Query } from "@tanstack/react-query";
import type { PageDoc } from "@/lib/plugins";

// A tool's resource on its way somewhere (contract section 4, "Busy"): no second press while it is already
// starting. While a page, or a row of a list, is busy, the console holds its buttons and the confirm of a plan card opened from it, shows a spinner with the words, and reads
// the page again until it settles. A tool says so with `busy`: words ("Resuming, ready in a few minutes"), true (the
// status words are used) or false (never busy, whatever the status says). Without the field, a status whose first
// word is one of TRANSITIONAL counts as busy, so a tool that already sends "Resuming" or "Changing" works unchanged.

/** First words of a status that say something is on its way. */
export const TRANSITIONAL = new Set(["starting", "resuming", "pausing", "stopping", "restarting", "rebooting",
  "changing", "modifying", "resizing"]);

/** How often a busy page is read again: every 5 seconds for the first minute, then every 15 seconds. */
export const BUSY_FAST = 5_000;
export const BUSY_SLOW = 15_000;
export const BUSY_FAST_FOR = 60_000;
/** How often a page that could not be read is asked for again. */
export const FAILED_POLL = 15_000;
/** refetchInterval for what is read once: asked for again by itself until it has been read, then left alone. */
export const untilRead = (q: { state: { status: string; data: unknown } }): number | false =>
  (q.state.status === "error" && q.state.data === undefined ? FAILED_POLL : false);

/** The words to show while busy, or null when not busy. */
export function busyWords(x: { busy?: unknown; status?: unknown } | null | undefined): string | null {
  if (!x) return null;
  const status = typeof x.status === "string" ? x.status.trim() : "";
  if (x.busy === false) return null;
  if (typeof x.busy === "string" && x.busy.trim()) return x.busy.trim();
  if (x.busy === true) return status || "Changing";
  const first = status.toLowerCase().match(/^\p{L}+/u)?.[0];
  return first && TRANSITIONAL.has(first) ? status : null;
}

/** Where an action was pressed: a page, or one row of a list page. */
export interface Origin { source: string; row?: string }

/** The words while the thing an action belongs to is busy: that row, or else the page itself. */
export function originBusy(doc: PageDoc | null | undefined, row?: string): string | null {
  if (!doc) return null;
  return row !== undefined ? busyWords(doc.rows?.find((r) => r.key === row)) : busyWords(doc);
}

/** Anything on the page busy: the page itself or one of its rows (what keeps it being read again). */
export function anyBusy(doc: PageDoc | null | undefined): boolean {
  return !!doc && (!!busyWords(doc) || (doc.rows || []).some((r) => !!busyWords(r)));
}

const since = new WeakMap<object, number>();
/** react-query's refetchInterval for a tool's page: read again while anything on it is busy, else not. */
export function busyPoll(query: Query<PageDoc, Error, PageDoc, readonly unknown[]>): number | false {
  // A page that could not be read is asked for again by itself, so a tool that restarts needs no Try again.
  if (query.state.status === "error") return FAILED_POLL;
  // The tool is reading anew behind the page (`head.refresh.reading`): no button is held for it.
  if (query.state.data?.head?.refresh?.reading) return BUSY_FAST;
  if (!anyBusy(query.state.data)) { since.delete(query); return false; }
  const t0 = since.get(query) ?? Date.now();
  since.set(query, t0);
  return Date.now() - t0 < BUSY_FAST_FOR ? BUSY_FAST : BUSY_SLOW;
}
