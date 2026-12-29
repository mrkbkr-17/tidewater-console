import { useEffect, useRef } from "react";

// What a person typed and has not sent: kept while this tab is open, so Back and Forward, or a press in the
// menu, lose nothing. In memory only, never on disk: a reload drops it, so the browser asks first. It is forgotten when it is
// sent or cancelled, and when someone else signs in.

const kept = new Map<string, unknown>();
/** The kept ones that are on the screen now: only these make the browser ask before it leaves or reloads. */
const onScreen = new Set<string>();
/** Changes sent and not answered yet: leaving now would hide how they went. */
let sending = 0;

/** What was typed under this key and not sent; undefined when there is nothing. */
export const keptDraft = <T,>(key: string | null | undefined): T | undefined => (key ? kept.get(key) as T | undefined : undefined);
/** Keeps what was typed until it is sent, cancelled or the tab is reloaded. */
export function keepDraft(key: string, value: unknown): void { kept.set(key, value); }
/** Drops what was typed: it was sent, or cancelled. */
export function forgetDraft(key: string | null | undefined): void { if (key) kept.delete(key); }
/** Everything typed is dropped: someone else is signed in, or the console itself is taking the person to sign in or out. */
export function forgetDrafts(): void { kept.clear(); }

/** Whether two values are the same all the way down (plain data only, as a form holds). */
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Keeps `value` under `key` for as long as it is typed (differs from what the box started with). No key: nothing is kept.
 *  Keep `value` the same object until it changes: a new one each time would bring back a draft that was just sent. */
export function useDraft(key: string | null | undefined, value: unknown, typed: boolean): void {
  useEffect(() => {
    if (!key) return;
    if (typed) kept.set(key, value);
    else kept.delete(key);
  }, [key, value, typed]);
  useOnScreen(typed ? key : null);
}

/** The draft under `key` is in use on the screen, though its boxes may not be (a form whose plan is shown). */
export function useOnScreen(key: string | null | undefined): void {
  useEffect(() => {
    if (!key) return;
    onScreen.add(key);
    return () => { onScreen.delete(key); };
  }, [key]);
}

/** False once the page or card has gone: what happens after that is said in a toast, since nothing else would show it. */
export function useHere() {
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  return here;
}

/** Counts a change while it is on its way. */
export async function whileSending<T>(change: Promise<T>): Promise<T> {
  sending++;
  try { return await change; } finally { sending--; }
}

/** Whether a reload or closing the tab would lose something. */
export const wouldLose = () => sending > 0 || [...onScreen].some((k) => kept.has(k));
const held = new Set<() => boolean>();
/** For what keeps work of its own that a reload would lose (lib/uploads.ts): `busy` says whether it has any now. */
export function holdsWork(busy: () => boolean): void { held.add(busy); }
/** As wouldLose, and what was typed on a page left since, which only this tab's memory has. For a reload nobody asked for. */
export const anythingTyped = () => sending > 0 || kept.size > 0 || [...held].some((busy) => busy());
/** Until when a link that opens another program (mailto:) is on its way. The page stays, but Chrome asks as if it were left. */
let handingOver = 0;
/** Called as such a link is pressed: the browser does not ask in the second after it. */
export function handOver(): void { handingOver = Date.now() + 1000; }
/** The browser asks, in its own words, before a reload or a closed tab loses something typed or a change on its way. */
export function watchLeaving(): () => void {
  const ask = (e: BeforeUnloadEvent) => { if (Date.now() >= handingOver && wouldLose()) e.preventDefault(); };
  window.addEventListener("beforeunload", ask);
  return () => window.removeEventListener("beforeunload", ask);
}

/** What the person changed (from `was` to `typed`), on top of what is there `now`: the rest follows `now`. */
export function carryOver<T extends object>(was: T, typed: T, now: T): T {
  const out = { ...now };
  for (const k of Object.keys(now) as (keyof T)[]) if (k in typed && !same(typed[k], was[k])) out[k] = typed[k];
  return out;
}

/** What a form says when it opens with what was typed before, and when what it shows was saved somewhere else meanwhile. */
export const BACK_WORDS = "What you typed before you left is back.";
export const MOVED_WORDS = "This was saved somewhere else while you had it open, in another tab or by someone else. What you changed is kept, the rest now shows what is there. "
  + "Nothing of yours is saved yet: look, then press Save again.";
