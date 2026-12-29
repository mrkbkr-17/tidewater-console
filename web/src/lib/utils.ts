import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Joins class names, letting later Tailwind classes win (the shadcn/ui helper). */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** More letters than a button, pill or side word is meant to hold on one line. */
const LONG_WORDS = 28;

/** Classes for a tool's own words where they otherwise stay on one line (a button, a pill, the word at a row's end): short ones
 *  stay as they are; long ones wrap inside their box, at any letter when there is no space, so they never push the page wide. */
export const wrapsWhenLong = (...words: unknown[]): string =>
  words.filter((w) => typeof w === "string" || typeof w === "number").join("").length > LONG_WORDS
    ? "h-auto min-w-0 max-w-full shrink whitespace-normal [overflow-wrap:anywhere]" : "";

/** A size written in an inline style, from px to rem: it follows the reader's own text size, as the build makes the classes do (text-size.js). */
export const rem = (px: number) => `${px / 16}rem`;

/** How much larger than usual the reader's text is: 1 at the browser's usual 16 px. */
export function textScale(): number {
  const n = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
  return n > 0 && Number.isFinite(n) ? n : 1;
}
