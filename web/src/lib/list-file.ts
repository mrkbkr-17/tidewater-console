import { ApiError, getJson } from "./api";
import { pageAs, type ListFile, type PageDoc } from "./plugins";

// A list as a CSV file (contract section 4, "A list as a file"): what is asked of the tool for what the page shows, and its parts put
// together. The tool hands out at most 5,000 rows at a time, each part a file of its own with the headings on top.

/** The rows of one part, by the contract. */
export const PART_ROWS = 5_000;
/** Seconds one part may take: the server gives the tool up to ten minutes, as a long list can be read from the cloud again. */
const PART_SECONDS = 660;
const ODD = "The tool sent a file the console cannot read.";

/** One part of the file, and where the next one begins (`after`; null: this was the last). */
export interface FilePart { text: string; rows: number; after: string | null; total: number | null; read_at?: string; unread?: string;
  /** From when on the tool notes what is in it (EC2's list of what broke). */ since?: string }

/** The words and picks on the page, in the file's own words; null when the file cannot be narrowed the same way (it then holds the whole list). */
export function askFor(file: ListFile, q: string, picked: Record<string, string[]>): [string, string][] | null {
  const words = q.trim(), picks = Object.entries(picked).filter(([, v]) => v.length);
  if (!words && !picks.length) return [];
  if (file.whole) return null;
  const out: [string, string][] = words ? [["search", words]] : [];
  for (const [key, values] of picks) {
    const as = file.filters && Object.hasOwn(file.filters, key) ? file.filters[key] : undefined;
    if (!as) return null;
    for (const v of values) {
      if (typeof as === "string") { out.push([as, v]); continue; }
      if (!Object.hasOwn(as.values, v)) return null;
      out.push([as.key, as.values[v]]);
    }
  }
  return out;
}

/** What the page shows, for the file: how many rows, the words and the picks. A list the tool cuts into pages is asked for these by the tool's own
 *  count and answers, as the console holds one page of it only. */
export function fileOf(doc: PageDoc, found: number, all: number, q: string, picked: Record<string, string[]>): { found: number; all: number; q: string; picked: Record<string, string[]>; now?: Record<string, string> } {
  const p = doc.paged;
  if (!p) return { found, all, q, picked };
  // A filter with no word for "nothing picked" always has one picked: its first is the plain list.
  const picks = p.filters.filter((f) => f.picked && (f.all !== undefined || f.picked !== f.choices[0]?.value)).map((f): [string, string[]] => [f.key, [f.picked!]]);
  return { found: p.total ?? found, all: p.total ?? all, q: p.search?.value ?? "", picked: Object.fromEntries(picks),
    now: Object.fromEntries(p.filters.filter((f) => f.picked).map((f) => [f.key, f.picked!])) };
}

/** The words under the button. A pick the file has words for says what the list is about (its days, or one side of it), so it is not "what you filtered".
 *  `now`: what stands picked, also when nobody picked it. */
export function captionOf(file: ListFile, noun: { one: string; many: string }, everything: string,
  { found, q = "", picked = {}, now }: { found: number; q?: string; picked?: Record<string, string[]>; now?: Record<string, string> }): string {
  if (!found) return "Nothing to download";
  if (askFor(file, q, picked) === null) return `${everything}, not only what you filtered`;
  const rows = `${found.toLocaleString("en-US")} ${found === 1 ? noun.one : noun.many}`;
  // With a card of its own before the file, the tool says there what is in it: the count alone, unless it sent words for here too.
  if (file.ask && !file.captions && !file.caption) return rows;
  const wordsFor = (key: string, v?: string) => { const by = file.captions?.[key]; return by && v !== undefined && Object.hasOwn(by, v) ? by[v] : undefined; };
  if (q.trim() || Object.entries(picked).some(([k, v]) => v.length && !(v.length === 1 && wordsFor(k, v[0])))) return `Only the ${rows} you filtered`;
  const own = Object.keys(file.captions ?? {}).map((k) => wordsFor(k, now?.[k] ?? picked[k]?.[0])).find(Boolean) ?? file.caption;
  if (own && !(found === 1 && own.startsWith("All "))) return own.split("{rows}").join(rows);
  return found === 1 ? "The one here" : `All ${rows}`;
}

/** The console's address of a file, or null when it is not one of the tool's own pages. */
export const fileApi = (plugin: string, source: string): string | null => pageAs(plugin, source, "list-file");

/** Asks the tool for one part, from `after` on. `left`: the person moved on. */
export async function readPart(url: string, asked: [string, string][], after: string | null, left: AbortSignal): Promise<FilePart> {
  const p = new URLSearchParams(asked);
  if (after !== null) p.set("after", after);
  const raw = await getJson<FilePart>(p.size ? `${url}?${p}` : url, left, PART_SECONDS);
  if (!raw || typeof raw.text !== "string" || typeof raw.rows !== "number") throw new ApiError(502, ODD);
  return raw;
}

/**
 * Asks for the parts of a file one after another, to its end; null when the person moved on or `each` stopped it.
 * `most`: more parts than this are a file that does not end (lib/limits.ts). `have`: the parts that came before, to go on from.
 * `each`: told after every part of all there are; its `false` stops here, for a page that asks something first.
 * The Catalog's whole file is read apart (blocks/catalog-cards.tsx): its parts are data, each with the address of the next.
 */
export async function readParts({ url, asked, signal, most, have = [], each }: {
  url: string; asked: [string, string][]; signal: AbortSignal; most: number; have?: readonly FilePart[]; each?: (parts: FilePart[]) => boolean | void;
}): Promise<FilePart[] | null> {
  let parts = [...have];
  for (let after = parts[parts.length - 1]?.after; after !== null;) {
    const part = await readPart(url, asked, after ?? null, signal);
    if (signal.aborted) return null;
    if (parts.length >= most || (part.after !== null && parts.some((p) => p.after === part.after))) throw new Error("The tool sent a file that does not end.");
    parts = [...parts, part];
    if (each?.(parts) === false) return null;
    after = part.after;
  }
  return parts;
}

/** One file from its parts: the headings once. Parts with other headings (the tool was updated in between) are no one file. */
export function joined(parts: FilePart[]): string {
  const cut = (t: string) => { const at = t.indexOf("\n"); return at < 0 ? [t, ""] : [t.slice(0, at), t.slice(at + 1)]; };
  const [head] = cut(parts[0].text);
  return parts.map((p, i) => {
    if (!i) return !p.text || p.text.endsWith("\n") ? p.text : p.text + "\n";
    const [own, rows] = cut(p.text);
    if (own !== head) throw new ApiError(502, "The list changed its columns while the file was made.");
    return !rows || rows.endsWith("\n") ? rows : rows + "\n";
  }).join("");
}

/** "ec2-servers-2026-12-24.csv": the day the list was read, or today when the tool does not say. */
export function fileName(file: ListFile, read_at?: string): string {
  const now = new Date(), two = (n: number) => String(n).padStart(2, "0");
  const day = /^\d{4}-\d{2}-\d{2}/.exec(read_at || "")?.[0] ?? `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `${file.name.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "list"}-${day}.csv`;
}
