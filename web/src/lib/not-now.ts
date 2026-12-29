import { LEDGER } from "@/lib/ledger";
import { useMemo, useSyncExternalStore } from "react";
import { keep, onStored, stored } from "@/lib/stored";

// "Not now" on Home: what is hidden for a day. A tool's own item is held here only until its Undo has
// gone, then the tool keeps it (blocks/use-not-now.ts). What the console adds itself has no tool behind it, so this browser keeps that.

/** Where this browser keeps the console's own items that were put off. */
export const HIDDEN_NEEDS_KEY = "tidewater.needs.hidden";
/** What a tool hides because "Not now" was pressed here. The tool leaves it out of its answer, so without this nobody could say "1 hidden until tomorrow". */
export const WAITING_NEEDS_KEY = "tidewater.needs.waiting";
/** How long "Not now" lasts. */
export const DAY_MS = 24 * 3_600_000;
/** One item's name among those of every tool. */
export const needKey = (n: { plugin: string; id: string }) => `${n.plugin}/${n.id}`;

let held: readonly string[] = [];
/** Only when the browser keeps nothing: it then lasts until reload. */
let unkept: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

function own(text: string | null): Record<string, number> {
  try {
    const v = JSON.parse(text || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, number] => typeof e[1] === "number" && e[1] > Date.now())) : {};
  } catch {
    return {};
  }
}
const text = () => unkept ?? stored(HIDDEN_NEEDS_KEY);
function save(next: Record<string, number>) {
  const t = Object.keys(next).length ? JSON.stringify(next) : null;
  unkept = keep(HIDDEN_NEEDS_KEY, t) ? null : t;
  tell();
}
/** Puts off one of the console's own items for a day. */
export const hideOwn = (key: string) => save({ ...own(text()), [key]: Date.now() + DAY_MS });
/** Its Undo: the item is back at once. */
export const showOwn = (key: string) => { const { [key]: _gone, ...rest } = own(text()); save(rest); };
/** Hides a tool's item only here, while its Undo can still be pressed. */
export const hold = (key: string) => { held = [...held, key]; tell(); };
/** Ends that: the tool has taken it, or Undo was pressed. */
export const release = (key: string) => { held = held.filter((k) => k !== key); tell(); };

const follow = (fn: () => void) => { listeners.add(fn); const stop = onStored(HIDDEN_NEEDS_KEY, fn); return () => { listeners.delete(fn); stop(); }; };
const now = () => JSON.stringify([held, text()]);

/** The tool took the "Not now" and hides the item itself from here on. Only counted, never used to hide anything. */
export function noteWaiting(key: string) {
  keep(WAITING_NEEDS_KEY, JSON.stringify({ ...own(stored(WAITING_NEEDS_KEY)), [key]: Date.now() + DAY_MS }));
  tell();
}
const followWaiting = (fn: () => void) => { listeners.add(fn); const stop = onStored(WAITING_NEEDS_KEY, fn); return () => { listeners.delete(fn); stop(); }; };

/** How many things of one tool are hidden from this browser until tomorrow. `open`: the keys the tool still sends, which are not hidden by it. */
export function useHiddenOf(tool: string, open: readonly string[]): number {
  const hidden = useHiddenNeeds(), waiting = useSyncExternalStore(followWaiting, () => stored(WAITING_NEEDS_KEY));
  const keys = new Set([...hidden, ...Object.keys(own(waiting)).filter((k) => !open.includes(k))].filter((k) => k.startsWith(`${tool}/`)));
  // The console's own item about the budget is hidden with Costs' own: one thing.
  const budget = tool === LEDGER && [...hidden].some((k) => k.startsWith("own/budget")) && ![...keys].some((k) => k.startsWith(`${LEDGER}/budget`));
  return keys.size + (budget ? 1 : 0);
}

/** What is hidden just now, by key. */
export function useHiddenNeeds(): ReadonlySet<string> {
  const snap = useSyncExternalStore(follow, now);
  return useMemo(() => { const [h, t] = JSON.parse(snap) as [string[], string | null]; return new Set([...h, ...Object.keys(own(t))]); }, [snap]);
}
