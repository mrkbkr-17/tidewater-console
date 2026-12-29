// Right-to-left languages. A browser whose first language is written
// from right to left (Arabic, Hebrew, Persian, Urdu ...) gets the page mirrored: dir="rtl" on <html>, and the classes'
// start and end sides (ms-, pe-, start- ...) follow. What stays left to right, and how each text finds its own
// direction, is in styles/direction.css. The words themselves stay as the console and its tools write them.

/** The way a page is read. */
export type Direction = "ltr" | "rtl";

const RTL = new Set(["ar", "arc", "ckb", "dv", "fa", "he", "iw", "ji", "ks", "nqo", "ps", "sd", "syr", "ug", "ur", "yi"]);
const RTL_SCRIPT = new Set(["arab", "aran", "hebr", "nkoo", "syrc", "thaa"]);

/** The direction a language tag ("ar-EG", "he", "az-Arab") is written in. A script in the tag decides before its language. */
export function directionOf(tag: string | undefined): Direction {
  const [language, ...rest] = (tag || "").toLowerCase().split(/[-_]/);
  const script = rest.find((p) => /^[a-z]{4}$/.test(p));
  return (script ? RTL_SCRIPT.has(script) : RTL.has(language)) ? "rtl" : "ltr";
}

/** Puts the reader's direction on the page: their browser's first language. */
export function applyDirection() {
  document.documentElement.dir = directionOf(navigator.languages?.[0] ?? navigator.language);
}

/** The direction the page is drawn in now. */
export const pageDirection = (): Direction => (document.documentElement.dir === "rtl" ? "rtl" : "ltr");
