import { useEffect, useRef } from "react";
import { forgetDrafts } from "./drafts";
import { leave } from "./aws-window";
import { randomName } from "./random-name";

// When AWS sends the person back, the window they started from goes on by itself, and the one AWS came back in closes or says so
// (pages/setup/back/BackPage.tsx). The console's server decides which one (tidewater_console/tool_steps/windows.py): it knows of every
// waiting page, also one open at another address or in another browser. The message between windows of one browser only makes it quick.
// These questions never open the prompt to sign in again, and a console that does not answer changes nothing.

const URL_ = "/api/v1/setup/windows";
const CHANNEL = "tw_aws_back";
/** In this tab only, while the window that took over is loaded once more: which landing it took, and as whom. */
const TOOK = "tw_window_took";

/** Off in the page tests (test/setup.ts): they count what a page sends. */
export const questions = { on: true };

interface Said { goes_on?: string; to?: string; over?: string }
async function ask<T>(path: string, body?: unknown, keepalive = false): Promise<{ status: number; said: T | null }> {
  try {
    const r = await fetch(path, { credentials: "same-origin", keepalive, headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
    return { status: r.status, said: r.ok ? await r.json() as T : null };
  } catch { return { status: 0, said: null }; }
}
const name = () => randomName(12);

/** Tells the other windows of this browser, at this address, to ask the server now. */
export function call(): void {
  try { const c = new BroadcastChannel(CHANNEL); c.postMessage("ask"); c.close(); } catch { /* they ask every few seconds */ }
}
function onCall(fn: () => void): () => void {
  try { const c = new BroadcastChannel(CHANNEL); c.onmessage = fn; return () => c.close(); } catch { return () => {}; }
}

/** Goes on in this window. An object, so that a test can put its own in place of leaving the page. */
export const open = {
  /** The address the server gave, loaded afresh as AWS's own way back would. Only a page of this console. */
  to(address: string) {
    if (!address.startsWith("/app/")) return;
    forgetDrafts();   // nothing is typed on a page that waits: the browser must not ask whether to stay
    const { pathname, search } = window.location;
    if (address.split("#")[0] === pathname + search) { window.history.replaceState(null, "", address); window.location.reload(); } else window.location.replace(address);
  },
};

// ---------------------------------------------------------------- another window goes on

let over = "";   // the landing another window took
const watchers = new Set<() => void>();
/** Which landing another window took, and a way to hear of it. */
export const another = { now: () => over, watch: (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; } };
const isOver = (landing: string) => { over = landing; watchers.forEach((w) => w()); };

// ---------------------------------------------------------------- a page that waits for AWS

/** How long until a waiting page asks again: quickly at first, then less and less often. */
export const pace = (waited: number) => (waited < 5 * 60_000 ? 2000 : waited < 30 * 60_000 ? 5000 : waited < 2 * 3600_000 ? 15_000 : 60_000);

/** The end of the address when AWS's link did not finish the connection: "#paste-old", "#other-account" and the like; else "". */
const unfinished = (to: string) => /#(?:paste|other-account)[a-z-]*$/.exec(to)?.[0] ?? "";

/** The page waits for AWS while `waits`: `at` is a tool's id, "budget", "sign-in" or "new-account". When AWS sent the person back, this window
 *  goes on where AWS's link leads, or, when another window of theirs was used later, says that one does.
 *  stay: for a page with a box to type in. Asked when the link did not finish the connection, with the end of its address: true when something is
 *  typed, and the page then says what the link brought without being loaded anew, which would lose it. It goes on waiting. */
export function useWaits(at: string, waits: boolean, stay?: (mark: string) => boolean): void {
  const done = useRef(false), stays = useRef(stay), unwatch = useRef(() => {});
  stays.current = stay;
  useEffect(() => () => unwatch.current(), []);
  useEffect(() => {
    if (!waits || !at || done.current || !questions.on) return;
    let id = name(), began = Date.now();
    let timer = 0, asking = false, again = false, left = false;
    const say = async (last = false) => {
      if (done.current) return;
      if (asking && !last) { again = true; return; }
      asking = true;
      clearTimeout(timer);
      const every = pace(Date.now() - began);
      const { status, said } = await ask<Said>(URL_, { at, id, every: every / 1000, used: document.hasFocus(), last }, last);
      asking = false;
      if (said?.goes_on && said.to && !done.current) {
        done.current = true;
        took(said.goes_on, id);
        call();
        leave.done();
        window.focus();
        const mark = unfinished(said.to);
        if (!mark || left || !stays.current?.(mark)) { open.to(said.to); return; }
        // It stays as it is, and waits for the next link under a new name: the old one belongs to the return that is over.
        unwatch.current();
        unwatch.current = watchTaken();
        done.current = false;
        id = name(); began = Date.now();
        timer = window.setTimeout(() => void say(), pace(0));
        return;
      }
      if (said?.over && !done.current) { done.current = true; isOver(said.over); return; }
      if (left || status === 401 || status === 403) return;
      if (again) { again = false; void say(); return; }
      timer = window.setTimeout(() => void say(), every);
    };
    const now = () => { if (document.visibilityState !== "hidden") void say(); };
    const gone = () => { void say(true); };
    const stop = onCall(() => void say());
    window.addEventListener("focus", now);
    window.addEventListener("blur", now);
    document.addEventListener("visibilitychange", now);
    window.addEventListener("pagehide", gone);
    void say();
    return () => {
      left = true;
      clearTimeout(timer);
      stop();
      window.removeEventListener("focus", now);
      window.removeEventListener("blur", now);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("pagehide", gone);
      // The page may have moved on because AWS's answer is there, a moment before the server knows of the other window: three seconds more.
      void say();
      window.setTimeout(() => void say(), 1000);
      window.setTimeout(() => void say(true), 3000);
    };
  }, [at, waits]);
}

function took(landing: string, id: string): void {
  try { sessionStorage.setItem(TOOK, JSON.stringify({ landing, id })); } catch { /* then "Go on here instead" is not noticed here */ }
}
/** In the window that went on: the person may press "Go on here instead" in the other one. Asked for ten minutes, and when it is used again. */
export function watchTaken(): () => void {
  let was: { landing: string; id: string } | null = null;
  try { was = JSON.parse(sessionStorage.getItem(TOOK) ?? "null"); sessionStorage.removeItem(TOOK); } catch { /* none */ }
  if (!was?.landing || !was.id) return () => {};
  const mine = was, began = Date.now();
  let timer = 0, off = false;
  const look = async () => {
    if (off) return;
    clearTimeout(timer);
    const { said } = await ask<Said>(URL_, mine);
    if (off) return;
    if (said?.over) { stop(); isOver(said.over); return; }
    if (Date.now() - began < 600_000) timer = window.setTimeout(() => void look(), 5000);
  };
  const heard = onCall(() => void look()), seen = () => void look();
  window.addEventListener("focus", seen);
  const stop = () => { off = true; clearTimeout(timer); heard(); window.removeEventListener("focus", seen); };
  void look();
  return stop;
}

// ---------------------------------------------------------------- the page AWS came back to

/** What the server says of the page AWS came back to. */
export interface Look { taken: boolean; /** The waiting window asks again within seconds. */ soon: boolean; signed_in: boolean;
  /** AWS's link could not be used, so the connection is not finished. */ unfinished?: boolean;
  /** What is done on AWS, when that is a tool and somebody is signed in here. */ tool?: { id: string; name: string } }
/** undefined: no answer; null: it is over, or was never there. */
export async function look(landing: string): Promise<Look | null | undefined> {
  const { status, said } = await ask<Look>(`${URL_}/${encodeURIComponent(landing)}`);
  return said ?? (status === 404 ? null : undefined);
}
/** This window goes on. "taken": another one was first. null: it could not be said. */
export async function goOnHere(landing: string, instead: boolean): Promise<"taken" | string | null> {
  const id = name();
  const { said } = await ask<{ to?: string; taken?: boolean }>(`${URL_}/${encodeURIComponent(landing)}`, { instead, id });
  if (said?.to) took(landing, id);
  if (instead && said?.to) call();
  return said?.taken ? "taken" : said?.to ?? null;
}
