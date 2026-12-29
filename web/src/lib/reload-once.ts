import type { QueryClient } from "@tanstack/react-query";
import { changing, signInHasEnded } from "./api";
import { BUSY_SLOW } from "./busy";
import { anythingTyped } from "./drafts";

// A page's code did not load, twice (lib/page-code.ts): a file it shares with other pages may only have been dropped once, and a
// browser then gets it with a reload of the window, nothing less. That reload is made once by itself (shell/ErrorBoundary.tsx), and
// only when it is certain that nothing is lost with it. Whatever is not certain counts as a no: the page then says so, with Reload.

/** In sessionStorage: this browser tab, also after the reload. */
export const TRIES = "tw_page_code_tries";
/** The pages whose own try is used, and whether a page's code has come since the last try. */
interface Tries { tried: string[]; well: boolean }

/** null: it cannot be read, or is not what was written here. */
function read(): Tries | null {
  try {
    const raw = sessionStorage.getItem(TRIES);
    if (raw === null) return { tried: [], well: true };
    const t = JSON.parse(raw) as Partial<Tries> | null;
    return t && Array.isArray(t.tried) && typeof t.well === "boolean" ? { tried: t.tried, well: t.well } : null;
  } catch { return null; }
}

/** A page's code came: that page has its try again, and other pages that still have theirs may use it. */
export function cameWell(page: string): void {
  const was = read();
  if (!was || (was.well && !was.tried.includes(page))) return;
  try { sessionStorage.setItem(TRIES, JSON.stringify({ tried: was.tried.filter((p) => p !== page), well: true })); } catch { /* no more tries, then */ }
}

/** Uses the page's one try. False: it has none, none may be used before some page's code has come, or it could not be kept.
 *  A page that always fails so never reloads a second time, and two such pages do not take turns. */
export function spendTry(page: string): boolean {
  const was = read();
  if (!was || !was.well || was.tried.includes(page)) return false;
  const now = JSON.stringify({ tried: [...was.tried, page], well: false });
  try {
    sessionStorage.setItem(TRIES, now);
    return sessionStorage.getItem(TRIES) === now;
  } catch { return false; }
}

/** What a person types or picks in, and what lies over the page. */
const FIELDS = "input, textarea, select, [contenteditable], [role=textbox], [role=combobox], [role=checkbox], [role=radio], [role=switch], [role=dialog], [role=alertdialog], dialog[open]";
const BUTTONS = ["hidden", "button", "submit", "reset", "image"];
const EMPTY = ["text", "search", "email", "url", "tel", "password", "number"];

/** Only a text box with nothing in it is known to be untouched. A box whose choice is in use at once (data-at-once) keeps nothing. */
function untouched(el: Element): boolean {
  if (el.closest("[data-at-once]")) return true;
  if (el instanceof HTMLInputElement && BUTTONS.includes(el.type)) return true;
  if (el.getAttribute("role") && !(el instanceof HTMLInputElement)) return false;
  return (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && EMPTY.includes(el.type))) && el.value === "" && !el.validity?.badInput;
}

/** A message that a change was refused or broke, or that offers Undo, goes with a reload. */
const MESSAGES = "[data-testid=toast][data-tone=warn], [data-testid=toast][data-tone=crit], [data-testid=toast] button";

/** Looks at the console and its tools that go on all the time: they follow no step. */
const LOOKS = [["me"], ["plugins"], ["plugins", "needs"]].map((k) => JSON.stringify(k));
/** Something on the screen is asked for again every few seconds, as a step that runs is. */
function following(qc: QueryClient): boolean {
  return qc.getQueryCache().getAll().some((q) => q.isActive() && !LOOKS.includes(JSON.stringify(q.queryKey)) && q.observers.some((o) => {
    const every = o.options.refetchInterval;
    const ms = typeof every === "function" ? every(q) : every;
    return typeof ms === "number" && ms <= BUSY_SLOW;
  }));
}

/** Whether a reload now would lose nothing: nothing typed or picked, no change on its way, no step or upload followed. */
export function losesNothing(qc: QueryClient | undefined): boolean {
  if (!qc || signInHasEnded() || changing() || anythingTyped() || qc.isMutating() || following(qc)) return false;
  return !document.querySelector(MESSAGES) && [...document.querySelectorAll(FIELDS)].every(untouched);
}
