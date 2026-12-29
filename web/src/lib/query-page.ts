import { ApiError, getJson, postJson, UNREADABLE } from "@/lib/api";
import { keepDraft, keptDraft } from "@/lib/drafts";
import { cleanCheck, cleanRun } from "@/lib/page-shape";
import type { Action, PagePager } from "@/lib/plugins";

// A page for writing a query, with its price before it runs (contract section 4, "Query"). The words of a query go in the body of a
// call, never in an address, and are kept in this tab's memory only.

/** A button that leads on: to a tab of the tool, to another tool, or to a screen of the console. */
export interface WayOn { label: string; tool?: string; tab?: string; goes?: string }
/** The tables a query can use, beside the box. */
export interface QueryTables {
  title: string; empty?: string; pager?: PagePager; rows: { key: string; title: string; line?: string; open?: string }[];
  filter?: { key: string; label: string; all: string; value: string; choices: { value: string; label: string }[] };
}
/** The query page as the tool sends it, before anything is asked. */
export interface QueryDoc {
  text?: string; max_length?: number; label?: string; /** False: nobody can run a query here now. */ can?: boolean; note?: { tone: string; title: string; line?: string; button?: WayOn };
  empty?: { title: string; line?: string; button?: WayOn }; tables?: QueryTables;
  saved?: { title: string; rows: { key: string; title: string; line?: string; button?: { label: string; text: string } }[] };
}
/** What a query would read and cost; `mark` must come back with Run, so that what runs is what was priced. */
export interface QueryCheck {
  state: "ok" | "wide" | "over" | "refused"; title: string; value?: string; line?: string; mark: string;
  more?: { line?: string; label: string; text: string }; run: { label: string; on: boolean };
}
/** One query on its way or done, with a page of its rows. */
export interface QueryRun {
  state: "running" | "done" | "failed" | "stopped"; title: string; line?: string; foot?: string; pager?: PagePager;
  columns: string[]; rows: (string | null)[][]; buttons?: (Action & { csv?: boolean })[];
}

/** How long after the last key the price is asked for. */
export const CHECK_MS = 400;
/** Rows a whole answer holds at most, by the contract. */
export const ANSWER_MOST = 1_000;

const api = (plugin: string) => `/api/v1/plugins/${encodeURIComponent(plugin)}/query`;
const runApi = (plugin: string, id: string) => `${api(plugin)}/runs/${encodeURIComponent(id)}`;
const read = <T,>(doc: T | null): T => { if (!doc) throw new ApiError(502, UNREADABLE); return doc; };

/** Asks what this query would cost. Nothing runs. */
export const askCheck = async (plugin: string, text: string) => read(cleanCheck(await postJson(`${api(plugin)}/check`, { text })));
/** Starts the query that was priced and gives its name back; `once` keeps a second press from starting it twice. */
export const startRun = async (plugin: string, body: { text: string; mark: string; once: string }) => {
  const id = (await postJson<{ id?: unknown }>(`${api(plugin)}/run`, body))?.id;
  return typeof id === "string" ? id : read<string>(null);
};
/** How the query goes, with one page of its rows. */
export const readRun = async (plugin: string, id: string, page: number, left?: AbortSignal) => read(cleanRun(await getJson(`${runApi(plugin, id)}?page=${page}`, left)));
/** Stops the query. */
export const stopRun = async (plugin: string, id: string) => read(cleanRun(await postJson(`${runApi(plugin, id)}/stop`, {})));

/** Names one press of Run, for the tool: pressed again for the same words, it is the same query. */
export { pressId as pressName } from "@/lib/api";

// What is in the box and the query that was started, while the person is on another page. With the other drafts, so somebody else
// who signs in finds nothing.
export interface KeptQuery { text: string; run?: string }
/** The name a query tab's words are kept under. */
export const queryDraft = (plugin: string, tab: string) => `query ${plugin} ${tab}`;
/** What was in the box when the person left the tab. */
export const keptQuery = (plugin: string, tab: string) => keptDraft<KeptQuery>(queryDraft(plugin, tab));
/** Keeps what is in the box. */
export const keepQuery = (plugin: string, tab: string, q: KeptQuery) => keepDraft(queryDraft(plugin, tab), q);
const boxes = new Map<string, (text: string) => void>();
/** The box of this tab, while it is on the screen. */
export function queryBox(plugin: string, tab: string, put: (text: string) => void): () => void {
  const key = queryDraft(plugin, tab);
  boxes.set(key, put);
  return () => { if (boxes.get(key) === put) boxes.delete(key); };
}
/** Puts words in the box of a query tab, whether it is on the screen or about to be. */
export function putQuery(plugin: string, tab: string, text: string): void {
  const box = boxes.get(queryDraft(plugin, tab));
  if (box) box(text); else keepQuery(plugin, tab, { ...keptQuery(plugin, tab), text });
}

// ------------------------------------------------------------------ the answer as a file

/** What a spreadsheet may run (as lib/table-copy.ts): = + - @ first, also after spaces, quotes or unseen characters. A plain number is none. */
const FORMULA = /^[\s'\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u;
const NUMBER = /^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
/** Tells a spreadsheet that the file is UTF-8. */
const UTF8 = String.fromCharCode(0xfeff);
function csvCell(v: unknown): string {
  const raw = v === null || v === undefined ? "" : typeof v === "string" ? v : typeof v === "object" ? JSON.stringify(v) : String(v);
  const safe = FORMULA.test(raw) && !NUMBER.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
/** Rows as a file a spreadsheet opens, with nothing in it that a spreadsheet would run. */
export const toCsv = (rows: unknown[][]) => UTF8 + rows.map((r) => r.map(csvCell).join(",") + "\n").join("");

/** The whole answer, read page by page with every cell as the tool sent it (on the page long ones are cut). */
export async function answerCsv(plugin: string, id: string): Promise<string> {
  const rows: unknown[][] = [];
  let head: unknown[] = [];
  for (let page = 1; ; page++) {
    const raw = await getJson<{ columns?: unknown; rows?: unknown; state?: unknown; pager?: { pages?: unknown } }>(`${runApi(plugin, id)}?page=${page}`);
    if (raw?.state !== "done" || !Array.isArray(raw.columns) || !Array.isArray(raw.rows)) throw new ApiError(502, UNREADABLE);
    head = raw.columns;
    rows.push(...raw.rows.filter(Array.isArray));
    const pages = raw.pager?.pages;
    if (typeof pages !== "number" || page >= pages || !raw.rows.length || rows.length >= ANSWER_MOST) break;
  }
  return toCsv([head, ...rows.slice(0, ANSWER_MOST)]);
}
