// The only way the app talks to the server: its own JSON API on the same origin
// (same cookie; the server refuses posts from other sites). The server decides every rule.

import { at } from "./addresses";
import { randomName } from "./random-name";
import { forgetDrafts, whileSending } from "./drafts";
import { forgetPlaces } from "./places";
import { LONG_ADDRESS, MAX_ADDRESS, TOO_MUCH, tooMuch } from "./limits";
import { onWake, sinceWake } from "./wake";

/** An answer that is a no or a failure, with words to show the person. `status` 0: there was no answer. `fields`: what is wrong, by the form's field. */
export class ApiError extends Error {
  /** details: the technical part (an HTTP code, a tool's own words), folded away under Details. next: what the person can try.
   *  ways: the buttons a tool sent with its no to a plan, as they came (lib/plan-ways.ts reads them).
   *  why: one fixed word for the reason, where the console sends one. */
  constructor(public status: number, message: string, public fields: Record<string, string> = {}, public details?: string, public next?: string, public ways?: unknown, public why?: string) {
    super(message);
  }
  /** Seconds the console asked to be left alone before the same thing is asked again (a busy answer's Retry-After). */
  after?: number;
  /** "tool": the console's own answer about a tool that failed, so the console is there, whatever the code and Details say. */
  about?: "tool";
}

// A 401 means the sign-in session ended (Identity Center sessions last an hour). On a page that has just been opened there
// is nothing to lose: go to sign-in and come back to the same page, instead of showing "could not reach".
// On a page already in use, the page stays and one prompt asks for the sign-in (below, "A sign-in that ends mid-page").
// After Sign out in another tab (the server's tw_signed_out mark), say "signed out" instead of signing the person
// straight back in.
export const SIGNED_OUT_MARK = "tw_signed_out";
/** Whether this browser signed out in another tab. */
export function signedOutElsewhere(cookies: string = typeof document === "undefined" ? "" : document.cookie): boolean {
  return cookies.split(";").some((c) => c.trim() === SIGNED_OUT_MARK + "=1");
}

/** Where a person goes to sign in again from this page. */
export function signInAgain(): string {
  const { pathname, search, hash } = window.location;
  // A very long search would make the sign-in's own address too long: back to the page without it, else Home.
  return [at.signIn(pathname + search + hash), at.signIn(pathname)].find((to) => to.length <= MAX_ADDRESS) ?? at.signIn(at.home);
}

let sentToSignIn = false;
function toSignIn(): void {
  if (sentToSignIn || import.meta.env.MODE === "test" || typeof window === "undefined") return;
  if (window.location.pathname.startsWith("/signin")) return;
  sentToSignIn = true;
  forgetDrafts(); // the browser must not ask whether to stay
  const out = signedOutElsewhere();
  if (out) forgetPlaces();   // a sign-in that only ended keeps them: most often the same person comes back
  window.location.assign(out ? at.signedOut : signInAgain());
}

/** Sign out in another tab: this tab goes to the signed-out page at once, as it
 *  would on its own next read, with nothing typed left for the browser to ask about. */
export function signedOutInOtherTab(): void {
  if (typeof window === "undefined" || window.location.pathname.startsWith("/signin")) return;
  forgetDrafts();
  forgetPlaces();
  window.location.assign(at.signedOut);
}

// A sign-in that ends mid-page: the page keeps all it shows and all that was
// typed. A read waits and is asked again after the next sign-in, so no part of the page fails or is redrawn empty; a
// change is never sent again by itself: after the sign-in it says it was not sent. shell/SignInPrompt.tsx asks.
export const NOT_SENT = "Your sign-in had ended, so this was not sent and nothing was changed. You are signed in again: press the button again.";
class SignInEnded extends Error {}
/** The server has answered this page as signed in at least once since it was opened. */
let known = false;
let ended = false;
/** Moves on with every sign-in seen, so a late 401 to a request from before it does not ask again. */
let signIns = 0;
let waiting: (() => void)[] = [];
const watchers = new Set<() => void>();
const tell = () => watchers.forEach((w) => w());

/** Whether the page waits for the person to sign in again. */
export const signInHasEnded = () => ended;
/** Calls `w` each time the sign-in ends or comes back; what it returns stops that. */
export function watchSignIn(w: () => void): () => void {
  watchers.add(w);
  return () => { watchers.delete(w); };
}
function signedInAgain(since: number): Promise<void> {
  if (since !== signIns) return Promise.resolve();
  const wait = new Promise<void>((go) => { waiting.push(go); });
  if (!ended) { ended = true; tell(); }
  return wait;
}
/** The same person is signed in again: the page goes on, and the reads that waited are asked again. */
export function goOn(): void {
  signIns++;
  ended = false;
  const go = waiting;
  waiting = [];
  tell();
  go.forEach((g) => g());
}
/** How long a look whether the console is there waits: a line that takes no answer must not hold the next look up. */
export const LOOK_SECONDS = 15;
function giveUpAfter(seconds: number): AbortSignal {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), seconds * 1000);
  return stop.signal;
}
/** Who is signed in now (their ID), null while nobody is, undefined while the console cannot be reached. */
export async function whoIsIn(): Promise<string | null | undefined> {
  return (await lookIn()).who;
}
/** The same look, with the wait the console named when it answered busy: seconds, undefined when it is not busy or named none. */
export async function lookIn(): Promise<{ who: string | null | undefined; busy?: number }> {
  try {
    const r = await fetch(at.me, { credentials: "same-origin", headers: { Accept: "application/json" }, signal: giveUpAfter(LOOK_SECONDS) });
    if (r.status === 401 && signedOutElsewhere()) toSignIn();
    if (!r.ok) return { who: r.status >= 502 && r.status <= 504 ? undefined : null, busy: namedWait(r) };
    const id = at.readMe(await r.json())?.person?.id;
    return { who: typeof id === "string" ? id : null };
  } catch {
    return { who: undefined };
  }
}
/** Tests only: as if the page had just been opened. */
export function freshPage(): void {
  forgetDrafts();
  known = ended = false;
  waiting = [];
  tell();
}

// The console did not answer at all (no network, the server restarting): one plain sentence, not the browser's
// "Failed to fetch".
export const UNREACHABLE = "Could not reach the console. Check the connection and try again.";
// A change whose answer never came back may have arrived all the same, so it never reads "try again".
// A plan changes nothing and can simply be asked for again.
export const UNREACHABLE_CHANGE = "Could not reach the console. The change may still have gone through: look again before you redo it.";
/** Sent as a change but safe to send again: a plan, and opening the Install panel. */
const CHANGES_NOTHING = /\/plan$|\/query\/check$|^\/api\/v1\/install$|\/manage-many\/(form|plan\/[^/]+\/leave-out)$/;
function unreachable(e: unknown, words: string): never {
  throw new ApiError(0, words, {}, e instanceof Error && e.message ? e.message : undefined);
}

// A failure whose answer has no words of the console's own (a proxy's error page in front of the console, a
// server restarting): plain words by its code; the code goes under Details.
export const BY_CODE: Record<number, string> = {
  403: "The console did not allow this.",
  404: "The console has no such address. Reload the page.",
  413: TOO_MUCH,
  414: LONG_ADDRESS,
  431: LONG_ADDRESS,
  429: "The console is busy. Try again in a minute.",
  502: "The console is not answering just now (it may be restarting). Try again in a minute.",
  503: "The console is not answering just now (it may be restarting). Try again in a minute.",
  504: "The console took too long to answer. Try again in a minute.",
};
/** For a failure with no words of its own and a code that says nothing either. */
export const FAILED = "Something went wrong in the console. Try again. If it keeps happening, the console's log says why.";
// A success the page cannot read (an HTML page where JSON was due, nothing at all): never taken as done.
export const UNREADABLE = "The console sent an answer this page cannot read. Reload the page to see where things stand.";
// No answer in time: a read can simply be tried again; a change may still go through on the server.
export const SLOW_READ = "The console took too long to answer. Try again in a minute.";
export const SLOW_CHANGE = "The console took too long to answer. The change may still go through: look again before you redo it.";
// Seconds the page waits: a read; a change (a chat send may take up to ten minutes on the server).
export const READ_SECONDS = 60;
export const CHANGE_SECONDS = 660;
// After the computer slept the line an answer was to come on is often dead, and the
// browser does not say so. A read is asked again at once. A change is never sent again: it gets this long for its answer, then
// the page says it is not known, instead of "Saving…" for eleven minutes.
export const CHANGE_SECONDS_AWAKE = 30;
/** The network takes a moment to come back too: a read dropped within this time of waking is asked again, not failed. */
export const WAKING_MS = 15_000;
/** A read given up because the tab came back: it is asked again. */
class Woken extends Error {}

function words(body: unknown): string | undefined {
  const e = body && typeof body === "object" ? (body as Record<string, unknown>).error : undefined;
  return typeof e === "string" && e.trim() ? e : undefined;
}

async function handle<T>(r: Response, path: string): Promise<T> {
  if (r.status === 401) {
    if (known && !signedOutElsewhere()) throw new SignInEnded();
    toSignIn();
  }
  if (r.ok && path.startsWith(at.api)) known = true;
  const wait = namedWait(r);
  const text = await r.text();
  let body: unknown;
  let json = true;
  try { body = JSON.parse(text); } catch { json = false; body = {}; }
  const doc = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  if (!r.ok) {
    const own = words(doc);
    const fields = doc.fields && typeof doc.fields === "object" && !Array.isArray(doc.fields) ? doc.fields as Record<string, string> : {};
    const details = typeof doc.details === "string" && doc.details ? doc.details : own ? undefined : `HTTP ${r.status}`;
    const refusal = new ApiError(r.status, own || BY_CODE[r.status] || FAILED, fields, details, typeof doc.next === "string" && doc.next ? doc.next : undefined, doc.ways, typeof doc.why === "string" ? doc.why : undefined);
    refusal.after = wait;
    if (doc.about === "tool") refusal.about = "tool";
    throw refusal;
  }
  if (!json) throw new ApiError(r.status, UNREADABLE, {}, `HTTP ${r.status}, ${text ? "not JSON" : "no answer"}`);
  return body as T;
}

/** The wait a busy answer names, in whole seconds; undefined when it names none (or a date, which the console never sends). */
function namedWait(r: Response): number | undefined {
  const named = r.status === 429 ? r.headers.get("Retry-After")?.trim() : undefined;
  return named && /^\d{1,6}$/.test(named) ? Number(named) : undefined;
}

/** An answer that came as one of several (lib/together.ts), read as if it had come alone. */
export const answered = handle;

/** Requests on their way that are no plain read, a plan and a piece of a file too. */
let changes = 0;
/** Whether a request that may change something is still on its way. */
export const changing = () => changes > 0;

async function call<T>(path: string, init: RequestInit, seconds: number, slow: string, dropped = UNREACHABLE, left?: AbortSignal): Promise<T> {
  const read = !init.method;
  const stop = new AbortController();
  const leave = () => stop.abort();
  if (left?.aborted) leave();
  left?.addEventListener("abort", leave);
  let late = false;
  let woken = false, waited = seconds;
  const giveUp = () => { late = true; stop.abort(); };
  let timer = setTimeout(giveUp, seconds * 1000);
  const awake = onWake(({ slept }) => {
    if (read) { woken = true; stop.abort(); return; }
    if (!slept) return;
    waited = CHANGE_SECONDS_AWAKE;
    clearTimeout(timer);
    timer = setTimeout(giveUp, waited * 1000);
  });
  if (!read) changes++;
  try {
    // A refusal or failure in words comes back as it is; anything else that breaks (no answer, the connection
    // dropped part-way through the answer, the deadline) is the plain sentence for it.
    return await fetch(path, { credentials: "same-origin", ...init, signal: stop.signal }).then((r) => handle<T>(r, path));
  } catch (e) {
    if (e instanceof ApiError || e instanceof SignInEnded) throw e;
    if (left?.aborted) throw e;   // the page was left: nobody waits for it
    if (woken) throw new Woken();
    if (late) throw new ApiError(0, slow, {}, `No answer in ${waited} seconds`);
    return unreachable(e, dropped);
  } finally {
    if (!read) changes--;
    clearTimeout(timer);
    awake();
    left?.removeEventListener("abort", leave);
  }
}

/** A read that was dropped is asked once more after this long; a change never is. */
export const ASK_AGAIN_MS = 1_000;

// A busy answer (429 with Retry-After: the console has too many requests at work, tidewater_console/held.py) changed nothing
// and names a wait. A read waits that long and asks again by itself, so a short squeeze passes without the person pressing
// "Try again". Still busy after BUSY_ASKS more tries, or a wait longer than BUSY_WAIT_MOST: the busy words go to the page as
// before. A change is never sent again by itself.
/** How often a read is asked again after busy answers, and the longest named wait (seconds) it sits out. */
export const BUSY_ASKS = 3, BUSY_WAIT_MOST = 60;
/** Reads refused in the same moment do not all come back in the same moment: up to this much more, in ms. */
export const BUSY_SPREAD_MS = 1_000;
/** How long to stay away after a busy answer that named this many seconds, in ms. */
export const busyWait = (seconds: number) => Math.max(seconds, 1) * 1000 + Math.random() * BUSY_SPREAD_MS;
/** Waits; false when the page was left meanwhile. */
function sitOut(ms: number, left?: AbortSignal): Promise<boolean> {
  return new Promise((go) => {
    if (left?.aborted) { go(false); return; }
    const gone = () => { clearTimeout(timer); go(false); };
    const timer = setTimeout(() => { left?.removeEventListener("abort", gone); go(true); }, ms);
    left?.addEventListener("abort", gone, { once: true });
  });
}

/** `left` ends the read when nobody waits for it any more, so its place among the browser's few requests is free. */
export async function getJson<T>(path: string, left?: AbortSignal, seconds = READ_SECONDS): Promise<T> {
  if (path.length > MAX_ADDRESS) throw new ApiError(414, LONG_ADDRESS);
  let dropped = false, busy = 0;
  for (;;) {
    const since = signIns;
    try {
      return await call<T>(path, { headers: { Accept: "application/json" } }, seconds, SLOW_READ, UNREACHABLE, left);
    } catch (e) {
      if (e instanceof SignInEnded) {
        await signedInAgain(since);
      } else if (e instanceof Woken) {
        continue;
      } else if ((!dropped || sinceWake() < WAKING_MS) && e instanceof ApiError && e.message === UNREACHABLE) {
        dropped = sinceWake() >= WAKING_MS;
        await new Promise((go) => setTimeout(go, ASK_AGAIN_MS));
      } else if (e instanceof ApiError && e.status === 429 && e.after !== undefined && e.after <= BUSY_WAIT_MOST && busy < BUSY_ASKS) {
        busy++;
        if (!await sitOut(busyWait(e.after), left)) throw e;
      } else throw e;
    }
  }
}

/** Names one press. A browser sends a change again by itself when the line is cut before the answer (Chromium does, up to six
 *  times): the console knows it by this and gives the first answer again (tidewater_console/once.py). Not crypto.randomUUID: a
 *  console opened by plain http has none. */
export const pressId = () => randomName();

async function send<T>(method: string, path: string, body: unknown): Promise<T> {
  const text = JSON.stringify(body);
  if (text && tooMuch(text)) throw new ApiError(413, TOO_MUCH);
  return change<T>(method, path, text, "application/json");
}

async function change<T>(method: string, path: string, body: BodyInit, type: string): Promise<T> {
  const since = signIns;
  try {
    const sent = call<T>(path, {
      method,
      headers: { "Content-Type": type, Accept: "application/json", "X-Tidewater-Once": pressId() },
      body,
    }, CHANGE_SECONDS, SLOW_CHANGE, CHANGES_NOTHING.test(path) ? UNREACHABLE : UNREACHABLE_CHANGE);
    return await (CHANGES_NOTHING.test(path) ? sent : whileSending(sent));
  } catch (e) {
    if (!(e instanceof SignInEnded)) throw e;
    // The server asks for the sign-in before it reads a change, so nothing happened there.
    await signedInAgain(since);
    throw new ApiError(401, NOT_SENT);
  }
}

/** Sends a change that replaces what is there. Sent once: after a dropped line it is never sent again by itself. */
export function putJson<T>(path: string, body: unknown): Promise<T> {
  return send<T>("PUT", path, body);
}

/** Sends a change to a part of what is there, once, as putJson does. */
export function patchJson<T>(path: string, body: unknown): Promise<T> {
  return send<T>("PATCH", path, body);
}

/** Asks for a plan or sends a change, once, as putJson does. Without an answer the error says whether something may have changed. */
export function postJson<T>(path: string, body: unknown): Promise<T> {
  return send<T>("POST", path, body);
}

/** A file the person picked, sent as it is (Settings > Sign-in: AWS's metadata file). */
export function postFile<T>(path: string, file: Blob): Promise<T> {
  return change<T>("POST", path, file, "application/xml");
}

/** One piece of a file on its way to a tool (lib/uploads.ts). The same piece sent again takes the place of the first, so after a
 *  sign-in that had ended it is simply sent again. `left` is the person's Stop. */
export async function putPiece<T>(path: string, piece: Blob, sum: string | undefined, left: AbortSignal): Promise<T> {
  for (;;) {
    const since = signIns;
    try {
      return await call<T>(path, { method: "PUT", body: piece,
        headers: { "Content-Type": "application/octet-stream", Accept: "application/json", ...(sum ? { "X-Tidewater-Sha256": sum } : {}) } },
      CHANGE_SECONDS, SLOW_READ, UNREACHABLE, left);
    } catch (e) {
      if (!(e instanceof SignInEnded)) throw e;
      await signedInAgain(since);
      if (left.aborted) throw e;
    }
  }
}

/** A file the console offers, read first so a refusal is said on the page and not saved as the file. When the sign-in had ended it
 *  waits for the next one, as every read does. */
export async function getFile(path: string): Promise<Blob> {
  for (;;) {
    const since = signIns;
    const r = await fetch(path, { credentials: "same-origin" }).catch((e) => unreachable(e, UNREACHABLE));
    if (r.ok) return r.blob();
    try {
      return await handle<never>(r, path);
    } catch (e) {
      if (!(e instanceof SignInEnded)) throw e;
      await signedInAgain(since);
    }
  }
}
