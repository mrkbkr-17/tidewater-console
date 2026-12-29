// Sizes follow the reader's own text size. The classes and style sheets are written
// in px, as the mockups are; the build turns them into rem (16 px is 1 rem), and the widths at which a page changes its
// shape into em. Someone who set the browser's text to twice the size then gets the same page as at 200% zoom: larger
// words in larger boxes, folded for the room that is left. Hairlines (up to 2 px) stay as they are.
const PX = /(?<![\w.#-])(-?)(\d*\.?\d+)px\b/g;
const turn = (text, unit) => text.replace(PX, (all, minus, n) => (Number(n) <= 2 ? all : minus + Number((Number(n) / 16).toFixed(5)) + unit));
/** Words in quotes and addresses are left alone. */
const outside = (text, unit) => text.split(/("[^"]*"|'[^']*'|url\([^)]*\))/).map((part, i) => (i % 2 ? part : turn(part, unit))).join("");

export const toRem = (value) => outside(value, "rem");
export const toEm = (params) => outside(params, "em");

/** The PostCSS step, after Tailwind's. */
export default function textSize() {
  return {
    postcssPlugin: "text-size",
    OnceExit(root) {
      root.walkDecls((d) => { if (d.value.includes("px")) d.value = toRem(d.value); });
      root.walkAtRules("media", (r) => { if (r.params.includes("px")) r.params = toEm(r.params); });
    },
  };
}
textSize.postcss = true;
