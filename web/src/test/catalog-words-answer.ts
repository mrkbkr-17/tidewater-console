import { catalogAnswer, ID, type CatalogState } from "./catalog-answer";

// The same made-up Catalog tool with what newer versions keep: typed owners, the word list and who changed what (contract catalog-1, "Owner, trust
// mark and word list"). "older" is a tool from before all of it.

export type WordsState = CatalogState | "older" | "no-words" | "many-words";
const at = "2026-12-12T15:20:00+00:00", GONE = "redshift:crm-prod-use1-k2m9/dev/marketing.leads";
interface MadeWord { number: number; word: string; meaning: string; by: string; tables: string[]; columns: [string, string][] }
const w = (number: number, word: string, meaning: string, tables: string[] = [], columns: [string, string][] = [], by = "Maya R."): MadeWord => ({ number, word, meaning, by, tables, columns });
const LIST = [
  w(1, "Active customer", "Somebody who placed an order in the last 90 days.", [ID("sales.customers"), ID("sales.orders")], [], "Priya N."), w(2, "Basket", "What a visitor has picked but not ordered yet."),
  w(3, "Campaign", "One round of messages to customers, with a start day.", [ID("marketing.campaigns"), GONE]), w(4, "Delivery day", "The day the customer gets the order, not the day it is sent."),
  w(5, "Net revenue", "What customers paid, without tax and after refunds.", [ID("finance.daily_revenue")], [], "Lena K."), w(6, "Order", "What a customer places in the shop. One order can hold many products.", [ID("sales.orders"), ID("sales.order_items")], [], "Priya N."),
  w(7, "Product", "Something the shop sells, or sold before.", [ID("shop.products")]), w(8, "Refund", "Money given back for all or a part of an order.", [ID("finance.daily_revenue")], [[ID("sales.orders"), "refund_reason"]], "Lena K."),
];
const goes = (id: string) => ({ id, name: id === GONE ? null : id.split("/").pop()!, here: id !== GONE, open: null });

export function wordsAnswer(path: string, state: WordsState = "usual"): Record<string, unknown> | null {
  const url = new URL(path, "http://tool/"), screen = url.pathname.slice(1), get = (k: string) => url.searchParams.get(k) || "";
  const base = state === "older" || state === "no-words" || state === "many-words" ? "usual" : state;
  if (state === "older") { const { may_edit: _, ...old } = catalogAnswer(path) ?? {}; return "contract" in old ? old : null; }
  const words = state === "no-words" ? [] : state === "many-words" ? Array.from({ length: 2000 }, (_, i) => w(i + 1, `Word ${String(i + 1).padStart(4, "0")}`, "One of many.")) : LIST;
  const answer = (data: unknown) => ({ ...catalogAnswer("settings", base)!, screen, data }), line = ({ number, word, meaning, by }: MadeWord) => ({ number, word, meaning, by, at, version: 1 });
  if (screen === "words") {
    const q = get("q").toLowerCase(), found = words.filter((x) => `${x.word}\n${x.meaning}`.toLowerCase().includes(q)), pages = Math.max(1, Math.ceil(found.length / 50)), page = Math.min(Number(get("page") || 1), pages);
    return answer({ asked: { q }, total: words.length, found: found.length, page, pages, per_page: 50, rows: found.slice((page - 1) * 50, page * 50).map((x) => ({ ...line(x), tables: x.tables.length, columns: x.columns.length })) });
  }
  if (screen === "word") {
    const one = words.find((x) => String(x.number) === get("number"));
    return one ? answer({ ...line(one), tables: one.tables.map(goes), columns: one.columns.map(([id, column]) => ({ table: goes(id), column, here: true })) }) : null;
  }
  if (screen === "history") {
    const table = goes(get("id")), change = (what: string, now: unknown, more = {}) => ({ at, by: "Priya N.", what, column: null, now, table, word: null, ...more });
    return answer({ changes: get("id") !== ID("sales.orders") ? [] : [change("mark", { mark: "good", why: "Checked against the shop every morning.", instead: null }), change("owner", { text: "Priya N." }), change("owner", null),
      change("column", { text: "x" }, { column: "status" }), change("description", { text: "y" }), change("description", null)] });
  }
  const doc = catalogAnswer(path, base) as { data: Record<string, unknown> } | null;
  if (screen !== "one" || !doc) return doc;
  const typed = get("id") === ID("sales.orders") && state !== "names-off", owner = get("id") === ID("marketing.campaigns") ? null : doc.data.owner;
  return { ...doc, data: { ...doc.data, owner, owner_note: { text: owner, from: typed ? "person" : owner ? "tool" : null, by: typed ? "Priya N." : null, at: typed ? at : null, version: typed ? 3 : 0, undo: typed },
    words: words.filter((x) => x.tables.includes(get("id"))).map(({ number, word, meaning }) => ({ number, word, meaning })) } };
}
