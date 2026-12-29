import { useCallback, useEffect, useRef, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { pageDirection } from "./direction";
import { withHeld } from "./shortcuts";

// Where the keyboard is. The browser drops focus to nowhere when the focused
// control is switched off or taken away: a button held while it works, a link whose page is replaced, a card closed
// after its opener went. One watcher for the whole console puts it back, so no page has to think of it.

const MAIN = "content";
const DIALOG = '[role="dialog"]';
/** The last control that had focus, the last one outside any pop-up card, and the page it was on. */
let last: HTMLElement | null = null;
let outside: HTMLElement | null = null;
let page = "";

/** Nothing has focus. A control just switched off still counts as focused for a moment, and is about to lose it. */
export const nowhere = () => {
  const at = document.activeElement;
  return !at || at === document.body || at.matches(":disabled");
};
const usable = (el: HTMLElement | null) => !!el?.isConnected && !el.matches(":disabled");

/** The start of the page: where the skip link goes, and where focus goes when its control is gone. */
export function focusPage(options?: FocusOptions) {
  document.getElementById(MAIN)?.focus(options);
}

/** The control a pop-up card was opened from, for when the card itself opened from another card that has closed. */
export const lastOutside = () => outside;

/** Give focus back when a card closes: the first of these that can take it, else the start of the page. */
export function giveBack(to: (HTMLElement | null)[]) {
  // Another card is open (this one opened it, or lies on top of it): focus stays with that one.
  const card = [...document.querySelectorAll<HTMLElement>(DIALOG)].pop();
  const target = to.find((el) => usable(el) && (!card || card.contains(el)));
  if (target) target.focus();
  else if (card) {
    // Focus already placed inside the card that stays (a new card opened at once, at its own starting field) is left
    // there. Otherwise the card behind is still open and its last place is gone (a sign-in prompt closed after a
    // form's button was switched off): start at the first control that can take focus, so the keyboard is never
    // left on the page body.
    if (card.contains(document.activeElement)) return;
    const first = [...card.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])',
    )].find((el) => usable(el) && !el.hidden && el.getAttribute("type") !== "hidden");
    (first || card).focus({ preventScroll: true });
  } else focusPage();
}

/**
 * A control about to go because it did its work (Try again, once the page is there): the keyboard stays where it was. Called while
 * the control is still in the page; does nothing when it does not have focus, or when focus or the page has moved on.
 * The nearest card, pop-up or page around it that is still there takes focus; with none, the first control beside it.
 */
export function stayNear(el: HTMLElement) {
  if (document.activeElement !== el) return;
  const around: HTMLElement[] = [];
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) around.push(p);
  const path = window.location.pathname;
  queueMicrotask(() => {
    const left = around.filter((p) => p.isConnected);
    const place = left.find((p) => p.matches(`section, ${DIALOG}, #${MAIN}`));
    // The pop-up library may have put focus on the pop-up itself a moment before.
    if (!(nowhere() || document.activeElement?.matches(DIALOG)) || path !== window.location.pathname) return;
    // A pop-up that names where it starts (the search box) starts there again.
    const to = (place?.matches(DIALOG) && place.querySelector<HTMLElement>("[data-initial-focus]:not(:disabled)")) || place
      || left[0]?.querySelector<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)");
    if (!to) return;
    takeFocus(to);
  });
}

/** Focus without a scroll, also for a part of the page that is no control: it can take focus until it is left. */
function takeFocus(to: HTMLElement) {
  if (!to.hasAttribute("tabindex") && !to.matches("a[href], button, input, select, textarea")) {
    to.tabIndex = -1;
    to.addEventListener("blur", () => to.removeAttribute("tabindex"), { once: true });
  }
  to.focus({ preventScroll: true });
}

/**
 * For a control's onBlur that changes the page (a list that shuts, a reading that goes): runs once the keyboard is where it went.
 * While it is on its way nothing has focus, and what is taken off the page just then makes the pop-up library put the keyboard
 * back at the pop-up's start, so nobody could Tab past the control. Before the press that took the keyboard away is a click, so
 * a form is sent with what the box was left with. Not run for a switch to another window.
 */
export const onceLeft = (run: () => void) => (e: ReactFocusEvent<Element>) => {
  const el = e.currentTarget;
  const there = () => {
    clearTimeout(timer);
    document.removeEventListener("focusin", there, true);
    if (el.isConnected && document.activeElement !== el) run();
  };
  // The next control has it now, or, a moment later, none took it (a press on the page's empty part).
  document.addEventListener("focusin", there, true);
  const timer = setTimeout(there, 0);
};

const RELEASE = ["pointerup", "pointercancel"];

/**
 * For a change that moves the page as a control is left by a press somewhere else: made while the button is still down, it slides
 * what was pressed from under the mouse and the click is lost. What this gives back holds the change until the button comes up: what
 * the click is for is settled by then, and a form sent by that very click has the change. Not in the click itself: drawing a radio
 * button again just then undoes its new tick. Left without a press (Tab), the change comes a moment later.
 */
export function useOnRelease() {
  const down = useRef(false);
  useEffect(() => {
    const on = () => { down.current = true; };
    const off = () => { down.current = false; };
    document.addEventListener("pointerdown", on, true);
    for (const end of RELEASE) document.addEventListener(end, off, true);
    return () => {
      document.removeEventListener("pointerdown", on, true);
      for (const end of RELEASE) document.removeEventListener(end, off, true);
    };
  }, []);
  return useCallback((run: () => void) => {
    const held = new AbortController(), on = { capture: true, signal: held.signal };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const now = () => { clearTimeout(timer); held.abort(); flushSync(run); };
    const soon = () => { clearTimeout(timer); timer = setTimeout(now, 0); };
    // A finger's tap gives focus and this event after its own release, so it is listened for then too.
    document.addEventListener("mouseup", now, on);
    if (!down.current) { soon(); return; }
    for (const end of RELEASE) document.addEventListener(end, soon, on);
    // A pull-down's open list can swallow the release: its pick, or the next key that leaves or sends, ends the wait.
    document.addEventListener("change", soon, on);
    document.addEventListener("keydown", (e) => { if (e.key === "Tab" || e.key === "Enter") now(); }, on);
  }, []);
}

/** Presses that only shut an open list: a pop-up card stays open for them, as it does for a list's Escape (ui/sheet.tsx). */
export const shutAList = new WeakSet<Event>();

/**
 * Once Tab has moved the keyboard: its mark is shown, and the whole control is in sight. Chromium does both itself. Firefox shows
 * no mark when Tab leaves the keyboard where code had put it (a pop-up opened with the mouse that has one button, or the round
 * back to a pop-up's first button), and scrolls to a control only when none of it is in sight, so one half under the window's
 * foot or the phone's tab bar stayed there. Safari's engine leaves a box to type in under the tab bar.
 */
function afterTab() {
  const at = document.activeElement;
  if (!(at instanceof HTMLElement || at instanceof SVGElement) || at === document.body) return;
  let marked = true;
  try { marked = at.matches(":focus-visible"); } catch { /* a browser that does not know the word */ }
  // Only Firefox reads `focusVisible`; where the mark is shown already nothing is asked.
  // It has to be given anew: asked of the control that has the keyboard already, Firefox changes nothing.
  if (!marked) { at.blur(); at.focus({ preventScroll: true, focusVisible: true } as FocusOptions); }
  // A box to tick kept only for screen readers is a dot: its label carries the mark, so that is what has to be in sight.
  const seen = at.matches(".sr-only") ? at.closest("label") || at.parentElement || at : at;
  seen.scrollIntoView?.({ block: "nearest", inline: "nearest" });   // keeps to the page's scroll-padding (index.css)
}

/** Start watching; returns the stop. */
export function watchFocus() {
  let pressing = false, tabbing = false;
  // Focus on its way to another control, or out of the page by Tab, is not lost: nothing to put back. A list that shuts as its box is
  // left changes the page in the very moment between the two, when nothing has focus, so the box took the keyboard back
  // and nobody could Tab past it.
  const onLeave = (e: FocusEvent) => { if (e.relatedTarget || tabbing) last = null; };
  const onKey = (e: KeyboardEvent) => {
    pressing = false;
    if (e.key !== "Tab") return;
    tabbing = true;
    setTimeout(() => { tabbing = false; afterTab(); }, 0);   // the browser moves focus before this runs
  };
  const onFocus = (e: FocusEvent) => {
    if (!(e.target instanceof HTMLElement)) return;
    // The browser scrolls only the line being typed on into sight, which left the foot of a tall box under the phone's
    // tab bar. Not while a mouse is pressed: the box would move from under it.
    if (!pressing && e.target.matches("textarea") && e.target.offsetHeight < window.innerHeight / 2) e.target.scrollIntoView?.({ block: "nearest" });
    last = e.target;
    page = window.location.pathname;
    if (!last.closest(DIALOG)) outside = last;
  };
  // A press on an empty part of the page takes focus away on purpose.
  const onPress = (e: Event) => {
    pressing = true;
    last = null;
    if (!(e.target instanceof Element && e.target.closest(DIALOG))) outside = null;
  };
  const onRelease = () => { pressing = false; };
  const settle = () => {
    if (!last || !nowhere()) return;
    if (usable(last)) last.focus({ preventScroll: true });
    // Gone with its page: start at the new page. Gone from a page that stayed, the browser goes on from its place.
    else if (!last.isConnected && page !== window.location.pathname && !document.querySelector(DIALOG)) {
      last = null;
      focusPage({ preventScroll: true });   // Back may be on its way to the place the page was left at (places.ts)
    }
  };
  const seen = new MutationObserver(settle);
  seen.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
  document.addEventListener("focusin", onFocus);
  document.addEventListener("focusout", onLeave, true);
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("pointerdown", onPress, true);
  for (const end of ["pointerup", "pointercancel"]) document.addEventListener(end, onRelease, true);
  return () => {
    seen.disconnect();
    document.removeEventListener("focusin", onFocus);
    document.removeEventListener("focusout", onLeave, true);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("pointerdown", onPress, true);
    for (const end of ["pointerup", "pointercancel"]) document.removeEventListener(end, onRelease, true);
    last = outside = null;
  };
}

/** Arrow keys, Home and End move between the options of a group drawn as buttons. They only move: Enter or Space picks,
 *  since a pick here can save at once. */
export function arrowKeys(role: "radio" | "tab") {
  return (e: ReactKeyboardEvent<HTMLElement>) => {
    if (withHeld(e)) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>(`[role="${role}"]:not(:disabled)`)];
    const at = all.indexOf(e.target as HTMLElement);
    if (at < 0) return;
    // On a right-to-left page the next option is on the left.
    const [next, before] = pageDirection() === "rtl" ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];
    const to = e.key === next || e.key === "ArrowDown" ? (at + 1) % all.length
      : e.key === before || e.key === "ArrowUp" ? (at - 1 + all.length) % all.length
        : e.key === "Home" ? 0 : e.key === "End" ? all.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    all[to].focus();
  };
}

const TEXT_BOX = "textarea, select, input:not([type=checkbox]):not([type=radio])";

/**
 * After a refused form: the keyboard goes to the first field (as drawn) that is wrong, where its reason is read out. `from`
 * is what had the keyboard when the form was sent: someone who went on typing in another box meanwhile is left there. `top`:
 * where the refusal is said when no field on the form is named, the first of these that is there. What gets the keyboard is
 * brought into sight with its reason: on a form longer than its card the person is at its foot, by the button. The browser's own
 * scroll does not do: a picked button's real radio button is hidden, and the reason is under the box, not in it.
 */
export function focusWrong(ids: string[], from: Element | null, top: string[] = []) {
  if (!ids.length && !top.length) return;
  // After the page has drawn the reasons, and after a card that closes has given its focus back.
  setTimeout(() => {
    const at = document.activeElement;
    if (at !== from && at?.matches(TEXT_BOX)) return;
    const byId = (id: string) => document.getElementById(id);
    // A field with nothing to change in it (one fixed choice) has only its reason.
    const field = ids.map((id) => byId(id) || byId(`${id}-err`)).filter((el) => !!el)
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))[0];
    const first = field || top.map(byId).find((el) => !!el);
    if (!first) return;
    const box = !field || first.matches("input, select, textarea") ? first : first.querySelector<HTMLElement>('[aria-invalid="true"]')
      || first.querySelector<HTMLElement>("input:checked") || first.querySelector<HTMLElement>("input:not([readonly]), select, textarea, button") || first;
    takeFocus(box);
    const reason = field && byId(`${field.id}-err`);
    const whole = reason?.parentElement || first;
    if (whole.offsetHeight < window.innerHeight / 2) whole.scrollIntoView?.({ block: "center" });
    else {   // a long list of rows: the row, then its reason
      box.scrollIntoView?.({ block: "center" });
      reason?.scrollIntoView?.({ block: "nearest" });
    }
  }, 0);
}
