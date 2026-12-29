import type { Page } from "@playwright/test";

// Which words and numbers on the page are broken in the middle. A word is a run of letters and digits; a number
// or a date keeps its signs ("$19.33", "03:00", "2026-12-27"). A line may end at a space, a hyphen or a slash between words. What may
// break: a word wider than its whole row or card (a column squeezed beside another one is no excuse), and a part of a long name or
// address that is wider than its own cell. A number of up to 14 signs never may: it is to be drawn smaller.

export interface Broken { word: string; at: string; css: string }

export const brokenWords = (page: Page): Promise<Broken[]> => page.evaluate(() => {
  const WORD = /(?<![\p{L}\p{N}_-])[$€£+-]?\d+(?:[.,:/-]\d+)+%?(?![\p{L}\p{N}_-])|[$€£]?\d+(?:[.,:]\d+)+%?|[\p{L}\p{N}\p{M}]+(?:['’][\p{L}]+)?/gu;
  const ROW = "li, tr, .rounded-card, [role=dialog], main, body", CELL = `td, code, pre, ${ROW}`;
  const parts = (n: Node, from: number, to: number) => {
    const r = document.createRange();
    r.setStart(n, from); r.setEnd(n, to);
    return [...r.getClientRects()].filter((p) => p.width > 0 && p.height > 1);
  };
  const wide = (list: DOMRect[]) => list.reduce((w, p) => w + p.width, 0);
  const room = (e: Element) => { const s = getComputedStyle(e); return e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); };
  const found: Broken[] = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const box = n.parentElement!, text = n.nodeValue || "";
    if (!text.trim() || box.closest("script, style, svg, .sr-only") || !box.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    for (const m of text.matchAll(WORD)) {
      const from = m.index!, to = from + m[0].length, own = parts(n, from, to);
      if (!own.some((p) => p.top >= own[0].bottom - 2)) continue;
      // The piece without spaces it stands in: the word itself (with its comma or bracket), or a longer name.
      const start = from - text.slice(0, from).match(/\S*$/)![0].length, end = to + text.slice(to).match(/^\S*/)![0].length;
      const alone = !/[\p{L}\p{N}]/u.test(text.slice(start, from) + text.slice(to, end)), line = box.closest(ROW)!;
      if (!(alone && m[0].length <= 14 && /^\D?\d/.test(m[0]))
        && wide(parts(n, start, end)) > room(alone ? line : box.closest(CELL)!)) continue;
      const css = [];
      for (let e: Element | null = box; e && e !== line.parentElement && css.length < 6; e = e.parentElement) css.push(`${e.tagName.toLowerCase()}.${e.getAttribute("class") || ""}`);
      found.push({ word: m[0], at: text.trim().slice(0, 80), css: css.join(" < ") });
    }
  }
  return found;
});
