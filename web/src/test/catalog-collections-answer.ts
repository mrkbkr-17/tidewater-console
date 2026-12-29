import { catalogAnswer, ID } from "./catalog-answer";
import { wordsAnswer } from "./catalog-words-answer";

// The same made-up Catalog tool with collections and a list for each person (contract catalog-1, "Start here and collections" and "My list, and what
// changed"). In the state "gone" a table is in no list any more; "many" has a collection of 1,240 tables; "older" is a tool from before all of it.

export type CollectionsState = "usual" | "empty" | "gone" | "many" | "reader" | "names-off" | "older";
export const LOST = "redshift:crm-prod-use1-k2m9/dev/sales.vouchers";
const SINCE = "2026-12-17", CHANGED = { count: 2, line: "A new column: refund_reason, and 1 more change.", at: "2026-12-23T06:00:00+00:00", open: "/v1/pages/changes?id=x" };
const HERE = { here: true, where: "Table in crm-prod-use1-k2m9", description: null, mark: null, instead: null, changed: null, saved: false, gone_since: null, kept_until: null, says: null, open: "/v1/pages/one?id=x" };
const t = (name: string, more: object = {}) => ({ ...HERE, id: ID(name), name, ...more });
const gone = (saved: boolean) => ({ ...HERE, id: LOST, name: "sales.vouchers", here: false, where: null, saved, gone_since: "2026-12-24", kept_until: "2027-03-24", open: null, says: "Not in the catalog since December 24. It stays here until March 24, in case it comes back." });
const ORDERS = t("sales.orders", { description: "One row for each order.", mark: "good", changed: CHANGED, saved: true }), OLD = t("sales.orders_old", { mark: "bad", instead: { id: ID("sales.orders"), name: "sales.orders", open: "x" } });
const c = (number: number, name: string, more: object = {}) => ({ number, name, open: `/v1/pages/collection?number=${number}`, text: "A few tables.", owner: "Priya N.", top: false, tables: 2, changed: 0, gone: 0, ...more });
const button = (asked: string, show: string, label: string, n: number) => ({ show, label, count: n, on: asked === show });
const NOTHING = { title: "Nothing found", text: "Nothing matches this search and filter. Try a shorter word." };

export function collectionsAnswer(path: string, state: CollectionsState = "usual"): Record<string, unknown> | null {
  const url = new URL(path, "http://tool/"), screen = url.pathname.slice(1), get = (k: string) => url.searchParams.get(k) || "", q = get("q").toLowerCase(), show = get("show") || "all";
  const older = wordsAnswer(path);
  if (state === "older") return older;
  const editor = state !== "reader", answer = (data: unknown) => ({ ...catalogAnswer("settings")!, may_edit: editor, may_change: editor, screen, data });
  const cut = <T extends { name: string }>(all: T[]) => {
    const found = all.filter((r) => r.name.toLowerCase().includes(q)), pages = Math.max(1, Math.ceil(found.length / 50)), page = Math.min(Number(get("page") || 1), pages);
    return { found: found.length, page, pages, per_page: 50, rows: found.slice((page - 1) * 50, page * 50), nothing: all.length && !found.length ? NOTHING : null };
  };
  const lost = state === "gone", late = lost ? [{ tool: "glue", name: "AWS Glue", read_at: "2026-12-23T06:00:00+00:00", says: "The last try did not work. Tidewater tries again by itself." }] : [];
  const sales = c(1, "Start here for sales", { top: true, tables: lost ? 3 : 2, changed: 1, gone: lost ? 1 : 0, owner: lost || state === "names-off" ? null : "Priya N." });
  const all = state === "empty" ? [] : [...(state === "many" ? Array.from({ length: 60 }, (_, i) => c(100 + i, `Set ${i + 1}`)) : []), c(2, "Returns", { owner: null }), sales];
  if (screen === "start") {
    return answer({ since: SINCE, total: all.length, ...cut(show === "gone" ? all.filter((x) => x.gone) : all), top: all.filter((x) => x.top), late, mine: { saved: state === "empty" ? 0 : 3, changed: state === "empty" ? 0 : 1, same: lost ? 1 : 2, gone: lost ? 1 : 0 },
      filters: [button(show, "all", "All", all.length), button(show, "changed", "Changed since last week", 1), ...(lost ? [button(show, "gone", "A table is gone", 1)] : [])],
      box: lost && editor ? { tone: "warn", title: "One collection has a table that is gone.", text: "The link is kept for 90 days, in case the table comes back.", collections: [sales], more: 0 } : null,
      empty: all.length ? null : { title: "No collections yet", text: editor ? "Start with the one people ask you about most." : "Nobody has put one together yet." } });
  }
  if (screen === "collection") {
    const one = all.find((x) => String(x.number) === get("number"));
    if (!one) return null;
    const rows = one.number === 2 ? [] : state === "many" ? Array.from({ length: 1240 }, (_, i) => ({ ...HERE, id: `glue:open_data/birds_${i + 1}`, name: `open_data.birds_${i + 1}` })) : [{ ...ORDERS, first: true }, OLD, ...(lost ? [gone(false)] : [])];
    return answer({ ...one, owners: state !== "names-off", version: 4, by: "Omar T.", at: "2026-12-12T15:20:00+00:00", words: [{ number: 8, word: "Refund", meaning: "Money given back.", open: "x" }], total: rows.length, to_save: rows.length ? 1 : 0, ...cut(rows),
      filters: [button(show, "all", "All", rows.length), button(show, "changed", "Changed since last week", 1)], box: lost ? { tone: "warn", title: "One table is gone for now.", text: "sales.vouchers is in no list any more." } : null,
      empty: rows.length ? null : { title: "No tables in it yet", text: editor ? "Five to ten is a good number." : "Whoever is responsible for it has not added any yet." } });
  }
  if (screen === "collection-edit") {
    const owners = state !== "names-off";
    return answer(get("number") ? { number: 1, version: 4, name: "Start here for sales", text: "A few tables.", owner: owners ? "Priya N." : null, owners, top: true, tables: [{ id: ORDERS.id, name: ORDERS.name, here: true }, { id: OLD.id, name: OLD.name, here: true }, ...(lost ? [{ id: LOST, name: "sales.vouchers", here: false }] : [])],
      words: [{ number: 8, word: "Refund" }], room: { tables: 2000, words: 50 } } : { number: null, version: 0, name: "", text: "", owner: owners ? "Alex T." : null, owners, top: false, tables: [], words: [], room: {} });
  }
  if (screen === "mine") {
    const rows = state === "empty" ? [] : show === "changed" ? [ORDERS] : [...(lost ? [gone(true)] : []), ORDERS, t("sales.customers", { saved: true })];
    return answer({ since: SINCE, counts: { saved: rows.length, changed: rows.length && 1, same: rows.length && 1, gone: lost ? 1 : 0 }, ...cut(rows), late, note: lost ? "Columns that came or went are known since December 24." : null,
      filters: [button(show, "all", "All", rows.length), button(show, "changed", "Changed", 1)], empty: rows.length ? null : { title: "Your list is empty", text: "Press ☆ Save beside a table, and it appears here.", collections: false } });
  }
  if (screen === "changes") {
    return answer({ id: get("id"), name: "sales.orders", since: SINCE, note: null, open: "x", changes: [{ what: "column-new", title: "A new column: refund_reason", before: null, now: "refund_reason, varchar", by: "Amazon Redshift", at: "2026-12-23T06:00:00+00:00" },
      { what: "owner", title: "The owner changed", before: "Omar T.", now: "Priya N.", by: "Priya N.", at: "2026-12-21T06:00:00+00:00" }] });
  }
  const doc = older as { data: Record<string, unknown> } | null;
  if (screen === "list" && doc) return { ...doc, may_edit: editor, data: { ...doc.data, rows: (doc.data.rows as { id: string; kind: string }[]).map((r) => ({ ...r, saved: r.kind === "bucket" ? null : r.id === ORDERS.id })) } };
  if (screen === "one" && doc) return { ...doc, may_edit: editor, data: { ...doc.data, saved: get("id") === ORDERS.id, collections: get("id") === ORDERS.id ? [{ number: 1, name: "Start here for sales", open: "x" }] : [] } };
  return doc;
}
