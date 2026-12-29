import { counted, listed } from "@/lib/format";
import { askSource } from "@/lib/paged";
import { isObj, objsIn, textIn, textsIn, type Obj } from "@/lib/shape";
import type { CatalogOne, Kind } from "@/lib/catalog";
import { ApiError, postJson } from "@/lib/api";
import { ownSentence } from "@/lib/own-words";
import { catalogShape } from "@/lib/page-shape";

// What still has no description, owner or mark, and filling it in by file, from the Catalog tool's answers:
// "What is missing" and "A CSV file, out and in" in its contract. The tool counts, orders, cuts into pages and checks the file.

/** What a table or bucket can be without. */
export type Lack = "description" | "owner" | "mark";
/** In the order the page shows them. */
export const LACKS: Lack[] = ["description", "owner", "mark"];
/** How each is said on the page. */
export const LACK_WORDS: Record<Lack, string> = { description: "No description", owner: "No owner", mark: "No mark" };
/** owner null: names are off, so owners are not looked at. */
export interface Lacking { total: number; any: number; description: number | null; owner: number | null; mark: number | null }
/** One place (a schema, or all of a tool's buckets) with how much is missing there. */
export interface Group { tool: string; name: string; place: string | null; database: string | null; schema: string | null; numbers: Lacking }
/** One thing that lacks something. */
export interface MissingRow { id: string; name: string; kind: Kind; place: string; lacks: Lack[] }
/** The page "What is missing"; `groups_more`: places that did not fit in the answer. */
export interface MissingPage extends Omit<CatalogOne, "data"> {
  data: { line: string; owners: boolean; numbers: Lacking; csv: string | null; asked: Record<string, unknown>; tools: { tool: string; name: string; numbers: Lacking }[]; groups: Group[]; groups_more: number;
    found: number; page: number; pages: number; per_page: number; rows: MissingRow[] };
}
/** The page as far as it is sound; null when it cannot be drawn. */
export const readMissing = (answer: unknown) => (catalogShape.missing(answer) as MissingPage | undefined) ?? null;

/** The words that narrow the page to one place, from wide to narrow. */
export const WHERE = ["tool", "place", "database", "schema"] as const;
/** The place the page is narrowed to. */
export type Where = Partial<Record<(typeof WHERE)[number], string>>;
/** What the page is asked for. */
export interface MissingAsked { q: string; lacks: Lack | ""; where: Where; page: number }
/** Nothing narrowed, the first page. */
export const MISSING_ALL: MissingAsked = { q: "", lacks: "", where: {}, page: 1 };
/** The tool's address of the page; only the words that say something are in it. */
export function missingSource({ q, lacks, where, page }: MissingAsked): string {
  return askSource("/v1/pages/missing", [["q", q], ["lacks", lacks], ...WHERE.map((k) => [k, where[k]] as const), ["page", page > 1 && page]]);
}

// ---------------------------------------------------------------- the file, brought back

/** One change a file would make. `replaces`: who wrote the words it takes the place of; `with`: what else changes along with it. */
export interface Change { name: string; what: string; column: string | null; before: string | null; after: string; replaces: { by: string | null; at: string | null } | null; with: string[] }
/** A row of the file that is not used, and why. */
export interface LeftOut { row: number | null; name: string; column: string | null; why: string }
/** What a file would do, before anything is saved. `more`: changes that did not fit in the answer. */
export interface Look { total: number; replaces: number; changes: Change[]; more: number; missing: LeftOut[]; missing_total: number; owners_left_out: number }
/** The last file brought in. `undo`: it can be taken back; `back` and `stay`: how many of its changes that would take back or leave. */
export interface Brought { version: number; by: string | null; at: string | null; undo: boolean; back: number; stay: number }
const str = (v: unknown) => textIn(v, { trim: false }) || null, int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** The last file brought in, as the export page says it; null: none, or a Catalog from before files. */
export function readBrought(v: unknown): Brought | null {
  return isObj(v) && typeof v.version === "number" ? { version: v.version, by: str(v.by), at: str(v.at), undo: v.undo === true, back: int(v.back), stay: int(v.stay) } : null;
}
/** What a file would change, as far as the answer is sound; null when it cannot be read. */
export function readLook(v: unknown): Look | null {
  if (!isObj(v) || !Array.isArray(v.changes) || typeof v.total !== "number") return null;
  const changes = objsIn(v.changes).map((c): Change => ({ name: str(c.name) ?? "", what: str(c.what) ?? "", column: str(c.column), before: str(c.before), after: str(c.after) ?? "",
    replaces: isObj(c.replaces) ? { by: str(c.replaces.by), at: str(c.replaces.at) } : null,
    with: [...textsIn(c.tables_added, { trim: false }), ...objsIn(c.columns_added).map((x) => `${str(x.name) ?? ""}, column ${str(x.column) ?? ""}`)] }));
  const missing = objsIn(v.missing).map((m): LeftOut => ({ row: typeof m.row === "number" ? m.row : null, name: str(m.name) ?? "", column: str(m.column), why: str(m.why) ?? "" }));
  // Never fewer than the tool counted: what did not fit in its answer is said.
  return { total: v.total, replaces: int(v.replaces), changes, more: Math.max(int(v.more), v.total - changes.length), missing, missing_total: Math.max(int(v.missing_total), missing.length), owners_left_out: int(v.owners_left_out) };
}

/** A file that cannot be used: by place ("Row 4, owner"), or null for the file itself. */
export class BadFile extends Error {
  constructor(public problems: [string | null, string][]) { super("This file can’t be used."); }
}
/** The tool's reason in the console's words, where they are others. */
function said(place: string, words: string): string {
  if (/, owner$/.test(place) && /^Only a description (and words go with a column|goes with a word)\.$/.test(words)) return "A column or a word can only have a description, not an owner.";
  return words.replace(/^(Row \d+ is about the same)(\. Keep one of them\.)$/, "$1 entry$2");
}
const reasons = (fields: Record<string, unknown>) => Object.entries(fields).filter((f): f is [string, string] => typeof f[1] === "string")
  .map(([place, words]): [string | null, string] => (/^row \d/i.test(place) ? [`R${place.slice(1)}`, said(place, words)] : [null, words])).sort((a, b) => Number(a[0] === null) - Number(b[0] === null));

/** What the tool takes of a file, in bytes as it is sent (its contract). */
const FILE_MAX = 800_000;
const TOO_BIG = "This file is too big for this page. Bring it in as smaller files, each with the headings in its first row.";
/** The words in the file. A spreadsheet's own file, or letters that cannot be read, are said here: the tool would only find an odd heading. */
export async function readFile(file: File): Promise<string> {
  const bad = (words: string) => new BadFile([[null, words]]);
  if (file.size > 4 * FILE_MAX) throw bad(TOO_BIG);
  let bytes: Uint8Array;
  try { bytes = new Uint8Array(await new Response(file).arrayBuffer()); } catch { throw bad("The browser could not read this file. It may have been moved or changed. Choose it again."); }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] < 9) throw bad("This is a spreadsheet, not a CSV file. Save it as CSV in your spreadsheet program, then choose that file.");
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null;
  let text: string;
  try { text = new TextDecoder(utf16 ?? "utf-8", { fatal: true }).decode(bytes); } catch { throw bad("Some letters in this file cannot be read. Save it again as CSV UTF-8, then choose that file."); }
  if (new Blob([JSON.stringify(text)]).size > FILE_MAX) throw bad(TOO_BIG);
  return text;
}

const api = (plugin: string) => `/api/v1/plugins/${encodeURIComponent(plugin)}`;
/** What the file would change; nothing is saved. plan null: nothing at all. Not `useChange` (blocks/catalog-cards.tsx), which carries the plan out: here a
 *  file without a change is an answer too, and what is wrong in it is said row by row. */
export async function lookAt(plugin: string, text: string): Promise<{ plan: Obj | null; line: string | null; look: Look }> {
  let doc: Obj | null;
  try {
    doc = await postJson<Obj>(`${api(plugin)}/plan`, { action: "bring-in", text });
  } catch (e) {
    const why = e instanceof ApiError && e.status === 422 ? reasons(e.fields) : [];
    throw why.length ? new BadFile(why) : e;
  }
  const look = readLook(doc?.look), plan = isObj(doc?.plan) ? doc!.plan : null;
  if (!look || (!plan && look.total > 0)) throw new Error("The tool sent an answer the console cannot read. Nothing has changed.");
  return { plan, line: ownSentence(doc!.line), look };
}

const KINDS: [string, string[]][] = [["description", ["description", "column"]], ["owner", ["owner"]], ["mark", ["mark"]], ["word", ["word"]]];
/** "4 descriptions, 2 owners and 2 marks"; null when not every change is here to count. */
export function brings(look: Look): string | null {
  if (look.more) return null;
  const parts = KINDS.map(([word, whats]): [number, string] => [look.changes.filter((c) => whats.includes(c.what)).length, word]).filter(([n]) => n).map(([n, word]) => counted(n, word));
  return listed(parts) || null;
}
