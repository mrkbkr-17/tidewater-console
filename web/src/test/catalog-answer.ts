// A made-up Catalog tool's answers in its own contract (catalog-1, kept with that tool's code), with made-up tables, buckets and
// words, for the page tests and the browser tests. It searches and filters as the tool does.

export type CatalogState = "usual" | "names-off" | "names-new" | "first-day" | "paused" | "empty" | "nothing-in-it" | "empty-older" | "reader" | "editor" | "many";
const NOW = "2026-12-24T14:05:00+00:00", READ = "2026-12-24T06:00:00+00:00", CRM = "crm-prod-use1-k2m9", FIN = "finance-reports";
/** The tool's own words before the names of people go, or come again. */
export const SAYS = {
  off: "Turning this off deletes the names of who used a table, and Catalog takes no new ones. They cannot be brought back: turned on again, it starts empty. How many people there are is still counted. Owners, and whoever wrote a description or a mark, are still named.",
  on: "Everyone with a role sees the names again. It starts empty: they come with the tools' next lists, which can reach back a week.",
};
/** Why the catalog is empty, in the tool's own words: no list came, or the lists came with nothing in them. An older Catalog sends none. */
const NO_LIST = "No list has come from it yet. If it is turned on, the list comes within about an hour. If not, an admin can turn it on.";
export const WHY = {
  none: [{ tool: null, name: "Amazon Redshift", says: NO_LIST }, { tool: null, name: "Amazon S3", says: NO_LIST }],
  came: [{ tool: "redshift", name: "Amazon Redshift", says: "It was read, and it has no tables yet. New tables come with the next reading: once a day, while the warehouse runs. Of each warehouse, only the connected database is listed." },
    { tool: "buckets", name: "Amazon S3", says: "It was checked, and it has no buckets to list yet. Only buckets that Tidewater made or took over are listed." }],
};
type Words = { text: string | null; from: string | null; by: string | null; at: string | null; version: number; undo: boolean };
const written = (text: string | null, from: string | null = text ? "comment" : null, by: string | null = null, at: string | null = null): Words => ({ text, from, by, at, version: by ? 1 : 0, undo: !!by });

interface Made {
  name: string; place: string; kind: "table" | "bucket"; description: Words; owner: string; mark?: ["good" | "care" | "bad", string, string, string]; instead?: string;
  queries: number | null; people: number | null; programs?: number; top: [string, number][]; last: string | null; rows: number | null; bytes: number; columns: [string, string, string | null][];
  together: [string, number][]; facts: [string, string][];
}
const table = (name: string, place: string, m: Partial<Made>): Made => ({ name, place, kind: "table", description: written(null), owner: "Priya N.", queries: 0, people: 0, top: [], last: READ, rows: null, bytes: 1e9, columns: [], together: [], facts: [], ...m });
const bucket = (name: string, m: Partial<Made>): Made => ({ ...table(name, "us-east-1", m), kind: "bucket", queries: null, people: null, last: null });
const MADE: Made[] = [
  table("sales.orders", CRM, { description: written("One row for each order a customer places in the shop. Cancelled orders stay, with status \"cancelled\".", "person", "Priya N.", "2026-12-12T15:20:00+00:00"),
    mark: ["good", "Checked against the shop every morning.", "Priya N.", "2026-12-12T15:20:00+00:00"], queries: 1284, people: 23, programs: 319, top: [["Priya N.", 312], ["Sam O.", 204], ["Lena K.", 131]], rows: 18_200_000, bytes: 42e9,
    columns: [["order_id", "bigint", "The order number customers see"], ["customer_id", "bigint", "Links to sales.customers"], ["ordered_at", "timestamp", "When the order was placed, in UTC"], ["status", "varchar", "new, paid, shipped or cancelled"],
      ["total_usd", "decimal", "Order total with tax, in US dollars"], ["refund_reason", "varchar", null]], together: [["sales.customers", 610], ["sales.order_items", 488]] }),
  table("sales.customers", CRM, { description: written("One row for each customer, with the country and the day they joined."), queries: 902, people: 19, top: [["Priya N.", 240], ["Maya R.", 166], ["Sam O.", 98]], rows: 2_100_000, bytes: 6e9,
    columns: [["customer_id", "bigint", "The customer number"], ["country", "varchar", "Two-letter country code"], ["joined_on", "date", "The day the account was made"]], together: [["sales.orders", 610], ["marketing.campaigns", 74]] }),
  table("sales.order_items", CRM, { queries: 655, people: 12, top: [["Sam O.", 281], ["Priya N.", 120], ["Maya R.", 44]], rows: 51_000_000, bytes: 88e9,
    columns: [["order_id", "bigint", null], ["product_id", "bigint", null], ["quantity", "integer", null], ["price_usd", "decimal", null]], together: [["sales.orders", 488], ["shop.products", 203]] }),
  table("finance.daily_revenue", FIN, { description: written("Revenue for each day, after refunds. The finance team closes each month on the 3rd.", "person", "Lena K.", "2026-12-02T15:20:00+00:00"), owner: "Lena K.",
    mark: ["good", "These are the numbers finance reports.", "Lena K.", "2026-12-02T15:20:00+00:00"], queries: 410, people: 9, top: [["Lena K.", 190], ["Omar T.", 88], ["Priya N.", 41]], rows: 2400,
    columns: [["day", "date", "The calendar day, in UTC"], ["revenue_usd", "decimal", "Revenue after refunds"], ["refunds_usd", "decimal", "Money returned that day"]] }),
  table("shop.products", CRM, { description: written("Every product, including ones no longer sold."), owner: "Sam O.", mark: ["care", "Prices change during the day. Use the price on the order instead.", "Sam O.", "2026-11-30T15:20:00+00:00"],
    queries: 322, people: 11, top: [["Sam O.", 150], ["Maya R.", 61], ["Priya N.", 35]], last: "2026-12-23T15:20:00+00:00", rows: 48_000,
    columns: [["product_id", "bigint", "The product number"], ["name", "varchar", "Name shown in the shop"], ["price_usd", "decimal", "Price right now"]], together: [["sales.order_items", 203]] }),
  table("marketing.campaigns", CRM, { owner: "Maya R.", queries: 118, people: 4, top: [["Maya R.", 92], ["Priya N.", 14], ["Omar T.", 8]], last: "2026-12-22T15:20:00+00:00", rows: 310,
    columns: [["campaign_id", "integer", null], ["name", "varchar", null], ["started_on", "date", null]], together: [["sales.customers", 74]] }),
  table("sales.orders_old", CRM, { description: written("Orders before the 2024 move to the new shop."), mark: ["bad", "It stopped updating in March 2024.", "Priya N.", "2026-12-12T15:20:00+00:00"], instead: "sales.orders",
    queries: 9, people: 2, top: [["Omar T.", 6], ["Maya R.", 3]], last: "2026-12-08T15:20:00+00:00", rows: 7_400_000, bytes: 19e9, columns: [["order_id", "bigint", null], ["status", "varchar", null], ["total", "decimal", null]] }),
  bucket("crm-prod-use1-a7f3", { description: written("Files the shop sends each night, before they are loaded into Redshift.", "tag"), owner: "Sam O.", bytes: 64e9, facts: [["Files", "1.2 million"], ["Project", "crm"], ["Environment", "prod"], ["Encryption", "Standard (Amazon S3 key)"]] }),
  bucket("finance-prod-use1-c1d8", { description: written("Signed monthly reports, as PDF.", "tag"), owner: "Lena K.", bytes: 12e9, facts: [["Files", "3,410"], ["Project", "finance"], ["Environment", "prod"]] }),
  bucket("shop-dev-use1-e5b2", { owner: "Sam O.", bytes: 3e9, facts: [["Files", "820"], ["Project", "shop"], ["Environment", "dev"]] }),
];
const idOf = (m: Made) => (m.kind === "bucket" ? `s3:${m.name}` : `redshift:${m.place}/dev/${m.name}`);
export const ID = (name: string) => idOf(MADE.find((m) => m.name === name)!);
const named = (name: string, queries: number) => ({ id: ID(name), name, queries, open: `/v1/pages/one?id=${encodeURIComponent(ID(name))}` });
/** 30 whole days before today; on the first day only the last 7 are known. */
const days = (total: number, first: boolean) => {
  const all = Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.UTC(2026, 10, 24 + i)), w = [0.12, 1, 1, 0.95, 1.1, 0.8, 0.15][d.getUTCDay()]; return { day: d.toISOString().slice(0, 10), w: w * (1 + 0.22 * Math.sin(i * 1.7)) }; });
  const sum = all.reduce((t, d) => t + d.w, 0);
  return all.map(({ day, w }, i) => ({ day, queries: first && i < 23 ? null : Math.round((w / sum) * total) }));
};

/** The tool's answer for an address after /v1/pages/, or null for one it does not have. */
export function catalogAnswer(path: string, state: CatalogState = "usual"): Record<string, unknown> | null {
  const url = new URL(path, "http://tool/"), screen = url.pathname.slice(1), get = (k: string) => url.searchParams.get(k) || "", first = state === "first-day", none = state === "nothing-in-it", bare = state === "empty" || state === "empty-older", empty = bare || none;
  const made = empty ? [] : MADE, span = first ? { days: 7, since: "2026-12-17", started: "2026-12-24", full_on: "2027-01-16" } : { days: 30, since: "2026-11-24", started: "2026-12-24", full_on: null };
  const answer = (data: unknown, use = true) => ({ contract: "catalog-1", screen, example: true, may_change: state !== "reader" && state !== "editor", may_edit: state !== "reader", now: NOW, read_at: bare ? null : state === "paused" ? "2026-12-23T22:00:00+00:00" : READ,
    sources: bare ? [] : [{ tool: "redshift", name: "Amazon Redshift", state: "ok", words: state === "paused" ? `${CRM} is paused, so its tables are as they were read last night.` : "Of each warehouse, only the connected database is listed.",
      read_at: state === "paused" ? "2026-12-23T22:00:00+00:00" : READ }, { tool: "buckets", name: "Amazon S3", state: "ok", words: "", read_at: READ }],
    counting: use && !empty ? { ...span, places: [] } : null, data });
  if (screen === "list") {
    const q = get("q").toLowerCase(), show = get("show") || "all", owner = get("owner"), sort = get("sort") || "use";
    const kinds: Record<string, (m: Made) => boolean> = { all: () => true, table: (m) => m.kind === "table", bucket: (m) => m.kind === "bucket", good: (m) => m.mark?.[0] === "good", none: (m) => !m.description.text };
    const hits = (m: Made) => (q ? m.columns.filter((c) => `${c[0]} ${c[2] ?? ""}`.toLowerCase().includes(q)) : []);
    const found = made.filter((m) => kinds[show](m) && (!owner || m.owner === owner) && (!q || [m.name, m.description.text, m.owner, m.place].join(" ").toLowerCase().includes(q) || hits(m).length))
      .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : (b.queries ?? -1) - (a.queries ?? -1)));
    const many = state === "many" && !q ? 112 : found.length, at = Math.min(Number(get("page") || 1), Math.max(1, Math.ceil(many / 50)));
    return answer({ asked: { q: get("q"), show, owner, sort }, total: state === "many" ? 112 : made.length, found: many, page: at, pages: Math.max(1, Math.ceil(many / 50)), per_page: 50,
      counts: Object.fromEntries(Object.entries(kinds).map(([k, is]) => [k, made.filter(is).length])), owners: [...new Set(made.map((m) => m.owner))].sort(), most: empty ? null : 1284, ...(state === "empty-older" ? {} : { empty: bare ? WHY.none : none ? WHY.came : null }),
      rows: found.map((m) => { const h = hits(m); return { id: idOf(m), name: m.name, kind: m.kind, place: m.place, description: m.description.text, owner: m.owner, mark: m.mark?.[0] ?? null,
        queries: first && m.name === "sales.orders_old" ? 0 : m.queries, people: first && m.name === "sales.orders_old" ? 0 : m.people, last: first && m.name === "sales.orders_old" ? null : m.last,
        hit: h.length ? { column: h[0][0], means: h[0][2], more: h.length - 1 } : null, open: `/v1/pages/one?id=${encodeURIComponent(idOf(m))}` }; }) });
  }
  if (screen === "one") {
    const m = made.find((x) => idOf(x) === get("id"));
    if (!m) return null;
    const names = state !== "names-off", shown = names && state !== "names-new", t = m.kind === "table";
    return answer({ id: idOf(m), name: m.name, kind: m.kind, place: m.place, tool: t ? { id: "redshift", name: "Amazon Redshift" } : { id: "buckets", name: "Amazon S3" }, url: t ? `/p/redshift/tables?open=${m.name}` : `/p/buckets/buckets?open=${m.name}`,
      description: m.description, owner: m.owner, mark: { mark: m.mark?.[0] ?? null, why: m.mark?.[1] ?? null, by: m.mark?.[2] ?? null, at: m.mark?.[3] ?? null, instead: m.instead ? named(m.instead, 0) : null, version: m.mark ? 1 : 0, undo: !!m.mark },
      use: t ? { queries: m.queries, people: m.people, programs: m.programs ?? 0, last: m.last, days: days(m.queries!, first) } : null,
      ask: { names, people: shown ? m.top.map(([name, queries]) => ({ name, queries, owner: name === m.owner })) : [], more: t ? (shown ? m.people! - m.top.length : m.people) : null },
      columns: m.columns.map(([name, type, means]) => ({ name, type, means: written(means) })), together: m.together.map(([name, n]) => named(name, n)), rows: m.rows, bytes: m.bytes, facts: m.facts }, t);
  }
  if (screen === "export") return answer({ entries: made.length, format: "tidewater-catalog-1", file: "/v1/pages/file" });
  if (screen === "file") {
    const after = Number(get("after") || 0), part = made.slice(after, after + 6);
    return answer({ format: "tidewater-catalog-1", entries: part.map((m) => ({ id: idOf(m), kind: m.kind, name: m.name })), next: after + 6 < made.length ? `/v1/pages/file?after=${after + 6}` : null });
  }
  return screen === "settings" ? answer({ values: { names: state !== "names-off" }, says: SAYS }) : null;
}
export const CATALOG_TOOL = { id: "catalog", name: "Catalog", version: "0.1.0", answering: true, section: { label: "Catalog", group: "AWS" },
  tabs: [{ key: "catalog-list", label: "Catalog", kind: "list", source: "/v1/pages/list" }] };
