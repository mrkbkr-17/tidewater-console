import { useSyncExternalStore } from "react";

// A tab that comes back: the computer slept, the browser froze the tab, or nobody looked at it
// for a while. A computer that wakes with the tab in view tells the page nothing, so the page keeps a beat and sees that time
// has passed without it. What follows is in lib/api.ts (requests on their way) and shell/Shell.tsx (what the page shows).

/** How often the page looks at the clock, and the gap that counts as having been away. A browser slows the timers of a
 *  tab out of sight to one a minute, so the gap is longer than that. */
export const BEAT = 5_000, AWAY = 90_000;

/** slept: the page itself stood still, so an answer on its way may never come. Else it only was out of sight. */
export interface Wake { slept: boolean }
const watchers = new Set<(w: Wake) => void>();
let beat = Date.now(), seen = beat, wakes = 0, last = -Infinity;

/** Whether the tab can be seen. */
export const inSight = () => document.visibilityState !== "hidden";

function look(): void {
  const now = Date.now();
  const slept = now - beat > AWAY;
  const back = inSight() && now - seen > AWAY;
  beat = now;
  if (inSight()) seen = now;
  if (!slept && !back) return;
  wakes++;
  last = now;
  for (const w of [...watchers]) w({ slept });
}

/** Calls back each time the tab comes back. Returns what ends that. */
export function onWake(w: (wake: Wake) => void): () => void {
  watchers.add(w);
  return () => { watchers.delete(w); };
}
/** Milliseconds since the tab last came back. */
export const sinceWake = () => Date.now() - last;
/** Draws the part again when the tab comes back: for words that go by the clock. */
export const useWakes = () => useSyncExternalStore(onWake, () => wakes);

/** Keeps the beat while the console is open. The document's own listener runs before react-query's on the window, so a dead
 *  request is given up before anything asks to join it. */
export function watchWakes(): () => void {
  beat = seen = Date.now();
  last = -Infinity;
  const timer = setInterval(look, BEAT);
  const on = [[document, "visibilitychange"], [document, "resume"], [window, "focus"], [window, "online"], [window, "offline"], [window, "pageshow"]] as const;
  for (const [where, what] of on) where.addEventListener(what, look);
  return () => {
    clearInterval(timer);
    for (const [where, what] of on) where.removeEventListener(what, look);
  };
}
