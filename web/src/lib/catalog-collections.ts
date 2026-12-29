import type { Advice, CatalogOne, Late } from "@/lib/catalog";
import type { GoesWith } from "@/lib/catalog-words";
import { counted } from "@/lib/format";
import { askSource } from "@/lib/paged";
import { catalogHead, day, exact, flag, goesWith, HEAD_LESS, inWords, markWord, num, obj, oneOf, some, text } from "@/lib/page-shape";

// The Catalog's Start here, its collections and My list, from the Catalog tool's answers: "Start here and
// collections" and "My list, and what changed" in its contract. The tool searches and cuts into pages, and words its own sentences. A Catalog from
// before it answers 404, and its pages show none of this.

type Head = Omit<CatalogOne, "data">;
/** A title and a sentence in the tool's words. */
export interface Says { title: string; text: string }
/** One button above a list: its words, its number and what a press asks for. */
export interface ShowOnly { show: string; label: string; count: number | null; on: boolean }
interface Pages { found: number; page: number; pages: number; per_page: number }
/** A collection in a list of them, with how many of its tables changed or are gone. */
export interface CollectionRow { number: number; name: string; text: string | null; owner: string | null; tables: number; changed: number; gone: number }
/** The page "Start here": the collections at the top, all others in pages, and the person's own list in numbers. */
export interface StartHere extends Head {
  data: Pages & { total: number; top: CollectionRow[]; rows: CollectionRow[]; mine: { saved: number; changed: number; gone: number } | null; filters: ShowOnly[]; late: Late[];
    box: (Says & { collections: { number: number; name: string }[]; more: number }) | null; empty: Says | null; nothing: Says | null };
}
/** What changed in a table in the last 7 days, in one line. */
interface Moved { count: number; line: string; at: string | null }
/** here false: it is in no list now, and `says` says how long its place is kept. */
export interface TableRow {
  id: string; name: string; here: boolean; where: string | null; description: string | null; mark: Advice | null; instead: { id: string; name: string } | null;
  changed: Moved | null; saved: boolean; says: string | null; first: boolean;
}
/** One collection with its tables. `version` goes back with every change. */
export interface Collection extends Head {
  data: Pages & { number: number; version: number; name: string; text: string | null; owner: string | null; /** false: names are off, so nobody can say "I am responsible for it". */ owners: boolean; by: string | null; at: string | null; words: { number: number; word: string; meaning: string }[];
    total: number; to_save: number; filters: ShowOnly[]; box: Says | null; empty: Says | null; nothing: Says | null; rows: TableRow[] };
}
/** What the form for a collection starts with; `number` null: a new one. */
export interface CollectionEdit extends Head {
  data: { number: number | null; version: number; name: string; text: string; owner: string | null; /** false: names are off, so nobody is named. */ owners: boolean; top: boolean; tables: GoesWith[]; words: { number: number; word: string }[] };
}
/** The tables a person saved, and what changed in them. */
export interface MyList extends Head {
  data: Pages & { since: string | null; counts: { saved: number; changed: number; same: number; gone: number }; filters: ShowOnly[]; late: Late[]; note: string | null;
    empty: (Says & { collections: boolean }) | null; nothing: Says | null; rows: TableRow[] };
}
/** The changes of one table in the last 7 days. */
export interface WhatChanged extends Head {
  data: { name: string; since: string | null; note: string | null; changes: { title: string; by: string | null; at: string | null; before: string | null; now: string | null }[] };
}

const says = obj({ title: text, text }, ["title"], { text: "" }), pages = { found: num, page: num, pages: num, per_page: num }, ONE_PAGE = { page: 1, pages: 1, per_page: 50 };
/** The buttons above a list, as every page of the Catalog with them sends them. */
export const filters = some(obj({ show: exact, label: text, count: num, on: flag }, ["show", "label"], { count: null, on: false }), "show");
const late = some(obj({ tool: exact, name: text, read_at: exact, says: text }, ["tool", "name"], { read_at: null, says: "" }), "tool");
const row = some(obj({ number: num, name: text, text, owner: text, tables: num, changed: num, gone: num }, ["number", "name"], { text: null, owner: null, tables: 0, changed: 0, gone: 0 }), "number");
const tables = some(obj({ id: exact, name: text, here: flag, where: text, description: text, mark: markWord, instead: obj({ id: exact, name: text }, ["id", "name"]),
  changed: obj({ count: num, line: text, at: exact }, ["line"], { count: 1, at: null }), saved: flag, says: text, first: flag }, ["id", "name"],
{ here: true, where: null, description: null, mark: null, instead: null, changed: null, saved: false, says: null, first: false }), "id");
const link = some(obj({ number: num, name: text }, ["number", "name"]), "number");
const screen = (data: ReturnType<typeof obj>) => obj({ ...catalogHead, data }, ["data"], HEAD_LESS);
const shape = {
  start: screen(obj({ total: num, ...pages, top: row, rows: row, mine: obj({ saved: num, changed: num, gone: num }, [], { saved: 0, changed: 0, gone: 0 }), filters, late,
    box: obj({ title: text, text, collections: link, more: num }, ["title"], { text: "", collections: [], more: 0 }), empty: says, nothing: says },
  ["total", "found", "rows"], { ...ONE_PAGE, top: [], mine: null, filters: [], late: [], box: null, empty: null, nothing: null })),
  collection: screen(obj({ number: num, version: num, name: text, text, owner: text, owners: flag, by: text, at: exact, words: inWords, total: num, to_save: num, ...pages, filters, box: says, empty: says, nothing: says, rows: tables },
    ["number", "name", "total", "found", "rows"], { ...ONE_PAGE, version: 0, text: null, owner: null, owners: true, by: null, at: null, words: [], to_save: 0, filters: [], box: null, empty: null, nothing: null })),
  edit: screen(obj({ number: num, version: num, name: text, text, owner: text, owners: flag, top: flag, tables: some(goesWith, "id"), words: some(obj({ number: num, word: text }, ["number", "word"]), "number") },
    ["version", "tables", "words"], { number: null, name: "", text: "", owner: null, owners: true, top: false })),
  mine: screen(obj({ since: day, ...pages, counts: obj({ saved: num, changed: num, same: num, gone: num }, ["saved"], { changed: 0, same: 0, gone: 0 }), filters, late, note: text,
    empty: obj({ title: text, text, collections: flag }, ["title"], { text: "", collections: false }), nothing: says, rows: tables },
  ["counts", "found", "rows"], { ...ONE_PAGE, since: null, filters: [], late: [], note: null, empty: null, nothing: null })),
  changes: screen(obj({ name: text, since: day, note: text, changes: some(obj({ what: oneOf("column-new", "column-gone", "description", "column", "owner", "mark"), title: text, by: text, at: exact, before: text, now: text }, ["title"],
    { by: null, at: null, before: null, now: null })) }, ["name", "changes"], { since: null, note: null })),
};
/** Each of these reads one answer as far as it is sound; null when it cannot be drawn at all. */
export const readStart = (answer: unknown) => (shape.start(answer) as StartHere | undefined) ?? null;
export const readCollection = (answer: unknown) => (shape.collection(answer) as Collection | undefined) ?? null;
export const readEdit = (answer: unknown) => (shape.edit(answer) as CollectionEdit | undefined) ?? null;
export const readMine = (answer: unknown) => (shape.mine(answer) as MyList | undefined) ?? null;
export const readChanges = (answer: unknown) => (shape.changes(answer) as WhatChanged | undefined) ?? null;

/** Whether a row of the list, or one table, is on this person's list; null: no button (a bucket, a database, or a Catalog from before lists). */
export const savedOf = (thing: object): boolean | null => { const { saved } = thing as { saved?: unknown }; return typeof saved === "boolean" ? saved : null; };
/** The collections one table is in. */
export const inCollections = (thing: object) => (link((thing as { collections?: unknown }).collections) as { number: number; name: string }[] | undefined) ?? [];

/** What a list is asked for: the words, one button and a page. */
export interface Narrow { q: string; show: string; page: number }
/** The tool's address of a list of the Catalog, for what is asked of it; the week's changes ask the same (lib/catalog-week.ts). `number`: which collection. */
export const narrowSource = (path: string, { q, show, page }: Narrow, number?: number): string => askSource(path, [["number", number], ["q", q], ["show", show !== "all" && show], ["page", page > 1 && page]]);
/** The tool's address of Start here. */
export const START = "/v1/pages/start";
/** The tool's address of each page, for what is asked of it. */
export const startSource = (asked: Narrow) => narrowSource(START, asked);
export const mineSource = (asked: Narrow) => narrowSource("/v1/pages/mine", asked);
export const collectionSource = (number: number, asked: Narrow) => narrowSource("/v1/pages/collection", asked, number);
export const editSource = (number: number | null) => askSource("/v1/pages/collection-edit", [["number", number]]);
export const changesSource = (id: string) => askSource("/v1/pages/changes", [["id", id]]);

/** "1 table", "1,240 tables". */
export const tablesOf = (n: number) => counted(n, "table");
