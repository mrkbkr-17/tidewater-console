import { isDay, toMs, when } from "@/lib/format";

// Times inside a tool's own sentence: "Read 2026-12-24 05:21 UTC." stood beside the
// console's own "Live 00:25". A full date and time that names its zone is shown as the console's other times; the rest of the
// sentence stays as sent.

const FULL = /(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?) ?(Z|UTC|GMT|[+-]\d{2}:?\d{2})/g;
/** Part of a name, a path, a quoted value or `key=value`: not a time to read. */
const JOINED_BEFORE = /[\w/\\.:=@"'`+-]$/, JOINED_AFTER = /^(?:[\w/\\"'`+-]|[.:]\w)/;
/** The value of a command's option ("--start-time 2026-..."), and a line that is a command. */
const OPTION_BEFORE = /(?:^|\s)--?[A-Za-z][\w-]*\s+$/, COMMAND = /^\s*(?:\$|sudo|aws|tw-[\w-]+)\s/;

/** A piece of a sentence: words, or a moment to be written in the person's own time. */
export type Piece = string | { ms: number };

/** A tool's words in pieces: text as sent, and each moment in it. Words in backticks are left alone. */
export function splitTimes(text: string): Piece[] {
  const whole = isDay(text) ? null : toMs(text);
  if (whole !== null) return [{ ms: whole }];
  if (COMMAND.test(text)) return [text];
  const out: Piece[] = [];
  let from = 0;
  for (const m of text.matchAll(FULL)) {
    const before = text.slice(0, m.index), after = text.slice(m.index! + m[0].length);
    if (JOINED_BEFORE.test(before) || JOINED_AFTER.test(after) || OPTION_BEFORE.test(before)) continue;
    if ((before.split("`").length - 1) % 2 && after.includes("`")) continue;
    const ms = toMs(`${m[1]}T${m[2]}${/^[+-]/.test(m[3]) ? m[3] : "Z"}`);
    if (ms === null) continue;
    if (m.index! > from) out.push(text.slice(from, m.index));
    out.push({ ms });
    from = m.index! + m[0].length;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** The same words as plain text, for a search or a label. */
export const localTimes = (text: string) => splitTimes(text).map((p) => (typeof p === "string" ? p : when(p.ms))).join("");
