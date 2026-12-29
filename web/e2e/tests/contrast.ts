import type { Page } from "@playwright/test";

// How strong what a page shows is against what lies under it, read from the browser's own computed styles: words (a11y-pages.spec.ts,
// contrast.spec.ts), and focus marks, drawn marks and what is picked (contrast.spec.ts).

declare global { interface Window { twSums: ReturnType<typeof sums> } }

/** Colour sums, put on the page once for the checks below. */
function sums() {
  const dot = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const known = new Map<string, number[]>();
  const rgba = (c: string) => {
    if (!known.has(c)) { dot.clearRect(0, 0, 1, 1); dot.fillStyle = c; dot.fillRect(0, 0, 1, 1); const d = dot.getImageData(0, 0, 1, 1).data; known.set(c, [d[0], d[1], d[2], d[3] / 255]); }
    return known.get(c)!;
  };
  const over = (top: number[], a: number, under: number[]) => [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a));
  const light = (c: number[]) => { const [r, g, b] = c.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a: number[], b: number[]) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  /** What lies under e, and how see-through e is. */
  const ground = (e: Element) => {
    const line: Element[] = [];
    for (let p: Element | null = e; p; p = p.parentElement) line.unshift(p);
    let bg = rgba("Canvas").slice(0, 3), a = 1;
    for (const p of line) { const s = getComputedStyle(p); a *= parseFloat(s.opacity); const c = rgba(s.backgroundColor); bg = over(c, c[3] * a, bg); }
    return { bg, a };
  };
  /** What is painted under e's words where they stand: also a box or bar that is no parent of theirs (a chart's hover box). */
  const beneath = (e: Element) => {
    const g = ground(e), r = document.createRange();
    r.selectNodeContents(e);
    const b = r.getBoundingClientRect(), all = document.elementsFromPoint(b.left + b.width / 2, b.top + b.height / 2), at = all.indexOf(e);
    if (at < 0) return g;   // out of the window, or not to be pressed: its parents have to do
    let bg = rgba("Canvas").slice(0, 3);
    for (const p of all.slice(at).reverse()) {
      const s = getComputedStyle(p), svg = p instanceof SVGElement && !(p instanceof SVGSVGElement);
      if (svg && (!p.matches("rect, path, circle, polygon") || s.fill === "none" || s.fill.startsWith("url("))) continue;
      const c = rgba(svg ? s.fill : s.backgroundColor);
      bg = over(c, c[3] * (svg ? parseFloat(s.fillOpacity) : 1) * ground(p).a, bg);
    }
    return { bg, a: g.a };
  };
  const off = (e: Element) => !!e.closest(":disabled, [aria-disabled=true]") || !!e.closest("label")?.querySelector(":disabled");
  return { rgba, over, ratio, ground, beneath, off };
}
const load = (page: Page) => page.evaluate("window.twSums = (" + sums.toString() + ")()");

/** Words too weak to read: under 4.5 to 1 against what lies under them, or 3 to 1 for large type (WCAG 2.2 AA, 1.4.3); icons that
 *  stand alone in a button under 3 to 1 (1.4.11). What is switched off counts too: the guidelines let it be faint, this console does not. */
export const weak = async (page: Page, more = 1) => { await load(page); return page.evaluate((more) => {
  const out: string[] = [];
  const { rgba, over, ratio, beneath } = window.twSums;
  const judge = (e: Element, ink: string, need: number, what: string) => {
    const { bg, a } = beneath(e);
    if (a < 0.05) return;
    const c = rgba(ink), r = ratio(over(c, c[3] * a, bg), bg);
    if (r < need) out.push(r.toFixed(2) + " of " + need + ": " + what.trim().slice(0, 40) + " ." + String(e.getAttribute("class")).slice(0, 110));
  };
  for (const e of document.body.querySelectorAll<HTMLElement>("*")) {
    if (!e.checkVisibility() || e.closest(".sr-only, script, style")) continue;
    const s = getComputedStyle(e), px = parseFloat(s.fontSize);
    const need = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 * more : 4.5 * more;
    const words = [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(" ").trim();
    if (words && e.getBoundingClientRect().width > 1) judge(e, e instanceof SVGElement ? s.fill : s.color, need, words);
    if (e.matches("input, textarea") && (e as HTMLInputElement).placeholder && !(e as HTMLInputElement).value)
      judge(e, getComputedStyle(e, "::placeholder").color, 4.5 * more, "hint: " + (e as HTMLInputElement).placeholder);
    if (e.matches("button, a") && !e.innerText.trim()) { const i = e.querySelector("svg"); if (i) judge(i, getComputedStyle(i).color, 3, "icon: " + e.getAttribute("aria-label")); }
  }
  return out;
}, more); };

/** What the console draws with a fill or a line rather than words (dots, bars, meters, chart lines) under 3 to 1 against what lies
 *  under it (1.4.11). Tracks, rules and soft fills only frame a mark, so they do not count. */
export const faintMarks = async (page: Page, need = 3) => { await load(page); return page.evaluate((need) => {
  const { rgba, over, ratio, ground, off } = window.twSums;
  const out: string[] = [];
  const root = getComputedStyle(document.documentElement);
  const frame = ["line", "line-2", "panel", "panel-2", "bg", "accent-soft", "ok-soft", "warn-soft", "crit-soft", "info-soft"].map((k) => rgba("rgb(" + root.getPropertyValue("--" + k) + ")"));
  const judge = (e: Element, ink: string, a: number, under: Element, edge = "") => {
    if (ink.startsWith("url(")) return;   // a fading fill under a line
    const c = rgba(ink), g = ground(under);
    if (c[3] * a < 0.3 || g.a < 0.05 || frame.some((f) => [0, 1, 2].every((i) => Math.abs(f[i] - c[i]) < 3))) return;
    const r = Math.max(ratio(over(c, c[3] * a * g.a, g.bg), g.bg), edge ? ratio(rgba(edge), g.bg) : 0);
    if (r < need) out.push(r.toFixed(2) + " of " + need + ": " + e.tagName.toLowerCase() + " " + ink + " ." + String(e.getAttribute("class")).slice(0, 90) + " in ." + String(e.parentElement?.getAttribute("class")).slice(0, 60));
  };
  for (const e of document.body.querySelectorAll("*")) {
    if (!e.checkVisibility() || e.closest(".sr-only, script, style, .lucide, .theme-sample") || off(e)) continue;
    const s = getComputedStyle(e), b = e.getBoundingClientRect();
    if (e instanceof SVGElement) {
      if (!e.matches("path, rect, circle, line, polyline, polygon") || e.closest("defs, clipPath")) continue;
      const a = parseFloat(s.opacity), inks: [string, number][] = [];
      if (s.fill !== "none" && !e.matches("line")) inks.push([s.fill, a * parseFloat(s.fillOpacity)]);
      if (s.stroke !== "none") inks.push([s.stroke, a * parseFloat(s.strokeOpacity)]);
      for (const [ink, o] of inks) judge(e, ink, o, e.ownerSVGElement!);
    } else if (!e.textContent?.trim() && b.width >= 1 && b.height >= 1 && Math.min(b.width, b.height) <= 40 && !e.matches("input, textarea, select, button, a"))
      judge(e, s.backgroundColor, parseFloat(s.opacity), e.parentElement!, /inset/.test(s.boxShadow) ? s.boxShadow.match(/rgba?\([^)]*\)/)![0] : "");
  }
  return [...new Set(out)];
}, need); };

/** The line a chart draws at the time pointed at, when it is under 3 to 1 against the card (1.4.11). It may be drawn in a
 *  rule's grey, which faintMarks leaves alone as a frame, so it is asked for by name. */
export const faintCursor = async (page: Page, need = 3) => { await load(page); return page.evaluate((need) => {
  const { rgba, over, ratio, ground } = window.twSums;
  const out: string[] = [];
  for (const e of document.querySelectorAll<SVGElement>("[data-testid=chart-cursor], [data-testid=metric-cursor] line")) {
    if (!e.checkVisibility()) continue;
    const s = getComputedStyle(e), c = rgba(s.stroke), g = ground(e.ownerSVGElement!);
    const r = ratio(over(c, c[3] * parseFloat(s.opacity) * parseFloat(s.strokeOpacity) * g.a, g.bg), g.bg);
    if (r < need) out.push(r.toFixed(2) + " of " + need + ": the line at the time pointed at, " + s.stroke);
  }
  return out;
}, need); };

/** Boxes to type in and lists to pick from whose edge is under `need` to 1 against what is beside them: the box's own line, ring
 *  or fill, or that of the frame it sits in when it has none (a search box). Boxes to tick are the browser's own drawing and
 *  are left out, as are choices drawn as pills (their words carry them). In the plain looks the hairline is about 1.2 to 1.3 to 1
 *  on purpose, so this is asked only where more is promised. */
export const faintEdges = async (page: Page, need = 3) => { await load(page); return page.evaluate((need) => {
  const { rgba, over, ratio, ground, off } = window.twSums;
  const out: string[] = [];
  const edge = (p: Element) => {
    const s = getComputedStyle(p), g = ground(p.parentElement || p), f = rgba(s.backgroundColor);
    let best = ratio(over(f, f[3], g.bg), g.bg);
    const inks = parseFloat(s.borderTopWidth) >= 1 && s.borderTopStyle !== "none" ? [s.borderTopColor] : [];
    if (s.boxShadow !== "none") for (const one of s.boxShadow.split(/,(?![^(]*\))/)) {
      const ink = one.match(/rgba?\([^)]*\)/)?.[0], far = one.match(/(-?[\d.]+)px/g) || [];
      if (ink && !parseFloat(far[2] || "0")) inks.push(ink);   // a ring, not a soft shadow
    }
    for (const ink of inks) { const c = rgba(ink); if (c[3] >= 0.3) best = Math.max(best, ratio(over(c, c[3], g.bg), g.bg)); }
    return best;
  };
  for (const e of document.body.querySelectorAll<HTMLInputElement>("input, textarea, select")) {
    if (!e.checkVisibility() || off(e) || e.closest(".sr-only") || /^(hidden|checkbox|radio|range|file|color)$/.test(e.type)) continue;
    if (e.getBoundingClientRect().width <= 2) continue;
    const r = Math.max(edge(e), edge(e.parentElement!));
    if (r < need) out.push(r.toFixed(2) + " of " + need + ": " + e.tagName.toLowerCase() + " \"" + (e.getAttribute("aria-label") || e.placeholder || e.name || "").slice(0, 40) + "\" ." + String(e.getAttribute("class")).slice(0, 90));
  }
  return [...new Set(out)];
}, need); };

/** Every button, link, row and label as it looks under the pointer, all at once (the browser's own forced state). */
export async function hoverAll(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument", { depth: 0 });
  const { nodeIds } = await cdp.send("DOM.querySelectorAll", { nodeId: root.nodeId, selector: "button, a, tr, li, label, summary, .group, [role=option], [role^=menuitem]" });
  for (const nodeId of nodeIds) await cdp.send("CSS.forcePseudoState", { nodeId, forcedPseudoClasses: ["hover"] });
  return () => cdp.detach();   // ends the forced state
}

/** Every control switched off, as while something is being sent. */
export const switchOff = (page: Page) => page.evaluate(() => {
  for (const e of document.querySelectorAll<HTMLButtonElement>("button, input, select, textarea")) e.disabled = true;
});

/** Marks that must be there at all: a dot, bar or meter fill whose colour the browser took away (high contrast paints every fill
 *  in the page's own colour unless told not to). A fill that is only there under the pointer or while pressed (the menu's edge) is none. */
export const goneMarks = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const onlyPointed = (e: HTMLElement) => !/background/.test(e.getAttribute("style") || "")
    && [...e.classList].filter((c) => /bg-(ok|warn|crit|accent|muted|faint)/.test(c)).every((c) => /^(group-)?(hover|active)(\/\w+)?:/.test(c));
  for (const e of document.body.querySelectorAll<HTMLElement>("[class*='bg-ok'], [class*='bg-warn'], [class*='bg-crit'], [class*='bg-accent'], [class*='bg-muted'], [class*='bg-faint'], i[style*=background], span[style*=background], div[style*=background]")) {
    if (!e.checkVisibility() || onlyPointed(e) || e.textContent?.trim() || e.querySelector("*") || /-soft|\/\[?\.?\d/.test(String(e.className)) || /gradient|transparent/.test(e.getAttribute("style") || "")) continue;
    const b = e.getBoundingClientRect(), s = getComputedStyle(e);
    if (b.width < 1 || b.height < 1) continue;
    let p = e.parentElement; while (p && /, 0\)$|transparent/.test(getComputedStyle(p).backgroundColor)) p = p.parentElement;
    if (/, 0\)$/.test(s.backgroundColor) || s.backgroundColor === getComputedStyle(p || document.body).backgroundColor) out.push("not to be seen: ." + String(e.className).slice(0, 90) + " in ." + String(e.parentElement?.className).slice(0, 60));
  }
  return [...new Set(out)];
});

declare global { interface Window { twMarks: ReturnType<typeof marks> } }

/** The controls Tab stops at, how each looks without the focus, and the judge of one that has it. Put on the page before the focus moves. */
function marks() {
  const { rgba, over, ratio, ground, off } = window.twSums;
  const open = document.querySelectorAll("[role=dialog], [role=menu]"), root = open.length ? open[open.length - 1] : document.body;
  const look = (e: Element) => { const s = getComputedStyle(e); return { outline: s.outlineStyle === "none" || parseFloat(s.outlineWidth) < 1 ? "" : s.outlineColor, thick: parseFloat(s.outlineWidth), offset: parseFloat(s.outlineOffset),
    ring: s.boxShadow === "none" ? "" : s.boxShadow, border: parseFloat(s.borderTopWidth) ? s.borderTopColor : "" }; };
  const stops = "a[href], button, input, select, textarea, summary, [tabindex='0'], [role^=menuitem]";
  // A box that scrolls and holds no control is a stop of the browser's own making.
  const scrolls = (e: HTMLElement) => { const s = getComputedStyle(e); return !e.hasAttribute("tabindex") && !e.querySelector(stops)
    && ((/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth) || (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight)); };
  const all = [...root.querySelectorAll<HTMLElement>("*")].filter((e) => e.checkVisibility() && !off(e) && (e.matches(stops) ? e.tabIndex >= 0 || e.matches("[role^=menuitem]") : scrolls(e)));
  // A box may show the focus on the frame around it.
  const spots = (e: HTMLElement) => [e, e.parentElement!, e.closest("label") || e];
  /** The sides on which a mark reaching `out` px past e's edge is not to be seen, and why. */
  const cut = (e: Element, reach: number) => {
    const b = e.getBoundingClientRect(), lost: string[] = [];
    const m = { left: b.left - reach, top: b.top - reach, right: b.right + reach, bottom: b.bottom + reach };
    const within = (c: { left: number; top: number; right: number; bottom: number }, x: boolean, y: boolean, by: string) => {
      // A control larger than the box it is in can never show all its sides.
      if (x && b.width <= c.right - c.left) { if (c.left - m.left > 0.75) lost.push("left by " + by); if (m.right - c.right > 0.75) lost.push("right by " + by); }
      if (y && b.height <= c.bottom - c.top) { if (c.top - m.top > 0.75) lost.push("top by " + by); if (m.bottom - c.bottom > 0.75) lost.push("bottom by " + by); }
    };
    let pos = getComputedStyle(e).position;
    for (let p = e.parentElement; p && p !== document.body && pos !== "fixed"; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (pos === "absolute" && s.position === "static" && s.transform === "none") continue;
      pos = s.position;
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const r = p.getBoundingClientRect(), left = r.left + p.clientLeft, top = r.top + p.clientTop;
      within({ left, top, right: left + p.clientWidth, bottom: top + p.clientHeight }, s.overflowX !== "visible", s.overflowY !== "visible", "." + String(p.getAttribute("class")).slice(0, 50));
    }
    within({ left: 0, top: 0, right: document.documentElement.clientWidth, bottom: innerHeight }, true, true, "the window");
    if (pos === "fixed") return lost;   // it lies over the bars itself
    const d = Math.max(reach - 1, -1), mx = (b.left + b.right) / 2, my = (b.top + b.bottom) / 2;
    for (const [x, y, side] of [[mx, b.top - d, "top"], [mx, b.bottom + d, "bottom"], [b.left - d, my, "left"], [b.right + d, my, "right"]] as const)
      for (let h = document.elementFromPoint(x, y); h && !h.contains(e) && !e.contains(h); h = h.parentElement)
        if (/fixed|sticky/.test(getComputedStyle(h).position)) { lost.push(side + " under ." + String(h.getAttribute("class")).slice(0, 50)); break; }
    return lost;
  };
  // How each looks without the focus: taken with the focus nowhere, then given back to where it was (a pop-up's first box).
  const at = document.activeElement as HTMLElement | null;
  at?.blur();
  const plain = new Map(all.map((e) => [e, spots(e).map(look)]));
  if (at && at !== document.body) at.focus({ preventScroll: true });
  /** What is wrong with the focus mark of e, which has the focus now; "" when it is strong and whole. */
  const judge = (e: HTMLElement) => {
    const before = plain.get(e)!;
    let best = 0, lost: string[] = [], whole = false;
    spots(e).forEach((p, i) => {
      const box = p.getBoundingClientRect();
      if (box.width <= 2 || box.height <= 2) return;   // a box to tick kept for screen readers: its label carries the mark
      const now = look(p), was = before[i], inks: [string, Element, number][] = [];
      if (now.outline && (now.outline !== was.outline || now.thick > was.thick + 1)) inks.push([now.outline, now.offset < 0 ? p : p.parentElement || p, now.offset + now.thick]);
      if (now.border && now.border !== was.border) inks.push([now.border, p.parentElement || p, 0]);
      if (now.ring !== was.ring) for (const one of now.ring.split(/,(?![^(]*\))/)) {
        const c = one.match(/rgba?\([^)]*\)/)?.[0], far = one.match(/(-?[\d.]+)px/g) || [], inset = one.includes("inset");
        if (c && rgba(c)[3] > 0.3) inks.push([c, inset ? p : p.parentElement || p, inset ? 0 : parseFloat(far[3] || "0")]);
      }
      for (const [ink, under, reach] of inks) {
        const g = ground(under), c = rgba(ink), r = ratio(over(c, c[3], g.bg), g.bg);
        best = Math.max(best, r);
        if (r < 3) continue;
        const gone = cut(p, reach);
        if (gone.length) lost = gone; else whole = true;
      }
    });
    const what = ": " + e.tagName.toLowerCase() + " \"" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40) + "\" ." + String(e.className).slice(0, 90);
    if (best < 3) return "focus " + best.toFixed(2) + " of 3" + what;
    return whole ? "" : "focus cut off, " + [...new Set(lost)].join(", ") + what;
  };
  const seen = new Set<Element>();
  /** After a real press of Tab: the control the focus went to, judged. `end` once the round is over. */
  const step = () => {
    const e = document.activeElement as HTMLElement | null;
    if (!e || e === document.body || seen.has(e)) return { end: true, bad: "" };
    seen.add(e);
    return { end: false, bad: plain.has(e) ? judge(e) : "" };
  };
  const again = () => judge(document.activeElement as HTMLElement);
  return { all, judge, step, again };
}
const mark = async (page: Page) => { await load(page); await page.evaluate("window.twMarks = (" + marks.toString() + ")()"); };

/** Every control reached by Tab, focused as the keyboard does it: what the focus adds must be 3 to 1 against what is beside it, and
 *  be there on all four sides: not cut off by a box that scrolls or clips, by the edge of the window, or by a bar lying over the page.
 *  The focus is moved by the page's own code after one press of Tab, so every control is tried, also one Tab would pass by. Chromium
 *  only: Firefox and Safari's engine bring a control focused by code into sight in their own way, so there tabFocus walks. */
export const dimFocus = async (page: Page) => { await page.keyboard.press("Tab"); await mark(page); return page.evaluate(() => {
  const { all, judge } = window.twMarks, out: string[] = [];
  (document.activeElement as HTMLElement | null)?.blur();
  for (const e of all) {
    e.focus();
    if (document.activeElement !== e) continue;
    const bad = judge(e);
    if (bad) out.push(bad);
    e.blur();
  }
  return [...new Set(out)];
}); };

/** The same, walked as a person does it: Tab pressed for real, one control after another, until the round is over. It sees what
 *  dimFocus cannot: whether the browser itself shows the mark and brings the control into sight (each engine does that its own
 *  way). It judges only what Tab stops at, in the order Tab goes. */
export const tabFocus = async (page: Page, most = 300) => {
  await mark(page);
  const out: string[] = [];
  for (let i = 0; i < most; i++) {
    await page.keyboard.press("Tab");
    const now = await page.evaluate(() => window.twMarks.step());
    if (now.end) break;
    let bad = now.bad;
    // Safari's engine brings the control into sight a moment after the press, so a fault counts only when it stays.
    for (let wait = 0; bad && wait < 10; wait++) {
      await page.waitForTimeout(100);
      bad = await page.evaluate(() => window.twMarks.again());
    }
    if (bad) out.push(bad);
  }
  return [...new Set(out)];
};

/** In high contrast: what is picked or open must look unlike its neighbours, since soft fills are gone. */
export const unpicked = (page: Page) => page.evaluate(() => {
  const on = "[aria-pressed=true], [aria-selected=true], [aria-checked=true], [aria-current]:not([aria-current=false])";
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.cssText = "forced-color-adjust:none;background:Highlight";
  const mark = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return [...document.querySelectorAll<HTMLElement>(on)].filter((e) => e.checkVisibility() && !getComputedStyle(e).boxShadow.includes(mark))
    .map((e) => "picked, but looks like the rest: " + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 40));
});
