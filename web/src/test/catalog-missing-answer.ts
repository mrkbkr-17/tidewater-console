import { catalogAnswer, type CatalogState } from "./catalog-answer";

// The same made-up Catalog tool with "What is missing" and the last file (contract catalog-1).

export type MissingState = "usual" | "reader" | "names-off" | "nothing" | "many" | "filled" | "no-search";
type Row = [name: string, kind: string, group: number, lacks: string, id?: string];
const GROUPS = [["redshift", "Amazon Redshift", "crm-prod", "dev", "sales", 4], ["redshift", "Amazon Redshift", "crm-prod", "dev", "marketing", 1], ["buckets", "Amazon S3", "us-east-1", null, null, 3],
  ["glue", "Glue", "us-east-1", "shop_lake", null, 3], ["glue", "Glue", "us-east-1", "web_logs", null, 3]] as const;
const ROWS: Row[] = [["sales.customers", "table", 0, "m"], ["sales.order_items", "table", 0, "dm"], ["marketing.campaigns", "table", 1, "d"], ["crm-prod-files", "bucket", 2, "m"], ["finance-prod-reports", "bucket", 2, "m"],
  ["shop-dev-tests", "bucket", 2, "dm"], ["shop_lake", "database", 3, "om"], ["shop_lake.orders_raw", "table", 3, "m"], ["shop_lake.stock_raw", "table", 3, "dm"], ["web_logs", "database", 4, "om"], ["web_logs.page_views", "table", 4, "om"], ["web_logs.searches", "table", 4, "om"]];
const WORD: Record<string, string> = { d: "description", o: "owner", m: "mark" };
export const BROUGHT = { version: 7, by: "Sam Rivera", at: "2026-12-24T14:00:00+00:00", undo: true, back: 8, stay: 0 };

/** brought: the last file, on the export page. */
export function missingAnswer(path: string, state: MissingState = "usual", brought: unknown = null): Record<string, unknown> | null {
  const url = new URL(path, "http://tool/"), screen = url.pathname.slice(1), get = (k: string) => url.searchParams.get(k) || "", base: CatalogState = state === "reader" ? "reader" : "usual";
  const head = (data: unknown) => ({ ...catalogAnswer("settings", base)!, screen, data });
  if (screen === "export") return head({ entries: 16, format: "tidewater-catalog-1", file: "/v1/pages/file", csv: "/v1/pages/csv", brought });
  if (screen !== "missing") return catalogAnswer(path, base);
  const off = state === "names-off", rows: Row[] = state === "nothing" ? [] : state === "many" ? Array.from({ length: 3000 }, (_, i): Row => [`sales.t${String(i + 1).padStart(4, "0")}`, "table", 0, "d"])
    : ROWS.map(([n, k, g, l]): Row => [n, k, g, off ? l.replace("o", "") : l]).filter((r) => r[3]).slice(state === "filled" ? 3 : 0);
  const fits = (g: number) => ["tool", "place", "database", "schema"].every((k, i) => !get(k) || GROUPS[g][[0, 2, 3, 4][i]] === get(k));
  const here = rows.filter((r) => fits(r[2]) && r[0].includes(get("q"))), lack = Object.keys(WORD).find((k) => WORD[k] === get("lacks")), found = here.filter((r) => !lack || r[3].includes(lack));
  const total = (gs: readonly (typeof GROUPS)[number][]) => (state === "many" ? 3000 : gs.reduce((t, g) => t + g[5], 0)), numbers = (rs: Row[], t: number) => ({ total: t, any: rs.length, ...Object.fromEntries(Object.entries(WORD).map(([k, w]) => [w, k === "o" && off ? null : rs.filter((r) => r[3].includes(k)).length])) });
  const all = numbers(here, total(GROUPS.filter((_, i) => fits(i)))) as Record<string, number | null>, pages = Math.max(1, Math.ceil(found.length / 50)), page = Math.min(Number(get("page") || 1), pages);
  const tools = [...new Set(GROUPS.filter((_, i) => fits(i)).map((g) => g[0]))].map((t) => ({ tool: t, name: GROUPS.find((g) => g[0] === t)![1], numbers: numbers(here.filter((r) => GROUPS[r[2]][0] === t), total(GROUPS.filter((g) => g[0] === t))) }));
  return head({ asked: { lacks: get("lacks"), ...(state === "no-search" ? {} : { q: get("q") }) }, owners: !off, line: `Of ${all.total} entries, ${all.description} have no description, ${off ? "" : `${all.owner} have no owner `}and ${all.mark} have no mark.`, numbers: all, tools,
    groups: GROUPS.map((g, i) => ({ tool: g[0], name: g[1], place: g[2], database: g[3], schema: g[4], numbers: numbers(here.filter((r) => r[2] === i), g[5]) })).filter((g) => g.numbers.any), groups_more: 0,
    found: found.length, page, pages, per_page: 50, csv: `/v1/pages/missing-csv${url.search}`,
    rows: found.slice((page - 1) * 50, page * 50).map(([name, kind, g, l]) => ({ id: `x:${name}`, name, kind, tool: GROUPS[g][0], place: GROUPS[g][2], database: GROUPS[g][3], schema: GROUPS[g][4], lacks: [...l].map((k) => WORD[k]) })) });
}
const change = (name: string, what: string, after: string, more = {}) => ({ id: `x:${name}`, name, what, column: null, before: null, after, replaces: null, ...more });
/** What the made-up file would change. */
export const LOOK = { rows: 9, total: 8, replaces: 1, owners_left_out: 0, more: 0, missing_total: 1, missing_more: 0, missing: [{ row: 9, name: "sales.old_orders", column: null, why: "Nothing in the catalog has this name." }], changes: [
  change("sales.customers", "description", "One row for each customer, with country and first order.", { before: "One row for each customer.", replaces: { by: "Priya N.", at: "2026-12-02T15:20:00+00:00" } }),
  change("sales.customers", "mark", "Checked: Compared with the shop."), change("sales.order_items", "description", "One row for each thing in an order."), change("sales.order_items", "mark", "Checked: Compared with the shop."),
  change("marketing.campaigns", "description", "One row for each campaign, with its start date."), change("shop-dev-tests", "description", "Test files of the shop. Safe to delete."), change("shop_lake", "owner", "Sam O."), change("web_logs", "owner", "Lena K.")] };
