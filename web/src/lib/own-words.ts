// A tool's own sentence on something that failed, when it sent one a person can read. The
// server does the same for a failure answered with an HTTP error (tidewater_console/plugins/text.py, own_sentence); this is for a
// change answered "failed" in a 200. Drawn as letters, never as markup.

/** A stack trace, a library's or a proxy's own error, a web page or JSON: for Details, never for the person at the page. */
const MACHINE = /Traceback|\bFile "|\b\w+(?:Error|Exception|Failure)\b|\[Errno|\bat 0x|\bat [\w.$]+\(|An error occurred \(|upstream|before headers|<!doctype|<\?xml|<\/?(?:html|head|body|title|h1|hr|center|pre)\b|^\s*[{[]/i;
const MAX = 500;

/** The tool's sentence when a person can read it, cut at a sensible length; null for a code, a stack trace or a page of another program. */
export function ownSentence(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  // A bare code ("AccessDenied") is no sentence: two words at least, on one line.
  if (!/\S\s+\S/.test(t) || /[\r\n]/.test(t) || MACHINE.test(t)) return null;
  return t.length > MAX ? `${t.slice(0, MAX - 1).trimEnd()}…` : t;
}

/** A status word that says no, or that it did not go through: never shown with a success mark. */
export const saysNo = (status: string) => /refus|declin|denied|reject|fail|error|held|block|differ|stopped|\bnot(?!hing)\b/i.test(status);
