import { obj as o, type Obj } from "@/lib/shape";
import type { CostGroup, Money } from "@/lib/costs";
import { NO_TAG } from "@/lib/costs-read";
import type { PillTone, ToolGo } from "@/lib/costs-savings";
import { costsListsShape } from "@/lib/page-shape";
import { askSource } from "@/lib/paged";

// Two lists of the Costs tool (contract costs-1): Project and owner, and What changed. Each may have thousands
// of rows, so the tool searches, narrows and cuts them into pages; the console draws one page. Neither asks AWS.

/** The first page of each, as the tab or the switch opens it. */
export const PAIR = "/v1/pages/pair", CHANGED = "/v1/pages/changed";

/** For a box above the list when nothing was read for longer than it should be. `connection`: AWS connection is where it is fixed. */
export interface OldNumbers { title: string; words: string; connection: boolean }
interface ListPage<Row> {
  /** Why there is nothing newer, in the tool's words; empty when all is well. */
  said: string; old: OldNumbers | null;
  /** Null: there is no list to show, and `title` and `words` say why. Empty: `words` say why. */
  rows: Row[] | null; title: string; words: string; note: string;
  count: number | null; all: number | null; size: number; skip: number; previous: number | null; next: number | null;
}
export interface PairOwner { name: string; none: boolean; amount: Money; share: number | null }
export interface PairRow extends CostGroup { change: Money; same: boolean; owners: PairOwner[]; more_owners: { count: number; amount: Money; share: number | null } | null }
/** `open`: the address of what is in it. `show`: the button of the list that shows only these. */
export interface PairBox { amount: Money; share: number | null; words: string; open: string | null; show: string | null }
export interface PairPage extends ListPage<PairRow> { amount: Money; change_words: string; missing: string[]; boxes: Record<"both" | "can" | "never", PairBox> | null }

/** One thing whose cost changed, and how (`kind`: switched on, over the usual, slowly up, down, or following another). */
export interface Change { key: string; name: string; tool: string; project: string | null; none: boolean; kind: "on" | "over" | "slowly" | "down" | "follows"; tag: string; words: string; amount: Money; before: Money; change: Money }
export interface ChangeRow extends Change { days: Money[]; open: string | null }
/** The sentence above the changes: the one that matters most. */
export interface InShort { title: string; words: string; strong: string; amount: Money; before: Money; parts: { key: string | null; name: string; project: string | null; change: Money }[] | null }
/** What S3 worked out of its growth: for the row with this `key`, or a line of its own (null). `button` null: no bucket grew. */
export interface Grown { key: string | null; name: string; words: string; amount: Money; count: number | null; button: { label: string; open: string } | null }
export interface ChangedPage extends ListPage<ChangeRow> { /** Null from an older Costs, without S3, or for somebody without a role in it. */ buckets: Grown | null; line: string; days_words: string; projects_words: string; change: Money; smaller: { change: Money } | null; short: InShort | null }
export interface WhyDay { day: string; amount: Money; before: Money }
/** The card of one change: day by day, and what AWS can say about it. */
export interface Why extends Change {
  means: string; month: string; before_month: string; span: string; before_span: string; days: WhyDay[];
  /** The paid question, with its price in `words`; null when there is none to ask, or it was asked. */
  ask: { title: string; words: string; button: string; may: boolean; cost: Money } | null;
  answer: { title: string; words: string; note: string; facts: { name: string; value: string }[] } | null;
}

export type PartKind = "files" | "old" | "uploads" | "class";
/** One bucket that grew, with what it is made of. */
export interface Bucket { id: string; name: string; small: string; amount_words: string; under: string; why: string; bar: { kind: PartKind; share: number }[]; pill: { tone: PillTone; label: string } | null; button: ToolGo | null }
export interface BucketsPage {
  title: string; words: string; hide: string; days: number | null; show: string; search: string; periods_label: string; periods: { key: number; label: string }[];
  box: { tone: string; title: string; text: string; pill: string; button: { label: string; does: string } | null } | null;
  filters: { key: string; label: string; count: number | null }[]; legend: { kind: PartKind; label: string }[]; heads: { name: string; amount: string; why: string };
  rows: Bucket[]; empty: { title: string; text: string } | null; count: number | null; size: number; skip: number; previous: number | null; next: number | null;
}
/** What the page's address keeps of that part; it is open while `days` is there. */
export const BUCKET_ASKS = ["days", "show", "q", "skip"] as const;
/** Whether the address says that the part with the buckets is open. */
export const bucketsOpen = (p: URLSearchParams) => /^\d{1,3}$/.test(p.get("days") || "");
/** The tool's address of that part, with what the page's own address asks of it. */
export const bucketsSource = (p: URLSearchParams) => askSource("/v1/pages/buckets", BUCKET_ASKS.map((k) => [k, p.get(k)?.slice(0, 200)] as const));
/** The days the tool's button opens it with. */
export const bucketsDays = (open: string) => /^\/v1\/pages\/buckets\?(?:.*&)?days=(\d{1,3})(?:&|$)/.exec(open)?.[1] ?? null;

const list = (answer: unknown): Obj => ({ ...o(o(answer).data), said: o(answer).state === "ok" ? "" : o(answer).words });

/** The page Project and owner out of the tool's answer. What has no tag gets the key NO_TAG, which no tag can have. */
export function readPair(answer: unknown): PairPage {
  const d = list(answer);
  return costsListsShape.pair({ ...d, rows: Array.isArray(d.rows) ? d.rows.map((r) => ({ ...o(r), key: o(r).none === true ? NO_TAG : o(r).key })) : null }) as PairPage;
}
/** The page What changed out of the tool's answer. */
export const readChanged = (answer: unknown) => costsListsShape.changed(list(answer)) as ChangedPage;
/** Null when it is no such page. */
export const readBuckets = (answer: unknown) => (costsListsShape.buckets(o(o(answer).data)) ?? null) as BucketsPage | null;
/** Null when it is no change at all. */
export const readWhy = (answer: unknown) => (costsListsShape.why(o(o(answer).data)) ?? null) as Why | null;
/** "Amazon Redshift for reports". */
export const changeName = (c: { name: string; project: string | null }) => (c.project ? `${c.name} for ${c.project}` : c.name);
