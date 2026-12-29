// Messages between open tabs of the console in this browser.
// What one tab changes that the others cannot see in localStorage goes out on a BroadcastChannel and is written to
// localStorage too, so a browser with either one (or both) hears it once. They are:
//   - signout: Sign out ends the session for every tab (another tab goes to "You are signed out" at once).
//   - session: a made-up person was picked (another tab reads who is signed in again and loads the page afresh if it changed).
//   - changed: a tool's plan was carried out (another tab reads that tool's pages again at once).
//   - settings: Tags, Naming, Updates or a tool's settings were saved (another tab reads that page again at once).
// Local choices kept in this browser (theme, Home layout, hidden agents in the menu, table sorts) need no message:
// their storage events tell every other tab directly.
export type TabEvent =
  | { kind: "signout" }
  | { kind: "session" }
  | { kind: "changed"; plugin: string }
  | { kind: "settings"; area: "tags" | "naming" | "updates" | "plugin"; plugin?: string };

/** The storage key a tab message is written under (also read by the tests). */
export const TAB_KEY = "tidewater.tabs.event";
const CHANNEL = "tidewater-tabs";
const HERE = Math.random().toString(36).slice(2, 10);
type TabMessage = TabEvent & { id: string; from: string };

let seq = 0;
let channel: BroadcastChannel | null = null;
try {
  if (typeof BroadcastChannel !== "undefined") channel = new BroadcastChannel(CHANNEL);
} catch {
  /* no BroadcastChannel here: localStorage and its storage event still carry the message */
}
const seen = new Set<string>();
const listeners = new Set<(ev: TabEvent) => void>();

function deliver(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const m = raw as Partial<TabMessage>;
  if (typeof m.id !== "string" || typeof m.kind !== "string") return;
  if (m.from === HERE) return;  // this tab's own message
  if (seen.has(m.id)) return;   // sent on both channels: heard once
  seen.add(m.id);
  if (seen.size > 200) {
    const oldest = seen.values().next().value;
    if (oldest !== undefined) seen.delete(oldest);
  }
  const { id: _id, from: _from, ...ev } = m as TabMessage;
  for (const fn of [...listeners]) {
    // One listener's failure must not stop the others. It is a fault in the console itself, so the browser's own log
    // says it (it said nothing before); the kind of message only, never what it carried.
    try { fn(ev as TabEvent); } catch (e) { console.error("A tab message's listener failed", (ev as TabEvent).kind, e); }
  }
}
let listening = false;
function listen(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("storage", (e) => {
    if (e.key !== TAB_KEY || !e.newValue) return;
    try { deliver(JSON.parse(e.newValue)); } catch { /* junk: not a message */ }
  });
  if (channel) channel.addEventListener("message", (e) => deliver(e.data));
}

/** Tells the other tabs of this browser about a change made here. */
export function sendTabEvent(ev: TabEvent): void {
  const msg: TabMessage = { id: `${Date.now().toString(36)}-${(++seq).toString(36)}-${Math.random().toString(36).slice(2, 10)}`, from: HERE, ...ev };
  try { channel?.postMessage(msg); } catch { /* the channel was closed */ }
  try { window.localStorage.setItem(TAB_KEY, JSON.stringify(msg)); } catch { /* private mode: BroadcastChannel may still work */ }
  listen();
}

/** Calls back for each change another tab tells about, once. Returns the stop. */
export function onTabEvent(fn: (ev: TabEvent) => void): () => void {
  listen();
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
