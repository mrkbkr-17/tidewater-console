import { afterEach, describe, expect, it, vi } from "vitest";
import { cutText, fullTextOnHover, fullTextOnTouch as start, showWhole } from "./full-text";

// No layout here: each box is given the sizes a browser would measure.
function box(html: string, sizes: { sw: number; cw: number; sh?: number; ch?: number }, style = "text-overflow: ellipsis; overflow: hidden") {
  const wrap = document.createElement("div");
  wrap.innerHTML = html;
  document.body.append(wrap);
  const e = wrap.firstElementChild as HTMLElement;
  e.setAttribute("style", style);
  for (const [k, v] of Object.entries({ scrollWidth: sizes.sw, clientWidth: sizes.cw, scrollHeight: sizes.sh ?? 20, clientHeight: sizes.ch ?? 20 }))
    Object.defineProperty(e, k, { configurable: true, get: () => v });
  return e;
}
const over = (e: Element) => e.dispatchEvent(new Event("pointerover", { bubbles: true }));

afterEach(() => { document.body.innerHTML = ""; });

describe("full text on hover", () => {
  it("gives text trimmed with dots its whole text as a title, and takes it away once it fits", () => {
    const stop = fullTextOnHover();
    const e = box("<span>arn:aws:s3:::northern   canal</span>", { sw: 400, cw: 120 });
    over(e);
    expect(e.title).toBe("arn:aws:s3:::northern canal");
    Object.defineProperty(e, "scrollWidth", { configurable: true, get: () => 120 });
    over(e);
    expect(e.hasAttribute("title")).toBe(false);
    stop();
    Object.defineProperty(e, "scrollWidth", { configurable: true, get: () => 400 });
    over(e);
    expect(e.hasAttribute("title")).toBe(false);
  });

  it("leaves text that fits, text not trimmed with dots and editable boxes alone", () => {
    const fits = box("<span>Lamps</span>", { sw: 40, cw: 120 });
    const plain = box("<span>Lamps and more</span>", { sw: 400, cw: 120 }, "overflow: hidden");
    const typed = box("<input value='a very long value typed here'>", { sw: 400, cw: 120 });
    const hidden = box("<span>gone</span>", { sw: 400, cw: 0, ch: 0 });
    const empty = box("<span> </span>", { sw: 400, cw: 120 });
    for (const e of [fits, plain, typed, hidden, empty]) { showWhole(e); expect(e.hasAttribute("title")).toBe(false); }
    expect(cutText(document.createElementNS("http://www.w3.org/2000/svg", "text"))).toBe("");
  });

  it("covers read-only boxes and text clamped to a few lines", () => {
    const ro = box("<input readonly value='owner=northern-canal-water-levels'>", { sw: 400, cw: 120 }, "");
    showWhole(ro);
    expect(ro.title).toBe("owner=northern-canal-water-levels");
    const tick = box("<input type='checkbox' disabled>", { sw: 400, cw: 120 }, "");
    showWhole(tick);
    expect(tick.hasAttribute("title")).toBe(false);
    const clamp = box("<p>The lock keeper's readings, kept for seven years</p>", { sw: 100, cw: 100, sh: 90, ch: 40 }, "overflow: hidden; -webkit-line-clamp: 2");
    if (getComputedStyle(clamp).webkitLineClamp === "2") { showWhole(clamp); expect(clamp.title).toBe("The lock keeper's readings, kept for seven years"); }
  });

  it("keeps a title the code set: one that says it all stays as it is, another goes after the whole text and comes back", () => {
    const says = box("<span title='North pump, the long name'>North pump</span>", { sw: 400, cw: 120 });
    showWhole(says);
    expect(says.title).toBe("North pump, the long name");
    expect(says.hasAttribute("data-full-text")).toBe(false);
    const other = box("<span title='Required: this key stays'>cost-centre-of-the-board</span>", { sw: 400, cw: 120 });
    showWhole(other);
    expect(other.title).toBe("cost-centre-of-the-board\nRequired: this key stays");
    showWhole(other);
    expect(other.title).toBe("cost-centre-of-the-board\nRequired: this key stays");
    Object.defineProperty(other, "scrollWidth", { configurable: true, get: () => 100 });
    showWhole(other);
    expect(other.title).toBe("Required: this key stays");
    expect(other.hasAttribute("data-full-text-was")).toBe(false);
  });

  it("looks at the few boxes around the pointer, not the whole page", () => {
    const outer = box("<div><span><b><i><u><s><em>x</em></s></u></i></b></span></div>", { sw: 400, cw: 120 });
    showWhole(outer.querySelector("em"));
    expect(outer.hasAttribute("title")).toBe(false);
    showWhole(outer.querySelector("b"));
    expect(outer.title).toBe("x");
    showWhole(null);
    showWhole(document.body);
  });
});

// A finger: the pointer events a browser sends for it, at one place unless told.
const finger = (e: Element, type: string, more: object = {}) => {
  const ev = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { pointerType: "touch", pointerId: 1, clientX: 50, clientY: 50, ...more });
  e.dispatchEvent(ev);
  return ev;
};
const tap = (e: Element, more: object = {}) => { finger(e, "pointerdown", more); finger(e, "pointerup", more); return finger(e, "click", more); };
const tip = () => document.querySelector<HTMLElement>(".full-text-tip");
/** A link with an icon and a label trimmed with dots, as in the phone's tab bar. */
function tab(label: string) {
  const a = box("<a href='#there'><i>icon</i><span>" + label + "</span></a>", { sw: 60, cw: 60 }, "");
  const span = a.querySelector("span")!;
  span.setAttribute("style", "text-overflow: ellipsis; overflow: hidden");
  for (const [k, v] of Object.entries({ scrollWidth: 300, clientWidth: 60, clientHeight: 14 })) Object.defineProperty(span, k, { configurable: true, get: () => v });
  return a;
}

describe("full text by touch", () => {
  const stops: (() => void)[] = [];
  const fullTextOnTouch = () => { const stop = start(); stops.push(stop); return stop; };
  afterEach(() => { for (const stop of stops.splice(0)) stop(); vi.useRealTimers(); });

  it("shows trimmed words whole at a tap, and puts the note away at the next tap, scroll or key", () => {
    const stop = fullTextOnTouch();
    const e = box("<span>arn:aws:s3:::northern   canal</span>", { sw: 400, cw: 120 });
    const fits = box("<span>Lamps</span>", { sw: 40, cw: 120 });
    expect(tap(e).defaultPrevented).toBe(false);
    expect(tip()?.textContent).toBe("arn:aws:s3:::northern canal");
    expect(tip()?.getAttribute("aria-hidden")).toBe("true");
    tap(e);
    expect(tip(), "the same words again").toBeNull();
    tap(e);
    expect(tip()).not.toBeNull();
    tap(fits);
    expect(tip(), "a tap elsewhere").toBeNull();
    for (const leave of ["scroll", "keydown"]) {
      tap(e);
      expect(tip()).not.toBeNull();
      document.dispatchEvent(new Event(leave));
      expect(tip(), leave).toBeNull();
    }
    tap(e);
    window.dispatchEvent(new Event("resize"));
    expect(tip(), "the window changed").toBeNull();
    tap(e);
    stop();
    expect(tip(), "stopped").toBeNull();
    tap(e);
    expect(tip(), "stopped").toBeNull();
  });

  it("leaves a mouse, a finger that scrolls, a touch given up and words that fit alone", () => {
    fullTextOnTouch();
    const e = box("<span>arn:aws:s3:::northern canal</span>", { sw: 400, cw: 120 });
    tap(e, { pointerType: "mouse" });
    expect(tip(), "a mouse has its hover").toBeNull();
    finger(e, "pointerdown");
    finger(e, "pointermove", { pointerId: 2, clientY: 90 });   // another finger
    finger(e, "pointermove", { clientY: 55 });
    finger(e, "pointermove", { clientY: 90 });
    finger(e, "pointerup", { clientY: 90 });
    expect(tip(), "a scroll").toBeNull();
    finger(e, "pointerdown");
    finger(e, "pointercancel");
    expect(tip(), "given up").toBeNull();
    finger(e, "pointerup");
    finger(document.body, "pointerdown");
    finger(e, "pointerup");
    expect(tip(), "nothing trimmed under the finger").toBeNull();
    finger(e, "pointerdown");
    finger(e, "pointerup", { pointerId: 2 });
    expect(tip(), "another finger lifted").toBeNull();
  });

  it("on a link shows them after a rest of half a second, without opening it; a plain tap still opens it", () => {
    vi.useFakeTimers();
    fullTextOnTouch();
    const a = tab("Canals, waterways, locks and weirs north");
    expect(tap(a.querySelector("i")!).defaultPrevented, "a plain tap").toBe(false);
    expect(tip()).toBeNull();
    finger(a, "pointerdown");
    vi.advanceTimersByTime(499);
    expect(tip()).toBeNull();
    vi.advanceTimersByTime(1);
    expect(tip()?.textContent).toBe("Canals, waterways, locks and weirs north");
    expect(finger(a, "contextmenu").defaultPrevented, "the browser's own menu").toBe(true);
    finger(a, "pointerup");
    expect(finger(a, "click").defaultPrevented, "lifting the finger opens nothing").toBe(true);
    expect(tip(), "it stays to be read").not.toBeNull();
    expect(finger(a, "click").defaultPrevented, "only that one click").toBe(false);
    expect(tap(a).defaultPrevented, "the next tap opens it").toBe(false);
    expect(tip()).toBeNull();
    // A rest that moved away or ended early is no rest.
    finger(a, "pointerdown");
    finger(a, "pointermove", { clientX: 90 });
    vi.advanceTimersByTime(600);
    expect(tip()).toBeNull();
    // A browser that opens its menu sooner than half a second: that is the rest.
    finger(a, "pointerdown");
    expect(finger(a, "contextmenu").defaultPrevented).toBe(true);
    expect(tip()).not.toBeNull();
    vi.advanceTimersByTime(2000);
    expect(finger(a, "contextmenu").defaultPrevented, "later, the menu is the browser's again").toBe(false);
    // A link whose words fit keeps the browser's menu and shows nothing.
    const plain = box("<a href='#x'>Home</a>", { sw: 40, cw: 60 }, "");
    finger(plain, "pointerdown");
    vi.advanceTimersByTime(600);
    expect(finger(plain, "contextmenu").defaultPrevented).toBe(false);
    expect(tip()).toBeNull();
  });

  it("a long rest on a link opens nothing either, however late the finger is lifted", () => {
    vi.useFakeTimers();
    fullTextOnTouch();
    const a = tab("Canals, waterways, locks and weirs north");
    finger(a, "pointerdown");
    vi.advanceTimersByTime(4000);
    expect(tip()).not.toBeNull();
    finger(a, "pointerup");
    expect(finger(a, "click").defaultPrevented).toBe(true);
    expect(tap(a).defaultPrevented, "the next tap opens it").toBe(false);
  });

  it("shows every trimmed part of a button once, and goes when its words go", () => {
    vi.useFakeTimers();
    fullTextOnTouch();
    const b = box("<button><span>water-levels-archive</span><span>water-levels</span><span>Canals of the north</span></button>", { sw: 60, cw: 60 }, "");
    for (const s of b.querySelectorAll("span")) {
      s.setAttribute("style", "text-overflow: ellipsis; overflow: hidden");
      for (const [k, v] of Object.entries({ scrollWidth: 300, clientWidth: 60, clientHeight: 14 })) Object.defineProperty(s, k, { configurable: true, get: () => v });
    }
    finger(b, "pointerdown");
    vi.advanceTimersByTime(500);
    expect(tip()?.textContent).toBe("water-levels-archive\nCanals of the north");
    b.remove();
    vi.advanceTimersByTime(500);
    expect(tip()).toBeNull();
  });

  it("keeps the note on the screen: above the words, under them when there is no room above", () => {
    fullTextOnTouch();
    const e = box("<span>arn:aws:s3:::northern canal</span>", { sw: 400, cw: 120 });
    const at = (top: number) => { e.getBoundingClientRect = () => ({ left: 300, top, width: 120, height: 20, right: 420, bottom: top + 20, x: 300, y: top, toJSON: () => "" }); };
    const sized = () => {
      const was = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")!;
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 40 });
      return () => Object.defineProperty(HTMLElement.prototype, "offsetHeight", was);
    };
    const back = sized();
    try {
      at(200);
      tap(e);
      expect(tip()!.style.top).toBe("152px");
      tap(e);
      at(10);
      tap(e);
      expect(tip()!.style.top).toBe("38px");
      expect(parseFloat(tip()!.style.left)).toBeGreaterThanOrEqual(8);
    } finally { back(); }
  });
});
