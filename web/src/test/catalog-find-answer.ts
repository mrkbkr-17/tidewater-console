import { questionsAnswer, type QuestionsState } from "./catalog-questions-answer";

// The same made-up Catalog tool with Glue's tables in its list (contract catalog-1, "Glue's tables in the list"): the buttons, each row's own words, the
// tools not read and the words for an empty list. "older" is a Catalog from before all of it, "before" one that keeps words and no questions.

export type FindState = QuestionsState | "glue-not-read" | "many-glue";
type Row = Record<string, unknown> & { id: string; name: string; kind: string; place: string; owner: string | null; description: string | null; mark: string | null; queries: number | null };
export const TO_TURN_ON = "The catalog lists the tables and buckets your other tools manage. Turn on Amazon Redshift, AWS Glue or Amazon S3, and they appear here by themselves.";
export const NOT_READ = "The last look did not work, so its tables are as they were then. Tidewater tries again by itself.";
const NO_LIST = "No list has come from it yet.";
const glue = (name: string, description: string | null = null, owner: string | null = null): Row => ({ id: `glue:us-east-1/${name}`, name, kind: "table", place: "us-east-1", tool: "glue", database: name.split(".")[0],
  where: `Table in AWS Glue, database ${name.split(".")[0]}`, description, owner, mark: null, queries: null, people: null, last: null, not_counted: "Not counted for Glue tables yet", hit: null, waiting: 0 });
const GLUE = [glue("shop_files.orders_raw", "The orders as the shop sends them each night, before they are cleaned.", "Sam O."), glue("shop_files.returns_raw"), glue("web_events.page_views", "One row for each page somebody opens on the site.", "Maya R.")];
const MANY = Array.from({ length: 3000 }, (_, i) => glue(`open_data.extra_${String(i + 1).padStart(5, "0")}`));

export function findAnswer(path: string, state: FindState = "usual"): Record<string, unknown> | null {
  const base = (state === "glue-not-read" || state === "many-glue" ? "usual" : state) as QuestionsState;
  const url = new URL(path, "http://tool/"), get = (k: string) => url.searchParams.get(k) || "";
  if (url.pathname !== "/list" || state === "older" || get("show") === "waiting") return questionsAnswer(path, base);
  const doc = questionsAnswer("list", base)!;
  if (state === "empty") {
    const empty = ["Amazon Redshift", "AWS Glue", "Amazon S3"].map((name) => ({ tool: null, name, says: NO_LIST }));
    return { ...doc, data: { ...(doc.data as object), empty, filters: [{ label: "All", show: "all", tool: "", count: 0, on: true }], late: [], nothing: { title: "Nothing to show yet", says: TO_TURN_ON } } };
  }
  const own = ((questionsAnswer("list", base)!.data as { rows: Row[] }).rows).map((r): Row => ({ ...r, tool: r.kind === "bucket" ? "buckets" : "redshift", database: r.kind === "bucket" ? null : "dev",
    where: `${r.kind === "bucket" ? "S3 bucket" : "Table"} in ${r.place}`, not_counted: r.kind === "bucket" ? "Not counted for buckets yet" : null }));
  const all = [...own, ...GLUE, ...(state === "many-glue" ? MANY : [])], show = get("show") || "all", tool = get("tool"), q = get("q").toLowerCase(), owner = get("owner");
  const is = (r: Row, s: string) => s === "all" || (s === "none" ? !r.description : s === "table" || s === "bucket" ? r.kind === s : r.mark === s);
  const found = all.filter((r) => is(r, show) && (!tool || r.tool === tool) && (!owner || r.owner === owner) && (!q || `${r.name} ${r.description ?? ""} ${r.owner ?? ""}`.toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(found.length / 50)), page = Math.min(Number(get("page") || 1), pages), late = state === "glue-not-read";
  const button = (label: string, s: string, t = "") => ({ label, show: s, tool: t, count: all.filter((r) => is(r, s) && (!t || r.tool === t)).length, on: s === show && t === tool });
  const read_at = late ? "2026-12-23T06:00:00+00:00" : "2026-12-24T06:00:00+00:00";
  return { ...doc, sources: [...(doc.sources as object[]), { tool: "glue", name: "AWS Glue", state: late ? "failed" : "ok", words: late ? "The last reading of Glue did not work." : "", read_at }],
    data: { ...(doc.data as object), total: all.length, found: found.length, page, pages, rows: found.slice((page - 1) * 50, page * 50),
      filters: [button("All", "all"), button("Redshift tables", "table", "redshift"), button("Glue tables", "table", "glue"), button("S3 buckets", "bucket", "buckets"), button("Checked", "checked"), button("Recommended", "good"),
        button("Do not use", "bad"), button("No description", "none")].filter((b) => b.show !== "good" || b.count),
      late: late ? [{ tool: "glue", name: "AWS Glue", read_at, says: NOT_READ }] : [],
      nothing: found.length ? null : { title: "Nothing found", says: "Nothing fits this search and these filters. Try a shorter word." } } };
}
