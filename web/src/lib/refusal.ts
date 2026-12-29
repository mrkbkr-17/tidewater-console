import { ApiError } from "@/lib/api";

// A tool that refuses a form may send its reasons twice: under `problems`, by field, and again as its message, each with the
// field's inner key ("subnet: pick another network"). The toolkit does so up to 0.8.1. The person reads each reason once, and
// never the key.

/** The console cuts a tool's message at 500 characters (plugins/client.py), so a long one is only the start of the reasons. */
const CUT = 500;

const count = (n: number) => `This cannot go ahead yet: ${n === 1 ? "one thing needs" : `${n} things need`} changing first.`;

const reasonsOf = (e: ApiError) => Object.entries(e.fields).filter(([, m]) => typeof m === "string" && m);

/** When the message is only the reasons again: what stands before them ("EC2: "), and whether they came with their keys. */
function onlyReasons(e: ApiError): { before: string; keyed: boolean } | null {
  const reasons = reasonsOf(e);
  if (!reasons.length) return null;
  const said = e.message.trim();
  /** Where the message starts to be nothing but `all` (the console puts "EC2: " before it); -1 when it says something else. */
  const from = (all: string) => {
    const at = said.indexOf(all.slice(0, 40));
    if (at < 0) return -1;
    const rest = said.slice(at);
    return rest === all || rest === `${all}.` || (rest.length >= CUT && all.startsWith(rest)) ? at : -1;
  };
  const keyed = from(reasons.map(([k, m]) => `${k}: ${m}`).join("; "));
  if (keyed >= 0) return { before: said.slice(0, keyed), keyed: true };
  const plain = from(reasons.map(([, m]) => m).join("; "));
  return plain >= 0 ? { before: said.slice(0, plain), keyed: false } : null;
}

/** What to say at the top of a refusal. `beside`: each reason also stands by its field, so the top line only counts them. */
export function refusalWords(e: ApiError, beside: boolean): string {
  const only = onlyReasons(e);
  if (!only || (!beside && !only.keyed)) return e.message;
  const reasons = reasonsOf(e);
  return only.before + (beside ? count(reasons.length) : reasons.map(([, m]) => m).join("; "));
}

/** Whether a refusal says more than its reasons: words of its own, what to do next, or details. */
export const saysMore = (e: ApiError) => !onlyReasons(e) || !!e.next || !!e.details;

/** The tool's sentence with the reasons no field shows (`rest`) after it; only those reasons when the sentence is just the
 *  reasons again (a tool's settings card). */
export function refusalRest(e: ApiError, rest: string[]): string {
  const only = onlyReasons(e);
  return only ? only.before + rest.join("; ") : [e.message, ...rest].join(" ");
}
