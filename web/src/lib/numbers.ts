// Numbers a person types. The console writes and reads one format,
// "1500" or "1.5" with a dot for decimals, whatever the browser's language. A browser's own number box read typed text
// by its own rules and dropped what it could not read without a word: "1,5" typed by someone used to comma decimals
// went to the tool as 15, "12abc" as 12, Arabic digits as nothing. So number boxes are plain text boxes and this is
// the one reader: it takes what can only mean one number, and refuses the rest in words, never guessing. A number
// with one mark and three digits after it ("1,500", "1.500") means a thousand times more in some languages than in
// others, so it is asked again: a person writes 1500 or 1.5.

/** What was typed as a number, or why it is none. */
export type Typed = { value: number } | { problem: string };

/** What the box says when it cannot be read as a number. */
export const NOT_A_NUMBER = "enter a number";

/** What it says for one mark with three digits after it, which can mean a thousand times more or less: what to write
 *  for each reading. "1,500": 1500, or 1.5; "1.125": 1125, or 1.1250 (a fourth decimal keeps it one reading). */
export function twoWays(typed: string, sign: string, whole: string, part: string): string {
  const short = part.replace(/0+$/, "");
  const decimal = !short ? whole : short.length === 3 ? `${whole}.${part}0` : `${whole}.${short}`;
  return `write ${sign}${whole}${part}, or ${sign}${decimal} for the decimal ("${typed}" can be read either way)`;
}

// Digits of other scripts (Arabic-Indic, Eastern Arabic-Indic, Devanagari, Bengali, full width) are the same digits.
const ZEROS = [0x660, 0x6f0, 0x966, 0x9e6, 0xff10];
const OTHER_DIGIT = /[\u{660}-\u{669}\u{6F0}-\u{6F9}\u{966}-\u{96F}\u{9E6}-\u{9EF}\u{FF10}-\u{FF19}]/gu;
const asDigit = (c: string) => {
  const code = c.codePointAt(0)!;
  const zero = ZEROS.find((z) => code >= z && code <= z + 9)!;
  return String(code - zero);
};

const PLAIN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
/** One mark, a whole number of one to three digits that is not 0, and three digits: "1,500", "12.125". */
const ONE_MARK_THREE = /^([+-]?)([1-9]\d{0,2})[.,](\d{3})$/;
const DECIMAL_COMMA = /^([+-]?)(\d+),(\d+)$/;
/** Thousands in threes with one kind of mark (comma, dot, space, apostrophe, the Arabic mark), then perhaps a decimal
 *  part with the other mark: "1,234,567", "1.234.567", "1 000", "1.234,5", "1,234.5". */
const GROUPED = /^([+-]?)(\d{1,3})((?:([,.'\s\u{A0}\u{202F}\u{2009}\u{66C}])\d{3})(?:\4\d{3})*)(?:([.,])(\d+))?$/u;

/** A typed number as a number, or why it cannot be one. Empty text is a problem too: callers decide if it may be blank. */
export function readTyped(text: unknown): Typed {
  if (typeof text === "number") return Number.isFinite(text) ? { value: text } : { problem: NOT_A_NUMBER };
  const s = String(text ?? "").trim()
    .replace(OTHER_DIGIT, asDigit)
    // The Arabic decimal mark, full-width stop, minus and plus, and the minus sign are plain marks written another way.
    .replace(/[\u{66B}\u{FF0E}]/gu, ".").replace(/[\u{2212}\u{FF0D}]/gu, "-").replace(/\u{FF0B}/gu, "+");
  if (!s) return { problem: NOT_A_NUMBER };
  const amb = ONE_MARK_THREE.exec(s);
  if (amb) return { problem: twoWays(s, amb[1], amb[2], amb[3]) };
  if (PLAIN.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? { value: n === 0 ? 0 : n } : { problem: NOT_A_NUMBER };
  }
  const comma = DECIMAL_COMMA.exec(s);
  if (comma) return readTyped(`${comma[1]}${comma[2]}.${comma[3]}`);
  const g = GROUPED.exec(s);
  // Two marks of one kind, or a group then the other mark, can only be thousands: "1.234.567", "1.234,5".
  if (g && g[4] !== g[5]) return readTyped(`${g[1]}${g[2]}${g[3].replace(/\D/g, "")}${g[6] ? "." + g[6] : ""}`);
  return { problem: NOT_A_NUMBER };
}

// Numbers a tool sends: one way to write them on every card, table and
// chart, whatever their size, and one answer to what is no reading at all.

/** What a program writes when it has no number: NaN, inf, null, undefined, with a sign, a currency mark or a unit too ("NaN%",
 *  "$NaN", "-inf ms"). Exactly these spellings: "Nan", "None", "n/a" and "∞" may be a tool's own words and are shown. */
const NO_NUMBER = /^(?:null|undefined|[-+]?[$€£¥]?[-+]?(?:NaN(?:\s[A-Za-z/]{1,8})?|(?:NaN|nan|Infinity|inf)(?:\s?%|\s[A-Za-z]{1,3}(?:\/[a-z]{1,3})?)?))$/;

/** Nothing to read: not sent, blank, not a finite number, a program's word for one, or no number and no words (true, a list). */
export function noReading(v: unknown): boolean {
  if (typeof v === "number") return !Number.isFinite(v);
  return typeof v !== "string" || !v.trim() || NO_NUMBER.test(v.trim());
}

/** A number as a tile shows it: grouped, two decimals; a tiny one to two digits that are not 0; past what a number
 *  holds exactly (1e15) or below a millionth, a short form (1.5E308) rather than hundreds of digits; never NaN or ∞.
 *  Words as sent; a dash for no reading. */
export function fmt(v: unknown): string {
  if (noReading(v)) return "—";
  if (typeof v !== "number") return String(v);
  const a = Math.abs(v);
  if (a === 0) return "0";
  if (a >= 1e15 || a < 1e-6) return v.toLocaleString("en-US", { notation: "scientific", maximumFractionDigits: 2 });
  if (a < 0.01) return v.toLocaleString("en-US", { maximumSignificantDigits: 2 });
  return Number.isInteger(v) ? v.toLocaleString("en-US") : v.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** A number that may be a name (an account, a port, a year): its own digits, not grouped or rounded, without the noise of
 *  binary fractions (0.1 + 0.2 is 0.3); one too large or too small for that, as fmt. */
export function digits(v: number): string {
  if (Number.isSafeInteger(v)) return String(v === 0 ? 0 : v);
  const a = Math.abs(v);
  return a >= 1e15 || a < 1e-6 ? fmt(v) : String(Number(v.toPrecision(15)));
}
