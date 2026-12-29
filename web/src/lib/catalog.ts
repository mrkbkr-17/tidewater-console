import { catalogShape } from "@/lib/page-shape";
import { counted, MONTHS, toMs } from "@/lib/format";
import { askSource } from "@/lib/paged";

// What the Catalog's pages draw: the tables and buckets the other tools look after, from the Catalog tool's answers (contract catalog-1:
// tools/catalog/docs/contract.md in tidewater-toolkit). The tool searches, sorts and cuts into pages; opening a page asks AWS nothing.
// null is "not known" everywhere, and never drawn as 0.

/** The marks people give a table: may others rely on it. */
export type Advice = "good" | "checked" | "care" | "bad";
/** What a thing in the Catalog is. */
export type Kind = "table" | "view" | "bucket" | "database";
/** What the list is narrowed to; "good" is a mark, "none" is without one. */
export type Show = "all" | "table" | "bucket" | "good" | "none";
/** A tool whose tables or buckets come here, and how the last look at its list went. */
export interface Source { tool: string; name: string; state: "ok" | "never" | "failed"; words: string; read_at: string | null }
/** Over which days use is counted; `full_on`: the day from which that is a whole period. */
export interface Counting { days: number; since: string | null; started: string | null; full_on: string | null }
/** may_edit: may set a mark, an editor of Catalog too; null: a Catalog from before editors, which does not know the mark Checked either. */
interface Head { example: boolean; may_change: boolean; may_edit: boolean | null; now: string | null; read_at: string | null; sources: Source[]; counting: Counting | null }
/** One row of the list. `hit`: the column a search was found in. */
export interface CatalogRow {
  id: string; name: string; kind: Kind; place: string; description: string | null; owner: string | null; mark: Advice | null;
  queries: number | null; people: number | null; last: string | null; hit: { column: string; means: string | null; more: number } | null;
  /** Questions about it without an answer. */
  waiting: number;
  /** The tool's own line on where it is, and its words in place of a use that is not known; null: a Catalog from before Glue's tables had them. */
  database: string | null; where: string | null; not_counted: string | null;
}
/** One button above the list: its words, its number and what a press asks for. */
export interface Filter { label: string; show: Asked["show"]; tool: string; count: number | null }
/** A tool whose last look did not work; read_at: of the list that is shown, null when there is none. */
export interface Late { tool: string; name: string; read_at: string | null; says: string }
/** One page of the list, with the numbers above it. */
export interface CatalogList extends Head {
  data: { total: number; found: number; page: number; pages: number; per_page: number; most: number | null; owners: string[];
    counts: Record<Show, number | null>; rows: CatalogRow[]; empty: Why[] | null;
    /** The tool's line about questions without an answer, and what its link shows; null: none waits, or a Catalog from before questions. */
    waiting: { line: string; link: { label: string; show: "all" | "waiting" } | null } | null;
    /** The buttons, the tools not read, and the words when there is no row; null: a Catalog from before it sent them (nothing: also while there are rows). */
    filters: Filter[] | null; late: Late[] | null; nothing: { title: string; says: string } | null };
}
/** Why there is nothing in the whole catalog, from one tool, in sentences to draw as they are. No list of these: a Catalog from before it said so. */
export interface Why { tool: string | null; name: string; says: string }
/** Words somebody wrote, or that came with the thing. `version` goes back with every change. */
export interface Written { text: string | null; from: "person" | "comment" | "tag" | null; by: string | null; at: string | null; version: number }
/** A column of a table and what it means. */
export interface Column { name: string; type: string; means: Written }
/** The mark a thing has, who gave it and why; `instead`: what to use in its place. */
export interface MarkNow { mark: Advice | null; why: string | null; by: string | null; at: string | null; version: number; instead: { id: string; name: string } | null }
/** Who said who the owner is. */
export interface OwnerNote { from: "person" | "tool" | null; by: string | null; at: string | null; version: number }
/** Everything about one table, bucket or database. `ask`: the people who use it most; `together`: what is used along with it. */
export interface Thing {
  id: string; name: string; kind: Kind; place: string; tool: { id: string; name: string } | null; url: string | null; description: Written; owner: string | null; mark: MarkNow;
  /** Where the owner is from, and the words of the word list that go with it; null: a Catalog from before it kept them. */
  owner_note: OwnerNote | null; words: { number: number; word: string; meaning: string }[] | null;
  use: { queries: number | null; people: number | null; programs: number | null; last: string | null; days: { day: string; queries: number | null }[] } | null;
  ask: { names: boolean; people: { name: string; queries: number | null; owner: boolean }[]; more: number | null };
  columns: Column[]; together: { id: string; name: string; queries: number | null }[]; rows: number | null; bytes: number | null; facts: [string, string][];
  /** Questions without an answer; null: a Catalog from before it kept questions. */
  waiting: number | null;
}
/** The page of one thing. */
export interface CatalogOne extends Head { data: Thing }

/** The list as far as the answer is sound; null when it cannot be drawn. */
export const readList = (answer: unknown) => (catalogShape.list(answer) as CatalogList | undefined) ?? null;
/** One thing, read the same way. */
export const readThing = (answer: unknown) => (catalogShape.one(answer) as CatalogOne | undefined) ?? null;
/** What one of the small screens holds (export, file, settings). */
export const readData = (answer: unknown): Record<string, unknown> => {
  const data = (answer as { data?: unknown } | undefined)?.data;
  return data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
};

/** The tool's address of the list. */
export const LIST = "/v1/pages/list";
/** The tool's address of one thing. */
export const oneSource = (id: string) => askSource("/v1/pages/one", [["id", id]]);
/** waiting: only what has a question without an answer; the line above the list leads there, no button does. */
export interface Asked { q: string; show: Show | "database" | "checked" | "bad" | "waiting"; tool: string; owner: string; sort: "use" | "name"; page: number }
/** Every value `show` may have, to check one that comes from an address. */
export const SHOWS: Asked["show"][] = ["all", "table", "bucket", "database", "good", "checked", "bad", "none", "waiting"];
/** Only the words that say something: the plain list has one address, the tab's own. */
export function listSource({ q, show, tool, owner, sort, page }: Omit<Asked, "tool"> & { tool?: string }): string {
  return askSource(LIST, [["q", q], ["show", show !== "all" && show], ["tool", tool], ["owner", owner], ["sort", sort !== "use" && sort], ["page", page > 1 && page]]);
}

/** The marks as people read them. */
export const MARKS: Record<Advice, string> = { good: "Recommended", checked: "Checked", care: "Be careful", bad: "Do not use" };
/** "48,000". */
export const count = (n: number) => n.toLocaleString("en-US");
/** "1 query", "48,000 queries". */
export const queries = (n: number) => counted(n, "query", "queries");

/** "18.2 million", "48,000". */
export function many(n: number): string {
  for (const [size, word] of [[1e12, "trillion"], [1e9, "billion"], [1e6, "million"]] as const) {
    if (n >= size) return `${(n / size).toLocaleString("en-US", { maximumFractionDigits: 1 })} ${word}`;
  }
  return count(n);
}
/** "42 GB": in thousands, as AWS bills. */
export function size(bytes: number): string {
  const units = ["bytes", "KB", "MB", "GB", "TB", "PB"];
  let at = 0, n = bytes;
  while (at < units.length - 1 && n >= 999.95) { n /= 1000; at++; }
  return `${n.toLocaleString("en-US", { maximumFractionDigits: at && n < 10 ? 1 : 0 })} ${units[at]}`;
}

/** "January 16" of "2027-01-16", a day on the calendar: the same one in every zone. */
export const dayName = (day: string) => { const [, m, d] = day.split("-").map(Number); return `${MONTHS[m - 1]} ${d}`; };
/** How many calendar days before `now` in the person's own zone; null when either is no time. */
function daysBefore(at: string | null, now: string | null): number | null {
  const a = toMs(at), n = toMs(now);
  if (a === null || n === null) return null;
  const noon = (t: number) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  return Math.round((noon(n) - noon(a)) / 86_400_000);
}
/** "Today", "Yesterday", "16 days ago", by the tool's own clock: made-up data stands still. */
export function lastUsed(at: string | null, now: string | null): string | null {
  const n = daysBefore(at, now);
  return n === null ? null : n <= 0 ? "Today" : n === 1 ? "Yesterday" : `${n} days ago`;
}
/** "today", or "December 12", with its year when that is another one. */
export function onDay(at: string | null, now: string | null): string | null {
  const t = toMs(at), n = daysBefore(at, now);
  if (t === null || n === null) return null;
  const d = new Date(t);
  return n === 0 ? "today" : `${MONTHS[d.getMonth()]} ${d.getDate()}${d.getFullYear() === new Date(toMs(now)!).getFullYear() ? "" : `, ${d.getFullYear()}`}`;
}
/** "6:00 AM today", "6:00 AM yesterday", "10:00 PM on December 22". */
export function readAt(at: string | null, now: string | null): string | null {
  const t = toMs(at), d = onDay(at, now);
  return t === null || d === null ? null : `${new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })} ${d === "today" ? d : daysBefore(at, now) === 1 ? "yesterday" : `on ${d}`}`;
}
/** Whether counting began on the day of `now`, in UTC as the tool counts. */
export const beganToday = (c: Counting, now: string | null) => !!c.started && !!now && now.startsWith(c.started);

/** The tools whose tables and buckets come here, by the names people know them by (a tool's own is "Redshift warehouse"), and the ids each goes by. */
export const GIVES = [{ name: "Amazon Redshift", ids: ["redshift"], listed: "redshift" }, { name: "Amazon S3", ids: ["s3", "buckets"], listed: "s3" }];
const GLUE = "glue";
/** The same with Glue, for a Catalog that names it in an empty list too. */
export const GIVES_ALL = [GIVES[0], { name: "AWS Glue", ids: [GLUE], listed: GLUE }, GIVES[1]];
/** The name people know a tool by; `name`, its own, when it is none of these. */
export const called = (id: string, name: string) => (id === GLUE ? "AWS Glue" : GIVES.find((g) => g.ids.includes(id))?.name ?? name);

/** Whether a thing is from Glue: every id starts with the word of the tool that handed it over (the toolkit's check holds that). */
export const ofGlue = (id: string) => id.startsWith(`${GLUE}:`);
const KINDS: Record<Kind, string> = { table: "Table", view: "View", bucket: "S3 bucket", database: "Database" };
/** "Table", "S3 bucket", "Glue table": Glue's say so, as the same table can be in Redshift too. */
export const kindWord = ({ id, kind }: { id: string; kind: Kind }) => (ofGlue(id) ? `Glue ${kind}` : KINDS[kind]);
/** The tables' filter, by the tools they are from: "Redshift tables", "Redshift and Glue tables"; "Tables" when another tool has a list here too. */
export function tablesWord(sources: Source[]): string {
  const from = sources.filter((s) => s.state !== "never" && !GIVES[1].ids.includes(s.tool)).map((s) => (s.tool === GLUE ? "Glue" : s.tool === "redshift" ? "Redshift" : ""));
  return !from.length || from.includes("") ? "Tables" : `${from.sort().reverse().join(" and ")} tables`;
}

const HOUR = 3_600_000, REDSHIFT_READS_BY = 7 * HOUR;
/** The lists a person should know are not of now: not read, failed or older than a day. Each tool goes by its own rhythm, never by another's: S3 reads
 *  once a night, Redshift in the first hours of each UTC day while the warehouse runs. So one of yesterday, well into today, is a paused warehouse. */
export function behind(sources: Source[], now: string | null): Source[] {
  const clock = toMs(now), today = clock === null ? null : Math.floor(clock / (24 * HOUR)) * 24 * HOUR;
  return sources.filter((s) => {
    const t = toMs(s.read_at);
    if (s.state !== "ok") return true;
    if (t === null || clock === null || today === null) return false;
    return clock - t > 26 * HOUR || (s.tool === "redshift" && t < today && clock - today > REDSHIFT_READS_BY);
  });
}
