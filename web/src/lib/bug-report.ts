// The words of a bug report, and the two ways it leaves: an email from the person's own mail program, or GitHub's form. Tidewater
// sends nothing itself. Nothing here reads the page: a report never holds its address, the error's message, or who is signed in.

/** Where an emailed report goes. */
export const BUGS_EMAIL = "bugs@tidewater.tools";
const ISSUES = "https://github.com/mrkbkr-17/tidewater-console/issues";
/** The bugs people reported, the fixed ones too. */
export const BUG_LIST = `${ISSUES}?q=${encodeURIComponent("is:issue label:bug")}`;

/** The most each box takes. The two of the first step and the details always fit in the report. */
export const MAX = { what: 800, want: 300, title: 120, report: 1500 };
const LINE = 100;   // of the details, so a tool's long name cannot push the rest out

// What is taken out of the person's own words. The shapes of secrets follow the toolkit's hide.py, but are stricter: that one reads logs,
// this one reads sentences, and "Password: it never works" must stay as it is. Two rules for every shape: what it keeps in front of the
// secret is its one group in brackets; and nothing without an upper limit stands where a match can start at many places, or a very long
// text takes minutes.
const AWS_KEY = ["[AWS key]", "AWS key"] as const, WORD = ["[password or token]", "password or token"] as const;
const CODE = ["[setup code]", "setup code"] as const, LINK = ["[signed link]", "signed link"] as const;

/** Taken out already: a second look at the same text changes nothing. */
const FRESH = String.raw`(?!\[(?:AWS|account|email|IP|password|setup|signed) ?[a-z ]{0,20}\])`;
/** The names a secret goes by. */
const NAMED = "(?:pass(?:word|wd|phrase)|pwd|_pass|secret(?:[ _-]?(?:string|access[ _-]?key|key))?|token|(?:api|private)[ _-]?key|access[ _-]?key(?:[ _-]?id)?|credentials?)";
/** Ordinary things people write behind such a name that have a digit too: a Region, a length, a time, a version, a kind of token. */
const ORDINARY = String.raw`(?!https?:|[a-z]{2}-[a-z]{4,12}-\d|\d+(?:characters?|letters?|digits?|days?|hours?|minutes?|seconds?|times)|\d{1,2}:\d\d|v\d|sha-?\d|oauth|base64|http|ipv\d|[\w.+-]{1,64}@[\w-]{1,64}\.)`;
/** What reads as a secret, not as a word: letters with digits, a sign in the middle, or a long number. */
const ODD = String.raw`(?:(?=[^\s"']{6})(?:(?=[^\s"']{0,200}[a-z])(?=[^\s"']{0,200}\d)|(?=[^\s"']{0,200}[!@#$%^&*+=~]\w))[^\s"']*[^\s"'.,;:?)\]}]|\d{6,11}(?!\d))`;
/** Half a setup code: it never holds 0, 1, I or O. */
const HALF = "[2-9A-HJ-NP-Z]{4}";
const SETUP = "(?:setup|recovery|user|device)[ _-]?code";
/** The settings that make a link a signed one; a link inside another has its signs written as %26 and %3D. */
const SIGNED = /(?:[?&;]|%3F|%26)(?:x-amz-(?:signature|credential|security-token)|signature|sig)(?:=|%3D)/i;

/** Each shape: what stands there instead, what it is called in the notice, and for a link whether it is one to take out. The order
 *  counts: a whole link or name goes before the parts that can be in it. */
const PRIVATE: [shape: RegExp, instead: string, kind: string, only?: (found: string) => boolean][] = [
  [/-----BEGIN [A-Z ]{0,40}PRIVATE KEY[^]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g, ...WORD],
  [/\bhttps?:\/\/[^\s"'<>]+/gi, ...LINK, (link) => SIGNED.test(link)],
  [/arn:aws[\w-]*:\S+/g, "[AWS name]", "AWS resource name"],
  // An access key; a secret key is 40 signs of three sorts; a session token is long and starts in one of a few ways.
  [/(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])/g, ...AWS_KEY],
  [/(?<![\w/+-])(?=[^A-Z]{0,39}[A-Z])(?=[^a-z]{0,39}[a-z])(?=[^\d]{0,39}\d)[A-Za-z0-9/+]{40}(?![\w/+=-])/g, ...AWS_KEY],
  [/(?<![\w/+-])(?:IQoJ|FwoG|FwoD|FQoG|AQoD|AgoJ)[\w/+%-]{40,}={0,2}/g, ...AWS_KEY],
  [new RegExp(`(\\bx-amz-(?:signature|security-token|credential)(?:=|%3D|:[ \\t]{0,3}))${FRESH}[^&\\s"']+`, "gi"), ...LINK],
  // A setup code: right behind its name in any way it is typed, further on or behind "code" alone only with a digit in it.
  [new RegExp(`((?:${SETUP}["']?\\s{0,3}(?:[:=]|(?:is|was)(?: now)?:?\\s)\\s{0,3}["']?|/start#)(?=[a-z-]{0,8}[2-9]))${HALF}-?${HALF}(?![\\w-])`, "gi"), ...CODE],
  [new RegExp(`((?:[Ss]etup|[Rr]ecovery|[Uu]ser|[Dd]evice)[ _-]?[Cc]ode["']?\\s{0,3}(?:[:=]|(?:is|was)(?: now)?:?\\s)\\s{0,3}["']?|/start#)${HALF}-${HALF}(?![\\w-])`, "g"), ...CODE],
  [new RegExp(`((?:${SETUP}|(?<![a-z])code(?![a-z]))[^]{0,30}?)(?<![\\w-])(?=[a-z-]{0,8}[2-9])(?=[2-9-]{0,8}[a-z])${HALF}-${HALF}(?![\\w-])`, "gi"), ...CODE],
  // Sign-ins that say what they are, with or without a name beside them.
  [/(\bauthorization["']?\s{0,3}[:=]\s{0,3})(?=AWS4-|Basic |Bearer |v1\.)[^\r\n]+/gi, ...WORD],
  [/(\bbearer[ \t]{1,3})(?=\S{0,200}\d|\S{20})[^\s"',;[\]]{8,}/gi, ...WORD],
  [/(?<![\w-])eyJ[\w-]{8,}\.[\w-]+(?:\.[\w-]*)?/g, ...WORD],
  [/(?<![\w-])v1(?:\.[\w-]{40,}={0,2}|(?:-needs)?\.[\w-]{16,}\.[\w-]{16,})/g, ...WORD],
  [/(\bhooks\.slack(?:-gov)?\.com\/)(?:services|workflows|triggers)\/[^\s"'<>]+/gi, ...WORD],
  [new RegExp(`(://[^\\s/:@]{0,200}:)${FRESH}[^\\s@/]{1,200}(?=@)`, "g"), ...WORD],
  // A name and its value: AWS's XML, JSON, a settings line, SQL, and last a sentence, where the value must not look like a word.
  [new RegExp(`(<(?:secretaccesskey|sessiontoken|token(?:-\\d{1,3})?|(?:aws)?accesskeyid|signature(?:provided)?|(?:master)?(?:user)?password)>)${FRESH}[^<\\s]+`, "gi"), ...WORD],
  [new RegExp(`(${NAMED}\\\\?["']\\s{0,3}:\\s{0,3}\\\\?["'])${FRESH}(?:\\\\.|[^"'\\\\\\n])+`, "gi"), ...WORD],
  [new RegExp(`(${NAMED}["']?[ \\t]{0,3}=(?!=)>?[ \\t]{0,3})${FRESH}(?:"[^"\\n]+"?|'[^'\\n]+'?|[^\\s,;&"'})\\]]+)`, "gi"), ...WORD],
  [new RegExp(`(\\b(?:identified\\s{1,3}by|master_symmetric_key)\\s{1,3})(?:"[^"\\n]+"?|'[^'\\n]+'?)`, "gi"), ...WORD],
  [new RegExp(`((?:${NAMED}(?:["']?[ \\t]{0,3}:\\s{0,3}|[ \\t]{1,3}(?:is|was)(?: now)?:?\\s{1,3}|[ \\t]{1,3}(?=["'“‘]))|--[\\w-]{0,30}${NAMED}[ \\t]{1,3})["'“‘]?)${FRESH}${ORDINARY}${ODD}`, "gi"), ...WORD],
  [/(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[email]", "email address"],
  [/\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g, "[account number]", "AWS account number"],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, "[IP address]", "IP address"],
];

/** `text` without them; the kinds that were found go into `took`. */
export function withoutPrivate(text: string, took = new Set<string>()): string {
  return PRIVATE.reduce((t, [shape, instead, kind, only]) => t.replace(shape, (found: string, kept: unknown) => {
    if (only && !only(found)) return found;
    took.add(kind);
    return (typeof kept === "string" ? kept : "") + instead;   // without a group, the second one is the place, a number
  }), text);
}

/** "Chrome 143 on Windows", from what the browser says it is. Edge and Opera also call themselves Chrome, and Chrome Safari: the order counts. */
export function browserName(agent: string): string {
  const found = ([["Edge", /Edg\w*\/(\d+)/], ["Opera", /OPR\/(\d+)/], ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/], ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
    ["Safari", /Version\/(\d+).*Safari/]] as const).map(([name, at]) => [name, at.exec(agent)?.[1]]).find(([, version]) => version);
  const system = ([["Windows", /Windows/], ["Android", /Android/], ["iOS", /iPhone|iPad/], ["macOS", /Mac OS X/], ["ChromeOS", /CrOS/], ["Linux", /Linux/]] as const)
    .find(([, at]) => at.test(agent))?.[0];
  return `${found ? found.join(" ") : "another browser"}${system ? ` on ${system}` : ""}`;
}

/** The error's type, "TypeError". Never its message, which can hold a name. Anything that does not look like a type is only "Error". */
export function errorType(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  return /^[A-Z][A-Za-z]{0,39}$/.test(name) ? name : "Error";
}

/** What Tidewater adds to a report by itself. */
export interface Details {
  /** The menu's own names of where the person is: ["Amazon S3", "Buckets"]. */ page: string[];
  /** "Tidewater console 0.4.0", then the open tool's. */ versions: string[];
  /** After a page that failed: what its card said, and the error's type. */ failed?: { said: string; type: string };
}

/** The title and the whole report, from what was typed and what Tidewater adds. */
export function writeReport(typed: { what: string; want: string }, { page, versions, failed }: Details, agent: string) {
  const took = new Set<string>();
  const what = withoutPrivate(typed.what.trim(), took), want = withoutPrivate(typed.want.trim(), took);
  const line = what.split("\n")[0];
  const first = (/^.*?[.!?](?=\s|$)/.exec(line)?.[0] ?? line).replace(/\.$/, "");
  const details = [`Page: ${page.join(", ")}`, failed && `Error: ${failed.said} (${failed.type} in ${page.at(-1)})`, ...versions, `Browser: ${browserName(agent)}`]
    .filter((l): l is string => !!l).map((l) => l.slice(0, LINE));
  return {
    title: first.length > 80 ? first.slice(0, 77).trimEnd() + "…" : first,
    report: ["What went wrong", what, "", ...(want ? ["What I expected", want, ""] : []), "Details from Tidewater", ...details].join("\n"),
    took: [...took],
  };
}

/** The title of a report that was given none. */
export const NO_TITLE = "A bug in Tidewater";
/** Half of a sign, as a box that is full can leave one behind, makes encodeURIComponent throw. */
const inLink = (text: string) => encodeURIComponent(text.replace(/\p{Surrogate}/gu, ""));

/** Some mail programs on Windows cut a longer link. */
const LONGEST_EMAIL = 1900;
/** The new email, filled in. A report too long for a link is left out; the last step then says how to copy it. */
export function emailLink(title: string, report: string): string {
  const start = `mailto:${BUGS_EMAIL}?subject=${inLink(title.trim() || NO_TITLE)}`;
  const whole = `${start}&body=${inLink(report.replace(/\r?\n/g, "\r\n"))}`;
  return whole.length > LONGEST_EMAIL ? start : whole;
}

/** GitHub refuses an address over about 8,000 characters. */
const LONGEST_ISSUE = 7500;
/** GitHub's form for a new report, filled in the same way. */
export function issueLink(title: string, report: string): string {
  const start = `${ISSUES}/new?title=${inLink(title.trim() || NO_TITLE)}`;
  const whole = `${start}&body=${inLink(report)}`;
  return whole.length > LONGEST_ISSUE ? start : whole;
}
