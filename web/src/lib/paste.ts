// Text pasted or dropped into the console's boxes. What is copied from a page, a sheet, a chat
// or a PDF brings more than its words: spaces at the ends, line breaks, tabs, and characters nobody can see, which a
// name then carried to a tool or which made it refuse a name that looked right. One place tidies it for every box;
// nothing a person can see is dropped, and what they would not expect is said.

/** How a box takes text: one line, free text of many lines, or a list with one item per line (`data-paste="lines"`). */
export type BoxKind = "line" | "text" | "lines";

/** What is said under a box after a paste that was changed on its way in. */
export const ONE_LINE = "Pasted as one line: this box takes no line breaks or tabs.";
export const NOTHING_TO_PASTE = "Nothing was pasted: it held only spaces or characters that cannot be seen.";
/** Said when characters nobody can see were taken out. */
export const leftOut = (n: number) => `Pasted without ${n.toLocaleString("en-US")} ${n === 1 ? "character" : "characters"} that cannot be seen.`;

// A flag of England, Scotland or Wales is a black flag and unseen letters: matched first, so it stays whole. Then the
// unseen: controls, soft hyphen, zero-width marks, marks that turn text around, blank fillers, unseen letters, halves
// of letters (\p{Cs} is only ever a half here).
const UNSEEN = /\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}|[\x00-\x08\x0E-\x1F\x7F-\x9F\u{AD}\u{34F}\u{61C}\u{180E}\u{200B}-\u{200F}\u{202A}-\u{202E}\u{2060}-\u{206F}\u{3164}\u{FEFF}\u{FFA0}\u{FFF9}-\u{FFFB}\u{FFFE}\u{FFFF}\u{E0000}-\u{E007F}]|\p{Cs}/gu;
const beyondAscii = (c: string | undefined) => !!c && c > "\x9F" && !/\s/.test(c);

/** The text without what cannot be seen, line breaks and spaces written one way, and how many characters went. */
function seen(raw: string): { text: string; gone: number } {
  let gone = 0;
  const text = raw.replace(/\r\n?|[\v\f\x85\u{2028}\u{2029}]/gu, "\n").replace(UNSEEN, (c, at: number, all: string) => {
    if (c.length > 2) return c;
    // Joiners inside other scripts and between emoji are part of the word (Persian, a family emoji).
    if ((c === "\u{200C}" || c === "\u{200D}") && beyondAscii(all[at - 1]) && beyondAscii(all[at + 1])) return c;
    gone++;
    return "";
  }).replace(/\p{Zs}/gu, " ");
  return { text, gone };
}

/** Text about to land between `before` and `after`, as the box takes it. Spaces at its ends go where they would end up at an
 *  end of the box or beside another space, so words pasted into the middle of a sentence keep theirs. */
export function tidyPaste(raw: string, kind: BoxKind, before = "", after = ""): { text: string; say: string | null } {
  const { text: plain, gone } = seen(raw);
  const said = gone ? leftOut(gone) : null;
  if (!plain.trim()) {
    const space = kind !== "line" ? plain : plain && (before || after) ? " " : "";
    return { text: space, say: space ? said : raw ? NOTHING_TO_PASTE : null };
  }
  if (kind === "text") return { text: plain, say: said };
  if (kind === "lines") return { text: plain.replace(/ *\t */g, "\n"), say: said };
  const joined = /[\t\n]/.test(plain.trim());
  let text = plain.replace(/ *[\t\n][ \t\n]*/g, " ");
  if (!before || /\s$/.test(before)) text = text.trimStart();
  if (!after || /^\s/.test(after)) text = text.trimEnd();
  return { text, say: [joined && ONE_LINE, said].filter(Boolean).join(" ") || null };
}

/** Whether what is in a confirm box is the name asked for: letter for letter, or as a paste of that very name lands in the
 *  box (a no-break space in it becomes a plain one). An extra space typed is still another name. */
export const isName = (typed: string, name: string) => typed === name || (!!typed && typed === tidyPaste(name, "line").text.normalize("NFC"));

/** At most `max` characters, never half a letter at the end. */
export const cutTo = (text: string, max: number) => text.slice(0, Math.max(0, max)).replace(/\p{Cs}$/u, "");
