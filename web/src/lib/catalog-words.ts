import type { Advice, CatalogOne } from "@/lib/catalog";
import { MARKS } from "@/lib/catalog";
import { counted } from "@/lib/format";
import { catalogShape } from "@/lib/page-shape";
import { askSource } from "@/lib/paged";

// The Catalog's word list and who changed what, from the Catalog tool's answers: "Owner, trust mark and
// word list" in its contract. The tool searches and cuts into pages. A Catalog from before it answers 404, and its pages show none of this.

type Head = Omit<CatalogOne, "data">;
interface AWord { number: number; word: string; meaning: string; by: string | null; at: string | null; version: number }
/** A word in the list, with how many tables and columns it goes with. */
export interface WordRow extends AWord { tables: number; columns: number }
/** One page of the word list. */
export interface WordList extends Head { data: { total: number; found: number; page: number; pages: number; per_page: number; rows: WordRow[] } }
/** here false: it is in no list now. The tool keeps the link for a while, so its id goes back with every save. */
export interface GoesWith { id: string; name: string | null; here: boolean }
/** One word with everything it goes with. `version` goes back with every change. */
export interface Word extends AWord { tables: GoesWith[]; columns: { table: GoesWith; column: string; here: boolean }[] }
/** now null: it was taken away. Of a question or an answer only that an admin deleted it, and with `back` that this was undone; never its words. */
export interface Change { at: string | null; by: string | null; what: "description" | "column" | "mark" | "owner" | "word" | "question" | "answer"; column: string | null; now: { text?: string; mark?: Advice; back?: boolean } | null }

/** Each of these reads one answer as far as it is sound; null when it cannot be drawn at all. */
export const readWords = (answer: unknown) => (catalogShape.words(answer) as WordList | undefined) ?? null;
export const readWord = (answer: unknown) => (catalogShape.word(answer) as (Head & { data: Word }) | undefined) ?? null;
export const readHistory = (answer: unknown) => (catalogShape.history(answer) as (Head & { data: { changes: Change[] } }) | undefined) ?? null;

/** The tool's address of the word list, with the words searched for. */
export function wordsSource(q: string, page = 1): string {
  return askSource("/v1/pages/words", [["q", q], ["page", page > 1 && page]]);
}
/** The tool's address of one word. */
export const wordSource = (number: number) => `/v1/pages/word?number=${number}`;
/** The tool's address of who changed what in one thing. */
export const historySource = (id: string) => askSource("/v1/pages/history", [["id", id]]);

/** "3 tables", "1 table, 2 columns", "No table yet". */
export const goesWith = (tables: number, columns: number) => [tables && counted(tables, "table"), columns && counted(columns, "column")].filter(Boolean).join(", ") || "No table yet";
/** What a thing that is gone is called: the last part of its id, as only that is left of it. */
export const nameOf = (t: GoesWith) => t.name ?? (t.id.split(/[/:]/).pop() || t.id);

/** One change in a sentence. */
export function changed({ what, column, now }: Change): string {
  if (what === "mark") return now?.mark ? `The mark became ${MARKS[now.mark]}` : "The mark was taken away";
  if (what === "owner") return now?.text ? `The owner became ${now.text}` : "The typed owner was taken away";
  if (what === "question" || what === "answer") return now?.back ? `A deleted ${what} was put back` : `${what === "answer" ? "An" : "A"} ${what} was deleted`;
  const of = what === "column" ? `The description of column ${column ?? ""}`.trim() : what === "word" ? "The word" : "The description";
  return `${of} was ${now ? "changed" : "taken away"}`;
}
