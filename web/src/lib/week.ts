import { eachIn, obj as o, objsIn } from "@/lib/shape";
import { nameOf } from "@/lib/costs-read";
import { clockIn, counted, dollars, listed, MONTHS } from "@/lib/format";

// The Weekly summary: what the tools' own answers say about the last 7 days. Only what a tool really sent is
// counted; what it did not send is "Not known", never 0. No tool is asked for anything new, and Costs never asks AWS for it.

const HOUR = 3_600_000, DAY = 24 * HOUR;
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "1 change", "1,200 changes". */
export const many: (n: number, one: string, more: string) => string = counted;
/** "09:05", in UTC. */
export const clock = (t: number) => clockIn("UTC", t);
/** "Today, 09:00", "Tuesday, 14:12", or "14 November, 17:03" for what is a week old or more, in UTC. `day`: only the day is known, so no clock time. */
export function when(t: number, now: number, day = false): string {
  const ago = Math.floor(now / DAY) - Math.floor(t / DAY), d = new Date(t);
  const said = ago === 0 ? "Today" : ago > 0 && ago < 7 ? WEEKDAY[d.getUTCDay()] : `${dayOf(t)}${d.getUTCFullYear() === new Date(now).getUTCFullYear() ? "" : ` ${d.getUTCFullYear()}`}`;
  return day ? said : `${said}, ${clock(t)}`;
}
/** A day ("2026-12-21") or a time as a tool sent it. Midnight to the second is a day too: EC2 writes a date that way. */
export function moment(v: unknown): { at: number; day: boolean } | null {
  const at = typeof v === "string" ? Date.parse(v) : NaN;
  return Number.isFinite(at) ? { at, day: /^\d{4}-\d\d-\d\d(T00:00(:00(\.0+)?)?(Z|\+00:00))?$/.test(v as string) } : null;
}
/** Since when something needs somebody, for the card, or null when the tool does not say it. */
export function sinceWords(need: { since?: string; since_or_before?: boolean }, now: number): string | null {
  const m = moment(need.since);
  return m && m.at <= now + DAY ? `${when(m.at, now, m.day)}${m.day ? "" : " UTC"}${need.since_or_before ? ", or earlier" : ""}` : null;
}
/** "A, B and C". */
export const joined = listed;
/** "Friday 18 to Friday 25 December", in UTC. */
export function span(from: number, to: number): string {
  const a = new Date(from), b = new Date(to), month = (d: Date) => MONTHS[d.getUTCMonth()];
  const day = (d: Date) => `${WEEKDAY[d.getUTCDay()]} ${d.getUTCDate()}`;
  return `${day(a)}${month(a) === month(b) ? "" : ` ${month(a)}`} to ${day(b)} ${month(b)}`;
}
/** The last 7 days in words. */
export const weekOf = (now: number) => span(now - 7 * DAY, now);
/** "24 December". */
export const dayOf = (t: number) => `${new Date(t).getUTCDate()} ${MONTHS[new Date(t).getUTCMonth()]}`;
/** How long something took, in its largest whole unit. */
export function lasted(ms: number): string {
  const m = Math.round(ms / 60_000);
  return m < 60 ? many(m, "minute", "minutes") : m < 1440 ? many(Math.round(m / 60), "hour", "hours") : many(Math.round(m / 1440), "day", "days");
}

/** The rows of a CSV file, each by its heading. */
export function csvRows(text: string): Record<string, string>[] {
  const rows: string[][] = [[]], body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let cell = "", quoted = false;
  const end = () => { rows[rows.length - 1].push(cell); cell = ""; };
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (body[i + 1] === '"') { cell += c; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") end();
    else if (c === "\n") { end(); rows.push([]); }
    else if (c !== "\r") cell += c;
  }
  end();
  const [head, ...rest] = rows;
  return rest.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

/** One thing that broke in these 7 days, and when it worked again. */
export interface Broke { key: string; tool: string; thing: string; what: string; at: number; why: string;
  /** gone: the thing was removed, so it neither works again nor is broken. */ state: "broken" | "back" | "gone";
  /** When it worked again; null while it does not, and when nobody knows the time. */ back: number | null;
  /** It may have broken before `at`. */ before: boolean;
  /** It may have worked again before `back`. */ backBefore?: boolean;
  /** Only the days are known: no clock time is shown. */ days?: boolean;
  /** The time it broke is not known; `at` is when the tool first saw it. */ seen?: boolean;
  /** Glue: how many of its runs failed. */ fails?: number; region?: string;
  /** The tool's page that shows it. */ page?: string }

// What is still broken first, then the newest.
export const brokenFirst = (rows: Broke[]) => rows.sort((a, b) => Number(a.state !== "broken") - Number(b.state !== "broken") || b.at - a.at);
/** A cell as it was before the tool made it safe for a spreadsheet. */
const cell = (v: string) => v.replace(/^'(?=\s*[=+@-])/, "");
// Checked first: Date.parse makes a year 2000 of "".
const utc = (v = "") => (/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(v) ? Date.parse(`${v.replace(" ", "T")}:00Z`) : NaN);

/** From Glue's own file of runs ("All runs", as CSV). Null: it is not that file. */
export function brokeRuns(text: string, tool: string): Broke[] | null {
  const rows = csvRows(text);
  if (!["Name", "Kind", "Region", "Started (UTC)", "Result"].every((h) => text.split("\n", 1)[0].includes(h))) return null;
  const runs = rows.map((r) => ({ r, at: utc(r["Started (UTC)"]) })).filter((x) => Number.isFinite(x.at)).sort((a, b) => a.at - b.at);
  const open = new Map<string, Broke>(), all: Broke[] = [], seen = new Set<string>();
  for (const { r, at } of runs) {
    const key = [r.Kind, r.Region, r.Name].join("/"), now = open.get(key), first = !seen.has(key);
    if (r.Result !== "Running") seen.add(key);
    if (r.Result === "Failed") {
      if (now) { now.fails = (now.fails ?? 0) + 1; now.why = r["Why it failed"] || now.why; continue; }
      const one: Broke = { key: `${key}/${at}`, tool, thing: cell(r.Name), what: r.Kind === "Crawler" ? "The crawler failed" : "The job failed", at, back: null, state: "broken", why: r["Why it failed"] || "", fails: 1, before: first };
      open.set(key, one);
      all.push(one);
    } else if (r.Result === "Fine" && now) { now.back = at; now.state = "back"; open.delete(key); }
  }
  return brokenFirst(all);
}

/** From a tool's own notes of what broke, as CSV (EC2's list "broke"). `left`: a row could not be read. Null: it is not that file. */
export function brokeNotes(text: string, tool: string): { rows: Broke[]; left: boolean } | null {
  if (!["Name", "What broke", "Broke (UTC)", "Works again (UTC)", "State", "First seen (UTC)"].every((h) => text.split("\n", 1)[0].includes(h))) return null;
  const all = csvRows(text), rows = all.flatMap((r): Broke[] => {
    const broke = utc(r["Broke (UTC)"]), first = utc(r["First seen (UTC)"]), at = Number.isFinite(broke) ? broke : first, back = utc(r["Works again (UTC)"]);
    if (!Number.isFinite(at) || !r["What broke"]) return [];
    const state = r.State === "Works again" ? "back" : r.State === "Removed" ? "gone" : "broken";
    return [{ key: [tool, r.Region, r.ID, r["What broke"], at].join("/"), tool, thing: cell(r.Name) || cell(r.ID || ""), what: r["What broke"], at, why: cell(r.Why || ""), state,
      back: state === "back" && Number.isFinite(back) ? back : null, before: false, seen: !Number.isFinite(broke), region: r.Region || "" }];
  });
  return { rows: brokenFirst(rows), left: rows.length < all.length };
}

/** From a tool's answer of what broke, by the console's own address (Bedrock: days, no times; Redshift and S3: times). Null: it is not that answer. */
export function brokeItems(answer: unknown, tool: string): { rows: Broke[]; left: boolean } | null {
  const d = o(answer);
  if (!Array.isArray(d.items)) return null;
  const all = eachIn(d.items, (i) => i), rows = all.flatMap((i): Broke[] => {
    const start = moment(i.start), end = moment(i.end);
    if (!start || !i.thing || !i.what) return [];
    return [{ key: `${tool}/${String(i.id)}`, tool, thing: String(i.thing), what: String(i.what), at: start.at, why: String(i.why || ""), state: i.over === true ? "back" : "broken", back: end ? end.at : null,
      before: i.before === true, backBefore: i.end_before === true, days: !String(i.start).includes("T"), region: String(i.region || ""), page: typeof i.page === "string" ? i.page : undefined }];
  });
  return { rows: brokenFirst(rows), left: d.cut === true || rows.length < all.length };
}

/** Changes of one kind of maker, with those who made the most. */
export interface Who { changes: number; top: { name: string; changes: number }[] }
/** CloudTrail's count of the 7 days, people and programs apart. `unclear`: AWS's record does not say which. */
export interface WhoWeek { people: Who; programs: Who; unclear: Who; complete: boolean }
/** That count out of the tool's answer; null when one of the three is missing, as a part would look like all. */
export function whoWeek(v: unknown): WhoWeek | null {
  const d = o(v), n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null);
  const of = (key: string): Who | null => {
    const g = objsIn(d.by).find((x) => x.key === key), changes = n(g?.changes);
    return g && changes !== null ? { changes, top: eachIn(g.top, (t) => { const c = n(t.changes); return typeof t.name === "string" && t.name && c !== null ? { name: t.name, changes: c } : null; }) } : null;
  };
  const people = of("people"), programs = of("programs"), unclear = of("unclear");
  return people && programs && unclear ? { people, programs, unclear, complete: d.complete === true } : null;
}

/** What one tool cost in these 7 days and the 7 before. */
export interface CostRow { key: string; name: string; is: number; was: number; change: number }
/** The last 7 days AWS has counted beside the 7 before them. `old`: the last reading is too old, or has too few days; `read` is its day. */
export type CostWeek = { old: false; is: number; change: number; days: string; before: string; rows: CostRow[] } | { old: true; read: number | null };

const money = (v: unknown) => (typeof v === "string" && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const cents = (n: number) => Math.round(n * 100) / 100;
/** AWS counts a day one to two days late; a last day older than this is an old reading. */
const LATE = 4 * DAY;

/** From the days of Costs' Overview, as it was last read. The days AWS has not counted yet (without a figure) are left out. */
export function costWeek(answer: unknown, now: number): CostWeek | null {
  const head = o(answer), d = o(head.data), readAt = Date.parse(String(head.read_at)), read = Number.isFinite(readAt) ? readAt : null;
  if (typeof head.state !== "string") return null;
  // Made-up data stands still: its own day is its today.
  const today = head.example === true && read !== null ? read : now;
  const days = objsIn(d.days).map((x) => ({ at: Date.parse(`${String(x.day)}T00:00:00Z`), amount: money(x.amount), tools: o(x.tools) })).filter((x) => Number.isFinite(x.at)).sort((a, b) => a.at - b.at);
  while (days.length && days[days.length - 1].amount === null) days.pop();
  const last = days.slice(-14);
  const whole = last.length === 14 && last.every((x, i) => x.amount !== null && x.at === last[0].at + i * DAY);
  if (!whole || today - last[13].at > LATE) return { old: true, read };
  const names = new Map(objsIn(o(d.by).tool).map((t) => [String(t.key), String(t.name)]));
  const sum = (part: typeof last, of: (x: (typeof last)[number]) => number) => cents(part.reduce((n, x) => n + of(x), 0));
  const was = last.slice(0, 7), is = last.slice(7), all = (x: (typeof last)[number]) => x.amount ?? 0;
  const rows = [...new Set(last.flatMap((x) => Object.keys(x.tools)))].map((key) => {
    const of = (x: (typeof last)[number]) => money(x.tools[key]) ?? 0, a = sum(was, of), b = sum(is, of);
    return { key, name: names.get(key) || nameOf(key), is: b, was: a, change: cents(b - a) };
  }).sort((a, b) => b.change - a.change);
  return { old: false, is: sum(is, all), change: cents(sum(is, all) - sum(was, all)), days: span(is[0].at, is[6].at), before: span(was[0].at, was[6].at), rows };
}
/** "+$4.20" or "−$4.20". */
export const plus = (n: number) => dollars(n, { change: true });
/** "$4.20", never with a sign. */
export const usd = (n: number) => dollars(Math.abs(n));
