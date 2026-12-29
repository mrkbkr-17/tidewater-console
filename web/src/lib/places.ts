import { createContext, createElement, useCallback, useContext, useLayoutEffect, useState, type ReactElement, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

// Where a person was on each page they opened: how far down it, the range or
// switch picked on a chart, how much of a long list was shown, the pop-up card open on it and how far down that card. One record per step of the browser's history, so Back,
// Forward and a reload bring that visit back, while the same page opened from the menu starts afresh. Kept for this tab
// only (sessionStorage); it holds a page's address, a number, the keys of picks, and for an open card which of the tool's
// pages it shows and its title, never anything typed.

const KEY = "tidewater.places";
/** Whose places these are: the person's ID. */
const WHOSE = "tidewater.places.person";
/** Steps remembered; the oldest go first. */
export const PLACES_MAX = 60;
/** How long a page may take to become long enough again, and how long its place is held once reached. */
const WAIT = 10_000, HOLD = 500;

interface Place { y?: number; kept?: Record<string, unknown> }
let places = new Map<string, Place>();
/** The step whose page is on the screen; "" before the first. */
let at = "";
let stopRestoring: (() => void) | null = null;

const idOf = (key: string, path: string) => `${key} ${path}`;
const pathOf = (id: string) => id.slice(id.indexOf(" ") + 1);
/** The step the browser is on now, as the router names it (a part is drawn before the frame hears of the new address). */
const hereId = () => idOf((window.history.state as { key?: string } | null)?.key ?? "default",
  window.location.pathname.replace(/^\/app(?=\/|$)/, "") || "/");

function put(id: string, change: Place): void {
  const p = { ...places.get(id), ...change };
  places.delete(id);
  places.set(id, p);
  while (places.size > PLACES_MAX) places.delete(places.keys().next().value!);
}

function save(): boolean {
  try { sessionStorage.setItem(KEY, JSON.stringify([...places])); return true; } catch { return false; }
}

function load(): Map<string, Place> {
  try {
    const all: unknown = JSON.parse(sessionStorage.getItem(KEY) || "[]");
    if (!Array.isArray(all)) return new Map();
    return new Map(all.filter((x): x is [string, Place] => Array.isArray(x) && typeof x[0] === "string" && !!x[1] && typeof x[1] === "object"));
  } catch { return new Map(); }
}

/** As the console loads: a reload, or Back from another site, goes on where it was; an address opened anew starts afresh. */
export function startPlaces(): void {
  stopRestoring?.();
  places = load();
  at = "";
  const how = (performance.getEntriesByType?.("navigation")?.[0] as PerformanceNavigationTiming | undefined)?.type;
  if (how !== "reload" && how !== "back_forward") places.delete(hereId());
}

/** Signed out, or someone else is signed in: nothing of the last person's visit is left. */
export function forgetPlaces(): void {
  places.clear();
  save();
  try { sessionStorage.removeItem(WHOSE); } catch { /* storage is off: nothing was kept */ }
}

/** Once the person is known after a page load: a sign-in that only ran out keeps the places, and somebody else may have
 *  signed in since. Theirs are forgotten then. True when the page on the screen had picks or a card of the last person's:
 *  it may be drawn with them already, so it has to be loaded afresh. */
export function placesAreFor(person: string): boolean {
  try {
    const before = sessionStorage.getItem(WHOSE);
    const others = !!before && before !== person;
    const drawn = others && Object.keys(places.get(hereId())?.kept ?? {}).length > 0;
    if (others) forgetPlaces();
    sessionStorage.setItem(WHOSE, person);
    return drawn;
  } catch { return false; }
}

const scrollTo = (y: number) => { if (Math.round(window.scrollY) !== Math.round(y)) window.scrollTo({ top: y, behavior: "instant" }); };

/** Goes to `y` as soon as the page is long enough, since most of it is read after it is drawn. The person's own scroll,
 *  press or key ends it at once: nobody is pulled away from where they went meanwhile. With `box` it is a pop-up card's
 *  own scrolling part that is moved, and anything else that moves it meanwhile (a chart brought into sight) is undone. */
function restore(y: number, box?: HTMLElement, ended?: () => void): () => void {
  const go = () => {
    if (!box) scrollTo(y);
    else if (Math.round(box.scrollTop) !== Math.round(y)) box.scrollTop = y;
    if (!reached && Math.abs((box ? box.scrollTop : window.scrollY) - y) < 2) {
      reached = true;
      clearTimeout(timer);
      timer = setTimeout(stop, HOLD);
    }
  };
  const theirs = ["wheel", "touchstart", "pointerdown", "keydown"];
  const stop = () => {
    clearTimeout(timer);
    seen?.disconnect();
    grown?.disconnect();
    box?.removeEventListener("scroll", go);
    for (const e of theirs) window.removeEventListener(e, stop, true);
    if (box) ended?.();
    else stopRestoring = null;
  };
  let reached = false;
  let timer = setTimeout(stop, WAIT);
  const seen = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(go);
  // A card's scrolling part keeps its own size while what it holds grows: its parts are watched, the new ones too.
  const watch = () => { if (box) for (const c of Array.from(box.children)) seen?.observe(c); };
  const grown = !box || typeof MutationObserver === "undefined" ? null : new MutationObserver(() => { watch(); go(); });
  seen?.observe(box ?? document.body);
  watch();
  grown?.observe(box!, { childList: true, subtree: true });
  box?.addEventListener("scroll", go, { passive: true });
  for (const e of theirs) window.addEventListener(e, stop, { capture: true, passive: true });
  if (!box) stopRestoring = stop;
  go();
  return stop;
}

/** The frame's part: each page opened starts at its top, and Back, Forward and a reload return to the place it was left at. */
export function useScrollPlace(): void {
  const { key, pathname, hash } = useLocation();
  const how = useNavigationType();
  useLayoutEffect(() => {
    const id = idOf(key, pathname), was = at;
    if (was === id) return;
    at = id;
    const samePage = pathOf(was) === pathname;
    // A filter or a tab changes the address of the page one is on: the visit goes on, place and picks with it. So does a
    // link to a part of the page (Skip to the page), which the browser itself goes to.
    if (was && samePage && (how !== "POP" || hash)) {
      const p = places.get(was);
      if (p) put(id, p);
      if (how === "REPLACE") places.delete(was);
      return;
    }
    stopRestoring?.();
    const y = how === "POP" ? places.get(id)?.y : undefined;
    if (y !== undefined) restore(y);
    else if (was && !samePage) scrollTo(0);
  }, [key, pathname, hash, how]);
  useLayoutEffect(() => {
    // While a page is brought back it is still short, and the browser cuts the place to fit: that is not where one was.
    const scrolled = () => { if (at && !stopRestoring) put(at, { y: window.scrollY }); };
    const leaving = () => { save(); };
    window.addEventListener("scroll", scrolled, { passive: true });
    window.addEventListener("pagehide", leaving);
    // The browser's own way knows nothing of pages read after they are drawn. With storage off it is left on, for reloads.
    const before = window.history.scrollRestoration;
    if (save()) window.history.scrollRestoration = "manual";
    return () => {
      window.removeEventListener("scroll", scrolled);
      window.removeEventListener("pagehide", leaving);
      window.history.scrollRestoration = before;
      stopRestoring?.();
    };
  }, []);
}

/** State that belongs to this visit of the page: Back, Forward and a reload bring it back. `name` is its own on the page;
 *  `fits` says whether a kept value can still be used (a tool may no longer offer that range). */
export function useKept<T>(name: string, start: T, fits: (v: unknown) => boolean): [T, (v: T) => void] {
  const full = useContext(Scope) + name;
  const [value, set] = useState<T>(() => {
    const was = places.get(hereId())?.kept?.[full];
    return was !== undefined && fits(was) ? was as T : start;
  });
  const keep = useCallback((v: T) => {
    const id = hereId();
    put(id, { kept: { ...places.get(id)?.kept, [full]: v } });
    set(v);
  }, [full]);
  return [value, keep];
}

/** What is kept inside a pop-up card is named apart from the page under it, which may hold a part of the same name. */
const Scope = createContext("");
export function KeptScope({ name, children }: { name: string; children: ReactNode }) {
  return createElement(Scope.Provider, { value: `${useContext(Scope)}${name}>` }, children);
}

const shut = (v: unknown) => !v || (Array.isArray(v) && !v.length);

/** A pop-up card of this visit: Back, Forward and a reload open it again, with what was
 *  picked inside it (its parts go in <KeptScope name={name}>). Closing it forgets those picks: a card opened by hand starts
 *  afresh, as it always did. `closed` is the value of no card (null, false or an empty list). */
export function useKeptCard<T>(name: string, closed: T, fits: (v: unknown) => boolean): [T, (v: T) => void] {
  const full = useContext(Scope) + name;
  const [value, set] = useState<T>(() => {
    const was = places.get(hereId())?.kept?.[full];
    return was !== undefined && !shut(was) && fits(was) ? was as T : closed;
  });
  const keep = useCallback((v: T) => {
    const id = hereId(), kept = { ...places.get(id)?.kept };
    if (shut(v)) for (const k of Object.keys(kept)) if (k === full || k.startsWith(full + ">")) delete kept[k];
    if (!shut(v)) kept[full] = v;
    put(id, { kept });
    set(v);
  }, [full]);
  return [value, keep];
}

/** The scrolling part of the pop-up card one is in (ui/sheet.tsx gives it); null outside a card. */
export const CardBox = createContext<HTMLElement | null>(null);
const SCROLL = "(scroll)";

/** Forgets what was kept under one name of the part one is in: a page left inside a list's card by its "Back to",
 *  so the next page opened at that depth starts afresh, as a card closed does. */
export function useForgetKept(): (name: string) => void {
  const scope = useContext(Scope);
  return useCallback((name: string) => {
    const id = hereId(), kept = { ...places.get(id)?.kept }, under = `${scope}${name}>`;
    const gone = Object.keys(kept).filter((k) => k.startsWith(under));
    if (!gone.length) return;
    for (const k of gone) delete kept[k];
    put(id, { kept });
  }, [scope]);
}

/** Forgets the open card one is in, with all that was kept in it: it makes room for a page of its own, and Back from there would
 *  open it again, which would lead straight on to that page once more. */
export function useForgetCard(): () => void {
  const scope = useContext(Scope);
  return useCallback(() => {
    const id = hereId(), kept = { ...places.get(id)?.kept };
    const cards = Object.keys(kept).filter((k) => scope.startsWith(k + ">"));
    if (!cards.length) return;
    for (const k of Object.keys(kept)) if (cards.some((card) => k === card || k.startsWith(card + ">"))) delete kept[k];
    put(id, { kept });
  }, [scope]);
}

/** How far down a pop-up card of this visit was scrolled: inside the card's <KeptScope>, so
 *  Back, Forward and a reload open the card where it was left, and closing it forgets that with its picks. A card opened
 *  by hand starts at its top as it always did, and so does a further page opened inside a list's card; the page before
 *  keeps its place meanwhile, so "Back to" it is where it was left. */
export function KeptScroll(): ReactElement | null {
  const scope = useContext(Scope);
  // Outside a kept card (the same part drawn in a card that does not come back) there is nothing to keep.
  return scope ? createElement(ScrollKeeper, { key: scope, full: scope + SCROLL }) : null;
}

/** Whether the pop-up card one is in came back with the place it was left at.
 *  Its very top is such a place too: a part that would bring something of its own into sight (the chart a card was opened
 *  at) leaves the card where the person left it. Read once, as the part is drawn; false in a card opened by hand. */
export function useLeftPlace(): boolean {
  const scope = useContext(Scope);
  return useState(() => {
    const was = scope ? places.get(hereId())?.kept?.[scope + SCROLL] : undefined;
    return typeof was === "number" && Number.isFinite(was) && was >= 0;
  })[0];
}

function ScrollKeeper({ full }: { full: string }): null {
  const box = useContext(CardBox);
  // Read once, as the card is drawn: what is kept below goes when this part does.
  const [was] = useState<unknown>(() => places.get(hereId())?.kept?.[full]);
  useLayoutEffect(() => {
    if (!box) return;
    const id = hereId();
    const keep = (y: number) => put(id, { kept: { ...places.get(id)?.kept, [full]: y } });
    const y = typeof was === "number" && Number.isFinite(was) && was > 0 ? was : undefined;
    let restoring = y !== undefined;
    if (y !== undefined) keep(y);
    // Another page drawn in the same card (a further page, or "Back to" one left at its top) starts at its top.
    else if (box.scrollTop) box.scrollTop = 0;
    // While the card is brought back it is still short, and the browser cuts the place to fit: that is not where one was.
    const scrolled = () => { if (!restoring && hereId() === id) keep(box.scrollTop); };
    box.addEventListener("scroll", scrolled, { passive: true });
    const stop = y === undefined ? null : restore(y, box, () => { restoring = false; });
    return () => {
      stop?.();
      box.removeEventListener("scroll", scrolled);
      // What is kept stays: for Back, and for "Back to" this page from a further one opened inside the card. A card
      // closed forgets it (useKeptCard), a page left by "Back to" too (useForgetKept).
    };
  }, [box, full, was]);
  return null;
}