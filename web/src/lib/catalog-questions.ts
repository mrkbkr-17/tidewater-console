import { catalogShape } from "@/lib/page-shape";
import { askSource } from "@/lib/paged";

// Questions and answers on one table, bucket or database (contract catalog-1, "Questions and answers"). The tool keeps, searches and pages them.

/** The answer to a question; `owner`: it is from the owner of the table. */
export interface Answered { text: string; by: string | null; at: string | null; owner: boolean; may_delete: boolean }
/** may_delete, here and on its answer: an admin, who may delete what anybody wrote; false: also a Catalog from before that. */
export interface Question { number: number; version: number; text: string; by: string | null; at: string | null; may_take_back: boolean; may_delete: boolean; answer: Answered | null }
interface Says { title: string; text: string }
/** One page of the questions on one thing; `waiting`: those without an answer. */
export interface Questions {
  example: boolean; now: string | null;
  data: { total: number; waiting: number; found: number; page: number; pages: number; per_page: number; box: Says | null; empty: Says | null; rows: Question[] };
}

/** The questions as far as the answer is sound; null when they cannot be drawn. */
export const readQuestions = (answer: unknown) => (catalogShape.questions(answer) as Questions | undefined) ?? null;
/** The tool's address of the questions on one thing, with the words searched for. */
export function questionsSource(id: string, q: string, page = 1): string {
  return askSource("/v1/pages/questions", [["id", id], ["q", q], ["page", page > 1 && page]]);
}
