import { ID } from "./catalog-answer";
import { wordsAnswer, type WordsState } from "./catalog-words-answer";

// The same made-up Catalog tool with questions and answers on a table (contract catalog-1, "Questions and answers"). "before" is a tool that keeps words
// and no questions; "admin" is somebody who may delete what others wrote, and every other state is a tool that does not say so; the states of catalog-words-answer.ts mean what they mean there.

export type QuestionsState = WordsState | "before" | "no-questions" | "long-wait" | "many-questions" | "admin";
export interface MadeQuestion { number: number; version: number; text: string; by: string; at: string; may_take_back: boolean; answer: { text: string; by: string; at: string; owner: boolean } | null }
const ask = (number: number, text: string, by: string, day: string, answer: MadeQuestion["answer"] = null): MadeQuestion => ({ number, version: answer ? 2 : 1, text, by, at: `2026-12-${day}T15:20:00+00:00`, may_take_back: by === "Sam Rivera", answer });
const ORDERS = [ask(4, "Are test orders in here?", "Sam Rivera", "23"), ask(3, "Is a refunded order still in here?", "Maya R.", "15"),
  ask(2, "Is total_usd with or without tax?", "Omar T.", "09", { text: "With tax. The column says so now too.", by: "Priya N.", at: "2026-12-10T15:20:00+00:00", owner: true })];
const MANY = Array.from({ length: 3000 }, (_, i) => ask(3000 - i, `Question ${3000 - i}`, "Maya R.", "15"));
export const NONE_YET = { title: "No questions yet", text: "Ask what the description does not say. The answer stays here for the next person." };

export function questionsAnswer(path: string, state: QuestionsState = "usual"): Record<string, unknown> | null {
  const base = state === "before" || state === "no-questions" || state === "long-wait" || state === "many-questions" || state === "admin" ? "usual" : state;
  const url = new URL(path, "http://tool/"), screen = url.pathname.slice(1), get = (k: string) => url.searchParams.get(k) || "";
  const of = (id: string) => (id !== ID("sales.orders") || state === "no-questions" ? [] : state === "many-questions" ? MANY : ORDERS), waits = (id: string) => of(id).filter((x) => !x.answer).length;
  if (state === "before" || state === "older") return wordsAnswer(path, base as WordsState);
  if (screen === "questions") {
    const q = get("q").toLowerCase(), all = of(get("id")), found = all.filter((x) => `${x.text} ${x.by} ${x.answer?.text ?? ""}`.toLowerCase().includes(q)), pages = Math.max(1, Math.ceil(found.length / 50)), page = Math.min(Number(get("page") || 1), pages);
    return { ...wordsAnswer("settings", base as WordsState)!, screen, data: { id: get("id"), name: "sales.orders", asked: { q, show: "all" }, total: all.length, waiting: waits(get("id")), found: found.length, page, pages, per_page: 50,
      box: state === "long-wait" ? { tone: "warn", title: "A question has waited 9 days.", text: "The owner, Priya N., may not have seen it. Catalog sends no messages, so tell them yourself." } : null,
      empty: !all.length ? NONE_YET : !found.length ? { title: "Nothing found", text: "No question fits this search. Try a shorter word." } : null, rows: found.slice((page - 1) * 50, page * 50).map((x) => (state === "admin" ? { ...x, may_delete: true, answer: x.answer && { ...x.answer, may_delete: true } } : x)) } };
  }
  const only = screen === "list" && get("show") === "waiting", doc = wordsAnswer(only ? "list" : path, base as WordsState) as { data: Record<string, unknown> } | null;
  if (screen === "one" && doc) return { ...doc, data: { ...doc.data, waiting: waits(get("id")) } };
  if (screen !== "list" || !doc) return doc;
  const rows = (doc.data.rows as { id: string }[]).map((r) => ({ ...r, waiting: waits(r.id) })).filter((r) => !only || r.waiting), n = waits(ID("sales.orders"));
  return { ...doc, data: { ...doc.data, rows, found: rows.length, waiting: only ? { questions: n, things: 1, line: "Only things with a question that waits.", link: { label: "Show everything", show: "all" } }
    : n ? { questions: n, things: 1, line: `${n.toLocaleString("en-US")} questions wait for an answer.`, link: { label: "Show them", show: "waiting" } } : null } };
}
