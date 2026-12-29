// What this browser keeps for the console (theme, Home layout, hidden agents, table sorts). Storage can be off (private mode, blocked site data), full, or
// cleared while a page is open: every read then falls back to the plain default, every write is tried and never throws,
// and a write that fails takes the old value away too, so a reload shows the default rather than an older choice.

const EVENT = "tidewater-storage";
let refused = false;

/** Calls back when another tab of this browser changes what is stored under `key` (or clears it all). Returns the stop. */
export function onStored(key: string, fn: () => void): () => void {
  const other = (e: StorageEvent) => { if (e.key === key || e.key === null) fn(); };
  window.addEventListener("storage", other);
  return () => window.removeEventListener("storage", other);
}

function mark(failed: boolean): void {
  if (failed === refused) return;
  refused = failed;
  try { window.dispatchEvent(new CustomEvent(EVENT, { detail: failed })); } catch { /* no window events */ }
}

/** Keeps `value` under `key` (null takes it away). False when the browser would not keep it; the old value is then
 *  taken away if the browser allows, so it cannot come back on a reload. */
export function keep(key: string, value: string | null): boolean {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    mark(false);
    return true;
  } catch {
    try { localStorage.removeItem(key); } catch { /* storage off altogether */ }
    mark(true);
    return false;
  }
}

/** What is stored under `key`, or null when nothing is or the browser keeps nothing. */
export function stored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Whether this browser keeps the console's choices now: false when storage is off or full, or a save just failed. */
export function canKeep(): boolean {
  // Tried afresh each time, so room made since (or storage turned back on) is noticed.
  const probe = "tidewater.storage.probe";
  try {
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    mark(false);
    return true;
  } catch {
    mark(true);
    return false;
  }
}

/** Calls back with false when a save fails and true when saving works again. Returns the stop. */
export function onKeepChange(fn: (ok: boolean) => void): () => void {
  const here = (e: Event) => fn(!(e as CustomEvent<boolean>).detail);
  window.addEventListener(EVENT, here);
  return () => window.removeEventListener(EVENT, here);
}
