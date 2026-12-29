import { listed } from "@/lib/format";

// Settings > Tell me: what the pages read, and the words of a message. A real console's server sends (tidewater_console/tell_me.py); the sample
// console shows how it looks, on made-up data, and sends nothing (sample_tell_me.py).

/** Where messages can go. */
export type Place = "email" | "slack" | "teams";
/** A kind of thing that can need somebody, with an example of each word a message may hold. */
export interface Kind { id: string; tool: string; title: string; one: string; many: string; thing: string; who: string; money: string }
/** A kind as the list has it. mute: its tool does not answer just now. */
export interface KindRow extends Kind { on: boolean; suggested: boolean; mute: boolean }
/** What the person chose. often: how messages are bundled. at, quiet_from and quiet_until are hours of the day, in `zone`. */
export interface Choices {
  place: Place; kinds: string[]; things: boolean; people: boolean; money: boolean; often: "hour" | "each" | "day"; at: number;
  quiet: boolean; quiet_from: number; quiet_until: number; through: boolean; zone: string;
}
/** The mail server and the addresses. home, plain: the person allowed a server in the home network, or one without encryption. */
export interface Where { server: string; port: string; from: string; to: string; user?: string; home?: boolean; plain?: boolean }
/** How Tell me stands, from the server. */
export interface TellMe {
  /** false: a real console, which has `where` (null before the setup, empty for a channel). The sample has `made_up`. */
  example?: boolean; where?: Partial<Where> | null; made_up?: Where;
  /** Why the last message could not be sent, and whether it is tried again; who changed the setup last. A real console's only. */
  why?: string; why_key?: string; stopped?: boolean; changed?: { by: string; when: string } | null;
  /** Its file on the computer is damaged, so it is off and not set up, until somebody sets it up again or leaves it off. A real console's only. */
  went_off?: boolean;
  shows: "normal" | "empty" | "wrong"; set: boolean; on: boolean; choices: Choices;
  zones: string[]; kinds: number; suggested: Kind[]; picked: Kind[]; not_sent: number; last: string | null;
  /** The tools that read AWS because this is on, also while no page is open. */
  reads?: Read[];
}
/** How often a tool is asked whether something needs somebody. */
export interface Read { id: string; tool: string; every_minutes: number; /** EC2 says so when its check for idle servers is off. */ idle_check?: false }
/** One page of a list. counts: how many each button over the list would leave. */
export interface Listed<Row> { rows: Row[]; total: number; from: number; to: number; page: number; show: string; counts: Record<string, number> }
/** The kinds. silent_tool: a tool that does not answer just now. silent_on: a message is sent when that happens. */
export interface KindList extends Listed<KindRow> { silent_tool: string | null; silent_on: boolean }
/** The answer to a real console's test. use: what turns it on afterwards. */
export interface TestAnswer { took: boolean; use?: string; why?: string; why_key?: string; code?: string }
/** A message in "Messages sent". state "maybe": it is not known whether it arrived. */
export interface SentRow { id: number; when: string; test: boolean; failed: boolean; state?: "failed" | "trying" | "maybe"; why?: string; parts: { tool: string; n: number; words: string }[] }

/** The three places in words. */
export const PLACES: Record<Place, { name: string; line: string }> = {
  email: { name: "Email", line: "Through your own mail server." },
  slack: { name: "Slack", line: "To one channel, through an address you make in Slack." },
  teams: { name: "Teams", line: "To one channel, through an address you make in Teams." },
};

/** What is typed in the form. It stays in the open card. In the sample it is sent nowhere; on a real console the test carries it to the server, once (data.ts, sendTest). */
export interface Typed { to: string; from: string; server: string; port: string; user: string; pass: string; slack: string; teams: string }
/** An empty form. */
export const NOTHING_TYPED: Typed = { to: "", from: "", server: "", port: "587", user: "", pass: "", slack: "", teams: "" };

/** Whether this is the sample, which sends nothing. Anything but a clear "false" counts as the sample. */
export const isSample = (doc: TellMe) => doc.example !== false;
/** Where messages go, with nothing left undefined. */
export const whereOf = (doc: TellMe): Where => ({ server: "", port: "587", from: "", to: "", ...(doc.where ?? doc.made_up) });

/** An hour as a clock shows it: 7 is "07:00". */
export const hour = (h: number) => `${String(h).padStart(2, "0")}:00`;
const inQuiet = (c: Choices, h: number) => c.quiet && (c.quiet_from < c.quiet_until ? h >= c.quiet_from && h < c.quiet_until : h >= c.quiet_from || h < c.quiet_until);
/** When the one message of the day comes: at its hour, or after the quiet hours it falls in. */
export const dayHour = (c: Choices) => (inQuiet(c, c.at) ? c.quiet_until : c.at);
/** How often, in words. */
export const oftenText = (c: Choices) => ({ hour: "At most one message an hour", each: "One message for each thing", day: `Once a day, at ${hour(dayHour(c))}` })[c.often];
/** The quiet hours in words. */
export const quietText = (c: Choices) => (c.quiet ? `${hour(c.quiet_from)} to ${hour(c.quiet_until)} (${c.zone})${c.through ? ", but a risky change comes through" : ""}` : "None");
/** What a message may hold, in words. */
export const saysText = (c: Choices) => {
  const more = [c.things && "names of things", c.people && "names of people", c.money && "amounts"].filter(Boolean);
  return `Counts and tool names${more.length ? `, ${more.join(", ")}` : " only"}`;
};

/** 60: "about once an hour"; 240: "about every 4 hours". */
export function rhythm(minutes: number): string {
  for (const [size, one, more] of [[10080, "a week", "weeks"], [1440, "a day", "days"], [60, "an hour", "hours"]] as const)
    if (minutes % size === 0) return minutes === size ? `about once ${one}` : `about every ${minutes / size} ${more}`;
  return `about every ${minutes} minutes`;
}
/** Which tools read AWS while Tell me is on, how often, and what EC2's check may cost; "" when none does. The cost: 3 CloudWatch metrics for each
 *  running server, 24 times a day for 30 days, at $0.01 for 1,000 metrics (AWS price list, US East, 2026-12-17). */
export function readsText(reads: Read[] = []): string {
  if (!reads.length) return "";
  const groups = [...new Set(reads.map((r) => r.every_minutes))].sort((a, b) => a - b).map((m) => ({ m, tools: reads.filter((r) => r.every_minutes === m).map((r) => r.tool) }));
  const parts = groups.map(({ m, tools }) => `${listed(tools)} ${rhythm(m)}`);
  const said = parts.length < 2 ? parts[0] : `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`;
  return `While this is on, Tidewater reads AWS even when no page is open: ${said}.${reads.some((r) => r.id === "ec2" && r.idle_check !== false) ? " EC2’s check for idle servers costs about 2 cents a month for each running server." : ""}`;
}

/** What is sent. */
export interface Message { subject: string; body: string }
/** "Costs: 1 likely over budget (garden)": the example of one kind, with as much as was picked. */
export function lineOf(k: Kind, c: Pick<Choices, "things" | "people" | "money">): string {
  const more = [c.things && k.thing, c.people && k.who && `by ${k.who}`, c.money && k.money].filter(Boolean);
  return `${k.tool}: 1 ${k.one}${more.length ? ` (${more.join(", ")})` : ""}`;
}
const message = (n: number, lines: string[]): Message => {
  const s = n === 1 ? "1 thing needs you" : `${n} things need you`;
  return { subject: `Tidewater: ${s}`, body: `${s}.\n\n${lines.join("\n")}\n\nOpen Tidewater on your computer to see more.` };
};
/** What a message would look like with these choices, from up to four kinds. */
export const example = (kinds: Kind[], c: Choices): Message => { const some = kinds.slice(0, 4); return message(some.length, some.map((k) => lineOf(k, c))); };
/** The test message, as the server sends it. */
export const TEST: Message = { subject: "Tidewater: a test",
  body: "This is a test from Tidewater.\nIf you can read it, messages arrive here.\nNothing needs you now because of it." };
const partText = (p: SentRow["parts"][number]) => `${p.tool}: ${p.n} ${p.words}`;
/** A sent message in one line, for the list. */
export const sentLine = (m: SentRow) => (m.test ? "A test" : m.parts.map(partText).join(" · "));
/** A sent message as it went out. */
export const sentMessage = (m: SentRow): Message => (m.test ? TEST : message(m.parts.reduce((a, p) => a + p.n, 0), m.parts.map(partText)));

/** What is missing or wrong in "Where should a message go?", in plain words; "" when nothing is. */
export function placeProblem(place: Place, t: Typed): string {
  if (place === "email") {
    if (!/.+@.+/.test(t.to)) return "Type the email address to send to.";
    if (!/.+@.+/.test(t.from)) return "Type the email address to send from.";
    if (!t.server.trim()) return "Type the name of your mail server.";
    return t.pass ? "" : "Type the password.";
  }
  const address = t[place].trim();
  return !address ? "Paste the address of the channel." : /^https:\/\/.+/.test(address) ? "" : "That address does not start with https://. Copy the whole address.";
}
/** What is wrong with the quiet hours, or "". */
export const quietProblem = (c: Choices) => (c.quiet && c.quiet_from === c.quiet_until ? "Quiet hours start and end at the same time. Change one of them." : "");
