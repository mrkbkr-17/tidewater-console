import type { PageDoc } from "@/lib/plugins";

// Display mode (contract section 4, "Display mode"): a summary page drawn for a
// tablet on a wall or a desk. A page asks for it with layout "display"; any summary page also opens that way with ?display=1
// on its address, so the address can be kept on a tablet's home screen. No button leads there.

/** How often a page in display mode is read again. */
export const DISPLAY_POLL = 30_000;
/** The word in the page's address that opens display mode. */
export const DISPLAY_PARAM = "display";

/** Whether the page is drawn in display mode: it asks for it itself, or the address does. Only a summary page can be. */
export const isDisplay = (doc: PageDoc | undefined, asked: boolean) =>
  doc?.kind === "summary" && (asked || doc.layout === "display");

/** The browser's own full screen, where there is one (not on an iPhone) and the browser allows it; else nothing happens. */
export const canFill = () => !!document.fullscreenEnabled;
// A browser that refuses (a setting, a frame, no press it counts as one) rejects the request. Nothing is said then: the
// page is whole in its window, the Full screen button stays to be pressed again, and Leave works as ever. On leaving,
// a full screen that has ended already is what was wanted (display-mode.test.tsx).
export function fillScreen() {
  if (canFill()) void document.documentElement.requestFullscreen().catch(() => {});
}
/** Out of the browser's full screen again, if it is in it. */
export function unfillScreen() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
}

// The screen stays on while a page in display mode is in sight: the browser's
// screen wake lock, where it has one and allows it (a secure address; not while the tablet saves power or its battery is low).
// The browser takes the lock back whenever the page goes out of sight, so it is asked for again each time the page is seen
// again. A browser that refuses rejects the request; nothing is said then, as with full screen: the tablet's own screen
// setting decides, as it did before. Returns what lets the screen go again.
type Lock = { released: boolean; release(): Promise<void>; addEventListener(type: "release", then: () => void): void };
const locks = () => (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<Lock> } }).wakeLock;
/** Holds the screen on until the function it returns is called. */
export function keepAwake(): () => void {
  let held: Lock | undefined, asking = false, over = false;
  const ask = () => {
    const from = locks();
    if (!from || over || asking || (held && !held.released) || document.visibilityState !== "visible") return;
    asking = true;
    from.request("screen").then((lock) => {
      asking = false;
      if (over) return void lock.release().catch(() => {});
      held = lock;
      lock.addEventListener("release", () => { if (held === lock) held = undefined; });
      // Gone out of sight and back while the browser was still answering: the lock may be spent already.
      if (lock.released) { held = undefined; ask(); }
    }, () => { asking = false; });
  };
  document.addEventListener("visibilitychange", ask);
  ask();
  return () => {
    over = true;
    document.removeEventListener("visibilitychange", ask);
    if (held && !held.released) void held.release().catch(() => {});
    held = undefined;
  };
}
