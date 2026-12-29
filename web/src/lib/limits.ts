// How much goes in at once. The server has the same caps (tidewater_console/limits.py) and
// decides; the page says it first, so nobody waits for megabytes to be sent only to be refused.

/** Bytes one change may send. */
export const MAX_SEND = 1_000_000;
/** Characters one address may have. */
export const MAX_ADDRESS = 8_000;
/** Characters a search box takes. */
export const SEARCH_MAX = 200;
/** Parts of one file that are asked for at most, far more than the longest has: a tool that never ends its file is stopped here. */
export const LIST_PARTS_MAX = 2_000, MONTH_PARTS_MAX = 500;
/** Characters drawn of one of a tool's texts; a chat line or a line of a log may be longer (one
 *  text of 1.9 MB made a page 700,000 pixels tall, and Home with it, so no other tool's card could be reached). */
export const WORDS_MAX = 5_000, LINE_MAX = 50_000;
/** The text, cut with dots when it is over `max`; never through the middle of a letter. */
export const shorten = (t: string, max = WORDS_MAX) => (t.length > max ? t.slice(0, max).replace(/\p{Cs}$/u, "") + "…" : t);
/** Characters one paste may bring into a box with no limit of its own. */
export const PASTE_MAX = 100_000;

/** What the page says when one of these limits is passed. */
export const TOO_MUCH = "That is too much to send at once (at most 1 MB), so nothing was sent or changed. Make it shorter and try again.";
export const LONG_ADDRESS = "That address is too long (at most 8,000 characters). Use fewer or shorter search words or filters.";
export const TOO_MUCH_TO_PASTE = `That is too much to paste at once (at most ${PASTE_MAX.toLocaleString("en-US")} characters), so nothing was pasted.`;
/** Said by a box that took only the first part of what was pasted. */
export const cutAt = (max: number) => `Only ${max.toLocaleString("en-US")} characters fit here, so the rest was left out.`;

/** Whether a body is over MAX_SEND in bytes; a short one is not counted. */
export const tooMuch = (body: string) => body.length * 3 > MAX_SEND && new Blob([body]).size > MAX_SEND;

/** What to say about text about to land in a box, and whether to keep it out altogether. */
export function landing(box: { value: string; maxLength: number; selectionStart: number | null; selectionEnd: number | null }, text: string):
  { say: string; stop: boolean } | null {
  if (box.maxLength >= 0) {
    const replaced = (box.selectionEnd ?? 0) - (box.selectionStart ?? 0);
    return box.value.length - replaced + text.length > box.maxLength ? { say: cutAt(box.maxLength), stop: false } : null;
  }
  return text.length > PASTE_MAX ? { say: TOO_MUCH_TO_PASTE, stop: true } : null;
}
