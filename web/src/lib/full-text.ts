// Words trimmed with dots can be read whole on hover, everywhere: when the pointer comes over text cut off with dots (one
// line, or a few with line-clamp) or a read-only box whose value is wider than the box, that element is given its whole
// text as its title, and the title is taken away again once it fits. One listener for the whole page, so the words
// tools send are covered as well as the console's own. A title the code set itself is kept, after the whole text.
//
// A finger has no hover (fullTextOnTouch, below): a tap on trimmed words that are not part of a link or a button (a pop-up's
// title) shows them whole in a small note beside them; on a link or a button with trimmed words (the phone's tab bar, a
// search result) a finger resting on it for half a second does, and lifting it then does not open anything, so a plain tap
// still opens it. The note goes at the next touch, scroll or key. It is for the eye only: a screen reader reads the whole
// words where they are.

const MARK = "data-full-text";
const WAS = "data-full-text-was";
const UP = 6;

const norm = (t: string) => t.replace(/\s+/g, " ").trim();

/** The element's whole text when it is cut off just now, else "". */
export function cutText(e: Element): string {
  if (!(e instanceof HTMLElement)) return "";
  if (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) {
    if (!(e.readOnly || e.disabled) || e.type === "hidden" || e.type === "checkbox" || e.type === "radio") return "";
    return e.scrollWidth > e.clientWidth + 1 ? norm(e.value) : "";
  }
  if (!e.clientWidth && !e.clientHeight) return "";
  const s = getComputedStyle(e);
  const clamp = s.webkitLineClamp && s.webkitLineClamp !== "none";
  const cut = (s.textOverflow === "ellipsis" && s.overflowX !== "visible" && e.scrollWidth > e.clientWidth + 1)
    || (clamp && e.scrollHeight > e.clientHeight + 1);
  return cut ? norm(e.innerText || e.textContent || "") : "";
}

/** Sets or takes away the whole-text title of the element and the few around it. */
export function showWhole(start: EventTarget | null) {
  let e = start instanceof Element ? start : null;
  for (let n = 0; e && n < UP && e !== document.body; e = e.parentElement, n++) {
    if (!(e instanceof HTMLElement)) continue;
    const ours = e.hasAttribute(MARK);
    const whole = cutText(e);
    if (whole) {
      const own = ours ? e.getAttribute(WAS) || "" : e.title;
      if (!ours && norm(own).includes(whole)) continue;   // its own title already says it all
      e.title = own && own !== whole ? whole + "\n" + own : whole;
      e.setAttribute(MARK, "");
      if (own) e.setAttribute(WAS, own);
    } else if (ours) {
      const own = e.getAttribute(WAS);
      if (own) e.title = own; else e.removeAttribute("title");
      e.removeAttribute(MARK);
      e.removeAttribute(WAS);
    }
  }
}

/** Starts the listener; returns what stops it. */
export function fullTextOnHover(doc: Document = document): () => void {
  const on = (ev: Event) => showWhole(ev.target);
  doc.addEventListener("pointerover", on, true);
  doc.addEventListener("focusin", on, true);
  return () => {
    doc.removeEventListener("pointerover", on, true);
    doc.removeEventListener("focusin", on, true);
  };
}

const HOLD = 500;   // how long a finger rests on a link or a button before its words are shown, in ms
const SLIP = 10;    // how far it may move meanwhile, in px: further is a scroll
const CONTROL = "a[href], button, summary, label, select, [role=button], [role=link], [role=tab], [role=menuitem], [role=option]";

/** The trimmed words under a finger: every trimmed part of the link or button it is on, else the nearest trimmed text around it. */
function cutUnder(target: Element): { anchor: HTMLElement; text: string; control: boolean } | null {
  const control = target.closest(CONTROL);
  if (control instanceof HTMLElement) {
    const texts: string[] = [];
    for (const e of [control, ...control.querySelectorAll("*")]) {
      const t = cutText(e);
      if (t && !texts.some((had) => had.includes(t))) texts.push(t);
    }
    return texts.length ? { anchor: control, text: texts.join("\n"), control: true } : null;
  }
  let e: Element | null = target;
  for (let n = 0; e && n < UP && e !== document.body; e = e.parentElement, n++) {
    const t = cutText(e);
    if (t) return { anchor: e as HTMLElement, text: t, control: false };
  }
  return null;
}

/** Starts the listeners for fingers and pens; returns what stops them. */
export function fullTextOnTouch(doc: Document = document): () => void {
  const win = doc.defaultView || window;
  let tip: HTMLElement | null = null;
  let shownFor: Element | null = null;
  let watch = 0;
  let press: { id: number; x: number; y: number; anchor: HTMLElement; text: string; control: boolean; again: boolean; timer: number } | null = null;
  let eatClick = 0;   // until when a click is the end of a rest, not a press
  let resting: number | null = null;   // the finger that rested and is still down: its click comes when it is lifted, however late
  let eatMenu = 0;    // until when the browser's own long-press menu is the same rest

  const hide = () => {
    tip?.remove();
    tip = null;
    shownFor = null;
    win.clearInterval(watch);
  };
  const show = (anchor: HTMLElement, text: string) => {
    hide();
    const t = doc.createElement("div");
    t.className = "full-text-tip no-print";
    t.setAttribute("aria-hidden", "true");
    t.dataset.testid = "full-text-tip";
    t.textContent = text;
    doc.body.append(t);
    // Above the words when there is room, else under them; never off the screen.
    const r = anchor.getBoundingClientRect();
    const vw = doc.documentElement.clientWidth, vh = win.innerHeight;
    const w = t.offsetWidth, h = t.offsetHeight;
    const above = r.top - h - 8;
    t.style.left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, vw - w - 8)) + "px";
    t.style.top = Math.max(8, above >= 8 ? above : Math.min(r.bottom + 8, vh - h - 8)) + "px";
    tip = t;
    shownFor = anchor;
    // The words it belongs to may go by themselves (a pop-up closes, a page changes).
    watch = win.setInterval(() => { if (!anchor.isConnected || !(anchor.clientWidth || anchor.clientHeight)) hide(); }, 500);
  };
  const drop = () => {
    if (press) win.clearTimeout(press.timer);
    press = null;
  };
  const held = () => {
    if (!press) return;
    const p = press;
    drop();
    show(p.anchor, p.text);
    resting = p.id;
    eatClick = Infinity;
    eatMenu = Date.now() + 1500;
  };

  const down = (ev: Event) => {
    const was = shownFor;
    hide();
    drop();
    eatClick = eatMenu = 0;
    resting = null;
    const p = ev as PointerEvent;
    if ((p.pointerType !== "touch" && p.pointerType !== "pen") || !(p.target instanceof Element)) return;
    const found = cutUnder(p.target);
    if (!found) return;
    press = { id: p.pointerId, x: p.clientX, y: p.clientY, ...found, again: was === found.anchor, timer: 0 };
    if (found.control) press.timer = win.setTimeout(held, HOLD);
  };
  const move = (ev: Event) => {
    const p = ev as PointerEvent;
    if (press && p.pointerId === press.id && Math.hypot(p.clientX - press.x, p.clientY - press.y) > SLIP) drop();
  };
  const up = (ev: Event) => {
    const p = ev as PointerEvent;
    if (resting !== null && p.pointerId === resting) { resting = null; eatClick = Date.now() + 1500; }
    if (!press || p.pointerId !== press.id) return;
    const was = press;
    drop();
    // A tap on words already shown puts the note away again.
    if (ev.type === "pointerup" && !was.control && !was.again) show(was.anchor, was.text);
  };
  const click = (ev: Event) => {
    if (Date.now() >= eatClick) return;
    eatClick = 0;
    ev.preventDefault();
    ev.stopPropagation();
  };
  // A browser that opens its own menu for a long press says so first: that is the rest too, whatever its clock.
  const menu = (ev: Event) => {
    if (press?.control) held();
    if (Date.now() < eatMenu) ev.preventDefault();
  };
  const away = () => { hide(); drop(); };

  const on: [string, (ev: Event) => void][] = [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", up],
    ["click", click], ["contextmenu", menu], ["scroll", away], ["keydown", away]];
  for (const [name, fn] of on) doc.addEventListener(name, fn, true);
  win.addEventListener("resize", away);
  return () => {
    for (const [name, fn] of on) doc.removeEventListener(name, fn, true);
    win.removeEventListener("resize", away);
    away();
  };
}
