import type { CatalogOne } from "@/lib/catalog";
import { filters, narrowSource, type Narrow, type ShowOnly } from "@/lib/catalog-collections";
import { catalogHead, day, exact, flag, HEAD_LESS, num, obj, some, text } from "@/lib/page-shape";

// What was changed in Catalog in the last 7 days, for the Weekly summary, from the Catalog tool's answer: "The week" in its contract. The
// tool searches and cuts into pages. A Catalog from before it answers 404.

/** One change of the week, with the table or word it is about. */
export interface WeekChange {
  title: string; before: string | null; now: string | null; at: string | null;
  /** Who; null while names are off. With by_person false it is the tool whose list had the change, and nobody's change. */
  by: string | null; by_person: boolean;
  thing: { id: string; name: string; where: string | null } | null;
  /** open null: the word was taken away. */
  word: { number: number; word: string; open: string | null } | null;
}
/** One page of the week's changes. */
export interface CatalogWeek extends Omit<CatalogOne, "data"> {
  data: { names: boolean; line: string; /** All changes, columns that came or went too. */ total: number; found: number; page: number; pages: number; per_page: number; filters: ShowOnly[];
    /** Since when columns are known, when that is not the whole week. */ note: string | null; rows: WeekChange[] };
}
const shape = obj({ ...catalogHead, data: obj({ since: day, names: flag, line: text, total: num, found: num, page: num, pages: num, per_page: num, note: text,
  filters,
  rows: some(obj({ title: text, before: text, now: text, at: exact, by: text, by_person: flag, thing: obj({ id: exact, name: text, where: text }, ["id", "name"], { where: null }),
    word: obj({ number: num, word: text, open: exact }, ["number", "word"], { open: null }) }, ["title", "by_person"], { before: null, now: null, at: null, by: null, thing: null, word: null })) },
["total", "found", "rows"], { names: true, line: "", page: 1, pages: 1, per_page: 50, note: null, filters: [] }) }, ["data"], HEAD_LESS);
/** The week as far as the answer is sound; null when it cannot be drawn. */
export const readWeek = (answer: unknown) => (shape(answer) as CatalogWeek | undefined) ?? null;

/** The tool's address of the week. */
export const WEEK = "/v1/pages/week";
/** The same with a search, a filter and a page. */
export const weekSource = (asked: Narrow) => narrowSource(WEEK, asked);
